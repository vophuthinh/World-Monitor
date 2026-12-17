import { existsSync, mkdirSync, readFileSync, renameSync, writeFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { evaluateInvestmentCompass, evaluateMacroHealth } from '@shared/macro-health';
import type {
  AiForecastsSnapshot,
  MacroCountryIndicator,
  MacroImpactTag,
  MarketSnapshot,
  NewsItem,
  PortWatchSnapshot,
  PredictionItem,
  PredictionShiftItem,
  SectorSignalPulse,
  TechCyberSnapshot,
  VietnamEnvSnapshot,
  VnSectorId,
  WorkstationDelta24h,
  WorkstationSignalSnapshot,
} from '@shared/types';
import {
  MACRO_IMPACT_TAGS,
  VN_SECTOR_IDS,
  VN_TICKER_SECTOR_MAP,
  classifyHeadlineSignals,
} from '@shared/vn-ticker-tags';
import type { SnapshotStore } from '../cache/snapshot-store';
import { getRetainedMarketSnapshot } from '../collectors/markets-crypto';
import type { RegimeHistoryLedger } from './regime-ledger';

const HOUR_MS = 3_600_000;
const DAY_MS = 86_400_000;
const MAX_HOURLY_BUCKETS = 168; // 7 days of hourly buckets
const MAX_DAILY_BUCKETS = 83; // + 83 daily buckets = 90 days max total
const ROLLING_Z_WINDOW_MS = 14 * DAY_MS;
const PREDICTION_RETENTION_MS = 48 * HOUR_MS;
const MAX_TRACKED_PREDICTIONS = 300;
const MIN_PERSIST_THROTTLE_MS = 30_000;

let signalLedgerTmpSeq = 0;

function round2(value: number): number {
  if (!Number.isFinite(value)) return 0;
  const r = Number(value.toFixed(2));
  return Object.is(r, -0) ? 0 : r;
}

function formatIctDate(tsMs: number): string {
  return new Date(tsMs + 7 * HOUR_MS).toISOString().slice(0, 10);
}

export interface HourlySignalBucket {
  hourStart: number;
  observedAt: number;
  sectorMentions24h: Partial<Record<VnSectorId, number>>;
  sectorSentiment24h: Partial<Record<VnSectorId, number>>;
  impactMentions24h: Partial<Record<MacroImpactTag, number>>;
  vnIndexPrice?: number;
  usdVndPrice?: number;
  compassScore?: number;
  vnMacroScore?: number;
  portWatchTradeDeltaPct?: number;
  spillingDams: string[];
  activeKevCount: number;
  emergingStoryCount: number;
}

export interface DailySignalBucket {
  date: string; // YYYY-MM-DD (ICT)
  sampleCount: number;
  observedAt: number;
  sectorMentions24h: Partial<Record<VnSectorId, number>>;
  sectorSentiment24h: Partial<Record<VnSectorId, number>>;
  impactMentions24h: Partial<Record<MacroImpactTag, number>>;
  vnIndexPrice?: number;
  usdVndPrice?: number;
  compassScore?: number;
  vnMacroScore?: number;
  portWatchTradeDeltaPct?: number;
  spillingDams: string[];
  activeKevCount: number;
  emergingStoryCount: number;
}

interface PredictionProbPoint {
  hourStart: number;
  ts: number;
  probPct: number;
}

interface TrackedPredictionSeries {
  id: string;
  source: 'polymarket' | 'kalshi' | 'manifold' | 'metaculus';
  title: string;
  titleVi?: string;
  url?: string;
  lastSeenAt: number;
  points: PredictionProbPoint[];
}

interface PersistedSignalLedgerPayload {
  version: 1;
  hourlyBuckets: HourlySignalBucket[];
  dailyBuckets: DailySignalBucket[];
  predictions: Record<string, TrackedPredictionSeries>;
  latestSnapshot?: WorkstationSignalSnapshot;
}

interface ReferencePointState {
  vnIndexPrice?: number;
  usdVndPrice?: number;
  compassScore?: number;
  vnMacroScore?: number;
  spillingDams?: string[];
}

/**
 * Numerically stable Welford rolling Z-score.
 * - Returns `0` when `< 7` finite history samples exist or `current` is non-finite.
 * - Zero/near-zero variance (`std < 1e-6`) returns `0`: a flat history (e.g. all zeros in a sparse count) says nothing about a first non-zero value.
 * - Clamps normal Z-scores to `[-4, 4]` rounded to 2 decimals. Never returns `NaN` or `Infinity`.
 */
const MIN_ZSCORE_SAMPLES = 7;

export function computeRollingZScore(current: number, history: readonly number[]): number {
  if (!Number.isFinite(current)) return 0;

  let count = 0;
  let mean = 0;
  let m2 = 0;
  for (const x of history) {
    if (!Number.isFinite(x)) continue;
    count += 1;
    const delta = x - mean;
    mean += delta / count;
    const delta2 = x - mean;
    m2 += delta * delta2;
  }

  if (count < MIN_ZSCORE_SAMPLES) return 0;

  const variance = m2 / (count - 1);
  const std = variance > 0 ? Math.sqrt(variance) : 0;
  if (!Number.isFinite(std) || std < 1e-6) return 0;

  const rawZ = (current - mean) / std;
  if (!Number.isFinite(rawZ)) return 0;
  const clamped = Math.max(-4, Math.min(4, rawZ));
  return round2(clamped);
}

export function computeWorkstationDelta(params: {
  currentVnIndexPrice?: number;
  currentVnIndexChange24hPct?: number | null;
  currentUsdVndPrice?: number;
  currentUsdVndChange24hPct?: number | null;
  currentCompassScore?: number;
  currentVnMacroScore?: number;
  portWatchTradeDeltaPct?: number;
  currentSpillingDams: readonly string[];
  activeKevCount: number;
  emergingStoryCount: number;
  ref24h?: ReferencePointState;
  fallbackSpillingDams?: readonly string[];
}): WorkstationDelta24h {
  const {
    currentVnIndexPrice,
    currentVnIndexChange24hPct,
    currentUsdVndPrice,
    currentUsdVndChange24hPct,
    currentCompassScore,
    currentVnMacroScore,
    portWatchTradeDeltaPct,
    currentSpillingDams,
    activeKevCount,
    emergingStoryCount,
    ref24h,
    fallbackSpillingDams,
  } = params;

  let vnIndexChangePct: number | undefined;
  if (
    typeof currentVnIndexPrice === 'number' &&
    Number.isFinite(currentVnIndexPrice) &&
    currentVnIndexPrice > 0 &&
    typeof ref24h?.vnIndexPrice === 'number' &&
    Number.isFinite(ref24h.vnIndexPrice) &&
    ref24h.vnIndexPrice > 0
  ) {
    vnIndexChangePct = round2(((currentVnIndexPrice - ref24h.vnIndexPrice) / ref24h.vnIndexPrice) * 100);
  } else if (typeof currentVnIndexChange24hPct === 'number' && Number.isFinite(currentVnIndexChange24hPct)) {
    vnIndexChangePct = round2(currentVnIndexChange24hPct);
  }

  let usdVndChangePct: number | undefined;
  if (
    typeof currentUsdVndPrice === 'number' &&
    Number.isFinite(currentUsdVndPrice) &&
    currentUsdVndPrice > 0 &&
    typeof ref24h?.usdVndPrice === 'number' &&
    Number.isFinite(ref24h.usdVndPrice) &&
    ref24h.usdVndPrice > 0
  ) {
    usdVndChangePct = round2(((currentUsdVndPrice - ref24h.usdVndPrice) / ref24h.usdVndPrice) * 100);
  } else if (typeof currentUsdVndChange24hPct === 'number' && Number.isFinite(currentUsdVndChange24hPct)) {
    usdVndChangePct = round2(currentUsdVndChange24hPct);
  }

  const compassScoreDelta =
    typeof currentCompassScore === 'number' &&
    Number.isFinite(currentCompassScore) &&
    typeof ref24h?.compassScore === 'number' &&
    Number.isFinite(ref24h.compassScore)
      ? round2(currentCompassScore - ref24h.compassScore)
      : undefined;

  const vnMacroScoreDelta =
    typeof currentVnMacroScore === 'number' &&
    Number.isFinite(currentVnMacroScore) &&
    typeof ref24h?.vnMacroScore === 'number' &&
    Number.isFinite(ref24h.vnMacroScore)
      ? round2(currentVnMacroScore - ref24h.vnMacroScore)
      : undefined;

  const priorDams = ref24h?.spillingDams ?? fallbackSpillingDams;
  const newlySpillingDams = priorDams
    ? (() => {
        const priorSet = new Set(priorDams);
        return currentSpillingDams.filter((name) => !priorSet.has(name));
      })()
    : [];

  return {
    ...(vnIndexChangePct !== undefined ? { vnIndexChangePct } : {}),
    ...(usdVndChangePct !== undefined ? { usdVndChangePct } : {}),
    ...(compassScoreDelta !== undefined ? { compassScoreDelta } : {}),
    ...(vnMacroScoreDelta !== undefined ? { vnMacroScoreDelta } : {}),
    ...(typeof portWatchTradeDeltaPct === 'number' && Number.isFinite(portWatchTradeDeltaPct)
      ? { portWatchTradeDeltaPct: round2(portWatchTradeDeltaPct) }
      : {}),
    spillingDamCount: currentSpillingDams.length,
    newlySpillingDams,
    activeKevCount,
    emergingStoryCount,
  };
}

function countActiveKevItems(techCyber: TechCyberSnapshot | null | undefined): number {
  if (!techCyber?.items || techCyber.items.length === 0) return 0;
  const kevKeys = new Set<string>();
  for (const item of techCyber.items) {
    const inKev =
      item.id.startsWith('cisa-kev:') ||
      /cisa\s*kev/i.test(item.source) ||
      (item as { inCisaKev?: boolean }).inCisaKev === true;
    if (inKev) {
      kevKeys.add(item.cveId?.trim().toUpperCase() || item.id);
    }
  }
  return kevKeys.size;
}

export class SignalHistoryLedger {
  private readonly filePath: string;
  private hourlyBuckets: HourlySignalBucket[] = [];
  private dailyBuckets: DailySignalBucket[] = [];
  private predictions = new Map<string, TrackedPredictionSeries>();
  private latestSnapshot: WorkstationSignalSnapshot | undefined;
  private dirty = false;
  private lastPersistedWallMs = 0;
  private lastPersistedLogicalMs = 0;

  constructor(cacheDir: string) {
    this.filePath = resolve(cacheDir, 'signal-ledger.json');
    this.loadFromDisk();
  }

  private loadFromDisk(): void {
    try {
      if (!existsSync(this.filePath)) return;
      const parsed = JSON.parse(readFileSync(this.filePath, 'utf8')) as Partial<PersistedSignalLedgerPayload>;
      if (!parsed || parsed.version !== 1) return;

      if (Array.isArray(parsed.hourlyBuckets)) {
        this.hourlyBuckets = parsed.hourlyBuckets
          .filter(
            (b): b is HourlySignalBucket =>
              Boolean(b && typeof b.hourStart === 'number' && Number.isFinite(b.hourStart)),
          )
          .sort((a, b) => a.hourStart - b.hourStart)
          .slice(-MAX_HOURLY_BUCKETS);
      }

      if (Array.isArray(parsed.dailyBuckets)) {
        this.dailyBuckets = parsed.dailyBuckets
          .filter(
            (b): b is DailySignalBucket =>
              Boolean(b && typeof b.date === 'string' && typeof b.sampleCount === 'number' && b.sampleCount > 0),
          )
          .sort((a, b) => a.date.localeCompare(b.date))
          .slice(-MAX_DAILY_BUCKETS);
      }

      if (parsed.predictions && typeof parsed.predictions === 'object') {
        for (const [key, series] of Object.entries(parsed.predictions)) {
          if (
            series &&
            typeof series.id === 'string' &&
            typeof series.source === 'string' &&
            Array.isArray(series.points)
          ) {
            this.predictions.set(key, {
              ...series,
              points: series.points
                .filter(
                  (pt): pt is PredictionProbPoint =>
                    Boolean(
                      pt &&
                        typeof pt.hourStart === 'number' &&
                        typeof pt.ts === 'number' &&
                        typeof pt.probPct === 'number' &&
                        Number.isFinite(pt.probPct),
                    ),
                )
                .sort((a, b) => a.hourStart - b.hourStart)
                .slice(-49),
            });
          }
        }
      }

      if (parsed.latestSnapshot && typeof parsed.latestSnapshot.updatedAt === 'number') {
        this.latestSnapshot = parsed.latestSnapshot;
        this.lastPersistedLogicalMs = parsed.latestSnapshot.updatedAt;
      }
      this.lastPersistedWallMs = Date.now();
    } catch {
      this.hourlyBuckets = [];
      this.dailyBuckets = [];
      this.predictions.clear();
      this.latestSnapshot = undefined;
    }
  }

  persistToDisk(logicalNowMs = this.latestSnapshot?.updatedAt ?? Date.now()): void {
    try {
      mkdirSync(dirname(this.filePath), { recursive: true });
      const predictionsObj: Record<string, TrackedPredictionSeries> = {};
      for (const [key, value] of this.predictions) {
        predictionsObj[key] = value;
      }
      const payload: PersistedSignalLedgerPayload = {
        version: 1,
        hourlyBuckets: this.hourlyBuckets,
        dailyBuckets: this.dailyBuckets,
        predictions: predictionsObj,
        ...(this.latestSnapshot ? { latestSnapshot: this.latestSnapshot } : {}),
      };
      const tmpPath = `${this.filePath}.${process.pid}.${Date.now()}.${++signalLedgerTmpSeq}.tmp`;
      writeFileSync(tmpPath, JSON.stringify(payload), 'utf8');
      renameSync(tmpPath, this.filePath);
      this.dirty = false;
      this.lastPersistedWallMs = Date.now();
      this.lastPersistedLogicalMs = logicalNowMs;
    } catch {
      // Non-fatal disk write error
    }
  }

  flush(): void {
    if (this.dirty || !existsSync(this.filePath)) {
      this.persistToDisk();
    }
  }

  getLatestSnapshot(): WorkstationSignalSnapshot | undefined {
    return this.latestSnapshot;
  }

  getBucketCounts(): { hourly: number; daily: number; total: number } {
    return {
      hourly: this.hourlyBuckets.length,
      daily: this.dailyBuckets.length,
      total: this.hourlyBuckets.length + this.dailyBuckets.length,
    };
  }

  private mergeHourlyIntoDaily(bucket: HourlySignalBucket): void {
    const date = formatIctDate(bucket.hourStart);
    const existingIdx = this.dailyBuckets.findIndex((d) => d.date === date);

    if (existingIdx < 0) {
      this.dailyBuckets.push({
        date,
        sampleCount: 1,
        observedAt: bucket.observedAt,
        sectorMentions24h: { ...bucket.sectorMentions24h },
        sectorSentiment24h: { ...bucket.sectorSentiment24h },
        impactMentions24h: { ...bucket.impactMentions24h },
        ...(bucket.vnIndexPrice !== undefined ? { vnIndexPrice: bucket.vnIndexPrice } : {}),
        ...(bucket.usdVndPrice !== undefined ? { usdVndPrice: bucket.usdVndPrice } : {}),
        ...(bucket.compassScore !== undefined ? { compassScore: bucket.compassScore } : {}),
        ...(bucket.vnMacroScore !== undefined ? { vnMacroScore: bucket.vnMacroScore } : {}),
        ...(bucket.portWatchTradeDeltaPct !== undefined
          ? { portWatchTradeDeltaPct: bucket.portWatchTradeDeltaPct }
          : {}),
        spillingDams: [...bucket.spillingDams],
        activeKevCount: bucket.activeKevCount,
        emergingStoryCount: bucket.emergingStoryCount,
      });
      this.dailyBuckets.sort((a, b) => a.date.localeCompare(b.date));
      return;
    }

    const daily = this.dailyBuckets[existingIdx]!;
    const nextCount = daily.sampleCount + 1;

    for (const sector of VN_SECTOR_IDS) {
      const prevVal = daily.sectorMentions24h[sector] ?? 0;
      const addVal = bucket.sectorMentions24h[sector] ?? 0;
      const avg = round2((prevVal * daily.sampleCount + addVal) / nextCount);
      if (avg > 0) daily.sectorMentions24h[sector] = avg;

      const prevSent = daily.sectorSentiment24h[sector] ?? 0;
      const addSent = bucket.sectorSentiment24h[sector] ?? 0;
      const avgSent = round2((prevSent * daily.sampleCount + addSent) / nextCount);
      if (avgSent !== 0) daily.sectorSentiment24h[sector] = avgSent;
    }

    for (const tag of MACRO_IMPACT_TAGS) {
      const prevVal = daily.impactMentions24h[tag] ?? 0;
      const addVal = bucket.impactMentions24h[tag] ?? 0;
      const avg = round2((prevVal * daily.sampleCount + addVal) / nextCount);
      if (avg > 0) daily.impactMentions24h[tag] = avg;
    }

    daily.sampleCount = nextCount;
    if (bucket.observedAt >= daily.observedAt) {
      daily.observedAt = bucket.observedAt;
      if (bucket.vnIndexPrice !== undefined) daily.vnIndexPrice = bucket.vnIndexPrice;
      if (bucket.usdVndPrice !== undefined) daily.usdVndPrice = bucket.usdVndPrice;
      if (bucket.compassScore !== undefined) daily.compassScore = bucket.compassScore;
      if (bucket.vnMacroScore !== undefined) daily.vnMacroScore = bucket.vnMacroScore;
      if (bucket.portWatchTradeDeltaPct !== undefined) {
        daily.portWatchTradeDeltaPct = bucket.portWatchTradeDeltaPct;
      }
      daily.spillingDams = [...new Set([...daily.spillingDams, ...bucket.spillingDams])];
      daily.activeKevCount = Math.max(daily.activeKevCount, bucket.activeKevCount);
      daily.emergingStoryCount = Math.max(daily.emergingStoryCount, bucket.emergingStoryCount);
    }
  }

  private compactBuckets(currentHourStart: number): boolean {
    const hourlyCutoff = currentHourStart - MAX_HOURLY_BUCKETS * HOUR_MS;
    const keepHourly: HourlySignalBucket[] = [];
    let compacted = false;

    for (const b of this.hourlyBuckets) {
      if (b.hourStart <= hourlyCutoff) {
        this.mergeHourlyIntoDaily(b);
        compacted = true;
      } else {
        keepHourly.push(b);
      }
    }

    keepHourly.sort((a, b) => a.hourStart - b.hourStart);
    while (keepHourly.length > MAX_HOURLY_BUCKETS) {
      const oldest = keepHourly.shift()!;
      this.mergeHourlyIntoDaily(oldest);
      compacted = true;
    }

    this.hourlyBuckets = keepHourly;
    if (this.dailyBuckets.length > MAX_DAILY_BUCKETS) {
      this.dailyBuckets = this.dailyBuckets.slice(-MAX_DAILY_BUCKETS);
      compacted = true;
    }

    return compacted;
  }

  private getHistoricalSeries<K extends string>(
    currentHourStart: number,
    nowMs: number,
    key: K,
    pickDaily: (b: DailySignalBucket) => Partial<Record<K, number>>,
    pickHourly: (b: HourlySignalBucket) => Partial<Record<K, number>>,
  ): number[] {
    const windowCutoffMs = nowMs - ROLLING_Z_WINDOW_MS;
    const windowCutoffDate = formatIctDate(windowCutoffMs);

    const recent: number[] = [];
    for (const d of this.dailyBuckets) {
      if (d.date >= windowCutoffDate) {
        recent.push(pickDaily(d)[key] ?? 0);
      }
    }
    for (const h of this.hourlyBuckets) {
      if (h.hourStart < currentHourStart && h.hourStart >= windowCutoffMs) {
        recent.push(pickHourly(h)[key] ?? 0);
      }
    }

    if (recent.length >= 4) return recent;

    // Fallback after extended downtime if <4 buckets fall inside the 14d window
    const fallback: number[] = [];
    for (const d of this.dailyBuckets) {
      fallback.push(pickDaily(d)[key] ?? 0);
    }
    for (const h of this.hourlyBuckets) {
      if (h.hourStart < currentHourStart) {
        fallback.push(pickHourly(h)[key] ?? 0);
      }
    }
    return fallback.slice(-14);
  }

  private find24hReferenceState(
    currentHourStart: number,
    nowMs: number,
    regimeLedger?: RegimeHistoryLedger,
  ): { ref24h?: ReferencePointState; fallbackSpillingDams?: string[] } {
    const targetAgeMs = 24 * HOUR_MS;
    const minAgeMs = 18 * HOUR_MS;

    type Candidate = { ts: number; state: ReferencePointState };
    const candidates: Candidate[] = [];
    let oldestPriorBucketDams: string[] | undefined;

    for (const d of this.dailyBuckets) {
      candidates.push({
        ts: d.observedAt,
        state: {
          vnIndexPrice: d.vnIndexPrice,
          usdVndPrice: d.usdVndPrice,
          compassScore: d.compassScore,
          vnMacroScore: d.vnMacroScore,
          spillingDams: d.spillingDams,
        },
      });
      if (!oldestPriorBucketDams) oldestPriorBucketDams = d.spillingDams;
    }

    for (const h of this.hourlyBuckets) {
      if (h.hourStart >= currentHourStart) continue;
      candidates.push({
        ts: h.observedAt,
        state: {
          vnIndexPrice: h.vnIndexPrice,
          usdVndPrice: h.usdVndPrice,
          compassScore: h.compassScore,
          vnMacroScore: h.vnMacroScore,
          spillingDams: h.spillingDams,
        },
      });
      if (!oldestPriorBucketDams) oldestPriorBucketDams = h.spillingDams;
    }

    let bestBucket: Candidate | undefined;
    let bestDist = Number.POSITIVE_INFINITY;
    for (const c of candidates) {
      const age = nowMs - c.ts;
      if (age < minAgeMs) continue;
      const dist = Math.abs(age - targetAgeMs);
      if (dist < bestDist) {
        bestDist = dist;
        bestBucket = c;
      }
    }

    const ref: ReferencePointState = bestBucket ? { ...bestBucket.state } : {};

    if (regimeLedger) {
      const todayStr = formatIctDate(nowMs);
      const priorRegimes = regimeLedger
        .getHistory()
        .filter((pt) => pt.date < todayStr)
        .sort((a, b) => b.date.localeCompare(a.date));
      const prevRegime = priorRegimes[0];
      if (prevRegime) {
        if (ref.compassScore === undefined) ref.compassScore = prevRegime.compassScore;
        if (ref.vnMacroScore === undefined && prevRegime.vnMacroScore !== undefined) {
          ref.vnMacroScore = prevRegime.vnMacroScore;
        }
        if (ref.vnIndexPrice === undefined && prevRegime.vnIndexPrice !== undefined) {
          ref.vnIndexPrice = prevRegime.vnIndexPrice;
        }
      }
    }

    const hasRef =
      ref.vnIndexPrice !== undefined ||
      ref.usdVndPrice !== undefined ||
      ref.compassScore !== undefined ||
      ref.vnMacroScore !== undefined ||
      ref.spillingDams !== undefined;

    return {
      ...(hasRef ? { ref24h: ref } : {}),
      ...(oldestPriorBucketDams ? { fallbackSpillingDams: oldestPriorBucketDams } : {}),
    };
  }

  private updatePredictionsAndComputeShifts(
    store: SnapshotStore,
    currentHourStart: number,
    nowMs: number,
  ): PredictionShiftItem[] {
    const polyItems = store.get<PredictionItem[]>('polymarket', nowMs) ?? [];
    const aiMarkets = store.get<AiForecastsSnapshot>('ai-forecasts', nowMs)?.markets ?? [];

    const activeContracts: Array<{
      key: string;
      id: string;
      source: 'polymarket' | 'kalshi' | 'manifold' | 'metaculus';
      title: string;
      titleVi?: string;
      probPct: number;
      url?: string;
    }> = [];

    const seenPolySlugs = new Set<string>();
    for (const item of polyItems) {
      if (!item?.id || !Number.isFinite(item.yesPercent)) continue;
      const slug = item.id.replace(/^polymarket:/, '');
      seenPolySlugs.add(slug);
      activeContracts.push({
        key: `polymarket:${slug}`,
        id: item.id,
        source: 'polymarket',
        title: item.title,
        titleVi: item.titleVi,
        probPct: round2(Math.max(0, Math.min(100, item.yesPercent))),
        url: item.url,
      });
    }

    for (const item of aiMarkets) {
      if (!item?.id || !Number.isFinite(item.prob)) continue;
      if (item.source === 'polymarket') {
        const slug = item.id.replace(/^polymarket:/, '');
        if (seenPolySlugs.has(slug)) continue;
        seenPolySlugs.add(slug);
      }
      const probPct = round2(Math.max(0, Math.min(100, item.prob * 100)));
      activeContracts.push({
        key: `${item.source}:${item.id}`,
        id: item.id,
        source: item.source,
        title: item.title,
        titleVi: item.titleVi,
        probPct,
        url: item.url,
      });
    }

    const cutoffHour = currentHourStart - PREDICTION_RETENTION_MS;
    const shifts: PredictionShiftItem[] = [];

    for (const contract of activeContracts.slice(0, MAX_TRACKED_PREDICTIONS)) {
      let tracked = this.predictions.get(contract.key);
      if (!tracked) {
        tracked = {
          id: contract.id,
          source: contract.source,
          title: contract.title,
          ...(contract.titleVi ? { titleVi: contract.titleVi } : {}),
          ...(contract.url ? { url: contract.url } : {}),
          lastSeenAt: nowMs,
          points: [],
        };
        this.predictions.set(contract.key, tracked);
      } else {
        tracked.id = contract.id;
        tracked.title = contract.title;
        if (contract.titleVi) tracked.titleVi = contract.titleVi;
        if (contract.url) tracked.url = contract.url;
        tracked.lastSeenAt = nowMs;
      }

      // Compute shifts strictly against prior points BEFORE overwriting current hour point
      const findShift = (minAgeMs: number, targetAgeMs: number): number | undefined => {
        let bestPt: PredictionProbPoint | undefined;
        let bestDist = Number.POSITIVE_INFINITY;
        for (const pt of tracked!.points) {
          const age = nowMs - pt.ts;
          if (age < minAgeMs) continue;
          const dist = Math.abs(age - targetAgeMs);
          if (dist < bestDist) {
            bestDist = dist;
            bestPt = pt;
          }
        }
        return bestPt ? round2(contract.probPct - bestPt.probPct) : undefined;
      };

      const delta6hPct = findShift(5 * HOUR_MS, 6 * HOUR_MS);
      const delta24hPct = findShift(20 * HOUR_MS, 24 * HOUR_MS);

      const existingHourPt = tracked.points.find((pt) => pt.hourStart === currentHourStart);
      if (existingHourPt) {
        existingHourPt.probPct = contract.probPct;
        existingHourPt.ts = nowMs;
      } else {
        tracked.points.push({
          hourStart: currentHourStart,
          ts: nowMs,
          probPct: contract.probPct,
        });
        tracked.points.sort((a, b) => a.hourStart - b.hourStart);
      }

      tracked.points = tracked.points
        .filter((pt) => pt.hourStart >= cutoffHour)
        .slice(-49);

      shifts.push({
        id: contract.id,
        source: contract.source,
        title: contract.title,
        ...(contract.titleVi ? { titleVi: contract.titleVi } : {}),
        currentProbPct: contract.probPct,
        ...(delta6hPct !== undefined ? { delta6hPct } : {}),
        ...(delta24hPct !== undefined ? { delta24hPct } : {}),
        ...(contract.url ? { url: contract.url } : {}),
      });
    }

    // Prune stale contracts (>48h unseen) and bound map size to <= 300
    const staleCutoffMs = nowMs - PREDICTION_RETENTION_MS;
    for (const [key, series] of this.predictions) {
      if (series.lastSeenAt < staleCutoffMs) {
        this.predictions.delete(key);
      }
    }
    if (this.predictions.size > MAX_TRACKED_PREDICTIONS) {
      const sortedEntries = [...this.predictions.entries()].sort(
        (a, b) => b[1].lastSeenAt - a[1].lastSeenAt,
      );
      this.predictions = new Map(sortedEntries.slice(0, MAX_TRACKED_PREDICTIONS));
    }

    shifts.sort((a, b) => {
      const maxA = Math.max(Math.abs(a.delta24hPct ?? 0), Math.abs(a.delta6hPct ?? 0));
      const maxB = Math.max(Math.abs(b.delta24hPct ?? 0), Math.abs(b.delta6hPct ?? 0));
      return maxB - maxA;
    });

    return shifts;
  }

  ingestStoreSnapshot(
    store: SnapshotStore,
    unifiedNews: readonly NewsItem[],
    regimeLedger?: RegimeHistoryLedger,
    nowMs = Date.now(),
  ): WorkstationSignalSnapshot {
    const currentHourStart = Math.floor(nowMs / HOUR_MS) * HOUR_MS;
    const rawNews =
      unifiedNews.length > 0 ? unifiedNews : (store.get<NewsItem[]>('rss-news', nowMs) ?? []);

    const cutoff24h = nowMs - 24 * HOUR_MS;
    const futureSkewCap = nowMs + 6 * HOUR_MS;
    const seenNewsIds = new Set<string>();
    const news24h: NewsItem[] = [];
    for (const item of rawNews) {
      if (!item || seenNewsIds.has(item.id)) continue;
      seenNewsIds.add(item.id);
      if (
        Number.isFinite(item.publishedAt) &&
        item.publishedAt >= cutoff24h &&
        item.publishedAt <= futureSkewCap
      ) {
        news24h.push(item);
      }
    }

    const sectorMentionCounts: Record<VnSectorId, number> = {
      banking: 0,
      securities: 0,
      real_estate: 0,
      industrial_parks: 0,
      steel_materials: 0,
      oil_gas: 0,
      power_utilities: 0,
      ports_logistics: 0,
      tech_telecom: 0,
      retail_consumer: 0,
      export_agri: 0,
    };
    const sectorSentimentSums: Record<VnSectorId, number> = { ...sectorMentionCounts };
    const sectorEmergingCounts: Record<VnSectorId, number> = { ...sectorMentionCounts };
    const sectorTickerFreq = new Map<VnSectorId, Map<string, number>>();
    for (const sector of VN_SECTOR_IDS) {
      sectorTickerFreq.set(sector, new Map());
    }

    const impactCounts: Record<MacroImpactTag, number> = {
      rates: 0,
      fx: 0,
      cpi_fuel: 0,
      trade_tariff: 0,
      cyber_breach: 0,
      policy_reg: 0,
      semi_ai: 0,
      geopolitics: 0,
    };

    let emergingStoryCount = 0;

    for (const item of news24h) {
      const isEmerging = item.lifecycle === 'emerging';
      if (isEmerging) emergingStoryCount += 1;

      const needsFallback =
        item.sectors === undefined ||
        item.tickers === undefined ||
        item.sentimentScore === undefined ||
        item.impactTags === undefined;
      const fallback = needsFallback
        ? classifyHeadlineSignals(`${item.title} ${item.titleVi ?? ''}`)
        : null;

      const tickers = item.tickers ?? fallback?.tickers ?? [];
      const sectors = item.sectors ?? fallback?.sectors ?? [];
      const sentiment =
        typeof item.sentimentScore === 'number' && Number.isFinite(item.sentimentScore)
          ? item.sentimentScore
          : (fallback?.sentimentScore ?? 0);
      const impactTags = item.impactTags ?? fallback?.impactTags ?? [];

      const uniqueSectors = new Set<VnSectorId>(sectors);
      for (const sector of uniqueSectors) {
        if (!Object.hasOwn(sectorMentionCounts, sector)) continue;
        sectorMentionCounts[sector] += 1;
        sectorSentimentSums[sector] += sentiment;
        if (isEmerging) sectorEmergingCounts[sector] += 1;

        const freqMap = sectorTickerFreq.get(sector)!;
        for (const ticker of tickers) {
          const mappedSector = VN_TICKER_SECTOR_MAP[ticker];
          if (!mappedSector || mappedSector === sector) {
            freqMap.set(ticker, (freqMap.get(ticker) ?? 0) + 1);
          }
        }
      }

      const uniqueTags = new Set<MacroImpactTag>(impactTags);
      for (const tag of uniqueTags) {
        if (Object.hasOwn(impactCounts, tag)) {
          impactCounts[tag] += 1;
        }
      }
    }

    // Extract current physical & market indicators from store
    const rawMarkets =
      getRetainedMarketSnapshot(store, nowMs) ?? store.get<MarketSnapshot>('markets-crypto', nowMs);
    const vniQuote = rawMarkets?.quotes.find((q) => q.symbol === 'VN-Index');
    const fxQuote = rawMarkets?.quotes.find((q) => q.symbol === 'USD/VND');
    const currentVnIndexPrice =
      vniQuote && Number.isFinite(vniQuote.price) && vniQuote.price > 0 ? vniQuote.price : undefined;
    const currentUsdVndPrice =
      fxQuote && Number.isFinite(fxQuote.price) && fxQuote.price > 0 ? fxQuote.price : undefined;

    let currentVnMacroScore: number | undefined;
    let currentCompassScore: number | undefined;
    if (rawMarkets) {
      const macro =
        store.get<MacroCountryIndicator[]>('macro-worldbank', nowMs) ?? rawMarkets.macro ?? [];
      const preds = store.get<PredictionItem[]>('polymarket', nowMs) ?? [];
      const fullSnap: MarketSnapshot = { ...rawMarkets, macro };
      const health = evaluateMacroHealth(fullSnap, preds, nowMs);
      if (health.vn) currentVnMacroScore = health.vn.compositeScore;
      if (rawMarkets.quotes.length > 0) {
        const compass = evaluateInvestmentCompass(fullSnap, preds, nowMs, health);
        if (compass) currentCompassScore = compass.riskAppetiteScore;
      }
    }
    if (regimeLedger && (currentCompassScore === undefined || currentVnMacroScore === undefined)) {
      const todayStr = formatIctDate(nowMs);
      const todayEntry = regimeLedger.getHistory().find((e) => e.date === todayStr);
      if (todayEntry) {
        currentCompassScore ??= todayEntry.compassScore;
        currentVnMacroScore ??= todayEntry.vnMacroScore;
      }
    }

    const portWatch = store.get<PortWatchSnapshot>('imf-portwatch', nowMs);
    const portWatchTradeDeltaPct = portWatch?.vnTradeNowcast?.tradeDeltaPct;

    const vietnamEnv = store.get<VietnamEnvSnapshot>('vietnam-env', nowMs);
    const currentSpillingDams = [
      ...new Set(
        (vietnamEnv?.reservoirs ?? [])
          .filter((r) => r.isSpilling)
          .map((r) => r.name.trim())
          .filter(Boolean),
      ),
    ];

    const techCyber = store.get<TechCyberSnapshot>('tech-cyber', nowMs);
    const activeKevCount = countActiveKevItems(techCyber);

    // Compute Z-scores against historical buckets strictly prior to currentHourStart
    const sectorPulses: SectorSignalPulse[] = VN_SECTOR_IDS.map((sector) => {
      const mentionCount24h = sectorMentionCounts[sector];
      const history = this.getHistoricalSeries(
        currentHourStart,
        nowMs,
        sector,
        (d) => d.sectorMentions24h,
        (h) => h.sectorMentions24h,
      );
      const mentionZScore = computeRollingZScore(mentionCount24h, history);
      const netSentiment =
        mentionCount24h > 0 ? round2(sectorSentimentSums[sector] / mentionCount24h) : 0;
      const topTickers = [...(sectorTickerFreq.get(sector)?.entries() ?? [])]
        .sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0]))
        .slice(0, 5)
        .map(([ticker]) => ticker);

      return {
        sector,
        mentionCount24h,
        mentionZScore,
        netSentiment,
        topTickers,
        emergingStories: sectorEmergingCounts[sector],
      };
    }).sort(
      (a, b) =>
        b.mentionZScore - a.mentionZScore ||
        b.mentionCount24h - a.mentionCount24h ||
        a.sector.localeCompare(b.sector),
    );

    const impactTagZScores: Partial<Record<MacroImpactTag, number>> = {};
    for (const tag of MACRO_IMPACT_TAGS) {
      const history = this.getHistoricalSeries(
        currentHourStart,
        nowMs,
        tag,
        (d) => d.impactMentions24h,
        (h) => h.impactMentions24h,
      );
      impactTagZScores[tag] = computeRollingZScore(impactCounts[tag], history);
    }

    const predictionShifts = this.updatePredictionsAndComputeShifts(store, currentHourStart, nowMs);

    const { ref24h, fallbackSpillingDams } = this.find24hReferenceState(
      currentHourStart,
      nowMs,
      regimeLedger,
    );
    const delta24h = computeWorkstationDelta({
      currentVnIndexPrice,
      currentVnIndexChange24hPct: vniQuote?.changePercent24h,
      currentUsdVndPrice,
      currentUsdVndChange24hPct: fxQuote?.changePercent24h,
      currentCompassScore,
      currentVnMacroScore,
      portWatchTradeDeltaPct,
      currentSpillingDams,
      activeKevCount,
      emergingStoryCount,
      ref24h,
      fallbackSpillingDams,
    });

    // Upsert current hour bucket & compact buckets older than 7 days (168h)
    const sectorMentionsCompact: Partial<Record<VnSectorId, number>> = {};
    const sectorSentimentCompact: Partial<Record<VnSectorId, number>> = {};
    for (const pulse of sectorPulses) {
      if (pulse.mentionCount24h > 0) {
        sectorMentionsCompact[pulse.sector] = pulse.mentionCount24h;
      }
      if (pulse.netSentiment !== 0) {
        sectorSentimentCompact[pulse.sector] = pulse.netSentiment;
      }
    }
    const impactMentionsCompact: Partial<Record<MacroImpactTag, number>> = {};
    for (const tag of MACRO_IMPACT_TAGS) {
      if (impactCounts[tag] > 0) {
        impactMentionsCompact[tag] = impactCounts[tag];
      }
    }

    const bucketPayload: HourlySignalBucket = {
      hourStart: currentHourStart,
      observedAt: nowMs,
      sectorMentions24h: sectorMentionsCompact,
      sectorSentiment24h: sectorSentimentCompact,
      impactMentions24h: impactMentionsCompact,
      ...(currentVnIndexPrice !== undefined ? { vnIndexPrice: currentVnIndexPrice } : {}),
      ...(currentUsdVndPrice !== undefined ? { usdVndPrice: currentUsdVndPrice } : {}),
      ...(currentCompassScore !== undefined ? { compassScore: currentCompassScore } : {}),
      ...(currentVnMacroScore !== undefined ? { vnMacroScore: currentVnMacroScore } : {}),
      ...(typeof portWatchTradeDeltaPct === 'number' && Number.isFinite(portWatchTradeDeltaPct)
        ? { portWatchTradeDeltaPct: round2(portWatchTradeDeltaPct) }
        : {}),
      spillingDams: currentSpillingDams,
      activeKevCount,
      emergingStoryCount,
    };

    const existingHourIdx = this.hourlyBuckets.findIndex((b) => b.hourStart === currentHourStart);
    const createdNewHourBucket = existingHourIdx < 0;
    if (existingHourIdx >= 0) {
      this.hourlyBuckets[existingHourIdx] = bucketPayload;
    } else {
      this.hourlyBuckets.push(bucketPayload);
    }

    const compacted = this.compactBuckets(currentHourStart);
    const bucketCount = this.hourlyBuckets.length + this.dailyBuckets.length;

    const snapshot: WorkstationSignalSnapshot = {
      updatedAt: nowMs,
      bucketCount,
      sectorPulses,
      impactTagZScores,
      predictionShifts,
      delta24h,
    };
    this.latestSnapshot = snapshot;
    this.dirty = true;

    const wallElapsed = Date.now() - this.lastPersistedWallMs;
    const logicalElapsed = Math.abs(nowMs - this.lastPersistedLogicalMs);
    if (
      createdNewHourBucket ||
      compacted ||
      wallElapsed >= MIN_PERSIST_THROTTLE_MS ||
      logicalElapsed >= MIN_PERSIST_THROTTLE_MS
    ) {
      this.persistToDisk(nowMs);
    }

    return snapshot;
  }
}
