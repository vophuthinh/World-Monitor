import type { NewsCategory, NewsItem } from '@shared/types';
import { NAMED_APP_UA, fetchJsonWithTimeout, sanitizeHttpUrl } from '../../lib/http';
import { isLikelyVietnamese } from '../../lib/translator';
import { decodeHtmlEntities } from './dedup';
import { matchGeoLocation } from './feeds';
import { createQuotaSource } from './quota-source';

const HOST = 'google-news13.p.rapidapi.com';

interface RapidGnewsResponse {
  status?: string;
  items?: Array<{ newsUrl?: string; publisher?: string; title?: string; timestamp?: string }>;
}

export function normalizeRapidGnews(data: RapidGnewsResponse, category: NewsCategory): NewsItem[] {
  const out: NewsItem[] = [];
  for (const a of data.items ?? []) {
    const title = decodeHtmlEntities((a.title ?? '').trim());
    const url = sanitizeHttpUrl(a.newsUrl ?? '');
    if (!title || !url) continue;
    const ts = Number(a.timestamp); // epoch ms as a string
    const loc = matchGeoLocation(title);
    out.push({
      id: `rapid-gnews:${url}`,
      title,
      ...(category === 'vietnam' || isLikelyVietnamese(title) ? { titleVi: title } : {}),
      source: `${a.publisher || new URL(url).hostname.replace(/^www\./, '')} (Google News)`,
      category,
      streamSource: 'rss',
      publishedAt: Number.isFinite(ts) && ts > 0 ? ts : Date.now(),
      url,
      ...(loc ? { matchedLat: loc.lat, matchedLon: loc.lon, matchedLocation: loc.name } : {}),
    });
  }
  return out;
}

const parse = (d: RapidGnewsResponse, c: NewsCategory) =>
  d.status === 'success' && Array.isArray(d.items) ? normalizeRapidGnews(d, c) : null;
const q = (path: string, category: NewsCategory) => ({ category, parse, url: `https://${HOST}/${path}` });

// RapidAPI Basic plan: 25 requests per ~30-day window (not calendar-aligned). 12 calls per calendar month
// (1 per 62 h) stays under 25 even when two months fall inside one window. Each call returns ~70 headlines.
const source = createQuotaSource<RapidGnewsResponse>({
  name: 'rapid-gnews',
  envKey: 'RAPIDAPI_KEY',
  headers: (key) => ({ 'x-rapidapi-key': key, 'x-rapidapi-host': HOST }),
  maxItems: 12,
  period: 'month',
  minIntervalMs: 62 * 3_600_000,
  cap: 12,
  queries: [q('latest?lr=vi-VN', 'vietnam'), q('business?lr=vi-VN', 'finance'), q('world?lr=en-US', 'world')],
  fetchJson: (url, headers) =>
    fetchJsonWithTimeout<RapidGnewsResponse>(url, { timeoutMs: 10_000, retries: 0, userAgent: NAMED_APP_UA, headers }),
});

export const fetchRapidGnews = source.fetch;
export const resetRapidGnewsStateForTest = source.resetForTest;
