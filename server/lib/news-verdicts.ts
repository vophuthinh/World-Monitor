import { readFileSync } from 'node:fs';
import { mkdir, rename, writeFile } from 'node:fs/promises';
import { dirname, join } from 'node:path';
import { setBounded } from './bounded-map';

/** Which feed a verdict belongs to: the two tabs have different ideas of "relevant". */
export type FeedKind = 'news' | 'tech';

/** A verdict is only trusted this long, so a wrong or manipulated one does not stick. */
const VERDICT_TTL_MS = 3 * 86_400_000;
const verdicts = new Map<string, { keep: boolean; at: number }>();
let verdictsVersion = 0;
let file: string | null = null;
let tmpSeq = 0;

export function getVerdictsVersion(): number {
  return verdictsVersion;
}

/** Verdicts cost model quota, so they survive restarts. */
export function loadVerdicts(cacheDir: string): void {
  file = join(cacheDir, 'news-verdicts-v2.json');
  try {
    const parsed = JSON.parse(readFileSync(file, 'utf8')) as unknown;
    if (!Array.isArray(parsed)) return;
    const now = Date.now();
    for (const entry of parsed) {
      if (!Array.isArray(entry) || typeof entry[0] !== 'string' || typeof entry[1] !== 'boolean') continue;
      const at = typeof entry[2] === 'number' && Number.isFinite(entry[2]) ? entry[2] : now;
      if (now - at < VERDICT_TTL_MS) {
        setBounded(verdicts, entry[0], { keep: entry[1], at }, 6_000);
      }
    }
    verdictsVersion += 1;
  } catch {
    // No file yet, or unreadable: titles are simply judged again.
  }
}

export async function saveVerdicts(): Promise<void> {
  if (!file) return;
  try {
    await mkdir(dirname(file), { recursive: true });
    const now = Date.now();
    const rows: Array<[string, boolean, number]> = [];
    for (const [key, { keep, at }] of verdicts) {
      if (now - at < VERDICT_TTL_MS) rows.push([key, keep, at]);
    }
    const tmp = `${file}.${process.pid}.${Date.now()}.${++tmpSeq}.tmp`;
    await writeFile(tmp, JSON.stringify(rows), 'utf8');
    await rename(tmp, file);
  } catch {
    // Ignore transient persistence errors
  }
}

export function verdictFor(kind: FeedKind, title: string, now = Date.now()): boolean | undefined {
  const held = verdicts.get(`${kind}:${title}`);
  return held && now - held.at < VERDICT_TTL_MS ? held.keep : undefined;
}

export function rememberVerdict(kind: FeedKind, title: string, keep: boolean, now = Date.now()): void {
  setBounded(verdicts, `${kind}:${title}`, { keep, at: now }, 6_000);
  verdictsVersion += 1;
}
