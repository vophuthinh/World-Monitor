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
import { collectObservationWarnings } from '@shared/macro/observation-freshness';
import type {
  CollectorId,
  GeoPointFeature,
  MarketSnapshot,
  PredictionItem,
  RegimeHistoryPoint,
} from '@shared/types';
import { Warning } from '@phosphor-icons/react';
import { CrossCheckNotice } from './CrossCheckNotice';
import { InvestmentCompassSection } from './InvestmentCompassSection';
import { ExpiredMacroNotices, MacroHealthSection } from './MacroHealthSection';
import { CatalystCalendarSection } from './markets/CatalystCalendarSection';
import { ChokepointImpactSection } from './markets/ChokepointImpactSection';
import { VnGoldSection } from './markets/VnGoldSection';
import { VnFuelSection } from './markets/VnFuelSection';
import { Vn30Section } from './markets/Vn30Section';
import { FxRatesSection } from './markets/FxRatesSection';
import { FredSection } from './markets/FredSection';
import { IndicesCommoditiesSection } from './markets/IndicesCommoditiesSection';
import { StablecoinSection } from './markets/StablecoinSection';
import { CryptoSentimentSection } from './markets/CryptoSentimentSection';
import { WorldBankSection } from './markets/WorldBankSection';
import { PredictionOddsSection } from './markets/PredictionOddsSection';
import { MarketOverviewSection } from './markets/MarketOverviewSection';
import { VnMicrostructureSection } from './markets/VnMicrostructureSection';
import { QuantRiskSection } from './markets/QuantRiskSection';
import { CryptoDerivativesSection } from './markets/CryptoDerivativesSection';
import type { FlashDirection } from '../../hooks/useMonitorData';

const LazyInteractiveChartSection = lazy(() =>
  import('./markets/InteractiveChartSection').then((m) => ({ default: m.InteractiveChartSection })),
);

export interface MarketsMacroTabProps {
  markets: MarketSnapshot;
  predictions: PredictionItem[];
  regimeHistory: RegimeHistoryPoint[];
  vessels: GeoPointFeature[];
  geopolitics: GeoPointFeature[];
  priceFlashes: Record<string, FlashDirection>;
  refreshingIds?: ReadonlySet<string>;
  onForceRefresh?: (collectorId: CollectorId | 'polymarket-news') => void;
  streamConnected: boolean;
  onFlyToLocation: (lat: number, lon: number, zoom?: number) => void;
  translateVi: boolean;
  jumpStockPayload?: { symbol: string; seq: number } | null;
}

/** Reference sections stay closed so the two key panels are not buried in a very long page. */
function FoldedSection({ title, children }: { title: string; children: ReactNode }) {
  return (
    <details className="perf-section-deferred rounded-md border border-slate-700 bg-[#0a1220] px-2.5">
      <summary className="min-h-11 cursor-pointer py-2.5 text-[13px] font-semibold text-slate-100">{title}</summary>
      <div className="pb-2.5">{children}</div>
    </details>
  );
}

const MarketsMacroTab = memo(function MarketsMacroTab({
  markets,
  predictions,
  regimeHistory,
  vessels,
  geopolitics,
  priceFlashes,
  refreshingIds,
  onForceRefresh,
  onFlyToLocation,
  translateVi,
  jumpStockPayload = null,
}: MarketsMacroTabProps) {
  const [macroRegion, setMacroRegion] = useState<'VN' | 'US'>('VN');
  const [calendarNow, setCalendarNow] = useState(() => Date.now());
  const [localTickerReq, setLocalTickerReq] = useState<{ symbol: string; seq: number } | null>(null);
  const chartAnchorRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    if (!jumpStockPayload?.symbol) return;
    setLocalTickerReq(jumpStockPayload);
    chartAnchorRef.current?.scrollIntoView?.({ behavior: 'smooth', block: 'nearest' });
  }, [jumpStockPayload?.seq, jumpStockPayload?.symbol]);

  const handlePickVnStock = useCallback((symbol: string) => {
    setLocalTickerReq((prev) => ({ symbol, seq: (prev?.seq ?? 0) + 1 }));
    chartAnchorRef.current?.scrollIntoView?.({ behavior: 'smooth', block: 'nearest' });
  }, []);

  useEffect(() => {
    const timer = setInterval(() => setCalendarNow(Date.now()), 60_000);
    return () => clearInterval(timer);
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
    () => evaluateInvestmentCompass(markets, predictions),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [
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

  const quantRiskReport = useMemo(
    () => evaluateQuantRiskReport(markets.chartSeries, 60),
    [markets.chartSeries],
  );

  const observationWarnings = useMemo(
    () => collectObservationWarnings(markets, calendarNow),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [markets.fred, markets.vnMacroPulse, markets.macro, calendarNow],
  );

  const catalystCalendar = useMemo(
    () => buildMarketCatalystCalendar(calendarNow, investmentCompass?.polymarketFedSummary),
    [calendarNow, investmentCompass?.polymarketFedSummary],
  );

  const chokepointImpacts = useMemo(
    () =>
      evaluateChokepointMarketImpacts({
        vessels,
        geopolitics,
        predictions,
        quotes: markets.quotes,
      }),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [vessels, geopolitics, predictions, markets.updatedAt],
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

  return (
    <div className="flex-1 space-y-3 overflow-y-auto p-3">
      <MarketOverviewSection markets={markets} priceFlashes={priceFlashes} now={Date.now()} />
      {(markets.chartSeries?.length ?? 0) > 0 && (
        <div ref={chartAnchorRef}>
          <Suspense
            fallback={
              <div
                aria-busy="true"
                className="h-[310px] animate-pulse rounded-md border border-slate-800 bg-[#0a1220]"
              />
            }
          >
            <LazyInteractiveChartSection
              chartSeries={markets.chartSeries!}
              requestedTicker={localTickerReq}
            />
          </Suspense>
        </div>
      )}
      <div id="market-analysis" className="scroll-mt-3">
        <h2 className="text-sm font-semibold text-slate-100">Phân tích thị trường</h2>
        <p className="mt-0.5 text-xs text-slate-400">Sức khỏe vĩ mô và các tín hiệu tham khảo</p>
      </div>
      {/* Macroeconomic Health & Regime Diagnosis Radar */}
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
      {activeMacroReport && (
        <MacroHealthSection
          activeMacroReport={activeMacroReport}
          macroHealth={macroHealth}
          setMacroRegion={setMacroRegion}
          onForceRefresh={onForceRefresh}
          refreshingIds={refreshingIds}
        />
      )}

      {/* Forward-Looking Investment Compass & Leading Indicators */}
      {investmentCompass && (
        <InvestmentCompassSection investmentCompass={investmentCompass} regimeHistory={regimeHistory} />
      )}

      {/* Vietnam HOSE Foreign Flow, Orderbook Liquidity & 8-Sector Rotation (vnstock / SSI iBoard) */}
      {markets.hoseMicrostructure && (
        <VnMicrostructureSection hose={markets.hoseMicrostructure} />
      )}

      {/* Quantitative Risk Tear-Sheet: Drawdown, Realized Vol, Sortino & 60D Cross-Asset Correlation */}
      {quantRiskReport && <QuantRiskSection report={quantRiskReport} />}

      <div id="market-details" className="scroll-mt-3">
        <h2 className="text-sm font-semibold text-slate-100">Dữ liệu chi tiết</h2>
        <p className="mt-0.5 text-xs text-slate-400">Mở từng nhóm để xem thêm</p>
      </div>
      {/* Upcoming Macro & VN30 Derivatives Catalyst Countdown Calendar */}
      {catalystCalendar.length > 0 && (
        <FoldedSection title="Lịch sự kiện sắp tới">
          <CatalystCalendarSection catalystCalendar={catalystCalendar} />
        </FoldedSection>
      )}

      <p className="mt-1 text-[13px] text-slate-300">
        Dữ liệu giữ lại quá 7 ngày từ lần lấy thành công không được dùng để chấm điểm.
      </p>
      <CrossCheckNotice checks={markets.crossChecks} />
      {(['vn', 'us'] as const).map((region) => observationWarnings[region].length > 0 && (
        <details key={region} className="rounded border border-amber-500/45 bg-amber-950/35 px-2 py-1.5 text-[13px] text-amber-200">
          <summary className="cursor-pointer">
            <Warning size={13} weight="duotone" aria-hidden="true" className="mr-1 inline-block -translate-y-px text-amber-300" />
            {region === 'vn' ? 'Việt Nam' : 'Mỹ'}: kỳ quan sát có thể cũ hoặc chưa rõ ({observationWarnings[region].length} chỉ báo)
          </summary>
          <p>Ngưỡng cảnh báo tham khảo theo tần suất, không tự loại khỏi điểm; các quy tắc lọc khác vẫn áp dụng.</p>
          <ul>{observationWarnings[region].map((warning) => <li key={warning}>• {warning}</li>)}</ul>
        </details>
      ))}

      {/* Cross-Domain Maritime Chokepoints <-> Commodity & HOSE Sector Impact Matrix */}
      {chokepointImpacts.length > 0 && (
        <FoldedSection title="Eo biển và tác động thị trường">
          <ChokepointImpactSection chokepointImpacts={chokepointImpacts} onFlyToLocation={onFlyToLocation} />
        </FoldedSection>
      )}

      {/* Vietnam Domestic Gold */}
      {(markets.vnGold?.length ?? 0) > 0 && (
        <FoldedSection title="Vàng trong nước">
          <VnGoldSection markets={markets} onForceRefresh={onForceRefresh} refreshingIds={refreshingIds} />
        </FoldedSection>
      )}

      {/* Vietnam Domestic Retail Fuel (Petrolimex Zone 1 & Zone 2) */}
      {(markets.vnFuel?.length ?? 0) > 0 && (
        <FoldedSection title="Xăng dầu bán lẻ trong nước">
          <VnFuelSection markets={markets} />
        </FoldedSection>
      )}

      {/* Top 10 VN30 Leading Stocks */}
      {(markets.vn30?.length ?? 0) > 0 && (
        <FoldedSection title="Cổ phiếu VN30">
          <Vn30Section markets={markets} onPickSymbol={handlePickVnStock} />
        </FoldedSection>
      )}

      {/* FX Rates */}
      {fxQuotes.length > 0 && (
        <FoldedSection title="Tỷ giá ngoại hối">
          <FxRatesSection fxQuotes={fxQuotes} />
        </FoldedSection>
      )}

      {/* FRED Live Telemetry */}
      {(markets.fred?.length ?? 0) > 0 && (
        <FoldedSection title="Số liệu vĩ mô Mỹ (FRED)">
          <FredSection markets={markets} />
        </FoldedSection>
      )}

      {/* Global & Vietnam Indices + Strategic Commodities */}
      {indexAndCommodityQuotes.length > 0 && (
        <FoldedSection title="Chỉ số và hàng hóa">
          <IndicesCommoditiesSection indexAndCommodityQuotes={indexAndCommodityQuotes} priceFlashes={priceFlashes} />
        </FoldedSection>
      )}

      {/* Crypto Perpetual Derivatives & Global Stablecoin Supply (Binance Futures + DefiLlama) */}
      {markets.cryptoDerivatives && (
        <FoldedSection title="Đòn bẩy phái sinh & Dòng vốn Stablecoin">
          <CryptoDerivativesSection derivatives={markets.cryptoDerivatives} />
        </FoldedSection>
      )}

      {/* Stablecoin Peg Monitor */}
      {stablecoins.length > 0 && (
        <FoldedSection title="Stablecoin">
          <StablecoinSection stablecoins={stablecoins} />
        </FoldedSection>
      )}

      {/* Crypto & Fear & Greed Sentiment */}
      {(volatileCrypto.length > 0 || markets.fearGreed !== null) && (
        <FoldedSection title="Tiền số">
          <CryptoSentimentSection markets={markets} priceFlashes={priceFlashes} volatileCrypto={volatileCrypto} />
        </FoldedSection>
      )}

      {/* World Bank Macroeconomic Table */}
      {markets.macro.length > 0 && (
        <FoldedSection title="Vĩ mô 8 nền kinh tế (World Bank)">
          <WorldBankSection markets={markets} />
        </FoldedSection>
      )}

      {/* Compact Top 5 Macro & Geopolitical Probability Indicators (Polymarket) */}
      {topMacroGeopoliticsPredictions.length > 0 && (
        <FoldedSection title="Xác suất sự kiện (Polymarket)">
          <PredictionOddsSection topMacroGeopoliticsPredictions={topMacroGeopoliticsPredictions} translateVi={translateVi} />
        </FoldedSection>
      )}
    </div>
  );
});

export default MarketsMacroTab;
