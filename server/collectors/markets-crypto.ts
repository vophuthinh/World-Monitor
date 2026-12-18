import type {
  CentralBankCode,
  CentralBankPolicyRate,
  CryptoQuote,
  FredMacroMetric,
  MacroFieldMeta,
  MarketChartSeries,
  MarketQuote,
  MarketSnapshot,
  VietnamLiveMacroPulse,
  VietnamMacroPulseFieldKey,
} from '@shared/types';
import { isFreshDomesticGold, isFreshGoldComparison, isFreshMarketObservation } from '@shared/macro/core';
import { DEFAULT_BROWSER_UA, NAMED_APP_UA, fetchJsonWithTimeout, fetchTextWithTimeout } from '../lib/http';
import { FearGreedPayload, fetchCryptoQuotes, normalizeFearGreed } from './markets/crypto';
import { fetchCryptoDerivativesAndStablecoins } from './markets/crypto-derivatives';
import { FRED_SERIES_TARGETS, fetchFredMacroMetrics, fetchFredReleaseDates } from './markets/fred';
import { fetchBisCentralBankPolicyRates } from './markets/us-keyless-macro';
import { crossCheckMarketQuotes } from './markets/cross-check';
import { ErApiPayload, YahooChartPayload, computeTechnicalIndicators, extractYahooChartSeries, normalizeErApiFx, normalizeYahooChartQuote } from './markets/fx-yahoo';
import { dchartObservationTime, extractDchartSeries, fetchVietnamDomesticGold, fetchVn30Leaders, type VndDchartPayload } from './markets/vn-gold-stocks';
import { fetchVietnamDomesticFuel } from './markets/vn-fuel';
import { fetchUsCrudeInventoryPulse } from './markets/eia-energy';
import { fetchHoseMicrostructure } from './markets/vn-microstructure';
import { fetchSimplizeVnIndexValuation, fetchVietnamAndGlobalMacroPulse } from './markets/vn-valuation-macro';
import { fetchVietnamSbvFxBand, fetchVietnamYieldCurve } from './markets/vn-bond-fx-band';
import { fetchVnMarketCorporateCalendar } from './markets/vn-corporate-intel';

export * from './markets/crypto';
export * from './markets/crypto-derivatives';
export * from './markets/fx-yahoo';
export * from './markets/vn-gold-stocks';
export * from './markets/vn-fuel';
export * from './markets/eia-energy';
export * from './markets/vn-microstructure';
export * from './markets/vn-valuation-macro';
export * from './markets/vn-bond-fx-band';
export * from './markets/vn-corporate-intel';
export * from './markets/fred';
export * from './markets/us-keyless-macro';

const FEAR_GREED_URL = 'https://api.alternative.me/fng/?limit=1';
const ER_API_USD_URL = 'https://open.er-api.com/v6/latest/USD';
const FX_OBSERVATION_MAX_AGE_MS = 2 * 86_400_000;
const MARKET_SESSION_MAX_AGE_MS = 7 * 86_400_000;

function isFreshFxObservation(observedAt: number | undefined, now: number): boolean {
  return observedAt !== undefined && Number.isFinite(observedAt) && observedAt > 0 &&
    observedAt <= now && now - observedAt <= FX_OBSERVATION_MAX_AGE_MS;
}

function isFreshMarketSession(observedAt: number | undefined, now: number): boolean {
  return observedAt !== undefined && Number.isFinite(observedAt) && observedAt > 0 &&
    observedAt <= now && now - observedAt <= MARKET_SESSION_MAX_AGE_MS;
}
/**
 * An older response is usually a cached one and is rejected. Yahoo also moves a closed session's stamp
 * backwards at the same price, which confirms the held quote: keep the newer stamp.
 */
function acceptYahooQuote(fresh: MarketQuote, held: MarketQuote | undefined): MarketQuote | null {
  const now = Date.now();
  // Preserve fresher intraday VnLiveStream ticks (e.g. VN-Index) when DChart daily bar observedAt is older
  if (
    held?.liveAt &&
    held.liveAt <= now &&
    now - held.liveAt <= 6 * 3_600_000 &&
    held.liveAt > (fresh.observedAt ?? 0)
  ) {
    const bestObservedAt =
      Math.max(fresh.observedAt ?? 0, held.observedAt ?? 0) || fresh.observedAt;
    return {
      ...fresh,
      price: held.price,
      changePercent24h: held.changePercent24h,
      ...(bestObservedAt ? { observedAt: bestObservedAt } : {}),
      liveAt: held.liveAt,
      updatedAt: Math.max(fresh.updatedAt, held.updatedAt, held.liveAt),
      retained: false,
    };
  }
  // Yahoo sometimes answers a closed session with a different price under the same stamp, which made
  // the figure jump back and forth: the first answer stands until the market trades again.
  if (fresh.source === 'Yahoo Finance Chart v8' && held?.observedAt && fresh.observedAt === held.observedAt &&
    fresh.price !== held.price && now - held.observedAt > 3_600_000) {
    return { ...held, updatedAt: fresh.updatedAt, retained: !isFreshMarketSession(held.observedAt, now) };
  }
  let observedAt = fresh.observedAt;
  if (held?.observedAt && (!observedAt || observedAt < held.observedAt)) {
    if (!observedAt || fresh.price !== held.price) return null;
    observedAt = held.observedAt;
  }
  return { ...fresh, ...(observedAt ? { observedAt } : {}), retained: !isFreshMarketSession(observedAt, now) };
}

interface YahooTarget {
  yahooSymbol: string;
  displaySymbol: string;
  name: string;
  group: 'index' | 'commodity' | 'fx';
  unit?: string;
}

const YAHOO_TARGETS: readonly YahooTarget[] = [
  { yahooSymbol: '^GSPC', displaySymbol: 'S&P 500', name: 'S&P 500 Index (US)', group: 'index', unit: 'pts' },
  { yahooSymbol: '^IXIC', displaySymbol: 'NASDAQ', name: 'NASDAQ Composite (US)', group: 'index', unit: 'pts' },
  { yahooSymbol: '^SOX', displaySymbol: 'SOX Semi', name: 'PHLX Semiconductor (Bán dẫn AI)', group: 'index', unit: 'pts' },
  { yahooSymbol: '^VIX', displaySymbol: 'VIX', name: 'CBOE Volatility Index (VIX)', group: 'index', unit: 'pts' },
  { yahooSymbol: '^VIX3M', displaySymbol: 'VIX 3M', name: 'CBOE 3M Volatility (Kỳ hạn VIX)', group: 'index', unit: 'pts' },
  { yahooSymbol: '^N225', displaySymbol: 'Nikkei 225', name: 'Nikkei 225 (Nhật Bản)', group: 'index', unit: 'pts' },
  { yahooSymbol: '^HSI', displaySymbol: 'Hang Seng', name: 'Hang Seng Index (HK)', group: 'index', unit: 'pts' },
  { yahooSymbol: 'GC=F', displaySymbol: 'Gold', name: 'Vàng thế giới (COMEX)', group: 'commodity', unit: 'USD/oz' },
  { yahooSymbol: 'HG=F', displaySymbol: 'Copper', name: 'Đồng công nghiệp (Dr. Copper)', group: 'commodity', unit: 'USD/lb' },
  { yahooSymbol: 'CL=F', displaySymbol: 'WTI Crude', name: 'Dầu thô WTI', group: 'commodity', unit: 'USD/bbl' },
  { yahooSymbol: 'BZ=F', displaySymbol: 'Brent Crude', name: 'Dầu thô Brent', group: 'commodity', unit: 'USD/bbl' },
  { yahooSymbol: 'SI=F', displaySymbol: 'Silver', name: 'Bạc thế giới', group: 'commodity', unit: 'USD/oz' },
  { yahooSymbol: 'AUDJPY=X', displaySymbol: 'AUD/JPY', name: 'Đô la Úc / Yên Nhật (Carry Trade)', group: 'fx' },
  // The daily FX reference has no change figure; Yahoo supplies it for these.
  { yahooSymbol: 'EURUSD=X', displaySymbol: 'EUR/USD', name: 'Euro / Đô la Mỹ', group: 'fx' },
  { yahooSymbol: 'JPY=X', displaySymbol: 'USD/JPY', name: 'Đô la Mỹ / Yên Nhật', group: 'fx' },
  { yahooSymbol: 'GBPUSD=X', displaySymbol: 'GBP/USD', name: 'Bảng Anh / Đô la Mỹ', group: 'fx' },
  { yahooSymbol: 'CNY=X', displaySymbol: 'USD/CNY', name: 'Đô la Mỹ / Nhân dân tệ', group: 'fx' },
  { yahooSymbol: 'SGD=X', displaySymbol: 'USD/SGD', name: 'Đô la Mỹ / Đô la Singapore', group: 'fx' },
];

async function fetchVietnamIndexQuote(now: number): Promise<{
  quote: MarketQuote | null;
  series: MarketChartSeries | null;
}> {
  // Primary: VNDirect DChart daily feed for HOSE VNINDEX (~350d window -> >=220 bars for MA50/MA200/RSI14 & OHLCV)
  try {
    const toSec = Math.floor(now / 1000);
    const fromSec = toSec - 350 * 86_400;
    const vndUrl = `https://dchart-api.vndirect.com.vn/dchart/history?resolution=D&symbol=VNINDEX&from=${fromSec}&to=${toSec}`;
    const dchart = await fetchJsonWithTimeout<VndDchartPayload>(vndUrl, {
      timeoutMs: 7_500,
      retries: 1,
      userAgent: DEFAULT_BROWSER_UA,
      headers: { Accept: '*/*' },
    });
    const closes = (dchart?.c ?? []).filter((v) => typeof v === 'number' && Number.isFinite(v) && v > 100);
    if (closes.length >= 1) {
      const close = closes[closes.length - 1];
      const prevClose = closes.length >= 2 ? closes[closes.length - 2] : undefined;
      const changePct = prevClose !== undefined ? ((close - prevClose) / prevClose) * 100 : null;
      const tech = computeTechnicalIndicators(closes);
      const series = extractDchartSeries('VN-Index', 'VN-Index (HOSE Việt Nam)', dchart, 'pts', now);
      return {
        quote: {
          symbol: 'VN-Index',
          name: 'VN-Index (HOSE Việt Nam)',
          group: 'index',
          price: Number(close.toFixed(2)),
          changePercent24h: changePct === null ? null : Number(changePct.toFixed(2)),
          unit: 'pts',
          sparkline: closes.slice(-10).map((c) => Number(c.toFixed(2))),
          ...tech,
          observedAt: dchartObservationTime(dchart, 100, now),
          updatedAt: now,
          source: 'HOSE / VNDirect Feed',
        },
        series,
      };
    }
  } catch {
    // Fall through to Stooq / Yahoo VNM ETF
  }

  // Secondary: Stooq daily historical CSV for ^VNI
  try {
    const { text } = await fetchTextWithTimeout('https://stooq.com/q/d/l/?s=%5Evni&i=d', {
      timeoutMs: 8_000,
      retries: 0,
      userAgent: DEFAULT_BROWSER_UA,
    });
    const lines = text
      .trim()
      .split(/\r?\n/)
      .filter((line) => /^\d{4}-\d{2}-\d{2},/.test(line));
    if (lines.length >= 1) {
      const latestCols = lines[lines.length - 1].split(',');
      const observedAt = Date.parse(`${latestCols[0]}T00:00:00Z`);
      const prevCols = lines.length >= 2 ? lines[lines.length - 2].split(',') : undefined;
      const close = Number(latestCols[4]);
      const prevClose = Number(prevCols?.[4]);
      const allCloses = lines
        .slice(-260)
        .map((l) => Number(l.split(',')[4]))
        .filter((v) => Number.isFinite(v) && v > 100);
      const sparkline = allCloses.slice(-10);
      const tech = computeTechnicalIndicators(allCloses);
      if (Number.isFinite(close) && close > 100) {
        const changePct =
          Number.isFinite(prevClose) && prevClose > 0 ? ((close - prevClose) / prevClose) * 100 : null;
        return {
          quote: {
            symbol: 'VN-Index',
            name: 'VN-Index (HOSE Việt Nam)',
            group: 'index',
            price: Number(close.toFixed(2)),
            changePercent24h: changePct === null ? null : Number(changePct.toFixed(2)),
            unit: 'pts',
            sparkline: sparkline.length >= 2 ? sparkline : undefined,
            ...tech,
            observedAt: Number.isFinite(observedAt) && observedAt <= now &&
              new Date(observedAt).toISOString().slice(0, 10) === latestCols[0] ? observedAt : undefined,
            updatedAt: now,
            source: 'HOSE / Stooq Feed',
          },
          series: null,
        };
      }
    }
  } catch {
    // Fallback to VanEck Vietnam ETF (VNM) on Yahoo Finance
  }

  try {
    const url = 'https://query1.finance.yahoo.com/v8/finance/chart/VNM?interval=1d&range=1y';
    const payload = await fetchJsonWithTimeout<YahooChartPayload>(url, {
      timeoutMs: 8_000,
      retries: 0,
      userAgent: 'Mozilla/5.0',
    });
    return {
      quote: normalizeYahooChartQuote('VNM ETF', 'VanEck Vietnam ETF', 'index', payload, 'USD', Date.now()),
      series: null,
    };
  } catch {
    return { quote: null, series: null };
  }
}

const CHART_SERIES_YAHOO_SYMBOLS = new Set(['^GSPC', '^SOX', 'GC=F', 'CL=F', 'HG=F']);

async function fetchIndicesAndCommodities(now: number): Promise<{
  quotes: MarketQuote[];
  chartSeries: MarketChartSeries[];
}> {
  const quotes: MarketQuote[] = [];
  const chartSeries: MarketChartSeries[] = [];

  const vnResult = await fetchVietnamIndexQuote(now);
  if (vnResult.quote) {
    quotes.push(vnResult.quote);
  }
  if (vnResult.series) {
    chartSeries.push(vnResult.series);
  }

  // Fetch in small staggered pairs across query1/query2 to avoid Yahoo burst 429s
  for (let i = 0; i < YAHOO_TARGETS.length; i += 2) {
    if (i > 0) {
      await new Promise((r) => setTimeout(r, 150));
    }
    const pair = YAHOO_TARGETS.slice(i, i + 2);
    const pairResults = await Promise.allSettled(
      pair.map(async (target, idx) => {
        const host = idx % 2 === 0 ? 'query1.finance.yahoo.com' : 'query2.finance.yahoo.com';
        // 1y daily bars for MA50/MA200/RSI-14, QuantStats risk/correlation & TradingView charts
        const need1y = CHART_SERIES_YAHOO_SYMBOLS.has(target.yahooSymbol);
        const range = need1y ? '1y' : '7d';
        const url = `https://${host}/v8/finance/chart/${encodeURIComponent(target.yahooSymbol)}?interval=1d&range=${range}`;
        const payload = await fetchJsonWithTimeout<YahooChartPayload>(url, {
          timeoutMs: 9_000,
          retries: 1,
          userAgent: 'Mozilla/5.0',
        });
        const fetchedNow = Date.now();
        return {
          quote: normalizeYahooChartQuote(
            target.displaySymbol,
            target.name,
            target.group,
            payload,
            target.unit,
            fetchedNow,
          ),
          series: need1y
            ? extractYahooChartSeries(
                target.displaySymbol,
                target.name,
                payload,
                target.unit,
                fetchedNow,
              )
            : null,
        };
      }),
    );

    for (const res of pairResults) {
      if (res.status === 'fulfilled') {
        if (res.value.quote) quotes.push(res.value.quote);
        if (res.value.series) chartSeries.push(res.value.series);
      }
    }
  }

  return { quotes, chartSeries };
}

const VN_PULSE_DATA_KEYS: readonly VietnamMacroPulseFieldKey[] = [
  'vn10yYieldPct',
  'interbankRatePct',
  'interbankTermRatePct',
  'sbvPolicyRatePct',
  'monthlyCpiPct',
  'ytdAvgCpiPct',
  'ytdCoreCpiPct',
  'manufacturingPmi',
  'quarterlyGdpPct',
  'tradeBalanceBillionUsd',
  'ytdTradeBalanceBillionUsd',
  'vcbSellUsdVnd',
  'sp500PeRatio',
  'iipYoyPct',
  'disbursedFdiBillionUsd',
  'registeredFdiBillionUsd',
  'depositRate12mPct',
  'systemDepositGrowthPct',
  'internationalVisitorsThousand',
];

const DEFAULT_VN_PULSE_SOURCE: Record<VietnamMacroPulseFieldKey, string> = {
  vn10yYieldPct: 'VBMA / TE',
  interbankRatePct: 'Báo chí · thị trường LNH (RSS)',
  interbankTermRatePct: 'WiChart',
  sbvPolicyRatePct: 'NHNN / TE',
  monthlyCpiPct: 'GSO / TradingEconomics',
  ytdAvgCpiPct: 'Cục Thống kê (NSO)',
  ytdCoreCpiPct: 'Cục Thống kê (NSO)',
  manufacturingPmi: 'S&P Global / TE',
  quarterlyGdpPct: 'NSO / TE',
  tradeBalanceBillionUsd: 'Hải quan / TE',
  ytdTradeBalanceBillionUsd: 'Cục Thống kê (NSO)',
  vcbSellUsdVnd: 'Vietcombank',
  sp500PeRatio: 'State Street SPY',
  iipYoyPct: 'WiChart',
  disbursedFdiBillionUsd: 'WiChart',
  registeredFdiBillionUsd: 'WiChart',
  depositRate12mPct: 'WiChart',
  systemDepositGrowthPct: 'WiChart',
  internationalVisitorsThousand: 'WiChart',
};

const CENTRAL_BANK_ORDER: readonly CentralBankCode[] = ['US', 'XM', 'CN', 'JP', 'GB'];

export function mergeCentralBankRatesWithPrevious(
  fresh: readonly CentralBankPolicyRate[] | null | undefined,
  previous: readonly CentralBankPolicyRate[] | undefined,
  now = Date.now(),
): CentralBankPolicyRate[] {
  const maxRetainAgeMs = 7 * 86_400_000;
  const freshByCode = new Map<CentralBankCode, CentralBankPolicyRate>();
  for (const r of fresh ?? []) {
    freshByCode.set(r.code, {
      ...r,
      updatedAt: now,
      retained: false,
    });
  }
  const prevByCode = new Map<CentralBankCode, CentralBankPolicyRate>();
  for (const r of previous ?? []) {
    if (
      Number.isFinite(r.updatedAt) &&
      r.updatedAt > 0 &&
      r.updatedAt <= now &&
      now - r.updatedAt <= maxRetainAgeMs
    ) {
      prevByCode.set(r.code, r);
    }
  }

  const out: CentralBankPolicyRate[] = [];
  for (const code of CENTRAL_BANK_ORDER) {
    const freshItem = freshByCode.get(code);
    if (freshItem) {
      out.push(freshItem);
      continue;
    }
    const prevItem = prevByCode.get(code);
    if (prevItem) {
      out.push({ ...prevItem, retained: true });
    }
  }
  return out;
}

export function mergeConfirmedReleaseDates(
  fresh: Readonly<Record<string, string>> | null | undefined,
  previous: Readonly<Record<string, string>> | undefined,
  now = Date.now(),
): Record<string, string> {
  const vnTodayIso = new Date(now + 7 * 3_600_000).toISOString().slice(0, 10);
  const out: Record<string, string> = {};
  for (const [key, iso] of Object.entries(previous ?? {})) {
    if (/^\d{4}-\d{2}-\d{2}$/.test(iso) && iso >= vnTodayIso) {
      out[key] = iso;
    }
  }
  for (const [key, iso] of Object.entries(fresh ?? {})) {
    if (/^\d{4}-\d{2}-\d{2}$/.test(iso) && iso >= vnTodayIso) {
      out[key] = iso;
    }
  }
  return out;
}

export function mergeFredWithPrevious(
  fresh: readonly FredMacroMetric[] | null | undefined,
  previous: readonly FredMacroMetric[] | undefined,
  now = Date.now(),
): FredMacroMetric[] {
  const freshById = new Map<string, FredMacroMetric>();
  for (const m of fresh ?? []) {
    freshById.set(m.id, {
      ...m,
      source: m.source ?? 'FRED',
      fetchedAt: now,
      retained: false,
    });
  }
  const prevById = new Map<string, FredMacroMetric>();
  for (const m of previous ?? []) {
    prevById.set(m.id, m);
  }

  const orderedIds = [
    ...FRED_SERIES_TARGETS.map((t) => t.id),
    ...[...freshById.keys(), ...prevById.keys()].filter(
      (id) => !FRED_SERIES_TARGETS.some((t) => t.id === id),
    ),
  ];
  const seen = new Set<string>();
  const out: FredMacroMetric[] = [];
  for (const id of orderedIds) {
    if (seen.has(id)) continue;
    seen.add(id);
    const freshItem = freshById.get(id);
    if (freshItem) {
      out.push(freshItem);
      continue;
    }
    const prevItem = prevById.get(id);
    if (prevItem) {
      out.push({
        ...prevItem,
        source: prevItem.source ?? 'FRED',
        retained: true,
      });
    }
  }
  return out;
}

/** yyyymmdd of the last day a Vietnam macro period covers, or 0 when the label is not recognised. */
function periodRank(period?: string): number {
  const month = period?.match(/^(?:T(\d{1,2})|(\d{1,2})T)\/(\d{4})$/);
  if (month) return Number(month[3]) * 10_000 + Number(month[1] ?? month[2]) * 100 + 31;
  const quarter = period?.match(/^Q([1-4])\/(\d{4})$/);
  if (quarter) return Number(quarter[2]) * 10_000 + Number(quarter[1]) * 300 + 31;
  const day = period?.match(/^(\d{1,2})\/(\d{1,2})\/(\d{4})$/);
  return day ? Number(day[3]) * 10_000 + Number(day[2]) * 100 + Number(day[1]) : 0;
}

export function mergeVietnamMacroPulse(
  fresh: Partial<VietnamLiveMacroPulse> | undefined,
  previous: VietnamLiveMacroPulse | undefined,
  now = Date.now(),
): VietnamLiveMacroPulse | undefined {
  if (!fresh && !previous) return undefined;

  const out: VietnamLiveMacroPulse = { updatedAt: now };
  const fieldMeta: Partial<Record<VietnamMacroPulseFieldKey, MacroFieldMeta>> = {};

  for (const key of VN_PULSE_DATA_KEYS) {
    const freshVal = fresh?.[key];
    // A press-feed (RSS) number never replaces an official one for the same period while the
    // official one is still usable (7 days, the macro scoring retention limit).
    const kept = previous?.fieldMeta?.[key];
    const keepOfficial =
      fresh?.fieldMeta?.[key]?.source.includes('(RSS)') === true &&
      kept?.source.includes('(NSO)') === true &&
      kept.period === fresh.fieldMeta[key]?.period &&
      now - (kept.fetchedAt ?? 0) <= 7 * 86_400_000;
    // An older period ("10T/2026", "T10/2026", "Q2/2026", "30/11/2026") never replaces a newer one still in use.
    const olderPeriod = periodRank(fresh?.fieldMeta?.[key]?.period) > 0 &&
      periodRank(fresh?.fieldMeta?.[key]?.period) < periodRank(kept?.period) &&
      now - (kept?.fetchedAt ?? 0) <= 7 * 86_400_000;
    if (freshVal !== undefined && !keepOfficial && !olderPeriod) {
      out[key] = freshVal;
      const fm = fresh?.fieldMeta?.[key];
      fieldMeta[key] = {
        source: fm?.source ?? DEFAULT_VN_PULSE_SOURCE[key],
        ...(fm?.period ? { period: fm.period } : {}),
        fetchedAt: now,
        retained: false,
      };
      continue;
    }

    // Older caches stored the longer-tenor TradingEconomics figure as the short rate: do not carry it over.
    const legacyShortRate = key === 'interbankRatePct' && previous?.fieldMeta?.[key]?.source === 'SBV / TE';
    const prevVal = legacyShortRate ? undefined : previous?.[key];
    if (prevVal !== undefined) {
      out[key] = prevVal;
      const pm = previous?.fieldMeta?.[key];
      fieldMeta[key] = {
        source: pm?.source ?? DEFAULT_VN_PULSE_SOURCE[key],
        ...(pm?.period ? { period: pm.period } : {}),
        fetchedAt: pm?.fetchedAt ?? 0,
        retained: true,
      };
    }
  }

  if (fieldMeta.monthlyCpiPct?.retained === false) {
    if (fresh?.monthlyCpiPrevPct !== undefined) out.monthlyCpiPrevPct = fresh.monthlyCpiPrevPct;
  } else if (fieldMeta.monthlyCpiPct && previous?.monthlyCpiPrevPct !== undefined) {
    out.monthlyCpiPrevPct = previous.monthlyCpiPrevPct;
  }

  if (fieldMeta.manufacturingPmi?.retained === false) {
    if (fresh?.manufacturingPmiPrev !== undefined) out.manufacturingPmiPrev = fresh.manufacturingPmiPrev;
  } else if (fieldMeta.manufacturingPmi && previous?.manufacturingPmiPrev !== undefined) {
    out.manufacturingPmiPrev = previous.manufacturingPmiPrev;
  }

  if (fieldMeta.quarterlyGdpPct?.retained === false) {
    if (fresh?.quarterlyGdpPrevPct !== undefined) out.quarterlyGdpPrevPct = fresh.quarterlyGdpPrevPct;
  } else if (fieldMeta.quarterlyGdpPct && previous?.quarterlyGdpPrevPct !== undefined) {
    out.quarterlyGdpPrevPct = previous.quarterlyGdpPrevPct;
  }

  if (fieldMeta.ytdAvgCpiPct?.retained === false) {
    if (fresh?.ytdCpiMonths !== undefined) out.ytdCpiMonths = fresh.ytdCpiMonths;
  } else if (fieldMeta.ytdAvgCpiPct && previous?.ytdCpiMonths !== undefined) {
    out.ytdCpiMonths = previous.ytdCpiMonths;
  }

  if (Object.keys(fieldMeta).length > 0) {
    out.fieldMeta = fieldMeta;
  }

  const hasData = VN_PULSE_DATA_KEYS.some((k) => out[k] !== undefined);
  return hasData ? out : undefined;
}

export function markMarketSnapshotRetained(snapshot: MarketSnapshot, now = Date.now()): MarketSnapshot {
  return {
    ...snapshot,
    quotes: snapshot.quotes.map((quote) => ({
      ...quote,
      retained: true,
      ...(quote.peRatio !== undefined ? { valuationRetained: true } : {}),
    })),
    crypto: snapshot.crypto.map((coin) => ({ ...expireCryptoMarketData(coin, now), retained: true })),
    fearGreed: snapshot.fearGreed ? { ...snapshot.fearGreed, retained: true } : null,
    vnGold: snapshot.vnGold?.map((quote) => ({ ...quote, retained: true })),
    vnFuel: snapshot.vnFuel?.map((quote) => ({ ...quote, retained: true })),
    ...(snapshot.usCrudeInventory
      ? { usCrudeInventory: { ...snapshot.usCrudeInventory, retained: true } }
      : {}),
    ...(snapshot.vnYieldCurve
      ? { vnYieldCurve: { ...snapshot.vnYieldCurve, retained: true } }
      : {}),
    ...(snapshot.vnSbvFxBand
      ? { vnSbvFxBand: { ...snapshot.vnSbvFxBand, retained: true } }
      : {}),
    ...(snapshot.vnCorporateCalendar
      ? { vnCorporateCalendar: { ...snapshot.vnCorporateCalendar, retained: true } }
      : {}),
    hoseMicrostructure: snapshot.hoseMicrostructure
      ? { ...snapshot.hoseMicrostructure, retained: true }
      : undefined,
    cryptoDerivatives: snapshot.cryptoDerivatives
      ? { ...snapshot.cryptoDerivatives, retained: true }
      : undefined,
    chartSeries: snapshot.chartSeries?.map((s) => ({ ...s, retained: true })),
    fred: mergeFredWithPrevious(undefined, snapshot.fred, now),
    ...(snapshot.centralBankRates
      ? {
          centralBankRates: snapshot.centralBankRates.map((r) => ({ ...r, retained: true })),
        }
      : {}),
    vnMacroPulse: mergeVietnamMacroPulse(undefined, snapshot.vnMacroPulse, now),
    vn30: snapshot.vn30?.map((quote) => ({ ...quote, retained: true })),
  };
}

function expireCryptoMarketData(coin: CryptoQuote, now: number): CryptoQuote {
  const fetchedAt = coin.marketDataFetchedAt ?? coin.updatedAt;
  if (Number.isFinite(fetchedAt) && fetchedAt > 0 && fetchedAt <= now && now - fetchedAt <= 6 * 3_600_000) {
    return coin;
  }
  return { ...coin, marketCapUsd: null, volume24hUsd: null };
}

export function getRetainedMarketSnapshot(
  store: import('../cache/snapshot-store').SnapshotStore,
  now = Date.now(),
): MarketSnapshot | null {
  const snapshot = store.get<MarketSnapshot>('markets-crypto', now);
  if (!snapshot) return null;
  const resolved = store.getHealth('markets-crypto', now)?.status === 'stale'
    ? markMarketSnapshotRetained(snapshot, now)
    : snapshot;
  const gold = resolved.quotes.find((quote) => quote.symbol === 'Gold');
  const fx = resolved.quotes.find((quote) => quote.symbol === 'USD/VND');
  return {
    ...resolved,
    quotes: resolved.quotes.map((quote) => {
      if (quote.source === 'ExchangeRate-API (open.er-api)') {
        return { ...quote, retained: Boolean(quote.retained) || !isFreshFxObservation(quote.observedAt, now) };
      }
      if (quote.source === 'Yahoo Finance Chart v8' || quote.symbol === 'VN-Index') {
        return { ...quote, retained: Boolean(quote.retained) || !isFreshMarketSession(quote.observedAt, now) };
      }
      return quote;
    }),
    crypto: resolved.crypto.map((coin) => expireCryptoMarketData(coin, now)),
    fearGreed: resolved.fearGreed && resolved.fearGreed.updatedAt > 0 &&
      resolved.fearGreed.updatedAt <= now && now - resolved.fearGreed.updatedAt <= 7 * 86_400_000
      ? resolved.fearGreed : null,
    vnGold: resolved.vnGold?.map((quote) => ({
      ...quote,
      retained: Boolean(quote.retained) || !isFreshDomesticGold(quote.observedAt, now),
      ...(quote.worldParityPerLuongMillionVnd !== undefined
        ? { worldParityRetained: !isFreshGoldComparison(quote, gold, fx, now) } : {}),
    })),
    hoseMicrostructure: resolved.hoseMicrostructure
      ? {
          ...resolved.hoseMicrostructure,
          retained:
            Boolean(resolved.hoseMicrostructure.retained) ||
            !isFreshMarketSession(resolved.hoseMicrostructure.observedAt ?? resolved.hoseMicrostructure.updatedAt, now),
        }
      : undefined,
  };
}

const YAHOO_USD_VND_PATH = '/v8/finance/chart/VND=X?interval=1d&range=7d';

/**
 * ER-API publishes once a day; Yahoo ticks intraday. Take Yahoo only while it is recent, newer than the
 * daily rate and within 2% of it, so a bad tick can never replace the reference.
 */
export function preferLiveUsdVnd(
  daily: MarketQuote | undefined,
  live: MarketQuote | undefined,
  now = Date.now(),
): MarketQuote | undefined {
  if (!live || !isFreshMarketObservation(live.observedAt, now) || live.observedAt! < (daily?.observedAt ?? 0)) return daily;
  if (daily && Math.abs(live.price - daily.price) / daily.price > 0.02) return daily;
  return { ...live, retained: false };
}

async function fetchYahooUsdVnd(): Promise<MarketQuote | null> {
  // Yahoo throttles one host at a time under the burst of index requests; try the other before giving up.
  for (const host of ['query2', 'query1']) {
    try {
      const payload = await fetchJsonWithTimeout<YahooChartPayload>(`https://${host}.finance.yahoo.com${YAHOO_USD_VND_PATH}`, {
        timeoutMs: 8_000,
        retries: 1,
        userAgent: 'Mozilla/5.0',
      });
      return normalizeYahooChartQuote('USD/VND', 'Đô la Mỹ / Việt Nam Đồng', 'fx', payload, undefined, Date.now());
    } catch (error) {
      console.warn(`[markets] USD/VND from ${host} unavailable:`, error instanceof Error ? error.message : String(error));
    }
  }
  return null;
}

/**
 * Re-merges fresher intraday `VnLiveStream` ticks (`liveAt > fresh.observedAt` for `VN-Index` & `vn30`)
 * and `BinanceRealtimeStream` ticks (`updatedAt > fetchStartedAt` for `crypto` & `PAXG`) onto a freshly
 * collected `MarketSnapshot`.
 */
export function mergeLiveMarketFields(
  fresh: MarketSnapshot,
  held: MarketSnapshot | null | undefined,
  fetchStartedAt: number,
  now = Date.now(),
): MarketSnapshot {
  if (!held) return fresh;
  const quoteRetentionMs = 6 * 3_600_000;
  const isRecent = (ts?: number) =>
    typeof ts === 'number' && Number.isFinite(ts) && ts > 0 && ts <= now && now - ts <= quoteRetentionMs;

  const quotes = [...fresh.quotes];
  for (const heldQuote of held.quotes ?? []) {
    if (!isRecent(heldQuote.liveAt)) continue;
    const idx = quotes.findIndex((q) => q.symbol === heldQuote.symbol);
    if (idx >= 0 && heldQuote.liveAt! > (quotes[idx].observedAt ?? 0)) {
      const bestObservedAt =
        Math.max(quotes[idx].observedAt ?? 0, heldQuote.observedAt ?? 0) || quotes[idx].observedAt;
      quotes[idx] = {
        ...quotes[idx],
        price: heldQuote.price,
        changePercent24h: heldQuote.changePercent24h,
        ...(bestObservedAt ? { observedAt: bestObservedAt } : {}),
        liveAt: heldQuote.liveAt,
        updatedAt: Math.max(quotes[idx].updatedAt, heldQuote.updatedAt, heldQuote.liveAt!),
        retained: false,
      };
    }
  }

  const livePaxg = held.quotes?.find((q) => q.symbol === 'PAXG');
  if (livePaxg && livePaxg.updatedAt > fetchStartedAt && isRecent(livePaxg.updatedAt)) {
    const idx = quotes.findIndex((q) => q.symbol === 'PAXG');
    const nextPaxg = { ...livePaxg, retained: false };
    if (idx >= 0) quotes[idx] = nextPaxg;
    else quotes.push(nextPaxg);
  }

  const crypto = [...fresh.crypto];
  for (const liveCoin of held.crypto ?? []) {
    if (liveCoin.updatedAt <= fetchStartedAt || !isRecent(liveCoin.updatedAt)) continue;
    const idx = crypto.findIndex((c) => c.symbol === liveCoin.symbol);
    if (idx >= 0) {
      crypto[idx] = {
        ...crypto[idx],
        priceUsd: liveCoin.priceUsd,
        changePercent24h: liveCoin.changePercent24h,
        updatedAt: liveCoin.updatedAt,
        retained: false,
      };
    } else {
      crypto.push({ ...expireCryptoMarketData(liveCoin, now), retained: false });
    }
  }

  let vn30 = fresh.vn30 ? [...fresh.vn30] : undefined;
  if (vn30 && held.vn30 && held.vn30.length > 0) {
    for (const heldStock of held.vn30) {
      if (!isRecent(heldStock.liveAt)) continue;
      const idx = vn30.findIndex((s) => s.symbol === heldStock.symbol);
      if (idx >= 0 && heldStock.liveAt! > (vn30[idx].observedAt ?? 0)) {
        const bestObservedAt =
          Math.max(vn30[idx].observedAt ?? 0, heldStock.observedAt ?? 0) || vn30[idx].observedAt;
        vn30[idx] = {
          ...vn30[idx],
          priceThousandVnd: heldStock.priceThousandVnd,
          closeThousandVnd: heldStock.closeThousandVnd ?? heldStock.priceThousandVnd,
          changePercent: heldStock.changePercent,
          volume: heldStock.volume ?? vn30[idx].volume,
          ...(bestObservedAt ? { observedAt: bestObservedAt } : {}),
          liveAt: heldStock.liveAt,
          updatedAt: Math.max(vn30[idx].updatedAt, heldStock.updatedAt, heldStock.liveAt!),
          retained: false,
        };
      }
    }
  }

  return {
    ...fresh,
    quotes,
    crypto,
    ...(vn30 ? { vn30 } : {}),
  };
}

export async function fetchMarketsAndCrypto(
  previous?: MarketSnapshot | null,
  getLatest?: () => MarketSnapshot | null,
): Promise<MarketSnapshot> {
  const now = Date.now();
  const recent = (updatedAt: number, maxAgeMs: number) => {
    const checkedAt = Date.now();
    return Number.isFinite(updatedAt) && updatedAt > 0 && updatedAt <= checkedAt && checkedAt - updatedAt <= maxAgeMs;
  };
  const quoteRetentionMs = 6 * 3_600_000;

  const [
    cryptoRes,
    fgRes,
    fxRes,
    marketQuotesRes,
    vnValRes,
    vnPulseRes,
    vn30Res,
    fredRes,
    liveFxRes,
    hoseMicroRes,
    cryptoDerivRes,
    bisRatesRes,
    fredCalendarRes,
    eiaCrudeRes,
    vnYieldCurveRes,
    vnCorpCalRes,
  ] = await Promise.allSettled([
    fetchCryptoQuotes(now),
    fetchJsonWithTimeout<FearGreedPayload>(FEAR_GREED_URL, {
      timeoutMs: 8_000,
      retries: 1,
      userAgent: NAMED_APP_UA,
    }).then((d) => normalizeFearGreed(d, Date.now())),
    fetchJsonWithTimeout<ErApiPayload>(ER_API_USD_URL, {
      timeoutMs: 9_000,
      retries: 1,
      userAgent: NAMED_APP_UA,
    }).then((d) => normalizeErApiFx(d, Date.now())),
    fetchIndicesAndCommodities(now),
    fetchSimplizeVnIndexValuation(),
    fetchVietnamAndGlobalMacroPulse(now),
    fetchVn30Leaders(now),
    fetchFredMacroMetrics(now),
    fetchYahooUsdVnd(),
    fetchHoseMicrostructure(now),
    fetchCryptoDerivativesAndStablecoins(now),
    fetchBisCentralBankPolicyRates(now),
    fetchFredReleaseDates(now),
    fetchUsCrudeInventoryPulse(now),
    fetchVietnamYieldCurve(now),
    fetchVnMarketCorporateCalendar(now),
  ]);

  const crypto = cryptoRes.status === 'fulfilled'
    ? cryptoRes.value.map((coin) => ({ ...coin, retained: false }))
    : [];
  for (const coin of previous?.crypto ?? []) {
    if (recent(coin.updatedAt, quoteRetentionMs) && !crypto.some((fresh) => fresh.symbol === coin.symbol)) {
      crypto.push({ ...expireCryptoMarketData(coin, Date.now()), retained: true });
    }
  }

  const fearGreed =
    fgRes.status === 'fulfilled' && fgRes.value && recent(fgRes.value.updatedAt, 7 * 86_400_000)
      ? { ...fgRes.value, retained: false }
      : previous?.fearGreed && recent(previous.fearGreed.updatedAt, 7 * 86_400_000)
        ? { ...previous.fearGreed, retained: true } : null;

  const prevFx = (previous?.quotes ?? []).filter((q) => q.group === 'fx' && recent(q.updatedAt, quoteRetentionMs));
  const prevNonFx = (previous?.quotes ?? []).filter((q) => q.group !== 'fx' && recent(q.updatedAt, quoteRetentionMs));

  const baseFxMap = new Map(prevFx.filter((q) => q.symbol !== 'AUD/JPY')
    .map((q) => [q.symbol, { ...q, retained: true }]));
  if (fxRes.status === 'fulfilled') {
    for (const quote of fxRes.value) {
      const old = baseFxMap.get(quote.symbol);
      if (old?.observedAt && (!quote.observedAt || quote.observedAt < old.observedAt)) continue;
      baseFxMap.set(quote.symbol, {
        ...quote,
        retained: !isFreshFxObservation(quote.observedAt, Date.now()),
      });
    }
  }
  const usdVndNow = preferLiveUsdVnd(
    baseFxMap.get('USD/VND'),
    liveFxRes.status === 'fulfilled' ? liveFxRes.value ?? undefined : undefined,
    Date.now(),
  );
  if (usdVndNow) baseFxMap.set('USD/VND', { ...usdVndNow, retained: Boolean(usdVndNow.retained) });
  // Majors: take Yahoo's price and daily change together, unless it strays 2% from the reference.
  for (const live of marketQuotesRes.status === 'fulfilled' ? marketQuotesRes.value.quotes : []) {
    if (live.group !== 'fx' || live.symbol === 'AUD/JPY' || !isFreshFxObservation(live.observedAt, Date.now())) continue;
    const reference = baseFxMap.get(live.symbol);
    if (reference && Math.abs(live.price - reference.price) / reference.price > 0.02) continue;
    baseFxMap.set(live.symbol, { ...live, retained: false });
  }
  const baseFxQuotes = [...baseFxMap.values()];

  // Merge per-symbol so transient Yahoo throttling on one symbol never drops prior valid quotes,
  // while explicitly flagging retained quotes when an upstream call failed.
  const mergedNonFxMap = new Map<string, MarketQuote>();
  for (const oldQuote of prevNonFx) {
    mergedNonFxMap.set(oldQuote.symbol, { ...oldQuote, retained: true });
  }
  const prevVni = prevNonFx.find((q) => q.symbol === 'VN-Index');
  const prevAudJpy = prevFx.find((q) => q.symbol === 'AUD/JPY');
  let audJpyQuote: MarketQuote | undefined = prevAudJpy ? { ...prevAudJpy, retained: true } : undefined;
  if (marketQuotesRes.status === 'fulfilled') {
    for (const freshQuote of marketQuotesRes.value.quotes) {
      if (freshQuote.symbol === 'AUD/JPY') {
        audJpyQuote = acceptYahooQuote(freshQuote, audJpyQuote) ?? audJpyQuote;
      } else if (freshQuote.group !== 'fx') {
        const accepted = acceptYahooQuote(freshQuote, mergedNonFxMap.get(freshQuote.symbol));
        if (accepted) mergedNonFxMap.set(freshQuote.symbol, accepted);
      }
    }
  }

  // Enrich VN-Index with live Market P/E, P/B, 52W range & liquidity ratio from Simplize
  const vniCurrent = mergedNonFxMap.get('VN-Index');
  const freshValuation = vnValRes.status === 'fulfilled' ? vnValRes.value : null;
  if (vniCurrent && freshValuation) {
    mergedNonFxMap.set('VN-Index', {
      ...vniCurrent,
      ...freshValuation,
      valuationSource: 'Simplize',
      valuationRetained: false,
      valuationFetchedAt: now,
    });
  } else if (vniCurrent && prevVni?.peRatio !== undefined) {
    mergedNonFxMap.set('VN-Index', {
      ...vniCurrent,
      peRatio: prevVni.peRatio,
      ...(prevVni.pbRatio !== undefined ? { pbRatio: prevVni.pbRatio } : {}),
      ...(prevVni.close52wLow !== undefined ? { close52wLow: prevVni.close52wLow } : {}),
      ...(prevVni.close52wHigh !== undefined ? { close52wHigh: prevVni.close52wHigh } : {}),
      ...(prevVni.volumeVs90dRatio !== undefined ? { volumeVs90dRatio: prevVni.volumeVs90dRatio } : {}),
      valuationSource: prevVni.valuationSource ?? 'Simplize',
      valuationRetained: true,
      valuationFetchedAt: prevVni.valuationFetchedAt,
    });
  }

  const fxQuotes = audJpyQuote
    ? [...baseFxQuotes.filter((q) => q.symbol !== 'AUD/JPY'), audJpyQuote]
    : baseFxQuotes;

  const nonFxOrder = [
    'VN-Index',
    'VNM ETF',
    'PAXG',
    ...YAHOO_TARGETS.filter((t) => t.group !== 'fx').map((t) => t.displaySymbol),
  ];
  const indexCommodityQuotes = [
    ...nonFxOrder
      .map((sym) => mergedNonFxMap.get(sym))
      .filter((q): q is MarketQuote => Boolean(q)),
  ];

  const quotes = [...indexCommodityQuotes, ...fxQuotes];

  const goldQuote = quotes.find((q) => q.symbol === 'Gold');
  const fxQuote = fxQuotes.find((q) => q.symbol === 'USD/VND');
  const goldUsd = goldQuote?.price;
  const usdVnd = fxQuote?.price;

  const vnGoldByCode = new Map((previous?.vnGold ?? [])
    .filter((quote) => recent(quote.updatedAt, quoteRetentionMs))
    .map((quote) => [quote.code, { ...quote, retained: true, worldParityRetained: true }]));
  let hasFreshGold = false;
  try {
    const freshGold = await fetchVietnamDomesticGold(goldUsd, usdVnd, now);
    if (freshGold.length > 0) {
      const checkedAt = Date.now();
      for (const quote of freshGold) {
        const old = vnGoldByCode.get(quote.code);
        if (old?.observedAt && (!quote.observedAt || quote.observedAt < old.observedAt)) continue;
        const retained = !isFreshDomesticGold(quote.observedAt, checkedAt);
        // Same rule as the read path and the UI, so the flag cannot disagree between them.
        const comparable = isFreshGoldComparison({ ...quote, retained, worldParityRetained: false }, goldQuote, fxQuote, checkedAt);
        vnGoldByCode.set(quote.code, {
          ...quote,
          retained,
          worldParityRetained: !comparable,
        });
        if (!retained) hasFreshGold = true;
      }
    }
  } catch {
    // Retain previous vnGold snapshot
  }

  let vnFuel = (previous?.vnFuel ?? [])
    .filter((quote) => recent(quote.updatedAt, quoteRetentionMs))
    .map((quote) => ({ ...quote, retained: true }));
  try {
    const freshFuel = await fetchVietnamDomesticFuel(now);
    if (freshFuel.length > 0) {
      vnFuel = freshFuel.map((quote) => ({ ...quote, retained: false }));
    }
  } catch {
    // Keep retained vnFuel if upstream fuel portals are unreachable
  }

  const freshCrudeInventory = eiaCrudeRes.status === 'fulfilled' ? eiaCrudeRes.value : undefined;
  const usCrudeInventory = freshCrudeInventory
    ? { ...freshCrudeInventory, retained: false }
    : previous?.usCrudeInventory && recent(previous.usCrudeInventory.updatedAt, 7 * 86_400_000)
      ? { ...previous.usCrudeInventory, retained: true }
      : undefined;

  const vn30 = vn30Res.status === 'fulfilled'
    ? vn30Res.value.map((quote) => ({
        ...quote,
        retained: !quote.observedAt || !recent(quote.observedAt, 7 * 86_400_000),
      }))
    : [];
  for (const quote of previous?.vn30 ?? []) {
    if (!recent(quote.updatedAt, quoteRetentionMs)) continue;
    const index = vn30.findIndex((fresh) => fresh.symbol === quote.symbol);
    if (index < 0) {
      vn30.push({ ...quote, retained: true });
    } else if (quote.liveAt && recent(quote.liveAt, quoteRetentionMs) && quote.liveAt > (vn30[index].observedAt ?? 0)) {
      const bestObservedAt =
        Math.max(vn30[index].observedAt ?? 0, quote.observedAt ?? 0) || vn30[index].observedAt;
      vn30[index] = {
        ...vn30[index],
        priceThousandVnd: quote.priceThousandVnd,
        closeThousandVnd: quote.closeThousandVnd ?? quote.priceThousandVnd,
        changePercent: quote.changePercent,
        volume: quote.volume ?? vn30[index].volume,
        ...(bestObservedAt ? { observedAt: bestObservedAt } : {}),
        liveAt: quote.liveAt,
        updatedAt: Math.max(vn30[index].updatedAt, quote.updatedAt, quote.liveAt),
        retained: false,
      };
    } else if (quote.observedAt && (!vn30[index].observedAt || vn30[index].observedAt! < quote.observedAt)) {
      vn30[index] = { ...quote, retained: true };
    }
  }

  const fred = mergeFredWithPrevious(
    fredRes.status === 'fulfilled' ? fredRes.value : null,
    previous?.fred,
    now,
  );

  const centralBankRates = mergeCentralBankRatesWithPrevious(
    bisRatesRes.status === 'fulfilled' ? bisRatesRes.value : null,
    previous?.centralBankRates,
    now,
  );

  const confirmedReleaseDates = mergeConfirmedReleaseDates(
    fredCalendarRes.status === 'fulfilled' ? fredCalendarRes.value : null,
    previous?.confirmedReleaseDates,
    now,
  );

  const vnMacroPulse = mergeVietnamMacroPulse(
    vnPulseRes.status === 'fulfilled' ? vnPulseRes.value : undefined,
    previous?.vnMacroPulse,
    now,
  );

  const us10yLatest = fred.find((m) => m.id === 'DGS10' && !m.retained)?.value ?? fred.find((m) => m.id === 'DGS10')?.value;
  const freshYieldCurve = vnYieldCurveRes.status === 'fulfilled' ? vnYieldCurveRes.value : null;
  const vnYieldCurve = freshYieldCurve
    ? {
        ...freshYieldCurve,
        ...(freshYieldCurve.y10Pct !== undefined && us10yLatest !== undefined
          ? { vn10yMinusUs10yBps: Math.round((freshYieldCurve.y10Pct - us10yLatest) * 100) }
          : {}),
        retained: false,
      }
    : previous?.vnYieldCurve && recent(previous.vnYieldCurve.updatedAt, 7 * 86_400_000)
      ? { ...previous.vnYieldCurve, retained: true }
      : undefined;

  const freshSbvBand = await fetchVietnamSbvFxBand(
    now,
    vnMacroPulse?.vcbSellUsdVnd,
    usdVnd,
  ).catch(() => null);
  const vnSbvFxBand = freshSbvBand
    ? { ...freshSbvBand, retained: false }
    : previous?.vnSbvFxBand && recent(previous.vnSbvFxBand.updatedAt, 7 * 86_400_000)
      ? { ...previous.vnSbvFxBand, retained: true }
      : undefined;

  const freshCorpCal = vnCorpCalRes.status === 'fulfilled' ? vnCorpCalRes.value : null;
  const vnCorporateCalendar = freshCorpCal
    ? { ...freshCorpCal, retained: false }
    : previous?.vnCorporateCalendar && recent(previous.vnCorporateCalendar.updatedAt, 7 * 86_400_000)
      ? { ...previous.vnCorporateCalendar, retained: true }
      : undefined;

  const dailyUsdVnd = fxRes.status === 'fulfilled' ? fxRes.value.find((q) => q.symbol === 'USD/VND') : undefined;
  const crossChecks = await crossCheckMarketQuotes(quotes, now, dailyUsdVnd, vnMacroPulse?.sp500PeRatio).catch(() => []);

  const hoseMicrostructure =
    hoseMicroRes.status === 'fulfilled' && hoseMicroRes.value
      ? {
          ...hoseMicroRes.value,
          retained: !isFreshMarketSession(hoseMicroRes.value.observedAt ?? now, now),
        }
      : previous?.hoseMicrostructure && recent(previous.hoseMicrostructure.updatedAt, quoteRetentionMs)
        ? { ...previous.hoseMicrostructure, retained: true }
        : undefined;

  const cryptoDerivatives =
    cryptoDerivRes.status === 'fulfilled' && cryptoDerivRes.value.derivatives
      ? { ...cryptoDerivRes.value.derivatives, retained: false }
      : previous?.cryptoDerivatives && recent(previous.cryptoDerivatives.updatedAt, quoteRetentionMs)
        ? { ...previous.cryptoDerivatives, retained: true }
        : undefined;

  const chartSeriesMap = new Map<string, MarketChartSeries>();
  for (const prevSeries of previous?.chartSeries ?? []) {
    if (recent(prevSeries.updatedAt, 7 * 86_400_000)) {
      chartSeriesMap.set(prevSeries.symbol, { ...prevSeries, retained: true });
    }
  }
  if (marketQuotesRes.status === 'fulfilled') {
    for (const freshSeries of marketQuotesRes.value.chartSeries) {
      chartSeriesMap.set(freshSeries.symbol, {
        ...freshSeries,
        retained: !isFreshMarketSession(freshSeries.observedAt ?? now, now),
      });
    }
  }
  if (cryptoDerivRes.status === 'fulfilled' && cryptoDerivRes.value.btcChartSeries) {
    chartSeriesMap.set('BTC', { ...cryptoDerivRes.value.btcChartSeries, retained: false });
  }
  const chartOrder = ['VN-Index', 'S&P 500', 'Gold', 'WTI Crude', 'SOX Semi', 'BTC', 'Copper'];
  const chartSeries = chartOrder
    .map((sym) => chartSeriesMap.get(sym))
    .filter((s): s is MarketChartSeries => Boolean(s));

  const vnGold = [...vnGoldByCode.values()];
  const hasFreshData = (cryptoRes.status === 'fulfilled' && cryptoRes.value.length > 0) ||
    baseFxQuotes.some((quote) => !quote.retained) ||
    indexCommodityQuotes.some((quote) => !quote.retained) ||
    Boolean(audJpyQuote && !audJpyQuote.retained) ||
    (fgRes.status === 'fulfilled' && fgRes.value !== null && recent(fgRes.value.updatedAt, 7 * 86_400_000)) ||
    vn30.some((quote) => !quote.retained) ||
    (fredRes.status === 'fulfilled' && fredRes.value.length > 0) ||
    (bisRatesRes.status === 'fulfilled' && bisRatesRes.value.length > 0) ||
    (vnPulseRes.status === 'fulfilled' && VN_PULSE_DATA_KEYS.some((key) => vnPulseRes.value?.[key] !== undefined)) ||
    hasFreshGold;
  if (!hasFreshData) {
    throw new Error('All market and macro upstream endpoints failed or returned stale data');
  }

  const freshSnapshot: MarketSnapshot = {
    quotes,
    ...(crossChecks.length > 0 ? { crossChecks } : {}),
    crypto,
    fearGreed,
    macro: previous?.macro ?? [],
    vnGold,
    ...(vnFuel.length > 0 ? { vnFuel } : {}),
    ...(usCrudeInventory ? { usCrudeInventory } : {}),
    ...(vnYieldCurve ? { vnYieldCurve } : {}),
    ...(vnSbvFxBand ? { vnSbvFxBand } : {}),
    ...(vnCorporateCalendar ? { vnCorporateCalendar } : {}),
    vn30,
    ...(hoseMicrostructure ? { hoseMicrostructure } : {}),
    ...(cryptoDerivatives ? { cryptoDerivatives } : {}),
    ...(chartSeries.length > 0 ? { chartSeries } : {}),
    fred,
    ...(centralBankRates.length > 0 ? { centralBankRates } : {}),
    ...(Object.keys(confirmedReleaseDates).length > 0 ? { confirmedReleaseDates } : {}),
    ...(vnMacroPulse ? { vnMacroPulse } : {}),
    updatedAt: now,
  };

  return mergeLiveMarketFields(freshSnapshot, getLatest?.() ?? previous, now, Date.now());
}

