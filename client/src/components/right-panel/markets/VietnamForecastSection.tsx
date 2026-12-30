import { useEffect, useMemo, useState } from 'react';
import {
  ArrowUpRight,
  Boat,
  ChartLineUp,
  CheckCircle,
  Newspaper,
  TrendDown,
  TrendUp,
  Warning,
} from '@phosphor-icons/react';
import {
  buildVietnamMacroBridgeForecard,
  type VietnamMacroBridgeForecard,
} from '@shared/macro/vietnam-bridge-nowcast';
import type { VietnamForecast } from '@shared/macro/vietnam-forecast';
import type {
  ForecastDomainAccuracy,
  ForecastVerificationSummary,
  MarketSnapshot,
  NewsItem,
  PortWatchSnapshot,
  PredictionItem,
  VietnamExportNowcastRegime,
  VietnamEnvSnapshot,
  WorkstationSignalSnapshot,
} from '@shared/types';
import { safeHref } from '../../../lib/safe-href';

interface ForecastResponse {
  generatedAt: number;
  forecasts: VietnamForecast[];
  bridgeForecard?: VietnamMacroBridgeForecard;
}

export interface VietnamForecastSectionProps {
  now: number;
  markets?: MarketSnapshot | null;
  portWatch?: PortWatchSnapshot | null;
  vietnamEnv?: VietnamEnvSnapshot | null;
  news?: readonly NewsItem[];
  signalIntel?: WorkstationSignalSnapshot | null;
  forecastVerification?: ForecastVerificationSummary | null;
  predictions?: readonly PredictionItem[];
  translateVi?: boolean;
  compact?: boolean;
  onOpenFullForecard?: () => void;
}

function formatSignedPct(value: number, digits = 1): string {
  return `${value >= 0 ? '+' : ''}${value.toFixed(digits)}%`;
}

function formatSignedPp(value: number): string {
  return `${value >= 0 ? '+' : ''}${value.toFixed(2)} điểm %`;
}

function exportRegimeTone(regime: VietnamExportNowcastRegime): string {
  switch (regime) {
    case 'XUẤT KHẨU TĂNG':
      return 'border-emerald-500/45 bg-emerald-500/15 text-emerald-300';
    case 'ỔN ĐỊNH':
      return 'border-cyan-500/40 bg-cyan-500/12 text-cyan-200';
    case 'XUẤT KHẨU GIẢM':
      return 'border-amber-500/45 bg-amber-500/15 text-amber-200';
    case 'GIÁN ĐOẠN HÀNG HẢI':
      return 'border-rose-500/50 bg-rose-500/15 text-rose-200';
  }
}

function SpreadRangeBar({
  min,
  mean,
  max,
  accentClass = 'bg-cyan-400',
  label = 'Khoảng 3 mô hình',
}: {
  min: number;
  mean: number;
  max: number;
  accentClass?: string;
  label?: string;
}) {
  const span = Math.max(0.01, max - min);
  const markerPct = max > min ? Math.max(4, Math.min(96, ((mean - min) / span) * 100)) : 50;
  return (
    <div className="mt-1.5">
      <div className="flex items-center justify-between font-mono text-[11px] text-slate-400 tabular-nums">
        <span>{label}</span>
        <span className="text-slate-300">
          {min.toFixed(2)} – {max.toFixed(2)}%
        </span>
      </div>
      <div className="relative mt-1 h-1.5 rounded-full bg-slate-800" aria-hidden="true">
        <div className="absolute inset-y-0 right-0 left-0 rounded-full bg-cyan-500/25" />
        <div
          className={`absolute top-1/2 h-2.5 w-1.5 -translate-x-1/2 -translate-y-1/2 rounded-sm ${accentClass}`}
          style={{ left: `${markerPct}%` }}
        />
      </div>
    </div>
  );
}

function LedgerAccuracyBadge({ accuracy }: { accuracy?: ForecastDomainAccuracy }) {
  if (!accuracy) return null;
  if (accuracy.evaluatedCount > 0 && accuracy.modelMae !== undefined) {
    const good = accuracy.beatsBaseline !== false;
    return (
      <span
        className={`inline-flex items-center gap-1 rounded border px-1.5 py-0.5 font-mono text-[11px] font-medium tabular-nums ${
          good
            ? 'border-emerald-500/40 bg-emerald-500/12 text-emerald-300'
            : 'border-amber-500/40 bg-amber-500/12 text-amber-200'
        }`}
      >
        <CheckCircle size={11} weight="duotone" aria-hidden="true" />
        <span>
          Đã kiểm tra {accuracy.evaluatedCount} kỳ: lệch trung bình {accuracy.modelMae.toFixed(2)}%
        </span>
      </span>
    );
  }
  if (accuracy.pendingCount > 0) {
    return (
      <span className="inline-flex items-center gap-1 rounded border border-slate-700 bg-slate-900/80 px-1.5 py-0.5 font-mono text-[11px] text-slate-400 tabular-nums">
        <span>{accuracy.pendingCount} kỳ đang chờ số liệu thật</span>
      </span>
    );
  }
  return null;
}

export function VietnamForecastSection({
  now,
  markets,
  portWatch,
  vietnamEnv,
  news,
  signalIntel,
  forecastVerification,
  predictions,
  translateVi = true,
  compact = false,
  onOpenFullForecard,
}: VietnamForecastSectionProps) {
  const [data, setData] = useState<ForecastResponse>();
  const [error, setError] = useState('');
  const month = new Date(now + 7 * 3_600_000).toISOString().slice(0, 7);

  const hasAnyCompactSource =
    !compact ||
    Boolean(
      (markets?.quotes.length ?? 0) > 0 ||
        (markets?.macro.length ?? 0) > 0 ||
        (markets?.vnFuel?.length ?? 0) > 0 ||
        markets?.vnMacroPulse ||
        portWatch,
    );

  useEffect(() => {
    if (!hasAnyCompactSource || typeof fetch !== 'function') return;
    const controller = new AbortController();
    let pending = false;
    const refresh = () => {
      if (pending) return;
      pending = true;
      void fetch('/api/vietnam-forecast', { signal: controller.signal })
        .then(async (response) => {
          if (!response.ok) throw new Error('Không thể tải dữ liệu dự báo từ World Bank.');
          return response.json() as Promise<ForecastResponse>;
        })
        .then((result) => {
          if (!controller.signal.aborted) {
            setData(result);
            setError('');
          }
        })
        .catch((reason: unknown) => {
          if (!controller.signal.aborted) {
            setError(reason instanceof Error ? reason.message : String(reason));
          }
        })
        .finally(() => {
          pending = false;
        });
    };
    refresh();
    const timer = setInterval(refresh, 5 * 60_000);
    return () => {
      controller.abort();
      clearInterval(timer);
    };
  }, [month, hasAnyCompactSource]);

  // Isolate macro-relevant quotes so 1.5s BTC / PAXG streaming ticks never re-run ensemble math
  const usdVndQuote = useMemo(
    () => markets?.quotes.find((q) => q.symbol === 'USD/VND'),
    [markets?.quotes],
  );
  const brentQuote = useMemo(
    () => markets?.quotes.find((q) => q.symbol === 'Brent Crude'),
    [markets?.quotes],
  );
  const wtiQuote = useMemo(
    () => markets?.quotes.find((q) => q.symbol === 'WTI Crude'),
    [markets?.quotes],
  );

  const macroMarketSlice = useMemo<MarketSnapshot | null>(() => {
    if (!markets) return null;
    const quotes = [usdVndQuote, brentQuote, wtiQuote].filter(
      (q): q is NonNullable<typeof q> => q !== undefined,
    );
    return {
      quotes,
      crypto: [],
      fearGreed: null,
      macro: [],
      ...(markets.vnFuel ? { vnFuel: markets.vnFuel } : {}),
      ...(markets.vnMacroPulse ? { vnMacroPulse: markets.vnMacroPulse } : {}),
      updatedAt: markets.updatedAt,
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [
    Boolean(markets),
    usdVndQuote?.price,
    usdVndQuote?.observedAt,
    usdVndQuote?.retained,
    brentQuote?.price,
    brentQuote?.changePercent24h,
    wtiQuote?.price,
    wtiQuote?.changePercent24h,
    markets?.vnFuel,
    markets?.vnMacroPulse,
  ]);

  const effectiveVerification = useMemo<ForecastVerificationSummary | null>(() => {
    if (forecastVerification) return forecastVerification;
    const serverBridge = data?.bridgeForecard;
    if (!serverBridge) return null;
    const cpiAcc = serverBridge.cpiEnsemble.ledgerAccuracy;
    const gdpAcc = serverBridge.gdpEnsemble.ledgerAccuracy;
    if (!cpiAcc && !gdpAcc) return null;
    return {
      updatedAt: serverBridge.generatedAt,
      totalRecorded: (cpiAcc?.evaluatedCount ?? 0) + (cpiAcc?.pendingCount ?? 0) + (gdpAcc?.evaluatedCount ?? 0) + (gdpAcc?.pendingCount ?? 0),
      totalEvaluated: (cpiAcc?.evaluatedCount ?? 0) + (gdpAcc?.evaluatedCount ?? 0),
      byDomain: {
        ...(cpiAcc ? { vn_cpi: cpiAcc } : {}),
        ...(gdpAcc ? { vn_gdp: gdpAcc } : {}),
      },
    };
  }, [forecastVerification, data?.bridgeForecard]);

  const hasLiveBridgeData = Boolean(
    macroMarketSlice?.vnMacroPulse || portWatch?.vnTradeNowcast,
  );

  const forecard = useMemo(() => {
    if (!data && !hasLiveBridgeData) return undefined;
    return buildVietnamMacroBridgeForecard({
      now,
      baseForecasts: data?.forecasts,
      markets: macroMarketSlice,
      portWatch,
      vietnamEnv,
      news,
      signalIntel,
      verification: effectiveVerification,
      predictions,
    });
  }, [
    now,
    data,
    hasLiveBridgeData,
    macroMarketSlice,
    portWatch,
    vietnamEnv,
    news,
    signalIntel,
    effectiveVerification,
    predictions,
  ]);

  if (compact) {
    if (!hasAnyCompactSource) return null;
    const gdp = forecard?.gdpEnsemble;
    const cpi = forecard?.cpiEnsemble;
    const exp = forecard?.exportNowcast;

    return (
      <section
        aria-label="Tóm tắt dự báo dự báo vĩ mô Việt Nam"
        className="rounded-lg border border-slate-800 bg-[#0a1220] px-3 py-2 text-xs text-slate-200"
      >
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-1.5 panel-title">
            <ChartLineUp size={13} weight="duotone" aria-hidden="true" className="shrink-0" />
            <span>Dự báo vĩ mô VN · Tổng hợp 3 mô hình</span>
          </div>
          {onOpenFullForecard && (
            <button
              type="button"
              data-testid="forecard-jump-macro-risk"
              onClick={onOpenFullForecard}
              className="inline-flex items-center gap-1 rounded border border-cyan-500/40 bg-cyan-500/12 px-2 py-0.5 font-mono text-[11px] font-semibold text-cyan-200 transition hover:bg-cyan-500/20"
            >
              <span>Chi tiết nhân quả</span>
              <ArrowUpRight size={12} aria-hidden="true" />
            </button>
          )}
        </div>

        <div className="mt-2 grid gap-2 sm:grid-cols-3">
          <div className="rounded border border-slate-800 bg-slate-900/60 px-2.5 py-1.5">
            <div className="flex items-center justify-between gap-1 text-[11px] text-slate-400">
              <span className="font-medium text-slate-300">Dự báo GDP</span>
              {gdp && !gdp.suppressedReason && gdp.targetPeriod && (
                <span className="font-mono">{gdp.targetPeriod}</span>
              )}
            </div>
            {gdp && !gdp.suppressedReason && gdp.mean !== undefined ? (
              <div className="mt-0.5 flex flex-wrap items-baseline justify-between gap-1 font-mono tabular-nums">
                <span className="text-sm font-bold text-emerald-300">{gdp.mean.toFixed(2)}%</span>
                {gdp.min !== undefined && gdp.max !== undefined && (
                  <span className="text-[11px] text-slate-400">
                    3 mô hình: {gdp.min.toFixed(2)} – {gdp.max.toFixed(2)}%
                  </span>
                )}
              </div>
            ) : (
              <div className="mt-0.5 font-mono text-[11px] text-slate-400">
                {!forecard ? 'Đang đồng bộ…' : 'Chưa công bố'}
              </div>
            )}
          </div>

          <div className="rounded border border-slate-800 bg-slate-900/60 px-2.5 py-1.5">
            <div className="flex items-center justify-between gap-1 text-[11px] text-slate-400">
              <span className="font-medium text-slate-300">Dự báo CPI</span>
              {cpi && !cpi.suppressedReason && cpi.targetPeriod && (
                <span className="font-mono">{cpi.targetPeriod}</span>
              )}
            </div>
            {cpi && !cpi.suppressedReason && cpi.mean !== undefined ? (
              <div className="mt-0.5 flex flex-wrap items-baseline justify-between gap-1 font-mono tabular-nums">
                <span
                  className={`text-sm font-bold ${
                    cpi.mean > cpi.targetCeilingPct ? 'text-amber-300' : 'text-cyan-300'
                  }`}
                >
                  {cpi.mean.toFixed(2)}%
                </span>
                {cpi.probAboveTargetPct !== undefined && (
                  <span className="text-[11px] text-slate-400">
                    Khả năng &gt;4,5%: {cpi.probAboveTargetPct}%
                  </span>
                )}
              </div>
            ) : (
              <div className="mt-0.5 font-mono text-[11px] text-slate-400">
                {!forecard ? 'Đang đồng bộ…' : 'Chưa công bố'}
              </div>
            )}
          </div>

          <div className="rounded border border-slate-800 bg-slate-900/60 px-2.5 py-1.5">
            <div className="flex items-center justify-between gap-1 text-[11px] text-slate-400">
              <span className="font-medium text-slate-300">Ước tính xuất khẩu</span>
              <span className="font-mono">30N</span>
            </div>
            {exp ? (
              <div className="mt-0.5 flex flex-wrap items-baseline justify-between gap-1 font-mono tabular-nums">
                <span
                  className={`text-sm font-bold ${
                    exp.momentumPct >= 0 ? 'text-emerald-300' : 'text-amber-300'
                  }`}
                >
                  {formatSignedPct(exp.momentumPct)}
                </span>
                <span className="truncate text-[11px] font-semibold text-slate-300">
                  {exp.regimeLabel}
                </span>
              </div>
            ) : (
              <div className="mt-0.5 font-mono text-[11px] text-slate-400">Đang chờ PortWatch</div>
            )}
          </div>
        </div>
      </section>
    );
  }

  return (
    <section className="rounded-lg border border-slate-800 bg-[#0a1220] p-3 text-xs text-slate-200">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h2 className="flex items-center gap-1.5 font-mono font-semibold text-slate-100">
          <ChartLineUp size={14} weight="duotone" aria-hidden="true" className="shrink-0 text-cyan-400" />
          <span>Dự báo kinh tế &amp; xuất khẩu Việt Nam</span>
        </h2>
        <span className="font-mono text-[11px] text-slate-400">
          Gộp 3 mô hình · Nhiều nguồn số liệu
        </span>
      </div>

      {error && (
        <p role="alert" className="mt-2 text-rose-300">
          {error}
        </p>
      )}
      {!forecard && !error && <p className="mt-2">Đang tải dữ liệu World Bank…</p>}

      {forecard && (
        <>
          <div className="mt-2.5 grid gap-2 sm:grid-cols-3">
            {/* CARD 1: Real Quarterly GDP Ensemble */}
            <div className="rounded border border-slate-700/90 bg-slate-900/45 p-2.5">
              <div className="flex flex-wrap items-center justify-between gap-1">
                <h3 className="font-semibold text-slate-100">GDP Thực Quý</h3>
                {forecard.gdpEnsemble.bridgedFromLiveMacro && (
                  <span className="rounded border border-cyan-500/40 bg-cyan-500/12 px-1.5 py-0.5 font-mono text-[11px] text-cyan-200">
                    Ước tính từ {forecard.gdpEnsemble.bridgeSource ?? 'NSO'}
                  </span>
                )}
              </div>

              {!forecard.gdpEnsemble.suppressedReason && forecard.gdpEnsemble.mean !== undefined ? (
                <>
                  <p className="mt-1 text-slate-300 tabular-nums">
                    Mới nhất {forecard.gdpEnsemble.latestPeriod}:{' '}
                    <strong className="font-mono text-slate-100">
                      {forecard.gdpEnsemble.latestValue.toFixed(2)}%
                    </strong>{' '}
                    so với cùng kỳ
                  </p>
                  <p className="mt-1 font-mono text-sm font-bold text-emerald-300 tabular-nums">
                    Dự báo {forecard.gdpEnsemble.targetPeriod}: {forecard.gdpEnsemble.mean.toFixed(2)}%
                  </p>
                  {forecard.gdpEnsemble.min !== undefined && forecard.gdpEnsemble.max !== undefined && (
                    <SpreadRangeBar
                      min={forecard.gdpEnsemble.min}
                      mean={forecard.gdpEnsemble.mean}
                      max={forecard.gdpEnsemble.max}
                      accentClass="bg-emerald-400"
                    />
                  )}
                  {forecard.gdpEnsemble.probAbove65Pct !== undefined && (
                    <p className="mt-1.5 font-mono text-[11px] text-slate-300 tabular-nums">
                      Khả năng GDP ≥ 6,5%:{' '}
                      <strong className="text-emerald-300">{forecard.gdpEnsemble.probAbove65Pct}%</strong>
                    </p>
                  )}
                </>
              ) : (
                <p className="mt-1.5 text-amber-300">
                  Chưa công bố dự báo: {forecard.gdpEnsemble.suppressedReason}.
                </p>
              )}

              <div className="mt-2 space-y-1 border-t border-slate-800/80 pt-1.5 text-[11px] text-slate-400">
                {forecard.gdpEnsemble.holdoutMae !== undefined &&
                  forecard.gdpEnsemble.baselineMae !== undefined && (
                    <p className="tabular-nums">
                      Kiểm thử {forecard.gdpEnsemble.evaluationCount ?? 12} kỳ: lệch trung bình{' '}
                      {forecard.gdpEnsemble.holdoutMae.toFixed(2)} vs cơ sở{' '}
                      {forecard.gdpEnsemble.baselineMae.toFixed(2)} điểm %.
                    </p>
                  )}
                <LedgerAccuracyBadge accuracy={forecard.gdpEnsemble.ledgerAccuracy} />
              </div>
            </div>

            {/* CARD 2: Monthly CPI Ensemble */}
            <div className="rounded border border-slate-700/90 bg-slate-900/45 p-2.5">
              <div className="flex flex-wrap items-center justify-between gap-1">
                <h3 className="font-semibold text-slate-100">CPI Tháng</h3>
                {forecard.cpiEnsemble.bridgedFromLiveMacro && (
                  <span className="rounded border border-cyan-500/40 bg-cyan-500/12 px-1.5 py-0.5 font-mono text-[11px] text-cyan-200">
                    Ước tính từ {forecard.cpiEnsemble.bridgeSource ?? 'NSO'}
                  </span>
                )}
              </div>

              {!forecard.cpiEnsemble.suppressedReason && forecard.cpiEnsemble.mean !== undefined ? (
                <>
                  <p className="mt-1 text-slate-300 tabular-nums">
                    Mới nhất {forecard.cpiEnsemble.latestPeriod}:{' '}
                    <strong className="font-mono text-slate-100">
                      {forecard.cpiEnsemble.latestValue.toFixed(2)}%
                    </strong>{' '}
                    so với cùng kỳ
                  </p>
                  <p
                    className={`mt-1 font-mono text-sm font-bold tabular-nums ${
                      forecard.cpiEnsemble.mean > forecard.cpiEnsemble.targetCeilingPct
                        ? 'text-amber-300'
                        : 'text-cyan-300'
                    }`}
                  >
                    Dự báo {forecard.cpiEnsemble.targetPeriod}: {forecard.cpiEnsemble.mean.toFixed(2)}%
                  </p>
                  {forecard.cpiEnsemble.min !== undefined && forecard.cpiEnsemble.max !== undefined && (
                    <SpreadRangeBar
                      min={forecard.cpiEnsemble.min}
                      mean={forecard.cpiEnsemble.mean}
                      max={forecard.cpiEnsemble.max}
                      accentClass={
                        forecard.cpiEnsemble.mean > forecard.cpiEnsemble.targetCeilingPct
                          ? 'bg-amber-400'
                          : 'bg-cyan-400'
                      }
                    />
                  )}
                  {forecard.cpiEnsemble.probAboveTargetPct !== undefined && (
                    <p className="mt-1.5 font-mono text-[11px] text-slate-300 tabular-nums">
                      Khả năng CPI &gt; 4,5%:{' '}
                      <strong
                        className={
                          forecard.cpiEnsemble.probAboveTargetPct >= 50
                            ? 'text-amber-300'
                            : 'text-cyan-300'
                        }
                      >
                        {forecard.cpiEnsemble.probAboveTargetPct}%
                      </strong>
                    </p>
                  )}
                </>
              ) : (
                <p className="mt-1.5 text-amber-300">
                  Chưa công bố dự báo: {forecard.cpiEnsemble.suppressedReason}.
                </p>
              )}

              <div className="mt-2 space-y-1 border-t border-slate-800/80 pt-1.5 text-[11px] text-slate-400">
                {forecard.cpiEnsemble.holdoutMae !== undefined &&
                  forecard.cpiEnsemble.baselineMae !== undefined && (
                    <p className="tabular-nums">
                      Kiểm thử {forecard.cpiEnsemble.evaluationCount ?? 24} kỳ: lệch trung bình{' '}
                      {forecard.cpiEnsemble.holdoutMae.toFixed(2)} vs cơ sở{' '}
                      {forecard.cpiEnsemble.baselineMae.toFixed(2)} điểm %.
                    </p>
                  )}
                <LedgerAccuracyBadge accuracy={forecard.cpiEnsemble.ledgerAccuracy} />
              </div>
            </div>

            {/* CARD 3: 30-Day Vietnam Maritime Export Momentum Nowcast */}
            <div className="rounded border border-slate-700/90 bg-slate-900/45 p-2.5">
              <div className="flex flex-wrap items-center justify-between gap-1">
                <h3 className="flex items-center gap-1 font-semibold text-slate-100">
                  <Boat size={13} weight="duotone" aria-hidden="true" className="shrink-0 text-cyan-300" />
                  <span>Ước tính xuất khẩu 30 ngày</span>
                </h3>
                {forecard.exportNowcast && (
                  <span
                    className={`rounded border px-1.5 py-0.5 font-mono text-[11px] font-bold ${exportRegimeTone(
                      forecard.exportNowcast.regimeLabel,
                    )}`}
                  >
                    {forecard.exportNowcast.regimeLabel}
                  </span>
                )}
              </div>

              {forecard.exportNowcast ? (
                <>
                  <p className="mt-1 font-mono text-sm font-bold text-emerald-300 tabular-nums">
                    Đà tăng: {formatSignedPct(forecard.exportNowcast.momentumPct)}
                  </p>
                  <SpreadRangeBar
                    min={forecard.exportNowcast.bandMinPct}
                    mean={forecard.exportNowcast.momentumPct}
                    max={forecard.exportNowcast.bandMaxPct}
                    label="Khoảng bất định"
                    accentClass="bg-cyan-400"
                  />
                  {forecard.exportNowcast.topPorts.length > 0 && (
                    <div className="mt-2 space-y-0.5 border-t border-slate-800/80 pt-1.5 font-mono text-[11px] text-slate-300 tabular-nums">
                      {forecard.exportNowcast.topPorts.map((port) => (
                        <div key={port.portId} className="flex items-center justify-between gap-1">
                          <span className="text-slate-300">{port.nameVi}</span>
                          <span className="text-slate-400">
                            {(port.exportTons7d / 1_000).toFixed(0)}k tấn
                            {port.volumeDeltaPct !== undefined
                              ? ` (${formatSignedPct(port.volumeDeltaPct)})`
                              : ''}
                          </span>
                        </div>
                      ))}
                    </div>
                  )}
                </>
              ) : (
                <p className="mt-1.5 text-slate-400">
                  Chưa đủ dữ liệu cảng biển IMF PortWatch hoặc IIP/thương mại để ước lượng xung lượng 30 ngày.
                </p>
              )}
            </div>
          </div>

          {/* Ranked Causal Drivers (Physical Sensors & News Signals) */}
          {forecard.drivers.length > 0 && (
            <div className="mt-2.5 rounded border border-slate-800 bg-slate-900/50 p-2.5">
              <div className="font-mono text-[11px] font-semibold tracking-wide text-slate-200">
                Động lực Nhân quả (Cảm biến vật lý &amp; Báo chí)
              </div>
              <ul className="mt-1.5 space-y-1">
                {forecard.drivers.map((driver) => {
                  const isUp = driver.direction === 'up';
                  const toneClass =
                    driver.target === 'cpi'
                      ? isUp
                        ? 'text-amber-300'
                        : 'text-emerald-300'
                      : isUp
                        ? 'text-emerald-300'
                        : 'text-rose-300';
                  return (
                    <li
                      key={driver.id}
                      className="flex flex-wrap items-center justify-between gap-2 text-xs"
                    >
                      <span className="flex min-w-0 items-center gap-1.5 text-slate-300">
                        {isUp ? (
                          <TrendUp size={12} aria-hidden="true" className={`shrink-0 ${toneClass}`} />
                        ) : (
                          <TrendDown size={12} aria-hidden="true" className={`shrink-0 ${toneClass}`} />
                        )}
                        <span className="min-w-0">{driver.label}</span>
                        <span className="shrink-0 font-mono text-[11px] text-slate-500">
                          [{driver.source}]
                        </span>
                      </span>
                      <span className={`shrink-0 font-mono text-[11px] font-semibold tabular-nums ${toneClass}`}>
                        {formatSignedPp(driver.impactPp)} {driver.target.toUpperCase()}
                      </span>
                    </li>
                  );
                })}
              </ul>
            </div>
          )}

          {/* Grounded Deduplicated News Citations */}
          {forecard.evidenceNews.length > 0 && (
            <div className="mt-2 rounded border border-slate-800 bg-slate-900/40 p-2.5">
              <div className="flex items-center gap-1.5 font-mono text-[11px] font-semibold text-slate-200">
                <Newspaper size={13} weight="duotone" aria-hidden="true" className="shrink-0 text-cyan-300" />
                <span>Bằng chứng tin gốc</span>
              </div>
              <ul className="mt-1.5 space-y-1">
                {forecard.evidenceNews.map((item) => {
                  const href = safeHref(item.url);
                  const headline = translateVi && item.titleVi ? item.titleVi : item.title;
                  const sourcesCount = Math.max(1, item.corroborationCount ?? 1);
                  return (
                    <li key={item.id} className="flex items-start justify-between gap-2 text-xs">
                      {href ? (
                        <a
                          href={href}
                          target="_blank"
                          rel="noopener noreferrer"
                          className="min-w-0 flex-1 break-words text-cyan-300 hover:text-cyan-200 hover:underline"
                        >
                          {headline}
                        </a>
                      ) : (
                        <span className="min-w-0 flex-1 text-slate-300">{headline}</span>
                      )}
                      <span className="shrink-0 rounded border border-slate-700 bg-slate-900 px-1.5 py-0.5 font-mono text-[11px] text-slate-300 tabular-nums">
                        {sourcesCount} nguồn
                      </span>
                    </li>
                  );
                })}
              </ul>
            </div>
          )}

          <p className="mt-2 flex items-start gap-1.5 text-[11px] text-slate-400">
            <Warning size={13} aria-hidden="true" className="mt-0.5 shrink-0 text-slate-500" />
            <span>
              Nguồn nền: World Bank GEM kết hợp bắc cầu NSO/WiChart, IMF PortWatch 10 cảng, Petrolimex,
              hồ chứa EVN và luồng tin đa nguồn. Khoảng thấp nhất – cao nhất cho thấy độ phân tán giữa 3 mô hình;
              đây không phải lời khuyên đầu tư.
            </span>
          </p>
          {data && (
            <p className="mt-1 text-[11px] text-slate-400">
              Cập nhật: {new Date(data.generatedAt).toLocaleString('vi-VN')}
            </p>
          )}
        </>
      )}
    </section>
  );
}
