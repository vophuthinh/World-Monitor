import { MiniSparkline } from '../shared';
import type { MarketSnapshot, Vn30StockQuote } from '@shared/types';

function renderCard(st: Vn30StockQuote, onPickSymbol?: (symbol: string) => void) {
  const up = st.changePercent != null && st.changePercent >= 0;
  return (
    <button
      key={st.symbol}
      type="button"
      onClick={() => onPickSymbol?.(st.symbol)}
      title={`Bấm để xem biểu đồ nến & RSI của ${st.symbol}`}
      className="flex min-w-0 w-full items-center justify-between gap-2 rounded-md border border-slate-800 bg-slate-900/70 px-2.5 py-2 text-left transition hover:border-cyan-400/55"
    >
      <div className="min-w-0">
        <div className="flex items-center gap-1.5">
          <span className="font-mono text-[13px] font-bold text-slate-100">{st.symbol}</span>
          <span className="truncate text-[11px] text-slate-400">{st.sector}</span>
        </div>
        <div className="mt-0.5">
          <MiniSparkline values={st.sparkline} positive={up} />
        </div>
        <div className="mt-0.5 truncate text-[11px] text-slate-400">
          Phiên: {st.observedAt ? new Date(st.observedAt).toLocaleDateString('vi-VN', { timeZone: 'UTC' }) : 'không rõ'}
          {st.retained && <span className="text-amber-300"> · Giữ lại</span>}
        </div>
      </div>
      <div className="shrink-0 text-right font-mono tabular-nums">
        <div className="text-[13px] font-semibold text-slate-100">
          {(st.closeThousandVnd ?? st.priceThousandVnd).toFixed(2)}
        </div>
        <div
          className={`text-xs font-semibold ${
            st.changePercent == null ? 'text-slate-400' : up ? 'text-emerald-400' : 'text-rose-400'
          }`}
        >
          {st.changePercent == null ? 'không rõ' : `${up ? '+' : ''}${st.changePercent.toFixed(2)}%`}
        </div>
      </div>
    </button>
  );
}

export function Vn30Section({
  markets,
  onPickSymbol,
}: {
  markets: MarketSnapshot;
  onPickSymbol?: (symbol: string) => void;
}) {
  if (!(markets.vn30 && markets.vn30.length > 0)) return null;
  // Live label only while ticks are recent (the feed stops after the close).
  const latest = Math.max(0, ...markets.vn30.map((s) => s.liveAt ?? 0));
  const liveAt = Date.now() - latest < 60_000 ? latest : 0;
  return (
    <section>
      <div className="flex flex-wrap items-center justify-between gap-1.5">
        <h2 className="text-[13px] font-semibold text-slate-100">
          Rổ cổ phiếu VN30 <span className="font-normal text-xs text-slate-400">(HOSE · nghìn ₫)</span>
        </h2>
        <span className="font-mono text-[11px] text-slate-400">
          {liveAt > 0 ? `Trong phiên · ${new Date(liveAt).toLocaleTimeString('vi-VN')}` : 'Sparkline 10 phiên'}
        </span>
      </div>
      <div className="mt-2 grid grid-cols-2 gap-1.5">
        {markets.vn30.slice(0, 10).map((st) => renderCard(st, onPickSymbol))}
      </div>
      {markets.vn30.length > 10 && (
        <details className="mt-2">
          <summary className="cursor-pointer text-xs font-medium text-cyan-300">Xem thêm {markets.vn30.length - 10} mã VN30</summary>
          <div className="mt-2 grid grid-cols-2 gap-1.5">
            {markets.vn30.slice(10).map((st) => renderCard(st, onPickSymbol))}
          </div>
        </details>
      )}
    </section>
  );
}
