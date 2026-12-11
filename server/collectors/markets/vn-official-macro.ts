// WiChart (WiFeed) macro series. Source notes adapted from
// github.com/twan507/dlck-vn (MIT, © twan507).
import type { VietnamLiveMacroPulse, VietnamMacroPulseFieldKey } from '@shared/types';
import { DEFAULT_BROWSER_UA, fetchTextWithTimeout } from '../../lib/http';

type Pulse = Partial<VietnamLiveMacroPulse>;

const WICHART_URL = 'https://api.wichart.vn/vietnambiz/vi-mo?name=';

const pad = (n: number | string) => String(n).padStart(2, '0');

/** Newest point of one series. WiChart stamps midnight Vietnam time and lists newest first. */
function latestPoints(json: string, seriesName: RegExp): Array<{ value: number; date: Date }> {
  try {
    const series = (JSON.parse(json) as { chart?: { series?: Array<{ name?: string; data?: [number, number][] }> } })
      .chart?.series?.find((s) => seriesName.test(s.name ?? ''));
    return (series?.data ?? []).slice(0, 2).map(([ms, value]) => ({ value, date: new Date(ms + 7 * 3_600_000) }));
  } catch {
    return [];
  }
}

export function parseWichart(interbankJson: string, cpiJson: string, now = Date.now()): Pulse {
  const out: Pulse = {};
  const fieldMeta: NonNullable<Pulse['fieldMeta']> = {};
  const set = (key: VietnamMacroPulseFieldKey, period: string) => {
    fieldMeta[key] = { source: 'WiChart', period, fetchedAt: now, retained: false };
  };

  const [rate] = latestPoints(interbankJson, /qua đêm/i);
  if (rate && Number.isFinite(rate.value) && rate.value > 0.05 && rate.value < 25) {
    out.interbankRatePct = rate.value;
    set('interbankRatePct', `${pad(rate.date.getUTCDate())}/${pad(rate.date.getUTCMonth() + 1)}/${rate.date.getUTCFullYear()}`);
  }

  const [cpi, previousCpi] = latestPoints(cpiJson, /^CPI$/i);
  if (cpi && Number.isFinite(cpi.value) && cpi.value > -10 && cpi.value < 40) {
    out.monthlyCpiPct = cpi.value;
    if (previousCpi) out.monthlyCpiPrevPct = previousCpi.value;
    set('monthlyCpiPct', `T${cpi.date.getUTCMonth() + 1}/${cpi.date.getUTCFullYear()}`);
  }

  if (Object.keys(fieldMeta).length) out.fieldMeta = fieldMeta;
  return out;
}

// A WiChart outage does not fail the markets collector, so it is counted here for the alerter.
let failureStreak = 0;
export const wichartFailureStreak = () => failureStreak;
/** The overnight rate is daily; two weeks without a point is longer than any Vietnamese holiday. */
const MAX_RATE_AGE_MS = 14 * 86_400_000;

/** CPI is monthly; a newer point should exist well within this. */
const MAX_CPI_AGE_MS = 75 * 86_400_000;

function rateIsFresh(pulse: Pulse, now: number): boolean {
  const [day, month, year] = (pulse.fieldMeta?.interbankRatePct?.period ?? '').split('/').map(Number);
  return now - Date.UTC(year, month - 1, day) <= MAX_RATE_AGE_MS;
}

function cpiIsFresh(pulse: Pulse, now: number): boolean {
  const [month, year] = (pulse.fieldMeta?.monthlyCpiPct?.period?.slice(1) ?? '').split('/').map(Number);
  return now - Date.UTC(year, month - 1, 1) <= MAX_CPI_AGE_MS;
}

export async function fetchVietnamOfficialMacro(now: number): Promise<Pulse> {
  const series = (name: string) =>
    fetchTextWithTimeout(`${WICHART_URL}${name}`, { timeoutMs: 12_000, retries: 1, userAgent: DEFAULT_BROWSER_UA }).then(
      (r) => r.text,
      (err: unknown) => {
        console.warn('[markets] api.wichart.vn unavailable:', (err as Error)?.message);
        return '';
      },
    );
  const [interbank, cpi] = await Promise.all([series('lslnh'), series('cpi')]);
  const pulse = parseWichart(interbank, cpi, now);
  const freshRate = rateIsFresh(pulse, now);
  failureStreak = freshRate && cpiIsFresh(pulse, now) ? 0 : failureStreak + 1;
  // A stale rate must not override a newer one from the press.
  if (!freshRate) {
    delete pulse.interbankRatePct;
    delete pulse.fieldMeta?.interbankRatePct;
  }
  return pulse;
}
