import { readFileSync } from 'node:fs';
import { mkdir, writeFile } from 'node:fs/promises';
import { dirname, join } from 'node:path';
import { setBounded } from './bounded-map';

/** Which feed a verdict belongs to: the two tabs have different ideas of "relevant". */
export type FeedKind = 'news' | 'tech';

/** A verdict is only trusted this long, so a wrong or manipulated one does not stick. */
const VERDICT_TTL_MS = 3 * 86_400_000;
const verdicts = new Map<string, { keep: boolean; at: number }>();
let file: string | null = null;

/** Verdicts cost model quota, so they survive restarts. */
export function loadVerdicts(cacheDir: string): void {
  file = join(cacheDir, 'news-verdicts-v2.json');
  try {
    for (const [key, keep, at] of JSON.parse(readFileSync(file, 'utf8')) as Array<[string, boolean, number?]>) {
      verdicts.set(key, { keep, at: at ?? Date.now() });
    }
  } catch {
    // No file yet, or unreadable: titles are simply judged again.
  }
}

export async function saveVerdicts(): Promise<void> {
  if (!file) return;
  await mkdir(dirname(file), { recursive: true });
  const rows = [...verdicts].map(([key, { keep, at }]) => [key, keep, at]);
  await writeFile(file, JSON.stringify(rows), 'utf8').catch(() => {});
}

export function verdictFor(kind: FeedKind, title: string, now = Date.now()): boolean | undefined {
  const held = verdicts.get(`${kind}:${title}`);
  return held && now - held.at < VERDICT_TTL_MS ? held.keep : undefined;
}

export const rememberVerdict = (kind: FeedKind, title: string, keep: boolean, now = Date.now()): void =>
  setBounded(verdicts, `${kind}:${title}`, { keep, at: now }, 6_000);
