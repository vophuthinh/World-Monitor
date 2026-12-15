import { mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { fetchGuardian, normalizeGuardian, resetGuardianStateForTest } from '../server/collectors/news/guardian';

const body = { response: { status: 'ok', results: [{ id: 'a1', webTitle: 'Hello', webUrl: 'https://x.test/a', webPublicationDate: '2026-12-15T01:00:00Z' }] } };

describe('guardian budget', () => {
  beforeEach(() => {
    process.env.API_BUDGET_DIR = mkdtempSync(join(tmpdir(), 'budget-'));
    resetGuardianStateForTest();
    process.env.GUARDIAN_API_KEY = 'k';
    vi.stubGlobal('fetch', vi.fn(async () => new Response(JSON.stringify(body), { headers: { 'content-type': 'application/json' } })));
  });
  afterEach(() => { vi.unstubAllGlobals(); delete process.env.GUARDIAN_API_KEY; delete process.env.API_BUDGET_DIR; });

  it('parses webPublicationDate', () => {
    expect(normalizeGuardian(body, 'world')[0].publishedAt).toBe(Date.parse('2026-12-15T01:00:00Z'));
  });
  it('one call per 10 min, exactly 144 in a day of per-minute polling', async () => {
    const f = fetch as unknown as ReturnType<typeof vi.fn>;
    const d = Date.UTC(2026, 11, 16);
    for (let i = 0; i < 1440; i++) await fetchGuardian(d + i * 60_000);
    expect(f.mock.calls.length).toBe(144);
  });
  it('no key, no call', async () => {
    delete process.env.GUARDIAN_API_KEY;
    expect(await fetchGuardian()).toEqual([]);
    expect((fetch as unknown as ReturnType<typeof vi.fn>).mock.calls.length).toBe(0);
  });
});

describe('guardian item share per query', () => {
  afterEach(() => { vi.unstubAllGlobals(); delete process.env.GUARDIAN_API_KEY; delete process.env.API_BUDGET_DIR; });
  it('a fresher query cannot take every slot', async () => {
    process.env.API_BUDGET_DIR = mkdtempSync(join(tmpdir(), 'budget-'));
    process.env.GUARDIAN_API_KEY = 'k';
    resetGuardianStateForTest();
    const mk = (tag: string, ts: number) => ({
      response: { status: 'ok', results: Array.from({ length: 20 }, (_, i) => ({ id: `${tag}${i}`, webTitle: `${tag} ${i}`, webUrl: `https://x.test/${tag}${i}`, webPublicationDate: new Date(ts - i * 1000).toISOString() })) },
    });
    const fresh = Date.UTC(2026, 11, 15, 12);
    const bodies = [mk('w', fresh), mk('v', fresh - 3_600_000), mk('b', fresh - 7_200_000), mk('d', fresh - 10_800_000)];
    let n = 0;
    vi.stubGlobal('fetch', vi.fn(async () => new Response(JSON.stringify(bodies[n++]), { headers: { 'content-type': 'application/json' } })));
    let items: Awaited<ReturnType<typeof fetchGuardian>> = [];
    for (let i = 0; i < 4; i++) items = await fetchGuardian(Date.UTC(2026, 11, 15, 12) + i * 11 * 60_000);
    const tags = new Set(items.map((x) => x.title[0]));
    expect(tags).toEqual(new Set(['w', 'v', 'b', 'd']));
    expect(items.length).toBeLessThanOrEqual(14);
  });
});
