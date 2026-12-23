import { createSearchMatcher } from '@shared/search';
import { applyVnTick } from '@shared/vn-live';
import { useCallback, useDeferredValue, useEffect, useMemo, useRef, useState } from 'react';
import type {
  AiSitrepSnapshot,
  BootstrapResponse,
  BreakingAlertItem,
  CollectorId,
  GeoPointFeature,
  LiveFastResponse,
  LivePriceTick,
  NewsItem,
  PredictionItem,
  RealtimeServerEvent,
  VnLiveTick,
} from '@shared/types';

export interface SearchHit {
  id: string;
  kind: 'prediction' | 'news';
  badge: string;
  title: string;
  subtitle: string;
  url?: string;
}

export type FlashDirection = 'up' | 'down';

const EMPTY_POINTS: GeoPointFeature[] = [];
const EMPTY_NEWS: NewsItem[] = [];
const EMPTY_PREDICTIONS: PredictionItem[] = [];

const BOOTSTRAP_COALESCE_DEBOUNCE_MS = 4_000;
const BOOTSTRAP_MIN_GAP_MS = 10_000;
const MAX_SEARCH_HITS = 24;

const LIVE_FAST_OR_STREAM_COLLECTORS: ReadonlySet<CollectorId> = new Set([
  'maritime-vessels',
  'polymarket',
  'google-trends',
  'space-weather',
  'cloudflare-radar',
]);

const LIVE_FAST_POLL_MS = 60_000;
const LIVE_FAST_STREAMING_POLL_MS = 5 * 60_000;

const sitrepListeners = new Set<(sitrep: AiSitrepSnapshot) => void>();

export function notifyAiSitrepUpdated(sitrep: AiSitrepSnapshot): void {
  for (const listener of sitrepListeners) {
    listener(sitrep);
  }
}

export function formatMonitorFetchError(
  err: unknown,
  fallback = 'Mất kết nối tới máy chủ API',
): string {
  if (!err) return fallback;
  const name =
    typeof err === 'object' &&
      err !== null &&
      'name' in err &&
      typeof (err as { name?: unknown }).name === 'string'
      ? (err as { name: string }).name
      : '';
  const rawMsg =
    typeof err === 'string'
      ? err
      : err instanceof Error
        ? err.message
        : typeof err === 'object' &&
          err !== null &&
          'message' in err &&
          typeof (err as { message?: unknown }).message === 'string'
          ? (err as { message: string }).message
          : '';
  const combined = `${name} ${rawMsg}`.toLowerCase();

  if (
    name === 'TimeoutError' ||
    name === 'AbortError' ||
    /signal timed out|timed?\s*out|timeout|aborted due to timeout|operation was aborted|aborterror|timeouterror|etimedout/.test(
      combined,
    )
  ) {
    return 'Máy chủ phản hồi chậm (quá thời gian chờ)';
  }

  if (
    /failed to fetch|fetch failed|networkerror|network error|load failed|econnrefused|econnreset|enotfound|err_network|socket hang up/.test(
      combined,
    )
  ) {
    return 'Mất kết nối tới máy chủ API';
  }

  return rawMsg.trim() || fallback;
}


function updatePaxgQuote(quotes: BootstrapResponse['markets']['quotes'], tick: LivePriceTick | undefined, ts: number): BootstrapResponse['markets']['quotes'] {
  if (!tick) return quotes;
  const index = quotes.findIndex((quote) => quote.symbol === 'PAXG');
  const old = quotes[index];
  if (old && !old.retained && old.price === tick.price && old.changePercent24h === tick.changePercent24h) return quotes;
  const quote = {
    ...(old ?? { symbol: 'PAXG', name: 'PAX Gold / USDT', group: 'commodity' as const, unit: 'USD/oz', source: 'Binance PAXG/USDT Realtime' }),
    price: tick.price, changePercent24h: tick.changePercent24h, updatedAt: ts, retained: false,
  };
  if (index < 0) return [...quotes, quote];
  return quotes.map((item, i) => i === index ? quote : item);
}

function applyVnTickToData(data: BootstrapResponse, tick: VnLiveTick): BootstrapResponse {
  const stock = data.hptIntel?.stock;
  const hptIntel = data.hptIntel && stock && tick.hpt
    ? {
      ...data.hptIntel, stock: {
        ...stock, priceThousandVnd: tick.hpt.priceThousandVnd, changePercent: tick.hpt.changePercent,
        volume: tick.hpt.volume ?? stock.volume, priceKind: 'trade' as const, updatedAt: tick.ts
      }
    }
    : data.hptIntel;
  return { ...data, markets: applyVnTick(data.markets, tick), hptIntel };
}

function replayRealtimeEvents(data: BootstrapResponse, events: readonly RealtimeServerEvent[], newsSince = data.serverTime): BootstrapResponse {
  let current = data;
  for (const event of events) {
    if ('ts' in event && event.ts < (event.type === 'news_prepend' ? newsSince : data.serverTime)) continue;
    switch (event.type) {
      case 'connected':
        current = { ...current, aisStreamConfigured: event.aisStreamConfigured };
        break;
      case 'vessels_update':
        current = { ...current, layers: { ...current.layers, vessels: event.vessels } };
        break;
      case 'polymarket_update':
        current = { ...current, predictions: event.predictions };
        break;
      case 'google_trends_update':
        current = { ...current, googleTrends: event.googleTrends };
        break;
      case 'collector_sync':
        current = { ...current, health: event.health };
        break;
      case 'news_prepend': {
        const news = new Map(event.items.map((item) => [item.id, item]));
        for (const item of current.news) if (!news.has(item.id)) news.set(item.id, item);
        current = { ...current, news: [...news.values()].sort((a, b) => b.publishedAt - a.publishedAt).slice(0, 160), newsStreamStats: event.stats };
        break;
      }
      case 'vn_tick':
        current = applyVnTickToData(current, event.tick);
        break;
      case 'price_tick': {
        const ticks = new Map(event.ticks.map((tick) => [tick.symbol, tick]));
        const crypto = current.markets.crypto.map((coin) => {
          const tick = ticks.get(coin.symbol);
          return tick
            ? {
              ...coin,
              marketDataFetchedAt: coin.marketDataFetchedAt ?? coin.updatedAt,
              priceUsd: tick.price,
              changePercent24h: tick.changePercent24h,
              updatedAt: event.ts,
              retained: false,
            }
            : coin;
        });
        const quotes = updatePaxgQuote(current.markets.quotes, ticks.get('PAXG'), event.ts);
        current = { ...current, markets: { ...current.markets, crypto, quotes } };
        break;
      }
    }
  }
  return current;
}

export function useMonitorData() {
  const [data, setData] = useState<BootstrapResponse | null>(null);
  const [loading, setLoading] = useState<boolean>(true);
  const [error, setError] = useState<string | null>(null);
  const [fastError, setFastError] = useState<string | null>(null);
  const [refreshErrors, setRefreshErrors] = useState<Record<string, string>>({});
  const [refreshingIds, setRefreshingIds] = useState<Set<string>>(new Set());

  // Realtime SSE + WebSocket telemetry state
  const [streamConnected, setStreamConnected] = useState<boolean>(false);
  const [liveTickCount, setLiveTickCount] = useState<number>(0);
  const [priceFlashes, setPriceFlashes] = useState<Record<string, FlashDirection>>({});
  const [predictionFlashes, setPredictionFlashes] = useState<Record<string, FlashDirection>>({});
  const [freshNewsIds, setFreshNewsIds] = useState<Set<string>>(new Set());
  const [breakingAlerts, setBreakingAlerts] = useState<BreakingAlertItem[]>([]);
  const [alertsMuted, setAlertsMuted] = useState<boolean>(false);

  const [searchQuery, setSearchQuery] = useState<string>('');

  const mountedRef = useRef(true);
  const fastFailuresRef = useRef(0);
  const lastFullFastAtRef = useRef(0);
  const alertsMutedRef = useRef(alertsMuted);
  alertsMutedRef.current = alertsMuted;
  const flashResetTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const predFlashResetTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const bootstrapDebounceRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const transientTimersRef = useRef(new Set<ReturnType<typeof setTimeout>>());
  const missedHiddenBootstrapRef = useRef(false);
  const bootstrapInFlightRef = useRef(false);
  const bootstrapPendingRef = useRef(false);
  const lastBootstrapDoneAtRef = useRef(0);
  const realtimeBuffersRef = useRef(new Set<RealtimeServerEvent[]>());
  const tickPricesRef = useRef(new Map<string, number>());

  useEffect(() => {
    const onSitrep = (sitrep: AiSitrepSnapshot) => {
      if (!mountedRef.current) return;
      setData((prev) =>
        prev && (!prev.aiSitrep || sitrep.generatedAt >= prev.aiSitrep.generatedAt)
          ? { ...prev, aiSitrep: sitrep }
          : prev,
      );
    };
    sitrepListeners.add(onSitrep);
    return () => {
      sitrepListeners.delete(onSitrep);
    };
  }, []);

  useEffect(() => {
    if (!data) return;
    const prices = new Map(data.markets.crypto.map((coin) => [coin.symbol, coin.priceUsd]));
    const paxg = data.markets.quotes.find((quote) => quote.symbol === 'PAXG');
    if (paxg) prices.set('PAXG', paxg.price);
    tickPricesRef.current = prices;
  }, [data?.markets.crypto, data?.markets.quotes]);

  const loadBootstrap = useCallback(async (silent = false) => {
    if (bootstrapInFlightRef.current) {
      if (silent) bootstrapPendingRef.current = true;
      return null;
    }
    if (bootstrapDebounceRef.current) {
      clearTimeout(bootstrapDebounceRef.current);
      bootstrapDebounceRef.current = null;
    }
    bootstrapInFlightRef.current = true;
    const events: RealtimeServerEvent[] = [];
    realtimeBuffersRef.current.add(events);
    if (!silent) setLoading(true);
    try {
      const earlyWindow =
        !silent && typeof window !== 'undefined'
          ? (window as Window & { __WM_INITIAL_BOOTSTRAP__?: Promise<Response | null> | null })
          : null;
      const preflight = earlyWindow?.__WM_INITIAL_BOOTSTRAP__ ?? null;
      if (earlyWindow && preflight) {
        earlyWindow.__WM_INITIAL_BOOTSTRAP__ = null;
      }
      const preloadedResp = preflight ? await preflight : null;
      const resp =
        preloadedResp && preloadedResp.ok
          ? preloadedResp
          : await fetch('/api/bootstrap', {
            signal: AbortSignal.timeout(20_000),
            ...(silent ? { priority: 'low' as RequestPriority } : {}),
          });
      if (!resp.ok) throw new Error(`HTTP ${resp.status}`);
      const json = (await resp.json()) as BootstrapResponse;
      if (!mountedRef.current) return json;
      setData((prev) => {
        const preservedSitrep =
          prev?.aiSitrep?.format === 'daily-v2' &&
            prev.aiSitrep.generatedAt > (json.aiSitrep?.generatedAt ?? 0)
            ? prev.aiSitrep
            : json.aiSitrep;
        const preservedPortWatch = json.portWatch ?? prev?.portWatch;
        const preservedSignalIntel =
          prev?.signalIntel && prev.signalIntel.updatedAt > (json.signalIntel?.updatedAt ?? 0)
            ? prev.signalIntel
            : (json.signalIntel ?? prev?.signalIntel);
        const preservedForecastVerification =
          prev?.forecastVerification &&
          prev.forecastVerification.updatedAt > (json.forecastVerification?.updatedAt ?? 0)
            ? prev.forecastVerification
            : (json.forecastVerification ?? prev?.forecastVerification);
        if (prev && prev.serverTime > json.serverTime) {
          return replayRealtimeEvents({
            ...json,
            aiSitrep: preservedSitrep,
            portWatch: preservedPortWatch,
            ...(preservedSignalIntel ? { signalIntel: preservedSignalIntel } : {}),
            ...(preservedForecastVerification
              ? { forecastVerification: preservedForecastVerification }
              : {}),
            serverTime: prev.serverTime,
            layers: { ...json.layers, vessels: prev.layers.vessels, earthquakes: prev.layers.earthquakes },
            markets: { ...json.markets, ...prev.markets, macro: json.markets.macro },
            predictions: prev.predictions,
            googleTrends: prev.googleTrends,
            health: prev.health,
          }, events, json.serverTime);
        }
        return replayRealtimeEvents({
          ...json,
          aiSitrep: preservedSitrep,
          portWatch: preservedPortWatch,
          ...(preservedSignalIntel ? { signalIntel: preservedSignalIntel } : {}),
          ...(preservedForecastVerification
            ? { forecastVerification: preservedForecastVerification }
            : {}),
        }, events);
      });
      setError(null);
      return json;
    } catch (err) {
      if (mountedRef.current) {
        setError(formatMonitorFetchError(err, 'Mất kết nối tới máy chủ API'));
      }
      return null;
    } finally {
      realtimeBuffersRef.current.delete(events);
      bootstrapInFlightRef.current = false;
      lastBootstrapDoneAtRef.current = Date.now();
      if (bootstrapPendingRef.current && mountedRef.current) {
        bootstrapPendingRef.current = false;
        if (!silent) {
          queueMicrotask(() => {
            if (mountedRef.current) void loadBootstrap(true);
          });
        } else if (!bootstrapDebounceRef.current) {
          bootstrapDebounceRef.current = setTimeout(() => {
            bootstrapDebounceRef.current = null;
            if (!mountedRef.current) return;
            if (typeof document !== 'undefined' && document.hidden) {
              missedHiddenBootstrapRef.current = true;
              return;
            }
            missedHiddenBootstrapRef.current = false;
            void loadBootstrap(true);
          }, BOOTSTRAP_MIN_GAP_MS);
        }
      }
      if (mountedRef.current && !silent) {
        setLoading(false);
      }
    }
  }, []);

  const scheduleCoalescedBootstrap = useCallback(() => {
    if (bootstrapInFlightRef.current) {
      bootstrapPendingRef.current = true;
      return;
    }
    if (bootstrapDebounceRef.current) {
      clearTimeout(bootstrapDebounceRef.current);
      bootstrapDebounceRef.current = null;
    }
    const elapsed =
      lastBootstrapDoneAtRef.current > 0 ? Date.now() - lastBootstrapDoneAtRef.current : BOOTSTRAP_MIN_GAP_MS;
    const remainingGap = Math.max(0, BOOTSTRAP_MIN_GAP_MS - elapsed);
    const delay = Math.max(BOOTSTRAP_COALESCE_DEBOUNCE_MS, remainingGap);

    bootstrapDebounceRef.current = setTimeout(() => {
      bootstrapDebounceRef.current = null;
      if (!mountedRef.current) return;
      if (typeof document !== 'undefined' && document.hidden) {
        missedHiddenBootstrapRef.current = true;
        return;
      }
      if (bootstrapInFlightRef.current) {
        bootstrapPendingRef.current = true;
        return;
      }
      const gapLeft =
        lastBootstrapDoneAtRef.current > 0
          ? BOOTSTRAP_MIN_GAP_MS - (Date.now() - lastBootstrapDoneAtRef.current)
          : 0;
      if (gapLeft > 0) {
        bootstrapDebounceRef.current = setTimeout(() => {
          bootstrapDebounceRef.current = null;
          if (!mountedRef.current) return;
          if (typeof document !== 'undefined' && document.hidden) {
            missedHiddenBootstrapRef.current = true;
            return;
          }
          missedHiddenBootstrapRef.current = false;
          void loadBootstrap(true);
        }, gapLeft);
        return;
      }
      missedHiddenBootstrapRef.current = false;
      void loadBootstrap(true);
    }, delay);
  }, [loadBootstrap]);

  const loadLiveFast = useCallback(async (omit = '') => {
    if (!omit) lastFullFastAtRef.current = Date.now();
    const events: RealtimeServerEvent[] = [];
    realtimeBuffersRef.current.add(events);
    try {
      const resp = await fetch(`/api/live-fast${omit}`, {
        signal: AbortSignal.timeout(20_000),
        priority: 'low' as RequestPriority,
      });
      if (!resp.ok) throw new Error(`HTTP ${resp.status}`);
      const fast = (await resp.json()) as LiveFastResponse;
      if (!mountedRef.current) return;
      fastFailuresRef.current = 0;
      setFastError(null);
      setData((prev) => {
        if (!prev) return prev;
        if (prev.serverTime > fast.serverTime) return prev;
        return replayRealtimeEvents({
          ...prev,
          serverTime: fast.serverTime,
          layers: {
            ...prev.layers,
            vessels: fast.vessels ?? prev.layers.vessels,
            earthquakes: fast.earthquakes ?? prev.layers.earthquakes,
          },
          spaceWeather: fast.spaceWeather ?? prev.spaceWeather,
          cloudflareRadar: fast.cloudflareRadar ?? prev.cloudflareRadar,
          markets: {
            ...prev.markets,
            quotes: fast.quotes,
            crypto: fast.crypto,
            fearGreed: fast.fearGreed,
            fred: fast.fred,
            centralBankRates: fast.centralBankRates ?? prev.markets.centralBankRates,
            confirmedReleaseDates: fast.confirmedReleaseDates ?? prev.markets.confirmedReleaseDates,
            vnMacroPulse: fast.vnMacroPulse,
            crossChecks: fast.crossChecks,
            expiredMacroNotices: fast.expiredMacroNotices,
            vn30: fast.vn30,
            vnGold: fast.vnGold,
            vnFuel: fast.vnFuel ?? prev.markets.vnFuel,
            vnYieldCurve: fast.vnYieldCurve ?? prev.markets.vnYieldCurve,
            vnSbvFxBand: fast.vnSbvFxBand ?? prev.markets.vnSbvFxBand,
            vnCorporateCalendar: fast.vnCorporateCalendar ?? prev.markets.vnCorporateCalendar,
            hoseMicrostructure: fast.hoseMicrostructure ?? prev.markets.hoseMicrostructure,
            cryptoDerivatives: fast.cryptoDerivatives ?? prev.markets.cryptoDerivatives,
            chartSeries: prev.markets.chartSeries,
            updatedAt: fast.serverTime,
          },
          predictions: fast.predictions ?? prev.predictions,
          googleTrends: fast.googleTrends === null ? undefined : fast.googleTrends ?? prev.googleTrends,
          health: fast.health,
          ...(fast.signalIntel || prev.signalIntel
            ? { signalIntel: fast.signalIntel ?? prev.signalIntel }
            : {}),
          ...(fast.forecastVerification || prev.forecastVerification
            ? { forecastVerification: fast.forecastVerification ?? prev.forecastVerification }
            : {}),
        }, events);
      });
    } catch (err) {
      // One slow poll is usually a network blip; warn from the second failure in a row.
      if (mountedRef.current && ++fastFailuresRef.current >= 2) {
        setFastError(formatMonitorFetchError(err, 'Không thể cập nhật dữ liệu nhanh'));
      }
    } finally {
      realtimeBuffersRef.current.delete(events);
    }
  }, []);

  const applyPriceTicks = useCallback((ticks: LivePriceTick[], ts: number) => {
    if (typeof document !== 'undefined' && document.hidden) return;
    const newDirections: Record<string, FlashDirection> = {};
    for (const tick of ticks) {
      const previous = tickPricesRef.current.get(tick.symbol);
      if (previous !== undefined && tick.price !== previous) {
        newDirections[tick.symbol] = tick.price > previous ? 'up' : 'down';
      }
      if (previous !== undefined || tick.symbol === 'PAXG') tickPricesRef.current.set(tick.symbol, tick.price);
    }

    setData((prev) => {
      if (!prev) return prev;
      const tickMap = new Map(ticks.map((t) => [t.symbol, t]));
      let anyChanged = false;

      const updatedCrypto = prev.markets.crypto.map((coin) => {
        const live = tickMap.get(coin.symbol);
        if (!live || (!coin.retained && live.price === coin.priceUsd && live.changePercent24h === coin.changePercent24h)) return coin;
        anyChanged = true;
        return {
          ...coin,
          marketDataFetchedAt: coin.marketDataFetchedAt ?? coin.updatedAt,
          priceUsd: live.price,
          changePercent24h: live.changePercent24h,
          updatedAt: ts,
          retained: false,
        };
      });

      const paxgTick = tickMap.get('PAXG');
      const updatedQuotes = updatePaxgQuote(prev.markets.quotes, paxgTick, ts);
      if (paxgTick && updatedQuotes !== prev.markets.quotes) {
        anyChanged = true;
      }

      if (!anyChanged) return prev;

      return {
        ...prev,
        markets: {
          ...prev.markets,
          crypto: updatedCrypto,
          quotes: updatedQuotes,
        },
      };
    });

    const changedSymbols = Object.keys(newDirections);
    if (changedSymbols.length > 0) {
      setLiveTickCount((c) => c + 1);
      setPriceFlashes((prev) => ({ ...prev, ...newDirections }));
      if (flashResetTimerRef.current) clearTimeout(flashResetTimerRef.current);
      flashResetTimerRef.current = setTimeout(() => {
        flashResetTimerRef.current = null;
        if (!mountedRef.current) return;
        setPriceFlashes({});
      }, 650);
    }
  }, []);

  // Connect EventSource (/api/stream) for real-time sub-second push
  useEffect(() => {
    mountedRef.current = true;
    void loadBootstrap(false);

    let es: EventSource | null = null;
    if (typeof EventSource !== 'undefined') {
      es = new EventSource('/api/stream');

      let opened = false;
      es.onopen = () => {
        // A reconnect may have missed pushes: take one full snapshot.
        if (opened && mountedRef.current) void loadLiveFast();
        opened = true;
        if (mountedRef.current) setStreamConnected(true);
      };

      es.onerror = () => {
        if (mountedRef.current) setStreamConnected(false);
      };

      es.onmessage = (msg) => {
        if (!mountedRef.current) return;
        try {
          const ev = JSON.parse(msg.data) as RealtimeServerEvent;
          for (const buffer of realtimeBuffersRef.current) buffer.push(ev);
          if (ev.type === 'connected') {
            setStreamConnected(true);
            setData((prev) =>
              prev ? { ...prev, aisStreamConfigured: ev.aisStreamConfigured } : prev,
            );
          } else if (ev.type === 'vn_tick') {
            setData((prev) => (prev ? applyVnTickToData(prev, ev.tick) : prev));
          } else if (ev.type === 'price_tick') {
            applyPriceTicks(ev.ticks, ev.ts);
          } else if (ev.type === 'vessels_update') {
            setData((prev) =>
              prev
                ? {
                  ...prev,
                  layers: { ...prev.layers, vessels: ev.vessels },
                }
                : prev,
            );
          } else if (ev.type === 'polymarket_update') {
            setData((prev) =>
              prev ? { ...prev, predictions: ev.predictions } : prev,
            );
            const flashes = ev.flashedIds ?? {};
            const changedIds = Object.keys(flashes);
            if (changedIds.length > 0) {
              setLiveTickCount((c) => c + 1);
              setPredictionFlashes((prev) => ({ ...prev, ...flashes }));
              if (predFlashResetTimerRef.current) clearTimeout(predFlashResetTimerRef.current);
              predFlashResetTimerRef.current = setTimeout(() => {
                predFlashResetTimerRef.current = null;
                if (!mountedRef.current) return;
                setPredictionFlashes({});
              }, 900);
            }
          } else if (ev.type === 'google_trends_update') {
            setData((prev) =>
              prev ? { ...prev, googleTrends: ev.googleTrends } : prev,
            );
          } else if (ev.type === 'collector_sync') {
            setData((prev) => (prev ? { ...prev, health: ev.health } : prev));
            // Skip refetch when collector run failed; route markets-crypto to lightweight /api/live-fast (~15 KB vs ~250 KB)
            const synced =
              ev.health.length > 0 ? ev.health.find((h) => h.id === ev.collectorId) : undefined;
            const syncFailedOrUnchanged =
              Boolean(synced) &&
              (synced!.status === 'error' ||
                synced!.lastSuccessAt === null ||
                synced!.lastSuccessAt < ev.ts - 5_000);
            if (!syncFailedOrUnchanged && !LIVE_FAST_OR_STREAM_COLLECTORS.has(ev.collectorId)) {
              if (ev.collectorId === 'markets-crypto' || ev.collectorId === 'earthquakes') {
                if (typeof document === 'undefined' || !document.hidden) {
                  void loadLiveFast(ev.collectorId === 'earthquakes' ? '?vessels=0' : '?vessels=0&quakes=0');
                } else {
                  missedHiddenBootstrapRef.current = true;
                }
              } else {
                scheduleCoalescedBootstrap();
              }
            }
          } else if (ev.type === 'breaking_alert' && !alertsMutedRef.current) {
            const alertId = ev.alert.id;
            setBreakingAlerts((prev) => [ev.alert, ...prev.filter((a) => a.id !== alertId)].slice(0, 2));
            const t = setTimeout(() => {
              transientTimersRef.current.delete(t);
              if (!mountedRef.current) return;
              setBreakingAlerts((prev) => prev.filter((a) => a.id !== alertId));
            }, 12_000);
            transientTimersRef.current.add(t);
          } else if (ev.type === 'news_prepend') {
            const addedIds = ev.items.map((i) => i.id);
            setFreshNewsIds((prev) => {
              const next = new Set(prev);
              for (const id of addedIds) next.add(id);
              return next;
            });
            const t = setTimeout(() => {
              transientTimersRef.current.delete(t);
              if (!mountedRef.current) return;
              setFreshNewsIds((prev) => {
                const next = new Set(prev);
                for (const id of addedIds) next.delete(id);
                return next;
              });
            }, 6_000);
            transientTimersRef.current.add(t);

            setData((prev) => {
              if (!prev) return prev;
              const mergedMap = new Map<string, NewsItem>();
              for (const item of ev.items) mergedMap.set(item.id, item);
              for (const item of prev.news) {
                if (!mergedMap.has(item.id)) mergedMap.set(item.id, item);
              }
              const mergedNews = [...mergedMap.values()]
                .sort((a, b) => b.publishedAt - a.publishedAt)
                .slice(0, 160);
              return {
                ...prev,
                news: mergedNews,
                newsStreamStats: ev.stats,
              };
            });
          }
        } catch {
          // Ignore malformed frame
        }
      };
    }

    const onVisibilityChange = () => {
      if (typeof document !== 'undefined' && !document.hidden && missedHiddenBootstrapRef.current) {
        missedHiddenBootstrapRef.current = false;
        void loadBootstrap(true);
      }
    };
    if (typeof document !== 'undefined') {
      document.addEventListener('visibilitychange', onVisibilityChange);
    }

    // Fallback poll: every 60s without SSE, every 5m with it (paused while tab is hidden)
    const safetyTimer = setInterval(() => {
      if (typeof document !== 'undefined' && document.hidden) return;
      const streaming = es?.readyState === 1;
      if (streaming && Date.now() - lastFullFastAtRef.current < LIVE_FAST_STREAMING_POLL_MS) return;
      void loadLiveFast();
    }, LIVE_FAST_POLL_MS);

    return () => {
      mountedRef.current = false;
      bootstrapPendingRef.current = false;
      es?.close();
      clearInterval(safetyTimer);
      if (typeof document !== 'undefined') {
        document.removeEventListener('visibilitychange', onVisibilityChange);
      }
      if (flashResetTimerRef.current) clearTimeout(flashResetTimerRef.current);
      if (predFlashResetTimerRef.current) clearTimeout(predFlashResetTimerRef.current);
      if (bootstrapDebounceRef.current) clearTimeout(bootstrapDebounceRef.current);
      for (const t of transientTimersRef.current) clearTimeout(t);
      transientTimersRef.current.clear();
    };
  }, [applyPriceTicks, loadBootstrap, loadLiveFast, scheduleCoalescedBootstrap]);

  const dismissAlert = useCallback((id: string) => {
    setBreakingAlerts((prev) => prev.filter((a) => a.id !== id));
  }, []);

  const forceRefresh = useCallback(
    async (collectorId: CollectorId | 'polymarket-news') => {
      setRefreshingIds((prev) => new Set(prev).add(collectorId));
      try {
        const response = await fetch(`/api/refresh/${collectorId}`, { method: 'POST' });
        if (response.status === 429) throw new Error('Vừa làm mới xong, đợi vài giây rồi thử lại');
        if (!response.ok) {
          const body = (await response.json().catch(() => null)) as { error?: string } | null;
          throw new Error(body?.error ?? `HTTP ${response.status}`);
        }
        if (mountedRef.current) {
          setRefreshErrors((prev) => {
            const next = { ...prev };
            delete next[collectorId];
            return next;
          });
        }
        await loadBootstrap(true);
      } catch (err) {
        if (mountedRef.current) {
          setRefreshErrors((prev) => ({
            ...prev,
            [collectorId]: formatMonitorFetchError(err, 'Không thể làm mới'),
          }));
        }
      } finally {
        if (mountedRef.current) {
          setRefreshingIds((prev) => {
            const next = new Set(prev);
            next.delete(collectorId);
            return next;
          });
        }
      }
    },
    [loadBootstrap],
  );

  const dismissRefreshError = useCallback((id: string) => {
    setRefreshErrors((prev) => {
      const next = { ...prev };
      delete next[id];
      return next;
    });
  }, []);

  const layersRef = data?.layers;
  const rawNewsRef = data?.news;
  const rawPredictionsRef = data?.predictions;
  const cyberThreats = layersRef?.cyberThreats ?? EMPTY_POINTS;
  const gpsOutages = layersRef?.gpsOutages ?? EMPTY_POINTS;
  const earthquakes = layersRef?.earthquakes ?? EMPTY_POINTS;
  const natural = layersRef?.natural ?? EMPTY_POINTS;
  const geopolitics = layersRef?.geopolitics ?? EMPTY_POINTS;
  const news = rawNewsRef ?? EMPTY_NEWS;

  const filteredData = useMemo(() => {
    if (!layersRef) {
      return {
        vessels: EMPTY_POINTS,
        cyberThreats: EMPTY_POINTS,
        gpsOutages: EMPTY_POINTS,
        earthquakes: EMPTY_POINTS,
        natural: EMPTY_POINTS,
        geopolitics: EMPTY_POINTS,
        news: EMPTY_NEWS,
        predictions: EMPTY_PREDICTIONS,
      };
    }

    return {
      vessels: layersRef.vessels ?? EMPTY_POINTS,
      cyberThreats,
      gpsOutages,
      earthquakes,
      natural,
      geopolitics,
      news,
      predictions: rawPredictionsRef ?? EMPTY_PREDICTIONS,
    };
  }, [layersRef, rawPredictionsRef, cyberThreats, gpsOutages, earthquakes, natural, geopolitics, news]);

  const deferredSearchQuery = useDeferredValue(searchQuery);
  const techCyberRef = data?.techCyber;
  const policyLegalRef = data?.policyLegal;
  const hptIntelRef = data?.hptIntel;
  const googleTrendsRef = data?.googleTrends;
  const hasBootstrapped = data !== null;

  const searchResults = useMemo<SearchHit[]>(() => {
    const q = deferredSearchQuery.trim();
    if (!q || !hasBootstrapped) return [];

    const matches = createSearchMatcher(q);
    const predHits: SearchHit[] = [];
    const newsHits: SearchHit[] = [];
    const techHits: SearchHit[] = [];
    const policyHits: SearchHit[] = [];
    const hptHits: SearchHit[] = [];
    const trendHits: SearchHit[] = [];

    for (const pred of filteredData.predictions) {
      if (matches(pred.title)) {
        predHits.push({
          id: `pm:${pred.id}`,
          kind: 'prediction',
          badge: `YES ${pred.yesPercent}%`,
          title: pred.title,
          subtitle: `Polymarket · Vol $${(pred.volumeUsd / 1_000_000).toFixed(2)}M`,
          url: pred.url,
        });
        if (predHits.length >= MAX_SEARCH_HITS) break;
      }
    }

    for (const item of filteredData.news) {
      if (
        matches(`${item.title} ${item.titleVi ?? ''} ${item.source} ${item.matchedLocation ?? ''}`)
      ) {
        newsHits.push({
          id: `nw:${item.id}`,
          kind: 'news',
          badge: 'NEWS',
          title: item.titleVi || item.title,
          subtitle: `${item.source}${item.matchedLocation ? ` · ${item.matchedLocation}` : ''}`,
          url: item.url,
        });
        if (newsHits.length >= MAX_SEARCH_HITS) break;
      }
    }

    for (const item of techCyberRef?.items ?? []) {
      if (
        matches(`${item.title} ${item.titleVi ?? ''} ${item.source} ${item.cveId ?? ''} ${item.matchedLocation ?? ''}`)
      ) {
        techHits.push({
          id: `tc:${item.id}`,
          kind: 'news',
          badge: item.cveId ?? (item.subCategory === 'cyber' ? 'CYBER' : 'AI/TECH'),
          title: item.titleVi || item.title,
          subtitle: `${item.source}${item.matchedLocation ? ` · ${item.matchedLocation}` : ''}`,
          url: item.url,
        });
        if (techHits.length >= MAX_SEARCH_HITS) break;
      }
    }

    for (const doc of policyLegalRef?.items ?? []) {
      if (
        matches(`${doc.title} ${doc.docCode ?? ''} ${doc.typeBadge} ${doc.sector} ${doc.source}`)
      ) {
        policyHits.push({
          id: `pl:${doc.id}`,
          kind: 'news',
          badge: doc.docCode ?? doc.typeBadge,
          title: doc.title,
          subtitle: `${doc.source} · ${doc.sector}`,
          url: doc.pdfUrl ?? doc.url,
        });
        if (policyHits.length >= MAX_SEARCH_HITS) break;
      }
    }

    for (const hpt of hptIntelRef?.items ?? []) {
      if (matches(`hpt ${hpt.title} ${hpt.badge} ${hpt.source}`)) {
        hptHits.push({
          id: `hpt:${hpt.id}`,
          kind: 'news',
          badge: `HPT · ${hpt.badge}`,
          title: hpt.title,
          subtitle: `${hpt.source} · ${hpt.dateLabel ?? ''}`,
          url: hpt.pdfUrl ?? hpt.url,
        });
        if (hptHits.length >= MAX_SEARCH_HITS) break;
      }
    }

    for (const trend of [
      ...(googleTrendsRef?.vn ?? []),
      ...(googleTrendsRef?.global ?? []),
    ]) {
      if (
        matches(`${trend.query} ${trend.topNewsTitle ?? ''} ${trend.topNewsTitleVi ?? ''}`)
      ) {
        trendHits.push({
          id: `gt:${trend.id}`,
          kind: 'news',
          badge: `TREND ${trend.approxTraffic}`,
          title: trend.query,
          subtitle: `Google Trends ${trend.geo} · ${trend.topNewsTitleVi || trend.topNewsTitle || ''}`,
          url: trend.topNewsUrl ?? trend.trendUrl,
        });
        if (trendHits.length >= MAX_SEARCH_HITS) break;
      }
    }

    const buckets: ReadonlyArray<{ items: SearchHit[]; quota: number }> = [
      { items: predHits, quota: 5 },
      { items: newsHits, quota: 7 },
      { items: techHits, quota: 4 },
      { items: policyHits, quota: 4 },
      { items: hptHits, quota: 2 },
      { items: trendHits, quota: 2 },
    ];

    const take = buckets.map((b) => Math.min(b.items.length, b.quota));
    let remaining = MAX_SEARCH_HITS - take.reduce((sum, n) => sum + n, 0);

    while (remaining > 0) {
      let progressed = false;
      for (let i = 0; i < buckets.length && remaining > 0; i += 1) {
        if (take[i]! < buckets[i]!.items.length) {
          take[i]! += 1;
          remaining -= 1;
          progressed = true;
        }
      }
      if (!progressed) break;
    }

    return buckets.flatMap((b, i) => b.items.slice(0, take[i]));
  }, [
    deferredSearchQuery,
    hasBootstrapped,
    filteredData,
    techCyberRef,
    policyLegalRef,
    hptIntelRef,
    googleTrendsRef,
  ]);

  const reloadBootstrap = useCallback(() => loadBootstrap(false), [loadBootstrap]);

  return {
    data,
    signalIntel: data?.signalIntel,
    forecastVerification: data?.forecastVerification,
    filteredData,
    loading,
    error,
    fastError,
    refreshErrors,
    dismissRefreshError,
    refreshingIds,
    streamConnected,
    liveTickCount,
    priceFlashes,
    predictionFlashes,
    freshNewsIds,
    breakingAlerts,
    dismissAlert,
    alertsMuted,
    setAlertsMuted,
    searchQuery,
    setSearchQuery,
    searchResults,
    forceRefresh,
    reloadBootstrap,
  };
}
