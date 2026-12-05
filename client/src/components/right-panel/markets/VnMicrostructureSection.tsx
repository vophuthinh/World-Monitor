import { ArrowsLeftRight, Bank, ChartBar } from '@phosphor-icons/react';
import type { HoseMicrostructureSnapshot } from '@shared/types';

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
}: {
  hose: HoseMicrostructureSnapshot;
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

  return (
    <section className="rounded-md border border-slate-800 bg-[#0a1220] p-2.5">
      <div className="flex flex-wrap items-center justify-between gap-1.5">
        <h3 className="flex items-center gap-1.5 font-mono text-xs font-semibold tracking-wider text-slate-200">
          <Bank size={13} className="text-emerald-400" weight="fill" />
          <span>DÒNG TIỀN KHỐI NGOẠI · THANH KHOẢN &amp; SÓNG NGÀNH HOSE</span>
        </h3>
        <span className="font-mono text-[11px] text-slate-400">
          {hose.source}
          {hose.retained ? ' · dữ liệu lưu tạm' : ''}
        </span>
      </div>

      {/* 3 Core Microstructure Tiles */}
      <div className="mt-2 grid grid-cols-1 gap-1.5 sm:grid-cols-3">
        <div className="rounded border border-slate-800/90 bg-[#070d18] px-2 py-1.5">
          <div className="text-[11px] text-slate-400">Khối ngoại Ròng (HOSE)</div>
          <div
            className={`mt-0.5 font-mono text-sm font-bold tabular-nums ${
              isForeignNetBuy ? 'text-emerald-300' : 'text-rose-300'
            }`}
          >
            {formatSignedBillion(hose.foreignNetBillionVnd, 1)} tỷ ₫
          </div>
          <div className="font-mono text-[11px] text-slate-400 tabular-nums">
            M {hose.foreignBuyBillionVnd.toFixed(0)} · B {hose.foreignSellBillionVnd.toFixed(0)} tỷ
            {hose.foreignParticipationPct !== undefined ? ` (${hose.foreignParticipationPct}%)` : ''}
          </div>
        </div>

        <div className="rounded border border-slate-800/90 bg-[#070d18] px-2 py-1.5">
          <div className="text-[11px] text-slate-400">Khớp lệnh thực / Tổng GTGD</div>
          <div className="mt-0.5 font-mono text-sm font-bold text-cyan-300 tabular-nums">
            {(hose.matchedValueBillionVnd / 1000).toFixed(2)}k tỷ ₫
          </div>
          <div className="font-mono text-[11px] text-slate-400 tabular-nums">
            Thỏa thuận: {(hose.putThroughValueBillionVnd / 1000).toFixed(2)}k tỷ ({100 - matchedSharePct}%)
          </div>
        </div>

        <div className="rounded border border-slate-800/90 bg-[#070d18] px-2 py-1.5">
          <div className="text-[11px] text-slate-400">Độ rộng toàn sàn HOSE</div>
          <div className="mt-0.5 font-mono text-sm font-bold tabular-nums">
            <span className="text-emerald-300">▲{hose.advances}</span>
            <span className="text-slate-500"> · </span>
            <span className="text-amber-300">▬{hose.unchanged}</span>
            <span className="text-slate-500"> · </span>
            <span className="text-rose-300">▼{hose.declines}</span>
          </div>
          <div className="font-mono text-[11px] text-slate-400 tabular-nums">
            Trần <span className="text-fuchsia-300">{hose.ceiling}</span> · Sàn{' '}
            <span className="text-sky-300">{hose.floor}</span>
          </div>
        </div>
      </div>

      {/* 5-Band Market Breadth Bar (Ceiling / Up / Flat / Down / Floor) */}
      <div className="mt-2 overflow-hidden rounded-full bg-slate-900">
        <div className="flex h-2 w-full">
          {ceilPct > 0 && <div style={{ width: `${ceilPct}%` }} className="bg-fuchsia-400" title={`Trần: ${hose.ceiling}`} />}
          {upOnlyPct > 0 && <div style={{ width: `${upOnlyPct}%` }} className="bg-emerald-400" title={`Tăng: ${hose.advances}`} />}
          {flatPct > 0 && <div style={{ width: `${flatPct}%` }} className="bg-amber-400/80" title={`Tham chiếu: ${hose.unchanged}`} />}
          {downOnlyPct > 0 && <div style={{ width: `${downOnlyPct}%` }} className="bg-rose-400" title={`Giảm: ${hose.declines}`} />}
          {floorPct > 0 && <div style={{ width: `${floorPct}%` }} className="bg-sky-400" title={`Sàn: ${hose.floor}`} />}
        </div>
      </div>

      {/* Top 5 Foreign Net Buy vs Sell */}
      {(hose.topForeignNetBuy.length > 0 || hose.topForeignNetSell.length > 0) && (
        <div className="mt-2.5 grid grid-cols-1 gap-2 sm:grid-cols-2">
          <div className="rounded border border-emerald-500/25 bg-[#070f1a] p-2">
            <div className="mb-1 flex items-center gap-1 font-mono text-[11px] font-semibold text-emerald-300">
              <ArrowsLeftRight size={11} />
              <span>TOP KHỐI NGOẠI MUA RÒNG (TỶ ₫)</span>
            </div>
            <div className="space-y-1 font-mono text-xs">
              {hose.topForeignNetBuy.map((s) => (
                <div key={s.symbol} className="flex items-center justify-between gap-1">
                  <div className="min-w-0 truncate">
                    <span className="font-bold text-slate-100">{s.symbol}</span>
                    {s.changePercent !== null && (
                      <span
                        className={`ml-1.5 text-[11px] ${
                          s.changePercent >= 0 ? 'text-emerald-400' : 'text-rose-400'
                        }`}
                      >
                        {s.changePercent >= 0 ? '+' : ''}
                        {s.changePercent.toFixed(1)}%
                      </span>
                    )}
                  </div>
                  <span className="shrink-0 font-semibold text-emerald-300 tabular-nums">
                    +{s.netValueBillionVnd.toFixed(1)}
                  </span>
                </div>
              ))}
              {hose.topForeignNetBuy.length === 0 && (
                <div className="text-[11px] text-slate-500">Chưa có mã mua ròng đáng kể</div>
              )}
            </div>
          </div>

          <div className="rounded border border-rose-500/25 bg-[#070f1a] p-2">
            <div className="mb-1 flex items-center gap-1 font-mono text-[11px] font-semibold text-rose-300">
              <ArrowsLeftRight size={11} />
              <span>TOP KHỐI NGOẠI BÁN RÒNG (TỶ ₫)</span>
            </div>
            <div className="space-y-1 font-mono text-xs">
              {hose.topForeignNetSell.map((s) => (
                <div key={s.symbol} className="flex items-center justify-between gap-1">
                  <div className="min-w-0 truncate">
                    <span className="font-bold text-slate-100">{s.symbol}</span>
                    {s.changePercent !== null && (
                      <span
                        className={`ml-1.5 text-[11px] ${
                          s.changePercent >= 0 ? 'text-emerald-400' : 'text-rose-400'
                        }`}
                      >
                        {s.changePercent >= 0 ? '+' : ''}
                        {s.changePercent.toFixed(1)}%
                      </span>
                    )}
                  </div>
                  <span className="shrink-0 font-semibold text-rose-300 tabular-nums">
                    {s.netValueBillionVnd.toFixed(1)}
                  </span>
                </div>
              ))}
              {hose.topForeignNetSell.length === 0 && (
                <div className="text-[11px] text-slate-500">Chưa có mã bán ròng đáng kể</div>
              )}
            </div>
          </div>
        </div>
      )}

      {/* 8-Sector Money Flow & Rotation Table */}
      {hose.sectorFlows.length > 0 && (
        <div className="mt-2.5">
          <div className="mb-1 flex items-center gap-1 font-mono text-[11px] font-semibold text-slate-300">
            <ChartBar size={12} className="text-cyan-400" />
            <span>BẢN ĐỒ LUÂN CHUYỂN DÒNG TIỀN THEO NHÓM NGÀNH (GIA QUYỀN GTGD)</span>
          </div>
          <div className="overflow-x-auto rounded border border-slate-800/90">
            <table className="w-full text-left font-mono text-xs">
              <thead className="bg-slate-900/90 text-[11px] text-slate-400">
                <tr>
                  <th className="px-2 py-1.5 font-medium">Nhóm ngành</th>
                  <th className="px-2 py-1.5 text-right font-medium">Biến động</th>
                  <th className="px-2 py-1.5 text-right font-medium">Khớp lệnh</th>
                  <th className="px-2 py-1.5 text-right font-medium">Ngoại ròng</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-800/75 bg-[#070d18]">
                {hose.sectorFlows.map((sec) => (
                  <tr key={sec.id} className="hover:bg-slate-900/50">
                    <td className="px-2 py-1.5 font-sans text-xs font-medium text-slate-100">
                      {sec.name}{' '}
                      <span className="font-mono text-[10px] text-slate-400">
                        ({sec.advances}↑/{sec.declines}↓)
                      </span>
                    </td>
                    <td
                      className={`px-2 py-1.5 text-right font-semibold tabular-nums ${
                        sec.changePercentWeighted > 0
                          ? 'text-emerald-300'
                          : sec.changePercentWeighted < 0
                            ? 'text-rose-300'
                            : 'text-slate-300'
                      }`}
                    >
                      {sec.changePercentWeighted > 0 ? '+' : ''}
                      {sec.changePercentWeighted.toFixed(2)}%
                    </td>
                    <td className="px-2 py-1.5 text-right text-slate-300 tabular-nums">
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
                      {formatSignedBillion(sec.foreignNetBillionVnd, 1)} tỷ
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
