import { Coins, Flame } from '@phosphor-icons/react';
import type { CryptoDerivativesSnapshot } from '@shared/types';

export function CryptoDerivativesSection({
  derivatives,
}: {
  derivatives: CryptoDerivativesSnapshot;
}) {
  const { contracts, stablecoinSupply, retained } = derivatives;

  return (
    <section className="space-y-2">
      {stablecoinSupply && (
        <div className="rounded-md border border-slate-800 bg-slate-900/70 p-2.5">
          <div className="flex flex-wrap items-center justify-between gap-1 font-mono text-xs">
            <span className="inline-flex items-center gap-1 font-semibold text-cyan-300">
              <Coins size={13} weight="duotone" />
              THANH KHOẢN STABLECOIN TOÀN CẦU (DEFILLAMA)
              {retained && <span className="text-amber-300">· lưu tạm</span>}
            </span>
            <span className="font-bold text-slate-100 tabular-nums">
              ${stablecoinSupply.totalSupplyBillionUsd.toFixed(2)}B
            </span>
          </div>
          <div className="mt-1 flex flex-wrap gap-x-4 gap-y-0.5 font-mono text-xs text-slate-400 tabular-nums">
            {stablecoinSupply.change7dBillionUsd !== undefined && (
              <span>
                Đúc/rút 7N:{' '}
                <strong
                  className={
                    stablecoinSupply.change7dBillionUsd >= 0 ? 'text-emerald-300' : 'text-rose-300'
                  }
                >
                  {stablecoinSupply.change7dBillionUsd >= 0 ? '+' : ''}
                  {stablecoinSupply.change7dBillionUsd.toFixed(2)}B$ (
                  {stablecoinSupply.change7dPct !== undefined
                    ? `${stablecoinSupply.change7dPct >= 0 ? '+' : ''}${stablecoinSupply.change7dPct.toFixed(2)}%`
                    : ''}
                  )
                </strong>
              </span>
            )}
            {stablecoinSupply.change30dBillionUsd !== undefined && (
              <span>
                30N:{' '}
                <strong
                  className={
                    stablecoinSupply.change30dBillionUsd >= 0 ? 'text-emerald-300' : 'text-rose-300'
                  }
                >
                  {stablecoinSupply.change30dBillionUsd >= 0 ? '+' : ''}
                  {stablecoinSupply.change30dBillionUsd.toFixed(2)}B$ (
                  {stablecoinSupply.change30dPct !== undefined
                    ? `${stablecoinSupply.change30dPct >= 0 ? '+' : ''}${stablecoinSupply.change30dPct.toFixed(2)}%`
                    : ''}
                  )
                </strong>
              </span>
            )}
          </div>
        </div>
      )}

      {contracts.length > 0 && (
        <div className="overflow-x-auto rounded-md border border-slate-800">
          <div className="flex items-center justify-between bg-slate-900/90 px-2.5 py-1.5 font-mono text-xs text-slate-300">
            <span className="inline-flex items-center gap-1 font-semibold text-slate-200">
              <Flame size={12} weight="duotone" className="text-amber-400" />
              Phái sinh Perpetual (Binance USDⓈ-M)
            </span>
            <span className="text-slate-400">Phí funding · Vị thế mở · Long/Short</span>
          </div>
          <table className="w-full text-left font-mono text-xs">
            <thead className="border-t border-slate-800 bg-slate-900/75 text-xs text-slate-400">
              <tr>
                <th className="px-2 py-1 font-medium">HĐ</th>
                <th className="px-1.5 py-1 text-right font-medium">Mức trả/nhận 8h</th>
                <th className="px-1.5 py-1 text-right font-medium">Giá trị vị thế mở</th>
                <th className="px-2 py-1 text-right font-medium">Long/Short</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-800/75 bg-slate-900/35">
              {contracts.map((c) => {
                const overheatedLong = c.fundingAnnualizedPct >= 25;
                const negativeFunding = c.fundingRate8hPct < 0;
                return (
                  <tr key={c.symbol} className="hover:bg-slate-800/45">
                    <td className="px-2 py-1.5 font-bold text-slate-100">{c.symbol}</td>
                    <td
                      className={`px-1.5 py-1.5 text-right tabular-nums ${
                        overheatedLong
                          ? 'font-bold text-rose-300'
                          : negativeFunding
                            ? 'font-semibold text-cyan-300'
                            : 'text-emerald-300'
                      }`}
                    >
                      <div>
                        {c.fundingRate8hPct >= 0 ? '+' : ''}
                        {c.fundingRate8hPct.toFixed(4)}%
                      </div>
                      <div className="text-xs text-slate-400">
                        Năm {c.fundingAnnualizedPct >= 0 ? '+' : ''}
                        {c.fundingAnnualizedPct.toFixed(1)}%
                      </div>
                    </td>
                    <td className="px-1.5 py-1.5 text-right text-slate-200 tabular-nums">
                      {c.openInterestBillionUsd !== undefined
                        ? `$${c.openInterestBillionUsd.toFixed(2)}B`
                        : '-'}
                    </td>
                    <td className="px-2 py-1.5 text-right text-slate-300 tabular-nums">
                      {c.longShortAccountRatio !== undefined
                        ? `${c.longShortAccountRatio.toFixed(2)}x${c.longAccountPct !== undefined ? ` (${c.longAccountPct}% L)` : ''}`
                        : '-'}
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      )}
    </section>
  );
}
