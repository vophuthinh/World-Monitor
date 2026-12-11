import type {
  LegalEffectiveStatus,
  LegalRelationKind,
  PolicyLegalItem,
} from './types';

export interface LegalGraphNode {
  id: string;
  code: string;
  title: string;
  role: 'source' | 'target' | 'hub';
  degree: number;
  inDegree: number;
  outDegree: number;
  effectiveStatus?: LegalEffectiveStatus;
  effectiveDate?: string;
  typeBadge?: string;
  item?: PolicyLegalItem;
}

export interface LegalGraphEdge {
  id: string;
  sourceId: string;
  targetId: string;
  kind: LegalRelationKind;
  label: string;
  clauseRef?: string;
}

export interface LegalKnowledgeGraph {
  nodes: LegalGraphNode[];
  edges: LegalGraphEdge[];
  hubs: LegalGraphNode[];
}

const PILLAR_METADATA: Record<
  '57' | '59' | '66' | '68',
  { code: string; title: string }
> = {
  '57': {
    code: '57-NQ/TW',
    title: 'Nghị quyết 57-NQ/TW về đột phá KHCN, đổi mới sáng tạo và chuyển đổi số quốc gia',
  },
  '59': {
    code: '59-NQ/TW',
    title: 'Nghị quyết 59-NQ/TW về hội nhập quốc tế trong tình hình mới',
  },
  '66': {
    code: '66-NQ/TW',
    title: 'Nghị quyết 66-NQ/TW về đổi mới công tác xây dựng và thi hành pháp luật',
  },
  '68': {
    code: '68-NQ/TW',
    title: 'Nghị quyết 68-NQ/TW về phát triển kinh tế tư nhân',
  },
};

export function normalizeLegalCodeKey(raw: string): string {
  return raw
    .normalize('NFC')
    .replace(/[\u00d0\u00f0]/g, 'Đ')
    .replace(/[\u2010-\u2015\u2212]/g, '-')
    .trim()
    .replace(/^S(?:Ố|O)(?:\s*:\s*|\s+|(?=\d))/iu, '')
    .toUpperCase()
    .replace(/\s+/g, '');
}

const WB_END = '(?![\\p{L}\\p{N}])';
const LEGAL_SUBJECT_INTRO_LOOKAHEAD =
  `(?=\\s+(?:về${WB_END}|v\\/v${WB_END}|quy\\s+định${WB_END}|sửa\\s+đổi${WB_END}|bổ\\s+sung${WB_END}|ban\\s+hành${WB_END}|hướng\\s+dẫn${WB_END}|phê\\s+duyệt${WB_END}|bãi\\s+bỏ${WB_END}|thay\\s+thế${WB_END}|hợp\\s+nhất${WB_END}|công\\s+bố${WB_END}|triển\\s+khai${WB_END}|thực\\s+hiện${WB_END}|áp\\s+dụng${WB_END}|điều\\s+chỉnh${WB_END}|gia\\s+hạn${WB_END}|giao${WB_END}|thành\\s+lập${WB_END}|kiện\\s+toàn${WB_END}|tổ\\s+chức${WB_END}|phân\\s+công${WB_END}|chấp\\s+thuận${WB_END}|cho\\s+phép${WB_END}|tăng\\s+cường${WB_END}|đẩy\\s+mạnh${WB_END}))`;

const LEADING_CITATION_HEADER_RE = new RegExp(
  '^(?:(?:Nghị\\s+định|Nghị\\s+quyết(?:\\s+liên\\s+tịch)?|Quyết\\s+định|Thông\\s+tư(?:\\s+liên\\s+tịch)?|Chỉ\\s+thị|Luật|Bộ\\s+luật|Pháp\\s+lệnh|Công\\s+điện|Công\\s+văn|Kết\\s+luận)\\s+)?' +
    '(?:số\\s*:?\\s*)?' +
    '\\d{1,5}(?:\\s*[-/]\\s*[\\p{L}\\p{N}.-]+)+' +
    '(?:\\s*,?\\s*ngày\\s+\\d{1,2}(?:\\s*[/.-]\\s*\\d{1,2}\\s*[/.-]\\s*\\d{2,4}|\\s+tháng\\s+\\d{1,2}\\s+năm\\s+\\d{4}))?' +
    `(?:\\s*,?\\s*của\\s+[^:;–—-]{2,90}?(?:[:;–—-]|${LEGAL_SUBJECT_INTRO_LOOKAHEAD})|\\s*,?\\s*của\\s+(?:Chính\\s+phủ|Thủ\\s+tướng(?:\\s+Chính\\s+phủ)?|Quốc\\s+hội|Ủy\\s+ban\\s+Thường\\s+vụ\\s+Quốc\\s+hội|Bộ\\s+Chính\\s+trị|Ban\\s+Bí\\s+thư|Ban\\s+Chấp\\s+hành\\s+Trung\\s+ương|Chủ\\s+tịch\\s+nước|Thống\\s+đốc\\s+Ngân\\s+hàng\\s+Nhà\\s+nước(?:\\s+Việt\\s+Nam)?|Ngân\\s+hàng\\s+Nhà\\s+nước(?:\\s+Việt\\s+Nam)?))?` +
    '[\\s:.;,–—-]*',
  'iu',
);

function describeSyntheticCodeLabel(code: string): string {
  const norm = normalizeLegalCodeKey(code);
  if (/-NQ\/TW\b|\/NQ-TW\b/.test(norm)) return 'Nghị quyết Trung ương';
  if (/\/QH\d{1,2}\b|^LUẬT|^BỘLUẬT/.test(norm)) return 'Luật Quốc hội';
  if (/\/NĐ-CP\b|\/ND-CP\b/.test(norm)) return 'Nghị định Chính phủ';
  if (/\/TT(?:LT)?-[A-Z0-9]+/.test(norm)) return 'Thông tư bộ ngành';
  if (/\/QĐ-TTG\b|\/QD-TTG\b/.test(norm)) return 'Quyết định TTg';
  return 'Văn bản gốc tham chiếu';
}

/**
 * Formats a concise, subject-first node subtitle for legal graph nodes:
 * strips `"Trong số Công báo này..."` wrappers, removes redundant leading citation headers
 * (`"Nghị định số 424/2026/NĐ-CP ngày ... của Chính phủ "`), and falls back to descriptive
 * statutory category labels instead of `"Văn bản pháp quy số hiệu <CODE>"`.
 */
export function formatLegalNodeSubtitle(code: string, rawTitle?: string): string {
  if (!rawTitle) return describeSyntheticCodeLabel(code);

  let cleaned = rawTitle
    .normalize('NFC')
    .replace(/\u00d0/g, 'Đ')
    .replace(/\u00f0/g, 'đ')
    .replace(/\u00a0/g, ' ')
    .replace(/\u00ad/g, '')
    .replace(/[\u2010-\u2015\u2212]/g, '-')
    .replace(/\s+/g, ' ')
    .trim();

  if (!cleaned) return describeSyntheticCodeLabel(code);

  cleaned = cleaned
    .replace(
      /^Trong\s+số\s+Công\s+báo\s+này(?:\s*,?\s*(?:có\s+)?đăng(?:\s+các\s+văn\s+bản(?:\s+sau)?)?)?(?:\s*,?\s*(?:bao\s+)?gồm)?\s*[:.;–—-]?\s*/iu,
      '',
    )
    .replace(/^Công\s+báo\s+(?:số\s+[^:.;–—-]+\s*)?(?:có\s+)?đăng(?:\s*,?\s*(?:bao\s+)?gồm)?\s*[:.;–—-]?\s*/iu, '')
    .replace(/^(?:bao\s+)?gồm\s*[:.;–—-]\s*/iu, '')
    .trim();

  if (
    !cleaned ||
    /^Văn\s+bản\s+(?:quy\s+phạm\s+pháp\s+luật|pháp\s+quy|pháp\s+luật)\s+số\s+hiệu\s+\S+\s*$/iu.test(
      cleaned,
    )
  ) {
    return describeSyntheticCodeLabel(code);
  }

  cleaned = cleaned
    .replace(
      /^Văn\s+bản\s+(?:quy\s+phạm\s+pháp\s+luật|pháp\s+quy|pháp\s+luật)\s+số\s+hiệu\s*(?:\S+)?\s*[:.;–—-]\s*/iu,
      '',
    )
    .trim();

  const stripped = cleaned.replace(LEADING_CITATION_HEADER_RE, '').trim();
  if (stripped) {
    cleaned = stripped;
  }

  if (!cleaned || (code.trim() && normalizeLegalCodeKey(cleaned) === normalizeLegalCodeKey(code))) {
    return describeSyntheticCodeLabel(code);
  }

  return cleaned[0].toUpperCase() + cleaned.slice(1);
}

/**
 * Builds a directed Legal Knowledge Graph from `PolicyLegalItem[]`, linking
 * explicit `legalRelations` (`amends`, `replaces`, `repeals`, `guides`, `consolidates`)
 * as well as strategic resolution pillars (`57`, `59`, `66`, `68`).
 */
export function buildVietnamLegalGraph(
  items: readonly PolicyLegalItem[],
  options?: {
    relationFilter?: LegalRelationKind | 'all';
    focusNodeId?: string | null;
    maxEdges?: number;
  },
): LegalKnowledgeGraph {
  const relationFilter = options?.relationFilter ?? 'all';
  const maxEdges = Math.max(6, options?.maxEdges ?? 28);

  const itemByCodeKey = new Map<string, PolicyLegalItem>();
  for (const it of items) {
    if (it.docCode) {
      const key = normalizeLegalCodeKey(it.docCode);
      if (key && !itemByCodeKey.has(key)) {
        itemByCodeKey.set(key, it);
      }
    }
  }

  const rawNodes = new Map<string, Omit<LegalGraphNode, 'degree' | 'inDegree' | 'outDegree' | 'role'>>();
  const rawEdges: LegalGraphEdge[] = [];
  const seenEdgeKeys = new Set<string>();

  const ensureDocNode = (item: PolicyLegalItem): string => {
    const codeKey = item.docCode ? normalizeLegalCodeKey(item.docCode) : '';
    const nodeId = codeKey ? `code:${codeKey}` : `doc:${item.id}`;
    const displayCode = item.docCode?.trim() || item.typeBadge || 'Văn bản';
    const formattedTitle = formatLegalNodeSubtitle(displayCode, item.title);
    const existing = rawNodes.get(nodeId);
    if (!existing) {
      rawNodes.set(nodeId, {
        id: nodeId,
        code: displayCode,
        title: formattedTitle,
        effectiveStatus: item.effectiveStatus,
        effectiveDate: item.effectiveDate,
        typeBadge: item.typeBadge,
        item,
      });
    } else if (!existing.item) {
      rawNodes.set(nodeId, {
        ...existing,
        title: formattedTitle,
        effectiveStatus: item.effectiveStatus,
        effectiveDate: item.effectiveDate,
        typeBadge: item.typeBadge,
        item,
      });
    }
    return nodeId;
  };

  const ensureTargetCodeNode = (targetCode: string, fallbackTitle?: string): string => {
    const key = normalizeLegalCodeKey(targetCode);
    const matchedItem = itemByCodeKey.get(key);
    if (matchedItem) return ensureDocNode(matchedItem);

    const nodeId = `code:${key}`;
    if (!rawNodes.has(nodeId)) {
      rawNodes.set(nodeId, {
        id: nodeId,
        code: targetCode.trim(),
        title: formatLegalNodeSubtitle(targetCode, fallbackTitle),
      });
    }
    return nodeId;
  };

  for (const item of items) {
    const relations = item.legalRelations ?? [];
    const hasExplicitRelations = relations.length > 0;
    const pillar = item.pillarResolution;

    if (!hasExplicitRelations && !pillar) continue;

    const sourceId = ensureDocNode(item);
    let linkedToPillarCode = false;

    for (const rel of relations) {
      if (!rel.targetCode?.trim()) continue;
      const normTarget = normalizeLegalCodeKey(rel.targetCode);
      if (pillar && (normTarget.startsWith(`${pillar}-NQ`) || normTarget.includes(`${pillar}-NQ/`))) {
        linkedToPillarCode = true;
      }
      if (relationFilter !== 'all' && rel.kind !== relationFilter) continue;

      const targetId = ensureTargetCodeNode(rel.targetCode);
      if (targetId === sourceId) continue;

      const edgeKey = `${sourceId}->${targetId}:${rel.kind}`;
      if (seenEdgeKeys.has(edgeKey)) continue;
      seenEdgeKeys.add(edgeKey);

      rawEdges.push({
        id: edgeKey,
        sourceId,
        targetId,
        kind: rel.kind,
        label: rel.label,
        clauseRef: rel.clauseRef,
      });
    }

    if (pillar && !linkedToPillarCode && (relationFilter === 'all' || relationFilter === 'guides')) {
      const meta = PILLAR_METADATA[pillar];
      const targetId = ensureTargetCodeNode(meta.code, meta.title);
      if (targetId !== sourceId) {
        const edgeKey = `${sourceId}->${targetId}:guides`;
        if (!seenEdgeKeys.has(edgeKey)) {
          seenEdgeKeys.add(edgeKey);
          rawEdges.push({
            id: edgeKey,
            sourceId,
            targetId,
            kind: 'guides',
            label: `Triển khai NQ ${pillar}`,
          });
        }
      }
    }
  }

  // Compute full degrees first so hubs can be ranked accurately
  const fullInDeg = new Map<string, number>();
  const fullOutDeg = new Map<string, number>();
  for (const e of rawEdges) {
    fullOutDeg.set(e.sourceId, (fullOutDeg.get(e.sourceId) ?? 0) + 1);
    fullInDeg.set(e.targetId, (fullInDeg.get(e.targetId) ?? 0) + 1);
  }

  const allScoredNodes: LegalGraphNode[] = [];
  for (const base of rawNodes.values()) {
    const inD = fullInDeg.get(base.id) ?? 0;
    const outD = fullOutDeg.get(base.id) ?? 0;
    const deg = inD + outD;
    if (deg === 0) continue;
    const role: LegalGraphNode['role'] =
      inD >= 2 || (inD > 0 && outD > 0) ? 'hub' : inD > 0 ? 'target' : 'source';
    allScoredNodes.push({
      ...base,
      role,
      degree: deg,
      inDegree: inD,
      outDegree: outD,
    });
  }

  const hubs = allScoredNodes
    .filter((n) => n.role === 'hub')
    .toSorted((a, b) => b.degree - a.degree || b.inDegree - a.inDegree)
    .slice(0, 8);

  // Filter edges around focusNodeId (1-hop + 2-hop neighborhood) or pick highest-centrality edges
  const focusId = allScoredNodes.some((n) => n.id === options?.focusNodeId) ? options!.focusNodeId! : null;
  let selectedEdges: LegalGraphEdge[];

  if (focusId) {
    const directNeighbors = new Set<string>([focusId]);
    for (const e of rawEdges) {
      if (e.sourceId === focusId) directNeighbors.add(e.targetId);
      if (e.targetId === focusId) directNeighbors.add(e.sourceId);
    }
    selectedEdges = rawEdges
      .filter((e) => directNeighbors.has(e.sourceId) || directNeighbors.has(e.targetId))
      // direct edges first, so the maxEdges cut drops 2-hop edges
      .toSorted((a, b) => Number(b.sourceId === focusId || b.targetId === focusId) - Number(a.sourceId === focusId || a.targetId === focusId))
      .slice(0, maxEdges);
  } else {
    const degById = new Map(allScoredNodes.map((n) => [n.id, n.degree]));
    selectedEdges = rawEdges
      .toSorted((a, b) => {
        const scoreA = (degById.get(a.targetId) ?? 0) * 2 + (degById.get(a.sourceId) ?? 0);
        const scoreB = (degById.get(b.targetId) ?? 0) * 2 + (degById.get(b.sourceId) ?? 0);
        return scoreB - scoreA;
      })
      .slice(0, maxEdges);
  }

  const activeNodeIds = new Set<string>();
  const inDeg = new Map<string, number>();
  const outDeg = new Map<string, number>();
  for (const e of selectedEdges) {
    activeNodeIds.add(e.sourceId);
    activeNodeIds.add(e.targetId);
    outDeg.set(e.sourceId, (outDeg.get(e.sourceId) ?? 0) + 1);
    inDeg.set(e.targetId, (inDeg.get(e.targetId) ?? 0) + 1);
  }

  const nodes: LegalGraphNode[] = [];
  for (const id of activeNodeIds) {
    const base = rawNodes.get(id);
    if (!base) continue;
    const inD = inDeg.get(id) ?? 0;
    const outD = outDeg.get(id) ?? 0;
    const role: LegalGraphNode['role'] =
      inD >= 2 || (inD > 0 && outD > 0) ? 'hub' : inD > 0 ? 'target' : 'source';
    nodes.push({
      ...base,
      role,
      degree: inD + outD,
      inDegree: inD,
      outDegree: outD,
    });
  }

  return {
    nodes,
    edges: selectedEdges,
    hubs,
  };
}
