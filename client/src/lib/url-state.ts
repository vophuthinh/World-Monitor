import type { RightTabId } from '../components/right-panel/shared';

const VALID_TABS = new Set<RightTabId>(['intel', 'techCyber', 'news', 'policy', 'markets', 'hpt']);

export interface UrlViewState {
  lat?: number;
  lon?: number;
  zoom?: number;
  tab?: RightTabId;
  globe?: boolean;
}

export function parseUrlViewHash(rawHash: string): UrlViewState {
  const cleaned = rawHash.startsWith('#') ? rawHash.slice(1) : rawHash;
  if (!cleaned) return {};
  const params = new URLSearchParams(cleaned);
  const out: UrlViewState = {};

  const lat = Number(params.get('lat'));
  const lon = Number(params.get('lon'));
  const zoom = Number(params.get('z'));
  if (
    params.has('lat') &&
    params.has('lon') &&
    Number.isFinite(lat) &&
    lat >= -85 &&
    lat <= 85 &&
    Number.isFinite(lon) &&
    lon >= -180 &&
    lon <= 180
  ) {
    out.lat = lat;
    out.lon = lon;
    out.zoom = Number.isFinite(zoom) && zoom >= 1 && zoom <= 18 ? zoom : 6;
  }

  const tab = params.get('tab') as RightTabId | null;
  if (tab && VALID_TABS.has(tab)) {
    out.tab = tab;
  }

  if (params.get('globe') === '1') {
    out.globe = true;
  }

  return out;
}

export function serializeUrlViewHash(state: UrlViewState): string {
  const params = new URLSearchParams();
  if (
    state.lat !== undefined &&
    state.lon !== undefined &&
    Number.isFinite(state.lat) &&
    Number.isFinite(state.lon)
  ) {
    params.set('lat', state.lat.toFixed(3));
    params.set('lon', state.lon.toFixed(3));
    if (state.zoom !== undefined && Number.isFinite(state.zoom)) {
      params.set('z', state.zoom.toFixed(1));
    }
  }
  if (state.tab && state.tab !== 'intel') {
    params.set('tab', state.tab);
  }
  if (state.globe) {
    params.set('globe', '1');
  }
  const str = params.toString();
  return str ? `#${str}` : '';
}

export function buildShareableViewUrl(state: UrlViewState): string {
  if (typeof window === 'undefined') return serializeUrlViewHash(state);
  const base = `${window.location.origin}${window.location.pathname}${window.location.search}`;
  return `${base}${serializeUrlViewHash(state)}`;
}
