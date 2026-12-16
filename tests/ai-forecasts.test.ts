import { describe, expect, it } from 'vitest';
import { classifyTheme, normalizeManifold, normalizePolymarketAi, parseBriefFeed } from '../server/collectors/ai-forecasts';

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
