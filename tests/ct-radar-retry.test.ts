import { afterEach, expect, it, vi } from 'vitest';
import { fetchHptCtBrandRadar, resetCtBrandRadarCacheForTest, setCtRetryDelayForTest } from '../server/collectors/hpt/ct-radar';

afterEach(() => {
  vi.unstubAllGlobals();
  resetCtBrandRadarCacheForTest();
  setCtRetryDelayForTest(8_000);
});

const noSocket = {
  createWebSocket: () => ({ addEventListener() {}, close() {} }),
  sampleDurationMs: 1,
  dnsResolver: { resolve4: async () => [], resolveMx: async () => [] },
};

it('retries a crt.sh query that fails once, so one bad answer does not make the radar partial', async () => {
  resetCtBrandRadarCacheForTest();
  setCtRetryDelayForTest(0);
  const seen = new Map<string, number>();
  vi.stubGlobal(
    'fetch',
    vi.fn(async (url: string | URL) => {
      const u = String(url);
      const n = (seen.get(u) ?? 0) + 1;
      seen.set(u, n);
      if (n === 1) return new Response('Bad Gateway', { status: 502 });
      return new Response(JSON.stringify([{ name_value: 'hsoc.hpt.vn' }]), { status: 200 });
    }),
  );
  const radar = await fetchHptCtBrandRadar(1_797_500_000_000, undefined, noSocket);
  expect(radar?.partial).toBe(false);
  expect([...seen.values()].every((n) => n === 2)).toBe(true);
});

it('stays partial when a query keeps failing after the retry', async () => {
  resetCtBrandRadarCacheForTest();
  setCtRetryDelayForTest(0);
  vi.stubGlobal(
    'fetch',
    vi.fn(async (url: string | URL) =>
      String(url).includes('hptgroup') ? new Response('Bad Gateway', { status: 502 }) : new Response(JSON.stringify([{ name_value: 'hsoc.hpt.vn' }]), { status: 200 }),
    ),
  );
  expect((await fetchHptCtBrandRadar(1_797_500_000_000, undefined, noSocket))?.partial).toBe(true);
});

it('records how many queries answered and whether the main one did', async () => {
  resetCtBrandRadarCacheForTest();
  setCtRetryDelayForTest(0);
  vi.stubGlobal(
    'fetch',
    vi.fn(async (url: string | URL) =>
      String(url).includes('%25.hpt.vn') ? new Response(JSON.stringify([{ name_value: 'hsoc.hpt.vn' }]), { status: 200 }) : new Response('Bad Gateway', { status: 502 }),
    ),
  );
  const radar = await fetchHptCtBrandRadar(1_797_500_000_000, undefined, noSocket);
  expect(radar).toMatchObject({ partial: true, queriesOk: 1, queriesTotal: 5, primaryOk: true });
});
