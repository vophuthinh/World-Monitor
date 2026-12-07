/**
 * Real-time SGP4 / SDP4 Orbital Propagation & Antimeridian-Safe Ground Tracks.
 *
 * Powered by `satellite.js` (shashwatak/satellite-js, MIT) and keyless CelesTrak OMM elements.
 * Tracks Vietnam's national satellites (`VNREDSat-1`, `VINASAT-1`, `VINASAT-2`), space stations
 * (`ISS`, `Tiangong`), maritime SAR radar (`Sentinel-1A`, `Gaofen-3`), optical EO (`Sentinel-2A`,
 * `Landsat 9`), and Asia-Pacific weather sensors (`Himawari-9`, `NOAA-20`).
 */

import * as satellite from 'satellite.js';
import type {
  GeoPointFeature,
  OrbitalOmmRecord,
  OrbitalSatelliteEntry,
  OrbitalSatelliteSnapshot,
  SatelliteMissionRole,
  SeverityLevel,
} from './types';

export interface CuratedSatelliteSpec {
  noradId: number;
  name: string;
  shortLabel: string;
  country: string;
  operator: string;
  role: SatelliteMissionRole;
  missionSummary: string;
}

export const CURATED_SATELLITE_SPECS: readonly CuratedSatelliteSpec[] = [
  {
    noradId: 39160,
    name: 'VNREDSat-1 (Việt Nam)',
    shortLabel: '🇻🇳 VNREDSat-1',
    country: 'VN',
    operator: 'Viện Hàn lâm KH&CN Việt Nam (VAST)',
    role: 'vietnam',
    missionSummary: 'Vệ tinh viễn thám quang học đầu tiên của Việt Nam (độ phân giải 2.5m), giám sát tài nguyên, biển đảo & thiên tai.',
  },
  {
    noradId: 38332,
    name: 'VINASAT-2 (Việt Nam · 131.8°E)',
    shortLabel: '🇻🇳 VINASAT-2',
    country: 'VN',
    operator: 'VNPT (Việt Nam)',
    role: 'vietnam',
    missionSummary: 'Vệ tinh viễn thông địa tĩnh băng tần Ku phủ sóng Việt Nam, Biển Đông và Đông Nam Á.',
  },
  {
    noradId: 32767,
    name: 'VINASAT-1 (Việt Nam · 132.0°E)',
    shortLabel: '🇻🇳 VINASAT-1',
    country: 'VN',
    operator: 'VNPT (Việt Nam)',
    role: 'vietnam',
    missionSummary: 'Vệ tinh viễn thông địa tĩnh đầu tiên của Việt Nam (băng tần C & Ku) phục vụ phủ sóng đảo xa và hàng hải.',
  },
  {
    noradId: 25544,
    name: 'ISS (ZARYA) — Trạm Vũ trụ Quốc tế',
    shortLabel: 'ISS',
    country: 'INTL',
    operator: 'NASA / Roscosmos / JAXA / ESA / CSA',
    role: 'space_station',
    missionSummary: 'Trạm vũ trụ có người lái trên quỹ đạo tầm thấp (LEO ~415 km), chu kỳ quay ~92.8 phút.',
  },
  {
    noradId: 48274,
    name: 'CSS Tiangong (Thiên Cung)',
    shortLabel: 'Tiangong',
    country: 'CN',
    operator: 'CMSA',
    role: 'space_station',
    missionSummary: 'Trạm vũ trụ có người lái Thiên Cung trên quỹ đạo tầm thấp (LEO ~390 km, góc nghiêng 41.5°).',
  },
  {
    noradId: 39634,
    name: 'Sentinel-1A (Radar SAR Hàng hải)',
    shortLabel: 'Sentinel-1A SAR',
    country: 'EU',
    operator: 'ESA Copernicus',
    role: 'sar_recon',
    missionSummary: 'Vệ tinh radar khẩu độ tổng hợp (C-band SAR) chụp xuyên mây ngày đêm, phát hiện tàu tối tắt AIS và tràn dầu.',
  },
  {
    noradId: 41727,
    name: 'Gaofen-3 (Radar SAR Biển)',
    shortLabel: 'Gaofen-3 SAR',
    country: 'CN',
    operator: 'CNSA / SOA',
    role: 'sar_recon',
    missionSummary: 'Vệ tinh radar C-band SAR độ phân giải mét chuyên giám sát hàng hải và vùng biển Châu Á.',
  },
  {
    noradId: 40697,
    name: 'Sentinel-2A (Quang học Đa phổ)',
    shortLabel: 'Sentinel-2A',
    country: 'EU',
    operator: 'ESA Copernicus',
    role: 'earth_obs',
    missionSummary: 'Vệ tinh quang học 13 kênh phổ độ phân giải 10m giám sát biến động đất đai, rừng, bồi đắp đảo và ven biển.',
  },
  {
    noradId: 49260,
    name: 'Landsat 9 (NASA / USGS)',
    shortLabel: 'Landsat 9',
    country: 'US',
    operator: 'NASA / USGS',
    role: 'earth_obs',
    missionSummary: 'Vệ tinh quan sát Trái Đất quang học & hồng ngoại nhiệt (OLI-2 / TIRS-2) chu kỳ chụp lặp 16 ngày.',
  },
  {
    noradId: 43013,
    name: 'NOAA-20 / JPSS-1 (VIIRS 375m)',
    shortLabel: 'NOAA-20 VIIRS',
    country: 'US',
    operator: 'NOAA / NASA',
    role: 'weather_geo',
    missionSummary: 'Vệ tinh cực mang cảm biến hồng ngoại VIIRS 375m phát hiện điểm nóng cháy rừng, tàu cá đêm và bão.',
  },
  {
    noradId: 41836,
    name: 'Himawari-9 (Khí tượng Địa tĩnh 140.7°E)',
    shortLabel: 'Himawari-9',
    country: 'JP',
    operator: 'JMA (Nhật Bản)',
    role: 'weather_geo',
    missionSummary: 'Vệ tinh khí tượng địa tĩnh quan sát toàn vùng Biển Đông & Tây Thái Bình Dương mỗi 10 phút.',
  },
];

export interface OrbitalGroundTrack {
  id: string;
  role: SatelliteMissionRole;
  isVietnam: boolean;
  /** Antimeridian-safe MultiLineString coordinates: [lon, lat][][] */
  segments: [number, number][][];
}

function normalizeLongitude(lonDeg: number): number {
  if (!Number.isFinite(lonDeg)) return 0;
  let lon = ((lonDeg + 180) % 360 + 360) % 360 - 180;
  if (lon === -180) lon = 180;
  return lon;
}

const satrecCache = new WeakMap<OrbitalOmmRecord, satellite.SatRec>();

function getSatrec(omm: OrbitalOmmRecord): satellite.SatRec {
  let rec = satrecCache.get(omm);
  if (!rec) {
    rec = satellite.json2satrec(omm as unknown as satellite.OMMJsonObject);
    satrecCache.set(omm, rec);
  }
  return rec;
}

function computeBearingDeg(lat1: number, lon1: number, lat2: number, lon2: number): number {
  const toRad = Math.PI / 180;
  const phi1 = lat1 * toRad;
  const phi2 = lat2 * toRad;
  const dLon = (lon2 - lon1) * toRad;
  const y = Math.sin(dLon) * Math.cos(phi2);
  const x = Math.cos(phi1) * Math.sin(phi2) - Math.sin(phi1) * Math.cos(phi2) * Math.cos(dLon);
  return ((Math.atan2(y, x) * 180) / Math.PI + 360) % 360;
}

function propagateSingleInstant(
  satrec: satellite.SatRec,
  atMs: number,
): { lat: number; lon: number; altitudeKm: number; speedKms: number } | null {
  const date = new Date(atMs);
  const pv = satellite.propagate(satrec, date);
  if (!pv || !pv.position || typeof pv.position === 'boolean') return null;

  const gmst = satellite.gstime(date);
  const geo = satellite.eciToGeodetic(pv.position, gmst);
  const lat = satellite.degreesLat(geo.latitude);
  const lon = normalizeLongitude(satellite.degreesLong(geo.longitude));
  const altitudeKm = geo.height;
  if (!Number.isFinite(lat) || !Number.isFinite(lon) || !Number.isFinite(altitudeKm)) return null;
  if (Math.abs(lat) > 90 || altitudeKm < 80 || altitudeKm > 60_000) return null;

  let speedKms = 0;
  if (pv.velocity && typeof pv.velocity !== 'boolean') {
    const { x, y, z } = pv.velocity;
    speedKms = Math.sqrt(x * x + y * y + z * z);
  }
  return { lat, lon, altitudeKm, speedKms: Number.isFinite(speedKms) ? speedKms : 0 };
}

function roleSeverity(role: SatelliteMissionRole): SeverityLevel {
  if (role === 'vietnam') return 'critical';
  if (role === 'sar_recon' || role === 'space_station') return 'high';
  return 'info';
}

export function isValidOmmRecord(raw: unknown): raw is OrbitalOmmRecord {
  if (!raw || typeof raw !== 'object') return false;
  const r = raw as Record<string, unknown>;
  return (
    typeof r.OBJECT_NAME === 'string' &&
    typeof r.EPOCH === 'string' &&
    Number.isFinite(Date.parse(r.EPOCH)) &&
    typeof r.NORAD_CAT_ID === 'number' &&
    Number.isFinite(r.NORAD_CAT_ID) &&
    typeof r.MEAN_MOTION === 'number' &&
    Number.isFinite(r.MEAN_MOTION) &&
    r.MEAN_MOTION > 0.5 &&
    r.MEAN_MOTION < 25 &&
    typeof r.ECCENTRICITY === 'number' &&
    Number.isFinite(r.ECCENTRICITY) &&
    r.ECCENTRICITY >= 0 &&
    r.ECCENTRICITY < 1 &&
    typeof r.INCLINATION === 'number' &&
    Number.isFinite(r.INCLINATION)
  );
}

export function propagateSatelliteFeature(
  entry: OrbitalSatelliteEntry,
  nowMs = Date.now(),
): GeoPointFeature | null {
  try {
    const satrec = getSatrec(entry.omm);
    const cur = propagateSingleInstant(satrec, nowMs);
    if (!cur) return null;

    const ahead = propagateSingleInstant(satrec, nowMs + 20_000);
    const heading = ahead ? Math.round(computeBearingDeg(cur.lat, cur.lon, ahead.lat, ahead.lon)) : 0;
    const periodMin = entry.omm.MEAN_MOTION > 0 ? Number((1440 / entry.omm.MEAN_MOTION).toFixed(1)) : 0;
    const isGeo = entry.omm.MEAN_MOTION < 1.5;

    return {
      id: `sat:${entry.noradId}`,
      layer: 'orbits',
      title: entry.name,
      subtitle: `${entry.operator} · Độ cao ${Math.round(cur.altitudeKm).toLocaleString('en-US')} km · ${cur.speedKms.toFixed(2)} km/s`,
      category: entry.role,
      severity: roleSeverity(entry.role),
      lat: Number(cur.lat.toFixed(4)),
      lon: Number(cur.lon.toFixed(4)),
      timestamp: nowMs,
      source: 'CelesTrak NORAD GP + SGP4 Realtime',
      url: `https://celestrak.org/NORAD/elements/gp.php?CATNR=${entry.noradId}&FORMAT=json`,
      heading,
      meta: {
        shortLabel: entry.shortLabel,
        noradId: entry.noradId,
        country: entry.country,
        operator: entry.operator,
        orbitRegime: isGeo ? 'GEO (Địa tĩnh ~35,786 km)' : 'LEO (Quỹ đạo tầm thấp)',
        altitudeKm: Math.round(cur.altitudeKm),
        velocityKms: Number(cur.speedKms.toFixed(2)),
        inclinationDeg: Number(entry.omm.INCLINATION.toFixed(2)),
        periodMinutes: periodMin,
        mission: entry.missionSummary,
        isVietnam: entry.country === 'VN' ? 1 : 0,
      },
    };
  } catch {
    return null;
  }
}

export function computeSatelliteGroundTrack(
  entry: OrbitalSatelliteEntry,
  nowMs = Date.now(),
  halfWindowMin = 44,
  stepMin = 2,
): OrbitalGroundTrack | null {
  // Geostationary satellites hover over a fixed longitude; ground-track lines are only meaningful for LEO/MEO
  if (entry.omm.MEAN_MOTION < 1.5) return null;

  try {
    const satrec = getSatrec(entry.omm);
    const safeStep = Number.isFinite(stepMin) && stepMin > 0 ? stepMin : 2;
    const safeHalfWindow = Number.isFinite(halfWindowMin) && halfWindowMin >= 0 ? halfWindowMin : 44;
    const segments: [number, number][][] = [];
    let currentSeg: [number, number][] = [];

    for (let offsetMin = -safeHalfWindow; offsetMin <= safeHalfWindow; offsetMin += safeStep) {
      const state = propagateSingleInstant(satrec, nowMs + offsetMin * 60_000);
      if (!state) continue;
      const pt: [number, number] = [Number(state.lon.toFixed(3)), Number(state.lat.toFixed(3))];

      if (currentSeg.length > 0) {
        const [prevLon, prevLat] = currentSeg[currentSeg.length - 1];
        // Split across the ±180° antimeridian with interpolated boundary latitude
        if (Math.abs(pt[0] - prevLon) > 170) {
          const borderLon = prevLon > 0 ? 180 : -180;
          const span = 360 - Math.abs(pt[0] - prevLon);
          const frac = span > 0 ? (180 - Math.abs(prevLon)) / span : 0.5;
          const borderLat = Number((prevLat + (pt[1] - prevLat) * frac).toFixed(3));
          currentSeg.push([borderLon, borderLat]);
          if (currentSeg.length >= 2) segments.push(currentSeg);
          currentSeg = [[-borderLon, borderLat], pt];
          continue;
        }
      }
      currentSeg.push(pt);
    }

    if (currentSeg.length >= 2) segments.push(currentSeg);
    if (segments.length === 0) return null;

    return {
      id: `orbit-track:${entry.noradId}`,
      role: entry.role,
      isVietnam: entry.country === 'VN',
      segments,
    };
  } catch {
    return null;
  }
}

export function propagateConstellation(
  snapshot: OrbitalSatelliteSnapshot | null | undefined,
  nowMs = Date.now(),
  includeTracks = true,
): { points: GeoPointFeature[]; tracks: OrbitalGroundTrack[] } {
  if (!snapshot || !Array.isArray(snapshot.satellites) || snapshot.satellites.length === 0) {
    return { points: [], tracks: [] };
  }

  const points: GeoPointFeature[] = [];
  const tracks: OrbitalGroundTrack[] = [];

  for (const entry of snapshot.satellites) {
    const pt = propagateSatelliteFeature(entry, nowMs);
    if (pt) points.push(pt);
    if (includeTracks) {
      const trk = computeSatelliteGroundTrack(entry, nowMs);
      if (trk) tracks.push(trk);
    }
  }

  return { points, tracks };
}
