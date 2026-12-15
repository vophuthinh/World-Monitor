import type { NewsCategory, NewsItem } from '@shared/types';
import { NAMED_APP_UA, fetchJsonWithTimeout, sanitizeHttpUrl } from '../../lib/http';
import { isLikelyVietnamese } from '../../lib/translator';
import { decodeHtmlEntities } from './dedup';
import { matchGeoLocation } from './feeds';
import { createQuotaSource } from './quota-source';

interface GnewsResponse {
  articles?: Array<{
    id?: string;
    title?: string;
    url?: string;
    publishedAt?: string;
    source?: { name?: string };
  }>;
}

export function normalizeGnews(data: GnewsResponse, category: NewsCategory): NewsItem[] {
  const out: NewsItem[] = [];
  for (const a of data.articles ?? []) {
    const title = decodeHtmlEntities((a.title ?? '').trim());
    const url = sanitizeHttpUrl(a.url ?? '');
    if (!title || !url) continue;
    const ts = Date.parse(a.publishedAt ?? '');
    const loc = matchGeoLocation(title);
    out.push({
      id: `gnews:${a.id ?? url}`,
      title,
      ...(category === 'vietnam' || isLikelyVietnamese(title) ? { titleVi: title } : {}),
      source: `${a.source?.name || 'gnews'} (gnews.io)`,
      category,
      streamSource: 'rss',
      publishedAt: Number.isFinite(ts) ? ts : Date.now(),
      url,
      ...(loc ? { matchedLat: loc.lat, matchedLon: loc.lon, matchedLocation: loc.name } : {}),
    });
  }
  return out;
}

const parse = (d: GnewsResponse, c: NewsCategory) => (Array.isArray(d.articles) ? normalizeGnews(d, c) : null);
const q = (params: string, category: NewsCategory) => ({
  category,
  parse,
  url: `https://gnews.io/api/v4/top-headlines?${params}&max=10`,
});

// Free plan: 100 requests/day. 48/day planned, cap 70.
const source = createQuotaSource<GnewsResponse>({
  name: 'gnews',
  envKey: 'GNEWS_API_KEY',
  headers: (key) => ({ 'X-Api-Key': key }),
  maxItems: 8,
  minIntervalMs: 30 * 60_000,
  cap: 70,
  queries: [
    q('category=general&lang=vi&country=vn', 'vietnam'),
    q('category=world&lang=en', 'world'),
    q('category=business&lang=en', 'finance'),
    q('category=business&lang=vi&country=vn', 'finance'),
  ],
  fetchJson: (url, headers) =>
    fetchJsonWithTimeout<GnewsResponse>(url, { timeoutMs: 8_000, retries: 0, userAgent: NAMED_APP_UA, headers }),
});

export const fetchGnews = source.fetch;
export const resetGnewsStateForTest = source.resetForTest;
