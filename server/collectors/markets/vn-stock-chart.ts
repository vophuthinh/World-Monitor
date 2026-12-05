import type { MarketChartSeries, MarketOhlcBar } from '@shared/types';
import { setBounded } from '../../lib/bounded-map';
import { DEFAULT_BROWSER_UA, fetchJsonWithTimeout } from '../../lib/http';

const STOCK_CHART_TTL_MS = 15 * 60_000;
const stockChartCache = new Map<string, { at: number; series: MarketChartSeries }>();

export interface RawDnseOhlcPayload {
  t?: unknown[];
  o?: unknown[];
  h?: unknown[];
  l?: unknown[];
  c?: unknown[];
  v?: unknown[];
}

export function isValidVnStockSymbol(raw: string): boolean {
  return /^[A-Z0-9]{3,5}$/.test(raw.trim().toUpperCase());
}

export function normalizeDnseStockOhlc(
  symbol: string,
  payload: RawDnseOhlcPayload | null,
  now = Date.now(),
): MarketChartSeries {
  const upper = symbol.trim().toUpperCase();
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
    name: `Cổ phiếu ${upper}`,
    unit: 'nghìn ₫',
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
    throw new Error('Mã chứng khoán Việt Nam không hợp lệ (nhập 3–5 ký tự chữ/số, ví dụ: FPT, VCB, HPT)');
  }

  const cached = stockChartCache.get(symbol);
  if (cached && now - cached.at < STOCK_CHART_TTL_MS) {
    return cached.series;
  }

  const toSec = Math.floor(now / 1000);
  const fromSec = toSec - 380 * 86_400;
  const url =
    `https://services.entrade.com.vn/chart-api/v2/ohlcs/stock` +
    `?from=${fromSec}&to=${toSec}&symbol=${encodeURIComponent(symbol)}&resolution=1D`;

  const payload = await fetchJsonWithTimeout<RawDnseOhlcPayload>(url, {
    timeoutMs: 6_500,
    retries: 1,
    userAgent: DEFAULT_BROWSER_UA,
  });

  const series = normalizeDnseStockOhlc(symbol, payload, now);
  setBounded(stockChartCache, symbol, { at: now, series }, 128);
  return series;
}
