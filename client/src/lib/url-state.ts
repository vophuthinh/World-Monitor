import type { RightTabId } from '../components/right-panel/shared';

const VALID_TABS = new Set<RightTabId>(['intel', 'techCyber', 'news', 'policy', 'markets', 'hpt']);

export interface UrlViewState {
  tab?: RightTabId;
}

export function parseUrlViewHash(rawHash: string): UrlViewState {
  const cleaned = rawHash.startsWith('#') ? rawHash.slice(1) : rawHash;
  if (!cleaned) return {};
  const tab = new URLSearchParams(cleaned).get('tab') as RightTabId | null;
  return tab && VALID_TABS.has(tab) ? { tab } : {};
}

export function serializeUrlViewHash(state: UrlViewState): string {
  return state.tab && state.tab !== 'intel' ? `#tab=${state.tab}` : '';
}

export function buildShareableViewUrl(state: UrlViewState): string {
  if (typeof window === 'undefined') return serializeUrlViewHash(state);
  const base = `${window.location.origin}${window.location.pathname}${window.location.search}`;
  return `${base}${serializeUrlViewHash(state)}`;
}
