import type { AiBriefPost, AiForecastItem, AiForecastsSnapshot, AiForecastTheme } from '@shared/types';
import { NAMED_APP_UA, fetchJsonWithTimeout, fetchTextWithTimeout, sanitizeHttpUrl } from '../lib/http';
import { globalViTranslator } from '../lib/translator';
import { parseRssFeedXml, type RawPolymarketEvent, type RawPolymarketMarket } from './polymarket-news';

// Only official public JSON APIs and an official RSS feed: no HTML scraping, no keys borrowed from a site's own pages.
const POLYMARKET_AI_URL =
  'https://gamma-api.polymarket.com/events?tag_slug=ai&active=true&closed=false&order=volume24hr&ascending=false&limit=40';
const POLYMARKET_AGI_URL = 'https://gamma-api.polymarket.com/public-search?q=AGI&events_status=active&limit_per_type=8';
export const KALSHI_EVENTS_URL =
  'https://api.elections.kalshi.com/trade-api/v2/events?status=open&with_nested_markets=true&limit=80';
export const METACULUS_AI_URL =
  'https://www.metaculus.com/api/posts/?limit=15&statuses=open&forecast_type=binary&with_cp=true&search=AI&order_by=-forecasters_count';
const MANIFOLD_TERMS = ['AGI', 'AI bubble', 'OpenAI'];
const BRIEF_FEED_URL = 'https://www.investmentbrief.ai/feed';

const MIN_POLY_VOLUME_24H = 2_000;
const MIN_MANIFOLD_TRADERS = 40;
const MAX_POLY = 24;
const MAX_KALSHI = 12;
const MAX_METACULUS = 12;
const MAX_MANIFOLD = 14;
const MAX_BRIEFS = 6;

const THEME_RULES: readonly [AiForecastTheme, RegExp][] = [
  ['agi', /\bagi\b|superintelligen|singularity|artificial general/i],
  ['compute', /\b(h100|h200|b200|b300|gpus?|nvidia|chips?|semiconductors?|tsmc|data ?cent(?:er|re)s?|compute)\b|rental price/i],
  ['money', /\b(ipo|valuation|bubble|market cap|funding|raises?|stocks?|capex|default|acquir\w*)\b/i],
  ['labs', /\b(openai|anthropic|gemini|claude|gpt|grok|llama|deepseek|qwen|xai|mistral|lmarena|ai labs?)\b|ai model/i],
];
const KALSHI_AI_RE =
  /\b(ai|agi|artificial intelligence|openai|anthropic|claude|gemini|gpt[-\w]*|grok|llama|deepseek|qwen|mistral|xai|nvidia|h100|h200|b200|b300|gpus?|semiconductors?|tsmc|chips?|robot\w*|humanoids?|self-driving|waymo|quantum|llms?|superintelligen\w*)\b/i;
// Celebrity gossip sells well on Polymarket and says nothing about AI.
const GOSSIP_RE = /\b(affairs?|divorce|girlfriend|wife|dating|married)\b/i;

export function classifyTheme(title: string): AiForecastTheme {
  return THEME_RULES.find(([, re]) => re.test(title))?.[0] ?? 'other';
}

const num = (v: unknown): number => {
  const n = typeof v === 'string' ? Number.parseFloat(v) : typeof v === 'number' ? v : Number.NaN;
  return Number.isFinite(n) ? n : 0;
};

function jsonArray(raw: unknown): unknown[] {
  if (Array.isArray(raw)) return raw;
  if (typeof raw !== 'string') return [];
  try {
    const parsed: unknown = JSON.parse(raw);
    return Array.isArray(parsed) ? parsed : [];
  } catch {
    return [];
  }
}

/** Price of the "Yes" side, or null when the market is closed or not a Yes/No market. */
function yesPrice(m: RawPolymarketMarket): number | null {
  if (m.closed || m.active === false) return null;
  if (String(jsonArray(m.outcomes)[0]).toLowerCase() !== 'yes') return null;
  const p = jsonArray(m.outcomePrices)[0];
  return p === undefined ? null : num(p);
}

export function normalizePolymarketAi(events: readonly RawPolymarketEvent[]): AiForecastItem[] {
  const out: AiForecastItem[] = [];
  for (const ev of events) {
    const title = ev.title?.trim();
    const url = ev.slug ? sanitizeHttpUrl(`https://polymarket.com/event/${ev.slug}`) : undefined;
    const volume24h = num(ev.volume24hr);
    if (!title || !url || volume24h < MIN_POLY_VOLUME_24H || GOSSIP_RE.test(title)) continue;
    const priced = (ev.markets ?? []).flatMap((m) => {
      const prob = yesPrice(m);
      return prob === null ? [] : [{ m, prob }];
    });
    if (priced.length === 0) continue;
    let lead = priced.reduce((a, b) => (b.prob > a.prob ? b : a));
    // Threshold ladders ("Above $1.50", "by Jan 31") are cumulative, so the top rung is ~100%; the rung nearest 50% is the informative one.
    if (priced.length > 1 && lead.prob > 0.9) {
      lead = priced.reduce((a, b) => (Math.abs(b.prob - 0.5) < Math.abs(a.prob - 0.5) ? b : a));
    }
    // A market priced at ~0 or ~1 is already settled in practice and says nothing new.
    if (lead.prob < 0.02 || lead.prob > 0.98) continue;
    out.push({
      id: `polymarket:${ev.slug}`,
      source: 'polymarket',
      title,
      theme: classifyTheme(title),
      prob: lead.prob,
      leader: priced.length > 1 ? lead.m.groupItemTitle?.trim() || lead.m.question?.trim() : undefined,
      volume24h,
      closesAt: ev.endDate ? Date.parse(ev.endDate) || undefined : undefined,
      url,
    });
  }
  return out.sort((a, b) => (b.volume24h ?? 0) - (a.volume24h ?? 0)).slice(0, MAX_POLY);
}

interface RawManifoldMarket {
  id?: string;
  question?: string;
  url?: string;
  probability?: number;
  uniqueBettorCount?: number;
  volume24Hours?: number;
  closeTime?: number;
  isResolved?: boolean;
}

export function normalizeManifold(markets: readonly RawManifoldMarket[], now: number): AiForecastItem[] {
  const byId = new Map<string, AiForecastItem>();
  for (const m of markets) {
    const url = sanitizeHttpUrl(m.url);
    const prob = m.probability;
    if (!m.id || !m.question || !url || m.isResolved || typeof prob !== 'number') continue;
    if ((m.uniqueBettorCount ?? 0) < MIN_MANIFOLD_TRADERS || prob < 0.03 || prob > 0.97) continue;
    if (m.closeTime && m.closeTime < now) continue;
    byId.set(m.id, {
      id: `manifold:${m.id}`,
      source: 'manifold',
      title: m.question.trim(),
      theme: classifyTheme(m.question),
      prob,
      volume24h: m.volume24Hours,
      traders: m.uniqueBettorCount,
      closesAt: m.closeTime,
      url,
    });
  }
  return [...byId.values()].sort((a, b) => (b.traders ?? 0) - (a.traders ?? 0)).slice(0, MAX_MANIFOLD);
}

export function parseBriefFeed(xml: string, now: number): AiBriefPost[] {
  return parseRssFeedXml(xml, 'AI Investment Brief', 'finance', now, BRIEF_FEED_URL)
    .slice(0, MAX_BRIEFS)
    .map((n) => ({ id: n.id, title: n.title, publishedAt: n.publishedAt, url: n.url }));
}

export interface RawKalshiMarket {
  ticker?: string;
  title?: string;
  yes_sub_title?: string;
  subtitle?: string;
  status?: string;
  close_time?: string;
  mve_collection_ticker?: string | null;
  last_price_dollars?: string | number | null;
  yes_bid_dollars?: string | number | null;
  yes_ask_dollars?: string | number | null;
  last_price?: number | string | null;
  yes_bid?: number | string | null;
  yes_ask?: number | string | null;
  volume_24h_fp?: string | number | null;
  volume_fp?: string | number | null;
  volume_24h?: number | string | null;
  volume?: number | string | null;
}

export interface RawKalshiEvent {
  event_ticker?: string;
  series_ticker?: string;
  title?: string;
  category?: string;
  mve_collection_ticker?: string | null;
  markets?: RawKalshiMarket[];
}

const parseOptFloat = (v: unknown): number | null => {
  if (v === undefined || v === null || v === '') return null;
  const n = typeof v === 'string' ? Number.parseFloat(v) : typeof v === 'number' ? v : Number.NaN;
  return Number.isFinite(n) ? n : null;
};

function kalshiYesPrice(m: RawKalshiMarket): number | null {
  if (m.mve_collection_ticker) return null;
  if (m.status && m.status !== 'active' && m.status !== 'open') return null;

  const lastDollars = parseOptFloat(m.last_price_dollars);
  if (lastDollars !== null && lastDollars > 0 && lastDollars <= 1) {
    return Number(lastDollars.toFixed(4));
  }

  const bidDollars = parseOptFloat(m.yes_bid_dollars);
  const askDollars = parseOptFloat(m.yes_ask_dollars);
  if ((bidDollars !== null && bidDollars > 0) || (askDollars !== null && askDollars > 0)) {
    const bid = bidDollars !== null && bidDollars >= 0 && bidDollars <= 1 ? bidDollars : null;
    const ask = askDollars !== null && askDollars >= 0 && askDollars <= 1 ? askDollars : null;
    if (bid !== null && ask !== null && ask > 0 && ask >= bid) {
      return Number(((bid + ask) / 2).toFixed(4));
    }
    if (bid !== null && bid > 0) return Number(bid.toFixed(4));
    if (ask !== null && ask > 0) return Number(ask.toFixed(4));
  }

  // Legacy cent integers fallback (0..100)
  const lastCents = parseOptFloat(m.last_price);
  if (lastCents !== null && lastCents > 0 && lastCents <= 100) {
    return Number((lastCents / 100).toFixed(4));
  }
  const bidCents = parseOptFloat(m.yes_bid);
  const askCents = parseOptFloat(m.yes_ask);
  if ((bidCents !== null && bidCents > 0) || (askCents !== null && askCents > 0)) {
    const bid = bidCents !== null && bidCents >= 0 && bidCents <= 100 ? bidCents / 100 : null;
    const ask = askCents !== null && askCents >= 0 && askCents <= 100 ? askCents / 100 : null;
    if (bid !== null && ask !== null && ask > 0 && ask >= bid) {
      return Number(((bid + ask) / 2).toFixed(4));
    }
    if (bid !== null && bid > 0) return Number(bid.toFixed(4));
    if (ask !== null && ask > 0) return Number(ask.toFixed(4));
  }

  return null;
}

export function normalizeKalshiAi(payload: unknown, now = Date.now()): AiForecastItem[] {
  const events: readonly RawKalshiEvent[] = Array.isArray(payload)
    ? (payload as RawKalshiEvent[])
    : Array.isArray((payload as { events?: RawKalshiEvent[] } | null)?.events)
      ? (payload as { events: RawKalshiEvent[] }).events
      : [];
  if (events.length === 0) return [];

  const byId = new Map<string, AiForecastItem>();

  for (const ev of events) {
    if (!ev || ev.mve_collection_ticker) continue;
    const priced = (ev.markets ?? []).flatMap((m) => {
      if (!m) return [];
      const closeTs = m.close_time ? Date.parse(m.close_time) : Number.NaN;
      if (Number.isFinite(closeTs) && closeTs < now) return [];
      const prob = kalshiYesPrice(m);
      return prob === null ? [] : [{ m, prob }];
    });
    if (priced.length === 0) continue;

    let lead = priced.reduce((a, b) => (b.prob > a.prob ? b : a));
    if (priced.length > 1 && lead.prob > 0.9) {
      const inRange = priced.filter((x) => x.prob >= 0.02 && x.prob <= 0.98);
      const pool = inRange.length > 0 ? inRange : priced;
      lead = pool.reduce((a, b) => (Math.abs(b.prob - 0.5) < Math.abs(a.prob - 0.5) ? b : a));
    }
    if (lead.prob < 0.02 || lead.prob > 0.98) continue;

    const title = (ev.title?.trim() || lead.m.title?.trim() || '');
    const combinedTitle = `${ev.title ?? ''} ${lead.m.title ?? ''}`;
    const fullCheckText = `${combinedTitle} ${lead.m.yes_sub_title ?? ''}`;
    if (!title || GOSSIP_RE.test(fullCheckText) || !KALSHI_AI_RE.test(combinedTitle)) continue;

    const slug = (ev.series_ticker?.trim() || ev.event_ticker?.trim() || '').toLowerCase();
    const url =
      slug && /^[a-z0-9._-]+$/.test(slug)
        ? sanitizeHttpUrl(`https://kalshi.com/markets/${slug}`)
        : undefined;
    if (!url) continue;

    const idKey = ev.event_ticker?.trim() || ev.series_ticker?.trim() || lead.m.ticker?.trim() || slug;
    const sum24 = priced.reduce((acc, x) => acc + (num(x.m.volume_24h_fp) || num(x.m.volume_24h)), 0);
    const sumTotal = priced.reduce((acc, x) => acc + (num(x.m.volume_fp) || num(x.m.volume)), 0);
    const volume24h = sum24 > 0 ? sum24 : sumTotal > 0 ? sumTotal : undefined;

    const rawLeader =
      priced.length > 1
        ? lead.m.yes_sub_title?.trim() ||
          lead.m.subtitle?.trim() ||
          (lead.m.title?.trim() && lead.m.title.trim() !== title ? lead.m.title.trim() : undefined)
        : undefined;
    const closesAt = lead.m.close_time ? Date.parse(lead.m.close_time) || undefined : undefined;

    byId.set(idKey, {
      id: `kalshi:${idKey}`,
      source: 'kalshi',
      title,
      theme: classifyTheme(combinedTitle),
      prob: lead.prob,
      leader: rawLeader,
      ...(volume24h !== undefined ? { volume24h } : {}),
      ...(closesAt !== undefined ? { closesAt } : {}),
      url,
    });
  }

  return [...byId.values()]
    .sort((a, b) => (b.volume24h ?? 0) - (a.volume24h ?? 0))
    .slice(0, MAX_KALSHI);
}

export interface RawMetaculusPost {
  id?: number | string;
  slug?: string;
  title?: string;
  status?: string;
  resolved?: boolean;
  nr_forecasters?: number;
  scheduled_close_time?: string;
  question?: {
    title?: string;
    scheduled_close_time?: string;
    aggregations?: {
      recency_weighted?: {
        latest?: {
          centers?: number[] | null;
        } | null;
      } | null;
    } | null;
  } | null;
}

export function normalizeMetaculus(payload: unknown, now = Date.now()): AiForecastItem[] {
  const posts: readonly RawMetaculusPost[] = Array.isArray(payload)
    ? (payload as RawMetaculusPost[])
    : Array.isArray((payload as { results?: RawMetaculusPost[] } | null)?.results)
      ? (payload as { results: RawMetaculusPost[] }).results
      : [];
  if (posts.length === 0) return [];

  const byId = new Map<string, AiForecastItem>();

  for (const post of posts) {
    if (!post || post.resolved === true) continue;
    if (post.status && post.status.toLowerCase() !== 'open') continue;

    const rawId = String(post.id ?? '').trim();
    if (!/^\d+$/.test(rawId)) continue;

    const title = (post.title ?? post.question?.title ?? '').trim();
    if (!title || GOSSIP_RE.test(title)) continue;

    const prob = post.question?.aggregations?.recency_weighted?.latest?.centers?.[0];
    if (typeof prob !== 'number' || !Number.isFinite(prob) || prob < 0.02 || prob > 0.98) {
      continue;
    }

    const rawSlug = typeof post.slug === 'string' ? post.slug.trim() : '';
    if (rawSlug && !/^[A-Za-z0-9._-]+$/.test(rawSlug)) continue;
    const url = sanitizeHttpUrl(`https://www.metaculus.com/questions/${rawId}/${rawSlug}`);
    if (!url) continue;

    const rawClose = post.scheduled_close_time ?? post.question?.scheduled_close_time;
    const closeTs = rawClose ? Date.parse(rawClose) : Number.NaN;
    if (Number.isFinite(closeTs) && closeTs < now) continue;

    const traders =
      typeof post.nr_forecasters === 'number' &&
      Number.isFinite(post.nr_forecasters) &&
      post.nr_forecasters >= 0
        ? Math.round(post.nr_forecasters)
        : undefined;

    byId.set(rawId, {
      id: `metaculus:${rawId}`,
      source: 'metaculus',
      title,
      theme: classifyTheme(title),
      prob,
      ...(traders !== undefined ? { traders } : {}),
      ...(Number.isFinite(closeTs) ? { closesAt: closeTs } : {}),
      url,
    });
  }

  return [...byId.values()]
    .sort((a, b) => (b.traders ?? 0) - (a.traders ?? 0))
    .slice(0, MAX_METACULUS);
}

const getJson = <T>(url: string, headers?: Record<string, string>) =>
  fetchJsonWithTimeout<T>(url, { timeoutMs: 12_000, retries: 0, userAgent: NAMED_APP_UA, headers });
const settledValue = <T>(r: PromiseSettledResult<T>): T | undefined => (r.status === 'fulfilled' ? r.value : undefined);

export async function fetchAiForecasts(now = Date.now()): Promise<AiForecastsSnapshot> {
  const metaculusToken = process.env.METACULUS_API_TOKEN?.trim();
  const [polyAi, polyAgi, kalshiRes, metaculusRes, brief, ...manifold] = await Promise.allSettled([
    getJson<RawPolymarketEvent[]>(POLYMARKET_AI_URL),
    getJson<{ events?: RawPolymarketEvent[] }>(POLYMARKET_AGI_URL),
    getJson<{ events?: RawKalshiEvent[] }>(KALSHI_EVENTS_URL),
    getJson<{ results?: RawMetaculusPost[] }>(
      METACULUS_AI_URL,
      metaculusToken ? { Authorization: `Token ${metaculusToken}` } : undefined,
    ),
    fetchTextWithTimeout(BRIEF_FEED_URL, { timeoutMs: 15_000, retries: 0, userAgent: NAMED_APP_UA }),
    ...MANIFOLD_TERMS.map((term) =>
      getJson<RawManifoldMarket[]>(
        `https://api.manifold.markets/v0/search-markets?term=${encodeURIComponent(term)}&sort=liquidity&filter=open&contractType=BINARY&limit=10`,
      ),
    ),
  ]);

  const polyEvents = [...(settledValue(polyAi) ?? []), ...(settledValue(polyAgi)?.events ?? [])];
  const polySeen = new Set<string>();
  const poly = normalizePolymarketAi(polyEvents.filter((e) => e.slug && !polySeen.has(e.slug) && polySeen.add(e.slug)));
  const kalshi = normalizeKalshiAi(settledValue(kalshiRes), now);
  const metaculus = normalizeMetaculus(settledValue(metaculusRes), now);
  const markets = [
    ...poly,
    ...kalshi,
    ...metaculus,
    ...normalizeManifold(manifold.flatMap((r) => settledValue(r) ?? []), now),
  ];
  const briefs = brief.status === 'fulfilled' ? parseBriefFeed(brief.value.text, now) : [];
  if (markets.length === 0 && briefs.length === 0) throw new Error('AI forecasts: every source failed');

  const vi = await globalViTranslator.translateBatch([...markets, ...briefs].map((x) => x.title));
  return {
    markets: markets.map((m, i) => ({ ...m, titleVi: vi[i] || undefined })),
    briefs: briefs.map((b, i) => ({ ...b, titleVi: vi[markets.length + i] || undefined })),
    updatedAt: now,
  };
}
