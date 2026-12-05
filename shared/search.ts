/** Lower case without Vietnamese tone marks, so "hoang sa" finds "Hoàng Sa". */
export const foldSearchText = (text: string): string =>
  text.normalize('NFD').replace(/\p{M}/gu, '').toLowerCase().replace(/đ/g, 'd');

/** Matches only at the start of a word, so "HPT" does not hit "THPT". */
export function createSearchMatcher(query: string): (haystack: string) => boolean {
  const needle = foldSearchText(query.trim()).replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  if (!needle) return () => false;
  const pattern = new RegExp(`(?<![\\p{L}\\p{N}])${needle}`, 'u');
  return (haystack) => pattern.test(foldSearchText(haystack));
}
