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
import type { MarketOhlcBar } from './types';

/** Vietnam statutory round-trip execution friction: ~0.15% buy + ~0.15% sell brokerage + 0.10% sell PIT (~0.35% conservative online tier). */
export const VN_ROUNDTRIP_COST_PCT = 0.35;

/** Vietnam HOSE/HNX/UPCoM T+2.5 settlement: shares bought on session T+0 cannot be sold until session T+2 afternoon (minimum 3 sessions counting entry day). */
export const VN_MIN_SETTLEMENT_SESSIONS = 3;

export type VnBacktestPreset = 'breakout_20d' | 'rsi_oversold' | 'ema20_50_cross';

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
  const rsiSeries = preset === 'rsi_oversold' ? rsi(vBars, { period: 14 }) : [];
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
