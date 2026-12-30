import type { PolicyLegalItem, PolicyLegalRelation } from '@shared/types';
import { setBounded } from '../../lib/bounded-map';
import { callGroqChatCompletion } from '../../lib/groq-intel';
import {
  areSameNewsStory,
  canonicalizeNewsUrl,
  normalizeNewsHeadlineKey,
} from '../news/dedup';

const aiSummaryCache = new Map<string, string[]>();

export async function summarizeSinglePolicyItemWithAi(input: {
  id: string;
  title: string;
  docCode?: string;
  sector?: string;
  source?: string;
  issuingBody?: string;
  signer?: string;
  issuedDate?: string;
  effectiveDate?: string;
  legalRelations?: PolicyLegalRelation[];
}): Promise<{ id: string; highlights: string[]; model: string; latencyMs: number }> {
  const existing = aiSummaryCache.get(input.id);
  if (existing && existing.length >= 2) {
    return { id: input.id, highlights: existing, model: 'groq-cache', latencyMs: 1 };
  }

  const relationLine =
    input.legalRelations && input.legalRelations.length > 0
      ? `Quan hệ pháp lý đã xác thực: ${input.legalRelations
          .map(
            (r) =>
              `${r.label} ${r.targetCode}${r.clauseRef ? ` (${r.clauseRef})` : ''}`,
          )
          .join('; ')}`
      : '';

  const prompt = [
    'Tóm tắt ĐÚNG 3 gạch đầu dòng tiếng Việt ngắn gọn (mỗi dòng 14–24 từ, không có lời mở đầu, không bịa đặt số điều/ngày hiệu lực ngoài dữ liệu dưới đây) theo cấu trúc:',
    '1. Nội dung cốt lõi / quy định mới (nêu rõ văn bản sửa đổi/bãi bỏ/hướng dẫn nếu có)',
    '2. Đối tượng / lĩnh vực chịu tác động',
    '3. Ý nghĩa thực thi hoặc mốc hiệu lực cần lưu ý',
    input.docCode ? `Số hiệu văn bản: ${input.docCode}` : '',
    input.issuingBody ? `Cơ quan ban hành: ${input.issuingBody}` : '',
    input.signer ? `Người ký: ${input.signer}` : '',
    input.issuedDate ? `Ngày ban hành: ${input.issuedDate}` : '',
    input.effectiveDate ? `Ngày có hiệu lực: ${input.effectiveDate}` : '',
    relationLine,
    input.sector ? `Lĩnh vực: ${input.sector}` : '',
    input.source ? `Nguồn: ${input.source}` : '',
    `Tiêu đề / Trích yếu: ${input.title}`,
  ]
    .filter(Boolean)
    .join('\n');

  const llm = await callGroqChatCompletion(
    [
      {
        role: 'system',
        content: 'Bạn là Chuyên gia Pháp chế & Chính sách Việt Nam. Chỉ xuất đúng 3 gạch đầu dòng súc tích, rõ ý.',
      },
      { role: 'user', content: prompt },
    ],
    { maxTokens: 320, temperature: 0.15, timeoutMs: 8_000 },
  );

  if (!llm) {
    throw new Error('Chưa kết nối được dịch vụ AI tóm tắt văn bản.');
  }

  const bullets = llm.text
    .split(/\r?\n/)
    .map((l) => l.replace(/^[-*•\d.)\s]+/, '').replace(/\*\*/g, '').trim())
    .filter((l) => l.length >= 12)
    .slice(0, 3);

  if (bullets.length < 2) {
    throw new Error('Phản hồi AI quá ngắn, vui lòng thử lại.');
  }

  setBounded(aiSummaryCache, input.id, bullets, 500);
  return {
    id: input.id,
    highlights: bullets,
    model: llm.model,
    latencyMs: llm.latencyMs,
  };
}

export function attachCachedOnDemandAiSummaries(items: PolicyLegalItem[]): {
  items: PolicyLegalItem[];
  aiEnabled: boolean;
} {
  const geminiKey = process.env.GEMINI_API_KEY?.trim();
  const groqKey = process.env.GROQ_API_KEY?.trim();
  const aiEnabled = Boolean(geminiKey || groqKey);

  // Never auto-summarize in the background to conserve API quota.
  // Only attach 3-bullet AI summaries for documents explicitly requested by the user via /api/policy-summarize.
  return {
    aiEnabled,
    items: items.map((item) => {
      const cached = aiSummaryCache.get(item.id);
      return cached ? { ...item, highlights: cached, aiSummarized: true } : item;
    }),
  };
}

const PILLAR_DOC_CODES = new Set(['57-NQ/TW', '59-NQ/TW', '66-NQ/TW', '68-NQ/TW']);

function isPrimaryLegalRegistrySource(source: string): boolean {
  return (
    source === 'Hệ thống Văn bản Chính phủ' ||
    source === 'Cổng Dự thảo Chính phủ' ||
    source === 'Bộ Khoa học & Công nghệ (mst.gov.vn)' ||
    source.startsWith('Công báo Chính phủ') ||
    source === 'Thư Viện Pháp Luật' ||
    source === 'LuatVietnam (Văn bản mới)'
  );
}

function scorePolicyItemAuthority(item: PolicyLegalItem): number {
  let score = 0;
  if (item.source === 'Hệ thống Văn bản Chính phủ') score += 50;
  else if (item.source === 'Bộ Khoa học & Công nghệ (mst.gov.vn)') score += 45;
  else if (item.source === 'Cổng Dự thảo Chính phủ') score += 40;
  else if (item.source.startsWith('Công báo Chính phủ')) score += 35;
  else if (item.source === 'LuatVietnam (Văn bản mới)' || item.source === 'Thư Viện Pháp Luật') {
    score += 25;
  } else if (!item.url.includes('news.google.com/rss/')) {
    score += 15;
  }
  if (item.pdfUrl) score += 20;
  if (item.effectiveDate) score += 10;
  if (item.legalRelations && item.legalRelations.length > 0) score += 5;
  return score;
}

export function deduplicatePolicyLegalItems(items: readonly PolicyLegalItem[]): PolicyLegalItem[] {
  const byDocCode = new Map<string, number>();
  const byUrl = new Map<string, number>();
  const byHeadline = new Map<string, number>();
  const out: PolicyLegalItem[] = [];

  for (const item of items) {
    const hasUniqueDocCode =
      Boolean(item.docCode) &&
      !PILLAR_DOC_CODES.has(item.docCode!) &&
      isPrimaryLegalRegistrySource(item.source);
    const docKey = hasUniqueDocCode ? `doc:${item.docCode!.toUpperCase()}` : '';
    const urlKey = canonicalizeNewsUrl(item.url);
    const titleKey = normalizeNewsHeadlineKey(item.title);

    let existingIdx =
      (docKey ? byDocCode.get(docKey) : undefined) ??
      (urlKey ? byUrl.get(urlKey) : undefined) ??
      (titleKey.length >= 22 ? byHeadline.get(titleKey) : undefined);

    if (existingIdx === undefined && titleKey.length >= 24) {
      const fuzzyIdx = out.findIndex((existing) =>
        areSameNewsStory(existing.title, existing.publishedAt, item.title, item.publishedAt),
      );
      if (fuzzyIdx !== -1) existingIdx = fuzzyIdx;
    }

    // Two registry documents with different codes are never one, even when they share a gazette page or wording.
    const other = existingIdx === undefined ? undefined : out[existingIdx];
    if (
      docKey &&
      other?.docCode &&
      !PILLAR_DOC_CODES.has(other.docCode) &&
      isPrimaryLegalRegistrySource(other.source) &&
      other.docCode.toUpperCase() !== item.docCode!.toUpperCase()
    ) {
      existingIdx = undefined;
    }

    // Documents split from one Công báo issue share its URL, and some carry no code (Lệnh).
    const sibling = existingIdx === undefined ? undefined : out[existingIdx];
    if (sibling && item.source.startsWith('Công báo') && sibling.source === item.source && sibling.title !== item.title) {
      existingIdx = undefined;
    }

    if (existingIdx === undefined) {
      const idx = out.length;
      out.push(item);
      if (docKey) byDocCode.set(docKey, idx);
      if (urlKey) byUrl.set(urlKey, idx);
      if (titleKey.length >= 24) byHeadline.set(titleKey, idx);
      continue;
    }

    const existing = out[existingIdx];
    const winner =
      scorePolicyItemAuthority(item) > scorePolicyItemAuthority(existing) ? item : existing;
    const runnerUp = winner === item ? existing : item;

    out[existingIdx] = {
      ...winner,
      pdfUrl: winner.pdfUrl ?? runnerUp.pdfUrl,
      effectiveDate: winner.effectiveDate ?? runnerUp.effectiveDate,
      effectiveStatus: winner.effectiveStatus ?? runnerUp.effectiveStatus,
      isEffectiveWatch: winner.isEffectiveWatch || runnerUp.isEffectiveWatch || undefined,
      commentDeadline: winner.commentDeadline ?? runnerUp.commentDeadline,
      commentDeadlineLabel: winner.commentDeadlineLabel ?? runnerUp.commentDeadlineLabel,
      summary: winner.summary ?? runnerUp.summary,
      issuingBody: winner.issuingBody ?? runnerUp.issuingBody,
      signer: winner.signer ?? runnerUp.signer,
      legalRelations:
        winner.legalRelations && winner.legalRelations.length > 0
          ? winner.legalRelations
          : runnerUp.legalRelations,
    };
    if (docKey) byDocCode.set(docKey, existingIdx);
    if (urlKey) byUrl.set(urlKey, existingIdx);
  }

  return out;
}
