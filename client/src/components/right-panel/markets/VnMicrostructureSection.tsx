import { useMemo } from 'react';
import { ArrowsLeftRight, Bank, ChartBar, Pulse } from '@phosphor-icons/react';
import { evaluateVnIndexOneilHealth } from '@shared/vn-stock-quant';
import type { HoseMicrostructureSnapshot, MarketOhlcBar } from '@shared/types';

function formatSignedBillion(val: number, digits = 1): string {
  const abs = Math.abs(val).toLocaleString('vi-VN', {
    minimumFractionDigits: digits,
    maximumFractionDigits: digits,
  });
  if (val > 0) return `+${abs}`;
  if (val < 0) return `-${abs}`;
  return '0';
}

export function VnMicrostructureSection({
  hose,
  vnIndexBars,
  onPickSymbol,
}: {
  hose: HoseMicrostructureSnapshot;
  vnIndexBars?: readonly MarketOhlcBar[];
  onPickSymbol?: (symbol: string) => void;
}) {
  const totalBreadth = Math.max(1, hose.advances + hose.declines + hose.unchanged);
  const ceilPct = (hose.ceiling / totalBreadth) * 100;
  const upOnlyPct = (Math.max(0, hose.advances - hose.ceiling) / totalBreadth) * 100;
  const flatPct = (hose.unchanged / totalBreadth) * 100;
  const downOnlyPct = (Math.max(0, hose.declines - hose.floor) / totalBreadth) * 100;
  const floorPct = (hose.floor / totalBreadth) * 100;

  const matchedSharePct =
    hose.totalValueBillionVnd > 0
      ? Math.round((hose.matchedValueBillionVnd / hose.totalValueBillionVnd) * 100)
      : 0;

  const isForeignNetBuy = hose.foreignNetBillionVnd >= 0;
  const activeBuy = hose.activeBuyPct;

  const oneil = useMemo(
    () => (vnIndexBars && vnIndexBars.length >= 30 ? evaluateVnIndexOneilHealth(vnIndexBars) : null),
    [vnIndexBars],
  );

  return (
    <section className="rounded-lg border border-slate-800 bg-[#0a1220] p-3">
      <div className="flex flex-wrap items-center justify-between gap-1.5">
        <h3 className="flex items-center gap-1.5 font-mono text-xs font-semibold tracking-wider text-slate-200">
          <Bank size={13} className="shrink-0 text-cyan-400" weight="duotone" />
          <span>DÒNG TIỀN KHỐI NGOẠI · THANH KHOẢN &amp; SÓNG NGÀNH HOSE</span>
        </h3>
        <span className="font-mono text-[11px] text-slate-400">
          {hose.source}
          {hose.retained ? ' · dữ liệu lưu tạm' : ''}
        </span>
      </div>

      {/* William O'Neil Market Health Strip (Distribution Days & FTD) */}
      {oneil && (
        <div
          className={`mt-2 flex flex-wrap items-center justify-between gap-1.5 rounded-md border px-2.5 py-1.5 font-mono text-[11px] ${
            oneil.status === 'uptrend'
              ? 'border-emerald-500/35 bg-emerald-500/10 text-emerald-200'
              : oneil.status === 'pressure'
                ? 'border-amber-500/40 bg-amber-500/12 text-amber-200'
                : 'border-rose-500/40 bg-rose-500/12 text-rose-200'
          }`}
        >
          <span className="inline-flex items-center gap-1 font-semibold">
            <Pulse size={13} weight="duotone" />
            <span>Nhịp VN-Index (O&apos;Neil): {oneil.statusLabelVi}</span>
          </span>
          <span className="text-slate-300 tabular-nums">
            Phân phối 25P: <strong>{oneil.distributionCount}</strong> phiên
            {oneil.lastFtdDate ? ` · FTD: ${oneil.lastFtdDate}` : ''}
          </span>
        </div>
      )}

      {/* 4 Core Microstructure Tiles */}
      <div className="mt-2 grid grid-cols-2 gap-2">
        <div className="min-w-0 rounded-md border border-slate-800 bg-slate-900/70 px-2.5 py-2">
          <div className="text-[11px] text-slate-400">Khối ngoại ròng (HOSE)</div>
          <div
            className={`mt-0.5 font-mono text-sm font-bold tabular-nums ${
              isForeignNetBuy ? 'text-emerald-300' : 'text-rose-300'
            }`}
          >
            {formatSignedBillion(hose.foreignNetBillionVnd, 1)} tỷ ₫
          </div>
          <div className="mt-0.5 font-mono text-[11px] text-slate-400 tabular-nums">
            M {hose.foreignBuyBillionVnd.toFixed(0)} · B {hose.foreignSellBillionVnd.toFixed(0)} tỷ
            {hose.foreignParticipationPct !== undefined ? ` (${hose.foreignParticipationPct}%)` : ''}
          </div>
        </div>

        <div className="min-w-0 rounded-md border border-slate-800 bg-slate-900/70 px-2.5 py-2">
          <div className="text-[11px] text-slate-400">Khớp lệnh chủ động</div>
          {activeBuy !== undefined ? (
            <>
              <div className="mt-0.5 flex items-baseline justify-between font-mono text-sm font-bold tabular-nums">
                <span className="text-emerald-300">Mua {activeBuy.toFixed(1)}%</span>
                <span className="text-xs text-rose-300">Bán {(100 - activeBuy).toFixed(1)}%</span>
              </div>
              <div className="mt-1.5 flex h-1.5 w-full overflow-hidden rounded-full bg-slate-800">
                <div style={{ width: `${activeBuy}%` }} className="bg-emerald-400" />
                <div style={{ width: `${Math.max(0, 100 - activeBuy)}%` }} className="bg-rose-400" />
              </div>
            </>
          ) : (
            <div className="mt-1 font-mono text-xs text-slate-500">Chờ dữ liệu khớp lệnh</div>
          )}
        </div>

        <div className="min-w-0 rounded-md border border-slate-800 bg-slate-900/70 px-2.5 py-2">
          <div className="text-[11px] text-slate-400">Khớp lệnh thực / Tổng GTGD</div>
          <div className="mt-0.5 font-mono text-sm font-bold text-cyan-300 tabular-nums">
            {(hose.matchedValueBillionVnd / 1000).toFixed(2)}k tỷ ₫
          </div>
          <div className="mt-0.5 font-mono text-[11px] text-slate-400 tabular-nums">
            Thỏa thuận: {(hose.putThroughValueBillionVnd / 1000).toFixed(2)}k ({100 - matchedSharePct}%)
          </div>
        </div>

        <div className="min-w-0 rounded-md border border-slate-800 bg-slate-900/70 px-2.5 py-2">
          <div className="text-[11px] text-slate-400">Độ rộng toàn sàn HOSE</div>
          <div className="mt-0.5 flex items-center gap-1.5 font-mono text-xs font-bold tabular-nums">
            <span className="text-emerald-300">+{hose.advances}</span>
            <span className="text-slate-500">/</span>
            <span className="text-amber-300">{hose.unchanged}</span>
            <span className="text-slate-500">/</span>
            <span className="text-rose-300">-{hose.declines}</span>
          </div>
          <div className="mt-0.5 font-mono text-[11px] text-slate-400 tabular-nums">
            Trần <span className="font-semibold text-fuchsia-300">{hose.ceiling}</span> · Sàn{' '}
            <span className="font-semibold text-sky-300">{hose.floor}</span>
          </div>
        </div>
      </div>

      {/* 5-Band Market Breadth Bar (Ceiling / Up / Flat / Down / Floor) */}
      <div className="mt-2 overflow-hidden rounded-full bg-slate-800">
        <div className="flex h-2 w-full">
          {ceilPct > 0 && <div style={{ width: `${ceilPct}%` }} className="bg-fuchsia-400" title={`Trần: ${hose.ceiling}`} />}
          {upOnlyPct > 0 && <div style={{ width: `${upOnlyPct}%` }} className="bg-emerald-400" title={`Tăng: ${hose.advances}`} />}
          {flatPct > 0 && <div style={{ width: `${flatPct}%` }} className="bg-amber-400/80" title={`Tham chiếu: ${hose.unchanged}`} />}
          {downOnlyPct > 0 && <div style={{ width: `${downOnlyPct}%` }} className="bg-rose-400" title={`Giảm: ${hose.declines}`} />}
          {floorPct > 0 && <div style={{ width: `${floorPct}%` }} className="bg-sky-400" title={`Sàn: ${hose.floor}`} />}
        </div>
      </div>

      {hose.breadth && (
        <div className="mt-2">
          <div className="grid grid-cols-2 gap-2 sm:grid-cols-4">
            {[
              ['Trên MA20', hose.breadth.aboveMa20Pct],
              ['Trên MA50', hose.breadth.aboveMa50Pct],
              ['Trên MA200', hose.breadth.aboveMa200Pct],
            ].map(([label, value]) => (
              <div key={String(label)} className="rounded-md border border-slate-800 bg-slate-900/70 px-2.5 py-2">
                <div className="text-[11px] text-slate-400">{label}</div>
                <div className="mt-0.5 font-mono text-sm font-bold text-slate-100 tabular-nums">
                  {typeof value === 'number' ? `${value.toFixed(1)}%` : '-'}
                </div>
              </div>
            ))}
            <div className="rounded-md border border-slate-800 bg-slate-900/70 px-2.5 py-2">
              <div className="text-[11px] text-slate-400">Đỉnh / đáy 52 tuần</div>
              <div className="mt-0.5 font-mono text-sm font-bold tabular-nums">
                <span className="text-emerald-300">{hose.breadth.newHigh52w}</span>
                <span className="text-slate-500"> / </span>
                <span className="text-rose-300">{hose.breadth.newLow52w}</span>
              </div>
            </div>
          </div>
          <p className="mt-1 text-[11px] text-slate-400">
            Giá đóng cửa điều chỉnh {hose.breadth.symbols} mã HOSE, phiên{' '}
            {hose.breadth.asOf.split('-').reverse().join('/')} (VNDirect).
          </p>
        </div>
      )}

      {/* Top 5 Foreign Net Buy vs Sell */}
      {(hose.topForeignNetBuy.length > 0 || hose.topForeignNetSell.length > 0) && (
        <div className="mt-2.5 grid grid-cols-2 gap-2">
          <div className="min-w-0 rounded-md border border-slate-800 bg-slate-900/65 p-2">
            <div className="mb-1.5 flex items-center gap-1 font-mono text-[11px] font-semibold text-emerald-300">
              <ArrowsLeftRight size={11} className="shrink-0" />
              <span className="truncate">Ngoại mua ròng (tỷ ₫)</span>
            </div>
            <div className="space-y-1 font-mono text-xs">
              {hose.topForeignNetBuy.map((s) => (
                <div key={s.symbol} className="flex items-center justify-between gap-1">
                  <button
                    type="button"
                    onClick={() => onPickSymbol?.(s.symbol)}
                    className="min-w-0 truncate text-left transition hover:text-cyan-300"
                  >
                    <span className="font-bold text-slate-100 underline decoration-slate-700 underline-offset-2">
                      {s.symbol}
                    </span>
                    {s.changePercent !== null && (
                      <span
                        className={`ml-1 text-[11px] ${
                          s.changePercent >= 0 ? 'text-emerald-400' : 'text-rose-400'
                        }`}
                      >
                        {s.changePercent >= 0 ? '+' : ''}
                        {s.changePercent.toFixed(1)}%
                      </span>
                    )}
                  </button>
                  <span className="shrink-0 font-semibold text-emerald-300 tabular-nums">
                    +{s.netValueBillionVnd.toFixed(1)}
                  </span>
                </div>
              ))}
              {hose.topForeignNetBuy.length === 0 && (
                <div className="text-[11px] text-slate-500">Chưa có mã đáng kể</div>
              )}
            </div>
          </div>

          <div className="min-w-0 rounded-md border border-slate-800 bg-slate-900/65 p-2">
            <div className="mb-1.5 flex items-center gap-1 font-mono text-[11px] font-semibold text-rose-300">
              <ArrowsLeftRight size={11} className="shrink-0" />
              <span className="truncate">Ngoại bán ròng (tỷ ₫)</span>
            </div>
            <div className="space-y-1 font-mono text-xs">
              {hose.topForeignNetSell.map((s) => (
                <div key={s.symbol} className="flex items-center justify-between gap-1">
                  <button
                    type="button"
                    onClick={() => onPickSymbol?.(s.symbol)}
                    className="min-w-0 truncate text-left transition hover:text-cyan-300"
                  >
                    <span className="font-bold text-slate-100 underline decoration-slate-700 underline-offset-2">
                      {s.symbol}
                    </span>
                    {s.changePercent !== null && (
                      <span
                        className={`ml-1 text-[11px] ${
                          s.changePercent >= 0 ? 'text-emerald-400' : 'text-rose-400'
                        }`}
                      >
                        {s.changePercent >= 0 ? '+' : ''}
                        {s.changePercent.toFixed(1)}%
                      </span>
                    )}
                  </button>
                  <span className="shrink-0 font-semibold text-rose-300 tabular-nums">
                    {s.netValueBillionVnd.toFixed(1)}
                  </span>
                </div>
              ))}
              {hose.topForeignNetSell.length === 0 && (
                <div className="text-[11px] text-slate-500">Chưa có mã đáng kể</div>
              )}
            </div>
          </div>
        </div>
      )}

      {/* 8-Sector Money Flow & Rotation Table */}
      {hose.sectorFlows.length > 0 && (
        <div className="mt-2.5">
          <div className="mb-1.5 flex items-center gap-1.5 text-xs font-semibold text-slate-300">
            <ChartBar size={12} className="text-cyan-400" />
            <span>Luân chuyển dòng tiền nhóm ngành (gia quyền GTGD)</span>
          </div>
          <div className="overflow-x-auto rounded-md border border-slate-800">
            <table className="w-full text-left font-mono text-xs">
              <thead className="bg-slate-900/85 text-[11px] text-slate-400">
                <tr>
                  <th className="px-2 py-1.5 font-medium">Nhóm ngành</th>
                  <th className="px-1.5 py-1.5 text-right font-medium">Biến động</th>
                  <th className="px-1.5 py-1.5 text-right font-medium">Áp lực</th>
                  <th className="px-1.5 py-1.5 text-right font-medium">GTGD</th>
                  <th className="px-2 py-1.5 text-right font-medium">Ngoại</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-800/75 bg-slate-900/35">
                {hose.sectorFlows.map((sec) => (
                  <tr key={sec.id} className="hover:bg-slate-800/45">
                    <td className="px-2 py-1.5 font-sans text-xs font-medium text-slate-100">
                      <span>{sec.name}</span>{' '}
                      <span className="font-mono text-[11px] text-slate-400">
                        ({sec.advances}/{sec.declines})
                      </span>
                    </td>
                    <td
                      className={`px-1.5 py-1.5 text-right font-semibold tabular-nums ${
                        sec.changePercentWeighted > 0
                          ? 'text-emerald-300'
                          : sec.changePercentWeighted < 0
                            ? 'text-rose-300'
                            : 'text-slate-400'
                      }`}
                    >
                      {sec.changePercentWeighted > 0 ? '+' : ''}
                      {sec.changePercentWeighted.toFixed(2)}%
                    </td>
                    <td className="px-1.5 py-1.5 text-right text-slate-300 tabular-nums">
                      {sec.netPressurePct !== undefined
                        ? `${sec.netPressurePct > 0 ? '+' : ''}${sec.netPressurePct.toFixed(1)}%`
                        : '-'}
                    </td>
                    <td className="px-1.5 py-1.5 text-right text-slate-300 tabular-nums">
                      {sec.tradedValueBillionVnd.toFixed(0)} tỷ
                    </td>
                    <td
                      className={`px-2 py-1.5 text-right font-semibold tabular-nums ${
                        sec.foreignNetBillionVnd > 0
                          ? 'text-emerald-300'
                          : sec.foreignNetBillionVnd < 0
                            ? 'text-rose-300'
                            : 'text-slate-400'
                      }`}
                    >
                      {formatSignedBillion(sec.foreignNetBillionVnd, 1)}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      )}
    </section>
  );
}
