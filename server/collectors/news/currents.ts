import type { NewsCategory, NewsItem } from '@shared/types';
import { NAMED_APP_UA, fetchJsonWithTimeout, sanitizeHttpUrl } from '../../lib/http';
import { isLikelyVietnamese } from '../../lib/translator';
import { decodeHtmlEntities } from './dedup';
import { matchGeoLocation } from './feeds';
import { createQuotaSource } from './quota-source';

interface CurrentsResponse {
  status?: string;
  news?: Array<{ id?: string; title?: string; url?: string; published?: string }>;
}

export function normalizeCurrents(data: CurrentsResponse, category: NewsCategory): NewsItem[] {
  const out: NewsItem[] = [];
  for (const n of data.news ?? []) {
    const title = decodeHtmlEntities((n.title ?? '').trim());
    const url = sanitizeHttpUrl(n.url ?? '');
    if (!title || !url) continue;
    // "2026-12-15 09:11:43 +0000"
    const ts = Date.parse((n.published ?? '').replace(' ', 'T').replace(' +0000', 'Z'));
    const loc = matchGeoLocation(title);
    out.push({
      id: `currents:${n.id ?? url}`,
      title,
      ...(category === 'vietnam' || isLikelyVietnamese(title) ? { titleVi: title } : {}),
      source: `${new URL(url).hostname.replace(/^www\./, '')} (currents)`,
      category,
      streamSource: 'rss',
      publishedAt: Number.isFinite(ts) ? ts : Date.now(),
      url,
      ...(loc ? { matchedLat: loc.lat, matchedLon: loc.lon, matchedLocation: loc.name } : {}),
    });
  }
  return out;
}

const parse = (d: CurrentsResponse, c: NewsCategory) => (d.status === 'ok' ? normalizeCurrents(d, c) : null);
const q = (params: string, category: NewsCategory) => ({
  category,
  parse,
  url: `https://api.currentsapi.services/v1/latest-news?${params}`,
});

// Free plan: 250 requests/day. 96/day planned, cap 150.
const source = createQuotaSource<CurrentsResponse>({
  name: 'currents',
  envKey: 'CURRENTS_API_KEY',
  headers: (key) => ({ Authorization: key }),
  maxItems: 12,
  minIntervalMs: 15 * 60_000,
  cap: 150,
  queries: [
    q('language=vi', 'vietnam'),
    q('language=en&category=world', 'world'),
    q('language=en&category=business', 'finance'),
    q('language=vi&category=politics', 'vietnam'),
  ],
  fetchJson: (url, headers) =>
    fetchJsonWithTimeout<CurrentsResponse>(url, { timeoutMs: 8_000, retries: 0, userAgent: NAMED_APP_UA, headers }),
});

export const fetchCurrents = source.fetch;
export const resetCurrentsStateForTest = source.resetForTest;
