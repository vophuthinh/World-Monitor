import { formatCompactUsd } from '../shared';
import type { MarketSnapshot } from '@shared/types';
import { usableWorldBankIndicators } from '@shared/macro/observation-freshness';

export function WorldBankSection({ markets }: {
  markets: MarketSnapshot;
}) {
  const rows = usableWorldBankIndicators(markets.macro, Date.now());
  const anyRetained = rows.some((r) => r.retained);
  return (
    <section>
      <div className="flex items-center justify-between gap-2">
        <h2 className="text-[13px] font-semibold text-slate-100">
          Vĩ mô 8 nền kinh tế <span className="font-normal text-xs text-slate-400">(World Bank)</span>
        </h2>
        <span className={`font-mono text-[11px] ${anyRetained ? 'text-amber-300' : 'text-slate-400'}`}>
          {anyRetained ? 'Giữ từ cache' : 'Chu kỳ năm'}
        </span>
      </div>
      <div className="mt-2 overflow-x-auto rounded-md border border-slate-800">
        <table className="w-full border-collapse text-left text-xs">
          <thead>
            <tr className="border-b border-slate-800 bg-slate-900/85 font-mono text-[11px] text-slate-400">
              <th className="px-2 py-1.5 font-medium">Quốc gia</th>
              <th className="px-1.5 py-1.5 text-right font-medium">GDP</th>
              <th className="px-1.5 py-1.5 text-right font-medium">CPI</th>
              <th className="px-1.5 py-1.5 text-right font-medium">TN</th>
              <th className="px-2 py-1.5 text-right font-medium">Quy mô</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-slate-800/75 bg-slate-900/35 font-mono text-xs tabular-nums">
            {rows.map((row) => (
              <tr
                key={row.countryCode}
                className={row.isVietnam ? 'bg-cyan-500/10 text-slate-100' : 'text-slate-200 hover:bg-slate-800/45'}
              >
                <td className="px-2 py-1.5 font-sans">
                  <div>
                    <span className="font-semibold">{row.countryName}</span>
                    <span className="ml-1 font-mono text-[11px] text-slate-400">
                      {row.countryCode}
                    </span>
                  </div>
                  {row.manufacturingGrowthPct !== null &&
                    row.manufacturingGrowthPct !== undefined && (
                      <div className="font-mono text-[11px] text-slate-400">
                        Chế tạo: {row.manufacturingGrowthPct >= 0 ? '+' : ''}
                        {row.manufacturingGrowthPct.toFixed(1)}%
                        {row.fdiPctGdp !== null && row.fdiPctGdp !== undefined
                          ? ` · FDI ${row.fdiPctGdp.toFixed(1)}%`
                          : ''}
                      </div>
                    )}
                </td>
                <td
                  className={`px-1.5 py-1.5 text-right font-semibold ${
                    (row.gdpGrowthPct ?? 0) >= 5
                      ? 'text-emerald-400'
                      : (row.gdpGrowthPct ?? 0) < 0
                        ? 'text-rose-400'
                        : 'text-slate-100'
                  }`}
                >
                  <div>{row.gdpGrowthPct !== null ? `${row.gdpGrowthPct.toFixed(1)}%` : '-'}</div>
                  {row.gdpGrowthYear && (
                    <div className="text-[10px] font-normal text-slate-500">{row.gdpGrowthYear}</div>
                  )}
                </td>
                <td className="px-1.5 py-1.5 text-right text-amber-300">
                  <div>{row.cpiInflationPct !== null ? `${row.cpiInflationPct.toFixed(1)}%` : '-'}</div>
                  {row.cpiYear && (
                    <div className="text-[10px] font-normal text-slate-500">{row.cpiYear}</div>
                  )}
                </td>
                <td className="px-1.5 py-1.5 text-right text-slate-300">
                  <div>
                    {row.unemploymentPct !== null && row.unemploymentPct !== undefined
                      ? `${row.unemploymentPct.toFixed(1)}%`
                      : '-'}
                  </div>
                  {row.unemploymentYear && (
                    <div className="text-[10px] font-normal text-slate-500">{row.unemploymentYear}</div>
                  )}
                </td>
                <td className="px-2 py-1.5 text-right text-slate-300">
                  <div>{formatCompactUsd(row.gdpCurrentUsd)}</div>
                  {row.gdpCurrentYear && (
                    <div className="text-[10px] font-normal text-slate-500">{row.gdpCurrentYear}</div>
                  )}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </section>
  );
}
