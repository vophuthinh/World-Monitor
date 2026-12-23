import { memo, useState } from 'react';
import {
  ArrowsClockwise,
  ArrowSquareOut,
  CaretDown,
  Cpu,
  DownloadSimple,
  Fire,
  Heart,
  Sparkle,
} from '@phosphor-icons/react';
import type { CollectorId, HfTrendingModelItem, OpenRouterModelItem } from '@shared/types';
import { safeHref } from '../../lib/safe-href';
import { TAG } from './shared';

type RadarView = 'both' | 'openrouter' | 'huggingface';

const COLLAPSED_ROWS = 6;
const releaseDateFmt = new Intl.DateTimeFormat('vi-VN', {
  day: '2-digit',
  month: '2-digit',
  year: 'numeric',
});

export function formatContextWindow(ctx?: number): string | null {
  if (!ctx || !Number.isFinite(ctx) || ctx <= 0) return null;
  if (ctx >= 1_000_000) {
    if (ctx % 1_048_576 === 0) return `${ctx / 1_048_576}M ctx`;
    return `${Number((ctx / 1_000_000).toFixed(1))}M ctx`;
  }
  if (ctx >= 1_000) {
    if (ctx % 1_000 === 0) return `${ctx / 1_000}K ctx`;
    if (ctx % 1_024 === 0) return `${ctx / 1_024}K ctx`;
    return `${Math.round(ctx / 1_000)}K ctx`;
  }
  return `${Math.round(ctx)} ctx`;
}

export function formatCompactCount(val: number): string {
  if (!Number.isFinite(val) || val <= 0) return '0';
  if (val >= 1_000_000_000) return `${(val / 1_000_000_000).toFixed(1).replace(/\.0$/, '')}B`;
  if (val >= 1_000_000) return `${(val / 1_000_000).toFixed(1).replace(/\.0$/, '')}M`;
  if (val >= 1_000) return `${(val / 1_000).toFixed(1).replace(/\.0$/, '')}K`;
  return `${Math.round(val)}`;
}

function formatTokenPricePair(promptUsdPer1M: number, completionUsdPer1M: number): string {
  if (promptUsdPer1M === 0 && completionUsdPer1M === 0) return 'Miễn phí';
  const p = Number(promptUsdPer1M.toFixed(2));
  const c = Number(completionUsdPer1M.toFixed(2));
  return `$${p} / $${c} · 1M`;
}

export const AiModelsRadarPanel = memo(function AiModelsRadarPanel({
  frontierModels,
  hfTrendingModels,
  onForceRefresh,
  refreshingIds,
}: {
  frontierModels: readonly OpenRouterModelItem[];
  hfTrendingModels: readonly HfTrendingModelItem[];
  onForceRefresh?: (collectorId: CollectorId | 'polymarket-news') => void;
  refreshingIds?: ReadonlySet<string>;
}) {
  const [view, setView] = useState<RadarView>('both');
  const [expanded, setExpanded] = useState(false);

  if (frontierModels.length === 0 && hfTrendingModels.length === 0) return null;

  const showOpenRouter =
    (view === 'both' || view === 'openrouter') &&
    (frontierModels.length > 0 || view === 'openrouter');
  const showHuggingFace =
    (view === 'both' || view === 'huggingface') &&
    (hfTrendingModels.length > 0 || view === 'huggingface');

  const rowCap = expanded || view !== 'both' ? 12 : COLLAPSED_ROWS;
  const visibleFrontier = frontierModels.slice(0, rowCap);
  const visibleHf = hfTrendingModels.slice(0, rowCap);
  const canExpand =
    view === 'both' &&
    (frontierModels.length > COLLAPSED_ROWS || hfTrendingModels.length > COLLAPSED_ROWS);

  return (
    <section className="@container border-b border-slate-800/80 bg-slate-900/40 px-3 py-2.5">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h3 className="flex items-center gap-1.5 text-xs font-semibold text-slate-100">
          <Sparkle size={13} weight="fill" aria-hidden="true" className="shrink-0 text-cyan-400" />
          <span>Mô hình AI mới &amp; mô hình mở đang hot · OpenRouter + HuggingFace Hub</span>
        </h3>

        <div className="flex flex-wrap items-center gap-1" role="group" aria-label="Chọn nguồn mô hình AI">
          {(
            [
              { id: 'both', label: 'Cả hai' },
              { id: 'openrouter', label: `OpenRouter (${frontierModels.length})` },
              { id: 'huggingface', label: `HuggingFace Hub (${hfTrendingModels.length})` },
            ] as const
          ).map((tab) => (
            <button
              key={tab.id}
              type="button"
              aria-pressed={view === tab.id}
              onClick={() => setView(tab.id)}
              className={`rounded border px-2 py-0.5 text-xs font-medium transition ${
                view === tab.id
                  ? 'border-cyan-500/50 bg-cyan-500/15 font-semibold text-cyan-200'
                  : 'border-slate-800 bg-[#0a1220] text-slate-400 hover:text-slate-200'
              }`}
            >
              {tab.label}
            </button>
          ))}
          {onForceRefresh && (
            <button
              type="button"
              onClick={() => onForceRefresh('tech-cyber')}
              title="Làm mới danh mục mô hình AI"
              className="inline-flex min-w-8 items-center justify-center rounded border border-slate-800 bg-[#0a1220] px-1.5 py-0.5 text-slate-300 sm:min-w-6 transition hover:border-cyan-500/50 hover:text-cyan-200"
            >
              <ArrowsClockwise
                size={10}
                className={refreshingIds?.has('tech-cyber') ? 'animate-spin text-cyan-300' : ''}
              />
            </button>
          )}
        </div>
      </div>

      <div
        className={`mt-2 grid grid-cols-1 gap-2.5 ${
          showOpenRouter && showHuggingFace ? '@3xl:grid-cols-2' : ''
        }`}
      >
        {showOpenRouter && (
          <div className="rounded-md border border-slate-800/90 bg-[#0a1220] p-2">
            <div className="mb-1.5 flex items-center justify-between gap-2 text-xs">
              <span className="inline-flex items-center gap-1.5 font-semibold text-slate-200">
                <Cpu size={12} weight="duotone" aria-hidden="true" className="text-sky-300" />
                <span>Mô hình AI mới ra &amp; giá theo token (OpenRouter)</span>
              </span>
              <a
                href="https://openrouter.ai/models"
                target="_blank"
                rel="noopener noreferrer"
                className="inline-flex items-center gap-0.5 font-mono text-[11px] text-slate-400 hover:text-cyan-200"
              >
                openrouter.ai <ArrowSquareOut size={10} aria-hidden="true" />
              </a>
            </div>

            {visibleFrontier.length === 0 ? (
              <p className="py-3 text-center text-xs text-slate-400">Chưa có dữ liệu mô hình từ OpenRouter.</p>
            ) : (
              <ul className="space-y-1.5">
                {visibleFrontier.map((m) => {
                  const ctxLabel = formatContextWindow(m.contextLength);
                  const isFree = m.promptUsdPer1M === 0 && m.completionUsdPer1M === 0;
                  return (
                    <li key={m.id}>
                      <a
                        href={safeHref(m.url)}
                        target="_blank"
                        rel="noopener noreferrer"
                        className="group block rounded border border-slate-800/80 bg-slate-900/45 px-2 py-1.5 transition hover:border-cyan-500/50 hover:bg-slate-900/80"
                      >
                        <div className="flex items-center justify-between gap-2">
                          <span className="truncate text-xs font-semibold text-slate-100 group-hover:text-cyan-200">
                            {m.name}
                          </span>
                          <span
                            className={`shrink-0 rounded px-1.5 py-px font-mono text-[11px] font-semibold tabular-nums ${
                              isFree
                                ? TAG.emerald
                                : 'border border-slate-700 bg-slate-900/90 text-cyan-200'
                            }`}
                          >
                            {formatTokenPricePair(m.promptUsdPer1M, m.completionUsdPer1M)}
                          </span>
                        </div>
                        <div className="mt-1 flex flex-wrap items-center gap-1.5 font-mono text-[11px] text-slate-400">
                          <span className="rounded border border-slate-800 bg-[#0a1220] px-1.5 py-px text-slate-300">
                            {m.provider}
                          </span>
                          <span
                            className={`rounded px-1.5 py-px font-semibold ${
                              m.isOpenWeight ? TAG.emerald : TAG.sky
                            }`}
                          >
                            {m.isOpenWeight ? 'Open-weight' : 'Proprietary'}
                          </span>
                          {ctxLabel && (
                            <span className="rounded border border-slate-800 bg-[#0a1220] px-1.5 py-px text-slate-300 tabular-nums">
                              {ctxLabel}
                            </span>
                          )}
                          <span className="ml-auto text-slate-400 tabular-nums">
                            {releaseDateFmt.format(m.createdAt)}
                          </span>
                        </div>
                      </a>
                    </li>
                  );
                })}
              </ul>
            )}
          </div>
        )}

        {showHuggingFace && (
          <div className="rounded-md border border-slate-800/90 bg-[#0a1220] p-2">
            <div className="mb-1.5 flex items-center justify-between gap-2 text-xs">
              <span className="inline-flex items-center gap-1.5 font-semibold text-slate-200">
                <Fire size={12} weight="fill" aria-hidden="true" className="text-amber-400" />
                <span>Trending Open-Weight (Hugging Face Hub)</span>
              </span>
              <a
                href="https://huggingface.co/models?sort=trending"
                target="_blank"
                rel="noopener noreferrer"
                className="inline-flex items-center gap-0.5 font-mono text-[11px] text-slate-400 hover:text-cyan-200"
              >
                huggingface.co <ArrowSquareOut size={10} aria-hidden="true" />
              </a>
            </div>

            {visibleHf.length === 0 ? (
              <p className="py-3 text-center text-xs text-slate-400">
                Chưa có dữ liệu trending từ Hugging Face Hub.
              </p>
            ) : (
              <ul className="space-y-1.5">
                {visibleHf.map((m) => {
                  const slashIdx = m.id.indexOf('/');
                  const org = slashIdx > 0 ? m.id.slice(0, slashIdx) : '';
                  const modelSlug = slashIdx > 0 ? m.id.slice(slashIdx + 1) : m.id;
                  return (
                    <li key={m.id}>
                      <a
                        href={safeHref(m.url)}
                        target="_blank"
                        rel="noopener noreferrer"
                        className="group block rounded border border-slate-800/80 bg-slate-900/45 px-2 py-1.5 transition hover:border-cyan-500/50 hover:bg-slate-900/80"
                      >
                        <div className="flex items-center justify-between gap-2 font-mono text-xs">
                          <span className="truncate font-semibold text-slate-100 group-hover:text-cyan-200">
                            {org && <span className="font-normal text-slate-400">{org}/</span>}
                            {modelSlug}
                          </span>
                          <span
                            title="Điểm xu hướng Hugging Face Hub"
                            className="inline-flex shrink-0 items-center gap-1 rounded border border-amber-500/45 bg-amber-500/15 px-1.5 py-px text-[11px] font-bold text-amber-200 tabular-nums"
                          >
                            <Fire size={11} weight="fill" aria-hidden="true" className="text-amber-300" />
                            {m.trendingScore.toLocaleString('en-US')}
                          </span>
                        </div>
                        <div className="mt-1 flex flex-wrap items-center gap-2 font-mono text-[11px] text-slate-400">
                          <span
                            title="Lượt tải gần đây"
                            className="inline-flex items-center gap-1 text-slate-300 tabular-nums"
                          >
                            <DownloadSimple size={11} aria-hidden="true" className="text-cyan-400" />
                            {formatCompactCount(m.downloads)}
                          </span>
                          <span
                            title="Lượt thích"
                            className="inline-flex items-center gap-1 text-slate-300 tabular-nums"
                          >
                            <Heart size={11} weight="fill" aria-hidden="true" className="text-rose-400" />
                            {m.likes.toLocaleString('en-US')}
                          </span>
                          {m.pipelineTag && (
                            <span className="rounded border border-teal-500/45 bg-teal-500/15 px-1.5 py-px text-teal-200">
                              {m.pipelineTag}
                            </span>
                          )}
                          {m.libraryName && (
                            <span className="rounded border border-slate-800 bg-[#0a1220] px-1.5 py-px text-slate-400">
                              {m.libraryName}
                            </span>
                          )}
                        </div>
                      </a>
                    </li>
                  );
                })}
              </ul>
            )}
          </div>
        )}
      </div>

      {canExpand && (
        <button
          type="button"
          onClick={() => setExpanded((v) => !v)}
          aria-expanded={expanded}
          className="mt-2 inline-flex items-center gap-1 rounded px-1 py-0.5 text-xs font-medium text-cyan-300 hover:text-cyan-200"
        >
          <CaretDown size={11} className={expanded ? 'rotate-180' : ''} aria-hidden="true" />
          {expanded
            ? 'Thu gọn danh sách mô hình'
            : `Xem tất cả (${Math.max(frontierModels.length, hfTrendingModels.length)} mô hình/cột)`}
        </button>
      )}
    </section>
  );
});
