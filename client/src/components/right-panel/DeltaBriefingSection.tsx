import { memo, useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  ArrowSquareOut,
  CheckCircle,
  ClockCounterClockwise,
  Drop,
  Lightning,
  Pulse,
  ShieldWarning,
  TrendUp,
} from '@phosphor-icons/react';
import {
  type DeltaBriefingCategory,
  type DeltaBriefingTone,
  type LastVisitCheckpoint,
  buildDeltaBriefingItems,
  extractCurrentVisitCheckpoint,
  readLastVisitCheckpoint,
  resolveCheckpointSession,
  writeLastVisitCheckpoint,
} from '@shared/intel-forecard';
import type {
  MarketSnapshot,
  NewsItem,
  PortWatchSnapshot,
  PredictionItem,
  TechCyberSnapshot,
  VietnamEnvSnapshot,
  WorkstationSignalSnapshot,
} from '@shared/types';
import { safeHref } from '../../lib/safe-href';
import { formatRelativeTime } from './shared';

export interface DeltaBriefingSectionProps {
  now?: number;
  vnIndex?: number;
  usdVnd?: number;
  compassScore?: number;
  vnMacroScore?: number;
  markets?: MarketSnapshot | null;
  vietnamEnv?: VietnamEnvSnapshot | null;
  techCyber?: TechCyberSnapshot | null;
  portWatch?: PortWatchSnapshot | null;
  signalIntel?: WorkstationSignalSnapshot | null;
  predictions?: readonly PredictionItem[];
  news?: readonly NewsItem[];
  translateVi?: boolean;
  onJumpToTechCyber?: (opts: { query?: string; scanIoc?: string }) => void;
}

function toneBadgeStyle(tone: DeltaBriefingTone): string {
  switch (tone) {
    case 'critical':
      return 'border-rose-500/50 bg-rose-500/20 text-rose-200';
    case 'warn':
      return 'border-amber-500/50 bg-amber-500/18 text-amber-200';
    case 'positive':
      return 'border-emerald-500/45 bg-emerald-500/15 text-emerald-200';
    case 'info':
      return 'border-cyan-500/45 bg-cyan-500/15 text-cyan-200';
  }
}

function CategoryIcon({ category }: { category: DeltaBriefingCategory }) {
  switch (category) {
    case 'macro_regime':
      return <Pulse size={12} weight="bold" aria-hidden="true" className="mt-0.5 shrink-0 text-cyan-300" />;
    case 'prediction_shift':
      return <TrendUp size={12} weight="bold" aria-hidden="true" className="mt-0.5 shrink-0 text-sky-300" />;
    case 'hydro_hazard':
      return <Drop size={12} weight="fill" aria-hidden="true" className="mt-0.5 shrink-0 text-rose-300" />;
    case 'maritime_portwatch':
      return <Pulse size={12} weight="duotone" aria-hidden="true" className="mt-0.5 shrink-0 text-amber-300" />;
    case 'cyber_kev':
      return <ShieldWarning size={12} weight="fill" aria-hidden="true" className="mt-0.5 shrink-0 text-rose-300" />;
    case 'emerging_news':
      return <Lightning size={12} weight="fill" aria-hidden="true" className="mt-0.5 shrink-0 text-amber-300" />;
  }
}

export const DeltaBriefingSection = memo(function DeltaBriefingSection({
  now,
  vnIndex,
  usdVnd,
  compassScore,
  vnMacroScore,
  markets,
  vietnamEnv,
  techCyber,
  portWatch,
  signalIntel,
  predictions,
  news,
  translateVi = true,
  onJumpToTechCyber,
}: DeltaBriefingSectionProps) {
  const [baseline, setBaseline] = useState<LastVisitCheckpoint | null>(() =>
    readLastVisitCheckpoint(),
  );
  const [markedReadAt, setMarkedReadAt] = useState<number | null>(null);
  const rotatedOnceRef = useRef(false);

  const effectiveNow = typeof now === 'number' && Number.isFinite(now) ? now : Date.now();

  const currentCheckpoint = useMemo(
    () =>
      extractCurrentVisitCheckpoint({
        now: effectiveNow,
        vnIndex,
        usdVnd,
        compassScore,
        vnMacroScore,
        markets,
        vietnamEnv,
        techCyber,
        signalIntel,
        news,
      }),
    [
      effectiveNow,
      vnIndex,
      usdVnd,
      compassScore,
      vnMacroScore,
      markets,
      vietnamEnv,
      techCyber,
      signalIntel,
      news,
    ],
  );

  useEffect(() => {
    if (rotatedOnceRef.current) return;
    const stored = readLastVisitCheckpoint();
    const resolution = resolveCheckpointSession(stored, currentCheckpoint, effectiveNow);
    if (resolution.shouldPersist) {
      writeLastVisitCheckpoint(resolution.nextStored);
      setBaseline(resolution.comparisonBaseline);
      rotatedOnceRef.current = true;
    }
  }, [currentCheckpoint, effectiveNow]);

  const handleMarkAsRead = useCallback(() => {
    const freshNow = typeof now === 'number' && Number.isFinite(now) ? now : Date.now();
    const snapshot: LastVisitCheckpoint = {
      ...currentCheckpoint,
      savedAt: freshNow,
    };
    writeLastVisitCheckpoint(snapshot);
    setBaseline(snapshot);
    setMarkedReadAt(freshNow);
    rotatedOnceRef.current = true;
  }, [currentCheckpoint, now]);

  const items = useMemo(
    () =>
      buildDeltaBriefingItems({
        now: effectiveNow,
        checkpoint: baseline,
        vnIndex,
        usdVnd,
        compassScore,
        vnMacroScore,
        markets,
        vietnamEnv,
        techCyber,
        portWatch,
        signalIntel,
        predictions,
        news,
        translateVi,
      }),
    [
      effectiveNow,
      baseline,
      vnIndex,
      usdVnd,
      compassScore,
      vnMacroScore,
      markets,
      vietnamEnv,
      techCyber,
      portWatch,
      signalIntel,
      predictions,
      news,
      translateVi,
    ],
  );

  return (
    <section
      aria-label="Delta Briefing biến động từ lần mở trước và 24 giờ"
      className="rounded-lg border border-slate-800 bg-[#0a1220] p-3"
    >
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-center gap-1.5">
          <ClockCounterClockwise size={14} weight="bold" aria-hidden="true" className="shrink-0 text-cyan-400" />
          <h3 className="text-[13px] font-semibold text-slate-100">
            Delta Briefing · Biến động Từ Lần Mở Trước &amp; 24h
          </h3>
          {baseline && (
            <span className="rounded border border-slate-800 bg-slate-900/80 px-1.5 py-0.5 font-mono text-[11px] text-slate-400">
              mốc {formatRelativeTime(baseline.savedAt)}
            </span>
          )}
        </div>

        <button
          type="button"
          onClick={handleMarkAsRead}
          aria-label="Đánh dấu đã xem và đặt lại mốc so sánh"
          className="inline-flex items-center gap-1 rounded border border-slate-700/90 bg-slate-900/80 px-2 py-0.5 font-mono text-[11px] font-medium text-slate-300 transition hover:border-cyan-500/50 hover:text-cyan-200"
        >
          <CheckCircle size={11} weight="duotone" aria-hidden="true" className="text-emerald-300" />
          <span>Đánh dấu đã xem</span>
        </button>
      </div>

      {items.length === 0 ? (
        <p className="mt-1.5 text-xs text-slate-400">
          {markedReadAt
            ? 'Đã cập nhật mốc theo dõi hiện tại — chưa có biến động mới phát sinh.'
            : 'Chưa ghi nhận đảo chiều định lượng lớn so với mốc gần nhất.'}
        </p>
      ) : (
        <ul className="mt-2 grid gap-1.5 @3xl:grid-cols-2">
          {items.map((item) => {
            const href = item.url ? safeHref(item.url) : undefined;
            return (
              <li
                key={item.id}
                className="flex items-start gap-2 rounded-md border border-slate-800/90 bg-slate-900/55 px-2.5 py-1.5 text-xs"
              >
                <CategoryIcon category={item.category} />
                <div className="min-w-0 flex-1 leading-snug">
                  <div className="flex flex-wrap items-center gap-1.5">
                    <span
                      className={`rounded border px-1.5 py-px font-mono text-[11px] font-semibold tabular-nums ${toneBadgeStyle(
                        item.tone,
                      )}`}
                    >
                      {item.badge}
                    </span>
                    {item.cveId && onJumpToTechCyber && (
                      <button
                        type="button"
                        onClick={() => onJumpToTechCyber({ scanIoc: item.cveId })}
                        className="rounded border border-rose-500/45 bg-rose-500/15 px-1.5 py-px font-mono text-[11px] font-semibold text-rose-200 transition hover:bg-rose-500/30"
                      >
                        Quét {item.cveId}
                      </button>
                    )}
                  </div>
                  {href ? (
                    <a
                      href={href}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="mt-1 inline-flex items-center gap-1 text-slate-200 transition hover:text-cyan-200"
                    >
                      <span className="line-clamp-2">{item.text}</span>
                      <ArrowSquareOut size={11} aria-hidden="true" className="shrink-0 text-slate-400" />
                    </a>
                  ) : (
                    <p className="mt-1 line-clamp-2 text-slate-200">{item.text}</p>
                  )}
                </div>
              </li>
            );
          })}
        </ul>
      )}
    </section>
  );
});
