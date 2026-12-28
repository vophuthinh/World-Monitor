import type { MacroImpactTag, NewsItem, StoryLifecyclePhase, VnSectorId } from '@shared/types';
import { VN_TICKER_SECTOR_MAP, classifyHeadlineSignals } from '@shared/vn-ticker-tags';
import { setBounded } from '../../lib/bounded-map';
import { verdictFor, verdictMetaFor } from '../../lib/news-verdicts';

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
  euro: '€',
  pound: '£',
  yen: '¥',
  bull: '•',
  middot: '·',
  deg: '°',
  copy: '©',
  reg: '®',
  trade: '™',
  laquo: '«',
  raquo: '»',
  times: '×',
  plusmn: '±',
};

function isValidHtmlCodePoint(code: number): boolean {
  return Number.isInteger(code) && code > 0 && code <= 0x10ffff && (code < 0xd800 || code > 0xdfff);
}

export function decodeHtmlEntities(input: string): string {
  return input
    .replace(/<!\[CDATA\[([\s\S]*?)\]\]>/g, '$1')
    .replace(/<[^>]+>/g, ' ')
    // Some feeds encode twice ("&amp;apos;"): unwrap that layer first.
    .replace(/&amp;(?=(?:#\d+|#x[0-9a-fA-F]+|[a-zA-Z]+);)/g, '&')
    .replace(/&#x([0-9a-fA-F]+);/g, (_, hex: string) => {
      const code = parseInt(hex, 16);
      return isValidHtmlCodePoint(code) ? String.fromCodePoint(code) : '';
    })
    .replace(/&#(\d+);/g, (_, dec: string) => {
      const code = parseInt(dec, 10);
      return isValidHtmlCodePoint(code) ? String.fromCodePoint(code) : '';
    })
    .replace(
      /&([a-zA-Z]+);/g,
      (full, name: string) =>
        NAMED_HTML_ENTITIES[name] ?? NAMED_HTML_ENTITIES[name.toLowerCase()] ?? full,
    )
    // Strip any HTML/XML tags produced after decoding escaped entities (&lt;script&gt;...)
    .replace(/<\/?[a-zA-Z!?][^>]*>/g, ' ')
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
    // YouTube watch links differ only by ?v=, so without it every video collapses into one.
    const itemParam =
      parsed.searchParams.get('id') ??
      parsed.searchParams.get('docid') ??
      (path === '/watch' ? parsed.searchParams.get('v') : null);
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

export interface PreparedHeadlineDedup {
  key: string;
  words: Set<string>;
  numbers: Set<string>;
}

export function prepareHeadlineForDedup(rawTitle: string): PreparedHeadlineDedup {
  const key = normalizeNewsHeadlineKey(rawTitle);
  const { words, numbers } = key ? tokenizeHeadlineForDedup(key) : { words: new Set<string>(), numbers: new Set<string>() };
  return { key, words, numbers };
}

export function arePreparedHeadlinesSameStory(
  prepA: PreparedHeadlineDedup,
  publishedAtA: number,
  prepB: PreparedHeadlineDedup,
  publishedAtB: number,
): boolean {
  const { key: keyA, words: wordsA, numbers: numbersA } = prepA;
  const { key: keyB, words: wordsB, numbers: numbersB } = prepB;
  if (!keyA || !keyB) return false;
  if (keyA === keyB && keyA.length >= 20) return true;

  if (Math.abs(publishedAtA - publishedAtB) > 36 * 3_600_000) return false;

  const shorter = keyA.length <= keyB.length ? keyA : keyB;
  const longer = keyA.length <= keyB.length ? keyB : keyA;
  if (shorter.length >= 28 && longer.startsWith(shorter)) {
    return true;
  }

  if (wordsA.size < 6 || wordsB.size < 6) return false;

  // Never merge two stories that cite distinct specific numbers (e.g. Decree 415 vs Decree 416)
  if (numbersA.size > 0 && numbersB.size > 0) {
    let sharedNum = false;
    for (const n of numbersA) {
      if (numbersB.has(n)) {
        sharedNum = true;
        break;
      }
    }
    if (!sharedNum) return false;
  }

  let overlap = 0;
  for (const w of wordsA) {
    if (wordsB.has(w)) overlap += 1;
  }
  const minSize = Math.min(wordsA.size, wordsB.size);
  const unionSize = wordsA.size + wordsB.size - overlap;
  return overlap >= 5 && overlap / minSize >= 0.8 && overlap / unionSize >= 0.62;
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
  return arePreparedHeadlinesSameStory(
    prepareHeadlineForDedup(titleA),
    publishedAtA,
    prepareHeadlineForDedup(titleB),
    publishedAtB,
  );
}

function isGoogleWrappedNewsUrl(url: string): boolean {
  return url.includes('news.google.com/rss/') || url.includes('news.google.com/articles/');
}

// Keyed APIs name the outlet by host ("vnexpress.net (currents)") or add a suffix; fold them into the
// same root as the RSS feed, otherwise one outlet seen twice counts as two corroborating sources.
const AGGREGATOR_SUFFIX_RE = /\s*\((?:newsdata\.io|gnews\.io|currents|worldnewsapi|newsapi\.org|Google News|API)\)$/i;
const OUTLET_BY_HOST: Readonly<Record<string, string>> = {
  'vnexpress.net': 'VnExpress',
  'tuoitre.vn': 'Tuổi Trẻ',
  'thanhnien.vn': 'Thanh Niên',
  'dantri.com.vn': 'Dân Trí',
  'vietnamnet.vn': 'VietNamNet',
  'vietnamplus.vn': 'VietnamPlus',
  'vtv.vn': 'VTV',
  'cafef.vn': 'CafeF',
  'vietstock.vn': 'Vietstock',
  'vneconomy.vn': 'VnEconomy',
  'vietnambiz.vn': 'VietnamBiz',
  'nld.com.vn': 'Người Lao Động',
  'tiasang.com.vn': 'Tia Sáng',
  'aljazeera.com': 'Al Jazeera',
  'bbc.co.uk': 'BBC',
  'bbc.com': 'BBC',
  'cnbc.com': 'CNBC',
  'marketwatch.com': 'MarketWatch',
  'theguardian.com': 'The Guardian',
};

export function extractOutletRootName(source: string): string {
  const stripped = source.trim().replace(AGGREGATOR_SUFFIX_RE, '');
  const hostKey = stripped.toLowerCase().replace(/^www\./, '');
  const s = Object.hasOwn(OUTLET_BY_HOST, hostKey) ? OUTLET_BY_HOST[hostKey] : stripped;
  const noBao = s.replace(/^Báo\s+/i, ''); // only used to match a known outlet; unknown names keep "Báo".
  const prefixes = [
    'The Guardian',
    'Al Jazeera',
    'VnExpress',
    'VnEconomy',
    'VietnamBiz',
    'Tia Sáng',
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
  for (const name of s === noBao ? [s] : [s, noBao]) {
    for (const p of prefixes) {
      if (name === p || name.startsWith(`${p} `) || name.startsWith(`${p} ·`)) return p;
    }
  }
  return s;
}

/** What merging needs; both news items and tech items have it. */
type Story = Omit<NewsItem, 'category' | 'streamSource' | 'isLiveStream'>;

interface StoryClusterMemoryEntry {
  firstSeenAt: number;
  lastCorroboratedAt: number;
}

const MAX_STORY_CLUSTER_MEMORY = 1_500;
const STORY_CLUSTER_MEMORY_TTL_MS = 7 * 86_400_000;
const storyClusterMemory = new Map<string, StoryClusterMemoryEntry>();

export function resetStoryClusterMemory(): void {
  storyClusterMemory.clear();
}

function isFullNewsItem(story: Story): story is NewsItem {
  return 'category' in story && typeof (story as NewsItem).category === 'string';
}

function isPositiveTs(ts: number | undefined): ts is number {
  return typeof ts === 'number' && Number.isFinite(ts) && ts > 0;
}

function buildStoryClusterKey(item: Pick<Story, 'id' | 'title' | 'url'>): string {
  const titleKey = normalizeNewsHeadlineKey(item.title);
  if (titleKey.length >= 20) return `title:${titleKey}`;
  const urlKey = canonicalizeNewsUrl(item.url);
  if (urlKey) return `url:${urlKey}`;
  return `id:${item.id}`;
}

function lookupStoryClusterMemory(
  item: Pick<Story, 'id' | 'title' | 'url'>,
  anchorTs: number,
): StoryClusterMemoryEntry | undefined {
  const entry = storyClusterMemory.get(buildStoryClusterKey(item));
  if (!entry) return undefined;
  if (
    isPositiveTs(anchorTs) &&
    Math.abs(anchorTs - entry.firstSeenAt) > STORY_CLUSTER_MEMORY_TTL_MS &&
    Math.abs(anchorTs - entry.lastCorroboratedAt) > STORY_CLUSTER_MEMORY_TTL_MS
  ) {
    return undefined;
  }
  return entry;
}

export function computeStoryLifecycleMetrics(params: {
  corroborationCount: number;
  firstSeenAt: number;
  lastCorroboratedAt: number;
  now?: number;
}): { velocityPerHour: number; lifecycle: StoryLifecyclePhase } {
  const count = Math.max(1, params.corroborationCount || 1);
  const firstSeen = isPositiveTs(params.firstSeenAt) ? params.firstSeenAt : 0;
  const lastSeen = isPositiveTs(params.lastCorroboratedAt)
    ? Math.max(firstSeen, params.lastCorroboratedAt)
    : firstSeen;
  const rawNow = params.now !== undefined && Number.isFinite(params.now) ? params.now : Date.now();
  const effectiveNow = firstSeen > 0 ? Math.max(rawNow, lastSeen) : rawNow;

  const spanHours = firstSeen > 0 ? Math.max(0.25, (effectiveNow - firstSeen) / 3_600_000) : 0.25;
  const velocityPerHour = Number((count / spanHours).toFixed(2));

  if (firstSeen <= 0) {
    return { velocityPerHour, lifecycle: 'steady' };
  }

  const ageMs = effectiveNow - firstSeen;
  const sinceLastMs = effectiveNow - lastSeen;
  const spreadMs = lastSeen - firstSeen;

  let lifecycle: StoryLifecyclePhase = 'steady';
  if (count >= 2 && ageMs <= 2 * 3_600_000 && velocityPerHour >= 1.5) {
    lifecycle = 'emerging';
  } else if (spreadMs >= 24 * 3_600_000 && sinceLastMs <= 3 * 3_600_000 && count >= 3) {
    lifecycle = 'resurgent';
  } else if (count >= 5 && sinceLastMs > 4 * 3_600_000) {
    lifecycle = 'peaking';
  } else if (count >= 3 && velocityPerHour >= 0.8) {
    lifecycle = 'accelerating';
  }

  return { velocityPerHour, lifecycle };
}

export function enrichNewsItemSignals(
  item: NewsItem,
  now = Date.now(),
  secondaryItem?: NewsItem,
): NewsItem {
  const primaryText =
    item.titleVi && item.titleVi !== item.title ? `${item.title} ${item.titleVi}` : item.title;
  const secondaryText = secondaryItem
    ? secondaryItem.titleVi && secondaryItem.titleVi !== secondaryItem.title
      ? `${secondaryItem.title} ${secondaryItem.titleVi}`
      : secondaryItem.title
    : '';
  const combinedText = secondaryText ? `${primaryText} ${secondaryText}` : primaryText;

  const det = classifyHeadlineSignals(combinedText);
  const tickers = [...new Set([...det.tickers, ...(item.tickers ?? []), ...(secondaryItem?.tickers ?? [])])].slice(
    0,
    8,
  );
  const sectorSet = new Set<VnSectorId>([
    ...det.sectors,
    ...(item.sectors ?? []),
    ...(secondaryItem?.sectors ?? []),
  ]);
  for (const ticker of tickers) {
    const mapped = VN_TICKER_SECTOR_MAP[ticker];
    if (mapped) sectorSet.add(mapped);
  }
  const sectors = [...sectorSet];

  const llm =
    verdictMetaFor('news', item.title, now) ??
    (secondaryItem ? verdictMetaFor('news', secondaryItem.title, now) : undefined);

  let sentimentScore: number;
  if (llm?.sentimentScore !== undefined) {
    if (det.sentimentScore === 0 || Math.sign(det.sentimentScore) !== Math.sign(llm.sentimentScore)) {
      sentimentScore = llm.sentimentScore;
    } else {
      sentimentScore = Number(
        Math.max(-1, Math.min(1, 0.75 * llm.sentimentScore + 0.25 * det.sentimentScore)).toFixed(2),
      );
    }
  } else if (
    !secondaryItem &&
    item.sentimentScore !== undefined &&
    item.sentimentScore !== 0 &&
    (det.sentimentScore === 0 ||
      (Math.sign(item.sentimentScore) === Math.sign(det.sentimentScore) &&
        Math.abs(item.sentimentScore) > Math.abs(det.sentimentScore)))
  ) {
    sentimentScore = item.sentimentScore;
  } else {
    sentimentScore = det.sentimentScore;
  }
  if (Object.is(sentimentScore, -0)) sentimentScore = 0;

  const impactTags = [
    ...new Set<MacroImpactTag>([
      ...(llm?.impactTags ?? []),
      ...(item.impactTags ?? []),
      ...(secondaryItem?.impactTags ?? []),
      ...det.impactTags,
    ]),
  ];

  const anchorTs = isPositiveTs(item.publishedAt)
    ? item.publishedAt
    : secondaryItem && isPositiveTs(secondaryItem.publishedAt)
      ? secondaryItem.publishedAt
      : 0;
  const memPrimary = lookupStoryClusterMemory(item, anchorTs);
  const memSecondary = secondaryItem ? lookupStoryClusterMemory(secondaryItem, anchorTs) : undefined;

  const positiveFirst = [
    item.firstSeenAt,
    secondaryItem?.firstSeenAt,
    item.publishedAt,
    secondaryItem?.publishedAt,
    memPrimary?.firstSeenAt,
    memSecondary?.firstSeenAt,
  ].filter(isPositiveTs);

  const positiveLast = [
    item.lastCorroboratedAt,
    secondaryItem?.lastCorroboratedAt,
    item.publishedAt,
    secondaryItem?.publishedAt,
    memPrimary?.lastCorroboratedAt,
    memSecondary?.lastCorroboratedAt,
  ].filter(isPositiveTs);

  const firstSeenAt = positiveFirst.length > 0 ? Math.min(...positiveFirst) : 0;
  const lastCorroboratedAt =
    positiveLast.length > 0 ? Math.max(firstSeenAt, ...positiveLast) : firstSeenAt;

  if (firstSeenAt > 0) {
    const record: StoryClusterMemoryEntry = { firstSeenAt, lastCorroboratedAt };
    setBounded(storyClusterMemory, buildStoryClusterKey(item), record, MAX_STORY_CLUSTER_MEMORY);
    if (secondaryItem) {
      setBounded(storyClusterMemory, buildStoryClusterKey(secondaryItem), record, MAX_STORY_CLUSTER_MEMORY);
    }
  }

  const { velocityPerHour, lifecycle } = computeStoryLifecycleMetrics({
    corroborationCount: item.corroborationCount ?? 1,
    firstSeenAt,
    lastCorroboratedAt,
    now,
  });

  return {
    ...item,
    tickers,
    sectors,
    sentimentScore,
    impactTags,
    ...(firstSeenAt > 0 ? { firstSeenAt, lastCorroboratedAt } : {}),
    velocityPerHour,
    lifecycle,
  };
}

export function mergeCorroboratedNewsItem<T extends Story>(existing: T, incoming: T, now = Date.now()): T {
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
  // The same outlet lists a story in "Tin mới" and in its section feed; the section name says the topic.
  const namesSection =
    primary.source.endsWith('Tin mới') &&
    !secondary.source.endsWith('Tin mới') &&
    extractOutletRootName(secondary.source) === primaryRoot;
  const mergedBase: T = {
    ...primary,
    source: namesSection ? secondary.source : primary.source,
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

  if (isFullNewsItem(mergedBase) && isFullNewsItem(secondary)) {
    return enrichNewsItemSignals(mergedBase, now, secondary) as unknown as T;
  }
  return mergedBase;
}

export function deduplicateNewsItems(items: readonly NewsItem[], now = Date.now()): NewsItem[] {
  const byUrl = new Map<string, number>();
  const byTitle = new Map<string, number>();
  const out: NewsItem[] = [];
  const outPrep: PreparedHeadlineDedup[] = [];

  for (const item of items) {
    const urlKey = canonicalizeNewsUrl(item.url);
    const prep = prepareHeadlineForDedup(item.title);
    const titleKey = prep.key;
    let existingIdx =
      (urlKey ? byUrl.get(urlKey) : undefined) ??
      (titleKey.length >= 20 ? byTitle.get(titleKey) : undefined);

    if (existingIdx === undefined && titleKey.length >= 24) {
      for (let i = 0; i < out.length; i += 1) {
        if (arePreparedHeadlinesSameStory(outPrep[i], out[i].publishedAt, prep, item.publishedAt)) {
          existingIdx = i;
          break;
        }
      }
    }

    if (existingIdx === undefined) {
      const idx = out.length;
      out.push(item);
      outPrep.push(prep);
      if (urlKey) byUrl.set(urlKey, idx);
      if (titleKey.length >= 20) byTitle.set(titleKey, idx);
      continue;
    }

    const prevTitle = out[existingIdx].title;
    const merged = mergeCorroboratedNewsItem(out[existingIdx], item, now);
    out[existingIdx] = merged;
    if (merged.title !== prevTitle) {
      const mergedPrep = prepareHeadlineForDedup(merged.title);
      outPrep[existingIdx] = mergedPrep;
      if (mergedPrep.key.length >= 20) {
        byTitle.set(mergedPrep.key, existingIdx);
      }
    }
    const mergedUrlKey = canonicalizeNewsUrl(merged.url);
    if (mergedUrlKey) byUrl.set(mergedUrlKey, existingIdx);
  }

  return out.map((item) => enrichNewsItemSignals(item, now));
}

// ponytail: keyword rules, so some noise slips through; edit these lists, or classify with the LLM if they stop being enough.
const word = (list: string) => new RegExp(`(?<![\\p{L}\\p{N}])(${list})(?![\\p{L}\\p{N}])`, 'iu');
const OFF_TOPIC_TITLE_RE = word(
  'bóng đá|bóng chuyền|bóng rổ|v-league|world cup|huy chương|giải vô địch|vô địch giải|hlv|cầu thủ|hoa hậu|ca sĩ|diễn viên|showbiz|bộ phim|tử vi|xổ số|ẩm thực|lễ hội|hiến máu|chùm ảnh|' +
    'football|soccer|premier league|champions league|nba|npb|kbo|tennis|golf|badminton|celebrity|box office|k-pop|horoscope|recipe',
);
const OFF_TOPIC_URL_RE = /\/(the-thao|giai-tri|du-lich|sports?|entertainment|lifestyle)[/-]/i;
/** Upper case only: lower-case "ai" is the Vietnamese word for "who", and "Ai Cập" is Egypt. */
const AI_RE = /(?<![\p{L}\p{N}])AI(?![\p{L}\p{N}])/u;
/** A death, fire or attack is news even at a festival or a football match. */
const ALWAYS_RELEVANT_RE = word(
  'thiệt mạng|tử vong|cháy|hỏa hoạn|(?<!bùng )nổ|sập|giẫm đạp|tấn công|khủng bố|killed|dead|deaths|fire|explosion|stampede|attack',
);
const IAEA_NEWSWORTHY_RE = word('ukraine|zaporizhzhia|iran|dprk|triều tiên|fukushima|sự cố|incident|accident');
/** Only these topics stay in the feed: geopolitics, economy, state policy, tech and cyber, disasters. */
const TOPIC_RE = word(
  // Geopolitics and security
  'chiến tranh|chiến sự|quân sự|quân đội|tên lửa|hải quân|không kích|giao tranh|xung đột|trừng phạt|ngừng bắn|hạt nhân|đảo chính|bầu cử|biểu tình|biển đông|hoàng sa|trường sa|chủ quyền|con tin|' +
    'hormuz|eo biển|quốc phòng|máy bay chiến đấu|uav|luận tội|defen[cs]e|fighter jets?|drones?|impeach\\w*|war|military|missiles?|navy|troops|airstrikes?|sanctions?|ceasefire|nuclear|coup|elections?|protests?|hostages?|south china sea|ukraine|gaza|taiwan|đài loan|' +
    // Economy and markets
    'kinh tế|gdp|cpi|lạm phát|lãi suất|tỷ giá|giá vàng|xăng dầu|giá xăng|giá dầu|chứng khoán|vn-index|cổ phiếu|trái phiếu|ngân hàng|xuất khẩu|nhập khẩu|thuế quan|đầu tư|fdi|tăng trưởng|bất động sản|tiền mã hóa|' +
    'economy|inflation|interest rates?|tariffs?|trade|stocks?|markets?|oil|gold|bitcoin|crypto|fed|central bank|' +
    // State policy
    'thủ tướng|chính phủ|quốc hội|bộ chính trị|tổng bí thư|chủ tịch nước|nghị định|nghị quyết|thông tư|dự thảo luật|tổng thống|president|prime minister|' +
    // Tech and cyber
    'trí tuệ nhân tạo|bán dẫn|chip|an ninh mạng|tấn công mạng|mã độc|lừa đảo trực tuyến|chuyển đổi số|hpt|semiconductors?|cyber\\w*|hack\\w*|ransomware|malware|data breach|vulnerabilit\\w*|openai|nvidia|' +
    // Infrastructure and energy
    'giá điện|sân bay|cao tốc|đường sắt|metro|power prices?|airports?|railways?|' +
    // Health and serious crime (routine local prosecutions such as "khởi tố" are not a topic by themselves)
    'vắc xin|vaccines?|ung thư|cancer|virus|ma túy|tội phạm|drug trafficking|arrest(ed|s)?|' +
    // More tech and security terms
    'llm|jailbreaks?|ssh|encryption|mã hóa|post-quantum|pqc|claude|anthropic|gemini|gpt[\\w.-]*|linux|security|' +
    // Disasters and health emergencies
    'thiên tai|sốt xuất huyết|bão|áp thấp|lũ|lũ lụt|sạt lở|động đất|sóng thần|núi lửa|hạn hán|dịch bệnh|earthquake|tsunami|typhoon|cyclone|hurricane|floods?|volcano|wildfire|outbreak',
);

/** A routine daily forecast; one that names a storm or flood is still news. */
const DAILY_FORECAST_RE = /^(dự báo )?thời tiết (hôm nay|ngày mai|đêm nay|ngày \d)/i;
const SEVERE_WEATHER_RE = word('bão|áp thấp|lũ|lũ lụt|ngập|sạt lở|lốc|mưa đá');

// Repetitive press items, adapted from github.com/twan507/dlck-vn backend/etl/news_rules.py (MIT):
// daily dated price tables (the dashboard shows live prices), award ceremonies and promotions.
const DAILY_PRICE_RE =
  /^(tỷ giá|giá (vàng|bạc|usd|xăng))[^,:;]{0,30}?(ngày )?\(?(0?[1-9]|[12]\d|3[01])(\/(0?[1-9]|1[0-2])(?!\d)|\.(0?[1-9]|1[0-2])\.\d{4})/i;
const PRESS_NOISE_RE = word(
  'vinh danh|tôn vinh|nơi làm việc tốt nhất|doanh nhân tiêu biểu|doanh nhân xuất sắc|hiến máu|học bổng|giải chạy|marathon|quay số|trúng thưởng|bốc thăm|minigame',
);
/** An award or contest headline that also carries a company result stays. */
const PRESS_KEEP_RE = word('cổ phiếu|lợi nhuận|doanh thu|cổ tức|phát hành|tăng vốn|niêm yết|ipo|hợp đồng|dự án');

/** Paid press-release wires: company promotion, not news; they filled the finance tab from the business queries. */
const PRESS_WIRE_URL_RE = /^https?:\/\/(?:[\w-]+\.)*(?:prnewswire|businesswire|globenewswire|einpresswire|accesswire|newswire|prweb)\.(?:com|net)\//i;

const DOMESTIC_SECTION_RE = /(Thời sự|Xã hội)$/;

export function isRelevantNews(item: NewsItem): boolean {
  if (PRESS_WIRE_URL_RE.test(item.url)) return false;
  // GDELT stays on the map only: its event labels and headlines misread too often for a news feed.
  if (item.id.startsWith('gdelt-')) return false;
  if (item.id.startsWith('snapi:')) return false; // space news is outside the chosen topics
  if (DAILY_FORECAST_RE.test(item.title) && !SEVERE_WEATHER_RE.test(item.title)) return false;
  // Home-news sections are kept whatever their topic: they fill the "Trong nước" column.
  if (DOMESTIC_SECTION_RE.test(item.source)) return !DAILY_PRICE_RE.test(item.title) && (!PRESS_NOISE_RE.test(item.title) || PRESS_KEEP_RE.test(item.title));
  // The model's verdict wins; the keyword rules below only cover titles it has not judged.
  const verdict = verdictFor('news', item.title);
  if (verdict !== undefined) return verdict;
  const text = `${item.title} ${item.titleVi ?? ''}`;
  if (item.source.startsWith('IAEA')) return IAEA_NEWSWORTHY_RE.test(text);
  if (ALWAYS_RELEVANT_RE.test(text)) return true;
  if (DAILY_PRICE_RE.test(item.title) || (PRESS_NOISE_RE.test(item.title) && !PRESS_KEEP_RE.test(item.title))) return false;
  return (TOPIC_RE.test(text) || AI_RE.test(text)) && !OFF_TOPIC_TITLE_RE.test(text) && !OFF_TOPIC_URL_RE.test(item.url);
}

const EVENT_STOP_WORDS = new Set(
  'a an the of in on at to for and or is are was be by as with from after near over says said new its his her us ' +
    'của và là các những một trong tại với cho về sau khi được bị đã đang sẽ có không người đến từ theo do vào ra ở gần nói cho biết mới'.split(' '),
);
const eventWords = (title: string) =>
  new Set(title.toLowerCase().split(/[^\p{L}\p{N}]+/u).filter((w) => w.length > 1 && !EVENT_STOP_WORDS.has(w)));

/**
 * Folds reports of one event into a single item with a source count. Rare shared words weigh more
 * than common ones; items are compared with the first of each group only, so groups cannot chain.
 */
// ponytail: word overlap, O(n²) over ~240 titles; reports worded very differently stay apart.
export function clusterSameEvent<T extends Story>(
  items: readonly T[],
  // `namesOnly`: for tech headlines, where many stories share a topic's words. Compare original
  // titles and require a word that no third headline uses (a company or product name).
  { threshold = 0.3, namesOnly = false, now = Date.now() }: { threshold?: number; namesOnly?: boolean; now?: number } = {},
): T[] {
  if (items.length === 0) return [];
  if (items.length === 1) {
    return [isFullNewsItem(items[0]) ? (enrichNewsItemSignals(items[0], now) as unknown as T) : items[0]];
  }

  const rawDocs = items.map((item) => ({
    vi: eventWords(namesOnly ? item.title : item.titleVi || item.title),
    raw: eventWords(item.title),
  }));
  const df = new Map<string, number>();
  for (const doc of rawDocs) {
    for (const w of new Set([...doc.vi, ...doc.raw])) {
      df.set(w, (df.get(w) ?? 0) + 1);
    }
  }
  const weightSqMap = new Map<string, number>();
  for (const [w, count] of df) {
    const wt = Math.log(1 + items.length / count);
    weightSqMap.set(w, wt * wt);
  }

  interface PreparedClusterSide {
    words: Set<string>;
    numbers: string[];
    norm: number;
  }
  const prepareSide = (set: Set<string>): PreparedClusterSide => {
    let sumSq = 0;
    const numbers: string[] = [];
    for (const w of set) {
      sumSq += weightSqMap.get(w) ?? 0;
      if (/^\d+$/.test(w)) numbers.push(w);
    }
    return { words: set, numbers, norm: Math.sqrt(sumSq) };
  };

  const docs = rawDocs.map((d) => ({
    vi: prepareSide(d.vi),
    raw: prepareSide(d.raw),
  }));

  const similarity = (a: PreparedClusterSide, b: PreparedClusterSide): number => {
    if (a.words.size < 3 || b.words.size < 3 || a.norm === 0 || b.norm === 0) return 0;
    const shared: string[] = [];
    for (const w of a.words) {
      if (b.words.has(w)) shared.push(w);
    }
    if (shared.length < 3) return 0;
    // Different figures usually mean different events (serial updates, casualty counts of two fires).
    if (a.numbers.length > 0 && b.numbers.length > 0 && !a.numbers.some((w) => b.words.has(w))) return 0;
    if (namesOnly && !shared.some((w) => df.get(w) === 2)) return 0;
    let sharedSumSq = 0;
    let sameFigure = false;
    for (const w of shared) {
      sharedSumSq += weightSqMap.get(w) ?? 0;
      if (!sameFigure && /^\d{2,}$/.test(w) && !/^20[23]\d$/.test(w) && (df.get(w) ?? 0) <= 3) {
        sameFigure = true;
      }
    }
    const score = sharedSumSq / (a.norm * b.norm);
    return sameFigure ? score * 1.6 : score;
  };

  const groups: Array<{ item: T; doc: (typeof docs)[number] }> = [];
  items.forEach((item, i) => {
    const doc = docs[i];
    const group = groups.find(
      (g) =>
        Math.abs(g.item.publishedAt - item.publishedAt) <= 36 * 3_600_000 &&
        Math.max(similarity(g.doc.vi, doc.vi), similarity(g.doc.raw, doc.raw)) >= threshold,
    );
    if (group) group.item = mergeCorroboratedNewsItem(group.item, item, now);
    else groups.push({ item, doc });
  });
  return groups.map((g) => (isFullNewsItem(g.item) ? (enrichNewsItemSignals(g.item, now) as unknown as T) : g.item));
}
