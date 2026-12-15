import type { NewsCategory, NewsItem } from '@shared/types';
import { NAMED_APP_UA, fetchJsonWithTimeout, sanitizeHttpUrl } from '../../lib/http';
import { decodeHtmlEntities } from './dedup';
import { matchGeoLocation } from './feeds';
import { createQuotaSource } from './quota-source';

interface GuardianResponse {
  response?: {
    status?: string;
    results?: Array<{ id?: string; webTitle?: string; webUrl?: string; webPublicationDate?: string }>;
  };
}

export function normalizeGuardian(data: GuardianResponse, category: NewsCategory): NewsItem[] {
  const out: NewsItem[] = [];
  for (const r of data.response?.results ?? []) {
    const title = decodeHtmlEntities((r.webTitle ?? '').trim());
    const url = sanitizeHttpUrl(r.webUrl ?? '');
    if (!title || !url) continue;
    const ts = Date.parse(r.webPublicationDate ?? '');
    const loc = matchGeoLocation(title);
    out.push({
      id: `guardian:${r.id ?? url}`,
      title,
      source: 'The Guardian (API)',
      category,
      streamSource: 'rss',
      publishedAt: Number.isFinite(ts) ? ts : Date.now(),
      url,
      ...(loc ? { matchedLat: loc.lat, matchedLon: loc.lon, matchedLocation: loc.name } : {}),
    });
  }
  return out;
}

const parse = (d: GuardianResponse, c: NewsCategory) =>
  d.response?.status === 'ok' ? normalizeGuardian(d, c) : null;
const q = (params: string, category: NewsCategory) => ({
  category,
  parse,
  url: `https://content.guardianapis.com/search?${params}&order-by=newest&page-size=20`,
});

// Developer key: 500 calls/day. 144/day planned, cap 250.
const source = createQuotaSource<GuardianResponse>({
  name: 'guardian',
  envKey: 'GUARDIAN_API_KEY',
  headers: (key) => ({ 'api-key': key }),
  maxItems: 14,
  minIntervalMs: 10 * 60_000,
  cap: 250,
  queries: [q('section=world', 'world'), q('q=vietnam', 'world'), q('section=business', 'finance'), q('section=world&q=military%20OR%20defence%20OR%20navy%20OR%20missile', 'world')],
  fetchJson: (url, headers) =>
    fetchJsonWithTimeout<GuardianResponse>(url, { timeoutMs: 8_000, retries: 0, userAgent: NAMED_APP_UA, headers }),
});

export const fetchGuardian = source.fetch;
export const resetGuardianStateForTest = source.resetForTest;
