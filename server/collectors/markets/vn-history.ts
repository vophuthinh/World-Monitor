// One year of adjusted HOSE daily bars from VNDirect: market breadth and average volume.
import type { HoseBreadth } from '@shared/types';
import { DEFAULT_BROWSER_UA, fetchJsonWithTimeout } from '../../lib/http';

export interface VnDailyRow {
  code: string;
  date: string;
  adClose: number;
  nmVolume: number;
}

export interface VnHistoryStats {
  breadth: HoseBreadth;
  /** Mean matched volume of the 60 sessions before `day` (YYYY-MM-DD). */
  avgVolume60: (symbol: string, day: string) => number | undefined;
}

const DAY_MS = 86_400_000;
const PAGE_SIZE = 10_000;
const REFRESH_MS = 2 * 3_600_000;

export function computeVnHistoryStats(rows: readonly VnDailyRow[]): VnHistoryStats | null {
  const bySymbol = new Map<string, VnDailyRow[]>();
  let asOf = '';
  for (const row of rows) {
    if (!(row.adClose > 0)) continue;
    let list = bySymbol.get(row.code);
    if (!list) bySymbol.set(row.code, (list = []));
    list.push(row);
    if (row.date > asOf) asOf = row.date;
  }
  if (!asOf) return null;
  const yearAgo = new Date(Date.parse(asOf) - 364 * DAY_MS).toISOString().slice(0, 10);

  const above = { 20: [0, 0], 50: [0, 0], 200: [0, 0] };
  let newHigh52w = 0;
  let newLow52w = 0;
  for (const list of bySymbol.values()) {
    list.sort((a, b) => (a.date < b.date ? 1 : -1)); // newest first
    const [latest] = list;
    if (latest.date !== asOf) continue;
    for (const window of [20, 50, 200] as const) {
      if (list.length < window) continue;
      const mean = list.slice(0, window).reduce((sum, r) => sum + r.adClose, 0) / window;
      above[window][1] += 1;
      if (latest.adClose > mean) above[window][0] += 1;
    }
    // Closing extremes; a symbol listed for under a year has no 52-week range yet.
    const prior = list.slice(1).filter((r) => r.date >= yearAgo);
    if (list[list.length - 1].date > yearAgo || prior.length < 200) continue;
    if (prior.every((r) => latest.adClose > r.adClose)) newHigh52w += 1;
    if (prior.every((r) => latest.adClose < r.adClose)) newLow52w += 1;
  }
  const pct = ([hit, total]: number[]) => (total ? Number(((hit / total) * 100).toFixed(1)) : undefined);

  return {
    breadth: {
      asOf,
      symbols: above[20][1],
      aboveMa20Pct: pct(above[20]),
      aboveMa50Pct: pct(above[50]),
      aboveMa200Pct: pct(above[200]),
      newHigh52w,
      newLow52w,
    },
    avgVolume60: (symbol, day) => {
      const before = bySymbol.get(symbol)?.filter((r) => r.date < day).slice(0, 60);
      return before?.length === 60 ? before.reduce((sum, r) => sum + r.nmVolume, 0) / 60 : undefined;
    },
  };
}

async function fetchRows(now: number): Promise<VnDailyRow[]> {
  const from = new Date(now - 400 * DAY_MS).toISOString().slice(0, 10);
  const page = (n: number) =>
    fetchJsonWithTimeout<{ data?: VnDailyRow[]; totalPages?: number }>(
      `https://api-finfo.vndirect.com.vn/v4/stock_prices?q=floor:HOSE~type:STOCK~date:gte:${from}` +
        `&fields=code,date,adClose,nmVolume&sort=date:desc~code:asc&size=${PAGE_SIZE}&page=${n}`,
      { timeoutMs: 20_000, retries: 1, userAgent: DEFAULT_BROWSER_UA },
    );
  const first = await page(1);
  const pages = Math.min(first.totalPages ?? 1, 30);
  const rest = await Promise.all(Array.from({ length: pages - 1 }, (_, i) => page(i + 2)));
  return [first, ...rest].flatMap((p) => p.data ?? []);
}

let cached: VnHistoryStats | null = null;
let attemptedAt = 0;

/** Returns what is already loaded and refreshes in the background, so market quotes never wait. */
export function getVnHistoryStats(now: number): VnHistoryStats | null {
  if (now - attemptedAt >= REFRESH_MS) {
    attemptedAt = now;
    void fetchRows(now).then(
      (rows) => {
        cached = computeVnHistoryStats(rows) ?? cached;
      },
    ).catch((err: unknown) => console.warn('[markets] VNDirect price history unavailable:', (err as Error)?.message));
  }
  // A week-old result would show last week's breadth as current.
  return cached && now - Date.parse(cached.breadth.asOf) <= 10 * DAY_MS ? cached : null;
}
