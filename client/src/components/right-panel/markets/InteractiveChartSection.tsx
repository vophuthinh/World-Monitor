import { useEffect, useMemo, useRef, useState } from 'react';
import {
  AreaSeries,
  CandlestickSeries,
  ColorType,
  CrosshairMode,
  HistogramSeries,
  LineSeries,
  createChart,
} from 'lightweight-charts';
import { ChartLineUp, TrendDown } from '@phosphor-icons/react';
import { computeAssetQuantRisk } from '@shared/macro-health';
import type { MarketChartSeries, MarketOhlcBar } from '@shared/types';

type TimeframeKey = '3M' | '6M' | '1Y';
type ChartViewMode = 'price_ma' | 'drawdown';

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
}: {
  chartSeries: readonly MarketChartSeries[];
}) {
  const availableSymbols = useMemo(() => chartSeries.map((s) => s.symbol), [chartSeries]);
  const [selectedSymbol, setSelectedSymbol] = useState<string>(() => availableSymbols[0] ?? 'VN-Index');
  const [timeframe, setTimeframe] = useState<TimeframeKey>('6M');
  const [viewMode, setViewMode] = useState<ChartViewMode>('price_ma');
  const chartContainerRef = useRef<HTMLDivElement | null>(null);

  const activeSeries = useMemo(
    () => chartSeries.find((s) => s.symbol === selectedSymbol) ?? chartSeries[0],
    [chartSeries, selectedSymbol],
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
              className={`rounded border px-1.5 py-0.5 transition ${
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
                onClick={() => setSelectedSymbol(s.symbol)}
                className={`rounded border px-2 py-0.5 font-mono text-[11px] font-semibold transition ${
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
            className={`rounded border px-1.5 py-0.5 transition ${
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
            className={`rounded border px-1.5 py-0.5 transition ${
              viewMode === 'drawdown'
                ? 'border-rose-400/50 bg-rose-500/15 font-semibold text-rose-200'
                : 'border-slate-800 bg-[#070d18] text-slate-400 hover:text-slate-200'
            }`}
          >
            Drawdown %
          </button>
        </div>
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
