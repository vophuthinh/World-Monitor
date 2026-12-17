// @vitest-environment jsdom
import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { CryptoDerivativesSection } from '../client/src/components/right-panel/markets/CryptoDerivativesSection';
import { InteractiveChartSection } from '../client/src/components/right-panel/markets/InteractiveChartSection';
import { QuantRiskSection } from '../client/src/components/right-panel/markets/QuantRiskSection';
import { VnMicrostructureSection } from '../client/src/components/right-panel/markets/VnMicrostructureSection';
import {
  normalizeBinancePerpContract,
  normalizeDefiLlamaStablecoins,
} from '../server/collectors/markets/crypto-derivatives';
import { normalizeSsiHoseMicrostructure } from '../server/collectors/markets/vn-microstructure';
import { evaluateInvestmentCompass, evaluateQuantRiskReport } from '../shared/macro-health';
import { isFreshQuantRiskSeries } from '../shared/macro/quant-risk';
import type { MarketChartSeries, MarketOhlcBar } from '../shared/types';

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
});

function generateSyntheticSeries(
  symbol: string,
  name: string,
  basePrice: number,
  dailyStepFn: (idx: number) => number,
  count = 80,
): MarketChartSeries {
  const startMs = Date.UTC(2026, 6, 1);
  const bars: MarketOhlcBar[] = [];
  let price = basePrice;
  for (let i = 0; i < count; i += 1) {
    if (i > 0) {
      price = Math.max(10, price * (1 + dailyStepFn(i)));
    }
    const day = new Date(startMs + i * 86_400_000).toISOString().slice(0, 10);
    bars.push({
      time: day,
      open: Number((price * 0.996).toFixed(2)),
      high: Number((price * 1.008).toFixed(2)),
      low: Number((price * 0.991).toFixed(2)),
      close: Number(price.toFixed(2)),
      volume: 150_000_000 + i * 1_000_000,
    });
  }
  return {
    symbol,
    name,
    unit: 'pts',
    bars,
    updatedAt: Date.now(),
  };
}

describe('Institutional Market Analysis Upgrades (vnstock HOSE Flow, QuantStats Risk, DefiLlama + Binance Perps, Lightweight Charts)', () => {
  it('excludes risk series with stale, missing, or future observations while preserving history', () => {
    const now = Date.UTC(2026, 11, 6, 12);
    const series = generateSyntheticSeries('VN-Index', 'VN-Index', 1500, () => 0.001);
    series.bars[series.bars.length - 1].time = '2026-12-05';
    series.observedAt = now - 86_400_000;
    series.retained = true;
    expect(isFreshQuantRiskSeries(series, now)).toBe(true);
    expect(isFreshQuantRiskSeries(series, now + 8 * 86_400_000)).toBe(false);
    expect(isFreshQuantRiskSeries({ ...series, observedAt: undefined }, now)).toBe(false);
    expect(isFreshQuantRiskSeries({ ...series, observedAt: now + 1 }, now)).toBe(false);
    expect(isFreshQuantRiskSeries({ ...series, bars: [...series.bars.slice(0, -1), { ...series.bars.at(-1)!, time: '2025-01-01' }] }, now)).toBe(false);
    expect(isFreshQuantRiskSeries({ ...series, bars: [...series.bars.slice(0, -1), { ...series.bars.at(-1)!, close: 0 }] }, now)).toBe(false);
    expect(isFreshQuantRiskSeries({ ...series, symbol: 'BTC', observedAt: now - 3 * 86_400_000 }, now)).toBe(false);
    expect(evaluateQuantRiskReport([series], 60)).not.toBeNull();
  });
  it('normalizes HOSE exchange breadth, matched vs put-through liquidity, foreign net flow, and 8-sector rotation without ETF contamination', () => {
    const now = Date.parse('2026-12-05T04:30:00Z');
    const snap = normalizeSsiHoseMicrostructure(
      {
        code: 'SUCCESS',
        data: {
          indexValue: 1659.55,
          prevIndexValue: 1649.74,
          changePercent: 0.59,
          time: now - 60_000,
          advances: 156,
          declines: 149,
          nochanges: 67,
          ceiling: 8,
          floor: 10,
          allValue: 13_587_748_699_720,
          totalValue: 9_094_193_684_190,
          totalValuePT: 4_493_555_015_530,
        },
      },
      {
        code: 'SUCCESS',
        data: [
          {
            stockSymbol: 'VCB',
            stockType: 's',
            companyNameVi: 'Vietcombank',
            matchedPrice: 92_500,
            priceChangePercent: 1.4,
            nmTotalTradedValue: 220_000_000_000,
            buyForeignValue: 140_000_000_000,
            sellForeignValue: 55_000_000_000,
          },
          {
            stockSymbol: 'FPT',
            stockType: 's',
            companyNameVi: 'Tập đoàn FPT',
            matchedPrice: 138_000,
            priceChangePercent: -0.8,
            nmTotalTradedValue: 310_000_000_000,
            buyForeignValue: 40_000_000_000,
            sellForeignValue: 135_000_000_000,
          },
          {
            // ETF ('m') must be excluded from common equity foreign flow
            stockSymbol: 'E1VFVN30',
            stockType: 'm',
            matchedPrice: 23_000,
            priceChangePercent: 0.5,
            nmTotalTradedValue: 50_000_000_000,
            buyForeignValue: 500_000_000_000,
            sellForeignValue: 0,
          },
        ],
      },
      now,
    );

    expect(snap).not.toBeNull();
    expect(snap!.matchedValueBillionVnd).toBeCloseTo(9094.19, 1);
    expect(snap!.putThroughValueBillionVnd).toBeCloseTo(4493.56, 1);
    // VCB (+85B) + FPT (-95B) = -10B (E1VFVN30 ETF ignored!)
    expect(snap!.foreignBuyBillionVnd).toBe(180);
    expect(snap!.foreignSellBillionVnd).toBe(190);
    expect(snap!.foreignNetBillionVnd).toBe(-10);
    expect(snap!.topForeignNetBuy[0]?.symbol).toBe('VCB');
    expect(snap!.topForeignNetSell[0]?.symbol).toBe('FPT');
    expect(snap!.sectorFlows.map((s) => s.id)).toEqual(['tech_telecom', 'banks']);
  });

  it('normalizes DefiLlama 7d/30d stablecoin net mint/burn and Binance perpetual funding/OI/long-short', () => {
    const baseSec = 1_796_400_000;
    const points = Array.from({ length: 35 }, (_, idx) => ({
      date: String(baseSec - (34 - idx) * 86_400),
      totalCirculatingUSD: {
        peggedUSD: 180_000_000_000 + idx * 200_000_000, // +$200M/day -> +$1.4B/7d, +$6.0B/30d
      },
    }));
    const stables = normalizeDefiLlamaStablecoins(points, baseSec * 1000 + 10_000);
    expect(stables).toMatchObject({
      totalSupplyBillionUsd: 186.8,
      change7dBillionUsd: 1.4,
      change30dBillionUsd: 6,
    });

    const btcPerp = normalizeBinancePerpContract(
      'BTC',
      { symbol: 'BTCUSDT', markPrice: '95000', indexPrice: '94950', lastFundingRate: '0.00010000' },
      { openInterest: '80000' },
      [{ longShortRatio: '2.45', longAccount: '0.71' }],
    );
    expect(btcPerp).toMatchObject({
      symbol: 'BTC',
      markPriceUsd: 95000,
      fundingRate8hPct: 0.01,
      fundingAnnualizedPct: 10.95,
      openInterestBillionUsd: 7.6,
      longShortAccountRatio: 2.45,
      longAccountPct: 71,
    });
  });

  it('computes QuantStats underwater drawdown, Sortino, annualized volatility, and 60d Pearson correlations, and feeds fresh flows into InvestmentCompass', () => {
    const vniSeries = generateSyntheticSeries('VN-Index', 'VN-Index', 1500, (i) =>
      i % 5 === 0 ? -0.018 : 0.007,
    );
    // The US session closes after HOSE, so a US move on day t shows up in VN-Index on day t+1.
    const spxSeries = generateSyntheticSeries('S&P 500', 'S&P 500', 5800, (i) =>
      (i + 1) % 5 === 0 ? -0.015 : 0.006,
    );
    const goldSeries = generateSyntheticSeries('Gold', 'Gold', 3200, (i) =>
      (i + 1) % 5 === 0 ? 0.011 : -0.002,
    );

    const report = evaluateQuantRiskReport([vniSeries, spxSeries, goldSeries], 60);
    expect(report).not.toBeNull();
    expect(report!.assets).toHaveLength(3);
    expect(report!.assets[0].maxDrawdown1yPct).toBeLessThan(0);
    expect(report!.assets[0].annualizedVolPct).toBeGreaterThan(5);
    expect(report!.assets[0].sortinoRatio).toBeDefined();

    const vniSpx = report!.correlations.find((c) => c.assetA === 'VN-Index' && c.assetB === 'S&P 500');
    const vniGold = report!.correlations.find((c) => c.assetA === 'VN-Index' && c.assetB === 'Gold');
    expect(vniSpx?.correlation).toBeGreaterThan(0.9);
    expect(vniGold?.correlation).toBeLessThan(-0.8);

    const now = Date.now();
    const compass = evaluateInvestmentCompass(
      {
        quotes: [],
        crypto: [],
        fearGreed: null,
        macro: [],
        hoseMicrostructure: {
          indexValue: 1659.55,
          changePercent: 0.59,
          advances: 220,
          declines: 95,
          unchanged: 50,
          ceiling: 12,
          floor: 2,
          matchedValueBillionVnd: 18_500,
          putThroughValueBillionVnd: 2_100,
          totalValueBillionVnd: 20_600,
          foreignBuyBillionVnd: 2_400,
          foreignSellBillionVnd: 1_850,
          foreignNetBillionVnd: 550,
          topForeignNetBuy: [],
          topForeignNetSell: [],
          sectorFlows: [],
          observedAt: now - 60_000,
          updatedAt: now,
          source: 'HOSE · SSI iBoard',
          retained: false,
        },
        cryptoDerivatives: {
          contracts: [],
          stablecoinSupply: {
            totalSupplyBillionUsd: 192.4,
            change7dBillionUsd: 1.2,
            change30dBillionUsd: 4.8,
          },
          updatedAt: now,
          retained: false,
        },
        updatedAt: now,
      },
      [],
      now,
    );
    expect(compass?.signals.some((s) => s.id === 'hose-foreign-flow')).toBe(true);
    expect(compass?.signals.some((s) => s.id === 'stablecoin-liquidity')).toBe(true);
  });

  it('renders InteractiveChartSection, VnMicrostructureSection, QuantRiskSection, and CryptoDerivativesSection cleanly in jsdom', async () => {
    const vniSeries = generateSyntheticSeries('VN-Index', 'VN-Index', 1600, (i) =>
      i % 4 === 0 ? -0.012 : 0.005,
    );
    const spxSeries = generateSyntheticSeries('S&P 500', 'S&P 500', 5900, (i) =>
      i % 4 === 0 ? -0.01 : 0.004,
    );
    const quantReport = evaluateQuantRiskReport([vniSeries, spxSeries], 60)!;

    await act(async () => {
      root.render(
        <div>
          <InteractiveChartSection chartSeries={[vniSeries, spxSeries]} />
          <VnMicrostructureSection
            hose={{
              indexValue: 1659.55,
              changePercent: 0.59,
              advances: 156,
              declines: 149,
              unchanged: 67,
              ceiling: 8,
              floor: 10,
              matchedValueBillionVnd: 9094.19,
              putThroughValueBillionVnd: 4493.56,
              totalValueBillionVnd: 13587.75,
              foreignBuyBillionVnd: 1641.36,
              foreignSellBillionVnd: 1483.07,
              foreignNetBillionVnd: 158.29,
              foreignParticipationPct: 11.5,
              topForeignNetBuy: [
                { symbol: 'ACB', name: 'ACB', netValueBillionVnd: 22.8, changePercent: 1.26 },
              ],
              topForeignNetSell: [
                { symbol: 'FPT', name: 'FPT', netValueBillionVnd: -45.2, changePercent: -0.8 },
              ],
              sectorFlows: [
                {
                  id: 'banks',
                  name: 'Ngân hàng',
                  tradedValueBillionVnd: 3420,
                  foreignNetBillionVnd: 112.4,
                  changePercentWeighted: 0.94,
                  advances: 12,
                  declines: 3,
                  stockCount: 16,
                },
              ],
              updatedAt: Date.now(),
              source: 'HOSE · SSI iBoard',
            }}
          />
          <QuantRiskSection report={quantReport} />
          <CryptoDerivativesSection
            derivatives={{
              contracts: [
                {
                  symbol: 'BTC',
                  markPriceUsd: 95200,
                  fundingRate8hPct: 0.01,
                  fundingAnnualizedPct: 10.95,
                  openInterestBillionUsd: 7.42,
                  longShortAccountRatio: 2.35,
                  longAccountPct: 70.1,
                },
              ],
              stablecoinSupply: {
                totalSupplyBillionUsd: 190.5,
                change7dBillionUsd: 1.35,
                change7dPct: 0.71,
                change30dBillionUsd: 5.2,
                change30dPct: 2.8,
              },
              updatedAt: Date.now(),
            }}
          />
        </div>,
      );
    });

    expect(container.textContent).toContain('ĐỒ THỊ TƯƠNG TÁC');
    expect(container.textContent).toContain('DÒNG TIỀN KHỐI NGOẠI · THANH KHOẢN & SÓNG NGÀNH HOSE');
    expect(container.textContent).toContain('+158,3 tỷ ₫');
    expect(container.textContent).toContain('QUẢN TRỊ RỦI RO · MỨC SỤT GIẢM');
    expect(container.textContent).toContain('THANH KHOẢN STABLECOIN TOÀN CẦU');
    expect(container.textContent).toContain('$190.50B');
  });
});
