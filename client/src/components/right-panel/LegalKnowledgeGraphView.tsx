import { memo, useMemo, useState } from 'react';
import {
  ArrowSquareOut,
  ArrowsClockwise,
  Graph,
  Sparkle,
} from '@phosphor-icons/react';
import {
  buildVietnamLegalGraph,
  formatLegalNodeSubtitle,
  type LegalGraphNode,
} from '@shared/vn-legal-network';
import type { LegalRelationKind, PolicyLegalItem } from '@shared/types';
import { safeHref } from '../../lib/safe-href';
import { renderInlineMarkdown } from './shared';

const RELATION_STYLE: Record<
  LegalRelationKind,
  { stroke: string; badgeClass: string; shortVi: string; dashed?: boolean }
> = {
  repeals: {
    stroke: 'var(--color-rose-400)',
    badgeClass: 'border-rose-500/45 bg-rose-500/15 text-rose-200',
    shortVi: 'Bãi bỏ',
    dashed: true,
  },
  replaces: {
    stroke: 'var(--color-amber-400)',
    badgeClass: 'border-amber-500/45 bg-amber-500/15 text-amber-200',
    shortVi: 'Thay thế',
  },
  amends: {
    stroke: 'var(--color-sky-400)',
    badgeClass: 'border-sky-500/45 bg-sky-500/15 text-sky-200',
    shortVi: 'Sửa đổi',
  },
  guides: {
    stroke: 'var(--color-emerald-400)',
    badgeClass: 'border-emerald-500/45 bg-emerald-500/15 text-emerald-200',
    shortVi: 'Hướng dẫn',
  },
  consolidates: {
    stroke: 'var(--color-purple-400)',
    badgeClass: 'border-purple-500/45 bg-purple-500/15 text-purple-200',
    shortVi: 'Hợp nhất',
  },
};

function buildTimLuatUrl(code: string, title: string): string {
  const clean = code.trim();
  if (clean && clean !== 'Văn bản') {
    return `https://timluat.vn/tim-kiem?q=${encodeURIComponent(clean)}`;
  }
  return `https://timluat.vn/tim-kiem?q=${encodeURIComponent(title.slice(0, 75))}`;
}

export const LegalKnowledgeGraphView = memo(function LegalKnowledgeGraphView({
  items,
  aiSummaryEnabled,
  onDemandPolicyAi,
  policyAiLoadingIds,
  policyAiErrors,
  onRequestAiSummary,
}: {
  items: readonly PolicyLegalItem[];
  aiSummaryEnabled?: boolean;
  onDemandPolicyAi: Record<string, string[]>;
  policyAiLoadingIds: ReadonlySet<string>;
  policyAiErrors: Record<string, string>;
  onRequestAiSummary: (doc: PolicyLegalItem) => void;
}) {
  const [relationFilter, setRelationFilter] = useState<LegalRelationKind | 'all'>('all');
  const [focusHubId, setFocusHubId] = useState<string | null>(null);
  const [selectedNodeId, setSelectedNodeId] = useState<string | null>(null);

  const graph = useMemo(
    () =>
      buildVietnamLegalGraph(items, {
        relationFilter,
        focusNodeId: focusHubId,
        maxEdges: 18,
      }),
    [items, relationFilter, focusHubId],
  );

  // Partition into Left Column (issuing/amending sources) and Right Column (referenced laws/hubs)
  const layout = useMemo(() => {
    const leftNodes: LegalGraphNode[] = [];
    const rightNodes: LegalGraphNode[] = [];

    const sorted = graph.nodes.toSorted(
      (a, b) => b.inDegree - a.inDegree || b.degree - a.degree || a.code.localeCompare(b.code),
    );

    for (const n of sorted) {
      if (n.inDegree > 0 && n.inDegree >= n.outDegree) {
        rightNodes.push(n);
      } else {
        leftNodes.push(n);
      }
    }

    // Balance if all nodes landed on one side
    if (rightNodes.length === 0 && leftNodes.length > 1) {
      rightNodes.push(leftNodes.shift()!);
    } else if (leftNodes.length === 0 && rightNodes.length > 1) {
      leftNodes.push(rightNodes.pop()!);
    }

    const rowGap = 44;
    const padTop = 34;
    const maxRows = Math.max(leftNodes.length, rightNodes.length, 1);
    const svgHeight = Math.max(220, padTop + maxRows * rowGap + 20);
    const posById = new Map<string, { x: number; y: number; side: 'left' | 'right' }>();

    leftNodes.forEach((n, idx) => {
      posById.set(n.id, {
        x: 16,
        y: padTop + idx * rowGap,
        side: 'left',
      });
    });

    rightNodes.forEach((n, idx) => {
      posById.set(n.id, {
        x: 244,
        y: padTop + idx * rowGap,
        side: 'right',
      });
    });

    return { leftNodes, rightNodes, posById, svgHeight, nodeW: 140, nodeH: 34 };
  }, [graph.nodes]);

  const activeSelectedNode = useMemo(() => {
    if (selectedNodeId) {
      const found = graph.nodes.find((n) => n.id === selectedNodeId);
      if (found) return found;
    }
    if (focusHubId) {
      const found = graph.nodes.find((n) => n.id === focusHubId);
      if (found) return found;
    }
    // hubs are ranked on the full graph, so the top one may be cut from the drawn subgraph
    return graph.nodes.find((n) => graph.hubs.some((h) => h.id === n.id)) ?? graph.nodes[0] ?? null;
  }, [selectedNodeId, focusHubId, graph.nodes, graph.hubs]);

  const connectedEdges = useMemo(() => {
    if (!activeSelectedNode) return [];
    return graph.edges.filter(
      (e) => e.sourceId === activeSelectedNode.id || e.targetId === activeSelectedNode.id,
    );
  }, [graph.edges, activeSelectedNode]);

  const nodeById = useMemo(
    () => new Map(graph.nodes.map((n) => [n.id, n])),
    [graph.nodes],
  );

  const selectedDoc = activeSelectedNode?.item;
  const aiBullets = selectedDoc
    ? onDemandPolicyAi[selectedDoc.id] ?? (selectedDoc.aiSummarized ? selectedDoc.highlights : null)
    : null;
  const isSummarizing = selectedDoc ? policyAiLoadingIds.has(selectedDoc.id) : false;

  return (
    <div className="space-y-2.5 p-3">
      {/* Relation Kind Filter & Hub Focus Strip */}
      <div className="space-y-1.5 rounded-md border border-slate-800 bg-slate-900/70 p-2">
        <div className="flex flex-wrap items-center justify-between gap-1.5 font-mono text-[11px]">
          <span className="inline-flex items-center gap-1 font-semibold text-cyan-200">
            <Graph size={13} weight="duotone" className="text-cyan-400" />
            MẠNG LƯỚI DẪN CHIẾU ({graph.nodes.length} nút · {graph.edges.length} quan hệ)
          </span>

          <div className="flex flex-wrap items-center gap-1">
            {(
              [
                { id: 'all', label: 'Tất cả' },
                { id: 'amends', label: 'Sửa đổi' },
                { id: 'guides', label: 'Hướng dẫn' },
                { id: 'replaces', label: 'Thay thế' },
                { id: 'repeals', label: 'Bãi bỏ' },
                { id: 'consolidates', label: 'Hợp nhất' },
              ] as const
            ).map((f) => (
              <button
                key={f.id}
                type="button"
                aria-pressed={relationFilter === f.id}
                onClick={() => setRelationFilter(f.id)}
                className={`rounded border px-1.5 py-0.5 transition ${
                  relationFilter === f.id
                    ? 'border-cyan-500/50 bg-cyan-500/15 font-semibold text-cyan-200'
                    : 'border-slate-800 bg-[#0a1220] text-slate-400 hover:text-slate-200'
                }`}
              >
                {f.label}
              </button>
            ))}
          </div>
        </div>

        {graph.hubs.length > 0 && (
          <div className="flex items-center gap-1 overflow-x-auto whitespace-nowrap pt-0.5 font-mono text-[11px] [scrollbar-width:none] [&::-webkit-scrollbar]:hidden">
            <span className="text-slate-400">Trụ cột:</span>
            <button
              type="button"
              aria-pressed={focusHubId === null}
              onClick={() => setFocusHubId(null)}
              className={`rounded border px-1.5 py-0.5 transition ${
                focusHubId === null
                  ? 'border-cyan-500/50 bg-cyan-500/15 font-semibold text-cyan-200'
                  : 'border-slate-800 bg-[#0a1220] text-slate-400 hover:text-slate-200'
              }`}
            >
              Toàn cảnh
            </button>
            {graph.hubs.slice(0, 6).map((hub) => {
              const active = focusHubId === hub.id;
              return (
                <button
                  key={hub.id}
                  type="button"
                  aria-pressed={active}
                  onClick={() => {
                    setFocusHubId((prev) => (prev === hub.id ? null : hub.id));
                    setSelectedNodeId(hub.id);
                  }}
                  className={`rounded border px-1.5 py-0.5 transition ${
                    active
                      ? 'border-amber-400/60 bg-amber-500/18 font-semibold text-amber-200'
                      : 'border-slate-800 bg-[#0a1220] text-slate-300 hover:border-amber-400/45 hover:text-amber-200'
                  }`}
                >
                  {hub.code} ({hub.degree})
                </button>
              );
            })}
          </div>
        )}
      </div>

      {graph.edges.length === 0 ? (
        <div className="p-6 text-center text-xs text-slate-400">
          Chưa có cặp quan hệ dẫn chiếu pháp lý nào khớp bộ lọc hiện tại. Hãy xóa từ khóa tìm kiếm hoặc chọn &ldquo;Tất cả&rdquo;.
        </div>
      ) : (
      /* Interactive Directed Legal Graph SVG Canvas */
      <>
      <div className="legal-graph-scroll max-h-[340px] overflow-x-auto overflow-y-auto rounded-md border border-slate-800 bg-slate-950/80 p-1.5">
        <svg
          viewBox={`0 0 400 ${layout.svgHeight}`}
          role="group"
          aria-label="Đồ thị quan hệ sửa đổi, thay thế, bãi bỏ, hướng dẫn và hợp nhất văn bản pháp luật Việt Nam"
          className="mx-auto block w-full min-w-[440px] max-w-[720px] select-none"
        >
          <defs>
            {(['amends', 'guides', 'replaces', 'repeals', 'consolidates'] as const).map((k) => (
              <marker
                key={k}
                id={`legal-arrow-${k}`}
                viewBox="0 0 10 10"
                refX="8"
                refY="5"
                markerWidth="5.5"
                markerHeight="5.5"
                orient="auto-start-reverse"
              >
                <path d="M 0 1.5 L 9 5 L 0 8.5 z" fill={RELATION_STYLE[k].stroke} />
              </marker>
            ))}
          </defs>

          {/* Column Headers */}
          <text x="16" y="18" style={{ fill: 'var(--color-slate-400)' }} fontSize="10" fontFamily="var(--font-sans)" fontWeight="600">
            VĂN BẢN MỚI / DẪN CHIẾU
          </text>
          <text x="244" y="18" style={{ fill: 'var(--color-slate-400)' }} fontSize="10" fontFamily="var(--font-sans)" fontWeight="600">
            LUẬT · NQ · VĂN BẢN GỐC
          </text>

          {/* Directed Bezier Edges */}
          {graph.edges.map((edge) => {
            const srcPos = layout.posById.get(edge.sourceId);
            const dstPos = layout.posById.get(edge.targetId);
            if (!srcPos || !dstPos) return null;

            const style = RELATION_STYLE[edge.kind];
            const isHighlighted =
              !activeSelectedNode ||
              edge.sourceId === activeSelectedNode.id ||
              edge.targetId === activeSelectedNode.id;

            const x1 = srcPos.side === 'left' ? srcPos.x + layout.nodeW : srcPos.x;
            const y1 = srcPos.y + layout.nodeH / 2;
            const x2 = dstPos.side === 'right' ? dstPos.x : dstPos.x + layout.nodeW;
            const y2 = dstPos.y + layout.nodeH / 2;
            const dx = Math.max(36, Math.abs(x2 - x1) * 0.48);
            const cx1 = srcPos.side === 'left' ? x1 + dx : x1 - dx;
            const cx2 = dstPos.side === 'right' ? x2 - dx : x2 + dx;

            return (
              <g key={edge.id} opacity={isHighlighted ? 0.95 : 0.2}>
                <path
                  d={`M ${x1} ${y1} C ${cx1} ${y1}, ${cx2} ${y2}, ${x2} ${y2}`}
                  fill="none"
                  stroke={style.stroke}
                  strokeWidth={isHighlighted ? 1.65 : 1.1}
                  strokeDasharray={style.dashed ? '4 3' : undefined}
                  markerEnd={`url(#legal-arrow-${edge.kind})`}
                />
              </g>
            );
          })}

          {/* Interactive Document Nodes */}
          {graph.nodes.map((node) => {
            const pos = layout.posById.get(node.id);
            if (!pos) return null;
            const isSelected = activeSelectedNode?.id === node.id;
            const isNeighbor =
              !activeSelectedNode ||
              isSelected ||
              connectedEdges.some((e) => e.sourceId === node.id || e.targetId === node.id);

            const borderStroke = isSelected
              ? 'var(--color-cyan-400)'
              : node.role === 'hub'
                ? 'var(--color-amber-400)'
                : 'var(--color-slate-700)';
            const fillBg = isSelected
              ? 'color-mix(in srgb, var(--color-cyan-400) 14%, var(--bg-elevated))'
              : node.role === 'hub'
                ? 'color-mix(in srgb, var(--color-amber-400) 12%, var(--bg-elevated))'
                : 'var(--bg-elevated)';

            const shortCode = node.code.length > 18 ? `${node.code.slice(0, 17)}…` : node.code;
            const cleanSubtitle = formatLegalNodeSubtitle(node.code, node.title);
            const shortTitle =
              cleanSubtitle.length > 21 ? `${cleanSubtitle.slice(0, 20)}…` : cleanSubtitle;

            return (
              <g
                key={node.id}
                transform={`translate(${pos.x}, ${pos.y})`}
                opacity={isNeighbor ? 1 : 0.7}
                role="button"
                tabIndex={0}
                aria-label={`${node.code}: ${node.title}`}
                onClick={() => setSelectedNodeId(node.id)}
                onKeyDown={(e) => {
                  if (e.key === 'Enter' || e.key === ' ') {
                    e.preventDefault();
                    setSelectedNodeId(node.id);
                  }
                }}
                className="cursor-pointer focus-visible:outline-2 focus-visible:outline-cyan-400"
              >
                <rect
                  width={layout.nodeW}
                  height={layout.nodeH}
                  rx={5}
                  style={{ fill: fillBg, stroke: borderStroke }}
                  strokeWidth={isSelected ? 1.8 : 1.1}
                />
                <text
                  x={7}
                  y={13.5}
                  style={{ fill: `var(--color-${isSelected ? 'cyan' : node.role === 'hub' ? 'amber' : 'slate'}-200)` }}
                  fontSize="10"
                  fontFamily="var(--font-mono)"
                  fontWeight="700"
                >
                  {shortCode}
                </text>
                {node.degree > 1 && (
                  <text
                    x={layout.nodeW - 7}
                    y={13.5}
                    textAnchor="end"
                    style={{ fill: 'var(--color-sky-300)' }}
                    fontSize="9.6"
                    fontFamily="var(--font-mono)"
                  >
                    ×{node.degree}
                  </text>
                )}
                <text
                  x={7}
                  y={26.5}
                  style={{ fill: 'var(--color-slate-400)' }}
                  fontSize="9.6"
                  fontFamily="var(--font-sans)"
                >
                  {shortTitle}
                </text>
              </g>
            );
          })}
        </svg>
      </div>
      {layout.svgHeight > 340 && (
        <p className="text-center font-mono text-[11px] text-slate-400">
          Cuộn để xem toàn bộ nút
        </p>
      )}
      </>
      )}

      {/* Selected Node Inspector & AI Summary Action Card */}
      {activeSelectedNode && (
        <div className="rounded-md border border-slate-800 bg-slate-900/75 p-2.5 text-xs">
          <div className="flex flex-wrap items-center justify-between gap-1.5 font-mono text-[11px]">
            <div className="flex items-center gap-1.5">
              <span className="rounded border border-cyan-500/45 bg-cyan-500/15 px-1.5 py-0.5 font-bold text-cyan-200">
                {activeSelectedNode.code}
              </span>
              {activeSelectedNode.effectiveDate && (
                <span className="text-teal-300">Hiệu lực: {activeSelectedNode.effectiveDate}</span>
              )}
            </div>

            <div className="flex items-center gap-1.5">
              {selectedDoc && !aiBullets && policyAiErrors[selectedDoc.id] && (
                <span role="alert" className="text-xs text-rose-300">{policyAiErrors[selectedDoc.id]}</span>
              )}
              {selectedDoc && aiSummaryEnabled && !aiBullets && (
                <button
                  type="button"
                  disabled={isSummarizing}
                  onClick={() => onRequestAiSummary(selectedDoc)}
                  className="inline-flex items-center gap-1 rounded border border-cyan-500/40 bg-cyan-500/12 px-2 py-0.5 font-semibold text-cyan-200 transition hover:bg-cyan-500/22 disabled:opacity-60"
                >
                  {isSummarizing ? (
                    <ArrowsClockwise size={11} className="animate-spin" />
                  ) : (
                    <Sparkle size={11} weight="fill" />
                  )}
                  <span>{isSummarizing ? 'Đang tóm tắt...' : 'Tóm tắt AI'}</span>
                </button>
              )}
              {selectedDoc?.url ? (
                <a
                  href={safeHref(selectedDoc.url)}
                  target="_blank"
                  rel="noreferrer"
                  className="inline-flex items-center gap-0.5 rounded border border-slate-700 bg-slate-800/80 px-2 py-0.5 text-slate-200 hover:border-cyan-500/45 hover:text-cyan-200"
                >
                  Văn bản gốc <ArrowSquareOut size={10} />
                </a>
              ) : (
                <a
                  href={buildTimLuatUrl(activeSelectedNode.code, activeSelectedNode.title)}
                  target="_blank"
                  rel="noreferrer"
                  className="inline-flex items-center gap-0.5 rounded border border-slate-700 bg-slate-800/80 px-2 py-0.5 text-cyan-200 hover:border-cyan-500/45"
                >
                  Tra TimLuat.vn <ArrowSquareOut size={10} />
                </a>
              )}
            </div>
          </div>

          <p className="mt-1.5 max-w-[100ch] text-[12.5px] font-semibold leading-snug text-slate-100">
            {activeSelectedNode.title}
          </p>

          {connectedEdges.length > 0 && (
            <div className="mt-2 flex flex-wrap items-center gap-1 font-mono text-[10.5px]">
              {connectedEdges.map((edge) => {
                const isOutgoing = edge.sourceId === activeSelectedNode.id;
                const peer = nodeById.get(isOutgoing ? edge.targetId : edge.sourceId);
                if (!peer) return null;
                const st = RELATION_STYLE[edge.kind];
                return (
                  <button
                    key={edge.id}
                    type="button"
                    onClick={() => setSelectedNodeId(peer.id)}
                    className={`inline-flex items-center gap-1 rounded border px-1.5 py-0.5 transition hover:brightness-125 ${st.badgeClass}`}
                  >
                    <span>
                      {isOutgoing ? `${st.shortVi} →` : `← Được ${st.shortVi.toLowerCase()} bởi`}
                    </span>
                    <strong>{peer.code}</strong>
                    {edge.clauseRef && <span className="opacity-85">({edge.clauseRef})</span>}
                  </button>
                );
              })}
            </div>
          )}

          {aiBullets && aiBullets.length > 0 && (
            <ul className="mt-2 max-w-[100ch] space-y-1 border-t border-slate-800/80 pt-2 text-xs text-slate-300">
              {aiBullets.slice(0, 3).map((b, i) => (
                <li key={i} className="leading-relaxed">
                  • {renderInlineMarkdown(b)}
                </li>
              ))}
            </ul>
          )}
        </div>
      )}
    </div>
  );
});
