import type {
  ChokepointMarketImpact,
  GeoPointFeature,
  MarketCatalystEvent,
  MarketQuote,
  PortWatchChokepointStat,
  PortWatchSnapshot,
  PredictionItem,
} from './types';

// Official Federal Reserve FOMC rate decision dates (2026–2027, per federalreserve.gov)
const FOMC_DECISION_DATES = [
  '2026-01-28',
  '2026-03-18',
  '2026-04-29',
  '2026-06-17',
  '2026-07-29',
  '2026-09-16',
  '2026-10-28',
  '2026-12-09',
  '2027-01-27',
  '2027-03-17',
  '2027-04-28',
  '2027-06-09',
  '2027-07-28',
  '2027-09-15',
  '2027-11-17',
] as const;

function toUtcDateStartMs(year: number, month0: number, day: number): number {
  return Date.UTC(year, month0, day, 0, 0, 0, 0);
}

function formatIsoDate(ms: number): string {
  return new Date(ms).toISOString().slice(0, 10);
}

function formatDayMonth(ms: number): string {
  const d = new Date(ms);
  const dd = String(d.getUTCDate()).padStart(2, '0');
  const mm = String(d.getUTCMonth() + 1).padStart(2, '0');
  return `${dd}/${mm}`;
}

/**
 * Computes the Nth weekday of a given UTC year & month0 (0 = Sunday .. 4 = Thursday, 5 = Friday)
 */
export function getNthWeekdayOfMonthUtc(
  year: number,
  month0: number,
  weekday: number,
  nth: number,
): number {
  const firstMs = toUtcDateStartMs(year, month0, 1);
  const firstDow = new Date(firstMs).getUTCDay();
  const offset = (weekday - firstDow + 7) % 7;
  const day = 1 + offset + (nth - 1) * 7;
  return toUtcDateStartMs(year, month0, day);
}

function nextMonthlyDayUtc(todayStartMs: number, dayOfMonth: number): number {
  const d = new Date(todayStartMs);
  const y = d.getUTCFullYear();
  const m = d.getUTCMonth();
  const candidate = toUtcDateStartMs(y, m, dayOfMonth);
  if (candidate >= todayStartMs) return candidate;
  const nextMonth = m + 1;
  return toUtcDateStartMs(y + Math.floor(nextMonth / 12), nextMonth % 12, dayOfMonth);
}

function nextVn30DerivativesExpiryUtc(todayStartMs: number): number {
  const d = new Date(todayStartMs);
  let y = d.getUTCFullYear();
  let m = d.getUTCMonth();
  // Statutory rule on HNX/HOSE: 3rd Thursday (weekday = 4) of every month
  const cur = getNthWeekdayOfMonthUtc(y, m, 4, 3);
  if (cur >= todayStartMs) return cur;
  m += 1;
  if (m >= 12) {
    m = 0;
    y += 1;
  }
  return getNthWeekdayOfMonthUtc(y, m, 4, 3);
}

function nextQuarterlyEtfRebalanceUtc(todayStartMs: number): number {
  const d = new Date(todayStartMs);
  const startYear = d.getUTCFullYear();
  const quarterMonths = [2, 5, 8, 11]; // March, June, September, December (3rd Friday = weekday 5)
  for (let y = startYear; y <= startYear + 1; y++) {
    for (const m of quarterMonths) {
      const candidate = getNthWeekdayOfMonthUtc(y, m, 5, 3);
      if (candidate >= todayStartMs) return candidate;
    }
  }
  return getNthWeekdayOfMonthUtc(startYear + 1, 2, 5, 3);
}

function nextFomcMeetingUtc(todayStartMs: number): number | undefined {
  for (const iso of FOMC_DECISION_DATES) {
    const [y, m, day] = iso.split('-').map(Number);
    const ms = toUtcDateStartMs(y, m - 1, day);
    if (ms >= todayStartMs) return ms;
  }
  return undefined;
}

function parseConfirmedUtcMs(iso: string | undefined, todayStartMs: number): number | undefined {
  if (!iso || !/^\d{4}-\d{2}-\d{2}$/.test(iso)) return undefined;
  const [y, m, day] = iso.split('-').map(Number);
  const ms = toUtcDateStartMs(y, m - 1, day);
  if (!Number.isFinite(ms) || formatIsoDate(ms) !== iso || ms < todayStartMs) return undefined;
  return ms;
}

/**
 * Builds upcoming Macro & Market Catalyst countdown schedule sorted chronologically
 */
export function buildMarketCatalystCalendar(
  nowMs = Date.now(),
  polymarketFedSummary?: string,
  confirmedReleaseDates?: Readonly<Record<string, string>>,
): MarketCatalystEvent[] {
  // Align today to Vietnam local calendar date (UTC+7)
  const vnNow = new Date(nowMs + 7 * 3_600_000);
  const todayStartMs = toUtcDateStartMs(
    vnNow.getUTCFullYear(),
    vnNow.getUTCMonth(),
    vnNow.getUTCDate(),
  );

  const daysTo = (targetMs: number) =>
    Math.max(0, Math.round((targetMs - todayStartMs) / 86_400_000));
  const urgencyOf = (days: number): MarketCatalystEvent['urgency'] =>
    days <= 3 ? 'imminent' : days <= 8 ? 'soon' : 'scheduled';

  const vn30ExpMs = nextVn30DerivativesExpiryUtc(todayStartMs);
  const vn30Days = daysTo(vn30ExpMs);

  const fomcMs = nextFomcMeetingUtc(todayStartMs);
  const fomcDays = fomcMs === undefined ? undefined : daysTo(fomcMs);
  const fomcEvent: MarketCatalystEvent | undefined = fomcMs === undefined || fomcDays === undefined
    ? undefined
    : {
      id: 'fomc-rate',
      title: 'Họp Lãi suất FOMC (Fed Mỹ)',
      region: 'US',
      category: 'fomc',
      dateIso: formatIsoDate(fomcMs),
      dateLabel: formatDayMonth(fomcMs),
      daysUntil: fomcDays,
      impactNote: polymarketFedSummary
        ? `Polymarket: ${polymarketFedSummary.split('(')[0].trim()}`
        : 'Quyết định lãi suất USD, tác động trực tiếp DXY, Vàng & tỷ giá USD/VND',
      urgency: urgencyOf(fomcDays),
      estimated: false,
    };

  // Approximate dates, not official release calendars (unless confirmed by FRED /fred/releases/dates).
  const gsoMs = nextMonthlyDayUtc(todayStartMs, 6);
  const gsoDays = daysTo(gsoMs);

  const confirmedCpiMs = parseConfirmedUtcMs(confirmedReleaseDates?.['us-cpi'], todayStartMs);
  const usCpiMs = confirmedCpiMs ?? nextMonthlyDayUtc(todayStartMs, 12);
  const usCpiDays = daysTo(usCpiMs);

  const confirmedPceMs = parseConfirmedUtcMs(confirmedReleaseDates?.['us-pce'], todayStartMs);
  const usPceMs = confirmedPceMs ?? nextMonthlyDayUtc(todayStartMs, 28);
  const usPceDays = daysTo(usPceMs);

  const confirmedNfpMs = parseConfirmedUtcMs(confirmedReleaseDates?.['us-nfp'], todayStartMs);
  const confirmedGdpMs = parseConfirmedUtcMs(confirmedReleaseDates?.['us-gdp'], todayStartMs);

  // FTSE / VNM ETF quarterly rebalance on HOSE (3rd Friday of Mar/Jun/Sep/Dec)
  const etfMs = nextQuarterlyEtfRebalanceUtc(todayStartMs);
  const etfDays = daysTo(etfMs);

  const hasConfirmed =
    confirmedCpiMs !== undefined ||
    confirmedPceMs !== undefined ||
    confirmedNfpMs !== undefined ||
    confirmedGdpMs !== undefined;

  const events: MarketCatalystEvent[] = [
    {
      id: 'vn30-deriv',
      title: 'Đáo hạn Phái sinh VN30F1M',
      region: 'VN',
      category: 'derivatives_etf',
      dateIso: formatIsoDate(vn30ExpMs),
      dateLabel: formatDayMonth(vn30ExpMs),
      daysUntil: vn30Days,
      impactNote: 'Biến động mạnh phiên ATC nhóm trụ VN30 — hạn chế mua đuổi ngắn hạn',
      urgency: urgencyOf(vn30Days),
      estimated: true,
    },
    ...(fomcEvent ? [fomcEvent] : []),
    {
      id: 'vn-gso-cpi',
      title: 'Công bố CPI & Vĩ mô Tháng VN (GSO)',
      region: 'VN',
      category: 'inflation_gdp',
      dateIso: formatIsoDate(gsoMs),
      dateLabel: formatDayMonth(gsoMs),
      daysUntil: gsoDays,
      impactNote: 'Cập nhật CPI, Sản xuất công nghiệp & Xuất siêu tháng của Tổng cục Thống kê',
      urgency: urgencyOf(gsoDays),
      estimated: true,
    },
    {
      id: 'us-cpi',
      title: 'Công bố Lạm phát CPI Mỹ (BLS)',
      region: 'US',
      category: 'inflation_gdp',
      dateIso: formatIsoDate(usCpiMs),
      dateLabel: formatDayMonth(usCpiMs),
      daysUntil: usCpiDays,
      impactNote: 'Dữ liệu lạm phát tiêu dùng Mỹ dẫn dắt lợi suất TP 10Y & chứng khoán toàn cầu',
      urgency: urgencyOf(usCpiDays),
      estimated: confirmedCpiMs === undefined,
      ...(confirmedCpiMs !== undefined ? { scheduleSource: 'Lịch FRED/BLS' } : {}),
    },
    {
      id: 'us-pce',
      title: 'Công bố Core PCE Mỹ (Thước đo Fed)',
      region: 'US',
      category: 'inflation_gdp',
      dateIso: formatIsoDate(usPceMs),
      dateLabel: formatDayMonth(usPceMs),
      daysUntil: usPceDays,
      impactNote: 'Chỉ số lạm phát lõi mục tiêu 2.0% quan trọng nhất của FOMC',
      urgency: urgencyOf(usPceDays),
      estimated: confirmedPceMs === undefined,
      ...(confirmedPceMs !== undefined ? { scheduleSource: 'Lịch FRED/BLS' } : {}),
    },
    ...(confirmedNfpMs !== undefined
      ? [
        {
          id: 'us-nfp',
          title: 'Bảng lương Phi nông nghiệp Mỹ (NFP · BLS)',
          region: 'US' as const,
          category: 'inflation_gdp' as const,
          dateIso: formatIsoDate(confirmedNfpMs),
          dateLabel: formatDayMonth(confirmedNfpMs),
          daysUntil: daysTo(confirmedNfpMs),
          impactNote: 'Số việc làm mới & tỷ lệ thất nghiệp Mỹ quyết định kỳ vọng lãi suất FOMC',
          urgency: urgencyOf(daysTo(confirmedNfpMs)),
          estimated: false,
          scheduleSource: 'Lịch FRED/BLS',
        },
      ]
      : []),
    ...(confirmedGdpMs !== undefined
      ? [
        {
          id: 'us-gdp',
          title: 'Công bố Tăng trưởng GDP Mỹ (BEA)',
          region: 'US' as const,
          category: 'inflation_gdp' as const,
          dateIso: formatIsoDate(confirmedGdpMs),
          dateLabel: formatDayMonth(confirmedGdpMs),
          daysUntil: daysTo(confirmedGdpMs),
          impactNote: 'Tốc độ tăng trưởng GDP thực quý (SAAR) định hình triển vọng hạ cánh mềm Mỹ',
          urgency: urgencyOf(daysTo(confirmedGdpMs)),
          estimated: false,
          scheduleSource: 'Lịch FRED/BLS',
        },
      ]
      : []),
    {
      id: 'vn-etf-rebal',
      title: 'Cơ cấu Danh mục Quỹ ETF Ngoại',
      region: 'VN',
      category: 'derivatives_etf',
      dateIso: formatIsoDate(etfMs),
      dateLabel: formatDayMonth(etfMs),
      daysUntil: etfDays,
      impactNote: 'FTSE Vietnam & VanEck VNM ETF tái cơ cấu danh mục quý (thanh khoản đột biến ATC)',
      urgency: urgencyOf(etfDays),
      estimated: true,
    },
  ];

  return events.sort((a, b) => a.daysUntil - b.daysUntil).slice(0, hasConfirmed ? 7 : 5);
}

export const buildUpcomingCatalysts = buildMarketCatalystCalendar;

interface ChokepointCorridorSpec {
  id: string;
  name: string;
  lat: number;
  lon: number;
  zoom: number;
  boxHalfLat: number;
  boxHalfLon: number;
  polyRegex: RegExp;
  polyInvertNormal?: boolean;
  commodityImpact: string;
  vnStockImpact: string;
}

const STRATEGIC_MARKET_CORRIDORS: readonly ChokepointCorridorSpec[] = [
  {
    id: 'hormuz',
    name: 'Eo biển Hormuz (Vịnh Ba Tư)',
    lat: 26.5,
    lon: 56.5,
    zoom: 5.6,
    boxHalfLat: 4.5,
    boxHalfLon: 5.5,
    polyRegex: /\b(hormuz|iran\b.*(strait|blockade|attack|israel|us\b))\b/i,
    commodityImpact: '20% Dầu mỏ & LNG thế giới → Giá Brent/WTI, Khí đốt & Urê tăng vọt khi nghẽn',
    vnStockImpact: 'Hưởng lợi: GAS, PVD, PVS, BSR, DPM, DCM · Chịu chi phí: Hàng không, Nhựa',
  },
  {
    id: 'east-sea',
    name: 'Biển Đông (Hoàng Sa – Trường Sa)',
    lat: 14.5,
    lon: 112.0,
    zoom: 5.3,
    boxHalfLat: 7.0,
    boxHalfLon: 6.5,
    polyRegex: /\b(south china sea|biển đông|spratly|paracel|philippines.*china)\b/i,
    commodityImpact: 'Trục xuất nhập khẩu số 1 Việt Nam & ASEAN → Cước biển nội Á & rủi ro tỷ giá',
    vnStockImpact: 'Theo dõi sát: GMD, HAH, PVT, PVS · Ưu tiên phòng thủ tiền mặt nếu leo thang',
  },
  {
    id: 'red-sea',
    name: 'Biển Đỏ · Bab el-Mandeb & Suez',
    lat: 14.5,
    lon: 42.5,
    zoom: 5.2,
    boxHalfLat: 6.5,
    boxHalfLon: 5.0,
    polyRegex: /\b(red sea|houthi|suez|bab el-mandeb|yemen)\b/i,
    commodityImpact: '12% Thương mại Á–Âu → Vòng qua Mũi Hảo Vọng đội cước container +10–14 ngày',
    vnStockImpact: 'Hưởng lợi giá cước tàu: HAH, VOS, PVT, GMD · Tăng chi phí XK Dệt may/Thủy sản',
  },
  {
    id: 'taiwan',
    name: 'Eo biển Đài Loan (Chuỗi Bán dẫn)',
    lat: 24.0,
    lon: 119.5,
    zoom: 5.8,
    boxHalfLat: 3.5,
    boxHalfLon: 3.5,
    polyRegex:
      /\b(taiwan\s+strait|(?:china|pla)\b.*\b(?:taiwan|invad|blockad|quarantin)|(?:invad|blockad|quarantin|attack|strike|war|conflict)\b.*\b(?:taiwan|tsmc)|(?:taiwan|tsmc)\b.*\b(?:invad|blockad|quarantin|attack|strike|disrupt))\b/i,
    commodityImpact: '90% Chip tiên tiến & 48% tàu container lớn → Rủi ro đứt gãy phần cứng AI toàn cầu',
    vnStockImpact: 'Dịch chuyển FDI & Gia công phần mềm: FPT, HPT, KBC, IDC · Nhạy cảm: Bán lẻ ICT',
  },
  {
    id: 'malacca',
    name: 'Eo biển Malacca (Cửa ngõ ASEAN)',
    lat: 2.5,
    lon: 101.5,
    zoom: 5.8,
    boxHalfLat: 3.5,
    boxHalfLon: 4.0,
    polyRegex: /\b(malacca|singapore strait)\b/i,
    commodityImpact: '25% Hàng hải toàn cầu & Dầu thô về Đông Á → Chi phí xăng dầu & logistics khu vực',
    vnStockImpact: 'Liên quan trực tiếp: PLX, PVT, GMD, HAH',
  },
];

function inBox(
  pt: { lat: number; lon: number },
  centerLat: number,
  centerLon: number,
  halfLat: number,
  halfLon: number,
): boolean {
  return Math.abs(pt.lat - centerLat) <= halfLat && Math.abs(pt.lon - centerLon) <= halfLon;
}

interface ResolvedCorridorPortWatch {
  dailyTransits: number;
  dailyTankers: number;
  dailyContainers: number;
  dailyCapacityDwt: number;
  portWatchAsOf: string;
  transitDeltaPct?: number;
  capeRerouteDeltaPct?: number;
}

function aggregateParallelGateways(stats: readonly PortWatchChokepointStat[]): ResolvedCorridorPortWatch | undefined {
  if (stats.length === 0) return undefined;
  const dailyTransits = stats.reduce((sum, s) => sum + s.latestTotal, 0);
  const dailyTankers = stats.reduce((sum, s) => sum + s.latestTanker, 0);
  const dailyContainers = stats.reduce((sum, s) => sum + s.latestContainer, 0);
  const dailyCapacityDwt = stats.reduce((sum, s) => sum + s.latestCapacityDwt, 0);
  const portWatchAsOf = stats.reduce(
    (maxDate, s) => (s.latestDate > maxDate ? s.latestDate : maxDate),
    stats[0]!.latestDate,
  );
  const withBaseline = stats.filter(
    (s) => s.baseline30dTotal !== undefined && s.baseline30dTotal > 0 && s.transitDeltaPct !== undefined,
  );
  let transitDeltaPct: number | undefined;
  if (withBaseline.length > 0) {
    const sumAvg7d = withBaseline.reduce((sum, s) => sum + s.avg7dTotal, 0);
    const sumBase30d = withBaseline.reduce((sum, s) => sum + (s.baseline30dTotal ?? 0), 0);
    if (sumBase30d > 0) {
      transitDeltaPct = Number((((sumAvg7d - sumBase30d) / sumBase30d) * 100).toFixed(1));
    }
  }
  return {
    dailyTransits,
    dailyTankers,
    dailyContainers,
    dailyCapacityDwt,
    portWatchAsOf,
    ...(transitDeltaPct !== undefined ? { transitDeltaPct } : {}),
  };
}

function resolveCorridorPortWatch(
  corridorId: string,
  portWatch?: PortWatchSnapshot | null,
): ResolvedCorridorPortWatch | undefined {
  if (!portWatch?.chokepoints?.length) return undefined;
  const byId = new Map(portWatch.chokepoints.map((c) => [c.portId, c]));

  if (corridorId === 'malacca') {
    const cp = byId.get('chokepoint5');
    return cp ? aggregateParallelGateways([cp]) : undefined;
  }
  if (corridorId === 'taiwan') {
    const cp = byId.get('chokepoint11');
    return cp ? aggregateParallelGateways([cp]) : undefined;
  }
  if (corridorId === 'hormuz') {
    const cp = byId.get('chokepoint6');
    return cp ? aggregateParallelGateways([cp]) : undefined;
  }
  if (corridorId === 'east-sea') {
    const gateways = (['chokepoint14', 'chokepoint27', 'chokepoint25'] as const)
      .map((id) => byId.get(id))
      .filter((x): x is PortWatchChokepointStat => Boolean(x));
    return aggregateParallelGateways(gateways);
  }
  if (corridorId === 'red-sea') {
    const bab = byId.get('chokepoint4');
    const suez = byId.get('chokepoint1');
    const primary = bab ?? suez;
    if (!primary) return undefined;
    const transitDeltaPct =
      bab?.transitDeltaPct !== undefined && suez?.transitDeltaPct !== undefined
        ? Math.min(bab.transitDeltaPct, suez.transitDeltaPct)
        : bab?.transitDeltaPct ?? suez?.transitDeltaPct;
    const cape = byId.get('chokepoint7');
    return {
      dailyTransits: primary.latestTotal,
      dailyTankers: primary.latestTanker,
      dailyContainers: primary.latestContainer,
      dailyCapacityDwt: primary.latestCapacityDwt,
      portWatchAsOf: primary.latestDate,
      ...(transitDeltaPct !== undefined ? { transitDeltaPct } : {}),
      ...(cape?.transitDeltaPct !== undefined ? { capeRerouteDeltaPct: cape.transitDeltaPct } : {}),
    };
  }
  return undefined;
}

/**
 * Cross-Domain Geopolitical Chokepoint -> Commodity & HOSE Sector Impact Engine
 */
const CORRIDOR_EVENT_RE: Record<string, RegExp> = {
  hormuz: /hormuz/i,
  'red-sea': /red\s*sea|bab\s*el|suez/i,
  malacca: /malacca/i,
  'east-sea': /east\s*sea|south\s*china\s*sea|biển\s*đông/i,
};

export function evaluateChokepointMarketImpacts(params: {
  vessels: readonly GeoPointFeature[];
  geopolitics: readonly GeoPointFeature[];
  predictions?: readonly PredictionItem[];
  quotes?: readonly MarketQuote[];
  portWatch?: PortWatchSnapshot | null;
}): ChokepointMarketImpact[] {
  const { vessels, geopolitics, predictions = [], quotes = [], portWatch } = params;
  const brent = quotes.find((q) => q.symbol === 'Brent Crude');

  const results = STRATEGIC_MARKET_CORRIDORS.map((spec): ChokepointMarketImpact => {
    let seaCount = 0;
    for (const v of vessels) {
      if (inBox(v, spec.lat, spec.lon, spec.boxHalfLat, spec.boxHalfLon)) {
        seaCount += 1;
      }
    }

    let conflictCount = 0;
    let criticalGeo = 0;
    for (const g of geopolitics) {
      if (inBox(g, spec.lat, spec.lon, spec.boxHalfLat + 1.5, spec.boxHalfLon + 1.5)) {
        conflictCount += 1;
        if (g.severity === 'critical' || g.severity === 'high') criticalGeo += 1;
      }
    }

    // Check real-money Polymarket disruption odds on this corridor
    let polyRiskBoost = 0;
    let polymarketNote: string | undefined;
    let matchingPoly: PredictionItem | undefined;
    for (const p of predictions) {
      if (spec.polyRegex.test(`${p.title} ${p.outcomeLabel ?? ''}`)) {
        if (!matchingPoly || p.volumeUsd > matchingPoly.volumeUsd) {
          matchingPoly = p;
        }
      }
    }

    if (matchingPoly) {
      // Handle inverted phrasing like "Strait of Hormuz traffic returns to normal ...? 3% YES" -> 97% disrupted!
      const isReturnToNormal = /\b(?:returns?\s+to\s+normal|reopen|ceasefire|peace\s+deal)\b/i.test(matchingPoly.title);
      const disruptionProb = isReturnToNormal
        ? 100 - matchingPoly.yesPercent
        : matchingPoly.yesPercent;

      if (disruptionProb >= 65) {
        polyRiskBoost = 38;
        polymarketNote = `Polymarket: ${disruptionProb}% rủi ro gián đoạn`;
      } else if (disruptionProb >= 30) {
        polyRiskBoost = 18;
        polymarketNote = `Polymarket: ${disruptionProb}% định giá rủi ro`;
      } else {
        polymarketNote = `Polymarket: ${disruptionProb}% rủi ro`;
      }
    }

    const oilSpikeBoost =
      spec.id === 'hormuz' && brent && brent.price >= 88 ? 10 : 0;

    const pw = resolveCorridorPortWatch(spec.id, portWatch);
    const transitDropBoost =
      pw?.transitDeltaPct !== undefined && pw.transitDeltaPct < -5
        ? Math.min(22, Math.round(Math.abs(pw.transitDeltaPct) * 0.65))
        : 0;
    const capeDiversionBoost =
      spec.id === 'red-sea' && pw?.capeRerouteDeltaPct !== undefined && pw.capeRerouteDeltaPct > 10
        ? Math.min(8, Math.round(pw.capeRerouteDeltaPct * 0.35))
        : 0;

    const rawScore =
      20 +
      transitDropBoost +
      capeDiversionBoost +
      Math.min(32, conflictCount * 4.5 + criticalGeo * 6) +
      polyRiskBoost +
      oilSpikeBoost;

    // An active PortWatch RED event named after this corridor outranks the traffic deltas: traffic that already
    // collapsed shows a flat or even positive 7-day delta.
    const eventRe = CORRIDOR_EVENT_RE[spec.id];
    const hasRedEvent = Boolean(
      eventRe &&
        portWatch?.disruptions?.some(
          (d) =>
            d.alertLevel === 'RED' &&
            eventRe.test(d.eventName) &&
            !(d.fromDate && d.fromDate > portWatch.updatedAt) &&
            (d.toDate === null || d.toDate >= portWatch.updatedAt - 7 * 86_400_000),
        ),
    );
    const disruptionScore = Math.max(hasRedEvent ? 75 : 12, Math.min(98, Math.round(rawScore)));
    const status: ChokepointMarketImpact['status'] =
      disruptionScore >= 68 ? 'critical' : disruptionScore >= 42 ? 'elevated' : 'normal';
    const statusLabel =
      status === 'critical'
        ? 'GIÁN ĐOẠN CAO'
        : status === 'elevated'
          ? 'CĂNG THẲNG'
          : 'LƯU THÔNG ỔN';

    return {
      id: spec.id,
      name: spec.name,
      lat: spec.lat,
      lon: spec.lon,
      zoom: spec.zoom,
      disruptionScore,
      status,
      statusLabel,
      seaCount,
      conflictCount,
      ...(pw
        ? {
          dailyTransits: pw.dailyTransits,
          dailyTankers: pw.dailyTankers,
          dailyContainers: pw.dailyContainers,
          dailyCapacityDwt: pw.dailyCapacityDwt,
          portWatchAsOf: pw.portWatchAsOf,
          ...(pw.transitDeltaPct !== undefined ? { transitDeltaPct: pw.transitDeltaPct } : {}),
          ...(pw.capeRerouteDeltaPct !== undefined
            ? { capeRerouteDeltaPct: pw.capeRerouteDeltaPct }
            : {}),
        }
        : {}),
      ...(polymarketNote ? { polymarketNote } : {}),
      commodityImpact: spec.commodityImpact,
      vnStockImpact: spec.vnStockImpact,
    };
  });

  return results.sort((a, b) => b.disruptionScore - a.disruptionScore);
}

export const computeChokepointImpacts = evaluateChokepointMarketImpacts;
