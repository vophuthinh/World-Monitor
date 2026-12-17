import type {
  MetarFlightCategory,
  VietnamAirportMetar,
  VietnamHydropowerReservoir,
} from '@shared/types';
import {
  DEFAULT_BROWSER_UA,
  NAMED_APP_UA,
  fetchJsonWithTimeout,
  fetchTextWithTimeout,
} from '../lib/http';
import { decodeHtmlEntities } from './news/dedup';

export const EVN_RESERVOIRS_URL =
  'https://hochuathuydien.evn.com.vn/PageHoChuaThuyDienEmbedEVN.aspx';

export const VN_AIRPORT_METAR_URL =
  'https://aviationweather.gov/api/data/metar?ids=VVNB,VVTS,VVDN,VVCR,VVPQ&format=json';

export const VN_AIRPORT_ORDER = ['VVNB', 'VVTS', 'VVDN', 'VVCR', 'VVPQ'] as const;

export const VN_AIRPORT_NAMES: Record<string, string> = {
  VVNB: 'Nội Bài (Hà Nội)',
  VVTS: 'Tân Sơn Nhất (TP.HCM)',
  VVDN: 'Đà Nẵng',
  VVCR: 'Cam Ranh',
  VVPQ: 'Phú Quốc',
};

const KNOWN_EVN_REGIONS = [
  'Đông Bắc Bộ',
  'Tây Bắc Bộ',
  'Bắc Trung Bộ',
  'Nam Trung Bộ',
  'Tây Nguyên',
  'Đông Nam Bộ',
] as const;

function stripHtmlCellText(rawCellHtml: string): string {
  const withoutScripts = rawCellHtml
    .replace(/<script\b[\s\S]*?<\/script>/gi, ' ')
    .replace(/<style\b[\s\S]*?<\/style>/gi, ' ')
    .replace(/<br\s*\/?>/gi, ' ')
    .replace(/<[^>]+>/g, ' ');
  return decodeHtmlEntities(withoutScripts)
    .normalize('NFC')
    .replace(/\u00a0/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

function parseOptionalFloat(raw: string | undefined): number | undefined {
  if (!raw) return undefined;
  const trimmed = raw.trim();
  if (!trimmed || trimmed === '-' || trimmed === '--') return undefined;
  const normalized =
    trimmed.includes(',') && trimmed.includes('.')
      ? trimmed.replace(/,/g, '')
      : trimmed.replace(',', '.');
  const val = Number(normalized);
  return Number.isFinite(val) ? val : undefined;
}

function parseOptionalInt(raw: string | undefined): number | undefined {
  const floatVal = parseOptionalFloat(raw);
  return floatVal !== undefined ? Math.max(0, Math.round(floatVal)) : undefined;
}

function matchEvnRegionHeader(text: string): string | null {
  if (!text || /Tên hồ|Chú thích ký hiệu/i.test(text)) return null;
  for (const region of KNOWN_EVN_REGIONS) {
    if (text.toLowerCase().includes(region.toLowerCase())) {
      return region;
    }
  }
  return null;
}

export function parseEvnReservoirsHtml(html: string): VietnamHydropowerReservoir[] {
  if (!html) return [];
  const rowMatches = html.matchAll(/<tr\b[^>]*>([\s\S]*?)<\/tr>/gi);
  const out: VietnamHydropowerReservoir[] = [];
  const seenIds = new Set<string>();
  let currentRegion = 'Việt Nam';

  for (const rowMatch of rowMatches) {
    const rowBody = rowMatch[1];
    const cells = [...rowBody.matchAll(/<t[dh]\b[^>]*>([\s\S]*?)<\/t[dh]>/gi)].map((m) =>
      stripHtmlCellText(m[1]),
    );
    if (cells.length === 0) continue;

    if (/^Tên hồ\b|Chú thích ký hiệu/i.test(cells[0])) {
      continue;
    }

    if (cells.length === 1) {
      const matchedRegion = matchEvnRegionHeader(cells[0]);
      if (matchedRegion) {
        currentRegion = matchedRegion;
      }
      continue;
    }

    if (cells.length < 11) continue;

    const rawNameCell = cells[0];
    const nameMatch = rawNameCell.match(/^(.*?)(?:\s*Đồng bộ lúc:\s*(.+))?$/i);
    const name = (nameMatch?.[1] ?? rawNameCell).trim();
    const syncedAtLabel = nameMatch?.[2]?.trim() || undefined;
    if (!name || /^(?:Tên hồ|Chú thích ký hiệu|Đơn vị)\b/i.test(name)) continue;

    const observedLabel = cells[1];
    const waterLevelM = parseOptionalFloat(cells[2]);
    const normalLevelM = parseOptionalFloat(cells[3]);
    const deadLevelM = parseOptionalFloat(cells[4]);
    const inflowM3s = parseOptionalFloat(cells[5]);
    const totalDischargeM3s = parseOptionalFloat(cells[6]);
    const spillwayDischargeM3s = parseOptionalFloat(cells[7]);
    const turbineDischargeM3s = parseOptionalFloat(cells[8]);
    const deepGatesOpen = parseOptionalInt(cells[9]);
    const surfaceGatesOpen = parseOptionalInt(cells[10]);

    // Require at least one valid hydrologic telemetry value so malformed rows are ignored
    if (
      waterLevelM === undefined &&
      inflowM3s === undefined &&
      totalDischargeM3s === undefined
    ) {
      continue;
    }

    const usefulStoragePct =
      waterLevelM !== undefined &&
      normalLevelM !== undefined &&
      deadLevelM !== undefined &&
      normalLevelM > deadLevelM
        ? Number(
            Math.max(
              0,
              Math.min(130, ((waterLevelM - deadLevelM) / (normalLevelM - deadLevelM)) * 100),
            ).toFixed(1),
          )
        : undefined;

    const isSpilling =
      (spillwayDischargeM3s ?? 0) > 0 ||
      (deepGatesOpen ?? 0) > 0 ||
      (surfaceGatesOpen ?? 0) > 0;

    const id = `evn:${name.toLowerCase().replace(/\s+/g, '-')}`;
    if (seenIds.has(id)) continue;
    seenIds.add(id);

    out.push({
      id,
      name,
      region: currentRegion,
      ...(syncedAtLabel ? { syncedAtLabel } : {}),
      observedLabel,
      ...(waterLevelM !== undefined ? { waterLevelM } : {}),
      ...(normalLevelM !== undefined ? { normalLevelM } : {}),
      ...(deadLevelM !== undefined ? { deadLevelM } : {}),
      ...(usefulStoragePct !== undefined ? { usefulStoragePct } : {}),
      ...(inflowM3s !== undefined ? { inflowM3s } : {}),
      ...(totalDischargeM3s !== undefined ? { totalDischargeM3s } : {}),
      ...(spillwayDischargeM3s !== undefined ? { spillwayDischargeM3s } : {}),
      ...(turbineDischargeM3s !== undefined ? { turbineDischargeM3s } : {}),
      ...(deepGatesOpen !== undefined ? { deepGatesOpen } : {}),
      ...(surfaceGatesOpen !== undefined ? { surfaceGatesOpen } : {}),
      isSpilling,
    });
  }

  return out;
}

interface RawAviationWeatherMetar {
  icaoId?: unknown;
  fltCat?: unknown;
  temp?: unknown;
  dewp?: unknown;
  wdir?: unknown;
  wspd?: unknown;
  wgst?: unknown;
  visib?: unknown;
  altim?: unknown;
  obsTime?: unknown;
  rawOb?: unknown;
}

function normalizeFlightCategory(raw: unknown): MetarFlightCategory {
  const cat = typeof raw === 'string' ? raw.trim().toUpperCase() : '';
  if (cat === 'VFR' || cat === 'MVFR' || cat === 'IFR' || cat === 'LIFR') {
    return cat;
  }
  return 'UNKNOWN';
}

function finiteNumberOrUndefined(raw: unknown): number | undefined {
  if (raw === null || raw === undefined || raw === '') return undefined;
  const num = typeof raw === 'number' ? raw : Number(raw);
  return Number.isFinite(num) ? num : undefined;
}

export function normalizeVietnamAirportMetars(payload: unknown): VietnamAirportMetar[] {
  if (!Array.isArray(payload)) return [];

  const byIcao = new Map<string, VietnamAirportMetar>();

  for (const row of payload as RawAviationWeatherMetar[]) {
    if (!row || typeof row !== 'object') continue;
    const icaoId = typeof row.icaoId === 'string' ? row.icaoId.trim().toUpperCase() : '';
    const rawOb = typeof row.rawOb === 'string' ? row.rawOb.trim() : '';
    if (!icaoId || !rawOb || !(icaoId in VN_AIRPORT_NAMES)) continue;

    const tempVal = finiteNumberOrUndefined(row.temp);
    const dewpVal = finiteNumberOrUndefined(row.dewp);
    const wdirVal = finiteNumberOrUndefined(row.wdir);
    const wspdVal = finiteNumberOrUndefined(row.wspd);
    const wgstVal = finiteNumberOrUndefined(row.wgst);
    const altimVal = finiteNumberOrUndefined(row.altim);
    const obsRaw = finiteNumberOrUndefined(row.obsTime);
    const observedAt =
      obsRaw !== undefined && obsRaw > 0
        ? obsRaw < 1e11
          ? Math.round(obsRaw * 1000)
          : Math.round(obsRaw)
        : undefined;
    const visibility =
      row.visib !== null && row.visib !== undefined && String(row.visib).trim() !== ''
        ? String(row.visib).trim()
        : undefined;

    const existing = byIcao.get(icaoId);
    if (existing?.observedAt && observedAt && existing.observedAt > observedAt) {
      continue;
    }

    byIcao.set(icaoId, {
      icaoId,
      name: VN_AIRPORT_NAMES[icaoId] ?? icaoId,
      flightCategory: normalizeFlightCategory(row.fltCat),
      ...(tempVal !== undefined ? { tempC: Number(tempVal.toFixed(1)) } : {}),
      ...(dewpVal !== undefined ? { dewpointC: Number(dewpVal.toFixed(1)) } : {}),
      ...(wdirVal !== undefined && wdirVal >= 0 && wdirVal <= 360
        ? { windDirDeg: Math.round(wdirVal) }
        : {}),
      ...(wspdVal !== undefined && wspdVal >= 0 ? { windSpeedKt: Math.round(wspdVal) } : {}),
      ...(wgstVal !== undefined && wgstVal > 0 ? { windGustKt: Math.round(wgstVal) } : {}),
      ...(visibility ? { visibility } : {}),
      ...(altimVal !== undefined && altimVal > 800
        ? { altimeterHpa: Number(altimVal.toFixed(1)) }
        : {}),
      ...(observedAt !== undefined ? { observedAt } : {}),
      rawOb,
    });
  }

  const orderIdx = new Map<string, number>(VN_AIRPORT_ORDER.map((code, idx) => [code, idx]));
  return [...byIcao.values()].sort(
    (a, b) => (orderIdx.get(a.icaoId) ?? 99) - (orderIdx.get(b.icaoId) ?? 99),
  );
}

export async function fetchVietnamReservoirs(): Promise<VietnamHydropowerReservoir[]> {
  return fetchTextWithTimeout(EVN_RESERVOIRS_URL, {
    timeoutMs: 9_000,
    retries: 0,
    userAgent: DEFAULT_BROWSER_UA,
  })
    .then((r) => parseEvnReservoirsHtml(r.text))
    .catch(() => []);
}

export async function fetchVietnamAirportMetars(): Promise<VietnamAirportMetar[]> {
  return fetchJsonWithTimeout<unknown>(VN_AIRPORT_METAR_URL, {
    timeoutMs: 7_500,
    retries: 0,
    userAgent: NAMED_APP_UA,
  })
    .then((data) => normalizeVietnamAirportMetars(data))
    .catch(() => []);
}
