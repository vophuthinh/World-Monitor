import { afterEach, describe, expect, it, vi } from 'vitest';
import { fetchVietnamForecasts } from '../server/collectors/vietnam-forecast';
import { forecastVietnamSeries, type ForecastObservation } from '../shared/macro/vietnam-forecast';

function monthly(count: number, lastPeriod: number, value: (i: number) => number): ForecastObservation[] {
  return Array.from({ length: count }, (_, i) => ({
    period: lastPeriod - count + i + 1,
    value: value(i),
  }));
}

describe('Vietnam forecast', () => {
  afterEach(() => vi.unstubAllGlobals());
  const now = new Date('2026-12-06T12:00:00Z');
  const november = 2026 * 12 + 10;

  it('forecasts the next month and reports out-of-sample baseline error', () => {
    const report = forecastVietnamSeries('cpi', monthly(60, november, () => 4), now);
    expect(report).toMatchObject({
      latestPeriod: 'T11/2026',
      targetPeriod: 'T12/2026',
      forecast: 4,
      baselineMae: 0,
      modelMae: 0,
      evaluationCount: 24,
      stale: false,
    });
  });

  it('withholds predictions for stale data and insufficient contiguous history', () => {
    const stale = forecastVietnamSeries('cpi', monthly(60, november - 1, () => 4), now);
    expect(stale?.stale).toBe(true);
    expect(stale?.forecast).toBeUndefined();
    const data = monthly(60, november, () => 4);
    data.splice(12, 1);
    expect(forecastVietnamSeries('cpi', data, now)).toBeNull();
  });

  it('does not publish a model that underperforms the holdout baseline', () => {
    const data = monthly(70, november, (i) => i < 46 ? (i % 2 ? 10 : 0) : i - 46);
    const report = forecastVietnamSeries('cpi', data, now);
    expect(report?.model).toBe('mean4');
    expect(report?.underperformed).toBe(true);
    expect(report?.forecast).toBeUndefined();
    expect(report!.modelMae).toBeGreaterThan(report!.baselineMae);
  });

  it('handles the Vietnam time-zone boundary', () => {
    const report = forecastVietnamSeries('cpi', monthly(60, november - 1, () => 4), new Date('2026-11-30T18:00:00Z'));
    expect(report?.stale).toBe(true);
  });

  it('converts real GDP levels to year-on-year growth and reads monthly CPI', async () => {
    const gdp = Array.from({ length: 64 }, (_, i) => {
      const period = 2010 * 4 + i;
      return { date: `${Math.floor(period / 4)}Q${period % 4 + 1}`, value: 100 * 1.01 ** i };
    });
    const cpi = monthly(72, 2025 * 12 + 11, () => 3).map((point) => ({
      date: `${Math.floor(point.period / 12)}M${String(point.period % 12 + 1).padStart(2, '0')}`,
      value: point.value,
    }));
    vi.stubGlobal('fetch', vi.fn(async (url: string) => new Response(
      JSON.stringify([{}, url.includes('NYGDPMKTPSAKN') ? gdp : cpi]),
      { headers: { 'content-type': 'application/json' } },
    )));
    const result = await fetchVietnamForecasts(new Date('2026-01-10T00:00:00Z'));
    expect(result.forecasts[0].latestPeriod).toBe('Q4/2025');
    expect(result.forecasts[0].latestValue).toBeCloseTo((1.01 ** 4 - 1) * 100);
    expect(result.forecasts[1]).toMatchObject({ latestPeriod: 'T12/2025', forecast: 3 });
  });
});
