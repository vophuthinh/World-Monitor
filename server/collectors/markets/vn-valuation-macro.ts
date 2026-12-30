import { isFreshVietnamMonthlyPeriod } from '@shared/macro/core';
import { isFreshVietnamObservation } from '@shared/macro/observation-freshness';
import type {
  MacroFieldMeta,
  VietnamLiveMacroPulse,
  VietnamMacroPulseFieldKey,
} from '@shared/types';
import { fetchTextWithTimeout } from '../../lib/http';
import { decodeHtmlEntities } from '../news/dedup';
import { fetchVietnamOfficialMacro } from './vn-official-macro';

export interface SimplizeIndexValuation {
  peRatio?: number;
  pbRatio?: number;
  close52wLow?: number;
  close52wHigh?: number;
  volumeVs90dRatio?: number;
}

export function parseSimplizeIndexValuationHtml(html: string): SimplizeIndexValuation | null {
  if (!html) return null;
  const nextMatch = html.match(/<script id="__NEXT_DATA__"[^>]*>([\s\S]*?)<\/script>/i);
  if (!nextMatch) return null;

  try {
    const parsed = JSON.parse(nextMatch[1]) as {
      props?: {
        pageProps?: {
          summary?: {
            peRatio?: number;
            pbRatio?: number;
            close52wLow?: number;
            close52wHigh?: number;
            volume?: number;
            volAvg90d?: number;
          };
        };
      };
    };
    const s = parsed?.props?.pageProps?.summary;
    if (!s) return null;

    const pe = Number(s.peRatio);
    const pb = Number(s.pbRatio);
    const low52 = Number(s.close52wLow);
    const high52 = Number(s.close52wHigh);
    const vol = Number(s.volume);
    const vol90 = Number(s.volAvg90d);

    const out: SimplizeIndexValuation = {};
    if (Number.isFinite(pe) && pe > 2 && pe < 80) out.peRatio = Number(pe.toFixed(2));
    if (Number.isFinite(pb) && pb > 0.2 && pb < 20) out.pbRatio = Number(pb.toFixed(2));
    if (Number.isFinite(low52) && low52 > 100) out.close52wLow = Number(low52.toFixed(2));
    if (Number.isFinite(high52) && high52 > 100) out.close52wHigh = Number(high52.toFixed(2));
    if (Number.isFinite(vol) && Number.isFinite(vol90) && vol > 0 && vol90 > 0) {
      out.volumeVs90dRatio = Number((vol / vol90).toFixed(2));
    }

    return Object.keys(out).length > 0 ? out : null;
  } catch {
    return null;
  }
}

export async function fetchSimplizeVnIndexValuation(): Promise<SimplizeIndexValuation | null> {
  try {
    const { text } = await fetchTextWithTimeout('https://simplize.vn/chi-so/VNINDEX', {
      timeoutMs: 6_500,
      retries: 0,
      userAgent: 'Mozilla/5.0',
    });
    return parseSimplizeIndexValuationHtml(text);
  } catch {
    return null;
  }
}

const EN_MONTH_TO_NUM: Record<string, number> = {
  jan: 1, january: 1,
  feb: 2, february: 2,
  mar: 3, march: 3,
  apr: 4, april: 4,
  may: 5,
  jun: 6, june: 6,
  jul: 7, july: 7,
  aug: 8, august: 8,
  sep: 9, sept: 9, september: 9,
  oct: 10, october: 10,
  nov: 11, november: 11,
  dec: 12, december: 12,
};

function parseTeReferencePeriod(raw: string): string | undefined {
  const s = raw.replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ').trim();
  if (!s) return undefined;

  const fullDateMatch = s.match(
    /\b(Jan(?:uary)?|Feb(?:ruary)?|Mar(?:ch)?|Apr(?:il)?|May|Jun(?:e)?|Jul(?:y)?|Aug(?:ust)?|Sep(?:t|tember)?|Oct(?:ober)?|Nov(?:ember)?|Dec(?:ember)?)\s+(\d{1,2}),?\s*(20\d{2})\b/i,
  );
  if (fullDateMatch) {
    const mNum = EN_MONTH_TO_NUM[fullDateMatch[1].toLowerCase()];
    const day = String(Number(fullDateMatch[2])).padStart(2, '0');
    if (mNum) return `${day}/${String(mNum).padStart(2, '0')}/${fullDateMatch[3]}`;
  }

  const qMatch = s.match(/\bQ([1-4])\s*[/-]?\s*(20\d{2}|\d{2})\b/i);
  if (qMatch) {
    const yr = qMatch[2].length === 2 ? `20${qMatch[2]}` : qMatch[2];
    return `Q${qMatch[1]}/${yr}`;
  }

  const mMatch = s.match(
    /\b(Jan(?:uary)?|Feb(?:ruary)?|Mar(?:ch)?|Apr(?:il)?|May|Jun(?:e)?|Jul(?:y)?|Aug(?:ust)?|Sep(?:t|tember)?|Oct(?:ober)?|Nov(?:ember)?|Dec(?:ember)?)\s*[/-]\s*(20\d{2}|\d{2})\b/i,
  );
  if (mMatch) {
    const mNum = EN_MONTH_TO_NUM[mMatch[1].toLowerCase()];
    const yr = mMatch[2].length === 2 ? `20${mMatch[2]}` : mMatch[2];
    if (mNum) return `T${mNum}/${yr}`;
  }

  const isoMatch = s.match(/\b(20\d{2})-(\d{2})(?:-(\d{2}))?\b/);
  if (isoMatch) {
    return isoMatch[3]
      ? `${isoMatch[3]}/${isoMatch[2]}/${isoMatch[1]}`
      : `T${Number(isoMatch[2])}/${isoMatch[1]}`;
  }

  return undefined;
}

export function parseTradingEconomicsVietnamHtml(
  indicatorsHtml: string,
  bondHtml = '',
  now = Date.now(),
): Partial<VietnamLiveMacroPulse> {
  const out: Partial<VietnamLiveMacroPulse> = {};
  const fieldMeta: Partial<Record<VietnamMacroPulseFieldKey, MacroFieldMeta>> = {};
  const stamp = (key: VietnamMacroPulseFieldKey, source: string, period?: string) => {
    fieldMeta[key] = {
      source,
      ...(period ? { period } : {}),
      fetchedAt: now,
      retained: false,
    };
  };

  if (bondHtml) {
    const bondMeta = bondHtml.match(
      /Vietnam\s+10Y?\s+(?:Government\s+)?Bond\s+Yield[\s\S]{0,120}?at\s+([0-9]+\.[0-9]+)\s*%(?:[\s\S]{0,60}?on\s+([A-Za-z]+\s+\d{1,2},?\s*20\d{2}))?/i,
    );
    if (bondMeta) {
      const y = Number(bondMeta[1]);
      if (Number.isFinite(y) && y > 0.5 && y < 20) {
        out.vn10yYieldPct = Number(y.toFixed(2));
        stamp('vn10yYieldPct', 'VBMA / TE', bondMeta[2] ? parseTeReferencePeriod(bondMeta[2]) : undefined);
      }
    }
  }

  if (indicatorsHtml) {
    const trBlocks = [...indicatorsHtml.matchAll(/<tr\b[^>]*>([\s\S]*?)<\/tr>/gi)];
    const rowRe =
      /href=['"]\/vietnam\/([^'"]+)['"][^>]*>\s*([^<]+?)\s*<\/a>\s*<\/td>\s*<td[^>]*>\s*([-0-9.,]+)\s*<\/td>\s*<td[^>]*>\s*([-0-9.,]+)\s*<\/td>([\s\S]*)$/i;

    const processRow = (innerHtml: string) => {
      const m = innerHtml.match(rowRe);
      if (!m) return;
      const slug = m[1].toLowerCase().trim();
      const latest = Number(m[3].replace(/,/g, ''));
      const prev = Number(m[4].replace(/,/g, ''));
      if (!Number.isFinite(latest)) return;
      const refPeriod = m[5] ? parseTeReferencePeriod(m[5]) : undefined;

      if (slug === 'inflation-cpi' && latest > -10 && latest < 40) {
        out.monthlyCpiPct = Number(latest.toFixed(2));
        if (Number.isFinite(prev)) out.monthlyCpiPrevPct = Number(prev.toFixed(2));
        stamp('monthlyCpiPct', 'GSO / TradingEconomics', refPeriod);
      } else if (slug === 'manufacturing-pmi' && latest > 20 && latest < 85) {
        out.manufacturingPmi = Number(latest.toFixed(1));
        if (Number.isFinite(prev)) out.manufacturingPmiPrev = Number(prev.toFixed(1));
        stamp('manufacturingPmi', 'S&P Global / TE', refPeriod);
      } else if (slug === 'interbank-rate' && latest >= 0 && latest < 30) {
        // This figure runs far above the overnight rate (a longer tenor), so it is reference only.
        out.interbankTermRatePct = Number(latest.toFixed(2));
        stamp('interbankTermRatePct', 'TradingEconomics', refPeriod);
      } else if (slug === 'interest-rate' && latest >= 0 && latest < 25) {
        out.sbvPolicyRatePct = Number(latest.toFixed(2));
        stamp('sbvPolicyRatePct', 'NHNN / TE', refPeriod);
      } else if (slug === 'gdp-growth-annual' && latest > -15 && latest < 25) {
        out.quarterlyGdpPct = Number(latest.toFixed(2));
        if (Number.isFinite(prev)) out.quarterlyGdpPrevPct = Number(prev.toFixed(2));
        stamp('quarterlyGdpPct', 'NSO / TE', refPeriod);
      } else if (slug === 'balance-of-trade' && Math.abs(latest) < 100) {
        out.tradeBalanceBillionUsd = Number(latest.toFixed(2));
        stamp('tradeBalanceBillionUsd', 'Hải quan / TE', refPeriod);
      } else if (slug === 'government-bond-yield' && out.vn10yYieldPct === undefined && latest > 0.5 && latest < 20) {
        out.vn10yYieldPct = Number(latest.toFixed(2));
        stamp('vn10yYieldPct', 'VBMA / TE', refPeriod);
      }
    };

    if (trBlocks.length > 0) {
      for (const tr of trBlocks) processRow(tr[1]);
    } else {
      processRow(indicatorsHtml);
    }
  }

  if (Object.keys(fieldMeta).length > 0) {
    out.fieldMeta = fieldMeta;
  }

  return out;
}

const SSGA_SPY_URL = 'https://www.ssga.com/us/en/intermediary/etfs/spdr-sp-500-etf-trust-spy';

/** Index "Price/Earnings" with its date from State Street's SPY page; nothing older than 14 days. */
export function parseSsgaIndexPe(html: string, now = Date.now()): { pe: number; period: string } | undefined {
  const section = html.match(/Index Characteristics[\s\S]{0,200}?as of\s+([A-Z][a-z]{2} \d{1,2} 20\d{2})([\s\S]{0,2000}?)<\/table>/);
  const pe = Number(section?.[2].match(/>\s*Price\/Earnings\s*<\/th>\s*<td[^>]*>\s*([0-9]+\.[0-9]+)/)?.[1]);
  const asOf = section ? Date.parse(`${section[1]} UTC`) : Number.NaN;
  if (!(pe > 5 && pe < 80) || !(asOf <= now && now - asOf <= 14 * 86_400_000)) return undefined;
  const [year, month, day] = new Date(asOf).toISOString().slice(0, 10).split('-');
  return { pe, period: `${day}/${month}/${year}` };
}

export function extractRssItems(xml: string): Array<{
  title: string;
  pubYear?: number;
  pubMonth?: number;
  pubDay?: number;
}> {
  const itemBlocks = [...xml.matchAll(/<item\b[^>]*>([\s\S]*?)<\/item>/gi)];
  if (itemBlocks.length > 0) {
    const out: Array<{ title: string; pubYear?: number; pubMonth?: number; pubDay?: number }> = [];
    for (const block of itemBlocks) {
      const inner = block[1];
      const titleMatch = inner.match(/<title[^>]*>([\s\S]*?)<\/title>/i);
      if (!titleMatch) continue;
      const title = decodeHtmlEntities(titleMatch[1]);
      if (!title) continue;
      const pubMatch = inner.match(/<pubDate>([^<]+)<\/pubDate>/i);
      let pubYear: number | undefined;
      let pubMonth: number | undefined;
      let pubDay: number | undefined;
      if (pubMatch) {
        const parsedTs = Date.parse(pubMatch[1].trim());
        if (Number.isFinite(parsedTs)) {
          const d = new Date(parsedTs + 7 * 3_600_000);
          pubYear = d.getUTCFullYear();
          pubMonth = d.getUTCMonth() + 1;
          pubDay = d.getUTCDate();
        }
      }
      out.push({ title, pubYear, pubMonth, pubDay });
    }
    return out;
  }
  return [...xml.matchAll(/<title[^>]*>([\s\S]*?)<\/title>/gi)]
    .map((m) => ({ title: decodeHtmlEntities(m[1]) }))
    .filter((item) => Boolean(item.title));
}

// Headlines about one partner, one sector, a half month or a forecast are not the national YTD balance.
const NON_NATIONAL_TRADE_HEADLINE = new RegExp(
  [
    '(?:từ|với|sang|ở|tại)\\s+\\p{Lu}',
    '(?<!\\p{L})(?:Trung Quốc|Hàn Quốc|ASEAN|Mỹ|Hoa Kỳ|EU|Nhật Bản|Thái Lan|Malaysia|Indonesia|Ấn Độ|Nga|Đài Loan|Singapore|Campuchia|Australia)(?!\\p{L})',
    '[Kk]hu vực|[Nn]ửa (?:đầu|cuối)|[Dd]ự báo|[Dd]ự kiến|có thể|[Kk]ịch bản|[Mm]ục tiêu',
  ].join('|'),
  'u',
);

// A level, not a change: "qua đêm neo mức 4,9%" matches, "qua đêm giảm 0,9 điểm %" does not.
const OVERNIGHT_LEVEL_RE =
  /qua đêm[^0-9%,;:]{0,20}?(?:mức|còn|về|lên|xuống|ở)\s*(\d{1,2}(?:[.,]\d{1,2})?)\s*%/i;

/** Latest VND overnight interbank rate stated in a headline of the past 10 days. */
export function parseOvernightRateRss(xml: string, now = Date.now()): { ratePct: number; period: string } | undefined {
  let best: { ratePct: number; publishedAt: number } | undefined;
  for (const item of xml.matchAll(/<item\b[^>]*>([\s\S]*?)<\/item>/gi)) {
    const title = decodeHtmlEntities(item[1].match(/<title[^>]*>([\s\S]*?)<\/title>/i)?.[1] ?? '');
    const publishedAt = Date.parse(item[1].match(/<pubDate>([^<]+)<\/pubDate>/i)?.[1] ?? '');
    if (!Number.isFinite(publishedAt) || publishedAt > now || now - publishedAt > 10 * 86_400_000) continue;
    if (/USD|đô la/i.test(title)) continue;
    const ratePct = Number(title.match(OVERNIGHT_LEVEL_RE)?.[1].replace(',', '.'));
    if (!(ratePct > 0.05 && ratePct < 25)) continue;
    if (!best || publishedAt > best.publishedAt) best = { ratePct, publishedAt };
  }
  if (!best) return undefined;
  const [year, month, day] = new Date(best.publishedAt + 7 * 3_600_000).toISOString().slice(0, 10).split('-');
  return { ratePct: best.ratePct, period: `${day}/${month}/${year}` };
}

export function parseVietnameseMonthsPhrase(phrase: string): number {
  const s = phrase.toLowerCase().replace(/\s+/g, ' ').trim();
  if (s.includes('cả năm')) return 12;
  const numMatch = s.match(/\b(1[0-2]|[2-9])\s*tháng\b/);
  if (numMatch) return Number(numMatch[1]);
  const orderedWords: Array<[string, number]> = [
    ['mười hai', 12],
    ['mười một', 11],
    ['mười', 10],
    ['chín', 9],
    ['tám', 8],
    ['bảy', 7],
    ['sáu', 6],
    ['năm', 5],
    ['bốn', 4],
    ['ba', 3],
    ['hai', 2],
  ];
  for (const [word, mVal] of orderedWords) {
    if (s.includes(`${word} tháng`)) return mVal;
  }
  return 0;
}

const VN_MONTH_WORDS = ['một', 'hai', 'ba', 'tư', 'năm', 'sáu', 'bảy', 'tám', 'chín', 'mười', 'mười một', 'mười hai'];

/** "11" or "Mười Một" -> 11; 0 when unknown. */
function parseVietnameseMonthNumber(raw: string): number {
  return Number(raw) || VN_MONTH_WORDS.indexOf(raw.toLowerCase().replace(/\s+/g, ' ')) + 1;
}

/** A January post reports December of the year before. */
function statYearOfMonth(month: number, explicitYear: string | undefined, postDate: string | undefined): number | undefined {
  if (explicitYear) return Number(explicitYear);
  if (!postDate) return undefined;
  const postYear = Number(postDate.slice(0, 4));
  return month > Number(postDate.slice(5, 7)) ? postYear - 1 : postYear;
}

/** NSO follows the national figure with per-province ones ("tăng ở 33 địa phương, riêng tỉnh Sơn La giảm 7,5%"): keep only the text before them. */
function nationalClause(raw: string | undefined): string {
  return (raw ?? '').split(/địa\s+phương|tỉnh|thành\s+phố|riêng|trong\s+đó/i)[0];
}

/**
 * Extracts official NSO/GSO (`nso.gov.vn`) cumulative YTD Average CPI, Core CPI, and cumulative YTD Trade Balance
 * (with Google News RSS fallback) plus Vietcombank commercial USD sell rate — strictly guarded by statistical year
 * and GSO release calendar so prior-year or mismatched mid-month figures never distort N-month comparisons.
 */
export function parseVietnamOfficialYtdContext(params: {
  nsoPostsJson?: string;
  cpiRssXml?: string;
  tradeRssXml?: string;
  vcbFxXml?: string;
  now?: number;
}): Partial<VietnamLiveMacroPulse> {
  const out: Partial<VietnamLiveMacroPulse> = {};
  const fieldMeta: Partial<Record<VietnamMacroPulseFieldKey, MacroFieldMeta>> = {};
  const ts = params.now ?? Date.now();
  const vnNow = new Date(ts + 7 * 3_600_000);
  const currentYear = vnNow.getUTCFullYear();
  const currentMonth = vnNow.getUTCMonth() + 1;
  const dayOfMonth = vnNow.getUTCDate();
  // GSO releases cumulative M-month CPI & trade around the 6th of month M+1, and the first multi-month
  // figure of a year (2T) only in early March: until then the latest YTD figure is last year's 12T.
  const isEarlyNewYear = currentMonth <= 2 || (currentMonth === 3 && dayOfMonth < 6);
  const targetStatYear = isEarlyNewYear ? currentYear - 1 : currentYear;
  const maxPublishedMonths = isEarlyNewYear
    ? 12
    : Math.max(2, currentMonth - (dayOfMonth < 3 ? 2 : 1));

  if (params.vcbFxXml) {
    const vcbMatch = params.vcbFxXml.match(/CurrencyCode=["']USD["'][^>]*Sell=["']([0-9,.]+)["']/i);
    const dateMatch = params.vcbFxXml.match(/<DateTime>\s*(\d{1,2})\/(\d{1,2})\/(\d{4})\s+(\d{1,2}):(\d{2}):(\d{2})\s+(AM|PM)\s*<\/DateTime>/i);
    if (vcbMatch && dateMatch) {
      const num = Number(vcbMatch[1].replace(/,/g, ''));
      const [, monthText, dayText, yearText, hourText, minuteText, secondText, meridiem] = dateMatch;
      const month = Number(monthText), day = Number(dayText), year = Number(yearText);
      const hour = Number(hourText), minute = Number(minuteText), second = Number(secondText);
      const date = new Date(Date.UTC(year, month - 1, day));
      const validDate = date.getUTCFullYear() === year && date.getUTCMonth() === month - 1 && date.getUTCDate() === day;
      const timestamp = Date.UTC(year, month - 1, day, hour % 12 + (meridiem.toUpperCase() === 'PM' ? 12 : 0) - 7, minute, second);
      if (Number.isFinite(num) && num > 18_000 && num < 40_000 && validDate &&
        hour >= 1 && hour <= 12 && minute < 60 && second < 60 && timestamp <= ts) {
        out.vcbSellUsdVnd = Math.round(num);
        fieldMeta.vcbSellUsdVnd = {
          source: 'Vietcombank',
          period: `${String(day).padStart(2, '0')}/${String(month).padStart(2, '0')}/${year}`,
          fetchedAt: ts,
          retained: false,
        };
      } else {
        console.warn('[markets] Vietcombank USD rate or source timestamp is invalid');
      }
    } else if (vcbMatch) {
      console.warn('[markets] Vietcombank USD rate has no valid source timestamp');
    }
  }

  // 1. Primary Authoritative Source: Official Cục Thống kê (NSO Vietnam `www.nso.gov.vn`) REST JSON posts
  if (params.nsoPostsJson) {
    try {
      const posts = JSON.parse(params.nsoPostsJson) as Array<{
        date?: string;
        title?: { rendered?: string };
        content?: { rendered?: string };
      }>;
      if (Array.isArray(posts)) {
        let bestCpiScore = -1;
        let bestTradeMonths = 0;
        let bestIipScore = -1;
        // Year-on-year CPI by month index (year * 12 + month); posts come newest first, so the first value wins.
        const monthlyCpi = new Map<number, number>();

        for (const post of posts) {
          const postYear = post.date ? Number(post.date.slice(0, 4)) : undefined;
          if (postYear && postYear < targetStatYear) continue;

          const plain = decodeHtmlEntities(
            `${post.title?.rendered ?? ''}. ${post.content?.rendered ?? ''}`,
          );

          const cpiMatches = [
            ...plain.matchAll(
              /Bình\s+quân\s+((?:1[0-2]|[2-9]|mười\s+hai|mười\s+một|mười|chín|tám|bảy|sáu|năm|bốn|ba|hai)\s+tháng|cả\s+năm)\s+năm\s+(20\d{2})\s*,\s*CPI\s+tăng\s+([0-9]+[.,][0-9]+)\s*%/gi,
            ),
            ...plain.matchAll(
              /CPI\s+bình\s+quân\s+((?:1[0-2]|[2-9]|mười\s+hai|mười\s+một|mười|chín|tám|bảy|sáu|năm|bốn|ba|hai)\s+tháng|cả\s+năm)\s+năm\s+(20\d{2})\s+tăng\s+([0-9]+[.,][0-9]+)\s*%/gi,
            ),
          ];

          for (const m of cpiMatches) {
            const months = parseVietnameseMonthsPhrase(m[1]);
            const statYear = Number(m[2]);
            const avgCpi = Number(m[3].replace(',', '.'));
            const nearbySlice = plain.slice(m.index ?? 0, (m.index ?? 0) + 220);
            const coreSubMatch = nearbySlice.match(/lạm\s+phát\s+cơ\s+bản[^0-9]{0,25}?([0-9]+[.,][0-9]+)\s*%/i);
            const coreCpi = coreSubMatch ? Number(coreSubMatch[1].replace(',', '.')) : undefined;
            if (statYear !== targetStatYear || months < 2 || months > maxPublishedMonths) continue;
            if (!Number.isFinite(avgCpi) || avgCpi <= 0 || avgCpi >= 25) continue;

            const score = months * 10 + (coreCpi !== undefined && Number.isFinite(coreCpi) ? 3 : 0);
            if (score > bestCpiScore) {
              bestCpiScore = score;
              out.ytdCpiMonths = months;
              out.ytdAvgCpiPct = Number(avgCpi.toFixed(2));
              const periodLabel = `${months}T/${statYear}`;
              fieldMeta.ytdAvgCpiPct = {
                source: 'Cục Thống kê (NSO)',
                period: periodLabel,
                fetchedAt: ts,
                retained: false,
              };
              if (coreCpi !== undefined && Number.isFinite(coreCpi) && coreCpi > 0 && coreCpi < 25) {
                out.ytdCoreCpiPct = Number(coreCpi.toFixed(2));
                fieldMeta.ytdCoreCpiPct = {
                  source: 'Cục Thống kê (NSO)',
                  period: periodLabel,
                  fetchedAt: ts,
                  retained: false,
                };
              }
            }
          }

          const tradeMatches = [
            ...plain.matchAll(
              /(?:cán\s+cân\s+thương\s+mại\s+hàng\s+hóa|tính\s+chung)\s+((?:1[0-2]|[2-9]|mười\s+hai|mười\s+một|mười|chín|tám|bảy|sáu|năm|bốn|ba|hai)\s+tháng|cả\s+năm)(?:\s+(?:đầu\s+)?năm\s+(20\d{2}))?(?:\s+ước\s+tính|\s+sơ\s+bộ)?\s+(nhập\s+siêu|xuất\s+siêu)\s+([0-9]+[.,][0-9]+)\s*t[ỷỉ]\s*USD/gi,
            ),
          ];

          for (const tm of tradeMatches) {
            const months = parseVietnameseMonthsPhrase(tm[1]);
            const statYear = tm[2] ? Number(tm[2]) : postYear;
            if (statYear !== undefined && statYear !== targetStatYear) continue;
            // Posts come newest first: on a tie keep the newer (possibly revised) figure.
            if (months < 2 || months > maxPublishedMonths || months <= bestTradeMonths) continue;

            const val = Number(tm[4].replace(',', '.'));
            if (!Number.isFinite(val) || val <= 0 || val >= 100) continue;

            bestTradeMonths = months;
            const isDeficit = /nhập\s+siêu/i.test(tm[3]);
            out.ytdTradeBalanceBillionUsd = isDeficit ? -Number(val.toFixed(2)) : Number(val.toFixed(2));
            fieldMeta.ytdTradeBalanceBillionUsd = {
              source: 'Cục Thống kê (NSO)',
              period: `${months}T/${targetStatYear}`,
              fetchedAt: ts,
              retained: false,
            };
          }

          for (const cm of plain.matchAll(
            /(?:CPI\)?|chỉ\s+số\s+giá\s+tiêu\s+dùng)\s+tháng\s+(1[0-2]|0?[1-9]|mười\s+hai|mười\s+một|mười|chín|tám|bảy|sáu|năm|tư|ba|hai|một)(?![\p{L}\d])(?:\s*(?:\/|năm)\s*(20\d{2}))?([\s\S]{0,260}?)(?:\.\s|$)/giu,
          )) {
            const mNum = parseVietnameseMonthNumber(cm[1]);
            const statYear = statYearOfMonth(mNum, cm[2], post.date);
            const yoy = nationalClause(cm[3]).match(/(tăng|giảm)\s+([0-9]+[.,][0-9]+)\s*%\s+so\s+với\s+cùng\s+kỳ/i);
            if (!statYear || !yoy) continue;
            const value = Number(yoy[2].replace(',', '.')) * (/giảm/i.test(yoy[1]) ? -1 : 1);
            const idx = statYear * 12 + mNum;
            if (value > -10 && value < 40 && !monthlyCpi.has(idx)) monthlyCpi.set(idx, value);
          }

          const iipMonthlyMatches = [
            ...plain.matchAll(
              /chỉ\s+số\s+sản\s+xuất\s+(?:toàn\s+ngành\s+)?công\s+nghiệp(?:\s*\(IIP\))?\s+tháng\s+(1[0-2]|0?[1-9]|mười\s+hai|mười\s+một|mười|chín|tám|bảy|sáu|năm|tư|ba|hai|một)(?![\p{L}\d])(?:\s*(?:\/|năm)\s*(20\d{2}))?([\s\S]{0,180}?)(?:\.\s|;|$)/giu,
            ),
          ];
          for (const im of iipMonthlyMatches) {
            const mNum = parseVietnameseMonthNumber(im[1]);
            const statYear = statYearOfMonth(mNum, im[2], post.date);
            if (!statYear || mNum < 1 || mNum > 12) continue;
            const periodLabel = `T${mNum}/${statYear}`;
            if (!isFreshVietnamMonthlyPeriod(periodLabel, ts)) continue;

            const clause = nationalClause(im[3]);
            const yoyExplicit = clause.match(/(tăng|giảm)\s+([0-9]+[.,][0-9]+)\s*%\s+so\s+với\s+cùng\s+kỳ/i);
            const yoyDirect = !/so\s+với\s+(?:tháng|quý)\s+trước/i.test(clause)
              ? clause.match(/(tăng|giảm)\s+([0-9]+[.,][0-9]+)\s*%/i)
              : null;
            const chosen = yoyExplicit ?? yoyDirect;
            if (!chosen) continue;

            const rawVal = Number(chosen[2].replace(',', '.'));
            const signedVal = /giảm/i.test(chosen[1]) ? -rawVal : rawVal;
            if (!Number.isFinite(signedVal) || signedVal < -40 || signedVal > 60) continue;

            const score = statYear * 100 + mNum * 2 + 1;
            if (score > bestIipScore) {
              bestIipScore = score;
              out.iipYoyPct = Number(signedVal.toFixed(2));
              fieldMeta.iipYoyPct = {
                source: 'Cục Thống kê (NSO)',
                period: periodLabel,
                fetchedAt: ts,
                retained: false,
              };
            }
          }

          const iipCumMatches = [
            ...plain.matchAll(
              /chỉ\s+số\s+sản\s+xuất\s+(?:toàn\s+ngành\s+)?công\s+nghiệp(?:\s*\(IIP\))?\s+((?:1[0-2]|[2-9]|mười\s+hai|mười\s+một|mười|chín|tám|bảy|sáu|năm|bốn|ba|hai)\s+tháng|cả\s+năm)(?:\s+(?:đầu\s+)?năm\s+(20\d{2}))?([\s\S]{0,160}?)(?:\.\s|;|$)/gi,
            ),
          ];
          for (const ic of iipCumMatches) {
            const months = parseVietnameseMonthsPhrase(ic[1]);
            const statYear = ic[2] ? Number(ic[2]) : postYear;
            if (statYear !== targetStatYear || months < 2 || months > maxPublishedMonths) continue;
            const clause = nationalClause(ic[3]);
            const chosen =
              clause.match(/(tăng|giảm)\s+([0-9]+[.,][0-9]+)\s*%\s+so\s+với\s+cùng\s+kỳ/i) ??
              (!/so\s+với\s+(?:tháng|quý)\s+trước/i.test(clause)
                ? clause.match(/(tăng|giảm)\s+([0-9]+[.,][0-9]+)\s*%/i)
                : null);
            if (!chosen) continue;
            const rawVal = Number(chosen[2].replace(',', '.'));
            const signedVal = /giảm/i.test(chosen[1]) ? -rawVal : rawVal;
            if (!Number.isFinite(signedVal) || signedVal < -40 || signedVal > 60) continue;

            const score = statYear * 100 + months * 2;
            if (score > bestIipScore) {
              bestIipScore = score;
              out.iipYoyPct = Number(signedVal.toFixed(2));
              fieldMeta.iipYoyPct = {
                source: 'Cục Thống kê (NSO)',
                period: `${months}T/${targetStatYear}`,
                fetchedAt: ts,
                retained: false,
              };
            }
          }
        }

        if (monthlyCpi.size > 0) {
          const latestIdx = Math.max(...monthlyCpi.keys());
          const month = ((latestIdx - 1) % 12) + 1;
          const period = `T${month}/${(latestIdx - month) / 12}`;
          if (isFreshVietnamMonthlyPeriod(period, ts)) {
            out.monthlyCpiPct = monthlyCpi.get(latestIdx);
            const previous = monthlyCpi.get(latestIdx - 1);
            if (previous !== undefined) out.monthlyCpiPrevPct = previous;
            fieldMeta.monthlyCpiPct = { source: 'Cục Thống kê (NSO)', period, fetchedAt: ts, retained: false };
          }
        }
      }
    } catch {
      // Fallback cleanly to RSS if NSO JSON is malformed
    }
  }

  const isStaleItemYear = (rawTitle: string, pubYear?: number): boolean => {
    if (pubYear !== undefined && pubYear < targetStatYear) return true;
    const boundYearMatch = rawTitle.match(/(?:tháng(?:\s+đầu)?(?:\s+năm)?|năm|\/)\s*(20\d{2})\b/i);
    if (boundYearMatch && Number(boundYearMatch[1]) !== targetStatYear) return true;
    const allYears = [...rawTitle.matchAll(/\b(20\d{2})\b/g)].map((m) => Number(m[1]));
    if (allYears.length > 0 && !allYears.includes(targetStatYear)) return true;
    return false;
  };

  // 2. Secondary Fallback: Google News RSS (only when NSO JSON did not populate CPI or Trade)
  if (out.ytdAvgCpiPct === undefined && params.cpiRssXml) {
    const items = extractRssItems(params.cpiRssXml);
    let bestScore = -1;
    for (const { title: rawTitle, pubYear } of items) {
      if (isStaleItemYear(rawTitle, pubYear)) continue;
      const months = parseVietnameseMonthsPhrase(rawTitle);
      if (months < 2 || months > maxPublishedMonths) continue;

      const cpiMatch = rawTitle.match(/CPI[^0-9]{0,40}?tăng\s+([0-9]+[.,][0-9]+)\s*%/i);
      const coreMatch = rawTitle.match(/lạm\s+phát\s+cơ\s+bản[^0-9]{0,40}?([0-9]+[.,][0-9]+)\s*%/i);
      if (!cpiMatch) continue;

      const avgCpi = Number(cpiMatch[1].replace(',', '.'));
      if (!Number.isFinite(avgCpi) || avgCpi <= 0 || avgCpi >= 25) continue;

      const hasExplicitTargetYear = rawTitle.includes(String(targetStatYear));
      const candidateScore = months * 10 + (hasExplicitTargetYear ? 4 : 0) + (coreMatch ? 2 : 0);
      if (candidateScore > bestScore) {
        bestScore = candidateScore;
        out.ytdCpiMonths = months;
        out.ytdAvgCpiPct = Number(avgCpi.toFixed(2));
        const periodLabel = `${months}T/${targetStatYear}`;
        fieldMeta.ytdAvgCpiPct = {
          source: 'Báo chí / GSO (RSS)',
          period: periodLabel,
          fetchedAt: ts,
          retained: false,
        };
        if (coreMatch) {
          const coreVal = Number(coreMatch[1].replace(',', '.'));
          if (Number.isFinite(coreVal) && coreVal > 0 && coreVal < 25) {
            out.ytdCoreCpiPct = Number(coreVal.toFixed(2));
            fieldMeta.ytdCoreCpiPct = {
              source: 'Báo chí / GSO (RSS)',
              period: periodLabel,
              fetchedAt: ts,
              retained: false,
            };
          }
        } else {
          delete out.ytdCoreCpiPct;
          delete fieldMeta.ytdCoreCpiPct;
        }
      }
    }
  }

  // NSO's page can lag a month behind the press: look there too when its trade period trails its CPI period.
  const nsoTradeMonths = Number(fieldMeta.ytdTradeBalanceBillionUsd?.period?.match(/^(\d+)T/)?.[1] ?? 0);
  if ((out.ytdTradeBalanceBillionUsd === undefined || nsoTradeMonths < (out.ytdCpiMonths ?? 0)) && params.tradeRssXml) {
    const items = extractRssItems(params.tradeRssXml);
    const targetMonths = out.ytdCpiMonths ?? maxPublishedMonths;
    const expectedGsoReleaseMonth = targetMonths === 12 ? 1 : targetMonths + 1;
    let bestTradeScore = -1;

    for (const { title: rawTitle, pubYear, pubMonth, pubDay } of items) {
      if (isStaleItemYear(rawTitle, pubYear)) continue;
      if (
        /\btrong\s+tháng\s+\d+/i.test(rawTitle) ||
        /^\s*tháng\s+\d+\b/i.test(rawTitle) ||
        /\bnửa\s+(?:đầu|cuối)\s+tháng\b/i.test(rawTitle) ||
        /\bdịch\s+vụ\b/i.test(rawTitle) ||
        /\bViệt\s+Nam\s*[-–]\s*[A-ZĐ]/u.test(rawTitle)
      ) {
        continue;
      }

      // Strip the trailing " - Publisher" so a publisher name never looks like a trade partner.
      if (NON_NATIONAL_TRADE_HEADLINE.test(rawTitle.replace(/\s+-\s+[^-]+$/, ''))) continue;

      const deficitMatch = rawTitle.match(/nhập\s+siêu[^0-9]{0,25}?([0-9]+[.,][0-9]+)\s*t[ỷỉ](?:\s*USD)?/i);
      const surplusMatch = rawTitle.match(/xuất\s+siêu[^0-9]{0,25}?([0-9]+[.,][0-9]+)\s*t[ỷỉ](?:\s*USD)?/i);
      let signedVal: number | undefined;
      if (deficitMatch) {
        const val = Number(deficitMatch[1].replace(',', '.'));
        if (Number.isFinite(val) && val > 0 && val < 100) signedVal = -Number(val.toFixed(2));
      } else if (surplusMatch && /\b\d+\s*tháng|cả\s+năm|đầu\s+năm\b/i.test(rawTitle)) {
        const val = Number(surplusMatch[1].replace(',', '.'));
        if (Number.isFinite(val) && val > 0 && val < 100) signedVal = Number(val.toFixed(2));
      }
      if (signedVal === undefined) continue;

      const explicitMonths = parseVietnameseMonthsPhrase(rawTitle);
      if (explicitMonths >= 2 && explicitMonths > maxPublishedMonths) continue;

      // Align cumulative trade horizon with NSO's full-month release window (days 1–14 of month M+1)
      // over Customs mid-month (15th) flash updates so N-month trade & N-month CPI stay strictly synchronized.
      let score = 50;
      if (explicitMonths === targetMonths) {
        score = 120;
      } else if (explicitMonths >= 2 && explicitMonths < targetMonths) {
        score = 20 + explicitMonths;
      } else if (pubMonth === expectedGsoReleaseMonth && pubDay !== undefined && pubDay <= 14) {
        score = 105;
      } else if (pubMonth === expectedGsoReleaseMonth && pubDay !== undefined && pubDay >= 15) {
        score = 65;
      } else if (pubMonth !== undefined && pubMonth < expectedGsoReleaseMonth) {
        score = 25 + pubMonth;
      }

      const resolved = explicitMonths >= 2 ? explicitMonths : targetMonths;
      if (score > bestTradeScore && resolved > nsoTradeMonths) {
        bestTradeScore = score;
        out.ytdTradeBalanceBillionUsd = signedVal;
        fieldMeta.ytdTradeBalanceBillionUsd = {
          source: 'Hải quan / GSO (RSS)',
          period: `${resolved}T/${targetStatYear}`,
          fetchedAt: ts,
          retained: false,
        };
      }
    }
  }

  if (Object.keys(fieldMeta).length > 0) {
    out.fieldMeta = fieldMeta;
  }

  return out;
}

export async function fetchVietnamAndGlobalMacroPulse(now: number): Promise<VietnamLiveMacroPulse | undefined> {
  const currentYear = new Date(now + 7 * 3_600_000).getUTCFullYear();
  const nsoApiUrl =
    'https://www.nso.gov.vn/wp-json/wp/v2/posts?categories=94,90,74&per_page=10&_fields=date,title,content';
  const cpiRssUrl = `https://news.google.com/rss/search?q=${encodeURIComponent(
    `"tháng" "CPI tăng" "lạm phát cơ bản" ${currentYear}`,
  )}&hl=vi&gl=VN&ceid=VN:vi`;
  const tradeRssUrl = `https://news.google.com/rss/search?q=${encodeURIComponent(
    `("nhập siêu" OR "xuất siêu") ("tỷ USD" OR "tỉ USD") "xuất nhập khẩu" ${currentYear} Việt Nam`,
  )}&hl=vi&gl=VN&ceid=VN:vi`;

  const officialPromise = fetchVietnamOfficialMacro(now);
  const [teIndRes, teBondRes, spPeRes, nsoRes, cpiRssRes, tradeRssRes, vcbRes, overnightRes] = await Promise.allSettled([
    fetchTextWithTimeout('https://tradingeconomics.com/vietnam/indicators', {
      timeoutMs: 6_500,
      retries: 0,
      userAgent: 'Mozilla/5.0',
    }),
    fetchTextWithTimeout('https://tradingeconomics.com/vietnam/government-bond-yield', {
      timeoutMs: 6_500,
      retries: 0,
      userAgent: 'Mozilla/5.0',
    }),
    fetchTextWithTimeout(SSGA_SPY_URL, {
      timeoutMs: 12_000,
      retries: 1,
      userAgent: 'Mozilla/5.0',
    }),
    fetchTextWithTimeout(nsoApiUrl, {
      timeoutMs: 12_000,
      retries: 1,
      userAgent: 'Mozilla/5.0',
    }),
    fetchTextWithTimeout(cpiRssUrl, {
      timeoutMs: 5_500,
      retries: 0,
      userAgent: 'Mozilla/5.0',
    }),
    fetchTextWithTimeout(tradeRssUrl, {
      timeoutMs: 5_500,
      retries: 0,
      userAgent: 'Mozilla/5.0',
    }),
    fetchTextWithTimeout('https://portal.vietcombank.com.vn/Usercontrols/TVPortal.TyGia/pXML.aspx', {
      timeoutMs: 5_500,
      retries: 0,
      userAgent: 'Mozilla/5.0',
    }),
    fetchTextWithTimeout(
      `https://news.google.com/rss/search?q=${encodeURIComponent('"lãi suất qua đêm" liên ngân hàng when:14d')}&hl=vi&gl=VN&ceid=VN:vi`,
      { timeoutMs: 6_500, retries: 1, userAgent: 'Mozilla/5.0' },
    ),
  ]);

  const indHtml = teIndRes.status === 'fulfilled' ? teIndRes.value.text : '';
  const bondHtml = teBondRes.status === 'fulfilled' ? teBondRes.value.text : '';
  const spPeHtml = spPeRes.status === 'fulfilled' ? spPeRes.value.text : '';
  const ytdContext = parseVietnamOfficialYtdContext({
    nsoPostsJson: nsoRes.status === 'fulfilled' ? nsoRes.value.text : undefined,
    cpiRssXml: cpiRssRes.status === 'fulfilled' ? cpiRssRes.value.text : undefined,
    tradeRssXml: tradeRssRes.status === 'fulfilled' ? tradeRssRes.value.text : undefined,
    vcbFxXml: vcbRes.status === 'fulfilled' ? vcbRes.value.text : undefined,
    now,
  });

  const vnParsed = parseTradingEconomicsVietnamHtml(indHtml, bondHtml, now);
  const spPe = parseSsgaIndexPe(spPeHtml, now);
  const sp500PeRatio = spPe?.pe;
  const overnight = overnightRes.status === 'fulfilled' ? parseOvernightRateRss(overnightRes.value.text, now) : undefined;
  // SBV and WiChart publish dated figures, so they win over page scraping and headlines —
  // except exact NSO IIP decimals and fresh NSO/TE quarterly GDP decimals outrank coarse WiChart 2-decimal ratios.
  const official = await officialPromise;
  const officialEffective: Partial<VietnamLiveMacroPulse> = { ...official };
  const officialMeta: Partial<Record<VietnamMacroPulseFieldKey, MacroFieldMeta>> = { ...(official.fieldMeta ?? {}) };

  const hasFreshTeGdp =
    vnParsed.quarterlyGdpPct !== undefined &&
    isFreshVietnamObservation('quarterlyGdpPct', vnParsed.fieldMeta?.quarterlyGdpPct?.period, now);
  if (hasFreshTeGdp) {
    delete officialEffective.quarterlyGdpPct;
    delete officialEffective.quarterlyGdpPrevPct;
    delete officialMeta.quarterlyGdpPct;
  }

  const monthIdx = (period?: string): number => {
    const m = period?.match(/^(?:T(\d{1,2})|(\d{1,2})T)\/(\d{4})$/);
    return m ? Number(m[3]) * 12 + Number(m[1] ?? m[2]) : 0;
  };
  if (
    ytdContext.iipYoyPct !== undefined &&
    monthIdx(ytdContext.fieldMeta?.iipYoyPct?.period) >= monthIdx(officialMeta.iipYoyPct?.period)
  ) {
    delete officialEffective.iipYoyPct;
    delete officialMeta.iipYoyPct;
  }
  delete officialEffective.fieldMeta;

  if (ytdContext.monthlyCpiPct !== undefined) {
    if (monthIdx(ytdContext.fieldMeta?.monthlyCpiPct?.period) < monthIdx(vnParsed.fieldMeta?.monthlyCpiPct?.period)) {
      delete ytdContext.monthlyCpiPct;
      delete ytdContext.monthlyCpiPrevPct;
      delete ytdContext.fieldMeta?.monthlyCpiPct;
    } else if (
      ytdContext.monthlyCpiPrevPct !== undefined ||
      monthIdx(ytdContext.fieldMeta?.monthlyCpiPct?.period) > monthIdx(vnParsed.fieldMeta?.monthlyCpiPct?.period)
    ) {
      // The other source's "previous month" belongs to an older month.
      delete vnParsed.monthlyCpiPrevPct;
    }
  }

  const mergedMeta: Partial<Record<VietnamMacroPulseFieldKey, MacroFieldMeta>> = {
    ...(vnParsed.fieldMeta ?? {}),
    ...(overnight
      ? { interbankRatePct: { source: 'Báo chí · thị trường LNH (RSS)', period: overnight.period, fetchedAt: now, retained: false } }
      : {}),
    ...(ytdContext.fieldMeta ?? {}),
    ...officialMeta,
    ...(sp500PeRatio !== undefined
      ? { sp500PeRatio: { source: 'State Street SPY', period: spPe!.period, fetchedAt: now, retained: false } }
      : {}),
  };

  const combined: VietnamLiveMacroPulse = {
    ...vnParsed,
    ...ytdContext,
    ...(overnight ? { interbankRatePct: overnight.ratePct } : {}),
    ...(sp500PeRatio !== undefined ? { sp500PeRatio } : {}),
    ...officialEffective,
    ...(Object.keys(mergedMeta).length > 0 ? { fieldMeta: mergedMeta } : {}),
    updatedAt: now,
  };
  if (officialEffective.manufacturingPmi !== undefined && officialEffective.manufacturingPmiPrev === undefined) {
    delete combined.manufacturingPmiPrev;
  }
  if (officialEffective.quarterlyGdpPct !== undefined && officialEffective.quarterlyGdpPrevPct === undefined) {
    delete combined.quarterlyGdpPrevPct;
  }

  const hasDataFields = Object.keys(combined).some((k) => k !== 'updatedAt' && k !== 'fieldMeta');
  return hasDataFields ? combined : undefined;
}

