import type { AiBubbleBand, AiBubbleHeadline, AiBubbleSnapshot } from '@shared/types';
import { decodeHtmlEntities } from './news/dedup';
import { fetchTextWithTimeout, sanitizeHttpUrl } from '../lib/http';
import { globalViTranslator } from '../lib/translator';

const SITE = 'https://aistockbubbleindex.com';
const MAX_HEADLINES = 8;
const BANDS: readonly AiBubbleBand[] = ['low', 'moderate', 'elevated', 'extreme'];

function plainText(html: string): string {
  return decodeHtmlEntities(
    html
      .replace(/<!--[\s\S]*?-->/g, '')
      .replace(/<script[\s\S]*?<\/script>|<style[\s\S]*?<\/style>/g, ' ')
      .replace(/<[^>]+>/g, ' '),
  )
    .replace(/\s+/g, ' ')
    .trim();
}

/** Score, band and date come from the hero sentence "reads 62/100 (elevated risk) as of 2026-12-16". */
export function parseAiBubbleHome(html: string): Omit<AiBubbleSnapshot, 'headlines' | 'updatedAt'> {
  const text = plainText(html);
  const hero = /reads\s+(\d{1,3})\s*\/\s*100\s*\(\s*([a-z]+)\s+risk\s*\)\s+as of\s+(\d{4}-\d{2}-\d{2})/i.exec(text);
  const band = hero?.[2].toLowerCase() as AiBubbleBand | undefined;
  if (!hero || !band || !BANDS.includes(band)) throw new Error('AI Bubble Index: hero reading not found');
  const delta = /([+\-−])\s*(\d+)\s+since prior reading/i.exec(text);
  const evidence = /Evidence\s+(\d+)\s+reviewed headlines/i.exec(text);
  return {
    score: Number(hero[1]),
    band,
    asOf: hero[3],
    delta: delta ? (delta[1] === '+' ? 1 : -1) * Number(delta[2]) : 0,
    evidenceCount: evidence ? Number(evidence[1]) : undefined,
    drivers: parseDrivers(html),
  };
}

function parseDrivers(html: string): AiBubbleSnapshot['drivers'] {
  for (const m of html.matchAll(/<script[^>]*application\/ld\+json[^>]*>([\s\S]*?)<\/script>/gi)) {
    try {
      const j = JSON.parse(m[1]) as { '@type'?: string; variableMeasured?: { name?: unknown; value?: unknown }[] };
      if (j['@type'] !== 'Dataset' || !Array.isArray(j.variableMeasured)) continue;
      return j.variableMeasured.flatMap((v) =>
        typeof v.name === 'string' && typeof v.value === 'number' ? [{ name: v.name, value: v.value }] : [],
      );
    } catch {
      // Another JSON-LD block may still hold the dataset.
    }
  }
  return [];
}

export function parseAiBubbleSignals(html: string): AiBubbleHeadline[] {
  const out: AiBubbleHeadline[] = [];
  for (const m of html.matchAll(/<article class="headline-item">([\s\S]*?)<\/article>/g)) {
    const block = m[1];
    const time = /<time dateTime="([^"]+)"/.exec(block)?.[1];
    const link = /<h3><a href="([^"]+)"[^>]*>([\s\S]*?)<\/a><\/h3>/.exec(block);
    const meta = [...(/<div class="headline-meta">([\s\S]*?)<\/div>/.exec(block)?.[1] ?? '').matchAll(/<span>([\s\S]*?)<\/span>/g)].map((s) => plainText(s[1]));
    const url = sanitizeHttpUrl(link ? decodeHtmlEntities(link[1]) : undefined);
    const publishedAt = Date.parse(time ?? '');
    const title = link ? plainText(link[2]) : '';
    if (!url || !title || !Number.isFinite(publishedAt)) continue;
    out.push({ id: `aibubble:${url}`, title, source: meta[0] ?? '', topic: meta[1] ?? '', company: meta[2] || undefined, publishedAt, url });
  }
  return out.sort((a, b) => b.publishedAt - a.publishedAt).slice(0, MAX_HEADLINES);
}

export async function fetchAiBubble(now = Date.now()): Promise<AiBubbleSnapshot> {
  const [home, signals] = await Promise.allSettled([
    fetchTextWithTimeout(`${SITE}/`, { timeoutMs: 15_000 }),
    fetchTextWithTimeout(`${SITE}/signals`, { timeoutMs: 15_000 }),
  ]);
  // The score is the point of the panel; headlines are a bonus, so only the home page may fail the run.
  if (home.status === 'rejected') throw home.reason;
  const reading = parseAiBubbleHome(home.value.text);
  const headlines = signals.status === 'fulfilled' ? parseAiBubbleSignals(signals.value.text) : [];
  const vi = headlines.length ? await globalViTranslator.translateBatch(headlines.map((h) => h.title)) : [];
  return {
    ...reading,
    headlines: headlines.map((h, i) => ({ ...h, titleVi: vi[i] || undefined })),
    updatedAt: now,
  };
}
