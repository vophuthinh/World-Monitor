import { describe, expect, it } from 'vitest';
import { computeVnHistoryStats, type VnDailyRow } from '../server/collectors/markets/vn-history';
import { flowScore, hoseSessionFraction, netPressurePct } from '../shared/vn-stock-quant';

const day = (back: number) => new Date(Date.UTC(2026, 11, 11) - back * 86_400_000).toISOString().slice(0, 10);
const series = (code: string, length: number, close: (back: number) => number): VnDailyRow[] =>
  Array.from({ length }, (_, back) => ({
    code,
    date: day(back),
    adClose: close(back),
    nmVolume: back === 0 ? 999 : 100,
  }));

describe('HOSE breadth', () => {
  it('counts averages and 52-week extremes only where history is long enough', () => {
    const stats = computeVnHistoryStats([
      ...series('UP', 380, (back) => 500 - back),
      ...series('DOWN', 380, (back) => 100 + back),
      // 260 days of history: at its high, but not a 52-week one.
      ...series('YOUNG', 260, (back) => 300 - back),
      ...series('NEW', 30, (back) => 50 - back),
    ])!;
    expect(stats.breadth).toMatchObject({
      asOf: day(0),
      symbols: 4,
      aboveMa20Pct: 75,
      aboveMa200Pct: 66.7,
      newHigh52w: 1,
      newLow52w: 1,
    });
    // The session being measured is excluded from its own average.
    expect(stats.avgVolume60('UP', day(0))).toBe(100);
    expect(stats.avgVolume60('NEW', day(0))).toBeUndefined();
  });
});

describe('money-flow measures', () => {
  it('scores where the price closed within the session, gaps included', () => {
    expect(netPressurePct(107, 100, 100, 107)).toBe(7);
    expect(netPressurePct(100, 93, 100, 93)).toBe(-7);
    expect(netPressurePct(110, 105, 100, 105)).toBe(0);
    expect(netPressurePct(1, 1, 0, 1)).toBeUndefined();
    expect(flowScore(2, 4)).toBe(6);
    expect(flowScore(2, 0.5)).toBe(2);
  });

  it('measures the elapsed HOSE session across the lunch break', () => {
    const at = (hour: number, minute: number) => Date.UTC(2026, 11, 11, hour - 7, minute);
    expect(hoseSessionFraction(at(9, 0))).toBe(0.08);
    expect(hoseSessionFraction(at(10, 45))).toBeCloseTo(0.32);
    expect(hoseSessionFraction(at(8, 0))).toBe(1);
    expect(hoseSessionFraction(at(12, 0))).toBeCloseTo(0.44);
    expect(hoseSessionFraction(at(15, 0))).toBe(1);
  });
});
