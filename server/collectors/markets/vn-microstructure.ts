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
} from '@shared/types';
import { DEFAULT_BROWSER_UA, fetchJsonWithTimeout } from '../../lib/http';

export const SSI_VNINDEX_SUMMARY_URL =
  'https://iboard-query.ssi.com.vn/exchange-index/VNINDEX?hasHistory=false';
export const SSI_HOSE_STOCKS_URL = 'https://iboard-query.ssi.com.vn/stock/exchange/hose';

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
      'SHB', 'VIB', 'SSB', 'TPB', 'MSB', 'OCB', 'EIB', 'NAB',
    ]),
  },
  {
    id: 'securities',
    name: 'Chứng khoán',
    symbols: new Set([
      'SSI', 'VND', 'VCI', 'HCM', 'VIX', 'FTS', 'BSI', 'CTS', 'AGR', 'ORS', 'VDS', 'TCX',
    ]),
  },
  {
    id: 'real_estate',
    name: 'Bất động sản & KCN',
    symbols: new Set([
      'VHM', 'VIC', 'VRE', 'NVL', 'KDH', 'NLG', 'DIG', 'DXG', 'PDR', 'HDC',
      'BCM', 'KBC', 'SZC', 'VGC', 'ITA', 'PHR', 'GVR', 'HDG', 'TCH',
    ]),
  },
  {
    id: 'steel_materials',
    name: 'Thép · VLXD & Đầu tư công',
    symbols: new Set([
      'HPG', 'HSG', 'NKG', 'TLH', 'SMC', 'BMP', 'HT1', 'PC1', 'VCG', 'HHV', 'CTD', 'FCN', 'LCG', 'CII',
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
      'MWG', 'PNJ', 'FRT', 'MSN', 'VNM', 'SAB', 'MCH', 'DBC', 'VHC', 'ANV', 'PAN', 'BAF', 'KDC', 'VPL',
    ]),
  },
  {
    id: 'energy_utilities',
    name: 'Dầu khí · Điện & Năng lượng',
    symbols: new Set([
      'GAS', 'PLX', 'PVD', 'PVT', 'BSR', 'POW', 'REE', 'NT2', 'GEG', 'PGV', 'BWE',
    ]),
  },
  {
    id: 'chem_logistics',
    name: 'Hóa chất · Phân bón & Cảng biển',
    symbols: new Set([
      'DGC', 'DPM', 'DCM', 'BFC', 'CSV', 'GMD', 'HAH', 'VSC', 'PVT', 'VOS', 'VJC', 'HVN',
    ]),
  },
];

const SYMBOL_TO_SECTOR = new Map<string, { id: string; name: string }>();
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

  let totalForeignBuyVnd = 0;
  let totalForeignSellVnd = 0;
  const stockForeignLeaders: HoseForeignFlowLeader[] = [];

  const sectorAcc = new Map<
    string,
    {
      name: string;
      tradedVnd: number;
      foreignNetVnd: number;
      weightedPctSum: number;
      weightDenomVnd: number;
      equalPctSum: number;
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
          advances: 0,
          declines: 0,
          stockCount: 0,
        };
        sectorAcc.set(sectorMeta.id, acc);
      }
      const traded = Math.max(0, Number(row.nmTotalTradedValue) || 0);
      acc.tradedVnd += traded;
      acc.foreignNetVnd += fNet;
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
    });
  }
  sectorFlows.sort((a, b) => b.tradedValueBillionVnd - a.tradedValueBillionVnd);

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
    topForeignNetBuy,
    topForeignNetSell,
    sectorFlows,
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
  const [indexRes, stocksRes] = await Promise.allSettled([
    fetchJsonWithTimeout<RawSsiExchangeIndexPayload>(SSI_VNINDEX_SUMMARY_URL, opts),
    fetchJsonWithTimeout<RawSsiHoseStocksPayload>(SSI_HOSE_STOCKS_URL, opts),
  ]);

  if (indexRes.status !== 'fulfilled') return null;
  return normalizeSsiHoseMicrostructure(
    indexRes.value,
    stocksRes.status === 'fulfilled' ? stocksRes.value : null,
    now,
  );
}
