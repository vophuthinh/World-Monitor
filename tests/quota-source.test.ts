import { mkdirSync, mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

type Mod = typeof import('../server/collectors/news/newsdata');
const ok = { status: 'success', results: [{ article_id: 'a', title: 'Hello', link: 'https://x.test/a', pubDate: '2026-12-15 01:00:00' }] };
const fetchMock = () => fetch as unknown as ReturnType<typeof vi.fn>;
const stub = (status = 200, body: unknown = ok) =>
  vi.stubGlobal('fetch', vi.fn(async () => new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json' } })));
const budgetFile = () => join(process.env.API_BUDGET_DIR!, 'api-budget-newsdata.json');
const fresh = async (): Promise<Mod> => {
  vi.resetModules(); // same budget dir, empty memory: what a restart looks like
  return import('../server/collectors/news/newsdata');
};

describe('quota source', () => {
  beforeEach(() => {
    process.env.API_BUDGET_DIR = mkdtempSync(join(tmpdir(), 'budget-'));
    process.env.NEWSDATA_API_KEY = 'k';
    stub();
  });
  afterEach(() => { vi.unstubAllGlobals(); delete process.env.NEWSDATA_API_KEY; });

  it('a restart keeps the budget and the items, and spends no call inside the interval', async () => {
    const t = Date.UTC(2026, 11, 15, 8);
    await (await fresh()).fetchNewsdata(t);
    const items = await (await fresh()).fetchNewsdata(t + 60_000);
    expect(fetchMock().mock.calls.length).toBe(1);
    expect(items.length).toBe(1);
    expect(JSON.parse(readFileSync(budgetFile(), 'utf8')).used).toBe(1);
  });

  it('blocks at the cap and allows calls again on the next day', async () => {
    const t = Date.UTC(2026, 11, 15, 8);
    mkdirSync(process.env.API_BUDGET_DIR!, { recursive: true });
    writeFileSync(budgetFile(), JSON.stringify({ day: '2026-12-15', used: 99, lastCallAt: 0, nextQuery: 0 }));
    const m = await fresh();
    await m.fetchNewsdata(t); // 100th and last call of the day
    await m.fetchNewsdata(t + 3 * 3_600_000);
    expect(fetchMock().mock.calls.length).toBe(1);
    await m.fetchNewsdata(Date.UTC(2026, 11, 16, 0, 1));
    expect(fetchMock().mock.calls.length).toBe(2);
  });

  it('a 401 spends the rest of the period; the next day resumes', async () => {
    stub(401, {});
    const m = await fresh();
    const t = Date.UTC(2026, 11, 15, 8);
    await m.fetchNewsdata(t);
    for (let i = 1; i < 40; i++) await m.fetchNewsdata(t + i * 20 * 60_000); // 13 h, still the same UTC day
    expect(JSON.parse(readFileSync(budgetFile(), 'utf8')).used).toBe(100);
    expect(fetchMock().mock.calls.length).toBe(1);
    stub(); // new mock, counts from 0
    await m.fetchNewsdata(t + 24 * 3_600_000);
    expect(fetchMock().mock.calls.length).toBe(1);
  });

  it('a damaged budget file pauses the source instead of resetting it', async () => {
    mkdirSync(process.env.API_BUDGET_DIR!, { recursive: true });
    writeFileSync(budgetFile(), '{"day":"2026-12-1');
    const m = await fresh();
    await m.fetchNewsdata(Date.UTC(2026, 11, 15, 8));
    expect(fetchMock().mock.calls.length).toBe(0);
  });

  it('serves cached items only while they are fresh', async () => {
    const t = Date.UTC(2026, 11, 15, 8);
    expect((await (await fresh()).fetchNewsdata(t)).length).toBe(1);
    // Freeze the budget (cap reached) so no new call refreshes the cache. Fresh window: 20 min x 4 queries x 2 = 160 min.
    const saved = JSON.parse(readFileSync(budgetFile(), 'utf8'));
    writeFileSync(budgetFile(), JSON.stringify({ ...saved, used: 100 }));
    expect((await (await fresh()).fetchNewsdata(t + 159 * 60_000)).length).toBe(1);
    expect((await (await fresh()).fetchNewsdata(t + 161 * 60_000)).length).toBe(0);
  });

  it('never returns more than maxItems, even when queries do not divide it evenly', async () => {
    const many = { status: 'success', results: Array.from({ length: 10 }, (_, i) => ({ article_id: `a${i}`, title: `T ${i}`, link: `https://x.test/${i}`, pubDate: '2026-12-15 01:00:00' })) };
    stub(200, many);
    const m = await fresh();
    let out: Awaited<ReturnType<Mod['fetchNewsdata']>> = [];
    for (let i = 0; i < 4; i++) out = await m.fetchNewsdata(Date.UTC(2026, 11, 15, 8) + i * 21 * 60_000);
    expect(out.length).toBe(8); // newsdata maxItems, 4 queries x 10 items available
  });
});

describe('outlet root', () => {
  it('survives labels that match Object.prototype keys', async () => {
    const { extractOutletRootName: root } = await import('../server/collectors/news/dedup');
    expect(root('constructor')).toBe('constructor');
    expect(root('__proto__')).toBe('__proto__');
  });
});

describe('credential headers', () => {
  it('every key header used by the news sources is stripped on a cross-origin redirect', async () => {
    const { stripCredentialHeaders } = await import('../server/lib/http');
    const h = { 'X-ACCESS-KEY': 'a', 'X-Api-Key': 'b', Authorization: 'c', 'api-key': 'd', 'x-rapidapi-key': 'e', 'x-rapidapi-host': 'h', Accept: 'j' };
    expect(Object.keys(stripCredentialHeaders(h)).sort()).toEqual(['Accept', 'x-rapidapi-host']);
  });
});
