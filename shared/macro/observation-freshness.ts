import type { FredMacroMetric, MacroCountryIndicator, MarketSnapshot, VietnamMacroPulseFieldKey } from '../types';

const DAY = 86_400_000;
/** GSO/NSO publish month M around the 6th of M+1; one day of slack for a late release. */
export const VN_RELEASE_DAY = 7;
const FRED_DAILY = new Set(['SOFR', 'DGS10', 'DGS2', 'T10Y2Y', 'VIXCLS', 'DTWEXBGS', 'T5YIFR', 'T10YIE', 'RRPONTSYD', 'BAMLH0A0HYM2', 'DFII10']);
const FRED_WEEKLY = new Set(['WALCL', 'WTREGEN', 'NFCI', 'STLFSI4', 'ICSA']);
const FRED_QUARTERLY = new Set(['A191RL1Q225SBEA', 'DRTSCILM']);
const FRED_MONTHLY = new Set(['FEDFUNDS', 'RSAFS', 'INDPRO', 'NEWORDER', 'PCEPILFE', 'CPIAUCSL', 'PPIFIS', 'UNRATE', 'M2SL', 'T10Y3M', 'GS10', 'TB3MS', 'SAHMREALTIME', 'PERMIT']);

const VN_FIELDS: Partial<Record<VietnamMacroPulseFieldKey, { label: string; days: number }>> = {
  quarterlyGdpPct: { label: 'GDP quý', days: 240 },
  manufacturingPmi: { label: 'PMI sản xuất', days: 120 },
  iipYoyPct: { label: 'Sản xuất công nghiệp (IIP)', days: 120 },
  monthlyCpiPct: { label: 'CPI tháng', days: 120 },
  ytdAvgCpiPct: { label: 'CPI bình quân lũy kế', days: 120 },
  ytdCoreCpiPct: { label: 'CPI lõi lũy kế', days: 120 },
  tradeBalanceBillionUsd: { label: 'Cán cân thương mại tháng', days: 120 },
  ytdTradeBalanceBillionUsd: { label: 'Cán cân thương mại lũy kế', days: 120 },
  disbursedFdiBillionUsd: { label: 'FDI thực hiện', days: 120 },
  registeredFdiBillionUsd: { label: 'FDI đăng ký', days: 120 },
  internationalVisitorsThousand: { label: 'Khách quốc tế', days: 120 },
  systemDepositGrowthPct: { label: 'Tăng trưởng tiền gửi hệ thống', days: 100 },
  interbankRatePct: { label: 'Lãi suất liên ngân hàng qua đêm', days: 30 },
  interbankTermRatePct: { label: 'Lãi suất liên ngân hàng kỳ hạn dài', days: 45 },
  depositRate12mPct: { label: 'Lãi suất huy động 12-13 tháng', days: 30 },
  sp500PeRatio: { label: 'P/E S&P 500', days: 14 },
  vn10yYieldPct: { label: 'Lợi suất TPCP 10 năm', days: 30 },
  vcbSellUsdVnd: { label: 'Tỷ giá bán Vietcombank', days: 2 },
};

/** World Bank publishes year Y around mid Y+1, so until then Y-2 is still the latest annual figure. */
export function isCurrentAnnualPeriod(period: number | null | undefined, now: number): boolean {
  const year = new Date(now + 7 * 3_600_000).getUTCFullYear();
  return Number.isInteger(period) && period !== null && period !== undefined &&
    period >= year - 2 && period <= year;
}

/**
 * Cumulative "nT/yyyy" figures of the current year, or last year's full-year "12T" figure until the
 * current year's first cumulative release (2T, early March) replaces it.
 */
export function isUsableVnYtdPeriod(
  period: string | undefined,
  now: number,
  options?: { allowEarlyJan11T?: boolean },
): boolean {
  const match = period?.match(/^(\d{1,2})T\/(20\d{2})$/);
  if (!match) return false;
  const month = Number(match[1]);
  const year = Number(match[2]);
  if (month < 1 || month > 12) return false;
  const vnNow = new Date(now + 7 * 3_600_000);
  const nowYear = vnNow.getUTCFullYear();
  if (year === nowYear) return true;
  if (year === nowYear - 1 && month === 12 && vnNow.getUTCMonth() <= 2) return true;
  return Boolean(
    options?.allowEarlyJan11T &&
      year === nowYear - 1 &&
      month === 11 &&
      vnNow.getUTCMonth() === 0 &&
      vnNow.getUTCDate() <= VN_RELEASE_DAY,
  );
}

export function usableWorldBankIndicators(rows: readonly MacroCountryIndicator[], now: number): MacroCountryIndicator[] {
  return rows.map((row) => ({
    ...row,
    ...(!isCurrentAnnualPeriod(row.gdpGrowthYear, now) && { gdpGrowthPct: null, gdpPrevPct: null, gdpGrowthYear: null }),
    ...(!isCurrentAnnualPeriod(row.gdpCurrentYear, now) && { gdpCurrentUsd: null, gdpCurrentYear: null }),
    ...(!isCurrentAnnualPeriod(row.cpiYear, now) && { cpiInflationPct: null, cpiPrevPct: null, cpiYear: null }),
    ...(!isCurrentAnnualPeriod(row.manufacturingYear, now) && { manufacturingGrowthPct: null, manufacturingYear: null }),
    ...(!isCurrentAnnualPeriod(row.exportsYear, now) && { exportsPctGdp: null, exportsYear: null }),
    ...(!isCurrentAnnualPeriod(row.fdiYear, now) && { fdiPctGdp: null, fdiYear: null }),
    ...(!isCurrentAnnualPeriod(row.unemploymentYear, now) && { unemploymentPct: null, unemploymentYear: null }),
    ...(!isCurrentAnnualPeriod(row.currentAccountYear, now) && { currentAccountPctGdp: null, currentAccountYear: null }),
    ...(!isCurrentAnnualPeriod(row.creditYear, now) && { creditPctGdp: null, creditYear: null }),
    ...(!isCurrentAnnualPeriod(row.realInterestYear, now) && { realInterestRatePct: null, realInterestYear: null }),
  }));
}

function vietnamPeriod(period: string | undefined): { start: number; end: number } | undefined {
  const date = period?.match(/^(\d{1,2})\/(\d{1,2})\/(20\d{2})$/);
  if (date) {
    const day = Number(date[1]);
    const month = Number(date[2]);
    const year = Number(date[3]);
    const ms = Date.UTC(year, month - 1, day);
    const result = new Date(ms);
    return result.getUTCFullYear() === year && result.getUTCMonth() === month - 1 && result.getUTCDate() === day
      ? { start: ms, end: ms } : undefined;
  }
  const month = period?.match(/^(?:T(\d{1,2})|(\d{1,2})T)\/(20\d{2})$/);
  if (month) {
    const m = Number(month[1] ?? month[2]);
    return m >= 1 && m <= 12
      ? { start: Date.UTC(Number(month[3]), m - 1, 1), end: Date.UTC(Number(month[3]), m, 0) }
      : undefined;
  }
  const quarter = period?.match(/^Q([1-4])\/(20\d{2})$/);
  return quarter
    ? { start: Date.UTC(Number(quarter[2]), (Number(quarter[1]) - 1) * 3, 1), end: Date.UTC(Number(quarter[2]), Number(quarter[1]) * 3, 0) }
    : undefined;
}

export function isFreshVietnamObservation(key: VietnamMacroPulseFieldKey, period: string | undefined, now: number): boolean {
  const info = VN_FIELDS[key];
  if (!info) return false;
  if (key === 'vcbSellUsdVnd' && !/^\d{1,2}\/\d{1,2}\/20\d{2}$/.test(period ?? '')) return false;
  const bounds = vietnamPeriod(period);
  const vnNow = new Date(now + 7 * 3_600_000);
  if (!bounds || bounds.start > Date.UTC(vnNow.getUTCFullYear(), vnNow.getUTCMonth(), vnNow.getUTCDate())) return false;
  const date = new Date(bounds.start);
  if (key === 'quarterlyGdpPct') {
    if (!period?.startsWith('Q') && !/^T(?:3|6|9|12)\/20\d{2}$/.test(period ?? '')) return false;
    const age = (vnNow.getUTCFullYear() - date.getUTCFullYear()) * 4 +
      Math.floor(vnNow.getUTCMonth() / 3) - Math.floor(date.getUTCMonth() / 3);
    return age >= 0 && age <= 1;
  }
  if (info.days === 120) {
    if (!/^(?:(?:T\d{1,2}|\d{1,2}T)|\d{1,2}\/\d{1,2})\/20\d{2}$/.test(period ?? '')) return false;
    const age = (vnNow.getUTCFullYear() - date.getUTCFullYear()) * 12 +
      vnNow.getUTCMonth() - date.getUTCMonth();
    // Month M is released around the 6th of M+1, so M is still the latest until early M+2. A full-year
    // "12T" figure stays the latest cumulative one until "2T" of the next year (early March).
    const lastAge = /^12T\//.test(period ?? '') ? 3 : 2;
    return age >= 0 && (age < lastAge || (age === lastAge && vnNow.getUTCDate() < VN_RELEASE_DAY));
  }
  if (key === 'systemDepositGrowthPct' && !/^(?:(?:T\d{1,2}|\d{1,2}T)|\d{1,2}\/\d{1,2})\/20\d{2}$/.test(period ?? '')) {
    return false;
  }
  return now - bounds.end <= info.days * DAY;
}

export function isFreshFredObservation(metric: FredMacroMetric, now: number): boolean {
  const date = /^\d{4}-\d{2}-\d{2}$/.test(metric.date) ? Date.parse(`${metric.date}T00:00:00Z`) : NaN;
  if (!Number.isFinite(date) || new Date(date).toISOString().slice(0, 10) !== metric.date || date > now) return false;
  const current = new Date(now);
  const observed = new Date(date);
  if (metric.frequency === 'monthly' || FRED_MONTHLY.has(metric.id)) {
    const age = (current.getUTCFullYear() - observed.getUTCFullYear()) * 12 +
      current.getUTCMonth() - observed.getUTCMonth();
    // Month M is released mid-to-late M+1 (PCE, factory orders near M+2), so M is still the latest in early M+2.
    return age >= 0 && age <= 2;
  }
  if (FRED_QUARTERLY.has(metric.id)) {
    const age = (current.getUTCFullYear() - observed.getUTCFullYear()) * 4 +
      Math.floor(current.getUTCMonth() / 3) - Math.floor(observed.getUTCMonth() / 3);
    return age >= 0 && age <= 1;
  }
  const days = FRED_DAILY.has(metric.id) ? 14 : FRED_WEEKLY.has(metric.id) ? 30 : undefined;
  return days !== undefined && now - date <= days * DAY;
}

export function isUsableFredObservation(metric: FredMacroMetric, now: number): boolean {
  return isFreshFredObservation(metric, now) && (metric.retained !== true ||
    (metric.fetchedAt !== undefined && Number.isFinite(metric.fetchedAt) && metric.fetchedAt > 0 &&
      metric.fetchedAt <= now && now - metric.fetchedAt <= 7 * DAY));
}

export function collectObservationWarnings(markets: MarketSnapshot, now = Date.now()): { vn: string[]; us: string[] } {
  const vn: string[] = [];
  const us: string[] = [];
  const pulse = markets.vnMacroPulse;
  if (pulse) {
    for (const [rawKey, info] of Object.entries(VN_FIELDS)) {
      const key = rawKey as VietnamMacroPulseFieldKey;
      if (!info || pulse[key] === undefined) continue;
      const period = pulse.fieldMeta?.[key]?.period;
      if (!isFreshVietnamObservation(key, period, now)) {
        vn.push(`${info.label}: ${period ?? 'không rõ kỳ'}`);
      }
    }
  }
  for (const metric of markets.fred ?? []) {
    if (!isFreshFredObservation(metric, now)) {
      us.push(`${metric.subtitle || metric.label}: ${metric.date || 'không rõ kỳ'}`);
    }
  }
  return { vn, us };
}
