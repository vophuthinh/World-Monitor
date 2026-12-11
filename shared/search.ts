const FOLD_CACHE_MAX = 4_000;
const foldCache = new Map<string, string>();

/** Lower case without Vietnamese tone marks, so "hoang sa" finds "Hoàng Sa". */
export function foldSearchText(text: string): string {
  if (!text) return '';
  if (text.length <= 512) {
    const cached = foldCache.get(text);
    if (cached !== undefined) return cached;
    const folded = text.normalize('NFD').replace(/\p{M}/gu, '').toLowerCase().replace(/[đð]/g, 'd');
    if (foldCache.size >= FOLD_CACHE_MAX) {
      const oldest = foldCache.keys().next().value;
      if (oldest !== undefined) foldCache.delete(oldest);
    }
    foldCache.set(text, folded);
    return folded;
  }
  return text.normalize('NFD').replace(/\p{M}/gu, '').toLowerCase().replace(/[đð]/g, 'd');
}

/** Matches only at the start of a word, so "HPT" does not hit "THPT", and tolerates variable whitespace. */
export function createSearchMatcher(query: string, opts: { wholeWord?: boolean } = {}): (haystack: string) => boolean {
  const normalized = foldSearchText(query).trim().replace(/\s+/g, ' ');
  if (!normalized) return () => false;
  const firstToken = normalized.split(' ')[0];
  const escaped = normalized
    .replace(/[.*+?^${}()|[\]\\]/g, '\\$&')
    .replace(/ /g, '\\s+')
    .replace(
      /\b(nghi\\s\+quyet|nghi\\s\+dinh|thong\\s\+tu|chi\\s\+thi|quyet\\s\+dinh)\\s\+(?=\d)/g,
      '$1\\s+(?:so\\s+)?',
    );
  // wholeWord also closes the end, so "CLI" no longer hits "client".
  const pattern = new RegExp(`(?<![\\p{L}\\p{N}])${escaped}${opts.wholeWord ? '(?![\\p{L}\\p{N}])' : ''}`, 'u');
  return (haystack) => {
    if (!haystack) return false;
    const folded = foldSearchText(haystack);
    if (!folded.includes(firstToken)) return false;
    return pattern.test(folded);
  };
}
