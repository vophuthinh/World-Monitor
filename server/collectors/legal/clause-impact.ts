import {
  matchPolicyDomains,
  parsePolicyEffectiveDateMs,
  type PolicyDomainId,
} from '@shared/policy-forecard';
import type {
  LegalClauseChangePoint,
  LegalClauseImpactAnalysis,
  LegalClauseImpactParentDoc,
  LegalComplianceChecklistItem,
  PolicyLegalItem,
} from '@shared/types';
import { normalizeLegalCodeKey } from '@shared/vn-legal-network';
import { classifyHeadlineSignals } from '@shared/vn-ticker-tags';
import { setBounded } from '../../lib/bounded-map';
import { callGroqChatCompletion } from '../../lib/groq-intel';

const DAY_MS = 86_400_000;
const VN_TZ_OFFSET_MS = 7 * 3_600_000;
const clauseImpactCache = new Map<string, LegalClauseImpactAnalysis>();

export function clearClauseImpactCacheForTest(): void {
  clauseImpactCache.clear();
}

const DOMAIN_IMPACT_ENTITIES: Record<
  PolicyDomainId,
  { entities: readonly string[]; tickers: readonly string[]; ownerRole: string }
> = {
  digital_cyber_ai: {
    entities: [
      'Doanh nghiệp CNTT, tích hợp hệ thống, điện toán đám mây & dịch vụ ATTT/SOC',
      'Đơn vị chủ quản hệ thống thông tin quan trọng & nền tảng xử lý dữ liệu số',
    ],
    tickers: ['FPT', 'HPT', 'CMG', 'ELC', 'VGI'],
    ownerRole: 'Khối CNTT / ATTT & Pháp chế',
  },
  banking_capital: {
    entities: [
      'Ngân hàng thương mại, tổ chức tín dụng & trung gian thanh toán',
      'Công ty chứng khoán, tổ chức phát hành & khối nguồn vốn doanh nghiệp',
    ],
    tickers: ['VCB', 'BID', 'TCB', 'MBB', 'SSI', 'VND'],
    ownerRole: 'Pháp chế, Quản trị rủi ro & Kế toán - Tài chính',
  },
  real_estate_land: {
    entities: [
      'Chủ đầu tư dự án bất động sản, khu công nghiệp & nhà thầu xây dựng',
      'Đơn vị định giá đất, giải phóng mặt bằng & phát triển nhà ở',
    ],
    tickers: ['VHM', 'KDH', 'NLG', 'BCM', 'IDC', 'VCG'],
    ownerRole: 'Pháp lý dự án & Đầu tư',
  },
  energy_infra: {
    entities: [
      'Doanh nghiệp phát điện, truyền tải điện, dầu khí & nhiên liệu',
      'Ban quản lý dự án hạ tầng giao thông & nhà thầu đầu tư công',
    ],
    tickers: ['POW', 'REE', 'PC1', 'GAS', 'BSR', 'HHV'],
    ownerRole: 'Kỹ thuật vận hành, Đấu thầu & Pháp chế',
  },
  trade_tax_enterprise: {
    entities: [
      'Doanh nghiệp xuất nhập khẩu, logistics cảng biển & sản xuất thương mại',
      'Khối kế toán thuế, hải quan & doanh nghiệp khu vực kinh tế tư nhân',
    ],
    tickers: ['GMD', 'HAH', 'VHC', 'MWG', 'HPG'],
    ownerRole: 'Kế toán - Thuế, Xuất nhập khẩu & Pháp chế',
  },
  labor_social: {
    entities: [
      'Doanh nghiệp sử dụng lao động (tiền lương, bảo hiểm xã hội, y tế)',
      'Đơn vị y tế, dược phẩm & cơ sở giáo dục, đào tạo',
    ],
    tickers: ['DHG', 'IMP', 'DBD', 'TNH', 'DCL'],
    ownerRole: 'Nhân sự, Tiền lương & Pháp chế',
  },
};

function buildTimLuatUrl(code: string): string {
  return `https://timluat.vn/tim-kiem?q=${encodeURIComponent(code.trim())}`;
}

function startOfVnDayMs(ts: number): number {
  const vn = new Date(ts + VN_TZ_OFFSET_MS);
  return Date.UTC(vn.getUTCFullYear(), vn.getUTCMonth(), vn.getUTCDate()) - VN_TZ_OFFSET_MS;
}

function formatVnDate(ts: number): string {
  const vn = new Date(ts + VN_TZ_OFFSET_MS);
  const dd = String(vn.getUTCDate()).padStart(2, '0');
  const mm = String(vn.getUTCMonth() + 1).padStart(2, '0');
  return `${dd}/${mm}/${vn.getUTCFullYear()}`;
}

function stripLeadingDocPrefix(title: string): string {
  return title
    .replace(
      /^(?:Nghị\s+định|Thông\s+tư|Luật|Quyết\s+định|Nghị\s+quyết|Chỉ\s+thị|Dự\s+thảo)\s+(?:số\s*)?[0-9A-ZĐ/-]+\s*/iu,
      '',
    )
    .trim();
}

export function buildDeterministicClauseImpact(
  target: PolicyLegalItem,
  allItems: readonly PolicyLegalItem[],
  now = Date.now(),
): LegalClauseImpactAnalysis {
  const byNormCode = new Map<string, PolicyLegalItem>();
  for (const item of allItems) {
    if (!item.docCode) continue;
    const key = normalizeLegalCodeKey(item.docCode);
    if (key && !byNormCode.has(key)) {
      byNormCode.set(key, item);
    }
  }

  const parentDocs: LegalClauseImpactParentDoc[] = [];
  for (const rel of target.legalRelations ?? []) {
    const normTarget = normalizeLegalCodeKey(rel.targetCode);
    const matched = normTarget ? byNormCode.get(normTarget) : undefined;
    parentDocs.push({
      code: rel.targetCode,
      relationLabel: rel.label,
      ...(rel.clauseRef ? { clauseRef: rel.clauseRef } : {}),
      ...(matched ? { matchedTitle: matched.title } : {}),
      url: matched?.url || buildTimLuatUrl(rel.targetCode),
    });
  }

  const effMs = parsePolicyEffectiveDateMs(target.effectiveDate);
  const todayMs = startOfVnDayMs(now);
  const daysUntilEffective =
    effMs !== null ? Math.round((effMs - todayMs) / DAY_MS) : undefined;

  const coreSubject = target.summary?.trim() || stripLeadingDocPrefix(target.title) || target.title;
  const coreChanges: LegalClauseChangePoint[] = [];

  if (target.legalRelations && target.legalRelations.length > 0) {
    for (const rel of target.legalRelations.slice(0, 3)) {
      const matchedParent = parentDocs.find((p) => p.code === rel.targetCode);
      const scope = `${rel.label} ${rel.targetCode}${rel.clauseRef ? ` (${rel.clauseRef})` : ''}`;

      let beforeSummary = `Áp dụng theo khung quy định hiện hành tại ${rel.targetCode}`;
      if (matchedParent?.matchedTitle) {
        beforeSummary = `Khung gốc: ${matchedParent.matchedTitle}`;
      }
      if (rel.kind === 'repeals') {
        coreChanges.push({
          scope,
          beforeSummary,
          afterSummary: `Chấm dứt hiệu lực toàn phần hoặc điều khoản nêu tại ${rel.targetCode}; chuyển sang áp dụng quy định tại ${target.docCode ?? target.typeBadge}.`,
        });
      } else if (rel.kind === 'replaces') {
        coreChanges.push({
          scope,
          beforeSummary,
          afterSummary: `Thay thế hoàn toàn bằng khung quy định mới: ${coreSubject}`,
        });
      } else if (rel.kind === 'guides') {
        coreChanges.push({
          scope,
          beforeSummary: `${beforeSummary} (quy định khung nguyên tắc chờ hướng dẫn chi tiết).`,
          afterSummary: `Ban hành quy trình, biểu mẫu và tiêu chuẩn thực thi chi tiết: ${coreSubject}`,
        });
      } else {
        coreChanges.push({
          scope,
          beforeSummary: `${beforeSummary}${rel.clauseRef ? ` — phạm vi rà soát trực tiếp tại ${rel.clauseRef}` : ''}.`,
          afterSummary: `Cập nhật nghĩa vụ và điều kiện tuân thủ mới: ${coreSubject}`,
        });
      }
    }
  } else {
    coreChanges.push({
      scope: `${target.typeBadge}${target.docCode ? ` ${target.docCode}` : ''} · Lĩnh vực ${target.sector}`,
      beforeSummary:
        target.docType === 'du_thao'
          ? 'Đang áp dụng quy định hiện hành; cơ quan soạn thảo lấy ý kiến đánh giá tác động chính sách.'
          : 'Áp dụng quy chuẩn/thủ tục trước ngày văn bản mới ban hành.',
      afterSummary: coreSubject,
    });
  }

  // Affected entities & VN tickers
  const domains = matchPolicyDomains(target);
  const effectiveDomains: PolicyDomainId[] =
    domains.length > 0 ? domains : ['trade_tax_enterprise'];

  const entitySet = new Set<string>();
  const tickerSet = new Set<string>();
  const headlineSignals = classifyHeadlineSignals(`${target.title} ${target.summary ?? ''}`);
  for (const t of headlineSignals.tickers) tickerSet.add(t);

  for (const dom of effectiveDomains) {
    const spec = DOMAIN_IMPACT_ENTITIES[dom];
    for (const ent of spec.entities) entitySet.add(ent);
    for (const t of spec.tickers) tickerSet.add(t);
  }

  const primaryOwner = DOMAIN_IMPACT_ENTITIES[effectiveDomains[0]!]?.ownerRole ?? 'Pháp chế & Tuân thủ';
  const complianceChecklist: LegalComplianceChecklistItem[] = [];

  if (target.docType === 'du_thao') {
    complianceChecklist.push(
      {
        deadlineLabel: target.commentDeadlineLabel
          ? `Trước ${target.commentDeadlineLabel}`
          : 'Trong kỳ lấy ý kiến',
        action: `Rà soát tác động chi phí tuân thủ của dự thảo đối với quy trình hiện hành${
          parentDocs[0] ? ` (đối chiếu ${parentDocs[0].code})` : ''
        } và gửi văn bản góp ý qua hiệp hội / Cổng Dự thảo.`,
        ownerRole: primaryOwner,
        priority: 'urgent',
      },
      {
        deadlineLabel: 'Khi ban hành chính thức',
        action: 'Lập phương án chuyển tiếp hệ thống biểu mẫu, hợp đồng và quy trình CNTT nội bộ.',
        ownerRole: 'Pháp chế & Vận hành',
        priority: 'high',
      },
      {
        deadlineLabel: 'Định kỳ hàng tháng',
        action: 'Theo dõi bản tiếp thu giải trình của cơ quan chủ trì soạn thảo để cập nhật kịch bản kinh doanh.',
        ownerRole: 'Ban Điều hành',
        priority: 'standard',
      },
    );
  } else if (effMs !== null && daysUntilEffective !== undefined && daysUntilEffective > 0) {
    const tMinus15 = effMs - 15 * DAY_MS;
    const prepLabel =
      daysUntilEffective > 20 ? `Trước ${formatVnDate(tMinus15)} (T-15 ngày)` : 'Trong 7 ngày tới';

    complianceChecklist.push(
      {
        deadlineLabel: 'Ngay sau ban hành',
        action: `Lập bảng đối chiếu chênh lệch điều khoản (Gap Analysis)${
          parentDocs.length > 0
            ? ` giữa ${target.docCode ?? 'văn bản mới'} và ${parentDocs
                .map((p) => `${p.code}${p.clauseRef ? ` (${p.clauseRef})` : ''}`)
                .join(', ')}`
            : ` cho ${target.docCode ?? target.typeBadge}`
        }.`,
        ownerRole: 'Pháp chế & Tuân thủ',
        priority: daysUntilEffective <= 15 ? 'urgent' : 'high',
      },
      {
        deadlineLabel: prepLabel,
        action:
          'Cập nhật quy trình nghiệp vụ (SOP), cấu hình hệ thống CNTT/báo cáo và điều khoản hợp đồng mẫu theo quy định mới.',
        ownerRole: primaryOwner,
        priority: 'high',
      },
      {
        deadlineLabel: `Trước ${target.effectiveDate} (Ngày hiệu lực)`,
        action:
          'Hoàn tất phê duyệt nội bộ, phổ biến hướng dẫn thực thi cho các bộ phận vận hành và lưu hồ sơ kiểm toán tuân thủ.',
        ownerRole: 'Ban Điều hành & Kiểm soát nội bộ',
        priority: 'urgent',
      },
    );
  } else {
    complianceChecklist.push(
      {
        deadlineLabel: target.effectiveDate ? `Đã hiệu lực (${target.effectiveDate})` : 'Hiệu lực hiện hành',
        action: `Rà soát hậu kiểm toàn bộ hồ sơ, hợp đồng và quy trình đang áp dụng${
          parentDocs.length > 0
            ? ` (đảm bảo không còn viện dẫn điều khoản cũ của ${parentDocs.map((p) => p.code).join(', ')})`
            : ''
        }.`,
        ownerRole: 'Pháp chế & Kiểm toán nội bộ',
        priority: 'urgent',
      },
      {
        deadlineLabel: 'Trong kỳ báo cáo gần nhất',
        action: 'Cập nhật biểu mẫu kê khai, tiêu chuẩn kỹ thuật và phân quyền trách nhiệm theo văn bản mới.',
        ownerRole: primaryOwner,
        priority: 'high',
      },
      {
        deadlineLabel: 'Định kỳ hàng quý',
        action: 'Theo dõi văn bản hướng dẫn/đính chính bổ sung từ bộ ngành quản lý chuyên ngành.',
        ownerRole: 'Pháp chế',
        priority: 'standard',
      },
    );
  }

  return {
    id: target.id,
    ...(target.docCode ? { docCode: target.docCode } : {}),
    title: target.title,
    ...(target.effectiveDate ? { effectiveDate: target.effectiveDate } : {}),
    ...(daysUntilEffective !== undefined ? { daysUntilEffective } : {}),
    parentDocs,
    coreChanges,
    affectedEntities: [...entitySet].slice(0, 4),
    affectedTickers: [...tickerSet].slice(0, 8),
    complianceChecklist,
    provider: 'deterministic',
    model: 'statutory-rule-engine-v1',
    generatedAt: now,
  };
}

interface RawAiClauseImpactJson {
  coreChanges?: Array<{ scope?: string; beforeSummary?: string; afterSummary?: string }>;
  affectedEntities?: string[];
  complianceChecklist?: Array<{
    deadlineLabel?: string;
    action?: string;
    ownerRole?: string;
    priority?: string;
  }>;
}

function parseAiClauseJson(rawText: string): RawAiClauseImpactJson | null {
  const cleaned = rawText
    .replace(/^```(?:json)?\s*/i, '')
    .replace(/\s*```$/i, '')
    .trim();
  const start = cleaned.indexOf('{');
  const end = cleaned.lastIndexOf('}');
  if (start < 0 || end <= start) return null;
  try {
    return JSON.parse(cleaned.slice(start, end + 1)) as RawAiClauseImpactJson;
  } catch {
    return null;
  }
}

export async function analyzePolicyClauseImpact(
  target: PolicyLegalItem,
  allItems: readonly PolicyLegalItem[],
  now = Date.now(),
): Promise<LegalClauseImpactAnalysis> {
  const cached = clauseImpactCache.get(target.id);
  if (cached) return cached;

  const baseline = buildDeterministicClauseImpact(target, allItems, now);
  const hasAiKey = Boolean(process.env.GROQ_API_KEY?.trim() || process.env.GEMINI_API_KEY?.trim());
  if (!hasAiKey) {
    setBounded(clauseImpactCache, target.id, baseline, 500);
    return baseline;
  }

  const parentContext =
    baseline.parentDocs.length > 0
      ? baseline.parentDocs
          .map(
            (p) =>
              `- ${p.relationLabel} ${p.code}${p.clauseRef ? ` (${p.clauseRef})` : ''}${
                p.matchedTitle ? `: "${p.matchedTitle}"` : ''
              }`,
          )
          .join('\n')
      : 'Không có dẫn chiếu sửa đổi trực tiếp trong metadata.';

  const prompt = [
    'Phân tích tác động pháp chế & tuân thủ tiếng Việt cho văn bản dưới đây. KHÔNG bịa số điều khoản hay ngày hiệu lực ngoài dữ liệu cung cấp. Trả về ĐÚNG 1 JSON object (không markdown) theo schema:',
    '{"coreChanges":[{"scope":"...","beforeSummary":"...","afterSummary":"..."}],"affectedEntities":["..."],"complianceChecklist":[{"deadlineLabel":"...","action":"...","ownerRole":"...","priority":"urgent|high|standard"}]}',
    `Số hiệu: ${target.docCode ?? 'Chưa rõ'}`,
    `Loại văn bản: ${target.typeBadge} (${target.sector})`,
    target.issuingBody ? `Cơ quan ban hành: ${target.issuingBody}` : '',
    target.issuedDate ? `Ngày ban hành: ${target.issuedDate}` : '',
    target.effectiveDate ? `Ngày có hiệu lực: ${target.effectiveDate}` : '',
    target.commentDeadlineLabel ? `Hạn góp ý dự thảo: ${target.commentDeadlineLabel}` : '',
    `Tiêu đề: ${target.title}`,
    target.summary ? `Tóm tắt: ${target.summary}` : '',
    `Quan hệ với văn bản gốc:\n${parentContext}`,
  ]
    .filter(Boolean)
    .join('\n');

  try {
    const llm = await callGroqChatCompletion(
      [
        {
          role: 'system',
          content:
            'Bạn là Trưởng Ban Pháp chế & Tuân thủ Doanh nghiệp Việt Nam. Chỉ trả về JSON hợp lệ, súc tích, thực tế.',
        },
        { role: 'user', content: prompt },
      ],
      { maxTokens: 680, temperature: 0.1, timeoutMs: 9_000 },
    );

    const parsed = llm ? parseAiClauseJson(llm.text) : null;
    if (llm && parsed) {
      const aiChanges = (parsed.coreChanges ?? [])
        .filter((c) => c?.scope && c?.afterSummary)
        .map((c) => ({
          scope: String(c.scope).trim(),
          beforeSummary: String(c.beforeSummary ?? 'Theo quy định trước sửa đổi').trim(),
          afterSummary: String(c.afterSummary).trim(),
        }))
        .slice(0, 3);

      const aiEntities = (parsed.affectedEntities ?? [])
        .map((e) => String(e ?? '').trim())
        .filter((e) => e.length >= 6)
        .slice(0, 4);

      const aiChecklist: LegalComplianceChecklistItem[] = (parsed.complianceChecklist ?? [])
        .filter((c) => c?.deadlineLabel && c?.action)
        .map((c) => {
          const p = String(c.priority ?? '').toLowerCase();
          const priority: LegalComplianceChecklistItem['priority'] =
            p === 'urgent' || p === 'high' ? p : 'standard';
          return {
            deadlineLabel: String(c.deadlineLabel).trim(),
            action: String(c.action).trim(),
            ownerRole: String(c.ownerRole ?? 'Pháp chế & Vận hành').trim(),
            priority,
          };
        })
        .slice(0, 4);

      if (aiChanges.length >= 1 && aiChecklist.length >= 2) {
        const enriched: LegalClauseImpactAnalysis = {
          ...baseline,
          coreChanges: aiChanges,
          affectedEntities: aiEntities.length > 0 ? aiEntities : baseline.affectedEntities,
          complianceChecklist: aiChecklist,
          provider: 'ai',
          model: llm.model,
          generatedAt: now,
        };
        setBounded(clauseImpactCache, target.id, enriched, 500);
        return enriched;
      }
    }
  } catch {
    // Fall back cleanly to deterministic statutory analysis
  }

  setBounded(clauseImpactCache, target.id, baseline, 500);
  return baseline;
}
