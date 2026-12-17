import { parseFeedDate } from '../lib/feed-date';
import { XMLParser } from 'fast-xml-parser';
import { attachEnsembles, fetchMultiModelForecasts } from './forecast-ensemble';
import {
  fetchVietnamAirportMetars,
  fetchVietnamReservoirs,
} from './vietnam-reservoirs-metar';
import type {
  AqiBand,
  GeoPointFeature,
  SeverityLevel,
  VietnamEnvLocation,
  VietnamEnvSnapshot,
  VietnamWeatherAlert,
} from '@shared/types';
import {
  DEFAULT_BROWSER_UA,
  NAMED_APP_UA,
  fetchJsonWithTimeout,
  fetchTextWithTimeout,
  sanitizeHttpUrl,
} from '../lib/http';
import { decodeHtmlEntities, matchGeoLocation } from './polymarket-news';

export interface VietnamStationDef {
  id: string;
  name: string;
  region: 'mainland' | 'maritime';
  lat: number;
  lon: number;
  riverLat?: number;
  riverLon?: number;
}

// Keep indices 0..5 in exact legacy order for backward compatibility with existing unit tests,
// followed by 9 regional & island stations spanning Mekong Delta, Central Highlands, North-Central & Gulf islands.
export const VIETNAM_STATIONS: readonly VietnamStationDef[] = [
  { id: 'vn-hcmc', name: 'TP.HCM', region: 'mainland', lat: 10.7769, lon: 106.7009 },
  {
    id: 'vn-hanoi',
    name: 'Hà Nội',
    region: 'mainland',
    lat: 21.0285,
    lon: 105.8542,
    // Verified GloFAS v4 main Red River channel cell in Hanoi (~750-800+ m³/s; avoids 0.1 m³/s urban land cell)
    riverLat: 20.975,
    riverLon: 105.875,
  },
  { id: 'vn-danang', name: 'Đà Nẵng', region: 'mainland', lat: 16.0544, lon: 108.2022 },
  { id: 'vn-haiphong', name: 'Hải Phòng · VBB', region: 'mainland', lat: 20.8449, lon: 106.6881 },
  { id: 'vn-hoang-sa', name: 'QĐ. Hoàng Sa', region: 'maritime', lat: 16.53, lon: 111.62 },
  { id: 'vn-truong-sa', name: 'QĐ. Trường Sa', region: 'maritime', lat: 8.64, lon: 111.92 },
  {
    id: 'vn-cantho',
    name: 'Cần Thơ · ĐBSCL',
    region: 'mainland',
    lat: 10.0452,
    lon: 105.7469,
    riverLat: 10.05,
    riverLon: 105.78,
  },
  { id: 'vn-camau', name: 'Mũi Cà Mau', region: 'mainland', lat: 8.814, lon: 105.033 },
  { id: 'vn-nhatrang', name: 'Nha Trang', region: 'mainland', lat: 12.2388, lon: 109.1967 },
  { id: 'vn-pleiku', name: 'Pleiku · Tây Nguyên', region: 'mainland', lat: 13.9833, lon: 108.0 },
  { id: 'vn-hue', name: 'Huế', region: 'mainland', lat: 16.4637, lon: 107.5909 },
  { id: 'vn-vinh', name: 'Vinh · Bắc Trung Bộ', region: 'mainland', lat: 18.6796, lon: 105.6813 },
  { id: 'vn-phuquoc', name: 'Đảo Phú Quốc', region: 'maritime', lat: 10.227, lon: 103.963 },
  { id: 'vn-condao', name: 'Côn Đảo', region: 'maritime', lat: 8.685, lon: 106.608 },
  { id: 'vn-bachlongvi', name: 'Đảo Bạch Long Vĩ', region: 'maritime', lat: 20.133, lon: 107.721 },
];

const NCHMF_WEATHER_RSS_URL =
  'https://news.google.com/rss/search?q=(site:nchmf.gov.vn+OR+%22Trung+t%C3%A2m+D%E1%BB%B1+b%C3%A1o+Kh%C3%AD+t%C6%B0%E1%BB%A3ng+Th%E1%BB%A7y+v%C4%83n+Qu%E1%BB%91c+gia%22+OR+%22%C3%A1p+th%E1%BA%A5p+nhi%E1%BB%87t+%C4%91%E1%BB%9Bi%22+OR+%22b%C3%A3o+tr%C3%AAn+Bi%E1%BB%83n+%C4%90%C3%B4ng%22+OR+%22c%E1%BA%A3nh+b%C3%A1o+l%C5%A9+qu%C3%A9t%22+OR+%22kh%C3%B4ng+kh%C3%AD+l%E1%BA%A1nh+t%C4%83ng+c%C6%B0%E1%BB%9Dng%22)+when:7d&hl=vi&gl=VN&ceid=VN:vi';

export interface OpenMeteoForecastEntry {
  hourly?: {
    time?: string[];
    temperature_2m?: Array<number | null>;
    precipitation?: Array<number | null>;
    wind_speed_10m?: Array<number | null>;
  };
  current?: {
    temperature_2m?: number;
    relative_humidity_2m?: number;
    precipitation?: number;
    uv_index?: number;
    wind_speed_10m?: number;
    wind_direction_10m?: number;
    wind_gusts_10m?: number;
    weather_code?: number;
  };
  daily?: {
    temperature_2m_max?: number[];
    temperature_2m_min?: number[];
    precipitation_probability_max?: number[];
    uv_index_max?: number[];
  };
}

export interface OpenMeteoAqiEntry {
  current?: {
    us_aqi?: number;
    pm2_5?: number;
  };
}

export interface OpenMeteoMarineEntry {
  current?: {
    wave_height?: number;
    wave_direction?: number;
    wave_period?: number;
    sea_surface_temperature?: number;
    ocean_current_velocity?: number;
    ocean_current_direction?: number;
    swell_wave_height?: number;
  };
}

export function normalizeRiverDischarge(payload: unknown): NonNullable<VietnamEnvSnapshot['riverDischarge']> {
  if (!Array.isArray(payload)) return [];
  const hcmc = VIETNAM_STATIONS[0];
  const hanoi = VIETNAM_STATIONS[1];
  const cantho = VIETNAM_STATIONS.find((s) => s.id === 'vn-cantho');
  const cities = [
    { city: 'TP.HCM', lat: hcmc.riverLat ?? hcmc.lat, lon: hcmc.riverLon ?? hcmc.lon },
    { city: 'Hà Nội', lat: hanoi.riverLat ?? 21.06, lon: hanoi.riverLon ?? 105.86 },
    { city: 'Cần Thơ (Sông Hậu)', lat: cantho?.riverLat ?? 10.05, lon: cantho?.riverLon ?? 105.78 },
  ];
  return cities.flatMap(({ city, lat, lon }, index) => {
    const row = payload[index] as { latitude?: unknown; longitude?: unknown; daily?: { time?: unknown; river_discharge?: unknown } } | undefined;
    if (typeof row?.latitude !== 'number' || typeof row.longitude !== 'number' ||
      !Number.isFinite(row.latitude) || !Number.isFinite(row.longitude) ||
      Math.abs(row.latitude - lat) > 0.2 || Math.abs(row.longitude - lon) > 0.2 ||
      !Array.isArray(row.daily?.time) || !Array.isArray(row.daily?.river_discharge)) return [];
    const forecast = row.daily.time.flatMap((date, i) => {
      const discharge = (row.daily!.river_discharge as unknown[])[i];
      return typeof date === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(date) &&
        typeof discharge === 'number' && Number.isFinite(discharge) && discharge >= 0
        ? [{ date, dischargeM3s: discharge }] : [];
    });
    return forecast.length ? [{ city, latitude: row.latitude, longitude: row.longitude, forecast }] : [];
  });
}

export function degToCompassVi(deg?: number): string | undefined {
  if (deg === undefined || !Number.isFinite(deg)) return undefined;
  const dirs = ['B', 'ĐB', 'Đ', 'ĐN', 'N', 'TN', 'T', 'TB'];
  const idx = Math.round((((deg % 360) + 360) % 360) / 45) % 8;
  return dirs[idx];
}

export function kmhToBeaufort(kmh: number): number {
  if (kmh < 2) return 0;
  if (kmh < 6) return 1;
  if (kmh < 12) return 2;
  if (kmh < 20) return 3;
  if (kmh < 29) return 4;
  if (kmh < 39) return 5;
  if (kmh < 50) return 6;
  if (kmh < 62) return 7;
  if (kmh < 75) return 8;
  if (kmh < 89) return 9;
  if (kmh < 103) return 10;
  if (kmh < 118) return 11;
  return 12;
}

// WMO weather interpretation codes, as returned by Open-Meteo.
export function classifyWeatherCodeVi(code: number): string {
  if (code === 0) return 'Quang mây';
  if (code <= 2) return 'Ít mây';
  if (code === 3) return 'Nhiều mây';
  if (code >= 45 && code <= 48) return 'Sương mù';
  if (code >= 51 && code <= 57) return 'Mưa phùn';
  if (code >= 61 && code <= 67) return 'Mưa';
  if (code >= 80 && code <= 82) return 'Mưa rào';
  if (code >= 95) return 'Dông';
  return 'Có mây';
}

function classifyUsAqiBand(aqi: number): AqiBand {
  if (aqi <= 50) return 'good';
  if (aqi <= 100) return 'moderate';
  if (aqi <= 150) return 'sensitive';
  if (aqi <= 200) return 'unhealthy';
  return 'hazardous';
}

function findNearestFiniteHourlyTemp(
  hourly?: OpenMeteoForecastEntry['hourly'],
  localHourPrefix?: string,
): number | undefined {
  const temps = hourly?.temperature_2m;
  if (!Array.isArray(temps) || temps.length === 0) return undefined;
  const anchorRaw =
    localHourPrefix && Array.isArray(hourly?.time)
      ? hourly!.time!.findIndex((t) => typeof t === 'string' && t.startsWith(localHourPrefix))
      : -1;
  const anchor = anchorRaw >= 0 ? anchorRaw : 0;
  for (let dist = 0; dist < temps.length; dist += 1) {
    for (const candidateIdx of [anchor + dist, anchor - dist]) {
      if (candidateIdx >= 0 && candidateIdx < temps.length) {
        const val = temps[candidateIdx];
        if (typeof val === 'number' && Number.isFinite(val)) {
          return val;
        }
      }
    }
  }
  return undefined;
}

export function normalizeVietnamEnvLocations(
  forecasts: OpenMeteoForecastEntry[],
  aqis: OpenMeteoAqiEntry[],
  marines: OpenMeteoMarineEntry[] = [],
  previousLocations: readonly VietnamEnvLocation[] = [],
  localHourPrefix?: string,
): VietnamEnvLocation[] {
  const out: VietnamEnvLocation[] = [];
  const prevById = new Map(previousLocations.map((loc) => [loc.id, loc]));
  let mainlandIdx = 0;
  let maritimeIdx = 0;

  for (let idx = 0; idx < VIETNAM_STATIONS.length; idx++) {
    const st = VIETNAM_STATIONS[idx];
    const entry = forecasts[idx];
    const fc = entry?.current;
    const prevLoc = prevById.get(st.id);
    if (!fc) {
      if (st.region === 'mainland') mainlandIdx += 1;
      else maritimeIdx += 1;
      continue;
    }

    const directTemp = fc.temperature_2m != null ? Number(fc.temperature_2m) : Number.NaN;
    const fallbackTemp = Number.isFinite(directTemp)
      ? directTemp
      : (findNearestFiniteHourlyTemp(entry?.hourly, localHourPrefix) ?? prevLoc?.tempC);
    if (fallbackTemp === undefined || !Number.isFinite(fallbackTemp)) {
      if (st.region === 'mainland') mainlandIdx += 1;
      else maritimeIdx += 1;
      continue;
    }
    const tempC = Number(fallbackTemp.toFixed(1));
    const humidityRaw = Number(fc.relative_humidity_2m);
    const humidityPct = Number.isFinite(humidityRaw) ? Math.round(humidityRaw) : undefined;
    const precipRaw = Number(fc.precipitation);
    const precipMm = Number.isFinite(precipRaw) ? Number(precipRaw.toFixed(1)) : undefined;
    const uvRaw = Number(fc.uv_index ?? entry?.daily?.uv_index_max?.[0]);
    const uvIndex = Number.isFinite(uvRaw) ? Number(uvRaw.toFixed(1)) : undefined;

    const minRaw = Number(entry?.daily?.temperature_2m_min?.[0]);
    const maxRaw = Number(entry?.daily?.temperature_2m_max?.[0]);
    const tempMinC = Number.isFinite(minRaw) ? Math.round(minRaw) : undefined;
    const tempMaxC = Number.isFinite(maxRaw) ? Math.round(maxRaw) : undefined;
    const rainProbRaw = Number(entry?.daily?.precipitation_probability_max?.[0]);
    const rainProbPct = Number.isFinite(rainProbRaw) ? Math.round(rainProbRaw) : undefined;

    const windKmh = Math.round(Number(fc.wind_speed_10m) || 0);
    const windGustKmh = Math.round(Number(fc.wind_gusts_10m) || windKmh);
    const windDirRaw = Number(fc.wind_direction_10m);
    const windDirDeg = Number.isFinite(windDirRaw) ? Math.round(windDirRaw) : undefined;
    const windDirLabel = degToCompassVi(windDirDeg);

    const rawWeatherCode = fc.weather_code != null ? Number(fc.weather_code) : Number.NaN;
    const weatherCode = Number.isFinite(rawWeatherCode) ? rawWeatherCode : (prevLoc?.weatherCode ?? 1);
    const beaufortScale = kmhToBeaufort(Math.max(windKmh, windGustKmh * 0.8));

    let usAqi: number | undefined;
    let pm25: number | undefined;
    let aqiBand: AqiBand | undefined;
    let waveHeightM: number | undefined;
    let wavePeriodS: number | undefined;
    let marineDetails: Partial<VietnamEnvLocation> = {};

    if (st.region === 'mainland') {
      const aqiCur = aqis[mainlandIdx]?.current;
      mainlandIdx += 1;
      if (aqiCur) {
        const rawAqi = Number(aqiCur.us_aqi);
        const rawPm25 = Number(aqiCur.pm2_5);
        if (Number.isFinite(rawAqi) && rawAqi >= 0) {
          usAqi = Math.round(rawAqi);
          aqiBand = classifyUsAqiBand(usAqi);
        }
        if (Number.isFinite(rawPm25) && rawPm25 >= 0) {
          pm25 = Number(rawPm25.toFixed(1));
        }
      }
    } else {
      const marineCur = marines[maritimeIdx]?.current;
      maritimeIdx += 1;
      if (marineCur) {
        const wh = Number(marineCur.wave_height);
        const wp = Number(marineCur.wave_period);
        if (Number.isFinite(wh) && wh >= 0) waveHeightM = Number(wh.toFixed(2));
        if (Number.isFinite(wp) && wp > 0) wavePeriodS = Number(wp.toFixed(1));
        const valid = (value: unknown, min: number, max: number) =>
          typeof value === 'number' && Number.isFinite(value) && value >= min && value <= max ? value : undefined;
        marineDetails = {
          seaSurfaceTempC: valid(marineCur.sea_surface_temperature, -5, 50),
          oceanCurrentKmh: valid(marineCur.ocean_current_velocity, 0, 100),
          oceanCurrentDirectionDeg: valid(marineCur.ocean_current_direction, 0, 360),
          swellHeightM: valid(marineCur.swell_wave_height, 0, 100),
        };
      }
    }

    const stormWarning =
      windGustKmh >= 50 || weatherCode >= 95 || (waveHeightM !== undefined && waveHeightM >= 3.0);

    out.push({
      id: st.id,
      name: st.name,
      region: st.region,
      lat: st.lat,
      lon: st.lon,
      tempC,
      tempMinC,
      tempMaxC,
      humidityPct,
      precipMm,
      rainProbPct,
      uvIndex,
      windKmh,
      windGustKmh,
      windDirDeg,
      windDirLabel,
      beaufortScale,
      waveHeightM,
      wavePeriodS,
      ...marineDetails,
      weatherCode,
      weatherLabel: classifyWeatherCodeVi(weatherCode),
      stormWarning,
      usAqi,
      pm25,
      aqiBand,
    });
  }

  return out;
}

const vnEnvXmlParser = new XMLParser({
  ignoreAttributes: false,
  attributeNamePrefix: '@_',
  trimValues: true,
});

function readEnvXmlText(val: unknown): string {
  if (typeof val === 'string') return decodeHtmlEntities(val);
  if (typeof val === 'number' || typeof val === 'boolean') return String(val);
  if (val && typeof val === 'object' && '#text' in (val as Record<string, unknown>)) {
    return readEnvXmlText((val as Record<string, unknown>)['#text']);
  }
  return '';
}

function readEnvXmlLink(rawLink: unknown, baseOrigin?: string): string | undefined {
  if (typeof rawLink === 'string') return sanitizeHttpUrl(rawLink, baseOrigin);
  if (Array.isArray(rawLink)) {
    let fallback: string | undefined;
    for (const item of rawLink) {
      if (item && typeof item === 'object' && (item as Record<string, unknown>)['@_rel'] === 'alternate') {
        const alt = readEnvXmlLink(item, baseOrigin);
        if (alt) return alt;
      }
      fallback ??= readEnvXmlLink(item, baseOrigin);
    }
    return fallback;
  }
  if (rawLink && typeof rawLink === 'object') {
    const obj = rawLink as Record<string, unknown>;
    if (typeof obj['@_href'] === 'string') return sanitizeHttpUrl(obj['@_href'], baseOrigin);
    if (typeof obj['#text'] === 'string') return sanitizeHttpUrl(obj['#text'], baseOrigin);
  }
  return undefined;
}

function classifyNchmfTitle(title: string): { badge: string; severity: VietnamWeatherAlert['severity'] } {
  if (/\b(bão|siêu bão|áp thấp nhiệt đới|atnđ)\b/i.test(title)) return { badge: 'BÃO / ATNĐ', severity: 'critical' };
  if (/\b(lũ quét|sạt lở|ngập lụt|mưa rất to|mưa lớn|triều cường)\b/i.test(title)) {
    return { badge: 'LŨ · MƯA LỚN', severity: 'high' };
  }
  if (/\b(không khí lạnh|gió mùa|biển động|gió mạnh|sóng lớn|nắng nóng)\b/i.test(title)) {
    return { badge: 'GIÓ MÙA · BIỂN', severity: 'high' };
  }
  return { badge: 'DỰ BÁO KTTV', severity: 'medium' };
}

const NCHMF_INDEX_URL = 'https://nchmf.gov.vn/Kttv/vi-VN/1/index.html';
const NCHMF_SUMMARY_MAX = 320;
// Hourly river/tide/wave bulletins are noise for a national weather alert box.
const NCHMF_SKIP_RE = /thủy văn|thuỷ văn|thủy triều|dự báo dòng chảy|dự báo sóng|liên hồ chứa/i;

/** Direct NCHMF homepage bulletins (title + date), newest first. Empty on any layout change. */
export function parseNchmfIndexHtml(html: string, fallbackNow = Date.now()): VietnamWeatherAlert[] {
  if (!html) return [];
  const out: VietnamWeatherAlert[] = [];
  const seen = new Set<string>();
  const re = /<a[^>]+href="(https:\/\/www\.nchmf\.gov\.vn\/kttv\/vi-VN\/1\/[^"]*post\d+\.html)"[^>]*>([\s\S]*?)<\/a>/gi;
  for (const m of html.matchAll(re)) {
    const url = m[1];
    if (seen.has(url)) continue;
    let text = decodeHtmlEntities(m[2].replace(/<[^>]+>/g, ' ')).replace(/\s+/g, ' ').trim();
    if (!/^(tin|bản tin)\b/i.test(text) || NCHMF_SKIP_RE.test(text)) continue;
    seen.add(url);
    let publishedAt = fallbackNow;
    const d = text.match(/\((\d{2})\/(\d{2})\/(\d{4})(?:\s+(\d{2}):(\d{2}))?[^)]*\)\s*$/);
    if (d) {
      const ts = Date.parse(`${d[3]}-${d[2]}-${d[1]}T${d[4] ?? '00'}:${d[5] ?? '00'}:00+07:00`);
      if (Number.isFinite(ts)) publishedAt = ts;
      text = text.slice(0, d.index).trim();
    }
    const title = text.charAt(0) + text.slice(1).toLowerCase();
    out.push({ id: `nchmf:${url}`, title, ...classifyNchmfTitle(text), source: 'NCHMF', publishedAt, url });
  }
  return out.sort((a, b) => b.publishedAt - a.publishedAt).slice(0, 5);
}

/** First readable lines of a bulletin page (`.text-content-news`), cut at a word boundary. */
export function extractNchmfSummary(html: string): string | undefined {
  const i = html.indexOf('text-content-news');
  if (i < 0) return undefined;
  const text = decodeHtmlEntities(
    html
      .slice(i, i + 12_000)
      .replace(/<(script|style)[\s\S]*?<\/\1>/gi, ' ')
      .replace(/<[^>]+>/g, ' '),
  )
    .replace(/[\u{1F300}-\u{1FAFF}\u2600-\u27BF]/gu, ' ')
    .replace(/^[^"]*?">/, '')
    .replace(/\s+/g, ' ')
    .trim();
  if (text.length < 20) return undefined;
  if (text.length <= NCHMF_SUMMARY_MAX) return text;
  return `${text.slice(0, NCHMF_SUMMARY_MAX).replace(/\s+\S*$/, '')}…`;
}

async function fetchNchmfDirectAlerts(now: number): Promise<VietnamWeatherAlert[]> {
  try {
    const index = await fetchTextWithTimeout(NCHMF_INDEX_URL, { timeoutMs: 7_500, retries: 0, userAgent: DEFAULT_BROWSER_UA });
    const alerts = parseNchmfIndexHtml(index.text, now);
    return await Promise.all(
      alerts.map(async (al, i) => {
        if (i >= 3) return al;
        try {
          const page = await fetchTextWithTimeout(al.url, { timeoutMs: 6_000, retries: 0, userAgent: DEFAULT_BROWSER_UA });
          const summary = extractNchmfSummary(page.text);
          return summary ? { ...al, summary } : al;
        } catch {
          return al;
        }
      }),
    );
  } catch {
    return [];
  }
}

export function parseNchmfWeatherRss(xml: string, fallbackNow = Date.now()): VietnamWeatherAlert[] {
  if (!xml) return [];
  try {
    const parsed = vnEnvXmlParser.parse(xml) as Record<string, any>;
    const rawItems = parsed?.rss?.channel?.item ?? [];
    const entries = Array.isArray(rawItems) ? rawItems : rawItems ? [rawItems] : [];
    const out: VietnamWeatherAlert[] = [];
    const seenTitles = new Set<string>();

    for (const entry of entries.slice(0, 12)) {
      const fullTitle = readEnvXmlText(entry?.title).trim();
      const link = readEnvXmlLink(entry?.link);
      if (!fullTitle || !link) continue;

      let title = fullTitle;
      let source = 'NCHMF / Báo chí KTTV';
      const srcTag = entry?.source;
      if (srcTag && typeof srcTag === 'object' && '#text' in srcTag) {
        source = String(srcTag['#text']).trim() || source;
      } else if (typeof srcTag === 'string' && srcTag.trim()) {
        source = srcTag.trim();
      }
      title = title.replace(/\s+-\s+[^-]{2,42}$/, '').trim();
      const normKey = title.toLowerCase().slice(0, 64);
      if (seenTitles.has(normKey)) continue;
      seenTitles.add(normKey);

      const { badge, severity } = classifyNchmfTitle(title);

      const rawPub = String(entry?.pubDate ?? '');
      const parsedTs = rawPub ? parseFeedDate(rawPub, { preferDayFirst: true }) : Number.NaN;
      const publishedAt = Number.isFinite(parsedTs) ? parsedTs : fallbackNow;

      out.push({
        id: `nchmf:${link}`,
        title,
        badge,
        severity,
        source,
        publishedAt,
        url: link,
      });

      if (out.length >= 5) break;
    }

    return out;
  } catch {
    return [];
  }
}

export async function fetchVietnamEnvironment(
  previous?: VietnamEnvSnapshot | null,
): Promise<VietnamEnvSnapshot> {
  const now = Date.now();
  const lats = VIETNAM_STATIONS.map((s) => s.lat).join(',');
  const lons = VIETNAM_STATIONS.map((s) => s.lon).join(',');

  const mainlandStations = VIETNAM_STATIONS.filter((s) => s.region === 'mainland');
  const mLats = mainlandStations.map((s) => s.lat).join(',');
  const mLons = mainlandStations.map((s) => s.lon).join(',');

  const seaStations = VIETNAM_STATIONS.filter((s) => s.region === 'maritime');
  const sLats = seaStations.map((s) => s.lat).join(',');
  const sLons = seaStations.map((s) => s.lon).join(',');

  const forecastUrl = `https://api.open-meteo.com/v1/forecast?latitude=${lats}&longitude=${lons}&current=temperature_2m,relative_humidity_2m,precipitation,uv_index,wind_speed_10m,wind_direction_10m,wind_gusts_10m,weather_code&hourly=temperature_2m,precipitation,wind_speed_10m&daily=temperature_2m_max,temperature_2m_min,precipitation_probability_max,uv_index_max&forecast_days=2&wind_speed_unit=kmh&timezone=Asia%2FHo_Chi_Minh`;
  const aqiUrl = `https://air-quality-api.open-meteo.com/v1/air-quality?latitude=${mLats}&longitude=${mLons}&current=us_aqi,pm2_5`;
  const marineUrl = `https://marine-api.open-meteo.com/v1/marine?latitude=${sLats}&longitude=${sLons}&current=wave_height,wave_direction,wave_period,sea_surface_temperature,ocean_current_velocity,ocean_current_direction,swell_wave_height`;
  const hcmcRiverLat = VIETNAM_STATIONS[0].riverLat ?? VIETNAM_STATIONS[0].lat;
  const hcmcRiverLon = VIETNAM_STATIONS[0].riverLon ?? VIETNAM_STATIONS[0].lon;
  const hanoiRiverLat = VIETNAM_STATIONS[1].riverLat ?? 20.975;
  const hanoiRiverLon = VIETNAM_STATIONS[1].riverLon ?? 105.875;
  const canthoStation = VIETNAM_STATIONS.find((s) => s.id === 'vn-cantho');
  const canthoRiverLat = canthoStation?.riverLat ?? 10.05;
  const canthoRiverLon = canthoStation?.riverLon ?? 105.78;
  const riverUrl = `https://flood-api.open-meteo.com/v1/flood?latitude=${hcmcRiverLat},${hanoiRiverLat},${canthoRiverLat}&longitude=${hcmcRiverLon},${hanoiRiverLon},${canthoRiverLon}&daily=river_discharge&forecast_days=3&timezone=Asia%2FHo_Chi_Minh`;

  const [fcRaw, aqiRaw, marineRaw, nchmfRssText, ensembles, riverRaw, freshReservoirs, freshAirports] =
    await Promise.all([
      fetchJsonWithTimeout<OpenMeteoForecastEntry[] | OpenMeteoForecastEntry>(forecastUrl, {
        timeoutMs: 8_500,
        retries: 1,
        userAgent: NAMED_APP_UA,
      }),
      fetchJsonWithTimeout<OpenMeteoAqiEntry[] | OpenMeteoAqiEntry>(aqiUrl, {
        timeoutMs: 8_000,
        retries: 1,
        userAgent: NAMED_APP_UA,
      }).catch(() => [] as OpenMeteoAqiEntry[]),
      fetchJsonWithTimeout<OpenMeteoMarineEntry[] | OpenMeteoMarineEntry>(marineUrl, {
        timeoutMs: 8_000,
        retries: 1,
        userAgent: NAMED_APP_UA,
      }).catch(() => [] as OpenMeteoMarineEntry[]),
      fetchTextWithTimeout(NCHMF_WEATHER_RSS_URL, {
        timeoutMs: 7_500,
        retries: 0,
        userAgent: DEFAULT_BROWSER_UA,
      })
        .then((r) => r.text)
        .catch(() => ''),
      // Never throws: no multi-model data simply means no ensemble line in the UI.
      fetchMultiModelForecasts(VIETNAM_STATIONS, now),
      fetchJsonWithTimeout<unknown>(riverUrl, { timeoutMs: 8_000, retries: 0 }).catch((error: unknown) => {
        console.warn('[vietnam-env] Open-Meteo river forecast unavailable:', error instanceof Error ? error.message : 'unknown error');
        return null;
      }),
      fetchVietnamReservoirs(),
      fetchVietnamAirportMetars(),
    ]);

  const fcArray = Array.isArray(fcRaw) ? fcRaw : [fcRaw];
  const aqiArray = Array.isArray(aqiRaw) ? aqiRaw : [aqiRaw];
  const marineArray = Array.isArray(marineRaw) ? marineRaw : [marineRaw];

  const localHour = new Date(now + 7 * 3_600_000).toISOString().slice(0, 13);
  const locations = attachEnsembles(
    normalizeVietnamEnvLocations(fcArray, aqiArray, marineArray, previous?.locations ?? [], localHour),
    VIETNAM_STATIONS.map((s) => s.id),
    ensembles,
  ).map((location) => {
    const hourly = fcArray[VIETNAM_STATIONS.findIndex((station) => station.id === location.id)]?.hourly;
    const start = hourly?.time?.findIndex((time) => typeof time === 'string' && time.startsWith(localHour)) ?? -1;
    if (!hourly?.time || start < 0) return location;
    const valid = (v: unknown) => typeof v === 'number' && Number.isFinite(v) && v >= 0 ? v : null;
    const hourlyForecast = hourly.time.slice(start, start + 6).map((time, index) => ({
      time, rainMm: valid(hourly.precipitation?.[start + index]), windKmh: valid(hourly.wind_speed_10m?.[start + index]),
    })).filter((hour) => hour.rainMm !== null || hour.windKmh !== null);
    return hourlyForecast.length ? { ...location, hourlyForecast } : location;
  });
  const freshRiverDischarge = normalizeRiverDischarge(riverRaw);
  const riverDischarge =
    freshRiverDischarge.length > 0
      ? freshRiverDischarge
      : previous?.riverDischarge && previous.riverDischarge.length > 0
        ? previous.riverDischarge
        : freshRiverDischarge;
  if (locations.length === 0) {
    throw new Error('Open-Meteo Vietnam environment feed returned no stations');
  }

  const directAlerts = await fetchNchmfDirectAlerts(now);
  const alerts = directAlerts.length > 0 ? directAlerts : parseNchmfWeatherRss(nchmfRssText, now);

  const maxSeaGustKmh = locations
    .filter((l) => l.region === 'maritime')
    .reduce((mx, l) => Math.max(mx, l.windGustKmh), 0);

  const maxWaveHeightM = locations
    .filter((l) => l.region === 'maritime' && l.waveHeightM !== undefined)
    .reduce((mx, l) => Math.max(mx, l.waveHeightM ?? 0), 0);

  const mainlandByAqi = locations
    .filter((l) => l.usAqi !== undefined)
    .sort((a, b) => (b.usAqi ?? 0) - (a.usAqi ?? 0));

  const hasFreshReservoirs = freshReservoirs.length > 0;
  const retainedReservoirs =
    !hasFreshReservoirs && previous?.reservoirs && previous.reservoirs.length > 0
      ? previous.reservoirs
      : undefined;
  const reservoirs = hasFreshReservoirs ? freshReservoirs : retainedReservoirs;

  const hasFreshAirports = freshAirports.length > 0;
  const retainedAirports =
    !hasFreshAirports && previous?.airports && previous.airports.length > 0
      ? previous.airports
      : undefined;
  const airports = hasFreshAirports ? freshAirports : retainedAirports;

  return {
    locations,
    riverDischarge,
    ...(reservoirs ? { reservoirs } : {}),
    ...(retainedReservoirs ? { reservoirsRetained: true } : {}),
    ...(airports ? { airports } : {}),
    ...(retainedAirports ? { airportsRetained: true } : {}),
    alerts,
    maxSeaGustKmh,
    maxWaveHeightM: maxWaveHeightM > 0 ? maxWaveHeightM : undefined,
    worstAqiCity: mainlandByAqi[0]?.name,
    worstAqi: mainlandByAqi[0]?.usAqi,
    updatedAt: now,
  };
}

// ============================================================================
// Live GNSS / GPS Jamming (ADS-B NIC<=4) & BGP Routing / Cloud Outages Layer
// ============================================================================

export interface EwTheaterProbe {
  id: string;
  name?: string;
  label?: string;
  lat: number;
  lon: number;
}

export const EW_THEATER_PROBES: readonly EwTheaterProbe[] = [
  {
    id: 'ew-vn-fir',
    name: 'FIR Hà Nội / TP.HCM (Trung Bộ – Biển Đông)',
    label: 'FIR Hà Nội / TP.HCM (Trung Bộ – Biển Đông)',
    lat: 16.05,
    lon: 108.2,
  },
  { id: 'ew-east-sea', name: 'Biển Đông (Hoàng Sa – Hải Nam)', lat: 16.4, lon: 111.5 },
  { id: 'ew-taiwan', name: 'Eo biển Đài Loan', lat: 24.3, lon: 119.8 },
  { id: 'ew-baltic', name: 'Baltic / Kaliningrad', lat: 54.7, lon: 20.5 },
  { id: 'ew-black-sea', name: 'Biển Đen / Crimea', lat: 44.2, lon: 34.0 },
  { id: 'ew-levant', name: 'Đông Địa Trung Hải / Levant', lat: 34.0, lon: 35.0 },
  { id: 'ew-hormuz', name: 'Eo biển Hormuz / Vùng Vịnh', lat: 26.2, lon: 55.5 },
  { id: 'ew-red-sea', name: 'Biển Đỏ / Bab el-Mandeb', lat: 14.5, lon: 42.5 },
  { id: 'ew-korea', name: 'Bán đảo Triều Tiên / DMZ', lat: 37.9, lon: 126.8 },
];

export interface AdsbRawPointAircraft {
  hex?: string;
  flight?: string;
  lat?: number;
  lon?: number;
  alt_baro?: number | string;
  nic?: number;
  nac_p?: number;
}

export function normalizeAdsbGpsJammingZone(
  zone: EwTheaterProbe,
  aircraft: AdsbRawPointAircraft[],
  now = Date.now(),
): GeoPointFeature | null {
  const airborne = aircraft.filter(
    (a) =>
      typeof a.lat === 'number' &&
      typeof a.lon === 'number' &&
      Number(a.alt_baro) >= 3_000,
  );
  if (airborne.length === 0) return null;

  const jammed = airborne.filter(
    (a) =>
      (typeof a.nic === 'number' && a.nic <= 4) ||
      (typeof a.nac_p === 'number' && a.nac_p <= 4),
  );
  const jammedRatio = jammed.length / airborne.length;
  if (jammed.length < 2 || (jammedRatio < 0.1 && jammed.length < 4)) return null;

  const zoneLabel = zone.name ?? zone.label ?? zone.id;
  const ratioPct = Math.round(jammedRatio * 100);
  const severity: SeverityLevel =
    ratioPct >= 25 || jammed.length >= 12
      ? 'critical'
      : ratioPct >= 10 || jammed.length >= 4
        ? 'high'
        : 'medium';

  // Compute centroid of jammed aircraft for exact spatial pinpointing
  const avgLat = jammed.reduce((s, a) => s + (a.lat ?? zone.lat), 0) / jammed.length;
  const avgLon = jammed.reduce((s, a) => s + (a.lon ?? zone.lon), 0) / jammed.length;

  return {
    id: `gpsjam:${zone.id}`,
    layer: 'gpsOutages',
    title: `Nhiễu GPS/GNSS: ${zoneLabel}`,
    subtitle: `${jammed.length}/${airborne.length} máy bay mất độ chính xác định vị (${ratioPct}% NIC≤4)`,
    category: 'gps_jamming',
    severity,
    lat: Number(avgLat.toFixed(4)),
    lon: Number(avgLon.toFixed(4)),
    timestamp: now,
    source: 'ADS-B Live GNSS Integrity (NIC≤4)',
    url: 'https://gpsjam.org/',
    magnitude: Math.max(2, jammed.length),
    meta: {
      theater: zoneLabel,
      jammedAircraft: jammed.length,
      airborneSampled: airborne.length,
      jammedRatioPct: ratioPct,
      signalType: 'GNSS / GPS Spoofing & Jamming (NIC ≤ 4)',
    },
  };
}

export interface RipeCountryWatch {
  code: string;
  name: string;
  lat: number;
  lon: number;
}

const RIPE_BGP_WATCHLIST: readonly RipeCountryWatch[] = [
  { code: 'VN', name: 'Việt Nam (VNIX / Quốc tế)', lat: 21.03, lon: 105.85 },
  { code: 'TW', name: 'Đài Loan (Hạ tầng Cáp & BGP)', lat: 25.03, lon: 121.56 },
  { code: 'UA', name: 'Ukraine (Hạ tầng Viễn thông)', lat: 50.45, lon: 30.52 },
  { code: 'IR', name: 'Iran (Cổng Internet Quốc gia)', lat: 35.69, lon: 51.39 },
  { code: 'MM', name: 'Myanmar (Kiểm duyệt / Cắt mạng)', lat: 19.76, lon: 96.07 },
  { code: 'SD', name: 'Sudan (Gián đoạn Viễn thông)', lat: 15.5, lon: 32.56 },
];

export interface RipeRoutingPayload {
  data?: {
    stats?: Array<{
      v4_prefixes_ris?: number;
      v6_prefixes_ris?: number;
      asns_ris?: number;
      stats_date?: string;
    }>;
  };
}

export function normalizeRipeBgpCountryAnomaly(
  country: RipeCountryWatch,
  payload: RipeRoutingPayload,
  now = Date.now(),
): GeoPointFeature | null {
  const stats = payload?.data?.stats ?? [];
  if (stats.length < 2) return null;

  const latest = stats[stats.length - 1];
  const baseline = stats[0];
  const v4Now = Number(latest?.v4_prefixes_ris ?? 0);
  const v4Base = Number(baseline?.v4_prefixes_ris ?? v4Now);
  if (v4Now <= 0 || v4Base <= 0) return null;

  const dropPct = Number((((v4Base - v4Now) / v4Base) * 100).toFixed(2));
  const isOutage = dropPct >= 5;

  // Emit actual BGP anomalies (>= 5% drop) + always emit Vietnam national BGP telemetry node for domestic monitoring
  if (!isOutage && country.code !== 'VN') {
    return null;
  }

  const severity: SeverityLevel =
    dropPct >= 25 ? 'critical' : dropPct >= 8 ? 'high' : isOutage ? 'medium' : 'info';

  return {
    id: `bgp:${country.code}`,
    layer: 'gpsOutages',
    title: isOutage
      ? `Sụt giảm BGP Internet: ${country.name} (-${dropPct}%)`
      : `Định tuyến BGP Quốc gia: ${country.name}`,
    subtitle: `${v4Now.toLocaleString('en-US')} IPv4 prefixes · ${(latest?.asns_ris ?? 0).toLocaleString('en-US')} ASNs trên RIPE RIS`,
    category: isOutage ? 'bgp_outage' : 'bgp_watch',
    severity,
    lat: country.lat,
    lon: country.lon,
    timestamp: now,
    source: 'RIPE NCC Stat RIS BGP',
    url: `https://stat.ripe.net/app/launchpad/S1_${country.code}`,
    magnitude: isOutage ? Math.max(4, Math.round(dropPct)) : 2,
    meta: {
      countryCode: country.code,
      ipv4Prefixes: v4Now,
      ipv6Prefixes: Number(latest?.v6_prefixes_ris ?? 0),
      activeAsns: Number(latest?.asns_ris ?? 0),
      prefixDropPct: dropPct,
      status: isOutage ? 'BGP_PREFIX_DROP' : 'NOMINAL',
    },
  };
}

export function parseCloudflareOutageFeed(xml: string, now = Date.now()): GeoPointFeature[] {
  if (!xml) return [];
  try {
    const parsed = vnEnvXmlParser.parse(xml) as Record<string, any>;
    const rawItems = parsed?.rss?.channel?.item ?? parsed?.feed?.entry ?? [];
    const items = Array.isArray(rawItems) ? rawItems : rawItems ? [rawItems] : [];
    const out: GeoPointFeature[] = [];

    for (const entry of items.slice(0, 8)) {
      const title = readEnvXmlText(entry?.title).trim();
      const link = readEnvXmlLink(entry?.link, 'https://blog.cloudflare.com');
      const rawDate = readEnvXmlText(entry?.pubDate ?? entry?.published ?? entry?.updated);
      const pubTs = rawDate ? parseFeedDate(rawDate) : Number.NaN;
      if (!title || !link) continue;
      // Only include outage reports from the last 45 days so map stays fresh
      if (Number.isFinite(pubTs) && now - pubTs > 45 * 86_400_000) continue;

      const geo = matchGeoLocation(title) ?? {
        name: 'Cloudflare Global Edge (San Francisco)',
        lat: 37.7749,
        lon: -122.4194,
      };

      out.push({
        id: `cf-outage:${link}`,
        layer: 'gpsOutages',
        title: `Sự cố Hạ tầng Internet: ${title}`,
        subtitle: `Báo cáo sự cố định tuyến / cáp / đám mây từ Cloudflare Radar`,
        category: 'bgp_outage',
        severity: 'high',
        lat: geo.lat,
        lon: geo.lon,
        timestamp: Number.isFinite(pubTs) ? pubTs : now,
        source: 'Cloudflare Outage Radar',
        url: link,
        magnitude: 5,
        meta: {
          region: geo.name,
          reportType: 'Internet / BGP / Cable Outage',
        },
      });
      if (out.length >= 4) break;
    }
    return out;
  } catch {
    return [];
  }
}

async function fetchCloudflareOutagePosts(now: number): Promise<GeoPointFeature[]> {
  try {
    const { text } = await fetchTextWithTimeout('https://blog.cloudflare.com/tag/outage/rss/', {
      timeoutMs: 6_500,
      retries: 0,
      userAgent: DEFAULT_BROWSER_UA,
    });
    return parseCloudflareOutageFeed(text, now);
  } catch {
    return [];
  }
}

async function probeEwZonesStaggered(
  now: number,
): Promise<{ features: GeoPointFeature[]; probeSuccessCount: number }> {
  const results: GeoPointFeature[] = [];
  let probeSuccessCount = 0;

  // Alternate between adsb.fi and adsb.lol with a 650ms stagger so neither provider ever sees >1 req/sec (prevents HTTP 429)
  for (let idx = 0; idx < EW_THEATER_PROBES.length; idx++) {
    if (idx > 0) {
      await new Promise((r) => setTimeout(r, 650));
    }
    const zone = EW_THEATER_PROBES[idx];
    const fiUrl = `https://opendata.adsb.fi/api/v2/lat/${zone.lat}/lon/${zone.lon}/dist/250`;
    const lolUrl = `https://api.adsb.lol/v2/point/${zone.lat}/${zone.lon}/250`;
    const urls = idx % 2 === 0 ? [fiUrl, lolUrl] : [lolUrl, fiUrl];

    for (const url of urls) {
      try {
        const payload = await fetchJsonWithTimeout<{
          ac?: AdsbRawPointAircraft[];
          aircraft?: AdsbRawPointAircraft[];
        }>(url, {
          timeoutMs: 6_500,
          retries: 0,
          userAgent: 'Mozilla/5.0',
        });
        probeSuccessCount += 1;
        const list = payload.ac ?? payload.aircraft ?? [];
        const zoneFeature = normalizeAdsbGpsJammingZone(zone, list, now);
        if (zoneFeature) results.push(zoneFeature);
        break;
      } catch {
        // Fail over cleanly to sibling ADS-B provider
      }
    }
  }

  return { features: results, probeSuccessCount };
}

export async function fetchGpsAndBgpOutages(): Promise<GeoPointFeature[]> {
  const now = Date.now();

  const [ewOutcome, ripeResults, cfOutages] = await Promise.all([
    probeEwZonesStaggered(now),
    Promise.allSettled(
      RIPE_BGP_WATCHLIST.map(async (country) => {
        const url = `https://stat.ripe.net/data/country-routing-stats/data.json?resource=${country.code}`;
        const payload = await fetchJsonWithTimeout<RipeRoutingPayload>(url, {
          timeoutMs: 7_000,
          retries: 0,
          userAgent: NAMED_APP_UA,
        });
        return normalizeRipeBgpCountryAnomaly(country, payload, now);
      }),
    ),
    fetchCloudflareOutagePosts(now),
  ]);

  const ripeSuccessCount = ripeResults.filter((r) => r.status === 'fulfilled').length;
  if (ewOutcome.probeSuccessCount === 0 && ripeSuccessCount === 0 && cfOutages.length === 0) {
    throw new Error('All ADS-B EW, RIPE BGP, and Cloudflare outage probes failed');
  }

  const features: GeoPointFeature[] = [...ewOutcome.features];
  for (const r of ripeResults) {
    if (r.status === 'fulfilled' && r.value) features.push(r.value);
  }
  features.push(...cfOutages);

  return features;
}
