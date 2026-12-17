// @vitest-environment jsdom
import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import MarketsMacroTab from '../client/src/components/right-panel/MarketsMacroTab';
import { createApp } from '../server/app';
import { CollectorScheduler } from '../server/cache/scheduler';
import { SnapshotStore } from '../server/cache/snapshot-store';
import {
  fetchHoseMicrostructure,
  normalizeSsiHoseMicrostructure,
  normalizeSsiVn30Derivatives,
} from '../server/collectors/markets/vn-microstructure';
import {
  clearVnStockChartCacheForTest,
  fetchVnStockChartSeries,
  isValidVnStockSymbol,
  isVnDerivativeChartSymbol,
  reconcileVnStockFundamentals,
} from '../server/collectors/markets/vn-stock-chart';
import type { MarketOhlcBar, MarketSnapshot } from '../shared/types';

let container: HTMLDivElement;
let root: Root;

beforeEach(() => {
  Object.assign(globalThis, { IS_REACT_ACT_ENVIRONMENT: true });
  container = document.createElement('div');
  document.body.appendChild(container);
  root = createRoot(container);
  clearVnStockChartCacheForTest?.();
});

afterEach(async () => {
  await act(async () => root.unmount());
  container.remove();
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

function buildSampleBars(basePrice: number, count = 40): MarketOhlcBar[] {
  const startMs = Date.UTC(2026, 9, 1);
  return Array.from({ length: count }, (_, idx) => {
    const close = Number((basePrice + idx * 0.5).toFixed(2));
    return {
      time: new Date(startMs + idx * 86_400_000).toISOString().slice(0, 10),
      open: Number((close - 0.3).toFixed(2)),
      high: Number((close + 0.6).toFixed(2)),
      low: Number((close - 0.5).toFixed(2)),
      close,
      volume: 120_000 + idx * 1_500,
    };
  });
}

describe('Slice 2 (P0-2): KRX VN30 Derivatives, Derivative OHLCV Charts & HNX/UPCoM Microstructure', () => {
  it('normalizes KRX VN30 futures (41I1... & legacy VN30F...), sorts by expiry in ICT, computes basis/OI/foreign net, and omits pre-open basis', () => {
    // 2026-12-17 09:30 ICT = 2026-12-17T02:30:00Z
    const now = Date.parse('2026-12-17T02:30:00Z');
    const derivatives = normalizeSsiVn30Derivatives(
      {
        code: 'SUCCESS',
        data: [
          // Already expired strictly before 2026-12-17 ICT -> must be skipped
          {
            stockSymbol: '41I1GB000',
            underlyingSymbol: 'VN30',
            matchedPrice: 1710,
            refPrice: 1705,
            openInterest: 100,
            lastTradingDate: '20261119',
          },
          // Non-VN30 bond future -> must be ignored
          {
            stockSymbol: '42I1GC000',
            underlyingSymbol: 'GB05',
            matchedPrice: 105.2,
            refPrice: 105.0,
            openInterest: 500,
            lastTradingDate: '20261217',
          },
          // Out-of-order 2M contract (pre-open matchedPrice: 0 -> basis must be omitted, never 0!)
          {
            stockSymbol: '41I1H1000',
            underlyingSymbol: 'VN30',
            matchedPrice: 0,
            refPrice: 1756.5,
            openInterest: 4820,
            nmTotalTradedQty: 0,
            buyForeignQtty: null,
            sellForeignQtty: null,
            lastTradingDate: '20270121',
          },
          // Front-month 1M contract expiring today (2026-12-17 -> daysToExpiry = 0)
          {
            stockSymbol: '41I1GC000',
            underlyingSymbol: 'VN30',
            matchedPrice: 1747.9,
            refPrice: 1754,
            openInterest: 22154,
            nmTotalTradedQty: 143952,
            buyForeignQtty: 10530,
            sellForeignQtty: 8141,
            lastTradingDate: '20261217',
          },
          // 1Q and 2Q contracts
          {
            stockSymbol: '41I1H3000',
            underlyingSymbol: 'VN30',
            matchedPrice: 1729.62,
            refPrice: 1738,
            openInterest: 615,
            nmTotalTradedQty: 310,
            buyForeignQtty: 25,
            sellForeignQtty: 40,
            lastTradingDate: '20270318',
          },
          {
            stockSymbol: 'VN30F2706',
            matchedPrice: 1740.0,
            refPrice: 1742,
            openInterest: 210,
            nmTotalTradedQty: 88,
            buyForeignQtty: 10,
            sellForeignQtty: 0,
            lastTradingDate: '20270617',
          },
        ],
      },
      {
        code: 'SUCCESS',
        data: {
          indexId: 'VN30',
          indexValue: 1734.82,
          prevIndexValue: 1757.91,
          changePercent: -1.31,
        },
      },
      now,
    );

    expect(derivatives).toBeDefined();
    expect(derivatives?.vn30Spot).toBe(1734.82);
    expect(derivatives?.vn30ChangePct).toBe(-1.31);
    expect(derivatives?.contracts.map((c) => [c.alias, c.contractCode])).toEqual([
      ['VN30F1M', '41I1GC000'],
      ['VN30F2M', '41I1H1000'],
      ['VN30F1Q', '41I1H3000'],
      ['VN30F2Q', 'VN30F2706'],
    ]);

    const f1m = derivatives!.contracts[0];
    expect(f1m).toMatchObject({
      alias: 'VN30F1M',
      contractCode: '41I1GC000',
      matchedPrice: 1747.9,
      refPrice: 1754,
      basisPts: 13.08,
      basisPct: 0.75,
      openInterest: 22154,
      volume: 143952,
      foreignNetContracts: 2389,
      daysToExpiry: 0,
    });

    // Pre-open contract must omit matchedPrice, basisPts, basisPct, and unknown foreignNetContracts
    const f2m = derivatives!.contracts[1];
    expect(f2m.alias).toBe('VN30F2M');
    expect(f2m.matchedPrice).toBeUndefined();
    expect(f2m.basisPts).toBeUndefined();
    expect(f2m.basisPct).toBeUndefined();
    expect(f2m.foreignNetContracts).toBeUndefined();
    expect(f2m.daysToExpiry).toBe(35);

    // Negative discount basis check on 1Q (1729.62 - 1734.82 = -5.20, -0.30%)
    const f1q = derivatives!.contracts[2];
    expect(f1q.basisPts).toBe(-5.2);
    expect(f1q.basisPct).toBe(-0.3);
    expect(f1q.foreignNetContracts).toBe(-15);
  });

  it('expands HNX/UPCoM breadth & foreign net flow, always retains HPT on UPCoM, and isolates partial /fu /hnx /upcom failures', async () => {
    const now = Date.parse('2026-12-17T03:00:00Z');
    const upcomLiquidRows = Array.from({ length: 28 }, (_, idx) => ({
      stockSymbol: `UP${String(idx + 1).padStart(2, '0')}`,
      stockType: 's',
      companyNameVi: `UPCoM Corp ${idx + 1}`,
      matchedPrice: 25_000,
      refPrice: 24_500,
      priceChangePercent: 2.04,
      nmTotalTradedValue: (30 - idx) * 2_000_000_000, // 60B down to 6B VND
      buyForeignValue: 100_000_000,
      sellForeignValue: 50_000_000,
    }));

    const snap = normalizeSsiHoseMicrostructure(
      {
        code: 'SUCCESS',
        data: {
          indexValue: 1665.2,
          changePercent: 0.45,
          time: now - 15_000,
          advances: 195,
          declines: 130,
          nochanges: 55,
          ceiling: 9,
          floor: 4,
          allValue: 17_200_000_000_000,
          totalValue: 15_100_000_000_000,
          totalValuePT: 2_100_000_000_000,
        },
      },
      {
        code: 'SUCCESS',
        data: [
          {
            stockSymbol: 'FPT',
            stockType: 's',
            companyNameVi: 'CTCP FPT',
            matchedPrice: 138_000,
            priceChangePercent: 1.5,
            nmTotalTradedValue: 420_000_000_000,
            buyForeignValue: 150_000_000_000,
            sellForeignValue: 50_000_000_000,
          },
        ],
      },
      now,
      undefined,
      null,
      {
        hnxIndexPayload: {
          data: {
            indexValue: 235.79,
            prevIndexValue: 230.83,
            changePercent: 2.15,
            allValue: 581_775_871_700,
            advances: 58,
            declines: 73,
          },
        },
        hnxStocksPayload: {
          data: [
            {
              stockSymbol: 'PVS',
              stockType: 's',
              companyNameVi: 'PTSC',
              matchedPrice: 38_400,
              priceChangePercent: 3.2,
              nmTotalTradedValue: 145_000_000_000,
              buyForeignValue: 32_000_000_000,
              sellForeignValue: 12_000_000_000,
            },
          ],
        },
        upcomIndexPayload: {
          data: {
            indexValue: 120.51,
            prevIndexValue: 120.3,
            changePercent: 0.17,
            allValue: 329_322_269_800,
            advances: 98,
            declines: 83,
          },
        },
        upcomStocksPayload: {
          data: [
            ...upcomLiquidRows,
            // HPT with modest turnover (0.35B VND) after 28 larger UPCoM rows -> MUST always be retained!
            {
              stockSymbol: 'HPT',
              stockType: 's',
              companyNameVi: 'CTCP Dịch vụ Công nghệ Tin học HPT',
              matchedPrice: 21_800,
              refPrice: 21_500,
              priceChangePercent: 1.4,
              nmTotalTradedValue: 350_000_000,
              buyForeignValue: 20_000_000,
              sellForeignValue: 0,
            },
          ],
        },
      },
    );

    expect(snap).not.toBeNull();
    expect(snap!.extraExchanges).toEqual([
      expect.objectContaining({
        exchange: 'HNX',
        indexValue: 235.79,
        changePct: 2.15,
        totalValueBillionVnd: 581.78,
        advances: 58,
        declines: 73,
        foreignNetBillionVnd: 20,
      }),
      expect.objectContaining({
        exchange: 'UPCOM',
        indexValue: 120.51,
        changePct: 0.17,
        totalValueBillionVnd: 329.32,
        advances: 98,
        declines: 83,
        // 28 * 0.05B + 0.02B = 1.42B
        foreignNetBillionVnd: 1.42,
      }),
    ]);

    const fpt = snap!.screenerStocks?.find((s) => s.symbol === 'FPT');
    const pvs = snap!.screenerStocks?.find((s) => s.symbol === 'PVS');
    const hpt = snap!.screenerStocks?.find((s) => s.symbol === 'HPT');
    expect(fpt?.exchange).toBe('HOSE');
    expect(pvs?.exchange).toBe('HNX');
    expect(hpt).toMatchObject({
      symbol: 'HPT',
      exchange: 'UPCOM',
      priceThousandVnd: 21.8,
      changePercent: 1.4,
    });

    // Fault isolation: /fu, /VN30, /hnx, /HNXIndex, /upcom, /HNXUpcomIndex all fail with 503 -> HOSE still succeeds!
    vi.stubGlobal(
      'fetch',
      vi.fn(async (url: string | URL | Request) => {
        const u = String(url);
        if (u.includes('exchange-index/VNINDEX')) {
          return new Response(
            JSON.stringify({
              code: 'SUCCESS',
              data: { indexValue: 1665.2, changePercent: 0.45, advances: 180, declines: 120, allValue: 12e12 },
            }),
          );
        }
        if (u.endsWith('/stock/exchange/hose')) {
          return new Response(
            JSON.stringify({
              code: 'SUCCESS',
              data: [
                {
                  stockSymbol: 'VCB',
                  stockType: 's',
                  matchedPrice: 92_000,
                  nmTotalTradedValue: 250_000_000_000,
                  buyForeignValue: 80_000_000_000,
                  sellForeignValue: 30_000_000_000,
                },
              ],
            }),
          );
        }
        return new Response('upstream error', { status: 503 });
      }),
    );

    const hoseOnly = await fetchHoseMicrostructure(now);
    expect(hoseOnly).not.toBeNull();
    expect(hoseOnly?.indexValue).toBe(1665.2);
    expect(hoseOnly?.foreignNetBillionVnd).toBe(50);
    expect(hoseOnly?.derivatives).toBeUndefined();
    expect(hoseOnly?.extraExchanges).toBeUndefined();
  });

  it('supports VN30F1M..2Q derivative candlestick charts via DNSE /ohlcs/derivative and applies 400-day VNDirect valuation guard on stocks', async () => {
    expect(isValidVnStockSymbol('VN30F1M')).toBe(true);
    expect(isValidVnStockSymbol('vn30f2m')).toBe(true);
    expect(isValidVnStockSymbol('VN30F1Q')).toBe(true);
    expect(isValidVnStockSymbol('VN30F2Q')).toBe(true);
    expect(isVnDerivativeChartSymbol('VN30F1M')).toBe(true);
    expect(isVnDerivativeChartSymbol('HPT')).toBe(false);
    expect(isValidVnStockSymbol('VN30F3M')).toBe(false);
    expect(isValidVnStockSymbol('TOOLONG9')).toBe(false);

    const now = Date.parse('2026-12-17T04:00:00Z');
    const requestedUrls: string[] = [];

    vi.stubGlobal(
      'fetch',
      vi.fn(async (url: string | URL | Request) => {
        const u = String(url);
        requestedUrls.push(u);
        if (u.includes('/chart-api/v2/ohlcs/derivative') && u.includes('symbol=VN30F1M')) {
          return new Response(
            JSON.stringify({
              t: [1_765_800_000, 1_765_886_400, 1_765_972_800],
              o: [1738.0, 1742.5, 1745.0],
              h: [1745.0, 1751.0, 1754.2],
              l: [1735.5, 1740.0, 1741.8],
              c: [1743.2, 1749.0, 1747.9],
              v: [135_000, 152_400, 143_952],
            }),
          );
        }
        if (u.includes('/chart-api/v2/ohlcs/stock') && u.includes('symbol=HPT')) {
          return new Response(
            JSON.stringify({
              t: [1_765_800_000, 1_765_886_400, 1_765_972_800],
              o: [21.2, 21.5, 21.6],
              h: [21.6, 21.9, 22.0],
              l: [21.0, 21.4, 21.5],
              c: [21.5, 21.7, 21.8],
              v: [15_000, 22_000, 18_500],
            }),
          );
        }
        if (u.includes('api2.simplize.vn/api/company/summary/HPT')) {
          // Frozen 2023 Simplize UPCoM ratios (peRatio: 3.98, pbRatio: 0.88)
          return new Response(
            JSON.stringify({
              data: {
                ticker: 'HPT',
                nameVi: 'CTCP Dịch vụ Công nghệ Tin học HPT',
                stockExchange: 'UPCOM',
                industryActivity: 'Phần mềm và dịch vụ CNTT',
                marketCap: 227_737_884_000,
                peRatio: 3.98,
                pbRatio: 0.88,
                dividendYieldCurrent: 2.27,
              },
            }),
          );
        }
        if (u.includes('api-finfo.vndirect.com.vn/v4/ratios/latest') && u.includes('code:HPT')) {
          // Fresh (<400d) VNDirect ratios for P/E & MarketCap, but stale (>400d, 2023) P/B
          return new Response(
            JSON.stringify({
              data: [
                { ratioCode: 'PRICE_TO_EARNINGS', value: 11.42, reportDate: '2026-09-30' },
                { ratioCode: 'MARKETCAP', value: 365_400_000_000, reportDate: '2026-12-16' },
                { ratioCode: 'PRICE_TO_BOOK', value: 0.88, reportDate: '2023-12-31' },
              ],
            }),
          );
        }
        return new Response('not found', { status: 404 });
      }),
    );

    // 1) Derivative chart via /api/vn-stock-chart?symbol=VN30F1M
    const app = createApp(new CollectorScheduler(new SnapshotStore('/tmp/wm-vn-deriv-chart-test')));
    const derivResp = await app.request('/api/vn-stock-chart?symbol=VN30F1M');
    expect(derivResp.status).toBe(200);
    const derivBody = await derivResp.json();
    expect(derivBody.symbol).toBe('VN30F1M');
    expect(derivBody.unit).toBe('pts');
    expect(derivBody.bars).toHaveLength(3);
    expect(derivBody.bars.at(-1)?.close).toBe(1747.9);
    expect(derivBody.fundamentals).toBeUndefined();
    // Must not hit Simplize or VNDirect ratios for derivative contracts
    expect(requestedUrls.some((u) => u.includes('simplize.vn') && u.includes('VN30F1M'))).toBe(false);
    expect(requestedUrls.some((u) => u.includes('ratios/latest') && u.includes('VN30F1M'))).toBe(false);

    // 2) UPCoM stock HPT gets fresh VNDirect P/E & MarketCap and omits >400d stale P/B
    const hptSeries = await fetchVnStockChartSeries('HPT', now);
    expect(hptSeries.fundamentals).toBeDefined();
    expect(hptSeries.fundamentals?.peRatio).toBe(11.42);
    expect(hptSeries.fundamentals?.marketCapBillionVnd).toBe(365.4);
    expect(hptSeries.fundamentals?.pbRatio).toBeUndefined();
    expect(hptSeries.fundamentals?.dividendYieldPct).toBe(2.27);

    // 3) Fallback when Simplize is unavailable -> builds fundamentals from fresh VNDirect ratios only
    const vndFallback = reconcileVnStockFundamentals(
      'PVS',
      null,
      new Map([
        ['PRICE_TO_EARNINGS', { value: 14.25, source: 'VNDirect', asOf: '2026-11-30' }],
        ['PRICE_TO_BOOK', { value: 1.52, source: 'VNDirect', asOf: '2023-06-30' }], // >400d stale -> omitted
      ]),
      now,
    );
    expect(vndFallback).toEqual({
      symbol: 'PVS',
      companyName: 'PVS',
      peRatio: 14.25,
    });
  });

  it('renders KRX VN30 derivatives + HNX/UPCoM cards, filters screener by exchange, and opens VN30F1M chart on click', async () => {
    const now = Date.parse('2026-12-17T04:00:00Z');
    const bars = buildSampleBars(1650, 75);
    const derivBars = buildSampleBars(1730, 75);

    vi.stubGlobal(
      'fetch',
      vi.fn(async (url: string | URL | Request) => {
        const u = String(url);
        if (u.includes('/api/vn-stock-chart?symbol=VN30F1M')) {
          return new Response(
            JSON.stringify({
              symbol: 'VN30F1M',
              name: 'Phái sinh VN30F1M',
              unit: 'pts',
              bars: derivBars,
              updatedAt: now,
            }),
            { status: 200, headers: { 'Content-Type': 'application/json' } },
          );
        }
        return new Response(JSON.stringify({ error: 'not mocked' }), { status: 404 });
      }),
    );

    const snapshot: MarketSnapshot = {
      updatedAt: now,
      quotes: [
        { symbol: 'VN-Index', name: 'VN-Index', group: 'index', price: 1665.2, changePercent24h: 0.45, updatedAt: now, source: 'HOSE' },
      ],
      crypto: [],
      fearGreed: null,
      macro: [],
      chartSeries: [
        {
          symbol: 'VN-Index',
          name: 'VN-Index (HOSE)',
          unit: 'pts',
          bars,
          updatedAt: now,
        },
      ],
      hoseMicrostructure: {
        indexValue: 1665.2,
        changePercent: 0.45,
        advances: 195,
        declines: 130,
        unchanged: 55,
        ceiling: 9,
        floor: 4,
        matchedValueBillionVnd: 15100,
        putThroughValueBillionVnd: 2100,
        totalValueBillionVnd: 17200,
        foreignBuyBillionVnd: 1600,
        foreignSellBillionVnd: 1200,
        foreignNetBillionVnd: 400,
        topForeignNetBuy: [],
        topForeignNetSell: [],
        sectorFlows: [],
        derivatives: {
          vn30Spot: 1734.82,
          vn30ChangePct: -1.31,
          contracts: [
            {
              alias: 'VN30F1M',
              contractCode: '41I1GC000',
              underlyingSymbol: 'VN30',
              lastTradingDate: '2026-12-17',
              daysToExpiry: 1,
              matchedPrice: 1747.9,
              refPrice: 1754,
              changePct: -0.35,
              basisPts: 13.08,
              basisPct: 0.75,
              openInterest: 22154,
              volume: 143952,
              foreignNetContracts: 2389,
            },
            {
              alias: 'VN30F2M',
              contractCode: '41I1H1000',
              underlyingSymbol: 'VN30',
              lastTradingDate: '2027-01-21',
              daysToExpiry: 35,
              refPrice: 1756.5,
              openInterest: 4820,
            },
          ],
        },
        extraExchanges: [
          {
            exchange: 'HNX',
            indexValue: 235.79,
            changePct: 2.15,
            totalValueBillionVnd: 581.78,
            advances: 58,
            declines: 73,
            foreignNetBillionVnd: 20.4,
          },
          {
            exchange: 'UPCOM',
            indexValue: 120.51,
            changePct: 0.17,
            totalValueBillionVnd: 329.32,
            advances: 98,
            declines: 83,
            foreignNetBillionVnd: -4.2,
          },
        ],
        screenerStocks: [
          {
            symbol: 'FPT',
            name: 'CTCP FPT',
            exchange: 'HOSE',
            sector: 'Công nghệ · Viễn thông',
            priceThousandVnd: 138,
            changePercent: 1.5,
            tradedValueBillionVnd: 420,
            foreignNetBillionVnd: 100,
            roePct: 24.8,
          },
          {
            symbol: 'PVS',
            name: 'PTSC',
            exchange: 'HNX',
            sector: 'Dầu khí · Điện & Năng lượng',
            priceThousandVnd: 38.4,
            changePercent: 3.2,
            tradedValueBillionVnd: 145,
            foreignNetBillionVnd: 20,
            roePct: 14.2,
          },
          {
            symbol: 'HPT',
            name: 'CTCP Dịch vụ Công nghệ Tin học HPT',
            exchange: 'UPCOM',
            sector: 'Công nghệ · Viễn thông',
            priceThousandVnd: 21.8,
            changePercent: 1.4,
            tradedValueBillionVnd: 0.35,
            foreignNetBillionVnd: 0.02,
            roePct: 16.5,
          },
        ],
        updatedAt: now,
        source: 'HOSE · SSI iBoard',
      },
    };

    await import('../client/src/components/right-panel/markets/InteractiveChartSection');

    await act(async () => {
      root.render(
        <MarketsMacroTab
          markets={snapshot}
          predictions={[]}
          regimeHistory={[]}
          vessels={[]}
          geopolitics={[]}
          priceFlashes={{}}
          streamConnected={true}
          translateVi={true}
        />,
      );
    });

    // Switch to Chứng khoán VN workspace
    const vnStocksTab = [...container.querySelectorAll('button')].find((b) =>
      b.textContent?.includes('Chứng khoán VN'),
    );
    expect(vnStocksTab).toBeDefined();
    await act(async () => vnStocksTab!.click());

    // Verify KRX VN30 derivatives block (contract code, basis, OI, foreign net, expiry badge, pre-open dash)
    expect(container.textContent).toContain('41I1GC000');
    expect(container.textContent).toContain('+13.08 đ · +0.75%');
    expect(container.textContent).toContain('22.154 HĐ');
    expect(container.textContent).toContain('+2.389 HĐ');
    expect(container.textContent).toMatch(/Đáo hạn/i);

    // Verify HNX-Index and UPCoM-Index summary cards
    expect(container.textContent).toContain('HNX-Index');
    expect(container.textContent).toContain('235.79');
    expect(container.textContent).toContain('UPCoM-Index');
    expect(container.textContent).toContain('120.51');

    // Filter screener by UPCoM -> shows HPT, hides FPT & PVS
    const upcomFilterBtn = [...container.querySelectorAll('button')].find(
      (b) => b.getAttribute('data-exchange-filter') === 'UPCOM' || b.textContent?.trim() === 'UPCoM',
    );
    expect(upcomFilterBtn).toBeDefined();
    await act(async () => upcomFilterBtn!.click());
    const screenerTableText = container.querySelector('[data-testid="vn-screener-table"]')?.textContent ?? '';
    expect(screenerTableText).toContain('HPT');
    expect(screenerTableText).not.toContain('FPT');
    expect(screenerTableText).not.toContain('PVS');

    // Click VN30F1M in derivatives block -> loads VN30F1M candlestick chart in InteractiveChartSection
    const f1mBtn = container.querySelector('[data-derivative-alias="VN30F1M"]') as HTMLButtonElement | null;
    expect(f1mBtn).not.toBeNull();
    await act(async () => {
      f1mBtn!.click();
    });
    expect(fetch).toHaveBeenCalledWith(
      expect.stringContaining('/api/vn-stock-chart?symbol=VN30F1M'),
      expect.anything(),
    );
    // Latest close of derivBars (1730 + 74 * 0.5 = 1767) rendered on InteractiveChartSection
    expect(container.textContent).toContain('1,767 pts');
  });
});
