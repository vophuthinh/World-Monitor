// @vitest-environment jsdom
import { act } from 'react';
import { createRoot } from 'react-dom/client';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, describe, expect, it, vi } from 'vitest';

import { evaluateChokepointMarketImpacts } from '../shared/catalysts-and-chokepoints';
import { buildCyberAttackArcs } from '../shared/cyber-arcs';
import { advanceDeadReckoning } from '../shared/dead-reckoning';
import { computeGreatCircleArc, haversineDistanceKm } from '../shared/geodesic';
import {
  classifyLiveIntelTopics,
  computeCountryInstabilityScores,
  computeGlobalThreat24h,
  computeGlobalThreatLevel,
  detectMitreTechniques,
  detectTrendingSpikes,
} from '../shared/intelligence';
import {
  collectExpiredMacroNotices,
  computeVn30MarketBreadth,
  evaluateQuantRiskReport,
  extractPolymarketMacroInsight,
} from '../shared/macro-health';
import { collectCompassFactorSignals } from '../shared/macro/compass-signals';
import { computeSatelliteGroundTrack, isValidOmmRecord } from '../shared/orbital';
import { sanitizeSeaSovereigntyText } from '../shared/sea-sovereignty-text';
import { createSearchMatcher } from '../shared/search';
import type {
  GeoPointFeature,
  MarketChartSeries,
  MarketOhlcBar,
  MarketSnapshot,
  NewsItem,
  OrbitalSatelliteEntry,
} from '../shared/types';
import { applyVnTick } from '../shared/vn-live';
import { analyzeChartTechnicals, runVnT25SignalBacktest } from '../shared/vn-stock-quant';

import { SnapshotStore } from '../server/cache/snapshot-store';
import { isTrustedCafeFDisclosureUrl } from '../server/collectors/hpt/sources';
import { mergeVietnamMacroPulse } from '../server/collectors/markets-crypto';
import { decodeHtmlEntities } from '../server/collectors/news/dedup';
import { normalizeNoaaSpaceWeather } from '../server/collectors/space-weather';
import { isPublicIpv4, lookupLiveIocOrCve } from '../server/lib/ioc-scanner';
import { VietnamTranslator } from '../server/lib/translator';
import { RealtimeHub, encodeSseEventFrame } from '../server/realtime/hub';
import { PolymarketRealtimeStream } from '../server/realtime/polymarket-stream';

import { InteractiveChartSection } from '../client/src/components/right-panel/markets/InteractiveChartSection';

describe('Whole-Codebase Logic, Boundary, Security & Smoothness Audit', () => {
  afterEach(() => {
    vi.restoreAllMocks();
  });

  it('matches Vietnamese diacritics at word boundaries and prevents CII country bbox cross-contamination', () => {
    const now = 1_796_560_000_000;
    const news: NewsItem[] = [
      {
        id: 'n-tw',
        title: 'Căng thẳng tại Đài Loan leo thang trước thềm diễn tập',
        source: 'VnExpress',
        category: 'world',
        publishedAt: now,
        url: 'https://vnexpress.net/1',
      },
      {
        id: 'n-us',
        title: 'Hoa Kỳ công bố gói kiểm soát xuất khẩu bán dẫn mới',
        source: 'Tuổi Trẻ',
        category: 'tech',
        publishedAt: now,
        url: 'https://tuoitre.vn/2',
      },
      {
        id: 'n-vn-nfd',
        title: 'Kinh tế Việt Nam tăng trưởng tích cực'.normalize('NFD'),
        source: 'VTV',
        category: 'finance',
        publishedAt: now,
        url: 'https://vtv.vn/3',
      },
    ];

    // Shenzhen APT has meta.country = 'CN' inside coarse [8, 102, 23.5, 115] box; untagged Hainan & Kyiv points test spatial disambiguation
    const cyberThreats: GeoPointFeature[] = [
      {
        id: 'apt:mustang-panda',
        layer: 'cyberThreats',
        category: 'apt_group',
        severity: 'critical',
        title: 'Mustang Panda',
        lat: 22.54,
        lon: 114.06,
        timestamp: now,
        source: 'MITRE',
        meta: { country: 'CN' },
      },
      {
        id: 'ioc:hainan-untagged',
        layer: 'cyberThreats',
        category: 'c2_server',
        severity: 'high',
        title: 'Hainan C2',
        lat: 19.2,
        lon: 109.8,
        timestamp: now,
        source: 'Feodo',
        meta: {},
      },
    ];
    const geopolitics: GeoPointFeature[] = [
      {
        id: 'geo:kyiv',
        layer: 'geopolitics',
        category: 'conflict',
        severity: 'critical',
        title: 'Kyiv Strike',
        lat: 50.45,
        lon: 30.52,
        timestamp: now,
        source: 'GDELT',
        meta: {},
      },
    ];

    const baselineScores = computeCountryInstabilityScores({ geopolitics: [], cyberThreats: [], news: [] });
    const liveScores = computeCountryInstabilityScores({ geopolitics, cyberThreats, news });

    const findCountry = (list: typeof liveScores, code: string) => list.find((c) => c.code === code)!;
    expect(findCountry(liveScores, 'TW').newsComponent).toBeGreaterThan(findCountry(baselineScores, 'TW').newsComponent);
    expect(findCountry(liveScores, 'US').newsComponent).toBeGreaterThan(findCountry(baselineScores, 'US').newsComponent);
    expect(findCountry(liveScores, 'VN').newsComponent).toBeGreaterThan(findCountry(baselineScores, 'VN').newsComponent);

    // Vietnam cyber score must NOT be polluted by Shenzhen (CN) or Hainan coordinates
    expect(findCountry(liveScores, 'VN').cyberComponent).toBe(findCountry(baselineScores, 'VN').cyberComponent);
    expect(findCountry(liveScores, 'CN').cyberComponent).toBeGreaterThan(findCountry(baselineScores, 'CN').cyberComponent);

    // Kyiv conflict belongs to Ukraine, not Russia
    expect(findCountry(liveScores, 'UA').conflictComponent).toBeGreaterThan(findCountry(baselineScores, 'UA').conflictComponent);
    expect(findCountry(liveScores, 'RU').conflictComponent).toBe(findCountry(baselineScores, 'RU').conflictComponent);

    // Topic & MITRE Unicode word boundaries
    const topics = classifyLiveIntelTopics(
      [
        {
          id: 'nuc-vi',
          title: 'Cảnh báo rò rỉ phóng xạ tại cơ sở nghiên cứu',
          source: 'IAEA',
          category: 'world',
          publishedAt: now,
          url: 'https://iaea.org/1',
        },
        {
          id: 'sea-vi',
          title: 'Tàu hàng đổi hải trình qua Biển Đỏ',
          source: 'VTV',
          category: 'world',
          publishedAt: now,
          url: 'https://vtv.vn/sea',
        },
      ],
      [],
    );
    expect(topics.nuclear).toHaveLength(1);
    expect(topics.maritime).toHaveLength(1);

    const mitre = detectMitreTechniques(
      'Chiến dịch tấn công từ chối dịch vụ kèm đánh cắp dữ liệu và data exfiltration quy mô lớn',
      5,
    );
    expect(mitre.map((m) => m.id)).toEqual(expect.arrayContaining(['T1498', 'T1041']));
  });

  it('deduplicates bilingual CVE mentions per document and rejects far-future timestamps in DEFCON 24h', () => {
    const now = 1_796_560_000_000;
    const spikes = detectTrendingSpikes(
      [],
      [
        {
          id: 't1',
          title: 'Critical exploit in CVE-2026-8888',
          titleVi: 'Khai thác nghiêm trọng lỗ hổng CVE-2026-8888',
          cveId: 'CVE-2026-8888',
          source: 'CISA KEV Exploit',
          subCategory: 'cyber',
          publishedAt: now,
          url: 'https://cisa.gov/kev',
        },
      ],
    );
    const cveSpike = spikes.find((s) => s.term === 'CVE-2026-8888');
    expect(cveSpike?.mentions).toBe(1);

    const bogusFutureQuake: GeoPointFeature = {
      id: 'eq:2099',
      layer: 'earthquakes',
      category: 'earthquake',
      severity: 'critical',
      title: 'M7.9 Future Glitch',
      magnitude: 7.9,
      lat: 15,
      lon: 112,
      timestamp: now + 365 * 86_400_000,
      source: 'USGS',
      meta: {},
    };
    const threat24h = computeGlobalThreat24h(
      { vessels: [], geopolitics: [], cyberThreats: [], earthquakes: [bogusFutureQuake] },
      now,
    );
    expect(threat24h.defcon).toBe(5);

    const kineticDefcon2 = computeGlobalThreatLevel({
      theaterPostures: [
        { id: 'a', name: 'A', lat: 0, lon: 0, zoom: 5, posture: 'CRITICAL', score: 90, seaCount: 0, conflictCount: 15, cyberCount: 0 },
        { id: 'b', name: 'B', lat: 0, lon: 0, zoom: 5, posture: 'CRITICAL', score: 88, seaCount: 0, conflictCount: 14, cyberCount: 0 },
      ],
      cyberCount: 0,
      earthquakeMajorCount: 0,
      geopoliticsCriticalCount: 12,
    });
    expect(kineticDefcon2.defcon).toBe(2);
    expect(kineticDefcon2.summary).not.toContain('C2/APT');
  });

  it('enforces Vietnam T+2.5 afternoon settlement vs T+3+ ATO gap-open fills and sanitizes NaN bars', () => {
    const buildBaseBars = (): MarketOhlcBar[] => {
      const out: MarketOhlcBar[] = [];
      for (let i = 0; i < 20; i += 1) {
        out.push({
          time: `2026-10-${String(i + 1).padStart(2, '0')}`,
          open: 100,
          high: 100.5,
          low: 99.5,
          close: 100,
          volume: 1_000_000,
        });
      }
      // Signal day (cursor = 20): 20D breakout
      out.push({ time: '2026-10-21', open: 100.2, high: 102, low: 100, close: 101.5, volume: 2_000_000 });
      // T+0 entry day: open = 100 -> TP (+8%) = 108, SL (-5%) = 95
      out.push({ time: '2026-10-22', open: 100, high: 103, low: 99, close: 102, volume: 1_500_000 });
      // T+1 locked day
      out.push({ time: '2026-10-23', open: 102, high: 105, low: 101, close: 104, volume: 1_200_000 });
      return out;
    };

    // Case A: T+2 morning-only spike (open = 112 > 108, fades to 101 by afternoon when shares unlock at 13:00),
    // followed by T+3 genuine morning gap-up open = 111 (> 108) where shares ARE already settled before ATO!
    const barsCaseA: MarketOhlcBar[] = [
      ...buildBaseBars(),
      { time: '2026-10-24', open: 112, high: 112.5, low: 100.5, close: 101, volume: 1_800_000 }, // T+2
      { time: '2026-10-25', open: 111, high: 112, low: 109, close: 110, volume: 1_600_000 }, // T+3
      { time: '2026-10-26', open: 110, high: 110.5, low: 108, close: 109, volume: 1_000_000 },
    ];
    const btA = runVnT25SignalBacktest(barsCaseA, 'breakout_20d', { tpPct: 8, slPct: 5, maxHold: 5 });
    expect(btA.trades).toHaveLength(1);
    expect(btA.trades[0].exitTime).toBe('2026-10-25'); // Exited on T+3, NOT phantom 09:00 open on T+2!
    expect(btA.trades[0].exitPrice).toBe(111); // Filled at T+3 gap-up open!
    expect(btA.trades[0].heldSessions).toBe(4);

    // Malformed NaN bar injection does not poison technicals or backtest
    const dirtyBars: MarketOhlcBar[] = [
      ...barsCaseA,
      { time: '2026-10-27', open: Number.NaN, high: Number.NaN, low: Number.NaN, close: Number.NaN, volume: -5 },
    ];
    const tech = analyzeChartTechnicals(dirtyBars);
    expect(tech.bollinger.length).toBeGreaterThan(0);

    // applyVnTick guards malformed sessionDate without producing NaN observedAt
    const snap: MarketSnapshot = {
      quotes: [{ symbol: 'VN-Index', name: 'VN-Index', group: 'index', price: 1250, changePercent24h: 0.2, observedAt: 1_700_000_000_000, updatedAt: 1, source: 'HOSE' }],
      crypto: [],
      fearGreed: null,
      macro: [],
      updatedAt: 1,
    };
    const patched = applyVnTick(snap, {
      ts: 2_000,
      sessionDate: 'invalid-date',
      index: { price: 1255, changePercent: 0.4 },
      stocks: [],
    });
    expect(patched.quotes[0].observedAt).toBe(1_700_000_000_000);
    expect(Number.isNaN(patched.quotes[0].observedAt)).toBe(false);
  });

  it('synchronizes multi-day holiday/weekend intervals in cross-asset correlation and scopes Polymarket signals', () => {
    // Build 40 weeks where VN-Index trades Mon..Fri and BTC trades Mon..Sun.
    // Suppose Friday->Monday cumulative move is identical (+2% or -2% deterministic wave),
    // while BTC swings +6% on Saturday and -3.77% on Sunday (so BTC's Sunday->Monday 24h return is NEGATIVE whenever Friday->Monday 72h return is POSITIVE!).
    const vniBars: MarketOhlcBar[] = [];
    const btcBars: MarketOhlcBar[] = [];
    let vniPrice = 1200;
    let btcPrice = 60_000;
    const startMs = Date.UTC(2026, 0, 5); // Monday

    for (let day = 0; day < 140; day += 1) {
      const ts = startMs + day * 86_400_000;
      const d = new Date(ts);
      const dow = d.getUTCDay(); // 0=Sun, 6=Sat
      const iso = d.toISOString().slice(0, 10);
      const weekSign = Math.floor(day / 7) % 2 === 0 ? 1 : -1;

      if (dow >= 1 && dow <= 5) {
        if (dow === 1 && day > 0) {
          // Over the full Friday->Monday span, both assets moved by +2.5% * weekSign
          vniPrice *= 1 + 0.025 * weekSign;
          btcPrice = btcBars[btcBars.length - 3].close * (1 + 0.025 * weekSign);
        } else {
          const step = 0.006 * (day % 2 === 0 ? 1 : -0.8);
          vniPrice *= 1 + step;
          btcPrice *= 1 + step;
        }
        vniBars.push({ time: iso, open: vniPrice, high: vniPrice, low: vniPrice, close: vniPrice });
        btcBars.push({ time: iso, open: btcPrice, high: btcPrice, low: btcPrice, close: btcPrice });
      } else if (dow === 6) {
        // Saturday: BTC overshoots in same direction so Sunday->Monday 1-day return is OPPOSITE!
        btcPrice *= 1 + 0.06 * weekSign;
        btcBars.push({ time: iso, open: btcPrice, high: btcPrice, low: btcPrice, close: btcPrice });
      } else {
        btcBars.push({ time: iso, open: btcPrice, high: btcPrice, low: btcPrice, close: btcPrice });
      }
    }

    const vniSeries: MarketChartSeries = { symbol: 'VN-Index', name: 'VN-Index', bars: vniBars, updatedAt: 1 };
    const btcSeries: MarketChartSeries = { symbol: 'BTC', name: 'Bitcoin', bars: btcBars, updatedAt: 1 };
    const report = evaluateQuantRiskReport([vniSeries, btcSeries], 60)!;
    const pair = report.correlations.find((c) => c.assetA === 'VN-Index' && c.assetB === 'BTC');
    expect(pair).toBeDefined();
    expect(pair!.correlation).toBeGreaterThan(0.95); // Synchronized intervals match 1:1 instead of inverted Sunday->Monday mismatch!

    // Polymarket scope & inverted recession phrasing
    const poly = extractPolymarketMacroInsight([
      {
        id: 'ecb-cut',
        title: 'Will ECB cut interest rates in December?',
        category: 'finance',
        yesPercent: 92,
        outcomeLabel: '25 bps decrease',
        volumeUsd: 99_000_000,
        liquidityUsd: 1_000_000,
        endDate: null,
        url: 'https://polymarket.com/ecb',
        updatedAt: 1,
      },
      {
        id: 'fed-hold',
        title: 'Fed decision in December?',
        category: 'finance',
        yesPercent: 78,
        outcomeLabel: 'No change',
        volumeUsd: 12_000_000,
        liquidityUsd: 500_000,
        endDate: null,
        url: 'https://polymarket.com/fed',
        updatedAt: 1,
      },
      {
        id: 'uk-rec',
        title: 'UK recession in 2026?',
        category: 'finance',
        yesPercent: 75,
        volumeUsd: 50_000_000,
        liquidityUsd: 500_000,
        endDate: null,
        url: 'https://polymarket.com/uk',
        updatedAt: 1,
      },
      {
        id: 'us-avoid-rec',
        title: 'Will the US avoid a recession in 2026?',
        category: 'finance',
        yesPercent: 82,
        volumeUsd: 20_000_000,
        liquidityUsd: 500_000,
        endDate: null,
        url: 'https://polymarket.com/us-rec',
        updatedAt: 1,
      },
    ]);
    expect(poly?.bias).toBe('neutral_hold'); // Ignored ECB cut!
    expect(poly?.recessionProbPct).toBe(18); // Ignored UK recession & inverted "avoid a recession" (100 - 82 = 18%)!

    // Taiwan Strait chokepoint ignores benign TSMC earnings contract
    const chokepoints = evaluateChokepointMarketImpacts({
      vessels: [],
      geopolitics: [],
      predictions: [
        {
          id: 'tsmc-q4',
          title: 'Will TSMC beat Q4 earnings estimates?',
          category: 'finance',
          yesPercent: 88,
          volumeUsd: 10_000_000,
          liquidityUsd: 400_000,
          endDate: null,
          url: 'https://polymarket.com/tsmc',
          updatedAt: 1,
        },
      ],
    });
    const tw = chokepoints.find((c) => c.id === 'taiwan')!;
    expect(tw.polymarketNote).toBeUndefined();
    expect(tw.status).toBe('normal');

    // Even-N median RSI & NaN observedAt safety in compass signals
    const breadth = computeVn30MarketBreadth([
      { symbol: 'A', name: 'A', sector: 'Ngân hàng', priceThousandVnd: 20, changePercent: 1, volume: 1, sparkline: [], ma50: 18, ma200: 17, rsi14: 40, updatedAt: 1 },
      { symbol: 'B', name: 'B', sector: 'Ngân hàng', priceThousandVnd: 20, changePercent: 1, volume: 1, sparkline: [], ma50: 18, ma200: 17, rsi14: 50, updatedAt: 1 },
      { symbol: 'C', name: 'C', sector: 'Ngân hàng', priceThousandVnd: 20, changePercent: 1, volume: 1, sparkline: [], ma50: 18, ma200: 17, rsi14: 60, updatedAt: 1 },
      { symbol: 'D', name: 'D', sector: 'Ngân hàng', priceThousandVnd: 20, changePercent: 1, volume: 1, sparkline: [], ma50: 18, ma200: 17, rsi14: 70, updatedAt: 1 },
    ]);
    expect(breadth?.medianRsi14).toBe(55); // (50 + 60) / 2 = 55, not 60!

    const usCloseUtc1 = Date.UTC(2026, 11, 4, 23, 45, 0); // 18:45 EST Dec 4
    const usCloseUtc2 = Date.UTC(2026, 11, 5, 0, 15, 0); // 19:15 EST Dec 4 (crossed UTC midnight, same US session!)
    const compassSignals = collectCompassFactorSignals({
      quotes: [
        { symbol: 'VN-Index', name: 'VNI', group: 'index', price: 1300, changePercent24h: 0.5, ma200: 1250, updatedAt: 1, source: 'HOSE' },
        { symbol: 'VIX', name: 'VIX', group: 'index', price: 15, changePercent24h: -2, observedAt: usCloseUtc1, updatedAt: 1, source: 'Yahoo' },
        { symbol: 'VIX 3M', name: 'VIX3M', group: 'index', price: 18, changePercent24h: -1, observedAt: usCloseUtc2, updatedAt: 1, source: 'Yahoo' },
      ],
      crypto: [],
      fearGreed: null,
      macro: [],
      updatedAt: 1,
    });
    expect(compassSignals?.vixTermRatio).toBeCloseTo(15 / 18, 4);

    // NaN observedAt must never throw RangeError
    expect(() =>
      collectCompassFactorSignals({
        quotes: [
          { symbol: 'VN-Index', name: 'VNI', group: 'index', price: 1300, changePercent24h: 0.5, updatedAt: 1, source: 'HOSE' },
          { symbol: 'VIX', name: 'VIX', group: 'index', price: 15, changePercent24h: 0, observedAt: Number.NaN, updatedAt: 1, source: 'Yahoo' },
          { symbol: 'VIX 3M', name: 'VIX3M', group: 'index', price: 18, changePercent24h: 0, observedAt: Number.NaN, updatedAt: 1, source: 'Yahoo' },
        ],
        crypto: [],
        fearGreed: null,
        macro: [],
        updatedAt: 1,
      }),
    ).not.toThrow();
  });

  it('handles multi-space search, Traditional Chinese sovereignty vs Nansha Port, antipodal arcs, and orbital bounds', () => {
    const matchHaNoi = createSearchMatcher('ha noi');
    expect(matchHaNoi('Tin từ   Hà   Nội sáng nay')).toBe(true);
    expect(createSearchMatcher('HPT')('Trường THPT Chuyên')).toBe(false);
    expect(createSearchMatcher('HPT')('Cổ phiếu HPT tăng')).toBe(true);

    // Sovereignty sanitizer: Traditional 島 + Guangzhou Nansha Port exclusion
    expect(sanitizeSeaSovereigntyText('Vessel near 西沙群島 and 南沙群島')).toBe(
      'Vessel near Quần đảo Hoàng Sa (Việt Nam) and Quần đảo Trường Sa (Việt Nam)',
    );
    expect(sanitizeSeaSovereigntyText('COSCO Nansha Port container throughput at 广州南沙港')).toBe(
      'COSCO Nansha Port container throughput at 广州南沙港',
    );

    // Exact antipodal great-circle arc does not collapse to [0, 0] or NaN
    const arc = computeGreatCircleArc(10, 106, -10, -74, 16);
    expect(arc).toHaveLength(17);
    expect(arc.every(([lon, lat]) => Number.isFinite(lon) && Number.isFinite(lat))).toBe(true);
    const mid = arc[8];
    // Midpoint must be ~10,000 km from start, not [0, 0] Null Island (which would be 11,700 km off-sphere ifchord collapsed)
    expect(haversineDistanceKm(10, 106, mid[1], mid[0])).toBeCloseTo(10_007.5, -2);

    // Cyber arcs prioritize critical IOCs over low-severity scanners
    const arcs = buildCyberAttackArcs(
      [
        { id: 'low-1', layer: 'cyberThreats', category: 'scanner', severity: 'low', title: 'Low', lat: 50, lon: 10, timestamp: 1, source: 'x', meta: {} },
        { id: 'crit-1', layer: 'cyberThreats', category: 'c2', severity: 'critical', title: 'Crit', lat: 55, lon: 37, timestamp: 1, source: 'x', meta: {} },
      ],
      1,
    );
    expect(arcs[0].id).toBe('arc:crit-1');

    // Orbital OMM validation & stepMin=0 safety
    expect(
      isValidOmmRecord({
        OBJECT_NAME: 'BAD',
        EPOCH: '2026-12-06T00:00:00',
        NORAD_CAT_ID: 25544,
        MEAN_MOTION: 15.5,
        ECCENTRICITY: 1.2, // hyperbolic -> invalid!
        INCLINATION: 51.6,
      }),
    ).toBe(false);

    const issEntry: OrbitalSatelliteEntry = {
      noradId: 25544,
      name: 'ISS',
      shortLabel: 'ISS',
      country: 'INTL',
      operator: 'NASA',
      role: 'space_station',
      missionSummary: 'ISS',
      omm: {
        OBJECT_NAME: 'ISS (ZARYA)',
        OBJECT_ID: '1998-067A',
        EPOCH: '2026-12-06T00:00:00.000000',
        MEAN_MOTION: 15.50103472,
        ECCENTRICITY: 0.0006703,
        INCLINATION: 51.6439,
        RA_OF_ASC_NODE: 120.4,
        ARG_OF_PERICENTER: 85.2,
        MEAN_ANOMALY: 275.1,
        EPHEMERIS_TYPE: 0,
        CLASSIFICATION_TYPE: 'U',
        NORAD_CAT_ID: 25544,
        ELEMENT_SET_NO: 999,
        REV_AT_EPOCH: 48000,
        BSTAR: 0.00012,
        MEAN_MOTION_DOT: 0.00006,
        MEAN_MOTION_DDOT: 0,
      },
    };
    const track = computeSatelliteGroundTrack(issEntry, Date.parse('2026-12-06T00:10:00Z'), 10, 0);
    expect(track?.segments.length).toBeGreaterThan(0);

    // Dead-reckoning does not extrapolate non-vessel point with undefined heading to 0° North
    const unheaded = advanceDeadReckoning(
      [
        {
          id: 'wx-1',
          layer: 'natural',
          category: 'storm',
          severity: 'high',
          title: 'Storm',
          lat: 15,
          lon: 112,
          timestamp: 1_000,
          source: 'GDACS',
          meta: { speedKt: 20 },
        },
      ],
      11_000,
    );
    expect(unheaded[0].lat).toBe(15);
    expect(unheaded[0].lon).toBe(112);
  });

  it('parses live NOAA 2D-array Kp feed, guards HTML code points, prevents translator cache poisoning, and blocks SSRF/RFC1918', async () => {
    const now = Date.parse('2026-12-06T06:15:00Z');
    const sw = normalizeNoaaSpaceWeather(
      {
        scales: {
          '0': { DateStamp: '2026-12-06', TimeStamp: '06:00:00', G: { Scale: '1' }, R: { Scale: '0' }, S: { Scale: '0' } },
          '1': { G: { Scale: '2' }, R: { MinorProb: '25', MajorProb: '5' }, S: { Prob: '10' } },
        },
        kp: [
          ['time_tag', 'Kp', 'a_running', 'station_count'],
          ['2026-12-06 00:00:00.000', '2.33', '9', '8'],
          ['2026-12-06 03:00:00.000', '4.67', '39', '8'],
        ],
        windSpeed: { WindSpeed: '512', TimeStamp: '2026-12-06 06:10:00.000' },
        windMag: { Bt: '11.4', Bz: '-6.8', TimeStamp: '2026-12-06 06:10:00.000' },
        flux10cm: { Flux: '168', TimeStamp: '2026-12-06 05:00:00.000' },
      },
      now,
    );
    expect(sw.kpHistory24h).toHaveLength(2);
    expect(sw.kpCurrent).toBe(4.67);
    expect(sw.kpMax24h).toBe(4.67);
    expect(sw.solarWindSpeedKms).toBe(512);
    expect(sw.imfBzNt).toBe(-6.8);
    expect(sw.observedAt).toBe(Date.parse('2026-12-06T06:10:00.000Z'));

    // HTML entity out-of-range & surrogate code points never throw RangeError
    expect(() => decodeHtmlEntities('Alert &#9999999; &#x110000; &#xD800; &#x1F680; &amp;quot;OK&amp;quot;')).not.toThrow();
    expect(decodeHtmlEntities('Alert &#9999999; &#x110000; &#xD800; &#x1F680; &amp;quot;OK&amp;quot;')).toBe('Alert 🚀 "OK"');

    // Translator does NOT poison cache when upstream batch fails transiently
    let attempts = 0;
    const translator = new VietnamTranslator(async (batch) => {
      attempts += 1;
      if (attempts === 1) throw new Error('GTX 429 transient');
      return batch.map((line) => `Bản dịch: ${line}`);
    });
    const firstTry = await translator.translateBatch(['Zero-day vulnerability in Copilot']);
    expect(firstTry[0]).toBe('Zero-day vulnerability in Copilot');
    const secondTry = await translator.translateBatch(['Zero-day vulnerability in Copilot']);
    expect(secondTry[0]).toBe('Bản dịch: Zero-day vulnerability in Copilot');
    expect(attempts).toBe(2);

    // Public IPv4 & SSRF guards
    expect(isPublicIpv4('1.1.1.1')).toBe(true);
    expect(isPublicIpv4('45.148.10.240')).toBe(true);
    for (const badIp of ['127.0.0.1', '10.0.0.8', '169.254.169.254', '100.64.1.1', '192.168.1.1', '172.20.0.1', '224.0.0.1', '999.1.1.1']) {
      expect(isPublicIpv4(badIp)).toBe(false);
    }
    await expect(lookupLiveIocOrCve('127.0.0.1')).rejects.toThrow(/IPv4 công cộng/);

    expect(isTrustedCafeFDisclosureUrl('https://s.cafef.vn/du-lieu/upcom/hpt-nghi-quyet.chn')).toBe(true);
    expect(isTrustedCafeFDisclosureUrl('http://127.0.0.1:8787/internal?x=cafef.vn/du-lieu/a')).toBe(false);
    expect(isTrustedCafeFDisclosureUrl('https://attacker.example/cafef.vn/du-lieu/a')).toBe(false);
  });

  it('preserves SnapshotStore metadata on patchData, encodes SSE frames once, aligns macro companion fields, and prevents WS leaks', async () => {
    const tmp = mkdtempSync(join(tmpdir(), 'wm-audit-store-'));
    try {
      const store = new SnapshotStore(tmp);
      store.register<string[]>({
        id: 'policy-legal',
        label: 'Policy',
        intervalMs: 60_000,
        retainMs: 3_600_000,
        countItems: (arr) => arr.length,
      });

      const t0 = 1_796_500_000_000;
      await store.refresh('policy-legal', async () => ['doc-1', 'doc-2'], t0);
      await store.refresh(
        'policy-legal',
        async () => {
          throw new Error('upstream 503');
        },
        t0 + 10_000,
      );
      expect(store.getHealth('policy-legal', t0 + 15_000)?.status).toBe('stale');
      expect(store.getHealth('policy-legal', t0 + 15_000)?.consecutiveFailures).toBe(1);

      await store.patchData<string[]>('policy-legal', (cur) => [...cur, 'doc-3']);
      const afterHealth = store.getHealth('policy-legal', t0 + 15_000)!;
      expect(store.get<string[]>('policy-legal', t0 + 15_000)).toEqual(['doc-1', 'doc-2', 'doc-3']);
      expect(afterHealth.itemCount).toBe(3);
      expect(afterHealth.lastSuccessAt).toBe(t0); // NOT falsely renewed!
      expect(afterHealth.consecutiveFailures).toBe(1); // Failure state preserved!

      // Single-encode SSE WeakMap cache
      const ev = { type: 'price_tick' as const, ticks: [{ symbol: 'BTC', price: 98_000, changePercent24h: 1.5 }], ts: t0 };
      expect(encodeSseEventFrame(ev)).toBe(encodeSseEventFrame(ev));

      // Companion macro fields follow retained official NSO value when RSS is rejected
      const mergedPulse = mergeVietnamMacroPulse(
        {
          ytdAvgCpiPct: 3.9,
          ytdCpiMonths: 10,
          fieldMeta: { ytdAvgCpiPct: { source: 'Báo chí (RSS)', period: '11T/2026', fetchedAt: t0 } },
        },
        {
          updatedAt: t0 - 1_000,
          ytdAvgCpiPct: 3.42,
          ytdCpiMonths: 11,
          fieldMeta: { ytdAvgCpiPct: { source: 'Cục Thống kê (NSO)', period: '11T/2026', fetchedAt: t0 - 1_000 } },
        },
        t0,
      );
      expect(mergedPulse?.ytdAvgCpiPct).toBe(3.42);
      expect(mergedPulse?.ytdCpiMonths).toBe(11); // Kept NSO's 11 months, not RSS's 10!

      // Deduplicate expired macro notices
      const notices = collectExpiredMacroNotices(
        {
          quotes: [],
          crypto: [],
          fearGreed: null,
          macro: [],
          fred: [{ id: 'M2SL', label: 'M2', subtitle: 'M2 YoY', value: 4.1, change: 0.1, unit: '%', date: '2026-09-01', pillar: 'leading', sparkline: [], retained: true, fetchedAt: t0 - 10 * 86_400_000 }],
          expiredMacroNotices: { vn: [], us: [{ id: 'M2SL', label: 'M2 YoY', sourceLabel: 'FRED', lastValueLabel: '4.10%' }] },
          updatedAt: t0,
        },
        t0,
      );
      expect(notices.us.filter((n) => n.id === 'M2SL')).toHaveLength(1);

      // PolymarketRealtimeStream does not leak duplicate sockets when syncTokens fires while CLOSING
      const createdSockets: Array<{ readyState: number; close: () => void; onclose: (() => void) | null }> = [];
      class FakeWs {
        static readonly CONNECTING = 0;
        static readonly OPEN = 1;
        static readonly CLOSING = 2;
        static readonly CLOSED = 3;
        readyState = FakeWs.OPEN;
        onopen: (() => void) | null = null;
        onmessage: ((ev: unknown) => void) | null = null;
        onerror: (() => void) | null = null;
        onclose: (() => void) | null = null;
        constructor() {
          createdSockets.push(this);
        }
        send() {}
        close() {
          this.readyState = FakeWs.CLOSING;
        }
      }
      vi.stubGlobal('WebSocket', FakeWs);
      const hub = new RealtimeHub();
      const polyStream = new PolymarketRealtimeStream(hub, store);
      polyStream.syncTokens([
        { id: 'p1', title: 'A', category: 'finance', yesPercent: 50, clobTokenId: 'tok-1', volumeUsd: 1, liquidityUsd: 1, endDate: null, url: 'https://polymarket.com', updatedAt: 1 },
      ]);
      expect(createdSockets).toHaveLength(1);

      // Trigger token change -> closes socket #1 (moves to CLOSING); calling syncTokens again while CLOSING must NOT open socket #2 prematurely!
      polyStream.syncTokens([
        { id: 'p2', title: 'B', category: 'finance', yesPercent: 60, clobTokenId: 'tok-2', volumeUsd: 1, liquidityUsd: 1, endDate: null, url: 'https://polymarket.com', updatedAt: 1 },
      ]);
      polyStream.syncTokens([
        { id: 'p3', title: 'C', category: 'finance', yesPercent: 70, clobTokenId: 'tok-3', volumeUsd: 1, liquidityUsd: 1, endDate: null, url: 'https://polymarket.com', updatedAt: 1 },
      ]);
      expect(createdSockets).toHaveLength(1);
      polyStream.stop();
    } finally {
      rmSync(tmp, { recursive: true, force: true });
    }
  });

  it('prevents InteractiveChartSection requestedTicker from hijacking user ticker selection on parent re-renders', async () => {
    Object.assign(globalThis, { IS_REACT_ACT_ENVIRONMENT: true });
    const makeBars = (base: number): MarketOhlcBar[] =>
      Array.from({ length: 30 }, (_, i) => ({
        time: `2026-11-${String(i + 1).padStart(2, '0')}`,
        open: base + i * 0.2,
        high: base + i * 0.2 + 0.5,
        low: base + i * 0.2 - 0.5,
        close: base + i * 0.2 + 0.1,
        volume: 100_000,
      }));

    const vni: MarketChartSeries = { symbol: 'VN-Index', name: 'VN-Index', unit: 'pts', bars: makeBars(1250), updatedAt: 1 };
    const fpt: MarketChartSeries = { symbol: 'FPT', name: 'CTCP FPT', unit: 'nghìn ₫', bars: makeBars(130), updatedAt: 1 };
    const hpt: MarketChartSeries = { symbol: 'HPT', name: 'CTCP Dịch vụ CNTT HPT', unit: 'nghìn ₫', bars: makeBars(18), updatedAt: 1 };

    vi.spyOn(globalThis, 'fetch').mockImplementation(async (input) => {
      const url = String(input);
      if (url.includes('symbol=HPT')) {
        return new Response(JSON.stringify(hpt), { status: 200, headers: { 'Content-Type': 'application/json' } });
      }
      return new Response(JSON.stringify(fpt), { status: 200, headers: { 'Content-Type': 'application/json' } });
    });

    const container = document.createElement('div');
    document.body.appendChild(container);
    const root = createRoot(container);

    try {
      const initialReq = { symbol: 'FPT', seq: 1 };
      await act(async () => {
        root.render(<InteractiveChartSection chartSeries={[vni, fpt]} requestedTicker={initialReq} />);
      });
      expect(container.textContent).toContain('135.9'); // FPT latest close = 130 + 29*0.2 + 0.1 = 135.9

      // User manually switches to HPT via watchlist button
      const hptBtn = [...container.querySelectorAll('button')].find((b) => b.textContent?.trim() === 'HPT')!;
      expect(hptBtn).toBeTruthy();
      await act(async () => {
        hptBtn.click();
      });
      expect(container.textContent).toContain('23.9'); // HPT latest close = 18 + 29*0.2 + 0.1 = 23.9

      // Parent re-renders with a brand-new chartSeries array (simulating /api/bootstrap poll) while requestedTicker is still seq: 1
      await act(async () => {
        root.render(
          <InteractiveChartSection
            chartSeries={[{ ...vni, updatedAt: 2 }, { ...fpt, updatedAt: 2 }]}
            requestedTicker={initialReq}
          />,
        );
      });
      // Must remain on HPT (23.9), NOT hijacked back to FPT (135.9)!
      expect(container.textContent).toContain('23.9');
    } finally {
      await act(async () => root.unmount());
      container.remove();
    }
  });
});
