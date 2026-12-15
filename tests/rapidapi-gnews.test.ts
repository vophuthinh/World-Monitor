import { mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { fetchRapidGnews, normalizeRapidGnews, resetRapidGnewsStateForTest } from '../server/collectors/news/rapidapi-gnews';

const body = { status: 'success', items: [{ newsUrl: 'https://x.test/a', publisher: 'X', title: 'Hello', timestamp: '1797319020000' }] };
const mockFetch = () =>
  vi.stubGlobal('fetch', vi.fn(async () => new Response(JSON.stringify(body), { headers: { 'content-type': 'application/json' } })));

describe('rapidapi-gnews monthly budget', () => {
  beforeEach(() => {
    process.env.API_BUDGET_DIR = mkdtempSync(join(tmpdir(), 'budget-'));
    process.env.RAPIDAPI_KEY = 'k';
    resetRapidGnewsStateForTest();
    mockFetch();
  });
  afterEach(() => { vi.unstubAllGlobals(); delete process.env.RAPIDAPI_KEY; delete process.env.API_BUDGET_DIR; });

  it('parses epoch-ms timestamp', () => {
    expect(normalizeRapidGnews(body, 'world')[0].publishedAt).toBe(1797319020000);
  });
  it('one call per 62 h, exactly 12 in a 31-day month polled every 10 min', async () => {
    const f = fetch as unknown as ReturnType<typeof vi.fn>;
    const t0 = Date.UTC(2026, 11, 1);
    for (let i = 0; i < 31 * 144; i++) await fetchRapidGnews(t0 + i * 600_000);
    expect(f.mock.calls.length).toBe(12);
  });
  it('a restart keeps the last items and does not spend a call', async () => {
    const f = fetch as unknown as ReturnType<typeof vi.fn>;
    const t = Date.UTC(2026, 11, 5, 8);
    await fetchRapidGnews(t);
    vi.resetModules(); // fresh in-memory state, same budget dir
    const fresh = await import('../server/collectors/news/rapidapi-gnews');
    const items = await fresh.fetchRapidGnews(t + 60_000);
    expect(f.mock.calls.length).toBe(1);
    expect(items.length).toBeGreaterThan(0);
  });
  it('no key, no call', async () => {
    delete process.env.RAPIDAPI_KEY;
    expect(await fetchRapidGnews()).toEqual([]);
    expect((fetch as unknown as ReturnType<typeof vi.fn>).mock.calls.length).toBe(0);
  });
});
