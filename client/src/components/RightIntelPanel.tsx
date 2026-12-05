import { Suspense, lazy, memo, startTransition, useCallback, useEffect, useMemo, useState } from 'react';
import {
  Buildings,
  ChartLineUp,
  Cpu,
  Newspaper,
  Scales,
  Target,
  X,
} from '@phosphor-icons/react';
import type {
  AiSitrepSnapshot,
  CollectorId,
  GeoPointFeature,
  GoogleTrendsSnapshot,
  HptCompanyIntelSnapshot,
  MarketSnapshot,
  NewsItem,
  NewsStreamStats,
  PolicyLegalSnapshot,
  PredictionItem,
  RegimeHistoryPoint,
  SpaceWeatherSnapshot,
  TechCyberSnapshot,
  VietnamEnvSnapshot,
  BootstrapResponse,
} from '@shared/types';
import type { FlashDirection } from '../hooks/useMonitorData';
import { LiveIntelTab } from './right-panel/LiveIntelTab';
import type { NewsJumpPayload } from './right-panel/NewsFirehoseTab';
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

export interface RightIntelPanelProps {
  markets: MarketSnapshot;
  predictions: PredictionItem[];
  googleTrends?: GoogleTrendsSnapshot;
  news: NewsItem[];
  techCyber?: TechCyberSnapshot;
  policyLegal?: PolicyLegalSnapshot;
  vietnamEnv?: VietnamEnvSnapshot;
  spaceWeather?: SpaceWeatherSnapshot;
  hptIntel?: HptCompanyIntelSnapshot;
  hptSourceStale?: boolean;
  aiSitrep?: AiSitrepSnapshot;
  regimeHistory?: RegimeHistoryPoint[];
  military: GeoPointFeature[];
  vessels: GeoPointFeature[];
  earthquakes?: GeoPointFeature[];
  threatLayers?: BootstrapResponse['layers'];
  geopolitics: GeoPointFeature[];
  cyberThreats: GeoPointFeature[];
  gpsOutages?: GeoPointFeature[];
  newsStreamStats?: NewsStreamStats;
  freshNewsIds?: ReadonlySet<string>;
  priceFlashes: Record<string, FlashDirection>;
  predictionFlashes?: Record<string, FlashDirection>;
  refreshingIds?: ReadonlySet<string>;
  onForceRefresh?: (collectorId: CollectorId | 'polymarket-news') => void;
  streamConnected: boolean;
  onFlyToLocation: (lat: number, lon: number, zoom?: number) => void;
  onOpenWindy?: () => void;
  onClose?: () => void;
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
  news,
  techCyber,
  policyLegal,
  vietnamEnv,
  spaceWeather,
  hptIntel,
  hptSourceStale,
  aiSitrep,
  regimeHistory = [],
  military,
  vessels,
  earthquakes = [],
  threatLayers,
  geopolitics,
  cyberThreats,
  gpsOutages = [],
  newsStreamStats,
  freshNewsIds,
  priceFlashes,
  predictionFlashes = {},
  refreshingIds,
  onForceRefresh,
  streamConnected,
  onFlyToLocation,
  onOpenWindy,
  onClose,
  externalNavRequest = null,
  onActiveTabChange,
}: RightIntelPanelProps) {
  const [activeTab, setActiveTab] = useState<RightTabId>('intel');
  const [cachedTabs, setCachedTabs] = useState<RightTabId[]>(['intel']);
  const [translateVi, setTranslateVi] = useState<boolean>(true);
  const [techJumpPayload, setTechJumpPayload] = useState<TechCyberJumpPayload | null>(null);
  const [newsJumpPayload, setNewsJumpPayload] = useState<NewsJumpPayload | null>(null);
  const [stockJumpPayload, setStockJumpPayload] = useState<{ symbol: string; seq: number } | null>(null);

  const activateTabWithLru = useCallback((nextTab: RightTabId) => {
    setActiveTab(nextTab);
    setCachedTabs((prev) => pushRecentTab(prev, nextTab));
  }, []);

  const selectTab = useCallback(
    (nextTab: RightTabId) => {
      void TAB_PRELOADERS[nextTab]?.();
      startTransition(() => {
        activateTabWithLru(nextTab);
      });
      onActiveTabChange?.(nextTab);
    },
    [activateTabWithLru, onActiveTabChange],
  );

  const handleJumpToMarketsStock = useCallback(
    (symbol: string) => {
      void loadMarketsMacroTab();
      startTransition(() => {
        activateTabWithLru('markets');
        setStockJumpPayload((prev) => ({ symbol, seq: (prev?.seq ?? 0) + 1 }));
      });
      onActiveTabChange?.('markets');
    },
    [activateTabWithLru, onActiveTabChange],
  );

  useEffect(() => {
    if (!externalNavRequest) return;
    const { tab, scanIoc, stockSymbol } = externalNavRequest;
    void TAB_PRELOADERS[tab]?.();
    startTransition(() => {
      activateTabWithLru(tab);
      if (tab === 'techCyber' && scanIoc) {
        setTechJumpPayload((prev) => ({ seq: (prev?.seq ?? 0) + 1, scanIoc }));
      }
      if (tab === 'markets' && stockSymbol) {
        setStockJumpPayload((prev) => ({ symbol: stockSymbol, seq: (prev?.seq ?? 0) + 1 }));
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
      startTransition(() => {
        activateTabWithLru('techCyber');
        setTechJumpPayload((prev) => ({
          seq: (prev?.seq ?? 0) + 1,
          ...opts,
        }));
      });
      onActiveTabChange?.('techCyber');
    },
    [activateTabWithLru, onActiveTabChange],
  );

  const handleJumpToNews = useCallback(
    (query: string) => {
      void loadNewsFirehoseTab();
      startTransition(() => {
        activateTabWithLru('news');
        setNewsJumpPayload((prev) => ({
          seq: (prev?.seq ?? 0) + 1,
          query,
        }));
      });
      onActiveTabChange?.('news');
    },
    [activateTabWithLru, onActiveTabChange],
  );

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

  return (
    <aside className="intel-panel flex h-full w-full flex-col border-l border-slate-800/95 bg-[#090e18] lg:w-[454px] xl:w-[494px] 2xl:w-[548px]">
      {/* Command Header: Live Intel · AI & ML · Tin nóng · Chính sách · Thị trường · HPT */}
      <div className="flex shrink-0 items-stretch border-b border-slate-800/95 bg-[#070b12]">
        <nav aria-label="Chuyên mục bảng Intel" className="grid min-w-0 flex-1 grid-cols-3 items-stretch lg:flex lg:overflow-x-auto">
        <button
          type="button"
          onClick={() => selectTab('intel')}
          aria-pressed={activeTab === 'intel'}
          className={`flex min-h-11 shrink-0 items-center justify-center gap-1 whitespace-nowrap border-b-2 px-2 py-2.5 text-[13px] font-semibold transition lg:flex-1 lg:px-1 lg:text-xs xl:text-xs ${
            activeTab === 'intel'
              ? 'border-fuchsia-400 bg-fuchsia-500/12 text-fuchsia-200'
              : 'border-transparent text-slate-400 hover:text-slate-200'
          }`}
        >
          <Target size={13} className="shrink-0" />
          <span>Live Intel</span>
        </button>
        <button
          type="button"
          onPointerEnter={() => warmTab('techCyber')}
          onFocus={() => warmTab('techCyber')}
          onClick={() => selectTab('techCyber')}
          aria-pressed={activeTab === 'techCyber'}
          className={`flex min-h-11 shrink-0 items-center justify-center gap-1 whitespace-nowrap border-b-2 px-2 py-2.5 text-[13px] font-semibold transition lg:flex-1 lg:px-1 lg:text-xs xl:text-xs ${
            activeTab === 'techCyber'
              ? 'border-violet-400 bg-violet-500/12 text-violet-200'
              : 'border-transparent text-slate-400 hover:text-slate-200'
          }`}
        >
          <Cpu size={13} className="shrink-0" />
          <span>AI &amp; ML</span>
        </button>
        <button
          type="button"
          onPointerEnter={() => warmTab('news')}
          onFocus={() => warmTab('news')}
          onClick={() => selectTab('news')}
          aria-pressed={activeTab === 'news'}
          className={`flex min-h-11 shrink-0 items-center justify-center gap-1 whitespace-nowrap border-b-2 px-2 py-2.5 text-[13px] font-semibold transition lg:flex-1 lg:px-1 lg:text-xs xl:text-xs ${
            activeTab === 'news'
              ? 'border-cyan-400 bg-cyan-500/10 text-cyan-200'
              : 'border-transparent text-slate-400 hover:text-slate-200'
          }`}
        >
          <Newspaper size={13} className="shrink-0" />
          <span>Tin nóng</span>
        </button>
        <button
          type="button"
          onPointerEnter={() => warmTab('policy')}
          onFocus={() => warmTab('policy')}
          onClick={() => selectTab('policy')}
          aria-pressed={activeTab === 'policy'}
          className={`flex min-h-11 shrink-0 items-center justify-center gap-1 whitespace-nowrap border-b-2 px-2 py-2.5 text-[13px] font-semibold transition lg:flex-1 lg:px-1 lg:text-xs xl:text-xs ${
            activeTab === 'policy'
              ? 'border-amber-400 bg-amber-500/12 text-amber-200'
              : 'border-transparent text-slate-400 hover:text-slate-200'
          }`}
        >
          <Scales size={13} className="shrink-0" />
          <span>Chính sách</span>
        </button>
        <button
          type="button"
          onPointerEnter={() => warmTab('markets')}
          onFocus={() => warmTab('markets')}
          onClick={() => selectTab('markets')}
          aria-pressed={activeTab === 'markets'}
          className={`flex min-h-11 shrink-0 items-center justify-center gap-1 whitespace-nowrap border-b-2 px-2 py-2.5 text-[13px] font-semibold transition lg:flex-1 lg:px-1 lg:text-xs xl:text-xs ${
            activeTab === 'markets'
              ? 'border-cyan-400 bg-cyan-500/10 text-cyan-200'
              : 'border-transparent text-slate-400 hover:text-slate-200'
          }`}
        >
          <ChartLineUp size={13} className="shrink-0" />
          <span>Thị trường</span>
        </button>
        <button
          type="button"
          onPointerEnter={() => warmTab('hpt')}
          onFocus={() => warmTab('hpt')}
          onClick={() => selectTab('hpt')}
          aria-pressed={activeTab === 'hpt'}
          className={`flex min-h-11 shrink-0 items-center justify-center gap-1 whitespace-nowrap border-b-2 px-2 py-2.5 text-[13px] font-semibold transition lg:flex-1 lg:px-1 lg:text-xs xl:text-xs ${
            activeTab === 'hpt'
              ? 'border-emerald-400 bg-emerald-500/12 text-emerald-200'
              : 'border-transparent text-slate-400 hover:text-slate-200'
          }`}
        >
          <Buildings size={13} className="shrink-0" />
          <span>HPT</span>
          {hptSentimentStats.neg > 0 ? (
            <span
              title={`${hptSentimentStats.neg} bài mang sắc thái tiêu cực cần chú ý`}
              className="h-1.5 w-1.5 shrink-0 rounded-full bg-rose-400 shadow-[0_0_6px_rgba(251,113,133,0.9)]"
            />
          ) : hptHasRecent24h ? (
            <span
              title="Có bài viết mới về HPT trong 24 giờ qua"
              className="h-1.5 w-1.5 shrink-0 rounded-full bg-emerald-400 shadow-[0_0_6px_rgba(52,211,153,0.85)]"
            />
          ) : null}
        </button>
        </nav>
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
              predictions={predictions}
              googleTrends={googleTrends}
              news={news}
              techCyber={techCyber}
              policyLegal={policyLegal}
              vietnamEnv={vietnamEnv}
              spaceWeather={spaceWeather}
              aiSitrep={aiSitrep}
              military={military}
              vessels={vessels}
              earthquakes={earthquakes}
              threatLayers={threatLayers}
              geopolitics={geopolitics}
              cyberThreats={cyberThreats}
              gpsOutages={gpsOutages}
              predictionFlashes={activeTab === 'intel' ? predictionFlashes : EMPTY_FLASHES}
              refreshingIds={refreshingIds}
              onForceRefresh={onForceRefresh}
              streamConnected={streamConnected}
              onFlyToLocation={onFlyToLocation}
              onOpenWindy={onOpenWindy}
              translateVi={translateVi}
              onToggleTranslateVi={toggleTranslateVi}
              onJumpToTechCyber={handleJumpToTechCyber}
              onJumpToNews={handleJumpToNews}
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
                techCyber={techCyber}
                cyberThreats={cyberThreats}
                refreshingIds={refreshingIds}
                onForceRefresh={onForceRefresh}
                onFlyToLocation={onFlyToLocation}
                translateVi={translateVi}
                onToggleTranslateVi={toggleTranslateVi}
                jumpPayload={techJumpPayload}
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
                news={news}
                newsStreamStats={newsStreamStats}
                freshNewsIds={freshNewsIds}
                onFlyToLocation={onFlyToLocation}
                translateVi={translateVi}
                onToggleTranslateVi={toggleTranslateVi}
                jumpPayload={newsJumpPayload}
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
                policyLegal={policyLegal}
                refreshingIds={refreshingIds}
                onForceRefresh={onForceRefresh}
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
                markets={markets}
                predictions={predictions}
                regimeHistory={regimeHistory}
                military={military}
                vessels={vessels}
                geopolitics={geopolitics}
                priceFlashes={activeTab === 'markets' ? priceFlashes : EMPTY_FLASHES}
                refreshingIds={refreshingIds}
                onForceRefresh={onForceRefresh}
                streamConnected={streamConnected}
                onFlyToLocation={onFlyToLocation}
                translateVi={translateVi}
                jumpStockPayload={stockJumpPayload}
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
                hptIntel={hptIntel}
                sourceStale={hptSourceStale}
                sentimentStats={hptSentimentStats}
                refreshingIds={refreshingIds}
                onForceRefresh={onForceRefresh}
                onFlyToLocation={onFlyToLocation}
                onOpenStockChart={handleJumpToMarketsStock}
              />
            </Suspense>
          </div>
        )}
      </div>
    </aside>
  );
});
