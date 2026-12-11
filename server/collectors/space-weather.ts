/**
 * NOAA Space Weather Prediction Center (SWPC) Live Telemetry Collector.
 *
 * Adapted from `cyanheads/noaa-spaceweather-mcp-server` (Apache-2.0) directly against keyless
 * US Government public-domain JSON feeds (`services.swpc.noaa.gov`):
 * - `noaa-scales.json`: Real-time & 24h forecast Geomagnetic (G0–G5), HF Radio Blackout (R0–R5), Solar Radiation (S0–S5)
 * - `noaa-planetary-k-index.json`: 3-hour Planetary Kp geomagnetic index bars
 * - `summary/solar-wind-speed.json` & `summary/solar-wind-mag-field.json`: DSCOVR/ACE L1 solar wind & IMF Bt/Bz
 * - `summary/10cm-flux.json`: F10.7 cm solar radio flux (ionospheric scintillation & LEO satellite drag proxy)
 */

import type { SpaceWeatherKpBar, SpaceWeatherSnapshot } from '@shared/types';
import { NAMED_APP_UA, fetchJsonWithTimeout } from '../lib/http';

const NOAA_SCALES_URL = 'https://services.swpc.noaa.gov/products/noaa-scales.json';
const NOAA_KP_URL = 'https://services.swpc.noaa.gov/products/noaa-planetary-k-index.json';
const NOAA_SOLAR_WIND_SPEED_URL = 'https://services.swpc.noaa.gov/products/summary/solar-wind-speed.json';
const NOAA_SOLAR_WIND_MAG_URL = 'https://services.swpc.noaa.gov/products/summary/solar-wind-mag-field.json';
const NOAA_F107_FLUX_URL = 'https://services.swpc.noaa.gov/products/summary/10cm-flux.json';

function parseBoundedScale(raw: unknown): number | undefined {
  if (raw === null || raw === undefined || raw === '') return undefined;
  const n = Number(raw);
  if (!Number.isFinite(n) || n < 0 || n > 5) return undefined;
  return Math.round(n);
}

function parsePercentage(raw: unknown): number | undefined {
  if (raw === null || raw === undefined || raw === '') return undefined;
  const n = Number(raw);
  if (!Number.isFinite(n) || n < 0 || n > 100) return undefined;
  return Math.round(n);
}

function parseNoaaUtcTimestamp(raw?: unknown): number | undefined {
  if (typeof raw !== 'string' || !raw.trim()) return undefined;
  const s = raw.trim();
  const iso = /[Z+-]\d*$/.test(s) ? s : `${s.replace(' ', 'T')}Z`;
  const ts = Date.parse(iso);
  return Number.isFinite(ts) ? ts : undefined;
}

export interface RawNoaaSpaceWeatherInputs {
  scales?: unknown;
  kp?: unknown;
  windSpeed?: unknown;
  windMag?: unknown;
  flux10cm?: unknown;
}

export function normalizeNoaaSpaceWeather(
  inputs: RawNoaaSpaceWeatherInputs,
  now = Date.now(),
  previous?: SpaceWeatherSnapshot | null,
): SpaceWeatherSnapshot {
  const kpRows = Array.isArray(inputs.kp) ? inputs.kp : [];
  const parsedBars: SpaceWeatherKpBar[] = [];
  let latestKpObservedAt = 0;

  for (const row of kpRows) {
    if (Array.isArray(row)) {
      // Live NOAA SWPC format: [["time_tag","Kp","a_running","station_count"], ["2026-12-06 00:00:00.000","2.33",...]]
      const timeTag = typeof row[0] === 'string' ? row[0].trim() : '';
      if (!timeTag || timeTag === 'time_tag') continue;
      const kpVal = Number(row[1]);
      if (!Number.isFinite(kpVal) || kpVal < 0 || kpVal > 9.5) continue;
      parsedBars.push({ timeTag, kp: Number(kpVal.toFixed(2)) });
      const ts = parseNoaaUtcTimestamp(timeTag);
      if (ts && ts > latestKpObservedAt) latestKpObservedAt = ts;
      continue;
    }
    if (!row || typeof row !== 'object') continue;
    const r = row as Record<string, unknown>;
    const timeTag = typeof r.time_tag === 'string' ? r.time_tag.trim() : '';
    const kpVal = Number(r.Kp ?? r.kp);
    if (!timeTag || !Number.isFinite(kpVal) || kpVal < 0 || kpVal > 9.5) continue;
    parsedBars.push({ timeTag, kp: Number(kpVal.toFixed(2)) });
    const ts = parseNoaaUtcTimestamp(timeTag);
    if (ts && ts > latestKpObservedAt) latestKpObservedAt = ts;
  }

  const scalesObj =
    inputs.scales && typeof inputs.scales === 'object'
      ? (inputs.scales as Record<string, any>)
      : null;
  const currentScales = scalesObj?.['0'];
  const forecastToday = scalesObj?.['1'];

  const gScale = parseBoundedScale(currentScales?.G?.Scale);
  const rScale = parseBoundedScale(currentScales?.R?.Scale);
  const sScale = parseBoundedScale(currentScales?.S?.Scale);

  if (parsedBars.length === 0 && gScale === undefined && rScale === undefined && sScale === undefined) {
    throw new Error('NOAA SWPC returned neither valid Kp bars nor storm scales');
  }

  const kpHistory24h =
    parsedBars.length > 0
      ? parsedBars.slice(-8)
      : previous?.kpHistory24h && previous.kpHistory24h.length > 0
        ? previous.kpHistory24h
        : [];
  const kpCurrent =
    kpHistory24h.length > 0 ? kpHistory24h[kpHistory24h.length - 1].kp : (gScale ?? 0) + 2;
  const kpMax24h =
    kpHistory24h.length > 0
      ? Math.max(...kpHistory24h.map((b) => b.kp))
      : kpCurrent;

  const forecastGScale24h = parseBoundedScale(forecastToday?.G?.Scale);
  const forecastRMinorProbPct = parsePercentage(forecastToday?.R?.MinorProb);
  const forecastRMajorProbPct = parsePercentage(forecastToday?.R?.MajorProb);
  const forecastSProbPct = parsePercentage(forecastToday?.S?.Prob);

  // Optional DSCOVR / ACE L1 Solar Wind Speed (km/s)
  const speedRow = Array.isArray(inputs.windSpeed) ? inputs.windSpeed[0] : inputs.windSpeed;
  const speedRec = speedRow as Record<string, unknown> | undefined;
  const rawSpeed = Number(speedRec?.proton_speed ?? speedRec?.WindSpeed);
  const solarWindSpeedKms =
    Number.isFinite(rawSpeed) && rawSpeed > 150 && rawSpeed < 3_000
      ? Math.round(rawSpeed)
      : undefined;
  const windObservedAt = parseNoaaUtcTimestamp(speedRec?.TimeStamp ?? speedRec?.time_tag);

  // Optional Interplanetary Magnetic Field Bt / Bz (nT)
  const magRow = Array.isArray(inputs.windMag) ? inputs.windMag[0] : inputs.windMag;
  const magRec = magRow as Record<string, unknown> | undefined;
  const rawBt = Number(magRec?.bt ?? magRec?.Bt);
  const rawBz = Number(magRec?.bz_gsm ?? magRec?.Bz);
  const imfBtNt =
    Number.isFinite(rawBt) && rawBt >= 0 && rawBt <= 200 ? Number(rawBt.toFixed(1)) : undefined;
  const imfBzNt =
    Number.isFinite(rawBz) && Math.abs(rawBz) <= 200 ? Number(rawBz.toFixed(1)) : undefined;
  const magObservedAt = parseNoaaUtcTimestamp(magRec?.TimeStamp ?? magRec?.time_tag);

  // Optional 10.7cm Solar Radio Flux (SFU)
  const fluxRow = Array.isArray(inputs.flux10cm) ? inputs.flux10cm[0] : inputs.flux10cm;
  const fluxRec = fluxRow as Record<string, unknown> | undefined;
  const rawFlux = Number(fluxRec?.flux ?? fluxRec?.Flux);
  const solarFluxF107 =
    Number.isFinite(rawFlux) && rawFlux > 40 && rawFlux < 1_000 ? Math.round(rawFlux) : undefined;

  const scalesStamp =
    currentScales?.DateStamp && currentScales?.TimeStamp
      ? parseNoaaUtcTimestamp(`${currentScales.DateStamp}T${currentScales.TimeStamp}Z`)
      : undefined;
  const observedAt =
    Math.max(windObservedAt ?? 0, magObservedAt ?? 0, scalesStamp ?? 0, latestKpObservedAt) || now;

  return {
    kpCurrent,
    kpMax24h,
    kpHistory24h,
    gScale: gScale ?? 0,
    rScale: rScale ?? 0,
    sScale: sScale ?? 0,
    ...(forecastGScale24h !== undefined ? { forecastGScale24h } : {}),
    ...(forecastRMinorProbPct !== undefined ? { forecastRMinorProbPct } : {}),
    ...(forecastRMajorProbPct !== undefined ? { forecastRMajorProbPct } : {}),
    ...(forecastSProbPct !== undefined ? { forecastSProbPct } : {}),
    ...(solarWindSpeedKms !== undefined ? { solarWindSpeedKms } : {}),
    ...(imfBtNt !== undefined ? { imfBtNt } : {}),
    ...(imfBzNt !== undefined ? { imfBzNt } : {}),
    ...(solarFluxF107 !== undefined ? { solarFluxF107 } : {}),
    observedAt,
    updatedAt: now,
  };
}

export async function fetchSpaceWeather(
  previous?: SpaceWeatherSnapshot | null,
): Promise<SpaceWeatherSnapshot> {
  const now = Date.now();
  const opts = { timeoutMs: 12_000, retries: 1, userAgent: NAMED_APP_UA };

  const [scalesRes, kpRes, speedRes, magRes, fluxRes] = await Promise.allSettled([
    fetchJsonWithTimeout<unknown>(NOAA_SCALES_URL, opts),
    fetchJsonWithTimeout<unknown>(NOAA_KP_URL, opts),
    fetchJsonWithTimeout<unknown>(NOAA_SOLAR_WIND_SPEED_URL, opts),
    fetchJsonWithTimeout<unknown>(NOAA_SOLAR_WIND_MAG_URL, opts),
    fetchJsonWithTimeout<unknown>(NOAA_F107_FLUX_URL, opts),
  ]);

  return normalizeNoaaSpaceWeather(
    {
      scales: scalesRes.status === 'fulfilled' ? scalesRes.value : undefined,
      kp: kpRes.status === 'fulfilled' ? kpRes.value : undefined,
      windSpeed: speedRes.status === 'fulfilled' ? speedRes.value : undefined,
      windMag: magRes.status === 'fulfilled' ? magRes.value : undefined,
      flux10cm: fluxRes.status === 'fulfilled' ? fluxRes.value : undefined,
    },
    now,
    previous,
  );
}
