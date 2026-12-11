import { Gauge, Translate } from '@phosphor-icons/react';
import type { GeoPointFeature } from '@shared/types';
import type { computeGlobalThreatLevel } from '@shared/intelligence';

export function ThreatSummaryBar({ globalThreat, vessels, cyberThreats, translateVi, onToggleTranslateVi }: {
  globalThreat: ReturnType<typeof computeGlobalThreatLevel>;
  vessels: GeoPointFeature[];
  cyberThreats: GeoPointFeature[];
  translateVi: boolean;
  onToggleTranslateVi: () => void;
}) {
  return (
    <div className="rounded-lg border border-slate-800 bg-[#0a1220] px-3 py-2.5">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex flex-wrap items-center gap-2 font-mono text-xs tabular-nums">
          <span
            title={globalThreat.summary}
            className={`inline-flex items-center gap-1 rounded border px-1.5 py-0.5 text-xs font-bold ${
              globalThreat.defcon <= 2
                ? 'border-rose-500/55 bg-rose-500/20 text-rose-200'
                : globalThreat.defcon === 3
                  ? 'border-amber-500/50 bg-amber-500/20 text-amber-200'
                  : 'border-emerald-500/45 bg-emerald-500/15 text-emerald-200'
            }`}
          >
            <Gauge size={11} weight="fill" />
            DEFCON {globalThreat.defcon} · {globalThreat.score}/100
          </span>
          <span className="text-slate-400">
            C2/APT <strong className="text-slate-200">{cyberThreats.length}</strong> · AIS{' '}
            <strong className="text-emerald-300">{vessels.length}</strong>
          </span>
        </div>
        <button
          type="button"
          onClick={onToggleTranslateVi}
          aria-pressed={translateVi}
          className={`inline-flex items-center gap-1 rounded border px-2 py-0.5 font-mono text-xs font-semibold transition ${
            translateVi
              ? 'border-cyan-500/50 bg-cyan-500/15 text-cyan-200'
              : 'border-slate-800 bg-slate-900/75 text-slate-400 hover:text-slate-200'
          }`}
        >
          <Translate size={11} weight="bold" />
          <span>{translateVi ? 'VI: BẬT' : 'VI: TẮT'}</span>
        </button>
      </div>
      <p className="mt-2 max-w-none border-t border-slate-800/80 pt-2 text-[11px] leading-snug text-slate-400">
        Điểm DEFCON tính theo lượng tín hiệu thu được trong 24 giờ, không phải mức cảnh báo chính thức.
      </p>
    </div>
  );
}
