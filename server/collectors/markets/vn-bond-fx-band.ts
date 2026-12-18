import type {
  SbvBandPosture,
  VietnamSbvFxBandSnapshot,
  VietnamYieldCurveSnapshot,
  VietnamYieldCurveTenor,
  VietnamYieldTenorCode,
} from '@shared/types';
import { DEFAULT_BROWSER_UA, fetchTextWithTimeout } from '../../lib/http';
import { decodeHtmlEntities } from '../news/dedup';

const DAY_MS = 86_400_000;
const HNX_YIELD_CURVE_URL =
  'https://hnx.vn/ModuleReportBonds/Bond_YieldCurve/SearchAndNextPageYieldCurveData';
const CACHE_TTL_MS = 15 * 60_000;

let cachedHnxHtml: { at: number; html: string } | null = null;
let cachedSbvCentral: { at: number; centralRateVnd: number; asOf: string; source: string } | null = null;

export function clearVnBondFxBandCacheForTest(): void {
  cachedHnxHtml = null;
  cachedSbvCentral = null;
}

const TENOR_LABEL_MAP: ReadonlyArray<{
  pattern: RegExp;
  tenor: VietnamYieldTenorCode;
  years: number;
}> = [
  { pattern: /^1\s*năm$/i, tenor: '1Y', years: 1 },
  { pattern: /^2\s*năm$/i, tenor: '2Y', years: 2 },
  { pattern: /^3\s*năm$/i, tenor: '3Y', years: 3 },
  { pattern: /^5\s*năm$/i, tenor: '5Y', years: 5 },
  { pattern: /^7\s*năm$/i, tenor: '7Y', years: 7 },
  { pattern: /^10\s*năm$/i, tenor: '10Y', years: 10 },
  { pattern: /^15\s*năm$/i, tenor: '15Y', years: 15 },
  { pattern: /^20\s*năm$/i, tenor: '20Y', years: 20 },
];

function parseVnDecimal(raw: string | undefined): number | undefined {
  if (!raw) return undefined;
  const cleaned = raw.trim().replace(/\s+/g, '').replace(',', '.');
  if (!cleaned) return undefined;
  const val = Number(cleaned);
  return Number.isFinite(val) && val > 0.1 && val < 25 ? Number(val.toFixed(2)) : undefined;
}

export function parseHnxYieldCurveHtml(
  html: string,
  now = Date.now(),
  us10yYieldPct?: number,
): VietnamYieldCurveSnapshot | null {
  if (!html || !html.includes('<tr')) return null;

  const tenors: VietnamYieldCurveTenor[] = [];
  const seen = new Set<VietnamYieldTenorCode>();

  for (const tr of html.matchAll(/<tr\b[^>]*>([\s\S]*?)<\/tr>/gi)) {
    const cells = [...tr[1].matchAll(/<t[dh]\b[^>]*>([\s\S]*?)<\/t[dh]>/gi)].map((m) =>
      decodeHtmlEntities(m[1].replace(/<[^>]+>/g, ' '))
        .replace(/\s+/g, ' ')
        .trim(),
    );
    if (cells.length < 4) continue;
    const tenorSpec = TENOR_LABEL_MAP.find((t) => t.pattern.test(cells[0]!));
    if (!tenorSpec || seen.has(tenorSpec.tenor)) continue;

    // Columns: [0]=Kỳ hạn còn lại, [1]=Spot rate liên tục (%), [2]=Par yield (%), [3]=Spot rate theo năm (%)
    const parYieldPct = parseVnDecimal(cells[2]);
    const spotYieldPct = parseVnDecimal(cells[3]) ?? parseVnDecimal(cells[1]);
    const effectiveSpot = spotYieldPct ?? parYieldPct;
    if (effectiveSpot === undefined) continue;

    seen.add(tenorSpec.tenor);
    tenors.push({
      tenor: tenorSpec.tenor,
      years: tenorSpec.years,
      ...(parYieldPct !== undefined ? { parYieldPct } : {}),
      spotYieldPct: effectiveSpot,
    });
  }

  if (tenors.length < 3) return null;
  tenors.sort((a, b) => a.years - b.years);

  const pickRate = (code: VietnamYieldTenorCode): number | undefined => {
    const row = tenors.find((t) => t.tenor === code);
    return row ? (row.parYieldPct ?? row.spotYieldPct) : undefined;
  };

  const y2Pct = pickRate('2Y');
  const y5Pct = pickRate('5Y');
  const y10Pct = pickRate('10Y');
  const y15Pct = pickRate('15Y');

  const slope10y2yBps =
    y10Pct !== undefined && y2Pct !== undefined ? Math.round((y10Pct - y2Pct) * 100) : undefined;
  const vn10yMinusUs10yBps =
    y10Pct !== undefined && us10yYieldPct !== undefined && Number.isFinite(us10yYieldPct)
      ? Math.round((y10Pct - us10yYieldPct) * 100)
      : undefined;

  const curveShape: VietnamYieldCurveSnapshot['curveShape'] =
    slope10y2yBps === undefined
      ? 'normal'
      : slope10y2yBps < -5
        ? 'inverted'
        : slope10y2yBps <= 15
          ? 'flat'
          : 'normal';

  const vnDate = new Date(now + 7 * 3_600_000);
  const asOf = `${String(vnDate.getUTCDate()).padStart(2, '0')}/${String(vnDate.getUTCMonth() + 1).padStart(2, '0')}/${vnDate.getUTCFullYear()}`;

  return {
    tenors,
    ...(y2Pct !== undefined ? { y2Pct } : {}),
    ...(y5Pct !== undefined ? { y5Pct } : {}),
    ...(y10Pct !== undefined ? { y10Pct } : {}),
    ...(y15Pct !== undefined ? { y15Pct } : {}),
    ...(slope10y2yBps !== undefined ? { slope10y2yBps } : {}),
    ...(vn10yMinusUs10yBps !== undefined ? { vn10yMinusUs10yBps } : {}),
    curveShape,
    asOf,
    source: 'HNX Đường cong lợi suất',
    updatedAt: now,
  };
}

export async function fetchVietnamYieldCurve(
  now = Date.now(),
  us10yYieldPct?: number,
): Promise<VietnamYieldCurveSnapshot | null> {
  try {
    let html = cachedHnxHtml && now - cachedHnxHtml.at <= CACHE_TTL_MS ? cachedHnxHtml.html : '';
    if (!html) {
      const res = await fetchTextWithTimeout(HNX_YIELD_CURVE_URL, {
        method: 'POST',
        body: 'pDate=',
        timeoutMs: 7_500,
        retries: 0,
        userAgent: DEFAULT_BROWSER_UA,
        headers: {
          'Content-Type': 'application/x-www-form-urlencoded; charset=UTF-8',
          'X-Requested-With': 'XMLHttpRequest',
          Referer: 'https://hnx.vn/vi-vn/trai-phieu/duong-cong-loi-suat.html',
        },
      });
      html = res.text;
      if (html && html.includes('<tr')) {
        cachedHnxHtml = { at: now, html };
      }
    }
    return parseHnxYieldCurveHtml(html, now, us10yYieldPct);
  } catch {
    return null;
  }
}

const SBV_CENTRAL_RATE_PATTERNS: readonly RegExp[] = [
  /tỷ\s+giá\s+trung\s+tâm[^0-9%,;]{0,65}?(?:ở\s+mức|niêm\s+yết(?:\s+ở\s+mức)?|lên(?:\s+mức)?|xuống(?:\s+mức)?|về(?:\s+mức)?|còn|đạt|là)\s*(2[2-9][.,]\d{3})\s*(?:đồng|VND|đ\/USD)/i,
  /(?:NHNN|Ngân\s+hàng\s+Nhà\s+nước)[^.;]{0,45}?tỷ\s+giá\s+trung\s+tâm[^0-9%,;]{0,40}?(2[2-9][.,]\d{3})\s*(?:đồng|VND|đ\/USD)?/i,
  /tỷ\s+giá\s+trung\s+tâm\s*(?:ngày\s+\d{1,2}\/\d{1,2})?\s*[:\-–]\s*(2[2-9][.,]\d{3})\s*(?:đồng|VND|đ\/USD)?/i,
];

export function parseSbvCentralRateRss(
  xml: string,
  now = Date.now(),
): { centralRateVnd: number; asOf: string; publishedAt: number } | undefined {
  if (!xml) return undefined;
  let best: { centralRateVnd: number; publishedAt: number } | undefined;

  for (const item of xml.matchAll(/<item\b[^>]*>([\s\S]*?)<\/item>/gi)) {
    const title = decodeHtmlEntities(item[1].match(/<title[^>]*>([\s\S]*?)<\/title>/i)?.[1] ?? '').trim();
    const pubRaw = item[1].match(/<pubDate>([^<]+)<\/pubDate>/i)?.[1]?.trim() ?? '';
    const publishedAt = Date.parse(pubRaw);
    if (!title || !Number.isFinite(publishedAt)) continue;
    if (publishedAt > now + 6 * 3_600_000 || now - publishedAt > 7 * DAY_MS) continue;

    let rate: number | undefined;
    for (const re of SBV_CENTRAL_RATE_PATTERNS) {
      const m = title.match(re);
      if (m?.[1]) {
        const parsed = Number(m[1].replace(/[.,]/g, ''));
        if (Number.isFinite(parsed) && parsed >= 22_000 && parsed <= 32_000) {
          rate = parsed;
          break;
        }
      }
    }
    if (rate === undefined) continue;
    if (!best || publishedAt > best.publishedAt) {
      best = { centralRateVnd: rate, publishedAt };
    }
  }

  if (!best) return undefined;
  const vnDate = new Date(best.publishedAt + 7 * 3_600_000);
  const asOf = `${String(vnDate.getUTCDate()).padStart(2, '0')}/${String(vnDate.getUTCMonth() + 1).padStart(2, '0')}/${vnDate.getUTCFullYear()}`;
  return {
    centralRateVnd: best.centralRateVnd,
    asOf,
    publishedAt: best.publishedAt,
  };
}

function classifyBandPosture(utilizationPct: number | undefined): SbvBandPosture {
  if (utilizationPct === undefined || !Number.isFinite(utilizationPct)) return 'comfortable';
  if (utilizationPct >= 97) return 'at_ceiling';
  if (utilizationPct >= 85) return 'intervention_zone';
  if (utilizationPct >= 60) return 'watch';
  return 'comfortable';
}

export function buildSbvFxBandSnapshot(params: {
  centralRateVnd: number;
  asOf?: string;
  source: string;
  commercialSellVnd?: number;
  marketUsdVnd?: number;
  now?: number;
}): VietnamSbvFxBandSnapshot {
  const now = params.now ?? Date.now();
  const central = Math.round(params.centralRateVnd);
  // Per SBV Decision 1747/QD-NHNN (+/-5% trading band around daily central rate)
  const ceilingVnd = Math.floor(central * 1.05);
  const floorVnd = Math.ceil(central * 0.95);

  const effectiveRateVnd =
    typeof params.commercialSellVnd === 'number' && params.commercialSellVnd > 18_000
      ? Math.round(params.commercialSellVnd)
      : typeof params.marketUsdVnd === 'number' && params.marketUsdVnd > 18_000
        ? Math.round(params.marketUsdVnd)
        : undefined;

  const halfBand = Math.max(1, ceilingVnd - central);
  const distanceToCeilingVnd =
    effectiveRateVnd !== undefined ? ceilingVnd - effectiveRateVnd : undefined;
  const distanceToCeilingPct =
    effectiveRateVnd !== undefined && effectiveRateVnd > 0
      ? Number((((ceilingVnd - effectiveRateVnd) / effectiveRateVnd) * 100).toFixed(2))
      : undefined;
  const upperBandUtilizationPct =
    effectiveRateVnd !== undefined
      ? Number(
          Math.max(-100, Math.min(120, ((effectiveRateVnd - central) / halfBand) * 100)).toFixed(1),
        )
      : undefined;

  return {
    centralRateVnd: central,
    ceilingVnd,
    floorVnd,
    bandPct: 5,
    ...(params.commercialSellVnd !== undefined ? { commercialSellVnd: Math.round(params.commercialSellVnd) } : {}),
    ...(params.marketUsdVnd !== undefined ? { marketUsdVnd: Math.round(params.marketUsdVnd) } : {}),
    ...(effectiveRateVnd !== undefined ? { effectiveRateVnd } : {}),
    ...(distanceToCeilingVnd !== undefined ? { distanceToCeilingVnd } : {}),
    ...(distanceToCeilingPct !== undefined ? { distanceToCeilingPct } : {}),
    ...(upperBandUtilizationPct !== undefined ? { upperBandUtilizationPct } : {}),
    posture: classifyBandPosture(upperBandUtilizationPct),
    ...(params.asOf ? { asOf: params.asOf } : {}),
    source: params.source,
    updatedAt: now,
  };
}

export async function fetchVietnamSbvFxBand(
  now = Date.now(),
  commercialSellVnd?: number,
  marketUsdVnd?: number,
): Promise<VietnamSbvFxBandSnapshot | null> {
  try {
    let central =
      cachedSbvCentral && now - cachedSbvCentral.at <= CACHE_TTL_MS ? cachedSbvCentral : null;

    if (!central) {
      const rssUrl = `https://news.google.com/rss/search?q=${encodeURIComponent(
        '"tỷ giá trung tâm" VND when:7d',
      )}&hl=vi&gl=VN&ceid=VN:vi`;
      const { text } = await fetchTextWithTimeout(rssUrl, {
        timeoutMs: 6_500,
        retries: 0,
        userAgent: DEFAULT_BROWSER_UA,
      });
      const parsed = parseSbvCentralRateRss(text, now);
      if (parsed) {
        central = {
          at: now,
          centralRateVnd: parsed.centralRateVnd,
          asOf: parsed.asOf,
          source: 'NHNN (Công bố báo chí) · Vietcombank',
        };
        cachedSbvCentral = central;
      }
    }

    if (!central) return null;
    return buildSbvFxBandSnapshot({
      centralRateVnd: central.centralRateVnd,
      asOf: central.asOf,
      source: central.source,
      commercialSellVnd,
      marketUsdVnd,
      now,
    });
  } catch {
    return null;
  }
}
