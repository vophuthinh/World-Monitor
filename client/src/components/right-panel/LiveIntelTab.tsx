import { Suspense, lazy, memo, useCallback, useEffect, useMemo, useState } from 'react';
import { Translate } from '@phosphor-icons/react';
import {
  type IntelTopicId,
  classifyLiveIntelTopics,
  computeCountryInstabilityScores,
  computeGlobalThreat24h,
  computeTheaterPostures,
  detectTrendingSpikes,
  selectTopHotPolymarket,
} from '@shared/intelligence';
import type {
  AiAskResponse,
  AiSitrepSnapshot,
  CollectorId,
  GeoPointFeature,
  GoogleTrendGeo,
  GoogleTrendsSnapshot,
  NewsItem,
  PolicyLegalSnapshot,
  PredictionItem,
  SpaceWeatherSnapshot,
  TechCyberSnapshot,
  VietnamEnvSnapshot,
} from '@shared/types';
import { ThreatSummaryBar } from './ThreatSummaryBar';
import { AiSitrepCopilotSection } from './AiSitrepCopilotSection';
import { TheaterPostureSection } from './TheaterPostureSection';
import { WatchlistSection } from './WatchlistSection';
import { TrendingSpikesSection } from './TrendingSpikesSection';
import { InstabilityIndexSection } from './InstabilityIndexSection';
import { GoogleTrendsSection } from './GoogleTrendsSection';
import { IntelFeedsSection } from './IntelFeedsSection';
import { PolymarketSection } from './PolymarketSection';
import { VietnamEnvSection } from './VietnamEnvSection';
import type { FlashDirection } from '../../hooks/useMonitorData';

const LazySpaceWeatherSection = lazy(() =>
  import('./SpaceWeatherSection').then((m) => ({ default: m.SpaceWeatherSection })),
);
const LazyCountryLookupSection = lazy(() =>
  import('./CountryLookupSection').then((m) => ({ default: m.CountryLookupSection })),
);

export interface LiveIntelTabProps {
  predictions: PredictionItem[];
  googleTrends?: GoogleTrendsSnapshot;
  news: NewsItem[];
  techCyber?: TechCyberSnapshot;
  policyLegal?: PolicyLegalSnapshot;
  vietnamEnv?: VietnamEnvSnapshot;
  spaceWeather?: SpaceWeatherSnapshot;
  aiSitrep?: AiSitrepSnapshot;
  military: GeoPointFeature[];
  vessels: GeoPointFeature[];
  earthquakes: GeoPointFeature[];
  /** Unfiltered layers for the global score. */
  threatLayers?: Parameters<typeof computeGlobalThreat24h>[0];
  geopolitics: GeoPointFeature[];
  cyberThreats: GeoPointFeature[];
  gpsOutages?: GeoPointFeature[];
  predictionFlashes: Record<string, FlashDirection>;
  refreshingIds?: ReadonlySet<string>;
  onForceRefresh?: (collectorId: CollectorId | 'polymarket-news') => void;
  streamConnected: boolean;
  onFlyToLocation: (lat: number, lon: number, zoom?: number) => void;
  onOpenWindy?: () => void;
  translateVi: boolean;
  onToggleTranslateVi: () => void;
  onJumpToTechCyber: (opts: { query?: string; scanIoc?: string }) => void;
  onJumpToNews: (query: string) => void;
}

export const LiveIntelTab = memo(function LiveIntelTab({
  predictions,
  googleTrends,
  news,
  techCyber,
  policyLegal,
  vietnamEnv,
  spaceWeather,
  aiSitrep,
  military,
  vessels,
  earthquakes,
  threatLayers,
  geopolitics,
  cyberThreats,
  gpsOutages,
  predictionFlashes,
  refreshingIds,
  onForceRefresh,
  streamConnected,
  onFlyToLocation,
  onOpenWindy,
  translateVi,
  onToggleTranslateVi,
  onJumpToTechCyber,
  onJumpToNews,
}: LiveIntelTabProps) {
  const [intelTopic, setIntelTopic] = useState<IntelTopicId | 'c2_ioc'>('cyber');
  const [trendGeo, setTrendGeo] = useState<GoogleTrendGeo>('VN');

  const [localSitrep, setLocalSitrep] = useState<AiSitrepSnapshot | null>(null);
  const [sitrepRefreshing, setSitrepRefreshing] = useState(false);
  const [sitrepError, setSitrepError] = useState<string | null>(null);
  const [askInput, setAskInput] = useState('');
  const [askLoading, setAskLoading] = useState(false);
  const [askError, setAskError] = useState<string | null>(null);
  const [askReply, setAskReply] = useState<AiAskResponse | null>(null);

  const currentSitrep = aiSitrep?.format === 'daily-v2' ? aiSitrep : null;
  const effectiveSitrep = localSitrep && (!currentSitrep || localSitrep.generatedAt >= currentSitrep.generatedAt)
    ? localSitrep : currentSitrep;

  const refreshAiSitrep = useCallback(async () => {
    setSitrepRefreshing(true);
    setSitrepError(null);
    try {
      const resp = await fetch('/api/ai-sitrep/refresh', { method: 'POST' });
      const body = await resp.json() as AiSitrepSnapshot & { error?: string };
      if (!resp.ok) throw new Error(body.error || `HTTP ${resp.status}`);
      if (body.format !== 'daily-v2') throw new Error('Bản tin chưa đúng định dạng mới. Hãy thử lại.');
      setLocalSitrep(body);
    } catch (error) {
      setSitrepError(error instanceof Error ? error.message : 'Không thể cập nhật bản tin.');
    } finally {
      setSitrepRefreshing(false);
    }
  }, []);

  const submitAiQuestion = useCallback(
    async (overridePrompt?: string) => {
      const q = (overridePrompt ?? askInput).trim();
      if (!q) return;
      if (overridePrompt) setAskInput(overridePrompt);
      setAskLoading(true);
      setAskError(null);
      setAskReply(null);
      try {
        const resp = await fetch('/api/ai-ask', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ question: q }),
        });
        const body = (await resp.json()) as AiAskResponse & { error?: string };
        if (!resp.ok || body.error) {
          throw new Error(body.error || `HTTP ${resp.status}`);
        }
        setAskReply(body);
      } catch (err) {
        setAskError(err instanceof Error ? err.message : 'Không thể kết nối Trợ lý AI');
      } finally {
        setAskLoading(false);
      }
    },
    [askInput],
  );

  const [watchlistTerms, setWatchlistTerms] = useState<string[]>(() => {
    try {
      const raw = localStorage.getItem('wm_watchlist_v1');
      if (raw) {
        const parsed = JSON.parse(raw);
        if (Array.isArray(parsed) && parsed.length > 0) return parsed.slice(0, 10);
      }
    } catch {
      // Ignore storage errors
    }
    return ['Biển Đông', 'Nghị quyết 57', 'Zero-Day', 'TSMC'];
  });
  const [newWatchTerm, setNewWatchTerm] = useState('');
  const [selectedWatchTerm, setSelectedWatchTerm] = useState<string | null>(null);

  useEffect(() => {
    try {
      localStorage.setItem('wm_watchlist_v1', JSON.stringify(watchlistTerms));
    } catch {
      // Ignore storage errors
    }
  }, [watchlistTerms]);

  const techItems = techCyber?.items ?? [];

  const theaterPostures = useMemo(
    () => computeTheaterPostures({ military, vessels, geopolitics, cyberThreats }),
    [military, vessels, geopolitics, cyberThreats],
  );

  const globalThreat = useMemo(
    () => computeGlobalThreat24h(threatLayers ?? { military, vessels, geopolitics, cyberThreats, earthquakes }, Date.now()),
    [threatLayers, military, vessels, geopolitics, cyberThreats, earthquakes],
  );

  const ciiScores = useMemo(
    () => computeCountryInstabilityScores({ geopolitics, military, cyberThreats, news }),
    [geopolitics, military, cyberThreats, news],
  );

  const intelTopicBuckets = useMemo(
    () => classifyLiveIntelTopics(news, techItems),
    [news, techItems],
  );

  const trendingSpikes = useMemo(
    () => detectTrendingSpikes(news, techItems),
    [news, techItems],
  );

  const watchlistHitsMap = useMemo(() => {
    const out = new Map<
      string,
      Array<{ id: string; title: string; source: string; url: string; publishedAt: number }>
    >();
    for (const term of watchlistTerms) {
      const q = term.trim().toLowerCase();
      if (!q) continue;
      const matches: Array<{ id: string; title: string; source: string; url: string; publishedAt: number }> = [];
      for (const n of news) {
        if (`${n.title} ${n.titleVi ?? ''} ${n.matchedLocation ?? ''}`.toLowerCase().includes(q)) {
          matches.push({
            id: `wl-n:${n.id}`,
            title: translateVi ? n.titleVi || n.title : n.title,
            source: n.source,
            url: n.url,
            publishedAt: n.publishedAt,
          });
        }
      }
      for (const t of techItems) {
        if (`${t.title} ${t.titleVi ?? ''} ${t.cveId ?? ''}`.toLowerCase().includes(q)) {
          matches.push({
            id: `wl-t:${t.id}`,
            title: translateVi ? t.titleVi || t.title : t.title,
            source: t.source,
            url: t.url,
            publishedAt: t.publishedAt,
          });
        }
      }
      for (const p of policyLegal?.items ?? []) {
        if (`${p.title} ${p.docCode ?? ''} ${p.sector}`.toLowerCase().includes(q)) {
          matches.push({
            id: `wl-p:${p.id}`,
            title: p.title,
            source: p.source,
            url: p.pdfUrl ?? p.url,
            publishedAt: p.publishedAt,
          });
        }
      }
      out.set(term, matches.sort((a, b) => b.publishedAt - a.publishedAt).slice(0, 8));
    }
    return out;
  }, [watchlistTerms, news, techItems, policyLegal?.items, translateVi]);

  const top5HotPolymarket = useMemo(() => selectTopHotPolymarket(predictions, 5), [predictions]);

  const activeGoogleTrends = useMemo(
    () => (trendGeo === 'VN' ? googleTrends?.vn ?? [] : googleTrends?.global ?? []),
    [googleTrends, trendGeo],
  );

  return (
    <div className="flex-1 space-y-3.5 overflow-y-auto p-2.5">
      <header className="rounded-md border border-slate-700 bg-slate-900 p-3">
        <p className="text-xs font-semibold uppercase tracking-wider text-cyan-300">Live Intel</p>
        <h2 className="mt-1 text-base font-semibold text-slate-100">Tổng quan tình hình</h2>
        <p className="mt-1 text-xs text-slate-400">Bản tin, thông tin khu vực và các chủ đề đang theo dõi.</p>
        <nav aria-label="Đi tới mục Live Intel" className="mt-3 flex flex-wrap gap-x-4 gap-y-2 text-sm font-semibold text-cyan-300">
          <a className="underline underline-offset-2" href="#intel-briefing">Bản tin AI</a>
          <a className="underline underline-offset-2" href="#intel-region">Khu vực &amp; thời tiết</a>
          <a className="underline underline-offset-2" href="#intel-watchlist">Theo dõi chủ đề</a>
          <a className="underline underline-offset-2" href="#intel-feeds">Tin &amp; tín hiệu</a>
        </nav>
      </header>
      {/* Top Bar: Global Threat DEFCON + Live Telemetry Summary + Translate Toggle */}
      <ThreatSummaryBar globalThreat={globalThreat} military={military} vessels={vessels} cyberThreats={cyberThreats} translateVi={translateVi} onToggleTranslateVi={onToggleTranslateVi} />

      {/* 0. Groq LPU AI Executive Sitrep & Interactive "Ask Monitor" Copilot */}
      <div id="intel-briefing" className="scroll-mt-3">
        <AiSitrepCopilotSection effectiveSitrep={effectiveSitrep} sitrepRefreshing={sitrepRefreshing} sitrepError={sitrepError} refreshAiSitrep={refreshAiSitrep} askInput={askInput} setAskInput={setAskInput} askLoading={askLoading} askError={askError} askReply={askReply} setAskReply={setAskReply} submitAiQuestion={submitAiQuestion} />
      </div>

      {/* 1. AI Strategic Theater Posture (6 Operational Theaters) */}
      <div id="intel-region" className="scroll-mt-3">
        <TheaterPostureSection theaterPostures={theaterPostures} onFlyToLocation={onFlyToLocation} />
      </div>

      {/* 1b. Vietnam Marine Weather, UV/Rain, AQI & NCHMF Storm Alerts */}
      <Suspense fallback={null}>
        <LazyCountryLookupSection />
      </Suspense>
      {vietnamEnv && vietnamEnv.locations.length > 0 && (
        <VietnamEnvSection
          vietnamEnv={vietnamEnv}
          onFlyToLocation={onFlyToLocation}
          onForceRefresh={onForceRefresh}
          onOpenWindy={onOpenWindy}
          refreshingIds={refreshingIds}
        />
      )}
      {spaceWeather && (
        <div className="perf-section-deferred">
          <Suspense fallback={null}>
            <LazySpaceWeatherSection
              spaceWeather={spaceWeather}
              gpsOutagesCount={gpsOutages?.length ?? 0}
              onForceRefresh={onForceRefresh}
              refreshingIds={refreshingIds}
            />
          </Suspense>
        </div>
      )}

      {/* 2. Polymarket Top 5 Hottest Realtime */}
      <div className="perf-section-deferred">
        <PolymarketSection
          top5HotPolymarket={top5HotPolymarket}
          predictionFlashes={predictionFlashes}
          streamConnected={streamConnected}
          translateVi={translateVi}
          onForceRefresh={onForceRefresh}
          refreshingIds={refreshingIds}
        />
      </div>

      {/* 3. Google Trends Realtime */}
      <div className="perf-section-deferred">
        <GoogleTrendsSection
          activeGoogleTrends={activeGoogleTrends}
          googleTrends={googleTrends}
          trendGeo={trendGeo}
          setTrendGeo={setTrendGeo}
          translateVi={translateVi}
          onFlyToLocation={onFlyToLocation}
          onForceRefresh={onForceRefresh}
          refreshingIds={refreshingIds}
        />
      </div>

      {/* 4. Custom Watchlist Keyword Alerts */}
      <div id="intel-watchlist" className="perf-section-deferred scroll-mt-3">
        <WatchlistSection watchlistTerms={watchlistTerms} setWatchlistTerms={setWatchlistTerms} newWatchTerm={newWatchTerm} setNewWatchTerm={setNewWatchTerm} selectedWatchTerm={selectedWatchTerm} setSelectedWatchTerm={setSelectedWatchTerm} watchlistHitsMap={watchlistHitsMap} />
      </div>

      {/* 5. Surging Keywords & CVE Spike Detector */}
      <div id="intel-feeds" className="perf-section-deferred scroll-mt-3">
        <TrendingSpikesSection trendingSpikes={trendingSpikes} onJumpToNews={onJumpToNews} onJumpToTechCyber={onJumpToTechCyber} />
      </div>

      {/* 6. Live Intelligence Feeds & Cyber IOCs */}
      <div className="perf-section-deferred">
        <IntelFeedsSection
          cyberThreats={cyberThreats}
          intelTopic={intelTopic}
          setIntelTopic={setIntelTopic}
          intelTopicBuckets={intelTopicBuckets}
          translateVi={translateVi}
          onFlyToLocation={onFlyToLocation}
          onJumpToTechCyber={onJumpToTechCyber}
        />
      </div>

      {/* 7. Country Instability & Strategic Risk Index (CII) */}
      <div className="perf-section-deferred">
        <InstabilityIndexSection ciiScores={ciiScores} onFlyToLocation={onFlyToLocation} />
      </div>
    </div>
  );
});

export default LiveIntelTab;
