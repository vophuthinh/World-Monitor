import type {
  CentralBankCode,
  CentralBankPolicyRate,
  FredMacroMetric,
  FredMacroSource,
} from '@shared/types';
import {
  NAMED_APP_UA,
  fetchJsonWithTimeout,
  fetchTextWithTimeout,
} from '../../lib/http';
import { FRED_SERIES_TARGETS, type FredSeriesTarget } from './fred';

const NYFED_REF_RATES_URL = 'https://markets.newyorkfed.org/api/rates/all/latest.json';
const NYFED_RRP_BASE_URL =
  'https://markets.newyorkfed.org/api/rp/reverserepo/propositions/search.json';
const US_TREASURY_TGA_URL =
  'https://api.fiscaldata.treasury.gov/services/api/fiscal_service/v1/accounting/dts/operating_cash_balance?sort=-record_date&page[size]=25';
const US_TREASURY_YIELD_XML_BASE_URL =
  'https://home.treasury.gov/resource-center/data-chart-center/interest-rates/pages/xml?data=daily_treasury_yield_curve&field_tdr_date_value_month=';
const BIS_CBPOL_SDMX_URL =
  'https://stats.bis.org/api/v2/data/dataflow/BIS/WS_CBPOL/1.0/D.US+CN+XM+JP+GB?lastNObservations=2&format=sdmx-json';

const SOFR_TARGET: FredSeriesTarget = {
  id: 'SOFR',
  label: 'SOFR Overnight',
  subtitle: 'Lãi suất Repo Có đảm bảo NY Fed',
  unit: '%',
  pillar: 'monetary',
};

export const KEYLESS_BACKFILL_IDS = [
  'FEDFUNDS',
  'SOFR',
  'RRPONTSYD',
  'WTREGEN',
  'DGS10',
  'DGS2',
  'T10Y2Y',
  'GS10',
  'TB3MS',
  'T10Y3M',
] as const;

const TREASURY_YIELD_IDS = ['DGS10', 'DGS2', 'T10Y2Y', 'GS10', 'TB3MS', 'T10Y3M'] as const;

function findTarget(id: string): FredSeriesTarget | undefined {
  if (id === 'SOFR') return SOFR_TARGET;
  return FRED_SERIES_TARGETS.find((t) => t.id === id);
}

function isValidPastOrTodayIsoDate(date: unknown, now: number): date is string {
  if (typeof date !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(date)) return false;
  const ms = Date.parse(`${date}T00:00:00Z`);
  return Number.isFinite(ms) && new Date(ms).toISOString().slice(0, 10) === date && ms <= now;
}

interface DatedNumber {
  date: string;
  num: number;
}

function buildKeylessMetric(
  target: FredSeriesTarget,
  validDesc: readonly DatedNumber[],
  source: FredMacroSource,
  now: number,
  options?: {
    frequency?: 'monthly';
    invertAlertOnNegative?: boolean;
  },
): FredMacroMetric | null {
  if (validDesc.length === 0) return null;

  const latest = validDesc[0]!;
  const prev = validDesc.length >= 2 ? validDesc[1]! : latest;
  const change = Number((latest.num - prev.num).toFixed(2));

  const fourWeeksAgo = new Date(`${latest.date}T00:00:00Z`);
  fourWeeksAgo.setUTCDate(fourWeeksAgo.getUTCDate() - 28);
  const fourWeeksAgoDate = fourWeeksAgo.toISOString().slice(0, 10);
  const deltaBaseline = validDesc.find((o) => o.date <= fourWeeksAgoDate);
  const baselineDate = deltaBaseline ? new Date(`${deltaBaseline.date}T00:00:00Z`) : undefined;
  const baselineGapDays = baselineDate
    ? (fourWeeksAgo.getTime() - baselineDate.getTime()) / 86_400_000
    : undefined;
  const delta4w =
    deltaBaseline && baselineGapDays !== undefined && baselineGapDays <= 7
      ? Number((latest.num - deltaBaseline.num).toFixed(2))
      : undefined;

  const sparkline = validDesc
    .slice(0, 10)
    .reverse()
    .map((x) => Number(x.num.toFixed(2)));

  const slice3 = validDesc.slice(0, Math.min(3, validDesc.length));
  const slice12 = validDesc.slice(0, Math.min(12, validDesc.length));
  const mean12Raw = slice12.reduce((s, x) => s + x.num, 0) / slice12.length;
  const avg3Observations = Number(
    (slice3.reduce((s, x) => s + x.num, 0) / slice3.length).toFixed(2),
  );
  const avg12Observations = Number(mean12Raw.toFixed(2));
  const trendSlope = Number((avg3Observations - avg12Observations).toFixed(2));

  const variance12 =
    slice12.length >= 4
      ? slice12.reduce((acc, x) => acc + (x.num - mean12Raw) ** 2, 0) / slice12.length
      : 0;
  const std12 = Math.sqrt(variance12);
  const zScore =
    slice12.length >= 4 && std12 > 1e-6
      ? Number(Math.max(-3.5, Math.min(3.5, (latest.num - mean12Raw) / std12)).toFixed(2))
      : undefined;

  const value = Number(latest.num.toFixed(2));
  const alertBadge =
    options?.invertAlertOnNegative && latest.num < 0 ? 'ĐƯỜNG CONG LỢI SUẤT ĐẢO NGƯỢC' : undefined;

  return {
    id: target.id,
    label: target.label,
    subtitle: target.subtitle,
    value,
    change,
    ...(delta4w !== undefined ? { delta4w } : {}),
    ...(zScore !== undefined ? { zScore } : {}),
    unit: target.unit,
    date: latest.date,
    ...(options?.frequency ? { frequency: options.frequency } : {}),
    pillar: target.pillar,
    ...(target.benchmarkLabel ? { benchmarkLabel: target.benchmarkLabel } : {}),
    ...(target.benchmarkValue !== undefined ? { benchmarkValue: target.benchmarkValue } : {}),
    avg3Observations,
    avg12Observations,
    trendSlope,
    ...(alertBadge ? { alertBadge } : {}),
    source,
    fetchedAt: now,
    retained: false,
    sparkline,
  };
}

export interface NyFedRefRatesPayload {
  refRates?: Array<{
    effectiveDate?: string;
    type?: string;
    percentRate?: number | string;
    targetRateFrom?: number | string;
    targetRateTo?: number | string;
    volumeInBillions?: number | string;
  }>;
}

export function normalizeNyFedReferenceRates(
  payload: NyFedRefRatesPayload | null | undefined,
  now = Date.now(),
): FredMacroMetric[] {
  const rows = payload?.refRates;
  if (!Array.isArray(rows) || rows.length === 0) return [];

  const out: FredMacroMetric[] = [];
  const seen = new Set<string>();

  for (const row of rows) {
    const type = String(row?.type ?? '').trim().toUpperCase();
    const mappedId = type === 'EFFR' ? 'FEDFUNDS' : type === 'SOFR' ? 'SOFR' : undefined;
    if (!mappedId || seen.has(mappedId)) continue;

    const date = row?.effectiveDate;
    const num = Number(row?.percentRate);
    if (!isValidPastOrTodayIsoDate(date, now) || !Number.isFinite(num)) continue;

    const target = findTarget(mappedId);
    if (!target) continue;

    const metric = buildKeylessMetric(target, [{ date, num }], 'NY Fed', now);
    if (metric) {
      seen.add(mappedId);
      out.push(metric);
    }
  }

  return out;
}

export interface NyFedReverseRepoPayload {
  repo?: {
    operations?: Array<{
      operationId?: string;
      operationDate?: string;
      operationType?: string;
      totalAmtAccepted?: number | string;
    }>;
  };
}

export function normalizeNyFedReverseRepo(
  payload: NyFedReverseRepoPayload | null | undefined,
  now = Date.now(),
): FredMacroMetric | null {
  const ops = payload?.repo?.operations;
  if (!Array.isArray(ops) || ops.length === 0) return null;

  const target = findTarget('RRPONTSYD');
  if (!target) return null;

  const byDate = new Map<string, number>();
  for (const op of ops) {
    if (op?.operationType && !/reverse\s*repo/i.test(String(op.operationType))) continue;
    const date = op?.operationDate;
    const rawUsd = Number(op?.totalAmtAccepted);
    if (!isValidPastOrTodayIsoDate(date, now) || !Number.isFinite(rawUsd) || rawUsd < 0) continue;
    // CRITICAL UNIT: totalAmtAccepted is in raw USD dollars -> divide by 1e9 for B$
    const billions = rawUsd / 1_000_000_000;
    const prev = byDate.get(date);
    if (prev === undefined || billions > prev) {
      byDate.set(date, billions);
    }
  }

  const validDesc: DatedNumber[] = [...byDate.entries()]
    .map(([date, num]) => ({ date, num }))
    .sort((a, b) => b.date.localeCompare(a.date));

  return buildKeylessMetric(target, validDesc, 'NY Fed', now);
}

export interface UsTreasuryTgaPayload {
  data?: Array<{
    record_date?: string;
    account_type?: string;
    close_today_bal?: string | number | null;
    open_today_bal?: string | number | null;
  }>;
}

function parsePositiveFinite(raw: unknown): number | undefined {
  if (raw === null || raw === undefined || raw === '' || raw === 'null') return undefined;
  const num = Number(raw);
  return Number.isFinite(num) && num > 0 ? num : undefined;
}

export function normalizeUsTreasuryTga(
  payload: UsTreasuryTgaPayload | null | undefined,
  now = Date.now(),
): FredMacroMetric | null {
  const rows = payload?.data;
  if (!Array.isArray(rows) || rows.length === 0) return null;

  const target = findTarget('WTREGEN');
  if (!target) return null;

  const byDate = new Map<string, { num: number; priority: number }>();
  for (const row of rows) {
    const accountType = typeof row?.account_type === 'string' ? row.account_type : '';
    if (!accountType.includes('Treasury General Account')) continue;

    const date = row?.record_date;
    if (!isValidPastOrTodayIsoDate(date, now)) continue;

    const closeBal = parsePositiveFinite(row?.close_today_bal);
    const openBal = parsePositiveFinite(row?.open_today_bal);

    let balance: number | undefined;
    let priority = 1;
    if (accountType.includes('Closing Balance')) {
      balance = closeBal ?? openBal;
      priority = 2;
    } else if (accountType.includes('Opening Balance')) {
      balance = openBal ?? closeBal;
      priority = 1;
    } else {
      balance = closeBal ?? openBal;
      priority = closeBal !== undefined ? 2 : 1;
    }

    if (balance === undefined) continue;

    const existing = byDate.get(date);
    if (!existing || priority > existing.priority) {
      // CRITICAL UNIT: Fiscal Data TGA is already in Millions USD (M$)
      byDate.set(date, { num: balance, priority });
    }
  }

  const validDesc: DatedNumber[] = [...byDate.entries()]
    .map(([date, { num }]) => ({ date, num }))
    .sort((a, b) => b.date.localeCompare(a.date));

  return buildKeylessMetric(target, validDesc, 'US Treasury', now);
}

export interface TreasuryYieldCurveEntry {
  date: string;
  bc3Month?: number;
  bc2Year?: number;
  bc10Year?: number;
}

function extractXmlTag(block: string, tagName: string): string | undefined {
  const re = new RegExp(
    `<(?:[a-zA-Z0-9_]+:)?${tagName}\\b([^>]*)>([\\s\\S]*?)<\\/(?:[a-zA-Z0-9_]+:)?${tagName}>`,
    'i',
  );
  const m = block.match(re);
  if (!m) return undefined;
  if (/\bnull\s*=\s*["']true["']/i.test(m[1] ?? '')) return undefined;
  return (m[2] ?? '').trim();
}

function parseXmlYieldNumber(block: string, tagName: string): number | undefined {
  const raw = extractXmlTag(block, tagName);
  if (!raw) return undefined;
  const num = Number(raw);
  return Number.isFinite(num) ? num : undefined;
}

export function parseTreasuryYieldCurveXml(
  xml: string,
  now = Date.now(),
): TreasuryYieldCurveEntry[] {
  if (!xml || typeof xml !== 'string') return [];

  const entryBlocks = xml.match(/<entry\b[\s\S]*?<\/entry>/gi) ?? [];
  const byDate = new Map<string, TreasuryYieldCurveEntry>();

  for (const block of entryBlocks) {
    const rawDate = extractXmlTag(block, 'NEW_DATE');
    const date = rawDate?.match(/^(\d{4}-\d{2}-\d{2})/)?.[1];
    if (!isValidPastOrTodayIsoDate(date, now)) continue;

    const bc3Month = parseXmlYieldNumber(block, 'BC_3MONTH');
    const bc2Year = parseXmlYieldNumber(block, 'BC_2YEAR');
    const bc10Year = parseXmlYieldNumber(block, 'BC_10YEAR');
    if (bc3Month === undefined && bc2Year === undefined && bc10Year === undefined) continue;

    byDate.set(date, {
      date,
      ...(bc3Month !== undefined ? { bc3Month } : {}),
      ...(bc2Year !== undefined ? { bc2Year } : {}),
      ...(bc10Year !== undefined ? { bc10Year } : {}),
    });
  }

  return [...byDate.values()].sort((a, b) => a.date.localeCompare(b.date));
}

export function normalizeUsTreasuryYieldCurve(
  entries: readonly TreasuryYieldCurveEntry[],
  now = Date.now(),
): FredMacroMetric[] {
  if (!entries || entries.length === 0) return [];

  const byDate = new Map<string, TreasuryYieldCurveEntry>();
  for (const e of entries) {
    if (isValidPastOrTodayIsoDate(e.date, now)) {
      byDate.set(e.date, e);
    }
  }
  const sortedDesc = [...byDate.values()].sort((a, b) => b.date.localeCompare(a.date));
  if (sortedDesc.length === 0) return [];

  const out: FredMacroMetric[] = [];

  const dgs10Target = findTarget('DGS10');
  const dgs10Desc: DatedNumber[] = sortedDesc
    .filter((e) => e.bc10Year !== undefined)
    .map((e) => ({ date: e.date, num: e.bc10Year! }));
  if (dgs10Target && dgs10Desc.length > 0) {
    const m = buildKeylessMetric(dgs10Target, dgs10Desc, 'US Treasury', now);
    if (m) out.push(m);
  }

  const dgs2Target = findTarget('DGS2');
  const dgs2Desc: DatedNumber[] = sortedDesc
    .filter((e) => e.bc2Year !== undefined)
    .map((e) => ({ date: e.date, num: e.bc2Year! }));
  if (dgs2Target && dgs2Desc.length > 0) {
    const m = buildKeylessMetric(dgs2Target, dgs2Desc, 'US Treasury', now);
    if (m) out.push(m);
  }

  const t10y2yTarget = findTarget('T10Y2Y');
  const t10y2yDesc: DatedNumber[] = sortedDesc
    .filter((e) => e.bc10Year !== undefined && e.bc2Year !== undefined)
    .map((e) => ({ date: e.date, num: Number((e.bc10Year! - e.bc2Year!).toFixed(4)) }));
  if (t10y2yTarget && t10y2yDesc.length > 0) {
    const m = buildKeylessMetric(t10y2yTarget, t10y2yDesc, 'US Treasury', now, {
      invertAlertOnNegative: true,
    });
    if (m) out.push(m);
  }

  // Monthly means across the latest month's entries -> GS10, TB3MS, T10Y3M
  const latestYm = sortedDesc[0]!.date.slice(0, 7);
  const monthDate = `${latestYm}-01`;
  const latestMonthEntries = sortedDesc.filter((e) => e.date.startsWith(latestYm));

  const month10yVals = latestMonthEntries
    .map((e) => e.bc10Year)
    .filter((v): v is number => v !== undefined && Number.isFinite(v));
  const month3mVals = latestMonthEntries
    .map((e) => e.bc3Month)
    .filter((v): v is number => v !== undefined && Number.isFinite(v));

  const gs10Mean =
    month10yVals.length > 0
      ? month10yVals.reduce((s, v) => s + v, 0) / month10yVals.length
      : undefined;
  const tb3msMean =
    month3mVals.length > 0
      ? month3mVals.reduce((s, v) => s + v, 0) / month3mVals.length
      : undefined;

  const gs10Target = findTarget('GS10');
  let gs10Metric: FredMacroMetric | null = null;
  if (gs10Target && gs10Mean !== undefined) {
    gs10Metric = buildKeylessMetric(
      gs10Target,
      [{ date: monthDate, num: gs10Mean }],
      'US Treasury',
      now,
    );
    if (gs10Metric) out.push(gs10Metric);
  }

  const tb3msTarget = findTarget('TB3MS');
  let tb3msMetric: FredMacroMetric | null = null;
  if (tb3msTarget && tb3msMean !== undefined) {
    tb3msMetric = buildKeylessMetric(
      tb3msTarget,
      [{ date: monthDate, num: tb3msMean }],
      'US Treasury',
      now,
    );
    if (tb3msMetric) out.push(tb3msMetric);
  }

  const t10y3mTarget = findTarget('T10Y3M');
  if (t10y3mTarget && gs10Metric && tb3msMetric) {
    const spreadMonthly = Number((gs10Metric.value - tb3msMetric.value).toFixed(2));
    const t10y3mMetric = buildKeylessMetric(
      t10y3mTarget,
      [{ date: monthDate, num: spreadMonthly }],
      'US Treasury',
      now,
      {
        frequency: 'monthly',
        invertAlertOnNegative: true,
      },
    );
    if (t10y3mMetric) out.push(t10y3mMetric);
  }

  return out;
}

async function fetchUsTreasuryYieldCurveMetrics(now: number): Promise<FredMacroMetric[]> {
  const d = new Date(now);
  const year = d.getUTCFullYear();
  const month0 = d.getUTCMonth();
  const currentYm = `${year}${String(month0 + 1).padStart(2, '0')}`;

  const { text: currentXml } = await fetchTextWithTimeout(
    `${US_TREASURY_YIELD_XML_BASE_URL}${currentYm}`,
    {
      timeoutMs: 8_000,
      retries: 0,
      userAgent: NAMED_APP_UA,
    },
  );
  let entries = parseTreasuryYieldCurveXml(currentXml, now);

  if (entries.length < 5) {
    const prevYear = month0 === 0 ? year - 1 : year;
    const prevMonth = month0 === 0 ? 12 : month0;
    const prevYm = `${prevYear}${String(prevMonth).padStart(2, '0')}`;
    const prevXml = await fetchTextWithTimeout(
      `${US_TREASURY_YIELD_XML_BASE_URL}${prevYm}`,
      {
        timeoutMs: 8_000,
        retries: 0,
        userAgent: NAMED_APP_UA,
      },
    )
      .then((r) => r.text)
      .catch(() => '');
    if (prevXml) {
      entries = [...parseTreasuryYieldCurveXml(prevXml, now), ...entries];
    }
  }

  return normalizeUsTreasuryYieldCurve(entries, now);
}

export async function fetchKeylessUsMacroFallback(
  now = Date.now(),
  neededIds?: ReadonlySet<string>,
): Promise<FredMacroMetric[]> {
  const want = (id: string) => !neededIds || neededIds.has(id);
  const wantRefRates = want('FEDFUNDS') || want('SOFR');
  const wantRrp = want('RRPONTSYD');
  const wantTga = want('WTREGEN');
  const wantYields = TREASURY_YIELD_IDS.some((id) => want(id));

  const isoDateMinus21d = new Date(now - 21 * 86_400_000).toISOString().slice(0, 10);

  const [refRes, rrpRes, tgaRes, yieldRes] = await Promise.allSettled([
    wantRefRates
      ? fetchJsonWithTimeout<NyFedRefRatesPayload>(NYFED_REF_RATES_URL, {
          timeoutMs: 8_000,
          retries: 0,
          userAgent: NAMED_APP_UA,
        }).then((p) => normalizeNyFedReferenceRates(p, now))
      : Promise.resolve([]),
    wantRrp
      ? fetchJsonWithTimeout<NyFedReverseRepoPayload>(
          `${NYFED_RRP_BASE_URL}?startDate=${isoDateMinus21d}`,
          {
            timeoutMs: 8_000,
            retries: 0,
            userAgent: NAMED_APP_UA,
          },
        ).then((p) => {
          const m = normalizeNyFedReverseRepo(p, now);
          return m ? [m] : [];
        })
      : Promise.resolve([]),
    wantTga
      ? fetchJsonWithTimeout<UsTreasuryTgaPayload>(US_TREASURY_TGA_URL, {
          timeoutMs: 8_000,
          retries: 0,
          userAgent: NAMED_APP_UA,
        }).then((p) => {
          const m = normalizeUsTreasuryTga(p, now);
          return m ? [m] : [];
        })
      : Promise.resolve([]),
    wantYields ? fetchUsTreasuryYieldCurveMetrics(now) : Promise.resolve([]),
  ]);

  const collected: FredMacroMetric[] = [];
  for (const res of [refRes, rrpRes, tgaRes, yieldRes]) {
    if (res.status === 'fulfilled') {
      for (const m of res.value) {
        if (want(m.id)) {
          collected.push(m);
        }
      }
    }
  }
  return collected;
}

interface BisSdmxDimValue {
  id?: string;
  name?: string;
}

interface BisSdmxDimension {
  id?: string;
  values?: BisSdmxDimValue[];
}

interface BisSdmxRoot {
  structure?: {
    dimensions?: {
      series?: BisSdmxDimension[];
      observation?: BisSdmxDimension[];
    };
  };
  dataSets?: Array<{
    series?: Record<
      string,
      {
        observations?: Record<string, Array<number | string | null> | number | string | null>;
      }
    >;
  }>;
}

export interface BisSdmxPayload extends BisSdmxRoot {
  data?: BisSdmxRoot;
}

const CENTRAL_BANK_META: Record<
  CentralBankCode,
  { bank: string; countryVi: string; order: number }
> = {
  US: { bank: 'Fed', countryVi: 'Mỹ', order: 0 },
  XM: { bank: 'ECB', countryVi: 'Eurozone', order: 1 },
  CN: { bank: 'PBoC', countryVi: 'Trung Quốc', order: 2 },
  JP: { bank: 'BoJ', countryVi: 'Nhật Bản', order: 3 },
  GB: { bank: 'BoE', countryVi: 'Anh', order: 4 },
};

function isCentralBankCode(code: string | undefined): code is CentralBankCode {
  return Boolean(code && Object.prototype.hasOwnProperty.call(CENTRAL_BANK_META, code));
}

export function normalizeBisCentralBankPolicyRates(
  payload: BisSdmxPayload | null | undefined,
  now = Date.now(),
): CentralBankPolicyRate[] {
  const root: BisSdmxRoot | undefined = payload?.data?.structure ? payload.data : payload ?? undefined;
  const seriesDims = root?.structure?.dimensions?.series;
  const obsDims = root?.structure?.dimensions?.observation;
  const seriesMap = root?.dataSets?.[0]?.series;

  if (!Array.isArray(seriesDims) || !Array.isArray(obsDims) || !seriesMap) return [];

  const refDimIndex = seriesDims.findIndex((d) => d.id === 'REF_AREA');
  if (refDimIndex < 0) return [];
  const refValues = seriesDims[refDimIndex]?.values ?? [];

  const timeDim = obsDims.find((d) => d.id === 'TIME_PERIOD') ?? obsDims[0];
  const timeValues = timeDim?.values ?? [];

  const out: CentralBankPolicyRate[] = [];
  const seenCodes = new Set<CentralBankCode>();

  for (const [seriesKey, seriesEntry] of Object.entries(seriesMap)) {
    const dimIndices = seriesKey.split(':');
    const refIdx = Number(dimIndices[refDimIndex]);
    const areaCode = Number.isInteger(refIdx) ? refValues[refIdx]?.id : undefined;
    if (!isCentralBankCode(areaCode) || seenCodes.has(areaCode)) continue;

    const rawObs = seriesEntry?.observations;
    if (!rawObs || typeof rawObs !== 'object') continue;

    const validObs: Array<{ date: string; rate: number }> = [];
    for (const [obsKey, obsVal] of Object.entries(rawObs)) {
      const obsIdx = Number(obsKey);
      const period = Number.isInteger(obsIdx)
        ? timeValues[obsIdx]?.id ?? timeValues[obsIdx]?.name
        : undefined;
      if (typeof period !== 'string' || !/^\d{4}-\d{2}(?:-\d{2})?$/.test(period)) continue;
      if (/^\d{4}-\d{2}-\d{2}$/.test(period) && !isValidPastOrTodayIsoDate(period, now)) continue;

      const rawNum = Array.isArray(obsVal) ? obsVal[0] : obsVal;
      if (rawNum === null || rawNum === undefined || rawNum === '') continue;
      const rate = Number(rawNum);
      if (!Number.isFinite(rate)) continue;

      validObs.push({ date: period, rate });
    }

    if (validObs.length === 0) continue;
    validObs.sort((a, b) => a.date.localeCompare(b.date));

    const latest = validObs[validObs.length - 1]!;
    const prev = validObs.length >= 2 ? validObs[validObs.length - 2] : undefined;
    const ratePct = Number(latest.rate.toFixed(2));
    const prevRatePct = prev !== undefined ? Number(prev.rate.toFixed(2)) : undefined;
    const changeBps =
      prev !== undefined ? Math.round((latest.rate - prev.rate) * 100) : undefined;

    const meta = CENTRAL_BANK_META[areaCode];
    seenCodes.add(areaCode);
    out.push({
      code: areaCode,
      bank: meta.bank,
      countryVi: meta.countryVi,
      ratePct,
      ...(prevRatePct !== undefined ? { prevRatePct } : {}),
      ...(changeBps !== undefined ? { changeBps } : {}),
      date: latest.date,
      source: 'BIS',
      updatedAt: now,
      retained: false,
    });
  }

  return out.sort((a, b) => CENTRAL_BANK_META[a.code].order - CENTRAL_BANK_META[b.code].order);
}

export async function fetchBisCentralBankPolicyRates(
  now = Date.now(),
): Promise<CentralBankPolicyRate[]> {
  return fetchJsonWithTimeout<BisSdmxPayload>(BIS_CBPOL_SDMX_URL, {
    timeoutMs: 8_000,
    retries: 0,
    userAgent: NAMED_APP_UA,
    headers: {
      Accept: 'application/vnd.sdmx.data+json, application/json, */*',
    },
  })
    .then((payload) => normalizeBisCentralBankPolicyRates(payload, now))
    .catch(() => []);
}
