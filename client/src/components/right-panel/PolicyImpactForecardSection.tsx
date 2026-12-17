import { memo, useMemo } from 'react';
import {
  ArrowSquareOut,
  Buildings,
  ChartLineUp,
  ClockCountdown,
  Scales,
} from '@phosphor-icons/react';
import {
  type PolicyPressureLevel,
  buildVietnamPolicyForecard,
} from '@shared/policy-forecard';
import type { PolicyLegalSnapshot } from '@shared/types';
import { safeHref } from '../../lib/safe-href';
import { probabilityTone } from './shared';

export interface PolicyImpactForecardSectionProps {
  now?: number;
  policyLegal?: PolicyLegalSnapshot | null;
  onOpenStockChart?: (ticker: string) => void;
  onJumpToHpt?: () => void;
}

function pressureBadgeStyle(level: PolicyPressureLevel): string {
  switch (level) {
    case 'high':
      return 'border-rose-500/50 bg-rose-500/20 text-rose-200';
    case 'moderate':
      return 'border-amber-500/50 bg-amber-500/18 text-amber-200';
    case 'low':
      return 'border-emerald-500/45 bg-emerald-500/15 text-emerald-300';
  }
}

export const PolicyImpactForecardSection = memo(function PolicyImpactForecardSection({
  now,
  policyLegal,
  onOpenStockChart,
  onJumpToHpt,
}: PolicyImpactForecardSectionProps) {
  const forecard = useMemo(
    () => buildVietnamPolicyForecard(policyLegal, now),
    [policyLegal, now],
  );

  const { pipeline, domains, countdowns } = forecard;

  return (
    <section
      aria-label="Forecard tác động pháp lý và đường ống lập pháp 30 đến 90 ngày"
      className="border-b border-slate-800/80 bg-slate-900/40 px-3 py-2.5"
    >
      <div className="rounded-lg border border-slate-800 bg-[#0a1220] p-3">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-1.5">
            <Scales
              size={14}
              weight="duotone"
              aria-hidden="true"
              className="shrink-0 text-cyan-300"
            />
            <h3 className="font-mono text-xs font-bold tracking-wide text-cyan-300">
              FORECARD · ĐỘ RUNG PHÁP LÝ &amp; ĐƯỜNG ỐNG LẬP PHÁP ({forecard.horizonLabel})
            </h3>
          </div>
          <div className="flex flex-wrap items-center gap-1.5 font-mono text-[11px] text-slate-300 tabular-nums">
            <span className="rounded border border-amber-500/40 bg-amber-500/12 px-1.5 py-0.5 text-amber-200">
              Lấy ý kiến: {pipeline.openDraftsCount}
            </span>
            <span className="rounded border border-cyan-500/40 bg-cyan-500/12 px-1.5 py-0.5 text-cyan-200">
              Sắp hiệu lực: {pipeline.upcomingEffectiveCount}
            </span>
            <span className="rounded border border-teal-500/40 bg-teal-500/12 px-1.5 py-0.5 text-teal-200">
              Mới áp dụng: {pipeline.recentActiveCount}
            </span>
            <span className="rounded border border-sky-500/40 bg-sky-500/12 px-1.5 py-0.5 text-sky-200">
              Sửa đổi/Thay thế: {pipeline.hubAmendmentsCount}
            </span>
          </div>
        </div>

        {/* 5 Regulatory Domain Scorecards */}
        <div className="mt-2.5 grid gap-1.5 sm:grid-cols-2 @4xl:grid-cols-3">
          {domains.map((dom) => {
            const tone = probabilityTone(dom.score);
            return (
              <div
                key={dom.id}
                data-policy-domain={dom.id}
                className="flex flex-col justify-between rounded-md border border-slate-800/95 bg-slate-900/65 p-2"
              >
                <div>
                  <div className="flex items-start justify-between gap-1.5">
                    <span className="text-xs font-semibold leading-snug text-slate-100">
                      {dom.labelVi}
                    </span>
                    <span className={`shrink-0 font-mono text-xs font-bold tabular-nums ${tone.text}`}>
                      {dom.score}/100
                    </span>
                  </div>

                  <div className="mt-1 h-1 overflow-hidden rounded bg-slate-800" aria-hidden="true">
                    <div
                      className="h-full rounded transition-all"
                      style={{ width: `${dom.score}%`, backgroundColor: tone.bar }}
                    />
                  </div>

                  <div className="mt-1.5 flex flex-wrap items-center gap-1">
                    <span
                      className={`rounded border px-1.5 py-px font-mono text-[10px] font-semibold ${pressureBadgeStyle(
                        dom.level,
                      )}`}
                    >
                      {dom.statusLabelVi}
                    </span>
                    {dom.pillarResolutions.map((nq) => (
                      <span
                        key={nq}
                        className="rounded border border-cyan-500/45 bg-cyan-500/15 px-1 py-px font-mono text-[10px] font-semibold text-cyan-200"
                      >
                        NQ {nq}
                      </span>
                    ))}
                    {dom.hptRelevant && (
                      <button
                        type="button"
                        data-policy-hpt-catalyst={dom.id}
                        onClick={() => onJumpToHpt?.()}
                        title="Xem tác động nhu cầu tuân thủ & giải pháp CNTT/HSOC tại chuyên mục HPT"
                        className="inline-flex items-center gap-0.5 rounded border border-emerald-500/50 bg-emerald-500/15 px-1.5 py-px font-mono text-[10px] font-semibold text-emerald-200 transition hover:border-emerald-400 hover:bg-emerald-500/28"
                      >
                        <Buildings size={10} weight="duotone" aria-hidden="true" />
                        <span>Xúc tác tuân thủ HPT</span>
                      </button>
                    )}
                  </div>

                  <p className="mt-1 line-clamp-2 text-[11px] leading-snug text-slate-400">
                    {dom.driversVi.slice(0, 2).join(' · ')}
                  </p>
                </div>

                <div className="mt-2 flex flex-wrap items-center gap-1 border-t border-slate-800/80 pt-1.5 font-mono text-[10px]">
                  <span className="inline-flex items-center gap-0.5 text-slate-400">
                    <ChartLineUp size={10} aria-hidden="true" />
                    <span>Mã:</span>
                  </span>
                  {dom.tickers.map((ticker) => (
                    <button
                      key={ticker}
                      type="button"
                      data-policy-ticker={ticker}
                      onClick={() => onOpenStockChart?.(ticker)}
                      title={`Mở biểu đồ kỹ thuật mã ${ticker}`}
                      className="rounded border border-slate-700/90 bg-slate-800/80 px-1.5 py-px font-bold text-cyan-200 transition hover:border-cyan-400/60 hover:bg-cyan-500/20"
                    >
                      {ticker}
                    </button>
                  ))}
                </div>
              </div>
            );
          })}
        </div>

        {/* Compliance & Consultation Countdowns */}
        {countdowns.length > 0 && (
          <div className="mt-2.5 border-t border-slate-800/80 pt-2">
            <div className="flex items-center justify-between gap-1.5">
              <span className="inline-flex items-center gap-1 font-mono text-[11px] font-semibold text-slate-200">
                <ClockCountdown size={12} weight="bold" aria-hidden="true" className="text-amber-300" />
                <span>Đếm ngược Góp ý &amp; Hiệu lực Thi hành gần nhất</span>
              </span>
              <span className="font-mono text-[10px] text-slate-400">
                Tối đa 4 mốc gần nhất
              </span>
            </div>
            <ul className="mt-1.5 grid gap-1.5 sm:grid-cols-2">
              {countdowns.map((cd) => {
                const href = safeHref(cd.url);
                return (
                  <li
                    key={cd.id}
                    className="flex items-center justify-between gap-2 rounded border border-slate-800/90 bg-slate-900/55 px-2 py-1.5 text-xs"
                  >
                    <div className="min-w-0 flex-1">
                      <div className="flex flex-wrap items-center gap-1 font-mono text-[10px]">
                        <span
                          className={`rounded border px-1 py-px font-semibold ${
                            cd.kind === 'comment_deadline'
                              ? 'border-amber-500/45 bg-amber-500/15 text-amber-200'
                              : 'border-cyan-500/45 bg-cyan-500/15 text-cyan-200'
                          }`}
                        >
                          {cd.kindLabelVi}
                        </span>
                        {cd.docCode && (
                          <span className="font-bold text-cyan-200">{cd.docCode}</span>
                        )}
                      </div>
                      {href ? (
                        <a
                          href={href}
                          target="_blank"
                          rel="noopener noreferrer"
                          className="mt-0.5 line-clamp-1 block text-xs text-slate-200 transition hover:text-cyan-200"
                        >
                          {cd.title}
                        </a>
                      ) : (
                        <p className="mt-0.5 line-clamp-1 text-xs text-slate-200">{cd.title}</p>
                      )}
                    </div>
                    <div className="shrink-0 text-right font-mono tabular-nums">
                      <div className="text-xs font-bold text-amber-300">
                        Còn {cd.daysRemaining}N
                      </div>
                      <div className="flex items-center justify-end gap-0.5 text-[10px] text-slate-400">
                        <span>{cd.dateLabel}</span>
                        {href && <ArrowSquareOut size={10} aria-hidden="true" />}
                      </div>
                    </div>
                  </li>
                );
              })}
            </ul>
          </div>
        )}
      </div>
    </section>
  );
});
