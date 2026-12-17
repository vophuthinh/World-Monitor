import { Suspense, lazy, memo, useCallback, useEffect, useMemo, useRef, useState, type MouseEvent } from 'react';
import {
  type IntelTopicId,
  classifyLiveIntelTopics,
  computeCountryInstabilityScores,
  computeTheaterPostures,
  detectTrendingSpikes,
  selectTopHotPolymarket,
} from '@shared/intelligence';
import type {
  AiAskResponse,
  AiSitrepSnapshot,
  CloudflareRadarSnapshot,
  CollectorId,
  GeoPointFeature,
  GoogleTrendGeo,
  GoogleTrendsSnapshot,
  TechEventsSnapshot,
  AiForecastsSnapshot,
  ForecastVerificationSummary,
  MarketSnapshot,
  WorldAttentionSnapshot,
  NewsItem,
  PortWatchSnapshot,
  PredictionItem,
  SpaceWeatherSnapshot,
  TechCyberSnapshot,
  VietnamEnvSnapshot,
  WorkstationSignalSnapshot,
} from '@shared/types';
import { AiSitrepCopilotSection } from './AiSitrepCopilotSection';
import { CorridorEscalationForecardSection } from './CorridorEscalationForecardSection';
import { DeltaBriefingSection } from './DeltaBriefingSection';
import { TheaterPostureSection } from './TheaterPostureSection';
import type { ResolvedCloudWord } from '@shared/keyword-cloud';
import { KeywordCloudSection } from './KeywordCloudSection';
import { LeadStoriesSection } from './LeadStoriesSection';
import { TrendingSpikesSection } from './TrendingSpikesSection';
import { InstabilityIndexSection } from './InstabilityIndexSection';
import { GoogleTrendsSection } from './GoogleTrendsSection';
import { TechEventsSection } from './TechEventsSection';
import { AiForecastsSection } from './AiForecastsSection';
import { IntelFeedsSection } from './IntelFeedsSection';
import { PolymarketSection } from './PolymarketSection';
import { RegionalHazardsSection } from './RegionalHazardsSection';
import { CloudflareRadarSection } from './CloudflareRadarSection';
import { ReserveSpace } from './shared';
import { VietnamEnvSection } from './VietnamEnvSection';
import { safeHref } from '../../lib/safe-href';
import { type FlashDirection, notifyAiSitrepUpdated } from '../../hooks/useMonitorData';

const LazySpaceWeatherSection = lazy(() =>
  import('./SpaceWeatherSection').then((m) => ({ default: m.SpaceWeatherSection })),
);
const LazyNewsByCountrySection = lazy(() =>
  import('./NewsByCountrySection').then((m) => ({ default: m.NewsByCountrySection })),
);

export function countActiveGpsBgpOutages(items?: readonly GeoPointFeature[]): number {
  if (!Array.isArray(items) || items.length === 0) return 0;
  let count = 0;
  for (const item of items) {
    if (!item) continue;
    if (
      item.category === 'bgp_watch' ||
      item.meta?.status === 'NOMINAL' ||
      item.severity === 'info'
    ) {
      continue;
    }
    count += 1;
  }
  return count;
}

export interface LiveIntelTabProps {
  predictions: PredictionItem[];
  googleTrends?: GoogleTrendsSnapshot;
  worldAttention?: WorldAttentionSnapshot;
  news: NewsItem[];
  techCyber?: TechCyberSnapshot;
  techEvents?: TechEventsSnapshot;
  aiForecasts?: AiForecastsSnapshot;
  portWatch?: PortWatchSnapshot;
  vietnamEnv?: VietnamEnvSnapshot;
  spaceWeather?: SpaceWeatherSnapshot;
  cloudflareRadar?: CloudflareRadarSnapshot;
  aiSitrep?: AiSitrepSnapshot;
  vnIndexPrice?: number;
  usdVndPrice?: number;
  compassScore?: number;
  vnMacroScore?: number;
  markets?: MarketSnapshot;
  signalIntel?: WorkstationSignalSnapshot;
  forecastVerification?: ForecastVerificationSummary;
  vessels: GeoPointFeature[];
  geopolitics: GeoPointFeature[];
  cyberThreats: GeoPointFeature[];
  gpsOutages?: GeoPointFeature[];
  earthquakes?: GeoPointFeature[];
  natural?: GeoPointFeature[];
  predictionFlashes: Record<string, FlashDirection>;
  refreshingIds?: ReadonlySet<string>;
  onForceRefresh?: (collectorId: CollectorId | 'polymarket-news') => void;
  streamConnected: boolean;
  translateVi: boolean;
  onJumpToTechCyber: (opts: { query?: string; scanIoc?: string }) => void;
  onJumpToNews: (query: string) => void;
  onJumpToPolicy?: (query: string) => void;
  onOpenStockChart?: (symbol: string) => void;
}

export const LiveIntelTab = memo(function LiveIntelTab({
  predictions,
  googleTrends,
  worldAttention,
  news,
  techCyber,
  techEvents,
  aiForecasts,
  portWatch,
  vietnamEnv,
  spaceWeather,
  cloudflareRadar,
  aiSitrep,
  vnIndexPrice,
  usdVndPrice,
  compassScore,
  vnMacroScore,
  markets,
  signalIntel,
  forecastVerification,
  vessels,
  geopolitics,
  cyberThreats,
  gpsOutages,
  earthquakes,
  natural,
  predictionFlashes,
  refreshingIds,
  onForceRefresh,
  streamConnected,
  translateVi,
  onJumpToTechCyber,
  onJumpToNews,
  onJumpToPolicy: _onJumpToPolicy,
  onOpenStockChart,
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

  const sitrepAbortRef = useRef<AbortController | null>(null);
  const askAbortRef = useRef<AbortController | null>(null);

  useEffect(() => {
    return () => {
      sitrepAbortRef.current?.abort();
      askAbortRef.current?.abort();
    };
  }, []);

  const currentSitrep = aiSitrep?.format === 'daily-v2' ? aiSitrep : null;
  const effectiveSitrep = localSitrep && (!currentSitrep || localSitrep.generatedAt >= currentSitrep.generatedAt)
    ? localSitrep : currentSitrep;

  const refreshAiSitrep = useCallback(async () => {
    sitrepAbortRef.current?.abort();
    const ctrl = new AbortController();
    sitrepAbortRef.current = ctrl;
    setSitrepRefreshing(true);
    setSitrepError(null);
    try {
      const resp = await fetch('/api/ai-sitrep/refresh', {
        method: 'POST',
        signal: ctrl.signal,
      });
      const body = await resp.json() as AiSitrepSnapshot & { error?: string };
      if (!resp.ok) throw new Error(body.error || `HTTP ${resp.status}`);
      if (body.format !== 'daily-v2') throw new Error('Bản tin chưa đúng định dạng mới. Hãy thử lại.');
      if (!ctrl.signal.aborted) {
        setLocalSitrep(body);
        notifyAiSitrepUpdated(body);
      }
    } catch (error) {
      if (ctrl.signal.aborted) return;
      setSitrepError(error instanceof Error ? error.message : 'Không thể cập nhật bản tin.');
    } finally {
      if (sitrepAbortRef.current === ctrl) {
        setSitrepRefreshing(false);
      }
    }
  }, []);

  const submitAiQuestion = useCallback(
    async (overridePrompt?: string) => {
      const q = (overridePrompt ?? askInput).trim();
      if (!q) return;
      if (overridePrompt) setAskInput(overridePrompt);
      askAbortRef.current?.abort();
      const ctrl = new AbortController();
      askAbortRef.current = ctrl;
      setAskLoading(true);
      setAskError(null);
      setAskReply(null);
      try {
        const resp = await fetch('/api/ai-ask', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ question: q }),
          signal: ctrl.signal,
        });
        const body = (await resp.json()) as AiAskResponse & { error?: string };
        if (!resp.ok || body.error) {
          throw new Error(body.error || `HTTP ${resp.status}`);
        }
        if (!ctrl.signal.aborted) {
          setAskReply(body);
        }
      } catch (err) {
        if (ctrl.signal.aborted) return;
        setAskError(err instanceof Error ? err.message : 'Không thể kết nối Trợ lý AI');
      } finally {
        if (askAbortRef.current === ctrl) {
          setAskLoading(false);
        }
      }
    },
    [askInput],
  );

  const techItems = techCyber?.items ?? [];

  const theaterPostures = useMemo(
    () => computeTheaterPostures({ vessels, geopolitics, cyberThreats, portWatch }),
    [vessels, geopolitics, cyberThreats, portWatch],
  );

  const ciiScores = useMemo(
    () => computeCountryInstabilityScores({ geopolitics, cyberThreats, news }),
    [geopolitics, cyberThreats, news],
  );

  const intelTopicBuckets = useMemo(
    () => classifyLiveIntelTopics(news, techItems),
    [news, techItems],
  );

  const trendingSpikes = useMemo(
    () => detectTrendingSpikes(news, techItems),
    [news, techItems],
  );

  const vnTrends = googleTrends?.vn;
  const worldTrends = googleTrends?.global;
  const attentionItems = worldAttention?.items;
  // "Hot" = what people search, read and talk about online, not what the feeds this app pulls happen to repeat.
  // Each source gets a quota so none drowns the others.
  const keywordCloud = useMemo<ResolvedCloudWord[]>(() => {
    const seen = new Set<string>();
    const group = (
      candidates: ReadonlyArray<{ term: string; score: number; url: string; note?: string; headline?: string; tag?: string }>,
      kind: ResolvedCloudWord['kind'],
      quota: number,
    ): ResolvedCloudWord[] => {
      const out: ResolvedCloudWord[] = [];
      for (const c of [...candidates].sort((a, b) => b.score - a.score)) {
        const key = c.term.replace(/^#+/, '').trim().toLowerCase();
        if (!key || seen.has(key)) continue;
        seen.add(key);
        out.push({
          term: c.term.trim(),
          docs: 0,
          sources: 0,
          weight: 0.3 + 0.7 * c.score,
          kind,
          target: 'news',
          href: c.url,
          ...(c.tag ? { context: c.tag } : {}),
          ...(c.note ? { note: c.note } : {}),
          ...(c.headline ? { leadHeadline: c.headline } : {}),
        });
        if (out.length >= quota) break;
      }
      return out;
    };
    const trendCandidates = (list: GoogleTrendsSnapshot['vn'] | undefined, tag: string) => {
      const max = Math.log10(Math.max(1, ...(list ?? []).map((t) => t.trafficScore)) + 1);
      return (list ?? []).map((t) => ({
        term: t.query,
        score: max > 0 ? Math.log10(Math.max(0, t.trafficScore) + 1) / max : 1,
        url: t.trendUrl,
        note: `${t.approxTraffic} lượt tìm`,
        headline: translateVi ? t.topNewsTitleVi || t.topNewsTitle : t.topNewsTitle,
        tag,
      }));
    };
    const attention = (source: string[]) => (attentionItems ?? []).filter((i) => source.includes(i.source));
    // One colour per source (reusing existing kinds, see KIND_LABEL): Google, Wikipedia, GDELT, Mastodon, Bluesky.
    // Google Trends Vietnam and world share a colour and are told apart by a small tag next to the word.
    return [
      ...group(trendCandidates(vnTrends, 'VN'), 'news', 6),
      ...group(trendCandidates(worldTrends, 'Thế giới'), 'news', 5),
      ...group(attention(['wikipedia-en', 'wikipedia-vi']), 'tech', 5),
      ...group(attention(['gdelt']), 'policy', 4),
      ...group(attention(['mastodon']), 'trend', 4),
      ...group(attention(['bluesky']), 'bluesky', 4),
    ].sort((a, b) => b.weight - a.weight);
  }, [vnTrends, worldTrends, attentionItems, translateVi]);

  const handlePickCloudWord = useCallback((word: ResolvedCloudWord) => {
    const safeUrl = safeHref(word.href);
    if (safeUrl) window.open(safeUrl, '_blank', 'noopener,noreferrer');
  }, []);

  const activeGpsOutagesCount = useMemo(() => countActiveGpsBgpOutages(gpsOutages), [gpsOutages]);
  const top5HotPolymarket = useMemo(() => selectTopHotPolymarket(predictions, 5), [predictions]);

  const activeGoogleTrends = useMemo(
    () => (trendGeo === 'VN' ? googleTrends?.vn ?? [] : googleTrends?.global ?? []),
    [googleTrends, trendGeo],
  );

  const handleSectionJump = useCallback((e: MouseEvent<HTMLAnchorElement>, targetId: string) => {
    e.preventDefault();
    const rootNode = e.currentTarget.getRootNode() as Document | ShadowRoot | HTMLElement;
    const target =
      document.getElementById(targetId) ??
      ('querySelector' in rootNode ? rootNode.querySelector<HTMLElement>(`#${targetId}`) : null);
    target?.scrollIntoView?.({ behavior: 'smooth' });
  }, []);

  return (
    <div className="@container flex-1 space-y-3 overflow-y-auto p-3">
      <header className="rounded-lg border border-slate-800 bg-[#0a1220] p-3">
        <div className="flex flex-wrap items-baseline justify-between gap-2">
          <h2 className="text-[17px] font-semibold text-slate-100">Tổng quan tình hình</h2>
          <span className="text-xs text-slate-400">Bản tin, khu vực &amp; tín hiệu theo dõi</span>
        </div>
        <nav aria-label="Đi tới mục Live Intel" className="mt-2.5 flex flex-wrap gap-1.5 text-xs font-medium">
          <a onClick={(e) => handleSectionJump(e, 'intel-cloud')} className="rounded border border-slate-800 bg-slate-900/70 px-2 py-1 transition text-amber-300 hover:border-amber-500/45 hover:text-amber-200" href="#intel-cloud">Chủ đề nóng</a>
          <a onClick={(e) => handleSectionJump(e, 'intel-briefing')} className="rounded border border-slate-800 bg-slate-900/70 px-2 py-1 transition text-sky-300 hover:border-sky-500/45 hover:text-sky-200" href="#intel-briefing">Bản tin AI</a>
          <a onClick={(e) => handleSectionJump(e, 'intel-region')} className="rounded border border-slate-800 bg-slate-900/70 px-2 py-1 transition text-emerald-300 hover:border-emerald-500/45 hover:text-emerald-200" href="#intel-region">Khu vực &amp; thời tiết</a>
          <a onClick={(e) => handleSectionJump(e, 'intel-feeds')} className="rounded border border-slate-800 bg-slate-900/70 px-2 py-1 transition text-teal-300 hover:border-teal-500/45 hover:text-teal-200" href="#intel-feeds">Tin &amp; tín hiệu</a>
        </nav>
      </header>
      <DeltaBriefingSection
        vnIndex={vnIndexPrice}
        usdVnd={usdVndPrice}
        compassScore={compassScore}
        vnMacroScore={vnMacroScore}
        markets={markets}
        vietnamEnv={vietnamEnv}
        techCyber={techCyber}
        portWatch={portWatch}
        signalIntel={signalIntel}
        predictions={predictions}
        news={news}
        translateVi={translateVi}
        onJumpToTechCyber={onJumpToTechCyber}
      />
      <LeadStoriesSection news={news} translateVi={translateVi} loading={news.length === 0} />
      {/* Top Bar: Global Threat DEFCON + Live Telemetry Summary + Translate Toggle */}

      {/* Stacked in the side column; two columns when the panel is wide (panel-only view mode). */}
      <div className="space-y-3 @5xl:grid @5xl:grid-cols-[minmax(0,3fr)_minmax(0,2fr)] @5xl:items-start @5xl:gap-3 @5xl:space-y-0">
      <div className="min-w-0 space-y-3">
      {/* 0a. What is hottest today: phrases several outlets repeated in the last 24h */}
      <div id="intel-cloud" className="scroll-mt-3">
        <KeywordCloudSection words={keywordCloud} onPick={handlePickCloudWord} loading={news.length === 0} />
      </div>

      {/* 0. Groq LPU AI Executive Sitrep & Interactive "Ask Monitor" Copilot */}
      <div id="intel-briefing" className="scroll-mt-3">
        <AiSitrepCopilotSection effectiveSitrep={effectiveSitrep} sitrepRefreshing={sitrepRefreshing} sitrepError={sitrepError} refreshAiSitrep={refreshAiSitrep} askInput={askInput} setAskInput={setAskInput} askLoading={askLoading} askError={askError} askReply={askReply} setAskReply={setAskReply} submitAiQuestion={submitAiQuestion} />
      </div>

      {/* 1. 72h Corridor & Hazard Escalation Forecard + AI Strategic Theater Posture */}
      <div id="intel-region" className="space-y-3 scroll-mt-3">
        <CorridorEscalationForecardSection
          news={news}
          portWatch={portWatch}
          predictions={predictions}
          signalIntel={signalIntel}
          geopolitics={geopolitics}
          earthquakes={earthquakes}
          natural={natural}
          gpsOutages={gpsOutages}
          vietnamEnv={vietnamEnv}
          cloudflareRadar={cloudflareRadar}
          forecastVerification={forecastVerification}
          translateVi={translateVi}
          onOpenStockChart={onOpenStockChart}
        />
        <TheaterPostureSection
          theaterPostures={theaterPostures}
          portWatch={portWatch}
          onForceRefresh={onForceRefresh}
          refreshingIds={refreshingIds}
        />
      </div>

      {/* 1b. News grouped by watched countries + Vietnam Marine Weather & NCHMF Storm Alerts */}
      <Suspense fallback={null}>
        <LazyNewsByCountrySection
          news={news}
          ciiScores={ciiScores}
          translateVi={translateVi}
          onJumpToNews={onJumpToNews}
        />
      </Suspense>
      {vietnamEnv && vietnamEnv.locations.length > 0 && (
        <VietnamEnvSection
          vietnamEnv={vietnamEnv}
          onForceRefresh={onForceRefresh}
          refreshingIds={refreshingIds}
        />
      )}
      {((earthquakes && earthquakes.length > 0) || (natural && natural.length > 0)) && (
        <RegionalHazardsSection
          earthquakes={earthquakes}
          natural={natural}
          onForceRefresh={onForceRefresh}
          refreshingIds={refreshingIds}
        />
      )}
      {spaceWeather && (
        <div className="perf-section-deferred">
          <Suspense fallback={null}>
            <LazySpaceWeatherSection
              spaceWeather={spaceWeather}
              gpsOutagesCount={activeGpsOutagesCount}
              onForceRefresh={onForceRefresh}
              refreshingIds={refreshingIds}
            />
          </Suspense>
        </div>
      )}
      {cloudflareRadar && (cloudflareRadar.configured || cloudflareRadar.iodaVn) && (
        <div className="perf-section-deferred">
          <CloudflareRadarSection
            radar={cloudflareRadar}
            variant="intel"
            translateVi={translateVi}
            onForceRefresh={onForceRefresh}
            refreshingIds={refreshingIds}
          />
        </div>
      )}

      </div>

      <div className="min-w-0 space-y-3">
      {/* 2. Sự kiện công nghệ (VN · Trung Quốc · Microsoft · Quốc tế) */}
      <div className="perf-section-deferred">
        <ReserveSpace minHeight={567} active={!techEvents}>
          <TechEventsSection techEvents={techEvents} onForceRefresh={onForceRefresh} refreshingIds={refreshingIds} />
        </ReserveSpace>
      </div>

      {/* 2. Polymarket Top 5 Hottest Realtime */}
      <div className="perf-section-deferred">
        <ReserveSpace minHeight={600} active={top5HotPolymarket.length === 0}>
          <PolymarketSection
            top5HotPolymarket={top5HotPolymarket}
            predictionFlashes={predictionFlashes}
            streamConnected={streamConnected}
            translateVi={translateVi}
            onForceRefresh={onForceRefresh}
            refreshingIds={refreshingIds}
          />
        </ReserveSpace>
      </div>

      {/* 2b. Dự báo AI & AGI: prediction markets + analysis, next to Polymarket's general board */}
      <div className="perf-section-deferred">
        <AiForecastsSection
          aiForecasts={aiForecasts}
          forecastVerification={forecastVerification}
          frontierModels={techCyber?.frontierModels}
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
          onForceRefresh={onForceRefresh}
          refreshingIds={refreshingIds}
        />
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
          onJumpToTechCyber={onJumpToTechCyber}
        />
      </div>

      {/* 7. Country Instability & Strategic Risk Index (CII) */}
      <div className="perf-section-deferred">
        <InstabilityIndexSection ciiScores={ciiScores} />
      </div>
      </div>
      </div>
    </div>
  );
});

export default LiveIntelTab;
