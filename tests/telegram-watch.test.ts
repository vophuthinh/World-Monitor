import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { describe, expect, it, vi } from 'vitest';
import type { SnapshotStore } from '../server/cache/snapshot-store';
import { buildWatchAlerts, WatchAlerter } from '../server/lib/telegram-watch';

const now = Date.UTC(2026, 11, 27);
const storeOf = (data: unknown) => ({ get: () => data }) as unknown as SnapshotStore;
const env = (...ids: string[]) =>
  storeOf({
    alerts: ids.map((id) => ({ id, title: `Bão ${id}`, badge: 'BÃO', severity: 'critical', source: 'NCHMF', publishedAt: now, url: 'https://x.vn' })),
  });

describe('telegram watch rules', () => {
  it('keeps only high-fit tenders', () => {
    const out = buildWatchAlerts('hpt-intel', storeOf({
      publicProcurement: {
        openIctTenders: [
          { tbmtCode: 'A', title: 'a', fitScore: 75, muasamcongUrl: 'https://x.vn' },
          { tbmtCode: 'B', title: 'b', fitScore: 40, muasamcongUrl: 'https://x.vn' },
        ],
      },
    }), now);
    expect(out.tender!.map((a) => a.key)).toEqual(['tender:A']);
  });

  it('ignores hazards far from both offices', () => {
    const event = (id: string, lat: number, lon: number) => ({ id, lat, lon, title: id, category: 'floods', severity: 'high', source: 's' });
    const out = buildWatchAlerts('natural-events', storeOf([event('hanoi', 21, 105.8), event('usa', 40, -100)]), now);
    expect(out.hazard!.map((a) => a.key)).toEqual(['hazard:hanoi']);
  });

  it('baselines silently, then sends each new alert once', async () => {
    const dir = mkdtempSync(join(tmpdir(), 'wm-watch-'));
    const sendMessageHtml = vi.fn(async () => 'sent' as const);
    try {
      const watcher = new WatchAlerter(dir, { sendMessageHtml });
      await watcher.evaluate('vietnam-env', env('old'), now);
      expect(sendMessageHtml).not.toHaveBeenCalled();
      await watcher.evaluate('vietnam-env', env('old', 'new'), now);
      await new WatchAlerter(dir, { sendMessageHtml }).evaluate('vietnam-env', env('old', 'new'), now);
      expect(sendMessageHtml).toHaveBeenCalledTimes(1);
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });
});
