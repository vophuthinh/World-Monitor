import { CURATED_SATELLITE_SPECS, isValidOmmRecord } from '@shared/orbital';
import type { OrbitalOmmRecord, OrbitalSatelliteEntry, OrbitalSatelliteSnapshot } from '@shared/types';
import { NAMED_APP_UA, fetchJsonWithTimeout } from '../lib/http';

// Query 4 standard CelesTrak GP groups once every 2 hours (CelesTrak best practice: GP elements update ~3x/day)
const CELESTRAK_GROUP_URLS: readonly string[] = [
  'https://celestrak.org/NORAD/elements/gp.php?GROUP=stations&FORMAT=json',
  'https://celestrak.org/NORAD/elements/gp.php?GROUP=resource&FORMAT=json',
  'https://celestrak.org/NORAD/elements/gp.php?GROUP=weather&FORMAT=json',
  'https://celestrak.org/NORAD/elements/gp.php?NAME=VINASAT&FORMAT=json',
];

export function normalizeCelesTrakCatalog(
  payloads: readonly unknown[],
  now = Date.now(),
): OrbitalSatelliteSnapshot {
  const byNorad = new Map<number, OrbitalOmmRecord>();

  for (const rawList of payloads) {
    if (!Array.isArray(rawList)) continue;
    for (const row of rawList) {
      if (isValidOmmRecord(row)) {
        byNorad.set(row.NORAD_CAT_ID, row);
      }
    }
  }

  const satellites: OrbitalSatelliteEntry[] = [];
  for (const spec of CURATED_SATELLITE_SPECS) {
    const omm = byNorad.get(spec.noradId);
    if (!omm) continue;
    satellites.push({
      noradId: spec.noradId,
      name: spec.name,
      shortLabel: spec.shortLabel,
      country: spec.country,
      operator: spec.operator,
      role: spec.role,
      missionSummary: spec.missionSummary,
      omm,
    });
  }

  return {
    satellites,
    updatedAt: now,
  };
}

export async function fetchOrbitalSatellites(): Promise<OrbitalSatelliteSnapshot> {
  const now = Date.now();
  const settled = await Promise.allSettled(
    CELESTRAK_GROUP_URLS.map((url) =>
      fetchJsonWithTimeout<unknown>(url, {
        timeoutMs: 9_000,
        retries: 0,
        userAgent: NAMED_APP_UA,
      }),
    ),
  );

  const payloads: unknown[] = [];
  for (const res of settled) {
    if (res.status === 'fulfilled') payloads.push(res.value);
  }

  const snapshot = normalizeCelesTrakCatalog(payloads, now);
  if (snapshot.satellites.length === 0) {
    // Keep each request's reason: without it a block, a timeout and an empty list look the same.
    const reasons = settled.map((res) => {
      if (res.status === 'rejected') return String(res.reason?.message ?? res.reason);
      return Array.isArray(res.value) ? 'no match' : 'not a list';
    });
    throw new Error(`CelesTrak GP JSON returned zero matching strategic satellites (${reasons.join('; ')})`);
  }
  return snapshot;
}
