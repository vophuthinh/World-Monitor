import type { MarketQuote } from '@shared/types';

export function FxRatesSection({ fxQuotes }: {
  fxQuotes: MarketQuote[];
}) {
  return (
    <section>
      <h2 className="text-[13px] font-semibold text-slate-100">
        Tỷ giá ngoại hối
      </h2>
      <div className="mt-2 grid grid-cols-2 gap-2">
        {fxQuotes.map((fx) => {
          const isVnd = fx.symbol === 'USD/VND';
          return (
            <div
              key={fx.symbol}
              className={`min-w-0 rounded-md border px-2.5 py-2 ${
                isVnd
                  ? 'border-cyan-500/40 bg-cyan-500/10'
                  : 'border-slate-800 bg-slate-900/70'
              }`}
            >
              <div className="flex items-center justify-between gap-1">
                <span
                  className={`font-mono text-xs font-semibold ${
                    isVnd ? 'text-cyan-200' : 'text-slate-200'
                  }`}
                >
                  {fx.symbol}
                </span>
                {isVnd && (
                  <span className="rounded bg-cyan-500/20 px-1 py-0.2 font-mono text-[10px] font-bold text-cyan-200">
                    VN
                  </span>
                )}
              </div>
              <div className="mt-0.5 font-mono text-sm font-bold text-slate-100 tabular-nums">
                {fx.price.toLocaleString('en-US', {
                  maximumFractionDigits: isVnd ? 0 : 4,
                })}
              </div>
              {fx.changePercent24h != null && (
                <div className={`font-mono text-xs tabular-nums ${fx.changePercent24h >= 0 ? 'text-emerald-400' : 'text-rose-400'}`}>
                  {fx.changePercent24h >= 0 ? '+' : ''}{fx.changePercent24h.toFixed(2)}% trong phiên
                </div>
              )}
              <div className="mt-0.5 truncate text-[11px] text-slate-400">{fx.name}{fx.retained ? ' · dữ liệu cũ' : ''}</div>
              <div className="truncate text-[11px] text-slate-400">
                Giá lúc: {fx.observedAt ? new Date(fx.observedAt).toLocaleString('vi-VN') : 'không rõ'}
              </div>
            </div>
          );
        })}
      </div>
    </section>
  );
}
