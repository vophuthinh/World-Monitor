// WiChart (WiFeed) macro series. Source notes adapted from
// github.com/twan507/dlck-vn (MIT, © twan507).
import type { VietnamLiveMacroPulse, VietnamMacroPulseFieldKey } from '@shared/types';
import { DEFAULT_BROWSER_UA, fetchTextWithTimeout } from '../../lib/http';

type Pulse = Partial<VietnamLiveMacroPulse>;

const WICHART_URL = 'https://api.wichart.vn/vietnambiz/vi-mo?name=';
const DAY_MS = 86_400_000;

export interface WichartExtraPayloads {
  pmiJson?: string;
  iipJson?: string;
  fdiJson?: string;
  lshdJson?: string;
  tdJson?: string;
  gdpJson?: string;
  kqtJson?: string;
}

const pad = (n: number | string) => String(n).padStart(2, '0');
const formatDailyPeriod = (d: Date) => `${pad(d.getUTCDate())}/${pad(d.getUTCMonth() + 1)}/${d.getUTCFullYear()}`;
const formatMonthlyPeriod = (d: Date) => `T${d.getUTCMonth() + 1}/${d.getUTCFullYear()}`;
const formatQuarterlyPeriod = (d: Date) => `Q${Math.floor(d.getUTCMonth() / 3) + 1}/${d.getUTCFullYear()}`;

/** Newest points of one series. WiChart stamps midnight Vietnam time and lists newest first. */
function latestPoints(json: string, seriesName: RegExp): Array<{ value: number; date: Date }> {
  if (!json) return [];
  try {
    const series = (JSON.parse(json) as { chart?: { series?: Array<{ name?: string; data?: [number, number][] }> } })
      .chart?.series?.find((s) => seriesName.test(s.name ?? '') && (s.data?.length ?? 0) > 0);
    return (series?.data ?? [])
      .slice(0, 2)
      .filter((pt): pt is [number, number] => Array.isArray(pt) && Number.isFinite(pt[0]) && Number.isFinite(pt[1]))
      .map(([ms, value]) => ({ value, date: new Date(ms + 7 * 3_600_000) }));
  } catch {
    return [];
  }
}

function parseWichartWithDates(
  interbankJson: string,
  cpiJson: string,
  now = Date.now(),
  extra: WichartExtraPayloads = {},
): { pulse: Pulse; pointDates: Partial<Record<VietnamMacroPulseFieldKey, number>> } {
  const out: Pulse = {};
  const fieldMeta: NonNullable<Pulse['fieldMeta']> = {};
  const pointDates: Partial<Record<VietnamMacroPulseFieldKey, number>> = {};

  const set = (key: VietnamMacroPulseFieldKey, period: string, date: Date) => {
    fieldMeta[key] = { source: 'WiChart', period, fetchedAt: now, retained: false };
    pointDates[key] = Date.UTC(date.getUTCFullYear(), date.getUTCMonth(), date.getUTCDate());
  };

  const [rate] = latestPoints(interbankJson, /qua đêm/i);
  if (rate && rate.value > 0.05 && rate.value < 25) {
    out.interbankRatePct = Number(rate.value.toFixed(2));
    set('interbankRatePct', formatDailyPeriod(rate.date), rate.date);
  }

  const [termRate] = latestPoints(interbankJson, /kỳ hạn 1 tuần|1 tuần/i);
  if (termRate && termRate.value > 0.05 && termRate.value < 30) {
    out.interbankTermRatePct = Number(termRate.value.toFixed(2));
    set('interbankTermRatePct', formatDailyPeriod(termRate.date), termRate.date);
  }

  const [cpi, previousCpi] = latestPoints(cpiJson, /^CPI$/i);
  if (cpi && cpi.value > -10 && cpi.value < 40) {
    out.monthlyCpiPct = Number(cpi.value.toFixed(2));
    if (previousCpi && previousCpi.value > -10 && previousCpi.value < 40) {
      out.monthlyCpiPrevPct = Number(previousCpi.value.toFixed(2));
    }
    set('monthlyCpiPct', formatMonthlyPeriod(cpi.date), cpi.date);
  }

  const [pmi, prevPmi] = latestPoints(extra.pmiJson ?? '', /^PMI$/i);
  if (pmi && pmi.value >= 20 && pmi.value <= 80) {
    out.manufacturingPmi = Number(pmi.value.toFixed(2));
    if (prevPmi && prevPmi.value >= 20 && prevPmi.value <= 80) {
      out.manufacturingPmiPrev = Number(prevPmi.value.toFixed(2));
    }
    set('manufacturingPmi', formatMonthlyPeriod(pmi.date), pmi.date);
  }

  const [iip] = latestPoints(extra.iipJson ?? '', /Sản xuất công nghiệp/i);
  if (iip) {
    const iipPct = Math.abs(iip.value) <= 1.5 ? Number((iip.value * 100).toFixed(2)) : Number(iip.value.toFixed(2));
    if (iipPct >= -40 && iipPct <= 60) {
      out.iipYoyPct = iipPct;
      set('iipYoyPct', formatMonthlyPeriod(iip.date), iip.date);
    }
  }

  const [fdiDisbursed] = latestPoints(extra.fdiJson ?? '', /FDI thực hiện/i);
  if (fdiDisbursed) {
    const disbursedB = Number((fdiDisbursed.value / 1000).toFixed(2));
    if (disbursedB >= 0.1 && disbursedB <= 60) {
      out.disbursedFdiBillionUsd = disbursedB;
      set('disbursedFdiBillionUsd', formatMonthlyPeriod(fdiDisbursed.date), fdiDisbursed.date);
    }
  }

  const [fdiRegistered] = latestPoints(extra.fdiJson ?? '', /FDI đăng ký/i);
  if (fdiRegistered) {
    const registeredB = Number((fdiRegistered.value / 1000).toFixed(2));
    if (registeredB >= 0.1 && registeredB <= 100) {
      out.registeredFdiBillionUsd = registeredB;
      set('registeredFdiBillionUsd', formatMonthlyPeriod(fdiRegistered.date), fdiRegistered.date);
    }
  }

  const lshdCandidates = latestPoints(extra.lshdJson ?? '', /13\s*tháng/i);
  const [depositRate] =
    lshdCandidates.length > 0 ? lshdCandidates : latestPoints(extra.lshdJson ?? '', /6\s*-\s*9\s*tháng/i);
  if (depositRate && depositRate.value >= 0.5 && depositRate.value <= 25) {
    out.depositRate12mPct = Number(depositRate.value.toFixed(2));
    set('depositRate12mPct', formatDailyPeriod(depositRate.date), depositRate.date);
  }

  const [depositGrowth] = latestPoints(extra.tdJson ?? '', /Tăng trưởng/i);
  if (depositGrowth) {
    const growthPct =
      Math.abs(depositGrowth.value) <= 1.5
        ? Number((depositGrowth.value * 100).toFixed(2))
        : Number(depositGrowth.value.toFixed(2));
    if (growthPct >= -10 && growthPct <= 45) {
      out.systemDepositGrowthPct = growthPct;
      set('systemDepositGrowthPct', formatMonthlyPeriod(depositGrowth.date), depositGrowth.date);
    }
  }

  const [gdp, prevGdp] = latestPoints(extra.gdpJson ?? '', /Tăng trưởng GDP/i);
  if (gdp) {
    const gdpPct = Math.abs(gdp.value) <= 0.5 ? Number((gdp.value * 100).toFixed(2)) : Number(gdp.value.toFixed(2));
    if (gdpPct >= -15 && gdpPct <= 25) {
      out.quarterlyGdpPct = gdpPct;
      if (prevGdp) {
        const prevPct =
          Math.abs(prevGdp.value) <= 0.5 ? Number((prevGdp.value * 100).toFixed(2)) : Number(prevGdp.value.toFixed(2));
        if (prevPct >= -15 && prevPct <= 25) {
          out.quarterlyGdpPrevPct = prevPct;
        }
      }
      set('quarterlyGdpPct', formatQuarterlyPeriod(gdp.date), gdp.date);
    }
  }

  const [visitors] = latestPoints(extra.kqtJson ?? '', /Khách quốc tế/i);
  if (visitors && visitors.value >= 10 && visitors.value <= 10_000) {
    out.internationalVisitorsThousand = Number(visitors.value.toFixed(2));
    set('internationalVisitorsThousand', formatMonthlyPeriod(visitors.date), visitors.date);
  }

  if (Object.keys(fieldMeta).length) out.fieldMeta = fieldMeta;
  return { pulse: out, pointDates };
}

export function parseWichart(
  interbankJson: string,
  cpiJson: string,
  now = Date.now(),
  extra: WichartExtraPayloads = {},
): Pulse {
  return parseWichartWithDates(interbankJson, cpiJson, now, extra).pulse;
}

// A WiChart outage does not fail the markets collector, so it is counted here for the alerter.
let failureStreak = 0;
export const wichartFailureStreak = () => failureStreak;

const MAX_AGE_BY_FIELD: Partial<Record<VietnamMacroPulseFieldKey, number>> = {
  interbankRatePct: 14 * DAY_MS,
  interbankTermRatePct: 14 * DAY_MS,
  depositRate12mPct: 30 * DAY_MS,
  monthlyCpiPct: 75 * DAY_MS,
  manufacturingPmi: 75 * DAY_MS,
  iipYoyPct: 75 * DAY_MS,
  disbursedFdiBillionUsd: 75 * DAY_MS,
  registeredFdiBillionUsd: 75 * DAY_MS,
  internationalVisitorsThousand: 75 * DAY_MS,
  systemDepositGrowthPct: 100 * DAY_MS,
  quarterlyGdpPct: 135 * DAY_MS,
};

function pointIsFresh(pointMs: number | undefined, maxAgeMs: number, now: number): boolean {
  if (pointMs === undefined || !Number.isFinite(pointMs)) return false;
  const ageMs = now - pointMs;
  return ageMs >= -DAY_MS && ageMs <= maxAgeMs;
}

export async function fetchVietnamOfficialMacro(now: number): Promise<Pulse> {
  const series = (name: string, retries = 0) =>
    fetchTextWithTimeout(`${WICHART_URL}${name}`, { timeoutMs: 12_000, retries, userAgent: DEFAULT_BROWSER_UA }).then(
      (r) => r.text,
      (err: unknown) => {
        console.warn('[markets] api.wichart.vn unavailable:', (err as Error)?.message);
        return '';
      },
    );

  const [interbank, cpi, pmiJson, iipJson, fdiJson, lshdJson, tdJson, gdpJson, kqtJson] = await Promise.all([
    series('lslnh', 1),
    series('cpi', 1),
    series('pmi', 0),
    series('iip', 0),
    series('fdi', 0),
    series('lshd', 0),
    series('td', 0),
    series('gdp', 0),
    series('kqt', 0),
  ]);

  const { pulse, pointDates } = parseWichartWithDates(interbank, cpi, now, {
    pmiJson,
    iipJson,
    fdiJson,
    lshdJson,
    tdJson,
    gdpJson,
    kqtJson,
  });

  const freshRate = pointIsFresh(pointDates.interbankRatePct, 14 * DAY_MS, now);
  const freshCpi = pointIsFresh(pointDates.monthlyCpiPct, 75 * DAY_MS, now);
  failureStreak = freshRate && freshCpi ? 0 : failureStreak + 1;

  // Stale WiChart points must never override fresher press/TE/NSO figures.
  for (const [rawKey, maxAgeMs] of Object.entries(MAX_AGE_BY_FIELD)) {
    const key = rawKey as VietnamMacroPulseFieldKey;
    if (pulse[key] !== undefined && maxAgeMs !== undefined && !pointIsFresh(pointDates[key], maxAgeMs, now)) {
      delete pulse[key];
      delete pulse.fieldMeta?.[key];
      if (key === 'monthlyCpiPct') delete pulse.monthlyCpiPrevPct;
      if (key === 'manufacturingPmi') delete pulse.manufacturingPmiPrev;
      if (key === 'quarterlyGdpPct') delete pulse.quarterlyGdpPrevPct;
    }
  }

  if (pulse.fieldMeta && Object.keys(pulse.fieldMeta).length === 0) {
    delete pulse.fieldMeta;
  }

  return pulse;
}
