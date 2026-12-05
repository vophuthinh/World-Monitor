import type { NewsItem } from '@shared/types';

const NAMED_HTML_ENTITIES: Record<string, string> = {
  quot: '"',
  apos: "'",
  amp: '&',
  lt: '<',
  gt: '>',
  nbsp: ' ',
  ndash: '–',
  mdash: '—',
  lsquo: '‘',
  rsquo: '’',
  ldquo: '“',
  rdquo: '”',
  hellip: '…',
  agrave: 'à',
  aacute: 'á',
  acirc: 'â',
  atilde: 'ã',
  egrave: 'è',
  eacute: 'é',
  ecirc: 'ê',
  igrave: 'ì',
  iacute: 'í',
  itilde: 'ĩ',
  ograve: 'ò',
  oacute: 'ó',
  ocirc: 'ô',
  otilde: 'õ',
  ugrave: 'ù',
  uacute: 'ú',
  utilde: 'ũ',
  yacute: 'ý',
  Agrave: 'À',
  Aacute: 'Á',
  Acirc: 'Â',
  Atilde: 'Ã',
  Egrave: 'È',
  Eacute: 'É',
  Ecirc: 'Ê',
  Igrave: 'Ì',
  Iacute: 'Í',
  Ograve: 'Ò',
  Oacute: 'Ó',
  Ocirc: 'Ô',
  Otilde: 'Õ',
  Ugrave: 'Ù',
  Uacute: 'Ú',
  Yacute: 'Ý',
};

export function decodeHtmlEntities(input: string): string {
  return input
    .replace(/<!\[CDATA\[([\s\S]*?)\]\]>/g, '$1')
    .replace(/<[^>]+>/g, '')
    // Some feeds encode twice ("&amp;apos;"): unwrap that layer first.
    .replace(/&amp;(?=(?:#\d+|#x[0-9a-fA-F]+|[a-zA-Z]+);)/g, '&')
    .replace(/&#x([0-9a-fA-F]+);/g, (_, hex: string) => {
      const code = parseInt(hex, 16);
      return Number.isFinite(code) && code > 0 ? String.fromCodePoint(code) : '';
    })
    .replace(/&#(\d+);/g, (_, dec: string) => {
      const code = parseInt(dec, 10);
      return Number.isFinite(code) && code > 0 ? String.fromCodePoint(code) : '';
    })
    .replace(/&([a-zA-Z]+);/g, (full, name: string) => NAMED_HTML_ENTITIES[name] ?? full)
    .replace(/\s+/g, ' ')
    .trim();
}

export function canonicalizeNewsUrl(rawUrl: string): string {
  const trimmed = rawUrl.trim();
  if (!trimmed) return '';
  try {
    const parsed = new URL(trimmed);
    const host = parsed.hostname.toLowerCase().replace(/^(?:www|m|amp)\./, '');
    const path = parsed.pathname.replace(/\/+$/, '') || '/';
    // Preserve item IDs for Hacker News / forum links where pathname alone is generic
    const itemParam = parsed.searchParams.get('id') ?? parsed.searchParams.get('docid');
    return itemParam ? `${host}${path}?id=${itemParam}` : `${host}${path}`;
  } catch {
    return trimmed.split('?')[0].toLowerCase();
  }
}

export function normalizeNewsHeadlineKey(rawTitle: string): string {
  return rawTitle
    .normalize('NFC')
    .toLowerCase()
    .replace(/\s+[-|–—]\s+[^-|–—]{2,42}$/u, '')
    .replace(/[^\p{L}\p{N}\s]/gu, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

const NEWS_DEDUP_STOPWORDS = new Set([
  'the', 'and', 'for', 'with', 'from', 'that', 'this', 'into', 'over', 'after', 'amid', 'says', 'new',
  'của', 'và', 'các', 'những', 'trong', 'trên', 'với', 'cho', 'khi', 'được', 'theo', 'về', 'tại', 'từ', 'mới', 'năm', 'ngày',
]);

export function truncateLargeRssOrAtomXml(xml: string, maxItems = 12): string {
  if (xml.length <= 120_000) return xml;
  const isAtom = !xml.includes('</item>') && xml.includes('</entry>');
  const closeTag = isAtom ? '</entry>' : '</item>';
  let idx = 0;
  let count = 0;
  while (count < maxItems) {
    const pos = xml.indexOf(closeTag, idx);
    if (pos === -1) break;
    idx = pos + closeTag.length;
    count += 1;
  }
  if (count > 0 && idx < xml.length) {
    return isAtom ? `${xml.slice(0, idx)}</feed>` : `${xml.slice(0, idx)}</channel></rss>`;
  }
  return xml;
}

function tokenizeHeadlineForDedup(key: string): { words: Set<string>; numbers: Set<string> } {
  const words = new Set<string>();
  const numbers = new Set<string>();
  for (const tok of key.split(' ')) {
    if (!tok) continue;
    if (/^\d+$/.test(tok)) {
      // Ignore current calendar years alone when checking conflicting numbers, keep specific numbers
      if (tok.length <= 3 || Number(tok) < 2024 || Number(tok) > 2030) {
        numbers.add(tok);
      }
      words.add(tok);
      continue;
    }
    if (tok.length >= 2 && !NEWS_DEDUP_STOPWORDS.has(tok)) {
      words.add(tok);
    }
  }
  return { words, numbers };
}

/**
 * Detects whether two headlines refer to the same underlying news event (exact match,
 * Google News `...` prefix truncation, or >=80% content-token containment within 36h)
 * while refusing to merge headlines that cite different specific numbers (e.g. NQ 57 vs NQ 68).
 */
export function areSameNewsStory(
  titleA: string,
  publishedAtA: number,
  titleB: string,
  publishedAtB: number,
): boolean {
  const keyA = normalizeNewsHeadlineKey(titleA);
  const keyB = normalizeNewsHeadlineKey(titleB);
  if (!keyA || !keyB) return false;
  if (keyA === keyB && keyA.length >= 20) return true;

  const withinWindow = Math.abs(publishedAtA - publishedAtB) <= 36 * 3_600_000;
  if (!withinWindow) return false;

  const shorter = keyA.length <= keyB.length ? keyA : keyB;
  const longer = keyA.length <= keyB.length ? keyB : keyA;
  if (shorter.length >= 28 && longer.startsWith(shorter)) {
    return true;
  }

  const tokA = tokenizeHeadlineForDedup(keyA);
  const tokB = tokenizeHeadlineForDedup(keyB);
  if (tokA.words.size < 6 || tokB.words.size < 6) return false;

  // Never merge two stories that cite distinct specific numbers (e.g. Decree 415 vs Decree 416)
  if (tokA.numbers.size > 0 && tokB.numbers.size > 0) {
    let sharedNum = false;
    for (const n of tokA.numbers) {
      if (tokB.numbers.has(n)) {
        sharedNum = true;
        break;
      }
    }
    if (!sharedNum) return false;
  }

  let overlap = 0;
  for (const w of tokA.words) {
    if (tokB.words.has(w)) overlap += 1;
  }
  const minSize = Math.min(tokA.words.size, tokB.words.size);
  const unionSize = tokA.words.size + tokB.words.size - overlap;
  return overlap >= 5 && overlap / minSize >= 0.8 && overlap / unionSize >= 0.62;
}

function isGoogleWrappedNewsUrl(url: string): boolean {
  return url.includes('news.google.com/rss/') || url.includes('news.google.com/articles/');
}

export function extractOutletRootName(source: string): string {
  const s = source.trim();
  const prefixes = [
    'VnExpress',
    'Tuổi Trẻ',
    'Thanh Niên',
    'Dân Trí',
    'VietnamPlus',
    'VTV',
    'VietNamNet',
    'Người Lao Động',
    'CafeF',
    'Vietstock',
    'BBC',
    'CNBC',
    'MarketWatch',
    'Hacker News',
    'GDELT',
    'Reddit',
    'Wikimedia SSE',
  ];
  for (const p of prefixes) {
    if (s === p || s.startsWith(`${p} `) || s.startsWith(`${p} ·`)) return p;
  }
  return s;
}

export function mergeCorroboratedNewsItem(existing: NewsItem, incoming: NewsItem): NewsItem {
  const incomingBetterUrl =
    isGoogleWrappedNewsUrl(existing.url) && !isGoogleWrappedNewsUrl(incoming.url);
  const primary = incomingBetterUrl ? incoming : existing;
  const secondary = incomingBetterUrl ? existing : incoming;

  const primaryRoot = extractOutletRootName(primary.source);
  const distinctRoots = new Set<string>([primaryRoot]);
  const corroborated: string[] = [];

  for (const src of [
    ...(existing.corroboratedSources ?? []),
    ...(incoming.corroboratedSources ?? []),
    secondary.source,
  ]) {
    const root = extractOutletRootName(src);
    if (!root || distinctRoots.has(root)) continue;
    distinctRoots.add(root);
    if (corroborated.length < 5) corroborated.push(root);
  }

  const totalCount = distinctRoots.size;
  return {
    ...primary,
    titleVi: primary.titleVi ?? secondary.titleVi,
    matchedLat: primary.matchedLat ?? secondary.matchedLat,
    matchedLon: primary.matchedLon ?? secondary.matchedLon,
    matchedLocation: primary.matchedLocation ?? secondary.matchedLocation,
    ...(totalCount >= 2
      ? {
          corroborationCount: totalCount,
          corroboratedSources: corroborated,
        }
      : {}),
  };
}

export function deduplicateNewsItems(items: readonly NewsItem[]): NewsItem[] {
  const byUrl = new Map<string, number>();
  const byTitle = new Map<string, number>();
  const out: NewsItem[] = [];

  for (const item of items) {
    const urlKey = canonicalizeNewsUrl(item.url);
    const titleKey = normalizeNewsHeadlineKey(item.title);
    let existingIdx =
      (urlKey ? byUrl.get(urlKey) : undefined) ??
      (titleKey.length >= 20 ? byTitle.get(titleKey) : undefined);

    if (existingIdx === undefined && titleKey.length >= 24) {
      const fuzzyIdx = out.findIndex((existing) =>
        areSameNewsStory(existing.title, existing.publishedAt, item.title, item.publishedAt),
      );
      if (fuzzyIdx !== -1) existingIdx = fuzzyIdx;
    }

    if (existingIdx === undefined) {
      const idx = out.length;
      out.push(item);
      if (urlKey) byUrl.set(urlKey, idx);
      if (titleKey.length >= 20) byTitle.set(titleKey, idx);
      continue;
    }

    const merged = mergeCorroboratedNewsItem(out[existingIdx], item);
    out[existingIdx] = merged;
    const mergedUrlKey = canonicalizeNewsUrl(merged.url);
    if (mergedUrlKey) byUrl.set(mergedUrlKey, existingIdx);
  }

  return out;
}
