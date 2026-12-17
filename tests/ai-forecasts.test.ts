import { afterEach, describe, expect, it, vi } from 'vitest';
import {
  KALSHI_EVENTS_URL,
  METACULUS_AI_URL,
  classifyTheme,
  fetchAiForecasts,
  normalizeKalshiAi,
  normalizeManifold,
  normalizeMetaculus,
  normalizePolymarketAi,
  parseBriefFeed,
} from '../server/collectors/ai-forecasts';
import { resetHostGuard } from '../server/lib/http';

afterEach(() => {
  vi.unstubAllGlobals();
  vi.unstubAllEnvs();
  resetHostGuard();
});

const NOW = Date.parse('2026-12-17T00:00:00Z');
const mk = (label: string, yes: number, extra: Record<string, unknown> = {}) => ({
  groupItemTitle: label,
  question: label,
  outcomes: '["Yes","No"]',
  outcomePrices: JSON.stringify([String(yes), String(1 - yes)]),
  ...extra,
});
const ev = (slug: string, title: string, markets: unknown[], volume24hr = 50_000) =>
  ({ slug, title, volume24hr, markets }) as never;

describe('ai-forecasts: Polymarket', () => {
  it('shows the leading outcome of a mutually exclusive event', () => {
    const [item] = normalizePolymarketAi([ev('best', 'Which company has best AI model?', [mk('Google', 0.2), mk('OpenAI', 0.62), mk('xAI', 0.1)])]);
    expect(item).toMatchObject({ source: 'polymarket', prob: 0.62, leader: 'OpenAI', theme: 'labs', url: 'https://polymarket.com/event/best' });
  });

  it('uses the rung nearest 50% for a cumulative threshold ladder instead of the ~99% bottom rung', () => {
    const ladder = [mk('Above $1.50', 0.99), mk('Above $2.00', 0.7), mk('Above $2.50', 0.46), mk('Above $3.00', 0.1)];
    const [item] = normalizePolymarketAi([ev('h100', 'H100 average rental price in January 2027?', ladder)]);
    expect(item).toMatchObject({ prob: 0.46, leader: 'Above $2.50', theme: 'compute' });
  });

  it('has no leader label for a single Yes/No market', () => {
    const [item] = normalizePolymarketAi([ev('x', 'OpenAI announces AGI before 2027?', [mk('x', 0.04)])]);
    expect(item.leader).toBeUndefined();
    expect(item.theme).toBe('agi');
  });

  it('drops gossip, thin volume, settled, closed and non Yes/No markets', () => {
    const out = normalizePolymarketAi([
      ev('g', 'Jensen Huang divorce by...?', [mk('a', 0.3)]),
      ev('thin', 'Thin AI market', [mk('a', 0.3)], 100),
      ev('done', 'Settled AI market', [mk('a', 0.995)]),
      ev('closed', 'Closed AI market', [mk('a', 0.4, { closed: true })]),
      ev('updown', 'Up or down AI market', [mk('a', 0.4, { outcomes: '["Up","Down"]' })]),
    ]);
    expect(out).toEqual([]);
  });
});

describe('ai-forecasts: Manifold', () => {
  const m = (over: Record<string, unknown>) => ({ id: 'a', question: 'Will we get AGI before 2028?', url: 'https://manifold.markets/u/q', probability: 0.3, uniqueBettorCount: 365, closeTime: NOW + 1e9, ...over });

  it('keeps liquid, open, unresolved markets and dedupes repeated search hits', () => {
    const out = normalizeManifold([m({}), m({}), m({ id: 'b', uniqueBettorCount: 5 }), m({ id: 'c', isResolved: true }), m({ id: 'd', probability: 0.99 }), m({ id: 'e', closeTime: NOW - 1 })] as never, NOW);
    expect(out.map((x) => x.id)).toEqual(['manifold:a']);
    expect(out[0]).toMatchObject({ source: 'manifold', theme: 'agi', prob: 0.3, traders: 365 });
  });

  it('rejects an unsafe url', () => {
    expect(normalizeManifold([m({ url: 'javascript:alert(1)' })] as never, NOW)).toEqual([]);
  });
});

describe('ai-forecasts: themes and brief feed', () => {
  it('classifies by keyword, most specific theme first', () => {
    expect(classifyTheme('Will we get AGI before 2030?')).toBe('agi');
    expect(classifyTheme('H200 average rental price')).toBe('compute');
    expect(classifyTheme('OpenAI IPO market cap')).toBe('money');
    expect(classifyTheme('Best AI Lab on January 15?')).toBe('labs');
    expect(classifyTheme('Who wins the election?')).toBe('other');
  });

  it('parses the Substack RSS into posts, newest data intact', () => {
    const xml = `<?xml version="1.0"?><rss version="2.0"><channel><title>X</title>
      <item><title><![CDATA[Tokens and GPUs are commodities]]></title><link>https://www.investmentbrief.ai/p/tokens</link><pubDate>Wed, 16 Dec 2026 14:42:06 GMT</pubDate></item>
      <item><title>Bad link</title><link>javascript:alert(1)</link><pubDate>Wed, 16 Dec 2026 10:00:00 GMT</pubDate></item></channel></rss>`;
    const posts = parseBriefFeed(xml, NOW);
    expect(posts).toHaveLength(1);
    expect(posts[0]).toMatchObject({ title: 'Tokens and GPUs are commodities', url: 'https://www.investmentbrief.ai/p/tokens', publishedAt: Date.parse('2026-12-16T14:42:06Z') });
  });
});

describe('ai-forecasts: Kalshi CFTC v2', () => {
  it('prices from last_price_dollars, falls back to yes_bid/yes_ask midpoint or legacy cent integers, picks informative ladder rung, and skips sports parlays/gossip/non-AI', () => {
    const events = [
      {
        event_ticker: 'KXLLM-26DEC31',
        series_ticker: 'KXLLM',
        title: 'Best AI model on LMArena at end of 2026?',
        category: 'Science and Technology',
        markets: [
          {
            ticker: 'KXLLM-26DEC31-OAI',
            title: 'OpenAI top model',
            yes_sub_title: 'OpenAI',
            status: 'active',
            close_time: '2026-12-31T23:59:00Z',
            last_price_dollars: '0.5400',
            volume_24h_fp: '18250.00',
          },
          {
            ticker: 'KXLLM-26DEC31-GOOG',
            title: 'Google top model',
            yes_sub_title: 'Google',
            status: 'active',
            close_time: '2026-12-31T23:59:00Z',
            last_price_dollars: '0.0000',
            yes_bid_dollars: '0.3200',
            yes_ask_dollars: '0.3800',
            volume_24h_fp: '9750.00',
          },
        ],
      },
      {
        event_ticker: 'KXNVDA-27JAN',
        series_ticker: 'KXNVDA',
        title: 'Nvidia market cap threshold in Q1 2027?',
        category: 'Companies',
        markets: [
          {
            ticker: 'KXNVDA-27JAN-T3',
            title: 'Nvidia above $3T',
            yes_sub_title: 'Above $3T',
            status: 'active',
            last_price_dollars: '0.9600',
            volume_24h_fp: '0.00',
            volume_fp: '5000.00',
          },
          {
            ticker: 'KXNVDA-27JAN-T45',
            title: 'Nvidia above $4.5T',
            yes_sub_title: 'Above $4.5T',
            status: 'active',
            last_price_dollars: '0.0000',
            yes_bid_dollars: '0.4400',
            yes_ask_dollars: '0.5000',
            volume_24h_fp: '0.00',
            volume_fp: '12400.00',
          },
        ],
      },
      {
        event_ticker: 'KXAGI-30',
        title: 'OpenAI declares superintelligence before 2030?',
        category: 'Science and Technology',
        markets: [
          {
            ticker: 'KXAGI-30-YES',
            title: 'Superintelligence before 2030',
            status: 'active',
            last_price: 28,
            volume_fp: '3200.00',
          },
        ],
      },
      {
        event_ticker: 'KXMVE-PARLAY',
        title: 'Multi-game parlay with AI sponsor',
        markets: [
          {
            ticker: 'KXMVE-1',
            title: 'OpenAI & Chiefs win',
            status: 'active',
            mve_collection_ticker: 'KXMVE',
            last_price_dollars: '0.3500',
            volume_24h_fp: '99999.00',
          },
        ],
      },
      {
        event_ticker: 'KXFED-27JAN',
        title: 'Fed rate cut in January 2027?',
        category: 'Economics',
        markets: [
          {
            ticker: 'KXFED-27JAN-25',
            title: '25 bps cut',
            status: 'active',
            last_price_dollars: '0.4000',
            volume_24h_fp: '80000.00',
          },
        ],
      },
      {
        event_ticker: 'KXGOSSIP-1',
        title: 'Sam Altman married or divorce rumor?',
        markets: [
          {
            ticker: 'KXGOSSIP-1-Y',
            title: 'OpenAI CEO dating',
            status: 'active',
            last_price_dollars: '0.2500',
            volume_24h_fp: '5000.00',
          },
        ],
      },
    ];

    const out = normalizeKalshiAi({ events }, NOW);
    expect(out).toHaveLength(3);
    expect(out[0]).toMatchObject({
      id: 'kalshi:KXLLM-26DEC31',
      source: 'kalshi',
      prob: 0.54,
      leader: 'OpenAI',
      volume24h: 28_000,
      theme: 'labs',
      url: 'https://kalshi.com/markets/kxllm',
    });
    expect(out[1]).toMatchObject({
      id: 'kalshi:KXNVDA-27JAN',
      source: 'kalshi',
      prob: 0.47,
      leader: 'Above $4.5T',
      volume24h: 17_400,
      url: 'https://kalshi.com/markets/kxnvda',
    });
    expect(out[2]).toMatchObject({
      id: 'kalshi:KXAGI-30',
      source: 'kalshi',
      prob: 0.28,
      leader: undefined,
      theme: 'agi',
      url: 'https://kalshi.com/markets/kxagi-30',
    });
  });
});

describe('ai-forecasts: Metaculus & fetchAiForecasts integration', () => {
  it('strictly skips null/missing/extreme centers without inventing fallback probabilities and normalizes valid posts', () => {
    const out = normalizeMetaculus(
      {
        results: [
          {
            id: 31245,
            slug: 'agi-before-2030',
            title: 'Will AGI be achieved before 2030?',
            nr_forecasters: 842,
            scheduled_close_time: '2029-12-31T00:00:00Z',
            question: {
              aggregations: {
                recency_weighted: {
                  latest: { centers: [0.37] },
                },
              },
            },
          },
          {
            id: 31246,
            slug: 'hidden-cp-unauthenticated',
            title: 'Will OpenAI release GPT-6 in 2027?',
            nr_forecasters: 1200,
            question: {
              aggregations: {
                recency_weighted: {
                  latest: { centers: null },
                },
              },
            },
          },
          {
            id: 31247,
            slug: 'settled-question',
            title: 'Will Nvidia ship B200 GPUs?',
            nr_forecasters: 500,
            question: {
              aggregations: {
                recency_weighted: {
                  latest: { centers: [0.995] },
                },
              },
            },
          },
        ],
      },
      NOW,
    );

    expect(out).toHaveLength(1);
    expect(out[0]).toEqual({
      id: 'metaculus:31245',
      source: 'metaculus',
      title: 'Will AGI be achieved before 2030?',
      theme: 'agi',
      prob: 0.37,
      traders: 842,
      closesAt: Date.parse('2029-12-31T00:00:00Z'),
      url: 'https://www.metaculus.com/questions/31245/agi-before-2030',
    });
  });

  it('fetches Kalshi + Metaculus (passing Authorization Token header when METACULUS_API_TOKEN is set) alongside Polymarket & Manifold', async () => {
    vi.stubEnv('METACULUS_API_TOKEN', 'secret-meta-token');
    let seenMetaculusAuth: string | undefined;

    vi.stubGlobal(
      'fetch',
      vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
        const u = String(input);
        if (u === KALSHI_EVENTS_URL) {
          return new Response(
            JSON.stringify({
              events: [
                {
                  event_ticker: 'KXAI-27',
                  series_ticker: 'KXAI',
                  title: 'Will Anthropic release Claude 5 in 2027?',
                  markets: [
                    {
                      ticker: 'KXAI-27-Y',
                      title: 'Claude 5 release',
                      status: 'active',
                      last_price_dollars: '0.6400',
                      volume_24h_fp: '15000.00',
                    },
                  ],
                },
              ],
            }),
            { status: 200, headers: { 'content-type': 'application/json' } },
          );
        }
        if (u === METACULUS_AI_URL) {
          const hdrs = new Headers(init?.headers);
          seenMetaculusAuth = hdrs.get('authorization') ?? undefined;
          return new Response(
            JSON.stringify({
              results: [
                {
                  id: 40001,
                  slug: 'tsmc-2nm-ai-chips',
                  title: 'Will TSMC mass-produce AI chips below 2nm by 2028?',
                  nr_forecasters: 310,
                  question: {
                    aggregations: {
                      recency_weighted: { latest: { centers: [0.58] } },
                    },
                  },
                },
              ],
            }),
            { status: 200, headers: { 'content-type': 'application/json' } },
          );
        }
        if (u.startsWith('https://translate.googleapis.com/')) {
          return new Response(JSON.stringify([[['Bản dịch tiếng Việt', 'orig']]]), {
            status: 200,
            headers: { 'content-type': 'application/json' },
          });
        }
        return new Response('unavailable', { status: 503 });
      }),
    );

    const snap = await fetchAiForecasts(NOW);
    expect(seenMetaculusAuth).toBe('Token secret-meta-token');
    expect(snap.markets.map((m) => m.source)).toEqual(['kalshi', 'metaculus']);
    expect(snap.markets[0]).toMatchObject({
      id: 'kalshi:KXAI-27',
      prob: 0.64,
      url: 'https://kalshi.com/markets/kxai',
    });
    expect(snap.markets[1]).toMatchObject({
      id: 'metaculus:40001',
      prob: 0.58,
      traders: 310,
      url: 'https://www.metaculus.com/questions/40001/tsmc-2nm-ai-chips',
    });
  });
});
