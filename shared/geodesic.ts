export const KM_PER_NAUTICAL_MILE = 1.852;
const EARTH_RADIUS_KM = 6371.0088;
const DEG_TO_RAD = Math.PI / 180;
const RAD_TO_DEG = 180 / Math.PI;

export interface GeodesicWaypoint {
  lat: number;
  lon: number;
  label?: string;
  /** Optional real-time speed in knots when clicked on an AIS vessel */
  speedKt?: number;
}

export interface GeodesicLeg {
  from: GeodesicWaypoint;
  to: GeodesicWaypoint;
  distanceKm: number;
  distanceNm: number;
  bearingDeg: number;
  compassVi: string;
  arcCoords: Array<[number, number]>;
  midpoint: [number, number];
}

export interface GeodesicEtaRow {
  id: string;
  label: string;
  speedLabel: string;
  hours: number;
  formatted: string;
}

export interface GeodesicMeasurement {
  waypoints: GeodesicWaypoint[];
  legs: GeodesicLeg[];
  totalKm: number;
  totalNm: number;
  lastBearingDeg: number;
  lastCompassVi: string;
  etas: GeodesicEtaRow[];
}

export interface StrategicRangeAnchor {
  id: string;
  name: string;
  lat: number;
  lon: number;
}

export const STRATEGIC_RANGE_ANCHORS: readonly StrategicRangeAnchor[] = [
  { id: 'hoang-sa', name: 'QĐ. Hoàng Sa', lat: 16.53, lon: 111.62 },
  { id: 'truong-sa', name: 'QĐ. Trường Sa', lat: 8.64, lon: 111.92 },
  { id: 'da-nang', name: 'Đà Nẵng', lat: 16.0544, lon: 108.2022 },
  { id: 'cam-ranh', name: 'Cam Ranh', lat: 11.894, lon: 109.218 },
  { id: 'phu-quoc', name: 'Đảo Phú Quốc', lat: 10.227, lon: 103.963 },
  { id: 'bach-long-vi', name: 'Bạch Long Vĩ', lat: 20.133, lon: 107.721 },
];

export function bearingToCompassVi(deg: number): string {
  const dirs = ['B', 'ĐB', 'Đ', 'ĐN', 'N', 'TN', 'T', 'TB'];
  const norm = ((deg % 360) + 360) % 360;
  return dirs[Math.round(norm / 45) % 8];
}

export function haversineDistanceKm(lat1: number, lon1: number, lat2: number, lon2: number): number {
  const dLat = (lat2 - lat1) * DEG_TO_RAD;
  const dLon = (lon2 - lon1) * DEG_TO_RAD;
  const rLat1 = lat1 * DEG_TO_RAD;
  const rLat2 = lat2 * DEG_TO_RAD;
  const a =
    Math.sin(dLat / 2) ** 2 +
    Math.cos(rLat1) * Math.cos(rLat2) * Math.sin(dLon / 2) ** 2;
  return EARTH_RADIUS_KM * 2 * Math.atan2(Math.sqrt(a), Math.sqrt(Math.max(0, 1 - a)));
}

export function initialBearingDeg(lat1: number, lon1: number, lat2: number, lon2: number): number {
  const phi1 = lat1 * DEG_TO_RAD;
  const phi2 = lat2 * DEG_TO_RAD;
  const dLambda = (lon2 - lon1) * DEG_TO_RAD;
  const y = Math.sin(dLambda) * Math.cos(phi2);
  const x = Math.cos(phi1) * Math.sin(phi2) - Math.sin(phi1) * Math.cos(phi2) * Math.cos(dLambda);
  return ((Math.atan2(y, x) * RAD_TO_DEG) + 360) % 360;
}

/** Unwraps consecutive longitudes so LineString/Polygon rings cross ±180° without horizontal world-wrap artifacts. */
function unwrapLongitudes(coords: Array<[number, number]>): Array<[number, number]> {
  if (coords.length < 2) return coords;
  const out: Array<[number, number]> = [coords[0]];
  for (let i = 1; i < coords.length; i += 1) {
    let [lon, lat] = coords[i];
    const prevLon = out[i - 1][0];
    if (Number.isFinite(lon) && Number.isFinite(prevLon)) {
      const diff = lon - prevLon;
      if (Math.abs(diff) > 180) {
        lon -= Math.round(diff / 360) * 360;
      }
    }
    out.push([Number(lon.toFixed(5)), lat]);
  }
  return out;
}

/** Spherical linear interpolation (slerp) along the great circle between two coordinates. */
export function computeGreatCircleArc(
  lat1: number,
  lon1: number,
  lat2: number,
  lon2: number,
  segments = 32,
): Array<[number, number]> {
  const phi1 = lat1 * DEG_TO_RAD;
  const lam1 = lon1 * DEG_TO_RAD;
  const phi2 = lat2 * DEG_TO_RAD;
  const lam2 = lon2 * DEG_TO_RAD;

  const x1 = Math.cos(phi1) * Math.cos(lam1);
  const y1 = Math.cos(phi1) * Math.sin(lam1);
  const z1 = Math.sin(phi1);

  const x2 = Math.cos(phi2) * Math.cos(lam2);
  const y2 = Math.cos(phi2) * Math.sin(lam2);
  const z2 = Math.sin(phi2);

  const dot = Math.max(-1, Math.min(1, x1 * x2 + y1 * y2 + z1 * z2));
  const omega = Math.acos(dot);
  if (omega < 1e-6) {
    return [
      [lon1, lat1],
      [lon2, lat2],
    ];
  }

  const steps = Math.max(2, segments);
  // Near-antipodal points (omega ≈ π) collapse chord slerp through Earth's center [0,0,0]; route over meridian.
  if (Math.PI - omega < 1e-4) {
    const totalKm = omega * EARTH_RADIUS_KM;
    const bearing = initialBearingDeg(lat1, lon1, lat2, lon2);
    const fallbackBearing = Number.isFinite(bearing) ? bearing : 0;
    const pts: Array<[number, number]> = [];
    for (let i = 0; i <= steps; i += 1) {
      pts.push(destinationPoint(lat1, lon1, fallbackBearing, (i / steps) * totalKm));
    }
    return unwrapLongitudes(pts);
  }

  const sinOmega = Math.sin(omega);
  const pts: Array<[number, number]> = [];
  for (let i = 0; i <= steps; i += 1) {
    const f = i / steps;
    const a = Math.sin((1 - f) * omega) / sinOmega;
    const b = Math.sin(f * omega) / sinOmega;
    const x = a * x1 + b * x2;
    const y = a * y1 + b * y2;
    const z = a * z1 + b * z2;
    const lat = Math.atan2(z, Math.sqrt(x * x + y * y)) * RAD_TO_DEG;
    const lon = Math.atan2(y, x) * RAD_TO_DEG;
    pts.push([Number(lon.toFixed(5)), Number(lat.toFixed(5))]);
  }
  return unwrapLongitudes(pts);
}

export function formatEtaDurationVi(hours: number): string {
  if (!Number.isFinite(hours) || hours <= 0) return '0p';
  const totalMinutes = Math.max(1, Math.round(hours * 60));
  if (totalMinutes < 60) return `${totalMinutes} phút`;
  const totalHours = Math.floor(totalMinutes / 60);
  const mins = totalMinutes % 60;
  if (totalHours >= 48) {
    const days = Math.floor(totalHours / 24);
    const remH = totalHours % 24;
    return remH > 0 ? `${days} ngày ${remH}h` : `${days} ngày`;
  }
  return mins > 0 ? `${totalHours}h ${mins}p` : `${totalHours}h`;
}

export function measureGeodesicPath(waypoints: readonly GeodesicWaypoint[]): GeodesicMeasurement {
  const legs: GeodesicLeg[] = [];
  let totalKm = 0;

  for (let i = 1; i < waypoints.length; i += 1) {
    const from = waypoints[i - 1];
    const to = waypoints[i];
    const distanceKm = haversineDistanceKm(from.lat, from.lon, to.lat, to.lon);
    const distanceNm = distanceKm / KM_PER_NAUTICAL_MILE;
    const bearingDeg = initialBearingDeg(from.lat, from.lon, to.lat, to.lon);
    const arcCoords = computeGreatCircleArc(from.lat, from.lon, to.lat, to.lon, 28);
    const midpoint = arcCoords[Math.floor(arcCoords.length / 2)] ?? [(from.lon + to.lon) / 2, (from.lat + to.lat) / 2];

    totalKm += distanceKm;
    legs.push({
      from,
      to,
      distanceKm: Number(distanceKm.toFixed(1)),
      distanceNm: Number(distanceNm.toFixed(1)),
      bearingDeg: Math.round(bearingDeg),
      compassVi: bearingToCompassVi(bearingDeg),
      arcCoords,
      midpoint,
    });
  }

  const totalNm = totalKm / KM_PER_NAUTICAL_MILE;
  const lastLeg = legs.at(-1);

  const profiles: Array<{ id: string; label: string; speedKmh: number; speedLabel: string }> = [
    { id: 'cargo-14kt', label: 'Tàu hàng / Vận tải biển', speedKmh: 14 * KM_PER_NAUTICAL_MILE, speedLabel: '14 kn' },
    { id: 'tanker-18kt', label: 'Tàu Container nhanh', speedKmh: 18 * KM_PER_NAUTICAL_MILE, speedLabel: '18 kn' },
    { id: 'patrol-28kt', label: 'Tàu cứu hộ / Cao tốc', speedKmh: 28 * KM_PER_NAUTICAL_MILE, speedLabel: '28 kn' },
    { id: 'storm-20kmh', label: 'Bão nhiệt đới di chuyển', speedKmh: 20, speedLabel: '20 km/h' },
  ];

  // Prepend live target speed ETA when one of the waypoints came from an AIS ship
  const liveSpeedKt = waypoints.findLast((w) => typeof w.speedKt === 'number' && w.speedKt > 1)?.speedKt;
  if (liveSpeedKt && liveSpeedKt > 1) {
    profiles.unshift({
      id: 'live-target',
      label: 'Tốc độ thực mục tiêu',
      speedKmh: liveSpeedKt * KM_PER_NAUTICAL_MILE,
      speedLabel: `${Math.round(liveSpeedKt)} kn`,
    });
  }

  const etas: GeodesicEtaRow[] =
    totalKm > 0
      ? profiles.map((p) => {
          const hours = totalKm / p.speedKmh;
          return {
            id: p.id,
            label: p.label,
            speedLabel: p.speedLabel,
            hours: Number(hours.toFixed(2)),
            formatted: formatEtaDurationVi(hours),
          };
        })
      : [];

  return {
    waypoints: [...waypoints],
    legs,
    totalKm: Number(totalKm.toFixed(1)),
    totalNm: Number(totalNm.toFixed(1)),
    lastBearingDeg: lastLeg?.bearingDeg ?? 0,
    lastCompassVi: lastLeg?.compassVi ?? 'B',
    etas,
  };
}

/** Destination point given start lat/lon, bearing (deg), and distance (km) on a sphere. */
export function destinationPoint(
  lat: number,
  lon: number,
  bearingDeg: number,
  distanceKm: number,
): [number, number] {
  const delta = distanceKm / EARTH_RADIUS_KM;
  const theta = bearingDeg * DEG_TO_RAD;
  const phi1 = lat * DEG_TO_RAD;
  const lam1 = lon * DEG_TO_RAD;

  const sinPhi2 = Math.sin(phi1) * Math.cos(delta) + Math.cos(phi1) * Math.sin(delta) * Math.cos(theta);
  const phi2 = Math.asin(Math.max(-1, Math.min(1, sinPhi2)));
  const y = Math.sin(theta) * Math.sin(delta) * Math.cos(phi1);
  const x = Math.cos(delta) - Math.sin(phi1) * Math.sin(phi2);
  const lam2 = lam1 + Math.atan2(y, x);
  const normLon = ((((lam2 * RAD_TO_DEG) + 540) % 360) - 180);
  return [Number(normLon.toFixed(5)), Number((phi2 * RAD_TO_DEG).toFixed(5))];
}

/** Closed geodesic circle ring around (lat, lon) for a given radius in nautical miles (`12` or `200`). */
export function buildGeodesicCircleRing(
  lat: number,
  lon: number,
  radiusNm: number,
  steps = 72,
): Array<[number, number]> {
  const radiusKm = radiusNm * KM_PER_NAUTICAL_MILE;
  const ring: Array<[number, number]> = [];
  for (let i = 0; i <= steps; i += 1) {
    const bearing = (i / steps) * 360;
    ring.push(destinationPoint(lat, lon, bearing, radiusKm));
  }
  return unwrapLongitudes(ring);
}
