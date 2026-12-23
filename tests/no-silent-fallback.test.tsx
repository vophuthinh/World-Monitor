import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { fetchVnSymbolCorporateIntel, hptAnnualBars, recentInsiderDeals, tidyCorporateEvents } from '../server/collectors/markets/vn-corporate-intel';
import { SnapshotStore } from '../server/cache/snapshot-store';
import { ForecastVerificationLedger } from '../server/lib/forecast-ledger';
import { resetHostGuard } from '../server/lib/http';
import { lookupLiveIocOrCve, resetIocLookupCacheForTest, setCisaKevCatalogCache } from '../server/lib/ioc-scanner';
import type { MarketSnapshot } from '../shared/types';
import { isMeetingDateOnly } from '../shared/corporate-events';
import { findDefaultedBaselines } from '../shared/what-if-simulator';

const down = () => new Response('down', { status: 500 });

beforeEach(() => {
  resetIocLookupCacheForTest();
  resetHostGuard();
});
afterEach(() => vi.unstubAllGlobals());

describe('a dead source never reads as a clean result', () => {
  it('fails a package scan when OSV does not answer, even if deps.dev does', async () => {
    vi.stubGlobal('fetch', async (u: unknown) =>
      String(u).includes('api.osv.dev') ? down() : new Response('{"versions":[]}'),
    );
    await expect(lookupLiveIocOrCve('npm:lodash')).rejects.toMatchObject({ status: 503 });
  });

  it('flags CISA KEV and EPSS as unanswered on a CVE and does not cache the verdict', async () => {
    let calls = 0;
    vi.stubGlobal('fetch', async (u: unknown) => {
      calls += 1;
      return String(u).includes('nvd.nist')
        ? new Response(JSON.stringify({ vulnerabilities: [{ cve: { id: 'CVE-2024-38477', descriptions: [] } }] }))
        : down();
    });
    const first = await lookupLiveIocOrCve('CVE-2024-38477');
    expect(first.unavailableSources).toEqual(['CISA KEV', 'EPSS']);
    const before = calls;
    await lookupLiveIocOrCve('CVE-2024-38477');
    expect(calls).toBeGreaterThan(before);
  });

  it('trusts a stale KEV copy for a listing but not for an absence', async () => {
    const monthAgo = Date.now() - 30 * 24 * 3_600_000;
    setCisaKevCatalogCache({ vulnerabilities: [{ cveID: 'CVE-2021-44228' }] }, monthAgo);
    vi.stubGlobal('fetch', async (u: unknown) => {
      const id = String(u).match(/cveId=(CVE-[\d-]+)/)?.[1];
      return String(u).includes('nvd.nist')
        ? new Response(JSON.stringify({ vulnerabilities: [{ cve: { id, descriptions: [] } }] }))
        : down();
    });
    const listed = await lookupLiveIocOrCve('CVE-2021-44228');
    expect(listed.inCisaKev).toBe(true);
    const absent = await lookupLiveIocOrCve('CVE-2024-38477');
    expect(absent.inCisaKev).toBeUndefined();
    expect(absent.unavailableSources).toContain('CISA KEV');
  });

  it('rejects when every VNDirect call fails, and does not cache a partial answer', async () => {
    vi.stubGlobal('fetch', async () => down());
    await expect(fetchVnSymbolCorporateIntel('VCB', 1_000)).rejects.toThrow();

    resetHostGuard();
    let calls = 0;
    vi.stubGlobal('fetch', async (u: unknown) => {
      calls += 1;
      return String(u).includes('/v4/events') ? down() : new Response('{"data":[]}');
    });
    expect((await fetchVnSymbolCorporateIntel('TCB', 1_000)).incomplete).toBe(true);
    const before = calls;
    await fetchVnSymbolCorporateIntel('TCB', 1_001);
    expect(calls).toBeGreaterThan(before);
  });

  it('lists the What-If baselines that are built-in defaults rather than market data', () => {
    const empty = { quotes: [], updatedAt: 0 } as unknown as MarketSnapshot;
    expect(findDefaultedBaselines(empty)).toEqual(['Brent', 'RON95', 'USD/VND']);
    const live = {
      quotes: [{ symbol: 'Brent Crude', price: 90 }, { symbol: 'USD/VND', price: 26_100 }],
      updatedAt: 0,
    } as unknown as MarketSnapshot;
    expect(findDefaultedBaselines(live)).toEqual(['RON95']);
  });
});

describe('HPT audited years and tidy corporate actions', () => {
  const row = (reportType: string, itemCode: number, numericValue: number) =>
    ({ fiscalDate: '2025-12-31', reportType, itemCode, numericValue });

  it('adds the audited years with their source and keeps the plan beside the actual', () => {
    const bars = hptAnnualBars('HPT', [row('ESTIMATION', 21001, 1.4e12), row('ESTIMATION', 23000, 2.64e10)]);
    expect(bars.map((b) => b.periodLabel)).toEqual(['2024', '2025']);
    expect(bars[1]).toMatchObject({
      revenueBillionVnd: 1932.15,
      netProfitBillionVnd: 37.75,
      planRevenueBillionVnd: 1400,
      revenueYoyPct: 40.6,
    });
    expect(bars[1]!.sourceUrl).toMatch(/^https:\/\/hpt\.vn\/.+\.pdf$/);
    expect(hptAnnualBars('VCB', [])).toEqual([]);
  });

  it('lets a vendor actual win over the typed-in figure', () => {
    const bar = hptAnnualBars('HPT', [row('ANNUAL', 21001, 2e12)]).find((b) => b.periodLabel === '2025')!;
    expect(bar.revenueBillionVnd).toBe(2000);
    // the vendor row has no profit, so the audited profit and its source still apply
    expect(bar.netProfitBillionVnd).toBe(37.75);
    expect(bar.sourceUrl).toBeDefined();
  });

  it('drops listing rows, folds the meeting into its ex-rights entry and hides year-old filings', () => {
    const ev = { symbol: 'HPT', typeLabel: '', note: 'ĐHĐCĐ 2026', isUpcoming: false, kind: 'agm' as const };
    const kept = tidyCorporateEvents([
      { ...ev, id: 'listing', kind: 'issue_listing', exRightDate: '2027-09-06' },
      { ...ev, id: 'meeting', exRightDate: '2026-07-31', executionDate: '2026-07-31' },
      { ...ev, id: 'rights', exRightDate: '2026-06-19', executionDate: '2026-07-31' },
    ]);
    expect(kept.map((e) => e.id)).toEqual(['rights']);
    const deal = { symbol: 'HPT', action: 'sell' as const, status: 'registered' as const, actorSummary: '', title: '' };
    // 18:00 UTC is already the next day in Vietnam, so the cutoff is 2025-12-24
    const now = Date.parse('2026-12-23T18:00:00Z');
    const kept365 = recentInsiderDeals([{ ...deal, id: 'out', date: '2025-12-23' }, { ...deal, id: 'in', date: '2025-12-24' }], now);
    expect(kept365.map((d) => d.id)).toEqual(['in']);
    expect(tidyCorporateEvents([{ ...ev, id: 'undated' }]).map((e) => e.id)).toEqual(['undated']);
    expect(isMeetingDateOnly({ ...ev, id: 'undated' })).toBe(false);
  });
});

describe('What-If RON95 baseline', () => {
  it('does not pass another fuel product off as RON95', () => {
    const markets = {
      quotes: [],
      vnFuel: [{ code: 'DO_005S', name: 'Dầu DO 0,05S-II', zone1Vnd: 19_000 }],
      updatedAt: 0,
    } as unknown as MarketSnapshot;
    expect(findDefaultedBaselines(markets)).toContain('RON95');
  });
});

describe('VN-Index T+5 is five trading sessions', () => {
  const vn = (iso: string) => Date.parse(`${iso}+07:00`);
  const evaluate = (ledger: ForecastVerificationLedger, dir: string, now: number, observedAt = now) => {
    const store = new SnapshotStore(dir);
    store.register({ id: 'markets-crypto', label: 'm', intervalMs: 60_000, retainMs: 3_600_000, countItems: () => 1 });
    store.set(
      'markets-crypto',
      { quotes: [{ symbol: 'VN-Index', price: 1600, changePct: 0, observedAt, updatedAt: observedAt }], crypto: [], fearGreed: null, macro: [], updatedAt: now },
      3_600_000,
      1,
      now,
    );
    return ledger.evaluateStoreOutcomes(store, now);
  };

  it('issues only on a trading day, closes on the 5th weekday and drops records it missed', () => {
    const dir = mkdtempSync(join(tmpdir(), 'wm-t5-'));
    try {
      const ledger = new ForecastVerificationLedger(dir);
      // Saturday with Friday's price: nothing to issue
      evaluate(ledger, dir, vn('2026-12-12T10:00:00'), vn('2026-12-11T15:00:00'));
      expect(ledger.getPendingRecords('vn_market_5d')).toHaveLength(0);

      evaluate(ledger, dir, vn('2026-12-10T10:00:00')); // Thursday
      expect(ledger.getPendingRecords('vn_market_5d')[0]!.horizonAt).toBe(vn('2026-12-17T15:00:00'));

      // Five calendar days later is only three sessions later: still open
      expect(evaluate(ledger, dir, vn('2026-12-15T16:00:00')).byDomain.vn_market_5d?.evaluatedCount).toBe(0);
      expect(evaluate(ledger, dir, vn('2026-12-17T16:00:00')).byDomain.vn_market_5d?.evaluatedCount).toBe(1);

      // Server offline for weeks: the old forecast is dropped, not scored against a much later price
      const summary = evaluate(ledger, dir, vn('2027-01-20T16:00:00'));
      expect(summary.byDomain.vn_market_5d?.evaluatedCount).toBe(1);
      expect(ledger.getPendingRecords('vn_market_5d').every((r) => r.horizonAt > vn('2027-01-20T16:00:00'))).toBe(true);
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });
});
