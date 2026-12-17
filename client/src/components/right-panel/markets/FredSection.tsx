import { MiniSparkline } from '../shared';
import type { MarketSnapshot } from '@shared/types';
import { isUsableFredObservation } from '@shared/macro/observation-freshness';

export function FredSection({ markets }: {
  markets: MarketSnapshot;
}) {
  if (!(markets.fred && markets.fred.length > 0)) return null;
  const displayed = markets.fred.filter(
    (fm) => isUsableFredObservation(fm, Date.now()) &&
      (fm.pillar === 'market' || fm.id === 'FEDFUNDS' || fm.id === 'T10Y2Y' || fm.id === 'SOFR'),
  );
  if (displayed.length === 0) return null;
  const anyRetained = displayed.some((fm) => fm.retained);
  const distinctSources = [...new Set(displayed.map((fm) => fm.source ?? 'FRED'))];
  const providerSummary =
    distinctSources.length === 1 && distinctSources[0] === 'FRED'
      ? 'St. Louis Fed'
      : distinctSources.join(' · ');
  return (
    <section>
      <div className="flex flex-wrap items-center justify-between gap-1.5">
        <h2 className="text-[17px] font-semibold text-slate-100">
          Lãi suất Fed, lợi suất TP Mỹ &amp; VIX <span className="font-normal text-xs text-slate-400">(FRED)</span>
        </h2>
        <span
          className={`font-mono text-xs ${anyRetained ? 'text-amber-300' : 'text-slate-400'}`}
        >
          {anyRetained ? `${providerSummary} · Có số giữ lại` : providerSummary}
        </span>
      </div>
      <div className="mt-2 grid grid-cols-2 gap-2">
        {displayed.map((fm) => {
          const up = fm.change >= 0;
          return (
            <div
              key={fm.id}
              className={`min-w-0 rounded-md border px-2.5 py-2 ${
                fm.alertBadge
                  ? 'border-rose-500/45 bg-rose-950/25'
                  : fm.retained
                    ? 'border-amber-500/35 bg-slate-900/70'
                    : 'border-slate-800 bg-slate-900/70'
              }`}
            >
              <div className="flex items-center justify-between gap-1">
                <span className="truncate font-mono text-xs font-bold text-slate-200">
                  {fm.label}
                </span>
                <span className="shrink-0 font-mono text-[13px] font-bold text-cyan-300 tabular-nums">
                  {fm.value.toFixed(2)}
                  {fm.unit === '%' ? '%' : ''}
                </span>
              </div>
              <div className="mt-0.5 truncate text-xs text-slate-400">{fm.subtitle}</div>
              <div className="mt-0.5 flex items-center justify-between gap-1 font-mono text-xs text-slate-400">
                <span className="truncate">
                  Kỳ: {fm.date}
                  {fm.source && fm.source !== 'FRED' ? ` · ${fm.source}` : ''}
                </span>
                {fm.retained ? (
                  <span
                    title="Chuỗi này không cập nhật được ở lần quét gần nhất; đang hiển thị số giữ lại từ cache"
                    className="shrink-0 rounded border border-amber-500/45 bg-amber-500/15 px-1 text-amber-200"
                  >
                    Giữ lại
                  </span>
                ) : (
                  <span className="shrink-0 text-emerald-400">Trong kỳ</span>
                )}
              </div>
              <div className="mt-1 flex items-center justify-between gap-1">
                <MiniSparkline values={fm.sparkline} positive={up} />
                <span
                  className={`font-mono text-xs font-semibold tabular-nums ${
                    up ? 'text-emerald-400' : 'text-rose-400'
                  }`}
                >
                  {up ? '+' : ''}
                  {fm.change.toFixed(2)}
                </span>
              </div>
              {fm.alertBadge && (
                <div className="mt-1 rounded border border-rose-500/45 bg-rose-500/20 px-1.5 py-0.5 text-center font-mono text-xs font-bold text-rose-200">
                  {fm.alertBadge}
                </div>
              )}
            </div>
          );
        })}
      </div>
    </section>
  );
}
