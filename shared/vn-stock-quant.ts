import {
  bollinger,
  candlePatterns,
  ema,
  macd,
  marketHealth,
  rsi,
  supportResistance,
  volumeZScore,
  type BollingerResult,
  type CandlePatternHit,
  type MacdResult,
  type PriceZone,
} from 'vnstock-js/indicators';
import type { MarketOhlcBar, VnBacktestPreset } from './types';

/** Vietnam statutory round-trip execution friction: ~0.15% buy + ~0.15% sell brokerage + 0.10% sell PIT (~0.35% conservative online tier). */
export const VN_ROUNDTRIP_COST_PCT = 0.35;

/** Vietnam HOSE/HNX/UPCoM T+2.5 settlement: shares bought on session T+0 cannot be sold until session T+2 afternoon (minimum 3 sessions counting entry day). */
export const VN_MIN_SETTLEMENT_SESSIONS = 3;

export type { VnBacktestPreset };

export interface VnChartTechnicalAnalysis {
  bollinger: BollingerResult[];
  macd: MacdResult[];
  zones: PriceZone[];
  latestCandlePattern: CandlePatternHit | null;
  latestVolumeZ: number | null;
  macdState: 'bullish_cross' | 'bearish_cross' | 'positive' | 'negative' | 'neutral';
}

export interface VnOneilMarketHealth {
  status: 'uptrend' | 'pressure' | 'correction';
  statusLabelVi: string;
  distributionCount: number;
  lastFtdDate: string | null;
}

export interface VnBacktestTrade {
  entryTime: string;
  exitTime: string;
  entryPrice: number;
  exitPrice: number;
  heldSessions: number;
  outcome: 'tp' | 'sl' | 'timeout';
  grossReturnPct: number;
  netReturnPct: number;
}

export interface VnBacktestSummary {
  preset: VnBacktestPreset;
  trades: VnBacktestTrade[];
  tradesCount: number;
  winRatePct: number | null;
  avgNetReturnPct: number | null;
  bestNetPct: number | null;
  worstNetPct: number | null;
}

function sanitizeOhlcBars(bars: readonly MarketOhlcBar[]): MarketOhlcBar[] {
  return bars.filter(
    (b) =>
      Boolean(b?.time) &&
      Number.isFinite(b.open) &&
      b.open > 0 &&
      Number.isFinite(b.high) &&
      b.high > 0 &&
      Number.isFinite(b.low) &&
      b.low > 0 &&
      Number.isFinite(b.close) &&
      b.close > 0 &&
      b.high >= b.low,
  );
}

function toVnstockBars(bars: readonly MarketOhlcBar[]) {
  return bars.map((b) => ({
    time: b.time,
    open: b.open,
    high: b.high,
    low: b.low,
    close: b.close,
    volume: typeof b.volume === 'number' && Number.isFinite(b.volume) && b.volume >= 0 ? b.volume : 0,
    value: null as number | null,
  }));
}

export function analyzeChartTechnicals(bars: readonly MarketOhlcBar[]): VnChartTechnicalAnalysis {
  const cleanBars = sanitizeOhlcBars(bars);
  if (cleanBars.length < 15) {
    return {
      bollinger: [],
      macd: [],
      zones: [],
      latestCandlePattern: null,
      latestVolumeZ: null,
      macdState: 'neutral',
    };
  }

  const vBars = toVnstockBars(cleanBars);
  const bb = cleanBars.length >= 20 ? bollinger(vBars, { period: 20, stddev: 2 }) : [];
  const macdSeries = cleanBars.length >= 35 ? macd(vBars, { fast: 12, slow: 26, signal: 9 }) : [];
  const zones =
    cleanBars.length >= 20
      ? supportResistance(vBars, { window: 5, maxZones: 4, minTouches: 2 })
      : [];
  const patterns = candlePatterns(vBars);
  const volZ = cleanBars.length >= 21 ? volumeZScore(vBars, { period: 20 }) : [];

  const lastMacd = macdSeries.at(-1);
  const prevMacd = macdSeries.at(-2);
  let macdState: VnChartTechnicalAnalysis['macdState'] = 'neutral';
  if (
    lastMacd &&
    lastMacd.macd !== null &&
    Number.isFinite(lastMacd.macd) &&
    lastMacd.signal !== null &&
    Number.isFinite(lastMacd.signal) &&
    lastMacd.histogram !== null &&
    Number.isFinite(lastMacd.histogram)
  ) {
    const prevHist =
      prevMacd?.histogram !== null && prevMacd?.histogram !== undefined && Number.isFinite(prevMacd.histogram)
        ? prevMacd.histogram
        : null;
    if (prevHist !== null && prevHist <= 0 && lastMacd.histogram > 0) {
      macdState = 'bullish_cross';
    } else if (prevHist !== null && prevHist >= 0 && lastMacd.histogram < 0) {
      macdState = 'bearish_cross';
    } else {
      macdState = lastMacd.histogram >= 0 ? 'positive' : 'negative';
    }
  }

  // Only surface a candlestick pattern if it occurred within the latest 3 sessions
  const recentCutoffIdx = Math.max(0, cleanBars.length - 3);
  const recentTimes = new Set(cleanBars.slice(recentCutoffIdx).map((b) => b.time));
  let recentPattern: CandlePatternHit | null = null;
  for (let i = patterns.length - 1; i >= 0; i -= 1) {
    if (recentTimes.has(patterns[i].time)) {
      recentPattern = patterns[i];
      break;
    }
  }
  const lastZ = volZ.at(-1)?.z ?? null;

  return {
    bollinger: bb,
    macd: macdSeries,
    zones,
    latestCandlePattern: recentPattern,
    latestVolumeZ: lastZ !== null && Number.isFinite(lastZ) ? Number(lastZ.toFixed(2)) : null,
    macdState,
  };
}

export function evaluateVnIndexOneilHealth(bars: readonly MarketOhlcBar[]): VnOneilMarketHealth {
  const cleanBars = sanitizeOhlcBars(bars);
  if (cleanBars.length < 30) {
    return {
      status: 'uptrend',
      statusLabelVi: 'Đang tích lũy dữ liệu',
      distributionCount: 0,
      lastFtdDate: null,
    };
  }
  const vBars = toVnstockBars(cleanBars);
  const res = marketHealth(vBars);
  let lastFtd: string | null = null;
  for (let i = res.events.length - 1; i >= 0; i -= 1) {
    if (res.events[i].type === 'ftd') {
      lastFtd = res.events[i].time;
      break;
    }
  }
  const statusLabelVi =
    res.status === 'uptrend'
      ? 'Xu hướng tăng được hỗ trợ'
      : res.status === 'pressure'
        ? 'Xu hướng tăng chịu áp lực phân phối'
        : 'Thị trường trong nhịp điều chỉnh';

  return {
    status: res.status,
    statusLabelVi,
    distributionCount: res.distributionCount,
    lastFtdDate: lastFtd,
  };
}

export function runVnT25SignalBacktest(
  bars: readonly MarketOhlcBar[],
  preset: VnBacktestPreset,
  opts?: { tpPct?: number; slPct?: number; maxHold?: number },
): VnBacktestSummary {
  const tpPct = opts?.tpPct ?? 8;
  const slPct = opts?.slPct ?? 5;
  const maxHold = Math.max(VN_MIN_SETTLEMENT_SESSIONS, opts?.maxHold ?? 15);

  const cleanBars = sanitizeOhlcBars(bars);
  if (cleanBars.length < 22) {
    return {
      preset,
      trades: [],
      tradesCount: 0,
      winRatePct: null,
      avgNetReturnPct: null,
      bestNetPct: null,
      worstNetPct: null,
    };
  }

  const vBars = toVnstockBars(cleanBars);
  const rsiSeries =
    preset === 'rsi_oversold' || preset === 'volume_catalyst_surge'
      ? rsi(vBars, { period: 14 })
      : [];
  const volZSeries =
    preset === 'volume_catalyst_surge' && cleanBars.length >= 21
      ? volumeZScore(vBars, { period: 20 })
      : [];
  const ema20 = preset === 'ema20_50_cross' ? ema(vBars, { period: 20 }) : [];
  const ema50 = preset === 'ema20_50_cross' ? ema(vBars, { period: 50 }) : [];

  const trades: VnBacktestTrade[] = [];
  let cursor = preset === 'rsi_oversold' ? 15 : preset === 'ema20_50_cross' ? 50 : 20;

  while (cursor < cleanBars.length - VN_MIN_SETTLEMENT_SESSIONS) {
    let triggered = false;
    if (preset === 'breakout_20d' && cursor >= 20) {
      let priorHigh = -Infinity;
      for (let j = cursor - 20; j < cursor; j += 1) {
        if (cleanBars[j].high > priorHigh) priorHigh = cleanBars[j].high;
      }
      triggered = cleanBars[cursor].close > priorHigh;
    } else if (preset === 'rsi_oversold' && cursor >= 15) {
      const prevR = rsiSeries[cursor - 1]?.rsi ?? null;
      const curR = rsiSeries[cursor]?.rsi ?? null;
      triggered =
        prevR !== null &&
        curR !== null &&
        Number.isFinite(prevR) &&
        Number.isFinite(curR) &&
        prevR <= 32 &&
        curR > 32;
    } else if (preset === 'ema20_50_cross' && cursor >= 50) {
      const p20 = ema20[cursor - 1]?.ema ?? null;
      const p50 = ema50[cursor - 1]?.ema ?? null;
      const c20 = ema20[cursor]?.ema ?? null;
      const c50 = ema50[cursor]?.ema ?? null;
      triggered =
        p20 !== null &&
        p50 !== null &&
        c20 !== null &&
        c50 !== null &&
        Number.isFinite(p20) &&
        Number.isFinite(p50) &&
        Number.isFinite(c20) &&
        Number.isFinite(c50) &&
        p20 <= p50 &&
        c20 > c50;
    } else if (preset === 'volume_catalyst_surge' && cursor >= 20) {
      let sumVol20 = 0;
      for (let j = cursor - 20; j < cursor; j += 1) {
        sumVol20 += vBars[j].volume;
      }
      const avgVol20 = sumVol20 / 20;
      const curVol = vBars[cursor].volume;
      const volZ = volZSeries[cursor]?.z ?? null;
      const hasVolSurge =
        avgVol20 > 0 &&
        ((volZ !== null && Number.isFinite(volZ) && volZ >= 1.5) || curVol >= 1.8 * avgVol20);
      const curBar = cleanBars[cursor];
      const prevBar = cleanBars[cursor - 1];
      const isBullishExpansion = curBar.close > curBar.open && curBar.close > prevBar.close;
      const curR = rsiSeries[cursor]?.rsi ?? null;
      const rsiNotOverbought = curR !== null && Number.isFinite(curR) && curR <= 76;
      triggered = hasVolSurge && isBullishExpansion && rsiNotOverbought;
    }

    if (!triggered) {
      cursor += 1;
      continue;
    }

    const entryIdx = cursor + 1;
    const entryBar = cleanBars[entryIdx];
    if (!entryBar || entryBar.open <= 0) {
      cursor += 1;
      continue;
    }

    const entryPrice = entryBar.open;
    const tpPrice = entryPrice * (1 + tpPct / 100);
    const slPrice = entryPrice * (1 - slPct / 100);

    let exitIdx = Math.min(cleanBars.length - 1, entryIdx + maxHold - 1);
    let exitPrice = cleanBars[exitIdx].close;
    let outcome: VnBacktestTrade['outcome'] = 'timeout';

    // Shares bought on entryIdx (T+0) settle at 13:00 afternoon of entryIdx + 2 (T+2 -> 3rd session).
    // Morning ATO `b.open` on T+2 is NOT tradable; gap-open fills apply only from T+3 (k > firstSellableIdx).
    const firstSellableIdx = entryIdx + VN_MIN_SETTLEMENT_SESSIONS - 1;
    if (firstSellableIdx >= cleanBars.length) break;

    for (let k = firstSellableIdx; k <= Math.min(cleanBars.length - 1, entryIdx + maxHold - 1); k += 1) {
      const b = cleanBars[k];
      if (k === firstSellableIdx) {
        if (b.low <= slPrice) {
          exitIdx = k;
          exitPrice = Math.min(slPrice, b.close);
          outcome = 'sl';
          break;
        }
        // Afternoon T+2 TP fill requires price to be >= tpPrice after 13:00 (not a morning-only gap that faded)
        if (b.high >= tpPrice && (b.close >= tpPrice || b.open <= tpPrice)) {
          exitIdx = k;
          exitPrice = b.low > tpPrice ? b.close : tpPrice;
          outcome = 'tp';
          break;
        }
      } else {
        if (b.low <= slPrice) {
          exitIdx = k;
          exitPrice = b.open < slPrice ? b.open : slPrice;
          outcome = 'sl';
          break;
        }
        if (b.high >= tpPrice) {
          exitIdx = k;
          exitPrice = b.open > tpPrice ? b.open : tpPrice;
          outcome = 'tp';
          break;
        }
      }
    }

    const heldSessions = exitIdx - entryIdx + 1;
    const grossReturnPct = Number((((exitPrice - entryPrice) / entryPrice) * 100).toFixed(2));
    const netReturnPct = Number((grossReturnPct - VN_ROUNDTRIP_COST_PCT).toFixed(2));

    trades.push({
      entryTime: entryBar.time,
      exitTime: cleanBars[exitIdx].time,
      entryPrice: Number(entryPrice.toFixed(2)),
      exitPrice: Number(exitPrice.toFixed(2)),
      heldSessions,
      outcome,
      grossReturnPct,
      netReturnPct,
    });

    // Do not overlap trades on the same symbol
    cursor = exitIdx + 1;
  }

  if (trades.length === 0) {
    return {
      preset,
      trades: [],
      tradesCount: 0,
      winRatePct: null,
      avgNetReturnPct: null,
      bestNetPct: null,
      worstNetPct: null,
    };
  }

  const wins = trades.filter((t) => t.netReturnPct > 0).length;
  const netList = trades.map((t) => t.netReturnPct);
  const avgNet = netList.reduce((acc, v) => acc + v, 0) / trades.length;

  return {
    preset,
    trades,
    tradesCount: trades.length,
    winRatePct: Number(((wins / trades.length) * 100).toFixed(1)),
    avgNetReturnPct: Number(avgNet.toFixed(2)),
    bestNetPct: Number(Math.max(...netList).toFixed(2)),
    worstNetPct: Number(Math.min(...netList).toFixed(2)),
  };
}

export interface VolumeProfileBin {
  lowPrice: number;
  highPrice: number;
  midPrice: number;
  volume: number;
  buyVolume: number;
  sellVolume: number;
  /** Normalized 0..1 relative to the Point of Control (max bin volume). */
  ratioToMax: number;
  isPoc: boolean;
  inValueArea: boolean;
}

export interface VolumeProfileResult {
  bins: VolumeProfileBin[];
  pocPrice: number;
  valPrice: number;
  vahPrice: number;
  totalVolume: number;
  maxBinVolume: number;
}

/**
 * Computes Visible-Range Volume Profile (VPVR) with Point of Control (POC)
 * and 70% Value Area (VAL..VAH, grown one bin at a time toward the heavier side) across OHLCV bars.
 */
export function computeVolumeProfile(
  rawBars: readonly MarketOhlcBar[],
  numBins = 20,
  valueAreaFraction = 0.7,
): VolumeProfileResult | null {
  const cleanBars = sanitizeOhlcBars(rawBars);
  if (cleanBars.length < 5 || numBins < 4) return null;

  let minLow = Number.POSITIVE_INFINITY;
  let maxHigh = Number.NEGATIVE_INFINITY;
  let totalVolume = 0;

  for (const b of cleanBars) {
    const vol = typeof b.volume === 'number' && Number.isFinite(b.volume) && b.volume > 0 ? b.volume : 0;
    if (vol <= 0) continue;
    if (b.low < minLow) minLow = b.low;
    if (b.high > maxHigh) maxHigh = b.high;
    totalVolume += vol;
  }

  if (totalVolume <= 0 || !Number.isFinite(minLow) || !Number.isFinite(maxHigh)) return null;

  const span = Math.max(maxHigh - minLow, minLow * 0.005, 1e-4);
  const step = span / numBins;
  const decimals = maxHigh >= 100 ? 2 : 3;

  const buyArr = new Float64Array(numBins);
  const sellArr = new Float64Array(numBins);

  for (const b of cleanBars) {
    const vol = typeof b.volume === 'number' && Number.isFinite(b.volume) && b.volume > 0 ? b.volume : 0;
    if (vol <= 0) continue;
    const isBull = b.close >= b.open;
    const barRange = b.high - b.low;

    if (barRange <= 1e-9) {
      const idx = Math.min(numBins - 1, Math.max(0, Math.floor((b.close - minLow) / step)));
      if (isBull) buyArr[idx] += vol;
      else sellArr[idx] += vol;
      continue;
    }

    const startIdx = Math.max(0, Math.floor((b.low - minLow) / step));
    const endIdx = Math.min(numBins - 1, Math.floor((b.high - minLow) / step));
    for (let idx = startIdx; idx <= endIdx; idx += 1) {
      const binLow = minLow + idx * step;
      const binHigh = binLow + step;
      const overlap = Math.max(0, Math.min(b.high, binHigh) - Math.max(b.low, binLow));
      if (overlap <= 0) continue;
      const alloc = vol * (overlap / barRange);
      if (isBull) buyArr[idx] += alloc;
      else sellArr[idx] += alloc;
    }
  }

  let pocIdx = 0;
  let maxBinVolume = 0;
  let allocatedTotal = 0;
  for (let i = 0; i < numBins; i += 1) {
    const v = buyArr[i] + sellArr[i];
    allocatedTotal += v;
    if (v > maxBinVolume) {
      maxBinVolume = v;
      pocIdx = i;
    }
  }
  if (maxBinVolume <= 0 || allocatedTotal <= 0) return null;

  // Expand outward from POC greedily to accumulate 70% Value Area
  const clampedFraction = Math.min(0.95, Math.max(0.2, valueAreaFraction));
  const targetVolume = allocatedTotal * clampedFraction;
  let accumulated = buyArr[pocIdx] + sellArr[pocIdx];
  let lowIdx = pocIdx;
  let highIdx = pocIdx;

  while (accumulated < targetVolume && (lowIdx > 0 || highIdx < numBins - 1)) {
    const downVol = lowIdx > 0 ? buyArr[lowIdx - 1] + sellArr[lowIdx - 1] : -1;
    const upVol = highIdx < numBins - 1 ? buyArr[highIdx + 1] + sellArr[highIdx + 1] : -1;
    if (upVol >= downVol && highIdx < numBins - 1) {
      highIdx += 1;
      accumulated += upVol;
    } else if (lowIdx > 0) {
      lowIdx -= 1;
      accumulated += downVol;
    } else {
      break;
    }
  }

  const bins: VolumeProfileBin[] = [];
  for (let i = 0; i < numBins; i += 1) {
    const lowPrice = minLow + i * step;
    const highPrice = lowPrice + step;
    const midPrice = Number(((lowPrice + highPrice) / 2).toFixed(decimals));
    const volume = buyArr[i] + sellArr[i];
    bins.push({
      lowPrice: Number(lowPrice.toFixed(decimals)),
      highPrice: Number(highPrice.toFixed(decimals)),
      midPrice,
      volume,
      buyVolume: buyArr[i],
      sellVolume: sellArr[i],
      ratioToMax: maxBinVolume > 0 ? volume / maxBinVolume : 0,
      isPoc: i === pocIdx,
      inValueArea: i >= lowIdx && i <= highIdx,
    });
  }

  return {
    bins,
    pocPrice: bins[pocIdx].midPrice,
    valPrice: bins[lowIdx].lowPrice,
    vahPrice: bins[highIdx].highPrice,
    totalVolume: allocatedTotal,
    maxBinVolume,
  };
}

export interface AnchoredVwapPoint {
  time: string;
  value: number;
  anchorTime: string;
}

/**
 * Computes cumulative Anchored VWAP from either the period's major swing low
 * (if at least 4 bars remain after it) or the start of the visible window.
 */
export function computeAnchoredVwap(
  rawBars: readonly MarketOhlcBar[],
  anchorMode: 'swing_low' | 'period_start' = 'swing_low',
): AnchoredVwapPoint[] {
  const cleanBars = sanitizeOhlcBars(rawBars);
  if (cleanBars.length < 3) return [];

  let anchorIdx = 0;
  if (anchorMode === 'swing_low') {
    let minLow = Number.POSITIVE_INFINITY;
    const searchLimit = Math.max(1, cleanBars.length - 4);
    for (let i = 0; i < searchLimit; i += 1) {
      const vol = cleanBars[i].volume ?? 0;
      if (vol > 0 && cleanBars[i].low < minLow) {
        minLow = cleanBars[i].low;
        anchorIdx = i;
      }
    }
  }

  const decimals = cleanBars[cleanBars.length - 1].close >= 100 ? 2 : 3;
  const anchorTime = cleanBars[anchorIdx].time;
  const out: AnchoredVwapPoint[] = [];
  let cumPv = 0;
  let cumVol = 0;

  for (let i = anchorIdx; i < cleanBars.length; i += 1) {
    const b = cleanBars[i];
    const vol = typeof b.volume === 'number' && Number.isFinite(b.volume) && b.volume > 0 ? b.volume : 0;
    if (vol > 0) {
      const typical = (b.high + b.low + b.close) / 3;
      cumPv += typical * vol;
      cumVol += vol;
    }
    if (cumVol > 0) {
      out.push({
        time: b.time,
        value: Number((cumPv / cumVol).toFixed(decimals)),
        anchorTime,
      });
    }
  }

  return out.length >= 2 ? out : [];
}

export interface TreemapInputItem<T> {
  id: string;
  weight: number;
  data: T;
}

export interface TreemapRect<T> {
  id: string;
  x: number;
  y: number;
  w: number;
  h: number;
  data: T;
}

function worstAspectRatio(rowAreas: readonly number[], shortSide: number): number {
  if (rowAreas.length === 0 || shortSide <= 0) return Number.POSITIVE_INFINITY;
  let sum = 0;
  let minA = Number.POSITIVE_INFINITY;
  let maxA = 0;
  for (const a of rowAreas) {
    sum += a;
    if (a < minA) minA = a;
    if (a > maxA) maxA = a;
  }
  if (sum <= 0 || minA <= 0) return Number.POSITIVE_INFINITY;
  const s2 = sum * sum;
  const w2 = shortSide * shortSide;
  return Math.max((w2 * maxA) / s2, s2 / (w2 * minA));
}

/**
 * Bruls-Huizing-van Wijk Squarified Treemap layout algorithm.
 * Produces low-aspect-ratio rectangles filling `[0..width] x [0..height]`.
 */
export function computeSquarifiedTreemap<T>(
  items: readonly TreemapInputItem<T>[],
  width: number,
  height: number,
): TreemapRect<T>[] {
  if (width <= 0 || height <= 0 || items.length === 0) return [];

  const valid = items
    .filter((it) => Number.isFinite(it.weight) && it.weight > 0)
    .toSorted((a, b) => b.weight - a.weight);
  if (valid.length === 0) return [];

  const totalWeight = valid.reduce((acc, it) => acc + it.weight, 0);
  if (totalWeight <= 0) return [];

  const totalArea = width * height;
  const scaled = valid.map((it) => ({
    ...it,
    area: (it.weight / totalWeight) * totalArea,
  }));

  const rects: TreemapRect<T>[] = [];
  let rx = 0;
  let ry = 0;
  let rw = width;
  let rh = height;
  let idx = 0;

  while (idx < scaled.length) {
    const shortSide = Math.min(rw, rh);
    const row: typeof scaled = [scaled[idx]];
    const rowAreas: number[] = [scaled[idx].area];
    idx += 1;

    while (idx < scaled.length) {
      const next = scaled[idx];
      const currentWorst = worstAspectRatio(rowAreas, shortSide);
      const candidateAreas = [...rowAreas, next.area];
      const nextWorst = worstAspectRatio(candidateAreas, shortSide);
      if (nextWorst <= currentWorst) {
        row.push(next);
        rowAreas.push(next.area);
        idx += 1;
      } else {
        break;
      }
    }

    const rowAreaSum = rowAreas.reduce((a, b) => a + b, 0);
    const horizontalStrip = rw < rh;

    if (horizontalStrip) {
      // Lay row horizontally across width `rw`
      const stripHeight = rw > 0 ? rowAreaSum / rw : 0;
      let cx = rx;
      for (const item of row) {
        const cw = stripHeight > 0 ? item.area / stripHeight : 0;
        rects.push({
          id: item.id,
          x: cx,
          y: ry,
          w: Math.max(0, cw),
          h: Math.max(0, stripHeight),
          data: item.data,
        });
        cx += cw;
      }
      ry += stripHeight;
      rh = Math.max(0, rh - stripHeight);
    } else {
      // Lay row vertically along height `rh`
      const stripWidth = rh > 0 ? rowAreaSum / rh : 0;
      let cy = ry;
      for (const item of row) {
        const ch = stripWidth > 0 ? item.area / stripWidth : 0;
        rects.push({
          id: item.id,
          x: rx,
          y: cy,
          w: Math.max(0, stripWidth),
          h: Math.max(0, ch),
          data: item.data,
        });
        cy += ch;
      }
      rx += stripWidth;
      rw = Math.max(0, rw - stripWidth);
    }
  }

  return rects;
}

// Intraday money-flow measures, definitions from github.com/twan507/dlck-vn ADR-015 / SPEC-014 (MIT).
/** Where the session closed within its range, as % of the reference price, gaps included. */
export function netPressurePct(high: number, low: number, ref: number, close: number): number | undefined {
  if (!(ref > 0) || !(close > 0)) return undefined;
  const top = Math.max(high > 0 ? high : close, ref);
  const bottom = Math.min(low > 0 ? low : close, ref);
  return Number(((((close - bottom) - (top - close)) / ref) * 100).toFixed(2));
}

/** Pressure weighted up when volume runs above its 60-session average. */
export function flowScore(pressurePct: number, volumeRatio: number): number {
  return Number((pressurePct * (1 + Math.log2(Math.max(volumeRatio, 1)))).toFixed(2));
}

// Median share of the day's volume traded by each Vietnam time [minute of day, share],
// from VNINDEX 5-minute bars over 127 sessions to 2026-12-11.
const HOSE_VOLUME_CURVE = [
  [540, 0.08], [570, 0.08], [600, 0.19], [630, 0.28], [660, 0.36], [690, 0.44],
  [780, 0.44], [810, 0.58], [840, 0.73], [870, 0.91], [885, 1],
] as const;

/** Expected share of a full day's HOSE volume traded by `time` (floor 8%). */
export function hoseSessionFraction(time: number): number {
  const vn = new Date(time + 7 * 3_600_000);
  const minute = vn.getUTCHours() * 60 + vn.getUTCMinutes();
  const next = HOSE_VOLUME_CURVE.findIndex(([at]) => at >= minute);
  // Weekends and pre-open still show the last full session.
  if (next === -1 || minute < 540 || vn.getUTCDay() % 6 === 0) return 1;
  if (next === 0) return HOSE_VOLUME_CURVE[0][1];
  const [fromAt, from] = HOSE_VOLUME_CURVE[next - 1];
  const [toAt, to] = HOSE_VOLUME_CURVE[next];
  return from + ((to - from) * (minute - fromAt)) / (toAt - fromAt);
}
