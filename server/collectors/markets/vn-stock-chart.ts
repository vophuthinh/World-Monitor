import type {
  DataCrossCheckSide,
  MarketChartSeries,
  MarketOhlcBar,
  VnStockFundamentals,
} from '@shared/types';
import { setBounded } from '../../lib/bounded-map';
import { DEFAULT_BROWSER_UA, fetchJsonWithTimeout } from '../../lib/http';
import { fetchVndRatios } from './cross-check';

const STOCK_CHART_TTL_MS = 15 * 60_000;
const MAX_VALUATION_AGE_MS = 400 * 86_400_000;
const stockChartCache = new Map<string, { at: number; series: MarketChartSeries }>();

export const VN_DERIVATIVE_CHART_SYMBOL_RE = /^VN30F(?:1M|2M|1Q|2Q)$/;

export function clearVnStockChartCacheForTest(): void {
  stockChartCache.clear();
}

export interface RawSimplizeCompanySummaryPayload {
  data?: Record<string, unknown>;
}

function positiveFinite(raw: unknown, max = 1e15): number | undefined {
  const n = Number(raw);
  return Number.isFinite(n) && n > 0 && n <= max ? n : undefined;
}

function signedFinite(raw: unknown, min = -200, max = 500): number | undefined {
  if (raw === null || raw === undefined || raw === '') return undefined;
  const n = Number(raw);
  return Number.isFinite(n) && n >= min && n <= max ? n : undefined;
}

export function normalizeSimplizeStockFundamentals(
  payload: RawSimplizeCompanySummaryPayload | Record<string, unknown> | null | undefined,
): VnStockFundamentals | null {
  if (!payload || typeof payload !== 'object') return null;
  const d =
    'data' in payload && payload.data && typeof payload.data === 'object'
      ? (payload.data as Record<string, unknown>)
      : (payload as Record<string, unknown>);

  const symbol = String(d.ticker ?? '').trim().toUpperCase();
  if (!symbol) return null;

  const companyName = String(d.nameVi ?? d.name ?? d.nameEn ?? symbol).trim();
  const exchange = typeof d.stockExchange === 'string' && d.stockExchange.trim()
    ? d.stockExchange.trim().toUpperCase()
    : undefined;
  const industry = typeof d.industryActivity === 'string' && d.industryActivity.trim()
    ? d.industryActivity.trim()
    : undefined;

  const rawMcap = positiveFinite(d.marketCap, 1e17);
  const marketCapBillionVnd = rawMcap !== undefined ? Number((rawMcap / 1e9).toFixed(1)) : undefined;
  const peRatio = positiveFinite(d.peRatio, 500);
  const pbRatio = positiveFinite(d.pbRatio, 100);
  const evEbitda = positiveFinite(d.evEbitdaRatio, 300);
  const epsVnd = signedFinite(d.epsRatio, -100_000, 500_000);
  const bookValueVnd = positiveFinite(d.bookValue, 1_000_000);
  const roePct = signedFinite(d.roe, -150, 200);
  const roaPct = signedFinite(d.roa, -100, 150);
  const dividendYieldPct = positiveFinite(d.dividendYieldCurrent, 50);
  const beta5y = signedFinite(d.beta5y, -3, 5);
  const freeFloatPct = positiveFinite(d.freeFloatRate, 100);

  const vol = positiveFinite(d.volume);
  const vol10 = positiveFinite(d.volume10dAvg);
  const volumeVs10dRatio =
    vol !== undefined && vol10 !== undefined && vol10 > 0
      ? Number((vol / vol10).toFixed(2))
      : undefined;

  const revenue5yGrowthPct = signedFinite(d.revenue5yGrowth, -100, 500);
  const netIncome5yGrowthPct = signedFinite(d.netIncome5yGrowth, -100, 500);

  const vPt = Number(d.valuationPoint);
  const gPt = Number(d.growthPoint);
  const pPt = Number(d.passPerformancePoint);
  const hPt = Number(d.financialHealthPoint);
  const dPt = Number(d.dividendPoint);
  const hasScores =
    [vPt, gPt, pPt, hPt, dPt].every((x) => Number.isFinite(x) && x >= 0 && x <= 5) &&
    vPt + gPt + pPt + hPt + dPt > 0;

  return {
    symbol,
    companyName,
    ...(exchange ? { exchange } : {}),
    ...(industry ? { industry } : {}),
    ...(marketCapBillionVnd !== undefined ? { marketCapBillionVnd } : {}),
    ...(peRatio !== undefined ? { peRatio: Number(peRatio.toFixed(2)) } : {}),
    ...(pbRatio !== undefined ? { pbRatio: Number(pbRatio.toFixed(2)) } : {}),
    ...(evEbitda !== undefined ? { evEbitda: Number(evEbitda.toFixed(2)) } : {}),
    ...(epsVnd !== undefined ? { epsVnd: Math.round(epsVnd) } : {}),
    ...(bookValueVnd !== undefined ? { bookValueVnd: Math.round(bookValueVnd) } : {}),
    ...(roePct !== undefined ? { roePct: Number(roePct.toFixed(1)) } : {}),
    ...(roaPct !== undefined ? { roaPct: Number(roaPct.toFixed(1)) } : {}),
    ...(dividendYieldPct !== undefined ? { dividendYieldPct: Number(dividendYieldPct.toFixed(2)) } : {}),
    ...(beta5y !== undefined ? { beta5y: Number(beta5y.toFixed(2)) } : {}),
    ...(freeFloatPct !== undefined ? { freeFloatPct: Number(freeFloatPct.toFixed(1)) } : {}),
    ...(volumeVs10dRatio !== undefined ? { volumeVs10dRatio } : {}),
    ...(revenue5yGrowthPct !== undefined ? { revenue5yGrowthPct: Number(revenue5yGrowthPct.toFixed(1)) } : {}),
    ...(netIncome5yGrowthPct !== undefined ? { netIncome5yGrowthPct: Number(netIncome5yGrowthPct.toFixed(1)) } : {}),
    ...(hasScores
      ? {
          scores: {
            valuation: vPt,
            growth: gPt,
            performance: pPt,
            health: hPt,
            dividend: dPt,
          },
        }
      : {}),
  };
}

/**
 * Cross-checks and falls back Simplize equity valuation against dated VNDirect `ratios/latest`
 * with a strict 400-day freshness guard (matching `applyHptValuation` in `hpt-company-intel.ts`).
 * Prevents frozen 2023 UPCoM Simplize figures (e.g. HPT) from surfacing while cleanly omitting >400d ratios.
 */
export function reconcileVnStockFundamentals(
  symbol: string,
  simplize: VnStockFundamentals | null,
  vndRatios: ReadonlyMap<string, DataCrossCheckSide> | null,
  now = Date.now(),
): VnStockFundamentals | null {
  const freshSide = (key: string, maxVal: number): DataCrossCheckSide | undefined => {
    const side = vndRatios?.get(key);
    if (!side || !Number.isFinite(side.value) || side.value <= 0 || side.value > maxVal || !side.asOf) {
      return undefined;
    }
    const asOfMs = Date.parse(side.asOf);
    if (!Number.isFinite(asOfMs) || asOfMs > now + 7 * 86_400_000 || now - asOfMs > MAX_VALUATION_AGE_MS) {
      return undefined;
    }
    return side;
  };

  const isStaleOrInvalidSide = (key: string): boolean => {
    const side = vndRatios?.get(key);
    if (!side) return false;
    if (!Number.isFinite(side.value) || side.value <= 0 || !side.asOf) return true;
    const asOfMs = Date.parse(side.asOf);
    return !Number.isFinite(asOfMs) || now - asOfMs > MAX_VALUATION_AGE_MS;
  };

  const freshPe = freshSide('PRICE_TO_EARNINGS', 500);
  const freshPb = freshSide('PRICE_TO_BOOK', 100);
  const freshCap = freshSide('MARKETCAP', 1e17);

  if (!simplize) {
    if (!freshPe && !freshPb && !freshCap) return null;
    return {
      symbol,
      companyName: symbol,
      ...(freshCap ? { marketCapBillionVnd: Number((freshCap.value / 1e9).toFixed(1)) } : {}),
      ...(freshPe ? { peRatio: Number(freshPe.value.toFixed(2)) } : {}),
      ...(freshPb ? { pbRatio: Number(freshPb.value.toFixed(2)) } : {}),
    };
  }

  const isUpcom = simplize.exchange === 'UPCOM';
  const { peRatio: simpPe, pbRatio: simpPb, marketCapBillionVnd: simpCap, ...rest } = simplize;

  const peRatio = freshPe
    ? Number(freshPe.value.toFixed(2))
    : isUpcom || isStaleOrInvalidSide('PRICE_TO_EARNINGS')
      ? undefined
      : simpPe;
  const pbRatio = freshPb
    ? Number(freshPb.value.toFixed(2))
    : isUpcom || isStaleOrInvalidSide('PRICE_TO_BOOK')
      ? undefined
      : simpPb;
  const marketCapBillionVnd = freshCap
    ? Number((freshCap.value / 1e9).toFixed(1))
    : isUpcom || isStaleOrInvalidSide('MARKETCAP')
      ? undefined
      : simpCap;

  return {
    ...rest,
    ...(marketCapBillionVnd !== undefined ? { marketCapBillionVnd } : {}),
    ...(peRatio !== undefined ? { peRatio } : {}),
    ...(pbRatio !== undefined ? { pbRatio } : {}),
  };
}

export interface RawDnseOhlcPayload {
  t?: unknown[];
  o?: unknown[];
  h?: unknown[];
  l?: unknown[];
  c?: unknown[];
  v?: unknown[];
}

export function isVnDerivativeChartSymbol(raw: string): boolean {
  return VN_DERIVATIVE_CHART_SYMBOL_RE.test(raw.trim().toUpperCase());
}

export function isValidVnStockSymbol(raw: string): boolean {
  const upper = raw.trim().toUpperCase();
  return /^[A-Z0-9]{3,5}$/.test(upper) || VN_DERIVATIVE_CHART_SYMBOL_RE.test(upper);
}

export function normalizeDnseStockOhlc(
  symbol: string,
  payload: RawDnseOhlcPayload | null,
  now = Date.now(),
): MarketChartSeries {
  const upper = symbol.trim().toUpperCase();
  const isDerivative = isVnDerivativeChartSymbol(upper);
  const times = Array.isArray(payload?.t) ? payload.t : [];
  const opens = Array.isArray(payload?.o) ? payload.o : [];
  const highs = Array.isArray(payload?.h) ? payload.h : [];
  const lows = Array.isArray(payload?.l) ? payload.l : [];
  const closes = Array.isArray(payload?.c) ? payload.c : [];
  const volumes = Array.isArray(payload?.v) ? payload.v : [];

  const byDate = new Map<string, MarketOhlcBar>();
  let latestTsMs = 0;

  for (let i = 0; i < times.length; i += 1) {
    const tsSec = Number(times[i]);
    const o = Number(opens[i]);
    const h = Number(highs[i]);
    const l = Number(lows[i]);
    const c = Number(closes[i]);
    const v = Number(volumes[i] ?? 0);
    if (
      !Number.isFinite(tsSec) ||
      tsSec <= 0 ||
      !Number.isFinite(o) ||
      !Number.isFinite(h) ||
      !Number.isFinite(l) ||
      !Number.isFinite(c) ||
      c <= 0
    ) {
      continue;
    }
    const tsMs = tsSec * 1000;
    if (tsMs > latestTsMs) latestTsMs = tsMs;
    // Shift +7h to align trading session date in Vietnam timezone (ICT)
    const vnDate = new Date(tsMs + 7 * 3_600_000).toISOString().slice(0, 10);
    byDate.set(vnDate, {
      time: vnDate,
      open: Number(o.toFixed(2)),
      high: Number(Math.max(h, o, c).toFixed(2)),
      low: Number(Math.min(l, o, c).toFixed(2)),
      close: Number(c.toFixed(2)),
      ...(Number.isFinite(v) && v >= 0 ? { volume: Math.round(v) } : {}),
    });
  }

  const bars = [...byDate.values()].toSorted((a, b) => a.time.localeCompare(b.time)).slice(-260);
  if (bars.length < 2) {
    throw new Error(`Không tìm thấy dữ liệu lịch sử giá cho mã ${upper}`);
  }

  return {
    symbol: upper,
    name: isDerivative ? `Phái sinh ${upper}` : `Cổ phiếu ${upper}`,
    unit: isDerivative ? 'pts' : 'nghìn ₫',
    bars,
    ...(latestTsMs > 0 ? { observedAt: latestTsMs } : {}),
    updatedAt: now,
  };
}

export async function fetchVnStockChartSeries(
  rawSymbol: string,
  now = Date.now(),
): Promise<MarketChartSeries> {
  const symbol = rawSymbol.trim().toUpperCase();
  if (!isValidVnStockSymbol(symbol)) {
    throw new Error(
      'Mã chứng khoán/phái sinh Việt Nam không hợp lệ (ví dụ: FPT, VCB, HPT, VN30F1M)',
    );
  }

  const isDerivative = isVnDerivativeChartSymbol(symbol);
  const cached = stockChartCache.get(symbol);
  const ttlMs = cached?.series.fundamentals ? STOCK_CHART_TTL_MS : 60_000;
  if (cached && now - cached.at < ttlMs) {
    return cached.series;
  }

  const toSec = Math.floor(now / 1000);
  const fromSec = toSec - 380 * 86_400;

  if (isDerivative) {
    const derivUrl =
      `https://services.entrade.com.vn/chart-api/v2/ohlcs/derivative` +
      `?from=${fromSec}&to=${toSec}&resolution=1D&symbol=${encodeURIComponent(symbol)}`;
    const payload = await fetchJsonWithTimeout<RawDnseOhlcPayload>(derivUrl, {
      timeoutMs: 6_500,
      retries: 0,
      userAgent: DEFAULT_BROWSER_UA,
    });
    const series = normalizeDnseStockOhlc(symbol, payload, now);
    setBounded(stockChartCache, symbol, { at: now, series }, 128);
    return series;
  }

  const url =
    `https://services.entrade.com.vn/chart-api/v2/ohlcs/stock` +
    `?from=${fromSec}&to=${toSec}&symbol=${encodeURIComponent(symbol)}&resolution=1D`;
  const simplizeUrl = `https://api2.simplize.vn/api/company/summary/${encodeURIComponent(symbol)}`;

  const [payload, simplizeRaw, vndRatios] = await Promise.all([
    fetchJsonWithTimeout<RawDnseOhlcPayload>(url, {
      timeoutMs: 6_500,
      retries: 0,
      userAgent: DEFAULT_BROWSER_UA,
    }),
    fetchJsonWithTimeout<RawSimplizeCompanySummaryPayload>(simplizeUrl, {
      timeoutMs: 6_000,
      retries: 0,
      userAgent: DEFAULT_BROWSER_UA,
    })
      .then((res) => normalizeSimplizeStockFundamentals(res))
      .catch(() => null),
    fetchVndRatios(encodeURIComponent(symbol)).catch(() => null),
  ]);

  const fundamentals = reconcileVnStockFundamentals(symbol, simplizeRaw, vndRatios, now);
  const baseSeries = normalizeDnseStockOhlc(symbol, payload, now);
  const series: MarketChartSeries = fundamentals
    ? {
        ...baseSeries,
        name: fundamentals.companyName || baseSeries.name,
        fundamentals,
      }
    : baseSeries;
  setBounded(stockChartCache, symbol, { at: now, series }, 128);
  return series;
}
