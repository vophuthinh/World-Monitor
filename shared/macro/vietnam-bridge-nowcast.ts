import type {
  ForecastVerificationSummary,
  MacroImpactTag,
  MarketQuote,
  MarketSnapshot,
  NewsItem,
  PortWatchSnapshot,
  PredictionItem,
  VietnamBridgeDriver,
  VietnamCpiEnsemble,
  VietnamEnvSnapshot,
  VietnamExportNowcast,
  VietnamExportNowcastPort,
  VietnamExportNowcastRegime,
  VietnamGdpEnsemble,
  VietnamLiveMacroPulse,
  VietnamMacroBridgeForecard,
  VietnamMacroPulseFieldKey,
  VnFuelQuote,
  WorkstationSignalSnapshot,
} from '../types';
import { classifyHeadlineSignals } from '../vn-ticker-tags';
import { VN_CPI_TARGET_PCT, VN_MACRO_CALIBRATION } from './calibration';
import { normalCdf } from './core';
import { isFreshVietnamObservation } from './observation-freshness';
import { isVietnamForecastStale, type VietnamForecast } from './vietnam-forecast';

export type {
  VietnamBridgeDriver,
  VietnamCpiEnsemble,
  VietnamExportNowcast,
  VietnamExportNowcastPort,
  VietnamExportNowcastRegime,
  VietnamGdpEnsemble,
  VietnamMacroBridgeForecard,
};

const HOUR_MS = 3_600_000;
const DAY_MS = 86_400_000;
const RETAINED_MAX_AGE_MS = 7 * DAY_MS;
const LIVE_MACRO_MAX_FETCH_AGE_MS = 75 * DAY_MS;
const GDP_TARGET_GROWTH_PCT = 6.5;

export interface VietnamBridgeInputs {
  now: number;
  baseForecasts?: readonly VietnamForecast[];
  markets?: MarketSnapshot | null;
  portWatch?: PortWatchSnapshot | null;
  vietnamEnv?: VietnamEnvSnapshot | null;
  news?: readonly NewsItem[];
  signalIntel?: WorkstationSignalSnapshot | null;
  verification?: ForecastVerificationSummary | null;
  predictions?: readonly PredictionItem[];
}

function clamp(value: number, min: number, max: number): number {
  if (!Number.isFinite(value)) return min;
  return Math.max(min, Math.min(max, value));
}

function round2(value: number): number {
  if (!Number.isFinite(value)) return 0;
  const r = Number(value.toFixed(2));
  return Object.is(r, -0) ? 0 : r;
}

function round1(value: number): number {
  if (!Number.isFinite(value)) return 0;
  const r = Number(value.toFixed(1));
  return Object.is(r, -0) ? 0 : r;
}

function formatCpiPeriod(monthIndex: number): string {
  const year = Math.floor(monthIndex / 12);
  const month = (monthIndex % 12) + 1;
  return `T${month}/${year}`;
}

function formatGdpPeriod(quarterIndex: number): string {
  const year = Math.floor(quarterIndex / 4);
  const quarter = (quarterIndex % 4) + 1;
  return `Q${quarter}/${year}`;
}

export function parseCpiPeriodIndex(period: string | undefined): number | undefined {
  if (!period) return undefined;
  const trimmed = period.trim();
  const tMatch = trimmed.match(/^T0?(1[0-2]|[1-9])\/(20\d{2})$/i);
  if (tMatch) {
    const month = Number(tMatch[1]);
    const year = Number(tMatch[2]);
    return year * 12 + (month - 1);
  }
  const dMatch = trimmed.match(/^(\d{1,2})\/(0?[1-9]|1[0-2])\/(20\d{2})$/);
  if (dMatch) {
    const day = Number(dMatch[1]);
    const month = Number(dMatch[2]);
    const year = Number(dMatch[3]);
    const probe = new Date(Date.UTC(year, month - 1, day));
    if (
      probe.getUTCFullYear() === year &&
      probe.getUTCMonth() === month - 1 &&
      probe.getUTCDate() === day
    ) {
      return year * 12 + (month - 1);
    }
  }
  return undefined;
}

export function parseGdpPeriodIndex(period: string | undefined): number | undefined {
  if (!period) return undefined;
  const trimmed = period.trim();
  const qMatch = trimmed.match(/^Q([1-4])\/(20\d{2})$/i);
  if (qMatch) {
    const quarter = Number(qMatch[1]);
    const year = Number(qMatch[2]);
    return year * 4 + (quarter - 1);
  }
  const tMatch = trimmed.match(/^T0?(3|6|9|12)\/(20\d{2})$/i);
  if (tMatch) {
    const quarter = Number(tMatch[1]) / 3;
    const year = Number(tMatch[2]);
    return year * 4 + (quarter - 1);
  }
  return undefined;
}

/**
 * Deterministic expected release horizon for `ForecastVerificationLedger`:
 * GSO/NSO typically releases month M or quarter Q around the 6th of the following month.
 * Keeping horizonAt deterministic per targetPeriod guarantees stable deduplication keys.
 */
export function resolveVietnamForecastHorizonMs(
  indicator: 'cpi' | 'gdp',
  targetPeriod: string,
  fallbackNow: number,
): number {
  if (indicator === 'cpi') {
    const idx = parseCpiPeriodIndex(targetPeriod);
    if (idx !== undefined) {
      const year = Math.floor(idx / 12);
      const month1Based = (idx % 12) + 1;
      return Date.UTC(year, month1Based, 6, 2, 0, 0);
    }
    return fallbackNow + 30 * DAY_MS;
  }
  const idx = parseGdpPeriodIndex(targetPeriod);
  if (idx !== undefined) {
    const year = Math.floor(idx / 4);
    const quarter1Based = (idx % 4) + 1;
    return Date.UTC(year, quarter1Based * 3, 6, 2, 0, 0);
  }
  return fallbackNow + 90 * DAY_MS;
}

function isExpiredRetained(retained: boolean | undefined, fetchedAt: number | undefined, now: number): boolean {
  if (retained !== true) return false;
  return (
    fetchedAt === undefined ||
    !Number.isFinite(fetchedAt) ||
    fetchedAt <= 0 ||
    fetchedAt > now + 120_000 ||
    now - fetchedAt > RETAINED_MAX_AGE_MS
  );
}

export function isUsableVnMacroField(
  pulse: VietnamLiveMacroPulse | undefined,
  key: VietnamMacroPulseFieldKey,
  now: number,
): boolean {
  if (!pulse) return false;
  const val = pulse[key];
  if (typeof val !== 'number' || !Number.isFinite(val)) return false;

  const meta = pulse.fieldMeta?.[key];
  if (key === 'monthlyCpiPct' || key === 'quarterlyGdpPct') {
    if (!meta?.period) return false;
    if (isExpiredRetained(meta.retained, meta.fetchedAt, now)) return false;
    if (
      meta.fetchedAt !== undefined &&
      meta.fetchedAt > 0 &&
      (meta.fetchedAt > now + 120_000 || now - meta.fetchedAt > LIVE_MACRO_MAX_FETCH_AGE_MS)
    ) {
      return false;
    }
    if (key === 'monthlyCpiPct') {
      const idx = parseCpiPeriodIndex(meta.period);
      if (idx === undefined) return false;
      return !isVietnamForecastStale('cpi', formatCpiPeriod(idx), now);
    }
    const idx = parseGdpPeriodIndex(meta.period);
    if (idx === undefined) return false;
    return !isVietnamForecastStale('gdp', formatGdpPeriod(idx), now);
  }

  if (meta) {
    if (isExpiredRetained(meta.retained, meta.fetchedAt, now)) return false;
    if (
      meta.fetchedAt !== undefined &&
      meta.fetchedAt > 0 &&
      (meta.fetchedAt > now + 120_000 || now - meta.fetchedAt > LIVE_MACRO_MAX_FETCH_AGE_MS)
    ) {
      return false;
    }
    if (meta.period && !isFreshVietnamObservation(key, meta.period, now)) {
      return false;
    }
    return true;
  }

  return !pulse.updatedAt || Math.abs(now - pulse.updatedAt) <= 30 * DAY_MS;
}

function getUsableMacroNumber(
  pulse: VietnamLiveMacroPulse | undefined,
  key: VietnamMacroPulseFieldKey,
  now: number,
): number | undefined {
  return isUsableVnMacroField(pulse, key, now) ? pulse![key] : undefined;
}

function getUsableQuote(
  markets: MarketSnapshot | null | undefined,
  symbol: string,
  now: number,
): MarketQuote | undefined {
  const quote = markets?.quotes.find((q) => q.symbol === symbol);
  if (!quote || !Number.isFinite(quote.price) || quote.price <= 0) return undefined;
  if (isExpiredRetained(quote.retained, quote.updatedAt, now)) return undefined;
  if (quote.observedAt !== undefined && quote.observedAt > 0 && now - quote.observedAt > 14 * DAY_MS) {
    return undefined;
  }
  return quote;
}

function getUsableRon95Fuel(
  markets: MarketSnapshot | null | undefined,
  now: number,
): VnFuelQuote | undefined {
  const fuels = markets?.vnFuel;
  if (!fuels || fuels.length === 0) return undefined;
  const valid = fuels.filter(
    (f) =>
      Number.isFinite(f.zone1Vnd) &&
      f.zone1Vnd > 5_000 &&
      !isExpiredRetained(f.retained, f.updatedAt, now) &&
      (!f.updatedAt || now - f.updatedAt <= 21 * DAY_MS),
  );
  return (
    valid.find((f) => /^RON95/i.test(f.code) || /RON\s*95/i.test(f.name)) ??
    valid.find((f) => /RON\s*92/i.test(f.code) || /RON\s*92/i.test(f.name)) ??
    valid[0]
  );
}

interface EnrichedBridgeNews {
  item: NewsItem;
  tags: MacroImpactTag[];
  sentiment: number;
}

function enrichMacroNews(news: readonly NewsItem[] | undefined, now: number): EnrichedBridgeNews[] {
  if (!news || news.length === 0) return [];
  const cutoff = now - 7 * DAY_MS;
  const out: EnrichedBridgeNews[] = [];

  for (const item of news) {
    if (!item || !item.title || !Number.isFinite(item.publishedAt)) continue;
    if (item.publishedAt < cutoff || item.publishedAt > now + 15 * 60_000) continue;

    const hasPreTags = Array.isArray(item.impactTags) && item.impactTags.length > 0;
    const hasPreSentiment = typeof item.sentimentScore === 'number' && Number.isFinite(item.sentimentScore);
    if (hasPreTags && hasPreSentiment) {
      out.push({
        item,
        tags: item.impactTags!,
        sentiment: item.sentimentScore!,
      });
    } else {
      const classified = classifyHeadlineSignals(`${item.title} ${item.titleVi ?? ''}`);
      const tags = hasPreTags ? item.impactTags! : classified.impactTags;
      const sentiment = hasPreSentiment ? item.sentimentScore! : classified.sentimentScore;
      out.push({ item, tags, sentiment });
    }
  }
  return out;
}

const INFLATIONARY_CUE_RE =
  /tăng|leo thang|đắt đỏ|sốc giá|vượt trần|áp lực|thiếu điện|mất mùa|bão lũ|ngập lụt|gián đoạn|surge|spike|climb|jump|higher|rise|rising|shortage/iu;
const DISINFLATIONARY_CUE_RE =
  /hạ nhiệt|giảm sâu|giảm mạnh|hạ giá|giảm giá|dư cung|cool|cools|cooling|ease|eases|drop|drops|fall|falls|lower/iu;

/**
 * Pass-through weights for the CPI bridge, in percentage points of YoY CPI.
 * shortcut: hand-set, not fitted to history; refit against NSO monthly CPI once enough bridged months are in the forecast ledger.
 */
const CPI_BRIDGE_COEFFS = {
  fuelPassThroughPerPct: 0.052,
  crudeChangeWeight: 0.45,
  fxPassThroughPerPct: 4.5,
  interbankGapWeight: 0.06,
  depositGapWeight: 0.08,
  newsZWeight: 0.065,
  newsDirectWeight: 0.11,
} as const;

/**
 * The three CPI paths all start from the same latest value, so their spread understates the error.
 * Sigma follows the holdout error of the World Bank model (MAE x 1.25 ~ sigma for a normal error) and
 * only widens when the paths disagree more than that.
 */
function cpiSigma(min: number, max: number, holdoutMae: number): number {
  return Math.max(0.25, 1.25 * holdoutMae, 0.5 * (max - min));
}

function computeCpiNewsAndEnvImpulse(
  enrichedNews: readonly EnrichedBridgeNews[],
  signalIntel: WorkstationSignalSnapshot | null | undefined,
  vietnamEnv: VietnamEnvSnapshot | null | undefined,
  now: number,
): { impulsePp: number; avgReservoirPct?: number; hasWeatherShock: boolean } {
  const recent48h = enrichedNews.filter((n) => n.item.publishedAt >= now - 48 * HOUR_MS);
  const cpiItems = recent48h.filter((n) => n.tags.includes('cpi_fuel'));

  let polaritySum = 0;
  let weightSum = 0;
  for (const entry of cpiItems) {
    const text = `${entry.item.title} ${entry.item.titleVi ?? ''}`;
    const corrWeight = Math.min(4, Math.max(1, entry.item.corroborationCount ?? 1));
    let dir = 0;
    if (DISINFLATIONARY_CUE_RE.test(text) && !INFLATIONARY_CUE_RE.test(text)) {
      dir = -0.8;
    } else if (INFLATIONARY_CUE_RE.test(text) || entry.sentiment < -0.15) {
      dir = Math.max(0.45, Math.min(1, Math.abs(entry.sentiment) || 0.6));
    } else if (entry.sentiment > 0.25) {
      dir = -0.45;
    }
    polaritySum += dir * corrWeight;
    weightSum += corrWeight;
  }

  const netInflationDirection = weightSum > 0 ? polaritySum / weightSum : 0;
  const cpiZ = signalIntel?.impactTagZScores?.cpi_fuel;

  let newsTerm = 0;
  if (typeof cpiZ === 'number' && Number.isFinite(cpiZ) && Math.abs(cpiZ) > 0.05) {
    const dir = netInflationDirection !== 0 ? netInflationDirection : cpiZ > 0 ? 0.5 : 0;
    newsTerm = Math.max(0, cpiZ) * dir * CPI_BRIDGE_COEFFS.newsZWeight;
  }
  if (cpiItems.length > 0) {
    const directClusterTerm = netInflationDirection * Math.min(1, weightSum / 5) * CPI_BRIDGE_COEFFS.newsDirectWeight;
    newsTerm = 0.4 * newsTerm + 0.6 * directClusterTerm;
  }

  // EVN hydropower useful storage & active flood/typhoon disruption
  let avgReservoirPct: number | undefined;
  let envTerm = 0;
  let hasWeatherShock = false;
  if (vietnamEnv && !vietnamEnv.reservoirsRetained) {
    const storageVals = (vietnamEnv.reservoirs ?? [])
      .map((r) => r.usefulStoragePct)
      .filter((v): v is number => typeof v === 'number' && Number.isFinite(v));
    if (storageVals.length > 0) {
      avgReservoirPct = storageVals.reduce((s, v) => s + v, 0) / storageVals.length;
      if (avgReservoirPct < 25) envTerm += 0.09;
      else if (avgReservoirPct < 35) envTerm += 0.06;
    }
  }
  if (vietnamEnv) {
    const spillingCount = (vietnamEnv.reservoirs ?? []).filter((r) => r.isSpilling).length;
    const severeAlert = (vietnamEnv.alerts ?? []).some(
      (a) => a.severity === 'critical' || a.severity === 'high',
    );
    const stormActive = (vietnamEnv.locations ?? []).some((l) => l.stormWarning);
    if (spillingCount >= 3 || severeAlert || stormActive) {
      hasWeatherShock = true;
      envTerm += 0.05;
    }
  }

  return {
    impulsePp: clamp(newsTerm + envTerm, -0.15, 0.30),
    avgReservoirPct,
    hasWeatherShock,
  };
}

function computeTradeTariffNewsImpulse(
  enrichedNews: readonly EnrichedBridgeNews[],
  signalIntel: WorkstationSignalSnapshot | null | undefined,
  now: number,
): number {
  const recent48h = enrichedNews.filter(
    (n) => n.item.publishedAt >= now - 48 * HOUR_MS && n.tags.includes('trade_tariff'),
  );
  let sentSum = 0;
  let weightSum = 0;
  for (const entry of recent48h) {
    const w = Math.min(4, Math.max(1, entry.item.corroborationCount ?? 1));
    sentSum += entry.sentiment * w;
    weightSum += w;
  }
  const netSentiment = weightSum > 0 ? sentSum / weightSum : 0;
  const tradeZ = signalIntel?.impactTagZScores?.trade_tariff;

  let zTerm = 0;
  if (typeof tradeZ === 'number' && Number.isFinite(tradeZ) && tradeZ > 0 && netSentiment !== 0) {
    zTerm = tradeZ * netSentiment * 0.14;
  }
  const directTerm = weightSum > 0 ? netSentiment * Math.min(1, weightSum / 5) * 0.12 : 0;
  const combined = zTerm !== 0 ? zTerm * 0.6 + directTerm * 0.4 : directTerm;
  return clamp(combined, -0.25, 0.25);
}

function computeGlobalPredictionGrowthImpulse(
  signalIntel: WorkstationSignalSnapshot | null | undefined,
  predictions: readonly PredictionItem[] | undefined,
): number {
  let impulse = 0;
  const candidates: Array<{ title: string; probPct: number; volume: number }> = [];

  for (const shift of signalIntel?.predictionShifts ?? []) {
    if (Number.isFinite(shift.currentProbPct)) {
      candidates.push({ title: shift.title, probPct: shift.currentProbPct, volume: 0 });
    }
  }
  for (const pred of predictions ?? []) {
    if (Number.isFinite(pred.yesPercent)) {
      candidates.push({
        title: `${pred.title} ${pred.outcomeLabel ?? ''}`,
        probPct: pred.yesPercent,
        volume: Number.isFinite(pred.volumeUsd) ? pred.volumeUsd : 0,
      });
    }
  }
  // The first title match is not the best one: prefer the most liquid contract.
  candidates.sort((a, b) => b.volume - a.volume);

  for (const item of candidates) {
    const lower = item.title.toLowerCase();
    if (/recession|suy thoái/.test(lower) && !/no recession|avoid recession/.test(lower)) {
      impulse += -((item.probPct - 30) / 100) * 0.22;
      break;
    }
  }
  for (const item of candidates) {
    const lower = item.title.toLowerCase();
    if (
      /(?:fed\b|fomc|interest rate|rate cut|cuts? rates?)/.test(lower) &&
      /cut/.test(lower) &&
      !/no rate cut|no cut|0 cut/.test(lower)
    ) {
      impulse += ((item.probPct - 50) / 100) * 0.18;
      break;
    }
  }

  return clamp(impulse, -0.15, 0.15);
}

function buildExportNowcast(
  portWatch: PortWatchSnapshot | null | undefined,
  pulse: VietnamLiveMacroPulse | undefined,
  now: number,
): VietnamExportNowcast | null {
  const pwUsable =
    Boolean(portWatch?.vnTradeNowcast) &&
    !isExpiredRetained(portWatch?.retained, portWatch?.updatedAt, now);
  const tradeNowcast = pwUsable ? portWatch!.vnTradeNowcast : null;
  const iipYoy = getUsableMacroNumber(pulse, 'iipYoyPct', now);
  const tradeBal = getUsableMacroNumber(pulse, 'tradeBalanceBillionUsd', now);

  const hasPortDelta = typeof tradeNowcast?.tradeDeltaPct === 'number' && Number.isFinite(tradeNowcast.tradeDeltaPct);
  const hasPortVolume = Boolean(tradeNowcast && tradeNowcast.exportTons7d > 0);
  const hasMacroTrade = iipYoy !== undefined || tradeBal !== undefined;

  if (!hasPortDelta && !hasPortVolume && !hasMacroTrade) {
    return null;
  }

  const ports = pwUsable ? (portWatch?.vnPorts ?? []) : [];
  const gatewayNames = new Set(['Cái Mép', 'Hải Phòng', 'Sài Gòn']);
  const priorityPorts = ports.filter((p) => gatewayNames.has(p.nameVi));
  const selectedPorts = (priorityPorts.length >= 2 ? priorityPorts : ports).slice(0, 3);
  const topPorts: VietnamExportNowcastPort[] = selectedPorts.map((p) => ({
    portId: p.portId,
    nameVi: p.nameVi,
    exportTons7d: p.exportTons7d,
    ...(typeof p.volumeDeltaPct === 'number' && Number.isFinite(p.volumeDeltaPct)
      ? { volumeDeltaPct: round1(p.volumeDeltaPct) }
      : {}),
  }));

  const portDeltas = topPorts
    .map((p) => p.volumeDeltaPct)
    .filter((v): v is number => typeof v === 'number' && Number.isFinite(v));
  const avgTopPortDelta =
    portDeltas.length > 0 ? portDeltas.reduce((s, v) => s + v, 0) / portDeltas.length : undefined;

  const portSignal = hasPortDelta ? tradeNowcast!.tradeDeltaPct! : avgTopPortDelta;

  let macroSignal: number | undefined;
  if (iipYoy !== undefined && tradeBal !== undefined) {
    macroSignal = iipYoy * 0.7 + (tradeBal - VN_MACRO_CALIBRATION.monthlyTradeSurplusBenchmarkB) * 2.0;
  } else if (iipYoy !== undefined) {
    macroSignal = iipYoy * 0.85;
  } else if (tradeBal !== undefined) {
    macroSignal = (tradeBal - VN_MACRO_CALIBRATION.monthlyTradeSurplusBenchmarkB) * 3.0;
  }

  let rawMomentum = 0;
  if (portSignal !== undefined && macroSignal !== undefined) {
    rawMomentum = 0.65 * portSignal + 0.35 * macroSignal;
  } else if (portSignal !== undefined) {
    rawMomentum = portSignal;
  } else if (macroSignal !== undefined) {
    rawMomentum = macroSignal;
  }

  const momentumPct = round1(clamp(rawMomentum, -35, 45));

  // Uncertainty spread from cross-sensor dispersion + floor half-width
  const signalSpread =
    portSignal !== undefined && macroSignal !== undefined ? Math.abs(portSignal - macroSignal) * 0.45 : 0;
  const portDispersion =
    portDeltas.length >= 2 ? (Math.max(...portDeltas) - Math.min(...portDeltas)) * 0.35 : 0;
  const halfWidth = Math.max(1.8, Math.min(8.5, 1.4 + Math.max(signalSpread, portDispersion)));
  const bandMinPct = round1(momentumPct - halfWidth);
  const bandMaxPct = round1(momentumPct + halfWidth);

  const activeSevereDisruption = (portWatch?.disruptions ?? []).some(
    (d) =>
      (d.alertLevel === 'RED' || d.alertLevel === 'ORANGE') &&
      (d.toDate === null || d.toDate >= now - 3 * DAY_MS) &&
      (d.alertLevel === 'RED' || d.affectedPorts >= 2 || /vietnam|vnm|biển đông|malacca|taiwan/i.test(`${d.country ?? ''} ${d.eventName}`)),
  );

  let regimeLabel: VietnamExportNowcastRegime;
  if (activeSevereDisruption && ((portSignal !== undefined && portSignal <= -3) || momentumPct <= -2.5)) {
    regimeLabel = 'GIÁN ĐOẠN HÀNG HẢI';
  } else if (momentumPct >= 4.0) {
    regimeLabel = 'MỞ RỘNG XUẤT KHẨU';
  } else if (momentumPct <= -2.5) {
    regimeLabel = 'GIẢM TỐC ĐƠN HÀNG';
  } else {
    regimeLabel = 'ỔN ĐỊNH';
  }

  return {
    momentumPct,
    bandMinPct,
    bandMaxPct,
    regimeLabel,
    topPorts,
    ...(tradeNowcast?.asOfDate ? { asOfDate: tradeNowcast.asOfDate } : {}),
  };
}

function selectEvidenceNews(enrichedNews: readonly EnrichedBridgeNews[]): NewsItem[] {
  const relevantTags = new Set<MacroImpactTag>(['cpi_fuel', 'trade_tariff', 'rates', 'fx']);
  const candidates = enrichedNews.filter(
    (entry) =>
      /^https?:\/\//i.test(entry.item.url ?? '') &&
      entry.tags.some((tag) => relevantTags.has(tag)),
  );

  candidates.sort(
    (a, b) =>
      (b.item.corroborationCount ?? 1) - (a.item.corroborationCount ?? 1) ||
      Math.abs(b.sentiment) - Math.abs(a.sentiment) ||
      b.item.publishedAt - a.item.publishedAt,
  );

  const seenUrls = new Set<string>();
  const seenTitles = new Set<string>();
  const selected: NewsItem[] = [];

  for (const entry of candidates) {
    const urlKey = entry.item.url.trim().toLowerCase();
    const titleKey = entry.item.title.trim().toLowerCase();
    if (seenUrls.has(urlKey) || seenTitles.has(titleKey)) continue;
    seenUrls.add(urlKey);
    seenTitles.add(titleKey);
    selected.push(entry.item);
    if (selected.length >= 4) break;
  }

  return selected;
}

export function buildVietnamMacroBridgeForecard(inputs: VietnamBridgeInputs): VietnamMacroBridgeForecard {
  const {
    now,
    baseForecasts = [],
    markets,
    portWatch,
    vietnamEnv,
    news,
    signalIntel,
    verification,
    predictions,
  } = inputs;

  const pulse = markets?.vnMacroPulse;
  const enrichedNews = enrichMacroNews(news, now);
  const drivers: VietnamBridgeDriver[] = [];

  const pushDriver = (
    id: string,
    target: 'cpi' | 'gdp' | 'exports',
    label: string,
    rawImpactPp: number,
    source: string,
  ) => {
    const impactPp = round2(rawImpactPp);
    if (!Number.isFinite(impactPp) || Math.abs(impactPp) < 0.01) return;
    drivers.push({
      id,
      target,
      label,
      impactPp,
      direction: impactPp > 0 ? 'up' : impactPp < 0 ? 'down' : 'neutral',
      source,
    });
  };

  // =========================================================================
  // 1. CPI ENSEMBLE (Next-Month YoY %)
  // =========================================================================
  const wbCpi = baseForecasts.find((f) => f.indicator === 'cpi');
  const wbCpiIdx = parseCpiPeriodIndex(wbCpi?.latestPeriod);
  const wbCpiStale = !wbCpi || wbCpi.stale || isVietnamForecastStale('cpi', wbCpi.latestPeriod, now);
  const wbCpiBeatsBaseline = wbCpi
    ? !(wbCpi.underperformed && wbCpi.modelMae - wbCpi.baselineMae > 1e-9) &&
      wbCpi.modelMae <= wbCpi.baselineMae + 1e-9
    : true;

  const liveCpiUsable = isUsableVnMacroField(pulse, 'monthlyCpiPct', now);
  const liveCpiIdx = liveCpiUsable ? parseCpiPeriodIndex(pulse?.fieldMeta?.monthlyCpiPct?.period) : undefined;
  const liveCpiPeriod = liveCpiIdx !== undefined ? formatCpiPeriod(liveCpiIdx) : undefined;

  // Sensor impulses for CPI
  const ron95 = getUsableRon95Fuel(markets, now);
  const brent = getUsableQuote(markets, 'Brent Crude', now) ?? getUsableQuote(markets, 'WTI Crude', now);
  let fuelImpulseRaw = 0;
  if (ron95) {
    if (typeof ron95.changeVnd === 'number' && Number.isFinite(ron95.changeVnd) && ron95.changeVnd !== 0) {
      fuelImpulseRaw += ((ron95.changeVnd / Math.max(10_000, ron95.zone1Vnd)) * 100) * CPI_BRIDGE_COEFFS.fuelPassThroughPerPct;
    }
    // No level term when there is no price change: year-on-year CPI already contains today's price level.
  }
  if (brent) {
    const crudeChangeTerm = ((brent.changePercent24h ?? 0) / 100) * CPI_BRIDGE_COEFFS.crudeChangeWeight;
    fuelImpulseRaw += clamp(crudeChangeTerm, -0.12, 0.16);
  }
  const fuelImpulsePp = round2(clamp(fuelImpulseRaw, -0.35, 0.45));

  const vcbUsdVnd = getUsableMacroNumber(pulse, 'vcbSellUsdVnd', now);
  const quoteUsdVnd = getUsableQuote(markets, 'USD/VND', now)?.price;
  const usdVnd = vcbUsdVnd ?? quoteUsdVnd;
  const fxPassThroughPp =
    usdVnd !== undefined
      ? round2(
          clamp(
            ((usdVnd - VN_MACRO_CALIBRATION.usdVndCenter) / VN_MACRO_CALIBRATION.usdVndCenter) * CPI_BRIDGE_COEFFS.fxPassThroughPerPct,
            -0.20,
            0.35,
          ),
        )
      : 0;

  const cpiNewsEnv = computeCpiNewsAndEnvImpulse(enrichedNews, signalIntel, vietnamEnv, now);
  const newsSupplyShockPp = round2(cpiNewsEnv.impulsePp);

  const interbankRate =
    getUsableMacroNumber(pulse, 'interbankRatePct', now) ??
    getUsableMacroNumber(pulse, 'interbankTermRatePct', now);
  const deposit12mRate = getUsableMacroNumber(pulse, 'depositRate12mPct', now);
  const ibGap = interbankRate !== undefined ? interbankRate - VN_MACRO_CALIBRATION.interbankCenterPct : 0;
  const depGap = deposit12mRate !== undefined ? deposit12mRate - VN_MACRO_CALIBRATION.depositRate12mCenterPct : 0;
  const financialRatesPp = round2(clamp(-(ibGap * CPI_BRIDGE_COEFFS.interbankGapWeight + depGap * CPI_BRIDGE_COEFFS.depositGapWeight), -0.20, 0.25));

  let cpiEnsemble: VietnamCpiEnsemble;
  if (!wbCpiBeatsBaseline && wbCpi) {
    cpiEnsemble = {
      indicator: 'cpi',
      latestPeriod: wbCpi.latestPeriod,
      targetPeriod: wbCpi.targetPeriod,
      latestValue: round2(wbCpi.latestValue),
      bridgedFromLiveMacro: false,
      suppressedReason: 'mô hình kém hơn mức cơ sở',
      targetCeilingPct: VN_CPI_TARGET_PCT,
      holdoutMae: round2(wbCpi.modelMae),
      baselineMae: round2(wbCpi.baselineMae),
      evaluationCount: wbCpi.evaluationCount,
      beatsBaseline: false,
      components: {
        fuelImpulsePp,
        fxPassThroughPp,
        newsSupplyShockPp,
        financialRatesPp,
      },
      ...(verification?.byDomain?.vn_cpi ? { ledgerAccuracy: verification.byDomain.vn_cpi } : {}),
    };
  } else {
    const shouldBridgeCpi =
      liveCpiUsable &&
      liveCpiIdx !== undefined &&
      liveCpiPeriod !== undefined &&
      (wbCpiStale || wbCpiIdx === undefined || liveCpiIdx >= wbCpiIdx + 1);

    if (shouldBridgeCpi && liveCpiIdx !== undefined && liveCpiPeriod !== undefined) {
      const latestValue = round2(pulse!.monthlyCpiPct!);
      const targetPeriod = formatCpiPeriod(liveCpiIdx + 1);
      const m1 = latestValue;
      const m2 = round2(m1 + fuelImpulsePp + fxPassThroughPp + newsSupplyShockPp);
      const m3 = round2(m1 + financialRatesPp);
      const min = round2(Math.min(m1, m2, m3));
      const max = round2(Math.max(m1, m2, m3));
      const mean = clamp(round2(0.4 * m1 + 0.4 * m2 + 0.2 * m3), min, max);
      const maeForSigma = wbCpi && wbCpi.modelMae > 0 ? wbCpi.modelMae : 0.3;
      const sigma = cpiSigma(min, max, maeForSigma);
      const probAboveTargetPct = Math.round(
        clamp(normalCdf((mean - VN_CPI_TARGET_PCT) / sigma) * 100, 0, 99),
      );

      cpiEnsemble = {
        indicator: 'cpi',
        latestPeriod: liveCpiPeriod,
        targetPeriod,
        latestValue,
        bridgedFromLiveMacro: true,
        bridgeSource: pulse?.fieldMeta?.monthlyCpiPct?.source || 'NSO / WiChart',
        model1_persistence: m1,
        model2_physical_news_bridge: m2,
        model3_financial_rates: m3,
        mean,
        min,
        max,
        probAboveTargetPct,
        targetCeilingPct: VN_CPI_TARGET_PCT,
        ...(wbCpi
          ? {
              holdoutMae: round2(wbCpi.modelMae),
              baselineMae: round2(wbCpi.baselineMae),
              evaluationCount: wbCpi.evaluationCount,
            }
          : {}),
        beatsBaseline: true,
        components: {
          fuelImpulsePp,
          fxPassThroughPp,
          newsSupplyShockPp,
          financialRatesPp,
        },
        ...(verification?.byDomain?.vn_cpi ? { ledgerAccuracy: verification.byDomain.vn_cpi } : {}),
      };
    } else if (!wbCpiStale && wbCpi) {
      const latestValue = round2(wbCpi.latestValue);
      const m1 = round2(wbCpi.forecast ?? wbCpi.latestValue);
      const m2 = round2(m1 + fuelImpulsePp + fxPassThroughPp + newsSupplyShockPp);
      const m3 = round2(m1 + financialRatesPp);
      const min = round2(Math.min(m1, m2, m3));
      const max = round2(Math.max(m1, m2, m3));
      const mean = clamp(round2(0.4 * m1 + 0.4 * m2 + 0.2 * m3), min, max);
      const maeForSigma = wbCpi.modelMae > 0 ? wbCpi.modelMae : 0.3;
      const sigma = cpiSigma(min, max, maeForSigma);
      const probAboveTargetPct = Math.round(
        clamp(normalCdf((mean - VN_CPI_TARGET_PCT) / sigma) * 100, 0, 99),
      );

      cpiEnsemble = {
        indicator: 'cpi',
        latestPeriod: wbCpi.latestPeriod,
        targetPeriod: wbCpi.targetPeriod,
        latestValue,
        bridgedFromLiveMacro: false,
        model1_persistence: m1,
        model2_physical_news_bridge: m2,
        model3_financial_rates: m3,
        mean,
        min,
        max,
        probAboveTargetPct,
        targetCeilingPct: VN_CPI_TARGET_PCT,
        holdoutMae: round2(wbCpi.modelMae),
        baselineMae: round2(wbCpi.baselineMae),
        evaluationCount: wbCpi.evaluationCount,
        beatsBaseline: true,
        components: {
          fuelImpulsePp,
          fxPassThroughPp,
          newsSupplyShockPp,
          financialRatesPp,
        },
        ...(verification?.byDomain?.vn_cpi ? { ledgerAccuracy: verification.byDomain.vn_cpi } : {}),
      };
    } else {
      const hadStaleSource = Boolean(wbCpi) || pulse?.monthlyCpiPct !== undefined;
      cpiEnsemble = {
        indicator: 'cpi',
        latestPeriod: wbCpi?.latestPeriod ?? pulse?.fieldMeta?.monthlyCpiPct?.period ?? '',
        targetPeriod: wbCpi?.targetPeriod ?? '',
        latestValue: wbCpi ? round2(wbCpi.latestValue) : 0,
        bridgedFromLiveMacro: false,
        suppressedReason: hadStaleSource
          ? 'dữ liệu nguồn đã cũ hoặc không rõ kỳ'
          : 'thiếu dữ liệu nguồn CPI tháng',
        targetCeilingPct: VN_CPI_TARGET_PCT,
        ...(wbCpi
          ? {
              holdoutMae: round2(wbCpi.modelMae),
              baselineMae: round2(wbCpi.baselineMae),
              evaluationCount: wbCpi.evaluationCount,
            }
          : {}),
        beatsBaseline: wbCpiBeatsBaseline,
        components: {
          fuelImpulsePp,
          fxPassThroughPp,
          newsSupplyShockPp,
          financialRatesPp,
        },
        ...(verification?.byDomain?.vn_cpi ? { ledgerAccuracy: verification.byDomain.vn_cpi } : {}),
      };
    }
  }

  // =========================================================================
  // 2. REAL GDP ENSEMBLE (Next-Quarter YoY %)
  // =========================================================================
  const wbGdp = baseForecasts.find((f) => f.indicator === 'gdp');
  const wbGdpIdx = parseGdpPeriodIndex(wbGdp?.latestPeriod);
  const wbGdpStale = !wbGdp || wbGdp.stale || isVietnamForecastStale('gdp', wbGdp.latestPeriod, now);
  const wbGdpBeatsBaseline = wbGdp
    ? !(wbGdp.underperformed && wbGdp.modelMae - wbGdp.baselineMae > 1e-9) &&
      wbGdp.modelMae <= wbGdp.baselineMae + 1e-9
    : true;

  const liveGdpUsable = isUsableVnMacroField(pulse, 'quarterlyGdpPct', now);
  const liveGdpIdx = liveGdpUsable ? parseGdpPeriodIndex(pulse?.fieldMeta?.quarterlyGdpPct?.period) : undefined;
  const liveGdpPeriod = liveGdpIdx !== undefined ? formatGdpPeriod(liveGdpIdx) : undefined;

  // Sensor impulses for GDP
  const pwFresh =
    Boolean(portWatch?.vnTradeNowcast) &&
    !isExpiredRetained(portWatch?.retained, portWatch?.updatedAt, now);
  const portTradeDelta = pwFresh ? portWatch?.vnTradeNowcast?.tradeDeltaPct : undefined;
  const portTradePp =
    typeof portTradeDelta === 'number' && Number.isFinite(portTradeDelta)
      ? round2(clamp(portTradeDelta * 0.048, -0.65, 0.65))
      : 0;

  const pmi = getUsableMacroNumber(pulse, 'manufacturingPmi', now);
  const iipYoy = getUsableMacroNumber(pulse, 'iipYoyPct', now);
  const fdiDisbursed = getUsableMacroNumber(pulse, 'disbursedFdiBillionUsd', now);
  const pmiTerm = pmi !== undefined ? (pmi - VN_MACRO_CALIBRATION.pmiExpansionPts) * 0.14 : 0;
  const iipTerm = iipYoy !== undefined ? (iipYoy - VN_MACRO_CALIBRATION.iipBenchmarkPct) * 0.06 : 0;
  const fdiTerm =
    fdiDisbursed !== undefined
      ? (fdiDisbursed - VN_MACRO_CALIBRATION.disbursedFdiMonthlyBenchmarkB) * 0.15
      : 0;
  const industryFdiPp = round2(clamp(pmiTerm + iipTerm + fdiTerm, -0.85, 0.85));

  let hydropowerPp = 0;
  let reservoirCount = 0;
  if (vietnamEnv && !vietnamEnv.reservoirsRetained) {
    const storageVals = (vietnamEnv.reservoirs ?? [])
      .map((r) => r.usefulStoragePct)
      .filter((v): v is number => typeof v === 'number' && Number.isFinite(v));
    reservoirCount = storageVals.length;
    if (storageVals.length > 0) {
      const avgStorage = storageVals.reduce((s, v) => s + v, 0) / storageVals.length;
      if (avgStorage < 30) hydropowerPp = -0.25;
      else if (avgStorage >= 65) hydropowerPp = 0.10;
    }
  }

  const tariffNewsPp = round2(computeTradeTariffNewsImpulse(enrichedNews, signalIntel, now));

  const vn10y = getUsableMacroNumber(pulse, 'vn10yYieldPct', now);
  const gdpDepositTerm =
    deposit12mRate !== undefined
      ? -(deposit12mRate - VN_MACRO_CALIBRATION.depositRate12mCenterPct) * 0.10
      : 0;
  const gdpYieldTerm = vn10y !== undefined ? -(vn10y - 3.0) * 0.08 : 0;
  const globalPredTerm = computeGlobalPredictionGrowthImpulse(signalIntel, predictions);
  const financialConditionsPp = round2(
    clamp(gdpDepositTerm + gdpYieldTerm + globalPredTerm, -0.30, 0.30),
  );

  let gdpEnsemble: VietnamGdpEnsemble;
  if (!wbGdpBeatsBaseline && wbGdp) {
    gdpEnsemble = {
      indicator: 'gdp',
      latestPeriod: wbGdp.latestPeriod,
      targetPeriod: wbGdp.targetPeriod,
      latestValue: round2(wbGdp.latestValue),
      bridgedFromLiveMacro: false,
      suppressedReason: 'mô hình kém hơn mức cơ sở',
      holdoutMae: round2(wbGdp.modelMae),
      baselineMae: round2(wbGdp.baselineMae),
      evaluationCount: wbGdp.evaluationCount,
      beatsBaseline: false,
      components: {
        portTradePp,
        industryFdiPp,
        hydropowerPp,
        tariffNewsPp,
        financialConditionsPp,
      },
      ...(verification?.byDomain?.vn_gdp ? { ledgerAccuracy: verification.byDomain.vn_gdp } : {}),
    };
  } else {
    const shouldBridgeGdp =
      liveGdpUsable &&
      liveGdpIdx !== undefined &&
      liveGdpPeriod !== undefined &&
      (wbGdpStale || wbGdpIdx === undefined || liveGdpIdx >= wbGdpIdx + 1);

    if (shouldBridgeGdp && liveGdpIdx !== undefined && liveGdpPeriod !== undefined) {
      const latestValue = round2(pulse!.quarterlyGdpPct!);
      const targetPeriod = formatGdpPeriod(liveGdpIdx + 1);
      const m1 = latestValue;
      const m2 = round2(m1 + portTradePp + industryFdiPp + hydropowerPp + tariffNewsPp);
      const m3 = round2(m1 + financialConditionsPp);
      const min = round2(Math.min(m1, m2, m3));
      const max = round2(Math.max(m1, m2, m3));
      const mean = clamp(round2(0.4 * m1 + 0.4 * m2 + 0.2 * m3), min, max);
      const maeForSigma = wbGdp && wbGdp.modelMae > 0 ? wbGdp.modelMae : 0.42;
      const sigma = Math.max(0.24, 0.5 * (max - min) + 0.8 * maeForSigma);
      const probAbove65Pct = Math.round(
        clamp(normalCdf((mean - GDP_TARGET_GROWTH_PCT) / sigma) * 100, 0, 99),
      );

      gdpEnsemble = {
        indicator: 'gdp',
        latestPeriod: liveGdpPeriod,
        targetPeriod,
        latestValue,
        bridgedFromLiveMacro: true,
        bridgeSource: pulse?.fieldMeta?.quarterlyGdpPct?.source || 'NSO / WiChart',
        model1_persistence: m1,
        model2_physical_trade_bridge: m2,
        model3_financial_conditions: m3,
        mean,
        min,
        max,
        probAbove65Pct,
        ...(wbGdp
          ? {
              holdoutMae: round2(wbGdp.modelMae),
              baselineMae: round2(wbGdp.baselineMae),
              evaluationCount: wbGdp.evaluationCount,
            }
          : {}),
        beatsBaseline: true,
        components: {
          portTradePp,
          industryFdiPp,
          hydropowerPp,
          tariffNewsPp,
          financialConditionsPp,
        },
        ...(verification?.byDomain?.vn_gdp ? { ledgerAccuracy: verification.byDomain.vn_gdp } : {}),
      };
    } else if (!wbGdpStale && wbGdp) {
      const latestValue = round2(wbGdp.latestValue);
      const m1 = round2(wbGdp.forecast ?? wbGdp.latestValue);
      const m2 = round2(m1 + portTradePp + industryFdiPp + hydropowerPp + tariffNewsPp);
      const m3 = round2(m1 + financialConditionsPp);
      const min = round2(Math.min(m1, m2, m3));
      const max = round2(Math.max(m1, m2, m3));
      const mean = clamp(round2(0.4 * m1 + 0.4 * m2 + 0.2 * m3), min, max);
      const maeForSigma = wbGdp.modelMae > 0 ? wbGdp.modelMae : 0.42;
      const sigma = Math.max(0.24, 0.5 * (max - min) + 0.8 * maeForSigma);
      const probAbove65Pct = Math.round(
        clamp(normalCdf((mean - GDP_TARGET_GROWTH_PCT) / sigma) * 100, 0, 99),
      );

      gdpEnsemble = {
        indicator: 'gdp',
        latestPeriod: wbGdp.latestPeriod,
        targetPeriod: wbGdp.targetPeriod,
        latestValue,
        bridgedFromLiveMacro: false,
        model1_persistence: m1,
        model2_physical_trade_bridge: m2,
        model3_financial_conditions: m3,
        mean,
        min,
        max,
        probAbove65Pct,
        holdoutMae: round2(wbGdp.modelMae),
        baselineMae: round2(wbGdp.baselineMae),
        evaluationCount: wbGdp.evaluationCount,
        beatsBaseline: true,
        components: {
          portTradePp,
          industryFdiPp,
          hydropowerPp,
          tariffNewsPp,
          financialConditionsPp,
        },
        ...(verification?.byDomain?.vn_gdp ? { ledgerAccuracy: verification.byDomain.vn_gdp } : {}),
      };
    } else {
      const hadStaleSource = Boolean(wbGdp) || pulse?.quarterlyGdpPct !== undefined;
      gdpEnsemble = {
        indicator: 'gdp',
        latestPeriod: wbGdp?.latestPeriod ?? pulse?.fieldMeta?.quarterlyGdpPct?.period ?? '',
        targetPeriod: wbGdp?.targetPeriod ?? '',
        latestValue: wbGdp ? round2(wbGdp.latestValue) : 0,
        bridgedFromLiveMacro: false,
        suppressedReason: hadStaleSource
          ? 'dữ liệu nguồn đã cũ hoặc không rõ kỳ'
          : 'thiếu dữ liệu nguồn GDP quý',
        ...(wbGdp
          ? {
              holdoutMae: round2(wbGdp.modelMae),
              baselineMae: round2(wbGdp.baselineMae),
              evaluationCount: wbGdp.evaluationCount,
            }
          : {}),
        beatsBaseline: wbGdpBeatsBaseline,
        components: {
          portTradePp,
          industryFdiPp,
          hydropowerPp,
          tariffNewsPp,
          financialConditionsPp,
        },
        ...(verification?.byDomain?.vn_gdp ? { ledgerAccuracy: verification.byDomain.vn_gdp } : {}),
      };
    }
  }

  // =========================================================================
  // 3. 30-DAY MARITIME EXPORT MOMENTUM NOWCAST
  // =========================================================================
  const exportNowcast = buildExportNowcast(portWatch, pulse, now);

  // =========================================================================
  // 4. RANKED CAUSAL DRIVERS & GROUNDED NEWS CITATIONS
  // =========================================================================
  if (!cpiEnsemble.suppressedReason) {
    if (ron95 || brent) {
      const fuelNote = ron95
        ? `${ron95.name}${ron95.changeVnd ? ` (${ron95.changeVnd > 0 ? '+' : ''}${ron95.changeVnd.toLocaleString('vi-VN')}đ)` : ''}`
        : 'Dầu thô quốc tế';
      const brentNote = brent ? ` & ${brent.symbol} ($${brent.price.toFixed(1)})` : '';
      pushDriver('cpi-fuel', 'cpi', `Giá nhiên liệu: ${fuelNote}${brentNote}`, fuelImpulsePp, ron95?.source ?? 'Petrolimex / Brent');
    }
    if (usdVnd !== undefined) {
      pushDriver(
        'cpi-fx',
        'cpi',
        `Truyền dẫn tỷ giá USD/VND (${Math.round(usdVnd).toLocaleString('vi-VN')}đ vs mốc 26.150đ)`,
        fxPassThroughPp,
        vcbUsdVnd !== undefined ? 'Vietcombank' : 'FX Spot',
      );
    }
    pushDriver(
      'cpi-supply-news',
      'cpi',
      cpiNewsEnv.hasWeatherShock
        ? 'Xung lượng tin lạm phát & gián đoạn thời tiết / điện năng'
        : 'Xung lượng báo chí giá cả & năng lượng (CPI / Fuel)',
      newsSupplyShockPp,
      'Báo chí đa nguồn & EVN',
    );
    pushDriver(
      'cpi-monetary-rates',
      'cpi',
      'Độ mở thanh khoản lãi suất liên ngân hàng & huy động 12T',
      financialRatesPp,
      'SBV / WiChart',
    );
  }

  if (!gdpEnsemble.suppressedReason) {
    if (portTradeDelta !== undefined) {
      pushDriver(
        'gdp-portwatch',
        'gdp',
        `Lưu lượng XNK 10 cảng biển VN (Δ 7N/30N ${portTradeDelta >= 0 ? '+' : ''}${portTradeDelta.toFixed(1)}%)`,
        portTradePp,
        'IMF PortWatch',
      );
    }
    const indParts: string[] = [];
    if (pmi !== undefined) indParts.push(`PMI ${pmi.toFixed(1)}`);
    if (iipYoy !== undefined) indParts.push(`IIP ${iipYoy >= 0 ? '+' : ''}${iipYoy.toFixed(1)}%`);
    if (fdiDisbursed !== undefined) indParts.push(`FDI $${fdiDisbursed.toFixed(1)}B`);
    if (indParts.length > 0) {
      pushDriver(
        'gdp-industry-fdi',
        'gdp',
        `Động lực sản xuất & giải ngân (${indParts.join(' · ')})`,
        industryFdiPp,
        'NSO / WiChart',
      );
    }
    if (hydropowerPp !== 0 && cpiNewsEnv.avgReservoirPct !== undefined) {
      pushDriver(
        'gdp-hydropower',
        'gdp',
        `Tích nước hữu ích ${reservoirCount} hồ thủy điện EVN (${cpiNewsEnv.avgReservoirPct.toFixed(0)}%)`,
        hydropowerPp,
        'EVN Thủy điện',
      );
    }
    pushDriver(
      'gdp-tariff-news',
      'gdp',
      'Xung lượng tin thương mại, đơn hàng & thuế quan',
      tariffNewsPp,
      'Luồng tin đa nguồn',
    );
    pushDriver(
      'gdp-fin-conditions',
      'gdp',
      'Điều kiện tín dụng nội địa & kỳ vọng lãi suất toàn cầu',
      financialConditionsPp,
      'VBMA / Polymarket',
    );
  }

  drivers.sort((a, b) => Math.abs(b.impactPp) - Math.abs(a.impactPp));

  return {
    generatedAt: now,
    cpiEnsemble,
    gdpEnsemble,
    exportNowcast,
    drivers: drivers.slice(0, 6),
    evidenceNews: selectEvidenceNews(enrichedNews),
  };
}
