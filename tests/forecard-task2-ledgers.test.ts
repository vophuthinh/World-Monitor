// @vitest-environment jsdom
import { existsSync, mkdtempSync, readFileSync, rmSync, statSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { act, createElement } from 'react';
import { createRoot } from 'react-dom/client';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { useMonitorData } from '../client/src/hooks/useMonitorData';
import { createApp } from '../server/app';
import { CollectorScheduler } from '../server/cache/scheduler';
import { SnapshotStore } from '../server/cache/snapshot-store';
import { buildProductionRuntime } from '../server/index';
import { ForecastVerificationLedger } from '../server/lib/forecast-ledger';
import { RegimeHistoryLedger } from '../server/lib/regime-ledger';
import {
  SignalHistoryLedger,
  computeRollingZScore,
  computeWorkstationDelta,
} from '../server/lib/signal-ledger';
import { RealtimeHub } from '../server/realtime/hub';
import type {
  AiForecastsSnapshot,
  BootstrapResponse,
  LiveFastResponse,
  MarketSnapshot,
  NewsItem,
  PortWatchSnapshot,
  PredictionItem,
  TechCyberSnapshot,
  VietnamEnvSnapshot,
} from '../shared/types';

const HOUR_MS = 3_600_000;
const DAY_MS = 86_400_000;

const tempDirs: string[] = [];

function makeTempCacheDir(): string {
  const dir = mkdtempSync(join(tmpdir(), 'wm-task2-ledgers-'));
  tempDirs.push(dir);
  return dir;
}

function makeRegisteredStore(cacheDir: string): SnapshotStore {
  const store = new SnapshotStore(cacheDir);
  const ids = [
    'markets-crypto',
    'macro-worldbank',
    'polymarket',
    'ai-forecasts',
    'rss-news',
    'tech-cyber',
    'vietnam-env',
    'imf-portwatch',
  ] as const;
  for (const id of ids) {
    store.register({
      id,
      label: id,
      intervalMs: 60_000,
      retainMs: 24 * HOUR_MS,
      countItems: () => 1,
    });
  }
  return store;
}

function makeNewsItem(overrides: Partial<NewsItem> & { id: string; title: string; publishedAt: number }): NewsItem {
  return {
    source: 'VnExpress',
    category: 'finance',
    url: `https://example.com/${overrides.id}`,
    ...overrides,
  };
}

afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
  for (const dir of tempDirs.splice(0)) {
    rmSync(dir, { recursive: true, force: true });
  }
});

describe('Task 2A · computeRollingZScore & SignalHistoryLedger (90-Day Time-Series & Delta Engine)', () => {
  it('computes safe Welford rolling Z-scores with <7 guard, std=0 guard, and [-4, 4] clamping', () => {
    expect(computeRollingZScore(10, [])).toBe(0);
    expect(computeRollingZScore(10, [2, 3, 4, 5, 6, 7])).toBe(0);
    expect(computeRollingZScore(Number.NaN, [1, 2, 3, 4, 5])).toBe(0);

    // Zero variance (including floating-point repeat values)
    expect(computeRollingZScore(5, [5, 5, 5, 5, 5, 5, 5])).toBe(0);
    expect(computeRollingZScore(0.3, [0.3, 0.3, 0.3, 0.3, 0.3, 0.3, 0.3])).toBe(0);
    expect(computeRollingZScore(3, [5, 5, 5, 5, 5, 5, 5])).toBe(0);
    // A flat history (sparse counts) must not turn the first non-zero value into a signal
    expect(computeRollingZScore(1, [0, 0, 0, 0, 0, 0, 0])).toBe(0);
    expect(computeRollingZScore(8, [5, 5, 5, 5, 5, 5, 5])).toBe(0);

    // Normal series & extreme spike clamping
    const zNormal = computeRollingZScore(16, [8, 10, 12, 9, 11, 10, 10]);
    expect(zNormal).toBeGreaterThan(2.5);
    expect(zNormal).toBeLessThanOrEqual(4);

    expect(computeRollingZScore(1000, [10, 11, 9, 10, 10.5, 9.5, 10])).toBe(4);
    expect(computeRollingZScore(-1000, [10, 11, 9, 10, 10.5, 9.5, 10])).toBe(-4);
  });

  it('compacts hourly buckets older than 168h into ICT daily buckets capped at 83 days (90d total) and persists atomically', () => {
    const cacheDir = makeTempCacheDir();
    const store = makeRegisteredStore(cacheDir);
    const ledger = new SignalHistoryLedger(cacheDir);
    const baseNow = Date.UTC(2026, 11, 17, 12, 0, 0);

    // Simulate 100 days of history:
    // - First 93 days at 1 snapshot/day (days -100 .. -8 -> 93 older days, must cap to 83 daily buckets)
    // - Last 7 days at 1 snapshot/hour (168 hours: hours -167 .. 0 -> 168 hourly buckets)
    for (let d = 100; d >= 8; d -= 1) {
      const ts = baseNow - d * DAY_MS;
      ledger.ingestStoreSnapshot(
        store,
        [
          makeNewsItem({
            id: `bank-d-${d}`,
            title: 'Vietcombank hạ lãi suất hỗ trợ tín dụng doanh nghiệp',
            publishedAt: ts - 1_000,
          }),
        ],
        undefined,
        ts,
      );
    }

    for (let h = 167; h >= 0; h -= 1) {
      const ts = baseNow - h * HOUR_MS;
      const newsBatch: NewsItem[] =
        h === 0
          ? Array.from({ length: 9 }, (_, i) =>
              makeNewsItem({
                id: `bank-burst-${i}`,
                title: `Vietcombank và BIDV công bố lợi nhuận tăng trưởng mạnh quý 4 (${i})`,
                publishedAt: ts - i * 60_000,
                lifecycle: i < 2 ? 'emerging' : 'accelerating',
              }),
            )
          : // Every third hour carries 2 stories: a perfectly flat history has no spread, so it yields no Z-score
            Array.from({ length: h % 3 === 0 ? 2 : 1 }, (_, i) =>
              makeNewsItem({
                id: `bank-h-${h}-${i}`,
                title: `Ngân hàng thương mại giữ ổn định thanh khoản liên ngân hàng ${i}`,
                publishedAt: ts - 60_000 - i,
              }),
            );
      ledger.ingestStoreSnapshot(store, newsBatch, undefined, ts);
    }

    ledger.flush();
    const ledgerPath = join(cacheDir, 'signal-ledger.json');
    expect(existsSync(ledgerPath)).toBe(true);

    const counts = ledger.getBucketCounts();
    expect(counts.hourly).toBe(168);
    expect(counts.daily).toBe(83);
    expect(counts.total).toBe(251);

    // Reload from disk and verify deterministic state preservation
    const reloaded = new SignalHistoryLedger(cacheDir);
    expect(reloaded.getBucketCounts()).toEqual({ hourly: 168, daily: 83, total: 251 });

    const snap = reloaded.getLatestSnapshot();
    expect(snap).toBeDefined();
    expect(snap!.bucketCount).toBe(251);

    const bankingPulse = snap!.sectorPulses.find((p) => p.sector === 'banking');
    expect(bankingPulse).toBeDefined();
    expect(bankingPulse!.mentionCount24h).toBe(9);
    expect(bankingPulse!.mentionZScore).toBeGreaterThan(1.5);
    expect(bankingPulse!.netSentiment).toBeGreaterThan(0);
    expect(bankingPulse!.topTickers).toEqual(expect.arrayContaining(['VCB', 'BID']));
    expect(bankingPulse!.emergingStories).toBe(2);
    expect(snap!.impactTagZScores.rates).toBeDefined();
  });

  it('throttles burst disk writes within <30s of the same hour bucket until flush() is called', () => {
    const cacheDir = makeTempCacheDir();
    const store = makeRegisteredStore(cacheDir);
    const ledger = new SignalHistoryLedger(cacheDir);
    const t0 = Date.UTC(2026, 11, 17, 10, 5, 0);

    // First ingest creates the hour bucket and persists immediately
    ledger.ingestStoreSnapshot(store, [], undefined, t0);
    const ledgerPath = join(cacheDir, 'signal-ledger.json');
    const initialRaw = readFileSync(ledgerPath, 'utf8');
    const initialSize = statSync(ledgerPath).size;
    expect(initialSize).toBeGreaterThan(10);

    // Second ingest 2s later in the same hour bucket should stay in RAM without rewriting disk yet
    ledger.ingestStoreSnapshot(
      store,
      [
        makeNewsItem({
          id: 'fpt-ai-1',
          title: 'FPT ký hợp đồng trung tâm dữ liệu AI lớn tại Nhật Bản',
          publishedAt: t0 + 1_000,
          lifecycle: 'emerging',
        }),
      ],
      undefined,
      t0 + 2_000,
    );

    const beforeFlushRaw = readFileSync(ledgerPath, 'utf8');
    expect(beforeFlushRaw).toBe(initialRaw);

    // Explicit flush() persists the latest dirty snapshot immediately
    ledger.flush();
    const afterFlushRaw = readFileSync(ledgerPath, 'utf8');
    expect(afterFlushRaw).not.toBe(initialRaw);

    const reloaded = new SignalHistoryLedger(cacheDir);
    const techPulse = reloaded.getLatestSnapshot()?.sectorPulses.find((p) => p.sector === 'tech_telecom');
    expect(techPulse?.mentionCount24h).toBe(1);
    expect(techPulse?.topTickers).toContain('FPT');
  });

  it('tracks 48h probability shifts (delta6hPct / delta24hPct) without inventing 0 and computes 24h WorkstationDelta', () => {
    const cacheDir = makeTempCacheDir();
    const store = makeRegisteredStore(cacheDir);
    const regimeLedger = new RegimeHistoryLedger(cacheDir);
    const ledger = new SignalHistoryLedger(cacheDir);

    const t0 = Date.UTC(2026, 11, 16, 8, 0, 0); // 24h ago
    const t18 = t0 + 18 * HOUR_MS; // 6h ago
    const t22 = t0 + 22 * HOUR_MS; // 2h ago
    const tNow = t0 + 24 * HOUR_MS; // now

    const makeMarket = (ts: number, vniPrice: number, fxPrice: number, cpiPct: number): MarketSnapshot => ({
      quotes: [
        {
          symbol: 'VN-Index',
          name: 'VN-Index',
          group: 'index',
          price: vniPrice,
          changePercent24h: 0,
          ma50: 1240,
          ma200: 1210,
          peRatio: 13.2,
          observedAt: ts,
          updatedAt: ts,
          source: 'HOSE',
        },
        {
          symbol: 'USD/VND',
          name: 'USD/VND',
          group: 'fx',
          price: fxPrice,
          changePercent24h: 0,
          observedAt: ts,
          updatedAt: ts,
          source: 'VCB',
        },
      ],
      crypto: [],
      fearGreed: null,
      macro: [
        {
          countryCode: 'VNM',
          countryName: 'Việt Nam',
          regionLabel: 'ASEAN',
          isVietnam: true,
          gdpGrowthPct: 6.8,
          gdpGrowthYear: 2025,
          gdpCurrentUsd: null,
          gdpCurrentYear: null,
          cpiInflationPct: cpiPct,
          cpiYear: 2025,
        },
      ],
      vnMacroPulse: {
        monthlyCpiPct: cpiPct,
        quarterlyGdpPct: 7.1,
        interbankRatePct: 4.8,
        vn10yYieldPct: 2.9,
        updatedAt: ts,
        fieldMeta: {
          monthlyCpiPct: { source: 'NSO', period: 'T11/2026', fetchedAt: ts },
          quarterlyGdpPct: { source: 'NSO', period: 'Q3/2026', fetchedAt: ts },
          interbankRatePct: { source: 'SBV', period: '16/12/2026', fetchedAt: ts },
          vn10yYieldPct: { source: 'HNX', period: '16/12/2026', fetchedAt: ts },
        },
      },
      updatedAt: ts,
    });

    // Snapshot 1: t0 (24h ago)
    const m0 = makeMarket(t0, 1250, 25_400, 3.2);
    store.set('markets-crypto', m0, 12 * HOUR_MS, 2, t0);
    store.set<PredictionItem[]>(
      'polymarket',
      [
        {
          id: 'fed-cut-jan',
          title: 'Fed cuts rates in January?',
          category: 'finance',
          yesPercent: 40,
          volumeUsd: 2_000_000,
          liquidityUsd: 500_000,
          endDate: '2027-01-31T00:00:00Z',
          url: 'https://polymarket.com/event/fed-cut-jan',
          updatedAt: t0,
        },
      ],
      12 * HOUR_MS,
      1,
      t0,
    );
    store.set<VietnamEnvSnapshot>(
      'vietnam-env',
      {
        locations: [],
        maxSeaGustKmh: 25,
        reservoirs: [
          { id: 'hoa-binh', name: 'Hòa Bình', region: 'Tây Bắc', observedLabel: '08:00', isSpilling: true },
          { id: 'son-la', name: 'Sơn La', region: 'Tây Bắc', observedLabel: '08:00', isSpilling: false },
        ],
        updatedAt: t0,
      },
      12 * HOUR_MS,
      2,
      t0,
    );
    regimeLedger.recordSnapshot(m0, m0.macro, store.get<PredictionItem[]>('polymarket', t0) ?? [], t0);
    const snap0 = ledger.ingestStoreSnapshot(store, [], regimeLedger, t0);
    // At t0, no historical probability points exist -> delta6hPct & delta24hPct must be omitted!
    expect(snap0.predictionShifts[0]?.delta6hPct).toBeUndefined();
    expect(snap0.predictionShifts[0]?.delta24hPct).toBeUndefined();

    // Snapshot 2: t18 (6h ago) — add Kalshi AI contract & move Polymarket 40% -> 52%
    store.set<PredictionItem[]>(
      'polymarket',
      [
        {
          id: 'fed-cut-jan',
          title: 'Fed cuts rates in January?',
          category: 'finance',
          yesPercent: 52,
          volumeUsd: 2_200_000,
          liquidityUsd: 500_000,
          endDate: '2027-01-31T00:00:00Z',
          url: 'https://polymarket.com/event/fed-cut-jan',
          updatedAt: t18,
        },
      ],
      12 * HOUR_MS,
      1,
      t18,
    );
    store.set<AiForecastsSnapshot>(
      'ai-forecasts',
      {
        markets: [
          {
            id: 'kalshi:kxai-gpt6',
            source: 'kalshi',
            title: 'OpenAI releases GPT-6 before Q3?',
            theme: 'labs',
            prob: 0.3,
            url: 'https://kalshi.com/markets/kxai-gpt6',
          },
        ],
        briefs: [],
        updatedAt: t18,
      },
      12 * HOUR_MS,
      1,
      t18,
    );
    ledger.ingestStoreSnapshot(store, [], regimeLedger, t18);

    // Snapshot 3: t22 (2h ago) — add fresh Manifold contract (only 2h old at tNow!)
    store.set<AiForecastsSnapshot>(
      'ai-forecasts',
      {
        markets: [
          {
            id: 'kalshi:kxai-gpt6',
            source: 'kalshi',
            title: 'OpenAI releases GPT-6 before Q3?',
            theme: 'labs',
            prob: 0.35,
            url: 'https://kalshi.com/markets/kxai-gpt6',
          },
          {
            id: 'manifold:new-contract',
            source: 'manifold',
            title: 'New AI benchmark passed this month?',
            theme: 'agi',
            prob: 0.45,
            url: 'https://manifold.markets/test/new-contract',
          },
        ],
        briefs: [],
        updatedAt: t22,
      },
      12 * HOUR_MS,
      2,
      t22,
    );
    ledger.ingestStoreSnapshot(store, [], regimeLedger, t22);

    // Snapshot 4: tNow
    const mNow = makeMarket(tNow, 1275, 25_654, 4.4);
    store.set('markets-crypto', mNow, 12 * HOUR_MS, 2, tNow);
    store.set<PredictionItem[]>(
      'polymarket',
      [
        {
          id: 'fed-cut-jan',
          title: 'Fed cuts rates in January?',
          category: 'finance',
          yesPercent: 61,
          volumeUsd: 2_800_000,
          liquidityUsd: 550_000,
          endDate: '2027-01-31T00:00:00Z',
          url: 'https://polymarket.com/event/fed-cut-jan',
          updatedAt: tNow,
        },
      ],
      12 * HOUR_MS,
      1,
      tNow,
    );
    store.set<AiForecastsSnapshot>(
      'ai-forecasts',
      {
        markets: [
          {
            id: 'kalshi:kxai-gpt6',
            source: 'kalshi',
            title: 'OpenAI releases GPT-6 before Q3?',
            theme: 'labs',
            prob: 0.44,
            url: 'https://kalshi.com/markets/kxai-gpt6',
          },
          {
            id: 'manifold:new-contract',
            source: 'manifold',
            title: 'New AI benchmark passed this month?',
            theme: 'agi',
            prob: 0.5,
            url: 'https://manifold.markets/test/new-contract',
          },
        ],
        briefs: [],
        updatedAt: tNow,
      },
      12 * HOUR_MS,
      2,
      tNow,
    );
    store.set<VietnamEnvSnapshot>(
      'vietnam-env',
      {
        locations: [],
        maxSeaGustKmh: 30,
        reservoirs: [
          { id: 'hoa-binh', name: 'Hòa Bình', region: 'Tây Bắc', observedLabel: '08:00', isSpilling: true },
          { id: 'son-la', name: 'Sơn La', region: 'Tây Bắc', observedLabel: '08:00', isSpilling: true },
          { id: 'tri-an', name: 'Trị An', region: 'Đông Nam Bộ', observedLabel: '08:00', isSpilling: true },
        ],
        updatedAt: tNow,
      },
      12 * HOUR_MS,
      3,
      tNow,
    );
    store.set<PortWatchSnapshot>(
      'imf-portwatch',
      {
        chokepoints: [],
        vnPorts: [],
        vnTradeNowcast: {
          asOfDate: '2026-12-17',
          portCount: 10,
          portCalls7d: 410,
          importTons7d: 3_100_000,
          exportTons7d: 3_500_000,
          totalTradeTons7d: 6_600_000,
          netExportTons7d: 400_000,
          tradeDeltaPct: 9.4,
        },
        disruptions: [],
        updatedAt: tNow,
      },
      12 * HOUR_MS,
      1,
      tNow,
    );
    store.set<TechCyberSnapshot>(
      'tech-cyber',
      {
        items: [
          {
            id: 'cisa-kev:CVE-2026-1111',
            title: 'CVE-2026-1111: Active exploit',
            source: 'CISA KEV Exploit',
            subCategory: 'cyber',
            cveId: 'CVE-2026-1111',
            publishedAt: tNow - HOUR_MS,
            url: 'https://nvd.nist.gov/vuln/detail/CVE-2026-1111',
          },
          {
            id: 'cisa-kev:CVE-2026-2222',
            title: 'CVE-2026-2222: SharePoint RCE',
            source: 'CISA KEV Exploit',
            subCategory: 'cyber',
            cveId: 'CVE-2026-2222',
            publishedAt: tNow - 2 * HOUR_MS,
            url: 'https://nvd.nist.gov/vuln/detail/CVE-2026-2222',
          },
          {
            id: 'blog:ai-release',
            title: 'Normal AI release post',
            source: 'OpenAI Blog',
            subCategory: 'ai',
            publishedAt: tNow - HOUR_MS,
            url: 'https://openai.com/blog',
          },
        ],
        infraStatus: [],
        activeSourceCount: 10,
        updatedAt: tNow,
      },
      12 * HOUR_MS,
      3,
      tNow,
    );
    regimeLedger.recordSnapshot(mNow, mNow.macro, store.get<PredictionItem[]>('polymarket', tNow) ?? [], tNow);

    const snapNow = ledger.ingestStoreSnapshot(
      store,
      [
        makeNewsItem({
          id: 'em-1',
          title: 'Cảng Cái Mép ghi nhận sản lượng xuất khẩu tăng mạnh',
          publishedAt: tNow - 15 * 60_000,
          lifecycle: 'emerging',
        }),
        makeNewsItem({
          id: 'st-1',
          title: 'Bản tin thị trường thường kỳ',
          publishedAt: tNow - 3 * HOUR_MS,
          lifecycle: 'steady',
        }),
      ],
      regimeLedger,
      tNow,
    );

    const fedShift = snapNow.predictionShifts.find((p) => p.id === 'fed-cut-jan');
    expect(fedShift).toBeDefined();
    expect(fedShift!.currentProbPct).toBe(61);
    expect(fedShift!.delta6hPct).toBe(9); // 52 -> 61
    expect(fedShift!.delta24hPct).toBe(21); // 40 -> 61

    const kalshiShift = snapNow.predictionShifts.find((p) => p.id === 'kalshi:kxai-gpt6');
    expect(kalshiShift).toBeDefined();
    expect(kalshiShift!.currentProbPct).toBe(44);
    expect(kalshiShift!.delta6hPct).toBe(14); // 30 -> 44
    expect(kalshiShift!.delta24hPct).toBeUndefined(); // only 6h old (< 20h)

    const manifoldShift = snapNow.predictionShifts.find((p) => p.id === 'manifold:new-contract');
    expect(manifoldShift).toBeDefined();
    expect(manifoldShift!.currentProbPct).toBe(50);
    expect(manifoldShift!.delta6hPct).toBeUndefined(); // only 2h old (< 5h)
    expect(manifoldShift!.delta24hPct).toBeUndefined();

    // Verify WorkstationDelta24h
    expect(snapNow.delta24h.vnIndexChangePct).toBe(2); // 1250 -> 1275 (+2.0%)
    expect(snapNow.delta24h.usdVndChangePct).toBe(1); // 25400 -> 25654 (+1.0%)
    expect(typeof snapNow.delta24h.compassScoreDelta).toBe('number');
    expect(typeof snapNow.delta24h.vnMacroScoreDelta).toBe('number');
    expect(snapNow.delta24h.portWatchTradeDeltaPct).toBe(9.4);
    expect(snapNow.delta24h.spillingDamCount).toBe(3);
    expect(snapNow.delta24h.newlySpillingDams).toEqual(['Sơn La', 'Trị An']);
    expect(snapNow.delta24h.activeKevCount).toBe(2);
    expect(snapNow.delta24h.emergingStoryCount).toBe(1);

    // Pure helper computeWorkstationDelta export check
    expect(typeof computeWorkstationDelta).toBe('function');

    // Verify 300-contract cap on prediction tracking
    const bulkPredictions: PredictionItem[] = Array.from({ length: 340 }, (_, idx) => ({
      id: `bulk-contract-${idx}`,
      title: `Bulk contract ${idx}`,
      category: 'finance',
      yesPercent: 50,
      volumeUsd: 100_000,
      liquidityUsd: 50_000,
      endDate: null,
      url: `https://polymarket.com/event/bulk-${idx}`,
      updatedAt: tNow + HOUR_MS,
    }));
    store.set('polymarket', bulkPredictions, 12 * HOUR_MS, bulkPredictions.length, tNow + HOUR_MS);
    const bulkSnap = ledger.ingestStoreSnapshot(store, [], regimeLedger, tNow + HOUR_MS);
    expect(bulkSnap.predictionShifts.length).toBeLessThanOrEqual(300);
  });
});

describe('Task 2B · ForecastVerificationLedger (MAE vs Naive Baseline & Brier Score)', () => {
  it('deduplicates pending forecasts keeping earliest issuedAt, omits NaN metrics when evaluatedCount=0, and grades continuous MAE & probability Brier scores', () => {
    const cacheDir = makeTempCacheDir();
    const forecastLedger = new ForecastVerificationLedger(cacheDir);
    const t0 = Date.UTC(2026, 11, 1, 9, 0, 0);
    const horizonDay10 = Date.UTC(2026, 11, 10, 12, 0, 0);

    // Record continuous CPI forecast
    forecastLedger.recordForecast({
      domain: 'vn_cpi',
      targetKey: '2026-12',
      label: 'VN CPI YoY Dec 2026',
      kind: 'continuous',
      issuedAt: t0,
      horizonAt: horizonDay10,
      predicted: 4.3,
      naiveBaseline: 3.9,
    });

    // Attempt overwrite 5 days later for same domain + targetKey + horizon day -> must keep earliest forecast (4.3)!
    forecastLedger.recordForecast({
      domain: 'vn_cpi',
      targetKey: '2026-12',
      label: 'VN CPI YoY Dec 2026 (late overwrite)',
      kind: 'continuous',
      issuedAt: t0 + 5 * DAY_MS,
      horizonAt: horizonDay10 + 2 * HOUR_MS, // same UTC day
      predicted: 4.99,
      naiveBaseline: 4.8,
    });

    // Before resolution: evaluatedCount === 0 -> omit modelMae/brierScore/beatsBaseline/hitRatePct cleanly
    const pendingSummary = forecastLedger.getSummary(t0 + DAY_MS);
    expect(pendingSummary.totalRecorded).toBe(1);
    expect(pendingSummary.totalEvaluated).toBe(0);
    expect(pendingSummary.byDomain.vn_cpi).toEqual({
      domain: 'vn_cpi',
      kind: 'continuous',
      evaluatedCount: 0,
      pendingCount: 1,
    });

    // Before horizonAt with requireHorizonReached=true -> does not resolve prematurely
    expect(forecastLedger.resolveByTarget('vn_cpi', '2026-12', 4.4, horizonDay10 - HOUR_MS, true)).toBe(0);

    // At horizonAt -> resolves against actual 4.4 (|4.3 - 4.4| = 0.10 vs |3.9 - 4.4| = 0.50 -> beats baseline!)
    expect(forecastLedger.resolveByTarget('vn_cpi', '2026-12', 4.4, horizonDay10 + HOUR_MS, true)).toBe(1);

    // Record & resolve 2 probabilistic forecasts
    forecastLedger.recordForecast({
      domain: 'prediction_kalshi',
      targetKey: 'kxfed-dec',
      label: 'Fed holds in Dec',
      kind: 'probability',
      issuedAt: t0,
      horizonAt: horizonDay10,
      predicted: 0.8,
      naiveBaseline: 0.5,
    });
    forecastLedger.recordForecast({
      domain: 'prediction_kalshi',
      targetKey: 'kxai-q4',
      label: 'Frontier model benchmark',
      kind: 'probability',
      issuedAt: t0,
      horizonAt: horizonDay10,
      predicted: 0.2,
      naiveBaseline: 0.5,
    });
    expect(forecastLedger.resolveByTarget('prediction_kalshi', 'kxfed-dec', 1, t0 + 12 * HOUR_MS, false)).toBe(1);
    expect(forecastLedger.resolveByTarget('prediction_kalshi', 'kxai-q4', 0, t0 + 12 * HOUR_MS, false)).toBe(1);

    // Writes are debounced; flush before reading the file back
    forecastLedger.flush();

    // Reload from disk and verify exact MAE & Brier calculations
    const reloaded = new ForecastVerificationLedger(cacheDir);
    const summary = reloaded.getSummary(horizonDay10 + 2 * HOUR_MS);
    expect(summary.totalRecorded).toBe(3);
    expect(summary.totalEvaluated).toBe(3);

    const cpiAcc = summary.byDomain.vn_cpi!;
    expect(cpiAcc.evaluatedCount).toBe(1);
    expect(cpiAcc.pendingCount).toBe(0);
    expect(cpiAcc.modelMae).toBeCloseTo(0.1, 4);
    expect(cpiAcc.baselineMae).toBeCloseTo(0.5, 4);
    expect(cpiAcc.beatsBaseline).toBe(true);
    expect(cpiAcc.hitRatePct).toBe(100);

    const kalshiAcc = summary.byDomain.prediction_kalshi!;
    expect(kalshiAcc.evaluatedCount).toBe(2);
    expect(kalshiAcc.pendingCount).toBe(0);
    // (0.8 - 1)^2 = 0.04, (0.2 - 0)^2 = 0.04 -> mean Brier = 0.04 vs baseline 0.25
    expect(kalshiAcc.brierScore).toBeCloseTo(0.04, 4);
    expect(kalshiAcc.baselineBrier).toBeCloseTo(0.25, 4);
    expect(kalshiAcc.beatsBaseline).toBe(true);
    expect(kalshiAcc.hitRatePct).toBe(100);
  });

  it('auto-records and auto-resolves settling prediction contracts and 5-day VN-Index forecasts via evaluateStoreOutcomes while bounding total records to <= 1500', () => {
    const cacheDir = makeTempCacheDir();
    const store = makeRegisteredStore(cacheDir);
    const forecastLedger = new ForecastVerificationLedger(cacheDir);
    const t0 = Date.UTC(2026, 11, 10, 8, 0, 0);

    store.set<MarketSnapshot>(
      'markets-crypto',
      {
        quotes: [
          {
            symbol: 'VN-Index',
            name: 'VN-Index',
            group: 'index',
            price: 1260,
            changePercent24h: 0.8,
            ma50: 1245,
            observedAt: t0,
            updatedAt: t0,
            source: 'HOSE',
          },
        ],
        crypto: [],
        fearGreed: null,
        macro: [],
        updatedAt: t0,
      },
      12 * HOUR_MS,
      1,
      t0,
    );
    store.set<PredictionItem[]>(
      'polymarket',
      [
        {
          id: 'pm-open-1',
          title: 'Will tariff pause pass?',
          category: 'geopolitics',
          yesPercent: 75,
          volumeUsd: 1_500_000,
          liquidityUsd: 400_000,
          endDate: '2026-12-25T00:00:00Z',
          url: 'https://polymarket.com/event/pm-open-1',
          updatedAt: t0,
        },
        {
          id: 'pm-already-decided',
          title: 'Already 99% settled',
          category: 'finance',
          yesPercent: 99, // Outside [0.06, 0.94] -> must not be recorded as a fresh open test
          volumeUsd: 1_000_000,
          liquidityUsd: 100_000,
          endDate: null,
          url: 'https://polymarket.com/event/pm-already-decided',
          updatedAt: t0,
        },
      ],
      12 * HOUR_MS,
      2,
      t0,
    );
    store.set<AiForecastsSnapshot>(
      'ai-forecasts',
      {
        markets: [
          {
            id: 'manifold:ai-open-1',
            source: 'manifold',
            title: 'Open weight model tops Arena?',
            theme: 'labs',
            prob: 0.25,
            url: 'https://manifold.markets/ai-open-1',
          },
        ],
        briefs: [],
        updatedAt: t0,
      },
      12 * HOUR_MS,
      1,
      t0,
    );

    const sum0 = forecastLedger.evaluateStoreOutcomes(store, t0);
    expect(sum0.byDomain.prediction_polymarket?.pendingCount).toBe(1);
    expect(sum0.byDomain.prediction_manifold?.pendingCount).toBe(1);
    expect(sum0.byDomain.vn_market_5d?.pendingCount).toBe(1);

    // Fast-forward 5 days + 1 hour:
    // - pm-open-1 settles YES at 99% (>= 0.985)
    // - manifold:ai-open-1 settles NO at 1% (<= 0.015)
    // - VN-Index moves from 1260 -> 1272 (resolves expired 5d forecast and records new daily 5d forecast)
    const t5d = t0 + 5 * DAY_MS + HOUR_MS;
    store.set<MarketSnapshot>(
      'markets-crypto',
      {
        quotes: [
          {
            symbol: 'VN-Index',
            name: 'VN-Index',
            group: 'index',
            price: 1272,
            changePercent24h: 0.5,
            ma50: 1250,
            observedAt: t5d,
            updatedAt: t5d,
            source: 'HOSE',
          },
        ],
        crypto: [],
        fearGreed: null,
        macro: [],
        updatedAt: t5d,
      },
      12 * HOUR_MS,
      1,
      t5d,
    );
    store.set<PredictionItem[]>(
      'polymarket',
      [
        {
          id: 'pm-open-1',
          title: 'Will tariff pause pass?',
          category: 'geopolitics',
          yesPercent: 99,
          volumeUsd: 2_000_000,
          liquidityUsd: 400_000,
          endDate: '2026-12-25T00:00:00Z',
          url: 'https://polymarket.com/event/pm-open-1',
          updatedAt: t5d,
        },
      ],
      12 * HOUR_MS,
      1,
      t5d,
    );
    store.set<AiForecastsSnapshot>(
      'ai-forecasts',
      {
        markets: [
          {
            id: 'manifold:ai-open-1',
            source: 'manifold',
            title: 'Open weight model tops Arena?',
            theme: 'labs',
            prob: 0.01,
            url: 'https://manifold.markets/ai-open-1',
          },
        ],
        briefs: [],
        updatedAt: t5d,
      },
      12 * HOUR_MS,
      1,
      t5d,
    );

    const sum5d = forecastLedger.evaluateStoreOutcomes(store, t5d);
    // A price at 99% / 1% before the contract's end date is not a settlement: nothing is scored yet
    expect(sum5d.byDomain.prediction_polymarket?.evaluatedCount).toBe(0);
    expect(sum5d.byDomain.prediction_manifold?.evaluatedCount).toBe(0);

    // After the end dates (polymarket 2026-12-25, manifold fallback t0 + 30d) the extreme price settles them
    const tEnd = t0 + 31 * DAY_MS;
    store.set<PredictionItem[]>(
      'polymarket',
      [
        {
          id: 'pm-open-1',
          title: 'Will tariff pause pass?',
          category: 'geopolitics',
          yesPercent: 99,
          volumeUsd: 2_000_000,
          liquidityUsd: 400_000,
          endDate: '2026-12-25T00:00:00Z',
          url: 'https://polymarket.com/event/pm-open-1',
          updatedAt: tEnd,
        },
      ],
      12 * HOUR_MS,
      1,
      tEnd,
    );
    store.set<AiForecastsSnapshot>(
      'ai-forecasts',
      {
        markets: [
          {
            id: 'manifold:ai-open-1',
            source: 'manifold',
            title: 'Open weight model tops Arena?',
            theme: 'labs',
            prob: 0.01,
            url: 'https://manifold.markets/ai-open-1',
          },
        ],
        briefs: [],
        updatedAt: tEnd,
      },
      12 * HOUR_MS,
      1,
      tEnd,
    );
    const sumEnd = forecastLedger.evaluateStoreOutcomes(store, tEnd);
    expect(sumEnd.byDomain.prediction_polymarket?.evaluatedCount).toBe(1);
    expect(sumEnd.byDomain.prediction_polymarket?.brierScore).toBeCloseTo(0.0625, 4); // (0.75 - 1)^2
    expect(sumEnd.byDomain.prediction_polymarket?.beatsBaseline).toBe(true);
    expect(sumEnd.byDomain.prediction_manifold?.evaluatedCount).toBe(1);
    expect(sumEnd.byDomain.prediction_manifold?.brierScore).toBeCloseTo(0.0625, 4); // (0.25 - 0)^2

    expect(sum5d.byDomain.vn_market_5d?.evaluatedCount).toBe(1);
    expect(sum5d.byDomain.vn_market_5d?.pendingCount).toBe(1); // new daily forecast recorded at t5d
    expect(sum5d.byDomain.vn_market_5d?.beatsBaseline).toBe(true);

    // Verify 1,500 record cap (1,000 evaluated + 500 pending)
    for (let i = 0; i < 1_100; i += 1) {
      const h = t0 + (10 + i) * DAY_MS;
      forecastLedger.recordForecast({
        domain: 'corridor_72h',
        targetKey: `eval-${i}`,
        label: `Eval ${i}`,
        kind: 'probability',
        issuedAt: t0 + i * 1000,
        horizonAt: h,
        predicted: 0.7,
        naiveBaseline: 0.5,
      });
      forecastLedger.resolveByTarget('corridor_72h', `eval-${i}`, 1, h + 1000, false);
    }
    for (let i = 0; i < 600; i += 1) {
      forecastLedger.recordForecast({
        domain: 'cyber_7d',
        targetKey: `pend-${i}`,
        label: `Pend ${i}`,
        kind: 'probability',
        issuedAt: t5d + i * 1000,
        horizonAt: t5d + (30 + i) * DAY_MS,
        predicted: 0.6,
        naiveBaseline: 0.5,
      });
    }

    const capped = forecastLedger.getSummary(t5d + DAY_MS);
    expect(capped.totalEvaluated).toBe(1_000);
    expect(capped.totalRecorded).toBe(1_500);
  });
});

describe('Task 2C · Server API (/api/bootstrap, /api/live-fast) & Client Hook (useMonitorData) Wiring', () => {
  it('stays backward-compatible when createApp omits ledgers and exposes signalIntel & forecastVerification when provided', async () => {
    const cacheDir = makeTempCacheDir();
    const store = makeRegisteredStore(cacheDir);
    const scheduler = new CollectorScheduler(store);
    const hub = new RealtimeHub();
    const now = Date.now();

    // 1. Backward-compatible createApp without ledgers
    const legacyApp = createApp(scheduler, hub);
    const legacyBootRes = await legacyApp.request('http://localhost:8787/api/bootstrap');
    expect(legacyBootRes.status).toBe(200);
    const legacyBoot = (await legacyBootRes.json()) as BootstrapResponse;
    expect(legacyBoot.signalIntel).toBeUndefined();
    expect(legacyBoot.forecastVerification).toBeUndefined();

    // 2. createApp wired with SignalHistoryLedger & ForecastVerificationLedger
    const signalLedger = new SignalHistoryLedger(cacheDir);
    const forecastLedger = new ForecastVerificationLedger(cacheDir);
    signalLedger.ingestStoreSnapshot(
      store,
      [
        makeNewsItem({
          id: 'hpt-cyber-1',
          title: 'Công ty HPT triển khai trung tâm giám sát an ninh mạng HSOC mới',
          publishedAt: now - 5 * 60_000,
          lifecycle: 'emerging',
        }),
      ],
      undefined,
      now,
    );
    forecastLedger.recordForecast({
      domain: 'cyber_7d',
      targetKey: 'CVE-2026-9999',
      label: 'CVE-2026-9999 7d exploit risk',
      kind: 'probability',
      issuedAt: now - DAY_MS,
      horizonAt: now + 6 * DAY_MS,
      predicted: 0.82,
      naiveBaseline: 0.5,
    });

    const wiredApp = createApp(scheduler, hub, {
      signalLedger,
      forecastLedger,
      getSignalIntel: () => signalLedger.getLatestSnapshot(),
      getForecastVerification: () => forecastLedger.getSummary(),
    });

    const bootRes = await wiredApp.request('http://localhost:8787/api/bootstrap');
    expect(bootRes.status).toBe(200);
    const bootJson = (await bootRes.json()) as BootstrapResponse;
    expect(bootJson.signalIntel?.delta24h.emergingStoryCount).toBe(1);
    expect(
      bootJson.signalIntel?.sectorPulses.find((s) => s.sector === 'tech_telecom')?.topTickers,
    ).toContain('HPT');
    expect(bootJson.forecastVerification?.totalRecorded).toBe(1);
    expect(bootJson.forecastVerification?.byDomain.cyber_7d?.pendingCount).toBe(1);

    const fastRes = await wiredApp.request('http://localhost:8787/api/live-fast');
    expect(fastRes.status).toBe(200);
    const fastJson = (await fastRes.json()) as LiveFastResponse;
    expect(fastJson.signalIntel?.delta24h.emergingStoryCount).toBe(1);
    expect(fastJson.forecastVerification?.totalRecorded).toBe(1);
  });

  it('hydrates and updates signalIntel & forecastVerification inside useMonitorData across bootstrap and live-fast polls', async () => {
    Object.assign(globalThis, { IS_REACT_ACT_ENVIRONMENT: true });
    vi.useFakeTimers();
    vi.spyOn(document, 'hidden', 'get').mockReturnValue(false);

    class MockEventSource {
      readyState = 0;
      onopen = null;
      onerror = null;
      onmessage = null;
      close() {}
    }
    vi.stubGlobal('EventSource', MockEventSource);

    const t0 = Date.now();
    const bootPayload: BootstrapResponse = {
      serverTime: t0,
      layers: {
        vessels: [],
        cyberThreats: [],
        gpsOutages: [],
        earthquakes: [],
        natural: [],
        geopolitics: [],
      },
      markets: { quotes: [], crypto: [], fearGreed: null, macro: [], updatedAt: t0 },
      predictions: [],
      news: [],
      health: [],
      signalIntel: {
        updatedAt: t0,
        bucketCount: 12,
        sectorPulses: [],
        impactTagZScores: { rates: 1.4 },
        predictionShifts: [],
        delta24h: {
          spillingDamCount: 1,
          newlySpillingDams: [],
          activeKevCount: 2,
          emergingStoryCount: 3,
        },
      },
      forecastVerification: {
        updatedAt: t0,
        totalRecorded: 4,
        totalEvaluated: 2,
        byDomain: {
          vn_cpi: {
            domain: 'vn_cpi',
            kind: 'continuous',
            evaluatedCount: 2,
            pendingCount: 2,
            modelMae: 0.14,
            baselineMae: 0.31,
            beatsBaseline: true,
            hitRatePct: 100,
          },
        },
      },
    };

    const fastPayload: LiveFastResponse = {
      serverTime: t0 + 60_000,
      quotes: [],
      crypto: [],
      fearGreed: null,
      vnGold: [],
      vn30: [],
      fred: [],
      health: [],
      signalIntel: {
        updatedAt: t0 + 60_000,
        bucketCount: 13,
        sectorPulses: [],
        impactTagZScores: { rates: 2.1 },
        predictionShifts: [],
        delta24h: {
          spillingDamCount: 2,
          newlySpillingDams: ['Sơn La'],
          activeKevCount: 3,
          emergingStoryCount: 5,
        },
      },
      forecastVerification: {
        updatedAt: t0 + 60_000,
        totalRecorded: 5,
        totalEvaluated: 3,
        byDomain: {
          vn_cpi: {
            domain: 'vn_cpi',
            kind: 'continuous',
            evaluatedCount: 3,
            pendingCount: 2,
            modelMae: 0.12,
            baselineMae: 0.3,
            beatsBaseline: true,
            hitRatePct: 100,
          },
        },
      },
    };

    vi.stubGlobal(
      'fetch',
      vi.fn(async (url: string) => {
        if (url.startsWith('/api/live-fast')) {
          return { ok: true, status: 200, json: async () => fastPayload };
        }
        return { ok: true, status: 200, json: async () => bootPayload };
      }),
    );

    let state!: ReturnType<typeof useMonitorData>;
    function Harness() {
      state = useMonitorData();
      return createElement('div');
    }

    const container = document.createElement('div');
    const root = createRoot(container);
    try {
      await act(async () => {
        root.render(createElement(Harness));
      });
      expect(state.data?.signalIntel?.bucketCount).toBe(12);
      expect(state.data?.forecastVerification?.totalEvaluated).toBe(2);

      await act(async () => {
        await vi.advanceTimersByTimeAsync(60_000);
      });
      expect(state.data?.signalIntel?.bucketCount).toBe(13);
      expect(state.data?.signalIntel?.delta24h.newlySpillingDams).toEqual(['Sơn La']);
      expect(state.data?.forecastVerification?.totalEvaluated).toBe(3);
      expect(state.signalIntel?.bucketCount).toBe(13);
      expect(state.forecastVerification?.totalEvaluated).toBe(3);
    } finally {
      await act(async () => {
        root.unmount();
      });
    }
  });

  it('wires signalLedger and forecastLedger inside buildProductionRuntime collector updates', async () => {
    const cacheDir = makeTempCacheDir();
    const runtime = buildProductionRuntime(cacheDir);
    expect(runtime.signalLedger).toBeInstanceOf(SignalHistoryLedger);
    expect(runtime.forecastLedger).toBeInstanceOf(ForecastVerificationLedger);

    const now = Date.now();
    runtime.scheduler.registerCollector<AiForecastsSnapshot>({
      id: 'ai-forecasts',
      label: 'Test AI Forecasts',
      intervalMs: 900_000,
      retainMs: 12 * HOUR_MS,
      countItems: (snap) => snap.markets.length,
      fetcher: async () => ({
        markets: [
          {
            id: 'kalshi:runtime-test',
            source: 'kalshi',
            title: 'Runtime test AI forecast?',
            theme: 'agi',
            prob: 0.65,
            url: 'https://kalshi.com/markets/runtime-test',
          },
        ],
        briefs: [],
        updatedAt: now,
      }),
    });

    await runtime.scheduler.refreshCollector('ai-forecasts');
    expect(
      runtime.signalLedger
        .getLatestSnapshot()
        ?.predictionShifts.find((p) => p.id === 'kalshi:runtime-test')?.currentProbPct,
    ).toBe(65);
    expect(runtime.forecastLedger.getSummary().byDomain.prediction_kalshi?.pendingCount).toBe(1);
  });
});
