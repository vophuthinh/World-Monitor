/**
 * Vietnam HOSE / HNX / UPCoM Market Microstructure, KRX VN30 Derivatives, Foreign Flow & Sector Rotation Collector.
 *
 * Adapted in pure TypeScript from `thinh-vu/vnstock` (BSD-3-Clause) market-breadth &
 * foreign-flow methodology against keyless public SSI iBoard exchange feeds:
 * - `exchange-index/VNINDEX` & `stock/exchange/hose`: Full-exchange HOSE A/D/Ceiling/Floor breadth,
 *   Matched vs Put-Through liquidity, Top 5 Foreign Net Buy/Sell leaders, and 8-sector rotation flows.
 * - `stock/exchange/fu` & `exchange-index/VN30`: KRX VN30 index futures (`41I1...` / `VN30F...`) sorted
 *   into `VN30F1M..VN30F2Q` with live VN30 spot basis, Open Interest, foreign net contracts, and expiry countdown.
 * - `exchange-index/HNXIndex`, `exchange-index/HNXUpcomIndex`, `stock/exchange/hnx`, `stock/exchange/upcom`:
 *   Auxiliary HNX & UPCoM breadth, foreign net VND flow, and multi-exchange screener rows (always retaining `HPT`).
 */

import type {
  HoseForeignFlowLeader,
  HoseMicrostructureSnapshot,
  HoseSectorFlowItem,
  VnDerivativeAlias,
  VnDerivativeContract,
  VnDerivativesSnapshot,
  VnExtraExchangeSummary,
  VnScreenerStock,
  VnStockExchangeId,
} from '@shared/types';
import { flowScore, hoseSessionFraction, netPressurePct } from '@shared/vn-stock-quant';
import { getVnHistoryStats, type VnHistoryStats } from './vn-history';
import { DEFAULT_BROWSER_UA, fetchJsonWithTimeout } from '../../lib/http';

export const SSI_VNINDEX_SUMMARY_URL =
  'https://iboard-query.ssi.com.vn/exchange-index/VNINDEX?hasHistory=false';
export const SSI_HOSE_STOCKS_URL = 'https://iboard-query.ssi.com.vn/stock/exchange/hose';
export const SSI_FUTURES_URL =
  'https://iboard-query.ssi.com.vn/stock/exchange/fu?hasHistory=false';
export const SSI_VN30_SUMMARY_URL =
  'https://iboard-query.ssi.com.vn/exchange-index/VN30?hasHistory=false';
export const SSI_HNX_SUMMARY_URL =
  'https://iboard-query.ssi.com.vn/exchange-index/HNXIndex?hasHistory=false';
export const SSI_HNX_STOCKS_URL = 'https://iboard-query.ssi.com.vn/stock/exchange/hnx';
export const SSI_UPCOM_SUMMARY_URL =
  'https://iboard-query.ssi.com.vn/exchange-index/HNXUpcomIndex?hasHistory=false';
export const SSI_UPCOM_STOCKS_URL = 'https://iboard-query.ssi.com.vn/stock/exchange/upcom';
export const VNSTOCK_JS_RATIOS_URL =
  'https://raw.githubusercontent.com/ttqteo/vnstock-js/master/data/ratios.json';

export interface VnQuarterlyRatioRow {
  symbol?: string;
  roe?: number | null;
  roa?: number | null;
  ebitMargin?: number | null;
  debtToEquity?: number | null;
  dividendYield?: number | null;
  shares?: number | null;
}

const RATIOS_CACHE_TTL_MS = 12 * 3_600_000;
let cachedRatiosMap: Map<string, VnQuarterlyRatioRow> | null = null;
let cachedRatiosAt = 0;

async function getVnQuarterlyRatiosMap(now: number): Promise<ReadonlyMap<string, VnQuarterlyRatioRow> | undefined> {
  if (cachedRatiosMap && now - cachedRatiosAt < RATIOS_CACHE_TTL_MS) {
    return cachedRatiosMap;
  }
  try {
    const payload = await fetchJsonWithTimeout<{ ratios?: VnQuarterlyRatioRow[] }>(
      VNSTOCK_JS_RATIOS_URL,
      {
        timeoutMs: 5_500,
        retries: 0,
        userAgent: DEFAULT_BROWSER_UA,
      },
    );
    if (Array.isArray(payload?.ratios) && payload.ratios.length > 0) {
      const next = new Map<string, VnQuarterlyRatioRow>();
      for (const r of payload.ratios) {
        const sym = String(r?.symbol ?? '').trim().toUpperCase();
        if (sym) next.set(sym, r);
      }
      cachedRatiosMap = next;
      cachedRatiosAt = now;
      return next;
    }
  } catch {
    // Graceful fallback to last cached ratios or live price/flow screener only
  }
  return cachedRatiosMap ?? undefined;
}

interface SectorBucketDef {
  id: string;
  name: string;
  symbols: ReadonlySet<string>;
}

/**
 * Representative liquid Vietnamese equities across 8 core institutional sectors
 * (aligned with ICB Vietnam Level-2 groupings used in vnstock / SSI / FiinPro).
 */
const VN_SECTOR_BUCKETS: readonly SectorBucketDef[] = [
  {
    id: 'banks',
    name: 'Ngân hàng',
    symbols: new Set([
      'VCB', 'BID', 'CTG', 'TCB', 'MBB', 'VPB', 'ACB', 'STB', 'HDB', 'LPB',
      'SHB', 'VIB', 'SSB', 'TPB', 'MSB', 'OCB', 'EIB', 'NAB', 'VAB', 'BVB',
      'NVB', 'BAB', 'ABB', 'KLB', 'PGB',
    ]),
  },
  {
    id: 'securities',
    name: 'Chứng khoán',
    symbols: new Set([
      'SSI', 'VND', 'VCI', 'HCM', 'VIX', 'FTS', 'BSI', 'CTS', 'AGR', 'ORS', 'VDS', 'TCX', 'EVF', 'APG',
      'SHS', 'MBS', 'BVS', 'VFS', 'SBS', 'AAS',
    ]),
  },
  {
    id: 'real_estate',
    name: 'Bất động sản & KCN',
    symbols: new Set([
      'VHM', 'VIC', 'VRE', 'NVL', 'KDH', 'NLG', 'DIG', 'DXG', 'PDR', 'HDC',
      'BCM', 'KBC', 'SZC', 'VGC', 'ITA', 'PHR', 'GVR', 'HDG', 'TCH', 'SIP',
      'NTL', 'AGG', 'SCR', 'DXS', 'IJC', 'DPG', 'IDC', 'CEO', 'DTD', 'VC3',
    ]),
  },
  {
    id: 'steel_materials',
    name: 'Thép · VLXD & Đầu tư công',
    symbols: new Set([
      'HPG', 'HSG', 'NKG', 'TLH', 'SMC', 'BMP', 'HT1', 'PC1', 'VCG', 'HHV',
      'CTD', 'FCN', 'LCG', 'CII', 'KSB', 'PTB', 'HUT', 'VCS', 'NTP', 'PLC',
    ]),
  },
  {
    id: 'tech_telecom',
    name: 'Công nghệ · Viễn thông',
    symbols: new Set([
      'FPT', 'CMG', 'CTR', 'ELC', 'DGW', 'ITD', 'SGT', 'YEG',
      'HPT', 'VGI', 'FOX', 'FOC', 'TTN',
    ]),
  },
  {
    id: 'retail_consumer',
    name: 'Bán lẻ · Tiêu dùng & Thực phẩm',
    symbols: new Set([
      'MWG', 'PNJ', 'FRT', 'MSN', 'VNM', 'SAB', 'MCH', 'DBC', 'HAG', 'VHC',
      'ANV', 'PAN', 'BAF', 'KDC', 'VPL', 'TNG', 'MSH', 'GIL', 'QNS', 'VGT',
    ]),
  },
  {
    id: 'energy_utilities',
    name: 'Dầu khí · Điện & Năng lượng',
    symbols: new Set([
      'GAS', 'PLX', 'PVD', 'PVS', 'PVT', 'BSR', 'POW', 'REE', 'NT2', 'GEG',
      'GEE', 'GEX', 'PGV', 'BWE', 'OIL', 'PVC', 'PVB',
    ]),
  },
  {
    id: 'chem_logistics',
    name: 'Hóa chất · Phân bón & Cảng biển',
    symbols: new Set([
      'DGC', 'DPM', 'DCM', 'BFC', 'CSV', 'AAA', 'DRC', 'CSM',
      'GMD', 'HAH', 'VSC', 'VOS', 'VTP', 'SCS', 'VJC', 'HVN',
      'LAS', 'DDV', 'ACV', 'MVN', 'PHP',
    ]),
  },
];

export const SYMBOL_TO_SECTOR = new Map<string, { id: string; name: string }>();
for (const sec of VN_SECTOR_BUCKETS) {
  for (const sym of sec.symbols) {
    if (!SYMBOL_TO_SECTOR.has(sym)) {
      SYMBOL_TO_SECTOR.set(sym, { id: sec.id, name: sec.name });
    }
  }
}

export interface RawSsiExchangeIndexPayload {
  code?: string;
  data?: {
    indexId?: string;
    indexValue?: number;
    prevIndexValue?: number;
    change?: number;
    changePercent?: number;
    time?: number;
    advances?: number;
    declines?: number;
    nochanges?: number;
    ceiling?: number;
    floor?: number;
    allQty?: number;
    allValue?: number;
    totalValue?: number;
    totalValuePT?: number;
  };
}

export interface RawSsiHoseStockRow {
  stockSymbol?: string;
  stockType?: string;
  companyNameVi?: string;
  matchedPrice?: number;
  refPrice?: number;
  priceChangePercent?: number;
  nmTotalTradedValue?: number;
  nmTotalTradedQty?: number;
  highest?: number;
  lowest?: number;
  stockBUVol?: number;
  stockSDVol?: number;
  buyForeignValue?: number;
  sellForeignValue?: number;
}

export interface RawSsiHoseStocksPayload {
  code?: string;
  data?: RawSsiHoseStockRow[];
}

export interface RawSsiFuturesRow {
  stockSymbol?: string;
  underlyingSymbol?: string;
  matchedPrice?: number | null;
  refPrice?: number | null;
  priceChangePercent?: number | null;
  openInterest?: number | null;
  nmTotalTradedQty?: number | null;
  buyForeignQtty?: number | null;
  sellForeignQtty?: number | null;
  lastTradingDate?: string | number | null;
}

export interface RawSsiFuturesPayload {
  code?: string;
  data?: RawSsiFuturesRow[];
}

export interface SsiAuxiliaryMicrostructurePayloads {
  fuPayload?: RawSsiFuturesPayload | null;
  vn30IndexPayload?: RawSsiExchangeIndexPayload | null;
  hnxIndexPayload?: RawSsiExchangeIndexPayload | null;
  hnxStocksPayload?: RawSsiHoseStocksPayload | null;
  upcomIndexPayload?: RawSsiExchangeIndexPayload | null;
  upcomStocksPayload?: RawSsiHoseStocksPayload | null;
}

const DERIVATIVE_ALIASES: readonly VnDerivativeAlias[] = [
  'VN30F1M',
  'VN30F2M',
  'VN30F1Q',
  'VN30F2Q',
];

function finiteNum(raw: unknown): number | undefined {
  if (raw === null || raw === undefined || raw === '') return undefined;
  const n = Number(raw);
  return Number.isFinite(n) ? n : undefined;
}

function parseYyyyMmDdUtcMs(compact: string): number | undefined {
  if (!/^\d{8}$/.test(compact)) return undefined;
  const year = Number(compact.slice(0, 4));
  const month = Number(compact.slice(4, 6));
  const day = Number(compact.slice(6, 8));
  if (month < 1 || month > 12 || day < 1 || day > 31) return undefined;
  const ms = Date.UTC(year, month - 1, day);
  return Number.isFinite(ms) ? ms : undefined;
}

export function normalizeSsiVn30Derivatives(
  fuPayload: RawSsiFuturesPayload | null | undefined,
  vn30IndexPayload?: RawSsiExchangeIndexPayload | null,
  now = Date.now(),
): VnDerivativesSnapshot | undefined {
  const rows = Array.isArray(fuPayload?.data) ? fuPayload!.data! : [];
  if (rows.length === 0) return undefined;

  const vn30Idx = vn30IndexPayload?.data;
  const rawSpot = finiteNum(vn30Idx?.indexValue);
  const vn30Spot = rawSpot !== undefined && rawSpot > 100 ? Number(rawSpot.toFixed(2)) : undefined;
  const rawSpotPct = finiteNum(vn30Idx?.changePercent);
  const prevSpot = finiteNum(vn30Idx?.prevIndexValue);
  const vn30ChangePct =
    rawSpotPct !== undefined
      ? Number(rawSpotPct.toFixed(2))
      : vn30Spot !== undefined && prevSpot !== undefined && prevSpot > 0
        ? Number((((vn30Spot - prevSpot) / prevSpot) * 100).toFixed(2))
        : undefined;

  const todayIctIso = new Date(now + 7 * 3_600_000).toISOString().slice(0, 10);
  const todayCompact = todayIctIso.replace(/-/g, '');
  const todayUtcMs = parseYyyyMmDdUtcMs(todayCompact);
  if (todayUtcMs === undefined) return undefined;

  const candidates: Array<{
    row: RawSsiFuturesRow;
    contractCode: string;
    ltdCompact: string;
    expiryUtcMs: number;
  }> = [];

  for (const row of rows) {
    const contractCode = String(row?.stockSymbol ?? '').trim().toUpperCase();
    if (!contractCode) continue;
    const underlying = String(row?.underlyingSymbol ?? '').trim().toUpperCase();
    const isVn30Future = underlying === 'VN30' || /^VN30F/i.test(contractCode);
    if (!isVn30Future) continue;

    const ltdCompact = String(row?.lastTradingDate ?? '').replace(/\D/g, '');
    const expiryUtcMs = parseYyyyMmDdUtcMs(ltdCompact);
    // Strictly skip already-expired contracts before today in Vietnam timezone (UTC+7)
    if (expiryUtcMs === undefined || ltdCompact < todayCompact) continue;

    candidates.push({ row, contractCode, ltdCompact, expiryUtcMs });
  }

  if (candidates.length === 0) return undefined;

  candidates.sort(
    (a, b) =>
      a.ltdCompact.localeCompare(b.ltdCompact) || a.contractCode.localeCompare(b.contractCode),
  );

  const contracts: VnDerivativeContract[] = candidates
    .slice(0, DERIVATIVE_ALIASES.length)
    .map((item, idx) => {
      const alias = DERIVATIVE_ALIASES[idx];
      const { row, contractCode, ltdCompact, expiryUtcMs } = item;
      const daysToExpiry = Math.max(0, Math.round((expiryUtcMs - todayUtcMs) / 86_400_000));
      const lastTradingDate = `${ltdCompact.slice(0, 4)}-${ltdCompact.slice(4, 6)}-${ltdCompact.slice(6, 8)}`;

      const matchedRaw = finiteNum(row.matchedPrice);
      const matchedPrice =
        matchedRaw !== undefined && matchedRaw > 0 ? Number(matchedRaw.toFixed(2)) : undefined;
      const refRaw = finiteNum(row.refPrice);
      const refPrice = refRaw !== undefined && refRaw > 0 ? Number(refRaw.toFixed(2)) : undefined;
      const rawPct = finiteNum(row.priceChangePercent);
      const changePct =
        matchedPrice !== undefined
          ? rawPct !== undefined
            ? Number(rawPct.toFixed(2))
            : refPrice !== undefined
              ? Number((((matchedPrice - refPrice) / refPrice) * 100).toFixed(2))
              : undefined
          : undefined;

      const basisPts =
        matchedPrice !== undefined && vn30Spot !== undefined && vn30Spot > 0
          ? Number((matchedPrice - vn30Spot).toFixed(2))
          : undefined;
      const basisPct =
        basisPts !== undefined && vn30Spot !== undefined && vn30Spot > 0
          ? Number(((basisPts / vn30Spot) * 100).toFixed(2))
          : undefined;

      const oiRaw = finiteNum(row.openInterest);
      const openInterest = oiRaw !== undefined && oiRaw >= 0 ? Math.round(oiRaw) : undefined;
      const volRaw = finiteNum(row.nmTotalTradedQty);
      const volume = volRaw !== undefined && volRaw >= 0 ? Math.round(volRaw) : undefined;

      const fBuyRaw = finiteNum(row.buyForeignQtty);
      const fSellRaw = finiteNum(row.sellForeignQtty);
      const foreignBuyContracts =
        fBuyRaw !== undefined && fBuyRaw >= 0 ? Math.round(fBuyRaw) : undefined;
      const foreignSellContracts =
        fSellRaw !== undefined && fSellRaw >= 0 ? Math.round(fSellRaw) : undefined;
      const foreignNetContracts =
        fBuyRaw !== undefined || fSellRaw !== undefined
          ? Math.round((fBuyRaw ?? 0) - (fSellRaw ?? 0))
          : undefined;

      return {
        alias,
        contractCode,
        underlyingSymbol: 'VN30',
        lastTradingDate,
        daysToExpiry,
        ...(matchedPrice !== undefined ? { matchedPrice } : {}),
        ...(refPrice !== undefined ? { refPrice } : {}),
        ...(changePct !== undefined ? { changePct } : {}),
        ...(basisPts !== undefined ? { basisPts } : {}),
        ...(basisPct !== undefined ? { basisPct } : {}),
        ...(openInterest !== undefined ? { openInterest } : {}),
        ...(volume !== undefined ? { volume } : {}),
        ...(foreignBuyContracts !== undefined ? { foreignBuyContracts } : {}),
        ...(foreignSellContracts !== undefined ? { foreignSellContracts } : {}),
        ...(foreignNetContracts !== undefined ? { foreignNetContracts } : {}),
      };
    });

  return {
    ...(vn30Spot !== undefined ? { vn30Spot } : {}),
    ...(vn30ChangePct !== undefined ? { vn30ChangePct } : {}),
    contracts,
  };
}

function buildScreenerRowFromBoard(
  row: RawSsiHoseStockRow,
  exchange: VnStockExchangeId,
  opts: {
    ratiosMap?: ReadonlyMap<string, VnQuarterlyRatioRow>;
    history?: VnHistoryStats | null;
    sessionDay: string;
    sessionFraction: number;
    allowRefFallback?: boolean;
  },
): VnScreenerStock | null {
  const symbol = String(row.stockSymbol ?? '').trim().toUpperCase();
  if (!symbol) return null;

  const matched = Number(row.matchedPrice);
  const ref = Number(row.refPrice);
  const hasMatched = Number.isFinite(matched) && matched > 0;
  const effectivePrice = hasMatched
    ? matched
    : opts.allowRefFallback && Number.isFinite(ref) && ref > 0
      ? ref
      : Number.NaN;
  if (!Number.isFinite(effectivePrice) || effectivePrice <= 0) return null;

  const rawPct = Number(row.priceChangePercent);
  const pct =
    hasMatched && Number.isFinite(rawPct)
      ? Number(rawPct.toFixed(2))
      : hasMatched && Number.isFinite(ref) && ref > 0
        ? Number((((matched - ref) / ref) * 100).toFixed(2))
        : null;

  const fBuy = Math.max(0, Number(row.buyForeignValue) || 0);
  const fSell = Math.max(0, Number(row.sellForeignValue) || 0);
  const fNet = fBuy - fSell;
  const buVol = Math.max(0, Number(row.stockBUVol) || 0);
  const sdVol = Math.max(0, Number(row.stockSDVol) || 0);
  const rowActiveTotal = buVol + sdVol;
  const rowActiveBuyPct =
    rowActiveTotal > 0 ? Math.round((buVol / rowActiveTotal) * 100) : undefined;
  const tradedVnd = Math.max(0, Number(row.nmTotalTradedValue) || 0);
  const tradedBillion = Number((tradedVnd / 1e9).toFixed(2));
  const pressure =
    hasMatched && tradedVnd > 0
      ? netPressurePct(Number(row.highest), Number(row.lowest), ref, matched)
      : undefined;
  const avgVolume = opts.history?.avgVolume60(symbol, opts.sessionDay);
  const score =
    pressure !== undefined && avgVolume && tradedVnd >= 1e9
      ? flowScore(
          pressure,
          Math.max(0, Number(row.nmTotalTradedQty) || 0) / (avgVolume * opts.sessionFraction),
        )
      : undefined;

  const sectorMeta = SYMBOL_TO_SECTOR.get(symbol);
  const ratio = opts.ratiosMap?.get(symbol);
  const roe =
    typeof ratio?.roe === 'number' && Number.isFinite(ratio.roe)
      ? Number((ratio.roe * 100).toFixed(1))
      : undefined;
  const roa =
    typeof ratio?.roa === 'number' && Number.isFinite(ratio.roa)
      ? Number((ratio.roa * 100).toFixed(1))
      : undefined;
  const ebitMargin =
    typeof ratio?.ebitMargin === 'number' && Number.isFinite(ratio.ebitMargin)
      ? Number((ratio.ebitMargin * 100).toFixed(1))
      : undefined;
  const debtToEquity =
    typeof ratio?.debtToEquity === 'number' &&
    Number.isFinite(ratio.debtToEquity) &&
    ratio.debtToEquity >= 0
      ? Number(ratio.debtToEquity.toFixed(2))
      : undefined;
  const dividendYield =
    typeof ratio?.dividendYield === 'number' &&
    Number.isFinite(ratio.dividendYield) &&
    ratio.dividendYield > 0
      ? Number((ratio.dividendYield * 100).toFixed(2))
      : undefined;
  const shares =
    typeof ratio?.shares === 'number' && Number.isFinite(ratio.shares) && ratio.shares > 0
      ? ratio.shares
      : undefined;
  const marketCapBillionVnd =
    shares !== undefined ? Number(((effectivePrice * shares) / 1e9).toFixed(1)) : undefined;

  return {
    symbol,
    name: String(row.companyNameVi ?? symbol).trim(),
    exchange,
    ...(sectorMeta ? { sector: sectorMeta.name } : {}),
    priceThousandVnd: Number((effectivePrice / 1000).toFixed(2)),
    changePercent: pct,
    tradedValueBillionVnd: tradedBillion,
    foreignNetBillionVnd: Number((fNet / 1e9).toFixed(2)),
    ...(rowActiveBuyPct !== undefined ? { activeBuyPct: rowActiveBuyPct } : {}),
    ...(pressure !== undefined ? { netPressurePct: pressure } : {}),
    ...(score !== undefined ? { flowScore: score } : {}),
    ...(roe !== undefined ? { roePct: roe } : {}),
    ...(roa !== undefined ? { roaPct: roa } : {}),
    ...(ebitMargin !== undefined ? { ebitMarginPct: ebitMargin } : {}),
    ...(debtToEquity !== undefined ? { debtToEquity } : {}),
    ...(dividendYield !== undefined ? { dividendYieldPct: dividendYield } : {}),
    ...(marketCapBillionVnd !== undefined ? { marketCapBillionVnd } : {}),
  };
}

export function normalizeSsiExtraExchange(
  exchange: 'HNX' | 'UPCOM',
  indexPayload: RawSsiExchangeIndexPayload | null | undefined,
  stocksPayload: RawSsiHoseStocksPayload | null | undefined,
  opts: {
    sessionDay: string;
    sessionFraction: number;
    ratiosMap?: ReadonlyMap<string, VnQuarterlyRatioRow>;
    history?: VnHistoryStats | null;
  },
): { summary: VnExtraExchangeSummary | null; screenerStocks: VnScreenerStock[] } {
  const idx = indexPayload?.data;
  const rawIdxVal = finiteNum(idx?.indexValue);
  const hasIndex = rawIdxVal !== undefined && rawIdxVal > 10;

  const rawRows = Array.isArray(stocksPayload?.data) ? stocksPayload!.data! : [];
  const equityRows = rawRows.filter(
    (r) => r?.stockSymbol && (!r.stockType || r.stockType.toLowerCase() === 's'),
  );

  if (!hasIndex && equityRows.length === 0) {
    return { summary: null, screenerStocks: [] };
  }

  let foreignNetBillionVnd: number | undefined;
  const candidates: VnScreenerStock[] = [];
  let hptRow: VnScreenerStock | null = null;
  const minTurnoverBillion = exchange === 'HNX' ? 2 : 1;

  if (equityRows.length > 0) {
    let totalForeignBuyVnd = 0;
    let totalForeignSellVnd = 0;

    for (const row of equityRows) {
      const symbol = String(row.stockSymbol ?? '').trim().toUpperCase();
      if (!symbol) continue;
      totalForeignBuyVnd += Math.max(0, Number(row.buyForeignValue) || 0);
      totalForeignSellVnd += Math.max(0, Number(row.sellForeignValue) || 0);

      const isHptOnUpcom = exchange === 'UPCOM' && symbol === 'HPT';
      const tradedBillion = Number((Math.max(0, Number(row.nmTotalTradedValue) || 0) / 1e9).toFixed(2));
      const matched = Number(row.matchedPrice);

      if (isHptOnUpcom) {
        hptRow = buildScreenerRowFromBoard(row, exchange, {
          ...opts,
          allowRefFallback: true,
        });
      }

      if (
        Number.isFinite(matched) &&
        matched > 0 &&
        (equityRows.length <= 25 || tradedBillion >= minTurnoverBillion)
      ) {
        const built = buildScreenerRowFromBoard(row, exchange, opts);
        if (built) candidates.push(built);
      }
    }

    foreignNetBillionVnd = Number(((totalForeignBuyVnd - totalForeignSellVnd) / 1e9).toFixed(2));
  }

  const screenerStocks = candidates
    .sort((a, b) => b.tradedValueBillionVnd - a.tradedValueBillionVnd)
    .slice(0, 15);

  if (hptRow && !screenerStocks.some((s) => s.symbol === 'HPT')) {
    screenerStocks.push(hptRow);
  }

  let indexValue: number | undefined;
  let changePct: number | undefined;
  let totalValueBillionVnd: number | undefined;
  let advances: number | undefined;
  let declines: number | undefined;
  let unchanged: number | undefined;
  let ceiling: number | undefined;
  let floor: number | undefined;

  if (hasIndex && idx) {
    indexValue = Number(rawIdxVal!.toFixed(2));
    const rawPct = finiteNum(idx.changePercent);
    const prevIdx = finiteNum(idx.prevIndexValue);
    changePct =
      rawPct !== undefined
        ? Number(rawPct.toFixed(2))
        : prevIdx !== undefined && prevIdx > 0
          ? Number((((indexValue - prevIdx) / prevIdx) * 100).toFixed(2))
          : undefined;

    const matchedVnd = Math.max(0, Number(idx.totalValue) || 0);
    const putThroughVnd = Math.max(0, Number(idx.totalValuePT) || 0);
    const totalVnd = Math.max(matchedVnd + putThroughVnd, Number(idx.allValue) || 0);
    if (totalVnd > 0) {
      totalValueBillionVnd = Number((totalVnd / 1e9).toFixed(2));
    }
    const adv = finiteNum(idx.advances);
    const dec = finiteNum(idx.declines);
    const unc = finiteNum(idx.nochanges);
    const ceil = finiteNum(idx.ceiling);
    const flr = finiteNum(idx.floor);
    if (adv !== undefined) advances = Math.max(0, Math.round(adv));
    if (dec !== undefined) declines = Math.max(0, Math.round(dec));
    if (unc !== undefined) unchanged = Math.max(0, Math.round(unc));
    if (ceil !== undefined) ceiling = Math.max(0, Math.round(ceil));
    if (flr !== undefined) floor = Math.max(0, Math.round(flr));
  }

  const summary: VnExtraExchangeSummary = {
    exchange,
    ...(indexValue !== undefined ? { indexValue } : {}),
    ...(changePct !== undefined ? { changePct } : {}),
    ...(totalValueBillionVnd !== undefined ? { totalValueBillionVnd } : {}),
    ...(advances !== undefined ? { advances } : {}),
    ...(declines !== undefined ? { declines } : {}),
    ...(unchanged !== undefined ? { unchanged } : {}),
    ...(ceiling !== undefined ? { ceiling } : {}),
    ...(floor !== undefined ? { floor } : {}),
    ...(foreignNetBillionVnd !== undefined ? { foreignNetBillionVnd } : {}),
  };

  return { summary, screenerStocks };
}

export function normalizeSsiHoseMicrostructure(
  indexPayload: RawSsiExchangeIndexPayload,
  stocksPayload: RawSsiHoseStocksPayload | null | undefined,
  now = Date.now(),
  ratiosMap?: ReadonlyMap<string, VnQuarterlyRatioRow>,
  history?: VnHistoryStats | null,
  aux?: SsiAuxiliaryMicrostructurePayloads,
): HoseMicrostructureSnapshot | null {
  const idx = indexPayload?.data;
  const indexValue = Number(idx?.indexValue);
  if (!idx || !Number.isFinite(indexValue) || indexValue <= 100) {
    return null;
  }

  const rawChangePct = Number(idx.changePercent);
  const prevIdx = Number(idx.prevIndexValue);
  const changePercent = Number.isFinite(rawChangePct)
    ? Number(rawChangePct.toFixed(2))
    : Number.isFinite(prevIdx) && prevIdx > 0
      ? Number((((indexValue - prevIdx) / prevIdx) * 100).toFixed(2))
      : null;

  const advances = Math.max(0, Math.round(Number(idx.advances) || 0));
  const declines = Math.max(0, Math.round(Number(idx.declines) || 0));
  const unchanged = Math.max(0, Math.round(Number(idx.nochanges) || 0));
  const ceiling = Math.max(0, Math.round(Number(idx.ceiling) || 0));
  const floor = Math.max(0, Math.round(Number(idx.floor) || 0));

  const matchedVnd = Math.max(0, Number(idx.totalValue) || 0);
  const putThroughVnd = Math.max(0, Number(idx.totalValuePT) || 0);
  const totalVnd = Math.max(matchedVnd + putThroughVnd, Number(idx.allValue) || 0);

  const matchedValueBillionVnd = Number((matchedVnd / 1e9).toFixed(2));
  const putThroughValueBillionVnd = Number((putThroughVnd / 1e9).toFixed(2));
  const totalValueBillionVnd = Number((totalVnd / 1e9).toFixed(2));

  const rawRows = Array.isArray(stocksPayload?.data) ? stocksPayload!.data! : [];
  // Strictly common equities ('s') so ETFs/warrants do not distort equity foreign flow
  const equityRows = rawRows.filter(
    (r) => r?.stockSymbol && (!r.stockType || r.stockType.toLowerCase() === 's'),
  );

  const quotedAt = Number(idx.time) > 1_500_000_000_000 && Number(idx.time) <= now ? Number(idx.time) : now;
  const sessionDay = new Date(quotedAt + 7 * 3_600_000).toISOString().slice(0, 10);
  const sessionFraction = hoseSessionFraction(quotedAt);

  let totalForeignBuyVnd = 0;
  let totalForeignSellVnd = 0;
  let totalActiveBuyVol = 0;
  let totalActiveSellVol = 0;
  const stockForeignLeaders: HoseForeignFlowLeader[] = [];
  const hoseScreenerCandidates: VnScreenerStock[] = [];

  const sectorAcc = new Map<
    string,
    {
      name: string;
      tradedVnd: number;
      foreignNetVnd: number;
      weightedPctSum: number;
      weightDenomVnd: number;
      equalPctSum: number;
      pressureSum: number;
      pressureVnd: number;
      advances: number;
      declines: number;
      stockCount: number;
    }
  >();

  for (const row of equityRows) {
    const symbol = String(row.stockSymbol ?? '').trim().toUpperCase();
    if (!symbol) continue;

    const fBuy = Math.max(0, Number(row.buyForeignValue) || 0);
    const fSell = Math.max(0, Number(row.sellForeignValue) || 0);
    const fNet = fBuy - fSell;
    totalForeignBuyVnd += fBuy;
    totalForeignSellVnd += fSell;

    const matched = Number(row.matchedPrice);
    const ref = Number(row.refPrice);
    const rawPct = Number(row.priceChangePercent);
    const pct =
      Number.isFinite(rawPct) && matched > 0
        ? Number(rawPct.toFixed(2))
        : Number.isFinite(matched) && matched > 0 && Number.isFinite(ref) && ref > 0
          ? Number((((matched - ref) / ref) * 100).toFixed(2))
          : null;

    const sectorMeta = SYMBOL_TO_SECTOR.get(symbol);
    const buVol = Math.max(0, Number(row.stockBUVol) || 0);
    const sdVol = Math.max(0, Number(row.stockSDVol) || 0);
    totalActiveBuyVol += buVol;
    totalActiveSellVol += sdVol;
    const tradedVnd = Math.max(0, Number(row.nmTotalTradedValue) || 0);
    const tradedBillion = Number((tradedVnd / 1e9).toFixed(2));
    const pressure =
      tradedVnd > 0 ? netPressurePct(Number(row.highest), Number(row.lowest), ref, matched) : undefined;

    if (
      Number.isFinite(matched) &&
      matched > 0 &&
      (equityRows.length <= 25 || tradedBillion >= 8)
    ) {
      const screenerRow = buildScreenerRowFromBoard(row, 'HOSE', {
        ratiosMap,
        history,
        sessionDay,
        sessionFraction,
      });
      if (screenerRow) hoseScreenerCandidates.push(screenerRow);
    }

    if (Math.abs(fNet) >= 1_000_000_000) {
      stockForeignLeaders.push({
        symbol,
        name: String(row.companyNameVi ?? symbol).trim(),
        ...(sectorMeta ? { sector: sectorMeta.name } : {}),
        netValueBillionVnd: Number((fNet / 1e9).toFixed(2)),
        changePercent: pct,
      });
    }

    if (sectorMeta) {
      let acc = sectorAcc.get(sectorMeta.id);
      if (!acc) {
        acc = {
          name: sectorMeta.name,
          tradedVnd: 0,
          foreignNetVnd: 0,
          weightedPctSum: 0,
          weightDenomVnd: 0,
          equalPctSum: 0,
          pressureSum: 0,
          pressureVnd: 0,
          advances: 0,
          declines: 0,
          stockCount: 0,
        };
        sectorAcc.set(sectorMeta.id, acc);
      }
      const traded = Math.max(0, Number(row.nmTotalTradedValue) || 0);
      acc.tradedVnd += traded;
      acc.foreignNetVnd += fNet;
      if (pressure !== undefined) {
        acc.pressureSum += pressure * traded;
        acc.pressureVnd += traded;
      }
      if (pct !== null) {
        acc.stockCount += 1;
        acc.equalPctSum += pct;
        if (traded > 0) {
          acc.weightedPctSum += pct * traded;
          acc.weightDenomVnd += traded;
        }
        if (pct > 0.01) acc.advances += 1;
        else if (pct < -0.01) acc.declines += 1;
      }
    }
  }

  const foreignBuyBillionVnd = Number((totalForeignBuyVnd / 1e9).toFixed(2));
  const foreignSellBillionVnd = Number((totalForeignSellVnd / 1e9).toFixed(2));
  const foreignNetBillionVnd = Number(((totalForeignBuyVnd - totalForeignSellVnd) / 1e9).toFixed(2));
  const foreignParticipationPct =
    totalVnd > 0
      ? Number(((((totalForeignBuyVnd + totalForeignSellVnd) / 2) / totalVnd) * 100).toFixed(1))
      : undefined;

  const topForeignNetBuy = stockForeignLeaders
    .filter((s) => s.netValueBillionVnd > 0)
    .sort((a, b) => b.netValueBillionVnd - a.netValueBillionVnd)
    .slice(0, 5);

  const topForeignNetSell = stockForeignLeaders
    .filter((s) => s.netValueBillionVnd < 0)
    .sort((a, b) => a.netValueBillionVnd - b.netValueBillionVnd)
    .slice(0, 5);

  const sectorFlows: HoseSectorFlowItem[] = [];
  for (const [id, acc] of sectorAcc.entries()) {
    if (acc.stockCount === 0 && acc.tradedVnd <= 0) continue;
    const avgPct =
      acc.weightDenomVnd > 0
        ? acc.weightedPctSum / acc.weightDenomVnd
        : acc.stockCount > 0
          ? acc.equalPctSum / acc.stockCount
          : 0;
    sectorFlows.push({
      id,
      name: acc.name,
      tradedValueBillionVnd: Number((acc.tradedVnd / 1e9).toFixed(1)),
      foreignNetBillionVnd: Number((acc.foreignNetVnd / 1e9).toFixed(1)),
      changePercentWeighted: Number(avgPct.toFixed(2)),
      advances: acc.advances,
      declines: acc.declines,
      stockCount: acc.stockCount,
      ...(acc.pressureVnd > 0 ? { netPressurePct: Number((acc.pressureSum / acc.pressureVnd).toFixed(2)) } : {}),
    });
  }
  sectorFlows.sort((a, b) => b.tradedValueBillionVnd - a.tradedValueBillionVnd);

  const activeTotalVol = totalActiveBuyVol + totalActiveSellVol;
  const activeBuyPct =
    activeTotalVol > 0 ? Number(((totalActiveBuyVol / activeTotalVol) * 100).toFixed(1)) : undefined;

  const hoseScreenerStocks = hoseScreenerCandidates
    .sort((a, b) => b.tradedValueBillionVnd - a.tradedValueBillionVnd)
    .slice(0, 75);

  const derivatives = aux?.fuPayload
    ? normalizeSsiVn30Derivatives(aux.fuPayload, aux.vn30IndexPayload, now)
    : undefined;

  const extraOpts = { sessionDay, sessionFraction, ratiosMap, history };
  const hnx = normalizeSsiExtraExchange(
    'HNX',
    aux?.hnxIndexPayload,
    aux?.hnxStocksPayload,
    extraOpts,
  );
  const upcom = normalizeSsiExtraExchange(
    'UPCOM',
    aux?.upcomIndexPayload,
    aux?.upcomStocksPayload,
    extraOpts,
  );

  const extraExchanges: VnExtraExchangeSummary[] = [hnx.summary, upcom.summary].filter(
    (item): item is VnExtraExchangeSummary => item !== null,
  );

  const seenSymbols = new Set<string>();
  const screenerStocks: VnScreenerStock[] = [];
  for (const row of [...hoseScreenerStocks, ...hnx.screenerStocks, ...upcom.screenerStocks]) {
    if (!seenSymbols.has(row.symbol)) {
      seenSymbols.add(row.symbol);
      screenerStocks.push(row);
    }
  }

  const rawTime = Number(idx.time);
  const observedAt =
    Number.isFinite(rawTime) && rawTime > 1_500_000_000_000 && rawTime <= now + 60_000
      ? rawTime
      : undefined;

  return {
    indexValue: Number(indexValue.toFixed(2)),
    changePercent,
    advances,
    declines,
    unchanged,
    ceiling,
    floor,
    matchedValueBillionVnd,
    putThroughValueBillionVnd,
    totalValueBillionVnd,
    foreignBuyBillionVnd,
    foreignSellBillionVnd,
    foreignNetBillionVnd,
    ...(foreignParticipationPct !== undefined ? { foreignParticipationPct } : {}),
    ...(activeBuyPct !== undefined ? { activeBuyPct } : {}),
    topForeignNetBuy,
    topForeignNetSell,
    sectorFlows,
    ...(screenerStocks.length > 0 ? { screenerStocks } : {}),
    ...(derivatives ? { derivatives } : {}),
    ...(extraExchanges.length > 0 ? { extraExchanges } : {}),
    ...(history ? { breadth: history.breadth } : {}),
    ...(observedAt !== undefined ? { observedAt } : {}),
    updatedAt: now,
    source: 'HOSE · SSI iBoard',
  };
}

export async function fetchHoseMicrostructure(
  now = Date.now(),
): Promise<HoseMicrostructureSnapshot | null> {
  const primaryOpts = {
    timeoutMs: 7_500,
    retries: 1,
    userAgent: DEFAULT_BROWSER_UA,
    headers: { Accept: 'application/json' },
  };
  const auxOpts = {
    timeoutMs: 6_500,
    retries: 0,
    userAgent: DEFAULT_BROWSER_UA,
    headers: { Accept: 'application/json' },
  };

  const [
    indexRes,
    stocksRes,
    ratiosMap,
    fuRes,
    vn30Res,
    hnxIndexRes,
    hnxStocksRes,
    upcomIndexRes,
    upcomStocksRes,
  ] = await Promise.all([
    fetchJsonWithTimeout<RawSsiExchangeIndexPayload>(SSI_VNINDEX_SUMMARY_URL, primaryOpts).catch(() => null),
    fetchJsonWithTimeout<RawSsiHoseStocksPayload>(SSI_HOSE_STOCKS_URL, primaryOpts).catch(() => null),
    getVnQuarterlyRatiosMap(now),
    fetchJsonWithTimeout<RawSsiFuturesPayload>(SSI_FUTURES_URL, auxOpts).catch(() => null),
    fetchJsonWithTimeout<RawSsiExchangeIndexPayload>(SSI_VN30_SUMMARY_URL, auxOpts).catch(() => null),
    fetchJsonWithTimeout<RawSsiExchangeIndexPayload>(SSI_HNX_SUMMARY_URL, auxOpts).catch(() => null),
    fetchJsonWithTimeout<RawSsiHoseStocksPayload>(SSI_HNX_STOCKS_URL, auxOpts).catch(() => null),
    fetchJsonWithTimeout<RawSsiExchangeIndexPayload>(SSI_UPCOM_SUMMARY_URL, auxOpts).catch(() => null),
    fetchJsonWithTimeout<RawSsiHoseStocksPayload>(SSI_UPCOM_STOCKS_URL, auxOpts).catch(() => null),
  ]);

  // Without the HOSE stock list the foreign-flow and sector figures would read as a real 0: keep the previous snapshot.
  if (!indexRes || !Array.isArray(stocksRes?.data) || stocksRes.data.length === 0) return null;
  return normalizeSsiHoseMicrostructure(indexRes, stocksRes, now, ratiosMap, getVnHistoryStats(now), {
    fuPayload: fuRes,
    vn30IndexPayload: vn30Res,
    hnxIndexPayload: hnxIndexRes,
    hnxStocksPayload: hnxStocksRes,
    upcomIndexPayload: upcomIndexRes,
    upcomStocksPayload: upcomStocksRes,
  });
}

export const fetchVnMicrostructure = fetchHoseMicrostructure;
