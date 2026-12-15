import type { NewsCategory, NewsItem } from '@shared/types';
import { NAMED_APP_UA, fetchJsonWithTimeout, sanitizeHttpUrl } from '../../lib/http';
import { isLikelyVietnamese } from '../../lib/translator';
import { decodeHtmlEntities } from './dedup';
import { matchGeoLocation } from './feeds';
import { createQuotaSource } from './quota-source';

interface WorldNewsResponse {
  news?: Array<{ id?: number | string; title?: string; url?: string; publish_date?: string }>;
}

export function normalizeWorldNews(data: WorldNewsResponse, category: NewsCategory): NewsItem[] {
  const out: NewsItem[] = [];
  for (const n of data.news ?? []) {
    const title = decodeHtmlEntities((n.title ?? '').trim());
    const url = sanitizeHttpUrl(n.url ?? '');
    if (!title || !url) continue;
    const ts = Date.parse(`${(n.publish_date ?? '').replace(' ', 'T')}Z`); // "YYYY-MM-DD HH:mm:ss" UTC
    const loc = matchGeoLocation(title);
    out.push({
      id: `worldnews:${n.id ?? url}`,
      title,
      ...(category === 'vietnam' || isLikelyVietnamese(title) ? { titleVi: title } : {}),
      source: `${new URL(url).hostname.replace(/^www\./, '')} (worldnewsapi)`,
      category,
      streamSource: 'rss',
      publishedAt: Number.isFinite(ts) ? ts : Date.now(),
      url,
      ...(loc ? { matchedLat: loc.lat, matchedLon: loc.lon, matchedLocation: loc.name } : {}),
    });
  }
  return out;
}

const parse = (d: WorldNewsResponse, c: NewsCategory) => (Array.isArray(d.news) ? normalizeWorldNews(d, c) : null);
const q = (params: string, category: NewsCategory) => ({
  category,
  parse,
  url: `https://api.worldnewsapi.com/search-news?${params}&number=10&sort=publish-time&sort-direction=DESC`,
});

// Free plan: 50 points/day; one call with 10 results costs 1.1 points. 24 calls/day = ~26 points, cap 32 calls = ~35 points.
const source = createQuotaSource<WorldNewsResponse>({
  name: 'worldnews',
  envKey: 'WORLDNEWS_API_KEY',
  headers: (key) => ({ 'x-api-key': key }),
  maxItems: 8,
  minIntervalMs: 60 * 60_000,
  cap: 32,
  queries: [
    q('source-countries=vn&language=vi', 'vietnam'),
    q('source-countries=vn&language=vi&text=ch%E1%BB%A9ng%20kho%C3%A1n%20OR%20ng%C3%A2n%20h%C3%A0ng%20OR%20l%C3%A3i%20su%E1%BA%A5t', 'finance'),
    q('language=en&text=military%20OR%20defence%20OR%20navy%20OR%20missile', 'world'),
  ],
  fetchJson: (url, headers) =>
    fetchJsonWithTimeout<WorldNewsResponse>(url, { timeoutMs: 8_000, retries: 0, userAgent: NAMED_APP_UA, headers }),
});

export const fetchWorldNews = source.fetch;
export const resetWorldNewsStateForTest = source.resetForTest;
