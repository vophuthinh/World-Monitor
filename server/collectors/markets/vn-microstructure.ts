/**
 * Vietnam HOSE Market Microstructure, Foreign Investor Flow & Sector Rotation Collector.
 *
 * Adapted in pure TypeScript from `thinh-vu/vnstock` (BSD-3-Clause) market-breadth &
 * foreign-flow methodology against keyless public SSI iBoard exchange feeds:
 * - `exchange-index/VNINDEX`: Full-exchange A/D/Ceiling/Floor breadth & Matched vs Put-Through liquidity
 * - `stock/exchange/hose`: All ~412 common equities on HOSE for exact Foreign Buy/Sell/Net VND
 *   aggregates, Top 5 Foreign Net Buy/Sell leaders, and 8-sector institutional rotation flows.
 */

import type {
  HoseForeignFlowLeader,
  HoseMicrostructureSnapshot,
  HoseSectorFlowItem,
  VnScreenerStock,
} from '@shared/types';
import { flowScore, hoseSessionFraction, netPressurePct } from '@shared/vn-stock-quant';
import { getVnHistoryStats, type VnHistoryStats } from './vn-history';
import { DEFAULT_BROWSER_UA, fetchJsonWithTimeout } from '../../lib/http';

export const SSI_VNINDEX_SUMMARY_URL =
  'https://iboard-query.ssi.com.vn/exchange-index/VNINDEX?hasHistory=false';
export const SSI_HOSE_STOCKS_URL = 'https://iboard-query.ssi.com.vn/stock/exchange/hose';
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
 * Representative liquid HOSE equities across 8 core Vietnamese institutional sectors
 * (aligned with ICB Vietnam Level-2 groupings used in vnstock / SSI / FiinPro).
 */
const VN_SECTOR_BUCKETS: readonly SectorBucketDef[] = [
  {
    id: 'banks',
    name: 'Ngân hàng',
    symbols: new Set([
      'VCB', 'BID', 'CTG', 'TCB', 'MBB', 'VPB', 'ACB', 'STB', 'HDB', 'LPB',
      'SHB', 'VIB', 'SSB', 'TPB', 'MSB', 'OCB', 'EIB', 'NAB', 'VAB', 'BVB',
    ]),
  },
  {
    id: 'securities',
    name: 'Chứng khoán',
    symbols: new Set([
      'SSI', 'VND', 'VCI', 'HCM', 'VIX', 'FTS', 'BSI', 'CTS', 'AGR', 'ORS', 'VDS', 'TCX', 'EVF', 'APG',
    ]),
  },
  {
    id: 'real_estate',
    name: 'Bất động sản & KCN',
    symbols: new Set([
      'VHM', 'VIC', 'VRE', 'NVL', 'KDH', 'NLG', 'DIG', 'DXG', 'PDR', 'HDC',
      'BCM', 'KBC', 'SZC', 'VGC', 'ITA', 'PHR', 'GVR', 'HDG', 'TCH', 'SIP',
      'NTL', 'AGG', 'SCR', 'DXS', 'IJC', 'DPG',
    ]),
  },
  {
    id: 'steel_materials',
    name: 'Thép · VLXD & Đầu tư công',
    symbols: new Set([
      'HPG', 'HSG', 'NKG', 'TLH', 'SMC', 'BMP', 'HT1', 'PC1', 'VCG', 'HHV',
      'CTD', 'FCN', 'LCG', 'CII', 'KSB', 'PTB',
    ]),
  },
  {
    id: 'tech_telecom',
    name: 'Công nghệ · Viễn thông',
    symbols: new Set(['FPT', 'CMG', 'CTR', 'ELC', 'DGW', 'ITD', 'SGT', 'YEG']),
  },
  {
    id: 'retail_consumer',
    name: 'Bán lẻ · Tiêu dùng & Thực phẩm',
    symbols: new Set([
      'MWG', 'PNJ', 'FRT', 'MSN', 'VNM', 'SAB', 'MCH', 'DBC', 'HAG', 'VHC',
      'ANV', 'PAN', 'BAF', 'KDC', 'VPL', 'TNG', 'MSH', 'GIL',
    ]),
  },
  {
    id: 'energy_utilities',
    name: 'Dầu khí · Điện & Năng lượng',
    symbols: new Set([
      'GAS', 'PLX', 'PVD', 'PVS', 'PVT', 'BSR', 'POW', 'REE', 'NT2', 'GEG',
      'GEE', 'GEX', 'PGV', 'BWE',
    ]),
  },
  {
    id: 'chem_logistics',
    name: 'Hóa chất · Phân bón & Cảng biển',
    symbols: new Set([
      'DGC', 'DPM', 'DCM', 'BFC', 'CSV', 'AAA', 'DRC', 'CSM',
      'GMD', 'HAH', 'VSC', 'VOS', 'VTP', 'SCS', 'VJC', 'HVN',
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
    indexValue?: number;
    prevIndexValue?: number;
    changePercent?: number;
    time?: number;
    advances?: number;
    declines?: number;
    nochanges?: number;
    ceiling?: number;
    floor?: number;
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

export function normalizeSsiHoseMicrostructure(
  indexPayload: RawSsiExchangeIndexPayload,
  stocksPayload: RawSsiHoseStocksPayload | null | undefined,
  now = Date.now(),
  ratiosMap?: ReadonlyMap<string, VnQuarterlyRatioRow>,
  history?: VnHistoryStats | null,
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
  const screenerCandidates: VnScreenerStock[] = [];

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
    const rowActiveTotal = buVol + sdVol;
    const rowActiveBuyPct =
      rowActiveTotal > 0 ? Math.round((buVol / rowActiveTotal) * 100) : undefined;
    const tradedVnd = Math.max(0, Number(row.nmTotalTradedValue) || 0);
    const tradedBillion = Number((tradedVnd / 1e9).toFixed(2));
    const pressure =
      tradedVnd > 0 ? netPressurePct(Number(row.highest), Number(row.lowest), ref, matched) : undefined;
    const avgVolume = history?.avgVolume60(symbol, sessionDay);
    const score =
      pressure !== undefined && avgVolume && tradedVnd >= 1e9
        ? flowScore(pressure, Math.max(0, Number(row.nmTotalTradedQty) || 0) / (avgVolume * sessionFraction))
        : undefined;

    if (
      Number.isFinite(matched) &&
      matched > 0 &&
      (equityRows.length <= 25 || tradedBillion >= 8)
    ) {
      const ratio = ratiosMap?.get(symbol);
      const roe = typeof ratio?.roe === 'number' && Number.isFinite(ratio.roe) ? Number((ratio.roe * 100).toFixed(1)) : undefined;
      const roa = typeof ratio?.roa === 'number' && Number.isFinite(ratio.roa) ? Number((ratio.roa * 100).toFixed(1)) : undefined;
      const ebitMargin = typeof ratio?.ebitMargin === 'number' && Number.isFinite(ratio.ebitMargin) ? Number((ratio.ebitMargin * 100).toFixed(1)) : undefined;
      const debtToEquity = typeof ratio?.debtToEquity === 'number' && Number.isFinite(ratio.debtToEquity) && ratio.debtToEquity >= 0 ? Number(ratio.debtToEquity.toFixed(2)) : undefined;
      const dividendYield = typeof ratio?.dividendYield === 'number' && Number.isFinite(ratio.dividendYield) && ratio.dividendYield > 0 ? Number((ratio.dividendYield * 100).toFixed(2)) : undefined;
      const shares = typeof ratio?.shares === 'number' && Number.isFinite(ratio.shares) && ratio.shares > 0 ? ratio.shares : undefined;
      const marketCapBillionVnd = shares !== undefined ? Number(((matched * shares) / 1e9).toFixed(1)) : undefined;

      screenerCandidates.push({
        symbol,
        name: String(row.companyNameVi ?? symbol).trim(),
        ...(sectorMeta ? { sector: sectorMeta.name } : {}),
        priceThousandVnd: Number((matched / 1000).toFixed(2)),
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
      });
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
  const screenerStocks = screenerCandidates
    .sort((a, b) => b.tradedValueBillionVnd - a.tradedValueBillionVnd)
    .slice(0, 75);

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
    ...(history ? { breadth: history.breadth } : {}),
    ...(observedAt !== undefined ? { observedAt } : {}),
    updatedAt: now,
    source: 'HOSE · SSI iBoard',
  };
}

export async function fetchHoseMicrostructure(
  now = Date.now(),
): Promise<HoseMicrostructureSnapshot | null> {
  const opts = {
    timeoutMs: 7_500,
    retries: 1,
    userAgent: DEFAULT_BROWSER_UA,
    headers: { Accept: 'application/json' },
  };
  const [indexRes, stocksRes, ratiosMap] = await Promise.all([
    fetchJsonWithTimeout<RawSsiExchangeIndexPayload>(SSI_VNINDEX_SUMMARY_URL, opts).catch(() => null),
    fetchJsonWithTimeout<RawSsiHoseStocksPayload>(SSI_HOSE_STOCKS_URL, opts).catch(() => null),
    getVnQuarterlyRatiosMap(now),
  ]);

  // Without the stock list the foreign-flow and sector figures would read as a real 0: keep the previous snapshot.
  if (!indexRes || !Array.isArray(stocksRes?.data) || stocksRes.data.length === 0) return null;
  return normalizeSsiHoseMicrostructure(indexRes, stocksRes, now, ratiosMap, getVnHistoryStats(now));
}
