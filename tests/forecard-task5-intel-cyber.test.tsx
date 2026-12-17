// @vitest-environment jsdom
import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  LAST_VISIT_CHECKPOINT_KEY,
  buildCorridorEscalationForecard,
  buildDeltaBriefingItems,
} from '../shared/intel-forecard';
import {
  buildCrossVenueAiConsensus,
  buildVietnamCyberForecard,
} from '../shared/cyber-ai-forecard';
import {
  annotateItemsWithCisaKev,
  buildCisaKevLookupMap,
  fetchTechCyberIntelligence,
} from '../server/collectors/tech-cyber-intel';
import { DeltaBriefingSection } from '../client/src/components/right-panel/DeltaBriefingSection';
import { CorridorEscalationForecardSection } from '../client/src/components/right-panel/CorridorEscalationForecardSection';
import { CyberExploitForecardSection } from '../client/src/components/right-panel/CyberExploitForecardSection';
import { AiForecastsSection } from '../client/src/components/right-panel/AiForecastsSection';
import { LiveIntelTab } from '../client/src/components/right-panel/LiveIntelTab';
import TechCyberTab from '../client/src/components/right-panel/TechCyberTab';
import type {
  AiForecastsSnapshot,
  CloudflareRadarSnapshot,
  ForecastVerificationSummary,
  GeoPointFeature,
  NewsItem,
  OpenRouterModelItem,
  PortWatchSnapshot,
  PredictionItem,
  TechCyberItem,
  TechCyberSnapshot,
  VietnamEnvSnapshot,
  WorkstationSignalSnapshot,
} from '../shared/types';

Object.assign(globalThis, { IS_REACT_ACT_ENVIRONMENT: true });

const FIXED_NOW = Date.parse('2026-12-17T10:00:00Z');

let container: HTMLDivElement;
let root: Root;

beforeEach(() => {
  localStorage.clear();
  container = document.createElement('div');
  document.body.appendChild(container);
  root = createRoot(container);
});

afterEach(async () => {
  await act(async () => {
    root.unmount();
  });
  container.remove();
  localStorage.clear();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

describe('Task 5A: Delta Briefing (localStorage checkpoint + 24h SignalIntel fusion)', () => {
  const sampleSignalIntel: WorkstationSignalSnapshot = {
    updatedAt: FIXED_NOW,
    bucketCount: 24,
    sectorPulses: [],
    impactTagZScores: { trade_tariff: 2.3 },
    predictionShifts: [
      {
        id: 'polymarket:fed-hold',
        source: 'polymarket',
        title: 'Fed holds interest rates in January?',
        titleVi: 'Fed giữ nguyên lãi suất tháng 1?',
        currentProbPct: 74,
        delta24hPct: 14,
        url: 'https://polymarket.com/event/fed-hold',
      },
      {
        id: 'kalshi:minor-noise',
        source: 'kalshi',
        title: 'Minor 2% move contract',
        currentProbPct: 51,
        delta24hPct: 2,
        url: 'https://kalshi.com/markets/minor',
      },
    ],
    delta24h: {
      vnIndexChangePct: 1.45,
      usdVndChangePct: 0.38,
      compassScoreDelta: -8,
      vnMacroScoreDelta: -4,
      portWatchTradeDeltaPct: -11.2,
      spillingDamCount: 2,
      newlySpillingDams: ['Hòa Bình', 'Sơn La'],
      activeKevCount: 3,
      emergingStoryCount: 1,
    },
  };

  const emergingNews: NewsItem[] = [
    {
      id: 'news:tariff-shock',
      title: 'Mỹ công bố điều tra thuế chống bán phá giá mới với chuỗi cung ứng ASEAN',
      source: 'VnExpress',
      category: 'finance',
      publishedAt: FIXED_NOW - 25 * 60_000,
      url: 'https://vnexpress.net/thue-asean',
      corroborationCount: 6,
      velocityPerHour: 12,
      lifecycle: 'emerging',
    },
  ];

  it('surfaces high-signal 24h changes even on a fresh browser session with empty localStorage', () => {
    const items = buildDeltaBriefingItems({
      now: FIXED_NOW,
      checkpoint: null,
      vnIndex: 1268.5,
      usdVnd: 26320,
      compassScore: 51,
      vnMacroScore: 54,
      signalIntel: sampleSignalIntel,
      news: emergingNews,
      translateVi: true,
    });

    expect(items.length).toBeGreaterThanOrEqual(4);
    const joined = items.map((i) => `${i.badge} ${i.text}`).join(' | ');
    // Compass / Macro shift
    expect(joined).toContain('-8');
    // Polymarket >= 5% shift included, minor 2% shift excluded
    expect(joined).toContain('Fed giữ nguyên lãi suất tháng 1?');
    expect(joined).toContain('+14%');
    expect(joined).not.toContain('Minor 2% move contract');
    // Newly spilling EVN hydropower dams
    expect(joined).toContain('Hòa Bình');
    // Emerging multi-outlet story
    expect(joined).toContain('Mỹ công bố điều tra thuế chống bán phá giá mới');
  });

  it('persists & rotates localStorage checkpoint after 15 minutes and resets baseline via "Đánh dấu đã xem"', async () => {
    const oldCheckpoint = {
      savedAt: FIXED_NOW - 30 * 60_000, // 30m ago (>= 15m threshold)
      vnIndex: 1240,
      usdVnd: 26100,
      compassScore: 63,
      vnMacroScore: 60,
      spillingDams: [] as string[],
      kevCount: 1,
      topStoryIds: ['news:old-story'],
    };
    localStorage.setItem(LAST_VISIT_CHECKPOINT_KEY, JSON.stringify(oldCheckpoint));

    const vietnamEnv: VietnamEnvSnapshot = {
      locations: [],
      reservoirs: [
        {
          id: 'dam-hb',
          name: 'Hòa Bình',
          region: 'Tây Bắc Bộ',
          observedLabel: '10:00',
          spillwayDischargeM3s: 1650,
          isSpilling: true,
        },
      ],
      maxSeaGustKmh: 32,
      updatedAt: FIXED_NOW,
    };

    const techCyber: TechCyberSnapshot = {
      items: [
        {
          id: 'cisa-kev:CVE-2026-9001',
          title: 'CVE-2026-9001 Exchange RCE',
          source: 'CISA KEV Exploit',
          subCategory: 'cyber',
          cveId: 'CVE-2026-9001',
          inCisaKev: true,
          publishedAt: FIXED_NOW,
          url: 'https://nvd.nist.gov/vuln/detail/CVE-2026-9001',
        },
        {
          id: 'msrc:CVE-2026-9002',
          title: 'CVE-2026-9002 SharePoint Auth Bypass',
          source: 'MSRC Security Updates',
          subCategory: 'cyber',
          cveId: 'CVE-2026-9002',
          inCisaKev: true,
          publishedAt: FIXED_NOW,
          url: 'https://nvd.nist.gov/vuln/detail/CVE-2026-9002',
        },
      ],
      infraStatus: [],
      activeSourceCount: 2,
      updatedAt: FIXED_NOW,
    };

    await act(async () => {
      root.render(
        <DeltaBriefingSection
          now={FIXED_NOW}
          vnIndex={1265}
          usdVnd={26290}
          compassScore={52}
          vnMacroScore={55}
          vietnamEnv={vietnamEnv}
          techCyber={techCyber}
          news={emergingNews}
          translateVi={true}
        />,
      );
    });

    expect(container.textContent).toContain('Delta Briefing · Biến động Từ Lần Mở Trước & 24h');
    // Shows checkpoint diff from 63 -> 52 and newly spilling Hòa Bình dam
    expect(container.textContent).toContain('63');
    expect(container.textContent).toContain('52');
    expect(container.textContent).toContain('Hòa Bình');
    expect(/\p{Extended_Pictographic}/u.test(container.textContent ?? '')).toBe(false);

    // Since now - savedAt >= 15m, localStorage was rotated to current visit values
    const rotated = JSON.parse(localStorage.getItem(LAST_VISIT_CHECKPOINT_KEY) ?? '{}');
    expect(rotated.savedAt).toBe(FIXED_NOW);
    expect(rotated.vnIndex).toBe(1265);
    expect(rotated.spillingDams).toContain('Hòa Bình');
    expect(rotated.kevCount).toBe(2);

    // Clicking "Đánh dấu đã xem" resets active comparison baseline to current state
    const markReadBtn = [...container.querySelectorAll('button')].find((b) =>
      b.textContent?.includes('Đánh dấu đã xem'),
    );
    expect(markReadBtn).toBeDefined();
    await act(async () => {
      markReadBtn!.click();
    });

    // Previous-visit Compass diff 63 -> 52 is cleared after marking read
    expect(container.textContent).not.toContain('63 → 52');
  });

  it('does NOT overwrite localStorage checkpoint when now - savedAt < 15 minutes until user clicks "Đánh dấu đã xem"', async () => {
    const recentSavedAt = FIXED_NOW - 5 * 60_000; // 5m ago (< 15m)
    const recentCheckpoint = {
      savedAt: recentSavedAt,
      vnIndex: 1255,
      usdVnd: 26200,
      compassScore: 58,
      vnMacroScore: 57,
      spillingDams: [] as string[],
      kevCount: 0,
      topStoryIds: [] as string[],
    };
    localStorage.setItem(LAST_VISIT_CHECKPOINT_KEY, JSON.stringify(recentCheckpoint));

    await act(async () => {
      root.render(
        <DeltaBriefingSection
          now={FIXED_NOW}
          vnIndex={1270}
          compassScore={50}
          news={emergingNews}
          translateVi={true}
        />,
      );
    });

    const unrotated = JSON.parse(localStorage.getItem(LAST_VISIT_CHECKPOINT_KEY) ?? '{}');
    expect(unrotated.savedAt).toBe(recentSavedAt);
    expect(unrotated.vnIndex).toBe(1255);
  });
});

describe('Task 5B: 72h Corridor & Hazard Escalation Forecard (6 theaters + second-order VN impact + ticker jump)', () => {
  const portWatch: PortWatchSnapshot = {
    chokepoints: [
      {
        portId: 'chokepoint14',
        portName: 'Luzon Strait',
        nameVi: 'Eo biển Luzon',
        corridorId: 'east-sea',
        role: 'gateway',
        latestDate: '2026-12-16',
        latestTotal: 42,
        latestTanker: 11,
        latestContainer: 18,
        latestCapacityDwt: 2_100_000,
        avg7dTotal: 44,
        baseline30dTotal: 56,
        transitDeltaPct: -21.4,
      },
      {
        portId: 'chokepoint4',
        portName: 'Bab el-Mandeb',
        nameVi: 'Eo biển Bab el-Mandeb',
        corridorId: 'red-sea',
        role: 'corridor',
        latestDate: '2026-12-16',
        latestTotal: 25,
        latestTanker: 8,
        latestContainer: 7,
        latestCapacityDwt: 1_100_000,
        avg7dTotal: 26,
        baseline30dTotal: 48,
        transitDeltaPct: -45.8,
      },
      {
        portId: 'chokepoint7',
        portName: 'Cape of Good Hope',
        nameVi: 'Mũi Hảo Vọng',
        role: 'benchmark',
        latestDate: '2026-12-16',
        latestTotal: 94,
        latestTanker: 28,
        latestContainer: 33,
        latestCapacityDwt: 5_400_000,
        avg7dTotal: 91,
        baseline30dTotal: 68,
        transitDeltaPct: 33.8,
      },
    ],
    vnPorts: [],
    vnTradeNowcast: null,
    disruptions: [
      {
        id: 'pw-disrupt-1',
        eventType: 'TC',
        eventName: 'Super Typhoon Entering East Sea / Luzon',
        alertLevel: 'RED',
        country: 'PH',
        fromDate: FIXED_NOW - 3_600_000,
        toDate: null,
        affectedPorts: 6,
      },
    ],
    updatedAt: FIXED_NOW,
  };

  const naturalHazards: GeoPointFeature[] = [
    {
      id: 'jma:typhoon-2625',
      layer: 'natural',
      title: 'Bão mạnh trên Biển Đông hướng Hoàng Sa (JMA 950 hPa · giật 165 km/h)',
      category: 'severeStorms',
      severity: 'critical',
      lat: 16.5,
      lon: 114.2,
      timestamp: FIXED_NOW - 1_800_000,
      source: 'JMA Typhoon',
      meta: {},
    },
  ];

  const vietnamEnv: VietnamEnvSnapshot = {
    locations: [],
    reservoirs: [
      {
        id: 'hb',
        name: 'Hòa Bình',
        region: 'Tây Bắc Bộ',
        observedLabel: '09:00',
        spillwayDischargeM3s: 2100,
        isSpilling: true,
      },
      {
        id: 'sl',
        name: 'Sơn La',
        region: 'Tây Bắc Bộ',
        observedLabel: '09:00',
        spillwayDischargeM3s: 1400,
        isSpilling: true,
      },
    ],
    airports: [
      {
        icaoId: 'VVNB',
        name: 'Nội Bài (Hà Nội)',
        flightCategory: 'LIFR',
        rawOb: 'VVNB 170930Z 05014KT 0400 FG VV002 15/15 Q1018',
      },
      {
        icaoId: 'VVDN',
        name: 'Đà Nẵng',
        flightCategory: 'IFR',
        rawOb: 'VVDN 170930Z 03022G34KT 1500 +RA BKN006 22/21 Q1009',
      },
    ],
    maxSeaGustKmh: 92,
    updatedAt: FIXED_NOW,
  };

  const corridorNews: NewsItem[] = [
    {
      id: 'news:east-sea-storm',
      title: 'Bão lớn trên Biển Đông gây sóng cao 7m quanh Hoàng Sa, hàng loạt tàu container đổi hướng',
      source: 'Tuổi Trẻ',
      category: 'vietnam',
      publishedAt: FIXED_NOW - 40 * 60_000,
      url: 'https://tuoitre.vn/bao-bien-dong',
      corroborationCount: 5,
      velocityPerHour: 8.5,
      lifecycle: 'emerging',
    },
  ];

  const predictions: PredictionItem[] = [
    {
      id: 'poly:hormuz',
      title: 'Will Iran close the Strait of Hormuz in 2026?',
      category: 'geopolitics',
      yesPercent: 42,
      volumeUsd: 1_500_000,
      change24hPct: 11,
      liquidityUsd: 300_000,
      endDate: '2026-12-31',
      url: 'https://polymarket.com/event/hormuz',
    },
  ];

  it('scores all 6 theaters within [2..96%], computes uncertainty bands & trajectories, and wires ticker clicks on LiveIntelTab', async () => {
    const forecard = buildCorridorEscalationForecard({
      now: FIXED_NOW,
      news: corridorNews,
      portWatch,
      predictions,
      geopolitics: [
        {
          id: 'gdelt:scs-1',
          layer: 'geopolitics',
          title: 'Maritime confrontation near Scarborough Shoal',
          category: 'conflict',
          severity: 'high',
          lat: 15.1,
          lon: 117.8,
          timestamp: FIXED_NOW - 3_600_000,
          source: 'GDELT',
          meta: {},
        },
      ],
      natural: naturalHazards,
      vietnamEnv,
      gpsOutages: [
        {
          id: 'gps:scs-jam',
          layer: 'gpsOutages',
          title: 'GNSS jamming East Sea FIR',
          category: 'gps_jamming',
          severity: 'high',
          lat: 16.0,
          lon: 111.5,
          timestamp: FIXED_NOW,
          source: 'ADS-B',
          meta: {},
        },
      ],
      translateVi: true,
    });

    expect(forecard.corridors).toHaveLength(6);
    const ids = forecard.corridors.map((c) => c.id);
    expect(ids).toEqual(
      expect.arrayContaining(['east-sea', 'malacca', 'taiwan', 'hormuz', 'red-sea', 'vn-hydro-air']),
    );

    for (const c of forecard.corridors) {
      expect(c.disruptionProb72hPct).toBeGreaterThanOrEqual(2);
      expect(c.disruptionProb72hPct).toBeLessThanOrEqual(96);
      expect(c.bandLowPct).toBeLessThanOrEqual(c.disruptionProb72hPct);
      expect(c.bandHighPct).toBeGreaterThanOrEqual(c.disruptionProb72hPct);
      expect(c.vietnamImpactVi.length).toBeGreaterThan(20);
      expect(c.affectedTickers.length).toBeGreaterThan(0);
    }

    const eastSea = forecard.corridors.find((c) => c.id === 'east-sea')!;
    const vnHydroAir = forecard.corridors.find((c) => c.id === 'vn-hydro-air')!;
    const malacca = forecard.corridors.find((c) => c.id === 'malacca')!;

    expect(eastSea.disruptionProb72hPct).toBeGreaterThan(55);
    expect(eastSea.trajectory).toBe('escalating');
    expect(eastSea.evidenceNews.length).toBeGreaterThan(0);

    expect(vnHydroAir.disruptionProb72hPct).toBeGreaterThan(40);
    expect(['escalating', 'elevated_watch']).toContain(vnHydroAir.trajectory);
    expect(vnHydroAir.affectedTickers).toEqual(expect.arrayContaining(['POW', 'REE', 'HVN', 'VJC']));

    // Unperturbed Malacca corridor stays nominal/low
    expect(malacca.disruptionProb72hPct).toBeLessThan(25);
    expect(malacca.trajectory).toBe('nominal');

    // Render inside LiveIntelTab and click an affected VN stock ticker
    const onOpenStockChart = vi.fn();
    await act(async () => {
      root.render(
        <LiveIntelTab
          predictions={predictions}
          news={corridorNews}
          portWatch={portWatch}
          vietnamEnv={vietnamEnv}
          natural={naturalHazards}
          vessels={[]}
          geopolitics={[]}
          cyberThreats={[]}
          predictionFlashes={{}}
          streamConnected={true}
          translateVi={true}
          onJumpToTechCyber={vi.fn()}
          onJumpToNews={vi.fn()}
          onOpenStockChart={onOpenStockChart}
        />,
      );
    });

    expect(container.textContent).toContain('FORECARD · DỰ BÁO LEO THANG HÀNH LANG & THIÊN TAI 72 GIỜ');
    expect(container.textContent).toContain('Biển Đông · Luzon – Hoàng Sa – Trường Sa');
    expect(container.textContent).toContain('Thủy văn Hồ chứa EVN & Hàng không Nội địa VN');

    const gmdBtn = [...container.querySelectorAll('button')].find(
      (b) => b.getAttribute('data-ticker-chip') === 'GMD' || b.textContent?.trim() === 'GMD',
    );
    expect(gmdBtn).toBeDefined();
    await act(async () => {
      gmdBtn!.click();
    });
    expect(onOpenStockChart).toHaveBeenCalledWith('GMD');
  });
});

describe('Task 5C: CISA KEV Tagging + 7-Day Vietnam Cyber Exploit Forecard & 4-Sector Cyber Weather', () => {
  it('tags inCisaKev & kevRansomwareUse across all matching TechCyberItems by cveId or title regex', () => {
    const kevMap = buildCisaKevLookupMap({
      vulnerabilities: [
        {
          cveID: 'CVE-2026-44556',
          vendorProject: 'Microsoft',
          product: 'SharePoint Server',
          vulnerabilityName: 'Microsoft SharePoint RCE',
          dateAdded: '2026-12-15',
          knownRansomwareCampaignUse: 'Known',
        },
        {
          cveID: 'CVE-2026-55667',
          vendorProject: 'Fortinet',
          product: 'FortiOS',
          vulnerabilityName: 'FortiOS SSL-VPN Auth Bypass',
          dateAdded: '2026-12-16',
          knownRansomwareCampaignUse: 'Unknown',
        },
      ],
    });

    const items: TechCyberItem[] = [
      {
        id: 'msrc:1',
        title: 'Emergency patch for SharePoint Server CVE-2026-44556 active exploitation',
        source: 'MSRC Security Updates',
        subCategory: 'cyber',
        publishedAt: FIXED_NOW,
        url: 'https://msrc.microsoft.com/1',
      },
      {
        id: 'nvd:CVE-2026-55667',
        title: 'CVE-2026-55667: FortiOS unauthenticated bypass',
        source: 'NIST NVD CVE 2.0',
        subCategory: 'cyber',
        cveId: 'CVE-2026-55667',
        cvssScore: 9.8,
        publishedAt: FIXED_NOW,
        url: 'https://nvd.nist.gov/vuln/detail/CVE-2026-55667',
      },
      {
        id: 'nvd:CVE-2026-99999',
        title: 'CVE-2026-99999: Obscure desktop plugin bug',
        source: 'NIST NVD CVE 2.0',
        subCategory: 'cyber',
        cveId: 'CVE-2026-99999',
        cvssScore: 7.1,
        publishedAt: FIXED_NOW,
        url: 'https://nvd.nist.gov/vuln/detail/CVE-2026-99999',
      },
    ];

    annotateItemsWithCisaKev(items, kevMap);

    expect(items[0].inCisaKev).toBe(true);
    expect(items[0].kevRansomwareUse).toBe(true);
    expect(items[0].cveId).toBe('CVE-2026-44556');

    expect(items[1].inCisaKev).toBe(true);
    expect(items[1].kevRansomwareUse).toBe(false);

    expect(items[2].inCisaKev).toBeUndefined();
    expect(fetchTechCyberIntelligence).toBeTypeOf('function');
  });

  it('ranks Top 5 VN Enterprise Stack CVEs with 1.25x multiplier, scores 4-sector VN cyber weather, and triggers IOC scan in TechCyberTab', async () => {
    const techCyber: TechCyberSnapshot = {
      updatedAt: FIXED_NOW,
      activeSourceCount: 45,
      infraStatus: [],
      vnPhishingAlerts: [
        {
          id: 'phish-1',
          hostname: 'login-vietcombank-verify.vn',
          defangedUrl: 'hxxps://login-vietcombank-verify[.]vn',
          score: 8.5,
          title: 'Vietcombank Digibank Banking Login',
          detectedAt: FIXED_NOW - 1_800_000,
        },
        {
          id: 'phish-2',
          hostname: 'ssi-iboard-auth.com.vn',
          defangedUrl: 'hxxps://ssi-iboard-auth[.]com[.]vn',
          score: 7.9,
          title: 'SSI Securities OTP',
          detectedAt: FIXED_NOW - 2_400_000,
        },
      ],
      items: [
        {
          id: 'kev:1',
          title: 'CVE-2026-10001: Microsoft Exchange & Entra ID Remote Code Execution',
          source: 'VNCERT / NCA',
          subCategory: 'cyber',
          cveId: 'CVE-2026-10001',
          cvssScore: 9.8,
          epssPercent: 84.5,
          inCisaKev: true,
          kevRansomwareUse: true,
          corroborationCount: 4,
          publishedAt: FIXED_NOW - 3_600_000,
          url: 'https://nvd.nist.gov/vuln/detail/CVE-2026-10001',
        },
        {
          id: 'nvd:same-metrics-non-vn-stack',
          title: 'CVE-2026-10002: Niche SmartFridge Home Appliance Buffer Overflow',
          source: 'NIST NVD CVE 2.0',
          subCategory: 'cyber',
          cveId: 'CVE-2026-10002',
          cvssScore: 8.8,
          epssPercent: 40.0,
          inCisaKev: false,
          publishedAt: FIXED_NOW - 3_600_000,
          url: 'https://nvd.nist.gov/vuln/detail/CVE-2026-10002',
        },
        {
          id: 'nvd:same-metrics-fortinet-stack',
          title: 'CVE-2026-10003: Fortinet FortiOS SSL-VPN Heap Overflow',
          source: 'SingCERT',
          subCategory: 'cyber',
          cveId: 'CVE-2026-10003',
          cvssScore: 8.8,
          epssPercent: 40.0,
          inCisaKev: false,
          publishedAt: FIXED_NOW - 3_600_000,
          url: 'https://nvd.nist.gov/vuln/detail/CVE-2026-10003',
        },
        {
          id: 'apt:lazarus',
          title: 'Lazarus Group targets Southeast Asia banks and SWIFT gateways via trojanized npm packages',
          source: 'The Hacker News',
          subCategory: 'cyber',
          publishedAt: FIXED_NOW - 7_200_000,
          url: 'https://thehackernews.com/lazarus-vn',
        },
        {
          id: 'apt:salt-typhoon',
          title: 'Salt Typhoon & Volt Typhoon target ASEAN tier-1 telecom core BGP routers',
          source: 'BleepingComputer',
          subCategory: 'cyber',
          publishedAt: FIXED_NOW - 5_400_000,
          url: 'https://bleepingcomputer.com/salt-typhoon',
        },
        {
          id: 'rw:apac',
          title: 'Ransomware [LockBit]: Nạn nhân mới công bố — Regional Securities Corp (VN) · Financial Services',
          source: 'Ransomware.live',
          subCategory: 'cyber',
          publishedAt: FIXED_NOW - 4_000_000,
          url: 'https://www.ransomware.live',
        },
      ],
    };

    const radar: CloudflareRadarSnapshot = {
      configured: true,
      outages: [],
      anomalies: [],
      bgpHijacks: [
        {
          id: 91,
          hijackerAsn: 13335,
          hijackerOrg: 'Rogue ASN',
          hijackerCountry: 'CN',
          victimAsns: [45899],
          victimOrgs: ['VNPT'],
          victimCountries: ['VN'],
          prefixes: ['203.162.0.0/16'],
          confidenceScore: 90,
          rpkiInvalid: true,
          detectedAt: FIXED_NOW - 1_800_000,
          ongoing: true,
          isVietnamInvolved: true,
        },
      ],
      bgpLeaks: [],
      vnTelemetry: {
        humanPct: 68,
        botPct: 32,
        l3ProtocolPct: { tcp: 80, udp: 15, icmp: 4, gre: 1 },
        l7AttackOrigins: [],
        l7TargetIndustries: [
          { label: 'Banking', labelVi: 'Ngân hàng', sharePct: 38.5 },
          { label: 'Telecommunications', labelVi: 'Viễn thông · ISP', sharePct: 26.0 },
        ],
        aiCrawlers: [],
      },
      vnTopDomains: [],
      updatedAt: FIXED_NOW,
    };

    const forecard = buildVietnamCyberForecard({
      now: FIXED_NOW,
      techCyber,
      cloudflareRadar: radar,
      translateVi: true,
    });

    expect(forecard.imminentCves.length).toBe(3);
    // CVE-2026-10001 (KEV + ransomware + EPSS 84.5% + Microsoft stack) is #1
    expect(forecard.imminentCves[0].cveId).toBe('CVE-2026-10001');
    expect(forecard.imminentCves[0].imminenceScore).toBeGreaterThanOrEqual(85);
    expect(forecard.imminentCves[0].isVnEnterpriseStack).toBe(true);

    // Fortinet FortiOS (1.25x VN enterprise stack) ranks strictly above SmartFridge with identical CVSS & EPSS!
    const fortinetEntry = forecard.imminentCves.find((c) => c.cveId === 'CVE-2026-10003')!;
    const fridgeEntry = forecard.imminentCves.find((c) => c.cveId === 'CVE-2026-10002')!;
    expect(fortinetEntry.isVnEnterpriseStack).toBe(true);
    expect(fridgeEntry.isVnEnterpriseStack).toBe(false);
    expect(fortinetEntry.imminenceScore).toBeGreaterThan(fridgeEntry.imminenceScore);

    // 4-sector VN cyber weather
    expect(forecard.sectorWeather).toHaveLength(4);
    const sectorLabels = forecard.sectorWeather.map((s) => s.labelVi);
    expect(sectorLabels).toEqual([
      'Ngân hàng · Chứng khoán',
      'Viễn thông · Cloud/ISP',
      'Chính phủ · Hành chính công',
      'Năng lượng · Cảng biển · Công nghiệp',
    ]);
    const banking = forecard.sectorWeather.find((s) => s.labelVi === 'Ngân hàng · Chứng khoán')!;
    const telecom = forecard.sectorWeather.find((s) => s.labelVi === 'Viễn thông · Cloud/ISP')!;
    expect(banking.score).toBeGreaterThanOrEqual(65);
    expect(banking.statusLabelVi).toBe('Báo động cao');
    expect(telecom.score).toBeGreaterThanOrEqual(45);
    expect(['Cảnh giác', 'Báo động cao']).toContain(telecom.statusLabelVi);

    // UI integration in TechCyberTab: visible in 'all' & 'cyber', hidden in 'ai', clicking CVE triggers IOC scan
    const fetchMock = vi.fn(async () => ({
      ok: true,
      json: async () => ({
        kind: 'cve',
        query: 'CVE-2026-10001',
        riskLevel: 'critical',
        cvssScore: 9.8,
        cvssSeverity: 'CRITICAL',
        epssPercent: 84.5,
        inCisaKev: true,
        kevRansomwareUse: 'Known',
        description: 'Microsoft Exchange RCE',
        referenceUrl: 'https://nvd.nist.gov/vuln/detail/CVE-2026-10001',
      }),
    }));
    vi.stubGlobal('fetch', fetchMock);

    await act(async () => {
      root.render(
        <TechCyberTab
          techCyber={techCyber}
          cyberThreats={[]}
          cloudflareRadar={radar}
          translateVi={true}
          onToggleTranslateVi={vi.fn()}
          jumpPayload={null}
        />,
      );
    });

    expect(container.textContent).toContain('FORECARD · NGUY CƠ KHAI THÁC LỖ HỔNG & AN NINH MẠNG VN 7 NGÀY');
    expect(/\p{Extended_Pictographic}/u.test(container.textContent ?? '')).toBe(false);

    // Switch to 'ai' -> Forecard hidden
    const aiBtn = [...container.querySelectorAll('button')].find((b) => b.textContent?.includes('AI & ML'));
    await act(async () => aiBtn!.click());
    expect(container.textContent).not.toContain('FORECARD · NGUY CƠ KHAI THÁC LỖ HỔNG & AN NINH MẠNG VN 7 NGÀY');

    // Switch back to 'all', click CVE-2026-10001 chip inside Forecard -> triggers /api/ioc-lookup & populates IocCyberPanel
    const allBtn = [...container.querySelectorAll('button')].find((b) => b.textContent?.includes('Tất cả'));
    await act(async () => allBtn!.click());

    const forecardCveBtn = container.querySelector<HTMLButtonElement>(
      '[data-forecard-cve="CVE-2026-10001"]',
    );
    expect(forecardCveBtn).not.toBeNull();
    await act(async () => {
      forecardCveBtn!.click();
    });

    expect(fetchMock).toHaveBeenCalledWith(
      expect.stringContaining('/api/ioc-lookup?q=CVE-2026-10001'),
      expect.any(Object),
    );
    expect(container.textContent).toContain('Quét IOC / IP / CVE / Tên miền / Gói OSS');
  });
});

describe('Task 5D: Cross-Venue AI Forecast Consensus, Platform Brier Scores & OpenRouter Token Pricing', () => {
  it('clusters multi-venue AI questions (>= 2 platforms), computes weighted consensus & spreadPct, attaches Brier accuracy, and renders inside AiForecastsSection', async () => {
    const snap: AiForecastsSnapshot = {
      updatedAt: FIXED_NOW,
      briefs: [],
      markets: [
        {
          id: 'polymarket:agi-2028',
          source: 'polymarket',
          title: 'Will AGI be achieved before 2028?',
          theme: 'agi',
          prob: 0.24,
          volume24h: 210_000,
          url: 'https://polymarket.com/event/agi-2028',
        },
        {
          id: 'kalshi:KXAGI-28',
          source: 'kalshi',
          title: 'AGI achieved before 2028?',
          theme: 'agi',
          prob: 0.2,
          volume24h: 85_000,
          url: 'https://kalshi.com/markets/kxagi-28',
        },
        {
          id: 'manifold:agi-2028',
          source: 'manifold',
          title: 'Will we get AGI before 2028?',
          theme: 'agi',
          prob: 0.38,
          traders: 540,
          url: 'https://manifold.markets/u/agi-2028',
        },
        {
          id: 'metaculus:agi-2028',
          source: 'metaculus',
          title: 'Will artificial general intelligence be announced before 2028?',
          theme: 'agi',
          prob: 0.31,
          traders: 920,
          url: 'https://www.metaculus.com/questions/999/agi-2028',
        },
        {
          id: 'polymarket:openai-ipo-2026',
          source: 'polymarket',
          title: 'Will OpenAI IPO in 2026?',
          theme: 'money',
          prob: 0.35,
          volume24h: 95_000,
          url: 'https://polymarket.com/event/openai-ipo-2026',
        },
        {
          id: 'kalshi:KXOPENAI-IPO-26',
          source: 'kalshi',
          title: 'OpenAI IPO before end of 2026?',
          theme: 'money',
          prob: 0.29,
          volume24h: 44_000,
          url: 'https://kalshi.com/markets/openai-ipo-26',
        },
      ],
    };

    const verification: ForecastVerificationSummary = {
      updatedAt: FIXED_NOW,
      totalRecorded: 40,
      totalEvaluated: 18,
      byDomain: {
        prediction_polymarket: {
          domain: 'prediction_polymarket',
          kind: 'probability',
          evaluatedCount: 10,
          pendingCount: 12,
          brierScore: 0.118,
          baselineBrier: 0.25,
          beatsBaseline: true,
        },
        prediction_kalshi: {
          domain: 'prediction_kalshi',
          kind: 'probability',
          evaluatedCount: 8,
          pendingCount: 6,
          brierScore: 0.104,
          baselineBrier: 0.25,
          beatsBaseline: true,
        },
        prediction_manifold: {
          domain: 'prediction_manifold',
          kind: 'probability',
          evaluatedCount: 0,
          pendingCount: 5,
        },
      },
    };

    const frontierModels: OpenRouterModelItem[] = [
      {
        id: 'openai/gpt-5',
        name: 'GPT-5',
        provider: 'openai',
        promptUsdPer1M: 2.5,
        completionUsdPer1M: 10.0,
        isOpenWeight: false,
        createdAt: FIXED_NOW,
        url: 'https://openrouter.ai/openai/gpt-5',
      },
      {
        id: 'anthropic/claude-4.5',
        name: 'Claude 4.5',
        provider: 'anthropic',
        promptUsdPer1M: 3.0,
        completionUsdPer1M: 15.0,
        isOpenWeight: false,
        createdAt: FIXED_NOW,
        url: 'https://openrouter.ai/anthropic/claude-4.5',
      },
      {
        id: 'google/gemini-3-flash',
        name: 'Gemini 3 Flash',
        provider: 'google',
        promptUsdPer1M: 0.3,
        completionUsdPer1M: 1.2,
        isOpenWeight: false,
        createdAt: FIXED_NOW,
        url: 'https://openrouter.ai/google/gemini-3-flash',
      },
    ];

    const consensus = buildCrossVenueAiConsensus({
      markets: snap.markets,
      forecastVerification: verification,
      frontierModels,
    });

    expect(consensus.clusters.length).toBe(2);
    const agiCluster = consensus.clusters.find((c) => c.venues.length === 4)!;
    expect(agiCluster).toBeDefined();
    expect(agiCluster.consensusProb).toBeGreaterThan(0.2);
    expect(agiCluster.consensusProb).toBeLessThan(0.38);
    // max 0.38 (Manifold) - min 0.20 (Kalshi) = 18% spread
    expect(agiCluster.spreadPct).toBe(18);

    // Only evaluatedCount > 0 platforms get Brier badges
    expect(consensus.venueAccuracy.map((v) => v.source)).toEqual(['kalshi', 'polymarket']);
    expect(consensus.tokenPricing?.medianPromptUsdPer1M).toBe(2.5);
    expect(consensus.tokenPricing?.medianCompletionUsdPer1M).toBe(10);

    await act(async () => {
      root.render(
        <AiForecastsSection
          aiForecasts={snap}
          forecastVerification={verification}
          frontierModels={frontierModels}
          translateVi={true}
        />,
      );
    });

    expect(container.textContent).toContain('Đồng thuận & Chênh giá Đa Sàn');
    expect(container.textContent).toContain('18%');
    expect(container.textContent).toContain('0.104');
    expect(container.textContent).toContain('0.118');
    expect(container.textContent).toContain('$2.5');
    expect(/\p{Extended_Pictographic}/u.test(container.textContent ?? '')).toBe(false);
  });

  it('renders standalone section cards cleanly when empty', async () => {
    await act(async () => {
      root.render(
        <>
          <CorridorEscalationForecardSection translateVi={true} />
          <CyberExploitForecardSection onScanIoc={vi.fn()} translateVi={true} />
        </>,
      );
    });
    expect(container.textContent).toContain('FORECARD · DỰ BÁO LEO THANG HÀNH LANG & THIÊN TAI 72 GIỜ');
    expect(container.textContent).toContain('FORECARD · NGUY CƠ KHAI THÁC LỖ HỔNG & AN NINH MẠNG VN 7 NGÀY');
  });

  it('detects de-escalating corridor trajectory and covers Palo Alto / VMware / Cisco / Ivanti / K8s / npm stacks', () => {
    const deEscForecard = buildCorridorEscalationForecard({
      now: FIXED_NOW,
      news: [
        {
          id: 'news:red-sea-truce',
          title: 'Red Sea shipping ceasefire deal announced as Suez Canal traffic begins to reopen',
          source: 'Reuters',
          category: 'world',
          publishedAt: FIXED_NOW - 1_800_000,
          url: 'https://reuters.com/red-sea-truce',
          corroborationCount: 6,
        },
      ],
      predictions: [
        {
          id: 'poly:red-sea',
          title: 'Red Sea shipping disruption continues in Q4?',
          category: 'geopolitics',
          yesPercent: 22,
          change24hPct: -14,
          volumeUsd: 800_000,
          liquidityUsd: 150_000,
          endDate: '2026-12-31',
          url: 'https://polymarket.com/event/red-sea',
        },
      ],
    });
    const redSea = deEscForecard.corridors.find((c) => c.id === 'red-sea')!;
    expect(redSea.trajectory).toBe('de_escalating');

    const stackCyber = buildVietnamCyberForecard({
      now: FIXED_NOW,
      techCyber: {
        updatedAt: FIXED_NOW,
        activeSourceCount: 10,
        infraStatus: [],
        items: [
          {
            id: 'panos',
            title: 'CVE-2026-20001: Palo Alto PAN-OS GlobalProtect RCE',
            source: 'CISA',
            subCategory: 'cyber',
            cveId: 'CVE-2026-20001',
            epssPercent: 60,
            inCisaKev: true,
            publishedAt: FIXED_NOW,
            url: 'https://nvd.nist.gov/vuln/detail/CVE-2026-20001',
          },
          {
            id: 'esxi',
            title: 'CVE-2026-20002: VMware ESXi & vCenter hypervisor escape',
            source: 'JPCERT',
            subCategory: 'cyber',
            cveId: 'CVE-2026-20002',
            epssPercent: 55,
            publishedAt: FIXED_NOW,
            url: 'https://nvd.nist.gov/vuln/detail/CVE-2026-20002',
          },
          {
            id: 'k8s',
            title: 'CVE-2026-20003: Kubernetes & Linux kernel privilege escalation',
            source: 'HKCERT',
            subCategory: 'cyber',
            cveId: 'CVE-2026-20003',
            epssPercent: 45,
            publishedAt: FIXED_NOW,
            url: 'https://nvd.nist.gov/vuln/detail/CVE-2026-20003',
          },
          {
            id: 'ivanti',
            title: 'CVE-2026-20004: Ivanti Connect Secure & Cisco ASA VPN auth bypass',
            source: 'SingCERT',
            subCategory: 'cyber',
            cveId: 'CVE-2026-20004',
            epssPercent: 50,
            publishedAt: FIXED_NOW,
            url: 'https://nvd.nist.gov/vuln/detail/CVE-2026-20004',
          },
          {
            id: 'npm',
            title: 'CVE-2026-20005: Popular npm & PyPI package supply-chain RCE',
            source: 'GitHub Security Advisories',
            subCategory: 'cyber',
            cveId: 'CVE-2026-20005',
            epssPercent: 35,
            publishedAt: FIXED_NOW,
            url: 'https://nvd.nist.gov/vuln/detail/CVE-2026-20005',
          },
          {
            id: 'extra6',
            title: 'CVE-2026-20006: Low-priority minor bug',
            source: 'NVD',
            subCategory: 'cyber',
            cveId: 'CVE-2026-20006',
            epssPercent: 1,
            publishedAt: FIXED_NOW,
            url: 'https://nvd.nist.gov/vuln/detail/CVE-2026-20006',
          },
        ],
      },
    });

    // Top 5 cap enforced & every top-5 entry matched VN enterprise stack
    expect(stackCyber.imminentCves).toHaveLength(5);
    expect(stackCyber.imminentCves.every((c) => c.isVnEnterpriseStack)).toBe(true);
  });
});
