import type { GeoPointFeature, NewsItem, NewsStreamStats } from '@shared/types';
import {
  areSameNewsStory,
  canonicalizeNewsUrl,
  decodeHtmlEntities,
  matchGeoLocation,
  mergeCorroboratedNewsItem,
  normalizeNewsHeadlineKey,
} from '../collectors/polymarket-news';
import type { SnapshotStore } from '../cache/snapshot-store';
import { NAMED_APP_UA, fetchJsonWithTimeout } from '../lib/http';
import { globalViTranslator } from '../lib/translator';
import type { RealtimeHub } from './hub';

const WIKIMEDIA_RECENTCHANGE_SSE = 'https://stream.wikimedia.org/v2/stream/recentchange';
const HN_TOPSTORIES_URL = 'https://hacker-news.firebaseio.com/v0/topstories.json';
const HN_ITEM_URL = (id: number) => `https://hacker-news.firebaseio.com/v0/item/${id}.json`;
const SNAPI_ARTICLES_URL = 'https://api.spaceflightnewsapi.net/v4/articles/?limit=12';
const REDDIT_DIRECT_URLS = [
  { sub: 'worldnews', url: 'https://www.reddit.com/r/worldnews/new.json?limit=10' },
  { sub: 'geopolitics', url: 'https://www.reddit.com/r/geopolitics/hot.json?limit=8' },
];
const ARCTIC_SHIFT_WORLDNEWS_URL =
  'https://arctic-shift.photon-reddit.com/api/posts/search?subreddit=worldnews&limit=12&sort=desc';
const GDELT_DOC_ARTLIST_URL =
  'https://api.gdeltproject.org/api/v2/doc/doc?query=(conflict%20OR%20military%20OR%20maritime%20OR%20vietnam%20OR%20tariff%20OR%20earthquake)%20sourcelang:eng&mode=ArtList&maxrecords=24&format=json&timespan=6h';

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

const WIKI_CRISIS_RE =
  /\b(earthquake|tsunami|typhoon|cyclone|hurricane|explosion|airstrike|missile|coup|assassination|invasion|martial law|plane crash|shipwreck|wildfire|volcano|động đất|sóng thần|bão|biển đông|xung đột|khẩn cấp)\b/i;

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
    }

    const combinedText = `${title} ${ev.comment ?? ''}`;
    const isCrisisKeyword = WIKI_CRISIS_RE.test(combinedText);
    const requiredEdits = isCrisisKeyword ? Math.max(2, this.burstThreshold - 1) : this.burstThreshold;

    if (bucket.edits < requiredEdits) return null;
    if (bucket.lastEmittedMs > 0 && now - bucket.lastEmittedMs < this.cooldownMs) return null;

    bucket.lastEmittedMs = now;

    const langTag = wiki.replace('wiki', '').toUpperCase();
    const articleUrl =
      ev.meta?.uri ||
      `https://${wiki.replace('wiki', '')}.wikipedia.org/wiki/${encodeURIComponent(title.replace(/ /g, '_'))}`;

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

    const url =
      item.url && item.url.startsWith('http')
        ? item.url
        : `https://news.ycombinator.com/item?id=${id}`;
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

export interface GdeltDocApiPayload {
  articles?: Array<{
    url?: string;
    title?: string;
    seendate?: string;
    domain?: string;
    sourcecountry?: string;
  }>;
}

function parseGdeltSeenDate(seen?: string, fallback = Date.now()): number {
  if (!seen) return fallback;
  // Format: 20261121T183000Z
  const m = /^(\d{4})(\d{2})(\d{2})T(\d{2})(\d{2})(\d{2})Z$/.exec(seen.trim());
  if (!m) return fallback;
  const iso = `${m[1]}-${m[2]}-${m[3]}T${m[4]}:${m[5]}:${m[6]}Z`;
  const ts = Date.parse(iso);
  return Number.isFinite(ts) ? ts : fallback;
}

export function normalizeGdeltDocArticles(
  payload: GdeltDocApiPayload,
  fallbackNow = Date.now(),
): NewsItem[] {
  const list = payload?.articles;
  if (!Array.isArray(list)) return [];

  const out: NewsItem[] = [];
  const seenUrls = new Set<string>();

  for (const art of list) {
    const title = decodeHtmlEntities(art.title ?? '').trim();
    const url = (art.url ?? '').trim();
    if (!title || title.length < 15 || !url.startsWith('http')) continue;
    if (seenUrls.has(url)) continue;
    seenUrls.add(url);

    const domain = (art.domain ?? 'GDELT').replace(/^www\./, '');
    const publishedAt = parseGdeltSeenDate(art.seendate, fallbackNow);
    const loc = matchGeoLocation(`${title} ${art.sourcecountry ?? ''}`);

    out.push({
      id: `gdelt-doc:${url}`,
      title,
      source: `GDELT · ${domain}`,
      category: 'osint_live',
      streamSource: 'gdelt',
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

  return out.slice(0, 22);
}

export async function fetchGdeltDocNews(): Promise<NewsItem[]> {
  try {
    const payload = await fetchJsonWithTimeout<GdeltDocApiPayload>(GDELT_DOC_ARTLIST_URL, {
      timeoutMs: 9_000,
      retries: 0,
      userAgent: NAMED_APP_UA,
    });
    const normalized = normalizeGdeltDocArticles(payload);
    return globalViTranslator.enrichNewsItems(normalized);
  } catch {
    return [];
  }
}

export interface SnapiPayload {
  results?: Array<{
    id?: number | string;
    title?: string;
    url?: string;
    news_site?: string;
    published_at?: string;
  }>;
}

export function normalizeSnapiArticles(payload: SnapiPayload, fallbackNow = Date.now()): NewsItem[] {
  const list = payload?.results;
  if (!Array.isArray(list)) return [];

  const out: NewsItem[] = [];
  for (const row of list) {
    const title = decodeHtmlEntities(row?.title ?? '').trim();
    const url = (row?.url ?? '').trim();
    if (!title || !url.startsWith('http')) continue;
    const parsedTs = row?.published_at ? Date.parse(row.published_at) : Number.NaN;
    const publishedAt = Number.isFinite(parsedTs) ? parsedTs : fallbackNow;
    const site = (row?.news_site ?? 'Spaceflight').trim();
    const loc = matchGeoLocation(title);

    out.push({
      id: `snapi:${row.id ?? url}`,
      title,
      source: `SNAPI · ${site}`,
      category: 'osint_live',
      streamSource: 'snapi',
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

export async function fetchSpaceflightNews(): Promise<NewsItem[]> {
  try {
    const payload = await fetchJsonWithTimeout<SnapiPayload>(SNAPI_ARTICLES_URL, {
      timeoutMs: 8_000,
      retries: 0,
      userAgent: NAMED_APP_UA,
    });
    const normalized = normalizeSnapiArticles(payload);
    return globalViTranslator.enrichNewsItems(normalized);
  } catch {
    return [];
  }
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
    const externalUrl = post.url && post.url.startsWith('http') ? post.url : '';
    const permalinkUrl = post.permalink
      ? `https://www.reddit.com${post.permalink}`
      : externalUrl;
    const url = externalUrl || permalinkUrl;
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

export class UnifiedNewsStreamService {
  private wikiAbort: AbortController | null = null;
  private wikiReconnectTimer: ReturnType<typeof setTimeout> | null = null;
  private flushTimer: ReturnType<typeof setInterval> | null = null;
  private pollTimer: ReturnType<typeof setInterval> | null = null;
  private stopped = false;

  private wikiConnected = false;

  private readonly wikiDetector = new WikimediaBurstDetector({ burstThreshold: 3, windowMs: 180_000 });
  private readonly itemsById = new Map<string, NewsItem>();
  private readonly seenFingerprints = new Set<string>();
  private pendingLiveQueue: NewsItem[] = [];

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
    const cachedGdelt = this.store.get<GeoPointFeature[]>('geopolitics-gdelt');
    if (cachedGdelt && cachedGdelt.length > 0) {
      void this.ingestGdeltGeoFeatures(cachedGdelt);
    }
    void this.connectWikimediaSse();
    void this.pollHnAndGdelt();

    // Flush queued real-time Wikimedia burst items every 4 seconds (batch-translating to Vietnamese)
    this.flushTimer = setInterval(() => {
      void this.flushPendingLiveItems();
    }, 4_000);
    if (typeof this.flushTimer.unref === 'function') this.flushTimer.unref();

    // Poll Hacker News Firebase + GDELT DOC 2.0 + Reddit + SNAPI every 4 minutes
    this.pollTimer = setInterval(() => {
      void this.pollHnAndGdelt();
    }, 240_000);
    if (typeof this.pollTimer.unref === 'function') this.pollTimer.unref();
  }

  stop(): void {
    this.stopped = true;
    this.wikiConnected = false;
    if (this.wikiReconnectTimer) clearTimeout(this.wikiReconnectTimer);
    if (this.flushTimer) clearInterval(this.flushTimer);
    if (this.pollTimer) clearInterval(this.pollTimer);
    this.wikiAbort?.abort();
    this.wikiAbort = null;
  }

  ingestBatchItems(items: readonly NewsItem[], broadcastNew = false): NewsItem[] {
    const newlyAdded: NewsItem[] = [];
    for (const raw of items) {
      // Titles cached before double-encoded entities were decoded still carry them.
      const decode = (text: string) => (/&(#\w+|[a-zA-Z]+);/.test(text) ? decodeHtmlEntities(text) : text);
      const item = { ...raw, title: decode(raw.title), ...(raw.titleVi ? { titleVi: decode(raw.titleVi) } : {}) };
      // Purge any legacy Bluesky items from disk cache
      if (item.id.startsWith('bsky:') || (item as { streamSource?: string }).streamSource === 'bluesky') {
        continue;
      }
      // A date well in the future is a parsing error (e.g. cached from a zone-less feed); wait for a good copy.
      if (item.publishedAt > Date.now() + 10 * 60_000) continue;
      const urlFp = this.fingerprint(item);
      const titleKey = normalizeNewsHeadlineKey(item.title);
      const titleFp = titleKey.length >= 20 ? `title:${titleKey}` : '';
      let matchedExisting: NewsItem | undefined = this.itemsById.get(item.id);
      if (!matchedExisting) {
        for (const existing of this.itemsById.values()) {
          if (
            this.fingerprint(existing) === urlFp ||
            areSameNewsStory(existing.title, existing.publishedAt, item.title, item.publishedAt)
          ) {
            matchedExisting = existing;
            break;
          }
        }
      }
      if (matchedExisting) {
        const merged = mergeCorroboratedNewsItem(matchedExisting, item);
        if (merged.id !== matchedExisting.id) {
          this.itemsById.delete(matchedExisting.id);
        }
        this.itemsById.set(merged.id, merged);
        continue;
      }
      if (this.seenFingerprints.has(urlFp) || (titleFp && this.seenFingerprints.has(titleFp))) {
        continue;
      }
      this.seenFingerprints.add(urlFp);
      if (titleFp) this.seenFingerprints.add(titleFp);
      this.itemsById.set(item.id, item);
      newlyAdded.push(item);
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

  async ingestGdeltGeoFeatures(features: readonly GeoPointFeature[]): Promise<void> {
    if (this.stopped || features.length === 0) return;
    const candidates: NewsItem[] = [];
    for (const f of features.slice(0, 16)) {
      if (!f.url || !f.url.startsWith('http')) continue;
      let domain = 'GDELT';
      try {
        domain = new URL(f.url).hostname.replace(/^www\./, '');
      } catch {
        // Keep default
      }
      const rawHeadline = f.subtitle ? `${f.title} — ${f.subtitle}` : f.title;
      candidates.push({
        id: `gdelt-geo:${f.id}`,
        title: rawHeadline,
        source: `GDELT · ${domain}`,
        category: 'osint_live',
        streamSource: 'gdelt',
        publishedAt: f.timestamp || Date.now(),
        url: f.url,
        matchedLat: f.lat,
        matchedLon: f.lon,
        matchedLocation: f.title.split('—')[0].trim().slice(0, 42),
      });
    }
    if (candidates.length === 0) return;
    const translated = await globalViTranslator.enrichNewsItems(candidates);
    this.ingestBatchItems(translated, true);
  }

  getUnifiedNews(): NewsItem[] {
    if (this.itemsById.size === 0) {
      const cached = this.store.get<NewsItem[]>('rss-news');
      if (cached && cached.length > 0) {
        this.ingestBatchItems(cached, false);
      }
    }
    return [...this.itemsById.values()]
      .sort((a, b) => b.publishedAt - a.publishedAt)
      .slice(0, 200);
  }

  getStats(): NewsStreamStats {
    let wikimediaCount = 0;
    let gdeltCount = 0;
    let hnCount = 0;
    let redditCount = 0;
    let snapiCount = 0;
    let rssCount = 0;

    for (const item of this.itemsById.values()) {
      switch (item.streamSource) {
        case 'wikimedia':
          wikimediaCount += 1;
          break;
        case 'gdelt':
          gdeltCount += 1;
          break;
        case 'hackernews':
          hnCount += 1;
          break;
        case 'reddit':
          redditCount += 1;
          break;
        case 'snapi':
          snapiCount += 1;
          break;
        default:
          rssCount += 1;
          break;
      }
    }

    return {
      wikimediaConnected: this.wikiConnected,
      wikimediaCount,
      gdeltCount,
      hnCount,
      redditCount,
      snapiCount,
      rssCount,
    };
  }

  private async pollHnAndGdelt(): Promise<void> {
    if (this.stopped) return;
    const [hnRes, gdeltRes, snapiRes, redditRes] = await Promise.allSettled([
      fetchHackerNewsTop(),
      fetchGdeltDocNews(),
      fetchSpaceflightNews(),
      fetchRedditOsintNews(),
    ]);

    const combined: NewsItem[] = [];
    if (hnRes.status === 'fulfilled') combined.push(...hnRes.value);
    if (gdeltRes.status === 'fulfilled') combined.push(...gdeltRes.value);
    if (snapiRes.status === 'fulfilled') combined.push(...snapiRes.value);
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
    const ctrl = new AbortController();
    this.wikiAbort = ctrl;

    try {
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
        const { done, value } = await reader.read();
        if (done) break;
        buffer += decoder.decode(value, { stream: true });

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
