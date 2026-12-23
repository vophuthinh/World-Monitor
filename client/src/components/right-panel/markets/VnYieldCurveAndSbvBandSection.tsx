import { memo } from 'react';
import { Bank, ChartLine, Gauge, Warning, WarningOctagon } from '@phosphor-icons/react';
import type { VietnamSbvFxBandSnapshot, VietnamYieldCurveSnapshot } from '@shared/types';

export interface VnYieldCurveAndSbvBandSectionProps {
  yieldCurve?: VietnamYieldCurveSnapshot;
  sbvBand?: VietnamSbvFxBandSnapshot;
  embedded?: boolean;
}

const POSTURE_BADGE = {
  comfortable: {
    label: 'DƯ ĐỊA RỘNG',
    cls: 'border-emerald-500/45 bg-emerald-500/15 text-emerald-200',
  },
  watch: {
    label: 'THEO DÕI ÁP LỰC',
    cls: 'border-amber-500/45 bg-amber-500/15 text-amber-200',
  },
  intervention_zone: {
    label: 'VÙNG CẢNH BÁO TÍN PHIẾU / BÁN USD',
    cls: 'border-rose-500/55 bg-rose-500/20 text-rose-200',
  },
  at_ceiling: {
    label: 'SÁT KỊCH TRẦN +5% NHNN',
    cls: 'border-rose-500/70 bg-rose-600/30 text-rose-100',
  },
} as const;

export const VnYieldCurveAndSbvBandSection = memo(function VnYieldCurveAndSbvBandSection({
  yieldCurve,
  sbvBand,
  embedded = false,
}: VnYieldCurveAndSbvBandSectionProps) {
  if (!yieldCurve && !sbvBand) return null;

  const wrapperClass = embedded
    ? 'space-y-3'
    : 'rounded-lg border border-slate-800 bg-[#0a1220] p-3 space-y-3';

  // SVG Yield Curve Plot setup
  const tenors = yieldCurve?.tenors ?? [];
  const rates = tenors.map((t) => t.parYieldPct ?? t.spotYieldPct);
  const minY = rates.length > 0 ? Math.max(0, Math.floor((Math.min(...rates) - 0.25) * 2) / 2) : 3.0;
  const maxY = rates.length > 0 ? Math.ceil((Math.max(...rates) + 0.25) * 2) / 2 : 5.5;
  const spanY = Math.max(0.5, maxY - minY);

  const padL = 34;
  const padR = 14;
  const padT = 12;
  const padB = 22;
  const plotW = 280 - padL - padR;
  const plotH = 124 - padT - padB;
  const xForIdx = (idx: number) =>
    tenors.length <= 1 ? padL + plotW / 2 : padL + (idx / (tenors.length - 1)) * plotW;
  const yForVal = (val: number) => padT + plotH - ((val - minY) / spanY) * plotH;

  const curvePoints = tenors
    .map((t, idx) => `${xForIdx(idx).toFixed(1)},${yForVal(t.parYieldPct ?? t.spotYieldPct).toFixed(1)}`)
    .join(' ');

  // SBV band gauge position (0% = floor -5%, 50% = central 0%, 100% = ceiling +5%)
  const fullBandWidth = sbvBand ? Math.max(1, sbvBand.ceilingVnd - sbvBand.floorVnd) : 1;
  const markerPct =
    sbvBand?.effectiveRateVnd !== undefined
      ? Math.max(0, Math.min(100, ((sbvBand.effectiveRateVnd - sbvBand.floorVnd) / fullBandWidth) * 100))
      : 50;

  return (
    <section className={wrapperClass} aria-label="Lãi suất trái phiếu Chính phủ Việt Nam và trần tỷ giá">
      <div className="@container">
        <div className={`grid grid-cols-1 gap-3 ${yieldCurve && sbvBand ? '@2xl:grid-cols-2' : ''}`}>
          {/* Left: Vietnam Government Bond Yield Curve (2Y / 5Y / 10Y / 15Y) */}
          {yieldCurve && (
            <div className="rounded-md border border-slate-800/90 bg-slate-900/55 p-2.5 space-y-2">
              <div className="flex flex-wrap items-center justify-between gap-1.5">
                <div className="flex items-center gap-1.5">
                  <ChartLine size={14} weight="duotone" className="shrink-0 text-cyan-400" aria-hidden="true" />
                  <h3 className="font-mono text-xs font-bold tracking-wider text-slate-100">
                    LÃI SUẤT TRÁI PHIẾU CHÍNH PHỦ THEO KỲ HẠN (HNX)
                  </h3>
                </div>
                <span
                  className={`rounded border px-1.5 py-0.5 font-mono text-[10px] font-semibold ${
                    yieldCurve.curveShape === 'inverted'
                      ? 'border-rose-500/45 bg-rose-500/15 text-rose-200'
                      : yieldCurve.curveShape === 'flat'
                        ? 'border-amber-500/45 bg-amber-500/15 text-amber-200'
                        : 'border-cyan-500/40 bg-cyan-500/10 text-cyan-200'
                  }`}
                >
                  {yieldCurve.curveShape === 'inverted'
                    ? 'ĐẢO NGƯỢC'
                    : yieldCurve.curveShape === 'flat'
                      ? 'PHẲNG'
                      : 'DỐC THUẬN'}
                  {yieldCurve.retained ? ' · GIỮ PHIÊN TRƯỚC' : ''}
                </span>
              </div>

              <div className="grid grid-cols-4 gap-1.5 font-mono text-xs">
                {(
                  [
                    { label: '2 Năm', val: yieldCurve.y2Pct },
                    { label: '5 Năm', val: yieldCurve.y5Pct },
                    { label: '10 Năm', val: yieldCurve.y10Pct },
                    { label: '15 Năm', val: yieldCurve.y15Pct },
                  ] as const
                ).map((k) => (
                  <div key={k.label} className="rounded border border-slate-800 bg-slate-950/75 px-2 py-1 text-center tabular-nums">
                    <div className="text-[10px] text-slate-400">{k.label}</div>
                    <div className="font-bold text-cyan-200">
                      {k.val !== undefined ? `${k.val.toFixed(2)}%` : '—'}
                    </div>
                  </div>
                ))}
              </div>

              {tenors.length >= 3 && (
                <svg
                  viewBox="0 0 280 124"
                  role="img"
                  aria-label="Đường cong lợi suất trái phiếu Chính phủ Việt Nam từ 1 năm đến 20 năm"
                  className="h-32 w-full select-none"
                >
                  {[0, 0.5, 1].map((f) => {
                    const v = minY + f * spanY;
                    const y = yForVal(v);
                    return (
                      <g key={f}>
                        <line x1={padL} y1={y} x2={padL + plotW} y2={y} className="stroke-slate-800" strokeWidth="1" />
                        <text
                          x={padL - 4}
                          y={y + 3}
                          textAnchor="end"
                          className="fill-slate-500 font-mono text-[8px]"
                        >
                          {v.toFixed(2)}%
                        </text>
                      </g>
                    );
                  })}

                  <polyline fill="none" className="stroke-cyan-400" strokeWidth="2" points={curvePoints} />

                  {tenors.map((t, idx) => {
                    const val = t.parYieldPct ?? t.spotYieldPct;
                    const cx = xForIdx(idx);
                    const cy = yForVal(val);
                    return (
                      <g key={t.tenor}>
                        <circle cx={cx} cy={cy} r={3} className="fill-cyan-400 stroke-slate-950" strokeWidth="1">
                          <title>{`${t.tenor}: ${val.toFixed(2)}%`}</title>
                        </circle>
                        <text
                          x={cx}
                          y={padT + plotH + 13}
                          textAnchor="middle"
                          className="fill-slate-400 font-mono text-[8px]"
                        >
                          {t.tenor}
                        </text>
                      </g>
                    );
                  })}
                </svg>
              )}

              <div className="flex flex-wrap items-center justify-between gap-2 font-mono text-[11px] text-slate-300 tabular-nums">
                <span>
                  Độ dốc 10Y−2Y:{' '}
                  <strong className="text-slate-100">
                    {yieldCurve.slope10y2yBps !== undefined
                      ? `${yieldCurve.slope10y2yBps >= 0 ? '+' : ''}${yieldCurve.slope10y2yBps} bps`
                      : '—'}
                  </strong>
                </span>
                {yieldCurve.vn10yMinusUs10yBps !== undefined && (
                  <span>
                    Chênh VN10Y−US10Y:{' '}
                    <strong
                      className={
                        yieldCurve.vn10yMinusUs10yBps < -100 ? 'text-amber-300' : 'text-cyan-300'
                      }
                    >
                      {yieldCurve.vn10yMinusUs10yBps >= 0 ? '+' : ''}
                      {yieldCurve.vn10yMinusUs10yBps} bps
                    </strong>
                  </span>
                )}
                <span className="text-slate-500">
                  {yieldCurve.source}
                  {yieldCurve.asOf ? ` · ${yieldCurve.asOf}` : ''}
                </span>
              </div>
            </div>
          )}

          {/* Right: SBV Central Reference Rate & ±5% Statutory Ceiling Utilization */}
          {sbvBand && (
            <div className="rounded-md border border-slate-800/90 bg-slate-900/55 p-2.5 space-y-2.5">
              <div className="flex flex-wrap items-center justify-between gap-1.5">
                <div className="flex items-center gap-1.5">
                  <Bank size={14} weight="duotone" className="shrink-0 text-amber-400" aria-hidden="true" />
                  <h3 className="font-mono text-xs font-bold tracking-wider text-slate-100">
                    TRẦN TỶ GIÁ TRUNG TÂM NHNN (BIÊN ĐỘ ±5%)
                  </h3>
                </div>
                <span
                  className={`rounded border px-1.5 py-0.5 font-mono text-[10px] font-bold ${
                    POSTURE_BADGE[sbvBand.posture].cls
                  }`}
                >
                  {POSTURE_BADGE[sbvBand.posture].label}
                </span>
              </div>

              <div className="grid grid-cols-3 gap-1.5 font-mono text-xs tabular-nums">
                <div className="rounded border border-slate-800 bg-slate-950/75 px-2 py-1.5">
                  <div className="text-[10px] text-slate-400">Trung tâm NHNN</div>
                  <div className="font-bold text-slate-100">
                    {sbvBand.centralRateVnd.toLocaleString('vi-VN')} ₫
                  </div>
                </div>
                <div className="rounded border border-slate-800 bg-slate-950/75 px-2 py-1.5">
                  <div className="text-[10px] text-slate-400">
                    {sbvBand.commercialSellVnd ? 'VCB Bán ra' : 'Giao dịch TT'}
                  </div>
                  <div className="font-bold text-cyan-300">
                    {sbvBand.effectiveRateVnd !== undefined
                      ? `${sbvBand.effectiveRateVnd.toLocaleString('vi-VN')} ₫`
                      : '—'}
                  </div>
                </div>
                <div className="rounded border border-slate-800 bg-slate-950/75 px-2 py-1.5">
                  <div className="text-[10px] text-slate-400">Trần pháp định (+5%)</div>
                  <div className="font-bold text-amber-300">
                    {sbvBand.ceilingVnd.toLocaleString('vi-VN')} ₫
                  </div>
                </div>
              </div>

              {/* Visual ±5% Statutory Corridor Gauge */}
              <div className="space-y-1 font-mono text-[11px]">
                <div className="flex flex-wrap items-center justify-between gap-x-2 text-[10px] text-slate-400 tabular-nums">
                  <span>Sàn -5%: {sbvBand.floorVnd.toLocaleString('vi-VN')}₫</span>
                  <span>Trung tâm: {sbvBand.centralRateVnd.toLocaleString('vi-VN')}₫</span>
                  <span>Trần +5%: {sbvBand.ceilingVnd.toLocaleString('vi-VN')}₫</span>
                </div>
                <div
                  className="relative h-3 overflow-hidden rounded-full border border-slate-700 bg-slate-950"
                  role="meter"
                  aria-label="Mức sử dụng biên độ tỷ giá trung tâm Ngân hàng Nhà nước"
                  aria-valuemin={sbvBand.floorVnd}
                  aria-valuemax={sbvBand.ceilingVnd}
                  aria-valuenow={sbvBand.effectiveRateVnd ?? sbvBand.centralRateVnd}
                >
                  {/* Center 0% tick */}
                  <div className="absolute top-0 bottom-0 left-1/2 w-px bg-slate-500" />
                  {/* 85% upper-band intervention zone shading (starts at 50% + 0.85*50% = 92.5%) */}
                  <div
                    className="absolute top-0 right-0 bottom-0 bg-rose-500/25"
                    style={{ width: '7.5%' }}
                  />
                  {sbvBand.effectiveRateVnd !== undefined && (
                    <div
                      className={`absolute top-0 bottom-0 w-2 -translate-x-1/2 rounded-full ${
                        sbvBand.posture === 'at_ceiling' || sbvBand.posture === 'intervention_zone'
                          ? 'bg-rose-400 shadow-[0_0_8px_#fb7185]'
                          : sbvBand.posture === 'watch'
                            ? 'bg-amber-400'
                            : 'bg-cyan-400'
                      }`}
                      style={{ left: `${markerPct}%` }}
                    />
                  )}
                </div>
              </div>

              <div className="flex flex-wrap items-center justify-between gap-2 font-mono text-xs tabular-nums">
                {sbvBand.distanceToCeilingVnd !== undefined && (
                  <span className="flex items-center gap-1 text-slate-200">
                    <Gauge size={13} className="text-cyan-400" aria-hidden="true" />
                    <span>
                      Cách trần:{' '}
                      <strong
                        className={
                          sbvBand.distanceToCeilingVnd <= 180 ? 'text-rose-300' : 'text-emerald-300'
                        }
                      >
                        {sbvBand.distanceToCeilingVnd.toLocaleString('vi-VN')} ₫
                      </strong>
                      {sbvBand.distanceToCeilingPct !== undefined
                        ? ` (${sbvBand.distanceToCeilingPct.toFixed(2)}%)`
                        : ''}
                    </span>
                  </span>
                )}
                {sbvBand.upperBandUtilizationPct !== undefined && (
                  <span className="text-slate-300">
                    Đã dùng biên +5%:{' '}
                    <strong
                      className={
                        sbvBand.upperBandUtilizationPct >= 85
                          ? 'text-rose-300'
                          : sbvBand.upperBandUtilizationPct >= 60
                            ? 'text-amber-300'
                            : 'text-cyan-300'
                      }
                    >
                      {sbvBand.upperBandUtilizationPct.toFixed(1)}%
                    </strong>
                  </span>
                )}
              </div>

              {(sbvBand.posture === 'intervention_zone' || sbvBand.posture === 'at_ceiling') && (
                <div className="flex items-start gap-1.5 rounded border border-rose-500/45 bg-rose-950/40 px-2 py-1.5 font-mono text-[11px] text-rose-200">
                  {sbvBand.posture === 'at_ceiling' ? (
                    <WarningOctagon size={14} weight="fill" className="mt-0.5 shrink-0 text-rose-400" aria-hidden="true" />
                  ) : (
                    <Warning size={14} weight="duotone" className="mt-0.5 shrink-0 text-amber-300" aria-hidden="true" />
                  )}
                  <span>
                    Chỉ báo sớm thanh khoản: Tỷ giá bán NHTM đã tiêu thụ ≥85% biên độ trần +5% NHNN — vùng thường kích hoạt NHNN phát hành tín phiếu OMO hút tiền VND hoặc bán can thiệp ngoại tệ giao ngay/kỳ hạn.
                  </span>
                </div>
              )}

              <div className="font-mono text-[11px] text-slate-500">
                {sbvBand.source}
                {sbvBand.asOf ? ` · Niêm yết ${sbvBand.asOf}` : ''}
                {sbvBand.retained ? ' · Giữ phiên trước' : ''}
              </div>
            </div>
          )}
        </div>
      </div>
    </section>
  );
});
