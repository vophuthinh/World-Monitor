/**
 * Global Stablecoin Liquidity (`DefiLlama`) & Crypto Perpetual Derivatives (`Binance Futures`) Collector.
 *
 * Combines two institutional crypto market-structure layers (0 API keys required):
 * 1. `DefiLlama` (`stablecoins.llama.fi/stablecoincharts/all`, MIT): Global circulating USD stablecoin
 *    market cap + 7-day & 30-day Net Mint/Burn ($B) — measures real fiat liquidity inflows vs outflows.
 * 2. `Binance USDⓈ-M Perpetuals` (`fapi.binance.com`): `BTC`, `ETH`, `SOL` 8h & annualized funding rates,
 *    mark-vs-index basis (bps), open interest ($B), and global account Long/Short positioning ratio.
 * 3. `Binance Spot Daily Klines` (`api.binance.com/api/v3/klines`): 240-day BTC/USDT daily OHLCV series
 *    for cross-asset correlation, QuantStats drawdown/volatility, and TradingView Lightweight Charts.
 */

import type {
  CryptoDerivativesItem,
  CryptoDerivativesSnapshot,
  MarketChartSeries,
  MarketOhlcBar,
  StablecoinSupplySnapshot,
} from '@shared/types';
import { DEFAULT_BROWSER_UA, NAMED_APP_UA, fetchJsonWithTimeout } from '../../lib/http';

export const DEFILLAMA_STABLECOIN_CHARTS_URL = 'https://stablecoins.llama.fi/stablecoincharts/all';
const BINANCE_SPOT_BTC_KLINES_URL =
  'https://api.binance.com/api/v3/klines?symbol=BTCUSDT&interval=1d&limit=240';

const DERIVATIVE_TARGETS: ReadonlyArray<{ symbol: 'BTC' | 'ETH' | 'SOL'; pair: string }> = [
  { symbol: 'BTC', pair: 'BTCUSDT' },
  { symbol: 'ETH', pair: 'ETHUSDT' },
  { symbol: 'SOL', pair: 'SOLUSDT' },
];

export interface RawDefiLlamaStablecoinPoint {
  date?: string | number;
  totalCirculatingUSD?: {
    peggedUSD?: number;
  };
  totalCirculating?: {
    peggedUSD?: number;
  };
}

export function normalizeDefiLlamaStablecoins(
  rows: unknown,
  now = Date.now(),
): StablecoinSupplySnapshot | undefined {
  if (!Array.isArray(rows) || rows.length === 0) return undefined;

  const valid: Array<{ tsMs: number; usd: number }> = [];
  for (const raw of rows.slice(-45)) {
    const pt = raw as RawDefiLlamaStablecoinPoint;
    const sec = Number(pt?.date);
    const usd = Number(pt?.totalCirculatingUSD?.peggedUSD ?? pt?.totalCirculating?.peggedUSD);
    if (!Number.isFinite(sec) || sec <= 0 || !Number.isFinite(usd) || usd < 10_000_000_000) continue;
    const tsMs = sec > 1e12 ? sec : sec * 1000;
    if (tsMs <= now + 86_400_000) {
      valid.push({ tsMs, usd });
    }
  }
  if (valid.length === 0) return undefined;
  valid.sort((a, b) => a.tsMs - b.tsMs);

  const latest = valid[valid.length - 1];
  const findPrior = (daysAgo: number) => {
    const targetTs = latest.tsMs - daysAgo * 86_400_000;
    let best: { tsMs: number; usd: number } | undefined;
    let bestDiff = Infinity;
    for (const pt of valid) {
      const diff = Math.abs(pt.tsMs - targetTs);
      if (diff <= 3 * 86_400_000 && diff < bestDiff) {
        best = pt;
        bestDiff = diff;
      }
    }
    return best;
  };

  const p7 = findPrior(7);
  const p30 = findPrior(30);
  const totalSupplyBillionUsd = Number((latest.usd / 1e9).toFixed(2));

  return {
    totalSupplyBillionUsd,
    ...(p7 && p7.usd > 0
      ? {
          change7dBillionUsd: Number(((latest.usd - p7.usd) / 1e9).toFixed(2)),
          change7dPct: Number((((latest.usd - p7.usd) / p7.usd) * 100).toFixed(2)),
        }
      : {}),
    ...(p30 && p30.usd > 0
      ? {
          change30dBillionUsd: Number(((latest.usd - p30.usd) / 1e9).toFixed(2)),
          change30dPct: Number((((latest.usd - p30.usd) / p30.usd) * 100).toFixed(2)),
        }
      : {}),
    observedAt: latest.tsMs,
  };
}

export interface RawBinancePremiumIndex {
  symbol?: string;
  markPrice?: string | number;
  indexPrice?: string | number;
  lastFundingRate?: string | number;
}

export interface RawBinanceOpenInterest {
  openInterest?: string | number;
}

export interface RawBinanceLongShortEntry {
  longShortRatio?: string | number;
  longAccount?: string | number;
}

export function normalizeBinancePerpContract(
  symbol: 'BTC' | 'ETH' | 'SOL',
  premium: RawBinancePremiumIndex | null | undefined,
  oi?: RawBinanceOpenInterest | null,
  lsRows?: RawBinanceLongShortEntry[] | null,
): CryptoDerivativesItem | null {
  const markPrice = Number(premium?.markPrice);
  const fundingRaw = Number(premium?.lastFundingRate);
  if (!Number.isFinite(markPrice) || markPrice <= 0 || !Number.isFinite(fundingRaw)) {
    return null;
  }

  const indexPrice = Number(premium?.indexPrice);
  const fundingRate8hPct = Number((fundingRaw * 100).toFixed(4));
  const fundingAnnualizedPct = Number((fundingRaw * 3 * 365 * 100).toFixed(2));
  const markIndexBasisBps =
    Number.isFinite(indexPrice) && indexPrice > 0
      ? Number((((markPrice - indexPrice) / indexPrice) * 10_000).toFixed(1))
      : undefined;

  const oiCoins = Number(oi?.openInterest);
  const openInterestBillionUsd =
    Number.isFinite(oiCoins) && oiCoins > 0
      ? Number(((oiCoins * markPrice) / 1e9).toFixed(2))
      : undefined;

  const latestLs = Array.isArray(lsRows) && lsRows.length > 0 ? lsRows[lsRows.length - 1] : undefined;
  const lsRatio = Number(latestLs?.longShortRatio);
  const longAcc = Number(latestLs?.longAccount);

  return {
    symbol,
    markPriceUsd: Number(markPrice.toFixed(markPrice >= 100 ? 2 : 3)),
    fundingRate8hPct,
    fundingAnnualizedPct,
    ...(markIndexBasisBps !== undefined ? { markIndexBasisBps } : {}),
    ...(openInterestBillionUsd !== undefined ? { openInterestBillionUsd } : {}),
    ...(Number.isFinite(lsRatio) && lsRatio > 0
      ? { longShortAccountRatio: Number(lsRatio.toFixed(2)) }
      : {}),
    ...(Number.isFinite(longAcc) && longAcc > 0 && longAcc <= 1
      ? { longAccountPct: Number((longAcc * 100).toFixed(1)) }
      : {}),
  };
}

export function normalizeBinanceDailyKlines(
  rows: unknown,
  now = Date.now(),
): MarketChartSeries | null {
  if (!Array.isArray(rows) || rows.length < 15) return null;
  const byDay = new Map<string, MarketOhlcBar>();
  let latestTs = 0;

  for (const r of rows) {
    if (!Array.isArray(r) || r.length < 6) continue;
    const openMs = Number(r[0]);
    const open = Number(r[1]);
    const high = Number(r[2]);
    const low = Number(r[3]);
    const close = Number(r[4]);
    const vol = Number(r[5]);
    if (
      !Number.isFinite(openMs) ||
      openMs <= 0 ||
      openMs > now + 86_400_000 ||
      !Number.isFinite(open) ||
      !Number.isFinite(high) ||
      !Number.isFinite(low) ||
      !Number.isFinite(close) ||
      close <= 0
    ) {
      continue;
    }
    const day = new Date(openMs).toISOString().slice(0, 10);
    byDay.set(day, {
      time: day,
      open: Number(open.toFixed(2)),
      high: Number(high.toFixed(2)),
      low: Number(low.toFixed(2)),
      close: Number(close.toFixed(2)),
      ...(Number.isFinite(vol) && vol >= 0 ? { volume: Math.round(vol) } : {}),
    });
    if (openMs > latestTs) latestTs = openMs;
  }

  const bars = [...byDay.values()].sort((a, b) => a.time.localeCompare(b.time));
  if (bars.length < 15) return null;

  return {
    symbol: 'BTC',
    name: 'Bitcoin (BTC/USDT)',
    unit: 'USD',
    bars,
    ...(latestTs > 0 ? { observedAt: latestTs } : {}),
    updatedAt: now,
  };
}

export async function fetchCryptoDerivativesAndStablecoins(
  now = Date.now(),
): Promise<{
  derivatives: CryptoDerivativesSnapshot | null;
  btcChartSeries: MarketChartSeries | null;
}> {
  const opts = { timeoutMs: 7_000, retries: 0, userAgent: NAMED_APP_UA };
  const fapiOpts = { timeoutMs: 7_000, retries: 0, userAgent: DEFAULT_BROWSER_UA };

  const [stablesRes, btcKlinesRes, ...contractResults] = await Promise.allSettled([
    fetchJsonWithTimeout<unknown>(DEFILLAMA_STABLECOIN_CHARTS_URL, opts),
    fetchJsonWithTimeout<unknown>(BINANCE_SPOT_BTC_KLINES_URL, fapiOpts),
    ...DERIVATIVE_TARGETS.map(async ({ symbol, pair }) => {
      const [prem, oi, ls] = await Promise.allSettled([
        fetchJsonWithTimeout<RawBinancePremiumIndex>(
          `https://fapi.binance.com/fapi/v1/premiumIndex?symbol=${pair}`,
          fapiOpts,
        ),
        fetchJsonWithTimeout<RawBinanceOpenInterest>(
          `https://fapi.binance.com/fapi/v1/openInterest?symbol=${pair}`,
          fapiOpts,
        ),
        fetchJsonWithTimeout<RawBinanceLongShortEntry[]>(
          `https://fapi.binance.com/futures/data/globalLongShortAccountRatio?symbol=${pair}&period=1d&limit=1`,
          fapiOpts,
        ),
      ]);
      if (prem.status !== 'fulfilled') return null;
      return normalizeBinancePerpContract(
        symbol,
        prem.value,
        oi.status === 'fulfilled' ? oi.value : null,
        ls.status === 'fulfilled' ? ls.value : null,
      );
    }),
  ]);

  const stablecoinSupply =
    stablesRes.status === 'fulfilled'
      ? normalizeDefiLlamaStablecoins(stablesRes.value, now)
      : undefined;

  const contracts: CryptoDerivativesItem[] = [];
  for (const res of contractResults) {
    if (res.status === 'fulfilled' && res.value) {
      contracts.push(res.value);
    }
  }

  const btcChartSeries =
    btcKlinesRes.status === 'fulfilled'
      ? normalizeBinanceDailyKlines(btcKlinesRes.value, now)
      : null;

  const derivatives: CryptoDerivativesSnapshot | null =
    contracts.length > 0 || stablecoinSupply
      ? {
          contracts,
          ...(stablecoinSupply ? { stablecoinSupply } : {}),
          updatedAt: now,
        }
      : null;

  return { derivatives, btcChartSeries };
}
