import { mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { describe, expect, it, vi } from 'vitest';
import { parsePolicyEffectiveDateMs } from '@shared/policy-forecard';
import { extractVnTickers } from '@shared/vn-ticker-tags';
import type { PortWatchSnapshot } from '@shared/types';
import { memoizeLast } from '../server/lib/forecard-memo';
import { settleCorridors, settleCyber, settleManifold } from '../server/lib/outcome-resolver';
import { ForecastVerificationLedger } from '../server/lib/forecast-ledger';

const HOUR_MS = 3_600_000;

describe('review fixes', () => {
  it('memoizeLast reuses the result for the same inputs and recomputes for a new snapshot or a later minute', () => {
    const fn = vi.fn((input: { now: number; news: string[] }) => input.news.length);
    const memo = memoizeLast(fn);
    const news = ['a'];
    memo({ now: 1_000, news });
    memo({ now: 20_000, news });
    expect(fn).toHaveBeenCalledTimes(1);
    memo({ now: 20_000, news: ['a'] });
    expect(fn).toHaveBeenCalledTimes(2);
    memo({ now: 200_000, news: ['a'] });
    expect(fn).toHaveBeenCalledTimes(3);
  });

  const portWatch = {
    chokepoints: [
      { portId: 'chokepoint4', baseline30dTotal: 30 },
      { portId: 'chokepoint1', baseline30dTotal: 40 },
      { portId: 'chokepoint14', baseline30dTotal: 50 },
    ],
  } as unknown as PortWatchSnapshot;

  it('records a corridor forecast once a day with the baseline it was made against', () => {
    const ledger = new ForecastVerificationLedger(mkdtempSync(join(tmpdir(), 'corridor-ledger-')));
    const t0 = Date.UTC(2026, 11, 10, 6, 0, 0);
    ledger.evaluateCorridorForecasts([{ id: 'red-sea', disruptionProb72hPct: 70 }, { id: 'vn-hydro-air', disruptionProb72hPct: 50 }], portWatch, t0);
    ledger.evaluateCorridorForecasts([{ id: 'red-sea', disruptionProb72hPct: 71 }], portWatch, t0 + HOUR_MS);
    const pending = ledger.getPendingRecords('corridor_72h');
    expect(pending).toHaveLength(1); // vn-hydro-air has no PortWatch ports; red-sea is not duplicated
    expect(pending[0]!.meta).toEqual({ portIds: ['chokepoint4', 'chokepoint1'], baselineTotal: 70, issueDate: '2026-12-10' });
  });

  it('scores corridors against the transit count of the three days after the forecast', async () => {
    const ledger = new ForecastVerificationLedger(mkdtempSync(join(tmpdir(), 'corridor-settle-')));
    const t0 = Date.UTC(2026, 11, 10, 6, 0, 0);
    ledger.evaluateCorridorForecasts([{ id: 'red-sea', disruptionProb72hPct: 70 }], portWatch, t0);
    const row = (portid: string, day: number, n_total: number) => ({ attributes: { portid, year: 2026, month: 12, day, n_total } });
    const feed = (total4: number, total1: number, days = [11, 12, 13]) => ({
      features: days.flatMap((d) => [row('chokepoint4', d, total4), row('chokepoint1', d, total1)]),
    });
    const after = t0 + 5 * 24 * HOUR_MS;

    // The three days are not published yet: nothing is scored
    expect((await settleCorridors(ledger, after, (async () => feed(10, 10, [11, 12])) as never))).toBe(0);
    // Transit fell from 70/day to 40/day (-43%): the disruption happened
    expect((await settleCorridors(ledger, after, (async () => feed(20, 20)) as never))).toBe(1);
    const acc = ledger.getSummary(after).byDomain.corridor_72h!;
    expect(acc.evaluatedCount).toBe(1);
    expect(acc.brierScore).toBeCloseTo(0.09, 4); // (0.7 - 1)^2
  });

  it('scores imminent CVEs against the full KEV catalogue', async () => {
    const ledger = new ForecastVerificationLedger(mkdtempSync(join(tmpdir(), 'cyber-ledger-')));
    const t0 = Date.UTC(2026, 11, 10, 6, 0, 0);
    const ranked = [
      { cveId: 'CVE-2026-0001', imminenceScore: 60, inCisaKev: false },
      { cveId: 'CVE-2026-0002', imminenceScore: 20, inCisaKev: false },
      { cveId: 'CVE-2026-0003', imminenceScore: 90, inCisaKev: true },
    ];
    ledger.evaluateCyberForecasts(ranked, t0);
    ledger.evaluateCyberForecasts(ranked, t0 + 24 * HOUR_MS);
    expect(ledger.getPendingRecords('cyber_7d')).toHaveLength(2); // already-KEV CVE is not a forecast; no duplicates

    const catalog = (ids: string[]) => ({
      vulnerabilities: [...Array.from({ length: 120 }, (_, i) => ({ cveID: `CVE-2020-${1000 + i}` })), ...ids.map((cveID) => ({ cveID }))],
    });
    // Day 2: 0001 lands in KEV (1); 0002 is not listed yet and the week is not over
    expect(await settleCyber(ledger, t0 + 2 * 24 * HOUR_MS, (async () => catalog(['CVE-2026-0001'])) as never)).toBe(1);
    // Day 8: 0002 never made it into KEV, so it is a 0 even though it fell out of any ranking
    expect(await settleCyber(ledger, t0 + 8 * 24 * HOUR_MS, (async () => catalog(['CVE-2026-0001'])) as never)).toBe(1);
    // A truncated download is not evidence that nothing is in KEV
    ledger.evaluateCyberForecasts([{ cveId: 'CVE-2026-0004', imminenceScore: 50, inCisaKev: false }], t0 + 9 * 24 * HOUR_MS);
    expect(await settleCyber(ledger, t0 + 20 * 24 * HOUR_MS, (async () => ({ vulnerabilities: [] })) as never)).toBe(0);

    const acc = ledger.getSummary(t0 + 9 * 24 * HOUR_MS).byDomain.cyber_7d!;
    expect(acc.evaluatedCount).toBe(2);
    expect(acc.brierScore).toBeCloseTo(0.1, 4); // ((0.6-1)^2 + (0.2-0)^2) / 2
  });

  it('scores Manifold markets by their own resolution and skips cancelled ones', async () => {
    const ledger = new ForecastVerificationLedger(mkdtempSync(join(tmpdir(), 'manifold-ledger-')));
    const t0 = Date.UTC(2026, 11, 10, 6, 0, 0);
    for (const id of ['mAAAA', 'mBBBB', 'mCCCC']) {
      ledger.recordForecast({ domain: 'prediction_manifold', targetKey: `manifold:${id}`, label: id, kind: 'probability', issuedAt: t0, horizonAt: t0 + 24 * HOUR_MS, predicted: 0.7, naiveBaseline: 0.5 });
    }
    const answers: Record<string, unknown> = {
      mAAAA: { isResolved: true, resolution: 'YES' },
      mBBBB: { isResolved: true, resolution: 'CANCEL' },
      mCCCC: { isResolved: false },
    };
    const fetchJson = (async (url: string) => answers[url.split('/').pop()!]) as never;
    expect(await settleManifold(ledger, t0 + 2 * 24 * HOUR_MS, fetchJson)).toBe(1);
    expect(ledger.getSummary(t0).byDomain.prediction_manifold?.evaluatedCount).toBe(1);
    expect(ledger.getPendingRecords('prediction_manifold')).toHaveLength(2);
  });

  it('rejects calendar-impossible effective dates', () => {
    expect(parsePolicyEffectiveDateMs('31/02/2026')).toBeNull();
    expect(parsePolicyEffectiveDateMs('28/02/2026')).not.toBeNull();
  });

  it('ignores bracketed foreign tickers but keeps VN ones', () => {
    expect(extractVnTickers('Apple (AAP) công bố doanh thu')).toEqual([]);
    expect(extractVnTickers('Cổ phiếu FPT tăng mạnh')).toContain('FPT');
    // Vietnamese by cue, even when the code is not in the 169-code map
    expect(extractVnTickers('Công ty ABC (HOSE: ZZZ) báo lãi')).toContain('ZZZ');
    expect(extractVnTickers('Cổ phiếu ZZY bị cảnh báo')).toContain('ZZY');
  });
});
