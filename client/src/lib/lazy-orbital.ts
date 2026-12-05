type OrbitalModule = typeof import('@shared/orbital');

let cachedOrbitalModule: OrbitalModule | null = null;
let loadingOrbitalPromise: Promise<OrbitalModule> | null = null;

export function getCachedOrbitalModule(): OrbitalModule | null {
  return cachedOrbitalModule;
}

/**
 * Dynamically imports `@shared/orbital` (`satellite.js` SGP4 engine) only when
 * the `orbits` map layer is toggled on or an active search queries live satellites.
 */
export function ensureOrbitalModule(): Promise<OrbitalModule> {
  if (cachedOrbitalModule) {
    return Promise.resolve(cachedOrbitalModule);
  }
  if (!loadingOrbitalPromise) {
    loadingOrbitalPromise = import('@shared/orbital').then((mod) => {
      cachedOrbitalModule = mod;
      return mod;
    });
  }
  return loadingOrbitalPromise;
}
