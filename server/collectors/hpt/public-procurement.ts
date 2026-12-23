import type {
  HptCompanyItem,
  HptSentiment,
  MuasamcongSystemStats,
  PublicProcurementSummary,
  PublicProcurementTenderItem,
} from '@shared/types';
import { DEFAULT_BROWSER_UA, fetchJsonWithTimeout, sanitizeHttpUrl } from '../../lib/http';
import { decodeHtmlEntities } from '../polymarket-news';
import { clampSocialPostTitle } from './sources';

export const MUASAMCONG_PORTAL_URL = 'https://muasamcong.mof.gov.vn/';
export const MUASAMCONG_SMART_SEARCH_URL =
  'https://muasamcong.mof.gov.vn/o/egp-portal-ebidding/services/smart/search';
export const MUASAMCONG_AGGREGATIONS_URL =
  'https://muasamcong.mof.gov.vn/o/egp-portal-home/services/statistic/bid-monitoring/aggregations';
/** Hard ceiling enforced by muasamcong.mof.gov.vn EGP v2.0 (`pageSize > 10` returns HTTP 400 "PageSize unsatisfactory!!!"). */
export const MUASAMCONG_MAX_PAGE_SIZE = 10;
export const HPT_EGP_CONTRACTOR_CODE = 'vn0301447426';

export const MUASAMCONG_DIRECT_SOURCE = 'MuaSắmCông (Bộ Tài chính)';

/**
 * Trust comes from how the item was built, not from its display label: only
 * `normalizeMuasamcongHptSmartSearchJson` emits the `hpt-msc:` id with a muasamcong.mof.gov.vn link,
 * so a third-party feed that copies the source name is not treated as authoritative.
 */
export function isAuthoritativeProcurementItem(item: Pick<HptCompanyItem, 'id' | 'source' | 'muasamcongUrl'>): boolean {
  if (item.source !== MUASAMCONG_DIRECT_SOURCE || !item.id.startsWith('hpt-msc:') || !item.muasamcongUrl) return false;
  try {
    return new URL(item.muasamcongUrl).hostname === 'muasamcong.mof.gov.vn';
  } catch {
    return false;
  }
}

const TBMT_CODE_RE = /^((?:IB|DC|PL|PR|KH)[0-9A-Z]{6,20})(?:-\d{2})?$/i;

export interface MuasamcongEsFilter {
  fieldName: string;
  searchType: 'in' | 'not_in' | 'range' | 'eq';
  fieldValues?: readonly (string | number)[];
  from?: string | number;
  to?: string | number;
}

export interface MuasamcongSmartSearchOptions {
  pageSize?: number;
  pageNumber?: number;
  sortBy?: 'publicDate' | 'publicDateKqlcnt' | 'bidCloseDate';
  sortType?: 'DESC' | 'ASC';
  keyWord?: string;
  matchType?: 'all-1' | 'exact';
  matchFields?: readonly string[];
  filters?: readonly MuasamcongEsFilter[];
}

/**
 * Builds a validated JSON array payload for `muasamcong.mof.gov.vn/o/egp-portal-ebidding/services/smart/search`,
 * clamping `pageSize` to `[1, 10]` so the EGP gateway never rejects the request with HTTP 400.
 */
export function buildMuasamcongSmartSearchBody(options: MuasamcongSmartSearchOptions): string {
  const safePageSize = Math.min(
    MUASAMCONG_MAX_PAGE_SIZE,
    Math.max(1, Math.floor(options.pageSize ?? MUASAMCONG_MAX_PAGE_SIZE)),
  );
  const safePageNumber = Math.max(0, Math.floor(options.pageNumber ?? 0));
  return JSON.stringify([
    {
      pageSize: safePageSize,
      pageNumber: safePageNumber,
      sortBy: options.sortBy ?? 'publicDate',
      sortType: options.sortType ?? 'DESC',
      query: [
        {
          index: 'es-contractor-selection',
          keyWord: options.keyWord ?? '',
          matchType: options.matchType ?? 'all-1',
          matchFields: options.matchFields ?? ['notifyNo', 'bidName'],
          filters:
            options.filters ?? [
              { fieldName: 'type', searchType: 'in', fieldValues: ['es-notify-contractor'] },
            ],
        },
      ],
    },
  ]);
}

export interface MuasamcongEsNoticeRow {
  id?: string | null;
  notifyId?: string | null;
  notifyNo?: string | null;
  notifyVersion?: string | null;
  planNo?: string | null;
  pno?: string | null;
  type?: string | null;
  stepCode?: string | null;
  inputResultId?: string | null;
  bidOpenId?: string | null;
  techReqId?: string | null;
  bidPreNotifyResultId?: string | null;
  bidPreOpenId?: string | null;
  processApply?: string | null;
  bidMode?: string | null;
  bidForm?: string | null;
  isInternet?: number | string | null;
  caseKHKQ?: number | string | null;
  bidName?: string[] | string | null;
  investField?: string[] | string | null;
  bidField?: string | null;
  investorName?: string | null;
  procuringEntityName?: string | null;
  locations?: Array<{ provName?: string | null; districtName?: string | null }> | null;
  publicDate?: string | number | null;
  publicDateKqlcnt?: string | number | null;
  decisionDate?: string | number | null;
  bidCloseDate?: string | number | null;
  status?: string | null;
  statusForNotify?: string | null;
  winningCode?: string[] | null;
  contractorName?: string[] | null;
  winningContractorName?: string[] | null;
  bidWinningPrice?: number[] | number | null;
  bidPrice?: number[] | number | null;
  numBidderJoin?: number | null;
}

/**
 * Ports `muasamcong.mof.gov.vn`'s official `buildDetailUrl(it)` from `egp-portal-ebidding`,
 * preserving exact UUID `id` / `notifyId` / `bidOpenId` / `inputResultId` parameters required
 * to open online (`IB...`, `isInternet=1`) tender records directly on the Ministry of Finance portal.
 */
export function buildMuasamcongDetailUrlFromRecord(row: MuasamcongEsNoticeRow): string | undefined {
  if (!row || typeof row !== 'object') return undefined;
  const notifyNoRaw = typeof row.notifyNo === 'string' ? row.notifyNo.trim().toUpperCase() : '';
  const idRaw = typeof row.id === 'string' ? row.id.trim() : '';
  if (!idRaw && !notifyNoRaw) return undefined;

  const v = (val: unknown): string =>
    val === null || val === undefined ? '' : encodeURIComponent(String(val).trim());

  const url =
    'https://muasamcong.mof.gov.vn/web/guest/contractor-selection?render=detail-v2' +
    `&type=${v(row.type ?? 'es-notify-contractor')}` +
    `&stepCode=${v(row.stepCode)}` +
    `&id=${v(idRaw || notifyNoRaw)}` +
    `&notifyId=${v(row.notifyId ?? (idRaw || notifyNoRaw))}` +
    `&inputResultId=${v(row.inputResultId)}` +
    `&bidOpenId=${v(row.bidOpenId)}` +
    `&techReqId=${v(row.techReqId)}` +
    `&bidPreNotifyResultId=${v(row.bidPreNotifyResultId)}` +
    `&bidPreOpenId=${v(row.bidPreOpenId)}` +
    `&processApply=${v(row.processApply)}` +
    `&bidMode=${v(row.bidMode)}` +
    `&notifyNo=${v(notifyNoRaw)}` +
    `&planNo=${v(row.planNo)}` +
    `&pno=${v(row.pno)}` +
    '&step=tbmt' +
    `&isInternet=${v(row.isInternet)}` +
    `&caseKHKQ=${v(row.caseKHKQ)}` +
    `&bidForm=${v(row.bidForm)}`;

  return sanitizeHttpUrl(url);
}

/**
 * Builds a fallback deep link to `muasamcong.mof.gov.vn` when only a TBMT code is known.
 */
export function buildMuasamcongNoticeUrl(rawCode: unknown): string | undefined {
  if (typeof rawCode !== 'string') return undefined;
  const trimmed = rawCode.trim().toUpperCase();
  const match = TBMT_CODE_RE.exec(trimmed);
  if (!match) return undefined;
  const base = match[1];
  return (
    'https://muasamcong.mof.gov.vn/web/guest/contractor-selection' +
    '?p_p_id=egpportalcontractorselectionv2_WAR_egpportalcontractorselectionv2' +
    '&p_p_lifecycle=0&p_p_state=normal&p_p_mode=view' +
    '&_egpportalcontractorselectionv2_WAR_egpportalcontractorselectionv2_render=detail-v2' +
    `&type=es-notify-contractor&id=${encodeURIComponent(base)}` +
    `&notifyId=${encodeURIComponent(base)}&notifyNo=${encodeURIComponent(base)}`
  );
}

export function formatCompactVnd(amountVnd: number): string {
  if (!Number.isFinite(amountVnd) || amountVnd <= 0) return '';
  const fmt = (val: number, digits: number) =>
    val
      .toFixed(digits)
      .replace(/\.?0+$/, '')
      .replace('.', ',');
  if (amountVnd >= 1_000_000_000_000) {
    return `${fmt(amountVnd / 1_000_000_000_000, 2)} nghìn tỷ ₫`;
  }
  if (amountVnd >= 1_000_000_000) {
    return `${fmt(amountVnd / 1_000_000_000, 2)} tỷ ₫`;
  }
  if (amountVnd >= 1_000_000) {
    return `${fmt(amountVnd / 1_000_000, 1)} triệu ₫`;
  }
  return `${Math.round(amountVnd).toLocaleString('vi-VN')} ₫`;
}

function parseEgpLocalIsoTimestamp(raw: unknown): number | undefined {
  if (typeof raw === 'number' && Number.isFinite(raw) && raw > 0) return raw;
  if (typeof raw !== 'string') return undefined;
  const trimmed = raw.trim();
  if (!trimmed) return undefined;
  const hasTz = /(?:Z|[+-]\d{2}:?\d{2})$/i.test(trimmed);
  const iso = hasTz ? trimmed : `${trimmed}+07:00`;
  const ts = Date.parse(iso);
  return Number.isFinite(ts) ? ts : undefined;
}

function formatVnDateLabelFromTs(ts: number): string {
  const vn = new Date(ts + 7 * 3_600_000);
  const dd = String(vn.getUTCDate()).padStart(2, '0');
  const mm = String(vn.getUTCMonth() + 1).padStart(2, '0');
  return `${dd}/${mm}/${vn.getUTCFullYear()}`;
}

function formatVnTimeDateLabelFromTs(ts: number): string {
  const vn = new Date(ts + 7 * 3_600_000);
  const hh = String(vn.getUTCHours()).padStart(2, '0');
  const mi = String(vn.getUTCMinutes()).padStart(2, '0');
  return `${hh}:${mi} · ${formatVnDateLabelFromTs(ts)}`;
}

const EGP_FIELD_LABELS: Record<string, string> = {
  HH: 'Hàng hóa',
  XL: 'Xây lắp',
  PTV: 'Phi tư vấn',
  TV: 'Tư vấn',
  HON_HOP: 'Hỗn hợp',
};

const EGP_BID_FORM_LABELS: Record<string, string> = {
  DTRR: 'Đấu thầu rộng rãi',
  DTHC: 'Đấu thầu hạn chế',
  CHCT: 'Chào hàng cạnh tranh',
  CHCTRG: 'Chào hàng cạnh tranh rút gọn',
  CDT: 'Chỉ định thầu',
  CDTRG: 'Chỉ định thầu rút gọn',
  CGTT: 'Chào giá trực tuyến',
  CGTTRG: 'Chào giá trực tuyến rút gọn',
  MSTT: 'Mua sắm trực tiếp',
};

function firstString(val: unknown): string {
  if (Array.isArray(val)) {
    return typeof val[0] === 'string' ? val[0].trim() : '';
  }
  return typeof val === 'string' ? val.trim() : '';
}

function firstPositiveNumber(val: unknown): number | undefined {
  const raw = Array.isArray(val) ? val[0] : val;
  const n = typeof raw === 'number' ? raw : Number(raw);
  return Number.isFinite(n) && n > 0 ? Math.round(n) : undefined;
}

function formatEgpBidMethodLabel(row: MuasamcongEsNoticeRow): string | undefined {
  const fieldCode = (firstString(row.investField) || String(row.bidField ?? '')).toUpperCase();
  const formCode = String(row.bidForm ?? '').trim().toUpperCase();
  const parts = [EGP_FIELD_LABELS[fieldCode], EGP_BID_FORM_LABELS[formCode]].filter(Boolean);
  return parts.length > 0 ? parts.join(' · ') : undefined;
}

function formatEgpLocations(row: MuasamcongEsNoticeRow): string | undefined {
  if (!Array.isArray(row.locations) || row.locations.length === 0) return undefined;
  const provs = [
    ...new Set(
      row.locations
        .map((l) => (typeof l?.provName === 'string' ? l.provName.replace(/^(?:Thành phố|Tỉnh)\s+/i, '').trim() : ''))
        .filter(Boolean),
    ),
  ];
  return provs.length > 0 ? provs.slice(0, 2).join(', ') : undefined;
}

/**
 * Normalizes national e-procurement statistics from
 * `POST https://muasamcong.mof.gov.vn/o/egp-portal-home/services/statistic/bid-monitoring/aggregations`.
 */
export function parseMuasamcongAggregationsJson(payload: unknown): MuasamcongSystemStats | null {
  if (!payload || typeof payload !== 'object') return null;
  const root = payload as Record<string, unknown>;
  const body =
    root.body && typeof root.body === 'object' ? (root.body as Record<string, unknown>) : root;

  const num = (v: unknown): number | undefined => {
    const n = typeof v === 'number' ? v : Number(v);
    return Number.isFinite(n) && n >= 0 ? Math.round(n) : undefined;
  };

  const totalBidPlan = num(body.totalBidPlan);
  const totalValueBidPlanVnd = num(body.totalValueBidPlan);
  const totalBid = num(body.totalBid);
  const totalValueBidVnd = num(body.totalValueBid);
  const totalInvestor = num(body.totalInvestor);
  const totalSystemUser = num(body.totalSystemUser);
  const totalViolateContractor = num(body.totalViolateContractor);
  const totalUnreliableContractor = num(body.totalUnreliableContractor);
  const onSched = num(body.totalOnScheduleBid);
  const offSched = num(body.totalOffScheduleBid);

  if (totalBid === undefined && totalBidPlan === undefined) return null;

  const onSchedulePct =
    onSched !== undefined && offSched !== undefined && onSched + offSched > 0
      ? Number(((onSched / (onSched + offSched)) * 100).toFixed(1))
      : undefined;

  return {
    ...(totalBidPlan !== undefined ? { totalBidPlan } : {}),
    ...(totalValueBidPlanVnd !== undefined ? { totalValueBidPlanVnd } : {}),
    ...(totalBid !== undefined ? { totalBid } : {}),
    ...(totalValueBidVnd !== undefined ? { totalValueBidVnd } : {}),
    ...(totalValueBidVnd && totalValueBidVnd > 0
      ? { totalValueBidDisplay: formatCompactVnd(totalValueBidVnd) }
      : {}),
    ...(totalInvestor !== undefined ? { totalInvestor } : {}),
    ...(totalSystemUser !== undefined ? { totalSystemUser } : {}),
    ...(totalViolateContractor !== undefined ? { totalViolateContractor } : {}),
    ...(totalUnreliableContractor !== undefined ? { totalUnreliableContractor } : {}),
    ...(onSchedulePct !== undefined ? { onSchedulePct } : {}),
  };
}

/**
 * Normalizes direct HPT tender records from `muasamcong.mof.gov.vn/o/egp-portal-ebidding/services/smart/search`.
 */
export function normalizeMuasamcongHptSmartSearchJson(
  payload: unknown,
  fallbackNow = Date.now(),
): HptCompanyItem[] {
  if (!payload || typeof payload !== 'object') return [];
  const content = (payload as { page?: { content?: unknown } }).page?.content;
  if (!Array.isArray(content)) return [];

  const seen = new Set<string>();
  const out: HptCompanyItem[] = [];

  for (const raw of content) {
    if (!raw || typeof raw !== 'object') continue;
    const row = raw as MuasamcongEsNoticeRow;
    const rawCode = String(row.notifyNo ?? '').trim().toUpperCase();
    const match = TBMT_CODE_RE.exec(rawCode);
    if (!match) continue;
    const tbmtCode = match[1];
    if (seen.has(tbmtCode)) continue;

    const packageTitle = decodeHtmlEntities(firstString(row.bidName).replace(/\s+/g, ' '));
    if (!packageTitle) continue;
    seen.add(tbmtCode);

    const muasamcongUrl = buildMuasamcongDetailUrlFromRecord(row) ?? buildMuasamcongNoticeUrl(tbmtCode);
    if (!muasamcongUrl) continue;

    const agency = decodeHtmlEntities(
      String(row.investorName ?? row.procuringEntityName ?? '').replace(/\s+/g, ' ').trim(),
    );
    const location = formatEgpLocations(row);
    const bidMethodLabel = formatEgpBidMethodLabel(row);

    const winCodes = Array.isArray(row.winningCode) ? row.winningCode.map((c) => String(c).toLowerCase()) : [];
    const contractorNames = [
      ...(Array.isArray(row.contractorName) ? row.contractorName : []),
      ...(Array.isArray(row.winningContractorName) ? row.winningContractorName : []),
    ]
      .map((c) => decodeHtmlEntities(String(c ?? '').trim()))
      .filter(Boolean);

    const isHptWinner =
      winCodes.includes(HPT_EGP_CONTRACTOR_CODE) ||
      contractorNames.some((n) => /\bhpt\b|0301447426/i.test(n));
    const hasOtherWinner = !isHptWinner && (winCodes.length > 0 || row.statusForNotify === 'CNTTT');

    const winningPriceVnd = firstPositiveNumber(row.bidWinningPrice);
    const bidPriceVnd = firstPositiveNumber(row.bidPrice);
    const displayMoney = formatCompactVnd((isHptWinner ? winningPriceVnd : undefined) ?? bidPriceVnd ?? 0);

    const eventTs =
      parseEgpLocalIsoTimestamp(row.decisionDate) ??
      parseEgpLocalIsoTimestamp(row.publicDateKqlcnt) ??
      parseEgpLocalIsoTimestamp(row.publicDate) ??
      fallbackNow;
    const dateLabel = formatVnDateLabelFromTs(eventTs);

    let badge = 'MỜI THẦU · MUASAMCÔNG';
    let sentiment: HptSentiment = 'neutral';
    if (isHptWinner) {
      badge = 'TRÚNG THẦU · MUASAMCÔNG';
      sentiment = 'positive';
    } else if (hasOtherWinner) {
      badge = 'KẾT QUẢ THẦU · MUASAMCÔNG';
      sentiment = 'negative';
    } else if (row.statusForNotify === 'DXT') {
      badge = 'ĐANG XÉT THẦU · MUASAMCÔNG';
      sentiment = 'neutral';
    }

    const rawFullTitle = `[${tbmtCode}] ${packageTitle}${agency ? ` — ${agency}` : ''}`;
    const title = rawFullTitle.length > 200 ? clampSocialPostTitle(rawFullTitle, 195) : rawFullTitle;

    const summaryParts: string[] = [];
    if (isHptWinner) {
      summaryParts.push(`HPT trúng thầu${displayMoney ? ` ${displayMoney}` : ''}`);
    } else if (hasOtherWinner) {
      const winnerLabel = contractorNames[0] || 'Nhà thầu khác';
      summaryParts.push(`Đơn vị trúng: ${winnerLabel}${displayMoney ? ` (${displayMoney})` : ''}`);
    } else {
      summaryParts.push(
        `${badge === 'ĐANG XÉT THẦU · MUASAMCÔNG' ? 'Đang xét thầu' : 'Đang mời thầu'}${
          displayMoney ? ` · Giá gói: ${displayMoney}` : ''
        }`,
      );
    }
    if (row.planNo) summaryParts.push(`KHLCNT ${row.planNo}`);
    if (typeof row.numBidderJoin === 'number' && row.numBidderJoin > 0) {
      summaryParts.push(`${row.numBidderJoin} nhà thầu tham dự`);
    }
    if (agency && location) summaryParts.push(`${agency} (${location})`);
    else if (agency || location) summaryParts.push(agency || location || '');
    if (bidMethodLabel) summaryParts.push(bidMethodLabel);

    out.push({
      id: `hpt-msc:${tbmtCode}`,
      title,
      category: 'bidding_project',
      badge,
      source: MUASAMCONG_DIRECT_SOURCE,
      publishedAt: eventTs,
      dateLabel,
      url: muasamcongUrl,
      tbmtCode,
      muasamcongUrl,
      sentiment,
      aiSummary: summaryParts.filter(Boolean).join(' · '),
      aiVerified: true,
    });

    if (out.length >= 15) break;
  }

  return out;
}

// ---- HPT fit: compare open tenders with packages HPT already won ----
// shortcut: keyword/buyer/price rules only, no reading of the tender documents; upgrade once the bid team says which package types they really want.
const FIT_STOP_WORDS = new Set([
  'thầu', 'gói', 'số', 'cho', 'các', 'của', 'và', 'với', 'tại', 'trong', 'phục', 'vụ', 'thuê', 'mua', 'sắm',
  'cung', 'cấp', 'dịch', 'thiết', 'bị', 'hệ', 'thống', 'triển', 'khai', 'đầu', 'tư', 'xây', 'dựng', 'năm',
  'bao', 'gồm', 'công', 'tác', 'từ', 'đến', 'một', 'hạng', 'mục',
]);

export interface HptWinProfile {
  bigrams: Map<string, number>;
  buyers: Set<string>;
  priceLow: number;
  priceHigh: number;
  sampleSize: number;
}

function titleBigrams(raw: string): string[] {
  const words = raw
    .toLowerCase()
    .split(/[^\p{L}\p{N}]+/u)
    .filter((w) => w.length >= 2 && !/^\d+$/.test(w));
  const out = new Set<string>();
  for (let i = 0; i + 1 < words.length; i += 1) {
    if (FIT_STOP_WORDS.has(words[i]!) || FIT_STOP_WORDS.has(words[i + 1]!)) continue;
    out.add(`${words[i]} ${words[i + 1]}`);
  }
  return [...out];
}

function normalizeBuyer(raw: unknown): string {
  return typeof raw === 'string' ? raw.replace(/\s+/g, ' ').trim().toLowerCase() : '';
}

export function buildHptWinProfile(rows: readonly MuasamcongEsNoticeRow[]): HptWinProfile | null {
  const bigrams = new Map<string, number>();
  const buyers = new Set<string>();
  const prices: number[] = [];
  for (const row of rows) {
    for (const bg of titleBigrams(firstString(row.bidName))) bigrams.set(bg, (bigrams.get(bg) ?? 0) + 1);
    const buyer = normalizeBuyer(row.investorName ?? row.procuringEntityName);
    if (buyer) buyers.add(buyer);
    const price = firstPositiveNumber(row.bidPrice);
    if (price) prices.push(price);
  }
  if (rows.length === 0) return null;
  prices.sort((a, b) => a - b);
  const at = (q: number) => prices[Math.min(prices.length - 1, Math.floor(q * prices.length))];
  return {
    bigrams,
    buyers,
    priceLow: prices.length ? at(0.1) : 0,
    priceHigh: prices.length ? at(0.9) : 0,
    sampleSize: rows.length,
  };
}

export function scoreHptTenderFit(
  row: MuasamcongEsNoticeRow,
  profile: HptWinProfile,
  closeTs: number,
  now: number,
): { score: number; reasons: string[] } {
  const reasons: string[] = [];
  let score = 0;

  // A bigram seen in 2+ wins is a pattern; with a small sample one win is enough.
  const minCount = profile.sampleSize >= 30 ? 2 : 1;
  const matched = titleBigrams(firstString(row.bidName)).filter((bg) => (profile.bigrams.get(bg) ?? 0) >= minCount);
  // Vietnamese words span several syllables: chain overlapping pairs ("tư vấn" + "vấn kiểm" + "kiểm thử") into one phrase.
  const phrases: string[] = [];
  for (const bg of matched) {
    const last = phrases[phrases.length - 1];
    if (last && last.split(' ').pop() === bg.split(' ')[0]) phrases[phrases.length - 1] = `${last} ${bg.split(' ')[1]}`;
    else phrases.push(bg);
  }
  if (phrases.length > 0) {
    score += Math.min(50, phrases.length * 25);
    reasons.push(`Giống gói đã trúng: ${phrases.slice(0, 2).join(', ')}`);
  }

  const buyer = normalizeBuyer(row.investorName ?? row.procuringEntityName);
  if (buyer && profile.buyers.has(buyer)) {
    score += 25;
    reasons.push('Chủ đầu tư đã giao thầu cho HPT');
  }

  const price = firstPositiveNumber(row.bidPrice);
  if (score > 0 && price && profile.priceHigh > 0 && price >= profile.priceLow && price <= profile.priceHigh) {
    score += 15;
    reasons.push('Giá gói trong tầm HPT hay trúng');
  }

  const daysLeft = (closeTs - now) / 86_400_000;
  if (daysLeft >= 3) score += 10;
  else reasons.push('Sắp đóng thầu');

  return { score: Math.min(100, score), reasons };
}

const CANCELLED_OR_AWARDED_STATUSES = new Set([
  'CNTTT',
  'KCNTTT',
  'DHT',
  'DHTBMT',
  'DHKQLCNT',
  'DC',
  'VHH',
  'KCN',
]);

/**
 * Normalizes currently open ICT / software / cybersecurity tender notices directly from
 * `muasamcong.mof.gov.vn/o/egp-portal-ebidding/services/smart/search`.
 */
export function normalizeMuasamcongOpenIctSmartSearchJson(
  payload: unknown,
  now = Date.now(),
  profile?: HptWinProfile | null,
): PublicProcurementTenderItem[] {
  if (!payload || typeof payload !== 'object') return [];
  const content = (payload as { page?: { content?: unknown } }).page?.content;
  if (!Array.isArray(content)) return [];

  const seen = new Set<string>();
  const out: PublicProcurementTenderItem[] = [];

  for (const raw of content) {
    if (!raw || typeof raw !== 'object') continue;
    const row = raw as MuasamcongEsNoticeRow;
    if (row.statusForNotify && CANCELLED_OR_AWARDED_STATUSES.has(String(row.statusForNotify).toUpperCase())) {
      continue;
    }

    const closeTs = parseEgpLocalIsoTimestamp(row.bidCloseDate);
    if (closeTs === undefined || closeTs <= now) continue;

    const rawCode = String(row.notifyNo ?? '').trim().toUpperCase();
    const match = TBMT_CODE_RE.exec(rawCode);
    if (!match) continue;
    const tbmtCode = match[1];
    if (seen.has(tbmtCode)) continue;

    const title = decodeHtmlEntities(firstString(row.bidName).replace(/\s+/g, ' '));
    if (!title) continue;
    seen.add(tbmtCode);

    const muasamcongUrl = buildMuasamcongDetailUrlFromRecord(row) ?? buildMuasamcongNoticeUrl(tbmtCode);
    if (!muasamcongUrl) continue;
    const procuringEntity = decodeHtmlEntities(
      String(row.investorName ?? row.procuringEntityName ?? '').replace(/\s+/g, ' ').trim(),
    );
    const location = formatEgpLocations(row);
    const bidFieldLabel = formatEgpBidMethodLabel(row);

    const pubTs = parseEgpLocalIsoTimestamp(row.publicDate);
    const postedDateLabel = pubTs !== undefined ? formatVnDateLabelFromTs(pubTs) : undefined;
    const closingTimeLabel = closeTs !== undefined ? formatVnTimeDateLabelFromTs(closeTs) : undefined;

    let countdownLabel: string | undefined;
    if (closeTs !== undefined && closeTs > now) {
      const hoursLeft = Math.max(1, Math.round((closeTs - now) / 3_600_000));
      countdownLabel =
        hoursLeft >= 24 ? `Còn ${Math.round(hoursLeft / 24)} ngày` : `Còn ${hoursLeft} giờ`;
    }

    const priceVnd = firstPositiveNumber(row.bidPrice);
    const priceDisplay = priceVnd ? formatCompactVnd(priceVnd) : undefined;

    const fit = profile ? scoreHptTenderFit(row, profile, closeTs, now) : undefined;

    out.push({
      tbmtCode,
      title: title.length > 190 ? clampSocialPostTitle(title, 185) : title,
      ...(procuringEntity ? { procuringEntity } : {}),
      ...(location ? { location } : {}),
      statusLabel: 'Đang mời thầu',
      ...(countdownLabel ? { countdownLabel } : {}),
      ...(closingTimeLabel ? { closingTimeLabel } : {}),
      ...(postedDateLabel ? { postedDateLabel } : {}),
      ...(bidFieldLabel ? { bidFieldLabel } : {}),
      ...(priceDisplay ? { priceDisplay } : {}),
      ...(priceVnd !== undefined ? { priceVnd } : {}),
      muasamcongUrl,
      ...(fit ? { fitScore: fit.score, fitReasons: fit.reasons } : {}),
    });

    if (out.length >= 30) break;
  }

  return out;
}

// Polite 30-minute cadence across `hpt-intel` 5m runs (muasamcong.mof.gov.vn HOST_GAP_MS is 5s)
const PUBLIC_PROCUREMENT_MIN_INTERVAL_MS = 30 * 60_000;
// A cold refresh queues ~5 host-spaced requests (~20s); the HPT collector waits at most this long, then serves the cache while the refresh finishes.
const PUBLIC_PROCUREMENT_SOFT_DEADLINE_MS = 12_000;
// After a total outage, retry sooner than the 30-minute success cadence.
const PUBLIC_PROCUREMENT_FAILURE_RETRY_MS = 5 * 60_000;

let lastProcurementFetchAt = 0;
let cachedHptTenderItems: HptCompanyItem[] = [];
let cachedProcurementSummary: PublicProcurementSummary | null = null;
let lastProcurementSuccessAt = 0;

// Win history (HPT has ~400 wins; the API returns 10 per page) is paged once a day in the background.
const WIN_HISTORY_REFRESH_MS = 24 * 3_600_000;
const WIN_HISTORY_MAX_PAGES = 8;
let winHistoryRows: MuasamcongEsNoticeRow[] = [];
let winHistoryAt = 0;
let winHistoryRunning = false;

const MOF_ICT_KEYWORDS = ['an toàn thông tin', 'an ninh mạng', 'phần mềm'] as const;

export function resetPublicProcurementCacheForTest(): void {
  lastProcurementFetchAt = 0;
  lastProcurementSuccessAt = 0;
  cachedHptTenderItems = [];
  cachedProcurementSummary = null;
  winHistoryRows = [];
  winHistoryAt = 0;
  winHistoryRunning = false;
}

export interface PublicProcurementFetchOutcome {
  hptItems: HptCompanyItem[];
  freshHptItems: HptCompanyItem[];
  summary: PublicProcurementSummary | undefined;
  freshSourceHit: boolean;
}

export async function fetchPublicProcurementIntel(
  now = Date.now(),
  previousSummary?: PublicProcurementSummary,
): Promise<PublicProcurementFetchOutcome> {
  if (
    lastProcurementFetchAt > 0 &&
    now - lastProcurementFetchAt < PUBLIC_PROCUREMENT_MIN_INTERVAL_MS
  ) {
    const withinFreshWindow =
      lastProcurementSuccessAt > 0 &&
      now - lastProcurementSuccessAt < PUBLIC_PROCUREMENT_MIN_INTERVAL_MS;
    return {
      hptItems: cachedHptTenderItems,
      freshHptItems: withinFreshWindow ? cachedHptTenderItems : [],
      summary: cachedProcurementSummary ?? previousSummary,
      freshSourceHit: false,
    };
  }

  lastProcurementFetchAt = now;
  const refresh = refreshPublicProcurement(now, previousSummary);
  let timer: ReturnType<typeof setTimeout> | undefined;
  const deadline = new Promise<null>((resolve) => {
    timer = setTimeout(() => resolve(null), PUBLIC_PROCUREMENT_SOFT_DEADLINE_MS);
  });
  const outcome = await Promise.race([refresh, deadline]);
  clearTimeout(timer);
  if (outcome) return outcome;

  // Still refreshing: it updates the module cache when done, and the next collector run reads it.
  return {
    hptItems: cachedHptTenderItems,
    freshHptItems: [],
    summary: cachedProcurementSummary ?? previousSummary,
    freshSourceHit: false,
  };
}

function winsSearchBody(pageNumber: number): string {
  return buildMuasamcongSmartSearchBody({
    pageSize: MUASAMCONG_MAX_PAGE_SIZE,
    pageNumber,
    sortBy: 'publicDateKqlcnt',
    keyWord: '',
    matchFields: ['notifyNo'],
    filters: [
      { fieldName: 'type', searchType: 'in', fieldValues: ['es-notify-contractor'] },
      { fieldName: 'winningCode', searchType: 'in', fieldValues: [HPT_EGP_CONTRACTOR_CODE] },
    ],
  });
}

function pageRows(payload: unknown): MuasamcongEsNoticeRow[] {
  const content = (payload as { page?: { content?: unknown } })?.page?.content;
  return Array.isArray(content) ? (content as MuasamcongEsNoticeRow[]) : [];
}

async function loadWinHistory(now: number): Promise<void> {
  if (winHistoryRunning || now - winHistoryAt < WIN_HISTORY_REFRESH_MS) return;
  winHistoryRunning = true;
  winHistoryAt = now;
  const rows: MuasamcongEsNoticeRow[] = [];
  try {
    for (let page = 0; page < WIN_HISTORY_MAX_PAGES; page += 1) {
      const payload = await fetchJsonWithTimeout<unknown>(MUASAMCONG_SMART_SEARCH_URL, {
        method: 'POST',
        body: winsSearchBody(page),
        timeoutMs: 9_500,
        retries: 0,
        userAgent: DEFAULT_BROWSER_UA,
        headers: {
          'Content-Type': 'application/json',
          Accept: 'application/json',
          Referer: 'https://muasamcong.mof.gov.vn/web/guest/business/ebidding',
        },
      });
      const got = pageRows(payload);
      rows.push(...got);
      if (got.length < MUASAMCONG_MAX_PAGE_SIZE) break;
    }
  } catch {
    // Keep whatever pages arrived; a failed day is retried on the next daily window.
  } finally {
    if (rows.length > 0) winHistoryRows = rows;
    winHistoryRunning = false;
  }
}

async function refreshPublicProcurement(
  now: number,
  previousSummary: PublicProcurementSummary | undefined,
): Promise<PublicProcurementFetchOutcome> {
  const mofJsonHeaders = {
    'Content-Type': 'application/json',
    Accept: 'application/json',
    Referer: 'https://muasamcong.mof.gov.vn/web/guest/business/ebidding',
  };

  const [winsRes, openIctSettled, aggRes] = await Promise.allSettled([
    fetchJsonWithTimeout<unknown>(MUASAMCONG_SMART_SEARCH_URL, {
      method: 'POST',
      body: winsSearchBody(0),
      timeoutMs: 9_500,
      retries: 0,
      userAgent: DEFAULT_BROWSER_UA,
      headers: mofJsonHeaders,
    }),
    Promise.allSettled(
      MOF_ICT_KEYWORDS.map((keyWord) =>
        fetchJsonWithTimeout<unknown>(MUASAMCONG_SMART_SEARCH_URL, {
          method: 'POST',
          body: buildMuasamcongSmartSearchBody({
            pageSize: MUASAMCONG_MAX_PAGE_SIZE,
            sortBy: 'publicDate',
            keyWord,
            matchFields: ['notifyNo', 'bidName'],
            filters: [
              { fieldName: 'type', searchType: 'in', fieldValues: ['es-notify-contractor'] },
              { fieldName: 'caseKHKQ', searchType: 'not_in', fieldValues: ['1'] },
            ],
          }),
          timeoutMs: 9_500,
          retries: 0,
          userAgent: DEFAULT_BROWSER_UA,
          headers: mofJsonHeaders,
        }),
      ),
    ),
    fetchJsonWithTimeout<unknown>(MUASAMCONG_AGGREGATIONS_URL, {
      method: 'POST',
      body: '{}',
      timeoutMs: 8_500,
      retries: 0,
      userAgent: DEFAULT_BROWSER_UA,
      headers: mofJsonHeaders,
    }),
  ]);

  const hptItems =
    winsRes.status === 'fulfilled' ? normalizeMuasamcongHptSmartSearchJson(winsRes.value, now) : [];
  const latestWinRows = winsRes.status === 'fulfilled' ? pageRows(winsRes.value) : [];
  const seenWin = new Set<string>();
  const profile = buildHptWinProfile(
    [...winHistoryRows, ...latestWinRows].filter((r) => {
      const key = String(r.notifyNo ?? '');
      if (!key || seenWin.has(key)) return false;
      seenWin.add(key);
      return true;
    }),
  );
  let openIctTenders: PublicProcurementTenderItem[] = [];
  if (openIctSettled.status === 'fulfilled') {
    const content = openIctSettled.value.flatMap((r) =>
      r.status === 'fulfilled'
        ? ((r.value as { page?: { content?: unknown } })?.page?.content as unknown[] | undefined) ?? []
        : [],
    );
    // Newest first across keywords; the normalizer de-duplicates by TBMT code.
    content.sort((a, b) =>
      String((b as MuasamcongEsNoticeRow)?.publicDate ?? '').localeCompare(
        String((a as MuasamcongEsNoticeRow)?.publicDate ?? ''),
      ),
    );
    openIctTenders = normalizeMuasamcongOpenIctSmartSearchJson({ page: { content } }, now, profile)
      .sort((a, b) => (b.fitScore ?? 0) - (a.fitScore ?? 0))
      .slice(0, 15);
  }
  const stats = aggRes.status === 'fulfilled' ? parseMuasamcongAggregationsJson(aggRes.value) : null;

  if (hptItems.length > 0 || openIctTenders.length > 0 || stats) {
    lastProcurementSuccessAt = now;
    // A full first page means more wins exist; page through them off the request path.
    if (latestWinRows.length >= MUASAMCONG_MAX_PAGE_SIZE) void loadWinHistory(now);
    if (hptItems.length > 0) cachedHptTenderItems = hptItems;
    const prev = cachedProcurementSummary ?? previousSummary;
    cachedProcurementSummary = {
      muasamcongStats: stats ?? prev?.muasamcongStats ?? null,
      openIctTenders: openIctTenders.length > 0 ? openIctTenders : (prev?.openIctTenders ?? []),
      muasamcongPortalUrl: MUASAMCONG_PORTAL_URL,
      updatedAt: now,
    };
    return {
      hptItems: cachedHptTenderItems,
      freshHptItems: hptItems,
      summary: cachedProcurementSummary,
      freshSourceHit: true,
    };
  }

  lastProcurementFetchAt = now - PUBLIC_PROCUREMENT_MIN_INTERVAL_MS + PUBLIC_PROCUREMENT_FAILURE_RETRY_MS;
  const fallbackSummary = cachedProcurementSummary ?? previousSummary;
  return {
    hptItems: cachedHptTenderItems,
    freshHptItems: [],
    summary: fallbackSummary ? { ...fallbackSummary, retained: true } : undefined,
    freshSourceHit: false,
  };
}
