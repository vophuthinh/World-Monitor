import { existsSync, mkdirSync, readFileSync, renameSync, writeFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import type {
  AiForecastsSnapshot,
  ForecastAuditRow,
  ForecastCalibrationBin,
  ForecastDomainAccuracy,
  ForecastVerificationDomain,
  ForecastVerificationSummary,
  MarketQuote,
  GeoPointFeature,
  MarketSnapshot,
  NewsItem,
  PortWatchSnapshot,
  PredictionItem,
  TechCyberSnapshot,
  VietnamEnvSnapshot,
  CloudflareRadarSnapshot,
} from '@shared/types';
import type { SnapshotStore } from '../cache/snapshot-store';
import { getRetainedMarketSnapshot } from '../collectors/markets-crypto';
import { CORRIDOR_PORTWATCH_IDS } from '@shared/intel-forecard';
import { buildCorridorForecardMemo, buildVietnamCyberForecardMemo } from './forecard-memo';

const HOUR_MS = 3_600_000;
const DAY_MS = 86_400_000;
const MAX_EVALUATED_RECORDS = 1_000;
const MAX_PENDING_RECORDS = 500;
const MIN_PREDICTION_HOLD_BEFORE_SETTLE_MS = 6 * HOUR_MS;
const CORRIDOR_HORIZON_MS = 72 * HOUR_MS;
/** Naive baseline for "corridor disrupted in 72h": most days most corridors are fine. */
const CORRIDOR_BASE_RATE = 0.2;
const CYBER_HORIZON_MS = 7 * DAY_MS;
/** Of the CVEs the feed ranks as imminent, about one in ten reaches the CISA KEV catalogue within a week. */
const CYBER_BASE_RATE = 0.1;

let forecastLedgerTmpSeq = 0;

function clampUnit(value: number): number {
  return Math.max(0, Math.min(1, value));
}

function round4(value: number): number {
  if (!Number.isFinite(value)) return 0;
  const r = Number(value.toFixed(4));
  return Object.is(r, -0) ? 0 : r;
}

function round1(value: number): number {
  if (!Number.isFinite(value)) return 0;
  const r = Number(value.toFixed(1));
  return Object.is(r, -0) ? 0 : r;
}

function clamp(value: number, min: number, max: number): number {
  return Math.max(min, Math.min(max, value));
}

export interface ForecastRecordInput {
  domain: ForecastVerificationDomain;
  targetKey: string;
  label: string;
  kind: 'continuous' | 'probability';
  issuedAt: number;
  horizonAt: number;
  predicted: number;
  naiveBaseline: number;
  /** What the outcome reader needs later (corridor_72h: the PortWatch ports and the baseline the forecast was made against). */
  meta?: { portIds: string[]; baselineTotal: number; issueDate: string };
}

export interface ForecastLedgerRecord extends ForecastRecordInput {
  id: string;
  actual?: number;
  resolvedAt?: number;
}

interface PersistedForecastLedgerPayload {
  version: 1;
  records: ForecastLedgerRecord[];
}

const PERSIST_DEBOUNCE_MS = 2_000;

const VN_UTC_OFFSET_MS = 7 * HOUR_MS;
/** A missed horizon may be scored from a price at most this much later (covers a weekend). */
const VN_SETTLE_WINDOW_MS = 3 * DAY_MS;
const vnDay = (ts: number) => Math.floor((ts + VN_UTC_OFFSET_MS) / DAY_MS);
const isVnWeekday = (day: number) => (day + 4) % 7 !== 0 && (day + 4) % 7 !== 6;

// ponytail: weekdays only, no holiday calendar. A holiday inside the window shortens T+5 by one session.
function vnSessionsAheadClose(nowMs: number, sessions: number): number {
  let day = vnDay(nowMs);
  for (let n = 0; n < sessions; ) if (isVnWeekday(++day)) n += 1;
  return day * DAY_MS - VN_UTC_OFFSET_MS + 15 * HOUR_MS;
}

function buildDedupId(domain: ForecastVerificationDomain, targetKey: string, horizonAt: number): string {
  const horizonDay = Math.floor(horizonAt / DAY_MS);
  return `${domain}:${targetKey}:${horizonDay}`;
}

function predictionDomainForSource(
  source: 'polymarket' | 'kalshi' | 'manifold' | 'metaculus',
): ForecastVerificationDomain {
  switch (source) {
    case 'polymarket':
      return 'prediction_polymarket';
    case 'kalshi':
      return 'prediction_kalshi';
    case 'manifold':
      return 'prediction_manifold';
    case 'metaculus':
      return 'prediction_metaculus';
  }
}

function normalizeContractSlug(targetKey: string): string {
  return targetKey.replace(/^(?:polymarket|kalshi|manifold|metaculus):/i, '');
}

function computeVnIndex5dMomentumForecast(vni: MarketQuote, markets: MarketSnapshot): number {
  let driftPct = 0;

  if (typeof vni.ma50 === 'number' && Number.isFinite(vni.ma50) && vni.ma50 > 0) {
    driftPct += clamp(((vni.price - vni.ma50) / vni.ma50) * 0.15, -0.008, 0.008);
  } else if (typeof vni.changePercent24h === 'number' && Number.isFinite(vni.changePercent24h)) {
    driftPct += clamp((vni.changePercent24h / 100) * 0.25, -0.008, 0.008);
  }

  if (typeof vni.rsi14 === 'number' && Number.isFinite(vni.rsi14)) {
    if (vni.rsi14 > 75) driftPct -= 0.003;
    else if (vni.rsi14 < 28) driftPct += 0.003;
  }

  const foreignNet = markets.hoseMicrostructure?.foreignNetBillionVnd;
  if (typeof foreignNet === 'number' && Number.isFinite(foreignNet)) {
    driftPct += clamp(foreignNet / 500_000, -0.004, 0.004);
  }

  const totalDrift = clamp(driftPct, -0.025, 0.025);
  return Number((vni.price * (1 + totalDrift)).toFixed(2));
}

export class ForecastVerificationLedger {
  private readonly filePath: string;
  private records: ForecastLedgerRecord[] = [];
  private lastUpdatedAt = Date.now();

  constructor(cacheDir: string) {
    this.filePath = resolve(cacheDir, 'forecast-ledger.json');
    this.loadFromDisk();
  }

  private loadFromDisk(): void {
    try {
      if (!existsSync(this.filePath)) return;
      const parsed = JSON.parse(readFileSync(this.filePath, 'utf8')) as
        | Partial<PersistedForecastLedgerPayload>
        | ForecastLedgerRecord[];
      const rawRecords = Array.isArray(parsed)
        ? parsed
        : parsed && parsed.version === 1 && Array.isArray(parsed.records)
          ? parsed.records
          : [];

      this.records = rawRecords.filter((r): r is ForecastLedgerRecord =>
        Boolean(
          r &&
            typeof r.domain === 'string' &&
            typeof r.targetKey === 'string' &&
            (r.kind === 'continuous' || r.kind === 'probability') &&
            typeof r.issuedAt === 'number' &&
            Number.isFinite(r.issuedAt) &&
            typeof r.horizonAt === 'number' &&
            Number.isFinite(r.horizonAt) &&
            typeof r.predicted === 'number' &&
            Number.isFinite(r.predicted) &&
            typeof r.naiveBaseline === 'number' &&
            Number.isFinite(r.naiveBaseline) &&
            (r.actual === undefined || (typeof r.actual === 'number' && Number.isFinite(r.actual))),
        ),
      ).map((r) => ({
        ...r,
        id: r.id || buildDedupId(r.domain, r.targetKey, r.horizonAt),
      }));

      this.enforceBounds();
    } catch {
      this.records = [];
    }
  }

  private enforceBounds(): void {
    const evaluated: ForecastLedgerRecord[] = [];
    const pending: ForecastLedgerRecord[] = [];

    for (const r of this.records) {
      if (typeof r.actual === 'number' && Number.isFinite(r.actual)) {
        evaluated.push(r);
      } else {
        pending.push(r);
      }
    }

    evaluated.sort(
      (a, b) => (a.resolvedAt ?? a.horizonAt) - (b.resolvedAt ?? b.horizonAt) || a.issuedAt - b.issuedAt,
    );
    pending.sort((a, b) => a.issuedAt - b.issuedAt);

    this.records = [
      ...evaluated.slice(-MAX_EVALUATED_RECORDS),
      ...pending.slice(-MAX_PENDING_RECORDS),
    ];
  }

  private persistTimer: ReturnType<typeof setTimeout> | undefined;

  /** Coalesces bursts of writes (one per record/resolve) into a single file rewrite; flush() writes at once. */
  private schedulePersist(): void {
    if (this.persistTimer) return;
    this.persistTimer = setTimeout(() => {
      this.persistTimer = undefined;
      this.persistToDisk();
    }, PERSIST_DEBOUNCE_MS);
    this.persistTimer.unref?.();
  }

  persistToDisk(): void {
    try {
      mkdirSync(dirname(this.filePath), { recursive: true });
      const payload: PersistedForecastLedgerPayload = {
        version: 1,
        records: this.records,
      };
      const tmpPath = `${this.filePath}.${process.pid}.${Date.now()}.${++forecastLedgerTmpSeq}.tmp`;
      writeFileSync(tmpPath, JSON.stringify(payload), 'utf8');
      renameSync(tmpPath, this.filePath);
    } catch {
      // Non-fatal disk write error
    }
  }

  flush(): void {
    if (this.persistTimer) {
      clearTimeout(this.persistTimer);
      this.persistTimer = undefined;
    }
    if (this.records.length > 0 || existsSync(this.filePath)) {
      this.persistToDisk();
    }
  }

  getRecords(): ForecastLedgerRecord[] {
    return this.records.map((r) => ({ ...r }));
  }

  private upsertRecord(entry: ForecastRecordInput, persist = true): boolean {
    if (
      !entry.targetKey ||
      !Number.isFinite(entry.issuedAt) ||
      !Number.isFinite(entry.horizonAt) ||
      !Number.isFinite(entry.predicted) ||
      !Number.isFinite(entry.naiveBaseline)
    ) {
      return false;
    }

    const normalizedPredicted =
      entry.kind === 'probability' ? clamp(entry.predicted, 0, 1) : entry.predicted;
    const normalizedBaseline =
      entry.kind === 'probability' ? clamp(entry.naiveBaseline, 0, 1) : entry.naiveBaseline;
    const dedupId = buildDedupId(entry.domain, entry.targetKey, entry.horizonAt);

    const existingIdx = this.records.findIndex((r) => r.id === dedupId);
    if (existingIdx >= 0) {
      const existing = this.records[existingIdx]!;
      // Already evaluated or issued earlier/at same time -> keep earliest issued forecast
      if (existing.actual !== undefined || existing.issuedAt <= entry.issuedAt) {
        return false;
      }
      this.records[existingIdx] = {
        ...entry,
        predicted: normalizedPredicted,
        naiveBaseline: normalizedBaseline,
        id: dedupId,
      };
      this.lastUpdatedAt = Math.max(this.lastUpdatedAt, entry.issuedAt);
      this.enforceBounds();
      if (persist) this.schedulePersist();
      return true;
    }

    this.records.push({
      ...entry,
      predicted: normalizedPredicted,
      naiveBaseline: normalizedBaseline,
      id: dedupId,
    });
    this.lastUpdatedAt = Math.max(this.lastUpdatedAt, entry.issuedAt);
    this.enforceBounds();
    if (persist) this.schedulePersist();
    return true;
  }

  recordForecast(entry: ForecastRecordInput): void {
    this.upsertRecord(entry, true);
  }

  private resolveMatching(
    predicate: (r: ForecastLedgerRecord) => boolean,
    actualValue: number,
    nowMs: number,
    persist = true,
  ): number {
    if (!Number.isFinite(actualValue)) return 0;
    let resolvedCount = 0;

    for (const r of this.records) {
      if (r.actual !== undefined) continue;
      if (!predicate(r)) continue;
      r.actual = r.kind === 'probability' ? clamp(actualValue, 0, 1) : actualValue;
      r.resolvedAt = nowMs;
      resolvedCount += 1;
    }

    if (resolvedCount > 0) {
      this.lastUpdatedAt = nowMs;
      this.enforceBounds();
      if (persist) this.schedulePersist();
    }
    return resolvedCount;
  }

  resolveByTarget(
    domain: ForecastVerificationDomain,
    targetKey: string,
    actualValue: number,
    nowMs = Date.now(),
    requireHorizonReached = true,
  ): number {
    return this.resolveMatching(
      (r) =>
        r.domain === domain &&
        r.targetKey === targetKey &&
        (!requireHorizonReached || nowMs >= r.horizonAt),
      actualValue,
      nowMs,
      true,
    );
  }

  private hasPredictionContractRecord(domain: ForecastVerificationDomain, targetKey: string): boolean {
    const slug = normalizeContractSlug(targetKey);
    return this.records.some(
      (r) => r.domain === domain && (r.targetKey === targetKey || normalizeContractSlug(r.targetKey) === slug),
    );
  }

  /**
   * Records the corridor scores as 72h forecasts. The outcome is the PortWatch transit count in the three days after
   * the forecast (read later by `settleLedgerOutcomes`), compared with the 30-day baseline the forecast was made
   * against, so it uses data the score never saw. Only corridors with PortWatch ports are tracked.
   */
  evaluateCorridorForecasts(
    corridors: ReadonlyArray<{ id: string; disruptionProb72hPct: number }>,
    portWatch: PortWatchSnapshot | undefined,
    nowMs: number,
  ): void {
    if (!portWatch?.chokepoints?.length) return;
    let mutated = false;
    const day = new Date(nowMs).toISOString().slice(0, 10);
    for (const corridor of corridors) {
      const portIds = CORRIDOR_PORTWATCH_IDS[corridor.id];
      if (!portIds) continue;
      const stats = portIds.map((id) => portWatch.chokepoints.find((c) => c.portId === id));
      const baselines = stats.map((c) => c?.baseline30dTotal);
      if (!baselines.every((b): b is number => typeof b === 'number' && b > 0)) continue;
      const baselineTotal = baselines.reduce((sum, b) => sum + b, 0);
      if (
        this.upsertRecord(
          {
            domain: 'corridor_72h',
            targetKey: `${corridor.id}:${day}`,
            label: `Gián đoạn ${corridor.id} 72h (${day})`,
            kind: 'probability',
            issuedAt: nowMs,
            horizonAt: nowMs + CORRIDOR_HORIZON_MS,
            predicted: round4(corridor.disruptionProb72hPct / 100),
            naiveBaseline: CORRIDOR_BASE_RATE,
            meta: { portIds: [...portIds], baselineTotal: round4(baselineTotal), issueDate: day },
          },
          false,
        )
      ) {
        mutated = true;
      }
    }
    if (mutated) this.schedulePersist();
  }

  /**
   * Records the "imminent CVE" ranking: a CVE not yet in CISA KEV is kept with its score as the predicted chance of
   * being added within 7 days. The outcome is read from the full KEV catalogue by `settleLedgerOutcomes`, so CVEs that
   * drop out of the ranking are still scored. The score is a heuristic, so a poor Brier is the finding, not a bug.
   */
  evaluateCyberForecasts(
    ranked: ReadonlyArray<{ cveId: string; imminenceScore: number; inCisaKev: boolean }>,
    nowMs: number,
  ): void {
    let mutated = false;
    for (const cve of ranked) {
      if (cve.inCisaKev) continue;
      if (this.records.some((r) => r.domain === 'cyber_7d' && r.targetKey === cve.cveId)) continue;
      if (
        this.upsertRecord(
          {
            domain: 'cyber_7d',
            targetKey: cve.cveId,
            label: `${cve.cveId} vào CISA KEV trong 7 ngày`,
            kind: 'probability',
            issuedAt: nowMs,
            horizonAt: nowMs + CYBER_HORIZON_MS,
            predicted: round4(clampUnit(cve.imminenceScore / 100)),
            naiveBaseline: CYBER_BASE_RATE,
          },
          false,
        )
      ) {
        mutated = true;
      }
    }
    if (mutated) this.schedulePersist();
  }

  evaluateStoreCyber(store: SnapshotStore, nowMs = Date.now()): void {
    const techCyber = store.get<TechCyberSnapshot>('tech-cyber', nowMs);
    if (!techCyber) return;
    const forecast = buildVietnamCyberForecardMemo({
      now: nowMs,
      techCyber,
      cloudflareRadar: store.get<CloudflareRadarSnapshot>('cloudflare-radar', nowMs),
    });
    this.evaluateCyberForecasts(forecast.imminentCves, nowMs);
  }

  /** Records still without an outcome, oldest first, for the outcome resolver. */
  getPendingRecords(domain: ForecastVerificationDomain): ForecastLedgerRecord[] {
    return this.records
      .filter((r) => r.domain === domain && r.actual === undefined)
      .sort((a, b) => a.issuedAt - b.issuedAt)
      .map((r) => ({ ...r }));
  }

  /** Writes an outcome read from an outside source and returns how many records it closed. */
  settleRecord(domain: ForecastVerificationDomain, targetKey: string, actual: number, nowMs: number): number {
    const n = this.resolveMatching((r) => r.domain === domain && r.targetKey === targetKey, actual, nowMs, false);
    if (n > 0) this.schedulePersist();
    return n;
  }

  evaluateStoreCorridors(store: SnapshotStore, news: NewsItem[], nowMs = Date.now()): void {
    const forecard = buildCorridorForecardMemo({
      now: nowMs,
      news,
      portWatch: store.get<PortWatchSnapshot>('imf-portwatch', nowMs),
      predictions: store.get<PredictionItem[]>('polymarket', nowMs) ?? [],
      geopolitics: store.get<GeoPointFeature[]>('geopolitics-gdelt', nowMs) ?? [],
      earthquakes: store.get<GeoPointFeature[]>('earthquakes', nowMs) ?? [],
      natural: store.get<GeoPointFeature[]>('natural-events', nowMs) ?? [],
      gpsOutages: store.get<GeoPointFeature[]>('gps-outages', nowMs) ?? [],
      vietnamEnv: store.get<VietnamEnvSnapshot>('vietnam-env', nowMs) ?? null,
      cloudflareRadar: store.get<CloudflareRadarSnapshot>('cloudflare-radar', nowMs),
    });
    this.evaluateCorridorForecasts(
      forecard.corridors,
      store.get<PortWatchSnapshot>('imf-portwatch', nowMs) ?? undefined,
      nowMs,
    );
  }

  evaluateStoreOutcomes(store: SnapshotStore, nowMs = Date.now()): ForecastVerificationSummary {
    let mutated = false;

    const polyItems = store.get<PredictionItem[]>('polymarket', nowMs) ?? [];
    const aiMarkets = store.get<AiForecastsSnapshot>('ai-forecasts', nowMs)?.markets ?? [];

    const liveContracts: Array<{
      domain: ForecastVerificationDomain;
      targetKey: string;
      label: string;
      prob: number;
      horizonAt: number;
    }> = [];

    const seenPolySlugs = new Set<string>();
    for (const item of polyItems) {
      if (!item?.id || !Number.isFinite(item.yesPercent)) continue;
      const slug = normalizeContractSlug(item.id);
      seenPolySlugs.add(slug);
      const prob = clamp(item.yesPercent / 100, 0, 1);
      const parsedEnd = item.endDate ? Date.parse(item.endDate) : Number.NaN;
      const horizonAt =
        Number.isFinite(parsedEnd) && parsedEnd > nowMs ? parsedEnd : nowMs + 30 * DAY_MS;

      liveContracts.push({
        domain: 'prediction_polymarket',
        targetKey: item.id,
        label: item.title,
        prob,
        horizonAt,
      });
    }

    for (const item of aiMarkets) {
      if (!item?.id || !Number.isFinite(item.prob)) continue;
      if (item.source === 'polymarket') {
        const slug = normalizeContractSlug(item.id);
        if (seenPolySlugs.has(slug)) continue;
        seenPolySlugs.add(slug);
      }
      const prob = clamp(item.prob, 0, 1);
      const horizonAt =
        typeof item.closesAt === 'number' && Number.isFinite(item.closesAt) && item.closesAt > nowMs
          ? item.closesAt
          : nowMs + 30 * DAY_MS;

      liveContracts.push({
        domain: predictionDomainForSource(item.source),
        targetKey: item.id,
        label: item.title,
        prob,
        horizonAt,
      });
    }

    // Only contracts whose outcome can be read back by id are scored (see outcome-resolver). A Polymarket or
    // Kalshi event is a bundle of markets and the one shown changes between refreshes, so it has no single answer;
    // and a price near 0/1 is not a settlement, so nothing is closed from the price alone.
    for (const contract of liveContracts) {
      if (contract.domain !== 'prediction_manifold') continue;
      // 2. Auto-record newly seen open contracts with informative initial probability in [0.06, 0.94]
      if (
        contract.prob >= 0.06 &&
        contract.prob <= 0.94 &&
        !this.hasPredictionContractRecord(contract.domain, contract.targetKey)
      ) {
        const inserted = this.upsertRecord(
          {
            domain: contract.domain,
            targetKey: contract.targetKey,
            label: contract.label,
            kind: 'probability',
            issuedAt: nowMs,
            horizonAt: contract.horizonAt,
            predicted: round4(contract.prob),
            naiveBaseline: 0.5,
          },
          false,
        );
        if (inserted) mutated = true;
      }
    }

    // 3. Daily VN-Index 5-day forward verification (`vn_market_5d`)
    const marketHealth = store.getHealth('markets-crypto', nowMs);
    const rawMarkets =
      getRetainedMarketSnapshot(store, nowMs) ?? store.get<MarketSnapshot>('markets-crypto', nowMs);
    const vni = rawMarkets?.quotes.find((q) => q.symbol === 'VN-Index');
    const vniIsFresh =
      Boolean(vni) &&
      Number.isFinite(vni!.price) &&
      vni!.price > 0 &&
      !vni!.retained &&
      marketHealth?.status !== 'stale' &&
      marketHealth?.status !== 'error' &&
      (vni!.observedAt !== undefined
        ? nowMs - vni!.observedAt <= 3 * DAY_MS
        : nowMs - vni!.updatedAt <= 6 * HOUR_MS);

    // Forecasts whose price can no longer be read at the horizon are dropped rather than mis-scored.
    const before = this.records.length;
    this.records = this.records.filter(
      (r) =>
        r.domain !== 'vn_market_5d' || r.actual !== undefined || nowMs - r.horizonAt <= VN_SETTLE_WINDOW_MS,
    );
    if (this.records.length !== before) mutated = true;

    if (vniIsFresh && vni && rawMarkets) {
      const priceAt = vni.observedAt ?? vni.updatedAt;
      const resolvedVni = this.resolveMatching(
        (r) =>
          r.domain === 'vn_market_5d' &&
          r.targetKey === 'VN-Index' &&
          nowMs >= r.horizonAt &&
          vnDay(priceAt) >= vnDay(r.horizonAt),
        vni.price,
        nowMs,
        false,
      );
      if (resolvedVni > 0) mutated = true;

      // Issue only on a day the market actually traded.
      if (isVnWeekday(vnDay(nowMs)) && vnDay(priceAt) === vnDay(nowMs)) {
        const predicted5d = computeVnIndex5dMomentumForecast(vni, rawMarkets);
        const insertedVni = this.upsertRecord(
          {
            domain: 'vn_market_5d',
            targetKey: 'VN-Index',
            label: 'VN-Index 5-Day Momentum vs Persistence',
            kind: 'continuous',
            issuedAt: nowMs,
            horizonAt: vnSessionsAheadClose(nowMs, 5),
            predicted: predicted5d,
            naiveBaseline: Number(vni.price.toFixed(2)),
          },
          false,
        );
        if (insertedVni) mutated = true;
      }
    }

    if (mutated) {
      this.lastUpdatedAt = nowMs;
      this.schedulePersist();
    }

    return this.getSummary(nowMs);
  }

  getSummary(nowMs = this.lastUpdatedAt): ForecastVerificationSummary {
    const grouped = new Map<ForecastVerificationDomain, ForecastLedgerRecord[]>();
    let totalEvaluated = 0;

    for (const r of this.records) {
      const bucket = grouped.get(r.domain);
      if (bucket) bucket.push(r);
      else grouped.set(r.domain, [r]);

      if (typeof r.actual === 'number' && Number.isFinite(r.actual)) {
        totalEvaluated += 1;
      }
    }

    const byDomain: Partial<Record<ForecastVerificationDomain, ForecastDomainAccuracy>> = {};

    for (const [domain, domainRecords] of grouped) {
      const kind = domainRecords[0]!.kind;
      const evaluated = domainRecords.filter(
        (r): r is ForecastLedgerRecord & { actual: number } =>
          typeof r.actual === 'number' && Number.isFinite(r.actual),
      );
      const evaluatedCount = evaluated.length;
      const pendingCount = domainRecords.length - evaluatedCount;

      if (evaluatedCount === 0) {
        byDomain[domain] = {
          domain,
          kind,
          evaluatedCount: 0,
          pendingCount,
        };
        continue;
      }

      const lastEvaluatedAt = evaluated.reduce(
        (maxTs, r) => Math.max(maxTs, r.resolvedAt ?? r.horizonAt),
        0,
      );

      if (kind === 'continuous') {
        let modelErrSum = 0;
        let baseErrSum = 0;
        let hits = 0;

        for (const r of evaluated) {
          const modelErr = Math.abs(r.predicted - r.actual);
          const baseErr = Math.abs(r.naiveBaseline - r.actual);
          modelErrSum += modelErr;
          baseErrSum += baseErr;
          if (
            Math.sign(r.predicted - r.naiveBaseline) === Math.sign(r.actual - r.naiveBaseline) ||
            modelErr < baseErr
          ) {
            hits += 1;
          }
        }

        const modelMae = round4(modelErrSum / evaluatedCount);
        const baselineMae = round4(baseErrSum / evaluatedCount);
        const beatsBaseline = modelMae <= baselineMae;
        const hitRatePct = round1((hits / evaluatedCount) * 100);

        byDomain[domain] = {
          domain,
          kind: 'continuous',
          evaluatedCount,
          pendingCount,
          modelMae,
          baselineMae,
          beatsBaseline,
          hitRatePct,
          lastEvaluatedAt,
        };
      } else {
        let brierSum = 0;
        let baseBrierSum = 0;
        let hits = 0;

        for (const r of evaluated) {
          brierSum += (r.predicted - r.actual) ** 2;
          baseBrierSum += (r.naiveBaseline - r.actual) ** 2;
          if ((r.predicted >= 0.5) === (r.actual >= 0.5)) {
            hits += 1;
          }
        }

        const brierScore = round4(brierSum / evaluatedCount);
        const baselineBrier = round4(baseBrierSum / evaluatedCount);
        const beatsBaseline = brierScore <= baselineBrier;
        const hitRatePct = round1((hits / evaluatedCount) * 100);

        byDomain[domain] = {
          domain,
          kind: 'probability',
          evaluatedCount,
          pendingCount,
          brierScore,
          baselineBrier,
          beatsBaseline,
          hitRatePct,
          lastEvaluatedAt,
        };
      }
    }

    const calibrationSpecs: ReadonlyArray<{ label: string; minPct: number; maxPct: number }> = [
      { label: '0–20%', minPct: 0, maxPct: 20 },
      { label: '20–40%', minPct: 20, maxPct: 40 },
      { label: '40–60%', minPct: 40, maxPct: 60 },
      { label: '60–80%', minPct: 60, maxPct: 80 },
      { label: '80–100%', minPct: 80, maxPct: 100 },
    ];
    const binAccum = calibrationSpecs.map(() => ({ count: 0, predSumPct: 0, actualSumPct: 0 }));
    const evaluatedRows: ForecastAuditRow[] = [];
    const pendingRows: ForecastAuditRow[] = [];

    for (const r of this.records) {
      const hasActual = typeof r.actual === 'number' && Number.isFinite(r.actual);
      if (hasActual) {
        const actual = r.actual!;
        const modelError =
          r.kind === 'probability'
            ? round4((r.predicted - actual) ** 2)
            : round4(Math.abs(r.predicted - actual));
        const baselineError =
          r.kind === 'probability'
            ? round4((r.naiveBaseline - actual) ** 2)
            : round4(Math.abs(r.naiveBaseline - actual));

        if (r.kind === 'probability') {
          const predPct = clamp(r.predicted * 100, 0, 100);
          const idx = Math.min(4, Math.max(0, Math.floor(predPct === 100 ? 4 : predPct / 20)));
          binAccum[idx]!.count += 1;
          binAccum[idx]!.predSumPct += predPct;
          binAccum[idx]!.actualSumPct += clamp(actual * 100, 0, 100);
        }

        evaluatedRows.push({
          id: r.id,
          domain: r.domain,
          targetKey: r.targetKey,
          label: r.label,
          kind: r.kind,
          issuedAt: r.issuedAt,
          horizonAt: r.horizonAt,
          ...(r.resolvedAt !== undefined ? { resolvedAt: r.resolvedAt } : {}),
          predicted: r.predicted,
          naiveBaseline: r.naiveBaseline,
          actual,
          modelError,
          baselineError,
          beatBaseline: modelError <= baselineError,
        });
      } else {
        pendingRows.push({
          id: r.id,
          domain: r.domain,
          targetKey: r.targetKey,
          label: r.label,
          kind: r.kind,
          issuedAt: r.issuedAt,
          horizonAt: r.horizonAt,
          predicted: r.predicted,
          naiveBaseline: r.naiveBaseline,
        });
      }
    }

    const calibrationBins: ForecastCalibrationBin[] = calibrationSpecs.map((spec, idx) => {
      const acc = binAccum[idx]!;
      return {
        bucketLabel: spec.label,
        minPct: spec.minPct,
        maxPct: spec.maxPct,
        count: acc.count,
        avgPredictedPct: acc.count > 0 ? round1(acc.predSumPct / acc.count) : round1((spec.minPct + spec.maxPct) / 2),
        actualHitRatePct: acc.count > 0 ? round1(acc.actualSumPct / acc.count) : 0,
      };
    });

    evaluatedRows.sort(
      (a, b) => (b.resolvedAt ?? b.horizonAt) - (a.resolvedAt ?? a.horizonAt) || b.issuedAt - a.issuedAt,
    );
    pendingRows.sort((a, b) => a.horizonAt - b.horizonAt || b.issuedAt - a.issuedAt);

    return {
      updatedAt: nowMs,
      totalRecorded: this.records.length,
      totalEvaluated,
      byDomain,
      calibrationBins,
      recentEvaluated: evaluatedRows.slice(0, 30),
      upcomingPending: pendingRows.slice(0, 20),
    };
  }
}
