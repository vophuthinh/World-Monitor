import type { NewsCategory, NewsItem } from '@shared/types';
import { NAMED_APP_UA, fetchJsonWithTimeout, sanitizeHttpUrl } from '../../lib/http';
import { decodeHtmlEntities } from './dedup';
import { matchGeoLocation } from './feeds';
import { createQuotaSource } from './quota-source';

interface NewsapiResponse {
  status?: string;
  articles?: Array<{ title?: string; url?: string; publishedAt?: string; source?: { name?: string } }>;
}

export function normalizeNewsapi(data: NewsapiResponse, category: NewsCategory): NewsItem[] {
  const out: NewsItem[] = [];
  for (const a of data.articles ?? []) {
    const title = decodeHtmlEntities((a.title ?? '').trim());
    const url = sanitizeHttpUrl(a.url ?? '');
    if (!title || title === '[Removed]' || !url) continue;
    const ts = Date.parse(a.publishedAt ?? '');
    const loc = matchGeoLocation(title);
    out.push({
      id: `newsapi:${url}`,
      title,
      source: `${a.source?.name || 'newsapi'} (newsapi.org)`,
      category,
      streamSource: 'rss',
      publishedAt: Number.isFinite(ts) ? ts : Date.now(),
      url,
      ...(loc ? { matchedLat: loc.lat, matchedLon: loc.lon, matchedLocation: loc.name } : {}),
    });
  }
  return out;
}

const parse = (d: NewsapiResponse, c: NewsCategory) => (d.status === 'ok' ? normalizeNewsapi(d, c) : null);
const q = (path: string, category: NewsCategory) => ({
  category,
  parse,
  url: `https://newsapi.org/v2/${path}&pageSize=20`,
});

// Developer plan: 100 requests/day, non-production use only per the provider's terms. 36/day planned, cap 50.
// No Vietnam coverage in top-headlines, so nothing lands in the Việt Nam tab.
const source = createQuotaSource<NewsapiResponse>({
  name: 'newsapi',
  envKey: 'NEWSAPI_API_KEY',
  headers: (key) => ({ 'X-Api-Key': key }),
  maxItems: 8,
  minIntervalMs: 40 * 60_000,
  cap: 50,
  queries: [
    q('top-headlines?sources=reuters,al-jazeera-english,bbc-news,associated-press', 'world'),
    q('top-headlines?category=business&country=us', 'finance'),
    q('everything?q=military%20OR%20defence%20OR%20navy%20OR%20missile&language=en&sortBy=publishedAt', 'world'),
  ],
  fetchJson: (url, headers) =>
    fetchJsonWithTimeout<NewsapiResponse>(url, { timeoutMs: 8_000, retries: 0, userAgent: NAMED_APP_UA, headers }),
});

export const fetchNewsapi = source.fetch;
export const resetNewsapiStateForTest = source.resetForTest;
