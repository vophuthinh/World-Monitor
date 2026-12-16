import { POSTURE_BADGE } from './shared';
import type { PostureLevel } from '@shared/intelligence';

const RAIL: Record<PostureLevel, string> = { CRITICAL: 'bg-rose-500', ELEVATED: 'bg-amber-400', NORMAL: 'bg-emerald-500' };

function Stat({ label, value }: { label: string; value: number }) {
  return (
    <div className="flex items-baseline gap-1">
      <span className={`text-base font-bold tabular-nums ${value > 0 ? 'text-slate-100' : 'text-slate-500'}`}>{value}</span>
      <span className="text-xs text-slate-400">{label}</span>
    </div>
  );
}
import type { computeTheaterPostures } from '@shared/intelligence';

export function TheaterPostureSection({ theaterPostures }: {
  theaterPostures: ReturnType<typeof computeTheaterPostures>;
}) {
  return (
    <section className="rounded-lg border border-slate-800 bg-[#0a1220] p-3">
      <div className="flex items-center justify-between">
        <h2 className="sec-title flex items-center gap-1.5 text-[17px] font-semibold text-slate-100">
          Hành lang chiến lược
        </h2>
      </div>
      <div className="mt-2 grid grid-cols-2 gap-2">
        {theaterPostures.map((th) => (
          <div key={th.id} className="relative overflow-hidden rounded-md border border-slate-800/80 bg-slate-900/70 py-2.5 pr-2.5 pl-4 text-left">
            <span aria-hidden className={`absolute inset-y-0 left-0 w-1 ${RAIL[th.posture]}`} />
            <div className="flex items-center justify-between gap-1">
              <span className="truncate text-xs font-semibold text-slate-100">{th.name}</span>
              <span className={`shrink-0 rounded border px-1 py-0.5 font-mono text-xs font-bold ${POSTURE_BADGE[th.posture]}`}>{th.posture}</span>
            </div>
            <div className="mt-1.5 flex items-center justify-between font-mono tabular-nums">
              <Stat label="AIS" value={th.seaCount} />
              <Stat label="GEO" value={th.conflictCount} />
              <Stat label="CYB" value={th.cyberCount} />
            </div>
          </div>
        ))}
      </div>
    </section>
  );
}
