import { buildVietnamCyberForecard } from './cyber-ai-forecard';
import type {
  CloudflareRadarSnapshot,
  HptCompanyIntelSnapshot,
  HptCompanyItem,
  HptCtDomainEntry,
  HptInfostealerPosture,
  MarketSnapshot,
  PolicyLegalSnapshot,
  TechCyberSnapshot,
} from './types';

function clamp(value: number, min: number, max: number): number {
  return Math.max(min, Math.min(max, value));
}

function round2(value: number): number {
  if (!Number.isFinite(value)) return 0;
  const r = Number(value.toFixed(2));
  return Object.is(r, -0) ? 0 : r;
}

export type HptDemandPillarId = 'hsoc_cyber' | 'cloud_microsoft' | 'gov_banking_si';

export type HptPillarLevel = 'low' | 'moderate' | 'high';

export type HptBrandPostureLevel =
  | 'nominal'
  | 'watch_inactive_certs'
  | 'critical_active_dns';

export interface HptForecardEvidenceLink {
  id: string;
  title: string;
  source: string;
  url: string;
  kind: 'tender' | 'policy' | 'cyber' | 'microsoft' | 'hpt';
}

export interface HptDemandPillar {
  id: HptDemandPillarId;
  labelVi: string;
  score: number;
  level: HptPillarLevel;
  statusLabelVi: string;
  driversVi: string[];
  evidence: HptForecardEvidenceLink[];
}

export interface HptPeerQuoteSummary {
  symbol: string;
  priceDisplay?: string;
  changePercent: number | null;
}

export interface HptMediaStockPulse {
  totalCount: number;
  positiveCount: number;
  negativeCount: number;
  neutralCount: number;
  aiVerifiedCount: number;
  sentimentScore: number;
  sentimentLabelVi: string;
  priceThousandVnd?: number;
  changePercent?: number;
  volume?: number;
  priceKind?: 'trade' | 'reference';
  peRatio?: number;
  pbRatio?: number;
  marketCapBillionVnd?: number;
  ytdChangePct?: number;
  sparkline: number[];
  peers: HptPeerQuoteSummary[];
  relativeVsItPeersPct?: number;
}

export interface HptBrandPostureSummary {
  level: HptBrandPostureLevel;
  statusLabelVi: string;
  actionableSummaryVi: string;
  activeDnsCount: number;
  inactiveCertCount: number;
  verifiedAssetCount: number;
  scannedCertCount: number;
  alerts: HptCtDomainEntry[];
  infostealer?: HptInfostealerPosture;
}

export interface HptExecutiveForecard {
  generatedAt: number;
  horizonLabel: '30–90 ngày';
  demandScore: number;
  outlookLabel: string;
  demandPillars: HptDemandPillar[];
  mediaStockPulse: HptMediaStockPulse;
  brandPosture: HptBrandPostureSummary;
}

export interface BuildHptExecutiveForecardInput {
  now?: number;
  hptIntel?: HptCompanyIntelSnapshot | null;
  policyLegal?: PolicyLegalSnapshot | null;
  techCyber?: TechCyberSnapshot | null;
  cloudflareRadar?: CloudflareRadarSnapshot | null;
  markets?: MarketSnapshot | null;
}

const POLICY_CYBER_RE =
  /(?:an\s+toàn\s+thông\s+tin|an\s+ninh\s+mạng|attt|bảo\s+vệ\s+dữ\s+liệu|luật\s+dữ\s+liệu|dữ\s+liệu\s+số|dữ\s+liệu\s+cá\s+nhân|cấp\s+độ\s*[345]|sinh\s+trắc\s+học|định\s+danh|xác\s+thực|57-nq\/tw|nghị\s+quyết\s*(?:số\s*)?57\b)/iu;

const POLICY_CLOUD_DX_RE =
  /(?:chuyển\s+đổi\s+số|điện\s+toán\s+đám\s+mây|đám\s+mây|\bcloud\b|trí\s+tuệ\s+nhân\s+tạo|\bai\b|hạ\s+tầng\s+số|công\s+nghệ\s+số|chính\s+phủ\s+số|giao\s+dịch\s+điện\s+tử|57-nq\/tw|nghị\s+quyết\s*(?:số\s*)?57\b|tt-bkhcn)/iu;

const POLICY_GOV_BANKING_SI_RE =
  /(?:ngân\s+hàng|nhnn|tt-nhnn|tổ\s+chức\s+tín\s+dụng|sinh\s+trắc\s+học|thanh\s+toán|kho\s+bạc|thuế|hải\s+quan|đấu\s+thầu|đầu\s+tư\s+công|chính\s+phủ\s+số|chính\s+phủ\s+điện\s+tử|dịch\s+vụ\s+công)/iu;

const HPT_CYBER_RE =
  /(?:\bhsoc\b|an\s+toàn\s+thông\s+tin|an\s+ninh\s+mạng|bảo\s+mật|\bsoc\b|\bsiem\b|vnisa|pentest|iso\s*27001|fortinet|palo\s+alto|crowdstrike|qradar|sentinel|defender|cyber\s*security)/iu;

const HPT_CLOUD_MS_RE =
  /(?:microsoft|azure|\bcloud\b|đám\s+mây|copilot|\bm365\b|office\s*365|solutions\s+partner|bản\s+quyền|chuyển\s+đổi\s+số|vinasa|vmware|ibm|cisco|oracle|red\s+hat)/iu;

const HPT_SI_GOV_BANK_RE =
  /(?:ngân\s+hàng|\bbank\b|core\s+banking|nhnn|kho\s+bạc|thuế|hải\s+quan|bộ\s+tài\s+chính|chính\s+phủ|dịch\s+vụ\s+công|tích\s+hợp\s+hệ\s+thống|hiện\s+đại\s+hóa)/iu;

const TECH_MS_ENTERPRISE_RE =
  /\b(microsoft|azure|copilot|m365|office\s*365|entra|sentinel|defender|sharepoint|exchange|dynamics\s*365|windows\s+server|sql\s+server)\b/i;

function classifyPillarLevel(score: number): {
  level: HptPillarLevel;
  statusLabelVi: string;
} {
  if (score >= 60) return { level: 'high', statusLabelVi: 'Xúc tác mạnh' };
  if (score >= 30) return { level: 'moderate', statusLabelVi: 'Khả quan' };
  return { level: 'low', statusLabelVi: 'Theo dõi' };
}

function classifyOutlookLabel(demandScore: number): string {
  if (demandScore >= 65) return 'Xúc tác Cầu Mạnh (30–90N)';
  if (demandScore >= 35) return 'Động lực Khả quan';
  if (demandScore > 0) return 'Ổn định · Theo dõi';
  return 'Chưa có tín hiệu mới';
}

function pushUniqueEvidence(
  list: HptForecardEvidenceLink[],
  candidate: HptForecardEvidenceLink,
  maxItems = 3,
): void {
  if (list.length >= maxItems) return;
  if (!candidate.url || list.some((e) => e.url === candidate.url || e.id === candidate.id)) {
    return;
  }
  list.push(candidate);
}

function computeAuthorityWeight(item: HptCompanyItem, now: number): number {
  let weight = 1.0;
  switch (item.category) {
    case 'exchange_filing':
      weight = 2.0;
      break;
    case 'bidding_project':
      weight = 1.8;
      break;
    case 'it_press_partner':
      weight = 1.4;
      break;
    case 'press_social':
      weight = 1.0;
      break;
  }
  if (item.aiVerified) {
    weight *= 1.35;
  }
  if (item.dateLabel !== 'Không rõ ngày' && now - item.publishedAt <= 7 * 86_400_000) {
    weight *= 1.2;
  }
  return weight;
}

function extractMarketPeers(markets?: MarketSnapshot | null): HptPeerQuoteSummary[] {
  if (!markets) return [];
  const peers: HptPeerQuoteSummary[] = [];
  const targetItSymbols = ['FPT', 'CMG', 'ELC'] as const;

  for (const sym of targetItSymbols) {
    const vn30Match = markets.vn30?.find((s) => s.symbol === sym);
    if (vn30Match) {
      const pxThousand = vn30Match.closeThousandVnd ?? vn30Match.priceThousandVnd;
      peers.push({
        symbol: sym,
        priceDisplay: `${Math.round(pxThousand * 1000).toLocaleString('en-US')}₫`,
        changePercent:
          typeof vn30Match.changePercent === 'number' && Number.isFinite(vn30Match.changePercent)
            ? round2(vn30Match.changePercent)
            : null,
      });
      continue;
    }
    const scrMatch = markets.hoseMicrostructure?.screenerStocks?.find((s) => s.symbol === sym);
    if (scrMatch) {
      peers.push({
        symbol: sym,
        priceDisplay: `${Math.round(scrMatch.priceThousandVnd * 1000).toLocaleString('en-US')}₫`,
        changePercent:
          typeof scrMatch.changePercent === 'number' && Number.isFinite(scrMatch.changePercent)
            ? round2(scrMatch.changePercent)
            : null,
      });
    }
  }

  const vnIndexQuote = markets.quotes?.find((q) => q.symbol === 'VN-INDEX');
  if (vnIndexQuote) {
    peers.push({
      symbol: 'VN-INDEX',
      priceDisplay: vnIndexQuote.price.toFixed(1),
      changePercent:
        typeof vnIndexQuote.changePercent24h === 'number' &&
        Number.isFinite(vnIndexQuote.changePercent24h)
          ? round2(vnIndexQuote.changePercent24h)
          : null,
    });
  } else if (markets.hoseMicrostructure && markets.hoseMicrostructure.indexValue > 0) {
    peers.push({
      symbol: 'VN-INDEX',
      priceDisplay: markets.hoseMicrostructure.indexValue.toFixed(1),
      changePercent:
        typeof markets.hoseMicrostructure.changePercent === 'number' &&
        Number.isFinite(markets.hoseMicrostructure.changePercent)
          ? round2(markets.hoseMicrostructure.changePercent)
          : null,
    });
  }

  return peers;
}

export function buildHptExecutiveForecard(
  input: BuildHptExecutiveForecardInput,
): HptExecutiveForecard {
  const now = typeof input.now === 'number' && Number.isFinite(input.now) ? input.now : Date.now();
  const hptItems = input.hptIntel?.items ?? [];
  const policyItems = input.policyLegal?.items ?? [];
  const techItems = input.techCyber?.items ?? [];
  const vnPhishingCount = input.techCyber?.vnPhishingAlerts?.length ?? 0;
  const radar = input.cloudflareRadar ?? null;

  // Reuse Task 5 Cyber Forecard for enterprise stack CVE imminence & KEV pressure
  const cyberForecard = buildVietnamCyberForecard({
    now,
    techCyber: input.techCyber,
    cloudflareRadar: radar,
  });

  // --------------------------------------------------------------------------
  // Pillar 1: 'hsoc_cyber' — An toàn thông tin · HSOC & SOC/SIEM
  // --------------------------------------------------------------------------
  let hsocRaw = 0;
  const hsocDrivers: string[] = [];
  const hsocEvidence: HptForecardEvidenceLink[] = [];

  const enterpriseStackCves = cyberForecard.imminentCves.filter(
    (c) => c.isVnEnterpriseStack && (c.inCisaKev || c.imminenceScore >= 50),
  );
  if (enterpriseStackCves.length > 0) {
    hsocRaw += Math.min(
      36,
      enterpriseStackCves.length * 14 + (cyberForecard.activeKevCount > 0 ? 8 : 0),
    );
    const stacks = [
      ...new Set(enterpriseStackCves.map((c) => c.matchedStackLabel).filter(Boolean)),
    ].slice(0, 2);
    hsocDrivers.push(
      `${enterpriseStackCves.length} lỗ hổng hạ tầng DN (${stacks.join(', ') || 'KEV'}) thúc đẩy vá khẩn & giám sát SIEM`,
    );
    const leadCve = enterpriseStackCves[0]!;
    pushUniqueEvidence(hsocEvidence, {
      id: `cve:${leadCve.cveId}`,
      title: `${leadCve.cveId} — ${leadCve.title}`,
      source: leadCve.source,
      url: leadCve.url,
      kind: 'cyber',
    });
  }

  const l7DdosElevated =
    (radar?.vnTelemetry?.l7TargetIndustries ?? []).some((i) => i.sharePct >= 15) ||
    (radar?.vnTelemetry?.botPct ?? 0) >= 35 ||
    (radar?.bgpHijacks ?? []).some((h) => h.isVietnamInvolved);

  if (vnPhishingCount > 0 || l7DdosElevated) {
    if (vnPhishingCount > 0) hsocRaw += Math.min(16, vnPhishingCount * 5);
    if (l7DdosElevated) hsocRaw += 12;
    hsocDrivers.push(
      vnPhishingCount > 0 && l7DdosElevated
        ? `${vnPhishingCount} cảnh báo PhishStats .vn & sóng DDoS L7 nhắm tài chính/dịch vụ công`
        : vnPhishingCount > 0
          ? `${vnPhishingCount} tên miền lừa đảo .vn kích hoạt cầu chống giả mạo & SOC`
          : 'Áp lực DDoS L7 / định tuyến BGP bất thường tại Việt Nam',
    );
  }

  const cyberPolicies = policyItems.filter(
    (p) =>
      p.pillarResolution === '57' ||
      POLICY_CYBER_RE.test(`${p.title} ${p.sector} ${p.summary ?? ''} ${p.docCode ?? ''}`),
  );
  if (cyberPolicies.length > 0) {
    hsocRaw += Math.min(26, cyberPolicies.length * 10);
    hsocDrivers.push(
      `${cyberPolicies.length} văn bản/dự thảo ATTT · Dữ liệu · NQ 57 yêu cầu nâng chuẩn bảo mật`,
    );
    const leadPol = cyberPolicies[0]!;
    pushUniqueEvidence(hsocEvidence, {
      id: `pol:${leadPol.id}`,
      title: leadPol.title,
      source: leadPol.source,
      url: leadPol.url,
      kind: 'policy',
    });
  }

  const hptCyberItems = hptItems.filter((it) =>
    HPT_CYBER_RE.test(`${it.title} ${it.aiSummary ?? ''}`),
  );
  if (hptCyberItems.length > 0) {
    hsocRaw += Math.min(24, hptCyberItems.length * 11);
    hsocDrivers.push(`${hptCyberItems.length} dự án/tin tức bảo mật HSOC & SIEM liên quan HPT`);
    const leadHpt = hptCyberItems[0]!;
    pushUniqueEvidence(hsocEvidence, {
      id: `hpt:${leadHpt.id}`,
      title: leadHpt.title,
      source: leadHpt.source,
      url: leadHpt.url,
      kind: leadHpt.category === 'bidding_project' ? 'tender' : 'hpt',
    });
  }

  const hsocScore = clamp(Math.round(hsocRaw), 0, 100);
  const hsocClass = classifyPillarLevel(hsocScore);

  // --------------------------------------------------------------------------
  // Pillar 2: 'cloud_microsoft' — Hạ tầng Cloud · Bản quyền & AI Microsoft
  // --------------------------------------------------------------------------
  let cloudRaw = 0;
  const cloudDrivers: string[] = [];
  const cloudEvidence: HptForecardEvidenceLink[] = [];

  const msTechItems = techItems.filter(
    (it) =>
      it.subCategory === 'microsoft' ||
      TECH_MS_ENTERPRISE_RE.test(`${it.title} ${it.excerpt ?? ''}`),
  );
  if (msTechItems.length > 0) {
    cloudRaw += Math.min(34, msTechItems.length * 9);
    cloudDrivers.push(
      `${msTechItems.length} bản tin sản phẩm & kiến trúc Microsoft Cloud / Copilot / Security`,
    );
    const leadMs =
      msTechItems.find((i) => i.subCategory === 'microsoft') ?? msTechItems[0]!;
    pushUniqueEvidence(cloudEvidence, {
      id: `ms:${leadMs.id}`,
      title: leadMs.titleVi || leadMs.title,
      source: leadMs.source,
      url: leadMs.url,
      kind: 'microsoft',
    });
  }

  const cloudPolicies = policyItems.filter(
    (p) =>
      p.pillarResolution === '57' ||
      POLICY_CLOUD_DX_RE.test(`${p.title} ${p.sector} ${p.summary ?? ''} ${p.docCode ?? ''}`),
  );
  if (cloudPolicies.length > 0) {
    cloudRaw += Math.min(28, cloudPolicies.length * 10);
    cloudDrivers.push(
      `${cloudPolicies.length} hành lang pháp lý Chuyển đổi số · Cloud · AI (NQ 57)`,
    );
    const leadPol = cloudPolicies[0]!;
    pushUniqueEvidence(cloudEvidence, {
      id: `pol:${leadPol.id}`,
      title: leadPol.title,
      source: leadPol.source,
      url: leadPol.url,
      kind: 'policy',
    });
  }

  const hptCloudItems = hptItems.filter(
    (it) =>
      it.category === 'it_press_partner' ||
      HPT_CLOUD_MS_RE.test(`${it.title} ${it.aiSummary ?? ''}`),
  );
  if (hptCloudItems.length > 0) {
    cloudRaw += Math.min(28, hptCloudItems.length * 12);
    cloudDrivers.push(
      `${hptCloudItems.length} tin đối tác chiến lược / gói bản quyền Cloud & Microsoft của HPT`,
    );
    const leadHpt = hptCloudItems[0]!;
    pushUniqueEvidence(cloudEvidence, {
      id: `hpt:${leadHpt.id}`,
      title: leadHpt.title,
      source: leadHpt.source,
      url: leadHpt.url,
      kind: leadHpt.category === 'bidding_project' ? 'tender' : 'hpt',
    });
  }

  const cloudScore = clamp(Math.round(cloudRaw), 0, 100);
  const cloudClass = classifyPillarLevel(cloudScore);

  // --------------------------------------------------------------------------
  // Pillar 3: 'gov_banking_si' — Tích hợp Hệ thống Ngân hàng & Đấu thầu ĐTC/WB
  // --------------------------------------------------------------------------
  let siRaw = 0;
  const siDrivers: string[] = [];
  const siEvidence: HptForecardEvidenceLink[] = [];

  const tenderItems = hptItems.filter(
    (it) =>
      it.category === 'bidding_project' ||
      it.source === 'World Bank Procurement VN' ||
      it.source === 'MuaSắmCông (Bộ Tài chính)' ||
      /đấu\s+thầu|trúng\s+thầu|gói\s+thầu|mời\s+thầu|muasamcong|world\s+bank/iu.test(
        `${it.title} ${it.source}`,
      ),
  );
  if (tenderItems.length > 0) {
    const positiveTenders = tenderItems.filter((t) => t.sentiment === 'positive').length;
    siRaw += Math.min(48, tenderItems.length * 16 + positiveTenders * 6);
    const mscCount = tenderItems.filter(
      (t) =>
        t.source.includes('MuaSắmCông') ||
        Boolean(t.muasamcongUrl),
    ).length;
    const wbCount = tenderItems.filter((t) => t.source === 'World Bank Procurement VN').length;
    const srcBreakdown = [
      mscCount > 0 ? `${mscCount} gói MuaSắmCông` : '',
      wbCount > 0 ? `${wbCount} thông báo World Bank VN` : '',
    ]
      .filter(Boolean)
      .join(', ');
    siDrivers.push(
      srcBreakdown
        ? `${tenderItems.length} gói thầu CNTT/SI (${srcBreakdown})`
        : `${tenderItems.length} thông tin đấu thầu & triển khai tích hợp hệ thống`,
    );
    for (const t of tenderItems.slice(0, 2)) {
      pushUniqueEvidence(siEvidence, {
        id: `tender:${t.id}`,
        title: t.title,
        source: t.source,
        url: t.url,
        kind: 'tender',
      });
    }
  }

  const openIctTenders = input.hptIntel?.publicProcurement?.openIctTenders ?? [];
  const portalStats = input.hptIntel?.publicProcurement?.muasamcongStats ?? null;
  if (openIctTenders.length > 0) {
    siRaw += Math.min(14, openIctTenders.length * 3);
    siDrivers.push(
      `${openIctTenders.length} gói CNTT đang mời thầu trên MuaSắmCông${
        portalStats?.totalBid ? ` (toàn hệ thống ${portalStats.totalBid.toLocaleString('en-US')} gói lũy kế)` : ''
      }`,
    );
    const leadOpen = openIctTenders[0]!;
    pushUniqueEvidence(siEvidence, {
      id: `open-msc:${leadOpen.tbmtCode}`,
      title: `[${leadOpen.tbmtCode}] ${leadOpen.title}`,
      source: 'MuaSắmCông (Bộ Tài chính)',
      url: leadOpen.muasamcongUrl,
      kind: 'tender',
    });
  }

  const siPolicies = policyItems.filter((p) =>
    POLICY_GOV_BANKING_SI_RE.test(`${p.title} ${p.sector} ${p.summary ?? ''} ${p.docCode ?? ''}`),
  );
  if (siPolicies.length > 0) {
    siRaw += Math.min(30, siPolicies.length * 11);
    siDrivers.push(
      `${siPolicies.length} quy định NHNN / Đấu thầu / Chính phủ số thúc đẩy đầu tư CNTT`,
    );
    const leadPol = siPolicies[0]!;
    pushUniqueEvidence(siEvidence, {
      id: `pol:${leadPol.id}`,
      title: leadPol.title,
      source: leadPol.source,
      url: leadPol.url,
      kind: 'policy',
    });
  }

  const extraSiHpt = hptItems.filter(
    (it) =>
      !tenderItems.includes(it) &&
      HPT_SI_GOV_BANK_RE.test(`${it.title} ${it.aiSummary ?? ''}`),
  );
  if (extraSiHpt.length > 0) {
    siRaw += Math.min(18, extraSiHpt.length * 8);
    siDrivers.push(`${extraSiHpt.length} tin hợp tác khối Ngân hàng / Cơ quan nhà nước`);
  }

  const siScore = clamp(Math.round(siRaw), 0, 100);
  const siClass = classifyPillarLevel(siScore);

  const demandPillars: HptDemandPillar[] = [
    {
      id: 'hsoc_cyber',
      labelVi: 'An toàn thông tin · HSOC & SOC/SIEM',
      score: hsocScore,
      ...hsocClass,
      driversVi:
        hsocDrivers.length > 0
          ? hsocDrivers
          : ['Chưa ghi nhận chiến dịch khai thác KEV hoặc văn bản ATTT mới đột biến'],
      evidence: hsocEvidence,
    },
    {
      id: 'cloud_microsoft',
      labelVi: 'Hạ tầng Cloud · Bản quyền & AI Microsoft',
      score: cloudScore,
      ...cloudClass,
      driversVi:
        cloudDrivers.length > 0
          ? cloudDrivers
          : ['Chưa ghi nhận tín hiệu đối tác Cloud / Microsoft mới trong kỳ'],
      evidence: cloudEvidence,
    },
    {
      id: 'gov_banking_si',
      labelVi: 'Tích hợp Hệ thống Ngân hàng & Đấu thầu ĐTC/WB',
      score: siScore,
      ...siClass,
      driversVi:
        siDrivers.length > 0
          ? siDrivers
          : ['Chưa ghi nhận gói thầu CNTT mới từ MuaSắmCông, World Bank VN hoặc Báo Đấu Thầu'],
      evidence: siEvidence,
    },
  ];

  const highPillarCount = demandPillars.filter((p) => p.score >= 60).length;
  const synergyBonus = highPillarCount >= 2 ? 4 : 0;
  const demandScore = clamp(
    Math.round(hsocScore * 0.35 + cloudScore * 0.3 + siScore * 0.35 + synergyBonus),
    0,
    100,
  );
  const outlookLabel = classifyOutlookLabel(demandScore);

  // --------------------------------------------------------------------------
  // 2. Media Sentiment & Stock Liquidity Pulse
  // --------------------------------------------------------------------------
  let positiveCount = 0;
  let negativeCount = 0;
  let neutralCount = 0;
  let aiVerifiedCount = 0;
  let weightedNet = 0;
  let totalWeight = 0;

  for (const item of hptItems) {
    if (item.aiVerified) aiVerifiedCount += 1;
    const w = computeAuthorityWeight(item, now);
    totalWeight += w;
    if (item.sentiment === 'positive') {
      positiveCount += 1;
      weightedNet += w;
    } else if (item.sentiment === 'negative') {
      negativeCount += 1;
      weightedNet -= w;
    } else {
      neutralCount += 1;
    }
  }

  const sentimentScore =
    totalWeight > 0 ? clamp(Math.round((weightedNet / totalWeight) * 100), -100, 100) : 0;
  const sentimentLabelVi =
    sentimentScore >= 20 ? 'Tích cực' : sentimentScore <= -20 ? 'Thận trọng' : 'Trung lập';

  const stock = input.hptIntel?.stock ?? null;
  const peers = extractMarketPeers(input.markets);
  const itPeerChanges = peers
    .filter((p) => p.symbol !== 'VN-INDEX' && typeof p.changePercent === 'number')
    .map((p) => p.changePercent as number);

  const relativeVsItPeersPct =
    typeof stock?.changePercent === 'number' &&
    Number.isFinite(stock.changePercent) &&
    itPeerChanges.length > 0
      ? round2(
          stock.changePercent -
            itPeerChanges.reduce((acc, v) => acc + v, 0) / itPeerChanges.length,
        )
      : undefined;

  const mediaStockPulse: HptMediaStockPulse = {
    totalCount: hptItems.length,
    positiveCount,
    negativeCount,
    neutralCount,
    aiVerifiedCount,
    sentimentScore,
    sentimentLabelVi,
    ...(stock ? { priceThousandVnd: stock.priceThousandVnd } : {}),
    ...(stock?.changePercent !== undefined ? { changePercent: stock.changePercent } : {}),
    ...(stock?.volume !== undefined ? { volume: stock.volume } : {}),
    ...(stock?.priceKind ? { priceKind: stock.priceKind } : {}),
    ...(stock?.fundamentals?.peRatio !== undefined
      ? { peRatio: stock.fundamentals.peRatio }
      : {}),
    ...(stock?.fundamentals?.pbRatio !== undefined
      ? { pbRatio: stock.fundamentals.pbRatio }
      : {}),
    ...(stock?.fundamentals?.marketCapBillionVnd !== undefined
      ? { marketCapBillionVnd: stock.fundamentals.marketCapBillionVnd }
      : {}),
    ...(stock?.fundamentals?.ytdChangePct !== undefined
      ? { ytdChangePct: stock.fundamentals.ytdChangePct }
      : {}),
    sparkline: stock?.sparkline ?? [],
    peers,
    ...(relativeVsItPeersPct !== undefined ? { relativeVsItPeersPct } : {}),
  };

  // --------------------------------------------------------------------------
  // 3. Active Brand, Domain Impersonation & Corporate Infostealer Posture
  // --------------------------------------------------------------------------
  const brandRadar = input.hptIntel?.brandRadar;
  const infostealer = input.hptIntel?.infostealerPosture;
  const hasNewInfostealerSpike =
    Boolean(infostealer) &&
    ((infostealer?.deltaEmployees ?? 0) > 0 || (infostealer?.deltaTotal ?? 0) > 0);
  const rawLookalikes = brandRadar?.suspiciousLookalikes ?? [];
  const sortedAlerts = [...rawLookalikes].sort(
    (a, b) => Number(Boolean(b.dnsActive)) - Number(Boolean(a.dnsActive)) || b.riskScore - a.riskScore,
  );
  const activeDnsAlerts = sortedAlerts.filter((a) => a.dnsActive === true);
  const inactiveCertAlerts = sortedAlerts.filter((a) => a.dnsActive !== true);

  let brandLevel: HptBrandPostureLevel = 'nominal';
  let brandStatusLabelVi = brandRadar?.partial
    ? 'Bình thường · Quét một phần'
    : 'An toàn · Không phát hiện giả mạo';
  let actionableSummaryVi = brandRadar
    ? `Không phát hiện chứng chỉ giả mạo hpt.vn hoạt động (${brandRadar.verifiedAssets.length} miền hợp lệ, ${brandRadar.scannedCertCount} bản ghi CT).`
    : infostealer
      ? `Chưa ghi nhận biến động lộ lọt mới trên hpt.vn; đang chờ chu kỳ quét Certificate Transparency.`
      : 'Đang chờ chu kỳ quét Certificate Transparency & DNS.';

  if (activeDnsAlerts.length > 0) {
    brandLevel = 'critical_active_dns';
    brandStatusLabelVi = 'Nguy hiểm · DNS Hoạt động';
    const preview = activeDnsAlerts
      .slice(0, 2)
      .map((a) => (a.resolvedIp ? `${a.domain} (${a.resolvedIp})` : a.domain))
      .join(', ');
    actionableSummaryVi = `Phát hiện ${activeDnsAlerts.length} tên miền giống hpt.vn đang trỏ IP sống: ${preview} — ưu tiên chặn DNS/Mail Gateway & cảnh báo khách hàng.`;
  } else if (inactiveCertAlerts.length > 0) {
    brandLevel = 'watch_inactive_certs';
    brandStatusLabelVi = 'Cảnh giác · Chứng chỉ CT nghi vấn';
    const preview = inactiveCertAlerts
      .slice(0, 2)
      .map((a) => a.domain)
      .join(', ');
    actionableSummaryVi = `Ghi nhận ${inactiveCertAlerts.length} chứng chỉ SSL giống hpt.vn (${preview}) chưa trỏ IP — tiếp tục theo dõi kích hoạt bản ghi A/MX.`;
  } else if (hasNewInfostealerSpike && infostealer) {
    brandLevel = 'watch_inactive_certs';
    brandStatusLabelVi = 'Cảnh giác · Phát sinh lộ lọt Infostealer mới';
    const increases = [
      infostealer.deltaTotal > 0 ? `+${infostealer.deltaTotal} máy mới` : '',
      infostealer.deltaEmployees > 0 ? `+${infostealer.deltaEmployees} tài khoản nhân viên` : '',
    ]
      .filter(Boolean)
      .join(', ');
    actionableSummaryVi = `Ghi nhận ${increases} dính mã độc Infostealer liên quan hpt.vn${
      infostealer.baselineDateKey ? ` so với mốc ${infostealer.baselineDateKey}` : ''
    } — ưu tiên thu hồi phiên đăng nhập & đổi mật khẩu các cổng nội bộ.`;
  }

  const brandPosture: HptBrandPostureSummary = {
    level: brandLevel,
    statusLabelVi: brandStatusLabelVi,
    actionableSummaryVi,
    activeDnsCount: activeDnsAlerts.length,
    inactiveCertCount: inactiveCertAlerts.length,
    verifiedAssetCount: brandRadar?.verifiedAssets.length ?? 0,
    scannedCertCount: brandRadar?.scannedCertCount ?? 0,
    alerts: sortedAlerts,
    ...(infostealer ? { infostealer } : {}),
  };

  return {
    generatedAt: now,
    horizonLabel: '30–90 ngày',
    demandScore,
    outlookLabel,
    demandPillars,
    mediaStockPulse,
    brandPosture,
  };
}
