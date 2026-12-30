import { existsSync, readFileSync } from 'node:fs';
import { mkdir, rename, writeFile } from 'node:fs/promises';
import { dirname, join } from 'node:path';
import type { MacroImpactTag } from '@shared/types';
import { MACRO_IMPACT_TAGS } from '@shared/vn-ticker-tags';
import { setBounded } from './bounded-map';

/** Which feed a verdict belongs to: the two tabs have different ideas of "relevant". */
export type FeedKind = 'news' | 'tech';

export interface VerdictMeta {
  keep: boolean;
  sentimentScore?: number;
  impactTags?: MacroImpactTag[];
}

interface StoredVerdict extends VerdictMeta {
  at: number;
}

type DiskVerdictRow =
  | [string, boolean, number]
  | [string, boolean, number, number | null, MacroImpactTag[]];

const VALID_IMPACT_TAGS = new Set<string>(MACRO_IMPACT_TAGS);

function sanitizeSentimentScore(raw: unknown): number | undefined {
  if (typeof raw !== 'number' || !Number.isFinite(raw)) return undefined;
  const clamped = Math.max(-1, Math.min(1, Number(raw.toFixed(2))));
  return Object.is(clamped, -0) ? 0 : clamped;
}

function sanitizeImpactTags(raw: unknown): MacroImpactTag[] | undefined {
  if (typeof raw === 'string' && VALID_IMPACT_TAGS.has(raw)) {
    return [raw as MacroImpactTag];
  }
  if (!Array.isArray(raw)) return undefined;
  const out: MacroImpactTag[] = [];
  for (const item of raw) {
    if (typeof item === 'string' && VALID_IMPACT_TAGS.has(item) && !out.includes(item as MacroImpactTag)) {
      out.push(item as MacroImpactTag);
    }
  }
  return out.length > 0 ? out : undefined;
}

/** A verdict is only trusted this long, so a wrong or manipulated one does not stick. */
const VERDICT_TTL_MS = 3 * 86_400_000;
const verdicts = new Map<string, StoredVerdict>();
let verdictsVersion = 0;
let file: string | null = null;
let tmpSeq = 0;

export function getVerdictsVersion(): number {
  return verdictsVersion;
}

/** Verdicts cost model quota, so they survive restarts (supports both legacy 3-tuple and extended 5-tuple rows). */
export function loadVerdicts(cacheDir: string): void {
  file = join(cacheDir, 'news-verdicts-v3.json');
  // v2 scores came from a prompt that never defined "+": keep its verdicts and tags, drop its sentiment.
  const isV2 = !existsSync(file);
  try {
    const parsed = JSON.parse(readFileSync(isV2 ? join(cacheDir, 'news-verdicts-v2.json') : file, 'utf8')) as unknown;
    if (!Array.isArray(parsed)) return;
    const now = Date.now();
    for (const entry of parsed) {
      if (!Array.isArray(entry) || typeof entry[0] !== 'string' || typeof entry[1] !== 'boolean') continue;
      const at = typeof entry[2] === 'number' && Number.isFinite(entry[2]) ? entry[2] : now;
      if (now - at < VERDICT_TTL_MS) {
        const sentimentScore = isV2 ? undefined : sanitizeSentimentScore(entry[3]);
        const impactTags = sanitizeImpactTags(entry[4]);
        setBounded(
          verdicts,
          entry[0],
          {
            keep: entry[1],
            at,
            ...(sentimentScore !== undefined ? { sentimentScore } : {}),
            ...(impactTags ? { impactTags } : {}),
          },
          6_000,
        );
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
    const rows: DiskVerdictRow[] = [];
    for (const [key, { keep, at, sentimentScore, impactTags }] of verdicts) {
      if (now - at >= VERDICT_TTL_MS) continue;
      if (sentimentScore !== undefined || (impactTags && impactTags.length > 0)) {
        rows.push([key, keep, at, sentimentScore ?? null, impactTags ?? []]);
      } else {
        rows.push([key, keep, at]);
      }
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

export function verdictMetaFor(kind: FeedKind, title: string, now = Date.now()): VerdictMeta | undefined {
  const held = verdicts.get(`${kind}:${title}`);
  if (!held || now - held.at >= VERDICT_TTL_MS) return undefined;
  return {
    keep: held.keep,
    ...(held.sentimentScore !== undefined ? { sentimentScore: held.sentimentScore } : {}),
    ...(held.impactTags && held.impactTags.length > 0 ? { impactTags: [...held.impactTags] } : {}),
  };
}

export function rememberVerdict(
  kind: FeedKind,
  title: string,
  keep: boolean,
  now = Date.now(),
  meta?: { sentimentScore?: number; impactTags?: MacroImpactTag[] },
): void {
  const sentimentScore = keep ? sanitizeSentimentScore(meta?.sentimentScore) : undefined;
  const impactTags = keep ? sanitizeImpactTags(meta?.impactTags) : undefined;
  setBounded(
    verdicts,
    `${kind}:${title}`,
    {
      keep,
      at: now,
      ...(sentimentScore !== undefined ? { sentimentScore } : {}),
      ...(impactTags ? { impactTags } : {}),
    },
    6_000,
  );
  verdictsVersion += 1;
}
