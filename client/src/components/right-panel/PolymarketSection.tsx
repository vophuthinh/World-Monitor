import { ArrowsClockwise, Fire } from '@phosphor-icons/react';
import { PredictionRow } from './PredictionRow';
import type { CollectorId, PredictionItem } from '@shared/types';
import type { FlashDirection } from '../../hooks/useMonitorData';

export function PolymarketSection({ top5HotPolymarket, predictionFlashes, streamConnected, translateVi, onForceRefresh, refreshingIds }: {
  top5HotPolymarket: PredictionItem[];
  predictionFlashes: Record<string, FlashDirection>;
  streamConnected: boolean;
  translateVi: boolean;
  onForceRefresh?: (collectorId: CollectorId | 'polymarket-news') => void;
  refreshingIds?: ReadonlySet<string>;
}) {
  return (
    <section className="rounded-lg border border-slate-800 bg-[#0a1220] p-3">
      <div className="flex items-center justify-between gap-2">
        <h2 className="sec-title flex items-center gap-1.5 text-[17px] font-semibold text-slate-100">
          <Fire size={13} className="text-cyan-400" weight="fill" />
          <span>Polymarket sôi động 24h</span>
          <span className="inline-flex items-center gap-1 rounded border border-emerald-500/40 bg-emerald-500/12 px-1.5 py-0.5 font-mono text-xs font-semibold text-emerald-300">
            <span className="h-1.5 w-1.5 rounded-full bg-emerald-400" />
            {streamConnected ? 'TRỰC TIẾP' : 'CẬP NHẬT MỖI 60 GIÂY'}
          </span>
        </h2>

        <div className="flex items-center gap-1.5 font-mono text-xs text-slate-400">
            {onForceRefresh && (
            <button
              type="button"
              onClick={() => onForceRefresh('polymarket')}
              title="Làm mới Polymarket ngay lập tức"
              className="inline-flex min-w-8 items-center justify-center gap-0.5 rounded border border-slate-800 bg-slate-900/75 px-1.5 py-0.5 text-slate-300 sm:min-w-6 transition hover:border-cyan-500/50 hover:text-cyan-200"
            >
              <ArrowsClockwise
                size={10}
                className={refreshingIds?.has('polymarket') ? 'animate-spin text-cyan-300' : ''}
              />
            </button>
          )}
        </div>
      </div>
      <p className="mt-0.5 text-xs text-slate-400">
        Top 5 câu hỏi có nhiều tiền giao dịch nhất 24h qua. Phần trăm là xác suất thị trường đang định giá, không phải dự báo của hệ thống.
      </p>

      {top5HotPolymarket.length === 0 ? (
        <div className="mt-2 rounded-md border border-slate-800/80 bg-slate-900/70 px-3 py-4 text-center text-xs text-slate-400">
          Đang đồng bộ Top 5 Polymarket sôi động nhất 24h...
        </div>
      ) : (
        <div className="mt-2 divide-y divide-slate-800/80 overflow-hidden rounded-md border border-slate-800/80 bg-slate-900/70">
          {top5HotPolymarket.map((item, idx) => (
            <PredictionRow key={item.id} item={item} rank={idx + 1} flash={predictionFlashes[item.id]} translateVi={translateVi} />
          ))}
        </div>
      )}
    </section>
  );
}
