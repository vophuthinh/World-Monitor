import { useMemo } from 'react';
import {
  ArrowSquareOut,
  Buildings,
  ChartLineUp,
  Cpu,
  ShieldCheck,
  ShieldWarning,
  Sparkle,
  Warning,
} from '@phosphor-icons/react';
import {
  type HptBrandPostureLevel,
  type HptDemandPillarId,
  type HptPillarLevel,
  buildHptExecutiveForecard,
} from '@shared/hpt-forecard';
import type {
  CloudflareRadarSnapshot,
  HptCompanyIntelSnapshot,
  MarketSnapshot,
  PolicyLegalSnapshot,
  TechCyberSnapshot,
} from '@shared/types';
import { safeHref } from '../../lib/safe-href';
import { MiniSparkline, probabilityTone } from './shared';

export interface HptExecutiveForecardSectionProps {
  now?: number;
  hptIntel?: HptCompanyIntelSnapshot | null;
  policyLegal?: PolicyLegalSnapshot | null;
  techCyber?: TechCyberSnapshot | null;
  cloudflareRadar?: CloudflareRadarSnapshot | null;
  markets?: MarketSnapshot | null;
  onOpenStockChart?: (symbol: string) => void;
}

function pillarBadgeStyle(level: HptPillarLevel): string {
  switch (level) {
    case 'high':
      return 'border-emerald-500/50 bg-emerald-500/18 text-emerald-200';
    case 'moderate':
      return 'border-cyan-500/45 bg-cyan-500/15 text-cyan-200';
    case 'low':
      return 'border-slate-700 bg-slate-800/80 text-slate-300';
  }
}

function PillarIcon({ id }: { id: HptDemandPillarId }) {
  switch (id) {
    case 'hsoc_cyber':
      return <ShieldCheck size={12} weight="duotone" aria-hidden="true" className="shrink-0 text-emerald-300" />;
    case 'cloud_microsoft':
      return <Cpu size={12} weight="duotone" aria-hidden="true" className="shrink-0 text-cyan-300" />;
    case 'gov_banking_si':
      return <Buildings size={12} weight="duotone" aria-hidden="true" className="shrink-0 text-sky-300" />;
  }
}

function brandPostureStyle(level: HptBrandPostureLevel): string {
  switch (level) {
    case 'critical_active_dns':
      return 'border-rose-500/55 bg-rose-950/35 text-rose-200';
    case 'watch_inactive_certs':
      return 'border-amber-500/50 bg-amber-950/30 text-amber-200';
    case 'nominal':
      return 'border-emerald-500/40 bg-emerald-950/20 text-emerald-200';
  }
}

function BrandPostureIcon({ level }: { level: HptBrandPostureLevel }) {
  switch (level) {
    case 'critical_active_dns':
      return <ShieldWarning size={13} weight="fill" aria-hidden="true" className="shrink-0 text-rose-300" />;
    case 'watch_inactive_certs':
      return <Warning size={13} weight="fill" aria-hidden="true" className="shrink-0 text-amber-300" />;
    case 'nominal':
      return <ShieldCheck size={13} weight="duotone" aria-hidden="true" className="shrink-0 text-emerald-300" />;
  }
}

export function HptExecutiveForecardSection({
  now,
  hptIntel,
  policyLegal,
  techCyber,
  cloudflareRadar,
  markets,
  onOpenStockChart,
}: HptExecutiveForecardSectionProps) {
  const hptStock = hptIntel?.stock;
  const hptItems = hptIntel?.items;
  const hptBrandRadar = hptIntel?.brandRadar;
  const hptInfostealer = hptIntel?.infostealerPosture;
  const forecard = useMemo(
    () =>
      buildHptExecutiveForecard({
        now,
        hptIntel,
        policyLegal,
        techCyber,
        cloudflareRadar,
        markets,
      }),
    [
      now,
      hptIntel,
      hptStock,
      hptItems,
      hptBrandRadar,
      hptInfostealer,
      policyLegal,
      techCyber,
      cloudflareRadar,
      markets,
    ],
  );

  const { demandScore, outlookLabel, demandPillars, mediaStockPulse, brandPosture } = forecard;
  const demandTone = probabilityTone(100 - demandScore);

  return (
    <section
      aria-label="Dự báo nhu cầu dịch vụ đấu thầu HPT, sắc thái thanh khoản và bảo vệ thương hiệu"
      className="border-b border-slate-800/80 bg-slate-900/40 px-3 py-2.5"
    >
      <div className="rounded-lg border border-slate-800 bg-[#0a1220] p-3">
        {/* Header: Composite 30-90d Demand Catalyst Score */}
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-1.5">
            <Buildings
              size={14}
              weight="duotone"
              aria-hidden="true"
              className="shrink-0 text-cyan-300"
            />
            <h3 className="font-mono text-xs font-bold tracking-wide text-cyan-300">
              DỰ BÁO HPT · NHU CẦU DỊCH VỤ, TÂM LÝ THỊ TRƯỜNG &amp; THƯƠNG HIỆU ({forecard.horizonLabel})
            </h3>
          </div>
          <div className="flex items-center gap-1.5 font-mono text-xs tabular-nums">
            <span className="rounded border border-cyan-500/45 bg-cyan-500/15 px-1.5 py-0.5 font-bold text-cyan-200">
              Cầu tổng hợp: {demandScore}/100
            </span>
            <span
              className={`rounded border px-1.5 py-0.5 text-[11px] font-semibold ${
                demandScore >= 60
                  ? 'border-emerald-500/50 bg-emerald-500/18 text-emerald-200'
                  : demandScore >= 30
                    ? 'border-cyan-500/45 bg-cyan-500/15 text-cyan-200'
                    : 'border-slate-700 bg-slate-800/80 text-slate-300'
              }`}
            >
              {outlookLabel}
            </span>
          </div>
        </div>

        {/* 1. Three Business-Line Demand Pillars */}
        <div className="mt-2.5 grid grid-cols-1 gap-1.5 sm:grid-cols-3">
          {demandPillars.map((pillar) => (
            <div
              key={pillar.id}
              data-hpt-pillar={pillar.id}
              className="flex min-w-0 flex-col justify-between rounded-md border border-slate-800/95 bg-slate-900/65 p-2"
            >
              <div>
                <div className="flex items-start justify-between gap-1.5">
                  <span className="inline-flex items-center gap-1 text-xs font-semibold leading-snug text-slate-100">
                    <PillarIcon id={pillar.id} />
                    <span>{pillar.labelVi}</span>
                  </span>
                  <span className="shrink-0 font-mono text-xs font-bold text-cyan-200 tabular-nums">
                    {pillar.score}/100
                  </span>
                </div>

                <div className="mt-1 flex items-center gap-1.5">
                  <span
                    className={`rounded border px-1.5 py-px font-mono text-[11px] font-semibold ${pillarBadgeStyle(
                      pillar.level,
                    )}`}
                  >
                    {pillar.statusLabelVi}
                  </span>
                  <div className="h-1 flex-1 overflow-hidden rounded bg-slate-800" aria-hidden="true">
                    <div
                      className="h-full rounded bg-cyan-400"
                      style={{
                        width: `${pillar.score}%`,
                        backgroundColor: pillar.score >= 60 ? '#22c55e' : demandTone.bar,
                      }}
                    />
                  </div>
                </div>

                <p className="mt-1.5 line-clamp-2 text-[11px] leading-snug text-slate-400">
                  {pillar.driversVi.slice(0, 2).join(' · ')}
                </p>
              </div>

              {pillar.evidence.length > 0 && (
                <div className="mt-2 space-y-1 border-t border-slate-800/80 pt-1.5">
                  {pillar.evidence.slice(0, 2).map((ev) => {
                    const href = safeHref(ev.url);
                    return href ? (
                      <a
                        key={ev.id}
                        href={href}
                        target="_blank"
                        rel="noopener noreferrer"
                        className="flex items-center justify-between gap-1 text-[11px] text-slate-300 transition hover:text-cyan-200"
                      >
                        <span className="truncate" title={ev.title}>{ev.title}</span>
                        <ArrowSquareOut size={10} aria-hidden="true" className="shrink-0 text-slate-500" />
                      </a>
                    ) : null;
                  })}
                </div>
              )}
            </div>
          ))}
        </div>

        {/* 2. Media Sentiment & Stock Liquidity Pulse */}
        <div className="mt-2.5 flex flex-wrap items-center justify-between gap-2 rounded-md border border-slate-800/95 bg-slate-900/60 px-2.5 py-2 font-mono text-xs">
          <div className="space-y-0.5">
            <div className="flex flex-wrap items-center gap-1.5">
              <span className="font-semibold text-slate-200">
                Xung lực Truyền thông &amp; Thanh khoản:
              </span>
              <span
                className={`rounded border px-1.5 py-px text-[11px] font-bold tabular-nums ${
                  mediaStockPulse.sentimentScore > 0
                    ? 'border-emerald-500/45 bg-emerald-500/15 text-emerald-300'
                    : mediaStockPulse.sentimentScore < 0
                      ? 'border-rose-500/45 bg-rose-500/15 text-rose-300'
                      : 'border-slate-700 bg-slate-800/80 text-slate-300'
                }`}
              >
                Điểm sắc thái {mediaStockPulse.sentimentScore > 0 ? '+' : ''}
                {mediaStockPulse.sentimentScore} ({mediaStockPulse.sentimentLabelVi})
              </span>
              {mediaStockPulse.aiVerifiedCount > 0 && (
                <span className="inline-flex items-center gap-0.5 rounded border border-cyan-500/40 bg-cyan-500/12 px-1.5 py-px text-[11px] font-semibold text-cyan-200">
                  <Sparkle size={10} weight="fill" aria-hidden="true" />
                  <span>AI xác thực {mediaStockPulse.aiVerifiedCount}</span>
                </span>
              )}
            </div>

            <div className="flex flex-wrap items-center gap-2 text-[11px] text-slate-400 tabular-nums">
              {mediaStockPulse.priceThousandVnd !== undefined && (
                <span>
                  UPCoM HPT:{' '}
                  <strong className="text-slate-100">
                    {(mediaStockPulse.priceThousandVnd * 1000).toLocaleString('en-US')}₫
                  </strong>
                  {mediaStockPulse.changePercent !== undefined && (
                    <span
                      className={`ml-1 font-semibold ${
                        mediaStockPulse.changePercent >= 0 ? 'text-emerald-400' : 'text-rose-400'
                      }`}
                    >
                      ({mediaStockPulse.changePercent >= 0 ? '+' : ''}
                      {mediaStockPulse.changePercent.toFixed(2)}%)
                    </span>
                  )}
                </span>
              )}
              {mediaStockPulse.peers.length > 0 && (
                <span>
                  So sánh ngành:{' '}
                  {mediaStockPulse.peers
                    .map((p) => {
                      const chg =
                        p.changePercent === null
                          ? '—'
                          : `${p.changePercent >= 0 ? '+' : ''}${p.changePercent.toFixed(2)}%`;
                      return `${p.symbol} ${chg}`;
                    })
                    .join(' · ')}
                </span>
              )}
            </div>
          </div>

          <div className="flex items-center gap-2">
            {mediaStockPulse.sparkline.length >= 2 && (
              <MiniSparkline
                values={mediaStockPulse.sparkline}
                positive={(mediaStockPulse.changePercent ?? 0) >= 0}
              />
            )}
            <button
              type="button"
              onClick={() => onOpenStockChart?.('HPT')}
              className="inline-flex items-center gap-1 rounded border border-cyan-500/50 bg-cyan-500/18 px-2 py-1 text-xs font-semibold text-cyan-200 transition hover:border-cyan-400 hover:bg-cyan-500/30"
            >
              <ChartLineUp size={12} weight="bold" aria-hidden="true" />
              <span>Mở biểu đồ kỹ thuật HPT</span>
            </button>
          </div>
        </div>

        {/* 3. Active Brand, Domain Impersonation & Corporate Infostealer Posture */}
        <div
          data-hpt-brand-posture={brandPosture.level}
          className={`mt-2 rounded-md border px-2.5 py-1.5 text-xs ${brandPostureStyle(
            brandPosture.level,
          )}`}
        >
          <div className="flex flex-wrap items-center justify-between gap-1.5 font-mono">
            <span className="inline-flex items-center gap-1.5 font-semibold">
              <BrandPostureIcon level={brandPosture.level} />
              <span>Thương hiệu &amp; An ninh Tài khoản: {brandPosture.statusLabelVi}</span>
            </span>
            <span className="text-[11px] opacity-90 tabular-nums">
              DNS sống: {brandPosture.activeDnsCount} · Cert chờ: {brandPosture.inactiveCertCount}
            </span>
          </div>
          <p className="mt-0.5 text-[11px] leading-snug opacity-95">
            {brandPosture.actionableSummaryVi}
          </p>

          {brandPosture.infostealer && (
            <div className="mt-1.5 space-y-1 border-t border-slate-700/60 pt-1.5 font-mono text-[11px]">
              <div className="flex flex-wrap items-center justify-between gap-1.5">
                <div className="flex flex-wrap items-center gap-1.5">
                  <span className="font-semibold text-slate-200">
                    Infostealer (hpt.vn · 12h):
                  </span>
                  <span className="font-bold text-slate-100 tabular-nums">
                    {brandPosture.infostealer.total} máy
                  </span>
                  <span className="text-slate-300 tabular-nums">
                    ({brandPosture.infostealer.employees} NV · {brandPosture.infostealer.users} User ·{' '}
                    {brandPosture.infostealer.thirdParties} ĐT3)
                  </span>
                  {brandPosture.infostealer.retained && (
                    <span className="text-amber-300">· giữ từ cache</span>
                  )}
                </div>

                <span
                  className={`rounded border px-1.5 py-px text-[10px] font-semibold tabular-nums ${
                    brandPosture.infostealer.deltaTotal > 0 ||
                    brandPosture.infostealer.deltaEmployees > 0
                      ? 'border-rose-400/60 bg-rose-500/25 font-bold text-rose-100'
                      : brandPosture.infostealer.deltaTotal < 0
                        ? 'border-emerald-500/45 bg-emerald-500/15 text-emerald-200'
                        : 'border-slate-700 bg-slate-800/80 text-slate-300'
                  }`}
                >
                  {brandPosture.infostealer.deltaTotal > 0 ||
                  brandPosture.infostealer.deltaEmployees > 0
                    ? `${
                        brandPosture.infostealer.deltaTotal > 0
                          ? `+${brandPosture.infostealer.deltaTotal} mới${
                              brandPosture.infostealer.deltaEmployees > 0
                                ? ` (+${brandPosture.infostealer.deltaEmployees} NV)`
                                : ''
                            }`
                          : `+${brandPosture.infostealer.deltaEmployees} NV mới`
                      }${
                        brandPosture.infostealer.baselineDateKey
                          ? ` so với ${brandPosture.infostealer.baselineDateKey}`
                          : ''
                      }`
                    : brandPosture.infostealer.deltaTotal < 0
                      ? `${brandPosture.infostealer.deltaTotal}${
                          brandPosture.infostealer.baselineDateKey
                            ? ` so với ${brandPosture.infostealer.baselineDateKey}`
                            : ''
                        }`
                      : `0 phát sinh mới${
                          brandPosture.infostealer.baselineDateKey
                            ? ` so với ${brandPosture.infostealer.baselineDateKey}`
                            : ''
                        }`}
                </span>
              </div>

              {brandPosture.infostealer.exposedUrls.length > 0 && (
                <div className="flex flex-wrap items-center gap-1 text-[10px] text-slate-300">
                  <span className="text-slate-400">Cổng lộ URL:</span>
                  {brandPosture.infostealer.exposedUrls.slice(0, 3).map((hit, idx) => (
                    <span
                      key={idx}
                      title={hit.defangedUrl}
                      className="max-w-full truncate rounded border border-slate-700/80 bg-slate-900/75 px-1.5 py-px text-amber-200"
                    >
                      [{hit.type === 'Employee' ? 'NV' : 'User'} ×{hit.occurrence}] {hit.defangedUrl}
                    </span>
                  ))}
                </div>
              )}
            </div>
          )}
        </div>
      </div>
    </section>
  );
}
