import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const apiItem = (i: number, id = `guardian:${i}`) => ({
  id, title: `API story ${i}`, source: 'The Guardian (API)', category: 'world' as const, streamSource: 'rss' as const,
  publishedAt: Date.UTC(2026, 11, 14) - i * 1000, url: `https://api.test/${i}`,
});
const apiList = vi.hoisted(() => ({ items: [] as unknown[] }));

vi.mock('../server/collectors/news/newsdata', () => ({ fetchNewsdata: async () => apiList.items }));
vi.mock('../server/collectors/news/gnews', () => ({ fetchGnews: async () => [] }));
vi.mock('../server/collectors/news/currents', () => ({ fetchCurrents: async () => [] }));
vi.mock('../server/collectors/news/guardian', () => ({ fetchGuardian: async () => [] }));
vi.mock('../server/collectors/news/newsapi', () => ({ fetchNewsapi: async () => [] }));
vi.mock('../server/collectors/news/worldnews', () => ({ fetchWorldNews: async () => [] }));
vi.mock('../server/collectors/news/openwebninja', () => ({ fetchOpenWebNinja: async () => [] }));
vi.mock('../server/collectors/news/rapidapi-gnews', () => ({ fetchRapidGnews: async () => [] }));
vi.mock('../server/lib/translator', async (orig) => ({
  ...(await orig<typeof import('../server/lib/translator')>()),
  globalViTranslator: { enrichNewsItems: async (x: unknown[]) => x },
}));

const rss = (n: number, seed: string) =>
  `<?xml version="1.0"?><rss version="2.0"><channel>${Array.from({ length: n }, (_, i) =>
    `<item><title>RSS ${seed} story ${i}</title><link>https://rss.test/${seed}/${i}</link><pubDate>${new Date(Date.UTC(2026, 11, 15, 12) - i * 60_000).toUTCString()}</pubDate></item>`).join('')}</channel></rss>`;

describe('fetchCuratedRssNews orchestration', () => {
  beforeEach(() => { vi.resetModules(); });
  afterEach(() => { vi.unstubAllGlobals(); });

  it('throws when every RSS feed fails, even if cached API items exist', async () => {
    apiList.items = [apiItem(1)];
    vi.stubGlobal('fetch', vi.fn(async () => new Response('nope', { status: 500 })));
    const { fetchCuratedRssNews } = await import('../server/collectors/polymarket-news');
    await expect(fetchCuratedRssNews()).rejects.toThrow(/All curated RSS feeds failed/);
  }, 60_000);

  it('throws when only USGS answers (earthquake is not curated RSS)', async () => {
    apiList.items = [apiItem(1)];
    const quake = { features: [{ id: 'q1', properties: { mag: 6.5, place: '10 km N of Test', time: Date.now(), url: 'https://earthquake.usgs.gov/q1', title: 'M 6.5 - Test' }, geometry: { coordinates: [0, 0, 10] } }] };
    vi.stubGlobal('fetch', vi.fn(async (url: string | URL) =>
      String(url).includes('earthquake.usgs.gov') ? new Response(JSON.stringify(quake), { status: 200 }) : new Response('nope', { status: 500 })));
    const { fetchCuratedRssNews } = await import('../server/collectors/polymarket-news');
    await expect(fetchCuratedRssNews()).rejects.toThrow(/All curated RSS feeds failed/);
  }, 60_000);

  it('keeps API items outside the RSS cut and the whole result inside 185', async () => {
    apiList.items = Array.from({ length: 58 }, (_, i) => apiItem(i));
    let n = 0;
    vi.stubGlobal('fetch', vi.fn(async () =>
      new Response(rss(12, `f${n++}`), { headers: { 'content-type': 'application/rss+xml' } })));
    const { fetchCuratedRssNews } = await import('../server/collectors/polymarket-news');
    const out = await fetchCuratedRssNews();
    expect(out.length).toBeLessThanOrEqual(185);
    expect(out.filter((i) => i.id.startsWith('guardian:')).length).toBe(58); // older than every RSS item, still kept
    expect(out.filter((i) => !i.id.startsWith('guardian:')).length).toBeGreaterThan(100);
  }, 120_000);
});
