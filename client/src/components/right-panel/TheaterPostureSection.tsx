import { POSTURE_BADGE } from './shared';
import type { computeTheaterPostures } from '@shared/intelligence';

export function TheaterPostureSection({ theaterPostures }: {
  theaterPostures: ReturnType<typeof computeTheaterPostures>;
}) {
  return (
    <section className="rounded-lg border border-slate-800 bg-[#0a1220] p-3">
      <div className="flex items-center justify-between">
        <h2 className="text-[13px] font-semibold text-slate-100">
          Hành lang chiến lược
        </h2>
      </div>
      <div className="mt-2 grid grid-cols-2 gap-2">
        {theaterPostures.map((th) => (
          <div key={th.id} className="rounded-md border border-slate-800/80 bg-slate-900/70 p-2.5 text-left">
            <div className="flex items-center justify-between gap-1">
              <span className="truncate text-xs font-semibold text-slate-100">{th.name}</span>
              <span
                className={`shrink-0 rounded border px-1 py-0.5 font-mono text-[11px] font-bold ${POSTURE_BADGE[th.posture]}`}
              >
                {th.posture}
              </span>
            </div>
            <div className="mt-1.5 flex items-center justify-between font-mono text-[11px] text-slate-400 tabular-nums">
              <span>AIS {th.seaCount}</span>
              <span>GEO {th.conflictCount}</span>
              <span className="text-slate-300">CYB {th.cyberCount}</span>
            </div>
          </div>
        ))}
      </div>
    </section>
  );
}
