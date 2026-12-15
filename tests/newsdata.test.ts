import { mkdtempSync, readFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { fetchNewsdata, normalizeNewsdata, resetNewsdataStateForTest } from '../server/collectors/news/newsdata';

const body = { status: 'success', results: [{ article_id: 'a1', title: 'Hello', link: 'https://x.test/a', pubDate: '2026-12-15 01:00:00', source_name: 'X' }] };

describe('newsdata budget', () => {
  beforeEach(() => {
    process.env.API_BUDGET_DIR = mkdtempSync(join(tmpdir(), 'budget-'));
    resetNewsdataStateForTest();
    process.env.NEWSDATA_API_KEY = 'k';
    vi.stubGlobal('fetch', vi.fn(async () => new Response(JSON.stringify(body), { headers: { 'content-type': 'application/json' } })));
  });
  afterEach(() => { vi.unstubAllGlobals(); delete process.env.NEWSDATA_API_KEY; delete process.env.API_BUDGET_DIR; });

  it('parses UTC pubDate', () => {
    expect(normalizeNewsdata(body, 'world')[0].publishedAt).toBe(Date.parse('2026-12-15T01:00:00Z'));
  });
  it('exactly one call per 20 min', async () => {
    const t0 = Date.UTC(2026, 11, 15);
    for (let i = 0; i < 200; i++) await fetchNewsdata(t0 + i * 60_000); // 200 min
    const f = fetch as unknown as ReturnType<typeof vi.fn>;
    expect(f.mock.calls.length).toBe(10);
    f.mockClear();
    const d1 = Date.UTC(2026, 11, 16);
    for (let i = 0; i < 1440; i++) await fetchNewsdata(d1 + i * 60_000); // one full day, polled every minute
    expect(f.mock.calls.length).toBe(72);
  });
  it('no key, no call', async () => {
    delete process.env.NEWSDATA_API_KEY;
    expect(await fetchNewsdata()).toEqual([]);
    expect((fetch as unknown as ReturnType<typeof vi.fn>).mock.calls.length).toBe(0);
  });
});

describe('newsdata persisted budget', () => {
  it('a 429 spends the whole period budget and persists it', async () => {
    process.env.API_BUDGET_DIR = mkdtempSync(join(tmpdir(), 'budget-'));
    process.env.NEWSDATA_API_KEY = 'k';
    resetNewsdataStateForTest();
    const t = Date.UTC(2026, 11, 17, 10);
    const f = vi.fn(async () => new Response('{}', { status: 429 }));
    vi.stubGlobal('fetch', f);
    await fetchNewsdata(t);
    const first = f.mock.calls.length;
    for (let i = 1; i < 40; i++) await fetchNewsdata(t + i * 20 * 60_000); // rest of the UTC day, paced
    expect(f.mock.calls.length).toBe(first);
    const file = join(process.env.API_BUDGET_DIR!, 'api-budget-newsdata.json');
    expect(JSON.parse(readFileSync(file, 'utf8')).used).toBe(100); // 429 spent the whole day's budget
    vi.unstubAllGlobals();
    delete process.env.NEWSDATA_API_KEY;
  });
});

describe('outlet root', () => {
  it('folds aggregator names into the RSS outlet, so one outlet is not two sources', async () => {
    const { extractOutletRootName: root } = await import('../server/collectors/news/dedup');
    expect(root('vnexpress.net (currents)')).toBe(root('VnExpress Thế giới'));
    expect(root('Báo VietNamNet (Google News)')).toBe(root('VietNamNet Kinh doanh'));
    expect(root('The Guardian (API)')).toBe(root('The Guardian World'));
    expect(root('Al Jazeera English (newsapi.org)')).toBe(root('Al Jazeera'));
    expect(root('aljazeera.com (worldnewsapi)')).toBe(root('Al Jazeera'));
    expect(root('bbc.co.uk (worldnewsapi)')).toBe(root('BBC World'));
    expect(root('nld.com.vn (currents)')).toBe(root('Người Lao Động Kinh tế'));
    expect(root('Reuters (newsapi.org)')).not.toBe(root('BBC World'));
  });
});

describe('category hygiene', () => {
  it('drops press-release wires and moves cyber incidents out of finance', async () => {
    const { isRelevantNews } = await import('../server/collectors/news/dedup');
    const item = (url: string) => ({ id: 'x', title: 'Economy stocks rally on trade news', source: 's', category: 'finance' as const, publishedAt: 1, url });
    expect(isRelevantNews(item('https://www.prnewswire.com/news-releases/x.html'))).toBe(false);
    expect(isRelevantNews(item('https://www.reuters.com/markets/x'))).toBe(true);

    process.env.API_BUDGET_DIR = mkdtempSync(join(tmpdir(), 'budget-'));
    process.env.GUARDIAN_API_KEY = 'k';
    const { fetchGuardian, resetGuardianStateForTest } = await import('../server/collectors/news/guardian');
    resetGuardianStateForTest();
    // each query answers with its own ids: the same story from two queries would rightly take one slot
    let call = 0;
    const answer = () => {
      const c = call++;
      return { response: { status: 'ok', results: [
        { id: `a${c}`, webTitle: 'Hackers access Sainsbury customer data', webUrl: `https://x.test/a${c}`, webPublicationDate: '2026-12-15T01:00:00Z' },
        { id: `b${c}`, webTitle: 'Bank raises interest rates', webUrl: `https://x.test/b${c}`, webPublicationDate: '2026-12-15T01:00:00Z' },
      ] } };
    };
    let n = 0;
    vi.stubGlobal('fetch', vi.fn(async () => new Response(JSON.stringify(answer()), { headers: { 'content-type': 'application/json' } })));
    let out: Awaited<ReturnType<typeof fetchGuardian>> = [];
    for (let i = 0; i < 3; i++) out = await fetchGuardian(Date.UTC(2026, 11, 15, 12) + n++ * 11 * 60_000);
    const byTitle = Object.fromEntries(out.filter((x) => x.category !== 'world').map((x) => [x.title, x.category]));
    expect(byTitle['Hackers access Sainsbury customer data']).toBe('tech');
    expect(byTitle['Bank raises interest rates']).toBe('finance');
    vi.unstubAllGlobals();
    delete process.env.GUARDIAN_API_KEY;
  });
});

describe('vietnam vs world split', () => {
  it('moves foreign-affairs headlines from Vietnamese outlets to world, keeps domestic ones', async () => {
    process.env.API_BUDGET_DIR = mkdtempSync(join(tmpdir(), 'budget-'));
    process.env.CURRENTS_API_KEY = 'k';
    const { fetchCurrents, resetCurrentsStateForTest } = await import('../server/collectors/news/currents');
    resetCurrentsStateForTest();
    const t = (id: string, title: string) => ({ id, title, url: `https://x.test/${id}`, published: '2026-12-15 01:00:00 +0000' });
    const resp = { status: 'ok', news: [
      t('a', 'Nga nói về sự chỉ trích của châu Âu liên quan đến Ukraine tại G20'),
      t('b', 'Tổng Bí thư Tô Lâm gặp Tổng thống Uzbekistan'),
      t('c', 'Công an Huế khởi tố 79 vụ trong đợt cao điểm'),
    ] };
    vi.stubGlobal('fetch', vi.fn(async () => new Response(JSON.stringify(resp), { headers: { 'content-type': 'application/json' } })));
    const out = await fetchCurrents(Date.UTC(2026, 11, 15, 12)); // first query is the Vietnamese one; 3 items per query
    const cat = Object.fromEntries(out.map((x) => [x.url.slice(-1), x.category]));
    expect(cat).toEqual({ a: 'world', b: 'vietnam', c: 'vietnam' });
    vi.unstubAllGlobals();
    delete process.env.CURRENTS_API_KEY;
  });
});
