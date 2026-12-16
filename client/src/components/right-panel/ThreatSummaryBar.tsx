import { Translate } from '@phosphor-icons/react';
import type { GeoPointFeature } from '@shared/types';

export function ThreatSummaryBar({ vessels, cyberThreats, translateVi, onToggleTranslateVi }: {
  vessels: GeoPointFeature[];
  cyberThreats: GeoPointFeature[];
  translateVi: boolean;
  onToggleTranslateVi: () => void;
}) {
  return (
    <div className="rounded-lg border border-slate-800 bg-[#0a1220] px-3 py-2.5">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <span className="font-mono text-xs tabular-nums text-slate-400">
          C2/APT <strong className="text-slate-200">{cyberThreats.length}</strong> · AIS{' '}
          <strong className="text-emerald-300">{vessels.length}</strong>
        </span>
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
    </div>
  );
}
