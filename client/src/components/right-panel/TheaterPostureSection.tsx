import { ArrowsClockwise, Boat, Warning } from '@phosphor-icons/react';
import type { computeTheaterPostures, PostureLevel } from '@shared/intelligence';
import type { CollectorId, PortWatchSnapshot } from '@shared/types';
import { LEVEL_LABEL_VI, POSTURE_BADGE } from './shared';

const RAIL: Record<PostureLevel, string> = {
  CRITICAL: 'bg-rose-500',
  ELEVATED: 'bg-amber-400',
  NORMAL: 'bg-emerald-500',
};

function Stat({ label, value }: { label: string; value: number }) {
  return (
    <div className="flex items-baseline gap-1">
      <span className={`text-base font-bold tabular-nums ${value > 0 ? 'text-slate-100' : 'text-slate-500'}`}>
        {value}
      </span>
      <span className="text-xs text-slate-400">{label}</span>
    </div>
  );
}

export function TheaterPostureSection({
  theaterPostures,
  portWatch,
  onForceRefresh,
  refreshingIds,
}: {
  theaterPostures: ReturnType<typeof computeTheaterPostures>;
  portWatch?: PortWatchSnapshot;
  onForceRefresh?: (collectorId: CollectorId | 'polymarket-news') => void;
  refreshingIds?: ReadonlySet<string>;
}) {
  const cutoff = Date.now() - 45 * 86_400_000;
  const activeDisruptions = (portWatch?.disruptions ?? [])
    .filter(
      (d) =>
        (d.alertLevel === 'RED' || d.alertLevel === 'ORANGE') &&
        (d.toDate === null || d.toDate >= cutoff || d.fromDate >= cutoff),
    )
    .slice(0, 3);
  const topChokepoints = (portWatch?.chokepoints ?? []).slice(0, 6);

  return (
    <section className="rounded-lg border border-slate-800 bg-[#0a1220] p-3">
      <div className="flex items-center justify-between gap-2">
        <h2 className="sec-title flex items-center gap-1.5 text-[17px] font-semibold text-slate-100">
          Hành lang chiến lược
        </h2>
        <div className="flex items-center gap-1.5">
          {portWatch && (
            <span className="font-mono text-[11px] text-slate-400">
              IMF PortWatch{portWatch.retained ? ' (giữ tạm)' : ''}
            </span>
          )}
          {onForceRefresh && (
            <button
              type="button"
              onClick={() => onForceRefresh('imf-portwatch')}
              title="Làm mới lưu lượng eo biển IMF PortWatch"
              className="inline-flex min-w-8 items-center justify-center rounded border border-slate-800 bg-slate-900/75 px-1.5 py-0.5 text-slate-300 sm:min-w-6 transition hover:border-cyan-500/50 hover:text-cyan-200"
            >
              <ArrowsClockwise
                size={10}
                className={refreshingIds?.has('imf-portwatch') ? 'animate-spin text-cyan-300' : ''}
              />
            </button>
          )}
        </div>
      </div>

      <div className="mt-2 grid grid-cols-2 gap-2">
        {theaterPostures.map((th) => (
          <div
            key={th.id}
            className="relative overflow-hidden rounded-md border border-slate-800/80 bg-slate-900/70 py-2.5 pr-2.5 pl-4 text-left"
          >
            <span aria-hidden className={`absolute inset-y-0 left-0 w-1 ${RAIL[th.posture]}`} />
            <div className="flex items-center justify-between gap-1">
              <span className="truncate text-xs font-semibold text-slate-100">{th.name}</span>
              <span
                className={`shrink-0 rounded border px-1 py-0.5 font-mono text-xs font-bold ${POSTURE_BADGE[th.posture]}`}
              >
                {LEVEL_LABEL_VI[th.posture]}
              </span>
            </div>
            <div className="mt-1.5 flex items-center justify-between font-mono tabular-nums">
              {th.seaCount > 0 || th.dailyTransits === undefined ? (
                <Stat label="AIS" value={th.seaCount} />
              ) : (
                <Stat label="tàu/ng" value={th.dailyTransits} />
              )}
              <Stat label="Xung đột" value={th.conflictCount} />
              <Stat label="Mạng" value={th.cyberCount} />
            </div>
          </div>
        ))}
      </div>

      {(topChokepoints.length > 0 || activeDisruptions.length > 0) && (
        <div className="mt-2.5 border-t border-slate-800/85 pt-2">
          {activeDisruptions.length > 0 && (
            <div className="mb-1.5 flex flex-wrap gap-1.5">
              {activeDisruptions.map((d) => (
                <span
                  key={d.id}
                  title={d.severityText ?? d.eventName}
                  className={`inline-flex items-center gap-1 rounded border px-1.5 py-0.5 font-mono text-[11px] font-semibold ${
                    d.alertLevel === 'RED'
                      ? 'border-rose-500/50 bg-rose-500/18 text-rose-200'
                      : 'border-amber-500/45 bg-amber-500/18 text-amber-200'
                  }`}
                >
                  <Warning size={11} weight="fill" aria-hidden="true" className="shrink-0" />
                  <span>
                    {d.alertLevel === 'RED' ? 'Cảnh báo đỏ' : 'Cảnh báo cam'} · {d.eventName}
                  </span>
                </span>
              ))}
            </div>
          )}

          {topChokepoints.length > 0 && (
            <div className="grid grid-cols-1 gap-1.5 sm:grid-cols-2">
              {topChokepoints.map((cp) => {
                const deltaCls =
                  cp.transitDeltaPct === undefined
                    ? 'text-slate-400'
                    : cp.transitDeltaPct < -5
                      ? 'text-rose-300'
                      : cp.transitDeltaPct >= 0
                        ? 'text-emerald-300'
                        : 'text-amber-300';
                return (
                  <div
                    key={cp.portId}
                    className="flex items-center justify-between gap-1.5 rounded border border-slate-800/80 bg-slate-900/55 px-2 py-1 font-mono text-[11px] tabular-nums"
                  >
                    <span className="inline-flex min-w-0 items-center gap-1 truncate text-slate-200">
                      <Boat size={11} weight="duotone" aria-hidden="true" className="shrink-0 text-cyan-300" />
                      <span className="truncate font-semibold">{cp.nameVi}</span>
                    </span>
                    <span className="shrink-0 text-slate-300">
                      {cp.latestTotal} tàu/ngày · {cp.latestTanker} tàu dầu
                      {cp.transitDeltaPct !== undefined && (
                        <span className={`ml-1 font-bold ${deltaCls}`}>
                          ({cp.transitDeltaPct >= 0 ? '+' : ''}
                          {cp.transitDeltaPct.toFixed(1)}%)
                        </span>
                      )}
                    </span>
                  </div>
                );
              })}
            </div>
          )}
        </div>
      )}
    </section>
  );
}
