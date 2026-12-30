import { parseFeedDate } from '../lib/feed-date';
import { XMLParser } from 'fast-xml-parser';
import type {
  LegalDocType,
  LegalEffectiveStatus,
  PolicyLegalItem,
  PolicyLegalSnapshot,
} from '@shared/types';
import {
  DEFAULT_BROWSER_UA,
  fetchJsonWithTimeout,
  fetchTextWithTimeout,
  sanitizeHttpUrl,
} from '../lib/http';
import { decodeHtmlEntities } from './news/dedup';
import {
  NCA_VIETNAM_SOURCE_NAME,
  type NcaVietnamArticleEntry,
  buildNcaVietnamArticleUrl,
} from './tech/normalizers';
import {
  attachCachedOnDemandAiSummaries,
  deduplicatePolicyLegalItems,
  summarizeSinglePolicyItemWithAi,
} from './legal/ai-summary';
import {
  CHINHPHU_DRAFTS_URL,
  type LegalRssFeedDef,
  MST_VANBAN_LIST_URL,
  NCA_VN_POLICY_JSON_URL,
  PILLAR_RESOLUTION_CONTEXT,
  SECTOR_RULES,
  VANBAN_CHINHPHU_LIST_URL,
  VIETNAM_LEGAL_FEEDS,
} from './legal/feeds';
import {
  cleanLegalNodeSubtitle,
  computeLegalEffectiveStatus,
  enrichVanBanChinhPhuItems,
  extractVietnameseClauseRef,
  extractVietnameseLegalRelations,
  normalizeDocCodeHomoglyphs,
  normalizeVietnameseLegalText,
  parseVanBanChinhPhuDetailHtml,
} from './legal/vn-legal-graph';

export {
  CHINHPHU_DRAFTS_URL,
  type LegalRssFeedDef,
  NCA_VN_POLICY_JSON_URL,
  VIETNAM_LEGAL_FEEDS,
  cleanLegalNodeSubtitle,
  computeLegalEffectiveStatus,
  deduplicatePolicyLegalItems,
  enrichVanBanChinhPhuItems,
  extractVietnameseClauseRef,
  extractVietnameseLegalRelations,
  normalizeDocCodeHomoglyphs,
  normalizeVietnameseLegalText,
  parseVanBanChinhPhuDetailHtml,
  summarizeSinglePolicyItemWithAi,
};

export interface ClassifiedLegalInfo {
  docCode?: string;
  docType: LegalDocType;
  typeBadge: string;
  sector: string;
  isMost: boolean;
  pillarResolution?: '57' | '59' | '66' | '68';
}

function detectPillarResolution(
  text: string,
  docCode?: string,
): '57' | '59' | '66' | '68' | undefined {
  const code = (docCode ?? '').toUpperCase();
  if (code === '57-NQ/TW') return '57';
  if (code === '59-NQ/TW') return '59';
  if (code === '66-NQ/TW') return '66';
  if (code === '68-NQ/TW') return '68';
  // Do not confuse 66/NQ-CP or 68/2026/TT-BKHCN with Politburo Resolutions 57/59/66/68
  if (code && (code.includes('/NQ-CP') || code.includes('/NĐ-CP') || code.includes('/TT-'))) {
    return undefined;
  }
  if (/\b(?:nghị quyết\s+(?:số\s+)?57|57-nq\/tw)\b/i.test(text)) return '57';
  if (/\b(?:nghị quyết\s+(?:số\s+)?59|59-nq\/tw)\b/i.test(text)) return '59';
  if (/\b(?:nghị quyết\s+(?:số\s+)?66|66-nq\/tw)\b/i.test(text)) return '66';
  if (/\b(?:nghị quyết\s+(?:số\s+)?68|68-nq\/tw)\b/i.test(text)) return '68';
  return undefined;
}

export function extractVietnameseEffectiveDate(
  rawText: string,
  sourceName = '',
  now = Date.now(),
): {
  effectiveDate?: string;
  effectiveStatus?: LegalEffectiveStatus;
  isEffectiveWatch: boolean;
} {
  const text = normalizeVietnameseLegalText(rawText);
  const exactDateMatch =
    /(?:có\s+hiệu\s+lực(?:\s+thi\s+hành)?|bắt\s+đầu\s+áp\s+dụng|áp\s+dụng)\s+(?:kể\s+)?từ\s+ngày\s+(\d{1,2})[/-](\d{1,2})[/-](20\d{2})/i.exec(
      text,
    );
  if (exactDateMatch) {
    const dd = exactDateMatch[1].padStart(2, '0');
    const mm = exactDateMatch[2].padStart(2, '0');
    const yyyy = exactDateMatch[3];
    const effectiveDate = `${dd}/${mm}/${yyyy}`;
    const state = computeLegalEffectiveStatus(effectiveDate, now);
    return {
      effectiveDate,
      ...(state.effectiveStatus ? { effectiveStatus: state.effectiveStatus } : {}),
      isEffectiveWatch: true,
    };
  }

  const monthMatch =
    /(?:có\s+hiệu\s+lực(?:\s+thi\s+hành)?|áp\s+dụng)\s+(?:kể\s+)?từ\s+(?:đầu\s+)?tháng\s+(\d{1,2})[/-](20\d{2})/i.exec(
      text,
    );
  if (monthMatch) {
    const mm = monthMatch[1].padStart(2, '0');
    const yyyy = monthMatch[2];
    const effectiveDate = `Tháng ${mm}/${yyyy}`;
    const state = computeLegalEffectiveStatus(effectiveDate, now);
    return {
      effectiveDate,
      ...(state.effectiveStatus ? { effectiveStatus: state.effectiveStatus } : {}),
      isEffectiveWatch: true,
    };
  }

  const isEffectiveFeedOrHeadline =
    sourceName.startsWith('Hiệu lực thi hành') ||
    /\b(?:chính\s+sách\s+mới\s+có\s+hiệu\s+lực|văn\s+bản\s+(?:mới\s+)?có\s+hiệu\s+lực|sắp\s+có\s+hiệu\s+lực|hiệu\s+lực\s+thi\s+hành)\b/i.test(
      text,
    );

  return { isEffectiveWatch: isEffectiveFeedOrHeadline };
}

export function classifyVietnameseLegalDoc(
  rawText: string,
  explicitCode?: string,
  sourceName = '',
): ClassifiedLegalInfo {
  const text = normalizeDocCodeHomoglyphs(rawText.trim());
  const cleanExplicit = explicitCode ? normalizeDocCodeHomoglyphs(explicitCode.trim()) : undefined;

  const leadingText = text
    .replace(
      /^(?:["'“”‘’[\]()—–\s-]+|(?:số\s+)?\d{1,4}\/\d{4}\/[A-ZĐ0-9/-]+\s*[—–:-]?\s*|(?:số\s+)?\d{1,4}\/(?:NQ-CP|QĐ-TTg|CT-TTg)\s*[—–:-]?\s*)+/iu,
      '',
    )
    .trim();
  const leadsWithThongTu =
    /^(?:dự\s+thảo\s+)?thông\s+tư(?:\s+liên\s+tịch)?(?![\p{L}\p{N}])/iu.test(leadingText);
  const leadsWithQuyetDinh = /^(?:dự\s+thảo\s+)?quyết\s+định(?![\p{L}\p{N}])/iu.test(leadingText);
  const leadsWithChiThi = /^(?:dự\s+thảo\s+)?chỉ\s+thị(?![\p{L}\p{N}])/iu.test(leadingText);
  const leadsWithNghiDinh = /^(?:dự\s+thảo\s+)?nghị\s+định(?![\p{L}\p{N}])/iu.test(leadingText);
  const leadsWithNghiQuyet = /^(?:dự\s+thảo\s+)?nghị\s+quyết(?![\p{L}\p{N}])/iu.test(leadingText);
  const leadsWithLuat =
    /^(?:dự\s+thảo\s+)?(?:bộ\s+luật|luật|pháp\s+lệnh)(?![\p{L}\p{N}])/iu.test(leadingText);

  const stdCodeMatch =
    /\b(\d{1,4}\/\d{4}\/(?:VBHN-[A-ZĐ0-9-]+|(?:VBHN-)?(?:NĐ-CP|NQ-CP|QĐ-TTg|QH\d+|UBTVQH\d+|TT-[A-ZĐ0-9-]+|QĐ-[A-ZĐ0-9-]+|TTL[T]?-[A-ZĐ0-9-]+)))\b/i.exec(
      cleanExplicit || text,
    ) ??
    /\b(\d{1,3}-NQ\/TW)\b/i.exec(cleanExplicit || text) ??
    /\b(\d{1,4}\/(?:NQ-CP|QĐ-TTg|CT-TTg))\b/i.exec(cleanExplicit || text);

  let docCode = cleanExplicit || (stdCodeMatch ? stdCodeMatch[1].toUpperCase() : undefined);

  // Do not adopt a cited Nghị định / Luật code as a leading Thông tư or Quyết định's own docCode.
  if (!cleanExplicit && docCode) {
    if (leadsWithThongTu && !docCode.includes('/TT-') && !docCode.includes('/TTLT-')) {
      const ownTt = /\b(\d{1,4}\/\d{4}\/(?:VBHN-)?TTL?T?-[A-ZĐ0-9-]+)\b/i.exec(text);
      docCode = ownTt ? ownTt[1].toUpperCase() : undefined;
    } else if (leadsWithQuyetDinh && !docCode.includes('QĐ-')) {
      const ownQd = /\b(\d{1,4}\/(?:\d{4}\/)?QĐ-[A-ZĐ0-9-]+)\b/i.exec(text);
      docCode = ownQd ? ownQd[1].toUpperCase() : undefined;
    } else if (leadsWithChiThi && !docCode.includes('CT-')) {
      const ownCt = /\b(\d{1,4}\/(?:\d{4}\/)?CT-[A-ZĐ0-9-]+)\b/i.exec(text);
      docCode = ownCt ? ownCt[1].toUpperCase() : undefined;
    } else if (leadsWithLuat && !docCode.includes('QH')) {
      const ownQh = /\b(\d{1,4}\/\d{4}\/(?:VBHN-)?(?:QH\d+|UBTVQH\d+))\b/i.exec(text);
      docCode = ownQh ? ownQh[1].toUpperCase() : undefined;
    }
  }

  const pillarResolution = detectPillarResolution(text, docCode);

  if (
    !docCode &&
    pillarResolution &&
    !leadsWithThongTu &&
    !leadsWithQuyetDinh &&
    !leadsWithChiThi &&
    !leadsWithNghiDinh &&
    !leadsWithLuat
  ) {
    docCode = `${pillarResolution}-NQ/TW`;
  }

  const codeUpper = (docCode ?? '').toUpperCase();
  let docType: LegalDocType = 'phan_tich';
  let typeBadge = 'CHÍNH SÁCH MỚI';

  if (codeUpper.includes('/TT-') || codeUpper.includes('/TTLT-') || codeUpper.includes('VBHN-TT')) {
    docType = 'quyet_dinh_tt';
    typeBadge = 'THÔNG TƯ';
  } else if (
    codeUpper.includes('QĐ-TTG') ||
    codeUpper.includes('CT-TTG') ||
    codeUpper.includes('/QĐ-') ||
    codeUpper.includes('/CT-')
  ) {
    docType = 'quyet_dinh_tt';
    typeBadge = 'QUYẾT ĐỊNH';
  } else if (leadsWithThongTu) {
    docType = 'quyet_dinh_tt';
    typeBadge = 'THÔNG TƯ';
  } else if (leadsWithQuyetDinh || leadsWithChiThi) {
    docType = 'quyet_dinh_tt';
    typeBadge = 'QUYẾT ĐỊNH';
  } else if (codeUpper.includes('NQ/TW')) {
    docType = 'nq_tw_cp';
    typeBadge = 'NGHỊ QUYẾT TW';
  } else if (codeUpper.includes('NQ-CP') || codeUpper.startsWith('NQ ') || leadsWithNghiQuyet) {
    docType = 'nq_tw_cp';
    typeBadge = codeUpper.includes('NQ/TW') ? 'NGHỊ QUYẾT TW' : 'NGHỊ QUYẾT';
  } else if (codeUpper.includes('NĐ-CP') || leadsWithNghiDinh) {
    docType = 'nghi_dinh';
    typeBadge = 'NGHỊ ĐỊNH';
  } else if (codeUpper.includes('QH') || leadsWithLuat) {
    docType = 'luat_qh';
    typeBadge = 'LUẬT / QUỐC HỘI';
  } else if (/\bnghị quyết\b/i.test(text)) {
    docType = 'nq_tw_cp';
    typeBadge = codeUpper.includes('NQ/TW') ? 'NGHỊ QUYẾT TW' : 'NGHỊ QUYẾT';
  } else if (/\bnghị định\b/i.test(text)) {
    docType = 'nghi_dinh';
    typeBadge = 'NGHỊ ĐỊNH';
  } else if (/\bluật\s+[a-zA-ZÀ-ỹ]/i.test(text)) {
    docType = 'luat_qh';
    typeBadge = 'LUẬT / QUỐC HỘI';
  } else if (/\b(quyết định|thông tư|chỉ thị)\b/i.test(text)) {
    docType = 'quyet_dinh_tt';
    typeBadge = /\bthông tư\b/i.test(text) ? 'THÔNG TƯ' : 'QUYẾT ĐỊNH';
  }

  let sector = 'Quản lý Nhà nước & Pháp luật';
  for (const rule of SECTOR_RULES) {
    if (rule.pattern.test(text)) {
      sector = rule.label;
      break;
    }
  }

  const combinedMeta = `${codeUpper} ${text} ${sourceName}`;
  const isMost =
    /\b(BKHCN|BTTTT|mst\.gov\.vn|Tia Sáng|Bộ Khoa học\s*(?:và|&)\s*Công nghệ|Bộ KH&CN)\b/i.test(
      combinedMeta,
    );

  return {
    docCode,
    docType,
    typeBadge,
    sector,
    isMost,
    ...(pillarResolution ? { pillarResolution } : {}),
  };
}

function parseVnDate(ddmmyyyy?: string, fallbackNow = Date.now()): number {
  if (!ddmmyyyy) return fallbackNow;
  const m = /^(\d{1,2})\/(\d{1,2})\/(\d{4})$/.exec(ddmmyyyy.trim());
  if (!m) return fallbackNow;
  const day = Number(m[1]);
  const month = Number(m[2]) - 1;
  const year = Number(m[3]);
  const ts = Date.UTC(year, month, day, 5, 0, 0);
  return Number.isFinite(ts) ? ts : fallbackNow;
}

function buildStructuredHighlights(params: {
  title: string;
  description?: string;
  docCode?: string;
  typeBadge: string;
  sector: string;
  issuedDate?: string;
  effectiveDate?: string;
  hasPdf?: boolean;
  isMost?: boolean;
  pillarResolution?: '57' | '59' | '66' | '68';
}): string[] {
  const bullets: string[] = [];

  if (params.pillarResolution) {
    bullets.push(PILLAR_RESOLUTION_CONTEXT[params.pillarResolution]);
  } else if (params.docCode) {
    bullets.push(
      `Văn bản: ${params.typeBadge} số ${params.docCode}${params.issuedDate ? ` (ban hành ${params.issuedDate})` : ''}${params.effectiveDate ? ` · Hiệu lực: ${params.effectiveDate}` : ''}.`,
    );
  } else if (params.effectiveDate) {
    bullets.push(`Mốc hiệu lực áp dụng: ${params.effectiveDate} · Trọng tâm ${params.sector}.`);
  } else {
    bullets.push(`Nhóm chính sách: ${params.typeBadge} · Trọng tâm ${params.sector}.`);
  }

  bullets.push(
    params.isMost
      ? `Cơ quan / Chuyên ngành: Bộ Khoa học và Công nghệ · ${params.sector}.`
      : `Lĩnh vực điều chỉnh: ${params.sector}.`,
  );

  const cleanDesc = (params.description ?? '').trim();
  if (cleanDesc && cleanDesc.length > 25 && cleanDesc !== params.title) {
    bullets.push(cleanDesc.slice(0, 170) + (cleanDesc.length > 170 ? '…' : ''));
  } else if (params.hasPdf) {
    bullets.push('Đã đính kèm bản PDF gốc ký số / dấu đỏ chính thức từ Cổng Văn bản Chính phủ.');
  }

  return bullets.slice(0, 3);
}

export function parseVanBanChinhPhuHtml(html: string, fallbackNow = Date.now()): PolicyLegalItem[] {
  if (!html) return [];
  const tableIdx = html.indexOf('search-result');
  const slice = tableIdx >= 0 ? html.slice(tableIdx, tableIdx + 95_000) : html;

  const rowMatches = [...slice.matchAll(/<tr[^>]*>([\s\S]*?)<\/tr>/gi)];
  const out: PolicyLegalItem[] = [];

  for (const m of rowMatches) {
    const rowHtml = m[1];
    const codeMatch = /<span[^>]*class="[^"]*code[^"]*"[^>]*>([\s\S]*?)<\/span>/i.exec(rowHtml);
    const summaryMatch = /<span[^>]*class="[^"]*substract[^"]*"[^>]*>([\s\S]*?)<\/span>/i.exec(rowHtml);
    if (!codeMatch || !summaryMatch) continue;

    const docCode = normalizeDocCodeHomoglyphs(decodeHtmlEntities(codeMatch[1]).trim());
    const summary = normalizeVietnameseLegalText(decodeHtmlEntities(summaryMatch[1]));
    if (!docCode || !summary) continue;

    const dateMatch = /<span[^>]*class="[^"]*issued-date[^"]*"[^>]*>([\s\S]*?)<\/span>/i.exec(rowHtml);
    const issuedDate = dateMatch ? decodeHtmlEntities(dateMatch[1]).trim() : undefined;

    const hrefMatch = /<a[^>]+href=['"]([^'"]*pageid=27160[^'"]*)['"]/i.exec(rowHtml);
    const relHref = hrefMatch ? decodeHtmlEntities(hrefMatch[1]).trim() : '';
    const detailUrl =
      (relHref ? sanitizeHttpUrl(relHref, 'https://vanban.chinhphu.vn') : undefined) ??
      VANBAN_CHINHPHU_LIST_URL;

    const pdfMatch = /<a[^>]+href=['"](https?:\/\/datafiles\.chinhphu\.vn[^'"]+\.pdf)['"]/i.exec(rowHtml);
    const pdfUrl = pdfMatch ? sanitizeHttpUrl(pdfMatch[1]) : undefined;

    const fullTitle = `${docCode} — ${summary}`;
    const classified = classifyVietnameseLegalDoc(fullTitle, docCode, 'Hệ thống Văn bản Chính phủ');
    const resolvedCode = classified.docCode ?? docCode;
    const eff = extractVietnameseEffectiveDate(summary, 'Hệ thống Văn bản Chính phủ', fallbackNow);
    const legalRelations = extractVietnameseLegalRelations(summary, resolvedCode);
    const publishedAt = parseVnDate(issuedDate, fallbackNow);

    out.push({
      id: `vbcp:${resolvedCode}`,
      title: summary,
      docCode: resolvedCode,
      docType: classified.docType,
      typeBadge: classified.typeBadge,
      sector: classified.sector,
      source: 'Hệ thống Văn bản Chính phủ',
      issuedDate,
      ...(eff.effectiveDate ? { effectiveDate: eff.effectiveDate } : {}),
      ...(eff.effectiveStatus ? { effectiveStatus: eff.effectiveStatus } : {}),
      ...(eff.isEffectiveWatch ? { isEffectiveWatch: true } : {}),
      ...(legalRelations.length > 0 ? { legalRelations } : {}),
      publishedAt,
      url: detailUrl,
      pdfUrl,
      isMost: classified.isMost,
      ...(classified.pillarResolution ? { pillarResolution: classified.pillarResolution } : {}),
      highlights: buildStructuredHighlights({
        title: summary,
        docCode: resolvedCode,
        typeBadge: classified.typeBadge,
        sector: classified.sector,
        issuedDate,
        effectiveDate: eff.effectiveDate,
        hasPdf: Boolean(pdfUrl),
        isMost: classified.isMost,
        pillarResolution: classified.pillarResolution,
      }),
    });

    if (out.length >= 18) break;
  }

  return out;
}

export function parseMstVanBanHtml(html: string, fallbackNow = Date.now()): PolicyLegalItem[] {
  if (!html) return [];
  const rowMatches = [...html.matchAll(/<tr[^>]*class="[^"]*row[^"]*"[^>]*>([\s\S]*?)<\/tr>/gi)];
  const out: PolicyLegalItem[] = [];

  for (const m of rowMatches) {
    const rowHtml = m[1];
    const codeMatch = /<td[^>]*class="[^"]*\bsh\b[^"]*"[^>]*>([\s\S]*?)<\/td>/i.exec(rowHtml);
    const contentTdMatch = /<td[^>]*class="[^"]*\bnd\b[^"]*"[^>]*>([\s\S]*?)<\/td>/i.exec(rowHtml);
    if (!codeMatch || !contentTdMatch) continue;

    const docCode = normalizeDocCodeHomoglyphs(decodeHtmlEntities(codeMatch[1]).trim());
    const contentHtml = contentTdMatch[1];
    const pMatch = /<p[^>]*>([\s\S]*?)<\/p>/i.exec(contentHtml);
    const summary = normalizeVietnameseLegalText(
      decodeHtmlEntities(pMatch ? pMatch[1] : contentHtml).replace(/\bXem chi tiết\b/gi, ''),
    );

    if (!docCode || !summary) continue;

    const agencyMatch = /<td[^>]*class="[^"]*\bcq\b[^"]*"[^>]*>([\s\S]*?)<\/td>/i.exec(rowHtml);
    const issuingBody = agencyMatch
      ? normalizeVietnameseLegalText(decodeHtmlEntities(agencyMatch[1]))
      : undefined;

    const fieldMatch = /<td[^>]*class="[^"]*\blv\b[^"]*"[^>]*>([\s\S]*?)<\/td>/i.exec(rowHtml);
    const explicitField = fieldMatch ? decodeHtmlEntities(fieldMatch[1]).trim() : '';

    const dateMatch = /<td[^>]*class="[^"]*\bnbh\b[^"]*"[^>]*>([\s\S]*?)<\/td>/i.exec(rowHtml);
    const issuedDate = dateMatch ? decodeHtmlEntities(dateMatch[1]).trim() : undefined;

    const hrefMatch = /<a[^>]+href=['"]([^'"]+)['"]/i.exec(contentHtml);
    const relHref = hrefMatch ? decodeHtmlEntities(hrefMatch[1]).trim() : '/van-ban-phap-luat.htm';
    const detailUrl = sanitizeHttpUrl(relHref, 'https://mst.gov.vn') ?? MST_VANBAN_LIST_URL;

    const sourceName = 'Bộ Khoa học & Công nghệ (mst.gov.vn)';
    const classified = classifyVietnameseLegalDoc(
      `${docCode} ${summary} ${explicitField}`,
      docCode,
      sourceName,
    );
    const resolvedCode = classified.docCode ?? docCode;
    const sector = explicitField || classified.sector;
    const eff = extractVietnameseEffectiveDate(summary, sourceName, fallbackNow);
    const legalRelations = extractVietnameseLegalRelations(summary, resolvedCode);
    const publishedAt = parseVnDate(issuedDate, fallbackNow);

    out.push({
      id: `mst-vb:${resolvedCode}`,
      title: summary,
      docCode: resolvedCode,
      docType: classified.docType,
      typeBadge: classified.typeBadge,
      sector,
      source: sourceName,
      ...(issuingBody ? { issuingBody } : {}),
      issuedDate,
      ...(eff.effectiveDate ? { effectiveDate: eff.effectiveDate } : {}),
      ...(eff.effectiveStatus ? { effectiveStatus: eff.effectiveStatus } : {}),
      ...(eff.isEffectiveWatch ? { isEffectiveWatch: true } : {}),
      ...(legalRelations.length > 0 ? { legalRelations } : {}),
      publishedAt,
      url: detailUrl,
      isMost: true,
      ...(classified.pillarResolution ? { pillarResolution: classified.pillarResolution } : {}),
      highlights: buildStructuredHighlights({
        title: summary,
        docCode: resolvedCode,
        typeBadge: classified.typeBadge,
        sector,
        issuedDate,
        effectiveDate: eff.effectiveDate,
        isMost: true,
        pillarResolution: classified.pillarResolution,
      }),
    });

    if (out.length >= 15) break;
  }

  return out;
}

const xmlParser = new XMLParser({
  ignoreAttributes: false,
  attributeNamePrefix: '@_',
  trimValues: true,
});

function readXmlText(val: unknown): string {
  if (typeof val === 'string') return decodeHtmlEntities(val);
  if (val && typeof val === 'object' && '#text' in (val as Record<string, unknown>)) {
    return readXmlText((val as Record<string, unknown>)['#text']);
  }
  return '';
}

function readXmlLink(rawLink: unknown): string {
  if (typeof rawLink === 'string') return rawLink.trim();
  if (Array.isArray(rawLink)) {
    for (const item of rawLink) {
      const candidate = readXmlLink(item);
      if (candidate.startsWith('http')) return candidate;
    }
    return '';
  }
  if (rawLink && typeof rawLink === 'object') {
    const obj = rawLink as Record<string, unknown>;
    if (typeof obj['@_href'] === 'string') return obj['@_href'].trim();
    if (typeof obj['#text'] === 'string') return obj['#text'].trim();
  }
  return '';
}

// One Công báo entry lists a whole gazette issue. A new document starts at "; <type> số <code> <Capitalised title>";
// an amendment history ("; Nghị định số X ngày …") continues in lowercase and stays with its document.
const CONG_BAO_NEXT_DOC_RE =
  /;\s+(?=(?:Nghị định|Nghị quyết|Quyết định|Thông tư liên tịch|Thông tư|Luật|Lệnh|Pháp lệnh|Chỉ thị)\s+số\s+\S+\s+\p{Lu})/u;

export function parseCongBaoOrLegalRss(
  xml: string,
  sourceName: string,
  maxItems = 12,
  fallbackNow = Date.now(),
): PolicyLegalItem[] {
  const parsed = xmlParser.parse(xml) as Record<string, any>;
  const rawItems = parsed?.rss?.channel?.item ?? parsed?.feed?.entry ?? [];
  const entries = Array.isArray(rawItems) ? rawItems : rawItems ? [rawItems] : [];

  const out: PolicyLegalItem[] = [];
  const isGoogleSearchFeed =
    sourceName.startsWith('Google News') ||
    sourceName.startsWith('Nghị quyết ') ||
    sourceName.startsWith('Hiệu lực thi hành') ||
    sourceName.startsWith('Đại biểu Nhân dân') ||
    sourceName.startsWith('Thời báo Tài chính') ||
    sourceName.startsWith('Báo Kiểm toán') ||
    sourceName.startsWith('Thời báo Ngân hàng') ||
    sourceName.startsWith('Báo Đấu Thầu') ||
    sourceName.startsWith('Báo Công Thương');

  const documents = entries.slice(0, maxItems).flatMap((entry: any) => {
    const rawTitle = readXmlText(entry?.title);
    const rawDesc = readXmlText(entry?.description ?? entry?.summary);
    const parts =
      !rawTitle && sourceName.startsWith('Công báo') ? rawDesc.split(CONG_BAO_NEXT_DOC_RE) : [rawDesc];
    return parts.map((desc: string, part: number) => ({ entry, rawTitle, rawDesc: desc, part }));
  });

  for (const { entry, rawTitle, rawDesc, part } of documents) {
    if (out.length >= maxItems) break;

    // Crucial: Công báo điện tử Chính phủ leaves <title></title> empty and puts full text in <description>!
    let title = cleanLegalNodeSubtitle(rawTitle || rawDesc);
    if (isGoogleSearchFeed) {
      title = title.replace(/\s+-\s+[^-]{2,42}$/, '').trim();
    }

    // Keep national policy radar focused: skip routine provincial UBND/HĐND procedural decisions from general legal portals
    if (
      sourceName === 'LuatVietnam (Văn bản mới)' &&
      /(?:\/QĐ-UBND\b|\/NQ-HĐND\b|Ủy\s+ban\s+nhân\s+dân\s+(?:tỉnh|thành\s+phố))/iu.test(title)
    ) {
      continue;
    }

    const url =
      sanitizeHttpUrl(readXmlLink(entry?.link)) ?? sanitizeHttpUrl(readXmlText(entry?.guid));
    if (!title || title.length < 12 || !url) continue;

    const rawDate = readXmlText(entry?.pubDate ?? entry?.published ?? entry?.updated);
    const parsedTs = rawDate ? parseFeedDate(rawDate, { preferDayFirst: true }) : Number.NaN;
    const publishedAt = Number.isFinite(parsedTs) ? parsedTs : fallbackNow;

    const cleanDesc = cleanLegalNodeSubtitle(rawDesc);
    const combinedText = `${title} ${cleanDesc}`;
    const classified = classifyVietnameseLegalDoc(combinedText, undefined, sourceName);
    const eff = extractVietnameseEffectiveDate(combinedText, sourceName, fallbackNow);
    const legalRelations = extractVietnameseLegalRelations(combinedText, classified.docCode);

    out.push({
      id: `legal:${sourceName}:${url}${part ? `#${part}` : ''}`,
      title,
      docCode: classified.docCode,
      docType: classified.docType,
      typeBadge: classified.typeBadge,
      sector: classified.sector,
      source: sourceName,
      ...(eff.effectiveDate ? { effectiveDate: eff.effectiveDate } : {}),
      ...(eff.effectiveStatus ? { effectiveStatus: eff.effectiveStatus } : {}),
      ...(eff.isEffectiveWatch ? { isEffectiveWatch: true } : {}),
      ...(legalRelations.length > 0 ? { legalRelations } : {}),
      publishedAt,
      url,
      isMost: classified.isMost,
      ...(classified.pillarResolution ? { pillarResolution: classified.pillarResolution } : {}),
      highlights: buildStructuredHighlights({
        title,
        description: cleanDesc !== title ? cleanDesc : undefined,
        docCode: classified.docCode,
        typeBadge: classified.typeBadge,
        sector: classified.sector,
        effectiveDate: eff.effectiveDate,
        isMost: classified.isMost,
        pillarResolution: classified.pillarResolution,
      }),
    });
  }

  return out;
}

export function parseNcaPolicyLegalJson(
  payload: unknown,
  fallbackNow = Date.now(),
  maxItems = 10,
): PolicyLegalItem[] {
  if (!Array.isArray(payload)) return [];

  const sorted = [...(payload as NcaVietnamArticleEntry[])].sort((a, b) => {
    const tsA = Number(a?.published_time ?? a?.create_time) || 0;
    const tsB = Number(b?.published_time ?? b?.create_time) || 0;
    return tsB - tsA;
  });

  const out: PolicyLegalItem[] = [];
  const seenUrls = new Set<string>();

  for (const row of sorted) {
    const rawTitle = decodeHtmlEntities(String(row?.title ?? '').trim());
    const rawIntro = decodeHtmlEntities(String(row?.intro ?? '').replace(/<[^>]*>/g, ' '))
      .replace(/\s+/g, ' ')
      .trim();
    const title = cleanLegalNodeSubtitle(rawTitle || rawIntro);
    const url = buildNcaVietnamArticleUrl(row ?? {});
    if (!title || title.length < 12 || !url || seenUrls.has(url)) continue;
    seenUrls.add(url);

    const rawTs = Number(row?.published_time ?? row?.create_time);
    const publishedAt =
      Number.isFinite(rawTs) && rawTs > 0 ? Math.min(rawTs, fallbackNow) : fallbackNow;

    const cleanDesc = cleanLegalNodeSubtitle(rawIntro);
    const combinedText = `${title} ${cleanDesc}`.trim();
    const classified = classifyVietnameseLegalDoc(combinedText, undefined, NCA_VIETNAM_SOURCE_NAME);
    const eff = extractVietnameseEffectiveDate(combinedText, NCA_VIETNAM_SOURCE_NAME, fallbackNow);
    const legalRelations = extractVietnameseLegalRelations(combinedText, classified.docCode);

    out.push({
      id: `legal:nca:${url}`,
      title,
      docCode: classified.docCode,
      docType: classified.docType,
      typeBadge: classified.typeBadge,
      sector: classified.sector,
      source: NCA_VIETNAM_SOURCE_NAME,
      ...(eff.effectiveDate ? { effectiveDate: eff.effectiveDate } : {}),
      ...(eff.effectiveStatus ? { effectiveStatus: eff.effectiveStatus } : {}),
      ...(eff.isEffectiveWatch ? { isEffectiveWatch: true } : {}),
      ...(legalRelations.length > 0 ? { legalRelations } : {}),
      publishedAt,
      url,
      isMost: classified.isMost,
      ...(classified.pillarResolution ? { pillarResolution: classified.pillarResolution } : {}),
      highlights: buildStructuredHighlights({
        title,
        description: cleanDesc !== title ? cleanDesc : undefined,
        docCode: classified.docCode,
        typeBadge: classified.typeBadge,
        sector: classified.sector,
        effectiveDate: eff.effectiveDate,
        isMost: classified.isMost,
        pillarResolution: classified.pillarResolution,
      }),
    });

    if (out.length >= maxItems) break;
  }

  return out;
}

const CHINHPHU_DRAFT_UTILITY_LINK_RE =
  /^(?:xem\s+toàn\s+văn|xem\s+các\s+góp\s+ý|gửi\s+góp\s+ý|danh\s+sách(?:\s+dự\s+thảo)?|chi\s+tiết|tải\s+về|đính\s+kèm)$/iu;

function parseVnEndOfDayTimestamp(ddmmyyyy?: string): number | undefined {
  if (!ddmmyyyy) return undefined;
  const m = /^(\d{1,2})\/(\d{1,2})\/(\d{4})$/.exec(ddmmyyyy.trim());
  if (!m) return undefined;
  // End of day in Vietnam (23:59:59.999 UTC+7 = 16:59:59.999 UTC)
  const ts = Date.UTC(Number(m[3]), Number(m[2]) - 1, Number(m[1]), 16, 59, 59, 999);
  return Number.isFinite(ts) ? ts : undefined;
}

export function parseChinhPhuDraftsHtml(html: string, fallbackNow = Date.now()): PolicyLegalItem[] {
  if (!html) return [];
  const rowMatches = [...html.matchAll(/<tr\b[^>]*>([\s\S]*?)<\/tr>/gi)];
  const seenUrls = new Set<string>();
  const out: PolicyLegalItem[] = [];
  const sourceName = 'Cổng Dự thảo Chính phủ';

  for (const m of rowMatches) {
    const rowHtml = m[1];
    const anchorMatches = [...rowHtml.matchAll(/<a\b[^>]*href=['"]([^'"]+)['"][^>]*>([\s\S]*?)<\/a>/gi)];
    let selectedUrl = '';
    let selectedTitle = '';

    for (const a of anchorMatches) {
      const rawHref = decodeHtmlEntities(a[1]).trim();
      const rawText = normalizeVietnameseLegalText(
        decodeHtmlEntities(a[2].replace(/<[^>]*>/g, ' ')),
      );
      if (!rawHref || !rawText || rawText.length < 10) continue;
      if (CHINHPHU_DRAFT_UTILITY_LINK_RE.test(rawText)) continue;

      const resolved = sanitizeHttpUrl(rawHref.replace(/^\/+/, ''), 'https://chinhphu.vn/');
      if (!resolved) continue;
      try {
        const parsedUrl = new URL(resolved);
        const host = parsedUrl.hostname.toLowerCase();
        if (host !== 'chinhphu.vn' && !host.endsWith('.chinhphu.vn')) continue;
        const cleanPath = parsedUrl.pathname.replace(/\/+$/, '');
        if (!/^\/du-thao-vbqppl\/[^/]+$/i.test(cleanPath)) continue;
      } catch {
        continue;
      }

      selectedUrl = resolved;
      selectedTitle = cleanLegalNodeSubtitle(rawText) || rawText;
      break;
    }

    if (!selectedUrl || !selectedTitle || seenUrls.has(selectedUrl)) continue;
    seenUrls.add(selectedUrl);

    const rowText = normalizeVietnameseLegalText(
      decodeHtmlEntities(rowHtml.replace(/<[^>]*>/g, ' ')),
    );
    const startMatch = /Ngày\s+bắt\s+đầu\s*:\s*(\d{1,2})\/(\d{1,2})\/(20\d{2})/i.exec(rowText);
    const endMatch = /Ngày\s+kết\s+thúc\s*:\s*(\d{1,2})\/(\d{1,2})\/(20\d{2})/i.exec(rowText);

    const startLabel = startMatch
      ? `${startMatch[1].padStart(2, '0')}/${startMatch[2].padStart(2, '0')}/${startMatch[3]}`
      : undefined;
    const endLabel = endMatch
      ? `${endMatch[1].padStart(2, '0')}/${endMatch[2].padStart(2, '0')}/${endMatch[3]}`
      : undefined;

    const publishedAt = parseVnDate(startLabel, fallbackNow);
    const commentDeadline = parseVnEndOfDayTimestamp(endLabel);
    const summary =
      endLabel && commentDeadline !== undefined
        ? commentDeadline >= fallbackNow
          ? `Đang lấy ý kiến nhân dân đến ${endLabel}`
          : `Đã hết hạn góp ý ${endLabel}`
        : 'Đang lấy ý kiến nhân dân trên Cổng Thông tin điện tử Chính phủ';

    const classified = classifyVietnameseLegalDoc(selectedTitle, undefined, sourceName);
    const legalRelations = extractVietnameseLegalRelations(selectedTitle, classified.docCode);
    const typeBadge = 'DỰ THẢO';

    out.push({
      id: `cp-duthao:${selectedUrl}`,
      title: selectedTitle,
      ...(classified.docCode ? { docCode: classified.docCode } : {}),
      docType: 'du_thao',
      typeBadge,
      sector: classified.sector,
      source: sourceName,
      ...(commentDeadline !== undefined ? { commentDeadline } : {}),
      ...(endLabel ? { commentDeadlineLabel: endLabel } : {}),
      summary,
      ...(legalRelations.length > 0 ? { legalRelations } : {}),
      publishedAt,
      url: selectedUrl,
      isMost: classified.isMost,
      ...(classified.pillarResolution ? { pillarResolution: classified.pillarResolution } : {}),
      highlights: buildStructuredHighlights({
        title: selectedTitle,
        description: summary,
        docCode: classified.docCode,
        typeBadge,
        sector: classified.sector,
        isMost: classified.isMost,
        pillarResolution: classified.pillarResolution,
      }),
    });

    if (out.length >= 20) break;
  }

  return out;
}

const POLICY_SUBSOURCE_RETAIN_MS = 12 * 3_600_000;
const lastGoodPolicyBySubSource = new Map<
  string,
  { items: PolicyLegalItem[]; fetchedAt: number }
>();

export function resetPolicySubSourceCacheForTest(): void {
  lastGoodPolicyBySubSource.clear();
}

export async function fetchVietnamPolicyLegal(): Promise<PolicyLegalSnapshot> {
  const now = Date.now();

  const [vbHtmlRes, cpDraftsRes, mstHtmlRes, ncaPolicyRes, ...rssResults] = await Promise.allSettled([
    fetchTextWithTimeout(VANBAN_CHINHPHU_LIST_URL, {
      timeoutMs: 8_500,
      retries: 0,
      userAgent: DEFAULT_BROWSER_UA,
    }),
    fetchTextWithTimeout(CHINHPHU_DRAFTS_URL, {
      timeoutMs: 8_500,
      retries: 0,
      userAgent: DEFAULT_BROWSER_UA,
    }),
    fetchTextWithTimeout(MST_VANBAN_LIST_URL, {
      timeoutMs: 8_500,
      retries: 0,
      userAgent: DEFAULT_BROWSER_UA,
    }),
    fetchJsonWithTimeout<unknown>(NCA_VN_POLICY_JSON_URL, {
      timeoutMs: 7_500,
      retries: 0,
      userAgent: DEFAULT_BROWSER_UA,
    }),
    ...VIETNAM_LEGAL_FEEDS.map(async (feed) => {
      const { text } = await fetchTextWithTimeout(feed.url, {
        timeoutMs: 8_000,
        retries: 0,
        userAgent: DEFAULT_BROWSER_UA,
        headers: { Accept: 'application/rss+xml, application/xml, text/xml, */*' },
      });
      return parseCongBaoOrLegalRss(text, feed.name, feed.maxItems, now);
    }),
  ]);

  let freshSuccessCount = 0;
  let activeSourceCount = 0;
  const collected: PolicyLegalItem[] = [];

  const collectOrRetain = (subSourceKey: string, freshDocs: PolicyLegalItem[] | null) => {
    if (freshDocs && freshDocs.length > 0) {
      freshSuccessCount += 1;
      activeSourceCount += 1;
      lastGoodPolicyBySubSource.set(subSourceKey, { items: freshDocs, fetchedAt: now });
      collected.push(...freshDocs);
      return;
    }
    const cached = lastGoodPolicyBySubSource.get(subSourceKey);
    if (cached && now - cached.fetchedAt <= POLICY_SUBSOURCE_RETAIN_MS) {
      collected.push(...cached.items);
    }
  };

  collectOrRetain(
    'portal:vanban.chinhphu.vn',
    vbHtmlRes.status === 'fulfilled' ? parseVanBanChinhPhuHtml(vbHtmlRes.value.text, now) : null,
  );

  collectOrRetain(
    'portal:chinhphu.vn/du-thao-vbqppl',
    cpDraftsRes.status === 'fulfilled' ? parseChinhPhuDraftsHtml(cpDraftsRes.value.text, now) : null,
  );

  collectOrRetain(
    'portal:mst.gov.vn',
    mstHtmlRes.status === 'fulfilled' ? parseMstVanBanHtml(mstHtmlRes.value.text, now) : null,
  );

  collectOrRetain(
    'portal:nca.org.vn',
    ncaPolicyRes.status === 'fulfilled' ? parseNcaPolicyLegalJson(ncaPolicyRes.value, now) : null,
  );

  for (let i = 0; i < rssResults.length; i += 1) {
    const res = rssResults[i];
    const feedKey = `rss:${VIETNAM_LEGAL_FEEDS[i]?.url ?? i}`;
    collectOrRetain(feedKey, res.status === 'fulfilled' ? res.value : null);
  }

  if (freshSuccessCount === 0 || collected.length === 0) {
    throw new Error('All Vietnam Policy & Legal Radar sources failed or timed out');
  }

  const deduped = deduplicatePolicyLegalItems(collected);

  const sorted = deduped
    .sort((a, b) => b.publishedAt - a.publishedAt)
    .slice(0, 160);

  const detailEnriched = await enrichVanBanChinhPhuItems(sorted, now);
  const enriched = attachCachedOnDemandAiSummaries(detailEnriched);

  return {
    items: enriched.items,
    activeSourceCount,
    aiSummaryEnabled: enriched.aiEnabled,
    updatedAt: now,
  };
}
