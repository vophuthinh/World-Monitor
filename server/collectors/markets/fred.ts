import type {
  FredMacroMetric,
} from '@shared/types';
import { NAMED_APP_UA, fetchJsonWithTimeout } from '../../lib/http';
import { KEYLESS_BACKFILL_IDS, fetchKeylessUsMacroFallback } from './us-keyless-macro';

export interface FredSeriesTarget {
  id: string;
  label: string;
  subtitle: string;
  unit: string;
  unitsParam?: 'pc1';
  frequencyParam?: 'm';
  aggregationMethodParam?: 'avg';
  pillar: 'growth' | 'inflation' | 'monetary' | 'market' | 'leading';
  benchmarkLabel?: string;
  benchmarkValue?: number;
}

export const FRED_SERIES_TARGETS: readonly FredSeriesTarget[] = [
  // Market Rates, Yield Curve & Volatility (displayed in quick FRED grid + used in Macro Health)
  {
    id: 'FEDFUNDS',
    label: 'Fed Funds Rate',
    subtitle: 'Lãi suất Điều hành Fed',
    unit: '%',
    pillar: 'monetary',
    benchmarkLabel: 'Trung tính Fed',
    benchmarkValue: 3.25,
  },
  { id: 'DGS10', label: 'US 10Y Yield', subtitle: 'Lợi suất Trái phiếu Mỹ 10 năm', unit: '%', pillar: 'market' },
  { id: 'DGS2', label: 'US 2Y Yield', subtitle: 'Lợi suất Trái phiếu Mỹ 2 năm', unit: '%', pillar: 'market' },
  {
    id: 'T10Y2Y',
    label: '10Y–2Y Spread',
    subtitle: 'Độ dốc Đường cong Lợi suất',
    unit: '%',
    pillar: 'monetary',
    benchmarkLabel: 'Ngưỡng dương',
    benchmarkValue: 0.0,
  },
  { id: 'VIXCLS', label: 'CBOE VIX', subtitle: 'Chỉ số Biến động Phố Wall', unit: 'pts', pillar: 'market' },
  { id: 'DTWEXBGS', label: 'Broad USD (Fed)', subtitle: 'Chỉ số USD rộng của Fed (không phải DXY)', unit: 'idx', pillar: 'market' },

  // 3 Core Macroeconomic Health Pillars (Growth/Production · Inflation/Costs · Labor)
  {
    id: 'A191RL1Q225SBEA',
    label: 'US Real GDP',
    subtitle: 'Tăng trưởng GDP thực (Quý SAAR)',
    unit: '%',
    pillar: 'growth',
    benchmarkLabel: 'Dự báo IMF/Fed',
    benchmarkValue: 2.1,
  },
  {
    id: 'RSAFS',
    label: 'Retail Sales YoY',
    subtitle: 'Doanh số Bán lẻ Mỹ (68% GDP · YoY)',
    unit: '%',
    unitsParam: 'pc1',
    pillar: 'growth',
    benchmarkLabel: 'Cầu tiêu dùng',
    benchmarkValue: 3.5,
  },
  {
    id: 'INDPRO',
    label: 'Industrial Prod YoY',
    subtitle: 'Sản xuất Công nghiệp (YoY)',
    unit: '%',
    unitsParam: 'pc1',
    pillar: 'growth',
    benchmarkLabel: 'TB mở rộng',
    benchmarkValue: 1.5,
  },
  {
    id: 'NEWORDER',
    label: 'Factory Orders YoY',
    subtitle: 'Đơn hàng Mới Nhà máy (Leading PMI)',
    unit: '%',
    unitsParam: 'pc1',
    pillar: 'growth',
    benchmarkLabel: 'Ngưỡng mở rộng',
    benchmarkValue: 2.0,
  },
  {
    id: 'PCEPILFE',
    label: 'Core PCE YoY',
    subtitle: 'Lạm phát Lõi Core PCE (Thước đo FOMC)',
    unit: '%',
    unitsParam: 'pc1',
    pillar: 'inflation',
    benchmarkLabel: 'Mục tiêu FOMC',
    benchmarkValue: 2.0,
  },
  {
    id: 'CPIAUCSL',
    label: 'US CPI YoY',
    subtitle: 'Lạm phát Tiêu dùng CPI (YoY)',
    unit: '%',
    unitsParam: 'pc1',
    pillar: 'inflation',
    benchmarkLabel: 'Mục tiêu Fed',
    benchmarkValue: 2.0,
  },
  {
    id: 'PPIFIS',
    label: 'US PPI YoY',
    subtitle: 'Chỉ số Giá Sản xuất PPI (YoY)',
    unit: '%',
    unitsParam: 'pc1',
    pillar: 'inflation',
    benchmarkLabel: 'Ngưỡng ổn định',
    benchmarkValue: 2.5,
  },
  {
    id: 'T5YIFR',
    label: '5Y5Y Breakeven Fwd',
    subtitle: 'Lạm phát Hòa vốn Kỳ hạn 5Y5Y (Breakeven)',
    unit: '%',
    pillar: 'inflation',
    benchmarkLabel: 'Neo hòa vốn Fed',
    benchmarkValue: 2.25,
  },
  {
    id: 'T10YIE',
    label: '10Y Breakeven',
    subtitle: 'Lạm phát Hòa vốn Trái phiếu 10Y (Breakeven)',
    unit: '%',
    pillar: 'inflation',
    benchmarkLabel: 'Neo hòa vốn Fed',
    benchmarkValue: 2.25,
  },
  {
    id: 'UNRATE',
    label: 'US Unemployment',
    subtitle: 'Tỷ lệ Thất nghiệp Mỹ',
    unit: '%',
    pillar: 'monetary',
    benchmarkLabel: 'Toàn dụng (NAIRU)',
    benchmarkValue: 4.2,
  },

  // Forward-Looking Quant v2.0 Indicators (Net Liquidity · NY Fed Probit · Stress · Credit)
  {
    id: 'WALCL',
    label: 'Fed Total Assets',
    subtitle: 'Tổng Tài sản Fed (WALCL · Triệu USD)',
    unit: 'M$',
    pillar: 'leading',
  },
  {
    id: 'WTREGEN',
    label: 'Treasury TGA',
    subtitle: 'Tài khoản Kho bạc Mỹ TGA (Triệu USD)',
    unit: 'M$',
    pillar: 'leading',
  },
  {
    id: 'RRPONTSYD',
    label: 'Overnight RRP',
    subtitle: 'Reverse Repo Qua đêm Fed (Tỷ USD)',
    unit: 'B$',
    pillar: 'leading',
  },
  {
    id: 'M2SL',
    label: 'US M2 Money YoY',
    subtitle: 'Tăng trưởng Cung tiền M2 (YoY)',
    unit: '%',
    unitsParam: 'pc1',
    pillar: 'leading',
    benchmarkLabel: 'Ngưỡng bơm tiền',
    benchmarkValue: 4.0,
  },
  {
    id: 'NFCI',
    label: 'Chicago Fed NFCI',
    subtitle: 'Chỉ số Điều kiện Tài chính (<0 Nới lỏng)',
    unit: 'idx',
    pillar: 'leading',
    benchmarkLabel: 'Ngưỡng thắt chặt',
    benchmarkValue: 0.0,
  },
  {
    id: 'STLFSI4',
    label: 'St. Louis Stress',
    subtitle: 'Chỉ số Căng thẳng Tài chính (18 biến)',
    unit: 'idx',
    pillar: 'leading',
    benchmarkLabel: 'Mức trung bình',
    benchmarkValue: 0.0,
  },
  {
    id: 'BAMLH0A0HYM2',
    label: 'HY Credit Spread',
    subtitle: 'Chênh lệch Tín dụng Rủi ro cao',
    unit: '%',
    pillar: 'leading',
    benchmarkLabel: 'Ngưỡng cảnh báo',
    benchmarkValue: 4.5,
  },
  {
    id: 'DFII10',
    label: '10Y Real Yield',
    subtitle: 'Lãi suất Thực Mỹ 10 năm (TIPS)',
    unit: '%',
    pillar: 'leading',
    benchmarkLabel: 'Trung tính thực',
    benchmarkValue: 1.8,
  },
  {
    id: 'T10Y3M',
    label: '10Y–3M Spread',
    subtitle: 'Độ dốc 10Y–3M Bình quân Tháng',
    unit: '%',
    pillar: 'leading',
    benchmarkLabel: 'Ngưỡng dương',
    benchmarkValue: 0.0,
    frequencyParam: 'm',
    aggregationMethodParam: 'avg',
  },
  {
    id: 'GS10',
    label: 'US 10Y Monthly Avg',
    subtitle: 'Lợi suất TP Mỹ 10Y Bình quân Tháng (NY Fed)',
    unit: '%',
    pillar: 'leading',
  },
  {
    id: 'TB3MS',
    label: 'US 3M T-Bill Monthly',
    subtitle: 'Tín phiếu Kho bạc Mỹ 3T Bình quân Tháng (NY Fed)',
    unit: '%',
    pillar: 'leading',
  },
  {
    id: 'SAHMREALTIME',
    label: 'Sahm Recession Rule',
    subtitle: 'Quy tắc Báo động Suy thoái Sahm',
    unit: 'pts',
    pillar: 'leading',
    benchmarkLabel: 'Báo động suy thoái',
    benchmarkValue: 0.5,
  },
  {
    id: 'ICSA',
    label: 'Jobless Claims',
    subtitle: 'Đơn Trợ cấp Thất nghiệp Tuần',
    unit: 'đơn',
    pillar: 'leading',
    benchmarkLabel: 'Ngưỡng an toàn',
    benchmarkValue: 250000,
  },
  {
    id: 'PERMIT',
    label: 'Building Permits YoY',
    subtitle: 'Giấy phép Xây dựng Nhà mới (Leading BĐS)',
    unit: '%',
    unitsParam: 'pc1',
    pillar: 'leading',
    benchmarkLabel: 'Mở rộng BĐS',
    benchmarkValue: 0.0,
  },
  {
    id: 'DRTSCILM',
    label: 'Bank Loan Tightening',
    subtitle: 'Ngân hàng Siết Chuẩn Tín dụng DN (SLOOS)',
    unit: '%',
    pillar: 'leading',
    benchmarkLabel: 'Ngưỡng siết vốn',
    benchmarkValue: 15.0,
  },
];

export interface FredObservationsPayload {
  observations?: Array<{
    date?: string;
    value?: string;
  }>;
}

export function normalizeFredObservationSeries(
  target: FredSeriesTarget,
  payload: FredObservationsPayload,
  now = Date.now(),
): FredMacroMetric | null {
  const valid = (payload?.observations ?? [])
    .map((o) => ({
      date: String(o.date ?? ''),
      num: Number(o.value),
    }))
    .filter(
      (o) =>
        /^\d{4}-\d{2}-\d{2}$/.test(o.date) &&
        Number.isFinite(Date.parse(`${o.date}T00:00:00Z`)) &&
        Number.isFinite(o.num),
    );

  if (valid.length === 0) return null;

  // FRED sort_order=desc returns newest first
  const latest = valid[0];
  const prev = valid.length >= 2 ? valid[1] : latest;
  const change = Number((latest.num - prev.num).toFixed(2));
  const fourWeeksAgo = new Date(`${latest.date}T00:00:00Z`);
  fourWeeksAgo.setUTCDate(fourWeeksAgo.getUTCDate() - 28);
  const fourWeeksAgoDate = fourWeeksAgo.toISOString().slice(0, 10);
  const deltaBaseline = valid.find((observation) => observation.date <= fourWeeksAgoDate);
  const baselineDate = deltaBaseline ? new Date(`${deltaBaseline.date}T00:00:00Z`) : undefined;
  const baselineGapDays = baselineDate
    ? (fourWeeksAgo.getTime() - baselineDate.getTime()) / 86_400_000
    : undefined;
  const delta4w =
    deltaBaseline && baselineGapDays !== undefined && baselineGapDays <= 7
      ? Number((latest.num - deltaBaseline.num).toFixed(2))
      : undefined;
  const chronological = valid
    .slice(0, 10)
    .reverse()
    .map((x) => Number(x.num.toFixed(2)));

  const slice3 = valid.slice(0, Math.min(3, valid.length));
  const slice12 = valid.slice(0, Math.min(12, valid.length));
  const mean12Raw = slice12.reduce((s, x) => s + x.num, 0) / slice12.length;
  const avg3Observations = Number((slice3.reduce((s, x) => s + x.num, 0) / slice3.length).toFixed(2));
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

  let alertBadge: string | undefined;
  if ((target.id === 'T10Y2Y' || target.id === 'T10Y3M') && latest.num < 0) {
    alertBadge = 'ĐƯỜNG CONG LỢI SUẤT ĐẢO NGƯỢC (CẢNH BÁO SUY THOÁI)';
  } else if (target.id === 'VIXCLS' && latest.num >= 25) {
    alertBadge = 'BIẾN ĐỘNG CAO';
  } else if (target.id === 'PCEPILFE' && latest.num >= 2.8) {
    alertBadge = 'VƯỢT MỤC TIÊU FOMC 2%';
  } else if (target.id === 'CPIAUCSL' && latest.num >= 3.5) {
    alertBadge = 'VƯỢT MỤC TIÊU FED 2%';
  } else if (target.id === 'PPIFIS' && latest.num >= 4.5) {
    alertBadge = 'CHI PHÍ ĐẦU VÀO TĂNG';
  } else if (target.id === 'STLFSI4' && latest.num >= 0.5) {
    alertBadge = 'CĂNG THẲNG TÀI CHÍNH CAO';
  }

  return {
    id: target.id,
    label: target.label,
    subtitle: target.subtitle,
    value: Number(latest.num.toFixed(2)),
    change,
    ...(delta4w !== undefined ? { delta4w } : {}),
    ...(zScore !== undefined ? { zScore } : {}),
    unit: target.unit,
    date: latest.date,
    ...(target.frequencyParam === 'm' ? { frequency: 'monthly' as const } : {}),
    pillar: target.pillar,
    ...(target.benchmarkLabel ? { benchmarkLabel: target.benchmarkLabel } : {}),
    ...(target.benchmarkValue !== undefined ? { benchmarkValue: target.benchmarkValue } : {}),
    avg3Observations,
    avg12Observations,
    trendSlope,
    alertBadge,
    source: 'FRED',
    fetchedAt: now,
    retained: false,
    sparkline: chronological,
  };
}

export interface FredReleaseDatesPayload {
  release_dates?: Array<{
    release_id?: number | string;
    release_name?: string;
    date?: string;
  }>;
}

const FRED_RELEASE_ID_TO_CATALYST: Readonly<Record<number, string>> = {
  10: 'us-cpi', // Consumer Price Index (BLS)
  54: 'us-pce', // Personal Income and Outlays (BEA)
  50: 'us-nfp', // Employment Situation (BLS Non-Farm Payrolls)
  53: 'us-gdp', // Gross Domestic Product (BEA)
};

export function normalizeFredReleaseDates(
  payload: FredReleaseDatesPayload | null | undefined,
  todayIso: string,
): Record<string, string> {
  const rows = payload?.release_dates;
  if (!Array.isArray(rows) || rows.length === 0) return {};

  const out: Record<string, string> = {};
  for (const row of rows) {
    const releaseId = Number(row?.release_id);
    const catalystId = Number.isInteger(releaseId)
      ? FRED_RELEASE_ID_TO_CATALYST[releaseId]
      : undefined;
    if (!catalystId) continue;

    const date = typeof row?.date === 'string' ? row.date.trim() : '';
    if (!/^\d{4}-\d{2}-\d{2}$/.test(date)) continue;
    const ms = Date.parse(`${date}T00:00:00Z`);
    if (!Number.isFinite(ms) || new Date(ms).toISOString().slice(0, 10) !== date) continue;
    if (date < todayIso) continue;

    if (!out[catalystId] || date < out[catalystId]) {
      out[catalystId] = date;
    }
  }
  return out;
}

export async function fetchFredReleaseDates(
  now = Date.now(),
): Promise<Record<string, string>> {
  const apiKey = process.env.FRED_API_KEY?.trim();
  if (!apiKey) return {};

  const todayIso = new Date(now).toISOString().slice(0, 10);
  const vnTodayIso = new Date(now + 7 * 3_600_000).toISOString().slice(0, 10);
  const minIso = todayIso < vnTodayIso ? todayIso : vnTodayIso;
  const url = `https://api.stlouisfed.org/fred/releases/dates?api_key=${encodeURIComponent(apiKey)}&file_type=json&include_release_dates_with_no_data=true&realtime_start=${todayIso}`;

  return fetchJsonWithTimeout<FredReleaseDatesPayload>(url, {
    timeoutMs: 8_000,
    retries: 0,
    userAgent: NAMED_APP_UA,
  })
    .then((payload) => normalizeFredReleaseDates(payload, minIso))
    .catch(() => ({}));
}

export async function fetchFredMacroMetrics(now = Date.now()): Promise<FredMacroMetric[]> {
  const apiKey = process.env.FRED_API_KEY?.trim();
  if (!apiKey) {
    return fetchKeylessUsMacroFallback(now);
  }

  const out: FredMacroMetric[] = [];
  // Fetch in smooth batches of 9 to avoid upstream burst throttling
  for (let i = 0; i < FRED_SERIES_TARGETS.length; i += 9) {
    const batch = FRED_SERIES_TARGETS.slice(i, i + 9);
    const results = await Promise.allSettled(
      batch.map(async (target) => {
        const unitsPart = target.unitsParam ? `&units=${target.unitsParam}` : '';
        const frequencyPart = target.frequencyParam
          ? `&frequency=${target.frequencyParam}&aggregation_method=${target.aggregationMethodParam ?? 'avg'}`
          : '';
        const url = `https://api.stlouisfed.org/fred/series/observations?series_id=${encodeURIComponent(target.id)}&api_key=${encodeURIComponent(apiKey)}${unitsPart}${frequencyPart}&file_type=json&sort_order=desc&limit=32`;
        const payload = await fetchJsonWithTimeout<FredObservationsPayload>(url, {
          timeoutMs: 8_000,
          retries: 1,
          userAgent: NAMED_APP_UA,
        });
        return normalizeFredObservationSeries(target, payload, now);
      }),
    );

    for (const r of results) {
      if (r.status === 'fulfilled' && r.value) {
        out.push(r.value);
      }
    }
  }

  const haveIds = new Set(out.map((m) => m.id));
  const missingKeylessIds = new Set(KEYLESS_BACKFILL_IDS.filter((id) => !haveIds.has(id)));
  if (missingKeylessIds.size > 0) {
    const backfilled = await fetchKeylessUsMacroFallback(now, missingKeylessIds);
    for (const item of backfilled) {
      if (!haveIds.has(item.id)) {
        haveIds.add(item.id);
        out.push(item);
      }
    }
  }

  return out;
}

