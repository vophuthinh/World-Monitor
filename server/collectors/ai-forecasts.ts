import type { AiBriefPost, AiForecastItem, AiForecastsSnapshot, AiForecastTheme } from '@shared/types';
import { NAMED_APP_UA, fetchJsonWithTimeout, fetchTextWithTimeout, sanitizeHttpUrl } from '../lib/http';
import { globalViTranslator } from '../lib/translator';
import { parseRssFeedXml, type RawPolymarketEvent, type RawPolymarketMarket } from './polymarket-news';

// Only official public JSON APIs and an official RSS feed: no HTML scraping, no keys borrowed from a site's own pages.
const POLYMARKET_AI_URL =
  'https://gamma-api.polymarket.com/events?tag_slug=ai&active=true&closed=false&order=volume24hr&ascending=false&limit=40';
const POLYMARKET_AGI_URL = 'https://gamma-api.polymarket.com/public-search?q=AGI&events_status=active&limit_per_type=8';
const MANIFOLD_TERMS = ['AGI', 'AI bubble', 'OpenAI'];
const BRIEF_FEED_URL = 'https://www.investmentbrief.ai/feed';

const MIN_POLY_VOLUME_24H = 2_000;
const MIN_MANIFOLD_TRADERS = 40;
const MAX_POLY = 24;
const MAX_MANIFOLD = 14;
const MAX_BRIEFS = 6;

const THEME_RULES: readonly [AiForecastTheme, RegExp][] = [
  ['agi', /\bagi\b|superintelligen|singularity|artificial general/i],
  ['compute', /\b(h100|h200|b200|b300|gpu|nvidia|chips?|semiconductor|tsmc|data ?cent(?:er|re)s?|compute)\b|rental price/i],
  ['money', /\b(ipo|valuation|bubble|market cap|funding|raises?|stocks?|capex|default|acquir\w*)\b/i],
  ['labs', /\b(openai|anthropic|gemini|claude|gpt|grok|llama|deepseek|xai|mistral|lmarena|ai labs?)\b|ai model/i],
];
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

const getJson = <T>(url: string) => fetchJsonWithTimeout<T>(url, { timeoutMs: 12_000, retries: 0, userAgent: NAMED_APP_UA });
const settledValue = <T>(r: PromiseSettledResult<T>): T | undefined => (r.status === 'fulfilled' ? r.value : undefined);

export async function fetchAiForecasts(now = Date.now()): Promise<AiForecastsSnapshot> {
  const [polyAi, polyAgi, brief, ...manifold] = await Promise.allSettled([
    getJson<RawPolymarketEvent[]>(POLYMARKET_AI_URL),
    getJson<{ events?: RawPolymarketEvent[] }>(POLYMARKET_AGI_URL),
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
  const markets = [...poly, ...normalizeManifold(manifold.flatMap((r) => settledValue(r) ?? []), now)];
  const briefs = brief.status === 'fulfilled' ? parseBriefFeed(brief.value.text, now) : [];
  if (markets.length === 0 && briefs.length === 0) throw new Error('AI forecasts: every source failed');

  const vi = await globalViTranslator.translateBatch([...markets, ...briefs].map((x) => x.title));
  return {
    markets: markets.map((m, i) => ({ ...m, titleVi: vi[i] || undefined })),
    briefs: briefs.map((b, i) => ({ ...b, titleVi: vi[markets.length + i] || undefined })),
    updatedAt: now,
  };
}
