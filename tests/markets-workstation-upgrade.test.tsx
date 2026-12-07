// @vitest-environment jsdom
import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import MarketsMacroTab from '../client/src/components/right-panel/MarketsMacroTab';
import { normalizeSsiHoseMicrostructure } from '../server/collectors/markets/vn-microstructure';
import { normalizeSimplizeStockFundamentals } from '../server/collectors/markets/vn-stock-chart';
import {
  analyzeChartTechnicals,
  evaluateVnIndexOneilHealth,
  runVnT25SignalBacktest,
} from '../shared/vn-stock-quant';
import type { MarketChartSeries, MarketOhlcBar, MarketSnapshot } from '../shared/types';

let container: HTMLDivElement;
let root: Root;

beforeEach(() => {
  Object.assign(globalThis, { IS_REACT_ACT_ENVIRONMENT: true });
  container = document.createElement('div');
  document.body.appendChild(container);
  root = createRoot(container);
});

afterEach(async () => {
  await act(async () => root.unmount());
  container.remove();
  vi.unstubAllGlobals();
});

function buildTrendBars(count = 120): MarketOhlcBar[] {
  const startMs = Date.UTC(2026, 4, 1);
  const bars: MarketOhlcBar[] = [];
  let price = 40;
  for (let i = 0; i < count; i += 1) {
    // Create realistic swings + breakout pulses so S/R zones, Bollinger, MACD, and T+2.5 backtest all engage
    const wave = Math.sin(i / 4.5) * 0.018 + (i % 19 === 0 ? 0.045 : 0.003);
    if (i > 0) price = Math.max(15, price * (1 + wave));
    const day = new Date(startMs + i * 86_400_000).toISOString().slice(0, 10);
    bars.push({
      time: day,
      open: Number((price * 0.992).toFixed(2)),
      high: Number((price * 1.016).toFixed(2)),
      low: Number((price * 0.985).toFixed(2)),
      close: Number(price.toFixed(2)),
      volume: i % 19 === 0 ? 4_500_000 : 1_400_000 + (i % 5) * 120_000,
    });
  }
  return bars;
}

describe('Markets Workstation Upgrade: vnstock-js Quant, Simplize Fundamentals, Active-Buy Screener & 5-Zone UX', () => {
  it('normalizes Simplize company fundamentals for HOSE (FPT) and UPCoM (HPT) without inventing missing ratios', () => {
    const fpt = normalizeSimplizeStockFundamentals({
      data: {
        ticker: 'FPT',
        nameVi: 'CTCP FPT',
        stockExchange: 'HOSE',
        industryActivity: 'Phần mềm và dịch vụ CNTT',
        marketCap: 88_252_052_616_000,
        peRatio: 8.58,
        pbRatio: 2.06,
        epsRatio: 5455.51,
        bookValue: 22735.83,
        evEbitdaRatio: 5,
        roe: 24.798,
        roa: 13.628,
        dividendYieldCurrent: 4.27,
        beta5y: 0.9,
        freeFloatRate: 41.21,
        volume: 17_678_400,
        volume10dAvg: 14_102_040,
        revenue5yGrowth: 16.54,
        netIncome5yGrowth: 18.25,
        valuationPoint: 5,
        growthPoint: 2,
        passPerformancePoint: 4,
        financialHealthPoint: 5,
        dividendPoint: 4,
      },
    });
    expect(fpt).toMatchObject({
      symbol: 'FPT',
      companyName: 'CTCP FPT',
      exchange: 'HOSE',
      industry: 'Phần mềm và dịch vụ CNTT',
      marketCapBillionVnd: 88252.1,
      peRatio: 8.58,
      pbRatio: 2.06,
      roePct: 24.8,
      roaPct: 13.6,
      dividendYieldPct: 4.27,
      volumeVs10dRatio: 1.25,
      scores: { valuation: 5, growth: 2, performance: 4, health: 5, dividend: 4 },
    });

    // HPT on UPCoM has evEbitdaRatio: 0 and companyQuality: -1 -> omit 0/negative invalid sentinels
    const hpt = normalizeSimplizeStockFundamentals({
      data: {
        ticker: 'HPT',
        nameVi: 'CTCP Dịch vụ Công nghệ Tin học HPT',
        stockExchange: 'UPCOM',
        industryActivity: 'Phần mềm và dịch vụ CNTT',
        marketCap: 227_737_884_000,
        peRatio: 3.98,
        pbRatio: 0.88,
        evEbitdaRatio: 0,
        dividendYieldCurrent: 2.27,
      },
    });
    expect(hpt?.exchange).toBe('UPCOM');
    expect(hpt?.peRatio).toBe(3.98);
    expect(hpt?.evEbitda).toBeUndefined();
  });

  it('computes exchange-wide Active Buy % (Mua chủ động) and builds HOSE screener rows joined with vnstock-js ratios', () => {
    const now = Date.parse('2026-12-06T08:00:00Z');
    const ratiosMap = new Map([
      [
        'FPT',
        {
          roe: 0.248,
          roa: 0.136,
          ebitMargin: 0.182,
          debtToEquity: 0.62,
          dividendYield: 0.0427,
          shares: 1_885_727_620,
        },
      ],
      [
        'VCB',
        {
          roe: 0.195,
          roa: 0.018,
          debtToEquity: 8.4,
          dividendYield: 0.015,
          shares: 5_589_000_000,
        },
      ],
    ]);

    const snap = normalizeSsiHoseMicrostructure(
      {
        code: 'SUCCESS',
        data: {
          indexValue: 1665.2,
          changePercent: 0.82,
          time: now - 30_000,
          advances: 210,
          declines: 110,
          nochanges: 60,
          ceiling: 12,
          floor: 3,
          allValue: 18_500_000_000_000,
          totalValue: 16_200_000_000_000,
          totalValuePT: 2_300_000_000_000,
        },
      },
      {
        code: 'SUCCESS',
        data: [
          {
            stockSymbol: 'FPT',
            stockType: 's',
            companyNameVi: 'CTCP FPT',
            matchedPrice: 46_800,
            priceChangePercent: 2.63,
            nmTotalTradedValue: 825_800_000_000,
            stockBUVol: 11_130_800,
            stockSDVol: 6_547_600,
            buyForeignValue: 261_660_000_000,
            sellForeignValue: 92_410_000_000,
          },
          {
            stockSymbol: 'VCB',
            stockType: 's',
            companyNameVi: 'Vietcombank',
            matchedPrice: 92_500,
            priceChangePercent: 1.1,
            nmTotalTradedValue: 340_000_000_000,
            stockBUVol: 1_800_000,
            stockSDVol: 1_200_000,
            buyForeignValue: 120_000_000_000,
            sellForeignValue: 45_000_000_000,
          },
        ],
      },
      now,
      ratiosMap,
    );

    expect(snap).not.toBeNull();
    // Active Buy = (11,130,800 + 1,800,000) / (17,678,400 + 3,000,000) = 12,930,800 / 20,678,400 = 62.5%
    expect(snap!.activeBuyPct).toBeCloseTo(62.5, 1);
    expect(snap!.screenerStocks).toHaveLength(2);
    const fptRow = snap!.screenerStocks?.find((s) => s.symbol === 'FPT');
    expect(fptRow).toMatchObject({
      symbol: 'FPT',
      priceThousandVnd: 46.8,
      changePercent: 2.63,
      roePct: 24.8,
      roaPct: 13.6,
      dividendYieldPct: 4.27,
      activeBuyPct: 63,
    });
    expect(fptRow!.marketCapBillionVnd).toBeGreaterThan(88_000);
  });

  it('computes Bollinger/MACD/Support-Resistance, O’Neil VN-Index Health, and enforces T+2.5 + 0.35% fee in backtest', () => {
    const bars = buildTrendBars(120);
    const tech = analyzeChartTechnicals(bars);
    expect(tech.bollinger.length).toBeGreaterThan(80);
    expect(tech.macd.length).toBeGreaterThan(80);
    expect(tech.zones.length).toBeGreaterThan(0);
    expect(typeof tech.latestVolumeZ).toBe('number');

    const oneil = evaluateVnIndexOneilHealth(bars);
    expect(['uptrend', 'pressure', 'correction']).toContain(oneil.status);
    expect(oneil.distributionCount).toBeGreaterThanOrEqual(0);

    // Construct a sharp T+1 spike followed by T+2 reversal to prove T+2.5 never sells illegally on T+1!
    const t25Bars: MarketOhlcBar[] = [];
    for (let i = 0; i < 25; i += 1) {
      const day = new Date(Date.UTC(2026, 8, 1 + i)).toISOString().slice(0, 10);
      if (i < 20) {
        t25Bars.push({ time: day, open: 20, high: 20.2, low: 19.8, close: 20, volume: 500_000 });
      } else if (i === 20) {
        // Signal day: 20D breakout!
        t25Bars.push({ time: day, open: 20.1, high: 21.0, low: 20.0, close: 20.9, volume: 2_000_000 });
      } else if (i === 21) {
        // Entry morning (T+0): open = 21.0; intraday spikes +12% (23.6) -> CANNOT exit on T+0!
        t25Bars.push({ time: day, open: 21.0, high: 23.6, low: 20.9, close: 22.0, volume: 1_500_000 });
      } else if (i === 22) {
        // T+1: intraday spikes +14% (24.0) -> STILL CANNOT exit on T+1 under Vietnam T+2.5!
        t25Bars.push({ time: day, open: 22.1, high: 24.0, low: 21.8, close: 21.9, volume: 1_200_000 });
      } else if (i === 23) {
        // T+2 afternoon (3rd session from entry -> shares settled!): closes at 21.42 (+2.0% gross -> +1.65% net after 0.35% fee+tax)
        t25Bars.push({ time: day, open: 21.6, high: 21.7, low: 21.3, close: 21.42, volume: 900_000 });
      } else {
        t25Bars.push({ time: day, open: 21.4, high: 21.5, low: 21.2, close: 21.42, volume: 800_000 });
      }
    }
    const bt = runVnT25SignalBacktest(t25Bars, 'breakout_20d', { tpPct: 8, slPct: 5, maxHold: 4 });
    expect(bt.trades).toHaveLength(1);
    expect(bt.trades[0].heldSessions).toBeGreaterThanOrEqual(3);
    // Gross = (21.42 / 21.0 - 1) * 100 = +2.0%, minus 0.35% VN fee+tax = +1.65%
    expect(bt.trades[0].netReturnPct).toBeCloseTo(1.65, 1);
  });

  it('switches cleanly across the 5 Markets workspaces and opens VN Stock Screener + Fundamental Profile without accordion hunting', async () => {
    const bars = buildTrendBars(90);
    const snapshot: MarketSnapshot = {
      updatedAt: Date.now(),
      quotes: [
        { symbol: 'VN-Index', name: 'VN-Index', group: 'index', price: 1665.2, changePercent24h: 0.82, updatedAt: Date.now(), source: 'HOSE' },
        { symbol: 'USD/VND', name: 'USD/VND', group: 'fx', price: 26080, changePercent24h: 0.1, updatedAt: Date.now(), source: 'Yahoo' },
      ],
      crypto: [],
      fearGreed: null,
      macro: [],
      vnGold: [
        {
          code: 'SJC',
          name: 'Vàng miếng SJC',
          buyPerLuongMillionVnd: 135,
          sellPerLuongMillionVnd: 137,
          spreadMillionVnd: 2,
          changeBuyPercent: 0.5,
          changeSellPercent: 0.5,
          updatedAt: Date.now(),
          source: 'SJC',
        },
      ],
      vn30: [
        {
          symbol: 'FPT',
          name: 'CTCP FPT',
          sector: 'Công nghệ',
          priceThousandVnd: 46.8,
          changePercent: 2.63,
          volume: 17_678_400,
          sparkline: [45, 45.5, 46, 46.8],
          updatedAt: Date.now(),
        },
      ],
      chartSeries: [
        {
          symbol: 'VN-Index',
          name: 'VN-Index (HOSE)',
          unit: 'pts',
          bars,
          updatedAt: Date.now(),
        },
        {
          symbol: 'FPT',
          name: 'CTCP FPT',
          unit: 'nghìn ₫',
          bars,
          fundamentals: {
            symbol: 'FPT',
            companyName: 'CTCP FPT',
            exchange: 'HOSE',
            industry: 'Phần mềm và dịch vụ CNTT',
            marketCapBillionVnd: 88252.1,
            peRatio: 8.58,
            pbRatio: 2.06,
            roePct: 24.8,
            roaPct: 13.6,
            dividendYieldPct: 4.27,
          },
          updatedAt: Date.now(),
        },
      ],
      hoseMicrostructure: {
        indexValue: 1665.2,
        changePercent: 0.82,
        advances: 210,
        declines: 110,
        unchanged: 60,
        ceiling: 12,
        floor: 3,
        matchedValueBillionVnd: 16200,
        putThroughValueBillionVnd: 2300,
        totalValueBillionVnd: 18500,
        foreignBuyBillionVnd: 1850,
        foreignSellBillionVnd: 1420,
        foreignNetBillionVnd: 430,
        activeBuyPct: 62.5,
        topForeignNetBuy: [{ symbol: 'FPT', name: 'CTCP FPT', netValueBillionVnd: 169.2, changePercent: 2.63 }],
        topForeignNetSell: [],
        sectorFlows: [],
        screenerStocks: [
          {
            symbol: 'FPT',
            name: 'CTCP FPT',
            sector: 'Công nghệ · Viễn thông',
            priceThousandVnd: 46.8,
            changePercent: 2.63,
            tradedValueBillionVnd: 825.8,
            foreignNetBillionVnd: 169.2,
            activeBuyPct: 63,
            roePct: 24.8,
            roaPct: 13.6,
            dividendYieldPct: 4.27,
            marketCapBillionVnd: 88252.1,
          },
        ],
        updatedAt: Date.now(),
        source: 'SSI iBoard HOSE',
      },
    };

    // Pre-warm lazy InteractiveChartSection chunk so Suspense resolves immediately in jsdom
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
          onFlyToLocation={vi.fn()}
          translateVi={true}
        />,
      );
    });

    // Switch to Chứng khoán VN workspace -> opens Screener + O'Neil Health + VN30 directly
    const vnStocksTab = [...container.querySelectorAll('button')].find((b) =>
      b.textContent?.includes('Chứng khoán VN'),
    );
    expect(vnStocksTab).toBeDefined();
    await act(async () => vnStocksTab!.click());
    expect(vnStocksTab?.getAttribute('aria-pressed')).toBe('true');
    expect(container.textContent).toContain('BỘ LỌC CỔ PHIẾU HOSE');
    expect(container.textContent).toContain('62.5%');

    // Select FPT symbol on chart -> renders Fundamental Profile (P/E 8.58, ROE 24.8%) & T+2.5 Backtest
    const fptChartBtn = [...container.querySelectorAll('button')].find(
      (b) => b.textContent?.trim() === 'FPT',
    );
    expect(fptChartBtn).toBeDefined();
    await act(async () => fptChartBtn!.click());
    expect(container.textContent).toContain('8.58');
    expect(container.textContent).toContain('24.8%');
    expect(container.textContent).toContain('T+2.5');

    // Switch to Vàng · Tỷ giá · Xăng workspace -> shows SJC directly without closed <details>
    const goldFxTab = [...container.querySelectorAll('button')].find((b) =>
      b.textContent?.includes('Vàng · Tỷ giá'),
    );
    expect(goldFxTab).toBeDefined();
    await act(async () => goldFxTab!.click());
    expect(container.textContent).toContain('Vàng miếng SJC');
  });
});
