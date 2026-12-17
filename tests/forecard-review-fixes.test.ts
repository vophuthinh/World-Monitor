import { mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { describe, expect, it, vi } from 'vitest';
import { parsePolicyEffectiveDateMs } from '@shared/policy-forecard';
import { extractVnTickers } from '@shared/vn-ticker-tags';
import { memoizeLast } from '../server/lib/forecard-memo';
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

  it('records corridor forecasts once a day and scores them against the transit count at the horizon', () => {
    const ledger = new ForecastVerificationLedger(mkdtempSync(join(tmpdir(), 'corridor-ledger-')));
    const t0 = Date.UTC(2026, 11, 10, 6, 0, 0);
    ledger.evaluateCorridorForecasts(
      [
        { id: 'red-sea', disruptionProb72hPct: 70, transitDeltaPct: -20 },
        { id: 'east-sea', disruptionProb72hPct: 10, transitDeltaPct: 1 },
        { id: 'no-sensor', disruptionProb72hPct: 50 },
      ],
      t0,
    );
    ledger.evaluateCorridorForecasts([{ id: 'red-sea', disruptionProb72hPct: 71, transitDeltaPct: -20 }], t0 + HOUR_MS);
    expect(ledger.getSummary(t0).byDomain.corridor_72h?.pendingCount).toBe(2);

    // At the horizon: red-sea transit is down 22% (disrupted), east-sea is flat (fine)
    ledger.evaluateCorridorForecasts(
      [
        { id: 'red-sea', disruptionProb72hPct: 60, transitDeltaPct: -22 },
        { id: 'east-sea', disruptionProb72hPct: 12, transitDeltaPct: 0 },
      ],
      t0 + 72 * HOUR_MS + HOUR_MS,
    );
    const acc = ledger.getSummary(t0 + 80 * HOUR_MS).byDomain.corridor_72h!;
    expect(acc.evaluatedCount).toBe(2);
    // (0.7-1)^2 = 0.09 and (0.1-0)^2 = 0.01 -> mean 0.05
    expect(acc.brierScore).toBeCloseTo(0.05, 4);
  });

  it('scores imminent CVEs: KEV listing resolves to 1; a CVE that fell out of the ranking but stayed in the feed resolves to 0', () => {
    const ledger = new ForecastVerificationLedger(mkdtempSync(join(tmpdir(), 'cyber-ledger-')));
    const t0 = Date.UTC(2026, 11, 10, 6, 0, 0);
    const ranked = [
      { cveId: 'CVE-2026-0001', imminenceScore: 60, inCisaKev: false },
      { cveId: 'CVE-2026-0002', imminenceScore: 20, inCisaKev: false },
    ];
    const seen = (kev1: boolean) =>
      new Map([
        ['CVE-2026-0001', kev1],
        ['CVE-2026-0002', false],
      ]);
    ledger.evaluateCyberForecasts(ranked, seen(false), t0);
    ledger.evaluateCyberForecasts(ranked, seen(false), t0 + 24 * HOUR_MS); // no duplicate records
    expect(ledger.getSummary(t0).byDomain.cyber_7d?.pendingCount).toBe(2);
    ledger.evaluateCyberForecasts([], seen(true), t0 + 2 * 24 * HOUR_MS);
    // week ends: 0002 is no longer ranked, but the feed still carries it outside KEV
    ledger.evaluateCyberForecasts([], seen(true), t0 + 8 * 24 * HOUR_MS);
    const acc = ledger.getSummary(t0 + 9 * 24 * HOUR_MS).byDomain.cyber_7d!;
    expect(acc.evaluatedCount).toBe(2);
    // (0.6-1)^2 = 0.16 and (0.2-0)^2 = 0.04 -> mean 0.10
    expect(acc.brierScore).toBeCloseTo(0.1, 4);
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
