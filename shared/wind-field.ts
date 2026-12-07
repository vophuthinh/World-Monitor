import type { TropicalCycloneSnapshot, VietnamEnvLocation } from './types';

export interface WindVectorSample {
  lat: number;
  lon: number;
  /** Eastward wind velocity component (km/h). */
  uKmh: number;
  /** Northward wind velocity component (km/h). */
  vKmh: number;
  speedKmh: number;
}

export interface CycloneVortexSample {
  lat: number;
  lon: number;
  maxWindKmh: number;
  northernHemisphere: boolean;
}

export interface SampledWindVector {
  uKmh: number;
  vKmh: number;
  speedKmh: number;
}

const DEG_TO_RAD = Math.PI / 180;

/**
 * Converts meteorological wind speed & FROM-direction (`0°` = North wind blowing South,
 * `90°` = East wind blowing West) into physical East/North `(u, v)` components in km/h.
 */
export function meteorologicalToUvKmh(speedKmh: number, fromDirDeg: number): { uKmh: number; vKmh: number } {
  if (!Number.isFinite(speedKmh) || speedKmh <= 0 || !Number.isFinite(fromDirDeg)) {
    return { uKmh: 0, vKmh: 0 };
  }
  const rad = fromDirDeg * DEG_TO_RAD;
  return {
    uKmh: -speedKmh * Math.sin(rad),
    vKmh: -speedKmh * Math.cos(rad),
  };
}

export function buildWindVectorSamples(
  locations?: readonly VietnamEnvLocation[] | null,
): WindVectorSample[] {
  if (!locations || locations.length === 0) return [];
  const out: WindVectorSample[] = [];
  for (const loc of locations) {
    if (!Number.isFinite(loc.lat) || !Number.isFinite(loc.lon)) continue;
    const speed = loc.windKmh;
    if (!Number.isFinite(speed) || speed < 0) continue;
    // Calm needs no direction; moving air without one is unknown, so skip it.
    const dir = typeof loc.windDirDeg === 'number' && Number.isFinite(loc.windDirDeg) ? loc.windDirDeg : null;
    if (speed > 0 && dir === null) continue;
    const { uKmh, vKmh } = meteorologicalToUvKmh(speed, dir ?? 0);
    out.push({
      lat: loc.lat,
      lon: loc.lon,
      uKmh,
      vKmh,
      speedKmh: speed,
    });
  }
  return out;
}

export function buildCycloneVortexSamples(
  cyclones?: TropicalCycloneSnapshot | null,
): CycloneVortexSample[] {
  const list = cyclones?.cyclones;
  if (!list || list.length === 0) return [];
  const out: CycloneVortexSample[] = [];
  for (const st of list) {
    if (!Number.isFinite(st.lat) || !Number.isFinite(st.lon)) continue;
    const kmh = st.windKmh;
    if (typeof kmh !== 'number' || !Number.isFinite(kmh) || kmh <= 0) continue;
    out.push({
      lat: st.lat,
      lon: st.lon,
      maxWindKmh: kmh,
      northernHemisphere: st.lat >= 0,
    });
  }
  return out;
}

/**
 * Inverse-Distance-Weighted (`p = 2.2`) regional wind interpolation across Vietnam & Biển Đông,
 * blended with physical Rankine cyclonic inflow vortices around active JTWC storms.
 */
export function sampleWindVectorAt(
  lat: number,
  lon: number,
  samples: readonly WindVectorSample[],
  vortices: readonly CycloneVortexSample[] = [],
): SampledWindVector {
  if (!Number.isFinite(lat) || !Number.isFinite(lon) || (samples.length === 0 && vortices.length === 0)) {
    return { uKmh: 0, vKmh: 0, speedKmh: 0 };
  }

  let u = 0;
  let v = 0;

  if (samples.length > 0) {
    let weightSum = 0;
    let uAcc = 0;
    let vAcc = 0;
    const cosLat = Math.max(0.25, Math.cos(lat * DEG_TO_RAD));

    for (const s of samples) {
      const dLat = lat - s.lat;
      const dLon = (lon - s.lon) * cosLat;
      const distDegSq = dLat * dLat + dLon * dLon;
      if (distDegSq < 1e-4) {
        u = s.uKmh;
        v = s.vKmh;
        weightSum = -1;
        break;
      }
      // p = 2.2 -> (distSq)^1.1
      const w = 1 / Math.pow(distDegSq, 1.1);
      uAcc += s.uKmh * w;
      vAcc += s.vKmh * w;
      weightSum += w;
    }

    if (weightSum > 0) {
      u = uAcc / weightSum;
      v = vAcc / weightSum;
    }

    // Gentle distance taper beyond 14° away from nearest station so distant oceans do not extrapolate wildly
    let minDistDeg = Number.POSITIVE_INFINITY;
    for (const s of samples) {
      const d = Math.hypot(lat - s.lat, (lon - s.lon) * cosLat);
      if (d < minDistDeg) minDistDeg = d;
    }
    if (minDistDeg > 14) {
      const decay = Math.max(0.18, Math.exp(-(minDistDeg - 14) * 0.14));
      u *= decay;
      v *= decay;
    }
  }

  // Blend Rankine cyclonic spiral inflow around active JTWC storms within ~6.8° (~750 km)
  for (const vx of vortices) {
    const cosLat = Math.max(0.25, Math.cos(vx.lat * DEG_TO_RAD));
    const dy = lat - vx.lat;
    const dx = (lon - vx.lon) * cosLat;
    const rDeg = Math.hypot(dx, dy);
    if (rDeg < 0.03 || rDeg > 7.0) continue;

    const rMax = 0.65; // ~72 km radius of maximum wind
    const profile =
      rDeg <= rMax ? rDeg / rMax : Math.pow(rMax / rDeg, 0.72);
    const blend = Math.max(0, 1 - rDeg / 7.0);
    const speed = vx.maxWindKmh * profile;

    // Unit radial outward vector (rx, ry)
    const rx = dx / rDeg;
    const ry = dy / rDeg;
    // Counter-clockwise tangential vector in Northern Hemisphere: (-ry, rx), plus 18° inward cross-isobar inflow
    const sign = vx.northernHemisphere ? 1 : -1;
    const inflowSin = 0.309; // sin(18°)
    const inflowCos = 0.951; // cos(18°)
    const tx = sign * -ry * inflowCos - rx * inflowSin;
    const ty = sign * rx * inflowCos - ry * inflowSin;

    u = u * (1 - blend * 0.85) + tx * speed * blend;
    v = v * (1 - blend * 0.85) + ty * speed * blend;
  }

  const speedKmh = Math.hypot(u, v);
  return { uKmh: u, vKmh: v, speedKmh };
}

export function windColorForSpeedKmh(speedKmh: number, isLightTheme = false): string {
  if (speedKmh >= 55) return isLightTheme ? 'rgba(225, 29, 72, 0.88)' : 'rgba(251, 113, 133, 0.92)';
  if (speedKmh >= 35) return isLightTheme ? 'rgba(217, 119, 6, 0.85)' : 'rgba(251, 191, 36, 0.88)';
  if (speedKmh >= 18) return isLightTheme ? 'rgba(5, 150, 105, 0.80)' : 'rgba(52, 211, 153, 0.84)';
  return isLightTheme ? 'rgba(2, 132, 199, 0.74)' : 'rgba(56, 189, 248, 0.78)';
}
