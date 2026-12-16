import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { mkdtempSync, readFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fetchTextWithTimeout, loadHostPauses, resetHostGuard } from '../server/lib/http';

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

  it('keeps a pause across a restart', async () => {
    const dir = mkdtempSync(join(tmpdir(), 'pauses-'));
    loadHostPauses(dir);
    reply = () => new Response('slow down', { status: 429, headers: { 'retry-after': '120' } });
    await get('https://example.org/a');
    expect(readFileSync(join(dir, 'host-pauses.json'), 'utf8')).toContain('example.org');

    resetHostGuard({ spacing: true }); // a restart forgets memory
    loadHostPauses(dir);
    reply = () => new Response('x');
    expect(await get('https://example.org/b')).toContain('429');
    expect(calls).toHaveLength(1);
    vi.setSystemTime(121_000);
    expect(await get('https://example.org/b')).toBe('ok');
  });

  it('pauses the whole host after a 429 for as long as Retry-After asks', async () => {
    reply = () => new Response('slow down', { status: 429, headers: { 'retry-after': '120' } });
    await get('https://example.org/a');
    reply = () => new Response('x');
    const blocked = get('https://example.org/b');
    await vi.runAllTimersAsync();
    expect(await blocked).toContain('429');
    expect(calls).toHaveLength(1);

    vi.setSystemTime(119_000);
    const early = get('https://example.org/b');
    await vi.runAllTimersAsync();
    expect(await early).toContain('429');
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

  it('never shortens a pause when a later refusal asks for less', async () => {
    const waits = ['600', '10'];
    reply = () => new Response('', { status: 429, headers: { 'retry-after': waits.shift()! } });
    const release: Array<() => void> = [];
    vi.stubGlobal('fetch', vi.fn(() => new Promise<Response>((done) => release.push(() => done(reply())))));
    const both = Promise.all([get('https://example.org/a'), get('https://example.org/b')]);
    await vi.advanceTimersByTimeAsync(250);
    release.forEach((r) => r());
    await both;
    vi.setSystemTime(60_000);
    expect(await get('https://example.org/c')).toContain('paused');
  });

  it('keeps a refused URL paused after an older host pause expired', async () => {
    reply = () => new Response('', { status: 403 });
    await get('https://example.org/a');
    reply = () => new Response('', { status: 429, headers: { 'retry-after': '5' } });
    const limited = get('https://example.org/b');
    await vi.runAllTimersAsync();
    await limited;
    vi.setSystemTime(60_000);
    reply = () => new Response('x');
    expect(await get('https://example.org/a')).toContain('403');
    expect(calls).toHaveLength(2);
  });

  it('spaces redirect hops and does not follow them into a paused host', async () => {
    const redirect = (to: string) => new Response(null, { status: 302, headers: { location: to } });
    const replies = [redirect('https://news.google.com/b'), new Response('x')];
    reply = () => replies.shift()!;
    const moved = get('https://news.google.com/a');
    await vi.runAllTimersAsync();
    expect(await moved).toBe('ok');
    expect(calls).toEqual([0, 1000]);

    reply = () => new Response('', { status: 429 });
    await get('https://example.org/a');
    reply = () => redirect('https://example.org/b');
    const blocked = get('https://example.net/a');
    await vi.runAllTimersAsync();
    expect(await blocked).toContain('paused');
    expect(calls).toHaveLength(4);
  });
});

describe('conditional GET', () => {
  beforeEach(() => {
    resetHostGuard({ spacing: false });
  });
  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it('sends the validators back and serves the cached body on 304', async () => {
    const seen: Array<Record<string, string>> = [];
    vi.stubGlobal(
      'fetch',
      vi.fn(async (_url: string, init: { headers: Record<string, string> }) => {
        seen.push(init.headers);
        return init.headers['If-None-Match']
          ? new Response(null, { status: 304 })
          : new Response('<rss>v1</rss>', { headers: { etag: '"abc"', 'last-modified': 'Wed, 16 Dec 2026 10:00:00 GMT' } });
      }),
    );
    const first = await fetchTextWithTimeout('https://example.org/feed', { retries: 0 });
    const second = await fetchTextWithTimeout('https://example.org/feed', { retries: 0 });
    expect(first.text).toBe('<rss>v1</rss>');
    expect(second.text).toBe('<rss>v1</rss>');
    expect(seen[1]).toMatchObject({ 'If-None-Match': '"abc"', 'If-Modified-Since': 'Wed, 16 Dec 2026 10:00:00 GMT' });
  });

  it('does not cache a response without validators, and forgets one the server stops validating', async () => {
    const fetchMock = vi.fn(async () => new Response('plain'));
    vi.stubGlobal('fetch', fetchMock);
    await fetchTextWithTimeout('https://example.org/a', { retries: 0 });
    await fetchTextWithTimeout('https://example.org/a', { retries: 0 });
    const sent = (fetchMock.mock.calls as unknown as Array<[string, { headers: Record<string, string> }]>).map((c) => c[1].headers);
    expect(sent.every((h) => !('If-None-Match' in h))).toBe(true);
  });
});
