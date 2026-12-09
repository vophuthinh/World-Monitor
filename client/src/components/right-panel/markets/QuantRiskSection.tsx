import { Pulse, ShieldWarning } from '@phosphor-icons/react';
import type { QuantRiskReport } from '@shared/macro-health';

function corrBadgeClass(r: number): string {
  if (r >= 0.5) return 'border-emerald-500/45 bg-emerald-500/15 text-emerald-200';
  if (r >= 0.2) return 'border-cyan-500/40 bg-cyan-500/12 text-cyan-200';
  if (r <= -0.3) return 'border-amber-500/45 bg-amber-500/15 text-amber-200';
  return 'border-slate-700 bg-slate-900 text-slate-300';
}

export function QuantRiskSection({ report }: { report: QuantRiskReport }) {
  const { assets, correlations, vnCorrelationRegime } = report;

  return (
    <section className="rounded-lg border border-slate-800 bg-[#0a1220] p-3">
      <div className="flex flex-wrap items-center justify-between gap-1.5">
        <h3 className="flex items-center gap-1.5 font-mono text-xs font-semibold tracking-wider text-slate-200">
          <ShieldWarning size={13} className="shrink-0 text-cyan-400" weight="duotone" />
          <span>QUẢN TRỊ RỦI RO ĐỊNH LƯỢNG · DRAWDOWN &amp; TƯƠNG QUAN</span>
        </h3>
      </div>

      {vnCorrelationRegime && (
        <div
          className={`mt-2 rounded-md border px-2.5 py-2 text-xs leading-snug ${
            vnCorrelationRegime.tone === 'bearish'
              ? 'border-rose-500/45 bg-rose-950/30 text-rose-200'
              : vnCorrelationRegime.tone === 'bullish'
                ? 'border-emerald-500/40 bg-emerald-950/25 text-emerald-200'
                : 'border-slate-800 bg-slate-900/70 text-slate-300'
          }`}
        >
          <div className="font-mono text-[11px] font-bold">{vnCorrelationRegime.badge}</div>
          <p className="mt-0.5 text-slate-300">{vnCorrelationRegime.summary}</p>
        </div>
      )}

      {/* Tear-sheet Risk Table */}
      <div className="mt-2 overflow-x-auto rounded-md border border-slate-800">
        <table className="w-full text-left font-mono text-xs">
          <thead className="bg-slate-900/85 text-[11px] text-slate-400">
            <tr>
              <th className="px-2 py-1.5 font-medium">Tài sản</th>
              <th className="px-1.5 py-1.5 text-right font-medium">Từ đỉnh</th>
              <th className="px-1.5 py-1.5 text-right font-medium">Max DD</th>
              <th className="px-1.5 py-1.5 text-right font-medium">Vol năm</th>
              <th className="px-2 py-1.5 text-right font-medium">Sortino</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-slate-800/75 bg-slate-900/35">
            {assets.map((a) => (
              <tr key={a.symbol} className="hover:bg-slate-800/45">
                <td className="px-2 py-1.5 font-sans text-xs font-medium text-slate-100">
                  <span>{a.symbol}</span>
                  <span className="block text-[11px] text-slate-400">
                    Phiên {a.drawdownCurve.at(-1)?.time}{a.retained ? ' · lưu tạm' : ''}
                  </span>
                  {a.volatilitySqueeze && (
                    <span
                      title="Độ rộng dải Bollinger 20 phiên nằm trong nhóm 15% hẹp nhất 6 tháng - cảnh báo sắp bùng nổ biến động"
                      className="ml-1.5 rounded border border-amber-500/45 bg-amber-500/18 px-1 py-0.5 font-mono text-[11px] font-bold text-amber-200"
                    >
                      NÉN VOL
                    </span>
                  )}
                </td>
                <td
                  className={`px-1.5 py-1.5 text-right font-semibold tabular-nums ${
                    a.currentDrawdownPct <= -10 ? 'text-rose-300' : a.currentDrawdownPct <= -4 ? 'text-amber-300' : 'text-emerald-300'
                  }`}
                >
                  {a.currentDrawdownPct.toFixed(1)}%
                </td>
                <td className="px-1.5 py-1.5 text-right text-rose-300/90 tabular-nums">
                  {a.maxDrawdown1yPct.toFixed(1)}%
                </td>
                <td className="px-1.5 py-1.5 text-right text-slate-300 tabular-nums">
                  {a.annualizedVolPct.toFixed(1)}%
                </td>
                <td
                  className={`px-2 py-1.5 text-right font-semibold tabular-nums ${
                    (a.sortinoRatio ?? 0) >= 1.0
                      ? 'text-emerald-300'
                      : (a.sortinoRatio ?? 0) < 0
                        ? 'text-rose-300'
                        : 'text-slate-300'
                  }`}
                >
                  {a.sortinoRatio !== undefined ? a.sortinoRatio.toFixed(2) : '-'}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>

      {/* 60-Session Rolling Cross-Asset Correlation Matrix */}
      {correlations.length > 0 && (
        <div className="mt-2.5">
          <div className="mb-1.5 flex items-center gap-1.5 text-xs font-semibold text-slate-300">
            <Pulse size={12} className="text-cyan-400" />
            <span>Tương quan trượt 60 phiên (Pearson r)</span>
          </div>
          <div className="flex flex-wrap gap-1.5">
            {correlations.map((c) => (
              <div
                key={`${c.assetA}-${c.assetB}`}
                title={`${c.overlapDays} phiên giao nhau gần nhất`}
                className={`rounded-md border px-2 py-0.5 font-mono text-[11px] tabular-nums ${corrBadgeClass(c.correlation)}`}
              >
                <span>
                  {c.assetA} ↔ {c.assetB}:{' '}
                </span>
                <strong>
                  {c.correlation >= 0 ? '+' : ''}
                  {c.correlation.toFixed(2)}
                </strong>
              </div>
            ))}
          </div>
        </div>
      )}
    </section>
  );
}
