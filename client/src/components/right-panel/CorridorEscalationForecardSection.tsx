import { memo, useMemo } from 'react';
import {
  ArrowSquareOut,
  ChartLineUp,
  CheckCircle,
  Compass,
  Newspaper,
  TrendDown,
  TrendUp,
  Warning,
} from '@phosphor-icons/react';
import {
  type CorridorTrajectory,
  buildCorridorEscalationForecard,
} from '@shared/intel-forecard';
import type {
  CloudflareRadarSnapshot,
  ForecastVerificationSummary,
  GeoPointFeature,
  NewsItem,
  PortWatchSnapshot,
  PredictionItem,
  VietnamEnvSnapshot,
  WorkstationSignalSnapshot,
} from '@shared/types';
import { safeHref } from '../../lib/safe-href';
import { probabilityTone } from './shared';

export interface CorridorEscalationForecardSectionProps {
  now?: number;
  news?: readonly NewsItem[];
  portWatch?: PortWatchSnapshot | null;
  predictions?: readonly PredictionItem[];
  signalIntel?: WorkstationSignalSnapshot | null;
  geopolitics?: readonly GeoPointFeature[];
  earthquakes?: readonly GeoPointFeature[];
  natural?: readonly GeoPointFeature[];
  gpsOutages?: readonly GeoPointFeature[];
  vietnamEnv?: VietnamEnvSnapshot | null;
  cloudflareRadar?: CloudflareRadarSnapshot | null;
  forecastVerification?: ForecastVerificationSummary | null;
  translateVi?: boolean;
  onOpenStockChart?: (symbol: string) => void;
}

function trajectoryBadgeStyle(trajectory: CorridorTrajectory): string {
  switch (trajectory) {
    case 'escalating':
      return 'border-rose-500/50 bg-rose-500/20 text-rose-200';
    case 'elevated_watch':
      return 'border-amber-500/50 bg-amber-500/18 text-amber-200';
    case 'de_escalating':
      return 'border-sky-500/45 bg-sky-500/15 text-sky-200';
    case 'nominal':
      return 'border-emerald-500/40 bg-emerald-500/15 text-emerald-300';
  }
}

function TrajectoryIcon({ trajectory }: { trajectory: CorridorTrajectory }) {
  switch (trajectory) {
    case 'escalating':
      return <TrendUp size={11} weight="bold" aria-hidden="true" className="shrink-0 text-rose-300" />;
    case 'elevated_watch':
      return <Warning size={11} weight="fill" aria-hidden="true" className="shrink-0 text-amber-300" />;
    case 'de_escalating':
      return <TrendDown size={11} weight="bold" aria-hidden="true" className="shrink-0 text-sky-300" />;
    case 'nominal':
      return <CheckCircle size={11} weight="duotone" aria-hidden="true" className="shrink-0 text-emerald-300" />;
  }
}

export const CorridorEscalationForecardSection = memo(function CorridorEscalationForecardSection({
  now,
  news,
  portWatch,
  predictions,
  signalIntel,
  geopolitics,
  earthquakes,
  natural,
  gpsOutages,
  vietnamEnv,
  cloudflareRadar,
  forecastVerification,
  translateVi = true,
  onOpenStockChart,
}: CorridorEscalationForecardSectionProps) {
  const forecard = useMemo(
    () =>
      buildCorridorEscalationForecard({
        now,
        news,
        portWatch,
        predictions,
        signalIntel,
        geopolitics,
        earthquakes,
        natural,
        gpsOutages,
        vietnamEnv,
        cloudflareRadar,
        forecastVerification,
        translateVi,
      }),
    [
      now,
      news,
      portWatch,
      predictions,
      signalIntel,
      geopolitics,
      earthquakes,
      natural,
      gpsOutages,
      vietnamEnv,
      cloudflareRadar,
      forecastVerification,
      translateVi,
    ],
  );

  const acc = forecard.verification;

  return (
    <section
      aria-label="Dự báo rủi ro gián đoạn 72 giờ: tuyến vận tải và thiên tai"
      className="rounded-lg border border-slate-800 bg-[#0a1220] p-3"
    >
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-center gap-1.5">
          <Compass size={14} weight="duotone" aria-hidden="true" className="shrink-0 text-cyan-400" />
          <h3 className="font-mono text-xs font-bold tracking-wide text-cyan-300">
            Rủi ro gián đoạn 72 giờ · Tuyến vận tải &amp; thiên tai
          </h3>
        </div>
        {acc && acc.evaluatedCount > 0 && typeof acc.brierScore === 'number' ? (
          <span
            className={`inline-flex items-center gap-1 rounded border px-1.5 py-0.5 font-mono text-[11px] font-medium tabular-nums ${
              acc.beatsBaseline !== false
                ? 'border-emerald-500/40 bg-emerald-500/12 text-emerald-300'
                : 'border-amber-500/40 bg-amber-500/12 text-amber-200'
            }`}
          >
            <CheckCircle size={11} weight="duotone" aria-hidden="true" />
            <span>
              Đã kiểm tra {acc.evaluatedCount} lần: sai số {acc.brierScore.toFixed(3)} (càng nhỏ càng tốt)
            </span>
          </span>
        ) : (
          <span className="font-mono text-xs text-slate-400">Khung dự báo: 72h · 6 mặt trận</span>
        )}
      </div>

      <p className="mt-1 text-xs text-slate-400">
        Chỉ số rủi ro gián đoạn 72h (0–100, điểm ước lượng chưa hiệu chỉnh, không phải xác suất) hợp nhất IMF PortWatch, bão Tây TBD, hồ chứa EVN/METAR, GDELT, sàn dự báo và gia tốc tin đa nguồn.
      </p>

      <div className="mt-2.5 grid gap-2 @3xl:grid-cols-2">
        {forecard.corridors.map((corridor) => {
          const tone = probabilityTone(corridor.disruptionProb72hPct);
          return (
            <article
              key={corridor.id}
              data-corridor-id={corridor.id}
              className="flex flex-col justify-between rounded-md border border-slate-800/95 bg-slate-900/55 p-2.5"
            >
              <div>
                <div className="flex items-start justify-between gap-2">
                  <div className="min-w-0 flex-1">
                    <h4 className="text-[13px] font-semibold leading-snug text-slate-100">
                      {corridor.nameVi}
                    </h4>
                    <div className="mt-1 flex flex-wrap items-center gap-1.5 font-mono text-[11px]">
                      <span
                        className={`inline-flex items-center gap-1 rounded border px-1.5 py-0.5 font-semibold ${trajectoryBadgeStyle(
                          corridor.trajectory,
                        )}`}
                      >
                        <TrajectoryIcon trajectory={corridor.trajectory} />
                        <span>{corridor.trajectoryLabelVi}</span>
                      </span>
                      <span className="text-slate-400 tabular-nums">
                        Khoảng {corridor.bandLowPct}–{corridor.bandHighPct}
                      </span>
                    </div>
                  </div>

                  <div className="w-20 shrink-0 text-right">
                    <div className={`font-mono text-lg font-bold tabular-nums ${tone.text}`}>
                      {corridor.disruptionProb72hPct}/100
                    </div>
                    <div className={`text-xs font-semibold ${tone.text}`}>Mức {tone.word}</div>
                    <div className="mt-1 h-1.5 overflow-hidden rounded bg-slate-800" aria-hidden="true">
                      <div
                        className="h-full rounded"
                        style={{
                          width: `${corridor.disruptionProb72hPct}%`,
                          backgroundColor: tone.bar,
                        }}
                      />
                    </div>
                  </div>
                </div>

                <ul className="mt-2 space-y-0.5 text-xs leading-snug text-slate-300">
                  {corridor.driversVi.map((driver) => (
                    <li key={driver} className="line-clamp-1">
                      • {driver}
                    </li>
                  ))}
                </ul>

                <p className="mt-1.5 rounded border border-slate-800/90 bg-[#0a1220]/80 px-2 py-1.5 text-xs leading-snug text-slate-300">
                  <strong className="text-cyan-300">Việt Nam bị ảnh hưởng:</strong> {corridor.vietnamImpactVi}
                </p>
              </div>

              <div className="mt-2 space-y-1.5 border-t border-slate-800/80 pt-1.5">
                <div className="flex flex-wrap items-center gap-1">
                  <span className="font-mono text-[11px] text-slate-400">Cổ phiếu dễ bị ảnh hưởng:</span>
                  {corridor.affectedTickers.map((ticker) => (
                    <button
                      key={ticker}
                      type="button"
                      data-ticker-chip={ticker}
                      onClick={() => onOpenStockChart?.(ticker)}
                      title={`Mở biểu đồ kỹ thuật cổ phiếu ${ticker} tại tab Thị trường`}
                      className="inline-flex items-center gap-0.5 rounded border border-cyan-500/40 bg-cyan-500/12 px-1.5 py-0.5 font-mono text-[11px] font-semibold text-cyan-200 transition hover:border-cyan-400 hover:bg-cyan-500/25"
                    >
                      <ChartLineUp size={10} aria-hidden="true" />
                      <span>{ticker}</span>
                    </button>
                  ))}
                </div>

                {corridor.evidenceNews.length > 0 && (
                  <ul className="space-y-1">
                    {corridor.evidenceNews.map((ev) => {
                      const href = safeHref(ev.url);
                      return (
                        <li key={ev.id}>
                          {href ? (
                            <a
                              href={href}
                              target="_blank"
                              rel="noopener noreferrer"
                              className="group flex items-center gap-2 rounded-lg border border-slate-700/70 bg-slate-900/50 px-2.5 py-2 text-xs leading-snug text-slate-200 transition hover:border-cyan-400/50 hover:bg-cyan-500/10 hover:text-cyan-100"
                            >
                              <Newspaper size={14} weight="duotone" aria-hidden="true" className="shrink-0 text-cyan-300" />
                              <span className="shrink-0 rounded-md bg-slate-800 px-1.5 py-0.5 font-mono text-[11px] text-slate-300 tabular-nums">
                                {ev.corroborationCount} nguồn
                              </span>
                              <span className="line-clamp-1 min-w-0 flex-1">{ev.title}</span>
                              <ArrowSquareOut
                                size={14}
                                aria-hidden="true"
                                className="shrink-0 text-slate-500 transition group-hover:translate-x-0.5 group-hover:text-cyan-300"
                              />
                            </a>
                          ) : (
                            <div className="flex items-center gap-2 rounded-lg border border-slate-700/70 bg-slate-900/50 px-2.5 py-2 text-xs leading-snug text-slate-300">
                              <Newspaper size={14} weight="duotone" aria-hidden="true" className="shrink-0 text-cyan-300" />
                              <span className="shrink-0 rounded-md bg-slate-800 px-1.5 py-0.5 font-mono text-[11px] tabular-nums">
                                {ev.corroborationCount} nguồn
                              </span>
                              <span className="line-clamp-1 min-w-0 flex-1">{ev.title}</span>
                            </div>
                          )}
                        </li>
                      );
                    })}
                  </ul>
                )}
              </div>
            </article>
          );
        })}
      </div>
    </section>
  );
});
