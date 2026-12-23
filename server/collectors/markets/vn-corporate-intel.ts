import type {
  VnCorporateActionEvent,
  VnCorporateActionKind,
  VnInsiderTransactionItem,
  VnMarketCorporateCalendar,
  VnQuarterlyFinancialBar,
  VnSymbolCorporateIntel,
} from '@shared/types';
import { isMeetingDateOnly } from '@shared/corporate-events';
import { VN_TICKER_SECTOR_MAP } from '@shared/vn-ticker-tags';
import { setBounded } from '../../lib/bounded-map';
import { DEFAULT_BROWSER_UA, fetchJsonWithTimeout } from '../../lib/http';
import { decodeHtmlEntities } from '../news/dedup';

const MARKET_CALENDAR_TTL_MS = 15 * 60_000;
const SYMBOL_INTEL_TTL_MS = 30 * 60_000;
const NON_EQUITY_CODES = new Set([
  'BTC',
  'ETH',
  'SOL',
  'XRP',
  'BNB',
  'DOGE',
  'USDT',
  'USDC',
  'PAXG',
  'GOLD',
  'VIX',
]);

const TRACKED_VN_EQUITY_SET = new Set<string>(Object.keys(VN_TICKER_SECTOR_MAP));

let marketCalendarCache: { at: number; data: VnMarketCorporateCalendar } | null = null;
const symbolIntelCache = new Map<string, { at: number; data: VnSymbolCorporateIntel }>();

export function clearVnCorporateIntelCacheForTest(): void {
  marketCalendarCache = null;
  symbolIntelCache.clear();
}

export function isValidVnEquitySymbol(raw: string): boolean {
  const sym = raw.trim().toUpperCase();
  if (!/^[A-Z][A-Z0-9]{2,4}$/.test(sym)) return false;
  if (/^VN30F/.test(sym) || /^VNINDEX$/i.test(sym)) return false;
  if (NON_EQUITY_CODES.has(sym)) return false;
  return true;
}

export interface RawVndEventRow {
  id?: string | number;
  code?: string;
  group?: string;
  type?: string;
  typeDesc?: string;
  note?: string;
  dividend?: number | string;
  ratio?: number | string;
  disclosureDate?: string;
  effectiveDate?: string;
  expiredDate?: string;
  actualDate?: string;
}

export interface RawVndNewsRow {
  newsId?: string | number;
  tagCodes?: string;
  newsType?: string;
  newsTitle?: string;
  newsDate?: string;
  newsUrl?: string;
  dstockUrl?: string;
}

export interface RawVndFinancialRow {
  fiscalDate?: string;
  reportType?: string;
  modelType?: number;
  itemCode?: number;
  numericValue?: number;
}

function classifyCorporateEventKind(typeRaw: string, note: string): {
  kind: VnCorporateActionKind;
  defaultLabel: string;
} {
  const t = typeRaw.toUpperCase();
  if (t === 'DIVIDEND' || /cổ\s+tức[^.;]{0,35}bằng\s+tiền/i.test(note)) {
    return { kind: 'cash_dividend', defaultLabel: 'Cổ tức tiền mặt' };
  }
  if (
    t === 'STOCKDIV' ||
    t === 'KINDDIV' ||
    /cổ\s+tức[^.;]{0,35}cổ\s+phiếu|thưởng[^.;]{0,25}cổ\s+phiếu/i.test(note)
  ) {
    return { kind: 'stock_dividend', defaultLabel: 'Cổ tức / Thưởng CP' };
  }
  if (t === 'MEETING' || /đại\s+hội\s+đồng\s+cổ\s+đông|ĐHĐCĐ/i.test(note)) {
    return { kind: 'agm', defaultLabel: 'ĐHĐCĐ' };
  }
  if (
    t === 'LISTED' ||
    t === 'ISSUED' ||
    t === 'ISSUE' ||
    /niêm\s+yết\s+bổ\s+sung|giao\s+dịch\s+bổ\s+sung|phát\s+hành\s+thêm|quyền\s+mua/i.test(note)
  ) {
    return { kind: 'issue_listing', defaultLabel: 'Phát hành / NY bổ sung' };
  }
  return { kind: 'other', defaultLabel: 'Sự kiện DN' };
}

function extractCashVndPerShare(rawDividend: unknown, note: string): number | undefined {
  const direct = Number(rawDividend);
  if (Number.isFinite(direct) && direct >= 50 && direct <= 100_000) {
    return Math.round(direct);
  }
  const mVnd = note.match(/([0-9]{1,3}(?:[.,][0-9]{3})+|[0-9]{3,5})\s*(?:đồng|đ)\s*\/\s*(?:cp|cổ\s*phiếu)/i);
  if (mVnd?.[1]) {
    const parsed = Number(mVnd[1].replace(/[.,]/g, ''));
    if (Number.isFinite(parsed) && parsed >= 50 && parsed <= 100_000) return parsed;
  }
  const mPct = note.match(/bằng\s+tiền[^0-9%]{0,25}?tỷ\s+lệ\s+([0-9]{1,3}(?:[.,][0-9]{1,2})?)\s*%/i);
  if (mPct?.[1]) {
    const pct = Number(mPct[1].replace(',', '.'));
    if (Number.isFinite(pct) && pct > 0 && pct <= 200) return Math.round(pct * 100);
  }
  return undefined;
}

function extractRatioLabel(rawRatio: unknown, note: string): string | undefined {
  if (typeof rawRatio === 'string' && rawRatio.trim()) {
    const r = rawRatio.trim();
    if (/^\d+[:/]\d+/.test(r) || r.endsWith('%')) return r;
  }
  const mColon = note.match(/tỷ\s+lệ\s+([0-9]{1,4}\s*:\s*[0-9]{1,4}(?:[.,][0-9]+)?)/i);
  if (mColon?.[1]) return mColon[1].replace(/\s+/g, '');
  const mPct = note.match(/tỷ\s+lệ\s+([0-9]{1,3}(?:[.,][0-9]{1,2})?\s*%)/i);
  if (mPct?.[1]) return mPct[1].replace(/\s+/g, '');
  return undefined;
}

function normalizeIsoDate(raw: string | undefined): string | undefined {
  if (!raw) return undefined;
  const m = raw.trim().match(/^(\d{4}-\d{2}-\d{2})/);
  return m ? m[1] : undefined;
}

export function normalizeVndCorporateEvents(
  rows: readonly RawVndEventRow[],
  now = Date.now(),
  allowedSymbols?: ReadonlySet<string>,
): VnCorporateActionEvent[] {
  const vnTodayIso = new Date(now + 7 * 3_600_000).toISOString().slice(0, 10);
  const out: VnCorporateActionEvent[] = [];
  const seen = new Set<string>();

  for (const row of rows) {
    const symbol = String(row.code ?? '').trim().toUpperCase();
    if (!symbol || (allowedSymbols && !allowedSymbols.has(symbol))) continue;

    const note = decodeHtmlEntities(String(row.note ?? row.typeDesc ?? '').trim()).replace(/\s+/g, ' ');
    if (!note) continue;

    const { kind, defaultLabel } = classifyCorporateEventKind(String(row.type ?? ''), note);
    const exRightDate = normalizeIsoDate(row.effectiveDate);
    const recordDate = normalizeIsoDate(row.expiredDate);
    const executionDate = normalizeIsoDate(row.actualDate);
    const disclosureDate = normalizeIsoDate(row.disclosureDate);

    const dedupKey = `${symbol}:${kind}:${exRightDate ?? disclosureDate ?? ''}:${note.slice(0, 48)}`;
    if (seen.has(dedupKey)) continue;
    seen.add(dedupKey);

    const cashVndPerShare =
      kind === 'cash_dividend' ? extractCashVndPerShare(row.dividend, note) : undefined;
    const ratioLabel =
      kind === 'stock_dividend' || kind === 'issue_listing'
        ? extractRatioLabel(row.ratio, note)
        : undefined;

    const anchorDate = exRightDate ?? executionDate ?? recordDate;
    const isUpcoming = Boolean(anchorDate && anchorDate >= vnTodayIso);

    out.push({
      id: String(row.id ?? dedupKey),
      symbol,
      kind,
      typeLabel: row.typeDesc ? decodeHtmlEntities(String(row.typeDesc).trim()) : defaultLabel,
      note,
      ...(exRightDate ? { exRightDate } : {}),
      ...(recordDate ? { recordDate } : {}),
      ...(executionDate ? { executionDate } : {}),
      ...(disclosureDate ? { disclosureDate } : {}),
      ...(cashVndPerShare !== undefined ? { cashVndPerShare } : {}),
      ...(ratioLabel ? { ratioLabel } : {}),
      isUpcoming,
    });
  }

  return out;
}

function parseShareVolume(title: string): number | undefined {
  const m = title.match(/([0-9]{1,3}(?:[.,][0-9]{3})+)\s*(?:CP|cổ\s*phiếu)\b/i);
  if (!m?.[1]) return undefined;
  const n = Number(m[1].replace(/[.,]/g, ''));
  return Number.isFinite(n) && n > 0 && n <= 5_000_000_000 ? n : undefined;
}

export function normalizeVndInsiderNews(
  rows: readonly RawVndNewsRow[],
  allowedSymbols?: ReadonlySet<string>,
): VnInsiderTransactionItem[] {
  const out: VnInsiderTransactionItem[] = [];
  const seen = new Set<string>();

  for (const row of rows) {
    const title = decodeHtmlEntities(String(row.newsTitle ?? '').trim()).replace(/\s+/g, ' ');
    if (!title) continue;

    const tagCandidates = String(row.tagCodes ?? '')
      .split(',')
      .map((s) => s.trim().toUpperCase())
      .filter((s) => isValidVnEquitySymbol(s));
    const titlePrefixMatch = title.match(/^([A-Z][A-Z0-9]{2,4})\s*:/);
    if (titlePrefixMatch?.[1] && isValidVnEquitySymbol(titlePrefixMatch[1])) {
      tagCandidates.unshift(titlePrefixMatch[1]);
    }

    const symbol = allowedSymbols
      ? tagCandidates.find((s) => allowedSymbols.has(s))
      : tagCandidates[0];
    if (!symbol) continue;

    const date = normalizeIsoDate(row.newsDate) ?? '';
    const dedupKey = `${symbol}:${date}:${title.toLowerCase()}`;
    if (seen.has(dedupKey)) continue;
    seen.add(dedupKey);

    const hasBuy = /\b(?:đăng\s+ký\s+mua|đã\s+mua|mua\s+vào|nhận\s+chuyển\s+nhượng|giao\s+dịch\s+mua)\b|\bmua\s+[0-9]/i.test(
      title,
    );
    const hasSell = /\b(?:đăng\s+ký\s+bán|đã\s+bán|bán\s+ra|thoái\s+vốn|giao\s+dịch\s+bán)\b|\bbán\s+[0-9]/i.test(
      title,
    );
    const action: VnInsiderTransactionItem['action'] =
      hasBuy && !hasSell ? 'buy' : hasSell && !hasBuy ? 'sell' : 'other';

    const status: VnInsiderTransactionItem['status'] =
      row.newsType === 'investor_trans_result' || /\b(?:đã\s+mua|đã\s+bán|kết\s+quả\s+giao\s+dịch)\b/i.test(title)
        ? 'completed'
        : 'registered';

    const stripped = title.replace(new RegExp(`^${symbol}\\s*:\\s*`, 'i'), '').trim();
    const actorSummary = stripped.length > 76 ? `${stripped.slice(0, 73)}...` : stripped;
    const volumeShares = parseShareVolume(title);
    const rawUrl = row.newsUrl || row.dstockUrl;
    const url = rawUrl && /^https?:\/\//i.test(rawUrl) ? rawUrl : undefined;

    out.push({
      id: String(row.newsId ?? dedupKey),
      symbol,
      date,
      action,
      status,
      actorSummary,
      title,
      ...(volumeShares !== undefined ? { volumeShares } : {}),
      ...(url ? { url } : {}),
    });
  }

  return out;
}

function quarterLabelFromDate(fiscalDate: string): string {
  const m = fiscalDate.match(/^(\d{4})-(\d{2})-\d{2}$/);
  if (!m) return fiscalDate;
  const yrShort = m[1]!.slice(2);
  const month = Number(m[2]);
  const q = Math.max(1, Math.min(4, Math.ceil(month / 3)));
  return `Q${q}/${yrShort}`;
}

function prevYearFiscalDate(fiscalDate: string): string | undefined {
  const m = fiscalDate.match(/^(\d{4})(-\d{2}-\d{2})$/);
  if (!m) return undefined;
  return `${Number(m[1]) - 1}${m[2]}`;
}

function round2(val: number): number {
  const r = Number(val.toFixed(2));
  return Object.is(r, -0) ? 0 : r;
}

function round1(val: number): number {
  const r = Number(val.toFixed(1));
  return Object.is(r, -0) ? 0 : r;
}

export function normalizeVndFinancialStatements(
  rows: readonly RawVndFinancialRow[],
  mode: 'quarter' | 'annual_and_plan',
): VnQuarterlyFinancialBar[] {
  const bucketMap = new Map<
    string,
    {
      fiscalDate: string;
      reportType: string;
      items: Map<number, number>;
    }
  >();

  for (const r of rows) {
    const fd = normalizeIsoDate(r.fiscalDate);
    const rt = String(r.reportType ?? '').toUpperCase();
    const ic = Number(r.itemCode);
    const val = Number(r.numericValue);
    if (!fd || !Number.isFinite(ic) || !Number.isFinite(val)) continue;
    if (mode === 'quarter' && rt !== 'QUARTER') continue;
    if (mode === 'annual_and_plan' && rt !== 'ANNUAL' && rt !== 'ESTIMATION') continue;

    const key = `${rt}:${fd}`;
    let entry = bucketMap.get(key);
    if (!entry) {
      entry = { fiscalDate: fd, reportType: rt, items: new Map() };
      bucketMap.set(key, entry);
    }
    if (!entry.items.has(ic)) {
      entry.items.set(ic, val);
    }
  }

  const parsedPeriods: Array<{
    key: string;
    fiscalDate: string;
    reportKind: 'quarter' | 'annual' | 'plan';
    periodLabel: string;
    revenueBillionVnd?: number;
    netProfitBillionVnd?: number;
  }> = [];

  for (const [key, entry] of bucketMap) {
    const items = entry.items;
    // Revenue priority: 21001 (Net Revenue) -> 21000 (Gross/Brokerage Revenue) -> 88888 (Bank TOI) -> 421701 (Bank NII)
    const revVnd =
      items.get(21001) ?? items.get(21000) ?? items.get(88888) ?? items.get(421701);
    // NPAT priority: 23003 (Total NPAT) -> 23000 (Parent NPAT)
    const npatVnd = items.get(23003) ?? items.get(23000);

    if (revVnd === undefined && npatVnd === undefined) continue;
    // The source sends 0/0 for a year with no published plan: that is "no plan", not a target of zero.
    if (entry.reportType === 'ESTIMATION' && !revVnd && !npatVnd) continue;

    const yearStr = entry.fiscalDate.slice(0, 4);
    const reportKind: 'quarter' | 'annual' | 'plan' =
      entry.reportType === 'QUARTER'
        ? 'quarter'
        : entry.reportType === 'ESTIMATION'
          ? 'plan'
          : 'annual';
    const periodLabel =
      reportKind === 'quarter'
        ? quarterLabelFromDate(entry.fiscalDate)
        : reportKind === 'plan'
          ? `KH ${yearStr}`
          : yearStr;

    parsedPeriods.push({
      key,
      fiscalDate: entry.fiscalDate,
      reportKind,
      periodLabel,
      ...(revVnd !== undefined ? { revenueBillionVnd: round2(revVnd / 1e9) } : {}),
      ...(npatVnd !== undefined ? { netProfitBillionVnd: round2(npatVnd / 1e9) } : {}),
    });
  }

  // Sort chronologically ascending (actuals before plan on same date)
  parsedPeriods.sort(
    (a, b) =>
      a.fiscalDate.localeCompare(b.fiscalDate) ||
      (a.reportKind === 'plan' ? 1 : 0) - (b.reportKind === 'plan' ? 1 : 0),
  );

  // Deduplicate if both ANNUAL and ESTIMATION exist for the same year: prefer actual ANNUAL
  const deduped: typeof parsedPeriods = [];
  const actualDates = new Set(
    parsedPeriods.filter((p) => p.reportKind !== 'plan').map((p) => p.fiscalDate),
  );
  for (const p of parsedPeriods) {
    if (p.reportKind === 'plan' && actualDates.has(p.fiscalDate)) continue;
    deduped.push(p);
  }
  const plans = new Map(parsedPeriods.filter((p) => p.reportKind === 'plan').map((p) => [p.fiscalDate, p]));

  const byDateActual = new Map(
    deduped.filter((p) => p.reportKind !== 'plan').map((p) => [p.fiscalDate, p]),
  );

  const enriched: VnQuarterlyFinancialBar[] = deduped.map((curr) => {
    const prevDate = prevYearFiscalDate(curr.fiscalDate);
    const prev = curr.reportKind !== 'plan' && prevDate ? byDateActual.get(prevDate) : undefined;

    let revenueYoyPct: number | undefined;
    if (
      curr.revenueBillionVnd !== undefined &&
      prev?.revenueBillionVnd !== undefined &&
      Math.abs(prev.revenueBillionVnd) > 0.01
    ) {
      const pct = ((curr.revenueBillionVnd - prev.revenueBillionVnd) / Math.abs(prev.revenueBillionVnd)) * 100;
      if (Number.isFinite(pct) && Math.abs(pct) <= 999) revenueYoyPct = round1(pct);
    }

    let netProfitYoyPct: number | undefined;
    if (
      curr.netProfitBillionVnd !== undefined &&
      prev?.netProfitBillionVnd !== undefined &&
      Math.abs(prev.netProfitBillionVnd) > 0.01
    ) {
      const pct =
        ((curr.netProfitBillionVnd - prev.netProfitBillionVnd) / Math.abs(prev.netProfitBillionVnd)) * 100;
      if (Number.isFinite(pct) && Math.abs(pct) <= 999) netProfitYoyPct = round1(pct);
    }

    return {
      periodLabel: curr.periodLabel,
      fiscalDate: curr.fiscalDate,
      reportKind: curr.reportKind,
      ...(curr.reportKind === 'annual' && plans.get(curr.fiscalDate)?.revenueBillionVnd
        ? { planRevenueBillionVnd: plans.get(curr.fiscalDate)!.revenueBillionVnd }
        : {}),
      ...(curr.revenueBillionVnd !== undefined ? { revenueBillionVnd: curr.revenueBillionVnd } : {}),
      ...(curr.netProfitBillionVnd !== undefined ? { netProfitBillionVnd: curr.netProfitBillionVnd } : {}),
      ...(revenueYoyPct !== undefined ? { revenueYoyPct } : {}),
      ...(netProfitYoyPct !== undefined ? { netProfitYoyPct } : {}),
    };
  });

  return enriched.slice(-8);
}

// shortcut: typed in from HPT's audited statements (fiscal year 01/04-31/03, keyed by starting year) because
// no data vendor carries them; add the next year when HPT publishes it each June.
const HPT_REPORTS = 'https://hpt.vn/res/stockholder/documents/';
const HPT_AUDITED = [
  { fiscalDate: '2024-12-31', revenue: 1_373_926_438_821, netProfit: 30_524_333_020, file: 'Bao%20cao%20kiem%20toan%20HPT%2031032025%20signed1.pdf' },
  { fiscalDate: '2025-12-31', revenue: 1_932_152_541_339, netProfit: 37_750_742_350, file: 'Bao%20cao%20kiem%20toan%202025%20signed1.pdf' },
];

export function hptAnnualBars(symbol: string, rows: readonly RawVndFinancialRow[]): VnQuarterlyFinancialBar[] {
  if (symbol !== 'HPT') return normalizeVndFinancialStatements(rows, 'annual_and_plan');
  // Fill only the metrics the vendor lacks, so a partial vendor filing still gets the audited rest.
  const has = (date: string, ...codes: number[]) =>
    rows.some(
      (r) =>
        String(r.reportType).toUpperCase() === 'ANNUAL' &&
        normalizeIsoDate(r.fiscalDate) === date &&
        codes.includes(Number(r.itemCode)),
    );
  const added = HPT_AUDITED.flatMap((y) =>
    [
      ...(has(y.fiscalDate, 21001, 21000) ? [] : [{ itemCode: 21001, numericValue: y.revenue }]),
      ...(has(y.fiscalDate, 23003, 23000) ? [] : [{ itemCode: 23003, numericValue: y.netProfit }]),
    ].map((item) => ({ ...item, fiscalDate: y.fiscalDate, reportType: 'ANNUAL' })),
  );
  const bars = normalizeVndFinancialStatements(
    [...rows, ...added],
    'annual_and_plan',
  );
  return bars.map((bar) => {
    const source =
      bar.reportKind === 'annual' && added.some((r) => r.fiscalDate === bar.fiscalDate)
        ? HPT_AUDITED.find((y) => y.fiscalDate === bar.fiscalDate)
        : undefined;
    return source ? { ...bar, sourceUrl: HPT_REPORTS + source.file } : bar;
  });
}

/** Drops extra-share listing rows and folds a meeting into the ex-rights entry that leads to it. */
export function tidyCorporateEvents(events: readonly VnCorporateActionEvent[]): VnCorporateActionEvent[] {
  return events.filter(
    (ev) =>
      ev.kind !== 'issue_listing' &&
      !(
        isMeetingDateOnly(ev) &&
        events.some(
          (other) =>
            other !== ev &&
            other.kind === 'agm' &&
            other.symbol === ev.symbol &&
            other.note === ev.note &&
            other.executionDate === ev.exRightDate,
        )
      ),
  );
}

/** Registrations older than a year no longer say anything about what insiders are doing. */
export function recentInsiderDeals(deals: readonly VnInsiderTransactionItem[], now: number): VnInsiderTransactionItem[] {
  const since = new Date(now + 7 * 3_600_000 - 365 * 24 * 3_600_000).toISOString().slice(0, 10);
  return deals.filter((deal) => deal.date >= since);
}

interface VndListPayload<T> {
  data?: T[];
}

export async function fetchVnMarketCorporateCalendar(
  now = Date.now(),
): Promise<VnMarketCorporateCalendar | null> {
  if (marketCalendarCache && now - marketCalendarCache.at <= MARKET_CALENDAR_TTL_MS) {
    return marketCalendarCache.data;
  }

  const eventsUrl =
    'https://api-finfo.vndirect.com.vn/v4/events?q=locale:VN~type:DIVIDEND,STOCKDIV,KINDDIV,MEETING&size=120&sort=effectiveDate:desc';
  const insiderUrl =
    'https://api-finfo.vndirect.com.vn/v4/news?q=locale:VN~newsType:investor_trans_register,investor_trans_result&size=80&sort=newsDate:desc';

  const [evRes, inRes] = await Promise.allSettled([
    fetchJsonWithTimeout<VndListPayload<RawVndEventRow>>(eventsUrl, {
      timeoutMs: 7_500,
      retries: 0,
      userAgent: DEFAULT_BROWSER_UA,
    }),
    fetchJsonWithTimeout<VndListPayload<RawVndNewsRow>>(insiderUrl, {
      timeoutMs: 7_500,
      retries: 0,
      userAgent: DEFAULT_BROWSER_UA,
    }),
  ]);

  const rawEvents = evRes.status === 'fulfilled' ? (evRes.value?.data ?? []) : [];
  const rawInsiders = inRes.status === 'fulfilled' ? (inRes.value?.data ?? []) : [];
  if (rawEvents.length === 0 && rawInsiders.length === 0) {
    return null;
  }

  const allEvents = tidyCorporateEvents(normalizeVndCorporateEvents(rawEvents, now, TRACKED_VN_EQUITY_SET));
  const upcomingEvents = allEvents
    .filter((e) => e.isUpcoming)
    .sort((a, b) => (a.exRightDate ?? '').localeCompare(b.exRightDate ?? ''))
    .slice(0, 18);
  const recentEvents = allEvents
    .filter((e) => !e.isUpcoming)
    .sort((a, b) => (b.exRightDate ?? '').localeCompare(a.exRightDate ?? ''))
    .slice(0, 14);

  const insiderDeals = recentInsiderDeals(normalizeVndInsiderNews(rawInsiders, TRACKED_VN_EQUITY_SET), now).slice(0, 16);

  const snapshot: VnMarketCorporateCalendar = {
    upcomingEvents,
    recentEvents,
    insiderDeals,
    updatedAt: now,
  };
  // A half answer is served but not held, so the next request retries the source that failed.
  if (evRes.status === 'fulfilled' && inRes.status === 'fulfilled') {
    marketCalendarCache = { at: now, data: snapshot };
  }
  return snapshot;
}

export async function fetchVnSymbolCorporateIntel(
  rawSymbol: string,
  now = Date.now(),
): Promise<VnSymbolCorporateIntel> {
  const symbol = rawSymbol.trim().toUpperCase();
  if (!isValidVnEquitySymbol(symbol)) {
    throw new Error(`Mã cổ phiếu không hợp lệ: ${symbol}`);
  }

  const cached = symbolIntelCache.get(symbol);
  if (cached && now - cached.at <= SYMBOL_INTEL_TTL_MS) {
    return cached.data;
  }

  const eventsUrl = `https://api-finfo.vndirect.com.vn/v4/events?q=code:${encodeURIComponent(symbol)}~locale:VN&size=20&sort=effectiveDate:desc`;
  const insiderUrl = `https://api-finfo.vndirect.com.vn/v4/news?q=locale:VN~tagCodes:${encodeURIComponent(symbol)}~newsType:investor_trans_register,investor_trans_result&size=15&sort=newsDate:desc`;
  const quarterFinUrl = `https://api-finfo.vndirect.com.vn/v4/financial_statements?q=code:${encodeURIComponent(symbol)}~reportType:QUARTER~itemCode:21001,21000,88888,421701,23003,23000&size=80&sort=fiscalDate:desc`;

  const [evRes, inRes, qFinRes] = await Promise.allSettled([
    fetchJsonWithTimeout<VndListPayload<RawVndEventRow>>(eventsUrl, {
      timeoutMs: 7_500,
      retries: 0,
      userAgent: DEFAULT_BROWSER_UA,
    }),
    fetchJsonWithTimeout<VndListPayload<RawVndNewsRow>>(insiderUrl, {
      timeoutMs: 7_500,
      retries: 0,
      userAgent: DEFAULT_BROWSER_UA,
    }),
    fetchJsonWithTimeout<VndListPayload<RawVndFinancialRow>>(quarterFinUrl, {
      timeoutMs: 8_000,
      retries: 0,
      userAgent: DEFAULT_BROWSER_UA,
    }),
  ]);

  if ([evRes, inRes, qFinRes].every((r) => r.status === 'rejected')) {
    throw new Error('Nguồn VNDirect tạm thời không phản hồi, vui lòng thử lại sau.');
  }
  let incomplete = [evRes, inRes, qFinRes].some((r) => r.status === 'rejected');

  const symbolAllowSet = new Set([symbol]);
  const events =
    evRes.status === 'fulfilled'
      ? tidyCorporateEvents(normalizeVndCorporateEvents(evRes.value?.data ?? [], now, symbolAllowSet)).slice(0, 10)
      : [];
  const insiderDeals =
    inRes.status === 'fulfilled'
      ? recentInsiderDeals(normalizeVndInsiderNews(inRes.value?.data ?? [], symbolAllowSet), now).slice(0, 8)
      : [];

  let financials =
    qFinRes.status === 'fulfilled'
      ? normalizeVndFinancialStatements(qFinRes.value?.data ?? [], 'quarter')
      : [];
  let financialMode: VnSymbolCorporateIntel['financialMode'] =
    financials.length >= 2 ? 'quarterly' : 'none';

  // UPCoM issuers (e.g. HPT) often file audited ANNUAL + AGM ESTIMATION statements rather than quarterly income rows
  if (financials.length < 2) {
    try {
      const annualUrl = `https://api-finfo.vndirect.com.vn/v4/financial_statements?q=code:${encodeURIComponent(symbol)}~itemCode:21001,21000,88888,421701,23003,23000&size=80&sort=fiscalDate:desc`;
      const annualPayload = await fetchJsonWithTimeout<VndListPayload<RawVndFinancialRow>>(annualUrl, {
        timeoutMs: 7_500,
        retries: 0,
        userAgent: DEFAULT_BROWSER_UA,
      });
      const annualBars = hptAnnualBars(symbol, annualPayload?.data ?? []);
      if (annualBars.length > 0) {
        financials = annualBars;
        financialMode = 'annual_and_plan';
      }
    } catch {
      incomplete = true;
    }
  }

  const result: VnSymbolCorporateIntel = {
    symbol,
    events,
    insiderDeals,
    financials,
    financialMode,
    ...(incomplete ? { incomplete } : {}),
    updatedAt: now,
  };
  if (!incomplete) setBounded(symbolIntelCache, symbol, { at: now, data: result }, 250);
  return result;
}
