import { mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { fetchWorldNews, normalizeWorldNews, resetWorldNewsStateForTest } from '../server/collectors/news/worldnews';

const body = { news: [{ id: 1, title: 'Hello', url: 'https://x.test/a', publish_date: '2026-12-15 01:00:00' }] };

describe('worldnews budget', () => {
  beforeEach(() => {
    process.env.API_BUDGET_DIR = mkdtempSync(join(tmpdir(), 'budget-'));
    resetWorldNewsStateForTest();
    process.env.WORLDNEWS_API_KEY = 'k';
    vi.stubGlobal('fetch', vi.fn(async () => new Response(JSON.stringify(body), { headers: { 'content-type': 'application/json' } })));
  });
  afterEach(() => { vi.unstubAllGlobals(); delete process.env.WORLDNEWS_API_KEY; delete process.env.API_BUDGET_DIR; });

  it('parses publish_date', () => {
    expect(normalizeWorldNews(body, 'world')[0].publishedAt).toBe(Date.parse('2026-12-15T01:00:00Z'));
  });
  it('one call per 60 min, exactly 24 in a day of per-minute polling', async () => {
    const f = fetch as unknown as ReturnType<typeof vi.fn>;
    const d = Date.UTC(2026, 11, 16);
    for (let i = 0; i < 1440; i++) await fetchWorldNews(d + i * 60_000);
    expect(f.mock.calls.length).toBe(24);
  });
  it('no key, no call', async () => {
    delete process.env.WORLDNEWS_API_KEY;
    expect(await fetchWorldNews()).toEqual([]);
    expect((fetch as unknown as ReturnType<typeof vi.fn>).mock.calls.length).toBe(0);
  });
});
