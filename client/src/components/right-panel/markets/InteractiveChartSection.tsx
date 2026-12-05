import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  AreaSeries,
  CandlestickSeries,
  ColorType,
  CrosshairMode,
  HistogramSeries,
  LineSeries,
  createChart,
} from 'lightweight-charts';
import { ArrowsClockwise, ChartLineUp, MagnifyingGlass, Star, TrendDown } from '@phosphor-icons/react';
import { computeAssetQuantRisk } from '@shared/macro-health';
import type { MarketChartSeries, MarketOhlcBar } from '@shared/types';

type TimeframeKey = '3M' | '6M' | '1Y';
type ChartViewMode = 'price_ma' | 'drawdown';

const WATCHLIST_STORAGE_KEY = 'wm_vn_stock_watchlist_v1';
const DEFAULT_STOCK_WATCHLIST = ['FPT', 'VCB', 'HPG', 'HPT'];

function readStockWatchlist(): string[] {
  if (typeof window === 'undefined') return DEFAULT_STOCK_WATCHLIST;
  try {
    const raw = window.localStorage?.getItem(WATCHLIST_STORAGE_KEY);
    if (!raw) return DEFAULT_STOCK_WATCHLIST;
    const parsed = JSON.parse(raw);
    if (Array.isArray(parsed)) {
      const cleaned = parsed
        .map((x) => String(x).trim().toUpperCase())
        .filter((s) => /^[A-Z0-9]{3,5}$/.test(s));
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

function computeRollingSma(bars: readonly MarketOhlcBar[], period: number): Array<{ time: string; value: number }> {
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

export function InteractiveChartSection({
  chartSeries,
  requestedTicker,
}: {
  chartSeries: readonly MarketChartSeries[];
  requestedTicker?: { symbol: string; seq: number } | null;
}) {
  const availableSymbols = useMemo(() => chartSeries.map((s) => s.symbol), [chartSeries]);
  const [selectedSymbol, setSelectedSymbol] = useState<string>(() => availableSymbols[0] ?? 'VN-Index');
  const [timeframe, setTimeframe] = useState<TimeframeKey>('6M');
  const [viewMode, setViewMode] = useState<ChartViewMode>('price_ma');
  const [watchlist, setWatchlist] = useState<string[]>(() => readStockWatchlist());
  const [customSeriesMap, setCustomSeriesMap] = useState<Record<string, MarketChartSeries>>({});
  const [tickerInput, setTickerInput] = useState('');
  const [tickerLoading, setTickerLoading] = useState(false);
  const [tickerError, setTickerError] = useState<string | null>(null);
  const chartContainerRef = useRef<HTMLDivElement | null>(null);
  const stockAbortRef = useRef<AbortController | null>(null);

  useEffect(() => {
    return () => {
      stockAbortRef.current?.abort();
    };
  }, []);

  const loadCustomStock = useCallback(
    async (rawSym: string) => {
      const sym = rawSym.trim().toUpperCase();
      if (!/^[A-Z0-9]{3,5}$/.test(sym)) {
        setTickerError('Nhập mã 3–5 ký tự (ví dụ: FPT, VCB, HPG, HPT)');
        return;
      }
      stockAbortRef.current?.abort();
      setTickerError(null);
      if (chartSeries.some((s) => s.symbol.toUpperCase() === sym) || customSeriesMap[sym]) {
        setTickerLoading(false);
        setSelectedSymbol(sym);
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
        if (!resp.ok || !Array.isArray(body?.bars)) {
          throw new Error(body?.error || `Không tải được mã ${sym}`);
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
    },
    [chartSeries, customSeriesMap],
  );

  useEffect(() => {
    if (!requestedTicker?.symbol) return;
    void loadCustomStock(requestedTicker.symbol);
  }, [requestedTicker?.seq, requestedTicker?.symbol, loadCustomStock]);

  const toggleWatchlistSymbol = (sym: string) => {
    const upper = sym.trim().toUpperCase();
    if (!/^[A-Z0-9]{3,5}$/.test(upper)) return;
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

  const activeSeries = useMemo(
    () => allAvailableSeries.find((s) => s.symbol === selectedSymbol) ?? allAvailableSeries[0],
    [allAvailableSeries, selectedSymbol],
  );

  const rsi14 = useMemo(
    () => (activeSeries ? computeRsi14(activeSeries.bars) : null),
    [activeSeries],
  );

  const riskMetrics = useMemo(
    () => (activeSeries ? computeAssetQuantRisk(activeSeries) : null),
    [activeSeries],
  );

  const visibleBars = useMemo(() => {
    if (!activeSeries) return [];
    return activeSeries.bars.slice(-TIMEFRAME_BARS[timeframe]);
  }, [activeSeries, timeframe]);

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
    let chart: ReturnType<typeof createChart> | null = null;
    let ro: ResizeObserver | null = null;

    try {
      chart = createChart(el, {
        width: Math.max(260, el.clientWidth || 360),
        height: 224,
        layout: {
          background: { type: ColorType.Solid, color: '#070d18' },
          textColor: '#94a3b8',
          fontSize: 11,
          attributionLogo: false,
        },
        grid: {
          vertLines: { color: 'rgba(30, 41, 59, 0.55)' },
          horzLines: { color: 'rgba(30, 41, 59, 0.55)' },
        },
        crosshair: {
          mode: CrosshairMode.Normal,
        },
        rightPriceScale: {
          borderColor: '#1e293b',
          scaleMargins: viewMode === 'price_ma' ? { top: 0.08, bottom: 0.24 } : { top: 0.1, bottom: 0.08 },
        },
        timeScale: {
          borderColor: '#1e293b',
          timeVisible: false,
        },
      });

      if (viewMode === 'price_ma') {
        const candleSeries = chart.addSeries(CandlestickSeries, {
          upColor: '#34d399',
          downColor: '#fb7185',
          borderUpColor: '#34d399',
          borderDownColor: '#fb7185',
          wickUpColor: '#34d399',
          wickDownColor: '#fb7185',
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

        const ma50Slice = ma50Full.filter((p) => p.time >= minTime);
        if (ma50Slice.length >= 2) {
          const ma50Line = chart.addSeries(LineSeries, {
            color: '#38bdf8',
            lineWidth: 2,
            priceLineVisible: false,
            lastValueVisible: false,
          });
          ma50Line.setData(ma50Slice);
        }

        const ma200Slice = ma200Full.filter((p) => p.time >= minTime);
        if (ma200Slice.length >= 2) {
          const ma200Line = chart.addSeries(LineSeries, {
            color: '#f59e0b',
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
              color: b.close >= b.open ? 'rgba(52, 211, 153, 0.28)' : 'rgba(251, 113, 133, 0.28)',
            })),
          );
        }
      } else if (riskMetrics) {
        const ddSlice = riskMetrics.drawdownCurve.filter((d) => d.time >= minTime);
        const ddArea = chart.addSeries(AreaSeries, {
          lineColor: '#f43f5e',
          topColor: 'rgba(244, 63, 94, 0.06)',
          bottomColor: 'rgba(244, 63, 94, 0.38)',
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
        chart?.remove();
      } catch {
        // Ignore cleanup errors
      }
    };
  }, [activeSeries, visibleBars, ma50Full, ma200Full, viewMode, riskMetrics]);

  if (!activeSeries || visibleBars.length < 2) return null;

  const firstBar = visibleBars[0];
  const lastBar = visibleBars[visibleBars.length - 1];
  const periodChangePct =
    firstBar.close > 0 ? ((lastBar.close - firstBar.close) / firstBar.close) * 100 : 0;

  return (
    <section className="rounded-md border border-slate-800 bg-[#0a1220] p-2.5">
      <div className="flex flex-wrap items-center justify-between gap-1.5">
        <div className="flex items-center gap-1.5 font-mono text-xs font-semibold text-slate-200">
          {viewMode === 'price_ma' ? (
            <ChartLineUp size={14} className="text-cyan-400" weight="bold" />
          ) : (
            <TrendDown size={14} className="text-rose-400" weight="bold" />
          )}
          <span>ĐỒ THỊ TƯƠNG TÁC · CẤU TRÚC XU HƯỚNG &amp; DRAWDOWN</span>
        </div>

        <div className="flex items-center gap-1 font-mono text-[11px]">
          {(['3M', '6M', '1Y'] as const).map((tf) => (
            <button
              key={tf}
              type="button"
              onClick={() => setTimeframe(tf)}
              className={`min-h-9 min-w-9 rounded border px-2 py-0.5 transition sm:min-h-0 sm:min-w-0 sm:px-1.5 ${
                timeframe === tf
                  ? 'border-cyan-400/60 bg-cyan-500/18 font-bold text-cyan-200'
                  : 'border-slate-800 bg-slate-900/80 text-slate-400 hover:text-slate-200'
              }`}
            >
              {tf === '3M' ? '3T' : tf === '6M' ? '6T' : '1N'}
            </button>
          ))}
        </div>
      </div>

      {/* Symbol Selector Pills */}
      <div className="mt-2 flex flex-wrap items-center justify-between gap-1.5">
        <div className="flex flex-wrap gap-1">
          {chartSeries.map((s) => {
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
                className={`min-h-9 rounded border px-2.5 py-1 font-mono text-[11px] font-semibold transition sm:min-h-0 sm:px-2 sm:py-0.5 ${
                  active
                    ? 'border-cyan-400/65 bg-cyan-500/18 text-cyan-100'
                    : 'border-slate-800 bg-[#070d18] text-slate-400 hover:border-slate-700 hover:text-slate-200'
                }`}
              >
                {s.symbol}
              </button>
            );
          })}
        </div>

        <div className="flex gap-1 font-mono text-[11px]">
          <button
            type="button"
            onClick={() => setViewMode('price_ma')}
            className={`min-h-9 rounded border px-2 py-0.5 transition sm:min-h-0 sm:px-1.5 ${
              viewMode === 'price_ma'
                ? 'border-emerald-400/50 bg-emerald-500/15 font-semibold text-emerald-200'
                : 'border-slate-800 bg-[#070d18] text-slate-400 hover:text-slate-200'
            }`}
          >
            Nến + MA
          </button>
          <button
            type="button"
            onClick={() => setViewMode('drawdown')}
            className={`min-h-9 rounded border px-2 py-0.5 transition sm:min-h-0 sm:px-1.5 ${
              viewMode === 'drawdown'
                ? 'border-rose-400/50 bg-rose-500/15 font-semibold text-rose-200'
                : 'border-slate-800 bg-[#070d18] text-slate-400 hover:text-slate-200'
            }`}
          >
            Drawdown %
          </button>
        </div>
      </div>

      {/* Custom VN Stock Lookup (HOSE/HNX/UPCoM) & Saved Watchlist Pills */}
      <div className="mt-2 rounded border border-slate-800/85 bg-[#070d18] p-1.5">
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
              placeholder="Mã CK VN (FPT, HPT...)"
              maxLength={5}
              aria-label="Nhập mã cổ phiếu Việt Nam để xem biểu đồ nến"
              className="min-h-9 w-[148px] rounded border border-slate-700/90 bg-slate-900 px-2 py-0.5 font-mono text-base text-slate-100 placeholder:text-slate-500 focus:border-cyan-400 focus:outline-none sm:min-h-0 sm:w-[145px] sm:text-[11px]"
            />
            <button
              type="submit"
              disabled={tickerLoading}
              className="inline-flex min-h-9 items-center gap-1 rounded border border-cyan-500/45 bg-cyan-500/15 px-2.5 py-0.5 font-mono text-[11px] font-semibold text-cyan-200 transition hover:bg-cyan-500/25 disabled:opacity-60 sm:min-h-0 sm:px-2"
            >
              {tickerLoading ? <ArrowsClockwise size={11} className="animate-spin" /> : <MagnifyingGlass size={11} />}
              <span>Soi mã</span>
            </button>
            {/^[A-Z0-9]{3,5}$/.test(activeSeries.symbol) && (
              <button
                type="button"
                onClick={() => toggleWatchlistSymbol(activeSeries.symbol)}
                title="Lưu/bỏ lưu mã này vào Watchlist cá nhân"
                className={`inline-flex min-h-9 items-center gap-0.5 rounded border px-2 py-0.5 font-mono text-[11px] transition sm:min-h-0 sm:px-1.5 ${
                  watchlist.includes(activeSeries.symbol)
                    ? 'border-amber-400/55 bg-amber-500/18 text-amber-200'
                    : 'border-slate-700 bg-slate-900 text-slate-400 hover:text-amber-200'
                }`}
              >
                <Star size={11} weight={watchlist.includes(activeSeries.symbol) ? 'fill' : 'regular'} />
                <span>{watchlist.includes(activeSeries.symbol) ? 'Đã lưu' : 'Lưu'}</span>
              </button>
            )}
          </form>

          <div className="flex flex-wrap items-center gap-1">
            <span className="font-mono text-[10px] text-slate-500">Watchlist:</span>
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
                  className={`min-h-8 rounded border px-2 py-0.5 font-mono text-[10px] font-semibold transition sm:min-h-0 sm:px-1.5 ${
                    active
                      ? 'border-amber-400/65 bg-amber-500/20 text-amber-100'
                      : 'border-slate-800 bg-slate-900/90 text-slate-300 hover:border-amber-400/45 hover:text-amber-200'
                  }`}
                >
                  ★ {sym}
                </button>
              );
            })}
          </div>
        </div>
        {tickerError && <p className="mt-1 font-mono text-[11px] text-rose-300">{tickerError}</p>}
      </div>

      {/* Live Metrics Strip */}
      <div className="mt-2 flex flex-wrap items-center justify-between gap-x-3 gap-y-1 rounded border border-slate-800/80 bg-[#070d18] px-2 py-1 font-mono text-[11px]">
        <div className="flex items-center gap-2">
          <span className="font-bold text-slate-100">
            {lastBar.close.toLocaleString('en-US')}
            {activeSeries.unit ? ` ${activeSeries.unit}` : ''}
          </span>
          <span className={periodChangePct >= 0 ? 'font-semibold text-emerald-300' : 'font-semibold text-rose-300'}>
            {periodChangePct >= 0 ? '+' : ''}
            {periodChangePct.toFixed(2)}% ({timeframe === '3M' ? '3T' : timeframe === '6M' ? '6T' : '1N'})
          </span>
          {activeSeries.retained && <span className="text-amber-300">· lưu tạm</span>}
        </div>

        <div className="flex items-center gap-2.5 text-slate-400">
          {rsi14 !== null && (
            <span
              className={`rounded border px-1.5 py-0.5 text-[10px] font-semibold tabular-nums ${
                rsi14 >= 70
                  ? 'border-amber-500/45 bg-amber-500/15 text-amber-200'
                  : rsi14 <= 30
                    ? 'border-emerald-500/45 bg-emerald-500/15 text-emerald-200'
                    : 'border-slate-700 bg-slate-900 text-slate-300'
              }`}
            >
              RSI(14) {rsi14}
              {rsi14 >= 70 ? ' · Quá mua' : rsi14 <= 30 ? ' · Quá bán' : ''}
            </span>
          )}
          {viewMode === 'price_ma' ? (
            <>
              <span className="inline-flex items-center gap-1">
                <span className="inline-block h-1.5 w-3 rounded bg-sky-400" /> MA50
              </span>
              <span className="inline-flex items-center gap-1">
                <span className="inline-block h-1.5 w-3 rounded bg-amber-400" /> MA200
              </span>
            </>
          ) : (
            riskMetrics && (
              <span>
                Từ đỉnh:{' '}
                <strong className="text-rose-300">{riskMetrics.currentDrawdownPct.toFixed(2)}%</strong> · Max DD 1N:{' '}
                <strong className="text-rose-300">{riskMetrics.maxDrawdown1yPct.toFixed(2)}%</strong>
              </span>
            )
          )}
        </div>
      </div>

      {/* Canvas Mount */}
      <div
        ref={chartContainerRef}
        className="mt-1.5 h-[224px] w-full overflow-hidden rounded border border-slate-800/90 bg-[#070d18]"
      />
    </section>
  );
}
