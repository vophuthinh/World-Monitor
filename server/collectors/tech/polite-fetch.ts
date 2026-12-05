/**
 * Keeps the 5-minute tech collector from hammering Microsoft sources: results are reused for 3 hours,
 * and a source that answers 403/429 is left alone for hours (or as long as Retry-After asks).
 * Both survive restarts in the cache directory, so a restarting dev server does not refetch everything.
 */
import { readFileSync } from 'node:fs';
import { mkdir, rename, writeFile } from 'node:fs/promises';
import { join } from 'node:path';

const REUSE_MS = 3 * 3_600_000;
const BLOCKED_MS = 6 * 3_600_000;

const results = new Map<string, { at: number; value: unknown }>();
const blockedUntil = new Map<string, number>();
const FILE = 'polite-fetch.json';
let dir: string | null = null;
let saving: NodeJS.Timeout | null = null;

export function loadPoliteFetch(cacheDir: string): void {
  dir = cacheDir;
  results.clear();
  blockedUntil.clear();
  try {
    const saved = JSON.parse(readFileSync(join(cacheDir, FILE), 'utf8'));
    for (const [key, entry] of saved.results) results.set(key, entry);
    for (const [key, until] of saved.blockedUntil) blockedUntil.set(key, until);
  } catch {
    // No file yet, or a damaged one: start empty.
  }
}

/** One write for the whole burst of feeds that finish together. */
function save(): void {
  const target = dir;
  if (!target || saving) return;
  saving = setTimeout(() => {
    saving = null;
    // Write then rename, so a crash mid-write cannot lose the active blocks.
    const file = join(target, FILE);
    void mkdir(target, { recursive: true })
      .then(() => writeFile(`${file}.tmp`, JSON.stringify({ results: [...results], blockedUntil: [...blockedUntil] }), 'utf8'))
      .then(() => rename(`${file}.tmp`, file))
      .catch(() => {});
  }, 1_000);
  saving.unref();
}

export const isBlocked = (key: string, now: number) => (blockedUntil.get(key) ?? 0) > now;

export function noteBlock(key: string, error: unknown, now: number): void {
  const { status, retryAfter } = (error ?? {}) as { status?: number; retryAfter?: string | null };
  if (status !== 403 && status !== 429) return;
  const seconds = Number(retryAfter);
  const asked = Number.isFinite(seconds) ? seconds * 1000 : Date.parse(retryAfter ?? '') - now;
  blockedUntil.set(key, now + (asked > 0 ? asked : BLOCKED_MS));
  save();
}

/** Cached value while fresh, blocked or failing; throws only when there is nothing to fall back on. */
export async function politeFetch<T>(key: string, load: () => Promise<T>, now: number): Promise<T> {
  const last = results.get(key) as { at: number; value: T } | undefined;
  if (last && now - last.at < REUSE_MS) return last.value;
  if (isBlocked(key, now)) {
    if (last) return last.value;
    throw new Error(`Paused after a block: ${key}`);
  }
  try {
    const value = await load();
    results.set(key, { at: now, value });
    save();
    return value;
  } catch (error) {
    noteBlock(key, error, now);
    if (last) return last.value;
    throw error;
  }
}
