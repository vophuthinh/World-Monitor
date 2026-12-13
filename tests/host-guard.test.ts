import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { fetchTextWithTimeout, resetHostGuard } from '../server/lib/http';

describe('outbound host guard', () => {
  let calls: number[];
  let reply: () => Response;
  const get = (url: string) => fetchTextWithTimeout(url, { retries: 0 }).then(() => 'ok', (e: Error) => e.message);

  beforeEach(() => {
    vi.useFakeTimers({ now: 0 });
    resetHostGuard({ spacing: true });
    calls = [];
    reply = () => new Response('x');
    vi.stubGlobal('fetch', vi.fn(async () => (calls.push(Date.now()), reply())));
  });
  afterEach(() => {
    vi.useRealTimers();
    vi.unstubAllGlobals();
  });

  it('spaces requests to one host but not to different hosts', async () => {
    const all = Promise.all([
      get('https://news.google.com/a'),
      get('https://news.google.com/b'),
      get('https://news.google.com/c'),
      get('https://example.org/a'),
    ]);
    await vi.runAllTimersAsync();
    await all;
    expect(calls.sort((a, b) => a - b)).toEqual([0, 0, 1000, 2000]);
  });

  it('pauses the whole host after a 429 for as long as Retry-After asks', async () => {
    reply = () => new Response('slow down', { status: 429, headers: { 'retry-after': '120' } });
    await get('https://example.org/a');
    reply = () => new Response('x');
    const blocked = get('https://example.org/b');
    await vi.runAllTimersAsync();
    expect(await blocked).toContain('429');
    expect(calls).toHaveLength(1);

    vi.setSystemTime(121_000);
    const after = get('https://example.org/b');
    await vi.runAllTimersAsync();
    expect(await after).toBe('ok');
  });

  it('drops requests already queued when the host turns a 429', async () => {
    reply = () => new Response('', { status: 429 });
    const all = Promise.all([get('https://example.org/a'), get('https://example.org/b')]);
    await vi.runAllTimersAsync();
    await all;
    expect(calls).toHaveLength(1);
  });

  it('pauses only the refused URL after a 403', async () => {
    reply = () => new Response('no', { status: 403 });
    await get('https://example.org/a');
    reply = () => new Response('x');
    const same = get('https://example.org/a');
    const other = get('https://example.org/b');
    await vi.runAllTimersAsync();
    expect(await same).toContain('403');
    expect(await other).toBe('ok');
    expect(calls).toHaveLength(2);
  });
});
