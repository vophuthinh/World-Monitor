// @vitest-environment jsdom
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { ForecastVerificationLedger } from '../server/lib/forecast-ledger';
import { ForecastTrackRecordSection } from '../client/src/components/right-panel/ForecastTrackRecordSection';
import {
  WHAT_IF_PRESETS,
  buildDefaultWhatIfInputs,
  runWhatIfMacroStressSimulation,
} from '../shared/what-if-simulator';
import { WhatIfStressSimulatorSection } from '../client/src/components/right-panel/markets/WhatIfStressSimulatorSection';
import type { MarketSnapshot, PortWatchSnapshot, VietnamEnvSnapshot } from '../shared/types';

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

describe('Task 1: ForecastVerificationLedger Track-Record & Calibration UI', () => {
  it('computes 5 calibration probability bins, recentEvaluated, and upcomingPending in getSummary()', () => {
    const dir = mkdtempSync(join(tmpdir(), 'wm-track-record-'));
    try {
      const ledger = new ForecastVerificationLedger(dir);
      const t0 = Date.UTC(2026, 11, 1, 0, 0, 0);

      ledger.recordForecast({
        domain: 'corridor_72h',
        targetKey: 'hormuz:2026-12-01',
        label: 'Gián đoạn hormuz 72h (2026-12-01)',
        kind: 'probability',
        issuedAt: t0,
        horizonAt: t0 + 72 * 3_600_000,
        predicted: 0.15,
        naiveBaseline: 0.2,
      });
      ledger.settleRecord('corridor_72h', 'hormuz:2026-12-01', 0, t0 + 80 * 3_600_000);

      ledger.recordForecast({
        domain: 'prediction_manifold',
        targetKey: 'manifold:agi-2027',
        label: 'OpenAI frontier benchmark pass before Q1',
        kind: 'probability',
        issuedAt: t0 + 3_600_000,
        horizonAt: t0 + 120 * 3_600_000,
        predicted: 0.75,
        naiveBaseline: 0.5,
      });
      ledger.settleRecord('prediction_manifold', 'manifold:agi-2027', 1, t0 + 130 * 3_600_000);

      ledger.recordForecast({
        domain: 'cyber_7d',
        targetKey: 'CVE-2026-9999',
        label: 'CVE-2026-9999 vào CISA KEV trong 7 ngày',
        kind: 'probability',
        issuedAt: t0 + 2 * 3_600_000,
        horizonAt: t0 + 7 * 86_400_000,
        predicted: 0.65,
        naiveBaseline: 0.1,
      });
      ledger.settleRecord('cyber_7d', 'CVE-2026-9999', 0, t0 + 8 * 86_400_000);

      ledger.recordForecast({
        domain: 'vn_market_5d',
        targetKey: 'VN-Index',
        label: 'VN-Index 5-Day Momentum vs Persistence',
        kind: 'continuous',
        issuedAt: t0,
        horizonAt: t0 + 5 * 86_400_000,
        predicted: 1280,
        naiveBaseline: 1265,
      });
      ledger.resolveByTarget('vn_market_5d', 'VN-Index', 1282, t0 + 6 * 86_400_000);

      ledger.recordForecast({
        domain: 'corridor_72h',
        targetKey: 'east-sea:2026-12-18',
        label: 'Gián đoạn east-sea 72h (2026-12-18)',
        kind: 'probability',
        issuedAt: t0 + 15 * 86_400_000,
        horizonAt: t0 + 18 * 86_400_000,
        predicted: 0.28,
        naiveBaseline: 0.2,
      });

      const summary = ledger.getSummary(t0 + 16 * 86_400_000);
      expect(summary.totalRecorded).toBe(5);
      expect(summary.totalEvaluated).toBe(4);
      expect(summary.calibrationBins).toHaveLength(5);

      const bin0_20 = summary.calibrationBins!.find((b) => b.minPct === 0)!;
      expect(bin0_20.count).toBe(1);
      expect(bin0_20.avgPredictedPct).toBeCloseTo(15, 1);
      expect(bin0_20.actualHitRatePct).toBeCloseTo(0, 1);

      const bin60_80 = summary.calibrationBins!.find((b) => b.minPct === 60)!;
      expect(bin60_80.count).toBe(2);
      expect(bin60_80.avgPredictedPct).toBeCloseTo(70, 1);
      expect(bin60_80.actualHitRatePct).toBeCloseTo(50, 1);

      expect(summary.recentEvaluated).toHaveLength(4);
      expect(summary.recentEvaluated![0]!.domain).toBe('cyber_7d');
      expect(summary.recentEvaluated![0]!.beatBaseline).toBe(false);

      const vniAudit = summary.recentEvaluated!.find((r) => r.domain === 'vn_market_5d')!;
      expect(vniAudit.modelError).toBeCloseTo(2, 2);
      expect(vniAudit.baselineError).toBeCloseTo(17, 2);
      expect(vniAudit.beatBaseline).toBe(true);

      expect(summary.upcomingPending).toHaveLength(1);
      expect(summary.upcomingPending![0]!.targetKey).toBe('east-sea:2026-12-18');
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });

  it('renders ForecastTrackRecordSection calibration SVG, domain leaderboard, and resolved/pending switcher', async () => {
    const dir = mkdtempSync(join(tmpdir(), 'wm-track-ui-'));
    try {
      const ledger = new ForecastVerificationLedger(dir);
      const t0 = Date.UTC(2026, 11, 10, 0, 0, 0);
      ledger.recordForecast({
        domain: 'corridor_72h',
        targetKey: 'hormuz:2026-12-10',
        label: 'Gián đoạn hormuz 72h (2026-12-10)',
        kind: 'probability',
        issuedAt: t0,
        horizonAt: t0 + 72 * 3_600_000,
        predicted: 0.22,
        naiveBaseline: 0.2,
      });
      ledger.settleRecord('corridor_72h', 'hormuz:2026-12-10', 0, t0 + 80 * 3_600_000);

      ledger.recordForecast({
        domain: 'cyber_7d',
        targetKey: 'CVE-2026-1111',
        label: 'CVE-2026-1111 vào CISA KEV trong 7 ngày',
        kind: 'probability',
        issuedAt: t0 + 86_400_000,
        horizonAt: t0 + 8 * 86_400_000,
        predicted: 0.42,
        naiveBaseline: 0.1,
      });

      const summary = ledger.getSummary(t0 + 4 * 86_400_000);
      await act(async () => {
        root.render(<ForecastTrackRecordSection verification={summary} />);
      });

      expect(container.textContent).toContain('BẢNG ĐIỂM HẬU KIỂM DỰ BÁO');
      const svg = container.querySelector('svg[aria-label*="Đường cong hiệu chuẩn xác suất"]');
      expect(svg).not.toBeNull();
      expect(container.textContent).toContain('Gián đoạn hormuz 72h (2026-12-10)');

      const pendingBtn = Array.from(container.querySelectorAll('button')).find((b) =>
        b.textContent?.includes('Chờ đối soát'),
      );
      expect(pendingBtn).toBeDefined();
      await act(async () => {
        pendingBtn!.click();
      });
      expect(container.textContent).toContain('CVE-2026-1111 vào CISA KEV trong 7 ngày');
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });
});

function makeBaselineMarketFixture(now: number): {
  markets: MarketSnapshot;
  portWatch: PortWatchSnapshot;
  vietnamEnv: VietnamEnvSnapshot;
} {
  const markets: MarketSnapshot = {
    quotes: [
      {
        symbol: 'VN-Index',
        name: 'VN-Index',
        group: 'index',
        price: 1275,
        changePercent24h: 0.4,
        peRatio: 13.8,
        ma50: 1260,
        ma200: 1235,
        observedAt: now - 3_600_000,
        updatedAt: now,
        source: 'HOSE',
      },
      {
        symbol: 'Brent Crude',
        name: 'Dầu thô Brent',
        group: 'commodity',
        price: 74,
        changePercent24h: 0.2,
        unit: 'USD/bbl',
        observedAt: now - 3_600_000,
        updatedAt: now,
        source: 'Yahoo Finance Chart v8',
      },
      {
        symbol: 'USD/VND',
        name: 'USD/VND',
        group: 'fx',
        price: 25950,
        changePercent24h: 0.05,
        observedAt: now - 3_600_000,
        updatedAt: now,
        source: 'Yahoo Finance Chart v8',
      },
      {
        symbol: 'S&P 500',
        name: 'S&P 500',
        group: 'index',
        price: 6050,
        changePercent24h: 0.3,
        ma200: 5750,
        observedAt: now - 3_600_000,
        updatedAt: now,
        source: 'Yahoo Finance Chart v8',
      },
    ],
    crypto: [],
    fearGreed: { value: 56, classification: 'Greed', updatedAt: now },
    macro: [
      {
        countryCode: 'VNM',
        countryName: 'Việt Nam',
        regionLabel: 'Việt Nam',
        isVietnam: true,
        gdpGrowthPct: 6.8,
        gdpGrowthYear: 2026,
        gdpCurrentUsd: 465e9,
        gdpCurrentYear: 2026,
        cpiInflationPct: 3.6,
        cpiYear: 2026,
      },
    ],
    vnFuel: [
      {
        code: 'RON95-III',
        name: 'Xăng RON 95-III',
        zone1Vnd: 20550,
        changeVnd: 120,
        unit: 'đ/lít',
        source: 'Petrolimex',
        updatedAt: now,
      },
    ],
    vnSbvFxBand: {
      centralRateVnd: 25725,
      ceilingVnd: 27011,
      floorVnd: 24439,
      bandPct: 5,
      commercialSellVnd: 26230,
      effectiveRateVnd: 26230,
      distanceToCeilingVnd: 781,
      distanceToCeilingPct: 2.98,
      upperBandUtilizationPct: 39.3,
      posture: 'comfortable',
      source: 'NHNN / Vietcombank',
      updatedAt: now,
    },
    fred: [
      {
        id: 'DGS10',
        label: 'US 10Y Treasury',
        subtitle: 'Lợi suất TPCP Mỹ 10 năm',
        value: 4.25,
        change: 0,
        unit: '%',
        date: '2026-12-17',
        fetchedAt: now,
        sparkline: [4.2, 4.25],
      },
      {
        id: 'T10Y3M',
        label: '10Y-3M Spread',
        subtitle: 'Độ dốc lợi suất',
        value: 0.15,
        change: 0,
        unit: '%',
        date: '2026-12-17',
        fetchedAt: now,
        sparkline: [0.1, 0.15],
      },
      {
        id: 'BAMLH0A0HYM2',
        label: 'US HY Spread',
        subtitle: 'Chênh lệch tín dụng HY',
        value: 3.1,
        change: 0,
        unit: '%',
        date: '2026-12-17',
        fetchedAt: now,
        sparkline: [3.15, 3.1],
      },
      {
        id: 'WALCL',
        label: 'Fed Balance Sheet',
        subtitle: 'Bảng cân đối Fed',
        value: 6850,
        change: 5,
        delta4w: 15,
        unit: 'B$',
        date: '2026-12-17',
        fetchedAt: now,
        sparkline: [6840, 6850],
      },
    ],
    vnMacroPulse: {
      monthlyCpiPct: 3.65,
      ytdAvgCpiPct: 3.58,
      ytdCpiMonths: 11,
      quarterlyGdpPct: 7.1,
      manufacturingPmi: 51.4,
      iipYoyPct: 8.6,
      interbankRatePct: 4.8,
      vn10yYieldPct: 4.45,
      vcbSellUsdVnd: 26230,
      tradeBalanceBillionUsd: 2.1,
      fieldMeta: {
        monthlyCpiPct: { source: 'NSO', period: 'T11/2026', fetchedAt: now },
        ytdAvgCpiPct: { source: 'NSO', period: '11T/2026', fetchedAt: now },
        quarterlyGdpPct: { source: 'NSO', period: 'Q3/2026', fetchedAt: now },
        manufacturingPmi: { source: 'S&P Global', period: 'T11/2026', fetchedAt: now },
        iipYoyPct: { source: 'NSO', period: 'T11/2026', fetchedAt: now },
        interbankRatePct: { source: 'WiChart', period: '17/12/2026', fetchedAt: now },
        vn10yYieldPct: { source: 'HNX', period: '17/12/2026', fetchedAt: now },
        vcbSellUsdVnd: { source: 'Vietcombank', period: '18/12/2026', fetchedAt: now },
        tradeBalanceBillionUsd: { source: 'Hải quan', period: 'T11/2026', fetchedAt: now },
      },
      updatedAt: now,
    },
    updatedAt: now,
  };

  const portWatch: PortWatchSnapshot = {
    chokepoints: [],
    vnPorts: [],
    vnTradeNowcast: {
      asOfDate: '2026-12-16',
      portCount: 10,
      portCalls7d: 420,
      importTons7d: 3_100_000,
      exportTons7d: 3_400_000,
      totalTradeTons7d: 6_500_000,
      netExportTons7d: 300_000,
      tradeDeltaPct: 4.5,
    },
    disruptions: [],
    updatedAt: now,
  };

  const vietnamEnv: VietnamEnvSnapshot = {
    locations: [],
    reservoirs: [
      {
        id: 'hoa-binh',
        name: 'Hòa Bình',
        region: 'Tây Bắc Bộ',
        observedLabel: '18/12',
        usefulStoragePct: 72,
        isSpilling: false,
      },
      {
        id: 'son-la',
        name: 'Sơn La',
        region: 'Tây Bắc Bộ',
        observedLabel: '18/12',
        usefulStoragePct: 76,
        isSpilling: false,
      },
    ],
    maxSeaGustKmh: 28,
    updatedAt: now,
  };

  return { markets, portWatch, vietnamEnv };
}

describe('Task 2: Interactive What-If Macro & Corridor Stress-Test Simulator', () => {
  it('keeps zero deltas under baseline inputs and computes realistic fuel/CPI/GDP/FX-band/ticker shifts under Hormuz shock', () => {
    const now = Date.UTC(2026, 11, 18, 6, 0, 0);
    const { markets, portWatch, vietnamEnv } = makeBaselineMarketFixture(now);

    const defaults = buildDefaultWhatIfInputs(markets);
    expect(defaults.brentPriceUsd).toBe(74);
    expect(defaults.corridorDropPct).toBe(0);

    const zeroRes = runWhatIfMacroStressSimulation(defaults, {
      now,
      markets,
      portWatch,
      vietnamEnv,
    });
    expect(zeroRes.isStressed).toBe(false);
    expect(zeroRes.ron95DeltaVnd).toBe(0);
    expect(zeroRes.cpiDeltaPp).toBeCloseTo(0, 3);
    expect(zeroRes.gdpDeltaPp).toBeCloseTo(0, 3);

    const hormuzPreset = WHAT_IF_PRESETS.find((p) => p.id === 'hormuz_oil_shock')!;
    const shockedInputs = hormuzPreset.apply(defaults);
    const shocked = runWhatIfMacroStressSimulation(shockedInputs, {
      now,
      markets,
      portWatch,
      vietnamEnv,
    });

    expect(shocked.isStressed).toBe(true);
    expect(shocked.ron95StressedVnd).toBeGreaterThan(zeroRes.ron95BaselineVnd + 3000);
    expect(shocked.cpiDeltaPp).toBeGreaterThan(0.15);
    expect(shocked.cpiProbAboveTargetStressedPct).toBeGreaterThan(
      shocked.cpiProbAboveTargetBaselinePct ?? 0,
    );
    expect(shocked.gdpDeltaPp).toBeLessThan(-0.05);
    expect(shocked.sbvBandUtilizationStressedPct).toBeGreaterThan(
      shocked.sbvBandUtilizationBaselinePct ?? 0,
    );
    expect(shocked.beneficiaries.some((g) => g.tickers.includes('GAS') || g.tickers.includes('PVS'))).toBe(
      true,
    );
    expect(shocked.vulnerable.some((g) => g.tickers.includes('HVN') || g.tickers.includes('VJC'))).toBe(
      true,
    );
  });

  it('renders WhatIfStressSimulatorSection presets, updates stressed outputs, and triggers onPickSymbol', async () => {
    const now = Date.UTC(2026, 11, 18, 6, 0, 0);
    const { markets, portWatch, vietnamEnv } = makeBaselineMarketFixture(now);
    const picked: string[] = [];

    await act(async () => {
      root.render(
        <WhatIfStressSimulatorSection
          now={now}
          markets={markets}
          portWatch={portWatch}
          vietnamEnv={vietnamEnv}
          onPickSymbol={(sym) => picked.push(sym)}
        />,
      );
    });

    expect(container.textContent).toContain('BÀN GIẢ LẬP CÚ SỐC WHAT-IF');

    const hormuzBtn = Array.from(container.querySelectorAll('button')).find((b) =>
      b.textContent?.includes('Phong tỏa Hormuz'),
    );
    expect(hormuzBtn).toBeDefined();
    await act(async () => {
      hormuzBtn!.click();
    });

    expect(container.textContent).toContain('RON 95');
    expect(container.textContent).toContain('GAS');

    const gasChip = Array.from(container.querySelectorAll('button')).find(
      (b) => b.textContent?.trim() === 'GAS',
    );
    expect(gasChip).toBeDefined();
    await act(async () => {
      gasChip!.click();
    });
    expect(picked).toEqual(['GAS']);
  });
});
