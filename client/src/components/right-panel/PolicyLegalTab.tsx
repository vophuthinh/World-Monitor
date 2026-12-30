import { Fragment, memo, useCallback, useDeferredValue, useEffect, useMemo, useRef, useState } from 'react';
import { createSearchMatcher } from '@shared/search';
import {
  ArrowsClockwise,
  ArrowSquareOut,
  Atom,
  Buildings,
  CheckSquare,
  ClipboardText,
  ClockCountdown,
  FilePdf,
  GitDiff,
  Graph,
  HourglassHigh,
  ListBullets,
  MagnifyingGlass,
  Scales,
  Scroll,
  Sparkle,
  SquaresFour,
  Star,
} from '@phosphor-icons/react';
import type {
  CollectorId,
  LegalClauseImpactAnalysis,
  LegalDocType,
  LegalRelationKind,
  PolicyLegalItem,
  PolicyLegalSnapshot,
} from '@shared/types';
import { legalBadgeStyle, renderInlineMarkdown } from './shared';
import { DayHeading, FeedHeading, ItemTime, dayKeyOf, sortNewestFirst, startsNewDay } from './day-groups';
import { safeHref } from '../../lib/safe-href';
import { LegalKnowledgeGraphView } from './LegalKnowledgeGraphView';
import { LegalValidity } from './LegalValidity';
import { PolicyImpactForecardSection } from './PolicyImpactForecardSection';

function isEffectiveWatchDoc(doc: PolicyLegalItem): boolean {
  if (doc.isEffectiveWatch) return true;
  if (doc.effectiveStatus === 'upcoming' || doc.effectiveStatus === 'recent_active') return true;
  return !doc.effectiveStatus && Boolean(doc.effectiveDate);
}

// Party resolutions (…/TW) are not legal normative documents, so vbpl.vn has no status for them.
const hasValidityRecord = (docCode?: string) => Boolean(docCode) && !docCode!.endsWith('/TW');

function relationChipStyle(kind: LegalRelationKind): string {
  switch (kind) {
    case 'repeals':
      return 'border-rose-500/50 bg-rose-500/20 text-rose-200 hover:bg-rose-500/25';
    case 'replaces':
      return 'border-amber-500/50 bg-amber-500/20 text-amber-200 hover:bg-amber-500/25';
    case 'guides':
      return 'border-indigo-500/50 bg-indigo-500/20 text-indigo-200 hover:bg-indigo-500/25';
    case 'consolidates':
      return 'border-teal-500/50 bg-teal-500/20 text-teal-200 hover:bg-teal-500/25';
    case 'amends':
    default:
      return 'border-sky-500/50 bg-sky-500/20 text-sky-200 hover:bg-sky-500/25';
  }
}

export function buildTimLuatLookupUrl(docCode?: string, title = ''): string {
  const cleanCode = docCode?.trim();
  if (cleanCode) {
    return `https://timluat.vn/tim-kiem?q=${encodeURIComponent(cleanCode)}`;
  }
  const shortTitle = title.replace(/\s+/g, ' ').trim().slice(0, 80);
  return shortTitle
    ? `https://timluat.vn/tim-kiem?q=${encodeURIComponent(shortTitle)}`
    : 'https://timluat.vn/theo-ngay/sap-co-hieu-luc?khoang=90';
}

export interface PolicyJumpPayload {
  seq: number;
  query: string;
}

export interface PolicyLegalTabProps {
  policyLegal?: PolicyLegalSnapshot;
  refreshingIds?: ReadonlySet<string>;
  onForceRefresh?: (collectorId: CollectorId | 'polymarket-news') => void;
  jumpPayload?: PolicyJumpPayload | null;
  onConsumeJump?: (seq: number) => void;
  onOpenStockChart?: (ticker: string) => void;
  onJumpToHpt?: () => void;
}

const PolicyLegalTab = memo(function PolicyLegalTab({
  policyLegal,
  refreshingIds,
  onForceRefresh,
  jumpPayload,
  onConsumeJump,
  onOpenStockChart,
  onJumpToHpt,
}: PolicyLegalTabProps) {
  const [legalFilter, setLegalFilter] = useState<
    'all' | 'most' | 'effective_watch' | 'ai_only' | LegalDocType
  >('all');
  const [viewMode, setViewMode] = useState<'list' | 'graph'>('list');
  const [legalPillar, setLegalPillar] = useState<'57' | '59' | '66' | '68' | null>(null);
  const [legalQuery, setLegalQuery] = useState('');
  const [onDemandPolicyAi, setOnDemandPolicyAi] = useState<Record<string, string[]>>({});
  const [policyAiLoadingIds, setPolicyAiLoadingIds] = useState<Set<string>>(new Set());
  const [policyAiErrors, setPolicyAiErrors] = useState<Record<string, string>>({});
  const [clauseImpacts, setClauseImpacts] = useState<Record<string, LegalClauseImpactAnalysis>>({});
  const [clauseLoadingIds, setClauseLoadingIds] = useState<Set<string>>(new Set());
  const [clauseOpenIds, setClauseOpenIds] = useState<Set<string>>(new Set());
  const [clauseErrors, setClauseErrors] = useState<Record<string, string>>({});
  const [checkedMilestones, setCheckedMilestones] = useState<Record<string, boolean>>({});
  const [visibleLimit, setVisibleLimit] = useState(25);

  const deferredLegalQuery = useDeferredValue(legalQuery);
  const summaryAbortMapRef = useRef(new Map<string, AbortController>());
  const clauseAbortMapRef = useRef(new Map<string, AbortController>());
  const lastJumpSeqRef = useRef<number>(0);

  useEffect(() => {
    if (!jumpPayload || jumpPayload.seq === lastJumpSeqRef.current) return;
    lastJumpSeqRef.current = jumpPayload.seq;
    setViewMode('list');
    setLegalFilter('all');
    setLegalPillar(null);
    setLegalQuery(jumpPayload.query);
    onConsumeJump?.(jumpPayload.seq);
  }, [jumpPayload, onConsumeJump]);

  useEffect(() => {
    const map = summaryAbortMapRef.current;
    const clauseMap = clauseAbortMapRef.current;
    return () => {
      for (const ctrl of map.values()) ctrl.abort();
      map.clear();
      for (const ctrl of clauseMap.values()) ctrl.abort();
      clauseMap.clear();
    };
  }, []);

  useEffect(() => {
    setVisibleLimit(25);
  }, [legalFilter, legalPillar, deferredLegalQuery]);

  const requestPolicyAiSummary = useCallback(async (doc: PolicyLegalItem) => {
    summaryAbortMapRef.current.get(doc.id)?.abort();
    const ctrl = new AbortController();
    summaryAbortMapRef.current.set(doc.id, ctrl);
    setPolicyAiLoadingIds((prev) => new Set(prev).add(doc.id));
    setPolicyAiErrors((prev) => ({ ...prev, [doc.id]: '' }));
    const fail = (message = 'Không tóm tắt được, vui lòng thử lại.') =>
      setPolicyAiErrors((prev) => ({ ...prev, [doc.id]: message }));
    try {
      const resp = await fetch('/api/policy-summarize', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ id: doc.id }),
        signal: ctrl.signal,
      });
      const j = (await resp.json()) as { highlights?: string[]; error?: string };
      if (ctrl.signal.aborted) return;
      if (resp.ok && j.highlights && j.highlights.length >= 2) {
        setOnDemandPolicyAi((prev) => ({ ...prev, [doc.id]: j.highlights! }));
      } else {
        fail(j.error);
      }
    } catch {
      if (!ctrl.signal.aborted) {
        fail();
      }
    } finally {
      if (summaryAbortMapRef.current.get(doc.id) === ctrl) {
        summaryAbortMapRef.current.delete(doc.id);
        setPolicyAiLoadingIds((prev) => {
          const next = new Set(prev);
          next.delete(doc.id);
          return next;
        });
      }
    }
  }, []);

  const toggleOrRequestClauseImpact = useCallback(
    async (doc: PolicyLegalItem) => {
      if (clauseImpacts[doc.id]) {
        setClauseOpenIds((prev) => {
          const next = new Set(prev);
          if (next.has(doc.id)) next.delete(doc.id);
          else next.add(doc.id);
          return next;
        });
        return;
      }

      clauseAbortMapRef.current.get(doc.id)?.abort();
      const ctrl = new AbortController();
      clauseAbortMapRef.current.set(doc.id, ctrl);
      setClauseLoadingIds((prev) => new Set(prev).add(doc.id));
      setClauseErrors((prev) => ({ ...prev, [doc.id]: '' }));

      try {
        const resp = await fetch('/api/policy-clause-impact', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ id: doc.id }),
          signal: ctrl.signal,
        });
        const j = (await resp.json()) as LegalClauseImpactAnalysis & { error?: string };
        if (ctrl.signal.aborted) return;
        if (resp.ok && Array.isArray(j.coreChanges) && Array.isArray(j.complianceChecklist)) {
          setClauseImpacts((prev) => ({ ...prev, [doc.id]: j }));
          setClauseOpenIds((prev) => new Set(prev).add(doc.id));
        } else {
          setClauseErrors((prev) => ({
            ...prev,
            [doc.id]: j.error || 'Không đối chiếu được điều khoản lúc này.',
          }));
        }
      } catch {
        if (!ctrl.signal.aborted) {
          setClauseErrors((prev) => ({
            ...prev,
            [doc.id]: 'Không đối chiếu được điều khoản lúc này.',
          }));
        }
      } finally {
        if (clauseAbortMapRef.current.get(doc.id) === ctrl) {
          clauseAbortMapRef.current.delete(doc.id);
          setClauseLoadingIds((prev) => {
            const next = new Set(prev);
            next.delete(doc.id);
            return next;
          });
        }
      }
    },
    [clauseImpacts],
  );

  const policyItems = policyLegal?.items ?? [];

  const mostPolicyCount = useMemo(
    () => policyItems.filter((d) => d.isMost).length,
    [policyItems],
  );

  const effectiveWatchCount = useMemo(
    () => policyItems.filter(isEffectiveWatchDoc).length,
    [policyItems],
  );

  const draftPolicyCount = useMemo(
    () => policyItems.filter((d) => d.docType === 'du_thao').length,
    [policyItems],
  );

  const pillarCounts = useMemo(() => {
    const counts = { '57': 0, '59': 0, '66': 0, '68': 0 };
    for (const d of policyItems) {
      if (d.pillarResolution) counts[d.pillarResolution] += 1;
    }
    return counts;
  }, [policyItems]);

  const aiSummarizedPolicyCount = useMemo(
    () => policyItems.filter((d) => d.aiSummarized || Boolean(onDemandPolicyAi[d.id])).length,
    [policyItems, onDemandPolicyAi],
  );

  const filteredPolicy = useMemo(() => {
    const matcher = deferredLegalQuery.trim() ? createSearchMatcher(deferredLegalQuery) : null;
    return policyItems.filter((doc) => {
      if (legalPillar && doc.pillarResolution !== legalPillar) return false;
      if (legalFilter === 'most') {
        if (!doc.isMost) return false;
      } else if (legalFilter === 'effective_watch') {
        if (!isEffectiveWatchDoc(doc)) return false;
      } else if (legalFilter === 'ai_only') {
        if (!doc.aiSummarized && !onDemandPolicyAi[doc.id]) return false;
      } else if (legalFilter !== 'all' && doc.docType !== legalFilter) {
        return false;
      }
      if (matcher) {
        const relationsText = doc.legalRelations
          ? doc.legalRelations.map((r) => `${r.label} ${r.targetCode} ${r.clauseRef ?? ''}`).join(' ')
          : '';
        const haystack = `${doc.title} ${doc.typeBadge} ${doc.docCode ?? ''} ${doc.effectiveDate ?? ''} ${doc.commentDeadlineLabel ?? ''} ${doc.summary ?? ''} ${doc.issuingBody ?? ''} ${doc.signer ?? ''} ${relationsText} ${doc.sector} ${doc.source}`;
        if (!matcher(haystack)) return false;
      }
      return true;
    });
  }, [policyItems, legalFilter, legalPillar, deferredLegalQuery, onDemandPolicyAi]);
  const sortedPolicy = useMemo(() => sortNewestFirst([...filteredPolicy], (x) => x.publishedAt), [filteredPolicy]);

  return (
    <div className="min-h-0 flex-1 overflow-y-auto bg-[#0a1220]">
      <div className="m-3 mb-0 space-y-2 rounded-xl border border-slate-800 bg-[#0a1220] p-3">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div>
            <h2 className="text-[17px] font-semibold text-slate-100">Văn bản &amp; hiệu lực</h2>
            <p className="mt-0.5 text-xs text-slate-400">
              {viewMode === 'list'
                ? 'Tìm văn bản, bấm “Còn hiệu lực không?” để tra tình trạng trên vbpl.vn.'
                : 'Sơ đồ dẫn chiếu sửa đổi, thay thế, bãi bỏ và triển khai Nghị quyết trụ cột.'}
            </p>
          </div>
          <div
            role="group"
            aria-label="Chế độ xem văn bản pháp luật"
            className="flex shrink-0 items-center gap-1 rounded-lg border border-slate-800 bg-slate-900/75 p-0.5 text-[13px] font-medium"
          >
            <button
              type="button"
              aria-pressed={viewMode === 'list'}
              onClick={() => setViewMode('list')}
              className={`inline-flex min-h-8 items-center gap-1.5 rounded-md border px-3 py-1 transition ${
                viewMode === 'list'
                  ? 'border-cyan-500/45 bg-cyan-500/15 font-semibold text-cyan-200'
                  : 'border-transparent text-slate-300 hover:bg-cyan-500/10 hover:text-cyan-200'
              }`}
            >
              <ListBullets size={14} aria-hidden="true" />
              <span>Văn bản</span>
            </button>
            <button
              type="button"
              aria-pressed={viewMode === 'graph'}
              onClick={() => setViewMode('graph')}
              className={`inline-flex min-h-8 items-center gap-1.5 rounded-md border px-3 py-1 transition ${
                viewMode === 'graph'
                  ? 'border-cyan-500/45 bg-cyan-500/15 font-semibold text-cyan-200'
                  : 'border-transparent text-slate-300 hover:bg-cyan-500/10 hover:text-cyan-200'
              }`}
            >
              <Graph size={14} weight="duotone" />
              <span>Đồ thị Pháp lý</span>
            </button>
          </div>
        </div>
        <div className="flex items-center justify-between gap-2 rounded-md border border-slate-800/80 bg-slate-900/70 px-2.5 py-1.5 font-mono text-xs">
          <div className="flex min-w-0 items-center gap-1.5">
            <span className="inline-flex shrink-0 items-center gap-1 font-semibold text-slate-200">
              <span className="h-1.5 w-1.5 rounded-full bg-emerald-400" />
              Cơ sở dữ liệu
            </span>
            <span className="truncate text-slate-400">
              {policyLegal ? `${policyLegal.activeSourceCount} nguồn` : 'Chưa có thông tin nguồn'} · Chính phủ · Bộ KH&amp;CN
            </span>
          </div>
          <div className="flex shrink-0 items-center gap-1.5">
            {(aiSummarizedPolicyCount > 0 || legalFilter === 'ai_only') && (
              <button
                type="button"
                aria-pressed={legalFilter === 'ai_only'}
                onClick={() =>
                  setLegalFilter((prev) => (prev === 'ai_only' ? 'all' : 'ai_only'))
                }
                title="Lọc các văn bản bạn đã bấm tóm tắt AI"
                className={`inline-flex items-center gap-1 rounded border px-1.5 py-0.5 font-semibold transition ${
                  legalFilter === 'ai_only'
                    ? 'border-cyan-500/50 bg-cyan-500/20 text-cyan-200'
                    : 'border-slate-800 bg-[#0a1220] text-cyan-300 hover:border-cyan-500/50'
                }`}
              >
                <Sparkle size={10} weight="fill" />
                <span>Đã tóm tắt ({aiSummarizedPolicyCount})</span>
              </button>
            )}
            {onForceRefresh && (
              <button
                type="button"
                onClick={() => onForceRefresh('policy-legal')}
                title="Làm mới Chính sách & Văn bản Bộ KH&CN"
                className="inline-flex min-w-8 items-center justify-center rounded border border-slate-800 bg-[#0a1220] px-1.5 py-0.5 text-slate-300 sm:min-w-6 hover:border-cyan-500/50 hover:text-cyan-200"
              >
                <ArrowsClockwise
                  size={10}
                  className={refreshingIds?.has('policy-legal') ? 'animate-spin text-cyan-300' : ''}
                />
              </button>
            )}
          </div>
        </div>

        <div className="flex gap-1 overflow-x-auto sm:flex-wrap [&>button]:shrink-0">
          {(
            [
              {
                id: 'all',
                label: `Tất cả (${policyItems.length})`,
                icon: <SquaresFour size={13} weight="duotone" aria-hidden="true" className="shrink-0 text-slate-300" />,
              },
              {
                id: 'effective_watch',
                label: `Hiệu lực thi hành (${effectiveWatchCount})`,
                icon: <HourglassHigh size={13} weight="duotone" aria-hidden="true" className="shrink-0 text-teal-300" />,
              },
              {
                id: 'most',
                label: `Bộ KH&CN (${mostPolicyCount})`,
                icon: <Atom size={13} weight="duotone" aria-hidden="true" className="shrink-0 text-sky-300" />,
              },
              {
                id: 'nq_tw_cp',
                label: 'Nghị quyết (57·59·66·68)',
                icon: <Star size={13} weight="duotone" aria-hidden="true" className="shrink-0 text-amber-300" />,
              },
              {
                id: 'nghi_dinh',
                label: 'Nghị định (NĐ-CP)',
                icon: <Scroll size={13} weight="duotone" aria-hidden="true" className="shrink-0 text-emerald-300" />,
              },
              {
                id: 'luat_qh',
                label: 'Luật / QH',
                icon: <Scales size={13} weight="duotone" aria-hidden="true" className="shrink-0 text-yellow-300" />,
              },
              {
                id: 'quyet_dinh_tt',
                label: 'QĐ / Thông tư',
                icon: <ClipboardText size={13} weight="duotone" aria-hidden="true" className="shrink-0 text-sky-300" />,
              },
              {
                id: 'du_thao',
                label: draftPolicyCount > 0 ? `Dự thảo (${draftPolicyCount})` : 'Dự thảo',
                icon: <ClipboardText size={13} weight="duotone" aria-hidden="true" className="shrink-0 text-amber-300" />,
              },
            ] as const
          ).map((cat) => (
            <button
              key={cat.id}
              type="button"
              aria-pressed={legalFilter === cat.id}
              onClick={() => {
                setLegalFilter(cat.id);
                if (cat.id === 'all') setLegalPillar(null);
              }}
              className={`inline-flex items-center gap-1.5 rounded border px-2 py-1 text-xs font-medium transition ${
                legalFilter === cat.id
                  ? 'border-cyan-500/50 bg-cyan-500/20 font-semibold text-cyan-200'
                  : 'border-slate-800 bg-slate-900/70 text-slate-400 hover:text-slate-200'
              }`}
            >
              {cat.icon}
              <span>{cat.label}</span>
            </button>
          ))}
        </div>

        {legalFilter === 'effective_watch' && (
          <div className="flex flex-wrap items-center justify-between gap-1.5 rounded-md border border-slate-800/80 bg-slate-900/70 px-2.5 py-1.5 font-mono text-xs text-slate-300">
            <span>Đối chiếu lịch hiệu lực trực tiếp trên TimLuat.vn:</span>
            <div className="flex items-center gap-2">
              <a
                href="https://timluat.vn/theo-ngay/sap-co-hieu-luc?khoang=90"
                target="_blank"
                rel="noreferrer"
                className="inline-flex items-center gap-0.5 text-cyan-300 underline decoration-cyan-500/50 hover:text-cyan-200"
              >
                Sắp có hiệu lực (90 ngày) <ArrowSquareOut size={10} />
              </a>
              <a
                href="https://timluat.vn/theo-ngay/co-hieu-luc?khoang=gan-day"
                target="_blank"
                rel="noreferrer"
                className="inline-flex items-center gap-0.5 text-cyan-300 underline decoration-cyan-500/50 hover:text-cyan-200"
              >
                Vừa có hiệu lực <ArrowSquareOut size={10} />
              </a>
            </div>
          </div>
        )}

        <details className="rounded-md border border-slate-800 bg-slate-900/70">
          <summary className="cursor-pointer px-2.5 py-1.5 text-xs font-medium text-slate-200">
            Lọc theo Nghị quyết &amp; từ khóa{legalPillar ? ` (NQ ${legalPillar})` : ''}
          </summary>
        <div className="flex flex-wrap items-center gap-1 border-t border-slate-800 px-2.5 py-2 font-mono text-xs">
          <span className="text-slate-500">Bộ tứ NQ:</span>
          {(
            [
              { id: '57', label: `NQ 57 · KHCN (${pillarCounts['57']})` },
              { id: '59', label: `NQ 59 · Hội nhập (${pillarCounts['59']})` },
              { id: '66', label: `NQ 66 · Pháp luật (${pillarCounts['66']})` },
              { id: '68', label: `NQ 68 · KT tư nhân (${pillarCounts['68']})` },
            ] as const
          ).map((pil) => (
            <button
              key={pil.id}
              type="button"
              aria-pressed={legalPillar === pil.id}
              onClick={() => {
                setLegalFilter('all');
                setLegalPillar((prev) => (prev === pil.id ? null : pil.id));
              }}
              className={`rounded border px-1.5 py-0.5 font-semibold transition ${
                legalPillar === pil.id
                  ? 'border-cyan-500/50 bg-cyan-500/20 text-cyan-200'
                  : 'border-slate-800 bg-slate-900/70 text-slate-300 hover:border-cyan-500/50 hover:text-cyan-200'
              }`}
            >
              {pil.label}
            </button>
          ))}
          {['TT-BKHCN', 'NĐ-CP', 'Chuyển đổi số', 'Thuế', 'Đất đai'].map((kw) => (
            <button
              key={kw}
              type="button"
              aria-pressed={legalQuery === kw}
              onClick={() => {
                setLegalPillar(null);
                setLegalQuery((prev) => (prev === kw ? '' : kw));
              }}
              className={`rounded border px-1.5 py-0.5 transition ${
                legalQuery === kw
                  ? 'border-cyan-500/50 bg-cyan-500/20 text-cyan-200'
                  : 'border-slate-800 bg-slate-900/70 text-slate-400 hover:text-slate-200'
              }`}
            >
              {kw}
            </button>
          ))}
        </div>
        </details>

        <div className="relative">
          <MagnifyingGlass
            size={13}
            aria-hidden="true"
            className="pointer-events-none absolute left-2.5 top-1/2 -translate-y-1/2 text-slate-500"
          />
          <input
            id="policy-legal-search"
            name="legalQuery"
            type="text"
            value={legalQuery}
            onChange={(e) => setLegalQuery(e.target.value)}
            placeholder="Tìm NQ 57, NQ 59, NQ 66, NQ 68, TT-BKHCN, Bộ Khoa học & Công nghệ..."
            aria-label="Tìm văn bản pháp luật"
            className="min-h-9 w-full rounded-md border border-slate-800 bg-slate-900/70 py-1.5 pl-7 pr-7 text-base text-slate-100 placeholder:text-slate-500 focus:border-cyan-400 focus:outline-none sm:min-h-0 sm:text-xs"
          />
          {legalQuery && (
            <button
              type="button"
              aria-label="Xóa từ khóa tìm kiếm"
              onClick={() => setLegalQuery('')}
              className="absolute right-1.5 top-1/2 flex h-6 w-6 -translate-y-1/2 items-center justify-center rounded text-sm leading-none text-slate-400 transition hover:bg-slate-800 hover:text-slate-100"
            >
              ×
            </button>
          )}
        </div>
        <p className="text-xs text-slate-400" aria-live="polite">
          {filteredPolicy.length} văn bản phù hợp trong {policyItems.length} văn bản hiện có
        </p>
      </div>

      {/* Desktop 2:1 — laws and news in the wide column, the forecast beside them. */}
      <div className="lg:grid lg:grid-cols-[2fr_1fr] lg:items-start">
      <aside className="@container min-w-0 lg:order-2 lg:pt-3">
        <PolicyImpactForecardSection
          policyLegal={policyLegal}
          onOpenStockChart={onOpenStockChart}
          onJumpToHpt={onJumpToHpt}
        />
      </aside>
      <div className="min-w-0 lg:order-1">
      {viewMode === 'graph' ? (
        <LegalKnowledgeGraphView
          items={filteredPolicy}
          aiSummaryEnabled={policyLegal?.aiSummaryEnabled}
          onDemandPolicyAi={onDemandPolicyAi}
          policyAiLoadingIds={policyAiLoadingIds}
          policyAiErrors={policyAiErrors}
          onRequestAiSummary={requestPolicyAiSummary}
        />
      ) : (
      <div className="intel-feed-list divide-y divide-slate-800/80 bg-[#0a1220]">
        {filteredPolicy.length === 0 ? (
          <div className="py-10 text-center text-[13px] text-slate-400">
            {policyItems.length === 0
              ? 'Chưa có văn bản chính sách.'
              : 'Không có văn bản nào khớp điều kiện lọc.'}
          </div>
        ) : (
          <>
            <FeedHeading tone="policy" title="Văn bản và tin chính sách" count={sortedPolicy.length} unit="văn bản" />
            {sortedPolicy.slice(0, visibleLimit).map((doc, index, shown) => {
              const dayKey = dayKeyOf(doc.publishedAt);
              const aiBullets =
                onDemandPolicyAi[doc.id] ?? (doc.aiSummarized ? doc.highlights : null);
              const isSummarizing = policyAiLoadingIds.has(doc.id);
              const clauseImpact = clauseImpacts[doc.id];
              const isClauseOpen = Boolean(clauseImpact && clauseOpenIds.has(doc.id));
              const isClauseLoading = clauseLoadingIds.has(doc.id);
              const hasRelations = Boolean(doc.legalRelations && doc.legalRelations.length > 0);

              return (
                <Fragment key={doc.id}>
                {startsNewDay(shown, index, (x) => dayKeyOf(x.publishedAt)) && <DayHeading dayKey={dayKey} />}
                <article
                  className="perf-card px-3 py-2.5 transition hover:bg-slate-900/65"
                >
                  <div className="flex items-center justify-between gap-2 font-mono text-xs">
                    <div className="flex min-w-0 flex-wrap items-center gap-1.5">
                      <span className={`shrink-0 rounded px-1.5 py-0.5 font-bold ${legalBadgeStyle(doc)}`}>
                        {doc.typeBadge}
                      </span>
                      {doc.docCode && (
                        <span className="shrink-0 rounded border border-cyan-500/50 bg-cyan-500/20 px-1.5 py-0.5 font-semibold text-cyan-200">
                          {doc.docCode}
                        </span>
                      )}
                      {doc.effectiveDate && (
                        <span
                          title={
                            doc.effectiveStatus === 'upcoming'
                              ? 'Văn bản chưa tới ngày bắt đầu có hiệu lực thi hành'
                              : 'Đã tới ngày bắt đầu hiệu lực, chưa tính sửa đổi/bãi bỏ về sau'
                          }
                          className={`inline-flex shrink-0 items-center gap-1 rounded border px-1.5 py-0.5 font-semibold ${
                            doc.effectiveStatus === 'upcoming'
                              ? 'border-amber-500/50 bg-amber-500/20 text-amber-200'
                              : doc.effectiveStatus === 'recent_active'
                                ? 'border-teal-400/50 bg-teal-500/20 text-teal-200'
                                : 'border-sky-500/50 bg-sky-500/20 text-sky-200'
                          }`}
                        >
                          {doc.effectiveStatus === 'upcoming' ? (
                            <>
                              <ClockCountdown size={11} weight="bold" aria-hidden="true" className="shrink-0" />
                              <span>Sắp hiệu lực: {doc.effectiveDate}</span>
                            </>
                          ) : doc.effectiveStatus === 'recent_active' ? (
                            `Mới hiệu lực: ${doc.effectiveDate}`
                          ) : (
                            `Hiệu lực: ${doc.effectiveDate}`
                          )}
                        </span>
                      )}
                      {doc.isMost && (
                        <span className="shrink-0 rounded border border-sky-500/50 bg-sky-500/20 px-1.5 py-0.5 font-bold text-sky-200">
                          BỘ KH&amp;CN
                        </span>
                      )}
                      {doc.commentDeadlineLabel && (
                        <span
                          className={`shrink-0 rounded border px-1.5 py-0.5 font-semibold ${
                            doc.commentDeadline && doc.commentDeadline < Date.now()
                              ? 'border-slate-700 bg-slate-800/80 text-slate-400'
                              : 'border-amber-500/50 bg-amber-500/20 text-amber-200'
                          }`}
                        >
                          {doc.commentDeadline && doc.commentDeadline < Date.now()
                            ? `Hết hạn góp ý: ${doc.commentDeadlineLabel}`
                            : `Lấy ý kiến đến: ${doc.commentDeadlineLabel}`}
                        </span>
                      )}
                      <span className="truncate text-xs text-slate-400">{doc.source}</span>
                    </div>
                    <span className="shrink-0 font-medium text-slate-300 tabular-nums">
                      {doc.issuedDate ? (
                        <>
                          {doc.issuedDate}
                          <span className="item-rel">ban hành</span>
                        </>
                      ) : (
                        <ItemTime ts={doc.publishedAt} />
                      )}
                    </span>
                  </div>

                  <a
                    href={safeHref(doc.url)}
                    target="_blank"
                    rel="noreferrer"
                    className="mt-1.5 block text-[13px] font-semibold leading-relaxed text-slate-100 hover:text-cyan-300"
                  >
                    {doc.title}
                  </a>

                  {(doc.issuingBody || doc.signer) && (
                    <p className="mt-0.5 text-xs text-slate-400">
                      {doc.issuingBody}
                      {doc.issuingBody && doc.signer ? ' · ' : ''}
                      {doc.signer ? `Người ký: ${doc.signer}` : ''}
                    </p>
                  )}

                  {doc.summary && (
                    <p className="mt-0.5 text-xs text-amber-200/90">{doc.summary}</p>
                  )}

                  {doc.legalRelations && doc.legalRelations.length > 0 && (
                    <div className="mt-1.5 flex flex-wrap items-center gap-1 font-mono text-xs">
                      {doc.legalRelations.map((rel) => (
                        <a
                          key={`${rel.kind}:${rel.targetCode}`}
                          href={safeHref(buildTimLuatLookupUrl(rel.targetCode))}
                          target="_blank"
                          rel="noreferrer"
                          title={`Mở văn bản đích (${rel.label.toLowerCase()} ${rel.targetCode}) trên TimLuat.vn`}
                          className={`inline-flex items-center gap-1 rounded border px-1.5 py-0.5 font-medium transition ${relationChipStyle(rel.kind)}`}
                        >
                          <span>
                            {rel.label}: {rel.targetCode}
                            {rel.clauseRef ? ` (${rel.clauseRef})` : ''}
                          </span>
                          <ArrowSquareOut size={10} />
                        </a>
                      ))}
                    </div>
                  )}

                  {aiBullets && aiBullets.length > 0 && (
                    <div className="mt-1.5 rounded-md border border-cyan-500/35 bg-slate-900/70 px-2.5 py-2 text-xs leading-snug text-slate-200">
                      <div className="mb-1 flex items-center gap-1 text-xs font-semibold text-cyan-300">
                        <Sparkle size={11} weight="fill" />
                        <span>AI tóm tắt 3 ý trọng tâm</span>
                      </div>
                      <ul className="space-y-1">
                        {aiBullets.map((bullet, idx) => (
                          <li key={idx} className="flex items-start gap-1.5">
                            <span className="mt-1.5 h-1.5 w-1.5 shrink-0 rounded-full bg-cyan-400" />
                            <span>{renderInlineMarkdown(bullet)}</span>
                          </li>
                        ))}
                      </ul>
                    </div>
                  )}

                  {hasValidityRecord(doc.docCode) && (
                    <LegalValidity docCode={doc.docCode!} fallbackUrl={buildTimLuatLookupUrl(doc.docCode)} />
                  )}

                  {isClauseOpen && clauseImpact && (
                    <div className="mt-2 space-y-2.5 rounded-md border border-amber-500/40 bg-slate-900/80 p-2.5 text-xs">
                      <div className="flex flex-wrap items-center justify-between gap-1.5 border-b border-slate-800 pb-1.5 font-mono">
                        <span className="inline-flex items-center gap-1 font-bold text-amber-300">
                          <GitDiff size={13} weight="bold" aria-hidden="true" />
                          <span>Điểm thay đổi cốt lõi &amp; checklist tuân thủ</span>
                        </span>
                        <span className="text-[11px] text-slate-400">
                          {clauseImpact.provider === 'ai'
                            ? 'AI Pháp chế'
                            : 'Đối chiếu quy tắc pháp định'}
                          {clauseImpact.daysUntilEffective !== undefined && clauseImpact.daysUntilEffective > 0
                            ? ` · Còn ${clauseImpact.daysUntilEffective} ngày tới hiệu lực`
                            : ''}
                        </span>
                      </div>

                      {/* 1. Core Clause Changes (Before -> After) */}
                      <div className="space-y-1.5">
                        {clauseImpact.coreChanges.map((chg, cIdx) => (
                          <div
                            key={cIdx}
                            className="rounded border border-slate-800 bg-[#0a1220] p-2 space-y-1"
                          >
                            <div className="font-mono text-[11px] font-bold text-cyan-300">
                              {chg.scope}
                            </div>
                            <div className="text-[11px] text-slate-400">
                              <strong className="text-slate-300">Trước sửa đổi:</strong> {chg.beforeSummary}
                            </div>
                            <div className="text-xs text-slate-100">
                              <strong className="text-emerald-300">Quy định mới:</strong> {chg.afterSummary}
                            </div>
                          </div>
                        ))}
                      </div>

                      {/* 2. Affected Businesses & Clickable VN Tickers */}
                      <div className="rounded border border-slate-800 bg-[#0a1220] p-2 space-y-1.5">
                        <div className="flex items-center gap-1 font-mono text-[11px] font-bold text-slate-200">
                          <Buildings size={12} className="text-cyan-400" aria-hidden="true" />
                          <span>Đối tượng doanh nghiệp &amp; mã cổ phiếu chịu ảnh hưởng</span>
                        </div>
                        <ul className="list-disc space-y-0.5 pl-4 text-[11px] text-slate-300">
                          {clauseImpact.affectedEntities.map((ent, eIdx) => (
                            <li key={eIdx}>{ent}</li>
                          ))}
                        </ul>
                        {clauseImpact.affectedTickers.length > 0 && (
                          <div className="flex flex-wrap items-center gap-1 pt-0.5 font-mono">
                            {clauseImpact.affectedTickers.map((sym) =>
                              sym === 'HPT' && onJumpToHpt ? (
                                <button
                                  key={sym}
                                  type="button"
                                  onClick={onJumpToHpt}
                                  className="rounded border border-amber-500/50 bg-amber-500/15 px-1.5 py-0.5 text-[11px] font-bold text-amber-200 transition hover:bg-amber-500/30"
                                >
                                  HPT
                                </button>
                              ) : onOpenStockChart ? (
                                <button
                                  key={sym}
                                  type="button"
                                  onClick={() => onOpenStockChart(sym)}
                                  className="rounded border border-cyan-500/45 bg-cyan-500/15 px-1.5 py-0.5 text-[11px] font-bold text-cyan-200 transition hover:bg-cyan-500/30"
                                >
                                  {sym}
                                </button>
                              ) : (
                                <span
                                  key={sym}
                                  className="rounded border border-slate-700 bg-slate-900 px-1.5 py-0.5 text-[11px] text-slate-200"
                                >
                                  {sym}
                                </span>
                              ),
                            )}
                          </div>
                        )}
                      </div>

                      {/* 3. Checkable Compliance Checklist */}
                      <div className="rounded border border-slate-800 bg-[#0a1220] p-2 space-y-1.5">
                        <div className="flex items-center gap-1 font-mono text-[11px] font-bold text-amber-200">
                          <CheckSquare size={12} weight="duotone" aria-hidden="true" />
                          <span>Checklist tuân thủ trước mốc hiệu lực</span>
                        </div>
                        <ul className="space-y-1.5">
                          {clauseImpact.complianceChecklist.map((step, sIdx) => {
                            const checkKey = `${doc.id}:${sIdx}`;
                            const isChecked = Boolean(checkedMilestones[checkKey]);
                            return (
                              <li key={checkKey}>
                                <label className="flex cursor-pointer items-start gap-2 rounded border border-slate-800/80 bg-slate-900/50 px-2 py-1.5 transition hover:border-slate-700">
                                  <input
                                    type="checkbox"
                                    checked={isChecked}
                                    onChange={() =>
                                      setCheckedMilestones((prev) => ({
                                        ...prev,
                                        [checkKey]: !prev[checkKey],
                                      }))
                                    }
                                    className="mt-0.5 accent-emerald-400"
                                  />
                                  <div className="min-w-0 flex-1 space-y-0.5">
                                    <div className="flex flex-wrap items-center gap-1.5 font-mono text-[10px]">
                                      <span
                                        className={`rounded border px-1 py-0.2 font-bold ${
                                          step.priority === 'urgent'
                                            ? 'border-rose-500/50 bg-rose-500/15 text-rose-200'
                                            : step.priority === 'high'
                                              ? 'border-amber-500/50 bg-amber-500/15 text-amber-200'
                                              : 'border-slate-700 bg-slate-800 text-slate-300'
                                        }`}
                                      >
                                        {step.deadlineLabel}
                                      </span>
                                      <span className="text-slate-400">{step.ownerRole}</span>
                                    </div>
                                    <p
                                      className={`text-xs leading-snug ${
                                        isChecked ? 'line-through text-slate-500' : 'text-slate-200'
                                      }`}
                                    >
                                      {step.action}
                                    </p>
                                  </div>
                                </label>
                              </li>
                            );
                          })}
                        </ul>
                      </div>
                    </div>
                  )}

                  <div className="mt-2 flex flex-wrap items-center justify-between gap-2">
                    <span className="truncate rounded border border-slate-800 bg-slate-900/70 px-1.5 py-0.5 font-mono text-xs text-slate-300">
                      {doc.sector}
                    </span>
                    <div className="flex flex-wrap items-center gap-1.5">
                      <button
                        type="button"
                        disabled={isClauseLoading}
                        aria-expanded={isClauseOpen}
                        onClick={() => void toggleOrRequestClauseImpact(doc)}
                        className={`inline-flex items-center gap-1 rounded border px-2 py-0.5 text-xs font-semibold transition disabled:opacity-50 ${
                          hasRelations || isEffectiveWatchDoc(doc)
                            ? 'border-amber-500/55 bg-amber-500/15 text-amber-200 hover:bg-amber-500/25'
                            : 'border-slate-700 bg-slate-900/80 text-slate-300 hover:border-amber-500/45 hover:text-amber-200'
                        }`}
                      >
                        <GitDiff size={11} weight="bold" aria-hidden="true" />
                        <span>
                          {isClauseLoading
                            ? 'Đang đối chiếu...'
                            : isClauseOpen
                              ? 'Ẩn Checklist'
                              : 'Đối chiếu sửa đổi & Checklist'}
                        </span>
                      </button>
                      {clauseErrors[doc.id] && (
                        <span role="alert" className="text-xs text-rose-300">
                          {clauseErrors[doc.id]}
                        </span>
                      )}
                      {!aiBullets && (
                        <button
                          type="button"
                          disabled={isSummarizing}
                          onClick={() => void requestPolicyAiSummary(doc)}
                          className="inline-flex items-center gap-1 rounded border border-cyan-500/50 bg-cyan-500/20 px-2 py-0.5 text-xs font-semibold text-cyan-200 transition hover:bg-cyan-500/25 disabled:opacity-50"
                        >
                          <Sparkle size={10} weight="fill" />
                          <span>{isSummarizing ? 'Đang tóm tắt...' : 'AI Tóm tắt 3 ý'}</span>
                        </button>
                      )}
                      {!aiBullets && policyAiErrors[doc.id] && (
                        <span role="alert" className="text-xs text-rose-300">{policyAiErrors[doc.id]}</span>
                      )}
                      {doc.pdfUrl && (
                        <a
                          href={safeHref(doc.pdfUrl)}
                          target="_blank"
                          rel="noreferrer"
                          className="inline-flex items-center gap-1 rounded border border-rose-500/50 bg-rose-600/20 px-2 py-0.5 font-mono text-xs font-semibold text-rose-200 transition hover:bg-rose-600/35"
                        >
                          <FilePdf size={12} weight="fill" />
                          PDF Dấu đỏ
                        </a>
                      )}
                      <a
                        href={safeHref(doc.url)}
                        target="_blank"
                        rel="noreferrer"
                        className="inline-flex items-center gap-0.5 text-xs text-slate-400 hover:text-slate-200"
                      >
                        Toàn văn <ArrowSquareOut size={11} />
                      </a>
                    </div>
                  </div>
                </article>
                </Fragment>
              );
            })}
            {filteredPolicy.length > visibleLimit && (
              <div className="p-3 text-center">
                <button
                  type="button"
                  onClick={() => setVisibleLimit((v) => v + 40)}
                  className="rounded border border-slate-800 bg-slate-900/80 px-3 py-1.5 font-mono text-xs text-slate-300 transition hover:border-cyan-500/50 hover:text-cyan-200"
                >
                  Xem thêm ({filteredPolicy.length - visibleLimit} văn bản còn lại)
                </button>
              </div>
            )}
          </>
        )}
      </div>
      )}
      </div>
      </div>
    </div>
  );
});

export default PolicyLegalTab;
