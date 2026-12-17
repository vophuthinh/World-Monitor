import { memo } from 'react';
import { ArrowsClockwise, Gauge, Warning, WarningOctagon } from '@phosphor-icons/react';
import type {
  CentralBankPolicyRate,
  CollectorId,
  EconomyHealthReport,
  ExpiredMacroMetricNotice,
  FredMacroMetric,
  VietnamLiveMacroPulse,
} from '@shared/types';
import { UsFlagIcon, VietnamFlagIcon } from '../ui/TacticalIcons';

export function ExpiredMacroNotices({ notices }: { notices: readonly ExpiredMacroMetricNotice[] }) {
  if (notices.length === 0) return null;
  return (
    <div className="mt-1.5 rounded border border-rose-500/45 bg-rose-950/35 px-2 py-1.5 font-mono text-[13px] text-rose-200">
      <div className="flex items-start gap-1.5 font-semibold">
        <Warning size={14} weight="duotone" aria-hidden="true" className="mt-0.5 shrink-0 text-rose-300" />
        <span>
          Không dùng {notices.length} chỉ báo trong điểm số (quá hạn hoặc không rõ kỳ/thời điểm lấy):
        </span>
      </div>
      <ul className="mt-0.5 space-y-0.5 text-[13px] text-rose-200">
        {notices.map((ex) => (
          <li key={ex.id}>
            • {ex.label} ({ex.sourceLabel}
            {ex.periodLabel ? ` · Kỳ ${ex.periodLabel}` : ''}
            )
          </li>
        ))}
      </ul>
    </div>
  );
}

const PILLAR_SHORT_NAME = { growth: 'Tăng trưởng', inflation: 'Lạm phát, tỷ giá, lãi suất', monetary: 'Tiền tệ và định giá' } as const;

const VN_LIVE_PULSE_HIGHLIGHTS: ReadonlyArray<{ id: string; shortLabel: string; signed?: boolean }> = [
  { id: 'vn-pmi', shortLabel: 'PMI Sản xuất' },
  { id: 'vn-iip', shortLabel: 'IIP Công nghiệp', signed: true },
  { id: 'vn-fdi-monthly', shortLabel: 'FDI thực hiện' },
  { id: 'vn-deposit-rate', shortLabel: 'Huy động 12–13T' },
  { id: 'vn-deposit-growth', shortLabel: 'Tiền gửi HT', signed: true },
  { id: 'vn-visitors', shortLabel: 'Khách quốc tế' },
];

const scoreColor = (score: number) => (score >= 70 ? '#22c55e' : score >= 52 ? '#fbbf24' : '#ef4444');

export const MacroHealthSection = memo(function MacroHealthSection({
  activeMacroReport,
  macroHealth,
  setMacroRegion,
  centralBankRates,
  fred,
  vnMacroPulse,
  onForceRefresh,
  refreshingIds,
}: {
  activeMacroReport: EconomyHealthReport;
  macroHealth: { vn: EconomyHealthReport | null; us: EconomyHealthReport | null };
  setMacroRegion: (region: 'VN' | 'US') => void;
  centralBankRates?: readonly CentralBankPolicyRate[];
  fred?: readonly FredMacroMetric[];
  vnMacroPulse?: VietnamLiveMacroPulse;
  onForceRefresh?: (collectorId: CollectorId | 'polymarket-news') => void;
  refreshingIds?: ReadonlySet<string>;
}) {
  const isRefreshingMacro = Boolean(
    refreshingIds?.has('markets-crypto') ||
      refreshingIds?.has('macro-worldbank') ||
      refreshingIds?.has('polymarket-news'),
  );
  const retainedCount = activeMacroReport.pillars.reduce(
    (sum, p) => sum + p.metrics.filter((m) => m.retained).length,
    0,
  );
  const importantFlags = activeMacroReport.warningFlags.filter((flag) => flag.severity !== 'good');
  const otherFlags = activeMacroReport.warningFlags.filter((flag) => flag.severity === 'good');
  const vnPulseHighlights =
    activeMacroReport.id === 'VN'
      ? VN_LIVE_PULSE_HIGHLIGHTS.flatMap((spec) => {
          const metric = activeMacroReport.pillars
            .flatMap((p) => p.metrics)
            .find((m) => m.id === spec.id);
          return metric ? [{ ...spec, metric }] : [];
        })
      : [];
  const sofrMetric = fred?.find((m) => m.id === 'SOFR');
  const anyCbRetained = Boolean(centralBankRates?.some((r) => r.retained));

  return (
      <section className="rounded-lg border border-slate-800 bg-[#0a1220] p-3">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h2 className="flex items-center gap-1.5 font-mono text-sm font-semibold tracking-wider text-slate-200">
            <Gauge size={14} weight="duotone" className="shrink-0 text-cyan-400" />
            <span>SỨC KHỎE &amp; CHẾ ĐỘ VĨ MÔ</span>
          </h2>
          <div className="flex flex-wrap items-center gap-1 font-mono text-xs">
            {macroHealth.vn && (
              <button
                type="button"
                onClick={() => setMacroRegion('VN')}
                aria-pressed={activeMacroReport.id === 'VN'}
                className={`inline-flex min-h-8 items-center gap-1.5 rounded-md border px-2.5 py-1 font-semibold transition sm:min-h-7 ${
                  activeMacroReport.id === 'VN'
                    ? 'border-cyan-500/55 bg-cyan-500/15 text-cyan-200'
                    : 'border-slate-800 bg-slate-900/75 text-slate-400 hover:text-slate-200'
                }`}
              >
                <VietnamFlagIcon size={13} />
                <span>Việt Nam ({macroHealth.vn.compositeScore})</span>
              </button>
            )}
            {macroHealth.us && (
              <button
                type="button"
                onClick={() => setMacroRegion('US')}
                aria-pressed={activeMacroReport.id === 'US'}
                className={`inline-flex min-h-8 items-center gap-1.5 rounded-md border px-2.5 py-1 font-semibold transition sm:min-h-7 ${
                  activeMacroReport.id === 'US'
                    ? 'border-cyan-500/55 bg-cyan-500/15 text-cyan-200'
                    : 'border-slate-800 bg-slate-900/75 text-slate-400 hover:text-slate-200'
                }`}
              >
                <UsFlagIcon size={13} />
                <span>Mỹ · FRED ({macroHealth.us.compositeScore})</span>
              </button>
            )}
            {onForceRefresh && (
              <button
                type="button"
                disabled={isRefreshingMacro}
                onClick={() => {
                  onForceRefresh('markets-crypto');
                  onForceRefresh('macro-worldbank');
                  onForceRefresh('polymarket-news');
                }}
                title="Làm mới dữ liệu FRED & World Bank"
                aria-label="Làm mới dữ liệu FRED và World Bank"
                className="inline-flex min-h-8 min-w-8 items-center justify-center rounded-md border border-slate-700 bg-slate-900/75 text-slate-300 transition hover:border-cyan-400/50 hover:text-cyan-200 disabled:opacity-50 sm:min-h-7 sm:min-w-7"
              >
                <ArrowsClockwise
                  size={12}
                  className={isRefreshingMacro ? 'animate-spin text-cyan-300' : ''}
                />
              </button>
            )}
          </div>
        </div>

        <div className="mt-2.5 rounded-md border border-slate-800 bg-slate-900/65 p-2.5">
          <div className="flex items-start justify-between gap-2">
            <div className="min-w-0">
              <div className="font-mono text-xs text-slate-300">{activeMacroReport.subtitle}</div>
              <div className="mt-1 flex flex-wrap items-center gap-1.5">
                <span
                  className={`inline-flex items-center gap-1 rounded border px-2 py-0.5 font-mono text-xs font-bold ${
                    !activeMacroReport.regime
                      ? 'border-slate-500/40 bg-slate-500/10 text-slate-300'
                      : activeMacroReport.regime === 'soft_landing'
                      ? 'border-emerald-500/50 bg-emerald-500/20 text-emerald-200'
                      : activeMacroReport.regime === 'overheating'
                        ? 'border-amber-500/50 bg-amber-500/20 text-amber-200'
                        : activeMacroReport.regime === 'early_slowdown'
                          ? 'border-orange-500/50 bg-orange-500/20 text-orange-200'
                          : 'border-rose-500/55 bg-rose-500/20 text-rose-200'
                  }`}
                >
                  {activeMacroReport.regimeLabel}
                </span>
                {activeMacroReport.recessionProb12m !== undefined && (
                  <span
                    title="Tín hiệu xác suất suy thoái 12 tháng riêng theo công thức NY Fed (độ dốc lợi suất 10Y-3M), không phải dự báo GDP/CPI của hệ thống"
                    className={`inline-flex items-center rounded border px-1.5 py-0.5 font-mono text-xs font-semibold tabular-nums ${
                      activeMacroReport.recessionProb12m >= 40
                        ? 'border-rose-500/45 bg-rose-500/15 text-rose-200'
                        : activeMacroReport.recessionProb12m >= 28
                          ? 'border-amber-500/45 bg-amber-500/15 text-amber-200'
                          : 'border-cyan-500/40 bg-cyan-500/10 text-cyan-200'
                    }`}
                  >
                    NY Fed (10Y-3M): {activeMacroReport.recessionProb12m.toFixed(1)}%
                  </span>
                )}
              </div>
            </div>
            <div className="shrink-0 text-right font-mono tabular-nums">
              <div className="text-lg font-extrabold leading-none text-slate-100">
                {activeMacroReport.compositeScore}
                <span className="text-xs font-normal text-slate-400">/100</span>
              </div>
              <div className="mt-0.5 text-xs text-slate-400">Điểm chế độ</div>
            </div>
          </div>

          <ul aria-label="Điểm ba trụ cột" className="mt-2.5 space-y-1.5">
            {activeMacroReport.pillars.map((pillar) => (
              <li key={pillar.id} className="grid grid-cols-[1fr_92px_28px] items-center gap-2 text-xs text-slate-200">
                <span className="truncate">{PILLAR_SHORT_NAME[pillar.id]}</span>
                <span className="h-1.5 overflow-hidden rounded-full bg-slate-800">
                  <span
                    className="block h-full rounded-full"
                    style={{ width: `${pillar.score}%`, backgroundColor: scoreColor(pillar.score) }}
                  />
                </span>
                <span className="text-right font-mono font-bold tabular-nums">{pillar.score}</span>
              </li>
            ))}
          </ul>
          <p className="mt-2 text-xs leading-relaxed text-slate-200">
            {activeMacroReport.regimeSummary}
          </p>
          <p className="mt-1 text-xs leading-snug text-slate-400">
            Điểm mô tả dữ liệu đã công bố, không phải dự báo GDP hay CPI.
          </p>
          {retainedCount > 0 && (
            <div className="mt-2 flex items-start gap-1.5 rounded border border-amber-500/45 bg-amber-950/35 px-2 py-1.5 font-mono text-xs text-amber-200">
              <ArrowsClockwise size={13} className="mt-0.5 shrink-0 text-amber-300" />
              <span>Có {retainedCount} chỉ báo đang giữ lại số phiên trước (dưới 7 ngày) do nguồn tạm lỗi ở lần quét gần nhất.</span>
            </div>
          )}
          <ExpiredMacroNotices notices={activeMacroReport.expiredMetrics ?? []} />

          {importantFlags.length > 0 && (
            <ul className="mt-2 divide-y divide-slate-800 rounded-md border border-slate-700 bg-[#0a1220]">
              {importantFlags.map((flag, idx) => (
                <li
                  key={idx}
                  className={`flex items-start gap-1.5 border-l-4 px-2.5 py-1.5 text-xs leading-snug text-slate-100 ${
                    flag.severity === 'critical' ? 'border-l-rose-500' : 'border-l-amber-500'
                  }`}
                >
                  {flag.severity === 'critical' ? (
                    <WarningOctagon size={14} weight="fill" aria-hidden="true" className="mt-0.5 shrink-0 text-rose-400" />
                  ) : (
                    <Warning size={14} weight="duotone" aria-hidden="true" className="mt-0.5 shrink-0 text-amber-300" />
                  )}
                  <span>{flag.text}</span>
                </li>
              ))}
            </ul>
          )}
          {activeMacroReport.quadrant && (
            <details className="mt-2 rounded-md border border-slate-800 bg-[#0a1220] p-2 font-mono">
              <summary className="cursor-pointer text-xs font-medium text-cyan-300">Xem ma trận 4 pha vĩ mô</summary>
              <div className="mb-1.5 mt-2 flex flex-wrap items-center justify-between gap-1 text-xs text-slate-300">
                <span className="font-semibold text-slate-200">
                  Ma trận 4 pha (GIP / All-Weather)
                </span>
                <span className="tabular-nums text-slate-400">
                  Growth Z{' '}
                  {activeMacroReport.growthZ !== undefined && activeMacroReport.growthZ >= 0
                    ? '+'
                    : ''}
                  {activeMacroReport.growthZ?.toFixed(2) ?? '0.00'}σ · Infl Z{' '}
                  {activeMacroReport.inflationZ !== undefined && activeMacroReport.inflationZ >= 0
                    ? '+'
                    : ''}
                  {activeMacroReport.inflationZ?.toFixed(2) ?? '0.00'}σ
                </span>
              </div>
              <div className="grid grid-cols-2 gap-1.5 text-xs">
                {(
                  [
                    {
                      id: 'Q1_GOLDILOCKS',
                      short: 'Q1 · Goldilocks',
                      desc: 'Tăng trưởng tăng · Lạm phát hạ',
                      activeCls: 'border-emerald-400/70 bg-emerald-500/20 text-emerald-200',
                    },
                    {
                      id: 'Q2_REFLATION',
                      short: 'Q2 · Reflation',
                      desc: 'Tăng trưởng tăng · Lạm phát tăng',
                      activeCls: 'border-amber-400/70 bg-amber-500/20 text-amber-200',
                    },
                    {
                      id: 'Q4_DEFLATION',
                      short: 'Q4 · Giảm tốc',
                      desc: 'Tăng trưởng chậm · Lạm phát hạ',
                      activeCls: 'border-sky-400/65 bg-sky-500/20 text-sky-200',
                    },
                    {
                      id: 'Q3_STAGFLATION',
                      short: 'Q3 · Đình lạm',
                      desc: 'Tăng trưởng chậm · Lạm phát tăng',
                      activeCls: 'border-rose-400/70 bg-rose-500/22 text-rose-200',
                    },
                  ] as const
                ).map((q) => {
                  const isCurrent = activeMacroReport.quadrant === q.id;
                  return (
                    <div
                      key={q.id}
                      className={`rounded border px-2 py-1.5 transition ${
                        isCurrent
                          ? `${q.activeCls} font-bold shadow-xs`
                          : 'border-slate-800 bg-slate-900/70 text-slate-300'
                      }`}
                    >
                      <div className="flex items-center justify-between gap-1">
                        <span className="truncate">{q.short}</span>
                        {isCurrent && <span className="shrink-0 text-xs">Hiện tại</span>}
                      </div>
                      <div className={`mt-0.5 text-xs ${isCurrent ? 'opacity-95' : 'text-slate-400'}`}>
                        {q.desc}
                      </div>
                    </div>
                  );
                })}
              </div>
            </details>
          )}

          {otherFlags.length > 0 && (
            <details className="mt-2 rounded-md border border-slate-800 bg-[#0a1220] px-2.5 py-1.5 text-xs text-slate-200">
              <summary className="cursor-pointer font-medium">Xem {otherFlags.length} tín hiệu bổ sung</summary>
              <ul className="mt-2 space-y-1">
                {otherFlags.map((flag, idx) => (
                  <li key={idx} className="rounded border border-emerald-500/35 bg-emerald-950/25 px-2 py-1 text-emerald-200">
                    ✓ {flag.text}
                  </li>
                ))}
              </ul>
            </details>
          )}
        </div>

        {vnPulseHighlights.length > 0 && (
          <div
            aria-label="Xung lực vĩ mô Việt Nam mới nhất"
            className="mt-2 grid grid-cols-2 gap-1.5 sm:grid-cols-3"
          >
            {vnPulseHighlights.map(({ id, shortLabel, signed, metric }) => {
              const prefix = signed && metric.actual > 0 ? '+' : '';
              const formattedValue =
                metric.unit === 'pts'
                  ? `${metric.actual.toFixed(1)} pts`
                  : metric.unit.startsWith('%')
                    ? `${prefix}${metric.actual.toFixed(2)}${metric.unit}`
                    : `${prefix}${metric.actual.toFixed(2)} ${metric.unit}`;
              return (
                <div
                  key={id}
                  className="min-w-0 rounded-md border border-slate-800 bg-slate-900/65 px-2 py-1.5 font-mono"
                >
                  <div className="flex items-center justify-between gap-1">
                    <span className="truncate text-xs text-slate-300">{shortLabel}</span>
                    <span
                      className={`h-1.5 w-1.5 shrink-0 rounded-full ${
                        metric.status === 'good'
                          ? 'bg-emerald-400'
                          : metric.status === 'watch'
                            ? 'bg-amber-400'
                            : 'bg-rose-400'
                      }`}
                    />
                  </div>
                  <div className="mt-0.5 truncate text-xs font-bold tabular-nums text-cyan-200">
                    {formattedValue}
                  </div>
                  <div className="mt-0.5 truncate text-[11px] text-slate-400">
                    {metric.periodLabel}
                    {metric.sourceLabel ? ` · ${metric.sourceLabel}` : ''}
                  </div>
                </div>
              );
            })}
          </div>
        )}

        {centralBankRates && centralBankRates.length > 0 && (
          <div
            aria-label="Lãi suất điều hành ngân hàng trung ương lớn"
            className="mt-2 rounded-md border border-slate-800 bg-slate-900/65 p-2 font-mono"
          >
            <div className="mb-1.5 flex flex-wrap items-center justify-between gap-1 text-xs">
              <span className="font-semibold text-slate-200">
                Lãi suất Điều hành NHTW Lớn (BIS · NY Fed · NHNN)
              </span>
              <span className={anyCbRetained ? 'text-amber-300' : 'text-slate-400'}>
                {sofrMetric ? `SOFR ${sofrMetric.value.toFixed(2)}% · ` : ''}
                {anyCbRetained ? 'BIS SDMX (Giữ lại)' : 'BIS SDMX'}
              </span>
            </div>
            <div className="grid grid-cols-2 gap-1.5 sm:grid-cols-3">
              {centralBankRates.map((cb) => {
                const delta = cb.changeBps ?? 0;
                return (
                  <div
                    key={cb.code}
                    className={`min-w-0 rounded border px-2 py-1 ${
                      cb.retained
                        ? 'border-amber-500/35 bg-[#0a1220]'
                        : 'border-slate-800 bg-[#0a1220]'
                    }`}
                  >
                    <div className="flex items-center justify-between gap-1 text-[11px]">
                      <span className="truncate font-semibold text-slate-300">
                        {cb.code} · {cb.bank}
                      </span>
                      {delta !== 0 && (
                        <span
                          className={`shrink-0 tabular-nums ${
                            delta > 0 ? 'text-amber-300' : 'text-emerald-300'
                          }`}
                        >
                          {delta > 0 ? '+' : ''}
                          {delta}bp
                        </span>
                      )}
                    </div>
                    <div className="mt-0.5 text-xs font-bold tabular-nums text-cyan-200">
                      {cb.ratePct.toFixed(2)}%
                    </div>
                    <div className="truncate text-[11px] text-slate-400">
                      {cb.code === 'US' && sofrMetric
                        ? `SOFR ${sofrMetric.value.toFixed(2)}%`
                        : `${cb.countryVi} · ${cb.date}`}
                    </div>
                  </div>
                );
              })}
              {(vnMacroPulse?.sbvPolicyRatePct !== undefined ||
                vnMacroPulse?.interbankRatePct !== undefined) && (
                <div className="min-w-0 rounded border border-cyan-500/30 bg-cyan-950/20 px-2 py-1">
                  <div className="flex items-center justify-between gap-1 text-[11px]">
                    <span className="truncate font-semibold text-cyan-200">VN · NHNN</span>
                    <span className="shrink-0 text-slate-400">VND</span>
                  </div>
                  <div className="mt-0.5 text-xs font-bold tabular-nums text-cyan-200">
                    {(vnMacroPulse.sbvPolicyRatePct ?? vnMacroPulse.interbankRatePct)!.toFixed(2)}%
                  </div>
                  <div className="truncate text-[11px] text-slate-400">
                    {vnMacroPulse.sbvPolicyRatePct !== undefined &&
                    vnMacroPulse.interbankRatePct !== undefined
                      ? `LNH O/N ${vnMacroPulse.interbankRatePct.toFixed(2)}%`
                      : vnMacroPulse.sbvPolicyRatePct !== undefined
                        ? 'Tái cấp vốn NHNN'
                        : 'Liên ngân hàng O/N'}
                  </div>
                </div>
              )}
            </div>
          </div>
        )}

        <details className="mt-2 rounded-md border border-slate-800 bg-slate-900/50 p-2.5">
          <summary className="cursor-pointer text-xs font-semibold text-slate-200">Xem chi tiết các chỉ báo vĩ mô</summary>
          <div className="mt-2.5 space-y-2">
            {activeMacroReport.pillars.map((pillar) => (
              <div
                key={pillar.id}
                className="rounded-md border border-slate-800 bg-[#0a1220] px-2.5 py-2"
              >
                <div className="mb-1.5 flex items-center justify-between font-mono text-xs">
                  <span className="font-bold text-slate-200">{pillar.title}</span>
                  <span
                    className={`rounded px-1.5 py-0.5 font-bold tabular-nums ${
                      pillar.score >= 70
                        ? 'bg-emerald-500/15 text-emerald-300'
                        : pillar.score >= 52
                          ? 'bg-amber-500/15 text-amber-300'
                          : 'bg-rose-500/20 text-rose-300'
                    }`}
                  >
                    {pillar.score}/100
                  </span>
                </div>

                <div className="divide-y divide-slate-800/75">
                  {pillar.metrics.map((m) => (
                    <div
                      key={m.id}
                      className="flex items-center justify-between gap-2 py-1.5 first:pt-0 last:pb-0"
                    >
                      <div className="min-w-0">
                        <div className="flex items-center gap-1.5">
                          <span
                            className={`h-1.5 w-1.5 shrink-0 rounded-full ${
                              m.status === 'good'
                                ? 'bg-emerald-400'
                                : m.status === 'watch'
                                  ? 'bg-amber-400'
                                  : 'bg-rose-400'
                            }`}
                          />
                          <span className="text-xs font-medium text-slate-100">
                            {m.name}
                          </span>
                        </div>
                        <div className="mt-0.5 flex flex-wrap items-center gap-1 font-mono text-xs text-slate-300">
                          {m.sourceLabel && (
                            <span className="rounded border border-slate-800 bg-slate-900/80 px-1 py-0.5 text-slate-300">
                              {m.sourceLabel}
                            </span>
                          )}
                          <span className="rounded border border-cyan-500/25 bg-cyan-950/30 px-1 py-0.5 text-cyan-200/90">
                            Kỳ: {m.periodLabel}
                          </span>
                          {m.scored === false && (
                            <span className="rounded border border-slate-700 bg-slate-800/80 px-1 py-0.5 text-slate-300">
                              Tham khảo · không chấm điểm
                            </span>
                          )}
                          {m.retained ? (
                            <span
                              title="Nguồn không trả dữ liệu mới ở lần quét gần nhất; đang hiển thị số giữ lại từ phiên thành công trước đó"
                              className="rounded border border-amber-500/50 bg-amber-500/15 px-1 py-0.5 font-semibold text-amber-200"
                            >
                              Giữ lại
                            </span>
                          ) : (
                            <span className="rounded border border-emerald-500/30 bg-emerald-500/10 px-1 py-0.5 text-emerald-300">
                              Lấy thành công
                            </span>
                          )}
                        </div>
                        <div className="mt-0.5 flex flex-wrap items-center gap-1.5 font-mono text-xs text-slate-400">
                          <span>
                            {m.benchmarkLabel}: {m.benchmarkValue.toLocaleString('en-US')}
                            {m.unit.startsWith('%') ? m.unit : m.unit === '₫' ? '₫' : ` ${m.unit}`}
                          </span>
                          {m.trendLabel && (
                            <span className="rounded bg-slate-900 px-1 py-0.5 text-slate-300">
                              {m.trendLabel}
                            </span>
                          )}
                        </div>
                      </div>

                      <div className="shrink-0 text-right font-mono tabular-nums">
                        <div className="text-xs font-bold text-cyan-200">
                          {m.unit === '₫'
                            ? `${m.actual.toLocaleString('en-US')}₫`
                            : `${m.actual.toFixed(2)}${m.unit.startsWith('%') ? m.unit : ` ${m.unit}`}`}
                        </div>
                        <div
                          className={`text-xs font-semibold ${
                            m.status === 'good'
                              ? 'text-emerald-400'
                              : m.status === 'watch'
                                ? 'text-amber-300'
                                : 'text-rose-400'
                          }`}
                        >
                          Δ {m.deltaVsBenchmark >= 0 ? '+' : ''}
                          {m.deltaVsBenchmark.toFixed(2)}
                          {m.unit.includes('%') || m.unit === '₫' ? '%' : ''}
                        </div>
                      </div>
                    </div>
                  ))}
                </div>
              </div>
            ))}
          </div>
        </details>
      </section>
  );
});
