// @vitest-environment jsdom
import { existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  type PolicyDomainId,
  buildVietnamPolicyForecard,
} from '../shared/policy-forecard';
import {
  type HptDemandPillarId,
  buildHptExecutiveForecard,
} from '../shared/hpt-forecard';
import {
  aiHptCache,
  loadHptAiCache,
  maybeEnrichHptWithGroqSentiment,
  resetHptAiCacheForTest,
} from '../server/collectors/hpt/ai';
import { mergeDuplicateHptItems } from '../server/collectors/hpt-company-intel';
import { buildProductionRuntime } from '../server/index';
import { PolicyImpactForecardSection } from '../client/src/components/right-panel/PolicyImpactForecardSection';
import { HptExecutiveForecardSection } from '../client/src/components/right-panel/HptExecutiveForecardSection';
import PolicyLegalTab from '../client/src/components/right-panel/PolicyLegalTab';
import HptCorporateTab from '../client/src/components/right-panel/HptCorporateTab';
import { RightIntelPanel } from '../client/src/components/RightIntelPanel';
import type {
  CloudflareRadarSnapshot,
  HptCompanyIntelSnapshot,
  HptCompanyItem,
  MarketSnapshot,
  PolicyLegalSnapshot,
  TechCyberSnapshot,
} from '../shared/types';

Object.assign(globalThis, { IS_REACT_ACT_ENVIRONMENT: true });

const FIXED_NOW = Date.parse('2026-12-17T10:00:00Z');

let container: HTMLDivElement;
let root: Root;
let tempDirs: string[] = [];

function makeTempCacheDir(): string {
  const dir = mkdtempSync(join(tmpdir(), 'wm-task6-hpt-ai-'));
  tempDirs.push(dir);
  return dir;
}

beforeEach(() => {
  resetHptAiCacheForTest();
  container = document.createElement('div');
  document.body.appendChild(container);
  root = createRoot(container);
});

afterEach(async () => {
  await act(async () => {
    root.unmount();
  });
  container.remove();
  resetHptAiCacheForTest();
  vi.unstubAllEnvs();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
  for (const d of tempDirs) {
    rmSync(d, { recursive: true, force: true });
  }
  tempDirs = [];
});

const SAMPLE_POLICY_SNAPSHOT: PolicyLegalSnapshot = {
  updatedAt: FIXED_NOW,
  activeSourceCount: 12,
  aiSummaryEnabled: false,
  items: [
    {
      id: 'pol-draft-cyber',
      title: 'Dự thảo Thông tư quy định an toàn hệ thống thông tin cấp độ 4 và bảo vệ dữ liệu số',
      docType: 'du_thao',
      typeBadge: 'DỰ THẢO',
      sector: 'Chuyển đổi số · Viễn thông · Dữ liệu',
      source: 'Cổng Dự thảo Chính phủ',
      commentDeadline: FIXED_NOW + 8 * 86_400_000,
      commentDeadlineLabel: '25/12/2026',
      summary: 'Đang lấy ý kiến nhân dân đến 25/12/2026',
      pillarResolution: '57',
      publishedAt: FIXED_NOW - 2 * 86_400_000,
      url: 'https://chinhphu.vn/du-thao-vbqppl/attt-7974',
      highlights: [],
    },
    {
      id: 'pol-decree-data',
      title: 'Nghị định 128/2026/NĐ-CP sửa đổi Nghị định 45/2024/NĐ-CP hướng dẫn Luật Dữ liệu và AI',
      docCode: '128/2026/NĐ-CP',
      docType: 'nghi_dinh',
      typeBadge: 'NGHỊ ĐỊNH',
      sector: 'Khoa học - Công nghệ & Đổi mới sáng tạo',
      source: 'Hệ thống Văn bản Chính phủ',
      effectiveDate: '15/01/2027',
      effectiveStatus: 'upcoming',
      isEffectiveWatch: true,
      pillarResolution: '57',
      isMost: true,
      legalRelations: [
        {
          kind: 'amends',
          label: 'Sửa đổi',
          targetCode: '45/2024/NĐ-CP',
        },
      ],
      publishedAt: FIXED_NOW - 86_400_000,
      url: 'https://vanban.chinhphu.vn/128-2026-nd-cp',
      highlights: [],
    },
    {
      id: 'pol-circular-most',
      title: 'Thông tư 19/2026/TT-BKHCN hướng dẫn Nghị định 45/2024/NĐ-CP về chuẩn điện toán đám mây',
      docCode: '19/2026/TT-BKHCN',
      docType: 'quyet_dinh_tt',
      typeBadge: 'THÔNG TƯ',
      sector: 'Chuyển đổi số · Viễn thông · Dữ liệu',
      source: 'Bộ Khoa học & Công nghệ',
      effectiveDate: '01/12/2026',
      effectiveStatus: 'recent_active',
      isEffectiveWatch: true,
      pillarResolution: '57',
      isMost: true,
      legalRelations: [
        {
          kind: 'amends',
          label: 'Sửa đổi',
          targetCode: '45/2024/NĐ-CP',
        },
      ],
      publishedAt: FIXED_NOW - 5 * 86_400_000,
      url: 'https://mst.gov.vn/19-2026-tt-bkhcn',
      highlights: [],
    },
    {
      id: 'pol-sbv-banking',
      title: 'Thông tư 24/2026/TT-NHNN quy định xác thực sinh trắc học và an toàn CNTT ngân hàng',
      docCode: '24/2026/TT-NHNN',
      docType: 'quyet_dinh_tt',
      typeBadge: 'THÔNG TƯ',
      sector: 'Tài chính · Thuế · Ngân hàng · Tín dụng',
      source: 'Ngân hàng Nhà nước',
      effectiveDate: '01/02/2027',
      effectiveStatus: 'upcoming',
      isEffectiveWatch: true,
      legalRelations: [
        {
          kind: 'replaces',
          label: 'Thay thế',
          targetCode: '09/2020/TT-NHNN',
        },
      ],
      publishedAt: FIXED_NOW - 3 * 86_400_000,
      url: 'https://sbv.gov.vn/24-2026-tt-nhnn',
      highlights: [],
    },
    {
      id: 'pol-draft-expired',
      title: 'Dự thảo Nghị định cũ đã hết hạn lấy ý kiến về lệ phí trước bạ',
      docType: 'du_thao',
      typeBadge: 'DỰ THẢO',
      sector: 'Tài chính · Thuế · Ngân hàng · Tín dụng',
      source: 'Cổng Dự thảo Chính phủ',
      commentDeadline: FIXED_NOW - 5 * 86_400_000,
      commentDeadlineLabel: '12/12/2026',
      summary: 'Đã hết hạn góp ý 12/12/2026',
      publishedAt: FIXED_NOW - 20 * 86_400_000,
      url: 'https://chinhphu.vn/du-thao-vbqppl/expired-7901',
      highlights: [],
    },
  ],
};

const SAMPLE_TECH_CYBER: TechCyberSnapshot = {
  updatedAt: FIXED_NOW,
  activeSourceCount: 25,
  infraStatus: [],
  vnPhishingAlerts: [
    {
      id: 'phish-1',
      hostname: 'vcb-ibanking-verify.vn',
      defangedUrl: 'hxxps://vcb-ibanking-verify[.]vn/login',
      score: 92,
      title: 'Vietcombank Auth Verify',
      detectedAt: FIXED_NOW - 3_600_000,
    },
    {
      id: 'phish-2',
      hostname: 'dichvucong-capnhat.vn',
      defangedUrl: 'hxxps://dichvucong-capnhat[.]vn',
      score: 88,
      title: 'Cổng dịch vụ công',
      detectedAt: FIXED_NOW - 7_200_000,
    },
  ],
  items: [
    {
      id: 'cisa-kev:CVE-2026-8811',
      title: 'CVE-2026-8811 Microsoft Exchange & SharePoint Server Remote Code Execution [Active Ransomware]',
      source: 'CISA KEV',
      subCategory: 'cyber',
      cveId: 'CVE-2026-8811',
      cvssScore: 9.8,
      epssPercent: 86.4,
      inCisaKev: true,
      kevRansomwareUse: true,
      corroborationCount: 4,
      publishedAt: FIXED_NOW - 2 * 3_600_000,
      url: 'https://www.cisa.gov/known-exploited-vulnerabilities-catalog',
    },
    {
      id: 'cisa-kev:CVE-2026-8812',
      title: 'CVE-2026-8812 Fortinet FortiOS SSL-VPN Authentication Bypass',
      source: 'VNCERT',
      subCategory: 'cyber',
      cveId: 'CVE-2026-8812',
      cvssScore: 9.4,
      epssPercent: 79.1,
      inCisaKev: true,
      corroborationCount: 3,
      publishedAt: FIXED_NOW - 4 * 3_600_000,
      url: 'https://vncert.vn/advisory/cve-2026-8812',
    },
    {
      id: 'ms:azure-copilot-enterprise',
      title: 'Microsoft Azure AI Foundry & M365 Copilot Enterprise Governance GA for ASEAN Banks',
      source: 'Microsoft Azure Blog',
      subCategory: 'microsoft',
      msTopic: 'product_news',
      msPillar: 'ai_copilot',
      msOrigin: 'official',
      publishedAt: FIXED_NOW - 5 * 3_600_000,
      url: 'https://azure.microsoft.com/en-us/blog/ai-foundry-ga',
    },
    {
      id: 'ms:sentinel-siem',
      title: 'Microsoft Defender & Sentinel Unified SOC Platform Update',
      source: 'Microsoft Security Blog',
      subCategory: 'microsoft',
      msTopic: 'product_news',
      msPillar: 'security_it',
      msOrigin: 'official',
      publishedAt: FIXED_NOW - 6 * 3_600_000,
      url: 'https://www.microsoft.com/en-us/security/blog/sentinel-soc',
    },
  ],
};

const SAMPLE_CLOUDFLARE_RADAR: CloudflareRadarSnapshot = {
  configured: true,
  outages: [],
  anomalies: [],
  bgpHijacks: [],
  bgpLeaks: [],
  vnTopDomains: [],
  vnTelemetry: {
    humanPct: 68,
    botPct: 32,
    l3ProtocolPct: { tcp: 82, udp: 15, icmp: 2, gre: 1 },
    l7AttackOrigins: [],
    l7TargetIndustries: [
      { label: 'Banking & Financial Services', labelVi: 'Ngân hàng & Tài chính', sharePct: 34.2 },
    ],
    aiCrawlers: [],
  },
  updatedAt: FIXED_NOW,
};

const SAMPLE_HPT_SNAPSHOT: HptCompanyIntelSnapshot = {
  updatedAt: FIXED_NOW,
  sourceCount: 8,
  aiSentimentEnabled: true,
  stock: {
    symbol: 'HPT',
    exchange: 'UPCoM · HNX',
    companyName: 'CTCP Dịch vụ Công nghệ Tin học HPT',
    priceThousandVnd: 18.6,
    changePercent: 3.33,
    volume: 42_500,
    priceKind: 'trade',
    sparkline: [17.5, 17.8, 18.1, 18.0, 18.6],
    fundamentals: {
      taxCode: '0301447426',
      peRatio: 11.4,
      pbRatio: 1.28,
      marketCapBillionVnd: 332.5,
      ytdChangePct: 24.5,
    },
    hqLat: 10.77,
    hqLon: 106.7,
    updatedAt: FIXED_NOW,
  },
  brandRadar: {
    verifiedAssets: [
      {
        domain: 'hsoc.hpt.vn',
        kind: 'verified_asset',
        riskScore: 0,
        reasons: ['Subdomain chính thức'],
      },
    ],
    suspiciousLookalikes: [
      {
        domain: 'hpt-portal-login.vn',
        kind: 'suspicious_lookalike',
        riskScore: 88,
        reasons: ['Giả mạo thương hiệu hpt + từ khóa login'],
        dnsActive: true,
        resolvedIp: '103.28.36.99',
      },
      {
        domain: 'htp.vn',
        kind: 'suspicious_lookalike',
        riskScore: 72,
        reasons: ['Typosquatting 1 ký tự'],
        dnsActive: false,
      },
    ],
    scannedCertCount: 145,
    updatedAt: FIXED_NOW,
  },
  items: [
    {
      id: 'wb-tender-1',
      title: 'State Bank of Vietnam — Integrated Core Banking & Cyber Security SIEM System (OP00487225)',
      category: 'bidding_project',
      badge: 'WB PROCUREMENT VN',
      source: 'World Bank Procurement VN',
      publishedAt: FIXED_NOW - 12 * 3_600_000,
      url: 'https://projects.worldbank.org/en/projects-operations/procurement-detail/OP00487225',
      sentiment: 'positive',
      aiVerified: true,
      aiSummary: 'Gói thầu hiện đại hóa ngân hàng lõi và SIEM tạo cơ hội lớn cho mảng SI/HSOC.',
    },
    {
      id: 'bdt-tender-2',
      title: 'HPT trúng gói thầu cung cấp bản quyền Microsoft Cloud & giải pháp bảo mật HSOC cho ngân hàng thương mại',
      category: 'bidding_project',
      badge: 'ĐẤU THẦU',
      source: 'Báo Đấu Thầu',
      publishedAt: FIXED_NOW - 24 * 3_600_000,
      url: 'https://baodauthau.vn/hpt-trung-thau-cloud-hsoc',
      sentiment: 'positive',
      aiVerified: true,
      aiSummary: 'HPT trúng thầu triển khai Microsoft Cloud và giám sát an toàn thông tin HSOC.',
    },
    {
      id: 'hpt-ms-partner',
      title: 'HPT nhận giải thưởng Đối tác Chiến lược Microsoft Solutions Partner mảng Security & Azure tại Việt Nam',
      category: 'it_press_partner',
      badge: 'ĐỐI TÁC CNTT',
      source: 'ICTNews / VietNamNet',
      publishedAt: FIXED_NOW - 36 * 3_600_000,
      url: 'https://vietnamnet.vn/hpt-doi-tac-microsoft-security',
      sentiment: 'positive',
      aiVerified: true,
    },
  ],
};

const SAMPLE_MARKETS: MarketSnapshot = {
  quotes: [
    {
      symbol: 'VN-INDEX',
      name: 'VN-Index',
      group: 'index',
      price: 1282.4,
      changePercent24h: 0.85,
      updatedAt: FIXED_NOW,
      source: 'SSI iBoard',
    },
  ],
  crypto: [],
  fearGreed: null,
  macro: [],
  vn30: [
    {
      symbol: 'FPT',
      name: 'FPT Corp',
      sector: 'Công nghệ',
      priceThousandVnd: 142.5,
      changePercent: 1.42,
      volume: 3_200_000,
      sparkline: [140, 141.2, 142.5],
      updatedAt: FIXED_NOW,
    },
  ],
  hoseMicrostructure: {
    indexValue: 1282.4,
    changePercent: 0.85,
    advances: 240,
    declines: 130,
    unchanged: 60,
    ceiling: 8,
    floor: 2,
    matchedValueBillionVnd: 18_500,
    putThroughValueBillionVnd: 1_400,
    totalValueBillionVnd: 19_900,
    foreignBuyBillionVnd: 1_900,
    foreignSellBillionVnd: 1_550,
    foreignNetBillionVnd: 350,
    topForeignNetBuy: [],
    topForeignNetSell: [],
    sectorFlows: [],
    screenerStocks: [
      {
        symbol: 'CMG',
        name: 'CMC Corp',
        exchange: 'HOSE',
        sector: 'Công nghệ',
        priceThousandVnd: 54.2,
        changePercent: 1.12,
        tradedValueBillionVnd: 48.5,
        foreignNetBillionVnd: 4.2,
      },
    ],
    updatedAt: FIXED_NOW,
    source: 'SSI iBoard',
  },
  updatedAt: FIXED_NOW,
};

describe('Task 6A: Chính sách Forecard #4 (30–90 Day Regulatory Impact & Legislative Pipeline)', () => {
  it('returns zeroed honest scores and empty countdowns when policy snapshot is null or empty', () => {
    const empty = buildVietnamPolicyForecard(null, FIXED_NOW);
    expect(empty.domains).toHaveLength(5);
    const ids = empty.domains.map((d) => d.id);
    expect(ids).toEqual<PolicyDomainId[]>([
      'digital_cyber_ai',
      'banking_capital',
      'real_estate_land',
      'energy_infra',
      'trade_tax_enterprise',
    ]);
    for (const dom of empty.domains) {
      expect(dom.score).toBe(0);
      expect(dom.docCount).toBe(0);
    }
    expect(empty.pipeline.openDraftsCount).toBe(0);
    expect(empty.pipeline.upcomingEffectiveCount).toBe(0);
    expect(empty.pipeline.recentActiveCount).toBe(0);
    expect(empty.pipeline.hubAmendmentsCount).toBe(0);
    expect(empty.countdowns).toEqual([]);
  });

  it('scores 5 regulatory domains using legal graph hub amendments, open du_thao deadlines, effectiveDate, and NQ pillars', () => {
    const forecard = buildVietnamPolicyForecard(SAMPLE_POLICY_SNAPSHOT, FIXED_NOW);

    const byId = new Map(forecard.domains.map((d) => [d.id, d]));
    const digital = byId.get('digital_cyber_ai')!;
    const banking = byId.get('banking_capital')!;
    const realEstate = byId.get('real_estate_land')!;

    expect(digital.hptRelevant).toBe(true);
    expect(digital.tickers).toEqual(['FPT', 'HPT', 'CMG', 'ELC', 'VGI']);
    expect(banking.hptRelevant).toBe(true);
    expect(banking.tickers).toEqual(['VCB', 'BID', 'TCB', 'MBB', 'SSI', 'VND']);
    expect(realEstate.hptRelevant).toBe(false);
    expect(realEstate.tickers).toEqual(['VHM', 'KDH', 'NLG', 'BCM', 'IDC', 'VCG']);

    // digital_cyber_ai has open draft + upcoming decree + recent_active circular + 2 hub amendments + NQ 57
    expect(digital.score).toBeGreaterThanOrEqual(65);
    expect(digital.score).toBeGreaterThan(banking.score);
    expect(banking.score).toBeGreaterThan(realEstate.score);
    expect(realEstate.score).toBe(0);

    // Pipeline funnel excludes expired draft (FIXED_NOW - 5d)
    expect(forecard.pipeline.openDraftsCount).toBe(1);
    expect(forecard.pipeline.upcomingEffectiveCount).toBe(2);
    expect(forecard.pipeline.recentActiveCount).toBe(1);
    expect(forecard.pipeline.hubAmendmentsCount).toBeGreaterThanOrEqual(3);

    // Countdowns sorted by nearest deadline first (8d comment deadline -> ~29d Jan 15 -> ~46d Feb 1)
    expect(forecard.countdowns).toHaveLength(3);
    expect(forecard.countdowns[0]!.id).toBe('pol-draft-cyber');
    expect(forecard.countdowns[0]!.daysRemaining).toBe(8);
    expect(forecard.countdowns[1]!.docCode).toBe('128/2026/NĐ-CP');
    expect(forecard.countdowns[2]!.docCode).toBe('24/2026/TT-NHNN');
    expect(forecard.countdowns[1]!.daysRemaining).toBeLessThan(
      forecard.countdowns[2]!.daysRemaining,
    );
  });

  it('renders PolicyImpactForecardSection inside PolicyLegalTab and routes stock tickers & HPT catalyst clicks', async () => {
    const onOpenStockChart = vi.fn();
    const onJumpToHpt = vi.fn();

    await act(async () => {
      root.render(
        <PolicyImpactForecardSection
          now={FIXED_NOW}
          policyLegal={SAMPLE_POLICY_SNAPSHOT}
          onOpenStockChart={onOpenStockChart}
          onJumpToHpt={onJumpToHpt}
        />,
      );
    });

    expect(container.textContent).toContain('DỰ BÁO ·');
    expect(container.textContent).toContain('30–90');
    expect(container.textContent).toContain('128/2026/NĐ-CP');
    expect(/\p{Extended_Pictographic}/u.test(container.textContent ?? '')).toBe(false);

    // Click affected ticker chip -> onOpenStockChart('FPT')
    const fptChip = container.querySelector<HTMLButtonElement>('button[data-policy-ticker="FPT"]');
    expect(fptChip).not.toBeNull();
    await act(async () => {
      fptChip!.click();
    });
    expect(onOpenStockChart).toHaveBeenCalledWith('FPT');

    // Click HPT compliance catalyst link -> onJumpToHpt()
    const hptCatalystBtn = container.querySelector<HTMLButtonElement>(
      'button[data-policy-hpt-catalyst="digital_cyber_ai"]',
    );
    expect(hptCatalystBtn).not.toBeNull();
    await act(async () => {
      hptCatalystBtn!.click();
    });
    expect(onJumpToHpt).toHaveBeenCalledTimes(1);

    // Verify full PolicyLegalTab integration
    await act(async () => {
      root.render(
        <PolicyLegalTab
          policyLegal={SAMPLE_POLICY_SNAPSHOT}
          onOpenStockChart={onOpenStockChart}
          onJumpToHpt={onJumpToHpt}
        />,
      );
    });
    const vcbChip = container.querySelector<HTMLButtonElement>('button[data-policy-ticker="VCB"]');
    expect(vcbChip).not.toBeNull();
    await act(async () => {
      vcbChip!.click();
    });
    expect(onOpenStockChart).toHaveBeenCalledWith('VCB');
  });
});

describe('Task 6B: HPT mergeDuplicateHptItems aiVerified preservation & atomic disk persistence', () => {
  it('preserves runnerUp sentiment, aiVerified=true, and aiSummary when an unverified scrape wins authority dedup', () => {
    const retainedAiVerified: HptCompanyItem = {
      id: 'hpt-old-google-wrap',
      title: 'HPT trúng gói thầu an toàn thông tin HSOC...',
      category: 'bidding_project',
      badge: 'ĐẤU THẦU',
      source: 'Google News',
      publishedAt: FIXED_NOW - 3_600_000,
      dateLabel: '17/12/2026',
      url: 'https://news.google.com/rss/articles/CBMi123',
      sentiment: 'positive',
      aiVerified: true,
      aiSummary: 'HPT thắng thầu gói giám sát SOC 45 tỷ đồng.',
    };

    const freshUnverifiedHigherAuthority: HptCompanyItem = {
      id: 'hpt-fresh-direct',
      title: 'HPT trúng gói thầu an toàn thông tin HSOC 45 tỷ đồng cho ngân hàng thương mại cổ phần',
      category: 'bidding_project',
      badge: 'ĐẤU THẦU',
      source: 'Báo Đấu Thầu',
      publishedAt: FIXED_NOW,
      dateLabel: '17/12/2026',
      url: 'https://baodauthau.vn/hpt-trung-goi-thau-hsoc-45-ty',
      pdfUrl: 'https://baodauthau.vn/files/decision.pdf',
      sentiment: 'neutral',
    };

    // Regardless of argument order, freshUnverifiedHigherAuthority is winner and retainedAiVerified is runnerUp
    const merged1 = mergeDuplicateHptItems(retainedAiVerified, freshUnverifiedHigherAuthority);
    expect(merged1.url).toBe('https://baodauthau.vn/hpt-trung-goi-thau-hsoc-45-ty');
    expect(merged1.sentiment).toBe('positive');
    expect(merged1.aiVerified).toBe(true);
    expect(merged1.aiSummary).toBe('HPT thắng thầu gói giám sát SOC 45 tỷ đồng.');

    const merged2 = mergeDuplicateHptItems(freshUnverifiedHigherAuthority, retainedAiVerified);
    expect(merged2.sentiment).toBe('positive');
    expect(merged2.aiVerified).toBe(true);
    expect(merged2.aiSummary).toBe('HPT thắng thầu gói giám sát SOC 45 tỷ đồng.');
  });

  it('persists aiHptCache atomically to hpt-ai-sentiment.json (bounded to 500) and reloads across restarts', async () => {
    const cacheDir = makeTempCacheDir();
    const cacheFile = resolve(cacheDir, 'hpt-ai-sentiment.json');

    loadHptAiCache(cacheDir);
    vi.stubEnv('GROQ_API_KEY', 'gsk_test_task6_key');

    const fetchMock = vi.fn(async () => {
      return new Response(
        JSON.stringify({
          choices: [
            {
              message: {
                content:
                  '0|YES|POSITIVE|HPT ký hợp đồng đối tác bảo mật chiến lược Microsoft.\n' +
                  '1|YES|NEGATIVE|HPT không trúng gói thầu thiết bị văn phòng nhỏ.',
              },
            },
          ],
        }),
        { status: 200, headers: { 'content-type': 'application/json' } },
      );
    });
    vi.stubGlobal('fetch', fetchMock);

    const rawItems: HptCompanyItem[] = [
      {
        id: 'item-pos-1',
        title: 'HPT mở rộng hợp tác Microsoft Security & Cloud 2027',
        category: 'it_press_partner',
        badge: 'ĐỐI TÁC',
        source: 'VietNamNet',
        publishedAt: FIXED_NOW,
        url: 'https://vietnamnet.vn/hpt-ms',
        sentiment: 'neutral',
      },
      {
        id: 'item-neg-2',
        title: 'Kết quả lựa chọn nhà thầu gói mua sắm thiết bị có HPT tham dự',
        category: 'bidding_project',
        badge: 'ĐẤU THẦU',
        source: 'Báo Đấu Thầu',
        publishedAt: FIXED_NOW - 1_000,
        url: 'https://baodauthau.vn/ket-qua-goi-thau',
        sentiment: 'neutral',
      },
    ];

    const firstRun = await maybeEnrichHptWithGroqSentiment(rawItems);
    expect(firstRun.aiEnabled).toBe(true);
    expect(firstRun.items[0]!.sentiment).toBe('positive');
    expect(firstRun.items[0]!.aiVerified).toBe(true);
    expect(firstRun.items[1]!.sentiment).toBe('negative');
    expect(firstRun.items[1]!.aiVerified).toBe(true);
    expect(fetchMock).toHaveBeenCalledTimes(1);
    expect(existsSync(cacheFile)).toBe(true);

    // Simulate process restart: clear RAM map and reload from disk
    aiHptCache.clear();
    expect(aiHptCache.size).toBe(0);
    loadHptAiCache(cacheDir);
    expect(aiHptCache.size).toBe(2);

    // Second run with same IDs makes ZERO LLM network calls and restores sentiment + aiVerified
    fetchMock.mockClear();
    const secondRun = await maybeEnrichHptWithGroqSentiment(rawItems);
    expect(fetchMock).toHaveBeenCalledTimes(0);
    expect(secondRun.items[0]!.sentiment).toBe('positive');
    expect(secondRun.items[0]!.aiVerified).toBe(true);
    expect(secondRun.items[0]!.aiSummary).toContain('Microsoft');
    expect(secondRun.items[1]!.sentiment).toBe('negative');
    expect(secondRun.items[1]!.aiVerified).toBe(true);

    // Verify 500-entry cap on disk reload & buildProductionRuntime hydration
    const rawSaved = JSON.parse(readFileSync(cacheFile, 'utf8')) as unknown[];
    expect(Array.isArray(rawSaved)).toBe(true);
    expect(rawSaved.length).toBe(2);

    const oversized = Array.from({ length: 525 }, (_, i) => [
      `bulk-${i}`,
      { isHpt: true, sentiment: 'positive', summary: `Bản tin ${i}` },
    ]);
    writeFileSync(cacheFile, JSON.stringify(oversized), 'utf8');
    buildProductionRuntime(cacheDir);
    expect(aiHptCache.size).toBe(500);
    expect(aiHptCache.has('bulk-0')).toBe(false);
    expect(aiHptCache.has('bulk-524')).toBe(true);
  });

  it('falls back gracefully to RAM-only when loadHptAiCache was not called', async () => {
    resetHptAiCacheForTest();
    const untouchedDir = makeTempCacheDir();
    vi.stubEnv('GROQ_API_KEY', 'gsk_test_ram_only');
    vi.stubGlobal(
      'fetch',
      vi.fn(async () =>
        new Response(
          JSON.stringify({
            choices: [{ message: { content: '0|YES|POSITIVE|HPT tăng trưởng tốt.' } }],
          }),
          { status: 200, headers: { 'content-type': 'application/json' } },
        ),
      ),
    );

    const res = await maybeEnrichHptWithGroqSentiment([
      {
        id: 'ram-only-1',
        title: 'HPT công bố kết quả kinh doanh quý 4',
        category: 'exchange_filing',
        badge: 'CBTT',
        source: 'HNX',
        publishedAt: FIXED_NOW,
        url: 'https://hnx.vn/hpt-q4',
        sentiment: 'neutral',
      },
    ]);
    expect(res.items[0]!.aiVerified).toBe(true);
    expect(existsSync(resolve(untouchedDir, 'hpt-ai-sentiment.json'))).toBe(false);
  });
});

describe('Task 6C: HPT Forecard #5 (3-Pillar Demand Catalyst, Sentiment-Liquidity & Active Brand Posture)', () => {
  it('computes 3-pillar demand scores, authority-weighted sentiment pulse, IT peer comparison, and DNS brand posture', () => {
    const forecard = buildHptExecutiveForecard({
      now: FIXED_NOW,
      hptIntel: SAMPLE_HPT_SNAPSHOT,
      policyLegal: SAMPLE_POLICY_SNAPSHOT,
      techCyber: SAMPLE_TECH_CYBER,
      cloudflareRadar: SAMPLE_CLOUDFLARE_RADAR,
      markets: SAMPLE_MARKETS,
    });

    expect(forecard.demandScore).toBeGreaterThanOrEqual(60);
    expect(forecard.demandScore).toBeLessThanOrEqual(100);
    expect(forecard.outlookLabel.length).toBeGreaterThan(3);

    const pillarIds = forecard.demandPillars.map((p) => p.id);
    expect(pillarIds).toEqual<HptDemandPillarId[]>([
      'hsoc_cyber',
      'cloud_microsoft',
      'gov_banking_si',
    ]);

    const hsoc = forecard.demandPillars.find((p) => p.id === 'hsoc_cyber')!;
    const cloud = forecard.demandPillars.find((p) => p.id === 'cloud_microsoft')!;
    const si = forecard.demandPillars.find((p) => p.id === 'gov_banking_si')!;

    expect(hsoc.score).toBeGreaterThanOrEqual(60);
    expect(cloud.score).toBeGreaterThanOrEqual(50);
    expect(si.score).toBeGreaterThanOrEqual(55);
    expect(si.evidence.some((e) => e.url.includes('worldbank.org') || e.url.includes('baodauthau.vn'))).toBe(
      true,
    );

    // Media Sentiment & Stock Liquidity Pulse
    expect(forecard.mediaStockPulse.positiveCount).toBe(3);
    expect(forecard.mediaStockPulse.negativeCount).toBe(0);
    expect(forecard.mediaStockPulse.neutralCount).toBe(0);
    expect(forecard.mediaStockPulse.aiVerifiedCount).toBe(3);
    expect(forecard.mediaStockPulse.sentimentScore).toBe(100);
    expect(forecard.mediaStockPulse.priceThousandVnd).toBe(18.6);
    expect(forecard.mediaStockPulse.peers.map((p) => p.symbol)).toEqual(
      expect.arrayContaining(['FPT', 'CMG', 'VN-INDEX']),
    );

    // Brand posture: active DNS lookalike -> critical_active_dns
    expect(forecard.brandPosture.level).toBe('critical_active_dns');
    expect(forecard.brandPosture.activeDnsCount).toBe(1);
    expect(forecard.brandPosture.inactiveCertCount).toBe(1);

    // Inactive certs only -> watch_inactive_certs
    const inactiveOnly = buildHptExecutiveForecard({
      now: FIXED_NOW,
      hptIntel: {
        ...SAMPLE_HPT_SNAPSHOT,
        brandRadar: {
          ...SAMPLE_HPT_SNAPSHOT.brandRadar!,
          suspiciousLookalikes: [
            {
              domain: 'htp.vn',
              kind: 'suspicious_lookalike',
              riskScore: 70,
              reasons: ['Typosquatting'],
              dnsActive: false,
            },
          ],
        },
      },
    });
    expect(inactiveOnly.brandPosture.level).toBe('watch_inactive_certs');

    // Authority-weighted sentiment: 1 AI-verified positive filing outweighs 1 unverified negative forum post
    const mixedAuthority = buildHptExecutiveForecard({
      now: FIXED_NOW,
      hptIntel: {
        ...SAMPLE_HPT_SNAPSHOT,
        items: [
          {
            id: 'auth-filing-pos',
            title: 'HPT công bố nghị quyết chia cổ tức bằng tiền',
            category: 'exchange_filing',
            badge: 'CBTT · HNX',
            source: 'HNX',
            publishedAt: FIXED_NOW - 3_600_000,
            url: 'https://hnx.vn/cbtt-hpt',
            sentiment: 'positive',
            aiVerified: true,
          },
          {
            id: 'unverified-forum-neg',
            title: 'Bình luận diễn đàn nhỏ lẻ về thanh khoản UPCoM',
            category: 'press_social',
            badge: 'DIỄN ĐÀN',
            source: 'Forum',
            publishedAt: FIXED_NOW - 15 * 86_400_000,
            url: 'https://example.com/forum',
            sentiment: 'negative',
          },
        ],
      },
    });
    expect(mixedAuthority.mediaStockPulse.positiveCount).toBe(1);
    expect(mixedAuthority.mediaStockPulse.negativeCount).toBe(1);
    expect(mixedAuthority.mediaStockPulse.sentimentScore).toBeGreaterThan(35);

    // Clean brand radar -> nominal
    const nominal = buildHptExecutiveForecard({
      now: FIXED_NOW,
      hptIntel: {
        ...SAMPLE_HPT_SNAPSHOT,
        brandRadar: {
          ...SAMPLE_HPT_SNAPSHOT.brandRadar!,
          suspiciousLookalikes: [],
        },
      },
    });
    expect(nominal.brandPosture.level).toBe('nominal');
  });

  it('renders HptExecutiveForecardSection & HptCorporateTab and opens HPT technical chart on click', async () => {
    const onOpenStockChart = vi.fn();

    await act(async () => {
      root.render(
        <HptExecutiveForecardSection
          now={FIXED_NOW}
          hptIntel={SAMPLE_HPT_SNAPSHOT}
          policyLegal={SAMPLE_POLICY_SNAPSHOT}
          techCyber={SAMPLE_TECH_CYBER}
          cloudflareRadar={SAMPLE_CLOUDFLARE_RADAR}
          markets={SAMPLE_MARKETS}
          onOpenStockChart={onOpenStockChart}
        />,
      );
    });

    expect(container.textContent).toContain('DỰ BÁO HPT ·');
    expect(container.textContent).toContain('HSOC');
    expect(container.textContent).toContain('Microsoft');
    expect(container.textContent).toContain('hpt-portal-login.vn');
    expect(container.textContent).toContain('Mở biểu đồ kỹ thuật HPT');
    expect(/\p{Extended_Pictographic}/u.test(container.textContent ?? '')).toBe(false);

    const chartBtn = [...container.querySelectorAll('button')].find((b) =>
      b.textContent?.includes('Mở biểu đồ kỹ thuật HPT'),
    );
    expect(chartBtn).toBeDefined();
    await act(async () => {
      chartBtn!.click();
    });
    expect(onOpenStockChart).toHaveBeenCalledWith('HPT');

    // Also verify HptCorporateTab renders Forecard without adding extra <details> elements
    onOpenStockChart.mockClear();
    const noBrandSnapshot: HptCompanyIntelSnapshot = {
      ...SAMPLE_HPT_SNAPSHOT,
      brandRadar: undefined,
    };
    await act(async () => {
      root.render(
        <HptCorporateTab
          hptIntel={noBrandSnapshot}
          policyLegal={SAMPLE_POLICY_SNAPSHOT}
          techCyber={SAMPLE_TECH_CYBER}
          cloudflareRadar={SAMPLE_CLOUDFLARE_RADAR}
          markets={SAMPLE_MARKETS}
          sentimentStats={{ pos: 3, neg: 0, neu: 0, total: 3 }}
          onOpenStockChart={onOpenStockChart}
        />,
      );
    });

    const detailsSummaries = [...container.querySelectorAll('details')].map(
      (d) => d.querySelector('summary')?.textContent,
    );
    expect(detailsSummaries).toEqual(['Định giá & nguồn số liệu', 'Nguồn tra cứu gốc']);

    const tabChartBtn = [...container.querySelectorAll('button')].find((b) =>
      b.textContent?.includes('Mở biểu đồ kỹ thuật HPT'),
    );
    expect(tabChartBtn).toBeDefined();
    await act(async () => {
      tabChartBtn!.click();
    });
    expect(onOpenStockChart).toHaveBeenCalledWith('HPT');
  });

  it('wires Policy -> HPT cross-tab navigation and cross-collector props through RightIntelPanel', async () => {
    await act(async () => {
      root.render(
        <RightIntelPanel
          initialTab="policy"
          markets={SAMPLE_MARKETS}
          predictions={[]}
          news={[]}
          policyLegal={SAMPLE_POLICY_SNAPSHOT}
          techCyber={SAMPLE_TECH_CYBER}
          cloudflareRadar={SAMPLE_CLOUDFLARE_RADAR}
          hptIntel={SAMPLE_HPT_SNAPSHOT}
          vessels={[]}
          geopolitics={[]}
          cyberThreats={[]}
          priceFlashes={{}}
          streamConnected={true}
        />,
      );
    });

    // Wait for lazy PolicyLegalTab to mount
    await act(async () => {
      await new Promise((r) => setTimeout(r, 30));
    });

    const hptJumpBtn = container.querySelector<HTMLButtonElement>(
      'button[data-policy-hpt-catalyst="digital_cyber_ai"]',
    );
    expect(hptJumpBtn).not.toBeNull();

    await act(async () => {
      hptJumpBtn!.click();
      await new Promise((r) => setTimeout(r, 30));
    });

    // Active tab switched to HPT and HptExecutiveForecardSection received cross-tab props
    const activeHptPanel = container.querySelector('.spa-tab-active');
    expect(activeHptPanel?.textContent).toContain('Mở biểu đồ kỹ thuật HPT');
    expect(activeHptPanel?.textContent).toContain('hpt-portal-login.vn');
    expect(activeHptPanel?.textContent).toContain('FPT');
  });
});
