import { readFileSync } from 'node:fs';
import { mkdir, writeFile } from 'node:fs/promises';
import { dirname, join } from 'node:path';
import { setBounded } from './bounded-map';

/** Which feed a verdict belongs to: the two tabs have different ideas of "relevant". */
export type FeedKind = 'news' | 'tech';

const verdicts = new Map<string, boolean>();
let file: string | null = null;

/** Verdicts cost model quota, so they survive restarts. */
export function loadVerdicts(cacheDir: string): void {
  file = join(cacheDir, 'news-verdicts-v2.json');
  try {
    for (const [key, keep] of JSON.parse(readFileSync(file, 'utf8')) as Array<[string, boolean]>) verdicts.set(key, keep);
  } catch {
    // No file yet, or unreadable: titles are simply judged again.
  }
}

export async function saveVerdicts(): Promise<void> {
  if (!file) return;
  await mkdir(dirname(file), { recursive: true });
  await writeFile(file, JSON.stringify([...verdicts]), 'utf8').catch(() => {});
}

export const verdictFor = (kind: FeedKind, title: string): boolean | undefined => verdicts.get(`${kind}:${title}`);

export const rememberVerdict = (kind: FeedKind, title: string, keep: boolean): void =>
  setBounded(verdicts, `${kind}:${title}`, keep, 6_000);
