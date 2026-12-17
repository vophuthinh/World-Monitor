import type { TechEventItem, TechEventsSnapshot } from '@shared/types';
import { DEFAULT_BROWSER_UA, fetchTextWithTimeout, sanitizeHttpUrl } from '../lib/http';

interface EventSource {
  url: string;
  source: TechEventItem['source'];
  /** Region the page is limited to; every offline item on it counts as that region. */
  region?: 'vn' | 'cn';
  /** Page lists Microsoft events only. */
  msPage?: boolean;
}

const SOURCES: readonly EventSource[] = [
  { url: 'https://dev.events/AS/VN', source: 'dev.events', region: 'vn' },
  { url: 'https://www.eventbrite.com/d/vietnam--ho-chi-minh-city/technology--events/', source: 'eventbrite', region: 'vn' },
  { url: 'https://www.eventbrite.com/d/vietnam--hanoi/technology--events/', source: 'eventbrite', region: 'vn' },
  { url: 'https://dev.events/AS/CN', source: 'dev.events', region: 'cn' },
  { url: 'https://dev.events/microsoft', source: 'dev.events', msPage: true },
  { url: 'https://dev.events/', source: 'dev.events' },
  { url: 'https://techmeme.com/events', source: 'techmeme' },
];

const VN_RE = /\b(vietnam|viet nam|việt nam|hanoi|hà nội|ho chi minh|hồ chí minh|saigon|da nang|đà nẵng)\b/i;
const CN_RE = /\b(china|beijing|shanghai|shenzhen|hangzhou|guangzhou|chengdu|hong kong)\b/i;
const MS_RE = /\b(microsoft|azure|copilot|\.net conf|power platform|dynamics 365)\b/i;
const NV_RE = /\b(nvidia|gtc)\b/i;
const MAX_PER_BUCKET = 30;
const JSON_LD_RE = /<script[^>]*application\/ld\+json[^>]*>([\s\S]*?)<\/script>/gi;

type Json = Record<string, unknown>;

function asText(v: unknown): string {
  return typeof v === 'string' ? v.trim() : '';
}

function collectEvents(node: unknown, out: Json[]): void {
  if (Array.isArray(node)) {
    for (const n of node) collectEvents(n, out);
    return;
  }
  if (!node || typeof node !== 'object') return;
  const rec = node as Json;
  const type = asText(rec['@type']);
  if (type.endsWith('Event')) out.push(rec);
  else if (type === 'ItemList') collectEvents(rec.itemListElement, out);
  else if (type === 'ListItem') collectEvents(rec.item, out);
}

function eventPlace(ev: Json): { city?: string; place: string } {
  const loc = ev.location as Json | undefined;
  const addr = (loc?.address ?? {}) as Json;
  const city = asText(addr.addressLocality) || undefined;
  const country = asText(addr.addressCountry);
  return { city, place: [asText(loc?.name), city, country].filter(Boolean).join(' ') };
}

/** dev.events has no structured location; its description reads "<topic> conference in <City>, <Country>". */
function cityFromDescription(desc: string): string | undefined {
  const m = /\bin ([^,]+)(?:, .+)?$/.exec(desc);
  return m ? m[1].trim() : undefined;
}

export function parseTechEventsHtml(html: string, src: EventSource, now: number): TechEventItem[] {
  const raw: Json[] = [];
  for (const m of html.matchAll(JSON_LD_RE)) {
    try {
      collectEvents(JSON.parse(m[1]), raw);
    } catch {
      // A malformed block must not drop the rest of the page.
    }
  }
  const startOfToday = new Date(now).setHours(0, 0, 0, 0);
  const out: TechEventItem[] = [];
  for (const ev of raw) {
    const title = asText(ev.name);
    const url = sanitizeHttpUrl(ev.url);
    const startsAt = Date.parse(asText(ev.startDate));
    if (!title || !url || !Number.isFinite(startsAt)) continue;
    const endParsed = Date.parse(asText(ev.endDate));
    const endsAt = Number.isFinite(endParsed) ? endParsed : startsAt;
    // JSON-LD dates are date-only (midnight), so an event ending today is still on today.
    if (endsAt + 86_400_000 <= startOfToday) continue;
    if (asText(ev.eventStatus).endsWith('EventCancelled')) continue;
    const desc = asText(ev.description);
    const online = asText(ev.eventAttendanceMode).endsWith('OnlineEventAttendanceMode');
    const { city: ldCity, place } = eventPlace(ev);
    out.push({
      id: `${src.source}:${url}`,
      title,
      startsAt,
      endsAt,
      city: online ? undefined : ldCity ?? cityFromDescription(desc),
      online,
      isVietnam: (src.region === 'vn' && !online) || VN_RE.test(`${place} ${desc} ${title}`),
      isChina: (src.region === 'cn' && !online) || CN_RE.test(`${place} ${desc} ${title}`),
      isMicrosoft: Boolean(src.msPage) || MS_RE.test(`${desc} ${title}`),
      isNvidia: NV_RE.test(`${desc} ${title}`),
      url,
      source: src.source,
    });
  }
  return out;
}

const MONTHS = ['jan', 'feb', 'mar', 'apr', 'may', 'jun', 'jul', 'aug', 'sep', 'oct', 'nov', 'dec'];
const TM_ROW_RE = /<a href="(\/r2\/[^"]+)"><div>([^<]*)<\/div><div>([\s\S]*?)<\/div><div>([^<]*)<\/div><\/a>/g;
// "Jan 6-9", "Jan 31-Feb 3" or "Mar 5": the page lists events oldest first and never prints the year.
const TM_DATE_RE = /^([A-Za-z]{3}) (\d{1,2})(?:-(?:([A-Za-z]{3}) )?(\d{1,2}))?$/;

/** techmeme.com/events: a plain list of the big tech conferences (robots.txt allows the page). */
export function parseTechmemeEvents(html: string, now: number): TechEventItem[] {
  const startOfToday = new Date(now).setHours(0, 0, 0, 0);
  let year = new Date(now).getUTCFullYear();
  let lastMonth = -1;
  const out: TechEventItem[] = [];
  for (const m of html.matchAll(TM_ROW_RE)) {
    const date = TM_DATE_RE.exec(m[2].trim());
    const title = m[3]
      .replace(/<span[\s\S]*?<\/span>/gi, '')
      .replace(/<[^>]*>/g, '')
      .replace(/^HYBRID:\s*/i, '')
      .replace(/\s+/g, ' ')
      .trim();
    if (/^Earnings:/i.test(title)) continue; // stock reports, not events
    const url = sanitizeHttpUrl(`https://techmeme.com${m[1]}`);
    const startMonth = date ? MONTHS.indexOf(date[1].toLowerCase()) : -1;
    if (!date || startMonth < 0 || !title || !url) continue;
    if (startMonth < lastMonth) year += 1;
    lastMonth = startMonth;
    const endMonth = date[3] ? MONTHS.indexOf(date[3].toLowerCase()) : startMonth;
    if (endMonth < 0) continue;
    const startsAt = Date.UTC(year, startMonth, Number(date[2]));
    const endsAt = Date.UTC(endMonth < startMonth ? year + 1 : year, endMonth, Number(date[4] ?? date[2]));
    if (endsAt + 86_400_000 <= startOfToday) continue;
    const city = m[4].trim() || undefined;
    const place = `${city ?? ''} ${title}`;
    out.push({
      id: `techmeme:${url}`,
      title,
      startsAt,
      endsAt,
      city,
      online: false,
      isVietnam: VN_RE.test(place),
      isChina: CN_RE.test(place),
      isMicrosoft: MS_RE.test(title),
      isNvidia: NV_RE.test(title),
      url,
      source: 'techmeme',
    });
  }
  return out;
}

export function mergeTechEvents(all: readonly TechEventItem[]): TechEventItem[] {
  // The pages overlap; prefer the first copy, which comes from the most specific page.
  const byKey = new Map<string, TechEventItem>();
  for (const e of all) {
    const key = `${e.title.toLowerCase().replace(/\s+/g, ' ')}|${new Date(e.startsAt).toISOString().slice(0, 10)}`;
    if (!byKey.has(key)) byKey.set(key, e);
  }
  const sorted = [...byKey.values()].sort((a, b) => a.startsAt - b.startsAt);
  const buckets = [
    (e: TechEventItem) => e.isVietnam,
    (e: TechEventItem) => e.isChina && !e.isVietnam,
    (e: TechEventItem) => !e.isVietnam && !e.isChina,
    (e: TechEventItem) => e.isMicrosoft,
    (e: TechEventItem) => e.isNvidia,
  ];
  const keep = new Set(buckets.flatMap((inBucket) => sorted.filter(inBucket).slice(0, MAX_PER_BUCKET)));
  // Techmeme's list is short and curated (CES, GTC, Google Cloud Next...), so it is never trimmed by date.
  for (const e of sorted) if (e.source === 'techmeme') keep.add(e);
  return sorted.filter((e) => keep.has(e));
}

export async function fetchTechEvents(now = Date.now()): Promise<TechEventsSnapshot> {
  const settled = await Promise.allSettled(
    SOURCES.map(async (src) => {
      const { text } = await fetchTextWithTimeout(src.url, { userAgent: DEFAULT_BROWSER_UA, timeoutMs: 15_000 });
      return src.source === 'techmeme' ? parseTechmemeEvents(text, now) : parseTechEventsHtml(text, src, now);
    }),
  );
  const ok = settled.filter((r): r is PromiseFulfilledResult<TechEventItem[]> => r.status === 'fulfilled');
  if (ok.length === 0) throw new Error('Tech events: every source failed');
  return { items: mergeTechEvents(ok.flatMap((r) => r.value)), updatedAt: now };
}
