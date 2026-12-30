import type { PolicyLegalItem, PolicyLegalSnapshot } from './types';
import { buildVietnamLegalGraph, normalizeLegalCodeKey } from './vn-legal-network';

const VN_TZ_OFFSET_MS = 7 * 3_600_000;
const RECENT_ACTIVE_WINDOW_MS = 45 * 86_400_000;
const UPCOMING_COUNTDOWN_MAX_DAYS = 180;

export type PolicyDomainId =
  | 'digital_cyber_ai'
  | 'banking_capital'
  | 'real_estate_land'
  | 'energy_infra'
  | 'trade_tax_enterprise'
  | 'labor_social';

export type PolicyPressureLevel = 'low' | 'moderate' | 'high';

export interface PolicyCountdownItem {
  id: string;
  kind: 'comment_deadline' | 'effective_date';
  kindLabelVi: string;
  docCode?: string;
  title: string;
  dateLabel: string;
  targetAt: number;
  daysRemaining: number;
  url: string;
  domainId?: PolicyDomainId;
}

export interface PolicyDomainScorecard {
  id: PolicyDomainId;
  labelVi: string;
  score: number;
  level: PolicyPressureLevel;
  statusLabelVi: string;
  tickers: string[];
  hptRelevant: boolean;
  docCount: number;
  openDraftCount: number;
  upcomingEffectiveCount: number;
  recentActiveCount: number;
  amendmentCount: number;
  pillarResolutions: Array<'57' | '59' | '66' | '68'>;
  driversVi: string[];
  leadDoc?: {
    id: string;
    docCode?: string;
    title: string;
    url: string;
  };
}

export interface VietnamPolicyForecard {
  generatedAt: number;
  horizonLabel: '30–90 ngày';
  domains: PolicyDomainScorecard[];
  pipeline: {
    totalDocs: number;
    openDraftsCount: number;
    upcomingEffectiveCount: number;
    recentActiveCount: number;
    hubAmendmentsCount: number;
    hubCount: number;
  };
  countdowns: PolicyCountdownItem[];
}

interface DomainDefinition {
  id: PolicyDomainId;
  labelVi: string;
  tickers: readonly string[];
  hptRelevant: boolean;
}

const POLICY_DOMAIN_DEFS: readonly DomainDefinition[] = [
  {
    id: 'digital_cyber_ai',
    labelVi: 'Chuyển đổi số · Dữ liệu · ATTT · AI (NQ 57)',
    tickers: ['FPT', 'HPT', 'CMG', 'ELC', 'VGI'],
    hptRelevant: true,
  },
  {
    id: 'banking_capital',
    labelVi: 'Tài chính · Ngân hàng · Thị trường vốn',
    tickers: ['VCB', 'BID', 'TCB', 'MBB', 'SSI', 'VND'],
    hptRelevant: true,
  },
  {
    id: 'real_estate_land',
    labelVi: 'Đất đai · Bất động sản · Xây dựng',
    tickers: ['VHM', 'KDH', 'NLG', 'BCM', 'IDC', 'VCG'],
    hptRelevant: false,
  },
  {
    id: 'energy_infra',
    labelVi: 'Năng lượng · Điện lực · Đầu tư công',
    tickers: ['POW', 'REE', 'PC1', 'GAS', 'BSR', 'HHV'],
    hptRelevant: false,
  },
  {
    id: 'trade_tax_enterprise',
    labelVi: 'Thuế · Hải quan · Kinh tế tư nhân (NQ 68/59)',
    tickers: ['GMD', 'HAH', 'VHC', 'MWG', 'HPG'],
    hptRelevant: false,
  },
  {
    id: 'labor_social',
    labelVi: 'Lao động · Y tế · Giáo dục · An sinh',
    tickers: ['DHG', 'IMP', 'DBD', 'TNH', 'DCL'],
    hptRelevant: false,
  },
];

const DIGITAL_CYBER_AI_RE =
  /(?:chuyển\s+đổi\s+số|dữ\s+liệu|an\s+toàn\s+thông\s+tin|an\s+ninh\s+mạng|attt|trí\s+tuệ\s+nhân\s+tạo|\bai\b|bán\s+dẫn|viễn\s+thông|tần\s+số|băng\s+tần|định\s+danh|xác\s+thực|sinh\s+trắc\s+học|giao\s+dịch\s+điện\s+tử|chính\s+phủ\s+số|điện\s+toán\s+đám\s+mây|đám\s+mây|\bcloud\b|công\s+nghệ\s+số|cntt|khoa\s+học.*công\s+nghệ|đổi\s+mới\s+sáng\s+tạo|57-nq\/tw|nghị\s+quyết\s*(?:số\s*)?57\b|tt-bkhcn|bkhcn)/iu;

const BANKING_CAPITAL_RE =
  /(?:ngân\s+hàng|tín\s+dụng|lãi\s+suất|tiền\s+tệ|ngoại\s+hối|nhnn|tt-nhnn|chứng\s+khoán|trái\s+phiếu|thị\s+trường\s+vốn|ubck|bảo\s+hiểm(?!\s+(?:xã\s+hội|y\s+tế|thất\s+nghiệp))|tổ\s+chức\s+tín\s+dụng|thanh\s+toán\s+không\s+dùng\s+tiền\s+mặt|vàng\s+miếng|kho\s+bạc)/iu;

const REAL_ESTATE_LAND_RE =
  /(?:đất\s+đai|bất\s+động\s+sản|nhà\s+ở|xây\s+dựng|quy\s+hoạch\s+đô\s+thị|đô\s+thị|giải\s+phóng\s+mặt\s+bằng|chung\s+cư|khu\s+công\s+nghiệp|tt-bxd|btnmt)/iu;

const ENERGY_INFRA_RE =
  /(?:năng\s+lượng|điện\s+lực|quy\s+hoạch\s+điện|điện\s+gió|điện\s+mặt\s+trời|điện\s+khí|\blng\b|dầu\s+khí|xăng\s+dầu|đầu\s+tư\s+công|cao\s+tốc|đường\s+sắt|sân\s+bay|cảng\s+biển|giao\s+thông\s+vận\s+tải|\bevn\b|tt-bgtvt)/iu;

const TRADE_TAX_ENTERPRISE_RE =
  /(?:thuế|hải\s+quan|lệ\s+phí|phí\s+trước\s+bạ|xuất\s+khẩu|nhập\s+khẩu|xuất\s+nhập\s+khẩu|thương\s+mại|kinh\s+tế\s+tư\s+nhân|doanh\s+nghiệp|hộ\s+kinh\s+doanh|hội\s+nhập\s+quốc\s+tế|\bfta\b|phòng\s+vệ\s+thương\s+mại|chống\s+bán\s+phá\s+giá|68-nq\/tw|59-nq\/tw|nghị\s+quyết\s*(?:số\s*)?(?:68|59)\b)/iu;

const LABOR_SOCIAL_RE =
  /(?:(?<!(?:anh\s+hùng|huân\s+chương)\s+)lao\s+động|tiền\s+lương|lương\s+tối\s+thiểu|(?:luật|giải\s+quyết|hỗ\s+trợ|chính\s+sách)\s+việc\s+làm|bảo\s+hiểm\s+(?:xã\s+hội|y\s+tế|thất\s+nghiệp)|y\s+tế|khám\s+bệnh|dược|giáo\s+dục|đào\s+tạo|an\s+sinh|người\s+có\s+công)/iu;

function startOfVnDayUtcMs(tsMs: number): number {
  const vnShifted = new Date(tsMs + VN_TZ_OFFSET_MS);
  return (
    Date.UTC(vnShifted.getUTCFullYear(), vnShifted.getUTCMonth(), vnShifted.getUTCDate()) -
    VN_TZ_OFFSET_MS
  );
}

function formatVnDateLabel(tsMs: number): string {
  const vn = new Date(tsMs + VN_TZ_OFFSET_MS);
  const dd = String(vn.getUTCDate()).padStart(2, '0');
  const mm = String(vn.getUTCMonth() + 1).padStart(2, '0');
  const yyyy = String(vn.getUTCFullYear());
  return `${dd}/${mm}/${yyyy}`;
}

export function parsePolicyEffectiveDateMs(effectiveDate?: string): number | null {
  if (!effectiveDate) return null;
  const trimmed = effectiveDate.trim();
  const exactMatch = /^(\d{1,2})[/-](\d{1,2})[/-](20\d{2})$/.exec(trimmed);
  if (exactMatch) {
    const day = Number(exactMatch[1]);
    const month = Number(exactMatch[2]);
    const year = Number(exactMatch[3]);
    if (month < 1 || month > 12 || day < 1 || day > 31) return null;
    const utc = Date.UTC(year, month - 1, day);
    // 31/02 would roll over into March: reject dates the calendar does not have
    if (new Date(utc).getUTCDate() !== day) return null;
    return utc - VN_TZ_OFFSET_MS;
  }
  const monthMatch = /^Tháng\s+(\d{1,2})[/-](20\d{2})$/i.exec(trimmed);
  if (monthMatch) {
    const month = Number(monthMatch[1]);
    const year = Number(monthMatch[2]);
    if (month < 1 || month > 12) return null;
    return Date.UTC(year, month - 1, 1) - VN_TZ_OFFSET_MS;
  }
  return null;
}

function isExpiredDraft(item: PolicyLegalItem, now: number): boolean {
  if (item.docType !== 'du_thao') return false;
  if (typeof item.commentDeadline === 'number' && Number.isFinite(item.commentDeadline)) {
    return item.commentDeadline < now;
  }
  return /đã\s+hết\s+hạn\s+góp\s+ý/iu.test(item.summary ?? '');
}

function isOpenDraft(item: PolicyLegalItem, now: number): boolean {
  if (item.docType !== 'du_thao') return false;
  return !isExpiredDraft(item, now);
}

export function matchPolicyDomains(item: PolicyLegalItem): PolicyDomainId[] {
  const matched = new Set<PolicyDomainId>();
  const primaryText = `${item.title} ${item.summary ?? ''} ${item.docCode ?? ''} ${item.issuingBody ?? ''}`;
  const fullText = `${primaryText} ${item.sector}`;

  if (item.pillarResolution === '57' || DIGITAL_CYBER_AI_RE.test(fullText)) {
    matched.add('digital_cyber_ai');
  }
  if (BANKING_CAPITAL_RE.test(primaryText)) {
    matched.add('banking_capital');
  }
  if (REAL_ESTATE_LAND_RE.test(fullText)) {
    matched.add('real_estate_land');
  }
  if (ENERGY_INFRA_RE.test(fullText)) {
    matched.add('energy_infra');
  }
  if (
    item.pillarResolution === '68' ||
    item.pillarResolution === '59' ||
    TRADE_TAX_ENTERPRISE_RE.test(primaryText)
  ) {
    matched.add('trade_tax_enterprise');
  }
  if (LABOR_SOCIAL_RE.test(primaryText)) {
    matched.add('labor_social');
  }

  // Disambiguate generic sector labels when primary title didn't trigger specific keywords
  if (matched.size === 0) {
    if (/tài\s+chính|ngân\s+hàng|tín\s+dụng/iu.test(item.sector)) {
      matched.add('banking_capital');
    } else if (/doanh\s+nghiệp|thương\s+mại|xuất\s+nhập\s+khẩu|kinh\s+tế/iu.test(item.sector)) {
      matched.add('trade_tax_enterprise');
    } else if (item.pillarResolution === '66') {
      matched.add('trade_tax_enterprise');
    } else if (item.isMost) {
      matched.add('digital_cyber_ai');
    }
  }

  return [...matched];
}

function classifyPressureLevel(score: number): {
  level: PolicyPressureLevel;
  statusLabelVi: string;
} {
  if (score >= 60) return { level: 'high', statusLabelVi: 'Thay đổi nhiều' };
  if (score >= 28) return { level: 'moderate', statusLabelVi: 'Đang dịch chuyển' };
  return { level: 'low', statusLabelVi: 'Ổn định' };
}

export function buildVietnamPolicyForecard(
  policy: PolicyLegalSnapshot | null | undefined,
  now = Date.now(),
): VietnamPolicyForecard {
  const safeNow = typeof now === 'number' && Number.isFinite(now) ? now : Date.now();
  const todayStart = startOfVnDayUtcMs(safeNow);
  const items = policy?.items ?? [];

  const graph = buildVietnamLegalGraph(items, { maxEdges: 250 });
  const nodeById = new Map(graph.nodes.map((n) => [n.id, n]));
  const hubIds = new Set(graph.hubs.map((h) => h.id));

  let openDraftsCount = 0;
  let upcomingEffectiveCount = 0;
  let recentActiveCount = 0;

  const hubAmendmentsCount = graph.edges.filter(
    (e) => e.kind === 'amends' || e.kind === 'replaces' || e.kind === 'repeals',
  ).length;

  interface ScoredDocEntry {
    item: PolicyLegalItem;
    points: number;
    isOpenDraft: boolean;
    isUpcoming: boolean;
    isRecentActive: boolean;
    hasAmendment: boolean;
    touchesHub: boolean;
  }

  const domainBuckets = new Map<PolicyDomainId, ScoredDocEntry[]>();
  for (const def of POLICY_DOMAIN_DEFS) {
    domainBuckets.set(def.id, []);
  }

  const countdownCandidates: PolicyCountdownItem[] = [];

  for (const item of items) {
    if (isExpiredDraft(item, safeNow)) {
      continue;
    }

    const openDraft = isOpenDraft(item, safeNow);
    if (openDraft) openDraftsCount += 1;

    const effMs = parsePolicyEffectiveDateMs(item.effectiveDate);
    const isUpcoming =
      item.effectiveStatus === 'upcoming' ||
      (!item.effectiveStatus && effMs !== null && effMs > todayStart);
    const isRecentActive =
      item.effectiveStatus === 'recent_active' ||
      (!item.effectiveStatus &&
        effMs !== null &&
        effMs <= todayStart &&
        todayStart - effMs <= RECENT_ACTIVE_WINDOW_MS);

    if (isUpcoming) upcomingEffectiveCount += 1;
    else if (isRecentActive) recentActiveCount += 1;

    const matchedDomains = matchPolicyDomains(item);
    const primaryDomain = matchedDomains[0];

    if (
      openDraft &&
      typeof item.commentDeadline === 'number' &&
      Number.isFinite(item.commentDeadline) &&
      item.commentDeadline >= safeNow
    ) {
      const daysRemaining = Math.max(0, Math.ceil((item.commentDeadline - safeNow) / 86_400_000));
      countdownCandidates.push({
        id: item.id,
        kind: 'comment_deadline',
        kindLabelVi: 'Hạn góp ý dự thảo',
        ...(item.docCode ? { docCode: item.docCode } : {}),
        title: item.title,
        dateLabel: item.commentDeadlineLabel ?? formatVnDateLabel(item.commentDeadline),
        targetAt: item.commentDeadline,
        daysRemaining,
        url: item.url,
        ...(primaryDomain ? { domainId: primaryDomain } : {}),
      });
    } else if (isUpcoming && item.docCode && effMs !== null && effMs >= todayStart) {
      const daysRemaining = Math.max(0, Math.ceil((effMs - safeNow) / 86_400_000));
      if (daysRemaining <= UPCOMING_COUNTDOWN_MAX_DAYS) {
        countdownCandidates.push({
          id: item.id,
          kind: 'effective_date',
          kindLabelVi: 'Có hiệu lực thi hành',
          ...(item.docCode ? { docCode: item.docCode } : {}),
          title: item.title,
          dateLabel: item.effectiveDate ?? formatVnDateLabel(effMs),
          targetAt: effMs,
          daysRemaining,
          url: item.url,
          ...(primaryDomain ? { domainId: primaryDomain } : {}),
        });
      }
    }

    if (matchedDomains.length === 0) continue;

    // Score individual statutory weight
    let points = 0;
    switch (item.docType) {
      case 'luat_qh':
        points += 18;
        break;
      case 'nghi_dinh':
        points += 16;
        break;
      case 'nq_tw_cp':
        points += 15;
        break;
      case 'quyet_dinh_tt':
        points += 13;
        break;
      case 'du_thao':
        points += 12;
        break;
      case 'phan_tich':
        points += 6;
        break;
    }

    if (openDraft) {
      if (typeof item.commentDeadline === 'number' && item.commentDeadline >= safeNow) {
        const days = Math.max(0, Math.ceil((item.commentDeadline - safeNow) / 86_400_000));
        points += days <= 15 ? 14 : days <= 45 ? 10 : 6;
      } else {
        points += 7;
      }
    }

    if (isUpcoming) {
      if (effMs !== null) {
        const days = Math.max(0, Math.ceil((effMs - safeNow) / 86_400_000));
        points += days <= 30 ? 18 : days <= 90 ? 14 : 8;
      } else {
        points += 12;
      }
    } else if (isRecentActive) {
      points += 10;
    }

    const relations = item.legalRelations ?? [];
    const hasRepealOrReplace = relations.some(
      (r) => r.kind === 'repeals' || r.kind === 'replaces',
    );
    const hasAmend = relations.some((r) => r.kind === 'amends');
    const hasGuide = relations.some((r) => r.kind === 'guides' || r.kind === 'consolidates');
    if (hasRepealOrReplace) points += 12;
    else if (hasAmend) points += 10;
    else if (hasGuide) points += 6;

    const ownNodeId = item.docCode
      ? `code:${normalizeLegalCodeKey(item.docCode)}`
      : `doc:${item.id}`;
    const ownNode = nodeById.get(ownNodeId);
    let maxTouchDegree = ownNode?.degree ?? 0;
    let touchesHub = hubIds.has(ownNodeId);
    for (const rel of relations) {
      if (!rel.targetCode) continue;
      const targetId = `code:${normalizeLegalCodeKey(rel.targetCode)}`;
      const targetNode = nodeById.get(targetId);
      if (targetNode) {
        maxTouchDegree = Math.max(maxTouchDegree, targetNode.degree);
      }
      if (hubIds.has(targetId)) {
        touchesHub = true;
      }
    }
    if (touchesHub || maxTouchDegree >= 2) {
      points += Math.min(14, Math.max(6, maxTouchDegree * 4));
    }

    if (item.pillarResolution) {
      points += 10;
    }

    const scoredEntry: ScoredDocEntry = {
      item,
      points,
      isOpenDraft: openDraft,
      isUpcoming,
      isRecentActive,
      hasAmendment: hasRepealOrReplace || hasAmend,
      touchesHub,
    };

    for (const domId of matchedDomains) {
      domainBuckets.get(domId)?.push(scoredEntry);
    }
  }

  countdownCandidates.sort(
    (a, b) => a.daysRemaining - b.daysRemaining || a.targetAt - b.targetAt,
  );

  const seenCountdownIds = new Set<string>();
  const countdowns: PolicyCountdownItem[] = [];
  for (const c of countdownCandidates) {
    if (seenCountdownIds.has(c.id)) continue;
    seenCountdownIds.add(c.id);
    countdowns.push(c);
    if (countdowns.length >= 4) break;
  }

  const domains: PolicyDomainScorecard[] = POLICY_DOMAIN_DEFS.map((def) => {
    const entries = (domainBuckets.get(def.id) ?? []).toSorted(
      (a, b) => b.points - a.points || b.item.publishedAt - a.item.publishedAt,
    );

    let weightedSum = 0;
    let openDraftCount = 0;
    let domUpcomingCount = 0;
    let domRecentCount = 0;
    let amendmentCount = 0;
    let hubTouchCount = 0;
    const pillars = new Set<'57' | '59' | '66' | '68'>();

    entries.forEach((entry, idx) => {
      const weight = idx < 3 ? 1.0 : idx < 8 ? 0.4 : 0.15;
      weightedSum += entry.points * weight;
      if (entry.isOpenDraft) openDraftCount += 1;
      if (entry.isUpcoming) domUpcomingCount += 1;
      if (entry.isRecentActive) domRecentCount += 1;
      if (entry.hasAmendment) amendmentCount += 1;
      if (entry.touchesHub) hubTouchCount += 1;
      if (entry.item.pillarResolution) pillars.add(entry.item.pillarResolution);
    });

    // Saturating curve: a busy domain approaches 100 instead of every domain being cut off at 100.
    const score = Math.round(100 * (1 - Math.exp(-weightedSum / 100)));
    const { level, statusLabelVi } = classifyPressureLevel(score);

    const driversVi: string[] = [];
    if (openDraftCount > 0) {
      driversVi.push(`${openDraftCount} dự thảo đang mở lấy ý kiến`);
    }
    if (domUpcomingCount > 0) {
      driversVi.push(`${domUpcomingCount} văn bản sắp có hiệu lực thi hành`);
    }
    if (amendmentCount > 0) {
      driversVi.push(
        hubTouchCount > 0
          ? `${amendmentCount} sửa đổi/thay thế chạm nút trung tâm đồ thị`
          : `${amendmentCount} văn bản sửa đổi/thay thế trực tiếp`,
      );
    }
    if (domRecentCount > 0) {
      driversVi.push(`${domRecentCount} quy định vừa bước vào hiệu lực`);
    }
    if (pillars.size > 0) {
      driversVi.push(`Triển khai NQ ${[...pillars].sort().join('/')}-NQ/TW`);
    }
    if (driversVi.length === 0) {
      driversVi.push(
        entries.length > 0
          ? `${entries.length} bản tin chính sách theo dõi thường kỳ`
          : 'Chưa ghi nhận văn bản dự thảo hoặc mốc hiệu lực mới trong kỳ',
      );
    }

    const lead = entries[0]?.item;

    return {
      id: def.id,
      labelVi: def.labelVi,
      score,
      level,
      statusLabelVi,
      tickers: [...def.tickers],
      hptRelevant: def.hptRelevant,
      docCount: entries.length,
      openDraftCount,
      upcomingEffectiveCount: domUpcomingCount,
      recentActiveCount: domRecentCount,
      amendmentCount,
      pillarResolutions: [...pillars].sort(),
      driversVi,
      ...(lead
        ? {
            leadDoc: {
              id: lead.id,
              ...(lead.docCode ? { docCode: lead.docCode } : {}),
              title: lead.title,
              url: lead.url,
            },
          }
        : {}),
    };
  });

  return {
    generatedAt: safeNow,
    horizonLabel: '30–90 ngày',
    domains,
    pipeline: {
      totalDocs: items.length,
      openDraftsCount,
      upcomingEffectiveCount,
      recentActiveCount,
      hubAmendmentsCount,
      hubCount: graph.hubs.length,
    },
    countdowns,
  };
}
