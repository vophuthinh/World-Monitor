import { existsSync, mkdirSync, readFileSync, renameSync, writeFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import type { HptInfostealerHistoryPoint, HptInfostealerPosture } from '@shared/types';
import { sanitizeSourceError } from '../../cache/snapshot-store';
import { NAMED_APP_UA, fetchJsonWithTimeout } from '../../lib/http';
import { defangPhishingUrl } from '../tech/normalizers';
import { normalizeHudsonRockDomainPayload, stripUrlSecrets } from '../../lib/ioc-scanner';

export const HPT_INFOSTEALER_INTERVAL_MS = 12 * 3_600_000; // Polite 12h cadence (<= 2 calls/day)
const HPT_INFOSTEALER_RETRY_COOLDOWN_MS = 30 * 60_000;
const HPT_INFOSTEALER_HISTORY_MAX_DAYS = 90;
const HPT_HUDSONROCK_DOMAIN_URL =
  'https://cavalier.hudsonrock.com/api/json/v2/osint-tools/search-by-domain?domain=hpt.vn';

interface HptInfostealerDiskState {
  version: 1;
  lastFetchedAt: number;
  lastAttemptAt: number;
  initialToday?: HptInfostealerHistoryPoint;
  latest?: HptInfostealerPosture;
  history: HptInfostealerHistoryPoint[];
}

let memoryState: HptInfostealerDiskState | null = null;
let loadedCachePath: string | null = null;
let inFlightRefresh: Promise<HptInfostealerPosture | undefined> | null = null;
let tmpSeq = 0;

function resolveCachePath(): string | null {
  const explicit = process.env.HPT_INFOSTEALER_CACHE_PATH?.trim();
  if (explicit) return resolve(explicit);
  if (process.env.VITEST === 'true') return null;
  return resolve(process.cwd(), '.cache', 'hpt-infostealer.json');
}

export function resetHptInfostealerCacheForTest(): void {
  memoryState = null;
  loadedCachePath = null;
  inFlightRefresh = null;
}

function emptyState(): HptInfostealerDiskState {
  return {
    version: 1,
    lastFetchedAt: 0,
    lastAttemptAt: 0,
    history: [],
  };
}

// Files written before URL scrubbing may still hold query strings.
function scrubPosture(posture: HptInfostealerPosture): HptInfostealerPosture {
  const exposedUrls = (posture.exposedUrls ?? []).flatMap((hit) => {
    const url = stripUrlSecrets(hit.url);
    return url ? [{ ...hit, url, defangedUrl: defangPhishingUrl(url) }] : [];
  });
  return { ...posture, exposedUrls };
}

function loadState(cachePath: string | null): HptInfostealerDiskState {
  if (memoryState && loadedCachePath === cachePath) {
    return memoryState;
  }
  if (cachePath && existsSync(cachePath)) {
    try {
      const parsed = JSON.parse(readFileSync(cachePath, 'utf8')) as Partial<HptInfostealerDiskState>;
      if (parsed && typeof parsed === 'object') {
        memoryState = {
          version: 1,
          lastFetchedAt: Math.max(0, Number(parsed.lastFetchedAt) || 0),
          lastAttemptAt: Math.max(0, Number(parsed.lastAttemptAt) || 0),
          ...(parsed.initialToday && typeof parsed.initialToday === 'object'
            ? { initialToday: parsed.initialToday }
            : {}),
          ...(parsed.latest && typeof parsed.latest === 'object' ? { latest: scrubPosture(parsed.latest) } : {}),
          history: Array.isArray(parsed.history) ? parsed.history.slice(-HPT_INFOSTEALER_HISTORY_MAX_DAYS) : [],
        };
        loadedCachePath = cachePath;
        return memoryState;
      }
    } catch {
      // Ignore damaged cache file and rebuild cleanly on next poll
    }
  }
  memoryState = emptyState();
  loadedCachePath = cachePath;
  return memoryState;
}

function saveState(cachePath: string | null, state: HptInfostealerDiskState): void {
  if (!cachePath) return;
  try {
    mkdirSync(dirname(cachePath), { recursive: true });
    const tmp = `${cachePath}.${process.pid}.${Date.now()}.${++tmpSeq}.tmp`;
    writeFileSync(tmp, JSON.stringify(state), 'utf8');
    renameSync(tmp, cachePath);
  } catch (err) {
    console.warn(`[hpt] Cannot persist hpt-infostealer.json: ${sanitizeSourceError(err)}`);
  }
}

/**
 * Queries HudsonRock Cavalier for `hpt.vn` at most once every 12 hours, persists 90-day daily
 * history in `.cache/hpt-infostealer.json`, and computes longitudinal delta vs the latest prior
 * day's baseline so new corporate credential exposures surface immediately in Tab HPT.
 */
export async function refreshHptInfostealerPosture(
  now = Date.now(),
  previous?: HptInfostealerPosture,
): Promise<HptInfostealerPosture | undefined> {
  const cachePath = resolveCachePath();
  const state = loadState(cachePath);
  const baselineLatest = state.latest ?? previous;

  if (
    baselineLatest &&
    state.lastFetchedAt > 0 &&
    now - state.lastFetchedAt < HPT_INFOSTEALER_INTERVAL_MS
  ) {
    return baselineLatest;
  }

  if (
    cachePath &&
    state.lastAttemptAt > 0 &&
    state.lastAttemptAt > state.lastFetchedAt &&
    now - state.lastAttemptAt < HPT_INFOSTEALER_RETRY_COOLDOWN_MS
  ) {
    return baselineLatest ? { ...baselineLatest, retained: true } : undefined;
  }

  if (inFlightRefresh) return inFlightRefresh;

  inFlightRefresh = (async () => {
    state.lastAttemptAt = now;
    try {
      const raw = await fetchJsonWithTimeout<unknown>(HPT_HUDSONROCK_DOMAIN_URL, {
        timeoutMs: 5_000,
        retries: 0,
        userAgent: NAMED_APP_UA,
      });
      const parsed = normalizeHudsonRockDomainPayload(raw);
      if (!parsed) {
        throw new Error('Malformed HudsonRock domain response for hpt.vn');
      }

      const dateKey = new Date(now).toISOString().slice(0, 10);
      const todayPoint: HptInfostealerHistoryPoint = {
        observedAt: now,
        dateKey,
        total: parsed.total,
        employees: parsed.employees,
        users: parsed.users,
        thirdParties: parsed.thirdParties,
      };

      const priorDays = state.history
        .filter((h) => h && typeof h.dateKey === 'string' && h.dateKey < dateKey)
        .sort((a, b) => a.dateKey.localeCompare(b.dateKey));
      const priorDayBaseline = priorDays.length > 0 ? priorDays[priorDays.length - 1] : undefined;

      let deltaTotal = 0;
      let deltaEmployees = 0;
      let baselineDateKey: string | undefined;

      if (priorDayBaseline) {
        deltaTotal = parsed.total - priorDayBaseline.total;
        deltaEmployees = parsed.employees - priorDayBaseline.employees;
        baselineDateKey = priorDayBaseline.dateKey;
      } else if (state.initialToday && state.initialToday.dateKey === dateKey) {
        deltaTotal = parsed.total - state.initialToday.total;
        deltaEmployees = parsed.employees - state.initialToday.employees;
        if (deltaTotal !== 0 || deltaEmployees !== 0) {
          baselineDateKey = state.initialToday.dateKey;
        }
      } else {
        state.initialToday = todayPoint;
      }

      const nextHistory = [
        ...state.history.filter((h) => h && typeof h.dateKey === 'string' && h.dateKey !== dateKey),
        todayPoint,
      ]
        .sort((a, b) => a.dateKey.localeCompare(b.dateKey))
        .slice(-HPT_INFOSTEALER_HISTORY_MAX_DAYS);

      const posture: HptInfostealerPosture = {
        domain: 'hpt.vn',
        total: parsed.total,
        employees: parsed.employees,
        users: parsed.users,
        thirdParties: parsed.thirdParties,
        deltaTotal,
        deltaEmployees,
        ...(baselineDateKey ? { baselineDateKey } : {}),
        exposedUrls: parsed.urls,
        history: nextHistory,
        updatedAt: now,
      };

      state.lastFetchedAt = now;
      state.history = nextHistory;
      state.latest = posture;
      saveState(cachePath, state);
      return posture;
    } catch {
      saveState(cachePath, state);
      return baselineLatest ? { ...baselineLatest, retained: true } : undefined;
    } finally {
      inFlightRefresh = null;
    }
  })();

  return inFlightRefresh;
}
