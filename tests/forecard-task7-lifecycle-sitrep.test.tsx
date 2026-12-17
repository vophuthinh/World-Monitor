// @vitest-environment jsdom
import { execFileSync } from 'node:child_process';
import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { AiSitrepCopilotSection } from '../client/src/components/right-panel/AiSitrepCopilotSection';
import NewsFirehoseTab from '../client/src/components/right-panel/NewsFirehoseTab';
import { SnapshotStore } from '../server/cache/snapshot-store';
import {
  answerMonitorQuestion,
  buildDeterministicSitrep,
  buildMonitorLiveContext,
  generateAiSitrep,
  parseSitrepResponseText,
  resetAiAskRateLimits,
} from '../server/lib/groq-intel';
import type {
  AiBubbleSnapshot,
  AiForecastsSnapshot,
  AiSitrepSnapshot,
  CloudflareRadarSnapshot,
  GeoPointFeature,
  HptCompanyIntelSnapshot,
  MarketSnapshot,
  NewsItem,
  PolicyLegalSnapshot,
  PortWatchSnapshot,
  PredictionItem,
  TechCyberSnapshot,
  VietnamEnvSnapshot,
  WorldAttentionSnapshot,
} from '../shared/types';

const FIXED_NOW = Date.parse('2026-12-17T10:00:00Z');

function seedFullForecardStore(now = FIXED_NOW): SnapshotStore {
  const store = new SnapshotStore('/tmp/wm-forecard-task7-nonexistent');

  // Excluded / hazardous sentinels that MUST NEVER leak into AI prompt context
  store.set(
    'maritime-vessels',
    [
      {
        id: 'ais:1',
        layer: 'vessels',
        title: 'VESSEL_SENTINEL Tàu AIS quanh Biển Đông',
        category: 'vessel',
        severity: 'info',
        lat: 15,
        lon: 112,
        timestamp: now,
        source: 'AIS',
        meta: {},
      },
    ],
    3_600_000,
    1,
    now,
  );

  store.set(
    'gps-outages',
    [
      {
        id: 'gps:1',
        layer: 'gpsOutages',
        title: 'Nhiễu GPS/GNSS: Baltic',
        subtitle: '4/53 máy bay mất độ chính xác',
        category: 'gps_jamming',
        severity: 'high',
        lat: 55,
        lon: 20,
        timestamp: now,
        source: 'GPSJam',
        meta: {},
      },
    ],
    3_600_000,
    1,
    now,
  );

  const portWatch: PortWatchSnapshot = {
    chokepoints: [
      {
        portId: 'chokepoint5',
        portName: 'Malacca Strait',
        nameVi: 'Eo biển Malacca',
        corridorId: 'malacca',
        role: 'corridor',
        latestDate: '2026-12-16',
        latestTotal: 210,
        latestTanker: 65,
        latestContainer: 78,
        latestCapacityDwt: 14_200_000,
        avg7dTotal: 215,
        baseline30dTotal: 242,
        transitDeltaPct: -11.2,
      },
      {
        portId: 'chokepoint6',
        portName: 'Strait of Hormuz',
        nameVi: 'Eo biển Hormuz',
        corridorId: 'hormuz',
        role: 'corridor',
        latestDate: '2026-12-16',
        latestTotal: 112,
        latestTanker: 58,
        latestContainer: 20,
        latestCapacityDwt: 9_800_000,
        avg7dTotal: 115,
        baseline30dTotal: 125,
        transitDeltaPct: -8.0,
      },
    ],
    vnPorts: [
      {
        portId: 'vn-caimep',
        portName: 'Cai Mep',
        nameVi: 'Cái Mép - Thị Vải',
        latestDate: '2026-12-16',
        portCalls7d: 94,
        containerCalls7d: 58,
        tankerCalls7d: 14,
        importTons7d: 1_450_000,
        exportTons7d: 1_920_000,
        totalTradeTons7d: 3_370_000,
        volumeDeltaPct: 9.5,
      },
    ],
    vnTradeNowcast: {
      asOfDate: '2026-12-16',
      portCount: 10,
      portCalls7d: 482,
      importTons7d: 5_240_000,
      exportTons7d: 6_180_000,
      totalTradeTons7d: 11_420_000,
      netExportTons7d: 940_000,
      tradeDeltaPct: 8.4,
    },
    disruptions: [
      {
        id: 'pw-dis-1',
        eventType: 'TC',
        eventName: 'Áp thấp nhiệt đới Tây Bắc Thái Bình Dương',
        alertLevel: 'ORANGE',
        country: 'PH',
        fromDate: now - 86_400_000,
        toDate: null,
        affectedPorts: 4,
      },
    ],
    updatedAt: now,
  };
  store.set('imf-portwatch', portWatch, 3_600_000, 3, now);

  const vnEnv: VietnamEnvSnapshot = {
    locations: [
      {
        id: 'vn-hanoi',
        name: 'Hà Nội',
        region: 'mainland',
        lat: 21.02,
        lon: 105.83,
        tempC: 21,
        windKmh: 12,
        windGustKmh: 19,
        beaufortScale: 2,
        weatherCode: 1,
        weatherLabel: 'Quang mây',
        stormWarning: false,
        usAqi: 92,
        pm25: 31,
      },
    ],
    reservoirs: [
      {
        id: 'evn-hoabinh',
        name: 'Hòa Bình',
        region: 'Tây Bắc Bộ',
        observedLabel: '17/12 09:00',
        usefulStoragePct: 91.2,
        spillwayDischargeM3s: 1650,
        isSpilling: true,
      },
      {
        id: 'evn-sonla',
        name: 'Sơn La',
        region: 'Tây Bắc Bộ',
        observedLabel: '17/12 09:00',
        usefulStoragePct: 85.6,
        spillwayDischargeM3s: 0,
        isSpilling: false,
      },
    ],
    airports: [
      {
        icaoId: 'VVNB',
        name: 'Sân bay Quốc tế Nội Bài (AIRCRAFT_SENTINEL máy bay)',
        flightCategory: 'IFR',
        rawOb: 'VVNB 170930Z 05008KT 2000 BR OVC004 20/19 Q1018',
      },
    ],
    maxSeaGustKmh: 46,
    updatedAt: now,
  };
  store.set('vietnam-env', vnEnv, 3_600_000, 3, now);

  const naturalEvents: GeoPointFeature[] = [
    {
      id: 'jma:2625',
      layer: 'natural',
      title: 'Bão số 10 Pabuk (JMA WPAC)',
      subtitle: 'Gió 95 km/h hướng Nam Biển Đông',
      category: 'severeStorms',
      severity: 'high',
      lat: 11.2,
      lon: 113.5,
      timestamp: now - 1_800_000,
      source: 'JMA Typhoon',
      meta: {},
    },
    {
      id: 'gdacs:tc-101',
      layer: 'natural',
      title: 'Cảnh báo lũ lụt miền Trung Philippines',
      subtitle: 'GDACS Orange Alert',
      category: 'floods',
      severity: 'high',
      lat: 12.5,
      lon: 123.2,
      timestamp: now - 3_600_000,
      source: 'GDACS Disaster Alert',
      meta: {},
    },
    {
      id: 'who:h5n1-2026',
      layer: 'natural',
      title: 'Avian Influenza A(H5N1) — Cambodia',
      subtitle: 'WHO DON · Campuchia',
      category: 'natural',
      severity: 'high',
      lat: 12.57,
      lon: 104.99,
      timestamp: now - 7_200_000,
      source: 'WHO DON',
      meta: {},
    },
  ];
  store.set('natural-events', naturalEvents, 3_600_000, naturalEvents.length, now);

  const worldAttention: WorldAttentionSnapshot = {
    items: [
      {
        id: 'wa-1',
        term: 'Nghị quyết 57 bán dẫn',
        source: 'wikipedia-vi',
        score: 1,
        url: 'https://vi.wikipedia.org/wiki/B%C3%A1n_d%E1%BA%ABn',
        note: '84.200 lượt xem',
      },
      {
        id: 'wa-2',
        term: 'Federal Reserve FOMC',
        source: 'bluesky',
        score: 0.92,
        url: 'https://bsky.app',
      },
      {
        id: 'wa-3',
        term: 'Jerome Powell',
        source: 'gdelt',
        score: 0.88,
        url: 'https://gdeltproject.org',
      },
      {
        id: 'wa-4',
        term: '#CyberSecurity',
        source: 'mastodon',
        score: 0.79,
        url: 'https://mastodon.social/tags/CyberSecurity',
      },
    ],
    updatedAt: now,
  };
  store.set('world-attention', worldAttention, 3_600_000, worldAttention.items.length, now);

  const aiBubble: AiBubbleSnapshot = {
    score: 68,
    band: 'elevated',
    delta: 3,
    asOf: '2026-12-17',
    drivers: [{ name: 'Hyperscaler CapEx', value: 74 }],
    headlines: [],
    updatedAt: now,
  };
  store.set('ai-bubble', aiBubble, 3_600_000, 1, now);

  const aiForecasts: AiForecastsSnapshot = {
    markets: [
      {
        id: 'poly-agi-2027',
        source: 'polymarket',
        title: 'AGI achieved before 2028?',
        titleVi: 'Đạt AGI trước năm 2028?',
        theme: 'agi',
        prob: 0.34,
        volume24h: 185_000,
        url: 'https://polymarket.com/event/agi-2028',
      },
      {
        id: 'kalshi-top-model',
        source: 'kalshi',
        title: 'Top AI model end of 2026',
        titleVi: 'Mô hình AI dẫn đầu cuối 2026',
        theme: 'labs',
        prob: 0.58,
        leader: 'Google Gemini',
        volume24h: 92_000,
        url: 'https://kalshi.com/markets/kxtopmodel',
      },
    ],
    briefs: [],
    updatedAt: now,
  };
  store.set('ai-forecasts', aiForecasts, 3_600_000, 2, now);

  const markets: MarketSnapshot = {
    quotes: [
      {
        symbol: 'VN-Index',
        name: 'VN-Index',
        group: 'index',
        price: 1296.4,
        changePercent24h: 0.85,
        observedAt: now,
        updatedAt: now,
        source: 'HOSE',
      },
      {
        symbol: 'USD/VND',
        name: 'USD/VND',
        group: 'fx',
        price: 25460,
        changePercent24h: -0.1,
        observedAt: now,
        updatedAt: now,
        source: 'VCB',
      },
    ],
    crypto: [],
    fearGreed: null,
    macro: [],
    hoseMicrostructure: {
      indexValue: 1296.4,
      changePercent: 0.85,
      advances: 280,
      declines: 110,
      unchanged: 55,
      ceiling: 12,
      floor: 1,
      matchedValueBillionVnd: 19_500,
      putThroughValueBillionVnd: 2_100,
      totalValueBillionVnd: 21_600,
      foreignBuyBillionVnd: 2_400,
      foreignSellBillionVnd: 1_750,
      foreignNetBillionVnd: 650,
      activeBuyPct: 57.4,
      topForeignNetBuy: [],
      topForeignNetSell: [],
      sectorFlows: [
        {
          id: 'tech_telecom',
          name: 'Công nghệ & Viễn thông',
          tradedValueBillionVnd: 2_400,
          foreignNetBillionVnd: 310,
          changePercentWeighted: 2.15,
          advances: 14,
          declines: 2,
          stockCount: 16,
        },
      ],
      screenerStocks: [
        {
          symbol: 'FPT',
          name: 'CTCP FPT',
          exchange: 'HOSE',
          sector: 'Công nghệ',
          priceThousandVnd: 144.5,
          changePercent: 2.4,
          tradedValueBillionVnd: 1_250,
          foreignNetBillionVnd: 285,
          activeBuyPct: 61.2,
          flowScore: 78,
        },
      ],
      derivatives: {
        vn30Spot: 1362.0,
        vn30ChangePct: 0.95,
        contracts: [
          {
            alias: 'VN30F1M',
            contractCode: 'VN30F2612',
            underlyingSymbol: 'VN30',
            lastTradingDate: '2026-12-24',
            daysToExpiry: 7,
            matchedPrice: 1366.5,
            basisPts: 4.5,
            basisPct: 0.33,
            foreignNetContracts: 1420,
          },
        ],
      },
      updatedAt: now,
      source: 'HOSE',
    },
    updatedAt: now,
  };
  store.set('markets-crypto', markets, 3_600_000, 2, now);

  const news: NewsItem[] = [
    {
      id: 'n-fpt-1',
      title: 'FPT và ngành công nghệ bán dẫn tăng trưởng mạnh nhờ dòng vốn ngoại mua ròng kỷ lục',
      source: 'VnExpress Kinh doanh',
      category: 'finance',
      publishedAt: now - 1_200_000,
      url: 'https://vnexpress.net/fpt-ban-dan.html',
      corroborationCount: 4,
      velocityPerHour: 3.8,
      lifecycle: 'emerging',
      tickers: ['FPT'],
      sectors: ['tech_telecom'],
      sentimentScore: 0.76,
      impactTags: ['semi_ai'],
    },
  ];
  store.set('rss-news', news, 3_600_000, news.length, now);

  const techCyber: TechCyberSnapshot = {
    items: [
      {
        id: 'cisa-kev:CVE-2026-9999',
        title: 'Microsoft Exchange Server Remote Code Execution Vulnerability [Active Ransomware]',
        titleVi: 'Lỗ hổng thực thi mã từ xa Microsoft Exchange Server đang bị khai thác',
        source: 'CISA KEV',
        subCategory: 'cyber',
        severity: 'critical',
        cveId: 'CVE-2026-9999',
        cvssScore: 9.8,
        epssPercent: 84.5,
        inCisaKev: true,
        kevRansomwareUse: true,
        publishedAt: now - 3_600_000,
        url: 'https://www.cisa.gov/known-exploited-vulnerabilities-catalog',
        corroborationCount: 3,
      },
    ],
    infraStatus: [],
    vnPhishingAlerts: [
      {
        id: 'phish-1',
        hostname: 'login-vietcombank-auth.vn',
        defangedUrl: 'hxxps://login-vietcombank-auth[.]vn',
        detectedAt: now - 1_800_000,
      },
    ],
    activeSourceCount: 15,
    updatedAt: now,
  };
  store.set('tech-cyber', techCyber, 3_600_000, 2, now);

  const cfRadar: CloudflareRadarSnapshot = {
    configured: true,
    outages: [],
    anomalies: [],
    bgpHijacks: [],
    bgpLeaks: [],
    vnTelemetry: {
      humanPct: 74,
      botPct: 26,
      l3ProtocolPct: { tcp: 62, udp: 31, icmp: 5, gre: 2 },
      l7AttackOrigins: [],
      l7TargetIndustries: [{ label: 'Banking', labelVi: 'Ngân hàng', sharePct: 28 }],
      aiCrawlers: [],
    },
    vnTopDomains: [],
    updatedAt: now,
  };
  store.set('cloudflare-radar', cfRadar, 3_600_000, 1, now);

  const policy: PolicyLegalSnapshot = {
    items: [
      {
        id: 'pol-nq57-draft',
        title: 'Dự thảo Nghị định quy định chi tiết Luật Dữ liệu và an toàn thông tin mạng theo Nghị quyết 57-NQ/TW',
        docCode: '57-NQ/TW',
        docType: 'du_thao',
        typeBadge: 'Dự thảo',
        sector: 'Chuyển đổi số & ATTT',
        source: 'Cổng TTĐT Chính phủ',
        commentDeadline: now + 10 * 86_400_000,
        commentDeadlineLabel: '27/12/2026',
        pillarResolution: '57',
        publishedAt: now - 7_200_000,
        url: 'https://chinhphu.vn/du-thao-luat-du-lieu',
        highlights: [],
      },
    ],
    activeSourceCount: 6,
    aiSummaryEnabled: false,
    updatedAt: now,
  };
  store.set('policy-legal', policy, 3_600_000, 1, now);

  const hptIntel: HptCompanyIntelSnapshot = {
    stock: {
      symbol: 'HPT',
      exchange: 'UPCoM · HNX',
      companyName: 'CTCP Dịch vụ Công nghệ Tin học HPT',
      priceThousandVnd: 18.6,
      changePercent: 2.2,
      sparkline: [18.1, 18.3, 18.6],
      hqLat: 10.77,
      hqLon: 106.7,
      updatedAt: now,
    },
    items: [
      {
        id: 'hpt-wb-1',
        title: 'HPT trúng gói thầu tích hợp hệ thống bảo mật SIEM & Microsoft Cloud cho khối ngân hàng',
        category: 'bidding_project',
        badge: 'ĐẤU THẦU',
        source: 'World Bank Procurement VN',
        publishedAt: now - 3_600_000,
        url: 'https://projects.worldbank.org/en/projects-operations/procurement/hpt-1',
        sentiment: 'positive',
        aiVerified: true,
      },
    ],
    sourceCount: 5,
    aiSentimentEnabled: true,
    brandRadar: {
      verifiedAssets: [
        { domain: 'hpt.vn', kind: 'verified_asset', riskScore: 0, reasons: [] },
      ],
      suspiciousLookalikes: [],
      scannedCertCount: 24,
      updatedAt: now,
    },
    updatedAt: now,
  };
  store.set('hpt-intel', hptIntel, 3_600_000, 1, now);

  const predictions: PredictionItem[] = [
    {
      id: 'poly-fed-cut',
      title: 'Fed rate cut in January 2027?',
      titleVi: 'Fed hạ lãi suất tháng 1/2027?',
      category: 'finance',
      yesPercent: 64,
      volumeUsd: 4_200_000,
      liquidityUsd: 800_000,
      endDate: '2027-01-29',
      url: 'https://polymarket.com/event/fed-jan-2027',
    },
  ];
  store.set('polymarket', predictions, 3_600_000, 1, now);

  return store;
}

describe('Task 7 — Tin nóng Narrative Lifecycle UI, AI Sitrep 24h-7d Forecard Synthesis & Guardrails', () => {
  let container: HTMLDivElement;
  let root: Root;

  beforeEach(() => {
    Object.assign(globalThis, { IS_REACT_ACT_ENVIRONMENT: true });
    resetAiAskRateLimits();
    container = document.createElement('div');
    document.body.appendChild(container);
    root = createRoot(container);
  });

  afterEach(async () => {
    await act(async () => root.unmount());
    container.remove();
    vi.unstubAllGlobals();
    vi.unstubAllEnvs();
  });

  it('renders narrative lifecycle filter bar, lifecycle/velocity badges, sentiment pills, macro impact tags, and client signal fallback in NewsFirehoseTab', async () => {
    const sampleNews: NewsItem[] = [
      {
        id: 'story-emerging',
        title: 'Mỹ công bố biểu thuế quan mới đối với hàng xuất khẩu khu vực Đông Nam Á',
        source: 'VnExpress',
        category: 'finance',
        streamSource: 'rss',
        publishedAt: FIXED_NOW - 5 * 60_000,
        url: 'https://example.com/emerging',
        corroborationCount: 4,
        velocityPerHour: 4.5,
        lifecycle: 'emerging',
        sentimentScore: -0.68,
        impactTags: ['trade_tariff', 'fx'],
      },
      {
        id: 'story-accelerating',
        title: 'NVIDIA và các trung tâm dữ liệu AI mở rộng đầu tư bán dẫn tại Việt Nam',
        source: 'Tuổi Trẻ',
        category: 'vietnam',
        streamSource: 'rss',
        publishedAt: FIXED_NOW - 20 * 60_000,
        url: 'https://example.com/accelerating',
        corroborationCount: 5,
        velocityPerHour: 3.2,
        lifecycle: 'accelerating',
        sentimentScore: 0.72,
        impactTags: ['semi_ai'],
      },
      {
        id: 'story-peaking',
        title: 'Giá xăng dầu bán lẻ trong nước kỳ điều hành chiều nay giữ ổn định',
        source: 'Báo Công Thương',
        category: 'finance',
        streamSource: 'rss',
        publishedAt: FIXED_NOW - 90 * 60_000,
        url: 'https://example.com/peaking',
        corroborationCount: 7,
        velocityPerHour: 0.3,
        lifecycle: 'peaking',
        sentimentScore: 0.12,
        impactTags: ['cpi_fuel'],
      },
      {
        id: 'story-resurgent',
        title: 'Cảnh báo chiến dịch tấn công mạng nhắm vào lỗ hổng phần mềm doanh nghiệp',
        source: 'VietNamNet',
        category: 'vietnam',
        streamSource: 'rss',
        publishedAt: FIXED_NOW - 120 * 60_000,
        url: 'https://example.com/resurgent',
        corroborationCount: 3,
        velocityPerHour: 2.0,
        lifecycle: 'resurgent',
        sentimentScore: -0.75,
        impactTags: ['cyber_breach', 'policy_reg'],
      },
      {
        id: 'story-client-fallback',
        title: 'Fed hạ lãi suất mạnh giúp lợi nhuận ngân hàng tăng kỷ lục',
        source: 'Thời báo Ngân hàng',
        category: 'finance',
        streamSource: 'rss',
        publishedAt: FIXED_NOW - 150 * 60_000,
        url: 'https://example.com/fallback',
        // Deliberately omit sentimentScore & impactTags to test client classifyHeadlineSignals fallback
      },
    ];

    await act(async () => {
      root.render(
        <NewsFirehoseTab
          news={sampleNews}
          translateVi={false}
          onToggleTranslateVi={vi.fn()}
          jumpPayload={null}
        />,
      );
    });

    // 1. Lifecycle filter pills exist with vector SVG icons (no raw OS emojis)
    const filterLabels = [
      'Mọi vòng đời',
      'Mới nổ',
      'Đang lan',
      'Đạt đỉnh · Bão hòa',
      'Tái bùng phát',
    ];
    for (const label of filterLabels) {
      const btn = [...container.querySelectorAll('button')].find((b) =>
        b.textContent?.includes(label),
      );
      expect(btn, `Expected lifecycle filter pill "${label}"`).toBeDefined();
      expect(btn!.querySelector('svg')).not.toBeNull();
    }

    // 2. Per-article lifecycle & velocity badges
    const text = container.textContent ?? '';
    expect(text).toContain('Mới nổ · 4.5 ng/giờ');
    expect(text).toContain('Đang lan · 3.2 ng/giờ');
    expect(text).toContain('Đạt đỉnh · Đã phản ánh');
    expect(text).toContain('Tái bùng phát');

    // 3. Per-article sentiment polarity pills (|sentimentScore| >= 0.35) & macro impact tag badges
    expect(text).toContain('Tiêu cực');
    expect(text).toContain('Tích cực');
    expect(text).toContain('Thuế quan & XNK');
    expect(text).toContain('Tỷ giá');
    expect(text).toContain('Bán dẫn & AI');
    expect(text).toContain('Xăng dầu & CPI');
    expect(text).toContain('An ninh mạng');
    expect(text).toContain('Chính sách');
    expect(text).toContain('Lãi suất'); // From client fallback article!

    // Neutral article (|0.12| < 0.35) must NOT render Tích cực or Tiêu cực
    const articles = [...container.querySelectorAll('article')];
    const peakingArticle = articles.find((a) =>
      a.textContent?.includes('Giá xăng dầu bán lẻ trong nước'),
    );
    expect(peakingArticle).toBeDefined();
    expect(peakingArticle!.textContent).toContain('Đạt đỉnh · Đã phản ánh');
    expect(peakingArticle!.textContent).not.toContain('Tích cực');
    expect(peakingArticle!.textContent).not.toContain('Tiêu cực');

    // Client fallback article must compute positive sentiment & rates tag automatically
    const fallbackArticle = articles.find((a) =>
      a.textContent?.includes('Fed hạ lãi suất mạnh'),
    );
    expect(fallbackArticle).toBeDefined();
    expect(fallbackArticle!.textContent).toContain('Tích cực');
    expect(fallbackArticle!.textContent).toContain('Lãi suất');

    // 4. Clicking lifecycle filter pills narrows visible articles accurately
    const clickLifecycle = async (label: string) => {
      const btn = [...container.querySelectorAll('button')].find((b) =>
        b.textContent?.includes(label),
      );
      expect(btn).toBeDefined();
      await act(async () => {
        btn!.click();
      });
    };

    await clickLifecycle('Mới nổ');
    expect(container.querySelectorAll('article')).toHaveLength(1);
    expect(container.querySelector('article')?.textContent).toContain('biểu thuế quan mới');

    await clickLifecycle('Đang lan');
    expect(container.querySelectorAll('article')).toHaveLength(1);
    expect(container.querySelector('article')?.textContent).toContain('trung tâm dữ liệu AI');

    await clickLifecycle('Đạt đỉnh · Bão hòa');
    expect(container.querySelectorAll('article')).toHaveLength(1);
    expect(container.querySelector('article')?.textContent).toContain('Giá xăng dầu bán lẻ');

    await clickLifecycle('Tái bùng phát');
    expect(container.querySelectorAll('article')).toHaveLength(1);
    expect(container.querySelector('article')?.textContent).toContain('chiến dịch tấn công mạng');

    // Jump payload resets active lifecycle filter back to 'all'
    await act(async () => {
      root.render(
        <NewsFirehoseTab
          news={sampleNews}
          translateVi={false}
          onToggleTranslateVi={vi.fn()}
          jumpPayload={{ seq: 99, query: 'NVIDIA' }}
        />,
      );
    });
    expect(container.querySelectorAll('article')).toHaveLength(1);
    expect(container.querySelector('article')?.textContent).toContain('NVIDIA');

    await act(async () => {
      root.render(
        <NewsFirehoseTab
          news={sampleNews}
          translateVi={false}
          onToggleTranslateVi={vi.fn()}
          jumpPayload={{ seq: 100, query: '' }}
        />,
      );
    });
    expect(container.querySelectorAll('article')).toHaveLength(5);
  });

  it('enriches buildMonitorLiveContext with PortWatch, EVN reservoirs, natural disasters/WHO DON, World Attention, AI Bubble/Forecasts, and Quantitative Forecards while strictly excluding aviation/AIS terms', () => {
    const store = seedFullForecardStore(FIXED_NOW);
    const context = buildMonitorLiveContext(store, FIXED_NOW);

    // 1. Strict exclusion regex from existing security tests + aviation guard
    expect(context).not.toMatch(
      /AIRCRAFT_SENTINEL|VESSEL_SENTINEL|Máy bay QS|Tàu AIS|DEFCON|máy bay|sân bay/i,
    );

    // 2. Previously omitted collectors now present with grounded figures
    expect(context).toContain('[THƯƠNG MẠI CẢNG BIỂN PORTWATCH]');
    expect(context).toMatch(/lượt cập cảng|lượt qua eo biển/);
    expect(context).toContain('+8.4%');
    expect(context).toContain('Eo biển Malacca');

    expect(context).toContain('[HỒ THỦY ĐIỆN EVN]');
    expect(context).toContain('2 hồ');
    expect(context).toContain('88.4%');
    expect(context).toContain('Hòa Bình');

    expect(context).toContain('[THIÊN TAI & DỊCH TỄ]');
    expect(context).toContain('Pabuk');
    expect(context).toContain('GDACS');
    expect(context).toContain('H5N1');

    expect(context).toContain('[TÂM ĐIỂM CHÚ Ý THẾ GIỚI]');
    expect(context).toContain('Nghị quyết 57 bán dẫn');
    expect(context).toContain('Jerome Powell');

    expect(context).toContain('[DỰ BÁO AI ĐA SÀN & AI BUBBLE]');
    expect(context).toContain('68/100');
    expect(context).toContain('34%');

    // 3. Quantitative Forecards synthesis line covering all 5 Forecard builders
    expect(context).toContain('[TỔNG HỢP FORECARD ĐỊNH LƯỢNG]');
    expect(context).toContain('CVE-2026-9999');
    expect(context).toContain('FPT');
  });

  it('keeps Sitrep bullets strictly at length 6 while extracting LLM [TRIỂN VỌNG 24H-7D] outlooks and deterministically backfilling forecastOutlooks', async () => {
    const liveNow = Date.now();
    const store = seedFullForecardStore(liveNow);

    // 1. Keyless deterministic Sitrep includes 6 bullets + 3-4 quantitative forecastOutlooks
    const det = buildDeterministicSitrep(store, liveNow);
    expect(det.bullets).toHaveLength(6);
    expect(det.forecastOutlooks).toBeDefined();
    expect(det.forecastOutlooks!.length).toBeGreaterThanOrEqual(3);
    expect(det.forecastOutlooks!.length).toBeLessThanOrEqual(4);
    expect(JSON.stringify(det)).not.toMatch(
      /AIRCRAFT_SENTINEL|VESSEL_SENTINEL|Máy bay QS|Tàu AIS|DEFCON|máy bay/i,
    );

    // 2. parseSitrepResponseText extracts [TRIỂN VỌNG 24H-7D] into forecastOutlooks without inflating bullets past 6
    const rawLlm = [
      'HEADLINE: Tổng hợp thị trường và an ninh mạng Việt Nam.',
      '- [TIN NỔI BẬT] FPT dẫn dắt nhóm công nghệ.',
      '- [THỊ TRƯỜNG & VÀNG SJC] VN-Index tăng điểm.',
      '- [CHÍNH SÁCH] Dự thảo Luật Dữ liệu theo NQ 57-NQ/TW đang mở lấy ý kiến.',
      '- [THỜI TIẾT & MÔI TRƯỜNG] Bão Pabuk trên Biển Đông, hồ Hòa Bình mở cửa xả tràn.',
      '- [CÔNG NGHỆ] CISA cảnh báo lỗ hổng CVE-2026-9999 trên Microsoft Exchange. HPT trúng thầu mới.',
      '- [HPT] Cổ phiếu HPT giao dịch tích cực.',
      '- [TRIỂN VỌNG 24H-7D] 72h | Hàng hải & Thiên tai | 48% | Bão Pabuk kết hợp lưu lượng qua Eo biển Malacca giảm 11.2% gây rủi ro chậm lịch tàu Cái Mép. | Đường đi bão JMA & lưu lượng xả hồ Hòa Bình',
      '- [TRIỂN VỌNG 24H-7D] 5 phiên | Chứng khoán & Vĩ mô | 66% | Nhóm Công nghệ (FPT) hút vốn ngoại +650 tỷ đồng cùng VN30F1M basis dương +4.5 điểm ủng hộ xu hướng tăng chọn lọc. | Basis VN30F1M & tỷ giá USD/VND',
      '- [TRIỂN VỌNG 24H-7D] 7 ngày | An ninh mạng VN | 92% | Lỗ hổng CVE-2026-9999 (EPSS 84.5%, CISA KEV) đe dọa trực tiếp máy chủ Exchange khối ngân hàng & doanh nghiệp VN. | Bản vá MSRC/VNCERT & cảnh báo PhishStats .vn',
    ].join('\n');

    const parsed = parseSitrepResponseText(rawLlm);

    // A percent inside the prose is not a confidence score
    const prose = parseSitrepResponseText(
      '- [TRIỂN VỌNG 24H-7D] 72h | Dầu khí | Giá dầu có thể tăng 5% nếu eo biển đóng cửa kéo dài.',
    );
    expect(prose.forecastOutlooks[0]?.confidencePct).toBeUndefined();
    expect(parsed.bullets).toHaveLength(6);
    expect(parsed.forecastOutlooks).toHaveLength(3);
    expect(parsed.forecastOutlooks[0]).toMatchObject({
      horizon: '72h',
      domain: 'Hàng hải & Thiên tai',
      confidencePct: 48,
    });
    expect(parsed.forecastOutlooks[0]?.triggerToWatch).toContain('JMA');

    // 3. generateAiSitrep preserves 6 grounded bullets (incl. anti-hallucination market guard & dropHptSentences) + forecastOutlooks
    vi.stubEnv('GROQ_API_KEY', 'test-groq-key');
    vi.stubEnv('GEMINI_API_KEY', '');
    let callCount = 0;
    const fetchMock = vi.fn(async (_url: RequestInfo | URL, _init?: RequestInit) => {
      callCount += 1;
      if (callCount === 1) {
        return new Response(
          JSON.stringify({ choices: [{ message: { content: rawLlm } }] }),
          { status: 200, headers: { 'Content-Type': 'application/json' } },
        );
      }
      // Second call returns 6 bullets with ZERO outlook lines -> must backfill deterministically!
      const noOutlookLlm = rawLlm
        .split('\n')
        .filter((l) => !l.includes('TRIỂN VỌNG'))
        .join('\n');
      return new Response(
        JSON.stringify({ choices: [{ message: { content: noOutlookLlm } }] }),
        { status: 200, headers: { 'Content-Type': 'application/json' } },
      );
    });
    vi.stubGlobal('fetch', fetchMock);

    const sitrepWithLlmOutlooks = await generateAiSitrep(store, true);
    expect(sitrepWithLlmOutlooks.provider).toBe('groq-lpu');
    expect(sitrepWithLlmOutlooks.bullets).toHaveLength(6);
    expect(sitrepWithLlmOutlooks.bullets[1]?.text).toContain('VN-Index 1,296.4');
    expect(sitrepWithLlmOutlooks.bullets[4]?.text).not.toContain('HPT');
    expect(sitrepWithLlmOutlooks.forecastOutlooks).toBeDefined();
    expect(sitrepWithLlmOutlooks.forecastOutlooks!.length).toBeGreaterThanOrEqual(3);
    // Forecard numbers lead; the model's unverified score is never passed through
    expect(sitrepWithLlmOutlooks.forecastOutlooks!.some((o) => o.prediction.includes('Pabuk') && o.confidencePct !== undefined)).toBe(false);

    // Backfill path when LLM omits [TRIỂN VỌNG 24H-7D]
    const sitrepBackfilled = await generateAiSitrep(store, true);
    expect(sitrepBackfilled.bullets).toHaveLength(6);
    expect(sitrepBackfilled.forecastOutlooks).toBeDefined();
    expect(sitrepBackfilled.forecastOutlooks!.length).toBeGreaterThanOrEqual(3);

    // 4. Copilot Q&A (answerMonitorQuestion) receives Quantitative Forecard context in prompt
    const qaFetchMock = vi.fn(async (_url: RequestInfo | URL, _init?: RequestInit) =>
      new Response(
        JSON.stringify({
          choices: [
            {
              message: {
                content:
                  'Lỗ hổng nguy hiểm nhất tuần này là CVE-2026-9999 (EPSS 84.5%, CISA KEV) trên Microsoft Exchange.',
              },
            },
          ],
        }),
        { status: 200, headers: { 'Content-Type': 'application/json' } },
      ),
    );
    vi.stubGlobal('fetch', qaFetchMock);

    const qaRes = await answerMonitorQuestion(
      'Lỗ hổng CVE nào nguy hiểm nhất cho VN tuần này?',
      store,
      'task7-qa-ip',
    );
    expect(qaRes.provider).toBe('groq-lpu');
    expect(qaRes.answer).toContain('CVE-2026-9999');

    const sentPayload = JSON.parse(String(qaFetchMock.mock.calls[0]?.[1]?.body ?? '{}')) as {
      messages?: Array<{ role: string; content: string }>;
    };
    const userPrompt = sentPayload.messages?.find((m) => m.role === 'user')?.content ?? '';
    expect(userPrompt).toContain('[TỔNG HỢP FORECARD ĐỊNH LƯỢNG]');
    expect(userPrompt).toContain('CVE-2026-9999');
    expect(userPrompt).not.toMatch(
      /AIRCRAFT_SENTINEL|VESSEL_SENTINEL|Máy bay QS|Tàu AIS|DEFCON|máy bay|sân bay/i,
    );
  });

  it('renders Triển vọng & Nhân quả Đa nguồn (24h – 7 Ngày) and forecast quick-ask chips in AiSitrepCopilotSection', async () => {
    const submitAiQuestion = vi.fn(async () => {});
    const sitrep: AiSitrepSnapshot = {
      format: 'daily-v2',
      headline: 'VN-Index +0.85%',
      bullets: [
        { tag: 'TIN NỔI BẬT', text: 'FPT tăng trưởng mạnh (VnExpress)' },
        { tag: 'THỊ TRƯỜNG & VÀNG SJC', text: 'VN-Index 1,296.4 (+0.85%)' },
        { tag: 'CHÍNH SÁCH', text: 'Dự thảo Luật Dữ liệu NQ 57' },
        { tag: 'THỜI TIẾT & MÔI TRƯỜNG', text: 'Hà Nội: 21°C' },
        { tag: 'CÔNG NGHỆ', text: 'Cảnh báo Microsoft Exchange' },
        { tag: 'HPT', text: 'Giá HPT: 18.60 nghìn đồng (+2.20%).' },
      ],
      forecastOutlooks: [
        {
          horizon: '72h',
          domain: 'Hàng hải & Thiên tai',
          confidencePct: 52,
          prediction: 'Bão Pabuk và lưu lượng qua Malacca giảm 11.2% gây áp lực cước tàu nội Á.',
          triggerToWatch: 'Quỹ đạo bão JMA & hồ Hòa Bình xả tràn',
        },
        {
          horizon: '5 phiên',
          domain: 'Chứng khoán & Vĩ mô',
          confidencePct: 68,
          prediction: 'Nhóm Công nghệ & Ngân hàng dẫn dắt dòng tiền khối ngoại +650 tỷ đồng.',
          triggerToWatch: 'Basis VN30F1M +4.5 điểm',
        },
        {
          horizon: '7 ngày',
          domain: 'An ninh mạng VN',
          confidencePct: 91,
          prediction: 'Lỗ hổng CVE-2026-9999 (CISA KEV, EPSS 84.5%) có nguy cơ khai thác thực chiến.',
          triggerToWatch: 'Cảnh báo VNCERT & PhishStats .vn',
        },
        {
          horizon: '30–90 ngày',
          domain: 'Chính sách & Cầu CNTT',
          confidencePct: 74,
          prediction: 'Nghị quyết 57 và hạn góp ý dự thảo Luật Dữ liệu thúc đẩy cầu bảo mật HSOC & Cloud.',
          triggerToWatch: 'Hạn góp ý 27/12/2026',
        },
      ],
      provider: 'groq-lpu',
      model: 'qwen/qwen3.8-27b',
      latencyMs: 410,
      generatedAt: FIXED_NOW - 60_000,
    };

    await act(async () => {
      root.render(
        <AiSitrepCopilotSection
          effectiveSitrep={sitrep}
          sitrepRefreshing={false}
          sitrepError={null}
          refreshAiSitrep={vi.fn(async () => {})}
          askInput=""
          setAskInput={vi.fn()}
          askLoading={false}
          askError={null}
          askReply={null}
          setAskReply={vi.fn()}
          submitAiQuestion={submitAiQuestion}
        />,
      );
    });

    const text = container.textContent ?? '';
    expect(text).toContain('Triển vọng & Nhân quả Đa nguồn (24h – 7 Ngày)');
    expect(text).toContain('72h');
    expect(text).toContain('5 phiên');
    expect(text).toContain('7 ngày');
    expect(text).toContain('30–90 ngày');
    expect(text).toContain('Hàng hải & Thiên tai');
    expect(text).toContain('52/100');
    expect(text).toContain('CVE-2026-9999');
    expect(text).toContain('Quỹ đạo bão JMA & hồ Hòa Bình xả tràn');

    const forecastPrompts = [
      'Dự báo rủi ro 72h tới?',
      'Ngành nào đang hút dòng tiền & tin tốt?',
      'Lỗ hổng CVE nào nguy hiểm nhất cho VN tuần này?',
    ];
    for (const promptText of forecastPrompts) {
      const chip = [...container.querySelectorAll('button')].find(
        (b) => b.textContent === promptText,
      );
      expect(chip, `Expected quick-ask forecast chip "${promptText}"`).toBeDefined();
      await act(async () => {
        chip!.click();
      });
      expect(submitAiQuestion).toHaveBeenCalledWith(promptText);
    }
  });

  it('keeps server/lib/telegram-alerter.ts 100% untouched relative to main and working tree', () => {
    const branchDiff = execFileSync(
      'git',
      ['diff', 'main..HEAD', '--', 'server/lib/telegram-alerter.ts'],
      { encoding: 'utf8' },
    );
    const workingDiff = execFileSync(
      'git',
      ['diff', '--', 'server/lib/telegram-alerter.ts'],
      { encoding: 'utf8' },
    );
    expect(branchDiff.trim()).toBe('');
    expect(workingDiff.trim()).toBe('');
  });
});
