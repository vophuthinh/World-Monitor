import { mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { fetchGnews, normalizeGnews, resetGnewsStateForTest } from '../server/collectors/news/gnews';

const body = { articles: [{ id: 'a1', title: 'Hello', url: 'https://x.test/a', publishedAt: '2026-12-15T01:00:00Z', source: { name: 'X' } }] };

describe('gnews budget', () => {
  beforeEach(() => {
    process.env.API_BUDGET_DIR = mkdtempSync(join(tmpdir(), 'budget-'));
    resetGnewsStateForTest();
    process.env.GNEWS_API_KEY = 'k';
    vi.stubGlobal('fetch', vi.fn(async () => new Response(JSON.stringify(body), { headers: { 'content-type': 'application/json' } })));
  });
  afterEach(() => { vi.unstubAllGlobals(); delete process.env.GNEWS_API_KEY; });

  it('parses publishedAt', () => {
    expect(normalizeGnews(body, 'world')[0].publishedAt).toBe(Date.parse('2026-12-15T01:00:00Z'));
  });
  it('one call per 30 min, never over cap', async () => {
    const t0 = Date.UTC(2026, 11, 15);
    for (let i = 0; i < 200; i++) await fetchGnews(t0 + i * 60_000); // 200 min
    const f = fetch as unknown as ReturnType<typeof vi.fn>;
    expect(f.mock.calls.length).toBeLessThanOrEqual(10);
    f.mockClear();
    const d1 = Date.UTC(2026, 11, 16);
    for (let i = 0; i < 1440; i++) await fetchGnews(d1 + i * 60_000); // one full day, polled every minute
    expect(f.mock.calls.length).toBeLessThanOrEqual(48);
  });
  it('no key, no call', async () => {
    delete process.env.GNEWS_API_KEY;
    expect(await fetchGnews()).toEqual([]);
    expect((fetch as unknown as ReturnType<typeof vi.fn>).mock.calls.length).toBe(0);
  });
});
