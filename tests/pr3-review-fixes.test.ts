import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { createApp } from '../server/app';
import { CollectorScheduler } from '../server/cache/scheduler';
import { SnapshotStore } from '../server/cache/snapshot-store';
import { fetchOrbitalSatellites } from '../server/collectors/orbital-satellites';
import { evictShipStatic, MaritimeVesselStreamManager } from '../server/collectors/maritime-vessels';
import { normalizeAzureStatusRss } from '../server/collectors/tech/normalizers';
import { RealtimeHub } from '../server/realtime/hub';

describe('PR #3 review fixes', () => {
  afterEach(() => {
    vi.restoreAllMocks();
    vi.unstubAllGlobals();
  });

  it('answers an unknown radar frame without any outbound request', async () => {
    const dir = await mkdtemp(join(tmpdir(), 'wm-radar-route-'));
    const fetchSpy = vi.fn();
    vi.stubGlobal('fetch', fetchSpy);
    const app = createApp(new CollectorScheduler(new SnapshotStore(dir)));
    const res = await app.request('/api/radar-tile/v2/radar/madeup/256/5/25/14.png');
    expect(res.status).toBe(404);
    expect(fetchSpy).not.toHaveBeenCalled();
    await rm(dir, { recursive: true, force: true });
  });

  it('does not call a negated title an outage, and does call a plural one', () => {
    const level = (title: string) => normalizeAzureStatusRss(`<rss><channel><item><title>${title}</title></item></channel></rss>`).level;
    expect(level('Latency is not critical')).toBe('degraded');
    expect(level('Non critical portal errors')).toBe('degraded');
    expect(level('Outages in West Europe')).toBe('outage');
  });

  it('evicts the oldest civilian ship and keeps naval entries', () => {
    const cache = new Map([[1, { shipType: 35 }], [2, { shipType: 70 }], [3, { shipType: 80 }]]);
    evictShipStatic(cache);
    expect([...cache.keys()]).toEqual([1, 3]);
  });

  it('drops Digitraffic naval ships using the vessel metadata', async () => {
    const now = Date.now();
    const at = (mmsi: number) => ({ mmsi, geometry: { coordinates: [24, 60] }, properties: { timestampExternal: now } });
    vi.stubGlobal('fetch', vi.fn(async (input: unknown) => new Response(JSON.stringify(
      String(input).endsWith('/vessels')
        ? [{ mmsi: 230000001, name: 'X', shipType: 35 }, { mmsi: 230000002, name: 'Y', shipType: 70 }]
        : { features: [at(230000001), at(230000002)] },
    ))));
    const vessels = await new MaritimeVesselStreamManager(new RealtimeHub()).fetchSnapshot();
    expect(vessels.map((v) => v.id)).toEqual(['ais:230000002']);
  });

  it('says why each CelesTrak request failed', async () => {
    vi.stubGlobal('fetch', vi.fn(async (input: unknown) => String(input).includes('stations')
      ? new Response('[]')
      : String(input).includes('resource')
        ? new Response('{}')
        : new Response('blocked', { status: 403 })));
    await expect(fetchOrbitalSatellites()).rejects.toThrow(/no match; not a list; .*403/);
  });
});
