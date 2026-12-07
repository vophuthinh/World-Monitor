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

function normalizeLegalCodeKey(raw: string): string {
  return raw
    .normalize('NFC')
    .trim()
    .toUpperCase()
    .replace(/\s+/g, '');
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
    const existing = rawNodes.get(nodeId);
    if (!existing) {
      rawNodes.set(nodeId, {
        id: nodeId,
        code: item.docCode?.trim() || item.typeBadge || 'Văn bản',
        title: item.title,
        effectiveStatus: item.effectiveStatus,
        effectiveDate: item.effectiveDate,
        typeBadge: item.typeBadge,
        item,
      });
    } else if (!existing.item) {
      rawNodes.set(nodeId, {
        ...existing,
        title: item.title,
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
        title: fallbackTitle ?? `Văn bản pháp quy số hiệu ${targetCode.trim()}`,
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
      if (relationFilter !== 'all' && rel.kind !== relationFilter) continue;

      const targetId = ensureTargetCodeNode(rel.targetCode);
      if (targetId === sourceId) continue;

      if (pillar && normalizeLegalCodeKey(rel.targetCode).startsWith(`${pillar}-NQ`)) {
        linkedToPillarCode = true;
      }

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
