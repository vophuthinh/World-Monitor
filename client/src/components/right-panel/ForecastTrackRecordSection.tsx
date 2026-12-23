import { memo, useMemo, useState } from 'react';
import {
  CheckCircle,
  ClockCountdown,
  Scales,
  Target,
  WarningCircle,
} from '@phosphor-icons/react';
import type {
  ForecastAuditRow,
  ForecastDomainAccuracy,
  ForecastVerificationDomain,
  ForecastVerificationSummary,
} from '@shared/types';

const DOMAIN_META: Record<
  ForecastVerificationDomain,
  { label: string; shortLabel: string; sourceHint: string }
> = {
  corridor_72h: {
    label: 'Tắc nghẽn tuyến hàng hải trong 72 giờ',
    shortLabel: 'Hàng hải',
    sourceHint: 'Tính là tắc khi số tàu giảm từ 15% trở lên (IMF PortWatch)',
  },
  cyber_7d: {
    label: 'Lỗ hổng bảo mật bị tin tặc khai thác trong 7 ngày',
    shortLabel: 'Lỗ hổng',
    sourceHint: 'Đối chiếu danh sách CISA của Mỹ',
  },
  prediction_manifold: {
    label: 'Thị trường Dự báo AI (Manifold)',
    shortLabel: 'Manifold AI',
    sourceHint: 'Đối chiếu kết quả Có/Không',
  },
  prediction_polymarket: {
    label: 'Thị trường Dự báo (Polymarket)',
    shortLabel: 'Polymarket',
    sourceHint: 'Đối chiếu kết quả sự kiện',
  },
  prediction_kalshi: {
    label: 'Thị trường Dự báo (Kalshi CFTC)',
    shortLabel: 'Kalshi',
    sourceHint: 'Đối chiếu kết quả sự kiện',
  },
  prediction_metaculus: {
    label: 'Dự báo Cộng đồng (Metaculus)',
    shortLabel: 'Metaculus',
    sourceHint: 'Đối chiếu xác suất cộng đồng',
  },
  vn_market_5d: {
    label: 'VN-Index sau 5 phiên',
    shortLabel: 'VN-Index',
    sourceHint: 'Đối chiếu giá đóng cửa sàn HOSE',
  },
  vn_cpi: {
    label: 'Lạm phát CPI Việt Nam',
    shortLabel: 'CPI VN',
    sourceHint: 'Cục Thống kê (NSO / GSO)',
  },
  vn_gdp: {
    label: 'Tăng trưởng GDP Việt Nam',
    shortLabel: 'GDP VN',
    sourceHint: 'Cục Thống kê / World Bank',
  },
  vn_exports: {
    label: 'Đà Xuất khẩu Cảng biển VN',
    shortLabel: 'Xuất khẩu VN',
    sourceHint: 'Hải quan / IMF PortWatch',
  },
};

function formatShortDate(ts?: number): string {
  if (!ts || !Number.isFinite(ts)) return '—';
  const d = new Date(ts + 7 * 3_600_000);
  const dd = String(d.getUTCDate()).padStart(2, '0');
  const mm = String(d.getUTCMonth() + 1).padStart(2, '0');
  return `${dd}/${mm}`;
}

function formatAuditValue(row: ForecastAuditRow, val: number | undefined): string {
  if (val === undefined || !Number.isFinite(val)) return '—';
  if (row.kind === 'probability') {
    return `${(val * 100).toFixed(1)}%`;
  }
  if (row.domain === 'vn_market_5d') {
    return `${val.toFixed(1)} đ`;
  }
  return `${val.toFixed(2)}%`;
}

export interface ForecastTrackRecordSectionProps {
  verification?: ForecastVerificationSummary;
  embedded?: boolean;
}

export const ForecastTrackRecordSection = memo(function ForecastTrackRecordSection({
  verification,
  embedded = false,
}: ForecastTrackRecordSectionProps) {
  const [auditTab, setAuditTab] = useState<'evaluated' | 'pending'>('evaluated');
  const [domainFilter, setDomainFilter] = useState<'all' | ForecastVerificationDomain>('all');

  const domainRows = useMemo(() => {
    if (!verification?.byDomain) return [];
    return (Object.values(verification.byDomain) as Array<ForecastDomainAccuracy | undefined>)
      .filter((d): d is ForecastDomainAccuracy => Boolean(d && (d.evaluatedCount > 0 || d.pendingCount > 0)))
      .sort((a, b) => b.evaluatedCount - a.evaluatedCount || b.pendingCount - a.pendingCount);
  }, [verification?.byDomain]);

  const bins = verification?.calibrationBins ?? [];
  const populatedBins = useMemo(() => bins.filter((b) => b.count > 0), [bins]);

  const recentEvaluated = verification?.recentEvaluated ?? [];
  const upcomingPending = verification?.upcomingPending ?? [];

  const activeRows = auditTab === 'evaluated' ? recentEvaluated : upcomingPending;
  const filteredRows = useMemo(
    () =>
      domainFilter === 'all'
        ? activeRows
        : activeRows.filter((r) => r.domain === domainFilter),
    [activeRows, domainFilter],
  );

  if (!verification || (verification.totalRecorded === 0 && domainRows.length === 0)) {
    return null;
  }

  const winningDomains = domainRows.filter((d) => d.evaluatedCount > 0 && d.beatsBaseline).length;
  const scoredDomains = domainRows.filter((d) => d.evaluatedCount > 0).length;

  // SVG coordinate helpers for 220x136 calibration plot
  const padL = 30;
  const padR = 12;
  const padT = 10;
  const padB = 22;
  const plotW = 220 - padL - padR;
  const plotH = 136 - padT - padB;
  const toX = (pct: number) => padL + (Math.max(0, Math.min(100, pct)) / 100) * plotW;
  const toY = (pct: number) => padT + plotH - (Math.max(0, Math.min(100, pct)) / 100) * plotH;

  const polylinePoints = populatedBins
    .map((b) => `${toX(b.avgPredictedPct).toFixed(1)},${toY(b.actualHitRatePct).toFixed(1)}`)
    .join(' ');

  const wrapperClass = embedded
    ? 'space-y-2.5'
    : 'rounded-lg border border-slate-800 bg-[#0a1220] p-3 space-y-2.5';

  return (
    <section className={wrapperClass} aria-label="Dự báo đã đúng đến đâu">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-center gap-1.5">
          <Scales size={15} weight="duotone" className="shrink-0 text-cyan-400" aria-hidden="true" />
          <h3 className="font-mono text-xs font-bold tracking-wider text-slate-100">
            DỰ BÁO ĐÃ ĐÚNG ĐẾN ĐÂU?
          </h3>
        </div>
        <div className="flex flex-wrap items-center gap-1.5 font-mono text-[11px]">
          <span className="rounded border border-slate-700 bg-slate-900/80 px-1.5 py-0.5 text-slate-300 tabular-nums">
            Đã có kết quả: <strong className="text-cyan-300">{verification.totalEvaluated}</strong>/{verification.totalRecorded}
          </span>
          {scoredDomains > 0 && (
            <span
              className={`inline-flex items-center gap-1 rounded border px-1.5 py-0.5 font-semibold tabular-nums ${
                winningDomains * 2 >= scoredDomains
                  ? 'border-emerald-500/45 bg-emerald-500/15 text-emerald-200'
                  : 'border-amber-500/45 bg-amber-500/15 text-amber-200'
              }`}
            >
              <Target size={11} weight="bold" aria-hidden="true" />
              <span>
                Hơn đoán đơn giản: {winningDomains}/{scoredDomains} mục
              </span>
            </span>
          )}
        </div>
      </div>

      <p className="text-xs leading-relaxed text-slate-400">
        Đến hạn, mỗi dự báo được so với kết quả thật, và so với một cách đoán đơn giản (ví dụ: giá giữ nguyên). Sai số càng thấp càng tốt. Số mẫu còn ít thì chưa nên kết luận.
      </p>

      <div className="grid grid-cols-1 gap-2.5 lg:grid-cols-12">
        {/* Left: Reliability / Calibration Curve */}
        <div className="rounded-md border border-slate-800/90 bg-slate-900/60 p-2.5 lg:col-span-5 lg:self-start">
          <div className="mb-2 font-mono text-[11px] leading-snug">
            <div className="font-semibold text-slate-200">Nói bao nhiêu %, xảy ra bao nhiêu %</div>
            <div className="text-slate-400">Chấm càng gần đường chéo càng đáng tin. Hàng dưới: nhóm xác suất, tỷ lệ xảy ra, số lần</div>
          </div>

          <svg
            viewBox="0 0 220 136"
            role="img"
            aria-label="Tỷ lệ xảy ra thực tế theo xác suất đã dự báo, so với đường chéo lý tưởng"
            className="mx-auto block h-auto w-full max-w-md select-none"
          >
            {[0, 25, 50, 75, 100].map((tick) => (
              <g key={tick}>
                <line
                  x1={padL}
                  y1={toY(tick)}
                  x2={padL + plotW}
                  y2={toY(tick)}
                  className="stroke-slate-800"
                  strokeWidth="1"
                />
                <text
                  x={padL - 4}
                  y={toY(tick) + 3}
                  textAnchor="end"
                  className="fill-slate-500 font-mono text-[8px]"
                >
                  {tick}%
                </text>
              </g>
            ))}

            {[0, 50, 100].map((tick) => (
              <text
                key={`x-${tick}`}
                x={toX(tick)}
                y={padT + plotH + 13}
                textAnchor="middle"
                className="fill-slate-500 font-mono text-[8px]"
              >
                {tick}%
              </text>
            ))}

            {/* 45-degree ideal calibration line */}
            <line
              x1={toX(0)}
              y1={toY(0)}
              x2={toX(100)}
              y2={toY(100)}
              className="stroke-slate-500"
              strokeWidth="1"
              strokeDasharray="3 3"
            />

            {populatedBins.length >= 2 && (
              <polyline
                fill="none"
                className="stroke-cyan-400"
                strokeWidth="2"
                points={polylinePoints}
              />
            )}

            {populatedBins.map((b) => {
              const cx = toX(b.avgPredictedPct);
              const cy = toY(b.actualHitRatePct);
              const r = Math.min(5.5, 2.8 + Math.log2(b.count + 1));
              return (
                <g key={b.bucketLabel}>
                  <circle
                    cx={cx}
                    cy={cy}
                    r={r}
                    className="fill-cyan-400 stroke-slate-950"
                    strokeWidth="1"
                  >
                    <title>
                      {`Nhóm ${b.bucketLabel} (${b.count} lần): dự báo trung bình ${b.avgPredictedPct}%, thực tế ${b.actualHitRatePct}%`}
                    </title>
                  </circle>
                </g>
              );
            })}
          </svg>

          <div className="mt-2 grid grid-cols-5 divide-x divide-slate-800 border-t border-slate-800 pt-1.5 text-center font-mono text-[11px] tabular-nums">
            {(bins.length > 0
              ? bins
              : [
                  { bucketLabel: '0–20%', count: 0, avgPredictedPct: 10, actualHitRatePct: 0 },
                  { bucketLabel: '20–40%', count: 0, avgPredictedPct: 30, actualHitRatePct: 0 },
                  { bucketLabel: '40–60%', count: 0, avgPredictedPct: 50, actualHitRatePct: 0 },
                  { bucketLabel: '60–80%', count: 0, avgPredictedPct: 70, actualHitRatePct: 0 },
                  { bucketLabel: '80–100%', count: 0, avgPredictedPct: 90, actualHitRatePct: 0 },
                ]
            ).map((b) => (
              <div key={b.bucketLabel} className="min-w-0 px-0.5">
                <div className="whitespace-nowrap text-[10px] text-slate-400">{b.bucketLabel.replace('%', '')}</div>
                <div className="font-semibold text-cyan-300">
                  {b.count > 0 ? `${b.actualHitRatePct.toFixed(0)}%` : '—'}
                </div>
                <div className="text-[10px] text-slate-500">{b.count} lần</div>
              </div>
            ))}
          </div>
        </div>

        {/* Right: Domain Accuracy Leaderboard */}
        <div className="rounded-md border border-slate-800/90 bg-slate-900/60 p-2.5 lg:col-span-7">
          <div className="mb-1.5 flex items-center justify-between gap-1 font-mono text-[11px]">
            <span className="font-semibold text-slate-200">Kết quả từng mục</span>
            <span className="text-slate-400">Sai số càng thấp càng tốt</span>
          </div>

          <div className="space-y-1.5">
            {domainRows.map((d) => {
              const meta = DOMAIN_META[d.domain] ?? {
                label: d.domain,
                shortLabel: d.domain,
                sourceHint: 'Đối soát tự động',
              };
              const isScored = d.evaluatedCount > 0;
              const metricText =
                d.kind === 'probability'
                  ? isScored
                    ? `Sai số ${d.brierScore?.toFixed(3)}, đoán đơn giản ${d.baselineBrier?.toFixed(3)}`
                    : 'Chưa đến hạn'
                  : isScored
                    ? `Lệch trung bình ${d.modelMae?.toFixed(2)}, đoán đơn giản ${d.baselineMae?.toFixed(2)}`
                    : 'Chưa đến hạn';

              return (
                <div
                  key={d.domain}
                  className="flex flex-wrap items-center justify-between gap-2 rounded border border-slate-800/90 bg-slate-950/60 px-2 py-1.5 text-xs"
                >
                  <div className="min-w-0">
                    <div className="flex flex-wrap items-center gap-1.5">
                      <span className="font-semibold text-slate-100">{meta.label}</span>
                      <span className="font-mono text-[11px] text-slate-400 tabular-nums">
                        ({d.evaluatedCount} đã có kết quả · {d.pendingCount} đang chờ)
                      </span>
                    </div>
                    <div className="font-mono text-[11px] text-slate-400">
                      {meta.sourceHint} · {metricText}
                    </div>
                  </div>

                  <div className="flex shrink-0 items-center gap-1.5 font-mono text-[11px] tabular-nums">
                    {d.hitRatePct !== undefined && (
                      <span className="rounded border border-slate-700 bg-slate-900 px-1.5 py-0.5 text-slate-200">
                        Đúng hướng {d.hitRatePct.toFixed(0)}%
                      </span>
                    )}
                    {isScored ? (
                      <span
                        className={`inline-flex items-center gap-1 rounded border px-1.5 py-0.5 font-semibold ${
                          d.beatsBaseline
                            ? 'border-emerald-500/45 bg-emerald-500/15 text-emerald-200'
                            : 'border-amber-500/45 bg-amber-500/15 text-amber-200'
                        }`}
                      >
                        {d.beatsBaseline ? (
                          <CheckCircle size={11} weight="fill" aria-hidden="true" />
                        ) : (
                          <WarningCircle size={11} weight="fill" aria-hidden="true" />
                        )}
                        <span>{d.beatsBaseline ? 'TỐT HƠN' : 'KÉM HƠN'}</span>
                      </span>
                    ) : (
                      <span className="inline-flex items-center gap-1 rounded border border-slate-700 bg-slate-800/80 px-1.5 py-0.5 text-slate-300">
                        <ClockCountdown size={11} aria-hidden="true" />
                        <span>ĐANG CHỜ</span>
                      </span>
                    )}
                  </div>
                </div>
              );
            })}
          </div>
        </div>
      </div>

      {/* Bottom: Individual Resolved & Pending Audit Ledger */}
      {(recentEvaluated.length > 0 || upcomingPending.length > 0) && (
        <div className="rounded-md border border-slate-800/90 bg-slate-900/50 p-2.5">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex items-center gap-1 font-mono text-xs" role="group" aria-label="Xem dự báo đã có kết quả hoặc đang chờ">
              <button
                type="button"
                aria-pressed={auditTab === 'evaluated'}
                onClick={() => setAuditTab('evaluated')}
                className={`rounded border px-2 py-0.5 font-semibold transition ${
                  auditTab === 'evaluated'
                    ? 'border-cyan-500/50 bg-cyan-500/15 text-cyan-200'
                    : 'border-slate-800 bg-slate-900 text-slate-400 hover:text-slate-200'
                }`}
              >
                Đã có kết quả ({recentEvaluated.length})
              </button>
              <button
                type="button"
                aria-pressed={auditTab === 'pending'}
                onClick={() => setAuditTab('pending')}
                className={`rounded border px-2 py-0.5 font-semibold transition ${
                  auditTab === 'pending'
                    ? 'border-cyan-500/50 bg-cyan-500/15 text-cyan-200'
                    : 'border-slate-800 bg-slate-900 text-slate-400 hover:text-slate-200'
                }`}
              >
                Đang chờ ({upcomingPending.length})
              </button>
            </div>

            <div className="flex flex-wrap items-center gap-1 font-mono text-[11px]">
              <button
                type="button"
                aria-pressed={domainFilter === 'all'}
                onClick={() => setDomainFilter('all')}
                className={`rounded border px-1.5 py-0.5 transition ${
                  domainFilter === 'all'
                    ? 'border-slate-600 bg-slate-800 text-slate-100'
                    : 'border-slate-800 text-slate-400 hover:text-slate-200'
                }`}
              >
                Tất cả
              </button>
              {domainRows.slice(0, 5).map((d) => (
                <button
                  key={d.domain}
                  type="button"
                  aria-pressed={domainFilter === d.domain}
                  onClick={() => setDomainFilter(d.domain)}
                  className={`rounded border px-1.5 py-0.5 transition ${
                    domainFilter === d.domain
                      ? 'border-cyan-500/50 bg-cyan-500/15 text-cyan-200'
                      : 'border-slate-800 text-slate-400 hover:text-slate-200'
                  }`}
                >
                  {DOMAIN_META[d.domain]?.shortLabel ?? d.domain}
                </button>
              ))}
            </div>
          </div>

          {filteredRows.length === 0 ? (
            <p className="mt-2 font-mono text-xs text-slate-400">
              Chưa có bản ghi nào trong nhóm bộ lọc này.
            </p>
          ) : (
            <ul className="mt-2 divide-y divide-slate-800/80 font-mono text-xs">
              {filteredRows.slice(0, 8).map((row) => {
                const meta = DOMAIN_META[row.domain];
                return (
                  <li key={row.id} className="flex flex-wrap items-center justify-between gap-2 py-1.5">
                    <div className="min-w-0 flex-1">
                      <div className="flex flex-wrap items-center gap-1.5">
                        <span className="rounded border border-slate-700 bg-slate-900 px-1 py-0.2 text-[10px] text-cyan-300">
                          {meta?.shortLabel ?? row.domain}
                        </span>
                        <span className="truncate font-sans font-medium text-slate-200">
                          {row.label}
                        </span>
                      </div>
                      <div className="mt-0.5 text-[11px] text-slate-400 tabular-nums">
                        Phát hành {formatShortDate(row.issuedAt)} · Dự báo{' '}
                        <strong className="text-slate-200">{formatAuditValue(row, row.predicted)}</strong>{' '}
                        (đoán đơn giản {formatAuditValue(row, row.naiveBaseline)})
                      </div>
                    </div>

                    <div className="shrink-0 text-right text-[11px] tabular-nums">
                      {auditTab === 'evaluated' ? (
                        <>
                          <div className="text-slate-200">
                            Thực tế: <strong>{formatAuditValue(row, row.actual)}</strong>
                          </div>
                          <div
                            className={
                              row.beatBaseline ? 'text-emerald-300' : 'text-amber-300'
                            }
                          >
                            Sai số {row.modelError?.toFixed(3)}
                            {row.beatBaseline ? ' · Tốt hơn' : ' · Kém hơn'}
                          </div>
                        </>
                      ) : (
                        <>
                          <div className="text-amber-200">
                            Hạn: {formatShortDate(row.horizonAt)}
                          </div>
                          <div className="text-slate-400">Đang đợi kết quả</div>
                        </>
                      )}
                    </div>
                  </li>
                );
              })}
            </ul>
          )}
        </div>
      )}
    </section>
  );
});
