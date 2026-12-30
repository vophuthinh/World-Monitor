import { matchThreatActorProfile } from './registries/misp-galaxy-profiles';
import type {
  AiForecastItem,
  AiForecastTheme,
  CloudflareRadarSnapshot,
  ForecastDomainAccuracy,
  ForecastVerificationDomain,
  ForecastVerificationSummary,
  OpenRouterModelItem,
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

// ============================================================================
// 7-Day Vietnam Enterprise Cyber Exploit Forecard & 4-Sector Cyber Weather
// ============================================================================

export type VnCyberSectorId =
  | 'banking_securities'
  | 'telecom_cloud'
  | 'government_public'
  | 'energy_ports_industry';

export type VnCyberWeatherLevel = 'stable' | 'watch' | 'high_alert';

export type VnCyberWeatherLabelVi = 'Ổn định' | 'Cảnh giác' | 'Báo động cao';

export interface ImminentVnCveEntry {
  cveId: string;
  title: string;
  url: string;
  source: string;
  publishedAt: number;
  imminenceScore: number;
  cvssScore?: number;
  epssPercent?: number;
  inCisaKev: boolean;
  kevRansomwareUse: boolean;
  corroborationCount: number;
  isVnEnterpriseStack: boolean;
  matchedStackLabel?: string;
  reasonsVi: string[];
}

export interface VnCyberSectorWeatherCard {
  id: VnCyberSectorId;
  labelVi: string;
  score: number;
  level: VnCyberWeatherLevel;
  statusLabelVi: VnCyberWeatherLabelVi;
  driversVi: string[];
  matchedActors: string[];
}

export interface VietnamCyberForecard {
  generatedAt: number;
  horizonLabel: '7 ngày';
  imminentCves: ImminentVnCveEntry[];
  sectorWeather: VnCyberSectorWeatherCard[];
  activeKevCount: number;
  vnPhishingCount: number;
  verification?: ForecastDomainAccuracy;
}

export interface BuildVietnamCyberForecardInput {
  now?: number;
  techCyber?: TechCyberSnapshot | null;
  cloudflareRadar?: CloudflareRadarSnapshot | null;
  forecastVerification?: ForecastVerificationSummary | null;
  translateVi?: boolean;
}

const VN_ENTERPRISE_STACK_RULES: ReadonlyArray<{ label: string; regex: RegExp }> = [
  {
    label: 'Microsoft Enterprise',
    regex:
      /\b(microsoft|exchange|sharepoint|entra|active directory|windows server|windows\b|azure|sql server|outlook|iis\b|hyper-v|defender|m365|office 365)\b/i,
  },
  {
    label: 'Fortinet FortiOS',
    regex: /\b(fortinet|fortios|fortigate|fortiproxy|fortimanager|fortisiem|forticlient)\b/i,
  },
  {
    label: 'Palo Alto PAN-OS',
    regex: /\b(palo alto|pan-os|globalprotect|expedition)\b/i,
  },
  {
    label: 'VMware ESXi/vCenter',
    regex: /\b(vmware|esxi|vcenter|vsphere|nsx\b|aria)\b/i,
  },
  {
    label: 'Cisco Core/ASA',
    regex: /\b(cisco|ios xe|ios xr|nx-os|asa\b|firepower|ise\b|webex)\b/i,
  },
  {
    label: 'Ivanti / Edge VPN',
    regex:
      /\b(ivanti|connect secure|pulse secure|endpoint manager|citrix|netscaler|sonicwall|juniper|junos|f5 big-ip)\b/i,
  },
  {
    label: 'Kubernetes / Linux',
    regex:
      /\b(kubernetes|k8s|linux kernel|openssh|openssl|glibc|docker|containerd|nginx|apache http|apache tomcat|redis|postgresql)\b/i,
  },
  {
    label: 'OSS npm / PyPI',
    regex:
      /\b(npm\b|pypi\b|node\.?js|python package|react\b|next\.?js|vite\b|webpack|lodash|axios|xz-utils)\b/i,
  },
];

const CERT_SOURCE_RE =
  /\b(vncert|nca\b|cisa|singcert|jpcert|hkcert|msrc|bsi\b|anssi|cert-eu|krcert|auscert|ncsc|nist nvd)\b/i;

const CVE_EXTRACT_RE = /\b(CVE-\d{4}-\d{4,7})\b/i;

const REGIONAL_PRIORITY_ACTOR_IDS = new Set([
  'apt32-oceanlotus',
  'mustang-panda',
  'volt-typhoon',
  'salt-typhoon',
  'lazarus-group',
  'apt41-wicked-panda',
  'lockbit-ransomware',
  'qilin-ransomware',
  'ransomhub',
]);

const ACTOR_SECTOR_MAP: Record<string, readonly VnCyberSectorId[]> = {
  'apt32-oceanlotus': ['government_public', 'energy_ports_industry'],
  'mustang-panda': ['government_public', 'telecom_cloud', 'energy_ports_industry'],
  'volt-typhoon': ['telecom_cloud', 'energy_ports_industry'],
  'salt-typhoon': ['telecom_cloud', 'government_public'],
  'lazarus-group': ['banking_securities'],
  'apt41-wicked-panda': ['telecom_cloud', 'banking_securities'],
  'lockbit-ransomware': ['banking_securities', 'energy_ports_industry'],
  'qilin-ransomware': ['banking_securities', 'energy_ports_industry'],
  ransomhub: ['telecom_cloud', 'energy_ports_industry', 'banking_securities'],
};

function classifyWeatherLevel(score: number): {
  level: VnCyberWeatherLevel;
  statusLabelVi: VnCyberWeatherLabelVi;
} {
  if (score >= 65) return { level: 'high_alert', statusLabelVi: 'Báo động cao' };
  if (score >= 35) return { level: 'watch', statusLabelVi: 'Cảnh giác' };
  return { level: 'stable', statusLabelVi: 'Ổn định' };
}

export function buildVietnamCyberForecard(
  input: BuildVietnamCyberForecardInput,
): VietnamCyberForecard {
  const now = typeof input.now === 'number' && Number.isFinite(input.now) ? input.now : Date.now();
  const translateVi = input.translateVi ?? true;
  const items = input.techCyber?.items ?? [];
  const phishing = input.techCyber?.vnPhishingAlerts ?? [];
  const radar = input.cloudflareRadar ?? null;

  // 1. Aggregate CVEs across all TechCyberItems
  interface AggregatedCve {
    cveId: string;
    leadTitle: string;
    leadTitleVi?: string;
    leadUrl: string;
    leadSource: string;
    publishedAt: number;
    combinedText: string;
    cvssScore?: number;
    epssPercent?: number;
    inCisaKev: boolean;
    kevRansomwareUse: boolean;
    sources: Set<string>;
    certSources: Set<string>;
    extraCorroboration: number;
  }

  const cveBuckets = new Map<string, AggregatedCve>();
  let activeKevCount = 0;

  for (const item of items) {
    const cveId = (item.cveId ?? CVE_EXTRACT_RE.exec(item.title)?.[1])?.trim().toUpperCase();
    if (!cveId || !cveId.startsWith('CVE-')) continue;

    const itemInKev =
      item.inCisaKev === true ||
      item.id.startsWith('cisa-kev:') ||
      /cisa\s*kev/i.test(item.source);
    const itemRansomware =
      item.kevRansomwareUse === true || /\[Active Ransomware\]/i.test(item.title);

    const existing = cveBuckets.get(cveId);
    const snippet = `${item.title} ${item.titleVi ?? ''} ${item.excerpt ?? ''} ${item.source}`;
    if (!existing) {
      const sources = new Set<string>([item.source]);
      const certSources = new Set<string>(CERT_SOURCE_RE.test(item.source) ? [item.source] : []);
      cveBuckets.set(cveId, {
        cveId,
        leadTitle: item.title,
        leadTitleVi: item.titleVi,
        leadUrl: item.url,
        leadSource: item.source,
        publishedAt: item.publishedAt,
        combinedText: snippet,
        cvssScore: item.cvssScore,
        epssPercent: item.epssPercent,
        inCisaKev: itemInKev,
        kevRansomwareUse: itemRansomware,
        sources,
        certSources,
        extraCorroboration: Math.max(0, (item.corroborationCount ?? 1) - 1),
      });
    } else {
      existing.combinedText += ` ${snippet}`;
      existing.sources.add(item.source);
      if (CERT_SOURCE_RE.test(item.source)) existing.certSources.add(item.source);
      existing.extraCorroboration = Math.max(
        existing.extraCorroboration,
        Math.max(0, (item.corroborationCount ?? 1) - 1),
      );
      if (itemInKev) existing.inCisaKev = true;
      if (itemRansomware) existing.kevRansomwareUse = true;
      if (
        typeof item.cvssScore === 'number' &&
        (existing.cvssScore === undefined || item.cvssScore > existing.cvssScore)
      ) {
        existing.cvssScore = item.cvssScore;
      }
      if (
        typeof item.epssPercent === 'number' &&
        (existing.epssPercent === undefined || item.epssPercent > existing.epssPercent)
      ) {
        existing.epssPercent = item.epssPercent;
      }
      if (item.publishedAt > existing.publishedAt) {
        existing.publishedAt = item.publishedAt;
      }
    }
  }

  const imminentCves: ImminentVnCveEntry[] = [];
  for (const agg of cveBuckets.values()) {
    if (agg.inCisaKev) activeKevCount += 1;
    const matchedStack = VN_ENTERPRISE_STACK_RULES.find((r) => r.regex.test(agg.combinedText));
    const isVnEnterpriseStack = Boolean(matchedStack);
    const corroborationCount = agg.sources.size + agg.extraCorroboration;

    let baseScore = 8;
    const reasonsVi: string[] = [];

    if (agg.inCisaKev) {
      baseScore += 28 + (agg.kevRansomwareUse ? 8 : 0);
      reasonsVi.push(agg.kevRansomwareUse ? 'CISA KEV · Ransomware thực chiến' : 'CISA KEV đang khai thác');
    }
    if (typeof agg.epssPercent === 'number' && Number.isFinite(agg.epssPercent)) {
      baseScore += Math.min(40, agg.epssPercent * 0.45);
      if (agg.epssPercent >= 15) {
        reasonsVi.push(`EPSS ${round2(agg.epssPercent)}%`);
      }
    }
    if (typeof agg.cvssScore === 'number' && Number.isFinite(agg.cvssScore)) {
      baseScore += Math.max(0, (agg.cvssScore - 5.0) * 3.0);
      if (agg.cvssScore >= 8.0) {
        reasonsVi.push(`CVSS ${agg.cvssScore.toFixed(1)}`);
      }
    }
    if (corroborationCount > 1 || agg.certSources.size >= 2) {
      baseScore += Math.min(16, (corroborationCount - 1) * 4 + (agg.certSources.size >= 2 ? 4 : 0));
      reasonsVi.push(`${corroborationCount} nguồn CERT/cảnh báo`);
    }
    if (
      /\b(zero[- ]day|0[- ]day|actively exploited|in the wild|remote code execution|\brce\b|unauthenticated)\b/i.test(
        agg.combinedText,
      )
    ) {
      baseScore += 5;
    }

    const multiplier = isVnEnterpriseStack ? 1.25 : 1.0;
    if (matchedStack) {
      reasonsVi.push(`Hạ tầng phổ biến VN (${matchedStack.label} ×1.25)`);
    }

    const imminenceScore = clamp(Math.round(baseScore * multiplier), 1, 99);
    const displayTitle = translateVi ? agg.leadTitleVi || agg.leadTitle : agg.leadTitle;

    imminentCves.push({
      cveId: agg.cveId,
      title: displayTitle,
      url: agg.leadUrl,
      source: agg.leadSource,
      publishedAt: agg.publishedAt,
      imminenceScore,
      ...(agg.cvssScore !== undefined ? { cvssScore: agg.cvssScore } : {}),
      ...(agg.epssPercent !== undefined ? { epssPercent: agg.epssPercent } : {}),
      inCisaKev: agg.inCisaKev,
      kevRansomwareUse: agg.kevRansomwareUse,
      corroborationCount,
      isVnEnterpriseStack,
      ...(matchedStack ? { matchedStackLabel: matchedStack.label } : {}),
      reasonsVi,
    });
  }

  imminentCves.sort(
    (a, b) =>
      b.imminenceScore - a.imminenceScore ||
      Number(b.inCisaKev) - Number(a.inCisaKev) ||
      (b.epssPercent ?? 0) - (a.epssPercent ?? 0) ||
      (b.cvssScore ?? 0) - (a.cvssScore ?? 0) ||
      b.publishedAt - a.publishedAt,
  );

  // 2. 4-Sector Vietnam Cyber Weather
  const sectorDefs: ReadonlyArray<{ id: VnCyberSectorId; labelVi: string }> = [
    { id: 'banking_securities', labelVi: 'Ngân hàng · Chứng khoán' },
    { id: 'telecom_cloud', labelVi: 'Viễn thông · Cloud/ISP' },
    { id: 'government_public', labelVi: 'Chính phủ · Hành chính công' },
    { id: 'energy_ports_industry', labelVi: 'Năng lượng · Cảng biển · Công nghiệp' },
  ];

  const scores: Record<VnCyberSectorId, number> = {
    banking_securities: 12,
    telecom_cloud: 12,
    government_public: 12,
    energy_ports_industry: 12,
  };
  const drivers: Record<VnCyberSectorId, string[]> = {
    banking_securities: [],
    telecom_cloud: [],
    government_public: [],
    energy_ports_industry: [],
  };
  const actorsBySector: Record<VnCyberSectorId, Set<string>> = {
    banking_securities: new Set(),
    telecom_cloud: new Set(),
    government_public: new Set(),
    energy_ports_industry: new Set(),
  };

  // 2a. PhishStats .vn alerts
  if (phishing.length > 0) {
    let bankPhish = 0;
    let govPhish = 0;
    let telcoPhish = 0;
    let energyPortPhish = 0;
    for (const p of phishing) {
      const hay = `${p.hostname} ${p.title ?? ''}`.toLowerCase();
      if (
        /bank|vcb|vietcombank|bidv|vietin|techcom|mbbank|acb|vpbank|tpbank|sacom|ssi|vndirect|vps|tcbs|momo|zalopay|napas|iboard|securities|fin|pay|credit|wallet/.test(
          hay,
        )
      ) {
        bankPhish += 1;
      } else if (/\.gov\.vn|dichvucong|chinhphu|bhxh|thue|gdt|haiquan|congan|vneid/.test(hay)) {
        govPhish += 1;
      } else if (/viettel|vnpt|mobifone|fpt|cmc|cloud|webmail/.test(hay)) {
        telcoPhish += 1;
      } else if (/evn|petrolimex|pvn|vnpost|cang|port|airline|vietjet/.test(hay)) {
        energyPortPhish += 1;
      } else {
        bankPhish += 0.5;
      }
    }
    if (bankPhish > 0) {
      scores.banking_securities += Math.min(28, Math.round(bankPhish * 9));
      drivers.banking_securities.push(
        `PhishStats ghi nhận ${phishing.length} URL lừa đảo .vn nhắm tài chính/ngân hàng`,
      );
    }
    if (govPhish > 0) {
      scores.government_public += Math.min(28, govPhish * 10);
      drivers.government_public.push(`PhishStats cảnh báo ${govPhish} tên miền giả mạo dịch vụ công .vn`);
    }
    if (telcoPhish > 0) {
      scores.telecom_cloud += Math.min(22, telcoPhish * 8);
      drivers.telecom_cloud.push(`PhishStats phát hiện ${telcoPhish} URL giả mạo ISP/webmail .vn`);
    }
    if (energyPortPhish > 0) {
      scores.energy_ports_industry += Math.min(22, energyPortPhish * 8);
      drivers.energy_ports_industry.push(
        `PhishStats cảnh báo ${energyPortPhish} tên miền giả mạo bưu chính/năng lượng .vn`,
      );
    }
  }

  // 2b. Cloudflare Radar L7 target industries, VN BGP hijacks & CAIDA IODA VN
  for (const ind of radar?.vnTelemetry?.l7TargetIndustries ?? []) {
    const text = `${ind.label} ${ind.labelVi ?? ''}`;
    if (/banking|financial|insurance|ngân hàng|tài chính|bảo hiểm/i.test(text)) {
      scores.banking_securities += Math.min(25, Math.round(ind.sharePct * 0.65));
      drivers.banking_securities.push(`Cloudflare DDoS L7 nhắm Ngân hàng/Tài chính (${ind.sharePct}%)`);
    } else if (/telecom|software|information technology|viễn thông|cntt|phần mềm/i.test(text)) {
      scores.telecom_cloud += Math.min(24, Math.round(ind.sharePct * 0.65));
      drivers.telecom_cloud.push(`Cloudflare DDoS L7 nhắm Viễn thông/CNTT (${ind.sharePct}%)`);
    } else if (/government|education|nhà nước|giáo dục/i.test(text)) {
      scores.government_public += Math.min(24, Math.round(ind.sharePct * 0.7));
      drivers.government_public.push(`Cloudflare DDoS L7 nhắm Cơ quan Nhà nước (${ind.sharePct}%)`);
    } else if (/logistics|airlines|aviation|energy|manufacturing|hàng không|chuỗi cung ứng/i.test(text)) {
      scores.energy_ports_industry += Math.min(24, Math.round(ind.sharePct * 0.7));
      drivers.energy_ports_industry.push(`Cloudflare DDoS L7 nhắm Logistics/Hàng không (${ind.sharePct}%)`);
    }
  }

  const vnHijacks = (radar?.bgpHijacks ?? []).filter((h) => h.isVietnamInvolved);
  if (vnHijacks.length > 0) {
    scores.telecom_cloud += Math.min(26, 18 + (vnHijacks.length - 1) * 5);
    scores.government_public += 6;
    drivers.telecom_cloud.push(
      `Cloudflare Radar cảnh báo ${vnHijacks.length} sự kiện BGP Hijack liên quan ASN Việt Nam`,
    );
  }

  const iodaEvents = radar?.iodaVn?.events.length ?? 0;
  const vnOutages = (radar?.outages ?? []).filter((o) => o.ongoing && o.isVietnamOrAsean);
  if (iodaEvents > 0 || vnOutages.length > 0) {
    scores.telecom_cloud += 14;
    drivers.telecom_cloud.push(
      vnOutages.length > 0
        ? `Sự cố hạ tầng mạng khu vực (${vnOutages[0]!.causeLabelVi})`
        : `CAIDA IODA VN ghi nhận ${iodaEvents} bất thường định tuyến`,
    );
  }

  // 2c. Ransomware.live APAC & MISP Galaxy regional APT profiles
  for (const item of items) {
    const text = `${item.title} ${item.titleVi ?? ''} ${item.excerpt ?? ''}`;

    if (item.source === 'Ransomware.live' || item.id.startsWith('ransomware:')) {
      const isVn = /\(VN\)|\bvietnam\b|\bviệt nam\b/i.test(text);
      const isApac = isVn || /\((?:SG|TH|PH|ID|MY|TW|JP|KR)\)/i.test(text);
      if (isApac) {
        const boost = isVn ? 18 : 10;
        if (/financial|bank|securities|insurance|tài chính|chứng khoán/i.test(text)) {
          scores.banking_securities += boost;
          drivers.banking_securities.push(`Ransomware.live ghi nhận nạn nhân tài chính ${isVn ? 'tại VN' : 'APAC'}`);
        } else if (/telecom|cloud|hosting|software|it\b/i.test(text)) {
          scores.telecom_cloud += boost;
          drivers.telecom_cloud.push(`Ransomware.live ghi nhận nạn nhân CNTT/ISP ${isVn ? 'tại VN' : 'APAC'}`);
        } else if (/government|municipal|public|ministry/i.test(text)) {
          scores.government_public += boost;
          drivers.government_public.push(`Ransomware.live ghi nhận nạn nhân hành chính công APAC`);
        } else {
          scores.energy_ports_industry += boost;
          drivers.energy_ports_industry.push(
            `Ransomware.live ghi nhận nạn nhân công nghiệp/logistics ${isVn ? 'tại VN' : 'APAC'}`,
          );
        }
      }
    }

    // Match all regional MISP Galaxy threat actors mentioned in cyber items
    if (item.subCategory === 'cyber' || item.subCategory === 'vn_tech') {
      const matched = matchThreatActorProfile(text);
      if (matched && REGIONAL_PRIORITY_ACTOR_IDS.has(matched.id)) {
        const targetSectors = ACTOR_SECTOR_MAP[matched.id] ?? [];
        for (const sec of targetSectors) {
          if (!actorsBySector[sec].has(matched.aliases[0])) {
            actorsBySector[sec].add(matched.aliases[0]);
            scores[sec] += 14;
            drivers[sec].push(`Hoạt động nhóm ${matched.primaryName}`);
          }
        }
      }
      // Check secondary mentions when 2 actors appear in one headline (e.g. "Salt Typhoon & Volt Typhoon")
      if (/\bvolt typhoon\b/i.test(text) && matched?.id !== 'volt-typhoon') {
        for (const sec of ACTOR_SECTOR_MAP['volt-typhoon']) {
          if (!actorsBySector[sec].has('Volt Typhoon')) {
            actorsBySector[sec].add('Volt Typhoon');
            scores[sec] += 10;
            drivers[sec].push('Hoạt động nhóm Volt Typhoon (Vanguard Panda)');
          }
        }
      }
    }
  }

  // 2d. Imminent KEV enterprise stack pressure spillover
  const topEnterpriseKevs = imminentCves.filter((c) => c.inCisaKev && c.isVnEnterpriseStack);
  if (topEnterpriseKevs.length > 0) {
    const kevBump = Math.min(12, topEnterpriseKevs.length * 6);
    scores.banking_securities += kevBump;
    scores.telecom_cloud += kevBump;
    scores.government_public += kevBump;
    scores.energy_ports_industry += Math.round(kevBump * 0.75);
  }

  const sectorWeather: VnCyberSectorWeatherCard[] = sectorDefs.map((def) => {
    const score = clamp(Math.round(scores[def.id]), 0, 100);
    const { level, statusLabelVi } = classifyWeatherLevel(score);
    return {
      id: def.id,
      labelVi: def.labelVi,
      score,
      level,
      statusLabelVi,
      driversVi:
        drivers[def.id].length > 0
          ? drivers[def.id].slice(0, 3)
          : ['Không ghi nhận chiến dịch APT, chiếm đường mạng hay lừa đảo .vn đột biến'],
      matchedActors: [...actorsBySector[def.id]],
    };
  });

  const verification = input.forecastVerification?.byDomain?.cyber_7d;

  return {
    generatedAt: now,
    horizonLabel: '7 ngày',
    imminentCves: imminentCves.slice(0, 5),
    sectorWeather,
    activeKevCount,
    vnPhishingCount: phishing.length,
    ...(verification ? { verification } : {}),
  };
}

// ============================================================================
// Cross-Venue AI Forecast Consensus & OpenRouter Inference Pricing
// ============================================================================

export type AiForecastVenue = AiForecastItem['source'];

export interface CrossVenueQuote {
  source: AiForecastVenue;
  prob: number;
  probPct: number;
  url: string;
  title: string;
  volume24h?: number;
  traders?: number;
}

export interface CrossVenueAiCluster {
  id: string;
  canonicalLabelVi: string;
  theme: AiForecastTheme;
  targetYear: string;
  consensusProb: number;
  consensusPct: number;
  spreadPct: number;
  highDivergence: boolean;
  venues: CrossVenueQuote[];
}

export interface VenueBrierBadge {
  source: AiForecastVenue;
  domain: ForecastVerificationDomain;
  evaluatedCount: number;
  brierScore: number;
  beatsBaseline: boolean;
}

export interface OpenRouterTokenPricingSummary {
  paidModelCount: number;
  openWeightCount: number;
  medianPromptUsdPer1M: number;
  medianCompletionUsdPer1M: number;
}

export interface CrossVenueAiConsensusReport {
  clusters: CrossVenueAiCluster[];
  venueAccuracy: VenueBrierBadge[];
  tokenPricing?: OpenRouterTokenPricingSummary;
}

export interface BuildCrossVenueAiConsensusInput {
  markets?: readonly AiForecastItem[];
  forecastVerification?: ForecastVerificationSummary | null;
  frontierModels?: readonly OpenRouterModelItem[];
}

const AI_SUBJECT_RULES: ReadonlyArray<{ id: string; labelVi: string; regex: RegExp }> = [
  {
    id: 'agi',
    labelVi: 'Đạt mốc AGI',
    regex: /\b(agi|artificial general intelligence|superintelligen\w*|singularity)\b/i,
  },
  { id: 'openai', labelVi: 'OpenAI', regex: /\b(openai|chatgpt|gpt-?\d[\w.]*|sam altman)\b/i },
  { id: 'anthropic', labelVi: 'Anthropic · Claude', regex: /\b(anthropic|claude)\b/i },
  { id: 'google', labelVi: 'Google · Gemini', regex: /\b(google|deepmind|gemini)\b/i },
  { id: 'xai', labelVi: 'xAI · Grok', regex: /\b(xai|grok)\b/i },
  { id: 'deepseek', labelVi: 'DeepSeek', regex: /\b(deepseek)\b/i },
  { id: 'meta', labelVi: 'Meta · Llama', regex: /\b(meta\b|llama)\b/i },
  {
    id: 'nvidia',
    labelVi: 'NVIDIA · GPU',
    regex: /\b(nvidia|nvda|h100|h200|b200|b300|blackwell|rubin)\b/i,
  },
  { id: 'tsmc', labelVi: 'TSMC', regex: /\b(tsmc)\b/i },
  { id: 'ai_bubble', labelVi: 'Bong bóng AI', regex: /\b(ai bubble|stock bubble)\b/i },
];

const AI_FACET_RULES: ReadonlyArray<{ id: string; labelVi: string; regex: RegExp }> = [
  { id: 'ipo', labelVi: 'IPO', regex: /\b(ipo|go public|public offering)\b/i },
  {
    id: 'best_model',
    labelVi: 'Mô hình AI dẫn đầu',
    regex: /\b(best ai|top ai|top llm|#1|lmarena|chatbot arena|\barena\b|leading ai)\b/i,
  },
  {
    id: 'valuation',
    labelVi: 'Định giá / Vốn hóa',
    regex: /\b(valuation|market cap|trillion|revenue|arr\b|funding|raises?)\b/i,
  },
  {
    id: 'release',
    labelVi: 'Ra mắt mô hình',
    regex: /\b(release|launch|ship|gpt-?5|gpt-?6|claude 4|claude 5|gemini 3|gemini 4|llama 4)\b/i,
  },
  {
    id: 'compute',
    labelVi: 'Giá thuê GPU / Hạ tầng',
    regex: /\b(rental price|gpu|compute|datacenter|data center|capex)\b/i,
  },
  { id: 'bubble', labelVi: 'Vỡ bong bóng', regex: /\b(bubble|burst|crash|pop)\b/i },
];

const STOPWORDS = new Set([
  'will',
  'the',
  'be',
  'by',
  'before',
  'in',
  'of',
  'to',
  'a',
  'an',
  'at',
  'on',
  'or',
  'and',
  'we',
  'get',
  'have',
  'has',
  'end',
  'year',
  'which',
  'who',
  'what',
  'there',
  'any',
  'achieved',
  'announced',
  'arrive',
  'reach',
  'artificial',
  'general',
  'intelligence',
]);

const VENUE_DOMAIN_MAP: Record<AiForecastVenue, ForecastVerificationDomain> = {
  polymarket: 'prediction_polymarket',
  kalshi: 'prediction_kalshi',
  manifold: 'prediction_manifold',
  metaculus: 'prediction_metaculus',
};

function canonicalLeaderEntity(leader?: string): string | null {
  if (!leader) return null;
  const matched = AI_SUBJECT_RULES.find((r) => r.regex.test(leader));
  return matched ? matched.id : leader.trim().toLowerCase();
}

function extractTargetYear(item: AiForecastItem): string {
  const yearMatch = /\b(202[5-9]|203\d)\b/.exec(item.title);
  if (yearMatch) return yearMatch[1]!;
  if (typeof item.closesAt === 'number' && Number.isFinite(item.closesAt)) {
    return String(new Date(item.closesAt).getUTCFullYear());
  }
  return 'open';
}

function extractTokens(title: string): Set<string> {
  const raw = title
    .toLowerCase()
    .replace(/\b(202\d|203\d)\b/g, ' ')
    .replace(/[^a-z0-9]+/g, ' ')
    .trim()
    .split(/\s+/)
    .filter((w) => w.length >= 2 && !STOPWORDS.has(w));
  return new Set(raw);
}

interface ParsedForecastSignature {
  item: AiForecastItem;
  subjectId: string | null;
  subjectLabelVi: string | null;
  facetId: string | null;
  facetLabelVi: string | null;
  leaderEntity: string | null;
  targetYear: string;
  tokens: Set<string>;
}

function parseSignature(item: AiForecastItem): ParsedForecastSignature {
  const subject = AI_SUBJECT_RULES.find((r) => r.regex.test(item.title));
  const facet =
    subject?.id === 'agi'
      ? { id: 'agi_arrival', labelVi: '' }
      : AI_FACET_RULES.find((r) => r.regex.test(item.title)) ?? null;
  const leaderEntity = canonicalLeaderEntity(item.leader);
  const effectiveSubjectId = subject?.id ?? leaderEntity;
  const effectiveSubjectLabel =
    subject?.labelVi ?? (item.leader ? item.leader.trim() : null);

  return {
    item,
    subjectId: effectiveSubjectId,
    subjectLabelVi: effectiveSubjectLabel,
    facetId: facet?.id ?? null,
    facetLabelVi: facet?.labelVi || null,
    leaderEntity,
    targetYear: extractTargetYear(item),
    tokens: extractTokens(`${item.title} ${item.leader ?? ''}`),
  };
}

function areCompatibleQuestions(a: ParsedForecastSignature, b: ParsedForecastSignature): boolean {
  // Never merge distinct leaders on multi-outcome markets (e.g. OpenAI 62% vs Gemini 48%)
  if (a.leaderEntity && b.leaderEntity && a.leaderEntity !== b.leaderEntity) {
    return false;
  }
  if (a.targetYear !== b.targetYear) {
    return false;
  }
  if (a.subjectId && b.subjectId && a.subjectId === b.subjectId) {
    if (a.subjectId === 'agi') return true;
    if (a.facetId && b.facetId && a.facetId === b.facetId) return true;
  }

  // Fallback token overlap when subject matches or both share same theme + high overlap
  if (a.item.theme !== b.item.theme && a.subjectId !== b.subjectId) return false;
  let shared = 0;
  for (const t of a.tokens) {
    if (b.tokens.has(t)) shared += 1;
  }
  const union = a.tokens.size + b.tokens.size - shared;
  const jaccard = union > 0 ? shared / union : 0;
  return shared >= 2 && jaccard >= 0.4;
}

function venueLiquidityRank(item: AiForecastItem): number {
  return (item.volume24h ?? 0) + (item.traders ?? 0) * 50;
}

function computeVenueWeight(
  item: AiForecastItem,
  brierByVenue: ReadonlyMap<AiForecastVenue, number>,
): number {
  let base = 1.0;
  if (item.source === 'polymarket' || item.source === 'kalshi') {
    base = 1.35 + Math.min(1.15, Math.log10(Math.max(10, item.volume24h ?? 1_000)) / 5);
  } else if (item.source === 'metaculus') {
    base = 1.25 + Math.min(0.85, Math.log10(Math.max(10, item.traders ?? 100)) / 4);
  } else {
    base = 0.9 + Math.min(0.65, Math.log10(Math.max(10, item.traders ?? 50)) / 4);
  }
  const brier = brierByVenue.get(item.source);
  if (typeof brier === 'number' && Number.isFinite(brier)) {
    base *= clamp(1.25 - brier, 0.65, 1.3);
  }
  return base;
}

const MIN_BRIER_SAMPLES_FOR_WEIGHT = 20;

function medianOf(values: readonly number[]): number {
  if (values.length === 0) return 0;
  const sorted = [...values].sort((a, b) => a - b);
  const mid = Math.floor(sorted.length / 2);
  const raw = sorted.length % 2 === 1 ? sorted[mid]! : (sorted[mid - 1]! + sorted[mid]!) / 2;
  return round2(raw);
}

export function buildCrossVenueAiConsensus(
  input: BuildCrossVenueAiConsensusInput,
): CrossVenueAiConsensusReport {
  const markets = input.markets ?? [];
  const verification = input.forecastVerification ?? null;

  // 1. Extract platform Brier accuracy badges (only evaluatedCount > 0)
  const venueAccuracy: VenueBrierBadge[] = [];
  const brierByVenue = new Map<AiForecastVenue, number>();
  for (const source of ['polymarket', 'kalshi', 'manifold', 'metaculus'] as const) {
    const domain = VENUE_DOMAIN_MAP[source];
    const acc = verification?.byDomain?.[domain];
    if (acc && acc.evaluatedCount > 0 && typeof acc.brierScore === 'number') {
      // Too few settled contracts is noise: show the badge but do not let it move the weights.
      if (acc.evaluatedCount >= MIN_BRIER_SAMPLES_FOR_WEIGHT) brierByVenue.set(source, acc.brierScore);
      venueAccuracy.push({
        source,
        domain,
        evaluatedCount: acc.evaluatedCount,
        brierScore: Number(acc.brierScore.toFixed(3)),
        beatsBaseline: acc.beatsBaseline !== false,
      });
    }
  }
  venueAccuracy.sort((a, b) => a.brierScore - b.brierScore);

  // 2. Group markets into cross-venue clusters (>= 2 distinct sources)
  const signatures = markets
    .filter((m) => Number.isFinite(m.prob) && m.prob >= 0 && m.prob <= 1)
    .map(parseSignature);
  const assigned = new Set<string>();
  const clusters: CrossVenueAiCluster[] = [];

  for (let i = 0; i < signatures.length; i += 1) {
    const seed = signatures[i]!;
    if (assigned.has(seed.item.id)) continue;

    const group: ParsedForecastSignature[] = [seed];
    for (let j = i + 1; j < signatures.length; j += 1) {
      const candidate = signatures[j]!;
      if (assigned.has(candidate.item.id)) continue;
      if (group.some((member) => areCompatibleQuestions(member, candidate))) {
        group.push(candidate);
      }
    }

    // Keep highest-liquidity representative per distinct venue
    const byVenue = new Map<AiForecastVenue, ParsedForecastSignature>();
    for (const member of group) {
      const prev = byVenue.get(member.item.source);
      if (!prev || venueLiquidityRank(member.item) > venueLiquidityRank(prev.item)) {
        byVenue.set(member.item.source, member);
      }
    }

    if (byVenue.size < 2) continue;
    for (const member of group) {
      assigned.add(member.item.id);
    }

    const reps = [...byVenue.values()];
    let weightedSum = 0;
    let totalWeight = 0;
    let minProb = 1;
    let maxProb = 0;

    const venues: CrossVenueQuote[] = reps.map((rep) => {
      const p = clamp(rep.item.prob, 0, 1);
      const w = computeVenueWeight(rep.item, brierByVenue);
      weightedSum += p * w;
      totalWeight += w;
      minProb = Math.min(minProb, p);
      maxProb = Math.max(maxProb, p);
      return {
        source: rep.item.source,
        prob: p,
        probPct: Math.round(p * 100),
        url: rep.item.url,
        title: rep.item.titleVi || rep.item.title,
        ...(rep.item.volume24h !== undefined ? { volume24h: rep.item.volume24h } : {}),
        ...(rep.item.traders !== undefined ? { traders: rep.item.traders } : {}),
      };
    });

    const venueOrder: Record<AiForecastVenue, number> = {
      polymarket: 0,
      kalshi: 1,
      metaculus: 2,
      manifold: 3,
    };
    venues.sort((a, b) => venueOrder[a.source] - venueOrder[b.source]);

    const consensusProb =
      totalWeight > 0 ? clamp(Number((weightedSum / totalWeight).toFixed(4)), 0, 1) : 0.5;
    const spreadPct = Math.round((maxProb - minProb) * 100);
    const primary = reps.find((r) => r.subjectLabelVi) ?? reps[0]!;
    const facet = reps.find((r) => r.facetLabelVi)?.facetLabelVi;
    const yearSuffix = primary.targetYear !== 'open' ? ` · ${primary.targetYear}` : '';
    const canonicalLabelVi = primary.subjectLabelVi
      ? `${primary.subjectLabelVi}${facet ? ` · ${facet}` : ''}${yearSuffix}`
      : `Đồng thuận AI${yearSuffix}`;

    clusters.push({
      id: `cluster:${primary.subjectId ?? 'ai'}:${primary.facetId ?? 'gen'}:${primary.targetYear}`,
      canonicalLabelVi,
      theme: primary.item.theme,
      targetYear: primary.targetYear,
      consensusProb,
      consensusPct: Math.round(consensusProb * 100),
      spreadPct,
      highDivergence: spreadPct >= 12,
      venues,
    });
  }

  clusters.sort(
    (a, b) => b.venues.length - a.venues.length || b.spreadPct - a.spreadPct,
  );

  // 3. OpenRouter median $/1M token pricing summary
  let tokenPricing: OpenRouterTokenPricingSummary | undefined;
  if (input.frontierModels && input.frontierModels.length > 0) {
    const paid = input.frontierModels.filter(
      (m) => m.promptUsdPer1M > 0 || m.completionUsdPer1M > 0,
    );
    const openWeightCount = input.frontierModels.filter((m) => m.isOpenWeight).length;
    if (paid.length > 0) {
      tokenPricing = {
        paidModelCount: paid.length,
        openWeightCount,
        medianPromptUsdPer1M: medianOf(paid.map((m) => m.promptUsdPer1M)),
        medianCompletionUsdPer1M: medianOf(paid.map((m) => m.completionUsdPer1M)),
      };
    }
  }

  return {
    clusters,
    venueAccuracy,
    ...(tokenPricing ? { tokenPricing } : {}),
  };
}
