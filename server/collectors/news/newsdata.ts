import type { NewsCategory, NewsItem } from '@shared/types';
import { NAMED_APP_UA, fetchJsonWithTimeout, sanitizeHttpUrl } from '../../lib/http';
import { isLikelyVietnamese } from '../../lib/translator';
import { decodeHtmlEntities } from './dedup';
import { matchGeoLocation } from './feeds';
import { createQuotaSource } from './quota-source';

interface NewsdataResponse {
  status?: string;
  results?: Array<{
    article_id?: string;
    title?: string;
    link?: string;
    pubDate?: string;
    source_name?: string;
    source_id?: string;
  }>;
}

export function normalizeNewsdata(data: NewsdataResponse, category: NewsCategory): NewsItem[] {
  const out: NewsItem[] = [];
  for (const r of data.results ?? []) {
    const title = decodeHtmlEntities((r.title ?? '').trim());
    const url = sanitizeHttpUrl(r.link ?? '');
    if (!title || !url) continue;
    const ts = Date.parse(`${(r.pubDate ?? '').replace(' ', 'T')}Z`); // pubDate is "YYYY-MM-DD HH:mm:ss" UTC
    const loc = matchGeoLocation(title);
    out.push({
      id: `newsdata:${r.article_id ?? url}`,
      title,
      // The first query has no language filter, so an English headline can arrive tagged vietnam.
      ...(isLikelyVietnamese(title) ? { titleVi: title } : {}),
      source: `${r.source_name || r.source_id || 'newsdata'} (newsdata.io)`,
      category,
      streamSource: 'rss',
      publishedAt: Number.isFinite(ts) ? ts : Date.now(),
      url,
      ...(loc ? { matchedLat: loc.lat, matchedLon: loc.lon, matchedLocation: loc.name } : {}),
    });
  }
  return out;
}

const parse = (d: NewsdataResponse, c: NewsCategory) => (d.status === 'success' ? normalizeNewsdata(d, c) : null);
const q = (params: string, category: NewsCategory) => ({
  category,
  parse,
  url: `https://newsdata.io/api/1/latest?${params}&removeduplicate=1`,
});

// Free plan: 200 credits/day (1 request = 1 credit). 72/day planned, cap 100.
const source = createQuotaSource<NewsdataResponse>({
  name: 'newsdata',
  envKey: 'NEWSDATA_API_KEY',
  headers: (key) => ({ 'X-ACCESS-KEY': key }),
  maxItems: 8,
  minIntervalMs: 20 * 60_000,
  cap: 100,
  queries: [
    q('country=vn&category=top,politics', 'vietnam'),
    q('category=world,politics&language=en', 'world'),
    q('category=business&language=en', 'finance'),
    q('country=vn&category=business', 'finance'),
  ],
  fetchJson: (url, headers) =>
    fetchJsonWithTimeout<NewsdataResponse>(url, { timeoutMs: 8_000, retries: 0, userAgent: NAMED_APP_UA, headers }),
});

export const fetchNewsdata = source.fetch;
export const resetNewsdataStateForTest = source.resetForTest;
