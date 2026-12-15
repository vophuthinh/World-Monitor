import { mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { fetchCurrents, normalizeCurrents, resetCurrentsStateForTest } from '../server/collectors/news/currents';

const body = { status: 'ok', news: [{ id: 'a1', title: 'Hello', url: 'https://www.x.test/a', published: '2026-12-15 01:00:00 +0000' }] };

describe('currents budget', () => {
  beforeEach(() => {
    process.env.API_BUDGET_DIR = mkdtempSync(join(tmpdir(), 'budget-'));
    resetCurrentsStateForTest();
    process.env.CURRENTS_API_KEY = 'k';
    vi.stubGlobal('fetch', vi.fn(async () => new Response(JSON.stringify(body), { headers: { 'content-type': 'application/json' } })));
  });
  afterEach(() => { vi.unstubAllGlobals(); delete process.env.CURRENTS_API_KEY; delete process.env.API_BUDGET_DIR; });

  it('parses published as UTC', () => {
    expect(normalizeCurrents(body, 'world')[0].publishedAt).toBe(Date.parse('2026-12-15T01:00:00Z'));
  });
  it('one call per 15 min, exactly 96 in a day of per-minute polling', async () => {
    const f = fetch as unknown as ReturnType<typeof vi.fn>;
    const d = Date.UTC(2026, 11, 16);
    for (let i = 0; i < 1440; i++) await fetchCurrents(d + i * 60_000);
    expect(f.mock.calls.length).toBe(96);
  });
  it('no key, no call', async () => {
    delete process.env.CURRENTS_API_KEY;
    expect(await fetchCurrents()).toEqual([]);
    expect((fetch as unknown as ReturnType<typeof vi.fn>).mock.calls.length).toBe(0);
  });
});
