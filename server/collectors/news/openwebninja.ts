import type { NewsCategory, NewsItem } from '@shared/types';
import { NAMED_APP_UA, fetchJsonWithTimeout, sanitizeHttpUrl } from '../../lib/http';
import { isLikelyVietnamese } from '../../lib/translator';
import { decodeHtmlEntities } from './dedup';
import { matchGeoLocation } from './feeds';
import { createQuotaSource } from './quota-source';

interface OpenWebNinjaResponse {
  status?: string;
  data?: Array<{
    article_id?: string;
    title?: string;
    link?: string;
    published_datetime_utc?: string;
    source_name?: string;
  }>;
}

export function normalizeOpenWebNinja(data: OpenWebNinjaResponse, category: NewsCategory): NewsItem[] {
  const out: NewsItem[] = [];
  for (const a of data.data ?? []) {
    const title = decodeHtmlEntities((a.title ?? '').trim());
    const url = sanitizeHttpUrl(a.link ?? '');
    if (!title || !url) continue;
    const ts = Date.parse(a.published_datetime_utc ?? '');
    const loc = matchGeoLocation(title);
    out.push({
      id: `owninja:${a.article_id?.slice(-40) ?? url}`,
      title,
      ...(category === 'vietnam' || isLikelyVietnamese(title) ? { titleVi: title } : {}),
      source: `${a.source_name || new URL(url).hostname.replace(/^www\./, '')} (Google News)`,
      category,
      streamSource: 'rss',
      publishedAt: Number.isFinite(ts) ? ts : Date.now(),
      url,
      ...(loc ? { matchedLat: loc.lat, matchedLon: loc.lon, matchedLocation: loc.name } : {}),
    });
  }
  return out;
}

const parse = (d: OpenWebNinjaResponse, c: NewsCategory) =>
  d.status === 'OK' && Array.isArray(d.data) ? normalizeOpenWebNinja(d, c) : null;
const q = (path: string, category: NewsCategory) => ({
  category,
  parse,
  url: `https://api.openwebninja.com/realtime-news-data/${path}&limit=30`,
});

// Free plan: 100 requests/MONTH (hard limit). 2 calls/day = ~60/month, cap 70; the rest is spare for restarts
// and the other environment sharing the key. Each of the 3 queries refreshes about every 36 h.
const source = createQuotaSource<OpenWebNinjaResponse>({
  name: 'openwebninja',
  envKey: 'OPENWEBNINJA_API_KEY',
  headers: (key) => ({ 'x-api-key': key }),
  maxItems: 12,
  period: 'month',
  minIntervalMs: 12 * 3_600_000,
  cap: 70,
  queries: [
    q('top-headlines?country=VN&lang=vi', 'vietnam'),
    q('topic-headlines?topic=BUSINESS&country=VN&lang=vi', 'finance'),
    q('topic-headlines?topic=WORLD&country=US&lang=en', 'world'),
  ],
  fetchJson: (url, headers) =>
    fetchJsonWithTimeout<OpenWebNinjaResponse>(url, { timeoutMs: 8_000, retries: 0, userAgent: NAMED_APP_UA, headers }),
});

export const fetchOpenWebNinja = source.fetch;
export const resetOpenWebNinjaStateForTest = source.resetForTest;
