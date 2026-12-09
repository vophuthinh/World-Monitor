/**
 * Vietnamese Legal Relation Graph & Official Government Record Enrichment.
 *
 * Adapted for TypeScript from two open-source Vietnamese legal projects:
 * 1. handonn2000/vnlawkg (Apache-2.0, https://github.com/handonn2000/vnlawkg):
 *    - Unicode normalization (`Ð -> Đ`, soft-hyphen & NBSP cleanup)
 *    - Cross-reference & amendment/repeal relation extraction (`Điều 12a`, `khoản 2 Điều 15`,
 *      `sửa đổi, bổ sung`, `thay thế`, `bãi bỏ`, `quy định chi tiết / hướng dẫn thi hành`)
 * 2. pipeworx-io/mcp-vietnam-law (MIT, https://github.com/pipeworx-io/mcp-vietnam-law):
 *    - Structured government legal record enrichment (`issuingBody`, `signer`, `effectiveDate`,
 *      and honest `effectiveStatus` calculation) implemented directly against keyless
 *      `vanban.chinhphu.vn` detail pages (`?pageid=27160&docid=...`) with zero external proxy.
 */

import type {
  LegalEffectiveStatus,
  LegalRelationKind,
  PolicyLegalItem,
  PolicyLegalRelation,
} from '@shared/types';
import { setBounded } from '../../lib/bounded-map';
import { DEFAULT_BROWSER_UA, fetchTextWithTimeout, sanitizeHttpUrl } from '../../lib/http';
import { decodeHtmlEntities } from '../polymarket-news';

const CYRILLIC_TO_LATIN_MAP: Record<string, string> = {
  '\u0410': 'A',
  '\u0412': 'B',
  '\u0421': 'C',
  '\u0415': 'E',
  '\u041d': 'H',
  '\u041a': 'K',
  '\u041c': 'M',
  '\u041e': 'O',
  '\u0420': 'P',
  '\u0422': 'T',
  '\u0425': 'X',
  '\u0430': 'a',
  '\u0441': 'c',
  '\u0435': 'e',
  '\u043e': 'o',
  '\u0440': 'p',
  '\u0445': 'x',
};

/**
 * Normalizes Cyrillic lookalikes (`432/2026/NĐ-CР` -> `432/2026/NĐ-CP`) and
 * Latin Eth (`Ð`/`ð` -> Vietnamese `Đ`/`đ`, per `vnlawkg`).
 */
export function normalizeDocCodeHomoglyphs(input: string): string {
  return input
    .normalize('NFC')
    .replace(/\u00d0/g, 'Đ')
    .replace(/\u00f0/g, 'đ')
    .replace(/[\u0410-\u044f]/g, (ch) => CYRILLIC_TO_LATIN_MAP[ch] ?? ch);
}

/**
 * Strips generic Công báo wrapper boilerplate ("Trong số Công báo này có đăng: ...")
 * and redundant fallback placeholders ("Văn bản pháp quy số hiệu 40/2012/NĐ-CP")
 * when generating clean document titles and legal knowledge-graph node subtitles.
 */
export function cleanLegalNodeSubtitle(raw: string, docCode?: string): string {
  let cleaned = normalizeVietnameseLegalText(raw);
  if (!cleaned) return '';

  cleaned = cleaned
    .replace(
      /^Trong\s+số\s+Công\s+báo\s+này(?:\s*,?\s*(?:có\s+)?đăng(?:\s+các\s+văn\s+bản(?:\s+sau)?)?)?(?:\s*,?\s*(?:bao\s+)?gồm)?\s*[:.;–—-]?\s*/iu,
      '',
    )
    .replace(/^Công\s+báo\s+(?:số\s+[^:.;–—-]+\s*)?(?:có\s+)?đăng(?:\s*,?\s*(?:bao\s+)?gồm)?\s*[:.;–—-]?\s*/iu, '')
    .replace(/^(?:bao\s+)?gồm\s*[:.;–—-]\s*/iu, '')
    .trim();

  if (
    /^Văn\s+bản\s+(?:quy\s+phạm\s+pháp\s+luật|pháp\s+quy|pháp\s+luật)\s+số\s+hiệu\s+\S+\s*$/iu.test(
      cleaned,
    )
  ) {
    return '';
  }

  const fallbackPrefixRe =
    /^Văn\s+bản\s+(?:quy\s+phạm\s+pháp\s+luật|pháp\s+quy|pháp\s+luật)\s+số\s+hiệu\s*(?:\S+)?\s*[:.;–—-]?\s*/iu;
  if (fallbackPrefixRe.test(cleaned)) {
    cleaned = cleaned.replace(fallbackPrefixRe, '').trim();
  }

  if (
    docCode &&
    cleaned.toUpperCase() === normalizeDocCodeHomoglyphs(docCode).trim().toUpperCase()
  ) {
    return '';
  }

  return cleaned;
}

/**
 * Normalizes PDF/portal text artifacts (adapted from `vnlawkg.dialects.vietnam.norm_text`).
 */
export function normalizeVietnameseLegalText(raw: string): string {
  return normalizeDocCodeHomoglyphs(raw)
    .replace(/\u00a0/g, ' ')
    .replace(/\u00ad/g, '')
    .replace(/[\u2010\u2011]/g, '-')
    .replace(/[ \t]+/g, ' ')
    .trim();
}

const VN_TZ_OFFSET_MS = 7 * 3_600_000;
const RECENT_ACTIVE_WINDOW_MS = 45 * 86_400_000;

function startOfVnDayUtcMs(tsMs: number): number {
  const vnShifted = new Date(tsMs + VN_TZ_OFFSET_MS);
  return (
    Date.UTC(vnShifted.getUTCFullYear(), vnShifted.getUTCMonth(), vnShifted.getUTCDate()) -
    VN_TZ_OFFSET_MS
  );
}

export function normalizeVnPortalDate(raw?: string): string | undefined {
  if (!raw) return undefined;
  const cleaned = raw.trim();
  const m = /^(\d{1,2})[/-](\d{1,2})[/-](20\d{2}|19\d{2})$/.exec(cleaned);
  if (!m) return undefined;
  const dd = m[1].padStart(2, '0');
  const mm = m[2].padStart(2, '0');
  const yyyy = m[3];
  const day = Number(dd);
  const month = Number(mm);
  if (month < 1 || month > 12 || day < 1 || day > 31) return undefined;
  return `${dd}/${mm}/${yyyy}`;
}

/**
 * Computes effective-date status (`upcoming` | `recent_active` | `active`) in Vietnam time (UTC+7).
 * Mirrors `@pipeworx/vietnam-law` (`not_yet_effective` vs `effective_date_passed`) with a 45-day
 * `recent_active` compliance window so newly effective laws stay visible in Effective Watch.
 */
export function computeLegalEffectiveStatus(
  effectiveDate?: string,
  now = Date.now(),
): { effectiveStatus?: LegalEffectiveStatus; isEffectiveWatch: boolean } {
  if (!effectiveDate) return { isEffectiveWatch: false };
  const todayStart = startOfVnDayUtcMs(now);

  const exactMatch = /^(\d{2})\/(\d{2})\/(\d{4})$/.exec(effectiveDate.trim());
  if (exactMatch) {
    const day = Number(exactMatch[1]);
    const month = Number(exactMatch[2]) - 1;
    const year = Number(exactMatch[3]);
    const effStart = Date.UTC(year, month, day) - VN_TZ_OFFSET_MS;
    if (effStart > todayStart) {
      return { effectiveStatus: 'upcoming', isEffectiveWatch: true };
    }
    if (todayStart - effStart <= RECENT_ACTIVE_WINDOW_MS) {
      return { effectiveStatus: 'recent_active', isEffectiveWatch: true };
    }
    return { effectiveStatus: 'active', isEffectiveWatch: false };
  }

  const monthMatch = /^Tháng\s+(\d{2})\/(\d{4})$/i.exec(effectiveDate.trim());
  if (monthMatch) {
    const month = Number(monthMatch[1]) - 1;
    const year = Number(monthMatch[2]);
    const effStart = Date.UTC(year, month, 1) - VN_TZ_OFFSET_MS;
    if (effStart > todayStart) {
      return { effectiveStatus: 'upcoming', isEffectiveWatch: true };
    }
    if (todayStart - effStart <= RECENT_ACTIVE_WINDOW_MS) {
      return { effectiveStatus: 'recent_active', isEffectiveWatch: true };
    }
    return { effectiveStatus: 'active', isEffectiveWatch: false };
  }

  return { isEffectiveWatch: false };
}

const RELATION_LABEL_BY_KIND: Record<LegalRelationKind, string> = {
  amends: 'Sửa đổi',
  replaces: 'Thay thế',
  repeals: 'Bãi bỏ',
  guides: 'Hướng dẫn',
  consolidates: 'Hợp nhất',
};

const RELATION_TRIGGER_RE =
  /(?<!\(\s*)(?<![\p{L}\p{N}])(sửa\s+đổi(?:\s*,\s*bổ\s+sung)?|bổ\s+sung\s+một\s+số\s+điều|bãi\s+bỏ(?:\s+toàn\s+bộ|\s+một\s+phần)?|thay\s+thế|quy\s+định\s+chi\s+tiết|hướng\s+dẫn\s+thi\s+hành|hợp\s+nhất)(?![\p{L}\p{N}])(?!\s*\))/giu;

const TARGET_DOC_CODE_RE =
  /(?<![\p{L}\p{N}/-])(\d{1,4}\/\d{4}\/(?:VBHN-)?(?:NĐ-CP|NQ-CP|QĐ-TTg|CT-TTg|QH\d+|UBTVQH\d+|L-CTN|PL-UBTVQH\d+|TT-[A-ZĐ0-9-]+|QĐ-[A-ZĐ0-9-]+|TTLT-[A-ZĐ0-9-]+)|\d{1,3}-NQ\/TW|\d{1,5}\/(?:NQ-CP|QĐ-TTg|CT-TTg|QĐ-[A-ZĐ0-9-]+))(?![\p{L}\p{N}])/giu;

const NAMED_LAW_TARGET_RE =
  /(?<![\p{L}\p{N}])((?:Bộ\s+luật|Luật)\s+[A-ZĐÀ-Ỹ][A-Za-zÀ-ỹĐđ0-9,\s-]{2,56}?)(?=\s*(?:số\s+\d|ngày\s+\d|năm\s+20\d{2}|và\s+(?:Bộ\s+luật|Luật|Nghị\s+định|Thông\s+tư|biện\s+pháp)|[.;:()]|$))/gu;

const SELF_REF_LAW_RE =
  /^(?:Bộ\s+luật|Luật)\s+(?:này|số|mới|hiện\s+hành|sửa\s+đổi)(?![\p{L}\p{N}])/iu;

function classifyTriggerKind(rawTrigger: string): LegalRelationKind {
  const lower = rawTrigger.toLowerCase().replace(/\s+/g, ' ');
  if (lower.startsWith('bãi bỏ')) return 'repeals';
  if (lower.startsWith('thay thế')) return 'replaces';
  if (lower.startsWith('hợp nhất')) return 'consolidates';
  if (lower.startsWith('quy định chi tiết') || lower.startsWith('hướng dẫn thi hành')) {
    return 'guides';
  }
  return 'amends';
}

/**
 * Extracts concise `Điều / khoản / điểm` citation from a relation segment
 * (adapted from `vnlawkg` `RE_LIST`, `RE_RANGE`, `RE_CONTEXT`, preserving `Điều 12a` suffixes).
 */
export function extractVietnameseClauseRef(segment: string): string | undefined {
  const rangeMatch =
    /(?<![\p{L}\p{N}])từ\s+Điều\s+(\d+[a-zđ]?)\s+đến\s+Điều\s+(\d+[a-zđ]?)(?![\p{L}\p{N}])/iu.exec(
      segment,
    );
  if (rangeMatch) {
    return `Điều ${rangeMatch[1]}–${rangeMatch[2]}`;
  }

  const pointClauseArtMatch =
    /(?<![\p{L}\p{N}])((?:điểm\s+[a-zđ]\s+)?khoản\s+\d+[a-zđ]?\s+Điều\s+\d+[a-zđ]?)(?![\p{L}\p{N}])/iu.exec(
      segment,
    );
  if (pointClauseArtMatch) {
    return pointClauseArtMatch[1].replace(/\s+/g, ' ').trim();
  }

  const multiArtMatch =
    /(?<![\p{L}\p{N}])(?:các\s+)?Điều\s+(\d+[a-zđ]?(?:\s*(?:,|và)\s*(?:Điều\s+)?\d+[a-zđ]?)*)(?![\p{L}\p{N}])/iu.exec(
      segment,
    );
  if (multiArtMatch) {
    const nums = multiArtMatch[1].match(/\d+[a-zđ]?/giu);
    if (nums && nums.length > 0) {
      return `Điều ${nums.slice(0, 3).join(', ')}${nums.length > 3 ? '…' : ''}`;
    }
  }

  return undefined;
}

/**
 * Extracts structured legal relations (`amends`, `replaces`, `repeals`, `guides`, `consolidates`)
 * from Vietnamese legal titles/descriptions (adapted from `handonn2000/vnlawkg`).
 */
export function extractVietnameseLegalRelations(
  rawText: string,
  selfDocCode?: string,
): PolicyLegalRelation[] {
  const text = normalizeVietnameseLegalText(rawText);
  if (!text) return [];

  const selfUpper = selfDocCode ? normalizeDocCodeHomoglyphs(selfDocCode).toUpperCase() : '';
  const triggers = [...text.matchAll(RELATION_TRIGGER_RE)];
  if (triggers.length === 0) return [];

  const relations: PolicyLegalRelation[] = [];
  const seenKeys = new Set<string>();

  for (let i = 0; i < triggers.length; i += 1) {
    const trig = triggers[i];
    const startIdx = (trig.index ?? 0) + trig[0].length;
    const nextTrigIdx = i + 1 < triggers.length ? (triggers[i + 1].index ?? text.length) : text.length;
    const rawSegment = text.slice(startIdx, Math.min(nextTrigIdx, startIdx + 240));
    // Stop at major sentence boundary (period followed by space + uppercase, or semicolon)
    const sentenceCut = rawSegment.search(/;\s+|\.\s+[A-ZĐÀ-Ỹ]/);
    const segment = sentenceCut >= 0 ? rawSegment.slice(0, sentenceCut) : rawSegment;

    const kind = classifyTriggerKind(trig[0]);
    const label = RELATION_LABEL_BY_KIND[kind];
    const clauseRef = extractVietnameseClauseRef(segment);

    const codeMatches = [...segment.matchAll(TARGET_DOC_CODE_RE)];
    let matchedExplicitCode = false;

    for (const cm of codeMatches) {
      const targetCode = normalizeDocCodeHomoglyphs(cm[1]).toUpperCase();
      if (!targetCode || targetCode === selfUpper) continue;
      matchedExplicitCode = true;
      const dedupKey = `${kind}:${targetCode}`;
      if (seenKeys.has(dedupKey)) continue;
      seenKeys.add(dedupKey);
      relations.push({
        kind,
        label,
        targetCode,
        ...(clauseRef ? { clauseRef } : {}),
      });
      if (relations.length >= 4) return relations;
    }

    // If no numeric code was given (e.g., "quy định chi tiết một số điều của Luật Dữ liệu"),
    // capture the named Law / Code cleanly.
    if (!matchedExplicitCode) {
      const lawMatches = [...segment.matchAll(NAMED_LAW_TARGET_RE)];
      for (const lm of lawMatches) {
        const lawName = lm[1]
          .replace(
            /\s+(?:được|bị)\s+(?:sửa\s+đổi|bổ\s+sung|thay\s+thế|bãi\s+bỏ|ban\s+hành|thông\s+qua)\b[\s\S]*$/iu,
            '',
          )
          .replace(
            /(?:\s+(?:đã|vừa|đang|sẽ|được|bị|do|của|về|tại|theo|trong|cho|với|và|hoặc|đối\s+với))+$/iu,
            '',
          )
          .replace(/\s+/g, ' ')
          .trim();
        if (lawName.length < 8 || lawName.length > 62 || SELF_REF_LAW_RE.test(lawName)) {
          continue;
        }
        const dedupKey = `${kind}:${lawName.toLowerCase()}`;
        if (seenKeys.has(dedupKey)) continue;
        seenKeys.add(dedupKey);
        relations.push({
          kind,
          label,
          targetCode: lawName,
          ...(clauseRef ? { clauseRef } : {}),
        });
        if (relations.length >= 4) return relations;
      }
    }
  }

  return relations;
}

export interface VanBanChinhPhuDetailMeta {
  docCode?: string;
  issuedDate?: string;
  effectiveDate?: string;
  issuingBody?: string;
  signer?: string;
  abstractText?: string;
  pdfUrl?: string;
}

/**
 * Parses official document metadata table on `vanban.chinhphu.vn/?pageid=27160&docid=<id>&classid=1`.
 */
export function parseVanBanChinhPhuDetailHtml(html: string): VanBanChinhPhuDetailMeta {
  if (!html) return {};
  const contentIdx = html.indexOf('Số ký hiệu');
  const slice =
    contentIdx >= 0 ? html.slice(Math.max(0, contentIdx - 400), contentIdx + 6_500) : html;

  const meta: VanBanChinhPhuDetailMeta = {};
  const rowRe =
    /<tr[^>]*>\s*<td[^>]*class=['"][^'"]*\bcol1\b[^'"]*['"][^>]*>([\s\S]*?)<\/td>\s*<td[^>]*>([\s\S]*?)<\/td>\s*<\/tr>/gi;

  for (const m of slice.matchAll(rowRe)) {
    const rawLabel = normalizeVietnameseLegalText(
      decodeHtmlEntities(m[1].replace(/<[^>]+>/g, ' ')),
    ).toLowerCase();
    const rawVal = normalizeVietnameseLegalText(
      decodeHtmlEntities(m[2].replace(/<script[\s\S]*?<\/script>/gi, ' ').replace(/<[^>]+>/g, ' ')),
    );
    if (!rawLabel || !rawVal) continue;

    if (rawLabel.includes('số ký hiệu')) {
      meta.docCode = normalizeDocCodeHomoglyphs(rawVal).toUpperCase();
    } else if (rawLabel.includes('ngày ban hành')) {
      meta.issuedDate = normalizeVnPortalDate(rawVal) ?? meta.issuedDate;
    } else if (rawLabel.includes('ngày có hiệu lực')) {
      meta.effectiveDate = normalizeVnPortalDate(rawVal) ?? meta.effectiveDate;
    } else if (rawLabel.includes('cơ quan ban hành')) {
      meta.issuingBody = rawVal;
    } else if (rawLabel.includes('người ký')) {
      meta.signer = rawVal;
    } else if (rawLabel.includes('trích yếu')) {
      meta.abstractText = rawVal;
    }
  }

  const pdfMatch = /<a[^>]+href=['"](https?:\/\/datafiles\.chinhphu\.vn[^'"]+\.pdf)['"]/i.exec(
    slice,
  );
  if (pdfMatch) {
    const safePdf = sanitizeHttpUrl(pdfMatch[1]);
    if (safePdf) meta.pdfUrl = safePdf;
  }

  return meta;
}

const vbcpDetailCache = new Map<string, VanBanChinhPhuDetailMeta>();
const MAX_UNCACHED_VBCP_DETAIL_FETCHES_PER_RUN = 12;
const VBCP_DETAIL_CONCURRENCY = 4;

/** `docid` only for real government detail pages: exact host, never a substring match. */
export function extractVbcpDocId(url: string): string | undefined {
  let parsed: URL;
  try {
    parsed = new URL(url);
  } catch {
    return undefined;
  }
  if (parsed.hostname !== 'vanban.chinhphu.vn' || parsed.searchParams.get('pageid') !== '27160') {
    return undefined;
  }
  const docId = parsed.searchParams.get('docid');
  return docId && /^\d+$/.test(docId) ? docId : undefined;
}

/**
 * Enriches `vanban.chinhphu.vn` items with official `effectiveDate`, `effectiveStatus`,
 * `issuingBody`, `signer`, and signed PDF links, caching each `docid` in bounded memory.
 */
export async function enrichVanBanChinhPhuItems(
  items: PolicyLegalItem[],
  now = Date.now(),
): Promise<PolicyLegalItem[]> {
  const toFetch: string[] = [];
  const seenDocIds = new Set<string>();

  for (const item of items) {
    if (toFetch.length >= MAX_UNCACHED_VBCP_DETAIL_FETCHES_PER_RUN) break;
    const docId = extractVbcpDocId(item.url);
    if (!docId || seenDocIds.has(docId) || vbcpDetailCache.has(docId)) continue;
    seenDocIds.add(docId);
    toFetch.push(docId);
  }

  for (let i = 0; i < toFetch.length; i += VBCP_DETAIL_CONCURRENCY) {
    const batch = toFetch.slice(i, i + VBCP_DETAIL_CONCURRENCY);
    await Promise.allSettled(
      batch.map(async (docId) => {
        // Rebuilt from the numeric id so feed-supplied URLs are never fetched.
        const url = `https://vanban.chinhphu.vn/?pageid=27160&docid=${docId}&classid=1`;
        const { text } = await fetchTextWithTimeout(url, {
          timeoutMs: 5_000,
          retries: 0,
          userAgent: DEFAULT_BROWSER_UA,
        });
        const parsed = parseVanBanChinhPhuDetailHtml(text);
        if (parsed.docCode || parsed.effectiveDate || parsed.issuingBody || parsed.signer) {
          setBounded(vbcpDetailCache, docId, parsed, 400);
        }
      }),
    );
  }

  return items.map((item) => {
    const docId = extractVbcpDocId(item.url);
    const detail = docId ? vbcpDetailCache.get(docId) : undefined;
    if (!detail) return item;

    const effectiveDate = detail.effectiveDate ?? item.effectiveDate;
    const effState = computeLegalEffectiveStatus(effectiveDate, now);
    const issuingBody = detail.issuingBody ?? item.issuingBody;
    const signer = detail.signer ?? item.signer;
    const pdfUrl = item.pdfUrl ?? detail.pdfUrl;
    const isMost =
      item.isMost ||
      Boolean(
        issuingBody &&
          /\b(?:Bộ Khoa học\s*(?:và|&)\s*Công nghệ|BKHCN)\b/i.test(issuingBody),
      );
    const relations =
      item.legalRelations && item.legalRelations.length > 0
        ? item.legalRelations
        : extractVietnameseLegalRelations(detail.abstractText ?? item.title, item.docCode);

    return {
      ...item,
      ...(issuingBody ? { issuingBody } : {}),
      ...(signer ? { signer } : {}),
      ...(detail.issuedDate && !item.issuedDate ? { issuedDate: detail.issuedDate } : {}),
      ...(effectiveDate ? { effectiveDate } : {}),
      ...(effState.effectiveStatus ? { effectiveStatus: effState.effectiveStatus } : {}),
      ...(item.isEffectiveWatch || effState.isEffectiveWatch ? { isEffectiveWatch: true } : {}),
      ...(pdfUrl ? { pdfUrl } : {}),
      ...(relations.length > 0 ? { legalRelations: relations } : {}),
      isMost,
    };
  });
}
