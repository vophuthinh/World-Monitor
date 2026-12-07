import { Anchor, Boat, Crosshair, Flame } from '@phosphor-icons/react';
import type { evaluateChokepointMarketImpacts } from '@shared/catalysts-and-chokepoints';

export function ChokepointImpactSection({
  chokepointImpacts,
  onFlyToLocation,
  embedded = false,
}: {
  chokepointImpacts: ReturnType<typeof evaluateChokepointMarketImpacts>;
  onFlyToLocation: (lat: number, lon: number, zoom?: number) => void;
  embedded?: boolean;
}) {
  if (!(chokepointImpacts.length > 0)) return null;

  const content = (
    <>
      {!embedded && (
        <div className="mb-2 flex items-center justify-between gap-2">
          <h2 className="flex items-center gap-1.5 font-mono text-xs font-semibold tracking-wider text-slate-200">
            <Anchor size={13} weight="duotone" className="shrink-0 text-cyan-400" />
            <span>ĐIỂM NGHẼN EO BIỂN · HÀNG HÓA &amp; CỔ PHIẾU</span>
          </h2>
          <span className="font-mono text-[11px] text-slate-400">AIS · GDELT · Polymarket</span>
        </div>
      )}

      <div className="space-y-1.5">
        {chokepointImpacts.slice(0, 4).map((cp) => {
          const statusCls =
            cp.status === 'critical'
              ? 'border-rose-500/50 bg-rose-500/20 text-rose-200'
              : cp.status === 'elevated'
                ? 'border-amber-500/45 bg-amber-500/18 text-amber-200'
                : 'border-emerald-500/40 bg-emerald-500/15 text-emerald-300';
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
                  <button
                    type="button"
                    onClick={() => onFlyToLocation(cp.lat, cp.lon, cp.zoom)}
                    title={`Bay tới ${cp.name} trên bản đồ`}
                    className="inline-flex shrink-0 items-center gap-1 rounded border border-cyan-500/35 bg-cyan-500/10 px-1.5 py-0.5 font-mono text-[11px] text-cyan-300 transition hover:bg-cyan-500/20"
                  >
                    <Crosshair size={10} />
                    <span>Bản đồ</span>
                  </button>
                </div>
                <span
                  className={`shrink-0 rounded border px-1.5 py-0.2 font-mono text-[11px] font-bold tabular-nums ${statusCls}`}
                >
                  {cp.statusLabel} · {cp.disruptionScore}
                </span>
              </div>

              <div className="mt-1 flex flex-wrap items-center gap-2.5 font-mono text-[11px] text-slate-400 tabular-nums">
                <span className="inline-flex items-center gap-1">
                  <Boat size={12} weight="duotone" aria-hidden="true" className="shrink-0 text-cyan-300" />
                  <span>Tàu AIS: {cp.seaCount}</span>
                </span>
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
              <div className="mt-0.5 font-mono text-[11px] font-medium text-emerald-300">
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
