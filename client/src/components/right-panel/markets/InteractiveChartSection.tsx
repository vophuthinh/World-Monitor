import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  AreaSeries,
  CandlestickSeries,
  ColorType,
  CrosshairMode,
  HistogramSeries,
  LineSeries,
  LineStyle,
  createChart,
  createSeriesMarkers,
  type SeriesMarker,
} from 'lightweight-charts';
import {
  ArrowsClockwise,
  Buildings,
  ChartLineUp,
  Flask,
  MagnifyingGlass,
  Newspaper,
  Star,
  TrendDown,
  TrendUp,
} from '@phosphor-icons/react';
import { computeAssetQuantRisk } from '@shared/macro-health';
import { matchSymbolChartEvents } from '@shared/vn-news-alpha-forecard';
import {
  analyzeChartTechnicals,
  computeAnchoredVwap,
  computeVolumeProfile,
  runVnT25SignalBacktest,
  type VnBacktestPreset,
} from '@shared/vn-stock-quant';
import type { HptCompanyItem, MarketChartSeries, MarketOhlcBar, NewsItem, SymbolChartEventKind } from '@shared/types';
import { safeHref } from '../../../lib/safe-href';
import { VolumeProfilePrimitive } from './chart-primitives';
import { VnSymbolEarningsAndEventsPanel } from './VnSymbolEarningsAndEventsPanel';

type TimeframeKey = '3M' | '6M' | '1Y';
type ChartViewMode = 'price_ma' | 'macd' | 'drawdown';

const WATCHLIST_STORAGE_KEY = 'wm_vn_stock_watchlist_v1';
const DEFAULT_STOCK_WATCHLIST = ['FPT', 'VCB', 'HPG', 'HPT'];
const DERIVATIVE_QUICK_PICKS = ['VN30F1M', 'VN30F2M'] as const;

export function isValidClientVnChartSymbol(raw: string): boolean {
  const upper = raw.trim().toUpperCase();
  return /^[A-Z0-9]{3,5}$/.test(upper) || /^VN30F(?:1M|2M|1Q|2Q)$/.test(upper);
}

function readStockWatchlist(): string[] {
  if (typeof window === 'undefined') return DEFAULT_STOCK_WATCHLIST;
  try {
    const raw = window.localStorage?.getItem(WATCHLIST_STORAGE_KEY);
    if (!raw) return DEFAULT_STOCK_WATCHLIST;
    const parsed = JSON.parse(raw);
    if (Array.isArray(parsed)) {
      const cleaned = parsed
        .map((x) => String(x).trim().toUpperCase())
        .filter((s) => isValidClientVnChartSymbol(s));
      if (cleaned.length > 0) return [...new Set(cleaned)].slice(0, 12);
    }
  } catch {
    // Ignore storage read errors
  }
  return DEFAULT_STOCK_WATCHLIST;
}

/** Wilder's 14-period Relative Strength Index (RSI). Returns null when fewer than 15 bars exist. */
export function computeRsi14(bars: readonly MarketOhlcBar[], period = 14): number | null {
  if (bars.length < period + 1) return null;
  let avgGain = 0;
  let avgLoss = 0;
  for (let i = 1; i <= period; i += 1) {
    const diff = bars[i].close - bars[i - 1].close;
    if (diff >= 0) avgGain += diff;
    else avgLoss -= diff;
  }
  avgGain /= period;
  avgLoss /= period;

  for (let i = period + 1; i < bars.length; i += 1) {
    const diff = bars[i].close - bars[i - 1].close;
    const gain = diff > 0 ? diff : 0;
    const loss = diff < 0 ? -diff : 0;
    avgGain = (avgGain * (period - 1) + gain) / period;
    avgLoss = (avgLoss * (period - 1) + loss) / period;
  }
  if (avgLoss === 0) return 100;
  const rs = avgGain / avgLoss;
  return Number((100 - 100 / (1 + rs)).toFixed(1));
}

const TIMEFRAME_BARS: Record<TimeframeKey, number> = {
  '3M': 66,
  '6M': 132,
  '1Y': 252,
};

const CANDLE_PATTERN_VI: Record<string, string> = {
  bullish_engulfing: 'Nhấn chìm tăng',
  bearish_engulfing: 'Nhấn chìm giảm',
  hammer: 'Nến Búa',
  shooting_star: 'Sao băng',
  morning_star: 'Sao mai',
  evening_star: 'Sao hôm',
  doji: 'Doji',
};

function formatSignedPct(val: number | null): string {
  if (val === null || !Number.isFinite(val)) return '-';
  return `${val > 0 ? '+' : ''}${val}%`;
}

function computeRollingSma(
  bars: readonly MarketOhlcBar[],
  period: number,
): Array<{ time: string; value: number }> {
  const out: Array<{ time: string; value: number }> = [];
  if (bars.length < period) return out;
  let sum = 0;
  for (let i = 0; i < bars.length; i += 1) {
    sum += bars[i].close;
    if (i >= period) sum -= bars[i - period].close;
    if (i >= period - 1) {
      out.push({
        time: bars[i].time,
        value: Number((sum / period).toFixed(bars[i].close >= 100 ? 2 : 3)),
      });
    }
  }
  return out;
}

function eventPinBadgeTone(kind: SymbolChartEventKind): string {
  switch (kind) {
    case 'filing':
    case 'tender':
      return 'border-amber-400/50 bg-amber-500/15 text-amber-200';
    case 'positive_news':
      return 'border-emerald-500/45 bg-emerald-500/15 text-emerald-200';
    case 'negative_news':
      return 'border-rose-500/45 bg-rose-500/15 text-rose-200';
    case 'neutral_news':
      return 'border-cyan-500/40 bg-cyan-500/12 text-cyan-200';
  }
}

export function InteractiveChartSection({
  chartSeries,
  requestedTicker,
  news,
  hptItems,
  translateVi = true,
}: {
  chartSeries: readonly MarketChartSeries[];
  requestedTicker?: { symbol: string; seq: number } | null;
  news?: readonly NewsItem[];
  hptItems?: readonly HptCompanyItem[];
  translateVi?: boolean;
}) {
  const availableSymbols = useMemo(() => chartSeries.map((s) => s.symbol), [chartSeries]);
  const [selectedSymbol, setSelectedSymbol] = useState<string>(() => availableSymbols[0] ?? 'VN-Index');
  const [timeframe, setTimeframe] = useState<TimeframeKey>('6M');
  const [viewMode, setViewMode] = useState<ChartViewMode>('price_ma');
  const [showBollinger, setShowBollinger] = useState(true);
  const [showVolumeProfile, setShowVolumeProfile] = useState(true);
  const [showAnchoredVwap, setShowAnchoredVwap] = useState(true);
  const [backtestPreset, setBacktestPreset] = useState<VnBacktestPreset>('breakout_20d');
  const [watchlist, setWatchlist] = useState<string[]>(() => readStockWatchlist());
  const [customSeriesMap, setCustomSeriesMap] = useState<Record<string, MarketChartSeries>>({});
  const [tickerInput, setTickerInput] = useState('');
  const [tickerLoading, setTickerLoading] = useState(false);
  const [tickerError, setTickerError] = useState<string | null>(null);
  const [isLightTheme, setIsLightTheme] = useState<boolean>(() => {
    if (typeof document === 'undefined') return false;
    return document.documentElement.dataset.theme === 'light';
  });
  const chartContainerRef = useRef<HTMLDivElement | null>(null);
  const stockAbortRef = useRef<AbortController | null>(null);
  const latestLookupRef = useRef({ chartSeries, customSeriesMap });
  latestLookupRef.current = { chartSeries, customSeriesMap };
  const lastHandledReqSeqRef = useRef<number>(0);
  const stableSeriesRef = useRef<{ sig: string; series: MarketChartSeries } | null>(null);

  useEffect(() => {
    if (typeof document === 'undefined' || typeof MutationObserver === 'undefined') return;
    const syncTheme = () => setIsLightTheme(document.documentElement.dataset.theme === 'light');
    syncTheme();
    const observer = new MutationObserver(syncTheme);
    observer.observe(document.documentElement, {
      attributes: true,
      attributeFilter: ['data-theme'],
    });
    return () => observer.disconnect();
  }, []);

  useEffect(() => {
    return () => {
      stockAbortRef.current?.abort();
      // StrictMode remounts the effects: let the requested ticker load again after this abort.
      lastHandledReqSeqRef.current = 0;
    };
  }, []);

  const loadCustomStock = useCallback(async (rawSym: string) => {
    const sym = rawSym.trim().toUpperCase();
    if (!isValidClientVnChartSymbol(sym)) {
      setTickerError('Nhập mã CK 3-5 ký tự hoặc phái sinh (ví dụ: FPT, VCB, HPT, VN30F1M)');
      return;
    }
    stockAbortRef.current?.abort();
    setTickerError(null);
    const { chartSeries: latestChartSeries, customSeriesMap: latestCustomMap } = latestLookupRef.current;
    const existing =
      latestChartSeries.find((s) => s.symbol.toUpperCase() === sym) ?? latestCustomMap[sym];
    if (existing && existing.bars.length >= 2) {
      setTickerLoading(false);
      setSelectedSymbol(existing.symbol);
      return;
    }
    const ctrl = new AbortController();
    stockAbortRef.current = ctrl;
    setTickerLoading(true);
    try {
      const resp = await fetch(`/api/vn-stock-chart?symbol=${encodeURIComponent(sym)}`, {
        signal: ctrl.signal,
      });
      const body = (await resp.json()) as MarketChartSeries & { error?: string };
      if (!resp.ok || !Array.isArray(body?.bars) || body.bars.length < 2) {
        throw new Error(
          body?.error ||
            (Array.isArray(body?.bars) && body.bars.length < 2
              ? `Mã ${sym} chưa có đủ dữ liệu lịch sử (cần ít nhất 2 phiên)`
              : `Không tải được mã ${sym}`),
        );
      }
      if (ctrl.signal.aborted) return;
      setCustomSeriesMap((prev) => ({ ...prev, [sym]: body }));
      setSelectedSymbol(body.symbol);
    } catch (err) {
      if (ctrl.signal.aborted) return;
      setTickerError(err instanceof Error ? err.message : `Không tải được mã ${sym}`);
    } finally {
      if (stockAbortRef.current === ctrl) {
        setTickerLoading(false);
      }
    }
  }, []);

  useEffect(() => {
    if (!requestedTicker?.symbol || requestedTicker.seq === lastHandledReqSeqRef.current) return;
    lastHandledReqSeqRef.current = requestedTicker.seq;
    void loadCustomStock(requestedTicker.symbol);
  }, [requestedTicker, loadCustomStock]);

  const toggleWatchlistSymbol = (sym: string) => {
    const upper = sym.trim().toUpperCase();
    if (!isValidClientVnChartSymbol(upper)) return;
    setWatchlist((prev) => {
      const next = prev.includes(upper)
        ? prev.filter((x) => x !== upper)
        : [upper, ...prev].slice(0, 12);
      try {
        window.localStorage?.setItem(WATCHLIST_STORAGE_KEY, JSON.stringify(next));
      } catch {
        // Ignore storage write errors
      }
      return next;
    });
  };

  const allAvailableSeries = useMemo(() => {
    const baseSyms = new Set(chartSeries.map((s) => s.symbol));
    const extras = Object.values(customSeriesMap).filter((s) => !baseSyms.has(s.symbol));
    return [...chartSeries, ...extras];
  }, [chartSeries, customSeriesMap]);

  const activeSeries = useMemo(() => {
    const candidate = allAvailableSeries.find((s) => s.symbol === selectedSymbol) ?? allAvailableSeries[0];
    if (!candidate) return undefined;
    const last = candidate.bars.at(-1);
    const sig = `${candidate.symbol}:${candidate.bars.length}:${last?.time ?? ''}:${last?.close ?? 0}:${last?.volume ?? 0}:${candidate.retained ? 1 : 0}`;
    if (stableSeriesRef.current?.sig === sig) {
      return stableSeriesRef.current.series;
    }
    stableSeriesRef.current = { sig, series: candidate };
    return candidate;
  }, [allAvailableSeries, selectedSymbol]);

  const rsi14 = useMemo(
    () => (activeSeries ? computeRsi14(activeSeries.bars) : null),
    [activeSeries],
  );

  const technicals = useMemo(
    () => (activeSeries ? analyzeChartTechnicals(activeSeries.bars) : null),
    [activeSeries],
  );

  const isVnAsset = Boolean(
    activeSeries &&
      (activeSeries.symbol === 'VN-Index' ||
        activeSeries.unit === 'nghìn ₫' ||
        Boolean(activeSeries.fundamentals)),
  );

  const backtestSummary = useMemo(() => {
    if (!activeSeries || !isVnAsset || activeSeries.bars.length < 25) return null;
    return runVnT25SignalBacktest(activeSeries.bars, backtestPreset);
  }, [activeSeries, isVnAsset, backtestPreset]);

  const riskMetrics = useMemo(
    () => (activeSeries ? computeAssetQuantRisk(activeSeries) : null),
    [activeSeries],
  );

  const visibleBars = useMemo(() => {
    if (!activeSeries) return [];
    return activeSeries.bars.slice(-TIMEFRAME_BARS[timeframe]);
  }, [activeSeries, timeframe]);

  const visibleBarDates = useMemo(() => visibleBars.map((b) => b.time), [visibleBars]);

  const chartEvents = useMemo(
    () =>
      activeSeries && visibleBarDates.length >= 2
        ? matchSymbolChartEvents(activeSeries.symbol, visibleBarDates, news, hptItems, translateVi)
        : [],
    [activeSeries, visibleBarDates, news, hptItems, translateVi],
  );

  const volumeProfile = useMemo(
    () => (visibleBars.length >= 5 ? computeVolumeProfile(visibleBars, 18, 0.7) : null),
    [visibleBars],
  );

  const anchoredVwapSlice = useMemo(
    () => (visibleBars.length >= 4 ? computeAnchoredVwap(visibleBars, 'swing_low') : []),
    [visibleBars],
  );

  const ma50Full = useMemo(
    () => (activeSeries ? computeRollingSma(activeSeries.bars, 50) : []),
    [activeSeries],
  );
  const ma200Full = useMemo(
    () => (activeSeries ? computeRollingSma(activeSeries.bars, 200) : []),
    [activeSeries],
  );

  useEffect(() => {
    const el = chartContainerRef.current;
    if (!el || !activeSeries || visibleBars.length < 2) return;
    if (typeof window === 'undefined' || typeof window.matchMedia !== 'function') return;
    try {
      if (!document.createElement('canvas').getContext?.('2d')) return;
    } catch {
      return;
    }

    const minTime = visibleBars[0].time;
    const lastClose = visibleBars[visibleBars.length - 1].close;
    let chart: ReturnType<typeof createChart> | null = null;
    let ro: ResizeObserver | null = null;
    let markersPlugin: { setMarkers: (m: SeriesMarker<string>[]) => void; detach?: () => void } | null = null;

    const canvasBg = isLightTheme ? '#f8fafc' : '#0b1220';
    const axisText = isLightTheme ? '#475569' : '#94a3b8';
    const gridColor = isLightTheme ? 'rgba(148, 163, 184, 0.22)' : 'rgba(30, 41, 59, 0.55)';
    const scaleBorder = isLightTheme ? '#cbd5e1' : '#1e293b';
    const upCandle = isLightTheme ? '#059669' : '#34d399';
    const downCandle = isLightTheme ? '#e11d48' : '#fb7185';
    const ma50Color = isLightTheme ? '#0284c7' : '#38bdf8';
    const ma200Color = isLightTheme ? '#d97706' : '#f59e0b';
    const bbColor = isLightTheme ? 'rgba(124, 58, 237, 0.45)' : 'rgba(167, 139, 250, 0.55)';

    try {
      chart = createChart(el, {
        width: Math.max(260, el.clientWidth || 360),
        height: 228,
        layout: {
          background: { type: ColorType.Solid, color: canvasBg },
          textColor: axisText,
          fontSize: 12,
          attributionLogo: false,
        },
        grid: {
          vertLines: { color: gridColor },
          horzLines: { color: gridColor },
        },
        crosshair: {
          mode: CrosshairMode.Normal,
        },
        rightPriceScale: {
          borderColor: scaleBorder,
          scaleMargins:
            viewMode === 'price_ma'
              ? { top: 0.08, bottom: 0.24 }
              : { top: 0.12, bottom: 0.1 },
        },
        timeScale: {
          borderColor: scaleBorder,
          timeVisible: false,
        },
      });

      if (viewMode === 'price_ma') {
        const candleSeries = chart.addSeries(CandlestickSeries, {
          upColor: upCandle,
          downColor: downCandle,
          borderUpColor: upCandle,
          borderDownColor: downCandle,
          wickUpColor: upCandle,
          wickDownColor: downCandle,
        });
        candleSeries.setData(
          visibleBars.map((b) => ({
            time: b.time,
            open: b.open,
            high: b.high,
            low: b.low,
            close: b.close,
          })),
        );

        if (chartEvents.length > 0 && typeof createSeriesMarkers === 'function') {
          const markers: SeriesMarker<string>[] = chartEvents.map((pin) => {
            if (pin.kind === 'filing' || pin.kind === 'tender') {
              return {
                time: pin.barDate,
                position: 'aboveBar',
                shape: 'circle',
                color: isLightTheme ? '#d97706' : '#f59e0b',
                text: pin.eventCount > 1 ? `CB+${pin.eventCount - 1}` : 'CB',
              };
            }
            if (pin.kind === 'positive_news') {
              return {
                time: pin.barDate,
                position: 'belowBar',
                shape: 'arrowUp',
                color: upCandle,
                text: pin.eventCount > 1 ? `+${pin.eventCount}` : '',
              };
            }
            if (pin.kind === 'negative_news') {
              return {
                time: pin.barDate,
                position: 'aboveBar',
                shape: 'arrowDown',
                color: downCandle,
                text: pin.eventCount > 1 ? `${pin.eventCount}` : '',
              };
            }
            return {
              time: pin.barDate,
              position: 'aboveBar',
              shape: 'circle',
              color: ma50Color,
              text: pin.eventCount > 1 ? `${pin.eventCount}` : '',
            };
          });
          markersPlugin = createSeriesMarkers(candleSeries, markers);
        }

        if (showVolumeProfile && volumeProfile) {
          candleSeries.attachPrimitive(
            new VolumeProfilePrimitive(volumeProfile, { isLightTheme }),
          );
        }

        if (showAnchoredVwap && anchoredVwapSlice.length >= 2) {
          const vwapLine = chart.addSeries(LineSeries, {
            color: isLightTheme ? '#9333ea' : '#e879f9',
            lineWidth: 2,
            lineStyle: LineStyle.Dashed,
            priceLineVisible: false,
            lastValueVisible: false,
          });
          vwapLine.setData(anchoredVwapSlice.map((p) => ({ time: p.time, value: p.value })));
        }

        // Pick at most 1 nearest Support below close and 1 nearest Resistance above close
        // with >= 2% clearance from current price so right-axis labels never collide.
        const allZones = technicals?.zones ?? [];
        const nearestSupport = allZones
          .filter((z) => z.kind === 'support' && (z.low + z.high) / 2 <= lastClose * 0.98)
          .toSorted((a, b) => (b.low + b.high) / 2 - (a.low + a.high) / 2)[0];
        const nearestResistance = allZones
          .filter((z) => z.kind === 'resistance' && (z.low + z.high) / 2 >= lastClose * 1.02)
          .toSorted((a, b) => (a.low + a.high) / 2 - (b.low + b.high) / 2)[0];

        for (const z of [nearestSupport, nearestResistance]) {
          if (!z) continue;
          const mid = Number(((z.low + z.high) / 2).toFixed(2));
          candleSeries.createPriceLine({
            price: mid,
            color:
              z.kind === 'support'
                ? isLightTheme
                  ? 'rgba(5, 150, 105, 0.55)'
                  : 'rgba(52, 211, 153, 0.55)'
                : isLightTheme
                  ? 'rgba(225, 29, 72, 0.55)'
                  : 'rgba(251, 113, 133, 0.55)',
            lineWidth: 1,
            lineStyle: LineStyle.Dashed,
            axisLabelVisible: true,
            title: z.kind === 'support' ? `HT (${z.touches})` : `KC (${z.touches})`,
          });
        }

        if (showBollinger && technicals && technicals.bollinger.length > 0) {
          const bbUpper = technicals.bollinger
            .filter((p) => p.time >= minTime && p.upper !== null)
            .map((p) => ({ time: p.time, value: Number(p.upper!.toFixed(2)) }));
          const bbLower = technicals.bollinger
            .filter((p) => p.time >= minTime && p.lower !== null)
            .map((p) => ({ time: p.time, value: Number(p.lower!.toFixed(2)) }));
          if (bbUpper.length >= 2) {
            const uLine = chart.addSeries(LineSeries, {
              color: bbColor,
              lineWidth: 1,
              lineStyle: LineStyle.Dotted,
              priceLineVisible: false,
              lastValueVisible: false,
            });
            uLine.setData(bbUpper);
          }
          if (bbLower.length >= 2) {
            const lLine = chart.addSeries(LineSeries, {
              color: bbColor,
              lineWidth: 1,
              lineStyle: LineStyle.Dotted,
              priceLineVisible: false,
              lastValueVisible: false,
            });
            lLine.setData(bbLower);
          }
        }

        const ma50Slice = ma50Full.filter((p) => p.time >= minTime);
        if (ma50Slice.length >= 2) {
          const ma50Line = chart.addSeries(LineSeries, {
            color: ma50Color,
            lineWidth: 2,
            priceLineVisible: false,
            lastValueVisible: false,
          });
          ma50Line.setData(ma50Slice);
        }

        const ma200Slice = ma200Full.filter((p) => p.time >= minTime);
        if (ma200Slice.length >= 2) {
          const ma200Line = chart.addSeries(LineSeries, {
            color: ma200Color,
            lineWidth: 2,
            priceLineVisible: false,
            lastValueVisible: false,
          });
          ma200Line.setData(ma200Slice);
        }

        const hasVolume = visibleBars.some((b) => (b.volume ?? 0) > 0);
        if (hasVolume) {
          const volSeries = chart.addSeries(HistogramSeries, {
            priceFormat: { type: 'volume' },
            priceScaleId: 'vol',
            lastValueVisible: false,
            priceLineVisible: false,
          });
          chart.priceScale('vol').applyOptions({
            scaleMargins: { top: 0.8, bottom: 0 },
          });
          volSeries.setData(
            visibleBars.map((b) => ({
              time: b.time,
              value: b.volume ?? 0,
              color:
                b.close >= b.open
                  ? isLightTheme
                    ? 'rgba(5, 150, 105, 0.22)'
                    : 'rgba(52, 211, 153, 0.28)'
                  : isLightTheme
                    ? 'rgba(225, 29, 72, 0.22)'
                    : 'rgba(251, 113, 133, 0.28)',
            })),
          );
        }
      } else if (viewMode === 'macd' && technicals) {
        const macdSlice = technicals.macd.filter(
          (m) => m.time >= minTime && m.macd !== null && m.signal !== null && m.histogram !== null,
        );
        const histSeries = chart.addSeries(HistogramSeries, {
          lastValueVisible: false,
          priceLineVisible: false,
        });
        histSeries.setData(
          macdSlice.map((m) => ({
            time: m.time,
            value: Number(m.histogram!.toFixed(3)),
            color:
              m.histogram! >= 0
                ? isLightTheme
                  ? 'rgba(5, 150, 105, 0.5)'
                  : 'rgba(52, 211, 153, 0.55)'
                : isLightTheme
                  ? 'rgba(225, 29, 72, 0.5)'
                  : 'rgba(251, 113, 133, 0.55)',
          })),
        );
        const macdLine = chart.addSeries(LineSeries, {
          color: ma50Color,
          lineWidth: 2,
          priceLineVisible: false,
        });
        macdLine.setData(macdSlice.map((m) => ({ time: m.time, value: Number(m.macd!.toFixed(3)) })));
        const sigLine = chart.addSeries(LineSeries, {
          color: ma200Color,
          lineWidth: 2,
          priceLineVisible: false,
        });
        sigLine.setData(macdSlice.map((m) => ({ time: m.time, value: Number(m.signal!.toFixed(3)) })));
      } else if (riskMetrics) {
        const ddSlice = riskMetrics.drawdownCurve.filter((d) => d.time >= minTime);
        const ddArea = chart.addSeries(AreaSeries, {
          lineColor: downCandle,
          topColor: 'rgba(244, 63, 94, 0.06)',
          bottomColor: isLightTheme ? 'rgba(225, 29, 72, 0.24)' : 'rgba(244, 63, 94, 0.38)',
          lineWidth: 2,
        });
        ddArea.setData(
          ddSlice.map((d) => ({
            time: d.time,
            value: d.drawdownPct,
          })),
        );
      }

      chart.timeScale().fitContent();

      if (typeof ResizeObserver !== 'undefined') {
        ro = new ResizeObserver(() => {
          if (chart && el.clientWidth > 0) {
            chart.applyOptions({ width: el.clientWidth });
          }
        });
        ro.observe(el);
      }
    } catch {
      // Safe fallback in headless jsdom environments without HTMLCanvasElement 2D context
    }

    return () => {
      ro?.disconnect();
      try {
        markersPlugin?.setMarkers([]);
        markersPlugin?.detach?.();
      } catch {
        // Ignore marker plugin cleanup errors
      }
      try {
        chart?.remove();
      } catch {
        // Ignore cleanup errors
      }
    };
  }, [
    activeSeries,
    visibleBars,
    chartEvents,
    ma50Full,
    ma200Full,
    viewMode,
    showBollinger,
    showVolumeProfile,
    showAnchoredVwap,
    volumeProfile,
    anchoredVwapSlice,
    technicals,
    riskMetrics,
    isLightTheme,
  ]);

  if (!activeSeries || visibleBars.length < 2) return null;

  const firstBar = visibleBars[0];
  const lastBar = visibleBars[visibleBars.length - 1];
  const periodChangePct =
    firstBar.close > 0 ? ((lastBar.close - firstBar.close) / firstBar.close) * 100 : 0;
  const fund = activeSeries.fundamentals;
  const supportZone = technicals?.zones.find((z) => z.kind === 'support');
  const resistanceZone = technicals?.zones.find((z) => z.kind === 'resistance');

  return (
    <section className="rounded-lg border border-slate-800 bg-[#0a1220] p-3">
      {/* Row 1: Title + Timeframe Segmented Control */}
      <div className="flex items-center justify-between gap-2">
        <div className="flex min-w-0 items-center gap-1.5 font-mono text-xs font-semibold text-slate-200">
          {viewMode === 'drawdown' ? (
            <TrendDown size={14} className="shrink-0 text-rose-400" weight="bold" />
          ) : (
            <ChartLineUp size={14} className="shrink-0 text-cyan-400" weight="bold" />
          )}
          <span className="panel-title truncate leading-6">Đồ thị tương tác · Kỹ thuật</span>
        </div>

        <div className="flex shrink-0 items-center gap-0.5 rounded-md border border-slate-800 bg-slate-900/75 p-0.5 font-mono text-xs">
          {(['3M', '6M', '1Y'] as const).map((tf) => (
            <button
              key={tf}
              type="button"
              aria-pressed={timeframe === tf}
              onClick={() => setTimeframe(tf)}
              className={`min-h-7 min-w-7 rounded px-2 py-0.5 transition sm:min-h-6 sm:min-w-6 sm:px-1.5 ${
                timeframe === tf
                  ? 'bg-cyan-500/20 font-bold text-cyan-200'
                  : 'text-slate-400 hover:text-slate-200'
              }`}
            >
              {tf === '3M' ? '3T' : tf === '6M' ? '6T' : '1N'}
            </button>
          ))}
        </div>
      </div>

      {/* Row 2: Benchmark Asset Strip (wraps cleanly on mobile so SOX Semi & BTC are never clipped) */}
      <div className="mt-2 flex flex-wrap items-center gap-1 pb-0.5">
        {chartSeries.slice(0, 6).map((s) => {
          const active = s.symbol === activeSeries.symbol;
          return (
            <button
              key={s.symbol}
              type="button"
              onClick={() => {
                stockAbortRef.current?.abort();
                setTickerLoading(false);
                setSelectedSymbol(s.symbol);
              }}
              className={`min-h-7 shrink-0 whitespace-nowrap rounded-md border px-2 py-0.5 font-mono text-xs font-semibold transition sm:min-h-6 ${
                active
                  ? 'border-cyan-500/55 bg-cyan-500/15 text-cyan-200'
                  : 'border-slate-800 bg-slate-900/70 text-slate-400 hover:border-slate-700 hover:text-slate-200'
              }`}
            >
              {s.symbol}
            </button>
          );
        })}
      </div>

      {/* Row 3: Custom VN Stock Lookup + Watchlist Strip */}
      <div className="mt-2 rounded-md border border-slate-800 bg-slate-900/70 p-1.5">
        <div className="flex flex-wrap items-center justify-between gap-1.5">
          <form
            onSubmit={(e) => {
              e.preventDefault();
              void loadCustomStock(tickerInput);
            }}
            className="flex items-center gap-1"
          >
            <input
              id="vn-stock-ticker-input"
              name="vnStockTicker"
              type="text"
              value={tickerInput}
              onChange={(e) => setTickerInput(e.target.value.toUpperCase())}
              placeholder="Mã CK/PS (FPT, VN30F1M...)"
              maxLength={8}
              aria-label="Nhập mã cổ phiếu hoặc phái sinh Việt Nam để xem biểu đồ nến"
              className="min-h-8 w-[160px] rounded border border-slate-700/90 bg-[#0a1220] px-2 py-0.5 font-mono text-base text-slate-100 placeholder:text-slate-500 focus:border-cyan-400 focus:outline-none sm:min-h-6 sm:w-[148px] sm:text-xs"
            />
            <button
              type="submit"
              disabled={tickerLoading}
              className="inline-flex min-h-8 shrink-0 whitespace-nowrap items-center gap-1 rounded border border-cyan-500/45 bg-cyan-500/15 px-2 py-0.5 font-mono text-xs font-semibold text-cyan-200 transition hover:bg-cyan-500/25 disabled:opacity-60 sm:min-h-6"
            >
              {tickerLoading ? <ArrowsClockwise size={11} className="animate-spin" /> : <MagnifyingGlass size={11} />}
              <span>Tìm mã</span>
            </button>
            {isValidClientVnChartSymbol(activeSeries.symbol) && (
              <button
                type="button"
                onClick={() => toggleWatchlistSymbol(activeSeries.symbol)}
                title="Lưu/bỏ lưu mã này vào Watchlist cá nhân"
                className={`inline-flex min-h-8 items-center gap-1 rounded border px-1.5 py-0.5 font-mono text-xs transition sm:min-h-6 ${
                  watchlist.includes(activeSeries.symbol)
                    ? 'border-amber-400/55 bg-amber-500/15 text-amber-200'
                    : 'border-slate-700 bg-[#0a1220] text-slate-400 hover:text-amber-200'
                }`}
              >
                <Star size={11} weight={watchlist.includes(activeSeries.symbol) ? 'fill' : 'regular'} />
                <span>{watchlist.includes(activeSeries.symbol) ? 'Đã lưu' : 'Lưu'}</span>
              </button>
            )}
          </form>

          <div className="flex items-center gap-1 overflow-x-auto whitespace-nowrap [scrollbar-width:none] [&::-webkit-scrollbar]:hidden">
            {DERIVATIVE_QUICK_PICKS.filter((sym) => !watchlist.includes(sym)).map((sym) => {
              const active = activeSeries.symbol === sym;
              return (
                <button
                  key={sym}
                  type="button"
                  onClick={() => {
                    setTickerInput(sym);
                    void loadCustomStock(sym);
                  }}
                  className={`inline-flex min-h-7 shrink-0 items-center gap-1 rounded border px-1.5 py-0.5 font-mono text-xs font-semibold transition sm:min-h-6 ${
                    active
                      ? 'border-cyan-400/60 bg-cyan-500/20 text-cyan-200'
                      : 'border-slate-800 bg-[#0a1220] text-cyan-300/90 hover:border-cyan-400/45 hover:text-cyan-200'
                  }`}
                >
                  <span>{sym}</span>
                </button>
              );
            })}
            {watchlist.map((sym) => {
              const active = activeSeries.symbol === sym;
              return (
                <button
                  key={sym}
                  type="button"
                  onClick={() => {
                    setTickerInput(sym);
                    void loadCustomStock(sym);
                  }}
                  className={`inline-flex min-h-7 shrink-0 items-center gap-1 rounded border px-1.5 py-0.5 font-mono text-xs font-semibold transition sm:min-h-6 ${
                    active
                      ? 'border-amber-400/60 bg-amber-500/20 text-amber-200'
                      : 'border-slate-800 bg-[#0a1220] text-slate-300 hover:border-amber-400/45 hover:text-amber-200'
                  }`}
                >
                  <Star size={10} weight={active ? 'fill' : 'duotone'} className="text-amber-300" />
                  <span>{sym}</span>
                </button>
              );
            })}
          </div>
        </div>
        {tickerError && <p className="mt-1 font-mono text-xs text-rose-300">{tickerError}</p>}
      </div>

      {/* Row 4: Live Price + Chart View Mode Bar */}
      <div className="mt-2 flex flex-wrap items-center justify-between gap-2 rounded-md border border-slate-800 bg-slate-900/70 px-2.5 py-1.5 font-mono text-xs">
        <div className="flex flex-wrap items-center gap-1.5">
          <span className="font-bold text-slate-100 tabular-nums">
            {lastBar.close.toLocaleString('en-US')}
            {activeSeries.unit ? ` ${activeSeries.unit}` : ''}
          </span>
          <span className={`tabular-nums ${periodChangePct >= 0 ? 'font-semibold text-emerald-300' : 'font-semibold text-rose-300'}`}>
            {periodChangePct >= 0 ? '+' : ''}
            {periodChangePct.toFixed(2)}% ({timeframe === '3M' ? '3T' : timeframe === '6M' ? '6T' : '1N'})
          </span>
          {activeSeries.retained && <span className="text-amber-300">· lưu tạm</span>}
        </div>

        <div className="flex flex-wrap items-center gap-1 text-xs">
          <button
            type="button"
            aria-pressed={viewMode === 'price_ma'}
            onClick={() => setViewMode('price_ma')}
            className={`min-h-7 shrink-0 whitespace-nowrap rounded border px-1.5 py-0.5 transition sm:min-h-6 ${
              viewMode === 'price_ma'
                ? 'border-cyan-500/50 bg-cyan-500/15 font-semibold text-cyan-200'
                : 'border-slate-800 bg-[#0a1220] text-slate-400 hover:text-slate-200'
            }`}
          >
            Nến + MA
          </button>
          <button
            type="button"
            aria-pressed={viewMode === 'macd'}
            onClick={() => setViewMode('macd')}
            className={`min-h-7 shrink-0 whitespace-nowrap rounded border px-1.5 py-0.5 transition sm:min-h-6 ${
              viewMode === 'macd'
                ? 'border-cyan-500/50 bg-cyan-500/15 font-semibold text-cyan-200'
                : 'border-slate-800 bg-[#0a1220] text-slate-400 hover:text-slate-200'
            }`}
          >
            MACD
          </button>
          <button
            type="button"
            aria-pressed={viewMode === 'drawdown'}
            onClick={() => setViewMode('drawdown')}
            className={`min-h-7 shrink-0 whitespace-nowrap rounded border px-1.5 py-0.5 transition sm:min-h-6 ${
              viewMode === 'drawdown'
                ? 'border-cyan-500/50 bg-cyan-500/15 font-semibold text-cyan-200'
                : 'border-slate-800 bg-[#0a1220] text-slate-400 hover:text-slate-200'
            }`}
          >
            Drawdown %
          </button>
          {viewMode === 'price_ma' && (
            <>
              <button
                type="button"
                aria-pressed={showBollinger}
                onClick={() => setShowBollinger((v) => !v)}
                title="Bật/tắt dải Bollinger Bands (20, 2)"
                className={`min-h-7 min-w-8 shrink-0 whitespace-nowrap rounded border px-1.5 py-0.5 transition sm:min-h-6 sm:min-w-6 ${
                  showBollinger
                    ? 'border-cyan-500/50 bg-cyan-500/15 font-semibold text-cyan-200'
                    : 'border-slate-800 bg-[#0a1220] text-slate-400 hover:text-slate-200'
                }`}
              >
                BB
              </button>
              {volumeProfile && (
                <button
                  type="button"
                  aria-pressed={showVolumeProfile}
                  onClick={() => setShowVolumeProfile((v) => !v)}
                  title="Bật/tắt Volume Profile (VPVR) · Vùng tích lũy POC & Value Area 70%"
                  className={`min-h-7 shrink-0 whitespace-nowrap rounded border px-1.5 py-0.5 transition sm:min-h-6 ${
                    showVolumeProfile
                      ? 'border-amber-400/55 bg-amber-500/15 font-semibold text-amber-200'
                      : 'border-slate-800 bg-[#0a1220] text-slate-400 hover:text-slate-200'
                  }`}
                >
                  VPVR
                </button>
              )}
              {anchoredVwapSlice.length >= 2 && (
                <button
                  type="button"
                  aria-pressed={showAnchoredVwap}
                  onClick={() => setShowAnchoredVwap((v) => !v)}
                  title="Bật/tắt đường Anchored VWAP neo từ đáy nhịp"
                  className={`min-h-7 shrink-0 whitespace-nowrap rounded border px-1.5 py-0.5 transition sm:min-h-6 ${
                    showAnchoredVwap
                      ? 'border-fuchsia-400/55 bg-fuchsia-500/15 font-semibold text-fuchsia-200'
                      : 'border-slate-800 bg-[#0a1220] text-slate-400 hover:text-slate-200'
                  }`}
                >
                  VWAP
                </button>
              )}
            </>
          )}
        </div>
      </div>

      {/* Canvas Mount */}
      <div
        ref={chartContainerRef}
        className="mt-2 h-[228px] w-full overflow-hidden rounded-md border border-slate-800 bg-slate-900/50"
      />

      {/* Technical Indicators + Support/Resistance Strip */}
      <div className="mt-2 flex flex-wrap items-center justify-between gap-1.5 font-mono text-xs text-slate-400">
        <div className="flex flex-wrap items-center gap-1.5 tabular-nums">
          {rsi14 !== null && (
            <span
              className={`rounded border px-1.5 py-0.5 text-xs font-semibold ${
                rsi14 >= 70
                  ? 'border-amber-500/45 bg-amber-500/15 text-amber-200'
                  : rsi14 <= 30
                    ? 'border-emerald-500/45 bg-emerald-500/15 text-emerald-200'
                    : 'border-slate-800 bg-slate-900/75 text-slate-300'
              }`}
            >
              RSI(14) {rsi14}
              {rsi14 >= 70 ? ' · Quá mua' : rsi14 <= 30 ? ' · Quá bán' : ''}
            </span>
          )}
          {technicals && technicals.macdState !== 'neutral' && (
            <span
              className={`rounded border px-1.5 py-0.5 text-xs font-semibold ${
                technicals.macdState === 'bullish_cross' || technicals.macdState === 'positive'
                  ? 'border-emerald-500/40 bg-emerald-500/12 text-emerald-300'
                  : 'border-rose-500/40 bg-rose-500/12 text-rose-300'
              }`}
            >
              MACD:{' '}
              {technicals.macdState === 'bullish_cross'
                ? 'Cắt lên'
                : technicals.macdState === 'bearish_cross'
                  ? 'Cắt xuống'
                  : technicals.macdState === 'positive'
                    ? 'Dương'
                    : 'Âm'}
            </span>
          )}
          {technicals?.latestVolumeZ !== null && technicals?.latestVolumeZ !== undefined && Math.abs(technicals.latestVolumeZ) >= 1.5 && (
            <span className="rounded border border-cyan-500/40 bg-cyan-500/12 px-1.5 py-0.5 text-xs font-semibold text-cyan-200">
              KL {technicals.latestVolumeZ > 0 ? '+' : ''}
              {technicals.latestVolumeZ}σ
            </span>
          )}
          {technicals?.latestCandlePattern && (
            <span
              className={`rounded border px-1.5 py-0.5 text-xs font-semibold ${
                technicals.latestCandlePattern.bias === 'bullish'
                  ? 'border-emerald-500/40 bg-emerald-500/15 text-emerald-300'
                  : technicals.latestCandlePattern.bias === 'bearish'
                    ? 'border-rose-500/40 bg-rose-500/15 text-rose-300'
                    : 'border-slate-800 bg-slate-900/75 text-slate-300'
              }`}
            >
              Mẫu nến: {CANDLE_PATTERN_VI[technicals.latestCandlePattern.pattern] ?? technicals.latestCandlePattern.pattern}
            </span>
          )}
          {viewMode === 'price_ma' && showVolumeProfile && volumeProfile && (
            <span
              title={`Vùng giá trị 70% khối lượng (VAL - VAH): ${volumeProfile.valPrice} - ${volumeProfile.vahPrice}`}
              className="rounded border border-amber-500/45 bg-amber-500/12 px-1.5 py-0.5 text-xs font-semibold text-amber-200"
            >
              POC {volumeProfile.pocPrice} · VA {volumeProfile.valPrice}-{volumeProfile.vahPrice}
            </span>
          )}
          {viewMode === 'price_ma' && showAnchoredVwap && anchoredVwapSlice.length >= 2 && (
            <span
              title={`Anchored VWAP neo từ đáy phiên ${anchoredVwapSlice[0].anchorTime}`}
              className="rounded border border-fuchsia-500/40 bg-fuchsia-500/12 px-1.5 py-0.5 text-xs font-semibold text-fuchsia-200"
            >
              AVWAP {anchoredVwapSlice[anchoredVwapSlice.length - 1].value}
            </span>
          )}
        </div>

        {(supportZone || resistanceZone) && (
          <div className="flex flex-wrap items-center gap-2 tabular-nums">
            {supportZone && (
              <span>
                Hỗ trợ:{' '}
                <strong className="text-emerald-300">
                  {supportZone.low.toFixed(1)} - {supportZone.high.toFixed(1)}
                </strong>
              </span>
            )}
            {resistanceZone && (
              <span>
                Kháng cự:{' '}
                <strong className="text-rose-300">
                  {resistanceZone.low.toFixed(1)} - {resistanceZone.high.toFixed(1)}
                </strong>
              </span>
            )}
          </div>
        )}
      </div>

      {/* Candlestick News & Corporate Filing Event Pins Timeline */}
      {chartEvents.length > 0 && (
        <div
          data-testid="chart-event-pins-bar"
          className="mt-2 rounded-md border border-slate-800 bg-slate-900/65 p-2 font-mono text-xs"
        >
          <div className="flex flex-wrap items-center justify-between gap-1.5">
            <span className="inline-flex items-center gap-1.5 text-xs font-semibold text-cyan-200">
              <Newspaper size={13} weight="duotone" aria-hidden="true" className="shrink-0 text-cyan-400" />
              <span>Ghim Sự kiện &amp; Báo chí trên Nến ({activeSeries.symbol})</span>
            </span>
            <span className="text-[11px] text-slate-400 tabular-nums">{chartEvents.length} phiên có sự kiện</span>
          </div>
          <ul className="mt-1.5 space-y-1">
            {[...chartEvents].reverse().map((pin) => {
              const href = safeHref(pin.leadUrl);
              return (
                <li
                  key={`${pin.barDate}-${pin.leadUrl}`}
                  data-bar-date={pin.barDate}
                  className="flex flex-wrap items-center gap-1.5 rounded border border-slate-800/90 bg-[#0a1220] px-2 py-1 text-[11px] leading-snug"
                >
                  <span className="font-bold text-slate-200 tabular-nums">{pin.barDate}</span>
                  <span
                    className={`inline-flex items-center gap-1 rounded border px-1.5 py-0.5 text-[10px] font-semibold ${eventPinBadgeTone(
                      pin.kind,
                    )}`}
                  >
                    {pin.kind === 'filing' || pin.kind === 'tender' ? (
                      <Buildings size={10} weight="duotone" aria-hidden="true" />
                    ) : pin.kind === 'positive_news' ? (
                      <TrendUp size={10} weight="bold" aria-hidden="true" />
                    ) : pin.kind === 'negative_news' ? (
                      <TrendDown size={10} weight="bold" aria-hidden="true" />
                    ) : (
                      <Newspaper size={10} weight="duotone" aria-hidden="true" />
                    )}
                    <span>{pin.badgeLabel}</span>
                  </span>
                  <span className="rounded border border-slate-700/80 bg-slate-900 px-1 py-0.5 text-[10px] text-slate-300 tabular-nums">
                    {pin.corroborationCount} nguồn
                    {pin.eventCount > 1 ? ` · +${pin.eventCount - 1} tin` : ''}
                  </span>
                  {href ? (
                    <a
                      href={href}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="min-w-0 flex-1 truncate font-sans text-xs text-slate-100 underline decoration-slate-600 underline-offset-2 transition hover:text-cyan-200 hover:decoration-cyan-400"
                    >
                      {pin.leadTitle}
                    </a>
                  ) : (
                    <span className="min-w-0 flex-1 truncate font-sans text-xs text-slate-100">
                      {pin.leadTitle}
                    </span>
                  )}
                  <span className="text-[10px] text-slate-400">({pin.leadSource})</span>
                </li>
              );
            })}
          </ul>
        </div>
      )}

      {/* Fundamental Valuation Tear-Sheet (Simplize HOSE/HNX/UPCoM) */}
      {fund && (
        <div className="mt-2.5 rounded-md border border-slate-800 bg-slate-900/65 p-2.5">
          <div className="flex flex-wrap items-center justify-between gap-1.5">
            <div className="flex min-w-0 items-center gap-1.5">
              <Buildings size={13} weight="duotone" className="shrink-0 text-cyan-300" />
              <span className="truncate text-xs font-semibold text-slate-100">{fund.companyName}</span>
              {fund.exchange && (
                <span className="shrink-0 rounded border border-cyan-400/40 bg-cyan-500/15 px-1.5 py-0.5 font-mono text-xs font-bold text-cyan-200">
                  {fund.exchange}
                </span>
              )}
            </div>
            {fund.industry && <span className="truncate text-xs text-slate-400">{fund.industry}</span>}
          </div>

          <div className="mt-2 grid grid-cols-3 gap-1.5 font-mono text-xs">
            {fund.peRatio !== undefined && (
              <div className="rounded border border-slate-800 bg-[#0a1220] px-2 py-1.5">
                <div className="text-xs text-slate-400">P/E</div>
                <div className="mt-0.5 font-bold text-slate-100 tabular-nums">{fund.peRatio.toFixed(2)}</div>
              </div>
            )}
            {fund.pbRatio !== undefined && (
              <div className="rounded border border-slate-800 bg-[#0a1220] px-2 py-1.5">
                <div className="text-xs text-slate-400">P/B</div>
                <div className="mt-0.5 font-bold text-slate-100 tabular-nums">{fund.pbRatio.toFixed(2)}</div>
              </div>
            )}
            {fund.roePct !== undefined && (
              <div className="rounded border border-slate-800 bg-[#0a1220] px-2 py-1.5">
                <div className="text-xs text-slate-400">ROE</div>
                <div className="mt-0.5 font-bold text-emerald-300 tabular-nums">{fund.roePct.toFixed(1)}%</div>
              </div>
            )}
            {fund.roaPct !== undefined && (
              <div className="rounded border border-slate-800 bg-[#0a1220] px-2 py-1.5">
                <div className="text-xs text-slate-400">ROA</div>
                <div className="mt-0.5 font-bold text-slate-100 tabular-nums">{fund.roaPct.toFixed(1)}%</div>
              </div>
            )}
            {fund.marketCapBillionVnd !== undefined && (
              <div className="rounded border border-slate-800 bg-[#0a1220] px-2 py-1.5">
                <div className="text-xs text-slate-400">Vốn hóa</div>
                <div className="mt-0.5 font-bold text-cyan-200 tabular-nums">
                  {fund.marketCapBillionVnd >= 1000
                    ? `${(fund.marketCapBillionVnd / 1000).toFixed(1)}k tỷ`
                    : `${fund.marketCapBillionVnd.toFixed(0)} tỷ`}
                </div>
              </div>
            )}
            {fund.dividendYieldPct !== undefined && (
              <div className="rounded border border-slate-800 bg-[#0a1220] px-2 py-1.5">
                <div className="text-xs text-slate-400">Cổ tức</div>
                <div className="mt-0.5 font-bold text-amber-300 tabular-nums">{fund.dividendYieldPct.toFixed(2)}%</div>
              </div>
            )}
          </div>
        </div>
      )}

      {/* 4-8Q Revenue/NPAT Growth, Ex-Dividend Calendar (GDKHQ) & Insider Deals */}
      {activeSeries?.symbol && <VnSymbolEarningsAndEventsPanel symbol={activeSeries.symbol} />}

      {/* Authentic Vietnam T+2.5 + 0.35% Fee Event-Study Backtest */}
      {backtestSummary && (
        <div className="mt-2 rounded-md border border-slate-800 bg-slate-900/65 p-2.5 font-mono text-xs">
          <div className="flex flex-wrap items-center justify-between gap-1.5">
            <span className="inline-flex items-center gap-1 text-xs font-semibold text-slate-200">
              <Flask size={12} weight="duotone" className="text-cyan-400" />
              <span>Backtest tín hiệu T+2.5 (TP +8% · SL -5% · PHÍ 0.35%)</span>
            </span>
            <div className="flex flex-wrap gap-1 text-xs">
              {(
                [
                  { id: 'breakout_20d', label: 'Vượt đỉnh 20P' },
                  { id: 'rsi_oversold', label: 'Bắt đáy RSI' },
                  { id: 'ema20_50_cross', label: 'EMA 20/50' },
                  { id: 'volume_catalyst_surge', label: 'Khối lượng + giá tăng mạnh' },
                ] as const
              ).map((p) => (
                <button
                  key={p.id}
                  type="button"
                  aria-pressed={backtestPreset === p.id}
                  onClick={() => setBacktestPreset(p.id)}
                  className={`rounded border px-1.5 py-0.5 font-semibold transition ${
                    backtestPreset === p.id
                      ? 'border-cyan-500/50 bg-cyan-500/15 text-cyan-200'
                      : 'border-slate-800 bg-[#0a1220] text-slate-400 hover:text-slate-200'
                  }`}
                >
                  {p.label}
                </button>
              ))}
            </div>
          </div>

          {backtestSummary.tradesCount > 0 ? (
            <div className="mt-2 grid grid-cols-2 gap-x-3 gap-y-1 text-xs tabular-nums">
              <span className="text-slate-400">
                Số lệnh 1N: <strong className="text-slate-100">{backtestSummary.tradesCount}</strong>
              </span>
              <span className="text-slate-400">
                Tỷ lệ thắng:{' '}
                <strong
                  className={
                    (backtestSummary.winRatePct ?? 0) >= 50 ? 'text-emerald-300' : 'text-amber-300'
                  }
                >
                  {backtestSummary.winRatePct}%
                </strong>
              </span>
              <span className="text-slate-400">
                Lãi ròng TB:{' '}
                <strong
                  className={
                    (backtestSummary.avgNetReturnPct ?? 0) >= 0 ? 'text-emerald-300' : 'text-rose-300'
                  }
                >
                  {(backtestSummary.avgNetReturnPct ?? 0) >= 0 ? '+' : ''}
                  {backtestSummary.avgNetReturnPct}%
                </strong>
              </span>
              <span className="text-slate-400">
                Biên: {formatSignedPct(backtestSummary.worstNetPct)} →{' '}
                {formatSignedPct(backtestSummary.bestNetPct)}
              </span>
            </div>
          ) : (
            <p className="mt-1.5 text-xs text-slate-500">
              Chưa xuất hiện điểm kích hoạt chiến lược này trên dữ liệu hiện có.
            </p>
          )}
        </div>
      )}
    </section>
  );
}
