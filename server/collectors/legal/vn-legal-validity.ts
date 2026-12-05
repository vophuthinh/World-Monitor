/**
 * Validity status of a legal document from the Ministry of Justice national database
 * (vbpl.vn). Keyless public gateway; fixed host, the document code only goes in the JSON body.
 */
import type { LegalValidityMatch } from '@shared/types';
import { setBounded } from '../../lib/bounded-map';
import { fetchJsonWithTimeout } from '../../lib/http';
import { normalizeDocCodeHomoglyphs } from './vn-legal-graph';

const VBPL_SEARCH_URL = 'https://vbpl-bientap-gateway.moj.gov.vn/api/qtdc/public/doc/all';
const CACHE_TTL_MS = 6 * 3_600_000;
const cache = new Map<string, { at: number; matches: LegalValidityMatch[] }>();

interface VbplItem {
  id?: string;
  docNum?: string;
  title?: string;
  agencyName?: string;
  effFrom?: string | null;
  effTo?: string | null;
  effStatus?: { name?: string } | null;
}

const canonicalCode = (code: string) =>
  normalizeDocCodeHomoglyphs(code).replace(/\s+/g, '').toUpperCase();

const vnDate = (iso?: string | null) => {
  const m = /^(\d{4})-(\d{2})-(\d{2})/.exec(iso ?? '');
  return m ? `${m[3]}/${m[2]}/${m[1]}` : undefined;
};

/** Keyword search also returns documents that merely cite the code, so keep exact numbers only. */
export function pickVbplMatches(items: VbplItem[], code: string): LegalValidityMatch[] {
  const wanted = canonicalCode(code);
  return items
    .filter((i) => i.id && i.docNum && canonicalCode(i.docNum) === wanted)
    .slice(0, 5)
    .map((i) => ({
      title: i.title ?? i.docNum!,
      agency: i.agencyName,
      status: i.effStatus?.name,
      effectiveFrom: vnDate(i.effFrom),
      effectiveTo: vnDate(i.effTo),
      url: `https://vbpl.vn/van-ban/chi-tiet/${encodeURIComponent(i.id!)}`,
    }));
}

export async function lookupLegalValidity(code: string, now = Date.now()): Promise<LegalValidityMatch[]> {
  const key = canonicalCode(code);
  const hit = cache.get(key);
  if (hit && now - hit.at < CACHE_TTL_MS) return hit.matches;

  const res = await fetchJsonWithTimeout<{ data?: { items?: VbplItem[] } }>(VBPL_SEARCH_URL, {
    method: 'POST',
    body: JSON.stringify({ keyword: key, pageNumber: 1, pageSize: 50 }),
    headers: { 'Content-Type': 'application/json' },
    timeoutMs: 10_000,
    retries: 0,
  });
  const items = res.data?.items;
  if (!Array.isArray(items)) throw new Error('vbpl.vn: unexpected response shape');

  const matches = pickVbplMatches(items, key);
  setBounded(cache, key, { at: now, matches }, 500);
  return matches;
}
