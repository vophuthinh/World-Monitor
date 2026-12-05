import type { SpotWeatherHourlyPoint, SpotWeatherResult } from '@shared/types';
import {
  VIETNAM_STATIONS,
  classifyWeatherCodeVi,
  degToCompassVi,
  kmhToBeaufort,
} from '../collectors/vietnam-env-outages';
import { setBounded } from './bounded-map';
import { NAMED_APP_UA, fetchJsonWithTimeout } from './http';

const SPOT_CACHE_TTL_MS = 10 * 60_000;
const spotCache = new Map<string, { at: number; data: SpotWeatherResult }>();

interface LocalPlaceAnchor {
  name: string;
  lat: number;
  lon: number;
}

const VIETNAM_PLACE_ANCHORS: readonly LocalPlaceAnchor[] = [
  ...VIETNAM_STATIONS.map((s) => ({ name: s.name, lat: s.lat, lon: s.lon })),
  // Mekong Delta & Southern provinces (for crisp local hints like Trà Vinh / Sóc Trăng / Bến Tre)
  { name: 'Trà Vinh', lat: 9.9347, lon: 106.3453 },
  { name: 'Tiểu Cần · Trà Vinh', lat: 9.813, lon: 106.191 },
  { name: 'Sóc Trăng', lat: 9.6025, lon: 105.9739 },
  { name: 'Vĩnh Long', lat: 10.2537, lon: 105.9722 },
  { name: 'Bến Tre', lat: 10.2434, lon: 106.3756 },
  { name: 'Mỹ Tho · Tiền Giang', lat: 10.36, lon: 106.36 },
  { name: 'Tân An · Long An', lat: 10.5359, lon: 106.4137 },
  { name: 'Cao Lãnh · Đồng Tháp', lat: 10.4593, lon: 105.6329 },
  { name: 'Long Xuyên · An Giang', lat: 10.3864, lon: 105.4352 },
  { name: 'Rạch Giá · Kiên Giang', lat: 10.0125, lon: 105.0809 },
  { name: 'Vị Thanh · Hậu Giang', lat: 9.7845, lon: 105.4701 },
  { name: 'Bạc Liêu', lat: 9.2941, lon: 105.7278 },
  { name: 'Vũng Tàu', lat: 10.346, lon: 107.0843 },
  { name: 'Biên Hòa · Đồng Nai', lat: 10.9574, lon: 106.8427 },
  { name: 'Thủ Dầu Một · Bình Dương', lat: 10.9804, lon: 106.6519 },
  { name: 'Tây Ninh', lat: 11.31, lon: 106.0983 },
  // Central, Highlands & Northern provinces
  { name: 'Phan Thiết', lat: 10.9289, lon: 108.1021 },
  { name: 'Đà Lạt · Lâm Đồng', lat: 11.9404, lon: 108.4583 },
  { name: 'Buôn Ma Thuột', lat: 12.6667, lon: 108.05 },
  { name: 'Quy Nhơn · Bình Định', lat: 13.782, lon: 109.2197 },
  { name: 'Quảng Ngãi', lat: 15.1205, lon: 108.7923 },
  { name: 'Tam Kỳ · Quảng Nam', lat: 15.5736, lon: 108.474 },
  { name: 'Đông Hà · Quảng Trị', lat: 16.8163, lon: 107.1003 },
  { name: 'Đồng Hới · Quảng Bình', lat: 17.4689, lon: 106.6223 },
  { name: 'Hà Tĩnh', lat: 18.3428, lon: 105.9057 },
  { name: 'Thanh Hóa', lat: 19.8067, lon: 105.7852 },
  { name: 'Hạ Long · Quảng Ninh', lat: 20.9599, lon: 107.0425 },
  { name: 'Lạng Sơn', lat: 21.8537, lon: 106.7615 },
  { name: 'Việt Trì · Phú Thọ', lat: 21.3227, lon: 105.402 },
  { name: 'Thái Nguyên', lat: 21.5942, lon: 105.8482 },
  { name: 'Lào Cai · Sa Pa', lat: 22.4856, lon: 103.9707 },
  { name: 'Điện Biên Phủ', lat: 21.386, lon: 103.0169 },
];

function haversineKm(lat1: number, lon1: number, lat2: number, lon2: number): number {
  const toRad = Math.PI / 180;
  const dLat = (lat2 - lat1) * toRad;
  const dLon = (lon2 - lon1) * toRad;
  const a =
    Math.sin(dLat / 2) ** 2 +
    Math.cos(lat1 * toRad) * Math.cos(lat2 * toRad) * Math.sin(dLon / 2) ** 2;
  return 6371 * 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a));
}

export function resolveNearestPlaceHint(lat: number, lon: number): string | undefined {
  let best: { name: string; km: number } | null = null;
  for (const anchor of VIETNAM_PLACE_ANCHORS) {
    const km = haversineKm(lat, lon, anchor.lat, anchor.lon);
    if (!best || km < best.km) {
      best = { name: anchor.name, km };
    }
  }
  if (!best || best.km > 55) return undefined;
  if (best.km <= 8) return best.name;
  return `Gần ${best.name} (~${Math.round(best.km)} km)`;
}

interface RawSpotForecastResponse {
  utc_offset_seconds?: number;
  current?: {
    temperature_2m?: number;
    apparent_temperature?: number;
    relative_humidity_2m?: number;
    precipitation?: number;
    cloud_cover?: number;
    uv_index?: number;
    wind_speed_10m?: number;
    wind_direction_10m?: number;
    wind_gusts_10m?: number;
    weather_code?: number;
  };
  daily?: {
    precipitation_probability_max?: Array<number | null>;
  };
  hourly?: {
    time?: string[];
    temperature_2m?: Array<number | null>;
    precipitation?: Array<number | null>;
    precipitation_probability?: Array<number | null>;
    wind_speed_10m?: Array<number | null>;
  };
}

interface RawSpotMarineResponse {
  current?: {
    wave_height?: number | null;
    wave_period?: number | null;
    sea_surface_temperature?: number | null;
  };
}

export function normalizeSpotWeatherPayload(
  lat: number,
  lon: number,
  fcPayload: RawSpotForecastResponse,
  marinePayload?: RawSpotMarineResponse | null,
  now = Date.now(),
): SpotWeatherResult {
  const cur = fcPayload?.current;
  if (!cur || typeof cur.temperature_2m !== 'number' || !Number.isFinite(cur.temperature_2m)) {
    throw new Error('Không có dữ liệu thời tiết tại tọa độ này');
  }

  const num = (val: unknown, decimals = 1): number | undefined =>
    typeof val === 'number' && Number.isFinite(val) ? Number(val.toFixed(decimals)) : undefined;

  const tempC = Number(cur.temperature_2m.toFixed(1));
  const feelsLikeC = num(cur.apparent_temperature, 1);
  const humidityPct = num(cur.relative_humidity_2m, 0);
  const precipMm = Math.max(0, num(cur.precipitation, 1) ?? 0);
  const cloudCoverPct = num(cur.cloud_cover, 0);
  const uvIndex = num(cur.uv_index, 1);
  const rainProbPct = num(fcPayload?.daily?.precipitation_probability_max?.[0], 0);

  const windKmh = Math.max(0, Math.round(Number(cur.wind_speed_10m) || 0));
  const windGustKmh = Math.max(windKmh, Math.round(Number(cur.wind_gusts_10m) || windKmh));
  const windDirDeg = num(cur.wind_direction_10m, 0);
  const windDirLabel = degToCompassVi(windDirDeg);
  const beaufortScale = kmhToBeaufort(Math.max(windKmh, windGustKmh * 0.8));

  const weatherCode = Number(cur.weather_code ?? 1);
  const weatherLabel = classifyWeatherCodeVi(weatherCode);

  const mCur = marinePayload?.current;
  const waveHeightM =
    typeof mCur?.wave_height === 'number' && Number.isFinite(mCur.wave_height) && mCur.wave_height >= 0
      ? Number(mCur.wave_height.toFixed(2))
      : undefined;
  const wavePeriodS =
    typeof mCur?.wave_period === 'number' && Number.isFinite(mCur.wave_period) && mCur.wave_period > 0
      ? Number(mCur.wave_period.toFixed(1))
      : undefined;
  const seaSurfaceTempC =
    typeof mCur?.sea_surface_temperature === 'number' &&
    Number.isFinite(mCur.sea_surface_temperature) &&
    mCur.sea_surface_temperature > -5
      ? Number(mCur.sea_surface_temperature.toFixed(1))
      : undefined;

  const stormWarning =
    windGustKmh >= 50 ||
    weatherCode >= 95 ||
    precipMm >= 15 ||
    (waveHeightM !== undefined && waveHeightM >= 3.0);

  const offsetMs = (fcPayload.utc_offset_seconds ?? 7 * 3600) * 1000;
  const localHourPrefix = new Date(now + offsetMs).toISOString().slice(0, 13);
  const times = fcPayload.hourly?.time ?? [];
  const startIdx = Math.max(
    0,
    times.findIndex((t) => typeof t === 'string' && t.startsWith(localHourPrefix)),
  );

  const hourly: SpotWeatherHourlyPoint[] = times.slice(startIdx, startIdx + 6).map((time, i) => {
    const idx = startIdx + i;
    const valid = (v: unknown, d = 1) =>
      typeof v === 'number' && Number.isFinite(v) ? Number(v.toFixed(d)) : null;
    return {
      time,
      tempC: valid(fcPayload.hourly?.temperature_2m?.[idx], 1),
      rainMm: valid(fcPayload.hourly?.precipitation?.[idx], 1),
      rainProbPct: valid(fcPayload.hourly?.precipitation_probability?.[idx], 0),
      windKmh: valid(fcPayload.hourly?.wind_speed_10m?.[idx], 0),
    };
  });

  const placeHint = resolveNearestPlaceHint(lat, lon);

  return {
    lat: Number(lat.toFixed(4)),
    lon: Number(lon.toFixed(4)),
    ...(placeHint ? { placeHint } : {}),
    tempC,
    ...(feelsLikeC !== undefined ? { feelsLikeC } : {}),
    ...(humidityPct !== undefined ? { humidityPct } : {}),
    precipMm,
    ...(rainProbPct !== undefined ? { rainProbPct } : {}),
    ...(uvIndex !== undefined ? { uvIndex } : {}),
    ...(cloudCoverPct !== undefined ? { cloudCoverPct } : {}),
    windKmh,
    windGustKmh,
    ...(windDirDeg !== undefined ? { windDirDeg } : {}),
    ...(windDirLabel ? { windDirLabel } : {}),
    beaufortScale,
    weatherCode,
    weatherLabel,
    stormWarning,
    ...(waveHeightM !== undefined ? { waveHeightM } : {}),
    ...(wavePeriodS !== undefined ? { wavePeriodS } : {}),
    ...(seaSurfaceTempC !== undefined ? { seaSurfaceTempC } : {}),
    hourly,
    observedAt: now,
  };
}

export async function fetchSpotWeather(lat: number, lon: number, now = Date.now()): Promise<SpotWeatherResult> {
  if (!Number.isFinite(lat) || lat < -85 || lat > 85 || !Number.isFinite(lon) || lon < -180 || lon > 180) {
    throw new Error('Tọa độ tra cứu thời tiết không hợp lệ');
  }

  // Round cache key to 0.05 deg (~5.5 km) so nearby clicks respond instantly without spamming upstream
  const gridKey = `${(Math.round(lat * 20) / 20).toFixed(2)},${(Math.round(lon * 20) / 20).toFixed(2)}`;
  const cached = spotCache.get(gridKey);
  if (cached && now - cached.at < SPOT_CACHE_TTL_MS) {
    const placeHint = resolveNearestPlaceHint(lat, lon);
    return {
      ...cached.data,
      lat: Number(lat.toFixed(4)),
      lon: Number(lon.toFixed(4)),
      placeHint,
    };
  }

  const fcUrl =
    `https://api.open-meteo.com/v1/forecast?latitude=${lat.toFixed(4)}&longitude=${lon.toFixed(4)}` +
    '&current=temperature_2m,apparent_temperature,relative_humidity_2m,precipitation,cloud_cover,uv_index,wind_speed_10m,wind_direction_10m,wind_gusts_10m,weather_code' +
    '&hourly=temperature_2m,precipitation,precipitation_probability,wind_speed_10m' +
    '&daily=precipitation_probability_max&forecast_days=2&wind_speed_unit=kmh&timezone=auto';

  const marineUrl =
    `https://marine-api.open-meteo.com/v1/marine?latitude=${lat.toFixed(4)}&longitude=${lon.toFixed(4)}` +
    '&current=wave_height,wave_period,sea_surface_temperature';

  const [fcRaw, marineRaw] = await Promise.all([
    fetchJsonWithTimeout<RawSpotForecastResponse>(fcUrl, {
      timeoutMs: 6_500,
      retries: 0,
      userAgent: NAMED_APP_UA,
    }),
    fetchJsonWithTimeout<RawSpotMarineResponse>(marineUrl, {
      timeoutMs: 4_500,
      retries: 0,
      userAgent: NAMED_APP_UA,
    }).catch(() => null),
  ]);

  const result = normalizeSpotWeatherPayload(lat, lon, fcRaw, marineRaw, now);
  setBounded(spotCache, gridKey, { at: now, data: result }, 256);
  return result;
}
