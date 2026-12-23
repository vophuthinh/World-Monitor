import { judgeTitles } from '../lib/news-relevance';
import { verdictFor } from '../lib/news-verdicts';
import { parseFeedDate } from '../lib/feed-date';
import { XMLParser } from 'fast-xml-parser';
import { detectMitreTechniques } from '@shared/intelligence';
import { sanitizeSeaSovereigntyText } from '@shared/sea-sovereignty-text';
import type {
  GitHubTrendingPeriod,
  GitHubTrendingRepo,
  SeverityLevel,
  TechCyberItem,
  TechCyberSnapshot,
  TechInfraStatus,
  TechSubCategory,
} from '@shared/types';
import {
  DEFAULT_BROWSER_UA,
  NAMED_APP_UA,
  fetchBytesWithTimeout,
  fetchJsonWithTimeout,
  fetchTextWithTimeout,
  sanitizeHttpUrl,
} from '../lib/http';
import { fetchFirstOrgEpssBatch, setCisaKevCatalogCache } from '../lib/ioc-scanner';
import { globalViTranslator } from '../lib/translator';
import { fetchHackerNewsTop } from '../realtime/news-stream';
import {
  arePreparedHeadlinesSameStory,
  canonicalizeNewsUrl,
  decodeHtmlEntities,
  prepareHeadlineForDedup,
  truncateLargeRssOrAtomXml,
  clusterSameEvent,
  type PreparedHeadlineDedup,
} from './news/dedup';
import { matchGeoLocation } from './news/feeds';
import {
  AZURE_UPDATES_FALLBACK_URL,
  AZURE_UPDATES_MCP_URL,
  fetchAzureUpdatesRss,
} from './tech/release-comms';
import { isBlocked, noteBlock, politeFetch } from './tech/polite-fetch';
import {
  AWS_STATUS_DATA_URL,
  AWS_STATUS_PAGE_URL,
  AZURE_STATUS_PAGE_URL,
  AZURE_STATUS_RSS_URL,
  CISA_KEV_JSON_URL,
  GCP_STATUS_INCIDENTS_URL,
  GCP_STATUS_PAGE_URL,
  GITHUB_CRITICAL_ADVISORIES_URL,
  GITHUB_MALWARE_ADVISORIES_URL,
  GITHUB_TRENDING_DAILY_URL,
  GITHUB_TRENDING_WEEKLY_URL,
  HF_DAILY_PAPERS_URL,
  SINA_TECH_ROLL_URL,
  GENK_CHINA_URL,
  INFRA_STATUS_TARGETS,
  NCA_VN_EVENTS_JSON_URL,
  NCA_VN_NEWS_JSON_URL,
  RANSOMWARE_LIVE_RECENT_URL,
  TECH_CYBER_FEEDS,
  type TechFeedDefinition,
} from './tech/feeds';
import {
  ARXIV_CRYPTO_SEC_URL,
  type CisaKevPayload,
  type GoogleCloudIncidentEntry,
  HF_TRENDING_MODELS_URL,
  type HuggingFaceDailyPaperEntry,
  NCA_VIETNAM_SOURCE_NAME,
  type NcaVietnamArticleEntry,
  OPENROUTER_MODELS_URL,
  PHISHSTATS_VN_URL,
  type RansomwareLiveVictim,
  type RawGitHubSecurityAdvisory,
  type RawHfTrendingModelEntry,
  type RawOpenRouterModelEntry,
  type RawPhishStatsEntry,
  type StatuspageSummaryPayload,
  buildNcaVietnamArticleUrl,
  defangPhishingUrl,
  normalizeAwsStatusData,
  normalizeAzureStatusRss,
  normalizeCisaKevCatalog,
  normalizeGitHubSecurityAdvisories,
  normalizeGoogleCloudStatus,
  normalizeHfTrendingModels,
  normalizeHuggingFaceDailyPapers,
  normalizeNcaVietnamArticles,
  normalizeOpenRouterModels,
  normalizePhishStatsVnAlerts,
  normalizeRansomwareLiveVictims,
  normalizeStatuspageSummary,
  parseGitHubTrendingHtml,
} from './tech/normalizers';

export {
  ARXIV_CRYPTO_SEC_URL,
  type CisaKevPayload,
  type GoogleCloudIncidentEntry,
  HF_TRENDING_MODELS_URL,
  type HuggingFaceDailyPaperEntry,
  NCA_VIETNAM_SOURCE_NAME,
  NCA_VN_EVENTS_JSON_URL,
  NCA_VN_NEWS_JSON_URL,
  type NcaVietnamArticleEntry,
  OPENROUTER_MODELS_URL,
  PHISHSTATS_VN_URL,
  type RansomwareLiveVictim,
  type RawGitHubSecurityAdvisory,
  type RawHfTrendingModelEntry,
  type RawOpenRouterModelEntry,
  type RawPhishStatsEntry,
  type StatuspageSummaryPayload,
  TECH_CYBER_FEEDS,
  type TechFeedDefinition,
  buildNcaVietnamArticleUrl,
  defangPhishingUrl,
  normalizeAwsStatusData,
  normalizeAzureStatusRss,
  normalizeCisaKevCatalog,
  normalizeGitHubSecurityAdvisories,
  normalizeGoogleCloudStatus,
  normalizeHfTrendingModels,
  normalizeHuggingFaceDailyPapers,
  normalizeNcaVietnamArticles,
  normalizeOpenRouterModels,
  normalizePhishStatsVnAlerts,
  normalizeRansomwareLiveVictims,
  normalizeStatuspageSummary,
  parseGitHubTrendingHtml,
};

const xmlParser = new XMLParser({
  ignoreAttributes: false,
  attributeNamePrefix: '@_',
  trimValues: true,
});

function cleanNodeText(raw: unknown): string {
  if (typeof raw === 'string') {
    return decodeHtmlEntities(raw)
      .replace(/[\p{Extended_Pictographic}\uFE0F\u200D]/gu, '')
      .replace(/\s+/g, ' ')
      .trim();
  }
  if (raw && typeof raw === 'object' && '#text' in (raw as Record<string, unknown>)) {
    return cleanNodeText((raw as Record<string, unknown>)['#text']);
  }
  return '';
}

function extractEntryUrl(rawLink: unknown): string {
  if (typeof rawLink === 'string') return rawLink.trim();
  if (Array.isArray(rawLink)) {
    for (const item of rawLink) {
      if (item && typeof item === 'object') {
        const rel = (item as Record<string, unknown>)['@_rel'];
        const href = (item as Record<string, unknown>)['@_href'];
        if ((rel === 'alternate' || !rel) && typeof href === 'string' && href.startsWith('http')) {
          return href.trim();
        }
      }
      const fallback = extractEntryUrl(item);
      if (fallback.startsWith('http')) return fallback;
    }
    return '';
  }
  if (rawLink && typeof rawLink === 'object') {
    const obj = rawLink as Record<string, unknown>;
    if (typeof obj['@_href'] === 'string') return obj['@_href'].trim();
    if (typeof obj['#text'] === 'string') return obj['#text'].trim();
  }
  return '';
}

export function normalizeBsiAdvisoryTags(raw: string): string {
  return raw
    .replace(/\[\s*kritisch\s*\]/gi, '[Nghiêm trọng]')
    .replace(/\[\s*hoch\s*\]/gi, '[Cao]')
    .replace(/\[\s*mittel\s*\]/gi, '[Trung bình]')
    .replace(/\[\s*niedrig\s*\]/gi, '[Thấp]');
}

function inferTechSeverity(title: string, subCategory: TechSubCategory): SeverityLevel | undefined {
  if (
    subCategory === 'cyber' &&
    (/(?:\[(?:kritisch|nghiêm trọng)\])|\b(zero-day|0-day|actively exploited|ransomware|critical|rce|remote code execution|cve-\d{4}-\d+|backdoor|apt\d*)\b/i.test(
      title,
    ))
  ) {
    return 'critical';
  }
  if (subCategory === 'cyber') return 'high';
  return undefined;
}

function isMsLearnStaticHubUrl(rawUrl: string): boolean {
  try {
    const u = new URL(rawUrl);
    const host = u.hostname.toLowerCase();
    if (host !== 'learn.microsoft.com' && !host.endsWith('.learn.microsoft.com')) return false;
    const segments = u.pathname
      .replace(/\/+$/, '')
      .split('/')
      .filter(Boolean);
    if (segments.length <= 2) return true;
    if (segments.length === 3 && !/whats-new|release-notes|overview-/i.test(segments[2])) {
      return true;
    }
    return false;
  } catch {
    return false;
  }
}

function isMsLearnNoiseTitle(title: string): boolean {
  return (
    /\bdocumentation(?:\s+-\s+.+)?$/i.test(title) ||
    /\bExam\s+[A-Z]{2}-\d{3}\b/i.test(title) ||
    /^(.+?)\s+for\s+(?:Microsoft|Azure)\s+-\s+\1$/i.test(title)
  );
}

const MS_GAMING_NOISE_RE =
  /\b(xbox|halo|call of duty|fortnite|minecraft|bethesda|activision|blizzard|flight simulator|starfield|elder scrolls|forza|gears of war|game pass)\b/i;

function isMicrosoftFeedNoise(title: string, url: string, feed: TechFeedDefinition): boolean {
  if (feed.subCategory !== 'microsoft') return false;
  if (AD_TITLE_RE.test(title)) return true;
  if (MS_GAMING_NOISE_RE.test(title) || /\/games\//i.test(url)) return true;
  if (/^weekly agenda\s*[-–—:]/i.test(title)) return true;
  if (
    feed.msOrigin === 'community' &&
    /\b(hubspot|salesforce|wordpress)\b/i.test(title) &&
    !/\b(microsoft|azure|dynamics|dataverse|power\s*(?:apps|automate|bi|pages|platform|fx)|copilot|entra|defender|sentinel|sharepoint|m365|microsoft\s+teams|\.net)\b/i.test(
      title,
    )
  ) {
    return true;
  }
  if (
    feed.msOrigin === 'community' &&
    /\b(macos|iphone|ipad|watchos|visionos)\b/i.test(title) &&
    !/\b(microsoft|azure|windows|intune|entra|defender|sentinel|teams|copilot|office|m365|\.net|c#)\b/i.test(
      title,
    )
  ) {
    return true;
  }
  return false;
}

const EXCERPT_CHARS = 800;

/** Nội dung bài trong feed, bỏ thẻ HTML; không có thì agent chỉ còn mỗi tiêu đề để viết. */
function feedExcerpt(entry: any): string | undefined {
  const raw = entry?.['content:encoded'] ?? entry?.content ?? entry?.description ?? entry?.summary
    ?? entry?.['media:group']?.['media:description'];
  const text = cleanNodeText(raw).replace(/<[^>]*>/g, ' ').replace(/\s+/g, ' ').trim();
  return text ? text.slice(0, EXCERPT_CHARS) : undefined;
}

export function parseTechFeedXml(
  xml: string,
  feed: TechFeedDefinition,
  fallbackNow = Date.now(),
): TechCyberItem[] {
  const limit = feed.maxItems ?? 4;
  const isMsLearnSearchRss = feed.url.includes('learn.microsoft.com/api/search/rss');
  const isYouTubeFeed = feed.url.includes('youtube.com/feeds/videos.xml');
  const scanCap = isMsLearnSearchRss ? 60 : feed.subCategory === 'microsoft' ? limit + 8 : limit;
  const parsed = xmlParser.parse(truncateLargeRssOrAtomXml(xml, scanCap + 4)) as Record<string, any>;
  const rawEntries = parsed?.rss?.channel?.item ?? parsed?.feed?.entry ?? parsed?.['rdf:RDF']?.item ?? [];
  const entries = Array.isArray(rawEntries) ? rawEntries : rawEntries ? [rawEntries] : [];
  const isGoogleSiteFeed = feed.url.includes('news.google.com/rss/');
  const scanPool = entries.slice(0, scanCap);

  const out: TechCyberItem[] = [];
  const seenWithinFeedKeys = new Set<string>();
  for (const entry of scanPool) {
    let title = cleanNodeText(entry?.title);
    if (isGoogleSiteFeed) {
      title = title.replace(/\s+-\s+[^-]{2,40}$/, '').trim();
    }
    if (isMsLearnSearchRss || feed.msTopic === 'ms_learn') {
      title = title.replace(/\s+-\s+Microsoft Learn$/i, '').trim();
    }
    if (isYouTubeFeed) {
      title = title.replace(/(?:\s+#[\p{L}\p{N}_-]+)+\s*$/u, '').trim();
    }
    title = normalizeBsiAdvisoryTags(title);
    const url =
      sanitizeHttpUrl(extractEntryUrl(entry?.link)) ??
      sanitizeHttpUrl(cleanNodeText(entry?.id)) ??
      sanitizeHttpUrl(cleanNodeText(entry?.guid));
    if (!title || !url) continue;
    if (isMsLearnSearchRss && isMsLearnStaticHubUrl(url)) continue;
    if (feed.msTopic === 'ms_learn' && isMsLearnNoiseTitle(title)) continue;
    if (isMicrosoftFeedNoise(title, url, feed)) continue;

    const isVnDayFirstFeed =
      (feed.subCategory === 'vn_tech' || /[?&]hl=vi\b/i.test(feed.url)) &&
      !/tuoitre\.vn/i.test(feed.url);
    const rawDate = cleanNodeText(entry?.pubDate ?? entry?.published ?? entry?.updated ?? entry?.['dc:date']);
    const parsedTs = rawDate ? parseFeedDate(rawDate, { preferDayFirst: isVnDayFirstFeed }) : Number.NaN;
    if (isMsLearnSearchRss && !Number.isFinite(parsedTs)) continue;
    // Deduplicate companion "Video: <Same Title>" posts within MVP blogs so every slot holds a distinct topic
    const baseStoryKey = title
      .replace(/^(?:video|podcast|watch)\s*:\s*/i, '')
      .toLowerCase()
      .replace(/[^\p{L}\p{N}]+/gu, ' ')
      .trim();
    if (baseStoryKey.length >= 16) {
      if (seenWithinFeedKeys.has(baseStoryKey)) continue;
      seenWithinFeedKeys.add(baseStoryKey);
    }

    const publishedAt = Number.isFinite(parsedTs) ? Math.min(parsedTs, fallbackNow) : fallbackNow;

    const cveMatch = /\b(CVE-\d{4}-\d{4,7})\b/i.exec(title);
    const loc = matchGeoLocation(title);
    const mitreTtps = detectMitreTechniques(title);
    const displayTitle = title;

    const resolvedMsPillar =
      feed.msOrigin === 'community' &&
        feed.msPillar === 'data_bizapps' &&
        /\b(copilot studio|m365 agents|declarative agents?|agent 365|agent hooks|ai agents?)\b/i.test(displayTitle)
        ? 'ai_copilot'
        : feed.msPillar;

    out.push({
      id: `tech:${feed.name}:${url}`,
      title: displayTitle,
      titleVi:
        feed.subCategory === 'vn_tech' || /tapchianninhmang\.vn/i.test(feed.url)
          ? displayTitle
          : undefined,
      excerpt: feedExcerpt(entry),
      source: feed.name,
      subCategory: feed.subCategory,
      ...(feed.msTopic ? { msTopic: feed.msTopic } : {}),
      ...(resolvedMsPillar ? { msPillar: resolvedMsPillar } : {}),
      ...(feed.msOrigin ? { msOrigin: feed.msOrigin } : {}),
      severity: inferTechSeverity(displayTitle, feed.subCategory),
      cveId: cveMatch ? cveMatch[1].toUpperCase() : undefined,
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
    if (!isMsLearnSearchRss && out.length >= limit) break;
  }

  if (isMsLearnSearchRss) {
    return out.toSorted((a, b) => b.publishedAt - a.publishedAt).slice(0, limit);
  }
  return out;
}

async function fetchNvdRecentHighCves(now: number): Promise<TechCyberItem[]> {
  const startIso = new Date(now - 3 * 86_400_000).toISOString().split('.')[0] + '.000';
  const endIso = new Date(now).toISOString().split('.')[0] + '.000';
  const url = `https://services.nvd.nist.gov/rest/json/cves/2.0?pubStartDate=${encodeURIComponent(startIso)}&pubEndDate=${encodeURIComponent(endIso)}&resultsPerPage=14`;

  const payload = await fetchJsonWithTimeout<Record<string, any>>(url, {
    timeoutMs: 7_500,
    retries: 0,
    userAgent: NAMED_APP_UA,
  });

  const vulns: any[] = Array.isArray(payload?.vulnerabilities) ? payload.vulnerabilities : [];
  const out: TechCyberItem[] = [];

  for (const row of vulns) {
    const cve = row?.cve;
    const cveId = String(cve?.id ?? '').trim().toUpperCase();
    if (!cveId.startsWith('CVE-')) continue;

    const descList: Array<{ lang?: string; value?: string }> = Array.isArray(cve?.descriptions)
      ? cve.descriptions
      : [];
    const desc = (descList.find((d) => d.lang === 'en')?.value ?? descList[0]?.value ?? '').trim();
    if (!desc) continue;

    const metric =
      cve?.metrics?.cvssMetricV31?.[0]?.cvssData ??
      cve?.metrics?.cvssMetricV40?.[0]?.cvssData ??
      cve?.metrics?.cvssMetricV30?.[0]?.cvssData;
    const score = typeof metric?.baseScore === 'number' ? metric.baseScore : undefined;
    if (score !== undefined && score < 6.5) continue;

    const shortDesc = desc.length > 135 ? `${desc.slice(0, 135)}…` : desc;
    const pubTs = cve?.published ? Date.parse(String(cve.published)) : now;
    const mitreTtps = detectMitreTechniques(`${cveId} ${desc}`);

    out.push({
      id: `nvd:${cveId}`,
      title: `${cveId}: ${shortDesc}`,
      source: 'NIST NVD CVE 2.0',
      subCategory: 'cyber',
      severity: (score ?? 7.5) >= 9.0 ? 'critical' : 'high',
      cveId,
      ...(score !== undefined ? { cvssScore: score } : {}),
      ...(mitreTtps.length > 0 ? { mitreTtps } : {}),
      publishedAt: Number.isFinite(pubTs) ? pubTs : now,
      url: `https://nvd.nist.gov/vuln/detail/${encodeURIComponent(cveId)}`,
    });

    if (out.length >= 6) break;
  }

  return out;
}

const STRUCTURED_CVE_SOURCES = new Set([
  'CISA KEV Exploit',
  'NIST NVD CVE 2.0',
  'GitHub Security Advisories',
  'MSRC Security Updates',
]);

export function buildCisaKevLookupMap(
  payload: CisaKevPayload | null | undefined,
): Map<string, boolean> {
  const map = new Map<string, boolean>();
  const list = payload?.vulnerabilities;
  if (!Array.isArray(list)) return map;
  for (const entry of list) {
    const cveId = String(entry?.cveID ?? '').trim().toUpperCase();
    if (!cveId.startsWith('CVE-')) continue;
    const isRansomware =
      String(entry?.knownRansomwareCampaignUse ?? '').trim().toLowerCase() === 'known';
    map.set(cveId, isRansomware);
  }
  return map;
}

export function annotateItemsWithCisaKev(
  items: TechCyberItem[],
  kevMap: ReadonlyMap<string, boolean>,
): void {
  if (kevMap.size === 0) return;
  for (const item of items) {
    const candidates = new Set<string>();
    if (item.cveId) candidates.add(item.cveId.trim().toUpperCase());
    for (const m of item.title.matchAll(/\b(CVE-\d{4}-\d{4,7})\b/gi)) {
      if (m[1]) candidates.add(m[1].toUpperCase());
    }
    let matchedCve: string | undefined;
    let isRansomware = false;
    for (const cve of candidates) {
      if (kevMap.has(cve)) {
        matchedCve ??= cve;
        if (kevMap.get(cve)) isRansomware = true;
      }
    }
    if (matchedCve) {
      if (!item.cveId) item.cveId = matchedCve;
      item.inCisaKev = true;
      item.kevRansomwareUse = isRansomware;
      if (isRansomware || item.subCategory === 'cyber') {
        item.severity = 'critical';
      }
    }
  }
}

export function mergeBalancedTechItems(
  items: readonly TechCyberItem[],
  maxPerSource = 4,
  maxTotal = 480,
): TechCyberItem[] {
  // Sort CISA KEV & NIST NVD slightly ahead on ties so CVSS/active-ransomware metadata wins CVE dedup
  const sorted = items.toSorted((a, b) => {
    if (a.cveId && a.cveId === b.cveId) {
      const aRank = a.source === 'CISA KEV Exploit' ? 3 : a.source === 'NIST NVD CVE 2.0' ? 2 : 1;
      const bRank = b.source === 'CISA KEV Exploit' ? 3 : b.source === 'NIST NVD CVE 2.0' ? 2 : 1;
      if (aRank !== bRank) return bRank - aRank;
    }
    return b.publishedAt - a.publishedAt;
  });
  const perSourceCounts = new Map<string, number>();
  const seenUrls = new Set<string>();
  const seenTitles = new Set<string>();
  const seenStructuredCves = new Set<string>();
  const out: TechCyberItem[] = [];
  const outPrep: PreparedHeadlineDedup[] = [];

  for (const item of sorted) {
    const cleanUrl = canonicalizeNewsUrl(item.url);
    const prep = prepareHeadlineForDedup(item.title);
    const titleKey = prep.key;
    const cveKey =
      item.cveId && STRUCTURED_CVE_SOURCES.has(item.source) ? item.cveId.toUpperCase() : '';

    if (cleanUrl && seenUrls.has(cleanUrl)) continue;
    if (titleKey.length >= 20 && seenTitles.has(titleKey)) continue;
    if (cveKey && seenStructuredCves.has(cveKey)) continue;
    if (titleKey.length >= 24) {
      let duplicate = false;
      for (let i = 0; i < out.length; i += 1) {
        if (arePreparedHeadlinesSameStory(outPrep[i], out[i].publishedAt, prep, item.publishedAt)) {
          duplicate = true;
          break;
        }
      }
      if (duplicate) continue;
    }

    const sourceBucket = item.source.startsWith('HF Daily Papers') ? 'HF Daily Papers' : item.source;
    const used = perSourceCounts.get(sourceBucket) ?? 0;
    if (used >= maxPerSource) continue;

    if (cleanUrl) seenUrls.add(cleanUrl);
    if (titleKey.length >= 20) seenTitles.add(titleKey);
    if (cveKey) seenStructuredCves.add(cveKey);
    perSourceCounts.set(sourceBucket, used + 1);
    out.push(item);
    outPrep.push(prep);
  }

  if (out.length <= maxTotal) return out;
  const head = out.slice(0, maxTotal);
  const headIds = new Set(head.map((x) => x.id));
  const candidateExtras = [
    ...out.filter((x) => x.msTopic === 'use_cases').slice(0, 24),
    ...out.filter((x) => x.msTopic === 'ms_learn').slice(0, 14),
    ...out.filter((x) => x.msOrigin === 'community').slice(0, 24),
    ...out.filter((x) => x.msPillar === 'security_it').slice(0, 8),
    ...out.filter((x) => x.msPillar === 'data_bizapps').slice(0, 8),
    ...out.filter((x) => x.msPillar === 'dev_oss').slice(0, 8),
    ...out.filter((x) => x.subCategory === 'quantum').slice(0, 20),
  ];
  const seenExtraIds = new Set<string>();
  const protectedExtras = candidateExtras.filter((x) => {
    if (headIds.has(x.id) || seenExtraIds.has(x.id)) return false;
    seenExtraIds.add(x.id);
    return true;
  });
  if (protectedExtras.length === 0) return head;

  return [...head.slice(0, Math.max(0, maxTotal - protectedExtras.length)), ...protectedExtras];
}

async function mapWithConcurrency<T, R>(
  items: readonly T[],
  concurrency: number,
  worker: (item: T) => Promise<R>,
): Promise<PromiseSettledResult<R>[]> {
  const results = new Array<PromiseSettledResult<R>>(items.length);
  let cursor = 0;

  const runners = Array.from({ length: Math.min(concurrency, items.length) }, async () => {
    while (cursor < items.length) {
      const idx = cursor++;
      try {
        const value = await worker(items[idx]);
        results[idx] = { status: 'fulfilled', value };
      } catch (reason) {
        results[idx] = { status: 'rejected', reason };
      }
    }
  });

  await Promise.all(runners);
  return results;
}

async function fetchGitHubTrendingPeriod(
  url: string,
  period: GitHubTrendingPeriod,
): Promise<GitHubTrendingRepo[]> {
  const { text } = await fetchTextWithTimeout(url, {
    timeoutMs: 7_500,
    retries: 0,
    userAgent: DEFAULT_BROWSER_UA,
    headers: { Accept: 'text/html,application/xhtml+xml' },
  });
  return parseGitHubTrendingHtml(text, period, 20);
}

/** Coupon and promo posts that publisher feeds mix in with their articles. */
export const AD_TITLE_RE =
  /coupon|promo codes?|discount codes?|\d+% off\b|\bsave\s+\d+%|\bpre-order\s+now\b|\bin-person\s+courses?\b|mã giảm giá|mã khuyến mãi|named (a )?leader|magic quadrant|frost radar|\bwebinar\b/i;

/** General-interest outlets: their "technology" feeds carry curiosities too, so require a tech keyword. */
const GENERAL_PRESS_RE =
  /^(GenK|Dân Trí|Tuổi Trẻ|Thanh Niên|VietnamPlus|VnExpress|Tạp chí Tia Sáng|BBC |Nature |Wired$|The Verge$|The Verge · Microsoft$|Neowin · Microsoft$|Microsoft tại Việt Nam$|Ars Technica)/;
const TECH_KEYWORD_RE = new RegExp(
  '(?<![\\p{L}\\p{N}])(trí tuệ nhân tạo|machine learning|chatbot|llm|gpt[\\w.-]*|openai|anthropic|claude|gemini|google|microsoft|nvidia|apple|meta|samsung|tsmc|' +
  'robots?|chips?|bán dẫn|semiconductors?|phần mềm|software|mã nguồn|open source|lập trình|developers?|api|thuật toán|algorithms?|mô hình ngôn ngữ|' +
  'an ninh mạng|bảo mật|mã độc|hacker|hacked|hack|cyber\\w*|security|privacy|lừa đảo|malware|ransomware|encryption|mã hóa|' +
  'dữ liệu|data|cloud|đám mây|internet|5g|6g|smartphones?|điện thoại|iphone|android|windows|linux|ứng dụng|apps?|chuyển đổi số|công nghệ|technology|tech|lượng tử|quantum)(?![\\p{L}\\p{N}])',
  'iu',
);

/** CVE records and software release notes read alike without being the same story. */
export const canClusterTechStory = (item: {
  source: string;
  cveId?: string;
  subCategory?: TechSubCategory;
}): boolean => !item.cveId && !item.source.startsWith('Release ·');

/** Curated Microsoft/Learn/MVP feeds are on topic by construction; press outlets still go through relevance judging. */
const needsRelevanceJudging = (item: {
  source: string;
  cveId?: string;
  subCategory?: TechSubCategory;
  msOrigin?: TechFeedDefinition['msOrigin'];
}): boolean =>
  canClusterTechStory(item) &&
  item.subCategory !== 'quantum' && // Chuyên đề lượng tử: nguồn đã chọn đúng chủ đề.
  item.subCategory !== 'vn_tech' && // Nguồn Việt: chỉ lọc quảng cáo, theo yêu cầu người dùng.
  item.source !== NCA_VIETNAM_SOURCE_NAME &&
  item.source !== 'arXiv · Crypto & Security' &&
  !item.source.startsWith('Tạp chí An ninh mạng') &&
  (item.subCategory !== 'microsoft' || GENERAL_PRESS_RE.test(item.source));

export function isTechArticle(item: {
  source: string;
  title: string;
  cveId?: string;
  subCategory?: TechSubCategory;
  msOrigin?: TechFeedDefinition['msOrigin'];
}): boolean {
  if (AD_TITLE_RE.test(item.title)) return false;
  if (!needsRelevanceJudging(item)) return true;
  const verdict = verdictFor('tech', item.title);
  if (verdict !== undefined) return verdict;
  if (!GENERAL_PRESS_RE.test(item.source)) return true;
  // "AI" must be upper case: lower-case "ai" is Vietnamese for "who".
  return TECH_KEYWORD_RE.test(item.title) || /(?<![\p{L}\p{N}])AI(?![\p{L}\p{N}])/u.test(item.title);
}

/** `GITHUB_TOKEN` is optional; it raises the API limit from 60 to 5,000 requests an hour. */
function githubApiHeaders(): Record<string, string> {
  const token = process.env.GITHUB_TOKEN?.trim();
  return { Accept: 'application/vnd.github+json', ...(token ? { Authorization: `Bearer ${token}` } : {}) };
}

const SINA_TECH_MEDIA = new Set(['新浪科技', '新浪数码']);

/** Sina roll JSON -> RSS XML, để đi qua parseTechFeedXml như mọi feed khác. */
export function sinaRollJsonToRss(payload: unknown): string {
  const rows = (payload as { result?: { data?: Array<Record<string, unknown>> } })?.result?.data;
  const esc = (v: unknown) =>
    String(v ?? '').replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
  const items = (Array.isArray(rows) ? rows : [])
    // lid=2515 mixes in finance (新浪财经, 酒业内参, 环球市场播报); media_name tells them apart.
    .filter((r) => SINA_TECH_MEDIA.has(String(r.media_name)))
    .map((r) => {
      const ts = Number(r.ctime) * 1000;
      if (!r.title || !r.url || !Number.isFinite(ts)) return '';
      return `<item><title>${esc(r.title)}</title><link>${esc(r.url)}</link>` +
        `<pubDate>${new Date(ts).toUTCString()}</pubDate>` +
        `<description>${esc(r.intro ?? r.summary)}</description></item>`;
    })
    .join('');
  return `<rss version="2.0"><channel>${items}</channel></rss>`;
}

/**
 * Trang mục GenK (HTML) -> RSS XML. Giờ đăng nằm trong mã bài: ...<yyMMddHHmmss><3 số>.chn, giờ VN.
 */
export function genkCategoryHtmlToRss(html: string): string {
  const seen = new Set<string>();
  const items: string[] = [];
  const decode = (v: string) =>
    v.replace(/&quot;/g, '"').replace(/&#39;/g, "'").replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&amp;/g, '&');
  const esc = (v: string) => v.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
  for (const tag of html.matchAll(/<a\s[^>]*>/g)) {
    // Thứ tự thuộc tính và xuống dòng thay đổi giữa các thẻ, nên đọc href và title riêng.
    const path = /\shref="(\/[a-z0-9-]+-\d{14,}\.chn)"/.exec(tag[0])?.[1];
    const rawTitle = /\stitle="([^"]+)"/.exec(tag[0])?.[1];
    if (!path || !rawTitle || seen.has(path)) continue;
    seen.add(path);
    const d = /(\d{2})(\d{2})(\d{2})(\d{2})(\d{2})(\d{2})\d{3}\.chn$/.exec(path);
    const ts = d ? Date.parse(`20${d[1]}-${d[2]}-${d[3]}T${d[4]}:${d[5]}:${d[6]}+07:00`) : Number.NaN;
    if (!Number.isFinite(ts)) continue;
    items.push(
      `<item><title>${esc(decode(rawTitle))}</title><link>https://genk.vn${path}</link>` +
        `<pubDate>${new Date(ts).toUTCString()}</pubDate></item>`,
    );
  }
  return `<rss version="2.0"><channel>${items.join('')}</channel></rss>`;
}

async function loadTechFeed(definition: TechFeedDefinition, now: number): Promise<TechCyberItem[]> {
  let feed = definition;
  if (feed.url === AZURE_UPDATES_MCP_URL) {
    if (!isBlocked(AZURE_UPDATES_MCP_URL + '#call', now)) {
      try {
        return parseTechFeedXml(await fetchAzureUpdatesRss(now), feed, now);
      } catch (error) {
        noteBlock(AZURE_UPDATES_MCP_URL + '#call', error, now);
      }
    }
    feed = { ...feed, url: AZURE_UPDATES_FALLBACK_URL };
  }
  if (feed.url === GENK_CHINA_URL) {
    const { text } = await fetchTextWithTimeout(feed.url, {
      timeoutMs: 8_000,
      retries: 0,
      userAgent: DEFAULT_BROWSER_UA,
    });
    return parseTechFeedXml(genkCategoryHtmlToRss(text), feed, now);
  }
  if (feed.url === SINA_TECH_ROLL_URL) {
    const json = await fetchJsonWithTimeout<unknown>(feed.url, {
      timeoutMs: 15_000, // Sina answers in 2-8s from the server
      retries: 0,
      userAgent: DEFAULT_BROWSER_UA,
    });
    return parseTechFeedXml(sinaRollJsonToRss(json), feed, now);
  }
  const { text } = await fetchTextWithTimeout(feed.url, {
    timeoutMs: feed.timeoutMs ?? 8_000,
    retries: 0,
    userAgent: DEFAULT_BROWSER_UA,
    headers: {
      Accept: 'application/rss+xml, application/atom+xml, application/xml, text/xml, */*',
    },
  });
  return parseTechFeedXml(text, feed, now);
}

/** A model list from a failing source is shown for at most this long before it is dropped. */
const MODEL_LIST_MAX_AGE_MS = 24 * 3_600_000;

export async function fetchTechCyberIntelligence(
  previous?: TechCyberSnapshot | null,
): Promise<TechCyberSnapshot> {
  const now = Date.now();

  const [
    feedResults,
    kevResult,
    nvdItems,
    ghCritPayload,
    ghMalwarePayload,
    hfPapersPayload,
    ransomwarePayload,
    ncaNewsPayload,
    ncaEventsPayload,
    hnResult,
    ghDailyRepos,
    ghWeeklyRepos,
    statusResults,
    azureStatusResult,
    gcpStatusResult,
    awsStatusResult,
    openRouterPayload,
    hfTrendingPayload,
    phishStatsPayload,
    arxivCrItems,
  ] = await Promise.all([
    mapWithConcurrency(TECH_CYBER_FEEDS, 14, (feed) =>
      feed.subCategory === 'microsoft'
        ? politeFetch(feed.url, () => loadTechFeed(feed, now), now)
        : loadTechFeed(feed, now),
    ),
    fetchJsonWithTimeout<CisaKevPayload>(CISA_KEV_JSON_URL, {
      timeoutMs: 7_000,
      retries: 0,
      maxBytes: 25 * 1024 * 1024,
      userAgent: NAMED_APP_UA,
    }).catch(() => null),
    fetchNvdRecentHighCves(now).catch(() => []),
    fetchJsonWithTimeout<unknown>(GITHUB_CRITICAL_ADVISORIES_URL, {
      timeoutMs: 6_500,
      retries: 0,
      userAgent: NAMED_APP_UA,
      headers: githubApiHeaders(),
    }).catch(() => null),
    fetchJsonWithTimeout<unknown>(GITHUB_MALWARE_ADVISORIES_URL, {
      timeoutMs: 6_500,
      retries: 0,
      userAgent: NAMED_APP_UA,
      headers: githubApiHeaders(),
    }).catch(() => null),
    fetchJsonWithTimeout<unknown>(HF_DAILY_PAPERS_URL, {
      timeoutMs: 6_500,
      retries: 0,
      userAgent: NAMED_APP_UA,
    }).catch(() => null),
    fetchJsonWithTimeout<unknown>(RANSOMWARE_LIVE_RECENT_URL, {
      timeoutMs: 6_500,
      retries: 0,
      userAgent: NAMED_APP_UA,
    }).catch(() => null),
    fetchJsonWithTimeout<unknown>(NCA_VN_NEWS_JSON_URL, {
      timeoutMs: 6_500,
      retries: 0,
      userAgent: DEFAULT_BROWSER_UA,
    }).catch(() => null),
    fetchJsonWithTimeout<unknown>(NCA_VN_EVENTS_JSON_URL, {
      timeoutMs: 6_500,
      retries: 0,
      userAgent: DEFAULT_BROWSER_UA,
    }).catch(() => null),
    fetchHackerNewsTop().catch(() => []),
    fetchGitHubTrendingPeriod(GITHUB_TRENDING_DAILY_URL, 'daily').catch(() => []),
    fetchGitHubTrendingPeriod(GITHUB_TRENDING_WEEKLY_URL, 'weekly').catch(() => []),
    Promise.allSettled(
      INFRA_STATUS_TARGETS.map(async (target) => {
        const summary = await fetchJsonWithTimeout<StatuspageSummaryPayload>(target.apiUrl, {
          timeoutMs: 5_000,
          retries: 0,
          userAgent: NAMED_APP_UA,
        });
        return normalizeStatuspageSummary(target.name, target.pageUrl, summary);
      }),
    ),
    fetchTextWithTimeout(AZURE_STATUS_RSS_URL, {
      timeoutMs: 5_000,
      retries: 0,
      userAgent: DEFAULT_BROWSER_UA,
    })
      .then(({ text }) => normalizeAzureStatusRss(text, AZURE_STATUS_PAGE_URL))
      .catch(() => null),
    fetchJsonWithTimeout<unknown>(GCP_STATUS_INCIDENTS_URL, {
      timeoutMs: 5_000,
      retries: 0,
      userAgent: NAMED_APP_UA,
    })
      .then((payload) => normalizeGoogleCloudStatus(payload, GCP_STATUS_PAGE_URL))
      .catch(() => null),
    fetchBytesWithTimeout(AWS_STATUS_DATA_URL, {
      timeoutMs: 6_000,
      retries: 0,
      userAgent: DEFAULT_BROWSER_UA,
    })
      .then(({ bytes }) => normalizeAwsStatusData(bytes, AWS_STATUS_PAGE_URL))
      .catch(() => null),
    fetchJsonWithTimeout<unknown>(OPENROUTER_MODELS_URL, {
      timeoutMs: 7_500,
      retries: 0,
      maxBytes: 15 * 1024 * 1024,
      userAgent: NAMED_APP_UA,
    }).catch(() => null),
    fetchJsonWithTimeout<unknown>(HF_TRENDING_MODELS_URL, {
      timeoutMs: 6_500,
      retries: 0,
      userAgent: NAMED_APP_UA,
    }).catch(() => null),
    fetchJsonWithTimeout<unknown>(PHISHSTATS_VN_URL, {
      timeoutMs: 6_500,
      retries: 0,
      userAgent: NAMED_APP_UA,
    }).catch(() => null),
    fetchTextWithTimeout(ARXIV_CRYPTO_SEC_URL, {
      timeoutMs: 7_500,
      retries: 0,
      userAgent: NAMED_APP_UA,
      headers: { Accept: 'application/atom+xml, application/xml, text/xml, */*' },
    })
      .then(({ text }) =>
        parseTechFeedXml(
          text,
          {
            name: 'arXiv · Crypto & Security',
            url: ARXIV_CRYPTO_SEC_URL,
            subCategory: 'cyber',
            maxItems: 6,
          },
          now,
        ),
      )
      .catch(() => []),
  ]);

  let activeSourceCount = 0;
  const rawItems: TechCyberItem[] = [];

  for (const res of feedResults) {
    if (res.status === 'fulfilled' && res.value.length > 0) {
      activeSourceCount += 1;
      rawItems.push(...res.value);
    }
  }

  if (kevResult) {
    setCisaKevCatalogCache(kevResult, now);
    const kevItems = normalizeCisaKevCatalog(kevResult, now);
    if (kevItems.length > 0) {
      activeSourceCount += 1;
      rawItems.push(...kevItems);
    }
  }

  if (arxivCrItems.length > 0) {
    activeSourceCount += 1;
    rawItems.push(...arxivCrItems);
  }

  if (nvdItems.length > 0) {
    activeSourceCount += 1;
    rawItems.push(...nvdItems);
  }

  if (ghCritPayload || ghMalwarePayload) {
    const ghsaItems = normalizeGitHubSecurityAdvisories(ghCritPayload, ghMalwarePayload, now);
    if (ghsaItems.length > 0) {
      activeSourceCount += (ghCritPayload ? 1 : 0) + (ghMalwarePayload ? 1 : 0);
      rawItems.push(...ghsaItems);
    }
  }

  if (hfPapersPayload) {
    const hfItems = normalizeHuggingFaceDailyPapers(hfPapersPayload, now);
    if (hfItems.length > 0) {
      activeSourceCount += 1;
      rawItems.push(...hfItems);
    }
  }

  if (ransomwarePayload) {
    const rwItems = normalizeRansomwareLiveVictims(ransomwarePayload, now);
    if (rwItems.length > 0) {
      activeSourceCount += 1;
      rawItems.push(...rwItems);
    }
  }

  if (ncaNewsPayload || ncaEventsPayload) {
    const ncaItems = normalizeNcaVietnamArticles(ncaNewsPayload, ncaEventsPayload, now);
    if (ncaItems.length > 0) {
      activeSourceCount +=
        (Array.isArray(ncaNewsPayload) && ncaNewsPayload.length > 0 ? 1 : 0) +
        (Array.isArray(ncaEventsPayload) && ncaEventsPayload.length > 0 ? 1 : 0);
      rawItems.push(...ncaItems);
    }
  }

  if (ghDailyRepos.length > 0) activeSourceCount += 1;
  if (ghWeeklyRepos.length > 0) activeSourceCount += 1;

  if (hnResult.length > 0) {
    activeSourceCount += 1;
    for (const hn of hnResult.slice(0, 10)) {
      rawItems.push({
        id: `tech-hn:${hn.id}`,
        title: hn.title,
        titleVi: hn.titleVi,
        source: hn.source,
        subCategory: 'tech_infra',
        publishedAt: hn.publishedAt,
        url: hn.url,
        matchedLat: hn.matchedLat,
        matchedLon: hn.matchedLon,
        matchedLocation: hn.matchedLocation,
      });
    }
  }

  const freshFrontierModels = openRouterPayload ? normalizeOpenRouterModels(openRouterPayload) : [];
  const freshHfTrendingModels = hfTrendingPayload
    ? normalizeHfTrendingModels(hfTrendingPayload, now)
    : [];
  const freshVnPhishingAlerts = phishStatsPayload
    ? normalizePhishStatsVnAlerts(phishStatsPayload, now)
    : [];
  if (freshFrontierModels.length > 0) activeSourceCount += 1;
  if (freshHfTrendingModels.length > 0) activeSourceCount += 1;
  if (freshVnPhishingAlerts.length > 0) activeSourceCount += 1;

  if (
    rawItems.length === 0 &&
    ghDailyRepos.length === 0 &&
    ghWeeklyRepos.length === 0 &&
    freshFrontierModels.length === 0 &&
    freshHfTrendingModels.length === 0 &&
    freshVnPhishingAlerts.length === 0
  ) {
    throw new Error('All Tech/AI/Cyber intelligence feeds timed out');
  }

  // Judge twice as many per source as are shown, so rejected ones can be replaced.
  const candidates = mergeBalancedTechItems(
    rawItems.filter((item) => !AD_TITLE_RE.test(item.title)),
    8,
    920,
  );
  await judgeTitles('tech', candidates.filter(needsRelevanceJudging).map((item) => item.title));
  const relevant = candidates.filter(isTechArticle);
  // CVE entries and releases read alike without being the same story, so only articles are folded.
  const stories = clusterSameEvent(relevant.filter(canClusterTechStory), { threshold: 0.26, namesOnly: true });
  const balanced = mergeBalancedTechItems(
    [...relevant.filter((item) => !canClusterTechStory(item)), ...stories],
    4,
    480,
  );

  const kevMap = buildCisaKevLookupMap(kevResult);
  if (kevMap.size === 0 && previous?.items?.length) {
    for (const prevItem of previous.items) {
      if (prevItem.inCisaKev && prevItem.cveId) {
        kevMap.set(prevItem.cveId.trim().toUpperCase(), Boolean(prevItem.kevRansomwareUse));
      }
    }
  }
  annotateItemsWithCisaKev(balanced, kevMap);

  // Batch-enrich all visible CVEs with FIRST.org EPSS 30-day exploitation probability in 1 single call
  const cveIds = balanced.map((i) => i.cveId).filter((id): id is string => Boolean(id));
  const epssMap = await fetchFirstOrgEpssBatch(cveIds);
  for (const item of balanced) {
    if (item.cveId) {
      const epss = epssMap.get(item.cveId.toUpperCase());
      if (epss) {
        item.epssPercent = epss.epssPercent;
        if (epss.epssPercent >= 50) item.severity = 'critical';
      }
    }
  }

  // Batch-translate all non-Vietnamese headlines and GitHub Trending descriptions using the shared cached translator
  const allTextsToTranslate = [
    ...balanced.map((i) => i.title),
    ...ghDailyRepos.map((r) => r.description),
    ...ghWeeklyRepos.map((r) => r.description),
  ];
  const translatedAll = await globalViTranslator.translateBatch(allTextsToTranslate);

  const enrichedItems: TechCyberItem[] = balanced.map((item, idx) => {
    const cleanTitle = normalizeBsiAdvisoryTags(sanitizeSeaSovereigntyText(item.title));
    return {
      ...item,
      title: cleanTitle,
      titleVi: normalizeBsiAdvisoryTags(
        sanitizeSeaSovereigntyText(translatedAll[idx] || item.titleVi || cleanTitle),
      ),
    };
  });

  const dailyOffset = balanced.length;
  const freshDaily: GitHubTrendingRepo[] = ghDailyRepos.map((repo, idx) => ({
    ...repo,
    descriptionVi: translatedAll[dailyOffset + idx] || repo.description,
  }));
  const enrichedDaily =
    freshDaily.length > 0
      ? freshDaily
      : previous?.githubTrending?.daily && previous.githubTrending.daily.length > 0
        ? previous.githubTrending.daily
        : freshDaily;

  const weeklyOffset = dailyOffset + ghDailyRepos.length;
  const freshWeekly: GitHubTrendingRepo[] = ghWeeklyRepos.map((repo, idx) => ({
    ...repo,
    descriptionVi: translatedAll[weeklyOffset + idx] || repo.description,
  }));
  const enrichedWeekly =
    freshWeekly.length > 0
      ? freshWeekly
      : previous?.githubTrending?.weekly && previous.githubTrending.weekly.length > 0
        ? previous.githubTrending.weekly
        : freshWeekly;

  const infraStatus: TechInfraStatus[] = [];
  if (azureStatusResult) {
    infraStatus.push(azureStatusResult);
  }
  for (const sRes of statusResults) {
    if (sRes.status === 'fulfilled') {
      infraStatus.push(sRes.value);
    }
  }
  if (gcpStatusResult) {
    infraStatus.push(gcpStatusResult);
  }
  if (awsStatusResult) {
    infraStatus.push(awsStatusResult);
  }

  const carryList = <T,>(fresh: T[], prev: T[] | undefined, prevAt: number | undefined) =>
    fresh.length > 0
      ? { list: fresh, at: now }
      : prev && prev.length > 0 && now - (prevAt ?? 0) < MODEL_LIST_MAX_AGE_MS
        ? { list: prev, at: prevAt as number }
        : { list: fresh, at: undefined };
  const frontier = carryList(freshFrontierModels, previous?.frontierModels, previous?.frontierModelsAt ?? previous?.updatedAt);
  const hfTrending = carryList(freshHfTrendingModels, previous?.hfTrendingModels, previous?.hfTrendingModelsAt ?? previous?.updatedAt);
  const frontierModels = frontier.list;
  const hfTrendingModels = hfTrending.list;
  const vnPhishingAlerts =
    freshVnPhishingAlerts.length > 0
      ? freshVnPhishingAlerts
      : previous?.vnPhishingAlerts && previous.vnPhishingAlerts.length > 0
        ? previous.vnPhishingAlerts
        : undefined;

  return {
    items: enrichedItems,
    infraStatus,
    githubTrending: {
      daily: enrichedDaily,
      weekly: enrichedWeekly,
    },
    frontierModels,
    hfTrendingModels,
    ...(frontier.at ? { frontierModelsAt: frontier.at } : {}),
    ...(hfTrending.at ? { hfTrendingModelsAt: hfTrending.at } : {}),
    ...(vnPhishingAlerts ? { vnPhishingAlerts } : {}),
    activeSourceCount,
    updatedAt: now,
  };
}
