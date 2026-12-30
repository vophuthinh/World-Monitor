// @vitest-environment jsdom
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import React, { act } from 'react';
import { createRoot } from 'react-dom/client';
import { afterEach, describe, expect, it, vi } from 'vitest';
import MarketsMacroTab from '../client/src/components/right-panel/MarketsMacroTab';
import { VietnamForecastSection } from '../client/src/components/right-panel/markets/VietnamForecastSection';
import { createApp } from '../server/app';
import { CollectorScheduler } from '../server/cache/scheduler';
import { SnapshotStore } from '../server/cache/snapshot-store';
import { ForecastVerificationLedger } from '../server/lib/forecast-ledger';
import { buildVietnamMacroBridgeForecard } from '../shared/macro/vietnam-bridge-nowcast';
import type { VietnamForecast } from '../shared/macro/vietnam-forecast';
import type {
  ForecastVerificationSummary,
  MarketSnapshot,
  NewsItem,
  PortWatchSnapshot,
  VietnamEnvSnapshot,
  WorkstationSignalSnapshot,
} from '../shared/types';

Object.assign(globalThis, { IS_REACT_ACT_ENVIRONMENT: true });

function makeBaseMarkets(now: number, overrides: Partial<MarketSnapshot> = {}): MarketSnapshot {
  return {
    quotes: [
      {
        symbol: 'USD/VND',
        name: 'USD/VND',
        group: 'fx',
        price: 26_150,
        changePercent24h: 0,
        observedAt: now,
        updatedAt: now,
        source: 'Vietcombank',
      },
      {
        symbol: 'Brent Crude',
        name: 'Brent Crude',
        group: 'commodity',
        price: 75,
        changePercent24h: 0,
        observedAt: now,
        updatedAt: now,
        source: 'Yahoo Finance Chart v8',
      },
    ],
    crypto: [],
    fearGreed: null,
    macro: [],
    updatedAt: now,
    ...overrides,
  };
}

function makePortWatch(now: number, tradeDeltaPct = 11.4): PortWatchSnapshot {
  return {
    chokepoints: [],
    vnPorts: [
      {
        portId: 'port903',
        portName: 'Cai Mep',
        nameVi: 'Cái Mép',
        latestDate: '2026-12-15',
        portCalls7d: 92,
        containerCalls7d: 71,
        tankerCalls7d: 8,
        importTons7d: 480_000,
        exportTons7d: 720_000,
        totalTradeTons7d: 1_200_000,
        volumeDeltaPct: 14.2,
      },
      {
        portId: 'port434',
        portName: 'Hai Phong',
        nameVi: 'Hải Phòng',
        latestDate: '2026-12-15',
        portCalls7d: 118,
        containerCalls7d: 80,
        tankerCalls7d: 14,
        importTons7d: 510_000,
        exportTons7d: 590_000,
        totalTradeTons7d: 1_100_000,
        volumeDeltaPct: 9.6,
      },
      {
        portId: 'port1291',
        portName: 'Saigon',
        nameVi: 'Sài Gòn',
        latestDate: '2026-12-15',
        portCalls7d: 84,
        containerCalls7d: 62,
        tankerCalls7d: 6,
        importTons7d: 390_000,
        exportTons7d: 450_000,
        totalTradeTons7d: 840_000,
        volumeDeltaPct: 7.8,
      },
    ],
    vnTradeNowcast: {
      asOfDate: '2026-12-15',
      portCount: 10,
      portCalls7d: 410,
      importTons7d: 1_900_000,
      exportTons7d: 2_350_000,
      totalTradeTons7d: 4_250_000,
      netExportTons7d: 450_000,
      tradeDeltaPct,
    },
    disruptions: [],
    updatedAt: now,
  };
}

describe('Task 3: Vietnam Macro Bridge Ensemble Nowcast (Forecard #1A)', () => {
  afterEach(() => {
    vi.restoreAllMocks();
    vi.unstubAllGlobals();
  });

  it('bridges 1-period World Bank GEM lag using fresh NSO/WiChart CPI & GDP while suppressing when both sources are stale/missing', () => {
    const jan5_2027 = Date.parse('2027-01-05T04:00:00Z');
    const laggedWb: VietnamForecast[] = [
      {
        indicator: 'gdp',
        latestPeriod: 'Q3/2026',
        targetPeriod: 'Q4/2026',
        latestValue: 6.1,
        // stale in Q1/2027 because Q3/2026 + 1 < Q1/2027
        model: 'last',
        baselineMae: 0.45,
        modelMae: 0.38,
        evaluationCount: 12,
        stale: true,
        underperformed: false,
      },
      {
        indicator: 'cpi',
        latestPeriod: 'T11/2026',
        targetPeriod: 'T12/2026',
        latestValue: 3.85,
        // stale in T1/2027 because T11/2026 + 1 < T1/2027
        model: 'mean4',
        baselineMae: 0.32,
        modelMae: 0.24,
        evaluationCount: 24,
        stale: true,
        underperformed: false,
      },
    ];

    // 1. Both World Bank GEM and vnMacroPulse lack fresh base prints -> honest suppression, ZERO fabricated numbers
    const suppressed = buildVietnamMacroBridgeForecard({
      now: jan5_2027,
      baseForecasts: laggedWb,
      markets: makeBaseMarkets(jan5_2027, {
        vnMacroPulse: {
          monthlyCpiPct: 3.85,
          quarterlyGdpPct: 6.1,
          fieldMeta: {
            monthlyCpiPct: { source: 'GSO', period: 'T10/2026', fetchedAt: jan5_2027 },
            quarterlyGdpPct: { source: 'GSO', period: 'Q2/2026', fetchedAt: jan5_2027 },
          },
          updatedAt: jan5_2027,
        },
      }),
    });

    expect(suppressed.cpiEnsemble.suppressedReason).toBeTruthy();
    expect(suppressed.cpiEnsemble.mean).toBeUndefined();
    expect(suppressed.gdpEnsemble.suppressedReason).toBeTruthy();
    expect(suppressed.gdpEnsemble.mean).toBeUndefined();
    expect(suppressed.exportNowcast).toBeNull();

    // 2. Fresh NSO/WiChart T12/2026 CPI & Q4/2026 GDP bridge the 1-period lag cleanly
    const bridged = buildVietnamMacroBridgeForecard({
      now: jan5_2027,
      baseForecasts: laggedWb,
      markets: makeBaseMarkets(jan5_2027, {
        vnMacroPulse: {
          monthlyCpiPct: 4.18,
          quarterlyGdpPct: 6.62,
          fieldMeta: {
            monthlyCpiPct: { source: 'Cục Thống kê (NSO)', period: 'T12/2026', fetchedAt: jan5_2027 },
            quarterlyGdpPct: { source: 'Cục Thống kê (NSO)', period: 'Q4/2026', fetchedAt: jan5_2027 },
          },
          updatedAt: jan5_2027,
        },
      }),
    });

    expect(bridged.cpiEnsemble.bridgedFromLiveMacro).toBe(true);
    expect(bridged.cpiEnsemble.latestPeriod).toBe('T12/2026');
    expect(bridged.cpiEnsemble.targetPeriod).toBe('T1/2027');
    expect(bridged.cpiEnsemble.latestValue).toBeCloseTo(4.18, 2);
    expect(bridged.cpiEnsemble.suppressedReason).toBeUndefined();
    expect(bridged.cpiEnsemble.mean).toBeDefined();

    expect(bridged.gdpEnsemble.bridgedFromLiveMacro).toBe(true);
    expect(bridged.gdpEnsemble.latestPeriod).toBe('Q4/2026');
    expect(bridged.gdpEnsemble.targetPeriod).toBe('Q1/2027');
    expect(bridged.gdpEnsemble.latestValue).toBeCloseTo(6.62, 2);
    expect(bridged.gdpEnsemble.suppressedReason).toBeUndefined();
    expect(bridged.gdpEnsemble.mean).toBeDefined();
  });

  it('computes 3-model CPI & GDP ensembles, [min..max] spread, target probabilities, holdout MAE gate, export regimes, and grounded news drivers', () => {
    const now = Date.parse('2026-12-17T08:00:00Z');
    const baseForecasts: VietnamForecast[] = [
      {
        indicator: 'gdp',
        latestPeriod: 'Q3/2026',
        targetPeriod: 'Q4/2026',
        latestValue: 6.3,
        forecast: 6.3,
        model: 'last',
        baselineMae: 0.42,
        modelMae: 0.35,
        evaluationCount: 12,
        stale: false,
        underperformed: false,
      },
      {
        indicator: 'cpi',
        latestPeriod: 'T11/2026',
        targetPeriod: 'T12/2026',
        latestValue: 4.35,
        forecast: 4.38,
        model: 'mean4',
        baselineMae: 0.28,
        modelMae: 0.19,
        evaluationCount: 24,
        stale: false,
        underperformed: false,
      },
    ];

    const markets = makeBaseMarkets(now, {
      quotes: [
        {
          symbol: 'USD/VND',
          name: 'USD/VND',
          group: 'fx',
          price: 26_480,
          changePercent24h: 0.35,
          observedAt: now,
          updatedAt: now,
          source: 'Vietcombank',
        },
        {
          symbol: 'Brent Crude',
          name: 'Brent Crude',
          group: 'commodity',
          price: 85.2,
          changePercent24h: 2.1,
          observedAt: now,
          updatedAt: now,
          source: 'Yahoo Finance Chart v8',
        },
      ],
      vnFuel: [
        {
          code: 'RON95_III',
          name: 'Xăng RON 95-III',
          zone1Vnd: 21_450,
          zone2Vnd: 21_870,
          changeVnd: 680,
          unit: 'đ/lít',
          source: 'Petrolimex',
          updatedAt: now,
        },
      ],
      vnMacroPulse: {
        vcbSellUsdVnd: 26_480,
        interbankRatePct: 4.2,
        depositRate12mPct: 5.0,
        vn10yYieldPct: 2.75,
        manufacturingPmi: 52.4,
        iipYoyPct: 10.2,
        disbursedFdiBillionUsd: 2.3,
        tradeBalanceBillionUsd: 2.4,
        fieldMeta: {
          vcbSellUsdVnd: { source: 'Vietcombank', period: '17/12/2026', fetchedAt: now },
          interbankRatePct: { source: 'SBV', period: '17/12/2026', fetchedAt: now },
          depositRate12mPct: { source: 'WiChart', period: '17/12/2026', fetchedAt: now },
          vn10yYieldPct: { source: 'VBMA', period: '17/12/2026', fetchedAt: now },
          manufacturingPmi: { source: 'S&P Global', period: 'T11/2026', fetchedAt: now },
          iipYoyPct: { source: 'WiChart', period: 'T11/2026', fetchedAt: now },
          disbursedFdiBillionUsd: { source: 'WiChart', period: 'T11/2026', fetchedAt: now },
          tradeBalanceBillionUsd: { source: 'Hải quan', period: 'T11/2026', fetchedAt: now },
        },
        updatedAt: now,
      },
    });

    const vietnamEnv: VietnamEnvSnapshot = {
      locations: [],
      reservoirs: [
        { id: 'r1', name: 'Sơn La', region: 'Tây Bắc', observedLabel: '17/12', usefulStoragePct: 72, isSpilling: false },
        { id: 'r2', name: 'Hòa Bình', region: 'Tây Bắc', observedLabel: '17/12', usefulStoragePct: 68, isSpilling: false },
      ],
      maxSeaGustKmh: 28,
      updatedAt: now,
    };

    const news: NewsItem[] = [
      {
        id: 'n-fuel',
        title: 'Giá xăng RON95 tăng mạnh kỳ điều hành mới, áp lực CPI cuối năm',
        source: 'VnExpress',
        category: 'vietnam',
        publishedAt: now - 2 * 3_600_000,
        url: 'https://vnexpress.net/gia-xang-tang-manh',
        corroborationCount: 6,
        sentimentScore: -0.65,
        impactTags: ['cpi_fuel'],
      },
      {
        id: 'n-trade',
        title: 'Xuất khẩu điện tử và đơn hàng cảng Cái Mép tăng trưởng mạnh vượt dự báo',
        source: 'Báo Đầu Tư',
        category: 'finance',
        publishedAt: now - 3 * 3_600_000,
        url: 'https://baodautu.vn/xuat-khau-cai-mep-tang',
        corroborationCount: 4,
        sentimentScore: 0.72,
        impactTags: ['trade_tariff'],
      },
      {
        id: 'n-fx',
        title: 'Tỷ giá USD/VND neo cao trên ngưỡng 26.450 đồng',
        source: 'CafeF',
        category: 'finance',
        publishedAt: now - 4 * 3_600_000,
        url: 'https://cafef.vn/ty-gia-usd-vnd',
        corroborationCount: 3,
        sentimentScore: -0.4,
        impactTags: ['fx'],
      },
    ];

    const signalIntel: WorkstationSignalSnapshot = {
      updatedAt: now,
      bucketCount: 48,
      sectorPulses: [],
      impactTagZScores: {
        cpi_fuel: 2.3,
        trade_tariff: 1.9,
      },
      predictionShifts: [
        {
          id: 'fed-cut',
          source: 'polymarket',
          title: 'Will the Fed cut interest rates in Q1 2027?',
          currentProbPct: 72,
          delta24hPct: 8,
        },
      ],
      delta24h: {
        spillingDamCount: 0,
        newlySpillingDams: [],
        activeKevCount: 0,
        emergingStoryCount: 2,
      },
    };

    const forecard = buildVietnamMacroBridgeForecard({
      now,
      baseForecasts,
      markets,
      portWatch: makePortWatch(now, 11.4),
      vietnamEnv,
      news,
      signalIntel,
    });

    // CPI ensemble checks: upward fuel + FX + supply shock + loose rates push M2 & M3 above M1 (4.38%)
    const cpi = forecard.cpiEnsemble;
    expect(cpi.model1_persistence).toBeCloseTo(4.38, 2);
    expect(cpi.model2_physical_news_bridge).toBeGreaterThan(4.5);
    expect(cpi.model3_financial_rates).toBeGreaterThan(4.38);
    expect(cpi.mean).toBeCloseTo(
      0.4 * cpi.model1_persistence! + 0.4 * cpi.model2_physical_news_bridge! + 0.2 * cpi.model3_financial_rates!,
      1,
    );
    expect(cpi.min!).toBeLessThanOrEqual(cpi.mean!);
    expect(cpi.max!).toBeGreaterThanOrEqual(cpi.mean!);
    expect(cpi.probAboveTargetPct!).toBeGreaterThan(50);
    expect(cpi.probAboveTargetPct!).toBeLessThanOrEqual(99);
    expect(cpi.beatsBaseline).toBe(true);

    // GDP ensemble checks: PortWatch +11.4%, PMI 52.4, IIP 10.2%, FDI $2.3B, EVN >=65% (+0.10pp), positive trade news -> M2 > M1
    const gdp = forecard.gdpEnsemble;
    expect(gdp.model1_persistence).toBeCloseTo(6.3, 2);
    expect(gdp.model2_physical_trade_bridge).toBeGreaterThan(6.8);
    expect(gdp.components.hydropowerPp).toBeCloseTo(0.1, 2);
    expect(gdp.min!).toBeLessThanOrEqual(gdp.mean!);
    expect(gdp.max!).toBeGreaterThanOrEqual(gdp.mean!);
    expect(gdp.probAbove65Pct!).toBeGreaterThan(55);

    // Dry-season hydropower (< 30% storage) applies -0.25pp GDP drag
    const drySeason = buildVietnamMacroBridgeForecard({
      now,
      baseForecasts,
      markets,
      vietnamEnv: {
        ...vietnamEnv,
        reservoirs: [
          { id: 'r1', name: 'Sơn La', region: 'Tây Bắc', observedLabel: '17/12', usefulStoragePct: 22, isSpilling: false },
          { id: 'r2', name: 'Hòa Bình', region: 'Tây Bắc', observedLabel: '17/12', usefulStoragePct: 26, isSpilling: false },
        ],
      },
    });
    expect(drySeason.gdpEnsemble.components.hydropowerPp).toBeCloseTo(-0.25, 2);

    // Export Nowcast checks
    expect(forecard.exportNowcast).not.toBeNull();
    expect(forecard.exportNowcast?.regimeLabel).toBe('XUẤT KHẨU TĂNG');
    expect(forecard.exportNowcast!.bandMinPct).toBeLessThan(forecard.exportNowcast!.momentumPct);
    expect(forecard.exportNowcast!.bandMaxPct).toBeGreaterThan(forecard.exportNowcast!.momentumPct);
    expect(forecard.exportNowcast?.topPorts.map((p) => p.nameVi)).toEqual(
      expect.arrayContaining(['Cái Mép', 'Hải Phòng', 'Sài Gòn']),
    );

    // Maritime disruption regime when PortWatch reports severe drop + active RED disruption
    const disruptedPw = makePortWatch(now, -9.5);
    disruptedPw.disruptions = [
      {
        id: 'd-red',
        eventType: 'Typhoon / Chokepoint Closure',
        eventName: 'Biển Đông Super Typhoon Port Closure',
        alertLevel: 'RED',
        country: 'Vietnam',
        fromDate: now - 86_400_000,
        toDate: null,
        affectedPorts: 4,
      },
    ];
    const disruptedForecard = buildVietnamMacroBridgeForecard({
      now,
      baseForecasts,
      portWatch: disruptedPw,
    });
    expect(disruptedForecard.exportNowcast?.regimeLabel).toBe('GIÁN ĐOẠN HÀNG HẢI');

    // Causal drivers ranked descending by |impactPp| & deduplicated evidenceNews <= 4
    expect(forecard.drivers.length).toBeGreaterThanOrEqual(4);
    for (let i = 1; i < forecard.drivers.length; i += 1) {
      expect(Math.abs(forecard.drivers[i - 1]!.impactPp)).toBeGreaterThanOrEqual(
        Math.abs(forecard.drivers[i]!.impactPp),
      );
    }
    expect(forecard.evidenceNews.length).toBe(3);
    expect(forecard.evidenceNews[0]?.id).toBe('n-fuel');

    // Holdout MAE gate: underperforming base model withholds point forecast
    const underperformedForecard = buildVietnamMacroBridgeForecard({
      now,
      baseForecasts: [
        {
          ...baseForecasts[1]!,
          forecast: undefined,
          modelMae: 0.65,
          baselineMae: 0.35,
          underperformed: true,
        },
      ],
      markets,
    });
    expect(underperformedForecard.cpiEnsemble.beatsBaseline).toBe(false);
    expect(underperformedForecard.cpiEnsemble.mean).toBeUndefined();
    expect(underperformedForecard.cpiEnsemble.suppressedReason).toContain('mô hình kém hơn mức cơ sở');
  });

  it('enriches GET /api/vietnam-forecast with bridgeForecard and records + resolves vn_cpi / vn_gdp in ForecastVerificationLedger', async () => {
    const cacheDir = mkdtempSync(join(tmpdir(), 'wm-task3-forecast-'));
    try {
      let fakeNow = Date.parse('2026-12-17T06:00:00Z');
      vi.spyOn(Date, 'now').mockImplementation(() => fakeNow);

      const store = new SnapshotStore(cacheDir);
      const scheduler = new CollectorScheduler(store);
      const forecastLedger = new ForecastVerificationLedger(cacheDir);

      store.set(
        'markets-crypto',
        makeBaseMarkets(fakeNow, {
          vnFuel: [
            {
              code: 'RON95_III',
              name: 'Xăng RON 95-III',
              zone1Vnd: 21_200,
              changeVnd: 450,
              unit: 'đ/lít',
              source: 'Petrolimex',
              updatedAt: fakeNow,
            },
          ],
          vnMacroPulse: {
            vcbSellUsdVnd: 26_340,
            manufacturingPmi: 51.6,
            iipYoyPct: 9.4,
            fieldMeta: {
              vcbSellUsdVnd: { source: 'VCB', period: '17/12/2026', fetchedAt: fakeNow },
              manufacturingPmi: { source: 'S&P Global', period: 'T11/2026', fetchedAt: fakeNow },
              iipYoyPct: { source: 'WiChart', period: 'T11/2026', fetchedAt: fakeNow },
            },
            updatedAt: fakeNow,
          },
        }),
        3_600_000,
        1,
      );
      store.set('imf-portwatch', makePortWatch(fakeNow, 8.2), 3_600_000, 3);

      const gdpValues: number[] = [];
      const wbGdpRows = Array.from({ length: 43 }, (_, idx) => {
        const period = 2016 * 4 + idx; // ends at 2026Q3
        const val =
          idx < 4
            ? 1_000_000
            : gdpValues[idx - 4]! * (1 + (6.2 + (idx % 2) * 0.4) / 100);
        gdpValues.push(val);
        return {
          date: `${Math.floor(period / 4)}Q${(period % 4) + 1}`,
          value: val,
        };
      });

      const wbCpiRows = Array.from({ length: 60 }, (_, idx) => {
        const period = 2021 * 12 + 11 + idx; // ends at 2026M11 (T11/2026)
        return {
          date: `${Math.floor(period / 12)}M${String((period % 12) + 1).padStart(2, '0')}`,
          value: 3.9 + (idx % 3) * 0.1,
        };
      });

      vi.stubGlobal(
        'fetch',
        vi.fn(async (input: RequestInfo | URL) => {
          const u = String(input);
          const rows = u.includes('NYGDPMKTPSAKN') ? wbGdpRows : wbCpiRows;
          return new Response(JSON.stringify([{}, rows]), {
            status: 200,
            headers: { 'content-type': 'application/json' },
          });
        }),
      );

      const app = createApp(scheduler, undefined, { forecastLedger });
      const res1 = await app.request('http://localhost:8787/api/vietnam-forecast');
      expect(res1.status).toBe(200);
      const body1 = (await res1.json()) as {
        generatedAt: number;
        forecasts: VietnamForecast[];
        bridgeForecard?: ReturnType<typeof buildVietnamMacroBridgeForecard>;
      };

      expect(body1.forecasts).toHaveLength(2);
      expect(body1.bridgeForecard).toBeDefined();
      expect(body1.bridgeForecard?.cpiEnsemble.targetPeriod).toBe('T12/2026');
      expect(body1.bridgeForecard?.gdpEnsemble.targetPeriod).toBe('Q4/2026');
      expect(body1.bridgeForecard?.exportNowcast?.momentumPct).toBeDefined();

      // Ledger now holds pending predictions for vn_cpi (T12/2026) and vn_gdp (Q4/2026)
      const pendingSummary = forecastLedger.getSummary(fakeNow);
      expect(pendingSummary.byDomain.vn_cpi?.pendingCount).toBe(1);
      expect(pendingSummary.byDomain.vn_gdp?.pendingCount).toBe(1);

      // Advance to Jan 5, 2027 when NSO/WiChart publishes actual T12/2026 CPI (4.12%) and Q4/2026 GDP (6.48%)
      fakeNow = Date.parse('2027-01-05T06:00:00Z');
      store.set(
        'markets-crypto',
        makeBaseMarkets(fakeNow, {
          vnMacroPulse: {
            monthlyCpiPct: 4.12,
            quarterlyGdpPct: 6.48,
            fieldMeta: {
              monthlyCpiPct: { source: 'NSO', period: 'T12/2026', fetchedAt: fakeNow },
              quarterlyGdpPct: { source: 'NSO', period: 'Q4/2026', fetchedAt: fakeNow },
            },
            updatedAt: fakeNow,
          },
        }),
        3_600_000,
        1,
      );

      const res2 = await app.request('http://localhost:8787/api/vietnam-forecast');
      expect(res2.status).toBe(200);
      const body2 = (await res2.json()) as {
        bridgeForecard?: ReturnType<typeof buildVietnamMacroBridgeForecard>;
      };

      // Bridged to T12/2026 -> forecasts T1/2027 AND resolved previous T12/2026 & Q4/2026 predictions!
      expect(body2.bridgeForecard?.cpiEnsemble.latestPeriod).toBe('T12/2026');
      expect(body2.bridgeForecard?.cpiEnsemble.targetPeriod).toBe('T1/2027');
      const resolvedSummary = forecastLedger.getSummary(fakeNow);
      expect(resolvedSummary.byDomain.vn_cpi?.evaluatedCount).toBe(1);
      expect(resolvedSummary.byDomain.vn_cpi?.pendingCount).toBe(1); // new T1/2027 forecast recorded
      expect(resolvedSummary.byDomain.vn_gdp?.evaluatedCount).toBe(1);
      expect(resolvedSummary.byDomain.vn_gdp?.pendingCount).toBe(1); // new Q1/2027 forecast recorded
    } finally {
      rmSync(cacheDir, { recursive: true, force: true });
    }
  });

  it('renders Full Forecard in macro_risk and Compact 3-pill Forecard Strip in MarketsMacroTab overview with jump-to-macro navigation', async () => {
    const now = Date.parse('2026-12-17T08:00:00Z');
    const apiResponse = {
      generatedAt: now,
      forecasts: [
        {
          indicator: 'gdp' as const,
          latestPeriod: 'Q3/2026',
          targetPeriod: 'Q4/2026',
          latestValue: 6.35,
          forecast: 6.35,
          model: 'last' as const,
          baselineMae: 0.44,
          modelMae: 0.31,
          evaluationCount: 12,
          stale: false,
          underperformed: false,
        },
        {
          indicator: 'cpi' as const,
          latestPeriod: 'T11/2026',
          targetPeriod: 'T12/2026',
          latestValue: 4.32,
          forecast: 4.4,
          model: 'mean4' as const,
          baselineMae: 0.3,
          modelMae: 0.18,
          evaluationCount: 24,
          stale: false,
          underperformed: false,
        },
      ],
    };

    vi.stubGlobal(
      'fetch',
      vi.fn(async () => ({
        ok: true,
        status: 200,
        json: async () => apiResponse,
      })),
    );

    const markets = makeBaseMarkets(now, {
      quotes: [
        {
          symbol: 'USD/VND',
          name: 'USD/VND',
          group: 'fx',
          price: 26_450,
          changePercent24h: 0.25,
          observedAt: now,
          updatedAt: now,
          source: 'Vietcombank',
        },
      ],
      vnFuel: [
        {
          code: 'RON95_III',
          name: 'Xăng RON 95-III',
          zone1Vnd: 21_300,
          changeVnd: 520,
          unit: 'đ/lít',
          source: 'Petrolimex',
          updatedAt: now,
        },
      ],
      vnMacroPulse: {
        manufacturingPmi: 51.8,
        iipYoyPct: 9.6,
        fieldMeta: {
          manufacturingPmi: { source: 'S&P Global', period: 'T11/2026', fetchedAt: now },
          iipYoyPct: { source: 'WiChart', period: 'T11/2026', fetchedAt: now },
        },
        updatedAt: now,
      },
    });

    const portWatch = makePortWatch(now, 10.6);
    const news: NewsItem[] = [
      {
        id: 'ev-1',
        title: 'Liên Bộ điều chỉnh tăng giá xăng RON95 thêm 520 đồng/lít',
        source: 'Tuổi Trẻ',
        category: 'vietnam',
        publishedAt: now - 3_600_000,
        url: 'https://tuoitre.vn/tang-gia-xang-ron95',
        corroborationCount: 5,
        sentimentScore: -0.55,
        impactTags: ['cpi_fuel'],
      },
    ];
    const verification: ForecastVerificationSummary = {
      updatedAt: now,
      totalRecorded: 4,
      totalEvaluated: 2,
      byDomain: {
        vn_cpi: {
          domain: 'vn_cpi',
          kind: 'continuous',
          evaluatedCount: 2,
          pendingCount: 1,
          modelMae: 0.16,
          baselineMae: 0.29,
          beatsBaseline: true,
          hitRatePct: 100,
        },
      },
    };

    const container = document.createElement('div');
    document.body.appendChild(container);
    const root = createRoot(container);
    try {
      // 1. Standalone Full Forecard rendering check
      await act(async () => {
        root.render(
          <VietnamForecastSection
            now={now}
            markets={markets}
            portWatch={portWatch}
            news={news}
            forecastVerification={verification}
          />,
        );
      });

      expect(container.textContent).toContain('GDP Thực Quý');
      expect(container.textContent).toContain('CPI Tháng');
      expect(container.textContent).toContain('Ước tính xuất khẩu 30 ngày');
      expect(container.textContent).toContain('Khả năng CPI > 4,5%');
      expect(container.textContent).toContain('Khả năng GDP ≥ 6,5%');
      expect(container.textContent).toContain('Động lực Nhân quả');
      expect(container.textContent).toContain('Bằng chứng tin gốc');
      expect(container.textContent).toContain('5 nguồn');
      const evidenceLink = container.querySelector('a[href="https://tuoitre.vn/tang-gia-xang-ron95"]');
      expect(evidenceLink).not.toBeNull();

      // 2. MarketsMacroTab overview mounts Compact Forecard Strip and jumps to macro_risk on click
      vi.useFakeTimers();
      vi.setSystemTime(now);
      await act(async () => {
        root.render(
          <MarketsMacroTab
            markets={markets}
            predictions={[]}
            regimeHistory={[]}
            portWatch={portWatch}
            news={news}
            forecastVerification={verification}
            vessels={[]}
            geopolitics={[]}
            priceFlashes={{}}
            streamConnected={true}
            translateVi={true}
          />,
        );
      });

      expect(container.textContent).toContain('Dự báo GDP');
      expect(container.textContent).toContain('Dự báo CPI');
      expect(container.textContent).toContain('Ước tính xuất khẩu');

      const jumpMacroBtn = container.querySelector(
        '[data-testid="forecard-jump-macro-risk"]',
      ) as HTMLButtonElement | null;
      expect(jumpMacroBtn).not.toBeNull();

      await act(async () => {
        jumpMacroBtn!.click();
      });

      // Now in macro_risk workspace showing Full Forecard with causal drivers & evidence links
      expect(container.textContent).toContain('GDP Thực Quý');
      expect(container.textContent).toContain('Động lực Nhân quả');
      expect(container.textContent).toContain('Bằng chứng tin gốc');
    } finally {
      vi.useRealTimers();
      await act(async () => root.unmount());
      container.remove();
    }
  });
});
