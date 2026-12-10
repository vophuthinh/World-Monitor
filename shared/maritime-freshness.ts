import type { GeoPointFeature } from './types';

const MAX_FUTURE_SKEW_MS = 120_000;
const MAX_VESSEL_AGE_MS = 30 * 60_000;

export function filterFreshVessels(vessels: readonly GeoPointFeature[], now: number): GeoPointFeature[] {
  return vessels.filter(
    (v) =>
      Number.isFinite(v.timestamp) &&
      v.timestamp > 0 &&
      v.timestamp <= now + MAX_FUTURE_SKEW_MS &&
      now - v.timestamp <= MAX_VESSEL_AGE_MS,
  );
}

export function resolveFreshVessels(
  cached: readonly GeoPointFeature[],
  now: number,
  live?: readonly GeoPointFeature[],
): GeoPointFeature[] {
  const freshLive = live ? filterFreshVessels(live, now) : [];
  return freshLive.length > 0 ? freshLive : filterFreshVessels(cached, now);
}
