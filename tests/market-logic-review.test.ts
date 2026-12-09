import { afterEach, describe, expect, it, vi } from 'vitest';
import type { MarketChartSeries, MarketSnapshot, VnGoldQuote } from '@shared/types';
import { isFreshVietnamObservation, usableWorldBankIndicators } from '@shared/macro/observation-freshness';
import { isFreshGoldComparison, isFreshVietnamMonthlyPeriod } from '@shared/macro/core';
import { usableMacroInputs } from '@shared/macro/inputs';
import { buildVietnamMacroHealth } from '@shared/macro/vietnam';
import { evaluateQuantRiskReport } from '@shared/macro/quant-risk';
import { fetchHoseMicrostructure } from '../server/collectors/markets/vn-microstructure';
import { parseGiaXangHomNayHtml } from '../server/collectors/markets/vn-fuel';
import { parseVietnamOfficialYtdContext } from '../server/collectors/markets/vn-valuation-macro';
import { mergeVietnamMacroPulse } from '../server/collectors/markets-crypto';

/** Noon in Vietnam on the given date. */
const ict = (date: string) => Date.parse(`${date}T05:00:00Z`);

afterEach(() => {
  vi.unstubAllGlobals();
});

describe('market logic review fixes', () => {
  it('keeps the latest World Bank year until the next one is published (mid-year)', () => {
    const row = { countryCode: 'VNM', gdpGrowthPct: 7.1, gdpGrowthYear: 2025, fdiPctGdp: 4, fdiYear: 2024 };
    const [march] = usableWorldBankIndicators([row as never], ict('2027-03-15'));
    expect(march.gdpGrowthPct).toBe(7.1);
    expect(march.fdiPctGdp).toBeNull();
  });

  it('keeps last year full-year YTD CPI from January until 2T is released in March', () => {
    const nso = (date: string, text: string) => JSON.stringify([{ date, title: { rendered: 'x' }, content: { rendered: text } }]);
    const fullYear = 'Bình quân cả năm năm 2026, CPI tăng 3,45% so với năm trước, lạm phát cơ bản tăng 3,10%.';
    for (const day of ['2027-01-20', '2027-02-20', '2027-03-05']) {
      const now = ict(day);
      const ctx = parseVietnamOfficialYtdContext({ now, nsoPostsJson: nso(`${day.slice(0, 8)}01`, fullYear) });
      expect(ctx.fieldMeta?.ytdAvgCpiPct?.period).toBe('12T/2026');
      const usable = usableMacroInputs({ quotes: [], crypto: [], fearGreed: null, macro: [], updatedAt: now,
        vnMacroPulse: { ...ctx, updatedAt: now } } as MarketSnapshot, now);
      expect(usable.vnMacroPulse?.ytdAvgCpiPct).toBe(3.45);
    }
    const afterRelease = ict('2027-03-10');
    const late = usableMacroInputs({ quotes: [], crypto: [], fearGreed: null, macro: [], updatedAt: afterRelease,
      vnMacroPulse: { ytdAvgCpiPct: 3.45, updatedAt: afterRelease,
        fieldMeta: { ytdAvgCpiPct: { source: 'NSO', period: '12T/2026', fetchedAt: afterRelease } } } } as MarketSnapshot, afterRelease);
    expect(late.vnMacroPulse?.ytdAvgCpiPct).toBeUndefined();
  });

  it('treats month M as the latest Vietnam figure until month M+1 is released (~6th of M+2)', () => {
    expect(isFreshVietnamObservation('monthlyCpiPct', 'T10/2026', ict('2026-12-03'))).toBe(true);
    expect(isFreshVietnamObservation('monthlyCpiPct', 'T10/2026', ict('2026-12-10'))).toBe(false);
    expect(isFreshVietnamMonthlyPeriod('T10/2026', ict('2026-12-03'))).toBe(true);
    expect(isFreshVietnamMonthlyPeriod('T10/2026', ict('2026-12-10'))).toBe(false);
  });

  it('names the monthly trade balance by its sign', () => {
    const report = buildVietnamMacroHealth(undefined, 26_100, undefined, {
      updatedAt: 0, quarterlyGdpPct: 7.5, tradeBalanceBillionUsd: -0.5, ytdTradeBalanceBillionUsd: 2,
      fieldMeta: { ytdTradeBalanceBillionUsd: { source: 'NSO', period: '11T/2026', fetchedAt: 0, retained: false } },
    }, undefined, undefined, ict('2026-12-09'));
    const text = report?.warningFlags.find((flag) => flag.text.includes('Động lực'))?.text ?? '';
    expect(text).toContain('tháng gần nhất nhập siêu 0.50B$ (nhưng lũy kế 11 tháng xuất siêu 2.00B$)');
    expect(text).not.toContain('+$-');
  });

  it('keeps the previous HOSE snapshot instead of publishing zero foreign flow when the stock list fails', async () => {
    vi.stubGlobal('fetch', vi.fn(async (url: string | URL | Request) =>
      String(url).includes('exchange-index')
        ? new Response(JSON.stringify({ data: { indexValue: 1640, advances: 100, declines: 200 } }))
        : new Response('unavailable', { status: 503 })));
    expect(await fetchHoseMicrostructure(Date.now())).toBeNull();
  });

  it('keeps E10 and plain RON 95 as separate fuel rows', () => {
    const html = `<table class="table-petro"><tbody>
      <tr><td>Xăng RON 95-III</td><td>0</td><td>0</td><td>21.050</td><td>21.470</td></tr>
      <tr><td>Xăng E10 RON 95-III</td><td>0</td><td>0</td><td>20.550</td><td>20.950</td></tr>
      <tr><td>Xăng E5 RON 92-II</td><td>0</td><td>0</td><td>20.000</td><td>20.400</td></tr></tbody></table>`;
    expect(parseGiaXangHomNayHtml(html).map((q) => q.code)).toEqual(['RON95_III', 'E10_RON95_III', 'E5_RON92']);
  });

  it('reads diesel rows listed without the word "Dầu"', () => {
    const html = `<table class="table-petro"><tbody>
      <tr><td>DO 0,05S Mức 2</td><td>0</td><td>-180</td><td>24,780</td><td>25,270</td></tr>
      <tr><td>DO 0,001S Mức 5</td><td>0</td><td>-180</td><td>26,880</td><td>27,410</td></tr></tbody></table>`;
    expect(parseGiaXangHomNayHtml(html).map((q) => q.code)).toEqual(['DO_005S', 'DO_0001S']);
  });

  it('keeps the newest NSO trade figure when two posts report the same months', () => {
    const post = (date: string, value: string) => ({ date, title: { rendered: 'x' },
      content: { rendered: `Tính chung 11 tháng năm 2026 nhập siêu ${value} tỷ USD.` } });
    const ctx = parseVietnamOfficialYtdContext({ now: ict('2026-12-20'),
      nsoPostsJson: JSON.stringify([post('2026-12-15', '2,10'), post('2026-12-06', '1,90')]) });
    expect(ctx.ytdTradeBalanceBillionUsd).toBe(-2.1);
  });

  it('never replaces a newer monthly pulse period with an older one', () => {
    const now = ict('2026-12-09');
    const merged = mergeVietnamMacroPulse(
      { monthlyCpiPct: 3.1, updatedAt: now, fieldMeta: { monthlyCpiPct: { source: 'TE', period: 'T10/2026', fetchedAt: now } } },
      { monthlyCpiPct: 3.4, updatedAt: now - 3_600_000, fieldMeta: { monthlyCpiPct: { source: 'TE', period: 'T11/2026', fetchedAt: now - 3_600_000 } } },
      now,
    );
    expect(merged?.monthlyCpiPct).toBe(3.4);
    expect(merged?.fieldMeta?.monthlyCpiPct?.period).toBe('T11/2026');
  });

  it('compares domestic and world gold over the weekend COMEX close and a daily FX reference', () => {
    const now = Date.UTC(2026, 11, 6, 4); // Sunday 11:00 ICT
    const domestic = { code: 'SJC', retained: false, worldParityRetained: false, observedAt: now - 2 * 3_600_000 } as VnGoldQuote;
    const gold = { symbol: 'Gold', price: 4000, observedAt: Date.UTC(2026, 11, 4, 21), retained: false } as never;
    const fx = { symbol: 'USD/VND', price: 26_000, observedAt: Date.UTC(2026, 11, 6, 0), retained: false } as never;
    expect(isFreshGoldComparison(domestic, gold, fx, now)).toBe(true);
    expect(isFreshGoldComparison(domestic, gold, { ...(fx as object), observedAt: now - 3 * 86_400_000 } as never, now)).toBe(false);
  });

  it('pairs VN-Index day t with the US session of day t-1', () => {
    const days = Array.from({ length: 70 }, (_, i) => new Date(Date.UTC(2026, 8, 1) + i * 86_400_000).toISOString().slice(0, 10));
    const shocks = days.map((_, i) => (Math.sin(i * 1.7) > 0.3 ? -0.02 : 0.008));
    const series = (symbol: string, lead: number): MarketChartSeries => {
      let price = 1000;
      return { symbol, name: symbol, updatedAt: 0, bars: days.map((time, i) => {
        if (i > 0) price *= 1 + (shocks[i + lead] ?? 0.008);
        return { time, open: price, high: price, low: price, close: price };
      }) };
    };
    const report = evaluateQuantRiskReport([series('VN-Index', 0), series('S&P 500', 1)], 60);
    expect(report?.correlations.find((c) => c.assetB === 'S&P 500')?.correlation).toBeGreaterThan(0.95);
  });
});
