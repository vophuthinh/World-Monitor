import { GasPump } from '@phosphor-icons/react';
import type { MarketSnapshot } from '@shared/types';

export function VnFuelSection({ markets }: { markets: MarketSnapshot }) {
  const fuels = markets.vnFuel ?? [];
  if (fuels.length === 0) return null;

  const wti = markets.quotes.find((q) => q.symbol === 'WTI Crude');
  const brent = markets.quotes.find((q) => q.symbol === 'Brent Crude');
  const isRetained = fuels.some((f) => f.retained);

  return (
    <section className="space-y-2">
      <div className="flex flex-wrap items-center justify-between gap-1.5">
        <h2 className="flex items-center gap-1.5 text-[13px] font-semibold text-slate-100">
          <GasPump size={14} weight="duotone" className="shrink-0 text-cyan-400" />
          <span>Petrolimex bán lẻ (đ/lít)</span>
          {isRetained && <span className="font-mono text-[11px] font-normal text-amber-300">· dữ liệu lưu tạm</span>}
        </h2>
        <div className="flex flex-wrap items-center gap-2 font-mono text-xs tabular-nums">
          {wti && (
            <span className="text-slate-300">
              WTI: <strong className="text-slate-100">${wti.price.toFixed(2)}</strong>
              {wti.changePercent24h !== null && (
                <span className={wti.changePercent24h >= 0 ? 'text-emerald-400' : 'text-rose-400'}>
                  {' '}({wti.changePercent24h >= 0 ? '+' : ''}{wti.changePercent24h.toFixed(2)}%)
                </span>
              )}
            </span>
          )}
          {brent && (
            <span className="text-slate-300">
              Brent: <strong className="text-slate-100">${brent.price.toFixed(2)}</strong>
            </span>
          )}
        </div>
      </div>

      <div className="overflow-x-auto rounded-md border border-slate-800">
        <table className="w-full text-left font-mono text-xs">
          <thead className="bg-slate-900/85 text-[11px] text-slate-400">
            <tr>
              <th className="px-2 py-1.5 font-medium">Mặt hàng</th>
              <th className="px-2 py-1.5 text-right font-medium">Vùng 1</th>
              <th className="px-2 py-1.5 text-right font-medium">Vùng 2</th>
              <th className="px-2 py-1.5 text-right font-medium">Kỳ ĐH</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-slate-800/75 bg-slate-900/35">
            {fuels.map((f) => {
              const chg = f.changeVnd;
              return (
                <tr key={f.code} className="hover:bg-slate-800/45">
                  <td className="px-2 py-1.5 font-sans font-medium text-slate-100">{f.name}</td>
                  <td className="px-2 py-1.5 text-right font-semibold text-amber-200 tabular-nums">
                    {f.zone1Vnd.toLocaleString('vi-VN')}
                  </td>
                  <td className="px-2 py-1.5 text-right text-slate-300 tabular-nums">
                    {f.zone2Vnd ? f.zone2Vnd.toLocaleString('vi-VN') : '-'}
                  </td>
                  <td className="px-2 py-1.5 text-right tabular-nums">
                    {chg === undefined || chg === null ? (
                      <span className="text-slate-500">-</span>
                    ) : chg === 0 ? (
                      <span className="text-slate-400">0</span>
                    ) : (
                      <span className={chg > 0 ? 'text-rose-300' : 'text-emerald-300'}>
                        {chg > 0 ? `+${chg.toLocaleString('vi-VN')}` : chg.toLocaleString('vi-VN')}
                      </span>
                    )}
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>
      <p className="text-[11px] leading-snug text-slate-400">
        Tham khảo từ bảng niêm yết công khai ({fuels[0]?.source}); mức tăng giá kỳ điều hành tô đỏ theo hướng áp lực chi phí đầu vào / CPI.
      </p>
    </section>
  );
}
