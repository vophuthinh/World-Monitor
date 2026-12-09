import { Suspense, lazy, memo, useCallback, useEffect, useMemo, useRef, useState, type MouseEvent } from 'react';
import { createSearchMatcher } from '@shared/search';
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
  BootstrapResponse,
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
import { type CloudDoc, type ResolvedCloudWord, buildKeywordCloud, resolveCloudWords } from '@shared/keyword-cloud';
import { KeywordCloudSection } from './KeywordCloudSection';
import { TrendingSpikesSection } from './TrendingSpikesSection';
import { InstabilityIndexSection } from './InstabilityIndexSection';
import { GoogleTrendsSection } from './GoogleTrendsSection';
import { IntelFeedsSection } from './IntelFeedsSection';
import { PolymarketSection } from './PolymarketSection';
import { VietnamEnvSection } from './VietnamEnvSection';
import { type FlashDirection, notifyAiSitrepUpdated } from '../../hooks/useMonitorData';

export function withEffectiveSitrep(
  data: BootstrapResponse | null,
  effectiveSitrep: AiSitrepSnapshot | null,
): BootstrapResponse | null {
  return data ? { ...data, aiSitrep: effectiveSitrep ?? data.aiSitrep } : null;
}

const LazySpaceWeatherSection = lazy(() =>
  import('./SpaceWeatherSection').then((m) => ({ default: m.SpaceWeatherSection })),
);
const LazyNewsByCountrySection = lazy(() =>
  import('./NewsByCountrySection').then((m) => ({ default: m.NewsByCountrySection })),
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
  translateVi: boolean;
  onToggleTranslateVi: () => void;
  onJumpToTechCyber: (opts: { query?: string; scanIoc?: string }) => void;
  onJumpToNews: (query: string) => void;
  onJumpToPolicy?: (query: string) => void;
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
  translateVi,
  onToggleTranslateVi,
  onJumpToTechCyber,
  onJumpToNews,
  onJumpToPolicy,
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
    () => computeTheaterPostures({ vessels, geopolitics, cyberThreats }),
    [vessels, geopolitics, cyberThreats],
  );

  const globalThreat = useMemo(
    () => computeGlobalThreat24h(threatLayers ?? { vessels, geopolitics, cyberThreats, earthquakes }, Date.now()),
    [threatLayers, vessels, geopolitics, cyberThreats, earthquakes],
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

  const policyItems = policyLegal?.items;
  const vnTrends = googleTrends?.vn;
  const keywordCloud = useMemo(() => {
    const docs: CloudDoc[] = [
      ...news.map((n) => ({
        text: n.titleVi || n.title,
        rawTitle: n.titleVi ? n.title : undefined,
        source: n.source,
        publishedAt: n.publishedAt,
        kind: 'news' as const,
      })),
      ...techItems.map((t) => ({
        text: t.titleVi || t.title,
        rawTitle: t.titleVi ? t.title : undefined,
        source: t.source,
        publishedAt: t.publishedAt,
        kind: 'tech' as const,
      })),
      ...(policyItems ?? []).map((p) => ({
        text: `${p.title} ${p.docCode ?? ''}`.trim(),
        source: p.source,
        publishedAt: p.publishedAt,
        kind: 'policy' as const,
      })),
    ];
    // Only Vietnam's list: the global one is mostly sport and entertainment unrelated to this dashboard.
    const trends = (vnTrends ?? []).slice(0, 10).map((t) => ({ query: t.query, trafficScore: t.trafficScore }));
    const now = Date.now();
    const toTarget = (x: { title: string; titleVi?: string; source: string; publishedAt: number }) => ({
      text: `${x.title} ${x.titleVi ?? ''}`,
      headline: translateVi ? x.titleVi || x.title : x.title,
      source: x.source,
      publishedAt: x.publishedAt,
    });
    const toPolicyTarget = (p: {
      title: string;
      docCode?: string;
      typeBadge: string;
      source: string;
      publishedAt: number;
    }) => ({
      text: `${p.title} ${p.docCode ? `${p.typeBadge} ${p.docCode}` : ''}`.trim(),
      headline: p.title,
      source: p.source,
      publishedAt: p.publishedAt,
    });
    // Check every word against the lists a click opens, so the count and the result always agree.
    const resolved = resolveCloudWords(
      buildKeywordCloud(docs, trends, now),
      news.map(toTarget),
      techItems.map(toTarget),
      now,
      onJumpToPolicy ? (policyItems ?? []).map(toPolicyTarget) : [],
    );
    // Searches no article repeats still belong in "what is hot": add them as small words that open Google Trends.
    const have = new Set(resolved.map((w) => w.term.toLowerCase()));
    const maxScore = Math.max(1, ...trends.map((t) => t.trafficScore));
    const searchOnly: ResolvedCloudWord[] = trends
      .filter((t) => !have.has(t.query.trim().toLowerCase()))
      .map((t) => ({
        term: t.query.trim(),
        docs: 0,
        sources: 0,
        weight: 0.3 + 0.2 * (t.trafficScore / maxScore),
        kind: 'trend' as const,
        target: 'news' as const,
      }));
    return [...resolved.slice(0, 22), ...searchOnly.slice(0, 6)].sort((a, b) => b.weight - a.weight);
  }, [news, techItems, policyItems, vnTrends, translateVi, onJumpToPolicy]);

  const handlePickCloudWord = useCallback(
    (word: ResolvedCloudWord) => {
      if (word.kind === 'trend' && word.docs === 0) {
        const url = vnTrends?.find((t) => t.query.trim() === word.term)?.trendUrl;
        if (url) window.open(url, '_blank', 'noopener,noreferrer');
      } else if (word.target === 'tech') onJumpToTechCyber({ query: word.term });
      else if (word.target === 'policy' && onJumpToPolicy) onJumpToPolicy(word.term);
      else onJumpToNews(word.term);
    },
    [onJumpToNews, onJumpToPolicy, onJumpToTechCyber, vnTrends],
  );

  const watchlistHitsMap = useMemo(() => {
    const out = new Map<
      string,
      Array<{ id: string; title: string; source: string; url: string; publishedAt: number }>
    >();
    const newsPool = news.map((n) => ({
      hay: `${n.title} ${n.titleVi ?? ''} ${n.matchedLocation ?? ''}`,
      item: n,
    }));
    const techPool = techItems.map((t) => ({
      hay: `${t.title} ${t.titleVi ?? ''} ${t.cveId ?? ''}`,
      item: t,
    }));
    const policyPool = (policyLegal?.items ?? []).map((p) => ({
      hay: `${p.title} ${p.docCode ?? ''} ${p.sector}`,
      item: p,
    }));

    for (const term of watchlistTerms) {
      if (!term.trim()) continue;
      const matcher = createSearchMatcher(term);
      const matches: Array<{ id: string; title: string; source: string; url: string; publishedAt: number }> = [];
      for (const { hay, item: n } of newsPool) {
        if (matcher(hay)) {
          matches.push({
            id: `wl-n:${n.id}`,
            title: translateVi ? n.titleVi || n.title : n.title,
            source: n.source,
            url: n.url,
            publishedAt: n.publishedAt,
          });
        }
      }
      for (const { hay, item: t } of techPool) {
        if (matcher(hay)) {
          matches.push({
            id: `wl-t:${t.id}`,
            title: translateVi ? t.titleVi || t.title : t.title,
            source: t.source,
            url: t.url,
            publishedAt: t.publishedAt,
          });
        }
      }
      for (const { hay, item: p } of policyPool) {
        if (matcher(hay)) {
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
          <h2 className="text-sm font-semibold text-slate-100">Tổng quan tình hình</h2>
          <span className="text-[11px] text-slate-400">Bản tin, khu vực &amp; tín hiệu theo dõi</span>
        </div>
        <nav aria-label="Đi tới mục Live Intel" className="mt-2.5 flex flex-wrap gap-1.5 text-xs font-medium">
          <a onClick={(e) => handleSectionJump(e, 'intel-cloud')} className="rounded border border-slate-800 bg-slate-900/70 px-2 py-1 text-cyan-300 transition hover:border-cyan-500/45 hover:text-cyan-200" href="#intel-cloud">Chủ đề nóng</a>
          <a onClick={(e) => handleSectionJump(e, 'intel-briefing')} className="rounded border border-slate-800 bg-slate-900/70 px-2 py-1 text-cyan-300 transition hover:border-cyan-500/45 hover:text-cyan-200" href="#intel-briefing">Bản tin AI</a>
          <a onClick={(e) => handleSectionJump(e, 'intel-region')} className="rounded border border-slate-800 bg-slate-900/70 px-2 py-1 text-cyan-300 transition hover:border-cyan-500/45 hover:text-cyan-200" href="#intel-region">Khu vực &amp; thời tiết</a>
          <a onClick={(e) => handleSectionJump(e, 'intel-watchlist')} className="rounded border border-slate-800 bg-slate-900/70 px-2 py-1 text-cyan-300 transition hover:border-cyan-500/45 hover:text-cyan-200" href="#intel-watchlist">Theo dõi chủ đề</a>
          <a onClick={(e) => handleSectionJump(e, 'intel-feeds')} className="rounded border border-slate-800 bg-slate-900/70 px-2 py-1 text-cyan-300 transition hover:border-cyan-500/45 hover:text-cyan-200" href="#intel-feeds">Tin &amp; tín hiệu</a>
        </nav>
      </header>
      {/* Top Bar: Global Threat DEFCON + Live Telemetry Summary + Translate Toggle */}
      <ThreatSummaryBar globalThreat={globalThreat} vessels={vessels} cyberThreats={cyberThreats} translateVi={translateVi} onToggleTranslateVi={onToggleTranslateVi} />

      {/* Stacked in the side column; two columns when the panel is wide (panel-only view mode). */}
      <div className="space-y-3 @5xl:grid @5xl:grid-cols-[minmax(0,3fr)_minmax(0,2fr)] @5xl:items-start @5xl:gap-3 @5xl:space-y-0">
      <div className="min-w-0 space-y-3">
      {/* 0a. What is hottest today: phrases several outlets repeated in the last 24h */}
      <div id="intel-cloud" className="scroll-mt-3">
        <KeywordCloudSection words={keywordCloud} onPick={handlePickCloudWord} />
      </div>

      {/* 0. Groq LPU AI Executive Sitrep & Interactive "Ask Monitor" Copilot */}
      <div id="intel-briefing" className="scroll-mt-3">
        <AiSitrepCopilotSection effectiveSitrep={effectiveSitrep} sitrepRefreshing={sitrepRefreshing} sitrepError={sitrepError} refreshAiSitrep={refreshAiSitrep} askInput={askInput} setAskInput={setAskInput} askLoading={askLoading} askError={askError} askReply={askReply} setAskReply={setAskReply} submitAiQuestion={submitAiQuestion} />
      </div>

      {/* 1. AI Strategic Theater Posture (6 Operational Theaters) */}
      <div id="intel-region" className="scroll-mt-3">
        <TheaterPostureSection theaterPostures={theaterPostures} />
      </div>

      {/* 1b. Vietnam Marine Weather, UV/Rain, AQI & NCHMF Storm Alerts */}
      <Suspense fallback={null}>
        <LazyNewsByCountrySection news={news} />
      </Suspense>
      {vietnamEnv && vietnamEnv.locations.length > 0 && (
        <VietnamEnvSection
          vietnamEnv={vietnamEnv}
          onForceRefresh={onForceRefresh}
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

      </div>

      <div className="min-w-0 space-y-3">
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
