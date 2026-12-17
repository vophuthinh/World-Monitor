import { existsSync, mkdirSync, readFileSync, renameSync, writeFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import type {
  AiForecastsSnapshot,
  ForecastDomainAccuracy,
  ForecastVerificationDomain,
  ForecastVerificationSummary,
  MarketQuote,
  MarketSnapshot,
  PredictionItem,
} from '@shared/types';
import type { SnapshotStore } from '../cache/snapshot-store';
import { getRetainedMarketSnapshot } from '../collectors/markets-crypto';

const HOUR_MS = 3_600_000;
const DAY_MS = 86_400_000;
const MAX_EVALUATED_RECORDS = 1_000;
const MAX_PENDING_RECORDS = 500;
const MIN_PREDICTION_HOLD_BEFORE_SETTLE_MS = 6 * HOUR_MS;

let forecastLedgerTmpSeq = 0;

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
      if (persist) this.persistToDisk();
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
    if (persist) this.persistToDisk();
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
      if (persist) this.persistToDisk();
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

    for (const contract of liveContracts) {
      const slug = normalizeContractSlug(contract.targetKey);

      // 1. Auto-resolve previously recorded contracts (>= 6h after issue) when market reaches near-certain settlement
      if (contract.prob >= 0.985 || contract.prob <= 0.015) {
        const settledOutcome = contract.prob >= 0.985 ? 1 : 0;
        const resolved = this.resolveMatching(
          (r) =>
            r.domain === contract.domain &&
            (r.targetKey === contract.targetKey || normalizeContractSlug(r.targetKey) === slug) &&
            r.issuedAt <= nowMs - MIN_PREDICTION_HOLD_BEFORE_SETTLE_MS,
          settledOutcome,
          nowMs,
          false,
        );
        if (resolved > 0) mutated = true;
      }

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

    if (vniIsFresh && vni && rawMarkets) {
      const resolvedVni = this.resolveMatching(
        (r) => r.domain === 'vn_market_5d' && r.targetKey === 'VN-Index' && nowMs >= r.horizonAt,
        vni.price,
        nowMs,
        false,
      );
      if (resolvedVni > 0) mutated = true;

      const predicted5d = computeVnIndex5dMomentumForecast(vni, rawMarkets);
      const insertedVni = this.upsertRecord(
        {
          domain: 'vn_market_5d',
          targetKey: 'VN-Index',
          label: 'VN-Index 5-Day Momentum vs Persistence',
          kind: 'continuous',
          issuedAt: nowMs,
          horizonAt: nowMs + 5 * DAY_MS,
          predicted: predicted5d,
          naiveBaseline: Number(vni.price.toFixed(2)),
        },
        false,
      );
      if (insertedVni) mutated = true;
    }

    if (mutated) {
      this.lastUpdatedAt = nowMs;
      this.persistToDisk();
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

    return {
      updatedAt: nowMs,
      totalRecorded: this.records.length,
      totalEvaluated,
      byDomain,
    };
  }
}
