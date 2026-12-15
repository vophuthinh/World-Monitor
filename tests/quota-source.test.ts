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

  it('keeps every query represented and never exceeds maxItems when it does not divide evenly', async () => {
    // guardian: maxItems 14 over 4 queries (3.5 each), 20 items per answer, one tag per call
    process.env.GUARDIAN_API_KEY = 'k';
    let n = 0;
    vi.stubGlobal('fetch', vi.fn(async () => {
      const tag = `q${n++}`;
      const results = Array.from({ length: 20 }, (_, i) => ({ id: `${tag}-${i}`, webTitle: `${tag} ${i}`, webUrl: `https://x.test/${tag}-${i}`, webPublicationDate: '2026-12-15T01:00:00Z' }));
      return new Response(JSON.stringify({ response: { status: 'ok', results } }), { headers: { 'content-type': 'application/json' } });
    }));
    vi.resetModules();
    const g = await import('../server/collectors/news/guardian');
    let out: Awaited<ReturnType<typeof g.fetchGuardian>> = [];
    for (let i = 0; i < 4; i++) out = await g.fetchGuardian(Date.UTC(2026, 11, 15, 8) + i * 11 * 60_000);
    expect(fetchMock().mock.calls.length).toBe(4);
    expect(out.length).toBe(14);
    expect(new Set(out.map((x) => x.title.split(' ')[0]))).toEqual(new Set(['q0', 'q1', 'q2', 'q3']));
    delete process.env.GUARDIAN_API_KEY;
  });

  it('a story returned by two queries takes one slot', async () => {
    const same = { status: 'success', results: Array.from({ length: 5 }, (_, i) => ({ article_id: `s${i}`, title: `Same ${i}`, link: `https://x.test/s${i}`, pubDate: '2026-12-15 01:00:00' })) };
    stub(200, same);
    const m = await fresh();
    let out: Awaited<ReturnType<Mod['fetchNewsdata']>> = [];
    for (let i = 0; i < 2; i++) out = await m.fetchNewsdata(Date.UTC(2026, 11, 15, 8) + i * 21 * 60_000);
    expect(out.length).toBe(5);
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
  it('only plain request metadata is forwarded on a cross-origin redirect', async () => {
    const { stripCredentialHeaders } = await import('../server/lib/http');
    const h = { 'X-ACCESS-KEY': 'a', 'X-Api-Key': 'b', Authorization: 'c', 'api-key': 'd', 'x-rapidapi-key': 'e', 'x-rapidapi-host': 'h', Accept: 'j' };
    expect(Object.keys(stripCredentialHeaders({ ...h, 'x-some-new-key': 'z', 'User-Agent': 'u' })).sort()).toEqual(['Accept', 'User-Agent']);
  });
});

describe('vietnam vs world split, ambiguous words', () => {
  it('Vietnamese words that look like country names stay domestic', async () => {
    process.env.API_BUDGET_DIR = mkdtempSync(join(tmpdir(), 'budget-'));
    process.env.CURRENTS_API_KEY = 'k';
    vi.resetModules();
    const c = await import('../server/collectors/news/currents');
    const t = (id: string, title: string) => ({ id, title, url: `https://x.test/${id}`, published: '2026-12-15 01:00:00 +0000' });
    vi.stubGlobal('fetch', vi.fn(async () => new Response(JSON.stringify({ status: 'ok', news: [
      t('a', 'Thị trường mỹ phẩm tăng trưởng mạnh'),
      t('b', 'Đạo đức nghề nghiệp của giáo viên'),
      t('c', 'Pháp luật về dữ liệu cá nhân có hiệu lực'),
      t('d', 'Khánh thành cầu mới ở Nga Sơn'),
      t('e', 'Mỹ Tho đón du khách dịp cuối năm'),
    ] }), { headers: { 'content-type': 'application/json' } })));
    const out = await c.fetchCurrents(Date.UTC(2026, 11, 15, 12));
    expect(out.map((x) => x.category)).toEqual(['vietnam', 'vietnam', 'vietnam', 'vietnam', 'vietnam']);
    vi.unstubAllGlobals();
    delete process.env.CURRENTS_API_KEY;
  });

  it('a budget file holding null pauses the source instead of throwing', async () => {
    const dir = mkdtempSync(join(tmpdir(), 'budget-'));
    process.env.API_BUDGET_DIR = dir;
    process.env.CURRENTS_API_KEY = 'k';
    writeFileSync(join(dir, 'api-budget-currents.json'), 'null');
    vi.resetModules();
    const c = await import('../server/collectors/news/currents');
    const f = vi.fn(async () => new Response('{}'));
    vi.stubGlobal('fetch', f);
    await expect(c.fetchCurrents(Date.UTC(2026, 11, 15, 12))).resolves.toEqual([]);
    expect(f).not.toHaveBeenCalled();
  });
});
