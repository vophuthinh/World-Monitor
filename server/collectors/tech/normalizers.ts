import { detectMitreTechniques } from '@shared/intelligence';
import type {
  GitHubTrendingPeriod,
  GitHubTrendingRepo,
  HfTrendingModelItem,
  InfraStatusLevel,
  OpenRouterModelItem,
  TechCyberItem,
  TechInfraStatus,
  VnPhishingAlertItem,
} from '@shared/types';
import { decodeHttpBytes, sanitizeHttpUrl } from '../../lib/http';
import { decodeHtmlEntities } from '../news/dedup';
import { matchGeoLocation } from '../news/feeds';

export interface CisaKevPayload {
  vulnerabilities?: Array<{
    cveID?: string;
    vendorProject?: string;
    product?: string;
    vulnerabilityName?: string;
    dateAdded?: string;
    shortDescription?: string;
    knownRansomwareCampaignUse?: string;
  }>;
}

export function normalizeCisaKevCatalog(
  payload: CisaKevPayload,
  fallbackNow = Date.now(),
): TechCyberItem[] {
  const list = payload?.vulnerabilities;
  if (!Array.isArray(list)) return [];

  const sorted = [...list]
    .filter((v) => v?.cveID && v?.vulnerabilityName)
    .sort((a, b) => String(b.dateAdded ?? '').localeCompare(String(a.dateAdded ?? '')))
    .slice(0, 8);

  return sorted.map((v) => {
    const cveId = String(v.cveID).trim().toUpperCase();
    const vendor = (v.vendorProject ?? '').trim();
    const vulnName = (v.vulnerabilityName ?? '').trim();
    const isRansomware = v.knownRansomwareCampaignUse === 'Known';
    const parsedDate = v.dateAdded ? Date.parse(`${v.dateAdded}T12:00:00Z`) : Number.NaN;
    const publishedAt = Number.isFinite(parsedDate) ? parsedDate : fallbackNow;

    const titleText = `${cveId} (${vendor}): ${vulnName}${isRansomware ? ' [Active Ransomware]' : ''}`;
    const mitreTtps = detectMitreTechniques(`${titleText} ${v.shortDescription ?? ''}`);

    return {
      id: `cisa-kev:${cveId}`,
      title: titleText,
      source: 'CISA KEV Exploit',
      subCategory: 'cyber',
      severity: isRansomware ? 'critical' : 'high',
      cveId,
      inCisaKev: true,
      kevRansomwareUse: isRansomware,
      ...(mitreTtps.length > 0 ? { mitreTtps } : {}),
      publishedAt,
      url: `https://nvd.nist.gov/vuln/detail/${encodeURIComponent(cveId)}`,
    };
  });
}

export interface StatuspageSummaryPayload {
  status?: {
    indicator?: string;
    description?: string;
  };
}

export function normalizeStatuspageSummary(
  name: string,
  url: string,
  payload: StatuspageSummaryPayload,
): TechInfraStatus {
  const indicator = (payload?.status?.indicator ?? 'none').toLowerCase();
  const description = (payload?.status?.description ?? 'Operational').trim();

  let level: InfraStatusLevel = 'operational';
  if (indicator === 'major' || indicator === 'critical') {
    level = 'outage';
  } else if (indicator !== 'none' || /degraded|partial|minor|incident/i.test(description)) {
    level = 'degraded';
  }

  return {
    name,
    level,
    description,
    url,
  };
}

const AZURE_OUTAGE_TITLE_RE =
  /(?<!\bno\s)(?<!\bnot\s)(?<!\bnon[-\s])\b(?:major\s+outage|service\s+outage|outages?|critical|unavailable|service\s+disruption|(?:is|are)\s+down)\b/i;

export function normalizeAzureStatusRss(
  xml: string,
  pageUrl = 'https://azure.status.microsoft/en-us/status',
): TechInfraStatus {
  if (!/<rss\b|<channel\b/i.test(xml)) {
    throw new Error('Invalid Azure Status RSS payload');
  }

  const activeTitles: string[] = [];
  for (const match of xml.matchAll(/<item\b[^>]*>([\s\S]*?)<\/item>/gi)) {
    const rawTitle = match[1]
      .match(/<title[^>]*>([\s\S]*?)<\/title>/i)?.[1]
      ?.replace(/<!\[CDATA\[|\]\]>/g, '')
      .trim();
    const cleaned = rawTitle ? decodeHtmlEntities(rawTitle).trim() : '';
    if (!cleaned || /^\s*\[?\s*(?:resolved|mitigated)\b/i.test(cleaned)) continue;
    activeTitles.push(cleaned);
  }

  if (activeTitles.length === 0) {
    return {
      name: 'Azure',
      level: 'operational',
      description: 'Operational',
      url: pageUrl,
    };
  }

  const outageTitle = activeTitles.find((t) => AZURE_OUTAGE_TITLE_RE.test(t));
  return {
    name: 'Azure',
    level: outageTitle ? 'outage' : 'degraded',
    description: outageTitle ?? activeTitles[0],
    url: pageUrl,
  };
}

export interface GoogleCloudIncidentEntry {
  id?: string;
  begin?: string;
  end?: string | null;
  external_desc?: string;
  severity?: string;
  service_name?: string;
}

export function normalizeGoogleCloudStatus(
  payload: unknown,
  pageUrl = 'https://status.cloud.google.com/',
): TechInfraStatus {
  if (!Array.isArray(payload)) {
    throw new Error('Invalid Google Cloud incidents JSON payload');
  }

  const active = (payload as GoogleCloudIncidentEntry[]).filter(
    (inc) => inc && typeof inc === 'object' && !inc.end,
  );
  if (active.length === 0) {
    return {
      name: 'Google Cloud',
      level: 'operational',
      description: 'Operational',
      url: pageUrl,
    };
  }

  const highIncident = active.find(
    (inc) => String(inc.severity ?? '').trim().toLowerCase() === 'high',
  );
  const lead = highIncident ?? active[0];
  const level: InfraStatusLevel = highIncident ? 'outage' : 'degraded';
  const svc = String(lead.service_name ?? '').trim();
  const desc = decodeHtmlEntities(String(lead.external_desc ?? '').trim());
  const description =
    [svc, desc].filter(Boolean).join(': ').slice(0, 180) ||
    (highIncident ? 'Major Outage' : 'Service Disruption');

  return {
    name: 'Google Cloud',
    level,
    description,
    url: pageUrl,
  };
}

export function normalizeAwsStatusData(
  rawInput: Uint8Array | string | unknown,
  pageUrl = 'https://health.aws.amazon.com/health/status',
): TechInfraStatus {
  let parsed: unknown = rawInput;
  if (rawInput instanceof Uint8Array) {
    const text = decodeHttpBytes(rawInput).trim();
    parsed = JSON.parse(text);
  } else if (typeof rawInput === 'string') {
    parsed = JSON.parse(rawInput.replace(/^\uFEFF/, '').trim());
  }

  if (!parsed || typeof parsed !== 'object') {
    throw new Error('Invalid AWS status data payload');
  }

  const currentList: unknown[] = Array.isArray(parsed)
    ? parsed
    : Array.isArray((parsed as { current?: unknown[] }).current)
      ? (parsed as { current: unknown[] }).current
      : [];

  if (currentList.length === 0) {
    return {
      name: 'AWS',
      level: 'operational',
      description: 'Operational',
      url: pageUrl,
    };
  }

  const lead = (currentList[0] ?? {}) as Record<string, unknown>;
  const svc = String(lead.service_name ?? lead.service ?? '').trim();
  const summary = decodeHtmlEntities(String(lead.summary ?? lead.description ?? '').trim());
  const description = [svc, summary].filter(Boolean).join(': ').slice(0, 180) || 'Degraded Service';

  return {
    name: 'AWS',
    level: 'degraded',
    description,
    url: pageUrl,
  };
}

export interface HuggingFaceDailyPaperEntry {
  title?: string;
  publishedAt?: string;
  paper?: {
    id?: string;
    title?: string;
    upvotes?: number;
  };
}

export function normalizeHuggingFaceDailyPapers(
  payload: unknown,
  fallbackNow = Date.now(),
): TechCyberItem[] {
  if (!Array.isArray(payload)) return [];
  const out: TechCyberItem[] = [];

  for (const raw of payload.slice(0, 6)) {
    const entry = raw as HuggingFaceDailyPaperEntry;
    const paperId = String(entry?.paper?.id ?? '').trim();
    const title = decodeHtmlEntities(String(entry?.title ?? entry?.paper?.title ?? '').trim());
    if (!paperId || !title) continue;

    const upvotes = Number(entry?.paper?.upvotes ?? 0);
    const parsedTs = entry?.publishedAt ? Date.parse(entry.publishedAt) : Number.NaN;
    const publishedAt = Number.isFinite(parsedTs) ? parsedTs : fallbackNow;
    const sourceLabel =
      Number.isFinite(upvotes) && upvotes > 0
        ? `HF Daily Papers (▲${upvotes})`
        : 'HF Daily Papers';

    out.push({
      id: `hf-paper:${paperId}`,
      title,
      source: sourceLabel,
      subCategory: 'ai',
      publishedAt,
      url: `https://huggingface.co/papers/${encodeURIComponent(paperId)}`,
    });
  }

  return out;
}

export interface RansomwareLiveVictim {
  victim?: string;
  group?: string;
  country?: string;
  activity?: string;
  description?: string;
  discovered?: string;
  attackdate?: string;
  url?: string;
}

const APAC_PRIORITY_COUNTRIES = new Set(['VN', 'SG', 'TH', 'PH', 'ID', 'MY', 'TW', 'JP', 'KR']);
const COUNTRY_CODE_TO_GAZETTEER_HINT: Record<string, string> = {
  VN: 'Việt Nam',
  SG: 'Singapore',
  TH: 'Thái Lan',
  PH: 'Philippines',
  ID: 'Indonesia',
  TW: 'Đài Loan',
  JP: 'Nhật Bản',
  KR: 'Hàn Quốc',
  CN: 'Trung Quốc',
  IN: 'Ấn Độ',
  US: 'Hoa Kỳ',
  GB: 'Vương quốc Anh',
  UK: 'Vương quốc Anh',
  FR: 'Pháp',
  DE: 'Đức',
};

export function normalizeRansomwareLiveVictims(
  payload: unknown,
  fallbackNow = Date.now(),
): TechCyberItem[] {
  if (!Array.isArray(payload)) return [];

  const valid = (payload as RansomwareLiveVictim[]).filter((row) => {
    const victim = String(row?.victim ?? '').trim();
    const group = String(row?.group ?? '').trim();
    const desc = String(row?.description ?? '');
    if (!victim || !group) return false;
    if (victim.includes('...') || /redacted/i.test(`${victim} ${desc}`)) return false;
    return true;
  });

  // Prioritize Vietnam & APAC victims first, then newest global disclosures
  const prioritized = valid
    .toSorted((a, b) => {
      const aApac = APAC_PRIORITY_COUNTRIES.has(String(a.country ?? '').toUpperCase()) ? 1 : 0;
      const bApac = APAC_PRIORITY_COUNTRIES.has(String(b.country ?? '').toUpperCase()) ? 1 : 0;
      if (aApac !== bApac) return bApac - aApac;
      const tsA = Date.parse(String(a.discovered ?? a.attackdate ?? '')) || 0;
      const tsB = Date.parse(String(b.discovered ?? b.attackdate ?? '')) || 0;
      return tsB - tsA;
    })
    .slice(0, 6);

  return prioritized.map((row) => {
    const victim = decodeHtmlEntities(String(row.victim ?? '').trim());
    const group = decodeHtmlEntities(String(row.group ?? '').trim());
    const cc = String(row.country ?? '').trim().toUpperCase();
    const sector = String(row.activity ?? '').trim();
    const sectorNote = sector && sector.toLowerCase() !== 'not found' ? ` · ${sector}` : '';
    const isApac = APAC_PRIORITY_COUNTRIES.has(cc);
    const parsedTs = Date.parse(String(row.discovered ?? row.attackdate ?? ''));
    const publishedAt = Number.isFinite(parsedTs) ? parsedTs : fallbackNow;
    const url =
      typeof row.url === 'string' && row.url.startsWith('http')
        ? row.url
        : 'https://www.ransomware.live';
    const title = `Ransomware [${group}]: Nạn nhân mới công bố — ${victim}${cc ? ` (${cc})` : ''}${sectorNote}`;
    const geoHint = COUNTRY_CODE_TO_GAZETTEER_HINT[cc] ?? victim;
    const loc = matchGeoLocation(geoHint);

    return {
      id: `ransomware:${group.toLowerCase()}:${victim.toLowerCase().slice(0, 40)}`,
      title,
      source: 'Ransomware.live',
      subCategory: 'cyber',
      severity: isApac ? 'critical' : 'high',
      mitreTtps: [{ id: 'T1486', name: 'Data Encrypted for Impact' }],
      publishedAt,
      url,
      ...(loc
        ? {
            matchedLat: loc.lat,
            matchedLon: loc.lon,
            matchedLocation: loc.name,
          }
        : {}),
    };
  });
}

export interface RawGitHubSecurityAdvisory {
  ghsa_id?: string;
  cve_id?: string | null;
  summary?: string;
  html_url?: string;
  published_at?: string;
  type?: string;
  severity?: string;
  cvss?: {
    score?: number | null;
  };
  vulnerabilities?: Array<{
    package?: {
      ecosystem?: string;
      name?: string;
    };
  }>;
}

export function normalizeGitHubSecurityAdvisories(
  reviewedPayload: unknown,
  malwarePayload: unknown,
  fallbackNow = Date.now(),
): TechCyberItem[] {
  const out: TechCyberItem[] = [];
  const seenIds = new Set<string>();

  const processList = (rawList: unknown, isMalwareFeed: boolean) => {
    if (!Array.isArray(rawList)) return;
    for (const raw of rawList.slice(0, 6)) {
      const adv = raw as RawGitHubSecurityAdvisory;
      const ghsaId = String(adv?.ghsa_id ?? '').trim().toUpperCase();
      const summary = decodeHtmlEntities(String(adv?.summary ?? '').trim());
      if (!ghsaId || !summary || seenIds.has(ghsaId)) continue;
      seenIds.add(ghsaId);

      const cveRaw = typeof adv.cve_id === 'string' ? adv.cve_id.trim().toUpperCase() : '';
      const cveId = /^CVE-\d{4}-\d{4,}$/.test(cveRaw) ? cveRaw : undefined;
      const pkg = adv.vulnerabilities?.[0]?.package;
      const eco = pkg?.ecosystem ? pkg.ecosystem.toUpperCase() : '';
      const pkgName = pkg?.name ? pkg.name.trim() : '';
      const pkgBadge = eco && pkgName ? `[${eco}: ${pkgName}] ` : eco ? `[${eco}] ` : '';

      const cvssScore =
        typeof adv.cvss?.score === 'number' && Number.isFinite(adv.cvss.score) && adv.cvss.score > 0
          ? Number(adv.cvss.score.toFixed(1))
          : undefined;

      const parsedTs = adv.published_at ? Date.parse(adv.published_at) : Number.NaN;
      const publishedAt = Number.isFinite(parsedTs) ? parsedTs : fallbackNow;
      const url =
        typeof adv.html_url === 'string' && adv.html_url.startsWith('http')
          ? adv.html_url
          : `https://github.com/advisories/${encodeURIComponent(ghsaId)}`;

      const title = isMalwareFeed
        ? `Gói mã độc chuỗi cung ứng ${pkgBadge}— ${summary} (${ghsaId})`
        : `${cveId ?? ghsaId} ${pkgBadge}— ${summary}`;

      const mitre = detectMitreTechniques(`${title} ${summary}`);
      const supplyChainTag = { id: 'T1195.002', name: 'Compromise Software Supply Chain' };
      const mitreTtps = isMalwareFeed
        ? [supplyChainTag, ...mitre.filter((t) => t.id !== 'T1195.002')]
        : mitre;

      out.push({
        id: `ghsa:${ghsaId}`,
        title,
        source: isMalwareFeed ? 'GitHub Supply-Chain Malware' : 'GitHub Security Advisories',
        subCategory: 'cyber',
        severity: 'critical',
        ...(cveId ? { cveId } : {}),
        ...(cvssScore !== undefined ? { cvssScore } : {}),
        ...(mitreTtps.length > 0 ? { mitreTtps } : {}),
        publishedAt,
        url,
      });
    }
  };

  processList(reviewedPayload, false);
  processList(malwarePayload, true);
  return out;
}

export function parseGitHubTrendingHtml(
  html: string,
  period: GitHubTrendingPeriod = 'daily',
  maxRepos = 20,
): GitHubTrendingRepo[] {
  if (!html) return [];
  const articles = [...html.matchAll(/<article[^>]*class="[^"]*Box-row[^"]*"[^>]*>([\s\S]*?)<\/article>/gi)];
  const out: GitHubTrendingRepo[] = [];

  for (const match of articles) {
    const block = match[1];
    const fullNameRaw = block.match(/<h2\b[^>]*>[\s\S]*?<a\b[^>]*href="\/([^"/?#]+\/[^"/?#]+)"/i)?.[1];
    if (!fullNameRaw) continue;

    const fullName = fullNameRaw.trim();
    const slashIdx = fullName.indexOf('/');
    if (slashIdx <= 0) continue;
    const owner = fullName.slice(0, slashIdx).trim();
    const repoName = fullName.slice(slashIdx + 1).trim();
    if (!owner || !repoName) continue;

    // Must use <p\b so SVG <path> tags inside Octicons are never matched
    const rawDesc = block.match(/<p\b[^>]*>([\s\S]*?)<\/p>/i)?.[1] ?? '';
    const description = decodeHtmlEntities(rawDesc.replace(/<[^>]+>/g, ' '))
      .replace(/\s+/g, ' ')
      .trim();

    const language = block
      .match(/itemprop="programmingLanguage"[^>]*>([^<]+)</i)?.[1]
      ?.trim();
    const languageColor = block
      .match(/repo-language-color"[^>]*style="background-color:\s*([^";]+)"/i)?.[1]
      ?.trim();

    const rawStars = block.match(/href="\/[^"]+\/stargazers"[^>]*>[\s\S]*?([\d,]+)\s*<\/a>/i)?.[1] ?? '0';
    const rawForks = block.match(/href="\/[^"]+\/forks"[^>]*>[\s\S]*?([\d,]+)\s*<\/a>/i)?.[1] ?? '0';
    const rawPeriodStars =
      block.match(/([\d,]+)\s+stars\s+(?:today|this week|this month)/i)?.[1] ?? '0';

    const totalStars = Number(rawStars.replace(/,/g, '')) || 0;
    const forks = Number(rawForks.replace(/,/g, '')) || 0;
    const periodStars = Number(rawPeriodStars.replace(/,/g, '')) || 0;

    out.push({
      id: `gh-trending:${period}:${fullName}`,
      rank: out.length + 1,
      fullName,
      owner,
      repoName,
      description,
      ...(language ? { language: decodeHtmlEntities(language) } : {}),
      ...(languageColor ? { languageColor } : {}),
      totalStars,
      forks,
      periodStars,
      period,
      url: `https://github.com/${fullName}`,
    });

    if (out.length >= maxRepos) break;
  }

  return out;
}

export const NCA_VIETNAM_SOURCE_NAME = 'Hiệp hội An ninh mạng quốc gia (NCA)';

export interface NcaVietnamArticleEntry {
  id?: number | string;
  content_path?: string;
  title?: string;
  slug?: string;
  intro?: string;
  published_time?: number | string;
  create_time?: number | string;
  is_hot?: number;
}

export function buildNcaVietnamArticleUrl(
  entry: Pick<NcaVietnamArticleEntry, 'slug' | 'content_path'>,
): string | undefined {
  const slug = String(entry?.slug ?? '').trim();
  if (!slug || !/^[A-Za-z0-9_-]+$/.test(slug)) return undefined;

  const contentPath = String(entry?.content_path ?? '')
    .trim()
    .replace(/^\/+/, '')
    .toLowerCase();

  let routePrefix = '/news/detail/';
  if (contentPath.startsWith('statics/hoat-dong/su-kien/')) {
    routePrefix = '/activities/event/detail/';
  } else if (contentPath.startsWith('statics/hoat-dong/dao-tao/')) {
    routePrefix = '/activities/training/detail/';
  } else if (contentPath.startsWith('statics/hoat-dong/du-thao-luat/')) {
    routePrefix = '/activities/policy-legislation/detail/';
  } else if (contentPath.startsWith('statics/hoat-dong/hop-tac-quoc-te/')) {
    routePrefix = '/activities/international-cooperation/detail/';
  }

  return `https://www.nca.org.vn${routePrefix}${encodeURIComponent(slug)}?l=vi`;
}

export function normalizeNcaVietnamArticles(
  newsPayload: unknown,
  eventsPayload?: unknown,
  fallbackNow = Date.now(),
  maxItems = 6,
): TechCyberItem[] {
  const combined: NcaVietnamArticleEntry[] = [
    ...(Array.isArray(newsPayload) ? (newsPayload as NcaVietnamArticleEntry[]) : []),
    ...(Array.isArray(eventsPayload) ? (eventsPayload as NcaVietnamArticleEntry[]) : []),
  ];
  if (combined.length === 0) return [];

  const sorted = [...combined].sort((a, b) => {
    const tsA = Number(a?.published_time ?? a?.create_time) || 0;
    const tsB = Number(b?.published_time ?? b?.create_time) || 0;
    return tsB - tsA;
  });

  const out: TechCyberItem[] = [];
  const seenSlugs = new Set<string>();
  const seenTitles = new Set<string>();

  for (const row of sorted) {
    const title = decodeHtmlEntities(String(row?.title ?? '').trim())
      .replace(/\s+/g, ' ')
      .trim();
    const url = buildNcaVietnamArticleUrl(row ?? {});
    if (!title || !url) continue;

    const slug = String(row.slug ?? '').trim();
    if (seenSlugs.has(slug)) continue;

    const titleKey = title
      .toLowerCase()
      .replace(/[^\p{L}\p{N}]+/gu, ' ')
      .trim();
    if (titleKey.length >= 16 && seenTitles.has(titleKey)) continue;

    seenSlugs.add(slug);
    if (titleKey.length >= 16) seenTitles.add(titleKey);

    const intro = decodeHtmlEntities(String(row?.intro ?? '').replace(/<[^>]*>/g, ' '))
      .replace(/\s+/g, ' ')
      .trim();
    const combinedText = `${title} ${intro}`.trim();

    const rawTs = Number(row?.published_time ?? row?.create_time);
    const publishedAt =
      Number.isFinite(rawTs) && rawTs > 0 ? Math.min(rawTs, fallbackNow) : fallbackNow;

    const cveMatch = /\b(CVE-\d{4}-\d{4,7})\b/i.exec(combinedText);
    const isCritical =
      /(?:\[(?:kritisch|nghiêm trọng)\])|\b(zero-day|0-day|actively exploited|ransomware|critical|rce|remote code execution|cve-\d{4}-\d+|backdoor|apt\d*)\b/i.test(
        combinedText,
      );
    const mitreTtps = detectMitreTechniques(combinedText);
    const loc = matchGeoLocation(combinedText);

    out.push({
      id: `nca-vn:${slug}`,
      title,
      titleVi: title,
      ...(intro ? { excerpt: intro.slice(0, 800) } : {}),
      source: NCA_VIETNAM_SOURCE_NAME,
      subCategory: 'cyber',
      severity: isCritical ? 'critical' : 'high',
      ...(cveMatch ? { cveId: cveMatch[1].toUpperCase() } : {}),
      ...(mitreTtps.length > 0 ? { mitreTtps } : {}),
      publishedAt,
      url,
      ...(loc
        ? {
            matchedLat: loc.lat,
            matchedLon: loc.lon,
            matchedLocation: loc.name,
          }
        : {}),
    });

    if (out.length >= maxItems) break;
  }

  return out;
}

export const OPENROUTER_MODELS_URL = 'https://openrouter.ai/api/v1/models';
export const HF_TRENDING_MODELS_URL = 'https://huggingface.co/api/models?sort=trendingScore&limit=12';

export interface RawOpenRouterModelEntry {
  id?: string;
  name?: string;
  created?: number | string;
  context_length?: number | null;
  pricing?: {
    prompt?: string | number | null;
    completion?: string | number | null;
  } | null;
  is_open_weight?: boolean | null;
}

export function normalizeOpenRouterModels(
  payload: unknown,
  maxModels = 12,
): OpenRouterModelItem[] {
  const rawList: unknown[] = Array.isArray(payload)
    ? payload
    : Array.isArray((payload as { data?: unknown[] } | null)?.data)
      ? (payload as { data: unknown[] }).data
      : [];
  if (rawList.length === 0) return [];

  const candidates: OpenRouterModelItem[] = [];
  const seenIds = new Set<string>();

  for (const raw of rawList) {
    const row = raw as RawOpenRouterModelEntry;
    const id = String(row?.id ?? '').trim();
    if (
      !id ||
      seenIds.has(id) ||
      id.startsWith('openrouter/') ||
      id.includes(':') ||
      id.includes('..') ||
      !/^[A-Za-z0-9._-]+\/[A-Za-z0-9._/-]+$/.test(id)
    ) {
      continue;
    }

    const createdSec = typeof row?.created === 'number' ? row.created : Number(row?.created);
    if (!Number.isFinite(createdSec) || createdSec <= 0) continue;

    const rawPrompt = Number.parseFloat(String(row?.pricing?.prompt ?? ''));
    const rawCompletion = Number.parseFloat(String(row?.pricing?.completion ?? ''));
    if (
      !Number.isFinite(rawPrompt) ||
      !Number.isFinite(rawCompletion) ||
      rawPrompt < 0 ||
      rawCompletion < 0
    ) {
      continue;
    }

    const url = sanitizeHttpUrl(`https://openrouter.ai/${id}`);
    if (!url) continue;

    seenIds.add(id);
    const provider = id.split('/')[0];
    const cleanName = decodeHtmlEntities(String(row?.name ?? '').trim())
      .replace(/[\p{Extended_Pictographic}\uFE0F\u200D]/gu, '')
      .replace(/\s+/g, ' ')
      .trim();
    const ctx = typeof row?.context_length === 'number' ? row.context_length : Number.NaN;

    candidates.push({
      id,
      name: cleanName || id,
      provider,
      ...(Number.isFinite(ctx) && ctx > 0 ? { contextLength: Math.round(ctx) } : {}),
      promptUsdPer1M: Number((rawPrompt * 1_000_000).toFixed(2)),
      completionUsdPer1M: Number((rawCompletion * 1_000_000).toFixed(2)),
      isOpenWeight: Boolean(row?.is_open_weight),
      createdAt: Math.round(createdSec * 1000),
      url,
    });
  }

  return candidates.toSorted((a, b) => b.createdAt - a.createdAt).slice(0, maxModels);
}

export interface RawHfTrendingModelEntry {
  id?: string;
  likes?: number | string;
  trendingScore?: number | string;
  downloads?: number | string;
  pipeline_tag?: string | null;
  createdAt?: string | null;
  library_name?: string | null;
}

export function normalizeHfTrendingModels(
  payload: unknown,
  fallbackNow = Date.now(),
  maxModels = 12,
): HfTrendingModelItem[] {
  if (!Array.isArray(payload)) return [];

  const candidates: HfTrendingModelItem[] = [];
  const seenIds = new Set<string>();

  for (const raw of payload) {
    const row = raw as RawHfTrendingModelEntry;
    const id = String(row?.id ?? '').trim();
    if (
      !id ||
      seenIds.has(id) ||
      id.includes('..') ||
      !/^[A-Za-z0-9._-]+(?:\/[A-Za-z0-9._-]+)?$/.test(id)
    ) {
      continue;
    }

    const url = sanitizeHttpUrl(`https://huggingface.co/${id}`);
    if (!url) continue;

    seenIds.add(id);
    const pipelineTag =
      typeof row?.pipeline_tag === 'string' && row.pipeline_tag.trim()
        ? row.pipeline_tag.trim()
        : undefined;
    const libraryName =
      typeof row?.library_name === 'string' && row.library_name.trim()
        ? row.library_name.trim()
        : undefined;
    const parsedTs =
      typeof row?.createdAt === 'string' && row.createdAt ? Date.parse(row.createdAt) : Number.NaN;

    candidates.push({
      id,
      likes: Math.max(0, Math.round(Number(row?.likes) || 0)),
      trendingScore: Math.max(0, Math.round(Number(row?.trendingScore) || 0)),
      downloads: Math.max(0, Math.round(Number(row?.downloads) || 0)),
      ...(pipelineTag ? { pipelineTag } : {}),
      ...(libraryName ? { libraryName } : {}),
      createdAt: Number.isFinite(parsedTs) ? parsedTs : fallbackNow,
      url,
    });
  }

  return candidates.toSorted((a, b) => b.trendingScore - a.trendingScore).slice(0, maxModels);
}

export const PHISHSTATS_VN_URL =
  'https://phishstats.info:2096/api/phishing?_where=(url,like,~.vn~)&_sort=-id&_size=12';

export const ARXIV_CRYPTO_SEC_URL =
  'http://export.arxiv.org/api/query?search_query=cat:cs.CR&sortBy=submittedDate&sortOrder=descending&max_results=6';

export interface RawPhishStatsEntry {
  id?: number | string;
  url?: string | null;
  ip?: string | null;
  countrycode?: string | null;
  isp?: string | null;
  score?: number | string | null;
  date?: string | null;
  title?: string | null;
}

export function defangPhishingUrl(rawUrl: string): string {
  return rawUrl
    .trim()
    .replace(/^https:\/\//i, 'hxxps://')
    .replace(/^http:\/\//i, 'hxxp://')
    .replace(/\./g, '[.]');
}

export function normalizePhishStatsVnAlerts(
  payload: unknown,
  fallbackNow = Date.now(),
  maxItems = 12,
): VnPhishingAlertItem[] {
  if (!Array.isArray(payload)) return [];

  const seenDefanged = new Set<string>();
  const out: VnPhishingAlertItem[] = [];

  for (const raw of payload) {
    if (!raw || typeof raw !== 'object') continue;
    const row = raw as RawPhishStatsEntry;
    const cleanUrl = sanitizeHttpUrl(row.url);
    if (!cleanUrl) continue;

    let hostname = '';
    try {
      hostname = new URL(cleanUrl).hostname.toLowerCase().replace(/\.$/, '');
    } catch {
      continue;
    }
    if (!hostname) continue;

    const defangedUrl = defangPhishingUrl(cleanUrl);
    if (seenDefanged.has(defangedUrl)) continue;
    seenDefanged.add(defangedUrl);

    const rawScore = Number(row.score);
    const score =
      row.score !== null && row.score !== undefined && row.score !== '' && Number.isFinite(rawScore)
        ? Number(rawScore.toFixed(1))
        : undefined;
    const parsedTs = typeof row.date === 'string' && row.date ? Date.parse(row.date) : Number.NaN;
    const detectedAt = Number.isFinite(parsedTs) ? parsedTs : fallbackNow;
    const ip = typeof row.ip === 'string' && row.ip.trim() ? row.ip.trim() : undefined;
    const countryCode =
      typeof row.countrycode === 'string' && row.countrycode.trim()
        ? row.countrycode.trim().toUpperCase()
        : undefined;
    const isp = typeof row.isp === 'string' && row.isp.trim() ? row.isp.trim() : undefined;
    const title =
      typeof row.title === 'string' && row.title.trim()
        ? decodeHtmlEntities(row.title.trim()).slice(0, 140)
        : undefined;

    out.push({
      id: `phishstats:${row.id ?? hostname}:${out.length}`,
      hostname,
      defangedUrl,
      ...(ip ? { ip } : {}),
      ...(countryCode ? { countryCode } : {}),
      ...(isp ? { isp } : {}),
      ...(score !== undefined ? { score } : {}),
      ...(title ? { title } : {}),
      detectedAt,
    });

    if (out.length >= maxItems) break;
  }

  return out;
}
