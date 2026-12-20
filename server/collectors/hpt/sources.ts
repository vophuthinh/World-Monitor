import { parseFeedDate } from '../../lib/feed-date';
import { XMLParser } from 'fast-xml-parser';
import type { HptCompanyItem, HptFundamentals } from '@shared/types';
import { DEFAULT_BROWSER_UA, fetchTextWithTimeout, isPrivateOrReservedHost, sanitizeHttpUrl } from '../../lib/http';
import { decodeHtmlEntities } from '../polymarket-news';
import {
  NCA_VIETNAM_SOURCE_NAME,
  type NcaVietnamArticleEntry,
  buildNcaVietnamArticleUrl,
} from '../tech/normalizers';
import { setBounded } from '../../lib/bounded-map';
import { ExternalRssFeedDef, HPT_RECRUITMENT_DOMAIN_RE, HPT_SELF_SOCIAL_URL_RE, HPT_TAX_CODE, classifyHptExternalItem, isAuthenticHptMention, isHptSelfSocialPost } from './config';

/**
 * Clamps long social post bodies / profile biographies cleanly at a word boundary around ~160 chars
 * so 900+ char posts never render as raw headlines.
 */
export function clampSocialPostTitle(rawText: string, maxChars = 160): string {
  const clean = rawText.replace(/\s+/g, ' ').trim();
  if (clean.length <= maxChars) return clean;
  const slice = clean.slice(0, maxChars);
  const lastSpace = slice.lastIndexOf(' ');
  const cut = lastSpace >= Math.floor(maxChars * 0.6) ? slice.slice(0, lastSpace) : slice;
  return `${cut.replace(/[,.;:–—-]+\s*$/, '').trim()}…`;
}

export interface RedditSearchPayload {
  data?: {
    children?: Array<{
      data?: {
        id?: string;
        subreddit?: string;
        title?: string;
        selftext?: string;
        permalink?: string;
        url?: string;
        created_utc?: number;
      };
    }>;
  };
}

export function parseRedditHptSearchJson(
  payload: RedditSearchPayload,
  fallbackNow = Date.now(),
  customKeywords: readonly string[] = [],
): HptCompanyItem[] {
  const children = payload?.data?.children ?? [];
  const out: HptCompanyItem[] = [];

  for (const child of children) {
    const post = child?.data;
    if (!post?.title) continue;
    const title = decodeHtmlEntities(post.title.trim());
    const selftext = decodeHtmlEntities((post.selftext ?? '').slice(0, 320));
    const rawPermalink = typeof post.permalink === 'string' ? post.permalink.trim() : '';
    const permalinkUrl =
      rawPermalink &&
      !rawPermalink.startsWith('//') &&
      !/^[a-zA-Z][a-zA-Z0-9+.-]*:/i.test(rawPermalink)
        ? sanitizeHttpUrl(
            rawPermalink.startsWith('/') ? rawPermalink : `/${rawPermalink}`,
            'https://www.reddit.com',
          )
        : /^https?:\/\//i.test(rawPermalink)
          ? sanitizeHttpUrl(rawPermalink)
          : undefined;
    const url = permalinkUrl ?? sanitizeHttpUrl(post.url);
    if (!url) continue;

    if (!isAuthenticHptMention(title, selftext, url, customKeywords)) continue;

    const source = post.subreddit ? `Reddit · r/${post.subreddit}` : 'Reddit';
    const classified = classifyHptExternalItem(title, source, url, 'press_social', selftext);
    const publishedAt =
      post.created_utc && Number.isFinite(post.created_utc)
        ? Math.round(post.created_utc * 1000)
        : fallbackNow;

    out.push({
      id: `hpt-rd:${post.id ?? url}`,
      title,
      category: classified.category,
      badge: classified.badge,
      source,
      publishedAt,
      url,
      sentiment: classified.sentiment,
    });
  }

  return out;
}

export function parseTelegramPublicChannelHtml(
  html: string,
  channelHandle: string,
  fallbackNow = Date.now(),
  customKeywords: readonly string[] = [],
): HptCompanyItem[] {
  if (!html) return [];
  const handle = channelHandle.replace(/^@+/, '').trim() || channelHandle;
  const out: HptCompanyItem[] = [];
  const blocks = [...html.matchAll(/<div[^>]+class=["'][^"']*tgme_widget_message\b[^"']*["'][^>]*data-post=["']([^"']+)["'][^>]*>([\s\S]*?)(?=<div[^>]+class=["'][^"']*tgme_widget_message_wrap|$)/gi)];

  for (const b of blocks) {
    const postSlug = b[1].trim();
    const inner = b[2];
    const textMatch = inner.match(/<div[^>]+class=["'][^"']*tgme_widget_message_text[^"']*["'][^>]*>([\s\S]*?)<\/div>/i);
    if (!textMatch) continue;

    const plain = decodeHtmlEntities(
      textMatch[1].replace(/<br\s*\/?>/gi, ' ').replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ').trim(),
    );
    if (!plain || plain.length < 12) continue;

    const url = `https://t.me/${postSlug}`;
    if (!isAuthenticHptMention(plain, '', url, customKeywords)) continue;

    const timeMatch = inner.match(/<time[^>]+datetime=["']([^"']+)["']/i);
    const parsedTs = timeMatch ? Date.parse(timeMatch[1]) : Number.NaN;
    const publishedAt = Number.isFinite(parsedTs) ? parsedTs : fallbackNow;

    const title = clampSocialPostTitle(plain, 160);
    const source = `Telegram · @${handle}`;
    const classified = classifyHptExternalItem(title, source, url, 'press_social', plain);

    out.push({
      id: `hpt-tg:${postSlug}`,
      title,
      category: classified.category,
      badge: classified.badge,
      source,
      publishedAt,
      url,
      sentiment: classified.sentiment,
    });
  }

  return out;
}

// ============================================================================
// 2. Simplize Valuation Fundamentals + CafeF Filings + BaoMoi + Bing/GNews RSS
// ============================================================================

export interface SimplizeSummaryPayload {
  data?: {
    peRatio?: number;
    pbRatio?: number;
    marketCap?: number;
    freeFloatRate?: number;
    dividendYieldCurrent?: number;
    pricePctChgYtd?: number;
    pricePctChg1y?: number;
    priceCeiling?: number;
    priceFloor?: number;
    priceReferrance?: number;
    taSignal1d?: string;
  };
}

export function normalizeSimplizeHptSummary(
  payload: SimplizeSummaryPayload,
): HptFundamentals | undefined {
  const d = payload?.data;
  if (!d || typeof d !== 'object') return undefined;

  const numOrUndef = (v: unknown, scale = 1, digits = 2): number | undefined => {
    const n = Number(v);
    return Number.isFinite(n) && n !== 0 ? Number((n / scale).toFixed(digits)) : undefined;
  };

  return {
    taxCode: HPT_TAX_CODE,
    peRatio: numOrUndef(d.peRatio),
    pbRatio: numOrUndef(d.pbRatio),
    marketCapBillionVnd: numOrUndef(d.marketCap, 1_000_000_000, 1),
    freeFloatPct: numOrUndef(d.freeFloatRate, 1, 1),
    dividendYieldPct: numOrUndef(d.dividendYieldCurrent, 1, 2),
    ytdChangePct: numOrUndef(d.pricePctChgYtd, 1, 2),
    oneYearChangePct: numOrUndef(d.pricePctChg1y, 1, 2),
    ceilingThousandVnd: numOrUndef(d.priceCeiling, 1_000, 1),
    floorThousandVnd: numOrUndef(d.priceFloor, 1_000, 1),
    refThousandVnd: numOrUndef(d.priceReferrance, 1_000, 1),
    taSignal: d.taSignal1d ? String(d.taSignal1d).toUpperCase() : undefined,
  };
}

export function parseVnDateString(dateStr: string, fallbackNow: number): { ts: number; dateLabel?: string } {
  const m = dateStr.match(/(\d{1,2})\/(\d{1,2})\/(\d{4})(?:\s+(\d{1,2}):(\d{2}))?/);
  if (!m) return { ts: fallbackNow };
  const day = m[1].padStart(2, '0');
  const month = m[2].padStart(2, '0');
  const year = m[3];
  const hh = (m[4] ?? '08').padStart(2, '0');
  const mm = (m[5] ?? '00').padStart(2, '0');
  const parsed = Date.parse(`${year}-${month}-${day}T${hh}:${mm}:00+07:00`);
  return {
    ts: Number.isFinite(parsed) ? parsed : fallbackNow,
    dateLabel: `${day}/${month}/${year}`,
  };
}

export function parseCafeFHptDisclosuresHtml(
  html: string,
  fallbackNow = Date.now(),
): HptCompanyItem[] {
  if (!html) return [];
  const out: HptCompanyItem[] = [];
  const liBlocks = html.match(/<li\b[\s\S]*?<\/li>/gi) ?? [];

  for (const li of liBlocks) {
    const timeMatch = li.match(/class=["']timeTitle["'][^>]*>([\s\S]*?)<\/span>/i);
    const linkMatch = li.match(/<a[^>]+href=["']([^"']+)["'][^>]*>([\s\S]*?)<\/a>/i);
    if (!linkMatch) continue;

    const rawHref = decodeHtmlEntities(linkMatch[1]).split('?')[0].trim();
    const title = decodeHtmlEntities(linkMatch[2]);
    if (!title || title.length < 10) continue;

    const fullUrl = sanitizeHttpUrl(rawHref, 'https://cafef.vn');
    if (!fullUrl) continue;
    let isCafeFHost = false;
    try {
      const parsedHost = new URL(fullUrl).hostname.toLowerCase();
      isCafeFHost = parsedHost === 'cafef.vn' || parsedHost.endsWith('.cafef.vn');
    } catch {
      isCafeFHost = false;
    }
    if (!isCafeFHost) continue;

    const { ts, dateLabel } = parseVnDateString(timeMatch?.[1] ?? '', fallbackNow);
    const classified = classifyHptExternalItem(title, 'HNX / UBCKNN', fullUrl, 'exchange_filing');

    out.push({
      id: `hpt-cbtt:${fullUrl}`,
      title,
      category: 'exchange_filing',
      badge: classified.badge,
      source: 'HNX / UBCKNN (qua CafeF)',
      publishedAt: ts,
      dateLabel,
      url: fullUrl,
      sentiment: classified.sentiment,
    });
  }

  return out;
}

export const WORLD_BANK_VN_PROCUREMENT_URL =
  'https://search.worldbank.org/api/v2/procnotices?format=json&qterm=Viet+Nam&rows=25';

const WB_VIETNAM_MATCH_RE =
  /\b(viet ?nam|việt nam|hanoi|hà nội|ho chi minh|da nang|can tho|vinh long|mekong|binh duong|hai phong)\b/i;

const WB_ICT_CYBER_MATCH_RE =
  /\b(hpt|information technology|cyber|security|software|digital|ict|cloud|data ?cent(?:er|re)|network|core banking|erp|system integration|database|server|microsoft|soc|siem|e-gov|ai)\b/i;

export interface WorldBankProcNoticeRow {
  id?: string | number;
  notice_type?: string | null;
  noticedate?: string | null;
  submission_deadline_date?: string | null;
  countryshortname?: string | null;
  project_name?: string | null;
  bid_description?: string | null;
  procuring_agency?: string | null;
  supp_name?: string | null;
  url?: string | null;
}

export function normalizeWorldBankVnIctTenders(
  payload: unknown,
  _fallbackNow = Date.now(),
): HptCompanyItem[] {
  if (!payload || typeof payload !== 'object') return [];
  const rawNotices = (payload as { procnotices?: unknown }).procnotices;
  const rows: WorldBankProcNoticeRow[] = Array.isArray(rawNotices)
    ? (rawNotices as WorldBankProcNoticeRow[])
    : rawNotices && typeof rawNotices === 'object'
      ? (Object.values(rawNotices) as WorldBankProcNoticeRow[])
      : [];
  if (rows.length === 0) return [];

  const seenUrls = new Set<string>();
  const out: HptCompanyItem[] = [];

  for (const n of rows) {
    if (!n || typeof n !== 'object') continue;
    const country = decodeHtmlEntities(String(n.countryshortname ?? '').trim());
    const projectName = decodeHtmlEntities(
      String(n.project_name ?? '').replace(/\s+/g, ' ').trim(),
    );
    const bidDesc = decodeHtmlEntities(
      String(n.bid_description ?? '').replace(/\s+/g, ' ').trim(),
    );
    const agency = decodeHtmlEntities(
      String(n.procuring_agency ?? '').replace(/\s+/g, ' ').trim(),
    );
    const supplier = decodeHtmlEntities(
      String(n.supp_name ?? '').replace(/\s+/g, ' ').trim(),
    );
    const noticeType = decodeHtmlEntities(String(n.notice_type ?? '').trim());

    const vnText = `${country} ${projectName} ${bidDesc}`;
    const ictText = `${vnText} ${agency} ${supplier}`;
    if (!WB_VIETNAM_MATCH_RE.test(vnText) || !WB_ICT_CYBER_MATCH_RE.test(ictText)) {
      continue;
    }

    const rawId = n.id !== undefined && n.id !== null ? String(n.id).trim() : '';
    const url =
      sanitizeHttpUrl(n.url) ||
      (rawId
        ? `https://projects.worldbank.org/en/projects-operations/procurement-detail/${encodeURIComponent(rawId)}`
        : '');
    if (!url || seenUrls.has(url)) continue;

    const coreTitle = bidDesc || projectName;
    if (!coreTitle) continue;
    seenUrls.add(url);

    const fullTitle =
      bidDesc && projectName && !bidDesc.toLowerCase().includes(projectName.toLowerCase())
        ? `${noticeType ? `[${noticeType}] ` : ''}${bidDesc} — ${projectName}`
        : `${noticeType ? `[${noticeType}] ` : ''}${coreTitle}`;
    const title = fullTitle.length > 210 ? clampSocialPostTitle(fullTitle, 200) : fullTitle;

    const parsedDate = n.noticedate ? Date.parse(String(n.noticedate)) : Number.NaN;
    const publishedAt = Number.isFinite(parsedDate) ? parsedDate : 0;
    const isHptAward = /\bhpt\b/i.test(ictText) && /contract award/i.test(noticeType);

    out.push({
      id: `hpt-wb:${rawId || url}`,
      title,
      category: 'bidding_project',
      badge: 'THẦU WB · CNTT VN',
      source: 'World Bank Procurement VN',
      publishedAt,
      ...(publishedAt === 0 ? { dateLabel: 'Không rõ ngày' } : {}),
      url,
      sentiment: isHptAward ? 'positive' : 'neutral',
    });

    if (out.length >= 12) break;
  }

  return out;
}

export function parseBaoMoiHptSearchHtml(html: string, fallbackNow = Date.now()): HptCompanyItem[] {
  if (!html) return [];
  const matches = [
    ...html.matchAll(
      /<a[^>]+href=["'](\/[^"']+-c\d+\.epi)["'][^>]*title=["']([^"']+)["']/gi,
    ),
  ];

  interface RawBaoMoiAnchorGroup {
    fullUrl: string;
    title: string;
    firstIndex: number;
  }

  const groups: RawBaoMoiAnchorGroup[] = [];
  const groupByUrl = new Map<string, RawBaoMoiAnchorGroup>();

  for (const m of matches) {
    const fullUrl = sanitizeHttpUrl(m[1], 'https://baomoi.com');
    if (!fullUrl || groupByUrl.has(fullUrl)) continue;
    const group: RawBaoMoiAnchorGroup = {
      fullUrl,
      title: decodeHtmlEntities(m[2]),
      firstIndex: m.index ?? 0,
    };
    groupByUrl.set(fullUrl, group);
    groups.push(group);
  }

  const out: HptCompanyItem[] = [];
  const minValidEpochMs = 946_684_800_000; // 2000-01-01T00:00:00Z

  for (let i = 0; i < groups.length; i += 1) {
    const curr = groups[i];
    if (!isAuthenticHptMention(curr.title, '', curr.fullUrl)) continue;

    const nextStart = groups[i + 1]?.firstIndex ?? html.length;
    let forwardSlice = html.slice(curr.firstIndex, Math.min(nextStart, curr.firstIndex + 2_200));
    const closeCardMatch = /<\/(?:article|li)>/i.exec(forwardSlice);
    if (closeCardMatch) {
      forwardSlice = forwardSlice.slice(0, closeCardMatch.index);
    }

    let timeMatch = /<time\b[^>]*\bdatetime=["']([^"']+)["']/i.exec(forwardSlice);
    if (!timeMatch) {
      const prevStart = i > 0 ? groups[i - 1].firstIndex : 0;
      const lookbackSlice = html.slice(Math.max(prevStart, curr.firstIndex - 320), curr.firstIndex);
      const lastBlockClose = Math.max(
        lookbackSlice.lastIndexOf('</div>'),
        lookbackSlice.lastIndexOf('</article>'),
        lookbackSlice.lastIndexOf('</li>'),
      );
      const sameBlockPrefix =
        lastBlockClose >= 0 ? lookbackSlice.slice(lastBlockClose) : lookbackSlice;
      timeMatch = /<time\b[^>]*\bdatetime=["']([^"']+)["']/i.exec(sameBlockPrefix);
    }

    const rawDt = timeMatch?.[1]?.trim() ?? '';
    const parsedTs = rawDt ? Date.parse(rawDt) : Number.NaN;
    const hasValidDate =
      Number.isFinite(parsedTs) &&
      parsedTs > minValidEpochMs &&
      parsedTs <= fallbackNow + 86_400_000;

    const classified = classifyHptExternalItem(curr.title, 'Báo Mới', curr.fullUrl, 'press_social');
    out.push({
      id: `hpt-bm:${curr.fullUrl}`,
      title: curr.title,
      category: classified.category,
      badge: classified.badge,
      source: 'Báo Mới',
      publishedAt: hasValidDate ? Math.min(parsedTs, fallbackNow) : fallbackNow - 30 * 86_400_000,
      ...(hasValidDate ? {} : { dateLabel: 'Không rõ ngày' }),
      url: curr.fullUrl,
      sentiment: classified.sentiment,
    });

    if (out.length >= 10) break;
  }

  return out;
}

export const pdfAttachmentCache = new Map<string, string | null>();

export function isTrustedCafeFDisclosureUrl(rawUrl: string): boolean {
  try {
    const u = new URL(rawUrl);
    const host = u.hostname.toLowerCase();
    return (
      u.protocol === 'https:' &&
      (host === 'cafef.vn' || host === 'www.cafef.vn' || host === 's.cafef.vn') &&
      u.pathname.startsWith('/du-lieu/')
    );
  } catch {
    return false;
  }
}

export async function enrichTopDisclosuresWithPdfLinks(items: HptCompanyItem[]): Promise<void> {
  const candidates = items
    .filter((i) => i.category === 'exchange_filing' && isTrustedCafeFDisclosureUrl(i.url))
    .slice(0, 6);

  await Promise.allSettled(
    candidates.map(async (item) => {
      if (pdfAttachmentCache.has(item.url)) {
        const cached = pdfAttachmentCache.get(item.url);
        if (cached) item.pdfUrl = cached;
        return;
      }
      try {
        const { text } = await fetchTextWithTimeout(item.url, {
          timeoutMs: 5_500,
          retries: 0,
          userAgent: DEFAULT_BROWSER_UA,
        });
        const pdfMatch = text.match(/https:\/\/[^"'\s>]+\.pdf/i);
        const foundPdf = (pdfMatch ? sanitizeHttpUrl(pdfMatch[0]) : undefined) ?? null;
        setBounded(pdfAttachmentCache, item.url, foundPdf, 500);
        if (foundPdf) {
          item.pdfUrl = foundPdf;
        }
      } catch {
        // Ignore transient timeout
      }
    }),
  );
}

export const xmlParser = new XMLParser({
  ignoreAttributes: false,
  attributeNamePrefix: '@_',
  trimValues: true,
});

export function extractBingRealUrl(rawLink: string): string {
  try {
    const parsed = new URL(rawLink);
    const embedded = parsed.searchParams.get('url');
    const safeEmbedded = embedded ? sanitizeHttpUrl(embedded) : undefined;
    if (safeEmbedded) return safeEmbedded;
  } catch {
    // Keep rawLink
  }
  return rawLink;
}

export function parseHptExternalRss(
  xml: string,
  feed: ExternalRssFeedDef,
  fallbackNow: number,
  customKeywords: readonly string[] = [],
): HptCompanyItem[] {
  const parsed = xmlParser.parse(xml) as Record<string, any>;
  const rawItems = parsed?.rss?.channel?.item ?? parsed?.feed?.entry ?? [];
  const entries = Array.isArray(rawItems) ? rawItems : rawItems ? [rawItems] : [];
  const out: HptCompanyItem[] = [];

  for (const entry of entries.slice(0, 30)) {
    const fullTitle = decodeHtmlEntities(String(entry?.title?.['#text'] ?? entry?.title ?? ''));
    const rawDesc = decodeHtmlEntities(
      String(entry?.description ?? entry?.summary ?? entry?.content ?? ''),
    );
    const atomHref = entry?.link?.['@_href'];
    const rawLink = sanitizeHttpUrl(atomHref ?? entry?.link);
    if (!fullTitle || !rawLink) continue;

    const link = sanitizeHttpUrl(
      rawLink.includes('bing.com/news/apiclick') ? extractBingRealUrl(rawLink) : rawLink,
    );
    if (!link) continue;
    if (link.toLowerCase().includes('hpt.vn') || HPT_RECRUITMENT_DOMAIN_RE.test(link)) continue;

    const rssSourceTag = decodeHtmlEntities(
      String(entry?.source?.['#text'] ?? entry?.source ?? ''),
    ).trim();
    const parts = fullTitle.split(/\s+-\s+/);
    // Bing's News:Source arrives entity-encoded ("B&#225;o Đấu thầu"); the title-suffix and <source> paths are already decoded.
    const publisher = decodeHtmlEntities(
      parts.length >= 2 && parts[parts.length - 1].length <= 42
        ? parts[parts.length - 1].trim()
        : rssSourceTag || String(entry?.['News:Source'] ?? feed.name),
    );
    if (/hpt\.vn/i.test(publisher)) continue;

    const cleanTitle =
      parts.length >= 2 && parts[parts.length - 1].length <= 42
        ? parts.slice(0, -1).join(' - ').trim()
        : fullTitle;

    if (!isAuthenticHptMention(cleanTitle, rawDesc, link, customKeywords, publisher)) {
      continue;
    }

    const rawDate = String(entry?.pubDate ?? entry?.published ?? entry?.updated ?? '');
    const parsedTs = rawDate ? parseFeedDate(rawDate, { preferDayFirst: true }) : Number.NaN;
    const publishedAt = Number.isFinite(parsedTs) ? parsedTs : fallbackNow;

    const classified = classifyHptExternalItem(
      cleanTitle,
      publisher,
      link,
      feed.defaultCategory,
      rawDesc,
    );
    const displayTitle =
      cleanTitle.length > 180 ? clampSocialPostTitle(cleanTitle, 160) : cleanTitle;

    out.push({
      id: `hpt-ext:${link}`,
      title: displayTitle,
      category: classified.category,
      badge: classified.badge,
      source: publisher,
      publishedAt,
      url: link,
      sentiment: classified.sentiment,
    });
  }

  return out;
}

// ============================================================================
// 3. Local SearXNG Metasearch (?format=json) & Optional Free-Tier Official APIs
// ============================================================================

export interface SearxngSearchPayload {
  query?: string;
  results?: Array<{
    url?: string;
    title?: string;
    content?: string;
    engine?: string;
    engines?: string[];
    publishedDate?: string | null;
    pubdate?: string | null;
  }>;
}

function parseSearxngResultTimestamp(
  rawDate: string | null | undefined,
  snippet: string,
  fallbackNow: number,
): { publishedAt: number; dateLabel?: string } {
  if (rawDate) {
    const parsed = parseFeedDate(rawDate, { preferDayFirst: true });
    if (Number.isFinite(parsed) && parsed > 946_684_800_000 && parsed <= fallbackNow + 86_400_000) {
      return { publishedAt: parsed };
    }
  }

  const head = snippet.slice(0, 80);

  const relVn = head.match(/(\d+)\s*(phút|giờ|ngày|tuần|tháng)\s+trước/i);
  if (relVn) {
    const n = Number(relVn[1]);
    const unit = relVn[2].toLowerCase();
    const mult =
      unit === 'phút'
        ? 60_000
        : unit === 'giờ'
          ? 3_600_000
          : unit === 'ngày'
            ? 86_400_000
            : unit === 'tuần'
              ? 7 * 86_400_000
              : 30 * 86_400_000;
    return { publishedAt: fallbackNow - n * mult };
  }

  const relEn = head.match(/(\d+)\s*(minute|hour|day|week|month)s?\s+ago/i);
  if (relEn) {
    const n = Number(relEn[1]);
    const unit = relEn[2].toLowerCase();
    const mult =
      unit === 'minute'
        ? 60_000
        : unit === 'hour'
          ? 3_600_000
          : unit === 'day'
            ? 86_400_000
            : unit === 'week'
              ? 7 * 86_400_000
              : 30 * 86_400_000;
    return { publishedAt: fallbackNow - n * mult };
  }

  const vnThg = head.match(/\b(\d{1,2})\s+thg\s+(\d{1,2}),?\s+(20\d{2})\b/i);
  if (vnThg) {
    const day = vnThg[1].padStart(2, '0');
    const month = vnThg[2].padStart(2, '0');
    const year = vnThg[3];
    const parsed = Date.parse(`${year}-${month}-${day}T08:00:00+07:00`);
    if (Number.isFinite(parsed)) {
      return { publishedAt: parsed, dateLabel: `${day}/${month}/${year}` };
    }
  }

  const vnSlash = head.match(/\b(\d{1,2})\/(\d{1,2})\/(20\d{2})\b/);
  if (vnSlash) {
    const parsed = parseVnDateString(vnSlash[0], fallbackNow);
    if (parsed.dateLabel) {
      return { publishedAt: parsed.ts, dateLabel: parsed.dateLabel };
    }
  }

  const enDate = head.match(
    /\b((?:Jan|Feb|Mar|Apr|May|Jun|Jul|Aug|Sep|Oct|Nov|Dec)[a-z]*\s+\d{1,2},?\s+20\d{2})\b/i,
  );
  if (enDate) {
    const parsed = Date.parse(enDate[1]);
    if (Number.isFinite(parsed)) {
      return { publishedAt: parsed };
    }
  }

  // Undated archival web result: rank below recent dated news rather than faking a breaking timestamp
  return {
    publishedAt: fallbackNow - 30 * 86_400_000,
    dateLabel: 'Không rõ ngày',
  };
}

function formatSearxngSourceLabel(url: string, engines?: string[], engine?: string): string {
  let host = 'Web';
  try {
    host = new URL(url).hostname.replace(/^(?:www|m|vn|web)\./i, '').toLowerCase();
  } catch {
    // Keep fallback host
  }

  const engineList =
    engines && engines.length > 0
      ? engines.slice(0, 2).join('+')
      : engine
        ? String(engine)
        : '';
  const suffix = engineList ? `SearXNG · ${engineList}` : 'SearXNG';

  if (host.includes('facebook.com') || host.includes('fb.com')) return `Facebook (${suffix})`;
  if (host.includes('linkedin.com')) return `LinkedIn (${suffix})`;
  if (host.includes('tiktok.com')) return `TikTok (${suffix})`;
  if (host.includes('threads.net') || host.includes('threads.com')) return `Threads (${suffix})`;
  return `${host} (${suffix})`;
}

// Require explicit 'HPT' or tax code '0301447426' in the article title OR decoded URL slug so SearXNG never pulls tangential executive quotes, peer-table PDFs, or unrelated tickers
const SEARXNG_TITLE_OR_SLUG_HPT_RE = /\b(hpt|0301447426)\b/i;

function safeDecodeUrlForMatch(rawUrl: string): string {
  try {
    return decodeURIComponent(rawUrl);
  } catch {
    return rawUrl;
  }
}

function isValidSearxngResultUrl(rawUrl: string): boolean {
  const sanitized = sanitizeHttpUrl(rawUrl);
  if (!sanitized) return false;
  // Reject malformed relative redirects, Google Knowledge Panel goto cards, and generic unnamed PDF uploads
  if (/^https?:\/\/\/+/i.test(rawUrl)) return false;
  if (/google\.[a-z.]+\/(?:goto|url)\?/i.test(sanitized)) return false;
  if (/\/no-name-\d+\.pdf$/i.test(sanitized)) return false;
  try {
    const parsed = new URL(sanitized);
    if (!parsed.hostname.includes('.') || isPrivateOrReservedHost(parsed.hostname)) {
      return false;
    }
    return true;
  } catch {
    return false;
  }
}

export function parseSearxngHptSearchJson(
  payload: SearxngSearchPayload,
  fallbackNow = Date.now(),
  customKeywords: readonly string[] = [],
): HptCompanyItem[] {
  const entries = payload?.results ?? [];
  const seenUrls = new Set<string>();
  const out: HptCompanyItem[] = [];

  for (const entry of entries.slice(0, 30)) {
    const link = String(entry?.url ?? '').trim();
    const title = decodeHtmlEntities(String(entry?.title ?? '').trim());
    const content = decodeHtmlEntities(String(entry?.content ?? '').trim());
    if (!title || !isValidSearxngResultUrl(link)) continue;
    if (seenUrls.has(link)) continue;
    seenUrls.add(link);

    const decodedLink = safeDecodeUrlForMatch(link);
    if (customKeywords.length === 0 && !SEARXNG_TITLE_OR_SLUG_HPT_RE.test(`${title} ${decodedLink}`)) {
      continue;
    }

    const source = formatSearxngSourceLabel(link, entry.engines, entry.engine);
    if (!isAuthenticHptMention(title, content, link, customKeywords, source)) continue;

    const { publishedAt, dateLabel } = parseSearxngResultTimestamp(
      entry.publishedDate ?? entry.pubdate,
      content,
      fallbackNow,
    );
    const classified = classifyHptExternalItem(title, source, link, 'press_social', content);

    out.push({
      id: `hpt-sx:${link}`,
      title: title.length > 180 ? clampSocialPostTitle(title, 160) : title,
      category: classified.category,
      badge: classified.badge,
      source,
      publishedAt,
      dateLabel,
      url: link,
      sentiment: classified.sentiment,
    });
  }

  return out;
}

export interface SerperSearchPayload {
  organic?: Array<{
    title?: string;
    link?: string;
    snippet?: string;
    date?: string;
  }>;
  news?: Array<{
    title?: string;
    link?: string;
    snippet?: string;
    date?: string;
    source?: string;
  }>;
}

function formatSerperSourceLabel(url: string, explicitSource?: string): string {
  let host = 'Web';
  try {
    host = new URL(url).hostname.replace(/^(?:www|m|vn|web)\./i, '').toLowerCase();
  } catch {
    // Keep fallback host
  }
  if (host.includes('facebook.com') || host.includes('fb.com')) return 'Facebook (Serper Google)';
  if (host.includes('linkedin.com')) return 'LinkedIn (Serper Google)';
  if (host.includes('tiktok.com')) return 'TikTok (Serper Google)';
  if (host.includes('threads.net') || host.includes('threads.com')) return 'Threads (Serper Google)';
  return `${explicitSource?.trim() || host} (Serper Google)`;
}

export function parseSerperHptSearchJson(
  payload: SerperSearchPayload,
  fallbackNow = Date.now(),
  customKeywords: readonly string[] = [],
): HptCompanyItem[] {
  const entries = [...(payload?.organic ?? []), ...(payload?.news ?? [])];
  const seenUrls = new Set<string>();
  const out: HptCompanyItem[] = [];

  for (const entry of entries.slice(0, 20)) {
    const link = String(entry?.link ?? '').trim();
    const title = decodeHtmlEntities(String(entry?.title ?? '').trim());
    const snippet = decodeHtmlEntities(String(entry?.snippet ?? '').trim());
    if (!title || !isValidSearxngResultUrl(link)) continue;
    if (seenUrls.has(link)) continue;
    seenUrls.add(link);

    if (
      customKeywords.length === 0 &&
      !SEARXNG_TITLE_OR_SLUG_HPT_RE.test(`${title} ${safeDecodeUrlForMatch(link)}`)
    ) {
      continue;
    }

    const explicitSrc = 'source' in entry && typeof entry.source === 'string' ? entry.source : undefined;
    const source = formatSerperSourceLabel(link, explicitSrc);
    if (!isAuthenticHptMention(title, snippet, link, customKeywords, source)) continue;

    const rawDate = entry?.date?.trim() ?? '';
    const { publishedAt, dateLabel } = parseSearxngResultTimestamp(
      rawDate,
      rawDate ? `${rawDate} — ${snippet}` : snippet,
      fallbackNow,
    );
    const classified = classifyHptExternalItem(title, source, link, 'press_social', snippet);

    out.push({
      id: `hpt-sp:${link}`,
      title: title.length > 180 ? clampSocialPostTitle(title, 160) : title,
      category: classified.category,
      badge: classified.badge,
      source,
      publishedAt,
      dateLabel,
      url: link,
      sentiment: classified.sentiment,
    });
  }

  return out;
}

export interface GoogleCseSearchPayload {
  items?: Array<{
    title?: string;
    link?: string;
    snippet?: string;
    displayLink?: string;
    pagemap?: {
      metatags?: Array<Record<string, string | undefined>>;
    };
  }>;
}

export function parseGoogleCseHptSearchJson(
  payload: GoogleCseSearchPayload,
  fallbackNow = Date.now(),
): HptCompanyItem[] {
  const entries = payload?.items ?? [];
  const out: HptCompanyItem[] = [];

  for (const entry of entries) {
    const link = String(entry?.link ?? '').trim();
    const title = decodeHtmlEntities(String(entry?.title ?? '').trim());
    const snippet = decodeHtmlEntities(String(entry?.snippet ?? '').trim());
    if (!title || !isValidSearxngResultUrl(link)) continue;
    if (!SEARXNG_TITLE_OR_SLUG_HPT_RE.test(`${title} ${safeDecodeUrlForMatch(link)}`)) continue;

    const host = (entry?.displayLink ?? '').toLowerCase();
    const source = host.includes('facebook.com') || host.includes('fb.com')
      ? 'Facebook (Google Index)'
      : host.includes('linkedin.com')
        ? 'LinkedIn (Google Index)'
        : host.includes('tiktok.com')
          ? 'TikTok (Google Index)'
          : host.includes('threads.net') || host.includes('threads.com')
            ? 'Threads (Google Index)'
            : entry?.displayLink || 'Google Search';
    if (!isAuthenticHptMention(title, snippet, link, [], source)) continue;

    const metaTag = entry?.pagemap?.metatags?.[0];
    const pubIso =
      metaTag?.['article:published_time'] ??
      metaTag?.['og:updated_time'] ??
      metaTag?.['date'];
    const parsedTs = pubIso ? Date.parse(pubIso) : Number.NaN;
    const publishedAt = Number.isFinite(parsedTs) ? parsedTs : fallbackNow;

    const classified = classifyHptExternalItem(title, source, link, 'press_social', snippet);
    out.push({
      id: `hpt-cse:${link}`,
      title: title.length > 180 ? clampSocialPostTitle(title, 160) : title,
      category: classified.category,
      badge: classified.badge,
      source,
      publishedAt,
      url: link,
      sentiment: classified.sentiment,
    });
  }

  return out;
}

export interface MetaGraphPostsPayload {
  data?: Array<{
    id?: string;
    message?: string;
    story?: string;
    created_time?: string;
    permalink_url?: string;
    from?: {
      id?: string;
      name?: string;
    };
  }>;
}

export function parseMetaPageMentionsJson(
  payload: MetaGraphPostsPayload,
  ownPageId: string,
  fallbackNow = Date.now(),
): HptCompanyItem[] {
  const posts = payload?.data ?? [];
  const cleanOwnId = ownPageId.trim();
  const out: HptCompanyItem[] = [];

  for (const post of posts) {
    // Skip self-authored posts by HPT's own Fanpage or sister HPT pages (keep strictly external visitor/tagged mentions)
    if (cleanOwnId && post?.from?.id && post.from.id === cleanOwnId) continue;

    const rawText = decodeHtmlEntities(String(post?.message ?? post?.story ?? '').replace(/\s+/g, ' ').trim());
    if (!rawText || rawText.length < 10) continue;
    if (HPT_RECRUITMENT_DOMAIN_RE.test(rawText)) continue;

    const postId = String(post?.id ?? '').trim();
    const url =
      sanitizeHttpUrl(post?.permalink_url) ??
      (postId ? sanitizeHttpUrl(`https://www.facebook.com/${encodeURIComponent(postId)}`) : undefined) ??
      '';
    if (!url) continue;
    if (isHptSelfSocialPost(url, rawText, '', post?.from?.name ?? 'Facebook')) continue;

    const title = clampSocialPostTitle(rawText, 160);
    const author = post?.from?.name ? `Facebook · ${post.from.name}` : 'Facebook · Tag Fanpage HPT';
    const parsedTs = post?.created_time ? Date.parse(post.created_time) : Number.NaN;
    const publishedAt = Number.isFinite(parsedTs) ? parsedTs : fallbackNow;

    const classified = classifyHptExternalItem(title, author, url, 'press_social', rawText);
    out.push({
      id: `hpt-fb:${postId || url}`,
      title,
      category: 'press_social',
      badge: 'FACEBOOK · TAG FANPAGE',
      source: author,
      publishedAt,
      url,
      sentiment: classified.sentiment,
    });
  }

  return out;
}

const APIFY_HPT_DOMAIN_RE = /(?:^|\/\/|\.)hpt\.vn(?:[/?#:]|$)/i;
const APIFY_HPT_HANDLE_RE =
  /^(?:hpt(?:[-_.]?(?:vietnam(?:[-_.]?corp(?:oration)?)?|vn|corp|cyber(?:[-_.]?security)?|careers?|group|jsc|it|tech|rpa[-_.]?solution))?|life[-_.]?at[-_.]?hpt|tuyen[-_.]?dung[-_.]?hpt|hsoc(?:[-_.]?vietnam)?|cong[-_.]?nghe[-_.]?tin[-_.]?hoc[-_.]?hpt)$/i;
// An author named "HPT …" is either the company's own account or a namesake; both are excluded.
const APIFY_HPT_AUTHOR_PREFIX_RE = /^(?:hpt|hsoc)(?![\p{L}\p{N}])/iu;
const APIFY_HPT_OFFICIAL_NAME_RE =
  /\b(?:hpt\s+vietnam(?:\s+corporation)?|công\s+ty\s+(?:cổ\s+phần\s+|cp\s+)?(?:dịch\s+vụ\s+)?công\s+nghệ\s+tin\s+học\s+hpt|công\s+nghệ\s+tin\s+học\s+hpt|life\s+at\s+hpt|hpt\s+cyber\s*security|hsoc\s+vietnam|tuyển\s+dụng\s+hpt)\b/i;
// Require an explicit HPT corporate/stock/cyber phrase so open social posts about e.g. "Tin học đại cương + Hoá phân tích (HPT)" never pass
const APIFY_HPT_CORPORATE_ANCHOR_RE =
  /(?:công\s+nghệ\s+tin\s+học\s+hpt|tin\s+học\s+hpt|dịch\s+vụ\s+cntt\s+hpt|(?:ctcp|công\s+ty|tập\s+đoàn|doanh\s+nghiệp|nhà\s+thầu|đối\s+tác)\s+(?:[^.,;\n]{0,40}\s+)?hpt\b|\bhpt\s+(?:vietnam|corp(?:oration)?|cyber(?:\s*security)?|jsc|upcom)\b|\b(?:cổ\s+phiếu|mã\s+ck|mã)\s+hpt\b|\bhsoc\b|\b0301447426\b|(?:ký\s+kết|hợp\s+tác|liên\s+danh|trúng\s+thầu|gói\s+thầu)[^.\n]{0,60}\bhpt\b|\bhpt\b[^.\n]{0,60}(?:ký\s+kết|hợp\s+tác|trúng\s+thầu))/i;

function isApifyOfficialHptActor(actor: unknown): boolean {
  if (!actor) return false;
  if (typeof actor === 'string') {
    const trimmed = actor.trim();
    return APIFY_HPT_AUTHOR_PREFIX_RE.test(trimmed) || APIFY_HPT_OFFICIAL_NAME_RE.test(trimmed);
  }
  if (typeof actor !== 'object') return false;
  const rec = actor as Record<string, unknown>;

  for (const key of [
    'profileUrl',
    'linkedinUrl',
    'url',
    'website',
    'author_url',
    'authorUrl',
    'page_url',
    'pageUrl',
  ] as const) {
    const val = typeof rec[key] === 'string' ? rec[key].trim() : '';
    if (val && (APIFY_HPT_DOMAIN_RE.test(val) || HPT_SELF_SOCIAL_URL_RE.test(val))) {
      return true;
    }
  }

  for (const key of ['publicIdentifier', 'universalName', 'username', 'author_username', 'handle'] as const) {
    const val = typeof rec[key] === 'string' ? rec[key].trim().replace(/^@+/, '') : '';
    if (val && APIFY_HPT_HANDLE_RE.test(val)) {
      return true;
    }
  }

  for (const key of ['name', 'author_name', 'authorName', 'pageName', 'page_name'] as const) {
    const name = typeof rec[key] === 'string' ? rec[key].trim() : '';
    if (name && (APIFY_HPT_AUTHOR_PREFIX_RE.test(name) || APIFY_HPT_OFFICIAL_NAME_RE.test(name))) {
      return true;
    }
  }

  return false;
}

function isApifyHptReshare(entry: Record<string, unknown>): boolean {
  for (const urlKey of [
    'attached_post_url',
    'attachedPostUrl',
    'external_url',
    'externalUrl',
    'resharedPostUrl',
    'originalPostUrl',
  ] as const) {
    const candidateUrl = typeof entry[urlKey] === 'string' ? entry[urlKey].trim() : '';
    if (candidateUrl && (APIFY_HPT_DOMAIN_RE.test(candidateUrl) || HPT_SELF_SOCIAL_URL_RE.test(candidateUrl))) {
      return true;
    }
  }
  if (entry.external_link && typeof entry.external_link === 'object') {
    const extLinkUrl = String((entry.external_link as Record<string, unknown>).url ?? '').trim();
    if (extLinkUrl && (APIFY_HPT_DOMAIN_RE.test(extLinkUrl) || HPT_SELF_SOCIAL_URL_RE.test(extLinkUrl))) {
      return true;
    }
  }
  for (const key of ['sharedPost', 'shared_post', 'attached_post', 'resharedPost', 'repostedPost', 'originalPost'] as const) {
    const sub = entry[key];
    if (typeof sub === 'string') {
      const trimmed = sub.trim();
      if (trimmed && (APIFY_HPT_DOMAIN_RE.test(trimmed) || HPT_SELF_SOCIAL_URL_RE.test(trimmed))) {
        return true;
      }
      continue;
    }
    if (!sub || typeof sub !== 'object') continue;
    const rec = sub as Record<string, unknown>;
    if (isApifyOfficialHptActor(rec.author) || isApifyOfficialHptActor(rec)) {
      return true;
    }
    const subUrl = String(rec.url ?? rec.linkedinUrl ?? rec.postUrl ?? '').trim();
    if (subUrl && (APIFY_HPT_DOMAIN_RE.test(subUrl) || HPT_SELF_SOCIAL_URL_RE.test(subUrl))) {
      return true;
    }
    const subText = decodeHtmlEntities(
      String(rec.postText ?? rec.content ?? rec.text ?? rec.message ?? '')
        .replace(/\s+/g, ' ')
        .trim(),
    );
    const subAuthorName =
      extractApifyAuthorName(rec.author) ||
      String(rec.author_name ?? rec.authorName ?? rec.pageName ?? '').trim();
    if ((subUrl || subText) && isHptSelfSocialPost(subUrl, subText.slice(0, 150), subText, subAuthorName)) {
      return true;
    }
  }
  return false;
}

function normalizeApifyTimestamp(
  raw: unknown,
  fallbackNow: number,
): { publishedAt: number; dateLabel?: string } {
  const minEpochMs = 946_684_800_000;
  const maxEpochMs = fallbackNow + 86_400_000;

  if (typeof raw === 'number' && Number.isFinite(raw)) {
    const ms = raw > 946_684_800 && raw < 100_000_000_000 ? Math.round(raw * 1000) : Math.round(raw);
    if (ms > minEpochMs && ms <= maxEpochMs) {
      return { publishedAt: ms };
    }
  } else if (typeof raw === 'string' && raw.trim()) {
    const trimmed = raw.trim();
    if (/^\d{10,13}$/.test(trimmed)) {
      return normalizeApifyTimestamp(Number(trimmed), fallbackNow);
    }
    const parsed = parseFeedDate(trimmed, { preferDayFirst: true });
    if (Number.isFinite(parsed) && parsed > minEpochMs && parsed <= maxEpochMs) {
      return { publishedAt: parsed };
    }
  } else if (raw && typeof raw === 'object') {
    const rec = raw as Record<string, unknown>;
    if (rec.timestamp !== undefined && rec.timestamp !== null) {
      const fromTs = normalizeApifyTimestamp(rec.timestamp, fallbackNow);
      if (!fromTs.dateLabel) return fromTs;
    }
    if (rec.date !== undefined && rec.date !== null) {
      const fromDate = normalizeApifyTimestamp(rec.date, fallbackNow);
      if (!fromDate.dateLabel) return fromDate;
    }
  }

  return {
    publishedAt: fallbackNow - 30 * 86_400_000,
    dateLabel: 'Không rõ ngày',
  };
}

function extractApifyAuthorName(author: unknown): string {
  if (typeof author === 'string') return author.trim();
  if (author && typeof author === 'object') {
    const name = (author as Record<string, unknown>).name;
    if (typeof name === 'string') return name.trim();
  }
  return '';
}

export function parseApifyFacebookPostsJson(
  payload: unknown,
  fallbackNow = Date.now(),
): HptCompanyItem[] {
  if (!Array.isArray(payload)) return [];
  const seenUrls = new Set<string>();
  const out: HptCompanyItem[] = [];

  for (const rawEntry of payload.slice(0, 25)) {
    if (!rawEntry || typeof rawEntry !== 'object') continue;
    const entry = rawEntry as Record<string, unknown>;

    if (
      isApifyOfficialHptActor(entry.author) ||
      isApifyOfficialHptActor(entry.user) ||
      isApifyOfficialHptActor(entry.pageName) ||
      isApifyOfficialHptActor({
        author_name: entry.author_name,
        author_url: entry.author_url,
        pageName: entry.pageName,
        page_url: entry.page_url,
      }) ||
      isApifyHptReshare(entry)
    ) {
      continue;
    }

    const postId = String(entry.postId ?? entry.post_id ?? entry.id ?? '').trim();
    const link = String(entry.url ?? entry.postUrl ?? '').trim();
    if (!isValidSearxngResultUrl(link) || seenUrls.has(link)) continue;

    const rawText = decodeHtmlEntities(
      String(entry.postText ?? entry.text ?? entry.message ?? '')
        .replace(/\s+/g, ' ')
        .trim(),
    );
    if (rawText.length < 12 || !APIFY_HPT_CORPORATE_ANCHOR_RE.test(rawText)) continue;

    const authorName = extractApifyAuthorName(entry.author ?? entry.user ?? entry.pageName ?? entry.author_name);
    const source = authorName ? `Facebook · ${authorName}` : 'Facebook (Apify)';
    const title = clampSocialPostTitle(rawText, 160);

    if (isHptSelfSocialPost(link, title, rawText, source)) continue;
    if (!isAuthenticHptMention(title, rawText, link, [], source)) continue;

    seenUrls.add(link);
    const { publishedAt, dateLabel } = normalizeApifyTimestamp(
      entry.timestamp ?? entry.published_at ?? entry.time ?? entry.createdAt,
      fallbackNow,
    );
    const classified = classifyHptExternalItem(title, source, link, 'press_social', rawText);

    out.push({
      id: `hpt-apify-fb:${postId || link}`,
      title,
      category: classified.category,
      badge: classified.badge,
      source,
      publishedAt,
      ...(dateLabel ? { dateLabel } : {}),
      url: link,
      sentiment: classified.sentiment,
    });
  }

  return out;
}

export function parseApifyLinkedinPostsJson(
  payload: unknown,
  fallbackNow = Date.now(),
): HptCompanyItem[] {
  if (!Array.isArray(payload)) return [];
  const seenUrls = new Set<string>();
  const out: HptCompanyItem[] = [];

  for (const rawEntry of payload.slice(0, 25)) {
    if (!rawEntry || typeof rawEntry !== 'object') continue;
    const entry = rawEntry as Record<string, unknown>;

    if (
      isApifyOfficialHptActor(entry.author) ||
      isApifyOfficialHptActor(entry.user) ||
      isApifyOfficialHptActor(entry.pageName) ||
      isApifyOfficialHptActor({
        author_name: entry.author_name,
        author_url: entry.author_url,
        pageName: entry.pageName,
        page_url: entry.page_url,
      }) ||
      isApifyHptReshare(entry)
    ) {
      continue;
    }

    const postId = String(entry.id ?? entry.urn ?? '').trim();
    const link = String(entry.linkedinUrl ?? entry.url ?? entry.postUrl ?? '').trim();
    if (!isValidSearxngResultUrl(link) || seenUrls.has(link)) continue;

    const rawText = decodeHtmlEntities(
      String(entry.content ?? entry.text ?? entry.postText ?? '')
        .replace(/\s+/g, ' ')
        .trim(),
    );
    if (rawText.length < 12 || !APIFY_HPT_CORPORATE_ANCHOR_RE.test(rawText)) continue;

    const authorName = extractApifyAuthorName(entry.author);
    const source = authorName ? `LinkedIn · ${authorName}` : 'LinkedIn (Apify)';
    const title = clampSocialPostTitle(rawText, 160);

    if (isHptSelfSocialPost(link, title, rawText, source)) continue;
    if (!isAuthenticHptMention(title, rawText, link, [], source)) continue;

    seenUrls.add(link);
    const { publishedAt, dateLabel } = normalizeApifyTimestamp(
      entry.postedAt ?? entry.timestamp ?? entry.publishedAt,
      fallbackNow,
    );
    const classified = classifyHptExternalItem(title, source, link, 'press_social', rawText);

    out.push({
      id: `hpt-apify-li:${postId || link}`,
      title,
      category: classified.category,
      badge: classified.badge,
      source,
      publishedAt,
      ...(dateLabel ? { dateLabel } : {}),
      url: link,
      sentiment: classified.sentiment,
    });
  }

  return out;
}

export function parseNcaHptMentionsJson(
  payloads: readonly unknown[],
  fallbackNow = Date.now(),
  customKeywords: readonly string[] = [],
): HptCompanyItem[] {
  const out: HptCompanyItem[] = [];
  const seenUrls = new Set<string>();

  for (const payload of payloads) {
    if (!Array.isArray(payload)) continue;
    for (const raw of payload as NcaVietnamArticleEntry[]) {
      const title = decodeHtmlEntities(String(raw?.title ?? '').trim())
        .replace(/\s+/g, ' ')
        .trim();
      const intro = decodeHtmlEntities(String(raw?.intro ?? '').replace(/<[^>]*>/g, ' '))
        .replace(/\s+/g, ' ')
        .trim();
      const url = buildNcaVietnamArticleUrl(raw ?? {});
      if (!title || !url || seenUrls.has(url)) continue;

      if (!isAuthenticHptMention(title, intro, url, customKeywords, NCA_VIETNAM_SOURCE_NAME)) {
        continue;
      }
      seenUrls.add(url);

      const rawTs = Number(raw?.published_time ?? raw?.create_time);
      const publishedAt =
        Number.isFinite(rawTs) && rawTs > 0 ? Math.min(rawTs, fallbackNow) : fallbackNow;
      const classified = classifyHptExternalItem(
        title,
        NCA_VIETNAM_SOURCE_NAME,
        url,
        'it_press_partner',
        intro,
      );

      out.push({
        id: `hpt-nca:${raw?.slug ?? url}`,
        title,
        category: classified.category,
        badge: classified.badge,
        source: NCA_VIETNAM_SOURCE_NAME,
        publishedAt,
        url,
        sentiment: classified.sentiment,
      });
    }
  }

  return out;
}

