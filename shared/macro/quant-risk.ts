/**
 * Quantitative Risk, Drawdown, Volatility & Cross-Asset Correlation Engine.
 *
 * Adapted in strict TypeScript from `ranaroussi/quantstats` (Apache-2.0) and
 * `OpenBB-finance/OpenBB` (`openbb-quantitative` / `openbb-technical`, MIT)
 * directly over daily OHLCV `MarketChartSeries` (zero invented defaults).
 */

import type { MarketChartSeries } from '../types';

export interface DrawdownPoint {
  time: string;
  drawdownPct: number;
}

export interface AssetQuantRiskMetrics {
  symbol: string;
  name: string;
  unit?: string;
  latestClose: number;
  sampleBars: number;
  /** Current underwater drawdown from trailing rolling peak (<= 0%). */
  currentDrawdownPct: number;
  /** Worst peak-to-trough drawdown across the bar window (<= 0%). */
  maxDrawdown1yPct: number;
  /** Annualized realized volatility (%) using sqrt(252) for equities/commodities or sqrt(365) for crypto. */
  annualizedVolPct: number;
  return20dPct?: number;
  return60dPct?: number;
  returnWindowPct: number;
  /** Annualized Sortino ratio (excess return over downside deviation, target 4.0% p.a.). */
  sortinoRatio?: number;
  /** Calmar ratio (annualized return divided by |maxDrawdown|). */
  calmarRatio?: number;
  /** 20-session Bollinger Bandwidth (%) = (4 * std20 / sma20) * 100. */
  bollingerWidthPct?: number;
  /** True when current 20-day Bollinger Bandwidth is in the lowest 15% of the trailing 120 sessions. */
  volatilitySqueeze?: boolean;
  drawdownCurve: DrawdownPoint[];
  retained?: boolean;
}

export interface CrossAssetCorrelationPair {
  assetA: string;
  assetB: string;
  correlation: number;
  overlapDays: number;
}

export interface QuantRiskReport {
  assets: AssetQuantRiskMetrics[];
  correlations: CrossAssetCorrelationPair[];
  vnCorrelationRegime?: {
    badge: string;
    tone: 'bullish' | 'neutral' | 'bearish';
    summary: string;
  };
}

const RISK_FREE_ANNUAL = 0.04;

export function isFreshQuantRiskSeries(series: MarketChartSeries, now: number): boolean {
  const observed = series.observedAt;
  const lastDay = series.bars.filter((bar) => bar && Number.isFinite(bar.close) && bar.close > 0).at(-1)?.time;
  const day = lastDay && /^\d{4}-\d{2}-\d{2}$/.test(lastDay) ? Date.parse(`${lastDay}T00:00:00Z`) : NaN;
  const maxAge = (series.symbol === 'BTC' ? 2 : 7) * 86_400_000;
  return observed !== undefined && Number.isFinite(observed) && observed > 0 && observed <= now &&
    now - observed <= maxAge && Number.isFinite(day) && new Date(day).toISOString().slice(0, 10) === lastDay &&
    day <= now && now - day <= maxAge;
}

export function computeAssetQuantRisk(series: MarketChartSeries): AssetQuantRiskMetrics | null {
  const bars = series.bars.filter(
    (b) => b && typeof b.close === 'number' && Number.isFinite(b.close) && b.close > 0,
  );
  if (bars.length < 22) return null;

  const tradingDaysPerYear = series.symbol === 'BTC' ? 365 : 252;
  const rfDaily = RISK_FREE_ANNUAL / tradingDaysPerYear;

  let runningPeak = bars[0].close;
  let maxDrawdown = 0;
  const drawdownCurve: DrawdownPoint[] = [];
  const dailyReturns: number[] = [];

  for (let i = 0; i < bars.length; i += 1) {
    const c = bars[i].close;
    if (c > runningPeak) runningPeak = c;
    const dd = ((c - runningPeak) / runningPeak) * 100;
    if (dd < maxDrawdown) maxDrawdown = dd;
    drawdownCurve.push({
      time: bars[i].time,
      drawdownPct: Number(dd.toFixed(2)),
    });

    if (i > 0) {
      const prev = bars[i - 1].close;
      if (prev > 0) {
        dailyReturns.push((c - prev) / prev);
      }
    }
  }

  if (dailyReturns.length < 20) return null;

  const n = dailyReturns.length;
  const meanRet = dailyReturns.reduce((s, r) => s + r, 0) / n;
  const variance =
    dailyReturns.reduce((s, r) => s + (r - meanRet) * (r - meanRet), 0) / Math.max(1, n - 1);
  const dailyStd = Math.sqrt(Math.max(0, variance));
  const annualizedVolPct = Number((dailyStd * Math.sqrt(tradingDaysPerYear) * 100).toFixed(1));

  const latest = bars[bars.length - 1].close;
  const first = bars[0].close;
  const returnWindowPct = Number((((latest - first) / first) * 100).toFixed(2));
  const return20dPct =
    bars.length > 20
      ? Number((((latest - bars[bars.length - 21].close) / bars[bars.length - 21].close) * 100).toFixed(2))
      : undefined;
  const return60dPct =
    bars.length > 60
      ? Number((((latest - bars[bars.length - 61].close) / bars[bars.length - 61].close) * 100).toFixed(2))
      : undefined;

  // Compound annualized return over observed bar span
  const years = Math.max(0.15, n / tradingDaysPerYear);
  const cagr = Math.pow(latest / first, 1 / years) - 1;

  // QuantStats Sortino Ratio: excess annualized return / annualized downside deviation
  let downsideSqSum = 0;
  for (const r of dailyReturns) {
    const diff = Math.min(0, r - rfDaily);
    downsideSqSum += diff * diff;
  }
  const downsideDevAnnual = Math.sqrt(downsideSqSum / n) * Math.sqrt(tradingDaysPerYear);
  const sortinoRatio =
    downsideDevAnnual >= 0.005
      ? Number(Math.max(-5, Math.min(8, (cagr - RISK_FREE_ANNUAL) / downsideDevAnnual)).toFixed(2))
      : undefined;

  const absMaxDd = Math.abs(maxDrawdown) / 100;
  const calmarRatio =
    absMaxDd >= 0.015 ? Number(Math.max(-5, Math.min(10, cagr / absMaxDd)).toFixed(2)) : undefined;

  // 20-session Bollinger Bandwidth & 120-session Volatility Squeeze detection (zero slice/map allocations)
  let bollingerWidthPct: number | undefined;
  let volatilitySqueeze: boolean | undefined;
  if (bars.length >= 25) {
    const bwHistory: number[] = [];
    const startIdx = Math.max(19, bars.length - 120);
    for (let end = startIdx; end < bars.length; end += 1) {
      let sum = 0;
      for (let j = end - 19; j <= end; j += 1) sum += bars[j].close;
      const sma20 = sum / 20;
      if (sma20 <= 0) continue;
      let sqDiffSum = 0;
      for (let j = end - 19; j <= end; j += 1) {
        const d = bars[j].close - sma20;
        sqDiffSum += d * d;
      }
      const std20 = Math.sqrt(sqDiffSum / 20);
      bwHistory.push(((4 * std20) / sma20) * 100);
    }
    if (bwHistory.length > 0) {
      const currentBw = bwHistory[bwHistory.length - 1];
      bollingerWidthPct = Number(currentBw.toFixed(1));
      if (bwHistory.length >= 40) {
        const sortedBw = bwHistory.toSorted((a, b) => a - b);
        const p15 = sortedBw[Math.floor(sortedBw.length * 0.15)];
        volatilitySqueeze = currentBw <= p15;
      }
    }
  }

  return {
    symbol: series.symbol,
    name: series.name,
    ...(series.unit ? { unit: series.unit } : {}),
    latestClose: latest,
    sampleBars: bars.length,
    currentDrawdownPct: drawdownCurve[drawdownCurve.length - 1].drawdownPct,
    maxDrawdown1yPct: Number(maxDrawdown.toFixed(2)),
    annualizedVolPct,
    ...(return20dPct !== undefined ? { return20dPct } : {}),
    ...(return60dPct !== undefined ? { return60dPct } : {}),
    returnWindowPct,
    ...(sortinoRatio !== undefined ? { sortinoRatio } : {}),
    ...(calmarRatio !== undefined ? { calmarRatio } : {}),
    ...(bollingerWidthPct !== undefined ? { bollingerWidthPct } : {}),
    ...(volatilitySqueeze !== undefined ? { volatilitySqueeze } : {}),
    drawdownCurve,
    ...(series.retained ? { retained: true } : {}),
  };
}

function pearsonCorrelation(xs: readonly number[], ys: readonly number[]): number | null {
  const n = Math.min(xs.length, ys.length);
  if (n < 20) return null;
  let sumX = 0;
  let sumY = 0;
  for (let i = 0; i < n; i += 1) {
    sumX += xs[i];
    sumY += ys[i];
  }
  const meanX = sumX / n;
  const meanY = sumY / n;
  let cov = 0;
  let varX = 0;
  let varY = 0;
  for (let i = 0; i < n; i += 1) {
    const dx = xs[i] - meanX;
    const dy = ys[i] - meanY;
    cov += dx * dy;
    varX += dx * dx;
    varY += dy * dy;
  }
  if (varX <= 1e-12 || varY <= 1e-12) return null;
  const r = cov / Math.sqrt(varX * varY);
  return Number(Math.max(-1, Math.min(1, r)).toFixed(2));
}

function buildCloseMap(series: MarketChartSeries): Map<string, number> {
  const out = new Map<string, number>();
  for (const b of series.bars) {
    if (b?.time && typeof b.close === 'number' && Number.isFinite(b.close) && b.close > 0) {
      out.set(b.time, b.close);
    }
  }
  return out;
}

/** Closes set in the US session (after HOSE closes the same calendar day). BTC uses UTC days, so it is not lagged. */
const US_SESSION_SYMBOLS = new Set(['S&P 500', 'SOX Semi', 'Gold', 'WTI Crude']);

const TARGET_CORRELATION_PAIRS: ReadonlyArray<[string, string]> = [
  ['VN-Index', 'S&P 500'],
  ['VN-Index', 'SOX Semi'],
  ['VN-Index', 'Gold'],
  ['VN-Index', 'WTI Crude'],
  ['VN-Index', 'BTC'],
  ['S&P 500', 'Gold'],
  ['S&P 500', 'BTC'],
  ['Gold', 'WTI Crude'],
];

export function evaluateQuantRiskReport(
  chartSeries: readonly MarketChartSeries[] | undefined,
  windowDays = 60,
): QuantRiskReport | null {
  if (!chartSeries || chartSeries.length === 0) return null;

  const assets: AssetQuantRiskMetrics[] = [];
  const closeMaps = new Map<string, Map<string, number>>();

  for (const s of chartSeries) {
    const metrics = computeAssetQuantRisk(s);
    if (metrics) {
      assets.push(metrics);
      closeMaps.set(s.symbol, buildCloseMap(s));
    }
  }
  if (assets.length === 0) return null;

  const correlations: CrossAssetCorrelationPair[] = [];
  for (const [a, b] of TARGET_CORRELATION_PAIRS) {
    const mapA = closeMaps.get(a);
    const mapB = closeMaps.get(b);
    if (!mapA || !mapB) continue;

    const xs: number[] = [];
    const ys: number[] = [];
    if (a === 'VN-Index' && US_SESSION_SYMBOLS.has(b)) {
      // HOSE closes (15:00 ICT) before the US session opens, so day t in Vietnam reacts to the US day
      // before it: pair each VN-Index return with the US return of the last session that closed earlier.
      const datesA = [...mapA.keys()].sort();
      const datesB = [...mapB.keys()].sort();
      const lastBBefore = (day: string) => {
        let lo = 0;
        let hi = datesB.length - 1;
        let found = -1;
        while (lo <= hi) {
          const mid = (lo + hi) >> 1;
          if (datesB[mid] < day) { found = mid; lo = mid + 1; } else hi = mid - 1;
        }
        return found;
      };
      let lastPaired = -1;
      for (let i = 1; i < datesA.length; i += 1) {
        const j = lastBBefore(datesA[i]);
        // Each US session is used once; a VN holiday gap would otherwise reuse it.
        if (j < 1 || j === lastPaired || datesB[j] < datesA[i - 1]) continue;
        lastPaired = j;
        const prevA = mapA.get(datesA[i - 1])!;
        const prevB = mapB.get(datesB[j - 1])!;
        xs.push((mapA.get(datesA[i])! - prevA) / prevA);
        ys.push((mapB.get(datesB[j])! - prevB) / prevB);
      }
      xs.splice(0, Math.max(0, xs.length - windowDays));
      ys.splice(0, Math.max(0, ys.length - windowDays));
    } else {
      // Synchronize dates first so multi-day holiday/weekend spans (e.g. VN-Index vs 24/7 BTC) match identically
      const sharedDates = [...mapA.keys()].filter((d) => mapB.has(d)).sort();
      const recentDates = sharedDates.slice(-(windowDays + 1));
      for (let i = 1; i < recentDates.length; i += 1) {
        const prevA = mapA.get(recentDates[i - 1])!;
        const currA = mapA.get(recentDates[i])!;
        const prevB = mapB.get(recentDates[i - 1])!;
        const currB = mapB.get(recentDates[i])!;
        xs.push((currA - prevA) / prevA);
        ys.push((currB - prevB) / prevB);
      }
    }
    if (xs.length < 22) continue;
    const r = pearsonCorrelation(xs, ys);
    if (r !== null) {
      correlations.push({
        assetA: a,
        assetB: b,
        correlation: r,
        overlapDays: xs.length,
      });
    }
  }

  const vniMetrics = assets.find((x) => x.symbol === 'VN-Index');
  const spxMetrics = assets.find((x) => x.symbol === 'S&P 500');
  const vniSpxCorr = correlations.find(
    (c) => c.assetA === 'VN-Index' && c.assetB === 'S&P 500',
  )?.correlation;

  let vnCorrelationRegime: QuantRiskReport['vnCorrelationRegime'];
  if (vniMetrics && vniSpxCorr !== undefined) {
    if (
      vniSpxCorr >= 0.42 &&
      vniMetrics.currentDrawdownPct <= -6 &&
      (spxMetrics?.currentDrawdownPct ?? 0) <= -5
    ) {
      vnCorrelationRegime = {
        badge: 'GIẢM ĐỒNG THỜI VỚI THỊ TRƯỜNG MỸ',
        tone: 'bearish',
        summary: `Tương quan 60 phiên VN-Index ↔ S&P 500 dâng cao (r = ${vniSpxCorr >= 0 ? '+' : ''}${vniSpxCorr.toFixed(2)}) kèm sụt giảm đồng thời — đa dạng hóa cổ phiếu quốc tế giảm hiệu quả ngắn hạn.`,
      };
    } else if (Math.abs(vniSpxCorr) < 0.2) {
      vnCorrelationRegime = {
        badge: 'TƯƠNG QUAN THẤP VỚI MỸ',
        tone: 'bullish',
        summary: `Tương quan 60 phiên VN-Index ↔ S&P 500 rất thấp (r = ${vniSpxCorr >= 0 ? '+' : ''}${vniSpxCorr.toFixed(2)}) — VN-Index ít liên động với S&P 500.`,
      };
    } else if (vniSpxCorr < 0) {
      vnCorrelationRegime = {
        badge: `ĐI NGƯỢC CHIỀU VỚI MỸ (r = ${vniSpxCorr.toFixed(2)})`,
        tone: 'neutral',
        summary: `VN-Index thường đi ngược S&P 500 trong ${correlations[0]?.overlapDays ?? 60} phiên giao nhau gần nhất; mức sụt giảm hiện tại ${vniMetrics.currentDrawdownPct.toFixed(2)}% so đỉnh 1 năm.`,
      };
    } else {
      vnCorrelationRegime = {
        badge: `ĐI CÙNG NHAU VỪA PHẢI (r = ${vniSpxCorr >= 0 ? '+' : ''}${vniSpxCorr.toFixed(2)})`,
        tone: 'neutral',
        summary: `VN-Index biến động cùng chiều vừa phải với S&P 500 trong ${correlations[0]?.overlapDays ?? 60} phiên giao nhau gần nhất; mức sụt giảm hiện tại ${vniMetrics.currentDrawdownPct.toFixed(2)}% so đỉnh 1 năm.`,
      };
    }
  }

  return {
    assets,
    correlations,
    ...(vnCorrelationRegime ? { vnCorrelationRegime } : {}),
  };
}
