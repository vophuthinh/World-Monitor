import { readFileSync } from 'node:fs';
import { mkdir, rename, writeFile } from 'node:fs/promises';
import { join } from 'node:path';

/** Free-tier tokens per day, per model, as Groq reports them in its 429 replies. */
export const GROQ_TOKENS_PER_DAY = 200_000;
const DAY_MS = 24 * 3_600_000;

// Counts this server only: anything else using the same key is covered by the 429 cooldown.
let spent: Array<{ at: number; model: string; tokens: number }> = [];
const cooldownUntil = new Map<string, number>();
let dir: string | null = null;

export function loadGroqUsage(cacheDir: string): void {
  dir = cacheDir;
  try {
    const parsed = JSON.parse(readFileSync(join(cacheDir, 'groq-usage.json'), 'utf8')) as unknown;
    spent = Array.isArray(parsed)
      ? parsed.filter(
          (s): s is { at: number; model: string; tokens: number } =>
            Boolean(s && typeof s.at === 'number' && typeof s.model === 'string' && typeof s.tokens === 'number'),
        )
      : [];
  } catch {
    spent = [];
  }
}

export const tokensUsedToday = (model: string, now = Date.now()): number =>
  spent.reduce((sum, s) => (s.model === model && now - s.at < DAY_MS ? sum + s.tokens : sum), 0);

export const tokensUsedWithin = (model: string, windowMs: number, now = Date.now()): number =>
  spent.reduce((sum, s) => (s.model === model && s.at <= now && now - s.at < windowMs ? sum + s.tokens : sum), 0);

/** `share` is the part of the daily quota this caller may fill the model up to. */
export function canUseModel(model: string, estimate: number, share: number, now = Date.now()): boolean {
  if ((cooldownUntil.get(model) ?? 0) > now) return false;
  return tokensUsedToday(model, now) + estimate <= GROQ_TOKENS_PER_DAY * share;
}

export function recordUsage(model: string, tokens: number, now = Date.now()): void {
  spent = [...spent.filter((s) => now - s.at < DAY_MS), { at: now, model, tokens }];
  const target = dir;
  if (target) {
    const file = join(target, 'groq-usage.json');
    const tmp = `${file}.${process.pid}.${now}.tmp`;
    const payload = JSON.stringify(spent);
    void mkdir(target, { recursive: true })
      .then(() => writeFile(tmp, payload, 'utf8'))
      .then(() => rename(tmp, file))
      .catch(() => {});
  }
}

export function coolDownModel(model: string, retryAfterSeconds: number, now = Date.now()): void {
  cooldownUntil.set(model, now + Math.max(1, Number.isFinite(retryAfterSeconds) ? retryAfterSeconds : 60) * 1_000);
}

export function resetGroqUsage(): void {
  spent = [];
  cooldownUntil.clear();
}
