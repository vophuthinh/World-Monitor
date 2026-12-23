import { useState } from 'react';
import { Anchor, ArrowsClockwise, Boat, CaretDown } from '@phosphor-icons/react';
import type { CollectorId, PortWatchSnapshot } from '@shared/types';

function formatSignedPct(val: number | undefined): string {
  if (val === undefined || !Number.isFinite(val)) return '—';
  return `${val >= 0 ? '+' : ''}${val.toFixed(1)}%`;
}

function deltaToneClass(val: number | undefined): string {
  if (val === undefined || !Number.isFinite(val)) return 'border-slate-700 bg-slate-900/70 text-slate-400';
  if (val >= 3) return 'border-emerald-500/45 bg-emerald-500/15 text-emerald-300';
  if (val <= -5) return 'border-rose-500/45 bg-rose-500/15 text-rose-200';
  if (val < 0) return 'border-amber-500/40 bg-amber-500/15 text-amber-200';
  return 'border-cyan-500/40 bg-cyan-500/12 text-cyan-200';
}

export function VnPortTradeNowcastSection({
  portWatch,
  onForceRefresh,
  refreshingIds,
  embedded = false,
}: {
  portWatch?: PortWatchSnapshot;
  onForceRefresh?: (collectorId: CollectorId | 'polymarket-news') => void;
  refreshingIds?: ReadonlySet<string>;
  embedded?: boolean;
}) {
  const [showAllPorts, setShowAllPorts] = useState(false);
  const nowcast = portWatch?.vnTradeNowcast;
  const ports = portWatch?.vnPorts ?? [];

  if (!nowcast || ports.length === 0) return null;

  const visiblePorts = showAllPorts ? ports : ports.slice(0, 5);
  const maxPortTrade = Math.max(1, ports[0]?.totalTradeTons7d ?? 1);
  const isNetSurplus = nowcast.netExportTons7d >= 0;

  const content = (
    <>
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="min-w-0">
          {!embedded && (
            <h2 className="flex items-center gap-1.5 font-mono text-sm font-semibold tracking-wider text-slate-100">
              <Anchor size={14} weight="duotone" className="shrink-0 text-cyan-400" />
              <span>Ước tính XNK Cảng Biển Việt Nam (IMF PortWatch · 10 cảng)</span>
            </h2>
          )}
          <p className="mt-0.5 font-mono text-xs text-slate-400 tabular-nums">
            Kỳ dữ liệu: <span className="font-semibold text-slate-200">{nowcast.asOfDate}</span>
            {' · '}
            {nowcast.portCount} cảng biển lớn
            {portWatch?.retained ? ' · Đang giữ bản chụp gần nhất' : ''}
          </p>
        </div>

        <div className="flex items-center gap-1.5">
          {nowcast.tradeDeltaPct !== undefined && (
            <span
              title="Biến động sản lượng XNK bình quân ngày 7N so với nền 30N trước đó"
              className={`rounded border px-1.5 py-0.5 font-mono text-xs font-bold tabular-nums ${deltaToneClass(
                nowcast.tradeDeltaPct,
              )}`}
            >
              Δ 7N/30N {formatSignedPct(nowcast.tradeDeltaPct)}
            </span>
          )}
          {onForceRefresh && (
            <button
              type="button"
              onClick={() => onForceRefresh('imf-portwatch')}
              title="Làm mới dữ liệu cảng biển IMF PortWatch"
              className="inline-flex min-w-8 items-center justify-center rounded border border-slate-800 bg-slate-900/75 px-1.5 py-1 text-slate-300 sm:min-w-6 transition hover:border-cyan-500/50 hover:text-cyan-200"
            >
              <ArrowsClockwise
                size={12}
                className={refreshingIds?.has('imf-portwatch') ? 'animate-spin text-cyan-300' : ''}
              />
            </button>
          )}
        </div>
      </div>

      <div className="mt-2.5 grid grid-cols-2 gap-2 sm:grid-cols-4">
        <div className="rounded-md border border-slate-800 bg-slate-900/65 px-2.5 py-2">
          <div className="text-[11px] font-medium text-slate-400">Xuất khẩu 7 ngày</div>
          <div className="mt-0.5 font-mono text-sm font-bold text-emerald-300 tabular-nums">
            {nowcast.exportTons7d.toLocaleString('vi-VN')} <span className="text-xs font-normal text-slate-400">tấn</span>
          </div>
        </div>

        <div className="rounded-md border border-slate-800 bg-slate-900/65 px-2.5 py-2">
          <div className="text-[11px] font-medium text-slate-400">Nhập khẩu 7 ngày</div>
          <div className="mt-0.5 font-mono text-sm font-bold text-sky-300 tabular-nums">
            {nowcast.importTons7d.toLocaleString('vi-VN')} <span className="text-xs font-normal text-slate-400">tấn</span>
          </div>
        </div>

        <div className="rounded-md border border-slate-800 bg-slate-900/65 px-2.5 py-2">
          <div className="text-[11px] font-medium text-slate-400">Lượt tàu cập cảng 7N</div>
          <div className="mt-0.5 flex items-baseline gap-1 font-mono text-sm font-bold text-slate-100 tabular-nums">
            <Boat size={12} weight="duotone" aria-hidden="true" className="shrink-0 text-cyan-300" />
            <span>{nowcast.portCalls7d.toLocaleString('vi-VN')}</span>
            <span className="text-xs font-normal text-slate-400">chuyến</span>
          </div>
        </div>

        <div className="rounded-md border border-slate-800 bg-slate-900/65 px-2.5 py-2">
          <div className="text-[11px] font-medium text-slate-400">
            {isNetSurplus ? 'Cán cân khối lượng (XK ròng)' : 'Cán cân khối lượng (NK ròng)'}
          </div>
          <div
            className={`mt-0.5 font-mono text-sm font-bold tabular-nums ${
              isNetSurplus ? 'text-emerald-300' : 'text-amber-300'
            }`}
          >
            {isNetSurplus ? '+' : '-'}
            {Math.abs(nowcast.netExportTons7d).toLocaleString('vi-VN')}{' '}
            <span className="text-xs font-normal text-slate-400">tấn</span>
          </div>
        </div>
      </div>

      <div className="mt-2.5 space-y-1.5">
        <div className="flex items-center justify-between font-mono text-[11px] text-slate-400">
          <span>TOP CẢNG BIỂN VIỆT NAM (TỔNG XNK 7 NGÀY)</span>
          <span>XK · NK · Δ 30N</span>
        </div>

        {visiblePorts.map((port, idx) => {
          const sharePct = Math.max(6, Math.round((port.totalTradeTons7d / maxPortTrade) * 100));
          return (
            <div
              key={port.portId}
              className="rounded-md border border-slate-800/85 bg-slate-900/60 px-2.5 py-1.5"
            >
              <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
                <div className="flex min-w-0 items-center gap-1.5">
                  <span className="font-mono text-[11px] text-slate-400 tabular-nums">{idx + 1}.</span>
                  <span className="font-semibold text-slate-100">{port.nameVi}</span>
                  <span className="font-mono text-[11px] text-slate-400 tabular-nums">
                    ({port.portCalls7d} tàu{port.containerCalls7d > 0 ? ` · ${port.containerCalls7d} cont` : ''})
                  </span>
                </div>

                <div className="flex items-center gap-2 font-mono text-xs tabular-nums">
                  <span className="text-emerald-300">XK {port.exportTons7d.toLocaleString('vi-VN')}t</span>
                  <span className="text-sky-300">NK {port.importTons7d.toLocaleString('vi-VN')}t</span>
                  {port.volumeDeltaPct !== undefined && (
                    <span
                      className={`rounded border px-1 py-0.5 text-[11px] font-semibold ${deltaToneClass(
                        port.volumeDeltaPct,
                      )}`}
                    >
                      {formatSignedPct(port.volumeDeltaPct)}
                    </span>
                  )}
                </div>
              </div>

              <div className="mt-1 h-1 overflow-hidden rounded bg-slate-800" aria-hidden="true">
                <div
                  className="h-full rounded bg-cyan-400/75"
                  style={{ width: `${sharePct}%` }}
                />
              </div>
            </div>
          );
        })}

        {ports.length > 5 && (
          <button
            type="button"
            onClick={() => setShowAllPorts((v) => !v)}
            className="mt-1 inline-flex items-center gap-1 font-mono text-xs text-cyan-300 transition hover:text-cyan-200"
          >
            <CaretDown
              size={12}
              className={`transition-transform ${showAllPorts ? 'rotate-180' : ''}`}
            />
            <span>{showAllPorts ? 'Thu gọn Top 5 cảng' : `Xem toàn bộ ${ports.length} cảng biển VN`}</span>
          </button>
        )}
      </div>
    </>
  );

  if (embedded) return <div>{content}</div>;

  return (
    <section className="rounded-lg border border-slate-800 bg-[#0a1220] p-3">
      {content}
    </section>
  );
}
