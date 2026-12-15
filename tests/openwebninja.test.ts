import { mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { fetchOpenWebNinja, normalizeOpenWebNinja, resetOpenWebNinjaStateForTest } from '../server/collectors/news/openwebninja';

const body = { status: 'OK', data: [{ article_id: 'a1', title: 'Hello', link: 'https://x.test/a', published_datetime_utc: '2026-12-15T01:00:00.000Z', source_name: 'X' }] };
const mockFetch = () =>
  vi.stubGlobal('fetch', vi.fn(async () => new Response(JSON.stringify(body), { headers: { 'content-type': 'application/json' } })));

describe('openwebninja monthly budget', () => {
  beforeEach(() => {
    process.env.API_BUDGET_DIR = mkdtempSync(join(tmpdir(), 'budget-'));
    process.env.OPENWEBNINJA_API_KEY = 'k';
    resetOpenWebNinjaStateForTest();
    mockFetch();
  });
  afterEach(() => { vi.unstubAllGlobals(); delete process.env.OPENWEBNINJA_API_KEY; delete process.env.API_BUDGET_DIR; });

  it('parses published_datetime_utc', () => {
    expect(normalizeOpenWebNinja(body, 'world')[0].publishedAt).toBe(Date.parse('2026-12-15T01:00:00Z'));
  });
  it('one call per 12 h, exactly 62 in a 31-day month polled every 10 min', async () => {
    const f = fetch as unknown as ReturnType<typeof vi.fn>;
    const t0 = Date.UTC(2026, 11, 1);
    for (let i = 0; i < 31 * 144; i++) await fetchOpenWebNinja(t0 + i * 600_000);
    expect(f.mock.calls.length).toBe(62);
  });
  it('a restart keeps the last items and does not spend a call', async () => {
    const f = fetch as unknown as ReturnType<typeof vi.fn>;
    const t = Date.UTC(2026, 11, 5, 8);
    await fetchOpenWebNinja(t);
    vi.resetModules(); // fresh in-memory state, same budget dir
    const fresh = await import('../server/collectors/news/openwebninja');
    const items = await fresh.fetchOpenWebNinja(t + 60_000);
    expect(f.mock.calls.length).toBe(1);
    expect(items.length).toBeGreaterThan(0);
  });
  it('no key, no call', async () => {
    delete process.env.OPENWEBNINJA_API_KEY;
    expect(await fetchOpenWebNinja()).toEqual([]);
    expect((fetch as unknown as ReturnType<typeof vi.fn>).mock.calls.length).toBe(0);
  });
});

describe('openwebninja monthly accounting', () => {
  it('the cap is per calendar month, not per day', async () => {
    const { mkdirSync, writeFileSync } = await import('node:fs');
    process.env.API_BUDGET_DIR = mkdtempSync(join(tmpdir(), 'budget-'));
    process.env.OPENWEBNINJA_API_KEY = 'k';
    mkdirSync(process.env.API_BUDGET_DIR, { recursive: true });
    writeFileSync(join(process.env.API_BUDGET_DIR, 'api-budget-openwebninja.json'), JSON.stringify({ day: '2026-12', used: 70, lastCallAt: 0, nextQuery: 0 }));
    mockFetch();
    vi.resetModules();
    const m = await import('../server/collectors/news/openwebninja');
    const f = fetch as unknown as ReturnType<typeof vi.fn>;
    await m.fetchOpenWebNinja(Date.UTC(2026, 11, 31, 12)); // same month, cap reached
    expect(f.mock.calls.length).toBe(0);
    await m.fetchOpenWebNinja(Date.UTC(2027, 0, 1, 0, 1)); // new month
    expect(f.mock.calls.length).toBe(1);
    vi.unstubAllGlobals();
    delete process.env.OPENWEBNINJA_API_KEY;
  });
});
