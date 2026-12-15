import { mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { fetchNewsapi, normalizeNewsapi, resetNewsapiStateForTest } from '../server/collectors/news/newsapi';

const body = { status: 'ok', articles: [{ title: 'Hello', url: 'https://x.test/a', publishedAt: '2026-12-15T01:00:00Z', source: { name: 'X' } }] };

describe('newsapi budget', () => {
  beforeEach(() => {
    process.env.API_BUDGET_DIR = mkdtempSync(join(tmpdir(), 'budget-'));
    resetNewsapiStateForTest();
    process.env.NEWSAPI_API_KEY = 'k';
    vi.stubGlobal('fetch', vi.fn(async () => new Response(JSON.stringify(body), { headers: { 'content-type': 'application/json' } })));
  });
  afterEach(() => { vi.unstubAllGlobals(); delete process.env.NEWSAPI_API_KEY; delete process.env.API_BUDGET_DIR; });

  it('parses publishedAt', () => {
    expect(normalizeNewsapi(body, 'world')[0].publishedAt).toBe(Date.parse('2026-12-15T01:00:00Z'));
  });
  it('one call per 40 min, exactly 36 in a day of per-minute polling', async () => {
    const f = fetch as unknown as ReturnType<typeof vi.fn>;
    const d = Date.UTC(2026, 11, 16);
    for (let i = 0; i < 1440; i++) await fetchNewsapi(d + i * 60_000);
    expect(f.mock.calls.length).toBe(36);
  });
  it('no key, no call', async () => {
    delete process.env.NEWSAPI_API_KEY;
    expect(await fetchNewsapi()).toEqual([]);
    expect((fetch as unknown as ReturnType<typeof vi.fn>).mock.calls.length).toBe(0);
  });
});
