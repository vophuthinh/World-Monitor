import { parseFeedDate } from '../lib/feed-date';
import { XMLParser } from 'fast-xml-parser';
import { selectTopHotPolymarket } from '@shared/intelligence';
import { sanitizeSeaSovereigntyText } from '@shared/registries/vietnam-sovereignty';
import type { NewsCategory, NewsItem, PredictionCategory, PredictionItem } from '@shared/types';
import { DEFAULT_BROWSER_UA, NAMED_APP_UA, fetchJsonWithTimeout, fetchTextWithTimeout, sanitizeHttpUrl } from '../lib/http';
import { globalViTranslator, isLikelyVietnamese } from '../lib/translator';
import {
  areSameNewsStory,
  canonicalizeNewsUrl,
  decodeHtmlEntities,
  deduplicateNewsItems,
  extractOutletRootName,
  mergeCorroboratedNewsItem,
  normalizeNewsHeadlineKey,
  truncateLargeRssOrAtomXml,
} from './news/dedup';
import {
  CURATED_RSS_FEEDS,
  type FeedDefinition,
  GEO_GAZETTEER,
  type GeoKeywordRule,
  matchGeoLocation,
} from './news/feeds';
import { fetchCurrents } from './news/currents';
import { fetchGnews } from './news/gnews';
import { fetchGuardian } from './news/guardian';
import { fetchRapidGnews } from './news/rapidapi-gnews';
import { fetchOpenWebNinja } from './news/openwebninja';
import { fetchWorldNews } from './news/worldnews';
import { fetchNewsapi } from './news/newsapi';
import { fetchNewsdata } from './news/newsdata';

export {
  CURATED_RSS_FEEDS,
  type FeedDefinition,
  GEO_GAZETTEER,
  type GeoKeywordRule,
  areSameNewsStory,
  canonicalizeNewsUrl,
  decodeHtmlEntities,
  deduplicateNewsItems,
  extractOutletRootName,
  matchGeoLocation,
  mergeCorroboratedNewsItem,
  normalizeNewsHeadlineKey,
  selectTopHotPolymarket,
  truncateLargeRssOrAtomXml,
};

const POLYMARKET_EVENTS_URL =
  'https://gamma-api.polymarket.com/events?active=true&closed=false&order=volume24hr&ascending=false&limit=80';
const POLYMARKET_ECONOMY_URL =
  'https://gamma-api.polymarket.com/events?active=true&closed=false&tag_slug=economy&order=volume24hr&ascending=false&limit=18';

export interface RawPolymarketMarket {
  question?: string;
  groupItemTitle?: string;
  closed?: boolean;
  active?: boolean;
  outcomes?: string | string[];
  outcomePrices?: string | number[];
  volume?: string | number;
  volume24hr?: string | number;
  liquidity?: string | number;
  oneDayPriceChange?: string | number;
  clobTokenIds?: string | string[];
}

export interface RawPolymarketEvent {
  id?: string | number;
  slug?: string;
  title?: string;
  volume?: string | number;
  volume24hr?: string | number;
  liquidity?: string | number;
  endDate?: string;
  tags?: Array<{ label?: string; slug?: string }>;
  markets?: RawPolymarketMarket[];
}

function parseArrayField(raw?: string | unknown[]): unknown[] | null {
  if (!raw) return null;
  if (Array.isArray(raw)) return raw;
  if (typeof raw === 'string') {
    try {
      const parsed = JSON.parse(raw) as unknown;
      if (Array.isArray(parsed)) return parsed;
    } catch {
      return null;
    }
  }
  return null;
}

function resolvePrimaryOutcomeSlot(outcomesRaw?: string | string[]): {
  index: number;
  nonBinaryOutcomeLabel?: string;
} {
  const arr = parseArrayField(outcomesRaw);
  if (!arr || arr.length === 0) return { index: 0 };
  const labels = arr.map((v) => String(v ?? '').trim());
  const yesIdx = labels.findIndex((l) => l.toLowerCase() === 'yes');
  if (yesIdx >= 0) {
    return { index: yesIdx };
  }
  const firstLabel = labels[0] ?? '';
  return {
    index: 0,
    ...(firstLabel && !/^(?:yes|no)$/i.test(firstLabel) ? { nonBinaryOutcomeLabel: firstLabel } : {}),
  };
}

function parseOutcomePercentAt(rawPrices?: string | number[], index = 0): number | null {
  const arr = parseArrayField(rawPrices);
  if (!arr || index < 0 || index >= arr.length) return null;
  const val = Number(arr[index]);
  if (!Number.isFinite(val) || val < 0 || val > 1.0001) return null;
  return Math.round(val * 100);
}

function classifyPredictionCategory(title: string, tags: string): PredictionCategory {
  const text = `${title} ${tags}`.toLowerCase();
  if (
    /\b(bitcoin|btc|ethereum|eth|solana|crypto|token|defi|openai|gpt|claude|gemini|apple|nvidia|tesla|ai\b|artificial intelligence|spacex|tiktok)\b/.test(
      text,
    )
  ) {
    return 'crypto_tech';
  }
  if (
    /\b(fed\b|interest rate|fomc|inflation|cpi|recession|gdp|tariff|s&p|nasdaq|treasury|oil\b|gold\b|dollar|bank of japan|ecb)\b/.test(
      text,
    )
  ) {
    return 'finance';
  }
  return 'geopolitics';
}

function isSportsNoise(title: string, tags: string): boolean {
  const text = `${title} ${tags}`.toLowerCase();
  if (/\b(sports|soccer|basketball|esports|mma|baseball|hockey|football|tennis)\b/.test(tags.toLowerCase())) {
    return true;
  }
  return /\b(nba|nfl|mlb|nhl|premier league|champions league|la liga|serie a|bundesliga|ligue 1|ufc|formula 1|super bowl|world series|stanley cup|fifa|tennis|golf|esports|valorant|counter-strike|oscars|grammy|gta vi|mrbeast|kardashian|taylor swift|box office|aliens?\b|ufo|extraterrestrial|jesus|christ return|tweet|tweets|2028 presidential|democratic presidential nominee|republican presidential nominee|governor|mayor)\b|\bvs\.\s|\b(o\/u|moneyline|spread)\b|\b(fc|cf)\b/.test(
    text,
  );
}

const HIGH_SIGNAL_MACRO_GEO_RE =
  /\b(fed\b|interest rate|fomc|recession|inflation|cpi|gdp|tariff|trade deal|oil\b|crude|gold\b|ceasefire|ukraine|russia|iran|israel|gaza|china|taiwan|north korea|hormuz|red sea|nato|nuclear|sanction|central bank|ecb|boj)\b/i;

function parseClobTokenIdAt(raw?: string | string[], index = 0): string | undefined {
  const arr = parseArrayField(raw);
  if (!arr || index < 0 || index >= arr.length) return undefined;
  const token = String(arr[index] ?? '').trim();
  return token || undefined;
}

function selectBestOpenSubMarket(markets?: RawPolymarketMarket[]): {
  market?: RawPolymarketMarket;
  yesPercent: number;
  outcomeLabel?: string;
  change24hPct?: number;
  clobTokenId?: string;
} {
  if (!markets || markets.length === 0) {
    return { yesPercent: 50 };
  }

  const openMarkets = markets.filter((m) => !m.closed && m.active !== false);
  const pool = openMarkets.length > 0 ? openMarkets : markets;

  if (pool.length === 1) {
    const m = pool[0];
    const slot = resolvePrimaryOutcomeSlot(m.outcomes);
    const yesPercent = parseOutcomePercentAt(m.outcomePrices, slot.index) ?? 50;
    const rawChange = Number(m.oneDayPriceChange);
    const groupLabel = (m.groupItemTitle ?? '').trim();
    const label = groupLabel || slot.nonBinaryOutcomeLabel || '';
    return {
      market: m,
      yesPercent,
      ...(label && label.toLowerCase() !== 'yes' ? { outcomeLabel: label } : {}),
      ...(Number.isFinite(rawChange) && rawChange !== 0
        ? { change24hPct: Math.round(rawChange * 1000) / 10 }
        : {}),
      clobTokenId: parseClobTokenIdAt(m.clobTokenIds, slot.index),
    };
  }

  // Multi-bracket event: prefer active outcomes not already locked at 0% or 100%, ranked by probability then 24h volume
  const scored = pool
    .map((m) => {
      const slot = resolvePrimaryOutcomeSlot(m.outcomes);
      const prob = parseOutcomePercentAt(m.outcomePrices, slot.index);
      const vol24 = Number(m.volume24hr ?? m.volume ?? 0);
      return {
        m,
        slot,
        prob: prob ?? 50,
        hasValidProb: prob !== null,
        isLiveContested: prob !== null && prob >= 2 && prob <= 98,
        vol24: Number.isFinite(vol24) ? vol24 : 0,
      };
    })
    .sort((a, b) => {
      if (a.isLiveContested !== b.isLiveContested) {
        return a.isLiveContested ? -1 : 1;
      }
      if (b.prob !== a.prob) return b.prob - a.prob;
      return b.vol24 - a.vol24;
    });

  const best = scored[0];
  const rawChange = Number(best.m.oneDayPriceChange);
  const groupLabel = (best.m.groupItemTitle ?? '').trim();
  const label = groupLabel || best.slot.nonBinaryOutcomeLabel || '';

  return {
    market: best.m,
    yesPercent: best.hasValidProb ? best.prob : 50,
    ...(label && label.toLowerCase() !== 'yes' ? { outcomeLabel: label } : {}),
    ...(Number.isFinite(rawChange) && rawChange !== 0
      ? { change24hPct: Math.round(rawChange * 1000) / 10 }
      : {}),
    clobTokenId: parseClobTokenIdAt(best.m.clobTokenIds, best.slot.index),
  };
}

export function normalizePolymarketEvents(events: RawPolymarketEvent[]): PredictionItem[] {
  if (!Array.isArray(events)) {
    throw new Error('Malformed Polymarket Gamma events array');
  }

  const deduped = new Map<string, PredictionItem>();
  const now = Date.now();

  for (const ev of events) {
    const title = (ev.title ?? '').trim();
    if (!title) continue;

    const tagText = (ev.tags ?? []).map((t) => `${t.label ?? ''} ${t.slug ?? ''}`).join(' ');
    if (isSportsNoise(title, tagText)) continue;

    const slug = (ev.slug ?? '').trim();
    const identityKey =
      slug && !['undefined', 'null', 'nan'].includes(slug.toLowerCase())
        ? `slug:${slug.toLowerCase()}`
        : `title:${title.toLowerCase()}`;

    const selected = selectBestOpenSubMarket(ev.markets);
    // 0% / 100% is an already-decided question: no market expectation left to show.
    if (selected.yesPercent <= 0 || selected.yesPercent >= 100) continue;
    const rawVol24 = Number(ev.volume24hr ?? selected.market?.volume24hr ?? 0);
    const volume24hUsd = Number.isFinite(rawVol24) && rawVol24 > 0 ? Math.round(rawVol24) : undefined;
    const rawVolTotal = Number(ev.volume ?? ev.volume24hr ?? selected.market?.volume ?? 0);
    const volumeUsd = Number.isFinite(rawVolTotal) ? Math.round(rawVolTotal) : 0;
    const liquidityUsd = Number(ev.liquidity ?? selected.market?.liquidity ?? 0);
    const url = slug ? `https://polymarket.com/event/${slug}` : 'https://polymarket.com';

    const candidate: PredictionItem = {
      id: slug || String(ev.id ?? title.slice(0, 32)),
      title: sanitizeSeaSovereigntyText(title),
      category: classifyPredictionCategory(title, tagText),
      yesPercent: selected.yesPercent,
      ...(selected.outcomeLabel ? { outcomeLabel: sanitizeSeaSovereigntyText(selected.outcomeLabel) } : {}),
      volumeUsd,
      ...(volume24hUsd !== undefined ? { volume24hUsd } : {}),
      ...(selected.change24hPct !== undefined ? { change24hPct: selected.change24hPct } : {}),
      ...(selected.clobTokenId ? { clobTokenId: selected.clobTokenId } : {}),
      liquidityUsd: Number.isFinite(liquidityUsd) ? Math.round(liquidityUsd) : 0,
      endDate: ev.endDate ?? null,
      url,
      updatedAt: now,
    };

    const incumbent = deduped.get(identityKey);
    const candScore = candidate.volume24hUsd ?? candidate.volumeUsd;
    const incScore = incumbent ? (incumbent.volume24hUsd ?? incumbent.volumeUsd) : -1;
    if (!incumbent || candScore > incScore) {
      deduped.set(identityKey, candidate);
    }
  }

  return [...deduped.values()]
    .sort((a, b) => (b.volume24hUsd ?? b.volumeUsd) - (a.volume24hUsd ?? a.volumeUsd))
    .slice(0, 45);
}

const LIVE_WS_PROB_HOLD_MS = 60_000;

/**
 * Preserves fresher (< 60s) live CLOB WebSocket probabilities on matching `clobTokenId`s
 * so Gamma's ~90s lagging REST CDN cache does not roll back real-time WS ticks.
 */
export function mergeLivePolymarketPredictions(
  fresh: readonly PredictionItem[],
  previous?: readonly PredictionItem[] | null,
  now = Date.now(),
): PredictionItem[] {
  if (!previous || previous.length === 0) return [...fresh];
  const recentByToken = new Map<string, PredictionItem>();
  for (const prev of previous) {
    if (
      prev?.clobTokenId &&
      typeof prev.updatedAt === 'number' &&
      Number.isFinite(prev.updatedAt) &&
      prev.updatedAt <= now &&
      now - prev.updatedAt < LIVE_WS_PROB_HOLD_MS &&
      prev.yesPercent > 0 &&
      prev.yesPercent < 100
    ) {
      const existing = recentByToken.get(prev.clobTokenId);
      if (!existing || (existing.updatedAt ?? 0) < prev.updatedAt) {
        recentByToken.set(prev.clobTokenId, prev);
      }
    }
  }
  if (recentByToken.size === 0) return [...fresh];

  return fresh.map((item) => {
    if (!item.clobTokenId) return item;
    const held = recentByToken.get(item.clobTokenId);
    if (!held) return item;
    return {
      ...item,
      yesPercent: held.yesPercent,
      updatedAt: held.updatedAt,
    };
  });
}

export async function fetchPolymarketPredictions(
  previous?: PredictionItem[] | null,
  getLatest?: () => PredictionItem[] | null,
): Promise<PredictionItem[]> {
  const [mainRes, econRes] = await Promise.allSettled([
    fetchJsonWithTimeout<RawPolymarketEvent[]>(POLYMARKET_EVENTS_URL, {
      timeoutMs: 12_000,
      retries: 1,
      userAgent: NAMED_APP_UA,
    }),
    fetchJsonWithTimeout<RawPolymarketEvent[]>(POLYMARKET_ECONOMY_URL, {
      timeoutMs: 10_000,
      retries: 0,
      userAgent: NAMED_APP_UA,
    }),
  ]);

  const rawEvents: RawPolymarketEvent[] = [
    ...(mainRes.status === 'fulfilled' && Array.isArray(mainRes.value) ? mainRes.value : []),
    ...(econRes.status === 'fulfilled' && Array.isArray(econRes.value) ? econRes.value : []),
  ];
  if (rawEvents.length === 0) {
    throw new Error('Polymarket Gamma API returned zero events');
  }
  const normalized = normalizePolymarketEvents(rawEvents);

  // Combine Top Hottest 24h events (for Live Intel) + High-Signal Macro/Geopolitical events (for Thị trường)
  const topHot = selectTopHotPolymarket(normalized, 12);
  const highSignal = normalized.filter((p) => HIGH_SIGNAL_MACRO_GEO_RE.test(p.title)).slice(0, 12);
  const combinedMap = new Map<string, PredictionItem>();
  for (const item of [...topHot, ...highSignal, ...normalized]) {
    if (!combinedMap.has(item.id)) {
      combinedMap.set(item.id, item);
    }
    if (combinedMap.size >= 24) break;
  }

  const prioritized = [...combinedMap.values()];
  const translated = await globalViTranslator.translateBatch(prioritized.map((p) => p.title));
  const enriched = prioritized.map((item, idx) => ({
    ...item,
    titleVi: translated[idx] || item.title,
  }));
  const latestPrev = getLatest?.() ?? previous;
  return mergeLivePolymarketPredictions(enriched, latestPrev, Date.now());
}

const xmlParser = new XMLParser({
  ignoreAttributes: false,
  attributeNamePrefix: '@_',
  trimValues: true,
});

function cleanText(raw: unknown): string {
  if (typeof raw === 'string') {
    return decodeHtmlEntities(raw);
  }
  if (raw && typeof raw === 'object' && '#text' in (raw as Record<string, unknown>)) {
    return cleanText((raw as Record<string, unknown>)['#text']);
  }
  return '';
}

function extractLink(rawLink: unknown): string {
  if (typeof rawLink === 'string') return rawLink.trim();
  if (Array.isArray(rawLink)) {
    for (const entry of rawLink) {
      const candidate = extractLink(entry);
      if (candidate) return candidate;
    }
    return '';
  }
  if (rawLink && typeof rawLink === 'object') {
    const obj = rawLink as Record<string, unknown>;
    if (typeof obj['@_href'] === 'string') return obj['@_href'].trim();
    if (typeof obj['#text'] === 'string') return obj['#text'].trim();
  }
  return '';
}

export function parseRssFeedXml(
  xml: string,
  sourceName: string,
  category: NewsCategory,
  fallbackNow = Date.now(),
  feedUrl = '',
): NewsItem[] {
  const parsed = xmlParser.parse(truncateLargeRssOrAtomXml(xml, 16)) as Record<string, any>;
  const channelItems = parsed?.rss?.channel?.item ?? parsed?.feed?.entry ?? [];
  const list = Array.isArray(channelItems) ? channelItems : channelItems ? [channelItems] : [];

  const isGoogleSiteFeed =
    feedUrl.includes('news.google.com/rss/') ||
    sourceName.startsWith('Google News') ||
    sourceName === 'VnEconomy Kinh tế' ||
    sourceName === 'Báo Đầu Tư' ||
    sourceName === 'Thời báo Ngân hàng' ||
    sourceName === 'Yahoo Finance';

  const out: NewsItem[] = [];
  for (const entry of list.slice(0, 12)) {
    let title = cleanText(entry?.title);
    if (isGoogleSiteFeed) {
      title = title.replace(/\s+-\s+[^-]{2,40}$/, '').trim();
    }
    const url = sanitizeHttpUrl(extractLink(entry?.link)) ?? sanitizeHttpUrl(cleanText(entry?.guid));
    if (!title || !url) continue;

    const isVnDayFirstFeed =
      (category === 'vietnam' || /\.(?:vn|gov\.vn)(?:[/?#]|$)|[?&]hl=vi\b/i.test(feedUrl)) &&
      !/tuoitre\.vn/i.test(feedUrl);
    const rawDate = cleanText(entry?.pubDate ?? entry?.published ?? entry?.updated);
    const parsedTs = rawDate ? parseFeedDate(rawDate, { preferDayFirst: isVnDayFirstFeed }) : Number.NaN;
    const publishedAt = Number.isFinite(parsedTs) ? parsedTs : fallbackNow;

    const loc = matchGeoLocation(title);
    const alreadyVi = category === 'vietnam' || isLikelyVietnamese(title);
    const cleanTitle = sanitizeSeaSovereigntyText(title);

    out.push({
      id: `${sourceName}:${url}`,
      title: cleanTitle,
      titleVi: alreadyVi ? cleanTitle : undefined,
      source: sourceName,
      category,
      streamSource: 'rss',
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

interface UsgsSignificantFeed {
  features?: Array<{
    id?: string;
    properties?: {
      mag?: number | null;
      title?: string | null;
      place?: string | null;
      time?: number | null;
      url?: string | null;
    };
    geometry?: { coordinates?: number[] };
  }>;
}

export function normalizeSignificantEarthquakeNews(payload: UsgsSignificantFeed, now = Date.now()): NewsItem[] {
  if (!Array.isArray(payload?.features)) throw new Error('Malformed USGS significant earthquakes feed');
  return payload.features.flatMap((feature) => {
    const p = feature.properties;
    if (!feature.id || !p?.title || !p.url?.startsWith('https://earthquake.usgs.gov/') ||
      typeof p.mag !== 'number' || !Number.isFinite(p.mag) || p.mag <= 0 ||
      typeof p.time !== 'number' || !Number.isFinite(p.time) ||
      p.time <= 0 || p.time > now || p.time < now - 24 * 60 * 60 * 1_000) return [];
    const coords = feature.geometry?.coordinates;
    const lon = coords?.[0];
    const lat = coords?.[1];
    const hasLocation = typeof lat === 'number' && typeof lon === 'number' &&
      Number.isFinite(lat) && Number.isFinite(lon) && Math.abs(lat) <= 90 && Math.abs(lon) <= 180;
    const cleanTitle = sanitizeSeaSovereigntyText(p.title);
    const cleanPlace = p.place ? sanitizeSeaSovereigntyText(p.place) : 'Tâm chấn';
    return [{
      id: `usgs-significant:${feature.id}`,
      title: cleanTitle,
      source: 'USGS · Động đất đáng chú ý',
      category: 'world' as const,
      publishedAt: p.time,
      url: p.url,
      ...(hasLocation ? { matchedLat: lat, matchedLon: lon, matchedLocation: cleanPlace } : {}),
    }];
  });
}

async function mapFeedsWithConcurrency<T, R>(
  items: readonly T[],
  concurrency: number,
  worker: (item: T) => Promise<R>,
): Promise<PromiseSettledResult<R>[]> {
  const out = new Array<PromiseSettledResult<R>>(items.length);
  let cursor = 0;
  const runners = Array.from({ length: Math.min(concurrency, items.length) }, async () => {
    while (cursor < items.length) {
      const idx = cursor++;
      try {
        out[idx] = { status: 'fulfilled', value: await worker(items[idx]) };
      } catch (reason) {
        out[idx] = { status: 'rejected', reason };
      }
    }
  });
  await Promise.all(runners);
  return out;
}

const NEWS_WINDOW = 185;

/** Newest-first alone lets the high-volume world feeds crowd out Vietnamese ones; keep a floor for each. */
const WINDOW_RESERVE: Partial<Record<NewsCategory, number>> = { vietnam: 60, finance: 40 };

/** Takes the newest `size` items, but at least WINDOW_RESERVE of a category when it has that many. Input must be newest-first. */
export function selectNewsWindow(sorted: readonly NewsItem[], size: number): NewsItem[] {
  const picked = new Set<NewsItem>();
  const taken: Partial<Record<NewsCategory, number>> = {};
  for (const item of sorted) {
    const floor = WINDOW_RESERVE[item.category] ?? 0;
    if (picked.size < size && (taken[item.category] ?? 0) < floor) {
      picked.add(item);
      taken[item.category] = (taken[item.category] ?? 0) + 1;
    }
  }
  for (const item of sorted) if (picked.size < size) picked.add(item);
  return sorted.filter((item) => picked.has(item));
}

export async function fetchCuratedRssNews(): Promise<NewsItem[]> {
  const now = Date.now();
  const [feedResults, usgsResult, apiResult] = await Promise.all([
    mapFeedsWithConcurrency(CURATED_RSS_FEEDS, 12, async (feed) => {
      const { text } = await fetchTextWithTimeout(feed.url, {
        timeoutMs: 8_000,
        retries: 0,
        userAgent: DEFAULT_BROWSER_UA,
        headers: { Accept: 'application/rss+xml, application/xml, text/xml, */*' },
      });
      return parseRssFeedXml(text, feed.name, feed.category, now, feed.url);
    }),
    Promise.allSettled([
      fetchJsonWithTimeout<UsgsSignificantFeed>(
        'https://earthquake.usgs.gov/earthquakes/feed/v1.0/summary/significant_day.geojson',
        { timeoutMs: 8_000, retries: 0, userAgent: NAMED_APP_UA },
      )
        .then((data) => normalizeSignificantEarthquakeNews(data, now))
        .catch((error: unknown) => {
          console.warn('USGS significant earthquakes feed failed:', error);
          throw error;
        }),
    ]),
    Promise.allSettled([fetchNewsdata(now), fetchGnews(now), fetchCurrents(now), fetchGuardian(now), fetchNewsapi(now), fetchWorldNews(now), fetchOpenWebNinja(now), fetchRapidGnews(now)]),
  ]);

  const rssItems: NewsItem[] = [];
  let curatedFeedItems = 0; // USGS alone must not count as curated RSS
  for (const res of feedResults) if (res.status === 'fulfilled') { rssItems.push(...res.value); curatedFeedItems += res.value.length; }
  for (const res of usgsResult) if (res.status === 'fulfilled') rssItems.push(...res.value);
  const apiRaw: NewsItem[] = [];
  for (const res of apiResult) if (res.status === 'fulfilled') apiRaw.push(...res.value);
  const apiItems = deduplicateNewsItems(apiRaw); // count distinct stories before reserving RSS slots

  // Cached API headlines alone must not replace the last full snapshot.
  if (curatedFeedItems === 0) {
    throw new Error('All curated RSS feeds failed or timed out');
  }

  // The keyed APIs lag 12-24 h on free plans, so a plain newest-first cut would drop all of them.
  // Cut the RSS window first, then merge the API items (already capped per source) into it.
  const rssWindow = selectNewsWindow(
    deduplicateNewsItems(rssItems).sort((a, b) => b.publishedAt - a.publishedAt),
    NEWS_WINDOW - apiItems.length, // RSS + API together stay within the window
  );
  const sorted = deduplicateNewsItems([...rssWindow, ...apiItems]).sort((a, b) => b.publishedAt - a.publishedAt);
  return globalViTranslator.enrichNewsItems(sorted);
}
