import { ArrowSquareOut, CaretDown, CaretUp } from '@phosphor-icons/react';
import type { PredictionItem } from '@shared/types';
import type { FlashDirection } from '../../hooks/useMonitorData';
import { safeHref } from '../../lib/safe-href';
import { formatCompactUsd, probabilityTone } from './shared';

/** Polymarket serves Fed outcome names in English only. */
function outcomeVi(label: string): string {
  const move = /^(\d+)(\+?)\s*bps\s+(increase|decrease)$/i.exec(label.trim());
  if (move) return `${move[3].toLowerCase() === 'increase' ? 'Tăng' : 'Giảm'} ${Number(move[1]) / 100}%${move[2] ? ' trở lên' : ''}`;
  if (/^no change$/i.test(label.trim())) return 'Giữ nguyên';
  const cuts = /^(no|\d+)\s+rate\s+(cut|hike)s?$/i.exec(label.trim());
  if (cuts) {
    const verb = cuts[2].toLowerCase() === 'cut' ? 'giảm' : 'tăng';
    return cuts[1].toLowerCase() === 'no' ? `Không ${verb} lãi suất` : `${cuts[1]} lần ${verb} lãi suất`;
  }
  return label;
}

/**
 * One Polymarket question, read top to bottom: the question, what the market currently
 * favours (with its probability), then how much money backs it.
 */
export function PredictionRow({
  item,
  rank,
  flash,
  translateVi,
}: {
  item: PredictionItem;
  rank?: number;
  flash?: FlashDirection;
  translateVi: boolean;
}) {
  const title = translateVi ? item.titleVi || item.title : item.title;
  const vol24 = item.volume24hUsd ?? item.volumeUsd;
  const pct = Math.max(0, Math.min(100, item.yesPercent));
  const change = item.change24hPct;
  const up = (change ?? 0) >= 0;
  const tone = probabilityTone(pct);
  const flashBg = flash === 'up' ? 'bg-emerald-500/12' : flash === 'down' ? 'bg-rose-500/12' : '';

  return (
    <a
      href={safeHref(item.url)}
      target="_blank"
      rel="noopener noreferrer"
      className={`group block px-3 py-2.5 transition hover:bg-slate-800/40 ${flashBg}`}
    >
      <div className="flex items-start gap-2">
        {rank !== undefined && (
          <span
            className={`mt-px inline-flex h-5 w-5 shrink-0 items-center justify-center rounded font-mono text-xs font-bold ${
              rank === 1 ? 'bg-cyan-500/20 text-cyan-200' : 'bg-slate-800 text-slate-400'
            }`}
          >
            {rank}
          </span>
        )}
        <p className="min-w-0 flex-1 text-[13px] font-semibold leading-snug text-slate-100">{title}</p>
        <ArrowSquareOut size={12} aria-hidden="true" className="mt-0.5 shrink-0 text-slate-600 transition group-hover:text-cyan-300" />
      </div>

      <div className="mt-1.5 flex items-center justify-between gap-3">
        <p className="min-w-0 text-xs text-slate-400">
          {item.outcomeLabel ? 'Thị trường nghiêng về ' : 'Khả năng xảy ra '}
          <span className="text-sm font-semibold text-slate-100">{item.outcomeLabel ? (translateVi ? outcomeVi(item.outcomeLabel) : item.outcomeLabel) : 'Có'}</span>
        </p>
        <div className="shrink-0 text-right font-mono tabular-nums">
          <div className={`text-xl font-bold leading-none ${tone.text}`}>
            {Math.round(pct)}%
          </div>
        </div>
      </div>

      <div
        className="mt-1.5 h-1.5 overflow-hidden rounded-full bg-slate-800"
        role="img"
        aria-label={`Xác suất ${Math.round(pct)}%`}
      >
        <div className="h-full rounded-full transition-all duration-500" style={{ width: `${Math.max(2, Math.min(98, pct))}%`, backgroundColor: tone.bar }} />
      </div>

      <div className="mt-1.5 flex flex-wrap items-center gap-x-3 text-xs text-slate-400">
        <span>
          Giao dịch 24h <span className="font-mono font-semibold tabular-nums text-slate-200">{formatCompactUsd(vol24)}</span>
        </span>
        <span>
          Tổng <span className="font-mono tabular-nums text-slate-300">{formatCompactUsd(item.volumeUsd)}</span>
        </span>
        {change !== undefined && (
          <span className={`ml-auto inline-flex items-center gap-0.5 font-mono font-semibold tabular-nums ${up ? 'text-emerald-400' : 'text-rose-400'}`}>
            {up ? <CaretUp size={10} weight="fill" aria-hidden="true" /> : <CaretDown size={10} weight="fill" aria-hidden="true" />}
            {Math.abs(change).toFixed(1)} điểm / 24h
          </span>
        )}
      </div>
    </a>
  );
}
