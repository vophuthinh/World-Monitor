import { Suspense, lazy, memo, startTransition, useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  Buildings,
  ChartLineUp,
  Cpu,
  Newspaper,
  Rows,
  Scales,
  SquaresFour,
  Target,
  X,
} from '@phosphor-icons/react';
import type {
  AiSitrepSnapshot,
  CloudflareRadarSnapshot,
  CollectorId,
  GeoPointFeature,
  GoogleTrendsSnapshot,
  WorldAttentionSnapshot,
  HptCompanyIntelSnapshot,
  MarketSnapshot,
  NewsItem,
  NewsStreamStats,
  PolicyLegalSnapshot,
  PortWatchSnapshot,
  PredictionItem,
  RegimeHistoryPoint,
  SpaceWeatherSnapshot,
  TechCyberSnapshot,
  TechEventsSnapshot,
  AiBubbleSnapshot,
  AiForecastsSnapshot,
  ForecastVerificationSummary,
  VietnamEnvSnapshot,
  WorkstationSignalSnapshot,
} from '@shared/types';
import type { FlashDirection } from '../hooks/useMonitorData';
import { LiveIntelTab } from './right-panel/LiveIntelTab';
import type { NewsJumpPayload } from './right-panel/NewsFirehoseTab';
import type { PolicyJumpPayload } from './right-panel/PolicyLegalTab';
import type { TechCyberJumpPayload } from './right-panel/TechCyberTab';
import type { RightTabId } from './right-panel/shared';

const loadTechCyberTab = () => import('./right-panel/TechCyberTab');
const loadNewsFirehoseTab = () => import('./right-panel/NewsFirehoseTab');
const loadPolicyLegalTab = () => import('./right-panel/PolicyLegalTab');
const loadMarketsMacroTab = () => import('./right-panel/MarketsMacroTab');
const loadHptCorporateTab = () => import('./right-panel/HptCorporateTab');

const TechCyberTab = lazy(loadTechCyberTab);
const NewsFirehoseTab = lazy(loadNewsFirehoseTab);
const PolicyLegalTab = lazy(loadPolicyLegalTab);
const MarketsMacroTab = lazy(loadMarketsMacroTab);
const HptCorporateTab = lazy(loadHptCorporateTab);

const TAB_PRELOADERS: Partial<Record<RightTabId, () => Promise<unknown>>> = {
  techCyber: loadTechCyberTab,
  news: loadNewsFirehoseTab,
  policy: loadPolicyLegalTab,
  markets: loadMarketsMacroTab,
  hpt: loadHptCorporateTab,
};

const MAX_CACHED_TABS = 3;
const EMPTY_FLASHES: Record<string, FlashDirection> = {};

function pushRecentTab(list: readonly RightTabId[], tab: RightTabId): RightTabId[] {
  const next = [tab, ...list.filter((t) => t !== tab)];
  return next.slice(0, MAX_CACHED_TABS);
}

/** Keeps previous prop references stable while a cached tab is hidden, letting `React.memo` bail out in O(1). */
function useFrozenWhenInactive<T>(value: T, isActive: boolean): T {
  const ref = useRef<T>(value);
  if (isActive) {
    ref.current = value;
  }
  return ref.current;
}

export interface RightIntelPanelProps {
  markets: MarketSnapshot;
  predictions: PredictionItem[];
  googleTrends?: GoogleTrendsSnapshot;
  worldAttention?: WorldAttentionSnapshot;
  news: NewsItem[];
  techCyber?: TechCyberSnapshot;
  techEvents?: TechEventsSnapshot;
  aiBubble?: AiBubbleSnapshot;
  aiForecasts?: AiForecastsSnapshot;
  portWatch?: PortWatchSnapshot;
  policyLegal?: PolicyLegalSnapshot;
  vietnamEnv?: VietnamEnvSnapshot;
  spaceWeather?: SpaceWeatherSnapshot;
  cloudflareRadar?: CloudflareRadarSnapshot;
  hptIntel?: HptCompanyIntelSnapshot;
  hptSourceStale?: boolean;
  aiSitrep?: AiSitrepSnapshot;
  regimeHistory?: RegimeHistoryPoint[];
  signalIntel?: WorkstationSignalSnapshot;
  forecastVerification?: ForecastVerificationSummary;
  vessels: GeoPointFeature[];
  geopolitics: GeoPointFeature[];
  cyberThreats: GeoPointFeature[];
  gpsOutages?: GeoPointFeature[];
  earthquakes?: GeoPointFeature[];
  natural?: GeoPointFeature[];
  newsStreamStats?: NewsStreamStats;
  freshNewsIds?: ReadonlySet<string>;
  priceFlashes: Record<string, FlashDirection>;
  predictionFlashes?: Record<string, FlashDirection>;
  refreshingIds?: ReadonlySet<string>;
  onForceRefresh?: (collectorId: CollectorId | 'polymarket-news') => void;
  streamConnected: boolean;
  onClose?: () => void;
  /** Panel-only view mode: fill the whole viewport instead of the fixed right column. */
  fullWidth?: boolean;
  initialTab?: RightTabId;
  externalNavRequest?: {
    seq: number;
    tab: RightTabId;
    scanIoc?: string;
    stockSymbol?: string;
  } | null;
  onActiveTabChange?: (tab: RightTabId) => void;
}

function TabLoadingFallback() {
  return (
    <div className="flex flex-1 items-center justify-center p-6 font-mono text-[13px] text-slate-400">
      Đang tải chuyên mục...
    </div>
  );
}

export const RightIntelPanel = memo(function RightIntelPanel({
  markets,
  predictions,
  googleTrends,
  worldAttention,
  news,
  techCyber,
  techEvents,
  aiBubble,
  aiForecasts,
  portWatch,
  policyLegal,
  vietnamEnv,
  spaceWeather,
  cloudflareRadar,
  hptIntel,
  hptSourceStale,
  aiSitrep,
  regimeHistory = [],
  signalIntel,
  forecastVerification,
  vessels,
  geopolitics,
  cyberThreats,
  gpsOutages = [],
  earthquakes = [],
  natural = [],
  newsStreamStats,
  freshNewsIds,
  priceFlashes,
  predictionFlashes = {},
  refreshingIds,
  onForceRefresh,
  streamConnected,
  onClose,
  fullWidth = false,
  initialTab = 'intel',
  externalNavRequest = null,
  onActiveTabChange,
}: RightIntelPanelProps) {
  const [activeTab, setActiveTab] = useState<RightTabId>(() => initialTab);
  const [cachedTabs, setCachedTabs] = useState<RightTabId[]>(() => pushRecentTab(['intel'], initialTab));
  const [translateVi, setTranslateVi] = useState<boolean>(true);
  // How the news-like tabs lay out their items: a dense timeline list (default) or two-column cards.
  const [feedView, setFeedView] = useState<'list' | 'cards'>(() =>
    typeof localStorage !== 'undefined' && localStorage.getItem('wm-feed-view') === 'cards' ? 'cards' : 'list',
  );
  const chooseFeedView = useCallback((view: 'list' | 'cards') => {
    setFeedView(view);
    try {
      localStorage.setItem('wm-feed-view', view);
    } catch {
      /* private mode: the choice just lasts for this visit */
    }
  }, []);
  const [techJumpPayload, setTechJumpPayload] = useState<TechCyberJumpPayload | null>(null);
  const [newsJumpPayload, setNewsJumpPayload] = useState<NewsJumpPayload | null>(null);
  const [policyJumpPayload, setPolicyJumpPayload] = useState<PolicyJumpPayload | null>(null);
  const [policyGraphActive, setPolicyGraphActive] = useState<boolean>(false);
  const [stockJumpPayload, setStockJumpPayload] = useState<{ symbol: string; seq: number } | null>(null);
  const lastExternalSeqRef = useRef<number>(0);
  const jumpSeqRef = useRef<number>(0);

  const handleConsumeTechJump = useCallback((seq: number) => {
    setTechJumpPayload((prev) => (prev?.seq === seq ? null : prev));
  }, []);

  const handleConsumeNewsJump = useCallback((seq: number) => {
    setNewsJumpPayload((prev) => (prev?.seq === seq ? null : prev));
  }, []);

  const handleConsumePolicyJump = useCallback((seq: number) => {
    setPolicyJumpPayload((prev) => (prev?.seq === seq ? null : prev));
  }, []);

  const handlePolicySubViewChange = useCallback((mode: 'list' | 'graph') => {
    setPolicyGraphActive(mode === 'graph');
  }, []);

  const handleConsumeStockJump = useCallback((seq: number) => {
    setStockJumpPayload((prev) => (prev?.seq === seq ? null : prev));
  }, []);

  const activateTabWithLru = useCallback((nextTab: RightTabId) => {
    setActiveTab(nextTab);
    setCachedTabs((prev) => pushRecentTab(prev, nextTab));
  }, []);

  const selectTab = useCallback(
    (nextTab: RightTabId) => {
      void TAB_PRELOADERS[nextTab]?.();
      startTransition(() => {
        setTechJumpPayload(null);
        setNewsJumpPayload(null);
        setPolicyJumpPayload(null);
        setStockJumpPayload(null);
        activateTabWithLru(nextTab);
      });
      onActiveTabChange?.(nextTab);
    },
    [activateTabWithLru, onActiveTabChange],
  );

  const handleJumpToMarketsStock = useCallback(
    (symbol: string) => {
      void loadMarketsMacroTab();
      const seq = ++jumpSeqRef.current;
      startTransition(() => {
        activateTabWithLru('markets');
        setStockJumpPayload({ symbol, seq });
      });
      onActiveTabChange?.('markets');
    },
    [activateTabWithLru, onActiveTabChange],
  );

  useEffect(() => {
    if (!externalNavRequest || externalNavRequest.seq === lastExternalSeqRef.current) return;
    lastExternalSeqRef.current = externalNavRequest.seq;
    const { tab, scanIoc, stockSymbol } = externalNavRequest;
    void TAB_PRELOADERS[tab]?.();
    startTransition(() => {
      activateTabWithLru(tab);
      if (tab === 'techCyber' && scanIoc) {
        setTechJumpPayload({ seq: ++jumpSeqRef.current, scanIoc });
      }
      if (tab === 'markets' && stockSymbol) {
        setStockJumpPayload({ symbol: stockSymbol, seq: ++jumpSeqRef.current });
      }
    });
  }, [activateTabWithLru, externalNavRequest]);

  const warmTab = useCallback((tab: RightTabId) => {
    void TAB_PRELOADERS[tab]?.();
  }, []);

  const toggleTranslateVi = useCallback(() => {
    setTranslateVi((v) => !v);
  }, []);

  const handleJumpToTechCyber = useCallback(
    (opts: { query?: string; scanIoc?: string }) => {
      void loadTechCyberTab();
      const seq = ++jumpSeqRef.current;
      startTransition(() => {
        activateTabWithLru('techCyber');
        setTechJumpPayload({
          seq,
          ...opts,
        });
      });
      onActiveTabChange?.('techCyber');
    },
    [activateTabWithLru, onActiveTabChange],
  );

  const handleJumpToNews = useCallback(
    (query: string) => {
      void loadNewsFirehoseTab();
      const seq = ++jumpSeqRef.current;
      startTransition(() => {
        activateTabWithLru('news');
        setNewsJumpPayload({
          seq,
          query,
        });
      });
      onActiveTabChange?.('news');
    },
    [activateTabWithLru, onActiveTabChange],
  );

  const handleJumpToPolicy = useCallback(
    (query: string) => {
      void loadPolicyLegalTab();
      const seq = ++jumpSeqRef.current;
      startTransition(() => {
        activateTabWithLru('policy');
        setPolicyJumpPayload({
          seq,
          query,
        });
      });
      onActiveTabChange?.('policy');
    },
    [activateTabWithLru, onActiveTabChange],
  );

  const handleJumpToHpt = useCallback(() => {
    void loadHptCorporateTab();
    startTransition(() => {
      activateTabWithLru('hpt');
    });
    onActiveTabChange?.('hpt');
  }, [activateTabWithLru, onActiveTabChange]);

  const hptSentimentStats = useMemo(() => {
    const list = hptIntel?.items ?? [];
    let pos = 0;
    let neg = 0;
    let neu = 0;
    for (const it of list) {
      if (it.sentiment === 'positive') pos += 1;
      else if (it.sentiment === 'negative') neg += 1;
      else neu += 1;
    }
    return { pos, neg, neu, total: list.length };
  }, [hptIntel?.items]);

  const hptHasRecent24h = useMemo(() => {
    const cutoff = Date.now() - 24 * 3_600_000;
    return (hptIntel?.items ?? []).some((it) => it.publishedAt >= cutoff);
  }, [hptIntel?.items]);

  const intelActive = activeTab === 'intel';
  const techActive = activeTab === 'techCyber';
  const newsActive = activeTab === 'news';
  const policyActive = activeTab === 'policy';
  const marketsActive = activeTab === 'markets';
  const hptActive = activeTab === 'hpt';

  const intelPredictions = useFrozenWhenInactive(predictions, intelActive);
  const intelTrends = useFrozenWhenInactive(googleTrends, intelActive);
  const intelAttention = useFrozenWhenInactive(worldAttention, intelActive);
  const intelNews = useFrozenWhenInactive(news, intelActive);
  const intelTech = useFrozenWhenInactive(techCyber, intelActive);
  const intelVnEnv = useFrozenWhenInactive(vietnamEnv, intelActive);
  const intelSpaceWx = useFrozenWhenInactive(spaceWeather, intelActive);
  const intelCfRadar = useFrozenWhenInactive(cloudflareRadar, intelActive);
  const intelSitrep = useFrozenWhenInactive(aiSitrep, intelActive);
  const intelPortWatch = useFrozenWhenInactive(portWatch, intelActive);
  const intelVessels = useFrozenWhenInactive(vessels, intelActive);
  const intelGeopolitics = useFrozenWhenInactive(geopolitics, intelActive);
  const intelCyber = useFrozenWhenInactive(cyberThreats, intelActive);
  const intelGps = useFrozenWhenInactive(gpsOutages, intelActive);
  const rawVnIndexPrice = markets.quotes.find((q) => q.symbol === 'VN-INDEX')?.price;
  const rawUsdVndPrice =
    markets.vnMacroPulse?.vcbSellUsdVnd ??
    markets.quotes.find((q) => q.symbol === 'USD/VND')?.price;
  const latestRegimePoint =
    regimeHistory.length > 0 ? regimeHistory[regimeHistory.length - 1] : undefined;

  const intelVnIndexPrice = useFrozenWhenInactive(rawVnIndexPrice, intelActive);
  const intelUsdVndPrice = useFrozenWhenInactive(rawUsdVndPrice, intelActive);
  const intelCompassScore = useFrozenWhenInactive(latestRegimePoint?.compassScore, intelActive);
  const intelVnMacroScore = useFrozenWhenInactive(latestRegimePoint?.vnMacroScore, intelActive);
  const intelSignalIntel = useFrozenWhenInactive(signalIntel, intelActive);
  const intelForecastVerification = useFrozenWhenInactive(forecastVerification, intelActive);
  const intelQuakes = useFrozenWhenInactive(earthquakes, intelActive);
  const intelNatural = useFrozenWhenInactive(natural, intelActive);

  const techSnapshot = useFrozenWhenInactive(techCyber, techActive);
  const techAiBubble = useFrozenWhenInactive(aiBubble, techActive);
  const techCyberPts = useFrozenWhenInactive(cyberThreats, techActive);
  const techCfRadar = useFrozenWhenInactive(cloudflareRadar, techActive);
  const techForecastVerification = useFrozenWhenInactive(forecastVerification, techActive);

  const firehoseNews = useFrozenWhenInactive(news, newsActive);
  const firehoseStats = useFrozenWhenInactive(newsStreamStats, newsActive);
  const firehoseFreshIds = useFrozenWhenInactive(freshNewsIds, newsActive);

  const policySnapshot = useFrozenWhenInactive(policyLegal, policyActive);

  const mktSnapshot = useFrozenWhenInactive(markets, marketsActive);
  const mktPredictions = useFrozenWhenInactive(predictions, marketsActive);
  const mktRegimeHistory = useFrozenWhenInactive(regimeHistory, marketsActive);
  const mktPortWatch = useFrozenWhenInactive(portWatch, marketsActive);
  const mktVnEnv = useFrozenWhenInactive(vietnamEnv, marketsActive);
  const mktNews = useFrozenWhenInactive(news, marketsActive);
  const mktHptItems = useFrozenWhenInactive(hptIntel?.items, marketsActive);
  const mktSignalIntel = useFrozenWhenInactive(signalIntel, marketsActive);
  const mktForecastVerification = useFrozenWhenInactive(forecastVerification, marketsActive);
  const mktVessels = useFrozenWhenInactive(vessels, marketsActive);
  const mktGeopolitics = useFrozenWhenInactive(geopolitics, marketsActive);

  const hptSnapshot = useFrozenWhenInactive(hptIntel, hptActive);
  const hptFrozenStats = useFrozenWhenInactive(hptSentimentStats, hptActive);
  const hptPolicy = useFrozenWhenInactive(policyLegal, hptActive);
  const hptTech = useFrozenWhenInactive(techCyber, hptActive);
  const hptCfRadar = useFrozenWhenInactive(cloudflareRadar, hptActive);
  const hptMarkets = useFrozenWhenInactive(markets, hptActive);
  const ContainerTag = fullWidth ? 'main' : 'aside';

  return (
    <ContainerTag
      data-wide={fullWidth || undefined}
      data-feed-view={feedView}
      className={`intel-panel flex h-full w-full flex-col bg-[#090e18] ${
        fullWidth ? '' : 'border-l border-slate-800/95 lg:w-[454px] xl:w-[494px] 2xl:w-[548px]'
      }`}
    >
      {/* Command Header: Live Intel · Công nghệ & Cyber · Tin nóng · Chính sách · Thị trường · HPT */}
      <div className="intel-panel-tabs flex shrink-0 items-stretch border-b border-slate-800/95 bg-[#070b12]">
        <nav aria-label="Chuyên mục bảng Intel" className="grid min-w-0 flex-1 grid-cols-3 items-stretch md:flex md:overflow-x-auto">
        <button
          type="button"
          onClick={() => selectTab('intel')}
          aria-pressed={activeTab === 'intel'}
          className={`flex min-h-10 min-w-0 items-center justify-center gap-1 text-center lg:shrink-0 lg:whitespace-nowrap border-b-2 px-1 py-2 text-[13px] font-semibold transition md:flex-1 md:px-1.5 md:text-[13px] ${
            activeTab === 'intel'
              ? 'border-cyan-400 text-cyan-200'
              : 'border-transparent text-slate-400 hover:bg-slate-900/60 hover:text-slate-200'
          }`}
        >
          <Target size={13} className="shrink-0 max-md:hidden" />
          <span>Live Intel</span>
        </button>
        <button
          type="button"
          onPointerEnter={() => warmTab('techCyber')}
          onFocus={() => warmTab('techCyber')}
          onClick={() => selectTab('techCyber')}
          aria-pressed={activeTab === 'techCyber'}
          className={`flex min-h-10 min-w-0 items-center justify-center gap-1 text-center lg:shrink-0 lg:whitespace-nowrap border-b-2 px-1 py-2 text-[13px] font-semibold transition md:flex-1 md:px-1.5 md:text-[13px] ${
            activeTab === 'techCyber'
              ? 'border-cyan-400 text-cyan-200'
              : 'border-transparent text-slate-400 hover:bg-slate-900/60 hover:text-slate-200'
          }`}
        >
          <Cpu size={13} className="shrink-0 max-md:hidden" />
          <span>Công nghệ &amp; Cyber</span>
        </button>
        <button
          type="button"
          onPointerEnter={() => warmTab('news')}
          onFocus={() => warmTab('news')}
          onClick={() => selectTab('news')}
          aria-pressed={activeTab === 'news'}
          className={`flex min-h-10 min-w-0 items-center justify-center gap-1 text-center lg:shrink-0 lg:whitespace-nowrap border-b-2 px-1 py-2 text-[13px] font-semibold transition md:flex-1 md:px-1.5 md:text-[13px] ${
            activeTab === 'news'
              ? 'border-cyan-400 text-cyan-200'
              : 'border-transparent text-slate-400 hover:bg-slate-900/60 hover:text-slate-200'
          }`}
        >
          <Newspaper size={13} className="shrink-0 max-md:hidden" />
          <span>Tin nóng</span>
        </button>
        <button
          type="button"
          onPointerEnter={() => warmTab('policy')}
          onFocus={() => warmTab('policy')}
          onClick={() => selectTab('policy')}
          aria-pressed={activeTab === 'policy'}
          className={`flex min-h-10 min-w-0 items-center justify-center gap-1 text-center lg:shrink-0 lg:whitespace-nowrap border-b-2 px-1 py-2 text-[13px] font-semibold transition md:flex-1 md:px-1.5 md:text-[13px] ${
            activeTab === 'policy'
              ? 'border-cyan-400 text-cyan-200'
              : 'border-transparent text-slate-400 hover:bg-slate-900/60 hover:text-slate-200'
          }`}
        >
          <Scales size={13} className="shrink-0 max-md:hidden" />
          <span>Chính sách</span>
        </button>
        <button
          type="button"
          onPointerEnter={() => warmTab('markets')}
          onFocus={() => warmTab('markets')}
          onClick={() => selectTab('markets')}
          aria-pressed={activeTab === 'markets'}
          className={`flex min-h-10 min-w-0 items-center justify-center gap-1 text-center lg:shrink-0 lg:whitespace-nowrap border-b-2 px-1 py-2 text-[13px] font-semibold transition md:flex-1 md:px-1.5 md:text-[13px] ${
            activeTab === 'markets'
              ? 'border-cyan-400 text-cyan-200'
              : 'border-transparent text-slate-400 hover:bg-slate-900/60 hover:text-slate-200'
          }`}
        >
          <ChartLineUp size={13} className="shrink-0 max-md:hidden" />
          <span>Thị trường</span>
        </button>
        <button
          type="button"
          onPointerEnter={() => warmTab('hpt')}
          onFocus={() => warmTab('hpt')}
          onClick={() => selectTab('hpt')}
          aria-pressed={activeTab === 'hpt'}
          className={`flex min-h-10 min-w-0 items-center justify-center gap-1 text-center lg:shrink-0 lg:whitespace-nowrap border-b-2 px-1 py-2 text-[13px] font-semibold transition md:flex-1 md:px-1.5 md:text-[13px] ${
            activeTab === 'hpt'
              ? 'border-cyan-400 text-cyan-200'
              : 'border-transparent text-slate-400 hover:bg-slate-900/60 hover:text-slate-200'
          }`}
        >
          <Buildings size={13} className="shrink-0 max-md:hidden" />
          <span>HPT</span>
          {hptSentimentStats.neg > 0 ? (
            <span
              title={`${hptSentimentStats.neg} bài mang sắc thái tiêu cực cần chú ý`}
              className="h-1.5 w-1.5 shrink-0 rounded-full bg-rose-400"
            />
          ) : hptHasRecent24h ? (
            <span
              title="Có bài viết mới về HPT trong 24 giờ qua"
              className="h-1.5 w-1.5 shrink-0 rounded-full bg-emerald-400"
            />
          ) : null}
        </button>
        </nav>
        {fullWidth &&
          ['news', 'techCyber', 'policy', 'hpt'].includes(activeTab) &&
          !(activeTab === 'policy' && policyGraphActive) && (
          <div role="group" aria-label="Kiểu hiển thị tin" className="hidden shrink-0 items-center gap-0.5 border-l border-slate-800 px-2 lg:flex">
            {(
              [
                ['list', 'Danh sách', Rows],
                ['cards', 'Thẻ', SquaresFour],
              ] as const
            ).map(([id, label, Icon]) => (
              <button
                key={id}
                type="button"
                aria-pressed={feedView === id}
                onClick={() => chooseFeedView(id)}
                className={`inline-flex items-center gap-1 rounded px-2 py-1 text-xs font-medium transition ${
                  feedView === id ? 'bg-cyan-500/15 text-cyan-200' : 'text-slate-400 hover:text-slate-200'
                }`}
              >
                <Icon size={13} aria-hidden="true" />
                {label}
              </button>
            ))}
          </div>
        )}
        {onClose && (
          <button
            type="button"
            onClick={onClose}
            aria-label="Đóng bảng Intel"
            autoFocus
            className="flex min-h-11 min-w-11 shrink-0 items-center justify-center border-l border-slate-800 text-slate-200 hover:bg-slate-800 focus-visible:outline-2 focus-visible:outline-cyan-400"
          >
            <X size={20} aria-hidden="true" />
          </button>
        )}
      </div>

      <div className="relative flex min-h-0 flex-1 flex-col overflow-hidden">
        {(activeTab === 'intel' || cachedTabs.includes('intel')) && (
          <div
            className={activeTab === 'intel' ? 'spa-tab-active' : 'spa-tab-inactive'}
            aria-hidden={activeTab !== 'intel'}
            inert={activeTab !== 'intel' ? true : undefined}
          >
            <LiveIntelTab
              predictions={intelPredictions}
              googleTrends={intelTrends}
              worldAttention={intelAttention}
              news={intelNews}
              techCyber={intelTech}
              techEvents={techEvents}
              aiForecasts={aiForecasts}
              portWatch={intelPortWatch}
              vietnamEnv={intelVnEnv}
              spaceWeather={intelSpaceWx}
              cloudflareRadar={intelCfRadar}
              aiSitrep={intelSitrep}
              vnIndexPrice={intelVnIndexPrice}
              usdVndPrice={intelUsdVndPrice}
              compassScore={intelCompassScore}
              vnMacroScore={intelVnMacroScore}
              signalIntel={intelSignalIntel}
              forecastVerification={intelForecastVerification}
              vessels={intelVessels}
              geopolitics={intelGeopolitics}
              cyberThreats={intelCyber}
              gpsOutages={intelGps}
              earthquakes={intelQuakes}
              natural={intelNatural}
              predictionFlashes={intelActive ? predictionFlashes : EMPTY_FLASHES}
              refreshingIds={refreshingIds}
              onForceRefresh={onForceRefresh}
              streamConnected={streamConnected}
              translateVi={translateVi}
              onJumpToTechCyber={handleJumpToTechCyber}
              onJumpToNews={handleJumpToNews}
              onJumpToPolicy={handleJumpToPolicy}
              onOpenStockChart={handleJumpToMarketsStock}
            />
          </div>
        )}

        {(activeTab === 'techCyber' || cachedTabs.includes('techCyber')) && (
          <div
            className={activeTab === 'techCyber' ? 'spa-tab-active' : 'spa-tab-inactive'}
            aria-hidden={activeTab !== 'techCyber'}
            inert={activeTab !== 'techCyber' ? true : undefined}
          >
            <Suspense fallback={<TabLoadingFallback />}>
              <TechCyberTab
                techCyber={techSnapshot}
                aiBubble={techAiBubble}
                cyberThreats={techCyberPts}
                cloudflareRadar={techCfRadar}
                forecastVerification={techForecastVerification}
                refreshingIds={refreshingIds}
                onForceRefresh={onForceRefresh}
                translateVi={translateVi}
                onToggleTranslateVi={toggleTranslateVi}
                jumpPayload={techJumpPayload}
                onConsumeJump={handleConsumeTechJump}
              />
            </Suspense>
          </div>
        )}
        {(activeTab === 'news' || cachedTabs.includes('news')) && (
          <div
            className={activeTab === 'news' ? 'spa-tab-active' : 'spa-tab-inactive'}
            aria-hidden={activeTab !== 'news'}
            inert={activeTab !== 'news' ? true : undefined}
          >
            <Suspense fallback={<TabLoadingFallback />}>
              <NewsFirehoseTab
                news={firehoseNews}
                newsStreamStats={firehoseStats}
                freshNewsIds={firehoseFreshIds}
                translateVi={translateVi}
                onToggleTranslateVi={toggleTranslateVi}
                jumpPayload={newsJumpPayload}
                onConsumeJump={handleConsumeNewsJump}
                onOpenStockChart={handleJumpToMarketsStock}
              />
            </Suspense>
          </div>
        )}
        {(activeTab === 'policy' || cachedTabs.includes('policy')) && (
          <div
            className={activeTab === 'policy' ? 'spa-tab-active' : 'spa-tab-inactive'}
            aria-hidden={activeTab !== 'policy'}
            inert={activeTab !== 'policy' ? true : undefined}
          >
            <Suspense fallback={<TabLoadingFallback />}>
              <PolicyLegalTab
                policyLegal={policySnapshot}
                refreshingIds={refreshingIds}
                onForceRefresh={onForceRefresh}
                jumpPayload={policyJumpPayload}
                onConsumeJump={handleConsumePolicyJump}
                onSubViewChange={handlePolicySubViewChange}
                onOpenStockChart={handleJumpToMarketsStock}
                onJumpToHpt={handleJumpToHpt}
              />
            </Suspense>
          </div>
        )}
        {(activeTab === 'markets' || cachedTabs.includes('markets')) && (
          <div
            className={activeTab === 'markets' ? 'spa-tab-active' : 'spa-tab-inactive'}
            aria-hidden={activeTab !== 'markets'}
            inert={activeTab !== 'markets' ? true : undefined}
          >
            <Suspense fallback={<TabLoadingFallback />}>
              <MarketsMacroTab
                markets={mktSnapshot}
                predictions={mktPredictions}
                regimeHistory={mktRegimeHistory}
                portWatch={mktPortWatch}
                vietnamEnv={mktVnEnv}
                news={mktNews}
                hptItems={mktHptItems}
                signalIntel={mktSignalIntel}
                forecastVerification={mktForecastVerification}
                vessels={mktVessels}
                geopolitics={mktGeopolitics}
                priceFlashes={marketsActive ? priceFlashes : EMPTY_FLASHES}
                refreshingIds={refreshingIds}
                onForceRefresh={onForceRefresh}
                streamConnected={streamConnected}
                translateVi={translateVi}
                jumpStockPayload={stockJumpPayload}
                onConsumeStockJump={handleConsumeStockJump}
              />
            </Suspense>
          </div>
        )}
        {(activeTab === 'hpt' || cachedTabs.includes('hpt')) && (
          <div
            className={activeTab === 'hpt' ? 'spa-tab-active' : 'spa-tab-inactive'}
            aria-hidden={activeTab !== 'hpt'}
            inert={activeTab !== 'hpt' ? true : undefined}
          >
            <Suspense fallback={<TabLoadingFallback />}>
              <HptCorporateTab
                hptIntel={hptSnapshot}
                policyLegal={hptPolicy}
                techCyber={hptTech}
                cloudflareRadar={hptCfRadar}
                markets={hptMarkets}
                sourceStale={hptSourceStale}
                sentimentStats={hptFrozenStats}
                refreshingIds={refreshingIds}
                onForceRefresh={onForceRefresh}
                onOpenStockChart={handleJumpToMarketsStock}
              />
            </Suspense>
          </div>
        )}
      </div>
    </ContainerTag>
  );
});
