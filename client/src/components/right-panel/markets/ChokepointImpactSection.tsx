import { Anchor, Boat, Flame, Warning } from '@phosphor-icons/react';
import type { evaluateChokepointMarketImpacts } from '@shared/catalysts-and-chokepoints';
import type { PortWatchDisruptionItem } from '@shared/types';

function selectActiveDisruptions(
  disruptions: readonly PortWatchDisruptionItem[] | undefined,
): PortWatchDisruptionItem[] {
  if (!disruptions?.length) return [];
  const cutoff = Date.now() - 45 * 86_400_000;
  return disruptions
    .filter(
      (d) =>
        (d.alertLevel === 'RED' || d.alertLevel === 'ORANGE') &&
        (d.toDate === null || d.toDate >= cutoff || d.fromDate >= cutoff),
    )
    .slice(0, 3);
}

export function ChokepointImpactSection({
  chokepointImpacts,
  disruptions,
  embedded = false,
}: {
  chokepointImpacts: ReturnType<typeof evaluateChokepointMarketImpacts>;
  disruptions?: readonly PortWatchDisruptionItem[];
  embedded?: boolean;
}) {
  if (!(chokepointImpacts.length > 0)) return null;
  const activeDisruptions = selectActiveDisruptions(disruptions);

  const content = (
    <>
      {!embedded && (
        <div className="mb-2 flex items-center justify-between gap-2">
          <h2 className="flex items-center gap-1.5 font-mono text-sm font-semibold tracking-wider text-slate-200">
            <Anchor size={13} weight="duotone" className="shrink-0 text-cyan-400" />
            <span>Eo biển tắc thì hàng hóa, cổ phiếu nào bị ảnh hưởng</span>
          </h2>
          <span className="font-mono text-xs text-slate-400">IMF PortWatch · AIS · GDELT · Polymarket</span>
        </div>
      )}

      {activeDisruptions.length > 0 && (
        <div className="mb-2 flex flex-wrap gap-1.5">
          {activeDisruptions.map((d) => {
            const badgeCls =
              d.alertLevel === 'RED'
                ? 'border-rose-500/50 bg-rose-500/18 text-rose-200'
                : 'border-amber-500/45 bg-amber-500/18 text-amber-200';
            return (
              <span
                key={d.id}
                title={d.severityText ?? d.eventName}
                className={`inline-flex items-center gap-1 rounded border px-1.5 py-0.5 font-mono text-[11px] font-semibold ${badgeCls}`}
              >
                <Warning size={11} weight="fill" aria-hidden="true" className="shrink-0" />
                <span>
                  {d.alertLevel === 'RED' ? 'Cảnh báo đỏ' : 'Cảnh báo cam'} · {d.eventName}
                  {d.affectedPorts > 0 ? ` (${d.affectedPorts} cảng)` : ''}
                </span>
              </span>
            );
          })}
        </div>
      )}

      <div className="space-y-1.5">
        {chokepointImpacts.slice(0, 5).map((cp) => {
          const statusCls =
            cp.status === 'critical'
              ? 'border-rose-500/50 bg-rose-500/20 text-rose-200'
              : cp.status === 'elevated'
                ? 'border-amber-500/45 bg-amber-500/18 text-amber-200'
                : 'border-emerald-500/40 bg-emerald-500/15 text-emerald-300';
          const deltaCls =
            cp.transitDeltaPct === undefined
              ? ''
              : cp.transitDeltaPct < -5
                ? 'border-rose-500/45 bg-rose-500/15 text-rose-200'
                : cp.transitDeltaPct >= 0
                  ? 'border-emerald-500/40 bg-emerald-500/12 text-emerald-300'
                  : 'border-amber-500/40 bg-amber-500/12 text-amber-200';

          return (
            <div
              key={cp.id}
              className="rounded-md border border-slate-800 bg-slate-900/70 px-2.5 py-2"
            >
              <div className="flex items-center justify-between gap-2">
                <div className="flex min-w-0 items-center gap-1.5">
                  <span className="truncate text-xs font-semibold text-slate-100">
                    {cp.name}
                  </span>
                </div>
                <span
                  className={`shrink-0 rounded border px-1.5 py-0.5 font-mono text-xs font-bold tabular-nums ${statusCls}`}
                >
                  {cp.statusLabel} · {cp.disruptionScore}
                </span>
              </div>

              <div className="mt-1 flex flex-wrap items-center gap-2 font-mono text-xs text-slate-400 tabular-nums">
                <span className="inline-flex items-center gap-1">
                  <Boat size={12} weight="duotone" aria-hidden="true" className="shrink-0 text-cyan-300" />
                  {cp.dailyTransits !== undefined ? (
                    <span className="text-slate-200">
                      {cp.dailyTransits} tàu/ngày
                      {cp.dailyTankers !== undefined ? ` · ${cp.dailyTankers} tàu dầu` : ''}
                      {cp.seaCount > 0 ? ` (AIS live: ${cp.seaCount})` : ''}
                    </span>
                  ) : (
                    <span>Tàu AIS: {cp.seaCount}</span>
                  )}
                </span>
                {cp.transitDeltaPct !== undefined && (
                  <span className={`rounded border px-1 py-px text-[11px] font-semibold ${deltaCls}`}>
                    Δ 7N/30N {cp.transitDeltaPct >= 0 ? '+' : ''}
                    {cp.transitDeltaPct.toFixed(1)}%
                  </span>
                )}
                {cp.capeRerouteDeltaPct !== undefined && cp.capeRerouteDeltaPct > 10 && (
                  <span className="rounded border border-amber-500/45 bg-amber-500/15 px-1 py-px text-[11px] font-semibold text-amber-200">
                    Mũi Hảo Vọng +{cp.capeRerouteDeltaPct.toFixed(1)}%
                  </span>
                )}
                <span className="inline-flex items-center gap-1">
                  <Flame size={12} weight="duotone" aria-hidden="true" className="shrink-0 text-amber-400" />
                  <span>Xung đột: {cp.conflictCount}</span>
                </span>
                {cp.polymarketNote && (
                  <span className="font-semibold text-amber-300">{cp.polymarketNote}</span>
                )}
              </div>

              <div className="mt-1 text-xs leading-snug text-slate-300">
                • {cp.commodityImpact}
              </div>
              <div className="mt-0.5 font-mono text-xs font-medium text-emerald-300">
                → {cp.vnStockImpact}
              </div>
            </div>
          );
        })}
      </div>
    </>
  );

  if (embedded) return <div>{content}</div>;

  return (
    <section className="rounded-lg border border-slate-800 bg-[#0a1220] p-3">
      {content}
    </section>
  );
}
