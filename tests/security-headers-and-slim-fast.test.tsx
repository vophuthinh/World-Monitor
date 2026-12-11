// @vitest-environment jsdom
import { act } from 'react';
import { createRoot } from 'react-dom/client';
import { expect, it, vi } from 'vitest';
import { useMonitorData } from '../client/src/hooks/useMonitorData';

it('polls full every 60s without SSE, every 5m with it, and slim on collector sync', async () => {
  Object.assign(globalThis, { IS_REACT_ACT_ENVIRONMENT: true });
  vi.useFakeTimers();
  let stream!: { readyState: number; onmessage: ((e: MessageEvent) => void) | null };
  class MockEventSource {
    readyState = 0;
    onopen = null;
    onerror = null;
    onmessage = null;
    constructor() { stream = this; }
    close() {}
  }
  const urls: string[] = [];
  vi.stubGlobal('EventSource', MockEventSource);
  vi.stubGlobal('fetch', vi.fn(async (url: string) => {
    if (url.startsWith('/api/live-fast')) urls.push(url);
    return { ok: false, status: 503 };
  }));
  function Harness() { useMonitorData(); return null; }
  const root = createRoot(document.createElement('div'));
  const sync = (collectorId: string) => act(async () => stream.onmessage?.(
    { data: JSON.stringify({ type: 'collector_sync', collectorId, health: [], ts: Date.now() }) } as MessageEvent,
  ));
  const wait = (ms: number) => act(async () => { await vi.advanceTimersByTimeAsync(ms); });
  try {
    await act(async () => root.render(<Harness />));
    await wait(60_000);
    expect(urls).toEqual(['/api/live-fast']);

    stream.readyState = 1;
    urls.length = 0;
    await wait(4 * 60_000);
    await sync('markets-crypto');
    await sync('earthquakes');
    expect(urls).toEqual(['/api/live-fast?vessels=0&quakes=0', '/api/live-fast?vessels=0']);

    urls.length = 0;
    await wait(60_000);
    expect(urls).toEqual(['/api/live-fast']);
  } finally {
    await act(async () => root.unmount());
    vi.useRealTimers();
    vi.unstubAllGlobals();
  }
});
