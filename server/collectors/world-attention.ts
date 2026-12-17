import type { WorldAttentionItem, WorldAttentionSnapshot } from '@shared/types';
import { NAMED_APP_UA, fetchJsonWithTimeout, fetchTextWithTimeout, readResponseBytesWithLimit, sanitizeHttpUrl } from '../lib/http';
import { GDELT_LASTUPDATE_URL, unzipFirstFileFromZipBuffer } from './geopolitics-gdelt';

const APP_UA = 'TramTin/1.0 (news dashboard)';
const GDELT_GKG_ZIP_MAX_BYTES = 30 * 1024 * 1024;
/** The featured feed's "mostread" is Wikipedia's own cleaned list: no front page or search pages, and it carries a short description. */
const WIKI_FEATURED = (lang: 'en' | 'vi', d: Date) =>
  `https://api.wikimedia.org/feed/v1/wikipedia/${lang}/featured/${d.getUTCFullYear()}/${String(d.getUTCMonth() + 1).padStart(2, '0')}/${String(d.getUTCDate()).padStart(2, '0')}`;
const MASTODON_TAGS = 'https://mastodon.social/api/v1/trends/tags?limit=12';
const BLUESKY_TRENDS = 'https://public.api.bsky.app/xrpc/app.bsky.unspecced.getTrends?limit=10';

const fmt = (n: number) => n.toLocaleString('vi-VN');
const logScore = (value: number, max: number) => Math.log10(value + 1) / Math.log10(max + 1);

/** Wikipedia's daily top is often adult-content pages; a dashboard should not surface them. */
const WIKI_ADULT_RE = /sex|porn|tình dục|dâm|âm hộ|âm đạo|nude|erotic|xxx|xnxx|hentai|giao phối|sweetie fox|onlyfans/i;
/** Index pages, not topics. */
const WIKI_LIST_RE = /^(?:deaths in|list of|danh sách|trang chính|main page)/i;

interface WikiMostReadArticle {
  normalizedtitle?: string;
  title?: string;
  views?: number;
  description?: string;
  content_urls?: { desktop?: { page?: string } };
}

export function parseWikipediaMostRead(json: unknown, lang: 'en' | 'vi', limit = 8): WorldAttentionItem[] {
  const articles = (json as { mostread?: { articles?: WikiMostReadArticle[] } })?.mostread?.articles ?? [];
  const rows = articles
    .filter((a) => {
      const title = a.normalizedtitle ?? a.title;
      return (
        title &&
        typeof a.views === 'number' &&
        !WIKI_LIST_RE.test(title) &&
        !WIKI_ADULT_RE.test(`${title} ${a.description ?? ''}`)
      );
    })
    .slice(0, limit);
  const max = Math.max(1, ...rows.map((r) => r.views!));
  return rows.map((r) => {
    const title = (r.normalizedtitle ?? r.title)!;
    return {
      id: `wiki-${lang}:${title}`,
      term: title,
      source: lang === 'en' ? ('wikipedia-en' as const) : ('wikipedia-vi' as const),
      score: logScore(r.views!, max),
      url:
        sanitizeHttpUrl(r.content_urls?.desktop?.page) ??
        `https://${lang}.wikipedia.org/wiki/${encodeURIComponent(title.replace(/ /g, '_'))}`,
      note: `${fmt(r.views!)} lượt xem trong ngày${r.description ? `: ${r.description}` : ''}`,
    };
  });
}

const GDELT_PERSONS_COLUMN = 11;
const toTitleCase = (name: string) => name.replace(/(^|[\s'-])(\p{L})/gu, (_, sep: string, ch: string) => sep + ch.toUpperCase());

/** Most-mentioned people in one GDELT GKG file (15 minutes of world press): each article counts a person once. */
export function parseGdeltGkgPersons(tsv: string, limit = 8, minArticles = 3): WorldAttentionItem[] {
  const counts = new Map<string, number>();
  for (const line of tsv.split('\n')) {
    const persons = line.split('\t')[GDELT_PERSONS_COLUMN];
    if (!persons) continue;
    for (const name of new Set(persons.split(';').map((n) => n.trim().toLowerCase()).filter((n) => n.includes(' ')))) {
      counts.set(name, (counts.get(name) ?? 0) + 1);
    }
  }
  const rows = [...counts].filter(([, n]) => n >= minArticles).sort((a, b) => b[1] - a[1]).slice(0, limit);
  const max = Math.max(1, ...rows.map(([, n]) => n));
  return rows.map(([name, n]) => {
    const term = toTitleCase(name);
    return {
      id: `gdelt:${name}`,
      term,
      source: 'gdelt' as const,
      score: logScore(n, max),
      url: `https://news.google.com/search?q=${encodeURIComponent(term)}`,
      note: `${fmt(n)} bài báo thế giới nhắc tới trong 15 phút`,
    };
  });
}

async function fetchGdeltPersons(): Promise<WorldAttentionItem[]> {
  const { text } = await fetchTextWithTimeout(GDELT_LASTUPDATE_URL, { timeoutMs: 8_000, retries: 1, userAgent: NAMED_APP_UA });
  const zipUrl = text.split(/\r?\n/).find((l) => l.includes('.gkg.csv.zip'))?.trim().split(/\s+/)[2];
  const url = zipUrl ? new URL(zipUrl.replace(/^http:/, 'https:')) : null;
  if (!url || url.hostname.toLowerCase() !== 'data.gdeltproject.org') throw new Error('GDELT lastupdate.txt has no gkg file');
  const abort = new AbortController();
  const resp = await fetch(url, {
    headers: { 'User-Agent': NAMED_APP_UA },
    redirect: 'error',
    signal: AbortSignal.any([AbortSignal.timeout(15_000), abort.signal]),
  });
  if (!resp.ok) throw new Error(`GDELT gkg HTTP ${resp.status}`);
  const bytes = await readResponseBytesWithLimit(resp, GDELT_GKG_ZIP_MAX_BYTES, 'data.gdeltproject.org', () => abort.abort());
  return parseGdeltGkgPersons(await unzipFirstFileFromZipBuffer(Buffer.from(bytes)));
}

export function parseMastodonTags(json: unknown, limit = 8): WorldAttentionItem[] {
  const tags = Array.isArray(json) ? (json as Array<{ name?: string; url?: string; history?: Array<{ accounts?: string; uses?: string }> }>) : [];
  const rows = tags
    .map((t) => ({ t, safeUrl: sanitizeHttpUrl(t.url), accounts: Number(t.history?.[0]?.accounts ?? 0) }))
    .filter(({ t, safeUrl, accounts }) => t.name && safeUrl?.startsWith('https://') && accounts > 0)
    .sort((a, b) => b.accounts - a.accounts)
    .slice(0, limit);
  const max = Math.max(1, ...rows.map((r) => r.accounts));
  return rows.map(({ t, safeUrl, accounts }) => ({
    id: `mastodon:${t.name}`,
    term: `#${t.name}`,
    source: 'mastodon' as const,
    score: logScore(accounts, max),
    url: safeUrl!,
    note: `${fmt(accounts)} người đăng hôm nay`,
  }));
}

interface BlueskyTrendRaw {
  topic?: string;
  displayName?: string;
  description?: string;
  link?: string;
  postCount?: number;
}

export function parseBlueskyTrends(json: unknown, limit = 8): WorldAttentionItem[] {
  const trends = Array.isArray((json as { trends?: unknown[] })?.trends)
    ? ((json as { trends: BlueskyTrendRaw[] }).trends)
    : [];
  const rows = trends
    .map((t) => {
      const term = (t.displayName ?? '').trim();
      const postCount = Number(t.postCount ?? 0);
      const rawLink = typeof t.link === 'string' ? t.link.trim() : '';
      let safeUrl: string | undefined;
      if (!rawLink && term) {
        safeUrl = sanitizeHttpUrl(`https://bsky.app/search?q=${encodeURIComponent(term)}`);
      } else if (/^https?:\/\//i.test(rawLink)) {
        safeUrl = sanitizeHttpUrl(rawLink);
      } else if (rawLink.startsWith('/') && !rawLink.startsWith('//')) {
        safeUrl = sanitizeHttpUrl(`https://bsky.app${rawLink}`);
      }
      const desc = (t.description ?? '').trim();
      return { t, term, desc, safeUrl, postCount };
    })
    .filter(
      ({ term, desc, safeUrl, postCount }) =>
        term.length > 0 &&
        !WIKI_ADULT_RE.test(`${term} ${desc}`) &&
        safeUrl?.startsWith('https://') &&
        Number.isFinite(postCount) &&
        postCount > 0,
    )
    .sort((a, b) => b.postCount - a.postCount)
    .slice(0, limit);
  const max = Math.max(1, ...rows.map((r) => r.postCount));
  return rows.map(({ t, term, desc, safeUrl, postCount }) => ({
    id: `bluesky:${(t.topic ?? '').trim() || term.toLowerCase()}`,
    term,
    source: 'bluesky' as const,
    score: logScore(postCount, max),
    url: safeUrl!,
    note: `${fmt(postCount)} bài đăng${desc ? `: ${desc}` : ''}`,
  }));
}

/** Wikipedia publishes a day's totals with a lag, so walk back a few days until one exists. */
async function fetchWikipediaTop(lang: 'en' | 'vi'): Promise<WorldAttentionItem[]> {
  for (let back = 1; back <= 4; back += 1) {
    try {
      const json = await fetchJsonWithTimeout<unknown>(WIKI_FEATURED(lang, new Date(Date.now() - back * 86_400_000)), {
        timeoutMs: 8_000,
        retries: 0,
        userAgent: APP_UA,
      });
      const items = parseWikipediaMostRead(json, lang);
      if (items.length > 0) return items;
    } catch {
      // try the previous day
    }
  }
  return [];
}

export async function fetchWorldAttention(
  previous?: WorldAttentionSnapshot | null,
): Promise<WorldAttentionSnapshot> {
  const get = (url: string) => fetchJsonWithTimeout<unknown>(url, { timeoutMs: 8_000, retries: 1, userAgent: APP_UA });
  const prevBySource = (src: WorldAttentionItem['source']) =>
    (previous?.items ?? []).filter((item) => item.source === src);
  const [wikiEn, wikiVi, gdelt, mastodon, bluesky] = await Promise.allSettled([
    fetchWikipediaTop('en'),
    fetchWikipediaTop('vi'),
    fetchGdeltPersons(),
    get(MASTODON_TAGS).then((j) => parseMastodonTags(j)),
    fetchJsonWithTimeout<unknown>(BLUESKY_TRENDS, {
      timeoutMs: 8_000,
      retries: 0,
      userAgent: APP_UA,
    })
      .then((j) => parseBlueskyTrends(j))
      .catch(() => []),
  ]);
  const freshCount = [wikiEn, wikiVi, gdelt, mastodon, bluesky].filter(
    (r) => r.status === 'fulfilled' && r.value.length > 0,
  ).length;
  if (freshCount === 0) throw new Error('World attention sources all failed');
  const resolveOrRetain = (
    res: PromiseSettledResult<WorldAttentionItem[]>,
    src: WorldAttentionItem['source'],
  ) => (res.status === 'fulfilled' && res.value.length > 0 ? res.value : prevBySource(src));
  const items = [
    ...resolveOrRetain(wikiEn, 'wikipedia-en'),
    ...resolveOrRetain(wikiVi, 'wikipedia-vi'),
    ...resolveOrRetain(gdelt, 'gdelt'),
    ...resolveOrRetain(mastodon, 'mastodon'),
    ...resolveOrRetain(bluesky, 'bluesky'),
  ];
  return { items, updatedAt: Date.now() };
}
