import { existsSync, mkdirSync, readFileSync, renameSync, writeFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import type { HptCompanyItem } from '@shared/types';
import { DEFAULT_BROWSER_UA, fetchJsonWithTimeout } from '../../lib/http';
import { HPT_FALSE_POSITIVE_NOISE_RE, isHptSelfSocialPost } from './config';
import {
  clampSocialPostTitle,
  parseApifyFacebookPostsJson,
  parseApifyLinkedinPostsJson,
} from './sources';

// Throttled to 1 Actor run per 12h (1 Facebook + 1 LinkedIn per 24h, max 8 items/run, hard-capped at $0.04/run)
// Keeps monthly usage safely around ~$0.60–$1.50/month inside Apify's $5.00 Free plan credit.
export const APIFY_MIN_INTERVAL_MS = 12 * 3_600_000;
export const APIFY_FRESH_WINDOW_MS = 15 * 60_000;

const APIFY_MAX_RESULTS_PER_RUN = 8;
const APIFY_MAX_CHARGE_USD = '0.04';
const APIFY_SYNC_TIMEOUT_SEC = 55;
const APIFY_HTTP_TIMEOUT_MS = 65_000;
const APIFY_RETENTION_WINDOW_MS = 30 * 86_400_000;

interface ApifyDiskCacheState {
  lastAttemptAt: number;
  nextSlot: number;
  slots: Record<string, HptCompanyItem[]>;
  slotFetchedAt: Record<string, number>;
}

export interface ApifyOptionalSocialResult {
  items: HptCompanyItem[];
  freshItems: HptCompanyItem[];
}

interface ApifySlotDefinition {
  label: string;
  actorId: string;
  buildBody: (now: number) => Record<string, unknown>;
  parse: (payload: unknown, fallbackNow?: number) => HptCompanyItem[];
}

const APIFY_SLOTS: readonly ApifySlotDefinition[] = [
  {
    label: 'Facebook',
    actorId: 'scraper_one~facebook-posts-search',
    // Omit searchType:'latest' (which does broad OR matching on Facebook) so default relevance ('top') matches 'Tin học HPT' within the 30-day window
    buildBody: (now) => ({
      query: 'Tin học HPT',
      resultsCount: APIFY_MAX_RESULTS_PER_RUN,
      startDate: new Date(now - APIFY_RETENTION_WINDOW_MS).toISOString().slice(0, 10),
    }),
    parse: parseApifyFacebookPostsJson,
  },
  {
    label: 'LinkedIn',
    actorId: 'harvestapi~linkedin-post-search',
    buildBody: () => ({
      searchQueries: ['"Công nghệ Tin học HPT"', '"HPT Cyber Security"'],
      maxPosts: Math.floor(APIFY_MAX_RESULTS_PER_RUN / 2),
      postedLimit: 'month',
      sortBy: 'date',
    }),
    parse: parseApifyLinkedinPostsJson,
  },
];

let apifyCacheState: ApifyDiskCacheState | null = null;
let apifyCachePathLoaded: string | null = null;
let inFlightPromise: Promise<ApifyOptionalSocialResult> | null = null;

function resolveApifyCachePath(): string {
  return resolve(process.cwd(), '.cache', 'apify-hpt.json');
}

export function resetApifySocialCacheForTest(): void {
  apifyCacheState = null;
  apifyCachePathLoaded = null;
  inFlightPromise = null;
}

function sanitizeSlotCursor(raw: unknown): number {
  const n = Math.trunc(Number(raw) || 0);
  return n >= 0 ? n : 0;
}

function loadApifyCacheState(): ApifyDiskCacheState {
  const cachePath = resolveApifyCachePath();
  if (apifyCacheState && apifyCachePathLoaded === cachePath) {
    return apifyCacheState;
  }
  try {
    if (existsSync(cachePath)) {
      const parsed = JSON.parse(readFileSync(cachePath, 'utf8')) as Partial<ApifyDiskCacheState>;
      if (parsed && typeof parsed === 'object') {
        apifyCacheState = {
          lastAttemptAt: Math.max(0, Number(parsed.lastAttemptAt) || 0),
          nextSlot: sanitizeSlotCursor(parsed.nextSlot),
          slots: parsed.slots && typeof parsed.slots === 'object' ? parsed.slots : {},
          slotFetchedAt:
            parsed.slotFetchedAt && typeof parsed.slotFetchedAt === 'object' ? parsed.slotFetchedAt : {},
        };
        apifyCachePathLoaded = cachePath;
        return apifyCacheState;
      }
    }
  } catch {
    // Ignore corrupted cache file
  }
  apifyCacheState = { lastAttemptAt: 0, nextSlot: 0, slots: {}, slotFetchedAt: {} };
  apifyCachePathLoaded = cachePath;
  return apifyCacheState;
}

let tmpSeq = 0;

function saveApifyCacheState(state: ApifyDiskCacheState): void {
  const cachePath = resolveApifyCachePath();
  try {
    mkdirSync(dirname(cachePath), { recursive: true });
    const tmp = `${cachePath}.${process.pid}.${Date.now()}.${++tmpSeq}.tmp`;
    writeFileSync(tmp, JSON.stringify(state), 'utf8');
    renameSync(tmp, cachePath);
  } catch (error) {
    console.warn(
      '[hpt] Cannot persist Apify throttle state:',
      error instanceof Error ? error.message : String(error),
    );
  }
}

function flattenApifySlots(state: ApifyDiskCacheState, now: number, freshOnly = false): HptCompanyItem[] {
  const out: HptCompanyItem[] = [];
  for (const [slot, list] of Object.entries(state.slots)) {
    const fetchedAt = state.slotFetchedAt[slot] ?? 0;
    if (fetchedAt <= 0 || now - fetchedAt > APIFY_RETENTION_WINDOW_MS) {
      continue;
    }
    if (freshOnly && now - fetchedAt > APIFY_FRESH_WINDOW_MS) {
      continue;
    }
    if (!Array.isArray(list)) continue;
    for (const item of list) {
      if (
        !item ||
        typeof item.url !== 'string' ||
        item.url.toLowerCase().includes('hpt.vn') ||
        HPT_FALSE_POSITIVE_NOISE_RE.test(`${item.title} ${item.url}`) ||
        isHptSelfSocialPost(item.url, item.title, '', item.source)
      ) {
        continue;
      }
      const isUndated = item.dateLabel === 'Không rõ ngày';
      const publishedAt = isUndated
        ? Math.max(item.publishedAt, now - APIFY_RETENTION_WINDOW_MS)
        : item.publishedAt;
      if (!isUndated && now - publishedAt > APIFY_RETENTION_WINDOW_MS) {
        continue;
      }
      const clampedTitle = clampSocialPostTitle(item.title, 160);
      if (publishedAt === item.publishedAt && clampedTitle === item.title) {
        out.push(item);
      } else {
        out.push({ ...item, title: clampedTitle, publishedAt });
      }
    }
  }
  return out;
}

function buildResult(state: ApifyDiskCacheState, now: number): ApifyOptionalSocialResult {
  return {
    items: flattenApifySlots(state, now, false),
    freshItems: flattenApifySlots(state, now, true),
  };
}

export async function refreshApifySocialMentions(now = Date.now()): Promise<ApifyOptionalSocialResult> {
  const token = process.env.APIFY_API_TOKEN?.trim();
  if (!token) return { items: [], freshItems: [] };
  if (inFlightPromise) return inFlightPromise;

  const state = loadApifyCacheState();
  if (state.lastAttemptAt > 0 && now - state.lastAttemptAt < APIFY_MIN_INTERVAL_MS) {
    return buildResult(state, now);
  }

  const len = APIFY_SLOTS.length;
  const slotIdx = ((sanitizeSlotCursor(state.nextSlot) % len) + len) % len;
  const slotDef = APIFY_SLOTS[slotIdx];
  state.lastAttemptAt = now;
  state.nextSlot = (slotIdx + 1) % len;
  saveApifyCacheState(state);

  const url = `https://api.apify.com/v2/acts/${slotDef.actorId}/run-sync-get-dataset-items?timeout=${APIFY_SYNC_TIMEOUT_SEC}&maxTotalChargeUsd=${APIFY_MAX_CHARGE_USD}&format=json&clean=true`;

  inFlightPromise = (async () => {
    try {
      const payload = await fetchJsonWithTimeout<unknown>(url, {
        method: 'POST',
        body: JSON.stringify(slotDef.buildBody(now)),
        timeoutMs: APIFY_HTTP_TIMEOUT_MS,
        retries: 0,
        userAgent: DEFAULT_BROWSER_UA,
        headers: {
          Authorization: `Bearer ${token}`,
          'Content-Type': 'application/json',
        },
      });
      if (!Array.isArray(payload)) {
        throw new Error('Apify returned non-array dataset payload');
      }
      const doneAt = Date.now();
      const parsed = slotDef.parse(payload, doneAt);
      state.slots[String(slotIdx)] = parsed;
      state.slotFetchedAt[String(slotIdx)] = doneAt;
      saveApifyCacheState(state);
      return buildResult(state, doneAt);
    } catch (error) {
      console.warn(
        `[hpt] Apify ${slotDef.label} search failed:`,
        error instanceof Error ? error.message : String(error),
      );
      return buildResult(state, Date.now());
    } finally {
      inFlightPromise = null;
    }
  })();

  return inFlightPromise;
}

/**
 * Non-blocking read for the HPT collector: returns disk-cached social mentions immediately
 * and triggers a background Apify run only when the 12-hour throttle window has elapsed.
 */
export function getOptionalApifySocialMentions(now = Date.now()): ApifyOptionalSocialResult {
  const token = process.env.APIFY_API_TOKEN?.trim();
  if (!token) return { items: [], freshItems: [] };

  const state = loadApifyCacheState();
  const snapshot = buildResult(state, now);

  if (!inFlightPromise && (state.lastAttemptAt <= 0 || now - state.lastAttemptAt >= APIFY_MIN_INTERVAL_MS)) {
    void refreshApifySocialMentions(now).catch(() => {});
  }

  return snapshot;
}
