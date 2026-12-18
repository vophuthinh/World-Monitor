import { Suspense, lazy, memo, useCallback, useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import {
  buildMarketCatalystCalendar,
  evaluateChokepointMarketImpacts,
} from '@shared/catalysts-and-chokepoints';
import {
  collectExpiredMacroNotices,
  evaluateInvestmentCompass,
  evaluateMacroHealth,
  evaluateQuantRiskReport,
} from '@shared/macro-health';
import {
  collectObservationWarnings,
  isUsableFredObservation,
} from '@shared/macro/observation-freshness';
import { isFreshQuantRiskSeries } from '@shared/macro/quant-risk';
import type {
  CollectorId,
  ForecastVerificationSummary,
  GeoPointFeature,
  HptCompanyItem,
  MarketSnapshot,
  NewsItem,
  PortWatchSnapshot,
  PredictionItem,
  RegimeHistoryPoint,
  VietnamEnvSnapshot,
  WorkstationSignalSnapshot,
} from '@shared/types';
import {
  Bank,
  ChartLineUp,
  Coins,
  CurrencyBtc,
  SquaresFour,
  Warning,
} from '@phosphor-icons/react';
import { CrossCheckNotice } from './CrossCheckNotice';
import { ForecastTrackRecordSection } from './ForecastTrackRecordSection';
import { InvestmentCompassSection } from './InvestmentCompassSection';
import { ExpiredMacroNotices, MacroHealthSection } from './MacroHealthSection';
import { CatalystCalendarSection } from './markets/CatalystCalendarSection';
import { ChokepointImpactSection } from './markets/ChokepointImpactSection';
import { VnPortTradeNowcastSection } from './markets/VnPortTradeNowcastSection';
import { VnGoldSection } from './markets/VnGoldSection';
import { VnFuelSection } from './markets/VnFuelSection';
import { Vn30Section } from './markets/Vn30Section';
import { VnStockScreenerSection } from './markets/VnStockScreenerSection';
import { FxRatesSection } from './markets/FxRatesSection';
import { FredSection } from './markets/FredSection';
import { IndicesCommoditiesSection } from './markets/IndicesCommoditiesSection';
import { StablecoinSection } from './markets/StablecoinSection';
import { CryptoSentimentSection } from './markets/CryptoSentimentSection';
import { WorldBankSection } from './markets/WorldBankSection';
import { PredictionOddsSection } from './markets/PredictionOddsSection';
import { MarketOverviewSection } from './markets/MarketOverviewSection';
import { VnMarketHeatmapSection } from './markets/VnMarketHeatmapSection';
import { VnMicrostructureSection } from './markets/VnMicrostructureSection';
import { QuantRiskSection } from './markets/QuantRiskSection';
import { VietnamForecastSection } from './markets/VietnamForecastSection';
import { VnNewsAlphaForecardSection } from './markets/VnNewsAlphaForecardSection';
import { CryptoDerivativesSection } from './markets/CryptoDerivativesSection';
import { WhatIfStressSimulatorSection } from './markets/WhatIfStressSimulatorSection';
import { VnYieldCurveAndSbvBandSection } from './markets/VnYieldCurveAndSbvBandSection';
import { VnCorporateCalendarSection } from './markets/VnCorporateCalendarSection';
import type { FlashDirection } from '../../hooks/useMonitorData';

const LazyInteractiveChartSection = lazy(() =>
  import('./markets/InteractiveChartSection').then((m) => ({ default: m.InteractiveChartSection })),
);

export type MarketsWorkspaceId = 'overview' | 'vn_stocks' | 'gold_fx' | 'macro_risk' | 'crypto_global';

export interface MarketsMacroTabProps {
  markets: MarketSnapshot;
  predictions: PredictionItem[];
  regimeHistory: RegimeHistoryPoint[];
  portWatch?: PortWatchSnapshot;
  vietnamEnv?: VietnamEnvSnapshot;
  news?: NewsItem[];
  hptItems?: readonly HptCompanyItem[];
  signalIntel?: WorkstationSignalSnapshot;
  forecastVerification?: ForecastVerificationSummary;
  vessels: GeoPointFeature[];
  geopolitics: GeoPointFeature[];
  priceFlashes: Record<string, FlashDirection>;
  refreshingIds?: ReadonlySet<string>;
  onForceRefresh?: (collectorId: CollectorId | 'polymarket-news') => void;
  streamConnected: boolean;
  translateVi: boolean;
  jumpStockPayload?: { symbol: string; seq: number } | null;
  onConsumeStockJump?: (seq: number) => void;
}

/** Reference sections stay closed in Overview so the key panels are not buried in a very long page. */
function FoldedSection({ title, children }: { title: string; children: ReactNode }) {
  return (
    <details className="perf-section-deferred group rounded-lg border border-slate-800 bg-[#0a1220] px-3 transition-colors hover:border-slate-700">
      <summary className="min-h-10 cursor-pointer py-2.5 text-[13px] font-semibold text-slate-100 select-none">{title}</summary>
      <div className="border-t border-slate-800/80 pt-2.5 pb-3">{children}</div>
    </details>
  );
}

function SectionSurface({ children }: { children: ReactNode }) {
  return (
    <div className="rounded-lg border border-slate-800 bg-[#0a1220] p-3">
      {children}
    </div>
  );
}

const MarketsMacroTab = memo(function MarketsMacroTab({
  markets,
  predictions,
  regimeHistory,
  portWatch,
  vietnamEnv,
  news,
  hptItems,
  signalIntel,
  forecastVerification,
  vessels,
  geopolitics,
  priceFlashes,
  refreshingIds,
  onForceRefresh,
  translateVi,
  jumpStockPayload = null,
  onConsumeStockJump,
}: MarketsMacroTabProps) {
  const [workspace, setWorkspace] = useState<MarketsWorkspaceId>('overview');
  const [macroRegion, setMacroRegion] = useState<'VN' | 'US'>('VN');
  const [calendarNow, setCalendarNow] = useState(() => Date.now());
  const [localTickerReq, setLocalTickerReq] = useState<{ symbol: string; seq: number } | null>(null);
  const scrollContainerRef = useRef<HTMLDivElement | null>(null);
  const chartAnchorRef = useRef<HTMLDivElement | null>(null);
  const lastJumpSeqRef = useRef<number>(0);

  useEffect(() => {
    if (!jumpStockPayload?.symbol || jumpStockPayload.seq === lastJumpSeqRef.current) return;
    lastJumpSeqRef.current = jumpStockPayload.seq;
    setWorkspace('vn_stocks');
    setLocalTickerReq(jumpStockPayload);
    scrollContainerRef.current?.scrollTo?.({ top: 0, behavior: 'smooth' });
    onConsumeStockJump?.(jumpStockPayload.seq);
  }, [jumpStockPayload, onConsumeStockJump]);

  const handlePickVnStock = useCallback((symbol: string) => {
    setWorkspace((prev) => (prev === 'overview' || prev === 'vn_stocks' ? prev : 'vn_stocks'));
    setLocalTickerReq((prev) => ({ symbol, seq: (prev?.seq ?? 0) + 1 }));
    chartAnchorRef.current?.scrollIntoView?.({ behavior: 'smooth', block: 'nearest' });
  }, []);

  useEffect(() => {
    const timer = setInterval(() => setCalendarNow(Date.now()), 60_000);
    const updateTime = () => setCalendarNow(Date.now());
    document.addEventListener('visibilitychange', updateTime);
    return () => { clearInterval(timer); document.removeEventListener('visibilitychange', updateTime); };
  }, []);

  const fxQuotes = useMemo(() => markets.quotes.filter((q) => q.group === 'fx'), [markets.quotes]);
  const indexAndCommodityQuotes = useMemo(
    () => markets.quotes.filter((q) => q.group !== 'fx' && q.symbol !== 'VIX' && q.symbol !== 'VIX 3M'),
    [markets.quotes],
  );
  const usdVndPrice = useMemo(
    () => markets.quotes.find((q) => q.symbol === 'USD/VND')?.price,
    [markets.quotes],
  );
  const copperPrice = useMemo(
    () => markets.quotes.find((q) => q.symbol === 'Copper')?.price,
    [markets.quotes],
  );
  const soxPrice = useMemo(
    () => markets.quotes.find((q) => q.symbol === 'SOX Semi')?.price,
    [markets.quotes],
  );
  const vniQuoteRef = useMemo(
    () => markets.quotes.find((q) => q.symbol === 'VN-Index'),
    [markets.quotes],
  );
  const spxPrice = useMemo(
    () => markets.quotes.find((q) => q.symbol === 'S&P 500')?.price,
    [markets.quotes],
  );
  const vix3mPrice = useMemo(
    () => markets.quotes.find((q) => q.symbol === 'VIX 3M')?.price,
    [markets.quotes],
  );
  const vixPrice = useMemo(
    () => markets.quotes.find((q) => q.symbol === 'VIX')?.price,
    [markets.quotes],
  );
  const audJpyPrice = useMemo(
    () => markets.quotes.find((q) => q.symbol === 'AUD/JPY')?.price,
    [markets.quotes],
  );

  const vnIndexBars = useMemo(
    () => markets.chartSeries?.find((s) => s.symbol === 'VN-Index')?.bars,
    [markets.chartSeries],
  );

  // Ignore 1.5s BTC/ETH ticks so streaming prices never re-run macro math
  const macroHealth = useMemo(
    () => evaluateMacroHealth(markets, predictions),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [markets.updatedAt, markets.fred, markets.macro, markets.vnMacroPulse, markets.expiredMacroNotices, usdVndPrice, vniQuoteRef, predictions, calendarNow],
  );
  const expiredNotices = useMemo(
    () => collectExpiredMacroNotices(markets),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [markets.updatedAt, markets.fred, markets.vnMacroPulse, markets.expiredMacroNotices, usdVndPrice, vniQuoteRef, calendarNow],
  );
  const investmentCompass = useMemo(
    () => evaluateInvestmentCompass(markets, predictions, calendarNow, macroHealth),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [
      macroHealth,
      markets.updatedAt,
      markets.fred,
      markets.macro,
      markets.vnMacroPulse,
      markets.vn30,
      markets.hoseMicrostructure,
      markets.cryptoDerivatives,
      markets.fearGreed?.value,
      calendarNow,
      predictions,
      usdVndPrice,
      copperPrice,
      soxPrice,
      vniQuoteRef,
      spxPrice,
      vixPrice,
      vix3mPrice,
      audJpyPrice,
    ],
  );

  const activeMacroReport =
    macroRegion === 'VN'
      ? macroHealth.vn ?? macroHealth.us
      : macroHealth.us ?? macroHealth.vn;

  const { quantRiskReport, excludedRiskSeries } = useMemo(() => {
    const series = markets.chartSeries ?? [];
    const fresh = series.filter((item) => isFreshQuantRiskSeries(item, calendarNow));
    return { quantRiskReport: evaluateQuantRiskReport(fresh, 60), excludedRiskSeries: series.length - fresh.length };
  }, [markets.chartSeries, calendarNow]);

  const observationWarnings = useMemo(
    () => collectObservationWarnings(markets, calendarNow),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [markets.fred, markets.vnMacroPulse, markets.macro, calendarNow],
  );

  const hasUsableFredMarketItems = useMemo(
    () =>
      Boolean(
        markets.fred?.some(
          (fm) =>
            isUsableFredObservation(fm, calendarNow) &&
            (fm.pillar === 'market' || fm.id === 'FEDFUNDS' || fm.id === 'T10Y2Y' || fm.id === 'SOFR'),
        ),
      ),
    [markets.fred, calendarNow],
  );

  const catalystCalendar = useMemo(
    () =>
      buildMarketCatalystCalendar(
        calendarNow,
        investmentCompass?.polymarketFedSummary,
        markets.confirmedReleaseDates,
      ),
    [calendarNow, investmentCompass?.polymarketFedSummary, markets.confirmedReleaseDates],
  );

  const chokepointImpacts = useMemo(
    () =>
      evaluateChokepointMarketImpacts({
        vessels,
        geopolitics,
        predictions,
        quotes: markets.quotes,
        portWatch,
      }),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [vessels, geopolitics, predictions, markets.updatedAt, portWatch],
  );

  const stablecoins = useMemo(
    () => markets.crypto.filter((c) => c.symbol === 'USDT' || c.symbol === 'USDC'),
    [markets.crypto],
  );

  const volatileCrypto = useMemo(
    () => markets.crypto.filter((c) => c.symbol !== 'USDT' && c.symbol !== 'USDC'),
    [markets.crypto],
  );

  const topMacroGeopoliticsPredictions = useMemo(() => {
    const macroGeo = predictions.filter(
      (p) => p.category === 'finance' || p.category === 'geopolitics',
    );
    return (macroGeo.length >= 5 ? macroGeo : predictions).slice(0, 5);
  }, [predictions]);

  const workspaceTabs: ReadonlyArray<{ id: MarketsWorkspaceId; label: string; icon: ReactNode }> = [
    {
      id: 'overview',
      label: 'Tổng quan',
      icon: <SquaresFour size={12} weight="duotone" className="shrink-0" />,
    },
    {
      id: 'vn_stocks',
      label: 'Chứng khoán VN',
      icon: <ChartLineUp size={12} weight="duotone" className="shrink-0" />,
    },
    {
      id: 'gold_fx',
      label: 'Vàng · Tỷ giá',
      icon: <Coins size={12} weight="duotone" className="shrink-0" />,
    },
    {
      id: 'macro_risk',
      label: 'Vĩ mô',
      icon: <Bank size={12} weight="duotone" className="shrink-0" />,
    },
    {
      id: 'crypto_global',
      label: 'Crypto',
      icon: <CurrencyBtc size={12} weight="duotone" className="shrink-0" />,
    },
  ];

  const renderInteractiveChart = () =>
    (markets.chartSeries?.length ?? 0) > 0 || Boolean(localTickerReq?.symbol) ? (
      <div ref={chartAnchorRef}>
        <Suspense
          fallback={
            <div
              aria-busy="true"
              className="h-[310px] animate-pulse rounded-lg border border-slate-800 bg-[#0a1220]"
            />
          }
        >
          <LazyInteractiveChartSection
            chartSeries={markets.chartSeries ?? []}
            requestedTicker={localTickerReq}
            news={news}
            hptItems={hptItems}
            translateVi={translateVi}
          />
        </Suspense>
      </div>
    ) : null;

  return (
    <div data-wide-gutter="inner" className="flex min-h-0 flex-1 flex-col">
      {/* Flush Top 5-Zone Workspace Bar (zero scroll bleed, resets scrollTop on switch) */}
      <div className="shrink-0 border-b border-slate-800 bg-[#0a1220] px-3 py-2">
        <nav
          aria-label="Phân khu thị trường"
          className="flex items-center gap-1 overflow-x-auto whitespace-nowrap [scrollbar-width:none] [&::-webkit-scrollbar]:hidden"
        >
          {workspaceTabs.map((tab) => {
            const isActive = workspace === tab.id;
            return (
              <button
                key={tab.id}
                type="button"
                aria-pressed={isActive}
                onClick={() => {
                  setWorkspace(tab.id);
                  scrollContainerRef.current?.scrollTo?.({ top: 0 });
                }}
                className={`inline-flex min-h-8 shrink-0 items-center gap-1 rounded-md px-2 py-1 text-xs font-semibold transition sm:min-h-7 ${
                  isActive
                    ? 'border border-cyan-500/50 bg-cyan-500/15 text-cyan-200'
                    : 'border border-slate-800/80 bg-slate-900/60 text-slate-400 hover:bg-slate-900 hover:text-slate-200'
                }`}
              >
                <span className={isActive ? 'text-cyan-300' : 'text-slate-400'}>{tab.icon}</span>
                <span>{tab.label}</span>
              </button>
            );
          })}
        </nav>
      </div>

      <div ref={scrollContainerRef} className="@container flex-1 space-y-3 overflow-y-auto p-3">

      {/* WORKSPACE 2: Dedicated Vietnam Equities & Quant Workstation */}
      {workspace === 'vn_stocks' && (
        <>
          <VnNewsAlphaForecardSection
            now={calendarNow}
            markets={markets}
            news={news}
            signalIntel={signalIntel}
            hptItems={hptItems}
            forecastVerification={forecastVerification}
            translateVi={translateVi}
            onPickSymbol={handlePickVnStock}
          />
          {renderInteractiveChart()}
          {markets.vnCorporateCalendar && (
            <VnCorporateCalendarSection
              calendar={markets.vnCorporateCalendar}
              onPickSymbol={handlePickVnStock}
            />
          )}
          <VnMarketHeatmapSection
            vn30={markets.vn30}
            hose={markets.hoseMicrostructure}
            onPickSymbol={handlePickVnStock}
          />
          <div className="space-y-3 @5xl:columns-2 @5xl:gap-3 @5xl:*:break-inside-avoid">
          {markets.hoseMicrostructure && (
            <VnMicrostructureSection
              hose={markets.hoseMicrostructure}
              vnIndexBars={vnIndexBars}
              onPickSymbol={handlePickVnStock}
            />
          )}
          {(markets.hoseMicrostructure?.screenerStocks?.length ?? 0) > 0 && (
            <VnStockScreenerSection
              stocks={markets.hoseMicrostructure!.screenerStocks!}
              onPickSymbol={handlePickVnStock}
            />
          )}
          {(markets.vn30?.length ?? 0) > 0 && (
            <SectionSurface>
              <Vn30Section markets={markets} onPickSymbol={handlePickVnStock} />
            </SectionSurface>
          )}
          </div>
        </>
      )}

      {/* WORKSPACE 3: Domestic Gold, FX, Retail Fuel & Global Commodities */}
      {workspace === 'gold_fx' && (
        <div className="space-y-3 @5xl:columns-2 @5xl:gap-3 @5xl:*:break-inside-avoid">
          {(markets.vnYieldCurve || markets.vnSbvFxBand) && (
            <div className="@5xl:col-span-2">
              <VnYieldCurveAndSbvBandSection
                yieldCurve={markets.vnYieldCurve}
                sbvBand={markets.vnSbvFxBand}
              />
            </div>
          )}
          {(markets.vnGold?.length ?? 0) > 0 && (
            <SectionSurface>
              <VnGoldSection markets={markets} onForceRefresh={onForceRefresh} refreshingIds={refreshingIds} />
            </SectionSurface>
          )}
          {fxQuotes.length > 0 && (
            <SectionSurface>
              <FxRatesSection fxQuotes={fxQuotes} />
            </SectionSurface>
          )}
          {((markets.vnFuel?.length ?? 0) > 0 || Boolean(markets.usCrudeInventory)) && (
            <SectionSurface>
              <VnFuelSection markets={markets} />
            </SectionSurface>
          )}
          {indexAndCommodityQuotes.length > 0 && (
            <SectionSurface>
              <IndicesCommoditiesSection indexAndCommodityQuotes={indexAndCommodityQuotes} priceFlashes={priceFlashes} />
            </SectionSurface>
          )}
        </div>
      )}

      {/* WORKSPACE 4: Macro Regimes, Quant Risk, Catalysts & Maritime Chokepoints */}
      {workspace === 'macro_risk' && (
        <div className="space-y-3 @5xl:columns-2 @5xl:gap-3 @5xl:*:break-inside-avoid">
          <VietnamForecastSection
            now={calendarNow}
            markets={markets}
            portWatch={portWatch}
            vietnamEnv={vietnamEnv}
            news={news}
            signalIntel={signalIntel}
            forecastVerification={forecastVerification}
            predictions={predictions}
            translateVi={translateVi}
          />
          <WhatIfStressSimulatorSection
            now={calendarNow}
            markets={markets}
            baselineCompass={investmentCompass}
            portWatch={portWatch}
            vietnamEnv={vietnamEnv}
            news={news}
            signalIntel={signalIntel}
            predictions={predictions}
            onPickSymbol={handlePickVnStock}
          />
          {(markets.vnYieldCurve || markets.vnSbvFxBand) && (
            <VnYieldCurveAndSbvBandSection
              yieldCurve={markets.vnYieldCurve}
              sbvBand={markets.vnSbvFxBand}
            />
          )}
          {activeMacroReport && (
            <MacroHealthSection
              activeMacroReport={activeMacroReport}
              macroHealth={macroHealth}
              setMacroRegion={setMacroRegion}
              centralBankRates={markets.centralBankRates}
              fred={markets.fred}
              vnMacroPulse={markets.vnMacroPulse}
              onForceRefresh={onForceRefresh}
              refreshingIds={refreshingIds}
            />
          )}
          {investmentCompass && (
            <InvestmentCompassSection investmentCompass={investmentCompass} regimeHistory={regimeHistory} />
          )}
          {forecastVerification && forecastVerification.totalRecorded > 0 && (
            <ForecastTrackRecordSection verification={forecastVerification} />
          )}
          {excludedRiskSeries > 0 && <p className="text-xs text-amber-300">Rủi ro định lượng: đã loại {excludedRiskSeries} chuỗi giá cũ hoặc không rõ thời điểm.</p>}
          {quantRiskReport && <QuantRiskSection report={quantRiskReport} />}
          {catalystCalendar.length > 0 && (
            <CatalystCalendarSection
              catalystCalendar={catalystCalendar}
              confirmedReleaseDates={markets.confirmedReleaseDates}
            />
          )}
          {portWatch?.vnTradeNowcast && (
            <VnPortTradeNowcastSection
              portWatch={portWatch}
              onForceRefresh={onForceRefresh}
              refreshingIds={refreshingIds}
            />
          )}
          {chokepointImpacts.length > 0 && (
            <ChokepointImpactSection
              chokepointImpacts={chokepointImpacts}
              disruptions={portWatch?.disruptions}
            />
          )}
          {hasUsableFredMarketItems && (
            <SectionSurface>
              <FredSection markets={markets} />
            </SectionSurface>
          )}
          {markets.macro.length > 0 && (
            <SectionSurface>
              <WorldBankSection markets={markets} />
            </SectionSurface>
          )}
        </div>
      )}

      {/* WORKSPACE 5: Crypto, Perpetual Derivatives, Stablecoins & Polymarket */}
      {workspace === 'crypto_global' && (
        <div className="space-y-3 @5xl:columns-2 @5xl:gap-3 @5xl:*:break-inside-avoid">
          {(volatileCrypto.length > 0 || markets.fearGreed !== null) && (
            <SectionSurface>
              <CryptoSentimentSection markets={markets} priceFlashes={priceFlashes} volatileCrypto={volatileCrypto} />
            </SectionSurface>
          )}
          {markets.cryptoDerivatives && (
            <SectionSurface>
              <CryptoDerivativesSection derivatives={markets.cryptoDerivatives} />
            </SectionSurface>
          )}
          {stablecoins.length > 0 && (
            <SectionSurface>
              <StablecoinSection stablecoins={stablecoins} />
            </SectionSurface>
          )}
          {topMacroGeopoliticsPredictions.length > 0 && (
            <SectionSurface>
              <PredictionOddsSection topMacroGeopoliticsPredictions={topMacroGeopoliticsPredictions} translateVi={translateVi} />
            </SectionSurface>
          )}
        </div>
      )}

      {/* WORKSPACE 1 (Default): Clean Executive Overview + Folded Reference Drawer */}
      {workspace === 'overview' && (
        <>
          <MarketOverviewSection markets={markets} priceFlashes={priceFlashes} now={calendarNow} />
          <VietnamForecastSection
            compact
            now={calendarNow}
            markets={markets}
            portWatch={portWatch}
            vietnamEnv={vietnamEnv}
            news={news}
            signalIntel={signalIntel}
            forecastVerification={forecastVerification}
            predictions={predictions}
            translateVi={translateVi}
            onOpenFullForecard={() => {
              setWorkspace('macro_risk');
              scrollContainerRef.current?.scrollTo?.({ top: 0 });
            }}
          />
          <VnNewsAlphaForecardSection
            compact
            now={calendarNow}
            markets={markets}
            news={news}
            signalIntel={signalIntel}
            hptItems={hptItems}
            forecastVerification={forecastVerification}
            translateVi={translateVi}
            onPickSymbol={handlePickVnStock}
            onOpenFullForecard={() => {
              setWorkspace('vn_stocks');
              scrollContainerRef.current?.scrollTo?.({ top: 0 });
            }}
          />
          {renderInteractiveChart()}
          <div id="market-analysis" className="scroll-mt-12 pt-1">
            <h2 className="text-[17px] font-semibold text-slate-100">Phân tích thị trường</h2>
            <p className="mt-0.5 text-xs text-slate-400">Sức khỏe vĩ mô, khẩu vị rủi ro và dòng tiền khớp lệnh</p>
          </div>
          {!macroHealth.vn && expiredNotices.vn.length > 0 && (
            <div className="rounded border border-rose-500/45 bg-rose-950/35 px-2.5 py-1.5 font-mono text-[13px] text-rose-200">
              <div className="flex items-center gap-1.5">
                <Warning size={14} weight="duotone" aria-hidden="true" className="shrink-0 text-rose-300" />
                <span>Chưa đủ dữ liệu để chấm điểm vĩ mô Việt Nam.</span>
              </div>
              <ExpiredMacroNotices notices={expiredNotices.vn} />
            </div>
          )}
          {!macroHealth.us && expiredNotices.us.length > 0 && (
            <div className="rounded border border-rose-500/45 bg-rose-950/35 px-2.5 py-1.5 font-mono text-[13px] text-rose-200">
              <div className="flex items-center gap-1.5">
                <Warning size={14} weight="duotone" aria-hidden="true" className="shrink-0 text-rose-300" />
                <span>Chưa đủ dữ liệu để chấm điểm vĩ mô Mỹ.</span>
              </div>
              <ExpiredMacroNotices notices={expiredNotices.us} />
            </div>
          )}
          <div className="space-y-3 @5xl:columns-2 @5xl:gap-3 @5xl:*:break-inside-avoid">
          {(markets.vnYieldCurve || markets.vnSbvFxBand) && (
            <VnYieldCurveAndSbvBandSection
              yieldCurve={markets.vnYieldCurve}
              sbvBand={markets.vnSbvFxBand}
            />
          )}
          {activeMacroReport && (
            <MacroHealthSection
              activeMacroReport={activeMacroReport}
              macroHealth={macroHealth}
              setMacroRegion={setMacroRegion}
              centralBankRates={markets.centralBankRates}
              fred={markets.fred}
              vnMacroPulse={markets.vnMacroPulse}
              onForceRefresh={onForceRefresh}
              refreshingIds={refreshingIds}
            />
          )}

          {investmentCompass && (
            <InvestmentCompassSection investmentCompass={investmentCompass} regimeHistory={regimeHistory} />
          )}
          {forecastVerification && forecastVerification.totalRecorded > 0 && (
            <ForecastTrackRecordSection verification={forecastVerification} />
          )}

          <VnMarketHeatmapSection
            vn30={markets.vn30}
            hose={markets.hoseMicrostructure}
            onPickSymbol={handlePickVnStock}
          />

          {markets.hoseMicrostructure && (
            <VnMicrostructureSection
              hose={markets.hoseMicrostructure}
              vnIndexBars={vnIndexBars}
              onPickSymbol={handlePickVnStock}
            />
          )}

          {excludedRiskSeries > 0 && <p className="text-xs text-amber-300">Rủi ro định lượng: đã loại {excludedRiskSeries} chuỗi giá cũ hoặc không rõ thời điểm.</p>}
          {quantRiskReport && <QuantRiskSection report={quantRiskReport} />}

          </div>

          <div id="market-details" className="scroll-mt-12 pt-1">
            <h2 className="text-[17px] font-semibold text-slate-100">Dữ liệu chi tiết</h2>
            <p className="mt-0.5 text-xs text-slate-400">
              Mở từng nhóm bên dưới hoặc chọn nhanh phân khu ở thanh trên cùng
            </p>
          </div>
          {catalystCalendar.length > 0 && (
            <FoldedSection title="Lịch sự kiện sắp tới">
              <CatalystCalendarSection
                catalystCalendar={catalystCalendar}
                confirmedReleaseDates={markets.confirmedReleaseDates}
                embedded
              />
            </FoldedSection>
          )}
          <FoldedSection title="Bàn giả lập cú sốc What-If (Dầu Brent · Eo biển · Tỷ giá · Lãi suất)">
            <WhatIfStressSimulatorSection
              now={calendarNow}
              markets={markets}
              baselineCompass={investmentCompass}
              portWatch={portWatch}
              vietnamEnv={vietnamEnv}
              news={news}
              signalIntel={signalIntel}
              predictions={predictions}
              onPickSymbol={handlePickVnStock}
              embedded
            />
          </FoldedSection>
          {forecastVerification && forecastVerification.totalRecorded > 0 && (
            <FoldedSection title="Bảng điểm minh bạch hậu kiểm dự báo (MAE & Brier)">
              <ForecastTrackRecordSection verification={forecastVerification} embedded />
            </FoldedSection>
          )}

          <p className="text-xs text-slate-400">
            Dữ liệu giữ lại quá 7 ngày từ lần lấy thành công không được dùng để chấm điểm.
          </p>
          <CrossCheckNotice checks={markets.crossChecks} />
          {(['vn', 'us'] as const).map(
            (region) =>
              observationWarnings[region].length > 0 && (
                <details
                  key={region}
                  className="rounded-lg border border-amber-500/40 bg-amber-950/30 px-2.5 py-2 text-xs text-amber-200"
                >
                  <summary className="cursor-pointer font-medium">
                    <Warning
                      size={13}
                      weight="duotone"
                      aria-hidden="true"
                      className="mr-1 inline-block -translate-y-px text-amber-300"
                    />
                    {region === 'vn' ? 'Việt Nam' : 'Mỹ'}: kỳ quan sát có thể cũ hoặc chưa rõ (
                    {observationWarnings[region].length} chỉ báo)
                  </summary>
                  <p className="mt-1.5 text-slate-300">
                    Chỉ số vĩ mô quá kỳ cho phép hoặc không rõ kỳ đã được loại khỏi tính toán; chỉ tiêu năm cũ cũng được ẩn khỏi bảng World Bank.
                  </p>
                  <ul className="mt-1 space-y-0.5">
                    {observationWarnings[region].map((warning) => (
                      <li key={warning}>• {warning}</li>
                    ))}
                  </ul>
                </details>
              ),
          )}

          {portWatch?.vnTradeNowcast && (
            <FoldedSection title="Ước tính XNK Cảng Biển Việt Nam (IMF PortWatch · 10 cảng)">
              <VnPortTradeNowcastSection
                portWatch={portWatch}
                onForceRefresh={onForceRefresh}
                refreshingIds={refreshingIds}
                embedded
              />
            </FoldedSection>
          )}

          {chokepointImpacts.length > 0 && (
            <FoldedSection title="Eo biển và tác động thị trường">
              <ChokepointImpactSection
                chokepointImpacts={chokepointImpacts}
                disruptions={portWatch?.disruptions}
                embedded
              />
            </FoldedSection>
          )}

          {(markets.vnYieldCurve || markets.vnSbvFxBand) && (
            <FoldedSection title="Đường cong lợi suất TPCP Việt Nam & Trần tỷ giá trung tâm NHNN (±5%)">
              <VnYieldCurveAndSbvBandSection
                yieldCurve={markets.vnYieldCurve}
                sbvBand={markets.vnSbvFxBand}
                embedded
              />
            </FoldedSection>
          )}
          {(markets.vnGold?.length ?? 0) > 0 && (
            <FoldedSection title="Vàng trong nước">
              <VnGoldSection markets={markets} onForceRefresh={onForceRefresh} refreshingIds={refreshingIds} />
            </FoldedSection>
          )}

          {((markets.vnFuel?.length ?? 0) > 0 || Boolean(markets.usCrudeInventory)) && (
            <FoldedSection title="Xăng dầu bán lẻ trong nước">
              <VnFuelSection markets={markets} />
            </FoldedSection>
          )}

          {(markets.vn30?.length ?? 0) > 0 && (
            <FoldedSection title="Cổ phiếu VN30">
              <Vn30Section markets={markets} onPickSymbol={handlePickVnStock} />
            </FoldedSection>
          )}
          {markets.vnCorporateCalendar && (
            <FoldedSection title="Lịch chốt quyền cổ tức (GDKHQ) & Giao dịch cổ đông nội bộ (169 mã & HPT)">
              <VnCorporateCalendarSection
                calendar={markets.vnCorporateCalendar}
                onPickSymbol={handlePickVnStock}
                embedded
              />
            </FoldedSection>
          )}

          {fxQuotes.length > 0 && (
            <FoldedSection title="Tỷ giá ngoại hối">
              <FxRatesSection fxQuotes={fxQuotes} />
            </FoldedSection>
          )}

          {hasUsableFredMarketItems && (
            <FoldedSection title="Số liệu vĩ mô Mỹ (FRED)">
              <FredSection markets={markets} />
            </FoldedSection>
          )}

          {indexAndCommodityQuotes.length > 0 && (
            <FoldedSection title="Chỉ số và hàng hóa">
              <IndicesCommoditiesSection
                indexAndCommodityQuotes={indexAndCommodityQuotes}
                priceFlashes={priceFlashes}
              />
            </FoldedSection>
          )}

          {markets.cryptoDerivatives && (
            <FoldedSection title="Đòn bẩy phái sinh & Dòng vốn Stablecoin">
              <CryptoDerivativesSection derivatives={markets.cryptoDerivatives} />
            </FoldedSection>
          )}

          {stablecoins.length > 0 && (
            <FoldedSection title="Stablecoin">
              <StablecoinSection stablecoins={stablecoins} />
            </FoldedSection>
          )}

          {(volatileCrypto.length > 0 || markets.fearGreed !== null) && (
            <FoldedSection title="Tiền số">
              <CryptoSentimentSection
                markets={markets}
                priceFlashes={priceFlashes}
                volatileCrypto={volatileCrypto}
              />
            </FoldedSection>
          )}

          {markets.macro.length > 0 && (
            <FoldedSection title="Vĩ mô 8 nền kinh tế (World Bank)">
              <WorldBankSection markets={markets} />
            </FoldedSection>
          )}

          {topMacroGeopoliticsPredictions.length > 0 && (
            <FoldedSection title="Xác suất sự kiện (Polymarket)">
              <PredictionOddsSection
                topMacroGeopoliticsPredictions={topMacroGeopoliticsPredictions}
                translateVi={translateVi}
              />
            </FoldedSection>
          )}
        </>
      )}
      </div>
    </div>
  );
});

export default MarketsMacroTab;
