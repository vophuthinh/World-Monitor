/**
 * Vietnam Domestic Retail Fuel Prices (Petrolimex Zone 1 & Zone 2 + MoIT-MoF adjustment delta).
 *
 * Adapted from `TranQui004/vietfuel-api` (MIT, https://github.com/TranQui004/vietfuel-api)
 * with dual keyless public sources (`giaxanghomnay.com` primary + `webgia.com/gia-xang-dau/petrolimex/` failover).
 */

import type { VnFuelQuote } from '@shared/types';
import { DEFAULT_BROWSER_UA, fetchTextWithTimeout } from '../../lib/http';
import { decodeHtmlEntities } from '../polymarket-news';

const GIA_XANG_HOM_NAY_URL = 'https://giaxanghomnay.com/';
const WEBGIA_PETROLIMEX_URL = 'https://webgia.com/gia-xang-dau/petrolimex/';

function parseVndInteger(raw: string): number | null {
  const cleaned = raw
    .replace(/[^\d.,+-]/g, '')
    .trim();
  if (!cleaned) return null;
  const sign = cleaned.startsWith('-') ? -1 : 1;
  const digitsOnly = cleaned.replace(/^[+-]/, '').replace(/[.,]/g, '');
  if (!/^\d+$/.test(digitsOnly)) return null;
  const val = sign * Number(digitsOnly);
  return Number.isFinite(val) ? val : null;
}

function canonicalizeFuelProduct(rawName: string): { code: string; name: string } | null {
  const clean = decodeHtmlEntities(rawName.replace(/<[^>]+>/g, ' '))
    .replace(/\s+/g, ' ')
    .trim();
  const lower = clean.toLowerCase();

  // Diesel rows are listed as "DO 0,05S Mức 2", without the word "Dầu".
  if (!/(?:xăng|dầu|^do\s)/i.test(clean)) return null;
  // E10 and plain RON 95 are listed side by side: separate codes so dedup keeps both.
  const e10 = /\be10\b/i.test(lower);
  if (/ron\s*95/i.test(lower) && /(?:mức\s*5|-v\b|\bv\b)/i.test(lower)) {
    return e10 ? { code: 'E10_RON95_V', name: 'Xăng E10 RON 95-V' } : { code: 'RON95_V', name: 'Xăng RON 95-V' };
  }
  if (/ron\s*95/i.test(lower)) {
    return e10 ? { code: 'E10_RON95_III', name: 'Xăng E10 RON 95-III' } : { code: 'RON95_III', name: 'Xăng RON 95-III' };
  }
  if (/e5.*ron\s*92|ron\s*92/i.test(lower)) {
    return { code: 'E5_RON92', name: 'Xăng E5 RON 92-II' };
  }
  if (/0[.,]001s/i.test(lower)) {
    return { code: 'DO_0001S', name: 'Dầu DO 0,001S-V' };
  }
  if (/(?:do\b|diesel|0[.,]05s)/i.test(lower)) {
    return { code: 'DO_005S', name: 'Dầu DO 0,05S-II' };
  }
  if (/dầu\s+hỏa/i.test(lower)) {
    return { code: 'KEROSENE', name: 'Dầu hỏa 2-K' };
  }
  return null;
}

const FUEL_DISPLAY_ORDER = ['RON95_V', 'RON95_III', 'E10_RON95_V', 'E10_RON95_III', 'E5_RON92', 'DO_005S', 'DO_0001S', 'KEROSENE'];

function sortAndDedupFuelQuotes(items: readonly VnFuelQuote[]): VnFuelQuote[] {
  const byCode = new Map<string, VnFuelQuote>();
  for (const item of items) {
    if (!byCode.has(item.code)) byCode.set(item.code, item);
  }
  return [...byCode.values()].sort((a, b) => {
    const ia = FUEL_DISPLAY_ORDER.indexOf(a.code);
    const ib = FUEL_DISPLAY_ORDER.indexOf(b.code);
    return (ia === -1 ? 99 : ia) - (ib === -1 ? 99 : ib);
  });
}

function extractUpdateDateLabel(html: string): string | undefined {
  const m =
    /(?:Giá\s+xăng\s+dầu\s+ngày|điều\s+chỉnh\s+từ[^<\n]{0,40}?|cập\s+nhật\s+ngày)\s*(\d{1,2}[/-]\d{1,2}[/-]20\d{2})/iu.exec(
      html,
    );
  if (!m) return undefined;
  const parts = m[1].split(/[/-]/);
  return `${parts[0].padStart(2, '0')}/${parts[1].padStart(2, '0')}/${parts[2]}`;
}

export function parseGiaXangHomNayHtml(html: string, now = Date.now()): VnFuelQuote[] {
  if (!html || !html.includes('table-petro')) return [];
  const tableMatch = /<table[^>]*class="[^"]*table-petro[^"]*"[\s\S]*?<\/table>/i.exec(html);
  if (!tableMatch) return [];

  const priceDate = extractUpdateDateLabel(html);
  const tbodyMatch = /<tbody[^>]*>([\s\S]*?)<\/tbody>/i.exec(tableMatch[0]);
  const rowSource = tbodyMatch ? tbodyMatch[1] : tableMatch[0];
  const out: VnFuelQuote[] = [];

  for (const tr of rowSource.matchAll(/<tr[^>]*>([\s\S]*?)<\/tr>/gi)) {
    const cells = [...tr[1].matchAll(/<t[hd][^>]*>([\s\S]*?)<\/t[hd]>/gi)].map((c) => c[1]);
    if (cells.length < 5) continue;

    const prod = canonicalizeFuelProduct(cells[0]);
    if (!prod) continue;

    const deltaToday = parseVndInteger(decodeHtmlEntities(cells[1].replace(/<[^>]+>/g, ' ')));
    const deltaPeriod = parseVndInteger(decodeHtmlEntities(cells[2].replace(/<[^>]+>/g, ' ')));
    const zone1 = parseVndInteger(decodeHtmlEntities(cells[3].replace(/<[^>]+>/g, ' ')));
    const zone2 = parseVndInteger(decodeHtmlEntities(cells[4].replace(/<[^>]+>/g, ' ')));

    if (zone1 === null || zone1 < 8_000 || zone1 > 80_000) continue;
    const changeVnd =
      deltaToday !== null && deltaToday !== 0 ? deltaToday : deltaPeriod;

    out.push({
      code: prod.code,
      name: prod.name,
      zone1Vnd: zone1,
      ...(zone2 !== null && zone2 >= zone1 ? { zone2Vnd: zone2 } : {}),
      changeVnd: changeVnd !== null && Math.abs(changeVnd) <= 15_000 ? changeVnd : null,
      unit: 'đ/lít',
      source: 'Petrolimex / GiaXangHomNay',
      ...(priceDate ? { priceDate } : {}),
      updatedAt: now,
    });
  }

  return sortAndDedupFuelQuotes(out);
}

export function parseWebGiaPetrolimexHtml(html: string, now = Date.now()): VnFuelQuote[] {
  if (!html || !/Vùng\s*1/i.test(html)) return [];
  const tables = [...html.matchAll(/<table[^>]*>([\s\S]*?)<\/table>/gi)];
  const priceDate = extractUpdateDateLabel(html);

  for (const tbl of tables) {
    const tableHtml = tbl[1];
    if (!/Vùng\s*1/i.test(tableHtml) || !/Vùng\s*2/i.test(tableHtml)) continue;

    const out: VnFuelQuote[] = [];
    for (const tr of tableHtml.matchAll(/<tr[^>]*>([\s\S]*?)<\/tr>/gi)) {
      const cells = [...tr[1].matchAll(/<t[hd][^>]*>([\s\S]*?)<\/t[hd]>/gi)].map((c) => c[1]);
      if (cells.length < 3) continue;

      const prod = canonicalizeFuelProduct(cells[0]);
      if (!prod) continue;

      const zone1 = parseVndInteger(decodeHtmlEntities(cells[1].replace(/<[^>]+>/g, ' ')));
      const zone2 = parseVndInteger(decodeHtmlEntities(cells[2].replace(/<[^>]+>/g, ' ')));
      if (zone1 === null || zone1 < 8_000 || zone1 > 80_000) continue;

      out.push({
        code: prod.code,
        name: prod.name,
        zone1Vnd: zone1,
        ...(zone2 !== null && zone2 >= zone1 ? { zone2Vnd: zone2 } : {}),
        changeVnd: null,
        unit: 'đ/lít',
        source: 'Petrolimex (WebGia)',
        ...(priceDate ? { priceDate } : {}),
        updatedAt: now,
      });
    }

    if (out.length >= 3) {
      return sortAndDedupFuelQuotes(out);
    }
  }

  return [];
}

export async function fetchVietnamDomesticFuel(now = Date.now()): Promise<VnFuelQuote[]> {
  try {
    const { text } = await fetchTextWithTimeout(GIA_XANG_HOM_NAY_URL, {
      timeoutMs: 6_500,
      retries: 0,
      userAgent: DEFAULT_BROWSER_UA,
    });
    const primary = parseGiaXangHomNayHtml(text, now);
    if (primary.length >= 3) return primary;
  } catch {
    // Fall through to WebGia Petrolimex table
  }

  const { text } = await fetchTextWithTimeout(WEBGIA_PETROLIMEX_URL, {
    timeoutMs: 6_500,
    retries: 0,
    userAgent: DEFAULT_BROWSER_UA,
  });
  return parseWebGiaPetrolimexHtml(text, now);
}
