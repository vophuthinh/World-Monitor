import { useMemo } from 'react';
import {
  ArrowUpRight,
  ChartLineUp,
  CheckCircle,
  Pulse,
  TrendDown,
  TrendUp,
  Warning,
  WarningCircle,
} from '@phosphor-icons/react';
import type {
  ForecastVerificationSummary,
  HptCompanyItem,
  MarketSnapshot,
  NewsFlowRegime,
  NewsItem,
  VnMarketAlphaStance,
  VnMarketAlphaVerification,
  VnNewsAlphaEvidence,
  VnStockAlphaSignal,
  WorkstationSignalSnapshot,
} from '@shared/types';
import { buildVnNewsAlphaForecard } from '@shared/vn-news-alpha-forecard';
import { safeHref } from '../../../lib/safe-href';

export interface VnNewsAlphaForecardSectionProps {
  now?: number;
  markets?: MarketSnapshot | null;
  news?: readonly NewsItem[];
  signalIntel?: WorkstationSignalSnapshot | null;
  hptItems?: readonly HptCompanyItem[];
  forecastVerification?: ForecastVerificationSummary | null;
  translateVi?: boolean;
  compact?: boolean;
  onPickSymbol?: (symbol: string) => void;
  onOpenFullForecard?: () => void;
}

function formatSignedBillion(val: number): string {
  const abs = Math.abs(val).toFixed(1);
  if (val > 0) return `+${abs} tỷ`;
  if (val < 0) return `-${abs} tỷ`;
  return '0.0 tỷ';
}

function formatSignedSentiment(val: number): string {
  const fixed = Math.abs(val).toFixed(2);
  if (val > 0) return `+${fixed}`;
  if (val < 0) return `-${fixed}`;
  return '0.00';
}

function stanceBadgeTone(stance: VnMarketAlphaStance): string {
  switch (stance) {
    case 'bullish_confirmed':
      return 'border-emerald-500/45 bg-emerald-500/15 text-emerald-200';
    case 'absorption_accumulate':
      return 'border-cyan-500/45 bg-cyan-500/15 text-cyan-200';
    case 'exhaustion_trap':
      return 'border-amber-500/50 bg-amber-500/15 text-amber-200';
    case 'defensive_distribution':
      return 'border-rose-500/45 bg-rose-500/15 text-rose-200';
    case 'neutral':
      return 'border-slate-700 bg-slate-800/80 text-slate-200';
  }
}

function regimeBadgeTone(regime: NewsFlowRegime): string {
  switch (regime) {
    case 'confirmed_catalyst':
      return 'border-emerald-500/45 bg-emerald-500/15 text-emerald-200';
    case 'contrarian_absorption':
      return 'border-cyan-500/45 bg-cyan-500/15 text-cyan-200';
    case 'news_exhaustion':
      return 'border-amber-500/50 bg-amber-500/15 text-amber-200';
    case 'stealth_squeeze':
      return 'border-violet-400/45 bg-violet-500/15 text-violet-200';
  }
}

function RegimeIcon({ regime }: { regime: NewsFlowRegime }) {
  switch (regime) {
    case 'confirmed_catalyst':
      return <TrendUp size={12} weight="bold" aria-hidden="true" className="shrink-0 text-emerald-300" />;
    case 'contrarian_absorption':
      return <Pulse size={12} weight="bold" aria-hidden="true" className="shrink-0 text-cyan-300" />;
    case 'news_exhaustion':
      return <Warning size={12} weight="duotone" aria-hidden="true" className="shrink-0 text-amber-300" />;
    case 'stealth_squeeze':
      return <ChartLineUp size={12} weight="duotone" aria-hidden="true" className="shrink-0 text-violet-300" />;
  }
}

const MIN_GRADED_SAMPLES = 10;

/** Quiet-news stocks would all carry the same badge, so name what the money is doing instead. */
function stockBadgeLabel(sig: VnStockAlphaSignal): string {
  if (sig.regime !== 'stealth_squeeze') return sig.regimeLabel;
  if (sig.foreignNetBillionVnd >= 50) return 'KHỐI NGOẠI GOM MẠNH';
  if ((sig.activeBuyPct ?? 0) >= 70) return 'LỆNH MUA ÁP ĐẢO';
  return 'TIỀN VÀO MẠNH';
}

function MarketVerificationBadge({ verification }: { verification?: VnMarketAlphaVerification }) {
  if (!verification) return null;
  if (verification.evaluatedCount > 0 && verification.evaluatedCount < MIN_GRADED_SAMPLES) {
    return (
      <span className="rounded border border-slate-700 bg-slate-900/80 px-1.5 py-0.5 text-[11px] text-slate-400 tabular-nums">
        Mới kiểm tra {verification.evaluatedCount} lần, chưa đủ để đánh giá độ chính xác
      </span>
    );
  }
  if (verification.evaluatedCount > 0 && verification.modelMae !== undefined) {
    const good = verification.beatsBaseline !== false;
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
          Đã kiểm tra {verification.evaluatedCount} lần: lệch trung bình {verification.modelMae.toFixed(1)} điểm
          {verification.hitRatePct !== undefined ? ` · Đúng chiều ${verification.hitRatePct.toFixed(0)}%` : ''}
        </span>
      </span>
    );
  }
  if (verification.pendingCount > 0) {
    return (
      <span className="inline-flex items-center gap-1 rounded border border-slate-700 bg-slate-900/80 px-1.5 py-0.5 font-mono text-[11px] text-slate-400 tabular-nums">
        <span>{verification.pendingCount} dự báo 5 phiên đang chờ kết quả</span>
      </span>
    );
  }
  return null;
}

function EvidenceList({ evidence }: { evidence: readonly VnNewsAlphaEvidence[] }) {
  if (evidence.length === 0) return null;
  return (
    <ul className="mt-2 space-y-2 border-t border-slate-800/80 pt-2">
      {evidence.map((ev) => {
        const href = safeHref(ev.url);
        const kindBadge =
          ev.kind === 'filing'
            ? 'CBTT'
            : ev.kind === 'tender'
              ? 'ĐẤU THẦU'
              : `${ev.corroborationCount} nguồn`;
        return (
          <li key={`${ev.url}-${ev.title}`} className="min-w-0 text-xs leading-snug">
            {href ? (
              <a
                href={href}
                target="_blank"
                rel="noopener noreferrer"
                className="line-clamp-2 text-slate-200 transition hover:text-cyan-200"
              >
                {ev.title}
              </a>
            ) : (
              <span className="line-clamp-2 text-slate-200">{ev.title}</span>
            )}
            <div className="truncate text-[11px] text-slate-400">
              {ev.source} · {kindBadge}
            </div>
          </li>
        );
      })}
    </ul>
  );
}

export function VnNewsAlphaForecardSection({
  now,
  markets,
  news,
  signalIntel,
  hptItems,
  forecastVerification,
  translateVi = true,
  compact = false,
  onPickSymbol,
  onOpenFullForecard,
}: VnNewsAlphaForecardSectionProps) {
  const hasAnyEquityOrNewsSource = Boolean(
    markets?.hoseMicrostructure ||
      (news && news.length > 0) ||
      signalIntel ||
      (hptItems && hptItems.length > 0),
  );

  // Slice equity-only market fields so 1.5s BTC/PAXG ticks never re-run equity Forecard math
  const equityMarketsSlice = useMemo<MarketSnapshot | null>(() => {
    if (!markets) return null;
    return {
      quotes: [],
      crypto: [],
      fearGreed: null,
      macro: [],
      ...(markets.vn30 ? { vn30: markets.vn30 } : {}),
      ...(markets.hoseMicrostructure ? { hoseMicrostructure: markets.hoseMicrostructure } : {}),
      updatedAt: markets.updatedAt,
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [Boolean(markets), markets?.updatedAt, markets?.vn30, markets?.hoseMicrostructure]);

  const forecard = useMemo(
    () =>
      buildVnNewsAlphaForecard({
        now,
        markets: equityMarketsSlice,
        news,
        signalIntel,
        hptItems,
        verification: forecastVerification,
        translateVi,
      }),
    [now, equityMarketsSlice, news, signalIntel, hptItems, forecastVerification, translateVi],
  );

  const { marketOutlook, sectorCards, stockSignals } = forecard;

  if (compact) {
    if (!hasAnyEquityOrNewsSource) return null;
    const topStocks = stockSignals.slice(0, 4);
    const topSectors = sectorCards.slice(0, 2);

    return (
      <section
        aria-label="Tóm tắt dự báo xung lực tin tức và dòng tiền 5 phiên"
        className="rounded-lg border border-slate-800 bg-[#0a1220] px-3 py-2 text-xs text-slate-200"
      >
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-1.5 panel-title">
            <Pulse size={13} weight="duotone" aria-hidden="true" className="shrink-0" />
            <span>Dự báo cổ phiếu VN · Tin tức × dòng tiền (5 phiên tới)</span>
          </div>
          {onOpenFullForecard && (
            <button
              type="button"
              data-testid="forecard-jump-vn-stocks"
              onClick={onOpenFullForecard}
              className="inline-flex items-center gap-1 rounded border border-cyan-500/40 bg-cyan-500/12 px-2 py-0.5 font-mono text-[11px] font-semibold text-cyan-200 transition hover:bg-cyan-500/20"
            >
              <span>Xem chi tiết</span>
              <ArrowUpRight size={12} aria-hidden="true" />
            </button>
          )}
        </div>

        <div className="mt-2 flex flex-wrap items-center justify-between gap-2 rounded border border-slate-800 bg-slate-900/60 px-2.5 py-1.5 font-mono">
          <div className="flex flex-wrap items-center gap-2">
            <span className="text-sm font-bold text-slate-100 tabular-nums">
              Điểm thị trường {marketOutlook.pressureScore}/100
            </span>
            <span
              className={`inline-flex items-center gap-1 rounded border px-1.5 py-0.5 text-[11px] font-semibold ${stanceBadgeTone(
                marketOutlook.stance,
              )}`}
            >
              {marketOutlook.stanceLabel}
            </span>
          </div>
          <span className="text-[11px] text-slate-300 tabular-nums">{marketOutlook.derivativesNote}</span>
        </div>

        {(topStocks.length > 0 || topSectors.length > 0) && (
          <div className="mt-2 flex flex-wrap items-center gap-1.5">
            {topStocks.map((sig) => (
              <button
                key={sig.symbol}
                type="button"
                data-alpha-ticker={sig.symbol}
                onClick={() => onPickSymbol?.(sig.symbol)}
                title={`${sig.symbol}: ${sig.regimeLabel}`}
                className={`inline-flex items-center gap-1 rounded border px-2 py-0.5 font-mono text-[11px] font-semibold transition hover:brightness-110 ${regimeBadgeTone(
                  sig.regime,
                )}`}
              >
                <RegimeIcon regime={sig.regime} />
                <span>{sig.symbol}</span>
                <span className="text-[11px] opacity-85">· {stockBadgeLabel(sig).split(' · ')[0]}</span>
              </button>
            ))}
            {topStocks.length === 0 &&
              topSectors.map((sec) => (
                <span
                  key={sec.sector}
                  className={`inline-flex items-center gap-1 rounded border px-2 py-0.5 font-mono text-[11px] font-semibold ${regimeBadgeTone(
                    sec.regime,
                  )}`}
                >
                  <RegimeIcon regime={sec.regime} />
                  <span>{sec.sectorLabel}</span>
                </span>
              ))}
          </div>
        )}
      </section>
    );
  }

  return (
    <section
      aria-label="Dự báo xung lực tin tức và dòng tiền 5 phiên"
      className="rounded-lg border border-slate-800 bg-[#0a1220] p-3 text-xs text-slate-200"
    >
      {/* Header */}
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h2 className="flex items-center gap-1.5 font-mono text-xs font-semibold tracking-wider text-slate-100 sm:text-sm">
          <Pulse size={14} weight="duotone" aria-hidden="true" className="shrink-0 text-cyan-400" />
          <span>Dự báo 5 phiên · Từ tin tức và dòng tiền</span>
        </h2>
        <div className="flex flex-wrap items-center gap-1.5">
          <span className="rounded border border-cyan-500/35 bg-cyan-500/10 px-1.5 py-0.5 font-mono text-[11px] font-semibold text-cyan-200">
            Khung: 5 phiên
          </span>
          <MarketVerificationBadge verification={marketOutlook.verification} />
        </div>
      </div>

      <p className="mt-1.5 text-[11px] leading-snug text-slate-400">
        Mô tả trạng thái tin tức và dòng tiền hiện tại, không phải tín hiệu mua/bán: backtest HOSE 12/2024–12/2026 cho thấy
        điểm dòng tiền không có giá trị dự báo lợi suất.
      </p>

      {/* Market Outlook & Derivatives Confirmation Strip */}
      <div className="mt-2.5 rounded-md border border-slate-800 bg-slate-900/65 p-2.5">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex flex-wrap items-center gap-2">
            <div className="font-mono">
              <span className="text-[11px] text-slate-400">Điểm thị trường: </span>
              <strong
                className={`text-base font-bold tabular-nums ${
                  marketOutlook.pressureScore >= 57
                    ? 'text-emerald-300'
                    : marketOutlook.pressureScore <= 44
                      ? 'text-rose-300'
                      : 'text-cyan-200'
                }`}
              >
                {marketOutlook.pressureScore}
              </strong>
              <span className="text-xs text-slate-400">/100</span>
            </div>
            <span
              className={`inline-flex items-center gap-1 rounded border px-2 py-0.5 font-mono text-[11px] font-semibold ${stanceBadgeTone(
                marketOutlook.stance,
              )}`}
            >
              {marketOutlook.stance === 'exhaustion_trap' ||
              marketOutlook.stance === 'defensive_distribution' ? (
                <TrendDown size={12} weight="bold" aria-hidden="true" />
              ) : (
                <TrendUp size={12} weight="bold" aria-hidden="true" />
              )}
              <span>{marketOutlook.stanceLabel}</span>
            </span>
          </div>

          <div className="flex flex-wrap items-center gap-2 font-mono text-[11px] text-slate-300 tabular-nums">
            {marketOutlook.activeBuyPct !== undefined && (
              <span>
                Mua chủ động:{' '}
                <strong
                  className={
                    marketOutlook.activeBuyPct >= 52
                      ? 'text-emerald-300'
                      : marketOutlook.activeBuyPct <= 46.5
                        ? 'text-rose-300'
                        : 'text-slate-100'
                  }
                >
                  {marketOutlook.activeBuyPct.toFixed(1)}%
                </strong>
              </span>
            )}
            {marketOutlook.foreignNetBillionVnd !== undefined && (
              <span>
                Khối ngoại 3 sàn:{' '}
                <strong
                  className={
                    marketOutlook.foreignNetBillionVnd >= 0 ? 'text-emerald-300' : 'text-rose-300'
                  }
                >
                  {formatSignedBillion(marketOutlook.foreignNetBillionVnd)}
                </strong>
              </span>
            )}
            <span>
              Điểm tin 24h:{' '}
              <strong
                className={
                  marketOutlook.newsNetSentiment24h >= 0.15
                    ? 'text-emerald-300'
                    : marketOutlook.newsNetSentiment24h <= -0.15
                      ? 'text-rose-300'
                      : 'text-slate-200'
                }
              >
                {formatSignedSentiment(marketOutlook.newsNetSentiment24h)}
              </strong>{' '}
              ({marketOutlook.newsMentionCount24h} tin)
            </span>
          </div>
        </div>

        {/* Pressure Gauge */}
        <div className="relative mt-2 h-1.5 w-full overflow-hidden rounded-full bg-slate-800" aria-hidden="true">
          <div className="absolute top-0 bottom-0 left-1/2 w-px bg-slate-500/70" />
          <div
            className={`h-full rounded-full transition-all ${
              marketOutlook.stance === 'exhaustion_trap'
                ? 'bg-amber-400'
                : marketOutlook.pressureScore >= 55
                  ? 'bg-emerald-400'
                  : marketOutlook.pressureScore <= 44
                    ? 'bg-rose-400'
                    : 'bg-cyan-400'
            }`}
            style={{ width: `${marketOutlook.pressureScore}%` }}
          />
        </div>

        {/* KRX VN30F1M Basis & Rollover Row */}
        <div className="mt-2 flex flex-wrap items-center justify-between gap-1.5 border-t border-slate-800/80 pt-1.5 font-mono text-[11px]">
          <div className="flex flex-wrap items-center gap-1.5 text-slate-300 tabular-nums">
            <ChartLineUp size={12} weight="duotone" aria-hidden="true" className="shrink-0 text-cyan-400" />
            <span>Hợp đồng tương lai VN30:</span>
            <strong
              className={
                (marketOutlook.vn30f1mBasisPts ?? 0) <= -6
                  ? 'text-rose-300'
                  : (marketOutlook.vn30f1mBasisPts ?? 0) > 0
                    ? 'text-emerald-300'
                    : 'text-slate-200'
              }
            >
              {marketOutlook.derivativesNote}
            </strong>
          </div>
          {marketOutlook.vn30f1mDaysToExpiry !== undefined && marketOutlook.vn30f1mDaysToExpiry <= 3 && (
            <span className="inline-flex items-center gap-1 rounded border border-amber-400/45 bg-amber-500/15 px-1.5 py-0.5 text-[11px] font-semibold text-amber-200">
              <WarningCircle size={11} weight="duotone" aria-hidden="true" />
              <span>Đáo hạn gần · Cảnh giác nhiễu chênh lệch giá phái sinh</span>
            </span>
          )}
        </div>
      </div>

      {/* Active Sector Divergence Matrix */}
      {sectorCards.length > 0 && (
        <div className="mt-3">
          <div className="flex items-center justify-between gap-2">
            <h3 className="font-mono text-[11px] font-semibold tracking-wider text-slate-300">
              Tin tức và dòng tiền theo từng ngành
            </h3>
            <span className="font-mono text-[11px] text-slate-400">{sectorCards.length} ngành đáng chú ý</span>
          </div>
          <div className="mt-1.5 grid gap-2 sm:grid-cols-2 sm:[&>*:last-child:nth-child(odd)]:col-span-2">
            {sectorCards.map((card) => (
              <div
                key={card.sector}
                className="rounded-md border border-slate-800 bg-slate-900/55 p-2.5"
              >
                <div className="flex flex-wrap items-center justify-between gap-1.5">
                  <span className="font-semibold text-slate-100">{card.sectorLabel}</span>
                  <span
                    className={`inline-flex items-center gap-1 rounded border px-1.5 py-0.5 font-mono text-[11px] font-semibold ${regimeBadgeTone(
                      card.regime,
                    )}`}
                  >
                    <RegimeIcon regime={card.regime} />
                    <span>{card.regimeLabel}</span>
                  </span>
                </div>

                <div className="mt-2 grid grid-cols-4 gap-2 text-[11px] text-slate-400 tabular-nums [&_strong]:block [&_strong]:text-sm">
                  <span>
                    Tin 24h: <strong className="text-slate-100">{card.mentionCount24h}
                    {Math.abs(card.mentionZScore) >= 0.5 && (
                      <span className="ml-1 text-xs font-normal text-cyan-300">
                        ({card.mentionZScore > 0 ? 'nhiều' : 'ít'} hơn thường)
                      </span>
                    )}
                    </strong>
                  </span>
                  <span>
                    Điểm tin:{' '}
                    <strong
                      className={
                        card.netSentiment >= 0.15
                          ? 'text-emerald-300'
                          : card.netSentiment <= -0.15
                            ? 'text-rose-300'
                            : 'text-slate-200'
                      }
                    >
                      {formatSignedSentiment(card.netSentiment)}
                    </strong>
                  </span>
                  <span>
                    Khối ngoại:{' '}
                    <strong
                      className={
                        card.foreignNetBillionVnd >= 0 ? 'text-emerald-300' : 'text-rose-300'
                      }
                    >
                      {formatSignedBillion(card.foreignNetBillionVnd)}
                    </strong>
                  </span>
                  {card.activeBuyPct !== undefined && (
                    <span>
                      Mua chủ động: <strong className="text-slate-100">{card.activeBuyPct.toFixed(0)}%</strong>
                    </span>
                  )}
                </div>

                {card.tickers.length > 0 && (
                  <div className="mt-1.5 flex flex-wrap items-center gap-1">
                    {card.tickers.map((sym) => (
                      <button
                        key={sym}
                        type="button"
                        data-alpha-ticker={sym}
                        onClick={() => onPickSymbol?.(sym)}
                        aria-label={`Mở biểu đồ nến mã ${sym}`}
                        className="rounded border border-cyan-500/40 bg-cyan-500/12 px-1.5 py-0.5 font-mono text-[11px] font-bold text-cyan-200 transition hover:border-cyan-400 hover:bg-cyan-500/25"
                      >
                        {sym}
                      </button>
                    ))}
                  </div>
                )}

                <EvidenceList evidence={card.evidence} />
                {card.evidence.length === 0 && (
                  <p className="mt-2 border-t border-slate-800/80 pt-2 text-xs text-slate-400">
                    {card.mentionCount24h > 0
                      ? 'Chưa có bài tiêu biểu để trích dẫn. Tín hiệu chủ yếu đến từ dòng tiền.'
                      : 'Không có tin nào về ngành này trong 24 giờ qua. Tín hiệu đến từ dòng tiền.'}
                  </p>
                )}
              </div>
            ))}
          </div>
        </div>
      )}

      {/* Top Stock News x Order-Flow Signals */}
      {stockSignals.length > 0 && (
        <div className="mt-3">
          <div className="flex items-center justify-between gap-2">
            <h3 className="font-mono text-[11px] font-semibold tracking-wider text-slate-300">
              Cổ phiếu có tín hiệu bất thường (top {stockSignals.length})
            </h3>
            <span className="font-mono text-[11px] text-slate-400">Bấm mã để xem biểu đồ và sự kiện</span>
          </div>
          <div className="mt-1.5 divide-y divide-slate-800 rounded-lg border border-slate-800">
            {stockSignals.map((sig) => (
              <div
                key={sig.symbol}
                className="px-2.5 py-2"
              >
                <div className="@container">
                <div className="grid grid-cols-1 items-center gap-1.5 @3xl:grid-cols-[minmax(0,1fr)_minmax(0,30rem)_17rem] @3xl:gap-3">
                  <div className="flex min-w-0 items-center gap-1.5">
                    <button
                      type="button"
                      data-alpha-ticker={sig.symbol}
                      onClick={() => onPickSymbol?.(sig.symbol)}
                      aria-label={`Mở biểu đồ nến ${sig.symbol}`}
                      className="rounded border border-cyan-500/45 bg-cyan-500/15 w-14 shrink-0 px-2 py-0.5 text-center font-mono text-xs font-bold text-cyan-200 transition hover:border-cyan-400 hover:bg-cyan-500/25"
                    >
                      {sig.symbol}
                    </button>
                    {sig.exchange && (
                      <span className="font-mono text-[11px] text-slate-400">{sig.exchange}</span>
                    )}
                    {sig.sectorLabel && (
                      <span className="truncate text-[11px] text-slate-400">· {sig.sectorLabel}</span>
                    )}
                  </div>

                <div className="grid grid-cols-3 gap-2 text-xs text-slate-400 tabular-nums">
                  {sig.activeBuyPct !== undefined && (
                    <span>
                      Mua chủ động:{' '}
                      <strong
                        className={
                          sig.activeBuyPct >= 53
                            ? 'text-emerald-300'
                            : sig.activeBuyPct <= 46.5
                              ? 'text-rose-300'
                              : 'text-slate-100'
                        }
                      >
                        {sig.activeBuyPct.toFixed(0)}%
                      </strong>
                    </span>
                  )}
                  <span>
                    Khối ngoại:{' '}
                    <strong
                      className={sig.foreignNetBillionVnd >= 0 ? 'text-emerald-300' : 'text-rose-300'}
                    >
                      {formatSignedBillion(sig.foreignNetBillionVnd)}
                    </strong>
                  </span>
                  <span>
                    Tin 24h: <strong className="text-slate-100">{sig.mentionCount24h}</strong>
                    {sig.mentionCount24h > 0 && (
                      <span
                        className={`ml-1 ${
                          sig.netSentiment >= 0.15
                            ? 'text-emerald-300'
                            : sig.netSentiment <= -0.15
                              ? 'text-rose-300'
                              : 'text-slate-400'
                        }`}
                      >
                        ({formatSignedSentiment(sig.netSentiment)})
                      </span>
                    )}
                  </span>
                </div>
                  <span
                    className={`inline-flex w-fit items-center @3xl:justify-self-end gap-1 rounded border px-1.5 py-0.5 font-mono text-[11px] font-semibold ${regimeBadgeTone(
                      sig.regime,
                    )}`}
                  >
                    <RegimeIcon regime={sig.regime} />
                    <span>{stockBadgeLabel(sig)}</span>
                  </span>
                </div>
                </div>

                <EvidenceList evidence={sig.evidence} />
              </div>
            ))}
          </div>
        </div>
      )}

      {sectorCards.length === 0 && stockSignals.length === 0 && (
        <p className="mt-2.5 rounded border border-slate-800 bg-slate-900/40 px-2.5 py-2 font-mono text-[11px] text-slate-400">
          Chưa ghi nhận phân kỳ mạnh giữa luồng tin 24h và dòng tiền khớp lệnh trên các nhóm ngành.
        </p>
      )}
    </section>
  );
}
