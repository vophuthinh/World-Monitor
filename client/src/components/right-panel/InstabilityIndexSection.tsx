import { CII_BAND_STYLE, LEVEL_LABEL_VI } from './shared';
import type { computeCountryInstabilityScores } from '@shared/intelligence';

export function InstabilityIndexSection({ ciiScores }: {
  ciiScores: ReturnType<typeof computeCountryInstabilityScores>;
}) {
  return (
    <section className="rounded-lg border border-slate-800 bg-[#0a1220] p-3">
      <div className="flex items-center justify-between">
        <h2 className="text-[17px] font-semibold text-slate-100">
          Mức bất ổn từng quốc gia (CII, thang 100)
        </h2>
        <span className="font-mono text-xs text-slate-400">
          0 = Ổn định · 100 = Xung đột
        </span>
      </div>
      <div className="mt-2 divide-y divide-slate-800/80 rounded-md border border-slate-800/80 bg-slate-900/70">
        {ciiScores.map((row) => {
          const style = CII_BAND_STYLE[row.band];
          return (
            <div
              key={row.code}
              className={`flex w-full items-center justify-between gap-2 px-2.5 py-2 text-left ${
                row.isVietnam ? 'bg-emerald-500/8' : ''
              }`}
            >
              <div className="min-w-0 flex-1">
                <div className="flex items-center gap-1.5">
                  <span className="text-[13px] font-semibold text-slate-100">{row.name}</span>
                  <span className="font-mono text-xs text-slate-500">{row.code}</span>
                </div>
                <div className="mt-1 h-1.5 w-full overflow-hidden rounded-full bg-slate-800">
                  <div
                    className="h-full rounded-full transition-all duration-500"
                    style={{ width: `${row.score}%`, backgroundColor: style.bar }}
                  />
                </div>
              </div>
              <div className="shrink-0 text-right font-mono tabular-nums">
                <div className="text-[13px] font-bold text-slate-100">{row.score}/100</div>
                <span
                  className={`inline-block rounded border px-1 py-0.5 text-xs font-semibold ${style.badge}`}
                >
                  {row.isVietnam && row.band === 'LOW' ? 'ỔN ĐỊNH' : LEVEL_LABEL_VI[row.band]}
                </span>
              </div>
            </div>
          );
        })}
      </div>
    </section>
  );
}
