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
import { DEFAULT_BROWSER_UA, NAMED_APP_UA, fetchJsonWithTimeout, fetchTextWithTimeout } from '../lib/http';
import { fetchFirstOrgEpssBatch } from '../lib/ioc-scanner';
import { globalViTranslator } from '../lib/translator';
import { fetchHackerNewsTop } from '../realtime/news-stream';
import {
  areSameNewsStory,
  canonicalizeNewsUrl,
  decodeHtmlEntities,
  normalizeNewsHeadlineKey,
  truncateLargeRssOrAtomXml,
  clusterSameEvent,
} from './news/dedup';
import { matchGeoLocation } from './news/feeds';
import {
  CISA_KEV_JSON_URL,
  GITHUB_CRITICAL_ADVISORIES_URL,
  GITHUB_MALWARE_ADVISORIES_URL,
  GITHUB_TRENDING_DAILY_URL,
  GITHUB_TRENDING_WEEKLY_URL,
  HF_DAILY_PAPERS_URL,
  INFRA_STATUS_TARGETS,
  RANSOMWARE_LIVE_RECENT_URL,
  TECH_CYBER_FEEDS,
  type TechFeedDefinition,
} from './tech/feeds';
import {
  type CisaKevPayload,
  type HuggingFaceDailyPaperEntry,
  type RansomwareLiveVictim,
  type RawGitHubSecurityAdvisory,
  type StatuspageSummaryPayload,
  normalizeCisaKevCatalog,
  normalizeGitHubSecurityAdvisories,
  normalizeHuggingFaceDailyPapers,
  normalizeRansomwareLiveVictims,
  normalizeStatuspageSummary,
  parseGitHubTrendingHtml,
} from './tech/normalizers';

export {
  type CisaKevPayload,
  type HuggingFaceDailyPaperEntry,
  type RansomwareLiveVictim,
  type RawGitHubSecurityAdvisory,
  type StatuspageSummaryPayload,
  TECH_CYBER_FEEDS,
  type TechFeedDefinition,
  normalizeCisaKevCatalog,
  normalizeGitHubSecurityAdvisories,
  normalizeHuggingFaceDailyPapers,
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
  if (typeof raw === 'string') return decodeHtmlEntities(raw);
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

function inferTechSeverity(title: string, subCategory: TechSubCategory): SeverityLevel | undefined {
  if (
    subCategory === 'cyber' &&
    /\b(zero-day|0-day|actively exploited|ransomware|critical|rce|remote code execution|cve-\d{4}-\d+|backdoor|apt\d*)\b/i.test(
      title,
    )
  ) {
    return 'critical';
  }
  if (subCategory === 'cyber') return 'high';
  return undefined;
}

export function parseTechFeedXml(
  xml: string,
  feed: TechFeedDefinition,
  fallbackNow = Date.now(),
): TechCyberItem[] {
  const limit = feed.maxItems ?? 4;
  const parsed = xmlParser.parse(truncateLargeRssOrAtomXml(xml, limit + 4)) as Record<string, any>;
  const rawEntries = parsed?.rss?.channel?.item ?? parsed?.feed?.entry ?? [];
  const entries = Array.isArray(rawEntries) ? rawEntries : rawEntries ? [rawEntries] : [];
  const isGoogleSiteFeed = feed.url.includes('news.google.com/rss/');

  const out: TechCyberItem[] = [];
  for (const entry of entries.slice(0, limit)) {
    let title = cleanNodeText(entry?.title);
    if (isGoogleSiteFeed) {
      title = title.replace(/\s+-\s+[^-]{2,40}$/, '').trim();
    }
    const url = extractEntryUrl(entry?.link) || cleanNodeText(entry?.id) || cleanNodeText(entry?.guid);
    if (!title || !url || !url.startsWith('http')) continue;

    const rawDate = cleanNodeText(entry?.pubDate ?? entry?.published ?? entry?.updated);
    const parsedTs = rawDate ? parseFeedDate(rawDate) : Number.NaN;
    const publishedAt = Number.isFinite(parsedTs) ? parsedTs : fallbackNow;

    const cveMatch = /\b(CVE-\d{4}-\d{4,7})\b/i.exec(title);
    const loc = matchGeoLocation(title);
    const mitreTtps = detectMitreTechniques(title);
    const displayTitle =
      feed.subCategory === 'github_release' && !title.toLowerCase().includes(feed.name.replace('Release · ', '').toLowerCase())
        ? `${feed.name.replace('Release · ', '')} phát hành phiên bản ${title}`
        : title;

    out.push({
      id: `tech:${feed.name}:${url}`,
      title: displayTitle,
      titleVi: feed.subCategory === 'vn_tech' || feed.subCategory === 'github_release' ? displayTitle : undefined,
      source: feed.name,
      subCategory: feed.subCategory,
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

export function mergeBalancedTechItems(
  items: readonly TechCyberItem[],
  maxPerSource = 4,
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

  for (const item of sorted) {
    const cleanUrl = canonicalizeNewsUrl(item.url);
    const titleKey = normalizeNewsHeadlineKey(item.title);
    const cveKey =
      item.cveId && STRUCTURED_CVE_SOURCES.has(item.source) ? item.cveId.toUpperCase() : '';

    if (cleanUrl && seenUrls.has(cleanUrl)) continue;
    if (titleKey.length >= 20 && seenTitles.has(titleKey)) continue;
    if (cveKey && seenStructuredCves.has(cveKey)) continue;
    if (
      titleKey.length >= 24 &&
      out.some((existing) =>
        areSameNewsStory(existing.title, existing.publishedAt, item.title, item.publishedAt),
      )
    ) {
      continue;
    }

    const sourceBucket = item.source.startsWith('HF Daily Papers') ? 'HF Daily Papers' : item.source;
    const used = perSourceCounts.get(sourceBucket) ?? 0;
    if (used >= maxPerSource) continue;

    if (cleanUrl) seenUrls.add(cleanUrl);
    if (titleKey.length >= 20) seenTitles.add(titleKey);
    if (cveKey) seenStructuredCves.add(cveKey);
    perSourceCounts.set(sourceBucket, used + 1);
    out.push(item);
  }

  return out.slice(0, 260);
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
export const AD_TITLE_RE = /coupon|promo codes?|discount codes?|\d+% off\b|mã giảm giá|mã khuyến mãi|named (a )?leader|magic quadrant|frost radar|\bwebinar\b/i;

/** General-interest outlets: their "technology" feeds carry curiosities too, so require a tech keyword. */
const GENERAL_PRESS_RE = /^(GenK|Dân Trí|Tuổi Trẻ|Thanh Niên|VietnamPlus|VnExpress|Tạp chí Tia Sáng|BBC |Nature |Wired$|The Verge$|Ars Technica)/;
const TECH_KEYWORD_RE = new RegExp(
  '(?<![\\p{L}\\p{N}])(trí tuệ nhân tạo|machine learning|chatbot|llm|gpt[\\w.-]*|openai|anthropic|claude|gemini|google|microsoft|nvidia|apple|meta|samsung|tsmc|' +
    'robots?|chips?|bán dẫn|semiconductors?|phần mềm|software|mã nguồn|open source|lập trình|developers?|api|thuật toán|algorithms?|mô hình ngôn ngữ|' +
    'an ninh mạng|bảo mật|mã độc|hacker|hacked|hack|cyber\\w*|security|privacy|lừa đảo|malware|ransomware|encryption|mã hóa|' +
    'dữ liệu|data|cloud|đám mây|internet|5g|6g|smartphones?|điện thoại|iphone|android|windows|linux|ứng dụng|apps?|chuyển đổi số|công nghệ|technology|tech|lượng tử|quantum)(?![\\p{L}\\p{N}])',
  'iu',
);

/** CVE records and release notes are on topic by construction. */
const needsJudging = (item: { source: string; cveId?: string }) => !item.cveId && !item.source.startsWith('Release ·');

export function isTechArticle(item: { source: string; title: string; cveId?: string }): boolean {
  if (AD_TITLE_RE.test(item.title)) return false;
  if (!needsJudging(item)) return true;
  const verdict = verdictFor('tech', item.title);
  if (verdict !== undefined) return verdict;
  if (!GENERAL_PRESS_RE.test(item.source)) return true;
  // "AI" must be upper case: lower-case "ai" is Vietnamese for "who".
  return TECH_KEYWORD_RE.test(item.title) || /(?<![\p{L}\p{N}])AI(?![\p{L}\p{N}])/u.test(item.title);
}

export async function fetchTechCyberIntelligence(): Promise<TechCyberSnapshot> {
  const now = Date.now();

  const [
    feedResults,
    kevResult,
    nvdItems,
    ghCritPayload,
    ghMalwarePayload,
    hfPapersPayload,
    ransomwarePayload,
    hnResult,
    ghDailyRepos,
    ghWeeklyRepos,
    statusResults,
  ] = await Promise.all([
    mapWithConcurrency(TECH_CYBER_FEEDS, 12, async (feed) => {
      const { text } = await fetchTextWithTimeout(feed.url, {
        timeoutMs: 6_500,
        retries: 0,
        userAgent: DEFAULT_BROWSER_UA,
        headers: {
          Accept: 'application/rss+xml, application/atom+xml, application/xml, text/xml, */*',
        },
      });
      return parseTechFeedXml(text, feed, now);
    }),
    fetchJsonWithTimeout<CisaKevPayload>(CISA_KEV_JSON_URL, {
      timeoutMs: 7_000,
      retries: 0,
      userAgent: NAMED_APP_UA,
    }).catch(() => null),
    fetchNvdRecentHighCves(now).catch(() => []),
    fetchJsonWithTimeout<unknown>(GITHUB_CRITICAL_ADVISORIES_URL, {
      timeoutMs: 6_500,
      retries: 0,
      userAgent: NAMED_APP_UA,
      headers: { Accept: 'application/vnd.github+json' },
    }).catch(() => null),
    fetchJsonWithTimeout<unknown>(GITHUB_MALWARE_ADVISORIES_URL, {
      timeoutMs: 6_500,
      retries: 0,
      userAgent: NAMED_APP_UA,
      headers: { Accept: 'application/vnd.github+json' },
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
    const kevItems = normalizeCisaKevCatalog(kevResult, now);
    if (kevItems.length > 0) {
      activeSourceCount += 1;
      rawItems.push(...kevItems);
    }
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

  if (rawItems.length === 0 && ghDailyRepos.length === 0) {
    throw new Error('All Tech/AI/Cyber intelligence feeds timed out');
  }

  // Judge twice as many per source as are shown, so rejected ones can be replaced.
  const candidates = mergeBalancedTechItems(rawItems.filter((item) => !AD_TITLE_RE.test(item.title)), 8);
  await judgeTitles('tech', candidates.filter(needsJudging).map((item) => item.title));
  const relevant = candidates.filter(isTechArticle);
  // CVE entries and releases read alike without being the same story, so only articles are folded.
  const stories = clusterSameEvent(relevant.filter(needsJudging), { threshold: 0.26, namesOnly: true });
  const balanced = mergeBalancedTechItems([...relevant.filter((item) => !needsJudging(item)), ...stories], 4);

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
    const cleanTitle = sanitizeSeaSovereigntyText(item.title);
    return {
      ...item,
      title: cleanTitle,
      titleVi: sanitizeSeaSovereigntyText(translatedAll[idx] || item.titleVi || cleanTitle),
    };
  });

  const dailyOffset = balanced.length;
  const enrichedDaily: GitHubTrendingRepo[] = ghDailyRepos.map((repo, idx) => ({
    ...repo,
    descriptionVi: translatedAll[dailyOffset + idx] || repo.description,
  }));

  const weeklyOffset = dailyOffset + ghDailyRepos.length;
  const enrichedWeekly: GitHubTrendingRepo[] = ghWeeklyRepos.map((repo, idx) => ({
    ...repo,
    descriptionVi: translatedAll[weeklyOffset + idx] || repo.description,
  }));

  const infraStatus: TechInfraStatus[] = [];
  for (const sRes of statusResults) {
    if (sRes.status === 'fulfilled') {
      infraStatus.push(sRes.value);
    }
  }

  return {
    items: enrichedItems,
    infraStatus,
    githubTrending: {
      daily: enrichedDaily,
      weekly: enrichedWeekly,
    },
    activeSourceCount,
    updatedAt: now,
  };
}
