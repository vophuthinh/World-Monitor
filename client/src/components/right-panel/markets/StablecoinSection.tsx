import type { CryptoQuote } from '@shared/types';

export function StablecoinSection({ stablecoins }: {
  stablecoins: CryptoQuote[];
}) {
  if (!(stablecoins.length > 0)) return null;
  return (
    <section>
      <h2 className="text-[13px] font-semibold text-slate-100">
        Giám sát neo giá Stablecoin <span className="font-normal text-xs text-slate-400">(Peg 1.00 USD)</span>
      </h2>
      <div className="mt-2 grid grid-cols-2 gap-2">
        {stablecoins.map((sc) => {
          const dev = Math.abs(sc.priceUsd - 1.0);
          const onPeg = dev < 0.005;
          return (
            <div
              key={sc.id}
              className="flex min-w-0 items-center justify-between gap-1.5 rounded-md border border-slate-800 bg-slate-900/70 px-2.5 py-2 font-mono"
            >
              <div className="min-w-0">
                <div className="text-[13px] font-bold text-slate-100">{sc.symbol}</div>
                <div className="text-xs text-slate-400 tabular-nums">${sc.priceUsd.toFixed(4)}</div>
                {sc.retained && <div className="text-[11px] text-amber-300">dữ liệu cũ</div>}
              </div>
              <span
                className={`shrink-0 rounded border px-1.5 py-0.5 text-[11px] font-bold ${
                  onPeg
                    ? 'border-emerald-500/40 bg-emerald-500/15 text-emerald-300'
                    : 'border-rose-500/50 bg-rose-500/20 text-rose-200'
                }`}
              >
                {onPeg ? 'ON PEG' : 'DEPEG'}
              </span>
            </div>
          );
        })}
      </div>
    </section>
  );
}
