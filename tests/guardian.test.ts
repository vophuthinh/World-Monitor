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
  afterEach(() => { vi.unstubAllGlobals(); delete process.env.GUARDIAN_API_KEY; });

  it('parses webPublicationDate', () => {
    expect(normalizeGuardian(body, 'world')[0].publishedAt).toBe(Date.parse('2026-12-15T01:00:00Z'));
  });
  it('one call per 10 min, <=144 in a day of per-minute polling', async () => {
    const f = fetch as unknown as ReturnType<typeof vi.fn>;
    const d = Date.UTC(2026, 11, 16);
    for (let i = 0; i < 1440; i++) await fetchGuardian(d + i * 60_000);
    expect(f.mock.calls.length).toBeLessThanOrEqual(144);
  });
  it('no key, no call', async () => {
    delete process.env.GUARDIAN_API_KEY;
    expect(await fetchGuardian()).toEqual([]);
    expect((fetch as unknown as ReturnType<typeof vi.fn>).mock.calls.length).toBe(0);
  });
});
