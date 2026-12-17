import { sanitizeSeaSovereigntyText } from '@shared/sea-sovereignty-text';
import type { NewsItem, NewsStreamStats } from '@shared/types';
import {
  canonicalizeNewsUrl,
  decodeHtmlEntities,
  matchGeoLocation,
  mergeCorroboratedNewsItem,
} from '../collectors/polymarket-news';
import type { SnapshotStore } from '../cache/snapshot-store';
import {
  arePreparedHeadlinesSameStory,
  clusterSameEvent,
  isRelevantNews,
  prepareHeadlineForDedup,
} from '../collectors/news/dedup';
import { judgeTitles } from '../lib/news-relevance';
import { getVerdictsVersion } from '../lib/news-verdicts';
import { NAMED_APP_UA, fetchJsonWithTimeout, sanitizeHttpUrl } from '../lib/http';
import { globalViTranslator } from '../lib/translator';
import type { RealtimeHub } from './hub';

const WIKIMEDIA_RECENTCHANGE_SSE = 'https://stream.wikimedia.org/v2/stream/recentchange';
const HN_TOPSTORIES_URL = 'https://hacker-news.firebaseio.com/v0/topstories.json';
const HN_ITEM_URL = (id: number) => `https://hacker-news.firebaseio.com/v0/item/${id}.json`;
const REDDIT_DIRECT_URLS = [
  { sub: 'worldnews', url: 'https://www.reddit.com/r/worldnews/new.json?limit=10' },
  { sub: 'geopolitics', url: 'https://www.reddit.com/r/geopolitics/hot.json?limit=8' },
];
const ARCTIC_SHIFT_WORLDNEWS_URL =
  'https://arctic-shift.photon-reddit.com/api/posts/search?subreddit=worldnews&limit=12&sort=desc';
export const BLUESKY_CURATED_ACTORS = [
  'reuters.com',
  'apnews.com',
  'bloomberg.com',
  'ft.com',
  'bellingcat.com',
  'simonwillison.net',
] as const;
const BLUESKY_AUTHOR_FEED_URL = (actor: string) =>
  `https://public.api.bsky.app/xrpc/app.bsky.feed.getAuthorFeed?actor=${encodeURIComponent(actor)}&limit=3&filter=posts_no_replies`;

export interface WikimediaRecentChangeEvent {
  bot?: boolean;
  namespace?: number;
  type?: string;
  wiki?: string;
  title?: string;
  user?: string;
  comment?: string;
  timestamp?: number;
  meta?: {
    uri?: string;
  };
}

const WATCHED_WIKIS = new Set([
  'enwiki',
  'viwiki',
  'zhwiki',
  'ruwiki',
  'ukwiki',
  'arwiki',
  'fawiki',
  'jawiki',
  'frwiki',
  'dewiki',
]);

// Unicode lookarounds, not \b: \b never matches before Vietnamese "động đất".
const WIKI_CRISIS_RE =
  /(?<![\p{L}\p{N}])(earthquake|tsunami|typhoon|cyclone|hurricane|explosion|airstrike|missile|coup|assassination|invasion|martial law|plane crash|shipwreck|wildfire|volcano|động đất|sóng thần|bão|biển đông|xung đột|khẩn cấp)(?![\p{L}\p{N}])/iu;

interface WikiBucket {
  edits: number;
  users: Set<string>;
  firstSeenMs: number;
  lastEmittedMs: number;
}

export class WikimediaBurstDetector {
  private readonly buckets = new Map<string, WikiBucket>();
  private readonly burstThreshold: number;
  private readonly windowMs: number;
  private readonly cooldownMs: number;

  constructor(options?: { burstThreshold?: number; windowMs?: number; cooldownMs?: number }) {
    this.burstThreshold = options?.burstThreshold ?? 3;
    this.windowMs = options?.windowMs ?? 180_000;
    this.cooldownMs = options?.cooldownMs ?? 12 * 60_000;
  }

  ingestEvent(ev: WikimediaRecentChangeEvent, now = Date.now()): NewsItem | null {
    if (!ev || ev.bot) return null;
    if (ev.namespace !== 0) return null;
    if (ev.type !== 'edit' && ev.type !== 'new') return null;

    const wiki = ev.wiki ?? '';
    if (!WATCHED_WIKIS.has(wiki)) return null;

    const title = (ev.title ?? '').trim();
    if (!title || title.length < 3) return null;
    if (/^(Main Page|Trang Chính|Wikipedia:|List of |Danh sách )/i.test(title)) return null;

    const key = `${wiki}:${title}`;
    const existing = this.buckets.get(key);
    let bucket: WikiBucket;

    if (!existing || now - existing.firstSeenMs > this.windowMs) {
      bucket = {
        edits: 1,
        users: new Set(ev.user ? [ev.user] : []),
        firstSeenMs: now,
        lastEmittedMs: existing?.lastEmittedMs ?? 0,
      };
      this.buckets.set(key, bucket);
    } else {
      bucket = existing;
      bucket.edits += 1;
      if (ev.user) bucket.users.add(ev.user);
    }

    if (this.buckets.size > 2_500) {
      for (const [k, b] of this.buckets) {
        if (now - b.firstSeenMs > this.windowMs) this.buckets.delete(k);
      }
      while (this.buckets.size > 5_000) {
        const oldestKey = this.buckets.keys().next().value;
        if (oldestKey === undefined) break;
        this.buckets.delete(oldestKey);
      }
    }

    const combinedText = `${title} ${ev.comment ?? ''}`;
    // A plain edit burst is not news: require a crisis topic and at least two different editors.
    if (!WIKI_CRISIS_RE.test(combinedText) || bucket.users.size < 2) return null;
    if (bucket.edits < Math.max(2, this.burstThreshold - 1)) return null;
    if (bucket.lastEmittedMs > 0 && now - bucket.lastEmittedMs < this.cooldownMs) return null;

    bucket.lastEmittedMs = now;

    const langTag = wiki.replace('wiki', '').toUpperCase();
    const fallbackArticleUrl = `https://${wiki.replace('wiki', '')}.wikipedia.org/wiki/${encodeURIComponent(title.replace(/ /g, '_'))}`;
    const articleUrl = sanitizeHttpUrl(ev.meta?.uri) ?? fallbackArticleUrl;

    const cleanComment = decodeHtmlEntities(ev.comment ?? '')
      .replace(/\/\*.*?\*\//g, '')
      .replace(/\[\[(?:Category|Thể loại|Catégorie|Kategorie):[^\]]+\]\]/gi, '')
      .replace(/\(\[\[[^\]]*Hotcat[^\]]*\]\]\)/gi, '')
      .replace(/\[\[(?:[^\]|]+\|)?([^\]]+)\]\]/g, '$1')
      .replace(/^[\s+-]+/, '')
      .replace(/\s+/g, ' ')
      .trim();
    const headline =
      wiki === 'viwiki'
        ? `Biến động Wikipedia VI (${bucket.edits} lượt sửa dồn dập): ${title}${cleanComment ? ` — ${cleanComment.slice(0, 80)}` : ''}`
        : `Wikipedia OSINT Spike (${bucket.edits} rapid edits on ${langTag}): "${title}"${cleanComment ? ` — ${cleanComment.slice(0, 80)}` : ''}`;

    const loc = matchGeoLocation(`${title} ${cleanComment}`);

    return {
      id: `wiki:${key}:${Math.floor(now / 60_000)}`,
      title: headline,
      titleVi: wiki === 'viwiki' ? headline : undefined,
      source: `Wikimedia SSE (${langTag})`,
      category: 'osint_live',
      streamSource: 'wikimedia',
      isLiveStream: true,
      publishedAt: now,
      url: articleUrl,
      ...(loc
        ? {
            matchedLat: loc.lat,
            matchedLon: loc.lon,
            matchedLocation: loc.name,
          }
        : {}),
    };
  }
}

export interface RawHackerNewsItem {
  id?: number;
  type?: string;
  title?: string;
  url?: string;
  score?: number;
  time?: number;
  dead?: boolean;
  deleted?: boolean;
}

export function normalizeHackerNewsItems(items: readonly RawHackerNewsItem[]): NewsItem[] {
  const out: NewsItem[] = [];
  for (const item of items) {
    if (!item || item.dead || item.deleted) continue;
    const id = Number(item.id ?? 0);
    const title = decodeHtmlEntities(item.title ?? '').trim();
    const score = Number(item.score ?? 0);
    if (!id || !title || score < 20) continue;

    const url = sanitizeHttpUrl(item.url) ?? `https://news.ycombinator.com/item?id=${id}`;
    const publishedAt = item.time ? item.time * 1_000 : Date.now();
    const loc = matchGeoLocation(title);

    out.push({
      id: `hn:${id}`,
      title,
      source: `Hacker News (▲${score})`,
      category: 'tech',
      streamSource: 'hackernews',
      publishedAt,
      url,
      ...(loc
        ? {
            matchedLat: loc.lat,
            matchedLon: loc.lon,
            matchedLocation: loc.name,
          }
        : {}),
    });
  }
  return out;
}

export async function fetchHackerNewsTop(): Promise<NewsItem[]> {
  const ids = await fetchJsonWithTimeout<number[]>(HN_TOPSTORIES_URL, {
    timeoutMs: 8_000,
    retries: 1,
    userAgent: NAMED_APP_UA,
  });
  if (!Array.isArray(ids)) return [];

  const topSlice = ids.slice(0, 22);
  const settled = await Promise.allSettled(
    topSlice.map((id) =>
      fetchJsonWithTimeout<RawHackerNewsItem>(HN_ITEM_URL(id), {
        timeoutMs: 6_000,
        retries: 0,
        userAgent: NAMED_APP_UA,
      }),
    ),
  );

  const rawItems: RawHackerNewsItem[] = [];
  for (const res of settled) {
    if (res.status === 'fulfilled' && res.value) rawItems.push(res.value);
  }

  const normalized = normalizeHackerNewsItems(rawItems);
  return globalViTranslator.enrichNewsItems(normalized);
}

export interface RawRedditPost {
  id?: string;
  subreddit?: string;
  title?: string;
  url?: string;
  permalink?: string;
  created_utc?: number;
  score?: number;
  over_18?: boolean;
  stickied?: boolean;
}

export function normalizeRedditPosts(
  posts: readonly RawRedditPost[],
  defaultSub = 'worldnews',
): NewsItem[] {
  const out: NewsItem[] = [];
  for (const post of posts) {
    if (!post || post.over_18 || post.stickied) continue;
    const title = decodeHtmlEntities(post.title ?? '').trim();
    if (!title || title.length < 20) continue;

    const sub = post.subreddit || defaultSub;
    const externalUrl = sanitizeHttpUrl(post.url);
    let permalinkUrl: string | undefined;
    if (typeof post.permalink === 'string') {
      const rawPerm = post.permalink.trim();
      if (
        rawPerm &&
        !rawPerm.startsWith('//') &&
        !/^[a-zA-Z][a-zA-Z0-9+.-]*:/i.test(rawPerm)
      ) {
        const relPath = rawPerm.startsWith('/') ? rawPerm : `/${rawPerm}`;
        permalinkUrl = sanitizeHttpUrl(relPath, 'https://www.reddit.com');
      } else if (/^https?:\/\//i.test(rawPerm)) {
        permalinkUrl = sanitizeHttpUrl(rawPerm);
      }
    }
    const url = externalUrl ?? permalinkUrl;
    if (!url) continue;

    const publishedAt = post.created_utc ? post.created_utc * 1_000 : Date.now();
    const loc = matchGeoLocation(title);

    out.push({
      id: `reddit:${sub}:${post.id ?? url}`,
      title,
      source: `r/${sub}`,
      category: 'osint_live',
      streamSource: 'reddit',
      publishedAt,
      url,
      ...(loc
        ? {
            matchedLat: loc.lat,
            matchedLon: loc.lon,
            matchedLocation: loc.name,
          }
        : {}),
    });
  }
  return out.slice(0, 14);
}

export async function fetchRedditOsintNews(): Promise<NewsItem[]> {
  const redditUa = 'nodejs:com.worldmonitor.osint:v1.0.0';
  const collected: NewsItem[] = [];

  for (const target of REDDIT_DIRECT_URLS) {
    try {
      const json = await fetchJsonWithTimeout<{
        data?: { children?: Array<{ data?: RawRedditPost }> };
      }>(target.url, {
        timeoutMs: 5_000,
        retries: 0,
        userAgent: redditUa,
      });
      const rows = (json?.data?.children ?? [])
        .map((c) => c.data)
        .filter((d): d is RawRedditPost => Boolean(d));
      collected.push(...normalizeRedditPosts(rows, target.sub));
    } catch {
      // Fallback below if direct Reddit blocks cloud/datacenter IP
    }
  }

  if (collected.length === 0) {
    try {
      const mirror = await fetchJsonWithTimeout<{ data?: RawRedditPost[] }>(
        ARCTIC_SHIFT_WORLDNEWS_URL,
        {
          timeoutMs: 7_000,
          retries: 0,
          userAgent: NAMED_APP_UA,
        },
      );
      if (Array.isArray(mirror?.data)) {
        collected.push(...normalizeRedditPosts(mirror.data, 'worldnews'));
      }
    } catch {
      // Ignore fallback miss
    }
  }

  return globalViTranslator.enrichNewsItems(collected.slice(0, 14));
}

export interface RawBlueskyExternalEmbed {
  uri?: string;
  title?: string;
  description?: string;
}

export interface RawBlueskyFeedPost {
  uri?: string;
  author?: {
    handle?: string;
    displayName?: string;
  };
  record?: {
    text?: string;
    createdAt?: string;
    reply?: unknown;
    embed?: {
      external?: RawBlueskyExternalEmbed;
    };
  };
  embed?: {
    external?: RawBlueskyExternalEmbed;
    media?: {
      external?: RawBlueskyExternalEmbed;
    };
  };
}

function clampBlueskyHeadline(text: string, maxChars = 180): string {
  const clean = text.replace(/\s+/g, ' ').trim();
  if (clean.length <= maxChars) return clean;
  const sliced = clean.slice(0, maxChars);
  const wordBoundary = sliced.replace(/\s+\S*$/, '').trim();
  return `${wordBoundary.length >= 20 ? wordBoundary : sliced.trim()}…`;
}

function extractBlueskyRecordHeadline(rawText: string): string {
  const lines = rawText
    .split(/\r?\n/)
    .map((l) => decodeHtmlEntities(l).replace(/\s*https?:\/\/\S+\s*/gi, ' ').replace(/\s+/g, ' ').trim())
    .filter((l) => l.length > 0);
  const firstLine = lines[0] ?? '';
  if (!firstLine) return '';
  const sentenceMatch = /^(.{24,180}?[.!?])(?:\s+[A-ZÀ-Ỹ"“']|$)/u.exec(firstLine);
  const candidate = sentenceMatch ? sentenceMatch[1].trim() : firstLine;
  return clampBlueskyHeadline(candidate, 180);
}

export function normalizeBlueskyAuthorFeed(
  payload: unknown,
  defaultHandle = '',
): NewsItem[] {
  const feed = Array.isArray((payload as { feed?: unknown[] })?.feed)
    ? ((payload as { feed: Array<{ post?: RawBlueskyFeedPost }> }).feed)
    : [];
  const out: NewsItem[] = [];

  for (const entry of feed) {
    const post = entry?.post;
    if (!post || post.record?.reply) continue;

    const handle = (post.author?.handle ?? defaultHandle).trim().toLowerCase();
    const displayName = decodeHtmlEntities(post.author?.displayName ?? '').trim() || handle;
    const rkey =
      typeof post.uri === 'string'
        ? post.uri.split('/').filter(Boolean).pop()?.trim() ?? ''
        : '';

    const external =
      post.embed?.external ?? post.embed?.media?.external ?? post.record?.embed?.external;
    const extTitle = decodeHtmlEntities(external?.title ?? '').replace(/\s+/g, ' ').trim();

    let title = '';
    if (extTitle.length >= 15) {
      title = clampBlueskyHeadline(extTitle, 180);
    } else {
      const recordHeadline = extractBlueskyRecordHeadline(post.record?.text ?? '');
      if (recordHeadline.length < 20) continue;
      title = recordHeadline;
    }

    const externalUrl = sanitizeHttpUrl(external?.uri);
    const fallbackUrl =
      handle &&
      rkey &&
      /^[a-z0-9.-]+$/i.test(handle) &&
      /^[a-z0-9._-]+$/i.test(rkey)
        ? sanitizeHttpUrl(`https://bsky.app/profile/${handle}/post/${rkey}`)
        : undefined;
    const url = externalUrl ?? fallbackUrl;
    if (!url) continue;

    const parsedCreatedAt = post.record?.createdAt ? Date.parse(post.record.createdAt) : NaN;
    const publishedAt =
      Number.isFinite(parsedCreatedAt) && parsedCreatedAt > 0 ? parsedCreatedAt : Date.now();
    const category =
      handle === 'bloomberg.com' || handle === 'ft.com'
        ? 'finance'
        : handle === 'simonwillison.net'
          ? 'tech'
          : 'osint_live';
    const loc = matchGeoLocation(title);

    out.push({
      id: `bluesky:${handle || 'feed'}:${rkey || url}`,
      title,
      source: `Bluesky · ${displayName || 'OSINT'}`,
      category,
      streamSource: 'bluesky',
      publishedAt,
      url,
      ...(loc
        ? {
            matchedLat: loc.lat,
            matchedLon: loc.lon,
            matchedLocation: loc.name,
          }
        : {}),
    });
  }

  return out;
}

export async function fetchBlueskyOsintNews(): Promise<NewsItem[]> {
  const perActor = await Promise.all(
    BLUESKY_CURATED_ACTORS.map((actor) =>
      fetchJsonWithTimeout<unknown>(BLUESKY_AUTHOR_FEED_URL(actor), {
        timeoutMs: 6_000,
        retries: 0,
        userAgent: NAMED_APP_UA,
      })
        .then((json) => normalizeBlueskyAuthorFeed(json, actor))
        .catch(() => [] as NewsItem[]),
    ),
  );
  const collected = perActor.flat();
  if (collected.length === 0) return [];
  return globalViTranslator.enrichNewsItems(collected);
}

export class UnifiedNewsStreamService {
  private wikiAbort: AbortController | null = null;
  private wikiReconnectTimer: ReturnType<typeof setTimeout> | null = null;
  private flushTimer: ReturnType<typeof setInterval> | null = null;
  private pollTimer: ReturnType<typeof setInterval> | null = null;
  private judgeTimer: ReturnType<typeof setInterval> | null = null;
  private stopped = false;

  private wikiConnected = false;

  private readonly wikiDetector = new WikimediaBurstDetector({ burstThreshold: 3, windowMs: 180_000 });
  private readonly itemsById = new Map<string, NewsItem>();
  private readonly seenFingerprints = new Set<string>();
  private pendingLiveQueue: NewsItem[] = [];
  private cachedUnified: NewsItem[] | null = null;
  private cachedVerdictVersion = -1;
  private cachedUnifiedAt = 0;

  constructor(
    private readonly hub: RealtimeHub,
    private readonly store: SnapshotStore,
  ) {}

  start(): void {
    this.stopped = false;
    const cachedRss = this.store.get<NewsItem[]>('rss-news');
    if (cachedRss && cachedRss.length > 0) {
      this.ingestBatchItems(cachedRss, false);
    }
    void this.connectWikimediaSse();
    void this.pollSideFeeds();

    // Flush queued real-time Wikimedia burst items every 4 seconds (batch-translating to Vietnamese)
    this.flushTimer = setInterval(() => {
      void this.flushPendingLiveItems();
    }, 4_000);
    if (typeof this.flushTimer.unref === 'function') this.flushTimer.unref();

    // Have the model judge the headlines currently on screen, newest first. Slightly over a
    // minute, so timer jitter never lands inside the one-call-a-minute gap.
    this.judgeTimer = setInterval(() => {
      void judgeTitles('news', this.getUnifiedNews().map((item) => item.title));
    }, 65_000);
    if (typeof this.judgeTimer.unref === 'function') this.judgeTimer.unref();

    // Poll Hacker News Firebase + Reddit every 4 minutes
    this.pollTimer = setInterval(() => {
      void this.pollSideFeeds();
    }, 240_000);
    if (typeof this.pollTimer.unref === 'function') this.pollTimer.unref();
  }

  stop(): void {
    this.stopped = true;
    this.wikiConnected = false;
    if (this.wikiReconnectTimer) clearTimeout(this.wikiReconnectTimer);
    if (this.flushTimer) clearInterval(this.flushTimer);
    if (this.pollTimer) clearInterval(this.pollTimer);
    if (this.judgeTimer) clearInterval(this.judgeTimer);
    this.wikiReconnectTimer = null;
    this.flushTimer = null;
    this.pollTimer = null;
    this.judgeTimer = null;
    this.wikiAbort?.abort();
    this.wikiAbort = null;
  }

  ingestBatchItems(items: readonly NewsItem[], broadcastNew = false): NewsItem[] {
    const newlyAdded: NewsItem[] = [];
    let mutated = false;
    for (const raw of items) {
      // Titles cached before double-encoded entities were decoded still carry them.
      const decode = (text: string) => (/&(#\w+|[a-zA-Z]+);/.test(text) ? decodeHtmlEntities(text) : text);
      const item = { ...raw, title: decode(raw.title), ...(raw.titleVi ? { titleVi: decode(raw.titleVi) } : {}) };
      // Purge legacy Phase 1 Jetstream firehose items (`bsky:did:...`) from disk cache
      if (item.id.startsWith('bsky:')) {
        continue;
      }
      // Wikipedia items cached before the crisis-topic rule.
      if (item.streamSource === 'wikimedia' && !WIKI_CRISIS_RE.test(item.title)) continue;
      if (!isRelevantNews(item)) continue;
      // A date well in the future is a parsing error (e.g. cached from a zone-less feed); wait for a good copy.
      if (item.publishedAt > Date.now() + 10 * 60_000) continue;
      const urlFp = this.fingerprint(item);
      const incomingPrep = prepareHeadlineForDedup(item.title);
      const titleKey = incomingPrep.key;
      const titleFp = titleKey.length >= 20 ? `title:${titleKey}` : '';
      let matchedExisting: NewsItem | undefined = this.itemsById.get(item.id);
      if (!matchedExisting) {
        for (const existing of this.itemsById.values()) {
          if (
            this.fingerprint(existing) === urlFp ||
            arePreparedHeadlinesSameStory(
              prepareHeadlineForDedup(existing.title),
              existing.publishedAt,
              incomingPrep,
              item.publishedAt,
            )
          ) {
            matchedExisting = existing;
            break;
          }
        }
      }
      const sanitizedItem: NewsItem = {
        ...item,
        title: sanitizeSeaSovereigntyText(item.title),
        ...(item.titleVi ? { titleVi: sanitizeSeaSovereigntyText(item.titleVi) } : {}),
        ...(item.matchedLocation
          ? { matchedLocation: sanitizeSeaSovereigntyText(item.matchedLocation) }
          : {}),
      };
      if (matchedExisting) {
        const merged = mergeCorroboratedNewsItem(matchedExisting, sanitizedItem);
        if (merged.id !== matchedExisting.id) {
          this.itemsById.delete(matchedExisting.id);
        }
        this.itemsById.set(merged.id, merged);
        mutated = true;
        continue;
      }
      if (this.seenFingerprints.has(urlFp) || (titleFp && this.seenFingerprints.has(titleFp))) {
        continue;
      }
      this.seenFingerprints.add(urlFp);
      if (titleFp) this.seenFingerprints.add(titleFp);
      this.itemsById.set(sanitizedItem.id, sanitizedItem);
      newlyAdded.push(sanitizedItem);
      mutated = true;
    }

    if (mutated) {
      this.cachedUnified = null;
    }

    if (this.seenFingerprints.size > 3_000) {
      const keep = [...this.seenFingerprints].slice(-1_500);
      this.seenFingerprints.clear();
      for (const k of keep) this.seenFingerprints.add(k);
    }

    this.pruneToLimit(240);

    if (broadcastNew && newlyAdded.length > 0) {
      this.hub.publish({
        type: 'news_prepend',
        items: newlyAdded.slice(0, 18),
        stats: this.getStats(),
        ts: Date.now(),
      });
    }

    return newlyAdded;
  }

  getUnifiedNews(): NewsItem[] {
    if (this.itemsById.size === 0) {
      const cached = this.store.get<NewsItem[]>('rss-news');
      if (cached && cached.length > 0) {
        this.ingestBatchItems(cached, false);
      }
    }
    const now = Date.now();
    const verdictVer = getVerdictsVersion();
    if (
      this.cachedUnified !== null &&
      this.cachedVerdictVersion === verdictVer &&
      now - this.cachedUnifiedAt < 60_000
    ) {
      return [...this.cachedUnified];
    }
    const relevant = [...this.itemsById.values()]
      .filter(isRelevantNews)
      .sort((a, b) => b.publishedAt - a.publishedAt);
    // Second pass: word weights change once duplicates are folded, which brings close pairs together.
    const clustered = clusterSameEvent(clusterSameEvent(relevant)).slice(0, 200);
    this.cachedUnified = clustered;
    this.cachedVerdictVersion = verdictVer;
    this.cachedUnifiedAt = now;
    return [...clustered];
  }

  getStats(): NewsStreamStats {
    let wikimediaCount = 0;
    let hnCount = 0;
    let blueskyCount = 0;
    let redditCount = 0;
    let rssCount = 0;

    for (const item of this.itemsById.values()) {
      switch (item.streamSource) {
        case 'wikimedia':
          wikimediaCount += 1;
          break;
        case 'hackernews':
          hnCount += 1;
          break;
        case 'bluesky':
          blueskyCount += 1;
          break;
        case 'reddit':
          redditCount += 1;
          break;
        default:
          rssCount += 1;
          break;
      }
    }

    return {
      wikimediaConnected: this.wikiConnected,
      wikimediaCount,
      hnCount,
      blueskyCount,
      redditCount,
      rssCount,
    };
  }

  private async pollSideFeeds(): Promise<void> {
    if (this.stopped) return;
    // Hacker News is tech content: the tech-cyber collector already carries it, with relevance judging.
    const [bskyRes, redditRes] = await Promise.allSettled([
      fetchBlueskyOsintNews(),
      fetchRedditOsintNews(),
    ]);

    const combined: NewsItem[] = [];
    if (bskyRes.status === 'fulfilled') combined.push(...bskyRes.value);
    if (redditRes.status === 'fulfilled') combined.push(...redditRes.value);

    if (combined.length > 0) {
      this.ingestBatchItems(combined, true);
    }
  }

  private async flushPendingLiveItems(): Promise<void> {
    if (this.stopped || this.pendingLiveQueue.length === 0) return;
    const batch = this.pendingLiveQueue.splice(0, 8);
    try {
      const translated = await globalViTranslator.enrichNewsItems(batch);
      this.ingestBatchItems(translated, true);
    } catch {
      this.ingestBatchItems(batch, true);
    }
  }

  private async connectWikimediaSse(): Promise<void> {
    if (this.stopped) return;
    if (this.wikiReconnectTimer) {
      clearTimeout(this.wikiReconnectTimer);
      this.wikiReconnectTimer = null;
    }
    const ctrl = new AbortController();
    this.wikiAbort = ctrl;
    let inactivityTimer: ReturnType<typeof setTimeout> | null = null;
    const armWatchdog = () => {
      if (inactivityTimer) clearTimeout(inactivityTimer);
      inactivityTimer = setTimeout(() => ctrl.abort(), 45_000);
      if (typeof inactivityTimer.unref === 'function') inactivityTimer.unref();
    };

    try {
      armWatchdog();
      const res = await fetch(WIKIMEDIA_RECENTCHANGE_SSE, {
        headers: {
          'User-Agent': NAMED_APP_UA,
          Accept: 'text/event-stream',
        },
        signal: ctrl.signal,
      });

      if (!res.ok || !res.body) {
        throw new Error(`Wikimedia SSE HTTP ${res.status}`);
      }

      this.wikiConnected = true;
      const reader = res.body.getReader();
      const decoder = new TextDecoder();
      let buffer = '';

      while (!this.stopped) {
        armWatchdog();
        const { done, value } = await reader.read();
        if (done) break;
        buffer += decoder.decode(value, { stream: true });
        if (buffer.length > 512_000) {
          buffer = buffer.slice(-64_000);
        }

        let newlineIdx = buffer.indexOf('\n');
        while (newlineIdx !== -1) {
          const line = buffer.slice(0, newlineIdx).trim();
          buffer = buffer.slice(newlineIdx + 1);
          newlineIdx = buffer.indexOf('\n');

          if (!line.startsWith('data:')) continue;
          const jsonStr = line.slice(5).trim();
          if (!jsonStr) continue;

          try {
            const parsed = JSON.parse(jsonStr) as WikimediaRecentChangeEvent;
            const burstItem = this.wikiDetector.ingestEvent(parsed, Date.now());
            if (burstItem && this.pendingLiveQueue.length < 16) {
              this.pendingLiveQueue.push(burstItem);
            }
          } catch {
            // Skip partial/malformed SSE line
          }
        }
      }
    } catch {
      // Reconnect below
    } finally {
      if (inactivityTimer) clearTimeout(inactivityTimer);
      this.wikiConnected = false;
      if (!this.stopped) {
        this.wikiReconnectTimer = setTimeout(() => {
          void this.connectWikimediaSse();
        }, 6_000);
        if (typeof this.wikiReconnectTimer.unref === 'function') this.wikiReconnectTimer.unref();
      }
    }
  }

  private fingerprint(item: NewsItem): string {
    return `url:${canonicalizeNewsUrl(item.url)}`;
  }

  private pruneToLimit(maxItems: number): void {
    if (this.itemsById.size <= maxItems) return;
    const sorted = [...this.itemsById.values()].sort((a, b) => b.publishedAt - a.publishedAt);
    this.itemsById.clear();
    for (const item of sorted.slice(0, maxItems)) {
      this.itemsById.set(item.id, item);
    }
  }
}
