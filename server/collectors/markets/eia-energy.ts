import type { UsCrudeInventoryPulse } from '@shared/types';
import { NAMED_APP_UA, fetchJsonWithTimeout } from '../../lib/http';

interface EiaWstkRow {
  period?: string;
  duoarea?: string;
  product?: string;
  process?: string;
  series?: string;
  value?: string | number | null;
}

interface EiaWstkResponse {
  response?: {
    data?: EiaWstkRow[];
  };
}

interface DatedMbbl {
  period: string;
  thousandBbl: number;
}

function collectProcessSeries(
  rows: readonly EiaWstkRow[],
  processCode: 'SAX' | 'SCS',
  seriesCode: 'WCESTUS1' | 'WCSSTUS1',
): DatedMbbl[] {
  const byPeriod = new Map<string, number>();
  for (const row of rows) {
    if (!row || typeof row.period !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(row.period)) {
      continue;
    }
    const proc = String(row.process ?? '').trim().toUpperCase();
    const ser = String(row.series ?? '').trim().toUpperCase();
    if (proc !== processCode && ser !== seriesCode) continue;
    const num = Number(row.value);
    if (!Number.isFinite(num) || num <= 0) continue;
    if (!byPeriod.has(row.period)) {
      byPeriod.set(row.period, num);
    }
  }
  return [...byPeriod.entries()]
    .map(([period, thousandBbl]) => ({ period, thousandBbl }))
    .sort((a, b) => b.period.localeCompare(a.period));
}

export function parseEiaCrudeInventory(
  payload: unknown,
  now = Date.now(),
): UsCrudeInventoryPulse | undefined {
  const rows = (payload as EiaWstkResponse)?.response?.data;
  if (!Array.isArray(rows) || rows.length === 0) return undefined;

  const sax = collectProcessSeries(rows, 'SAX', 'WCESTUS1');
  if (sax.length === 0) return undefined;
  const scs = collectProcessSeries(rows, 'SCS', 'WCSSTUS1');

  const latestCommercial = sax[0]!;
  const prevCommercial = sax[1];
  const commercialMbbl = Number((latestCommercial.thousandBbl / 1_000).toFixed(2));
  const changeMbbl = prevCommercial
    ? Number(((latestCommercial.thousandBbl - prevCommercial.thousandBbl) / 1_000).toFixed(2))
    : undefined;

  const latestSpr = scs[0];
  const prevSpr = scs[1];
  const sprMbbl = latestSpr ? Number((latestSpr.thousandBbl / 1_000).toFixed(2)) : undefined;
  const sprChangeMbbl =
    latestSpr && prevSpr
      ? Number(((latestSpr.thousandBbl - prevSpr.thousandBbl) / 1_000).toFixed(2))
      : undefined;

  return {
    period: latestCommercial.period,
    commercialMbbl,
    ...(changeMbbl !== undefined ? { changeMbbl } : {}),
    ...(sprMbbl !== undefined ? { sprMbbl } : {}),
    ...(sprChangeMbbl !== undefined ? { sprChangeMbbl } : {}),
    updatedAt: now,
  };
}

export async function fetchUsCrudeInventoryPulse(
  now = Date.now(),
): Promise<UsCrudeInventoryPulse | undefined> {
  const key = process.env.EIA_API_KEY?.trim();
  if (!key) return undefined;

  const url = `https://api.eia.gov/v2/petroleum/stoc/wstk/data/?api_key=${encodeURIComponent(key)}&frequency=weekly&data[0]=value&facets[duoarea][]=NUS&facets[product][]=EPC0&sort[0][column]=period&sort[0][direction]=desc&length=8`;
  return fetchJsonWithTimeout<unknown>(url, {
    timeoutMs: 8_000,
    retries: 0,
    userAgent: NAMED_APP_UA,
  })
    .then((json) => parseEiaCrudeInventory(json, now))
    .catch(() => undefined);
}
