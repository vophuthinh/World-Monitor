import { existsSync } from 'node:fs';
import { resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { serve } from '@hono/node-server';
import { serveStatic } from '@hono/node-server/serve-static';
import { compress } from 'hono/compress';
import type {
  AiSitrepSnapshot,
  CloudflareRadarSnapshot,
  GeoPointFeature,
  GoogleTrendsSnapshot,
  TechEventsSnapshot,
  AiBubbleSnapshot,
  AiForecastsSnapshot,
  WorldAttentionSnapshot,
  HptCompanyIntelSnapshot,
  MacroCountryIndicator,
  MarketSnapshot,
  NewsItem,
  PolicyLegalSnapshot,
  PortWatchSnapshot,
  PredictionItem,
  SpaceWeatherSnapshot,
  TechCyberSnapshot,
  VietnamEnvSnapshot,
} from '@shared/types';
import { createApp, isAllowedRequestHost } from './app';
import { CollectorScheduler } from './cache/scheduler';
import { SnapshotStore } from './cache/snapshot-store';
import { fetchCyberThreats } from './collectors/cyber-threats';
import { fetchCloudflareRadar } from './collectors/cloudflare-radar';
import { fetchEarthquakes } from './collectors/earthquakes';
import { fetchGeopoliticsGdelt } from './collectors/geopolitics-gdelt';
import { fetchGoogleTrendsRealtime } from './collectors/google-trends';
import { fetchTechEvents } from './collectors/tech-events';
import { fetchAiBubble } from './collectors/ai-bubble';
import { fetchAiForecasts } from './collectors/ai-forecasts';
import { fetchWorldAttention } from './collectors/world-attention';
import { fetchHptCompanyIntelligence } from './collectors/hpt-company-intel';
import { loadHptAiCache } from './collectors/hpt/ai';
import { fetchWorldBankMacro } from './collectors/macro-worldbank';
import { MaritimeVesselStreamManager } from './collectors/maritime-vessels';
import { fetchImfPortWatch } from './collectors/portwatch';
import { fetchMarketsAndCrypto, getRetainedMarketSnapshot } from './collectors/markets-crypto';
import { fetchNaturalEvents } from './collectors/natural-events';
import { isRelevantNews } from './collectors/news/dedup';
import { fetchCuratedRssNews, fetchPolymarketPredictions } from './collectors/polymarket-news';
import { fetchTechCyberIntelligence } from './collectors/tech-cyber-intel';
import { fetchGpsAndBgpOutages, fetchVietnamEnvironment } from './collectors/vietnam-env-outages';
import { fetchVietnamPolicyLegal } from './collectors/vietnam-policy-legal';
import { fetchSpaceWeather } from './collectors/space-weather';
import { generateAiSitrep } from './lib/groq-intel';
import { loadVerdicts } from './lib/news-verdicts';
import { loadGroqUsage } from './lib/groq-budget';
import { loadHostPauses } from './lib/http';
import { loadPoliteFetch } from './collectors/tech/polite-fetch';
import { ForecastVerificationLedger } from './lib/forecast-ledger';
import { settleLedgerOutcomes } from './lib/outcome-resolver';
import { RegimeHistoryLedger } from './lib/regime-ledger';
import { SignalHistoryLedger } from './lib/signal-ledger';
import { TelegramAlertEngine } from './lib/telegram-alerter';
import { MorningDigest } from './lib/telegram-digest';
import { WatchAlerter } from './lib/telegram-watch';
import { BinanceRealtimeStream } from './realtime/binance-stream';
import { VnLiveStream } from './realtime/vn-live-stream';
import { RealtimeHub } from './realtime/hub';
import { UnifiedNewsStreamService } from './realtime/news-stream';
import { PolymarketRealtimeStream } from './realtime/polymarket-stream';

for (const envName of ['.env.local', '.env']) {
  const full = resolve(process.cwd(), envName);
  if (existsSync(full) && typeof process.loadEnvFile === 'function') {
    try {
      process.loadEnvFile(full);
    } catch {
      // Ignore optional env load errors
    }
  }
}

const PORT = Number(process.env.PORT ?? 8787);
const HOST = (process.env.HOST ?? '127.0.0.1').trim() || '127.0.0.1';
const CACHE_DIR = resolve(process.cwd(), '.cache');

export function buildProductionRuntime(cacheDir = CACHE_DIR) {
  const store = new SnapshotStore(cacheDir);
  loadVerdicts(cacheDir);
  loadHptAiCache(cacheDir);
  loadGroqUsage(cacheDir);
  loadPoliteFetch(cacheDir);
  loadHostPauses(cacheDir);
  const hub = new RealtimeHub();
  const regimeLedger = new RegimeHistoryLedger(cacheDir);
  const signalLedger = new SignalHistoryLedger(cacheDir);
  const forecastLedger = new ForecastVerificationLedger(cacheDir);
  const telegramAlerter = new TelegramAlertEngine(cacheDir);
  const morningDigest = new MorningDigest(cacheDir, telegramAlerter);
  const watchAlerter = new WatchAlerter(cacheDir, telegramAlerter);
  const vesselManager = new MaritimeVesselStreamManager(hub, process.env.AISSTREAM_API_KEY);
  const newsStream = new UnifiedNewsStreamService(hub, store);
  const polymarketStream = new PolymarketRealtimeStream(hub, store);

  const scheduler = new CollectorScheduler(store, (id, data, succeeded) => {
    const now = Date.now();
    // Before the failure return: a failed run is exactly what this alert is about.
    void telegramAlerter.alertSourceHealth(id, store);
    if (!succeeded) {
      hub.publish({ type: 'collector_sync', collectorId: id, health: store.getAllHealth(now), ts: now });
      return;
    }
    if (id === 'maritime-vessels' && Array.isArray(data)) {
      const vessels = data as GeoPointFeature[];
      hub.ingestForAlerts(id, vessels);
      hub.publish({ type: 'vessels_update', vessels, ts: now });
    } else if ((id === 'earthquakes' || id === 'natural-events') && Array.isArray(data)) {
      hub.ingestForAlerts(id, data as GeoPointFeature[]);
    } else if (id === 'rss-news' && Array.isArray(data)) {
      newsStream.ingestBatchItems(data as NewsItem[], true);
    } else if (id === 'polymarket' && Array.isArray(data)) {
      const predictions = data as PredictionItem[];
      polymarketStream.syncTokens(predictions);
      hub.publish({ type: 'polymarket_update', predictions, ts: now });
    } else if (id === 'google-trends' && data && typeof data === 'object') {
      hub.publish({
        type: 'google_trends_update',
        googleTrends: data as GoogleTrendsSnapshot,
        ts: now,
      });
    }

    if (
      (id === 'markets-crypto' || id === 'macro-worldbank' || id === 'polymarket') &&
      store.getHealth('markets-crypto', now)?.status === 'ok'
    ) {
      const rawMarkets = getRetainedMarketSnapshot(store, now);
      const macro =
        store.get<MacroCountryIndicator[]>('macro-worldbank', now) ?? rawMarkets?.macro ?? [];
      const preds = store.get<PredictionItem[]>('polymarket', now) ?? [];
      regimeLedger.recordSnapshot(rawMarkets, macro, preds, now);
    }

    if (
      id === 'rss-news' ||
      id === 'markets-crypto' ||
      id === 'polymarket' ||
      id === 'ai-forecasts' ||
      id === 'tech-cyber' ||
      id === 'vietnam-env' ||
      id === 'imf-portwatch'
    ) {
      const unified = newsStream.getUnifiedNews();
      const resolvedNews =
        unified.length > 0 ? unified : (store.get<NewsItem[]>('rss-news', now) ?? []);
      signalLedger.ingestStoreSnapshot(store, resolvedNews, regimeLedger, now);
      forecastLedger.evaluateStoreOutcomes(store, now);
      try {
        forecastLedger.evaluateStoreCorridors(store, resolvedNews, now);
        forecastLedger.evaluateStoreCyber(store, now);
      } catch (error) {
        console.warn('[forecast-ledger] corridor', error instanceof Error ? error.message : String(error));
      }
    }

    void telegramAlerter.evaluateCollectorUpdate(id, store);
    void watchAlerter.evaluate(id, store);
    if (id === 'ai-sitrep') {
      void morningDigest.evaluate(store).catch((err) => console.error('[telegram] morning digest failed:', err instanceof Error ? err.message : String(err)));
    }

    hub.publish({
      type: 'collector_sync',
      collectorId: id,
      health: store.getAllHealth(now),
      ts: now,
    });
  });

  // Real-time AISStream Biển Đông/Malacca WebSocket + 45s Open AIS snapshot (commercial cargo & tanker shipping)
  scheduler.registerCollector({
    id: 'maritime-vessels',
    label: vesselManager.isAisStreamConfigured()
      ? 'Tàu biển AIS (AISStream WS + Open AIS · 45s)'
      : 'Tàu biển AIS (Open Maritime · 45s)',
    intervalMs: 45_000,
    retainMs: 60 * 60_000,
    countItems: (items) => items.length,
    fetcher: () => vesselManager.fetchSnapshot(),
  });

  scheduler.registerCollector<PortWatchSnapshot>({
    id: 'imf-portwatch',
    label: 'Hàng hải & Cảng biển IMF PortWatch (28 Eo biển · 10 Cảng VN · 2h)',
    intervalMs: 2 * 3_600_000,
    retainMs: 72 * 3_600_000,
    countItems: (snap) => snap.chokepoints.length + snap.vnPorts.length + snap.disruptions.length,
    fetcher: (prev) => fetchImfPortWatch(prev),
  });

  scheduler.registerCollector({
    id: 'cyber-threats',
    label: 'Đe dọa Mạng C2/APT (Feodo + C2Intel + SANS + FireHOL · 6p)',
    intervalMs: 360_000,
    retainMs: 6 * 3_600_000,
    countItems: (items) => items.length,
    fetcher: () => fetchCyberThreats(),
  });

  scheduler.registerCollector({
    id: 'gps-outages',
    label: 'Tác chiến Điện tử GPS (NIC≤4) & Định tuyến BGP (6p)',
    intervalMs: 360_000,
    retainMs: 6 * 3_600_000,
    countItems: (items) => items.length,
    fetcher: () => fetchGpsAndBgpOutages(),
  });

  scheduler.registerCollector<CloudflareRadarSnapshot>({
    id: 'cloudflare-radar',
    label: process.env.CLOUDFLARE_API_TOKEN?.trim()
      ? 'Cloudflare Radar + CAIDA IODA VN (Đứt cáp · BGP · Độ trễ · DDoS · 10p)'
      : 'CAIDA IODA VN + Cloudflare Radar (Định tuyến BGP · Độ trễ · Keyless · 10p)',
    intervalMs: 600_000,
    retainMs: 6 * 3_600_000,
    countItems: (snap) =>
      (snap.configured
        ? snap.outages.length + snap.anomalies.length + snap.bgpHijacks.length + snap.vnTopDomains.length
        : 0) + (snap.iodaVn ? 1 + (snap.iodaVn.events?.length ?? 0) : 0),
    fetcher: (prev) => fetchCloudflareRadar(prev),
  });

  scheduler.registerCollector({
    id: 'earthquakes',
    label: 'Động đất Toàn cầu (USGS · 3p)',
    intervalMs: 180_000,
    retainMs: 6 * 3_600_000,
    countItems: (items) => items.length,
    fetcher: () => fetchEarthquakes(),
  });

  scheduler.registerCollector({
    id: 'natural-events',
    label: 'Thiên tai, Bão & Điểm nhiệt (GDACS + EONET + NWS + FIRMS · 10p)',
    intervalMs: 600_000,
    retainMs: 18 * 3_600_000,
    countItems: (items) => items.length,
    fetcher: () => fetchNaturalEvents(),
  });

  scheduler.registerCollector({
    id: 'geopolitics-gdelt',
    label: 'Địa chính trị (GDELT v2 · 15p)',
    intervalMs: 900_000,
    retainMs: 12 * 3_600_000,
    countItems: (items) => items.length,
    fetcher: () => fetchGeopoliticsGdelt(),
  });

  scheduler.registerCollector<SpaceWeatherSnapshot>({
    id: 'space-weather',
    label: 'Thời tiết Không gian & Bão từ NOAA SWPC (Kp · G/R/S · 5p)',
    intervalMs: 300_000,
    retainMs: 6 * 3_600_000,
    countItems: (snap) => snap.kpHistory24h.length || 1,
    fetcher: (prev) => fetchSpaceWeather(prev),
  });

  scheduler.registerCollector<VietnamEnvSnapshot>({
    id: 'vietnam-env',
    label: 'Khí tượng, Sóng Biển Đông, NCHMF & AQI VN (5p)',
    intervalMs: 300_000,
    retainMs: 4 * 3_600_000,
    countItems: (snap) => snap.locations.length + (snap.alerts?.length ?? 0),
    fetcher: (prev) => fetchVietnamEnvironment(prev),
  });

  scheduler.registerCollector<MarketSnapshot>({
    id: 'markets-crypto',
    label: 'Tài chính, Vàng SJC, VN30, FRED & Crypto (+ WS · 2p)',
    intervalMs: 120_000,
    retainMs: 6 * 3_600_000,
    retainExpiredForDiagnostics: true,
    countItems: (snap) =>
      snap.quotes.length + snap.crypto.length + (snap.vnGold?.length ?? 0) + (snap.vn30?.length ?? 0),
    fetcher: (prev, getLatest) => fetchMarketsAndCrypto(prev, getLatest),
  });

  scheduler.registerCollector({
    id: 'macro-worldbank',
    label: 'Vĩ mô 8 nền kinh tế (World Bank · 6h)',
    intervalMs: 21_600_000,
    retainMs: 7 * 86_400_000,
    countItems: (rows) => rows.length,
    fetcher: () => fetchWorldBankMacro(),
  });

  scheduler.registerCollector<PredictionItem[]>({
    id: 'polymarket',
    label: 'Polymarket Top Hot (+ CLOB Live WS · 90s)',
    intervalMs: 90_000,
    retainMs: 6 * 3_600_000,
    countItems: (items) => items.length,
    fetcher: (prev, getLatest) => fetchPolymarketPredictions(prev, getLatest),
  });

  scheduler.registerCollector<GoogleTrendsSnapshot>({
    id: 'google-trends',
    label: 'Google Trends Realtime (VN + Thế giới · 10p)',
    intervalMs: 600_000,
    retainMs: 6 * 3_600_000,
    countItems: (snap) => snap.vn.length + snap.global.length,
    fetcher: () => fetchGoogleTrendsRealtime(),
  });

  scheduler.registerCollector<WorldAttentionSnapshot>({
    id: 'world-attention',
    label: 'World Attention (Wikipedia · GDELT · Mastodon · Bluesky · 30p)',
    intervalMs: 1_800_000,
    retainMs: 6 * 3_600_000,
    countItems: (snap) => snap.items.length,
    fetcher: (prev) => fetchWorldAttention(prev),
  });

  scheduler.registerCollector({
    id: 'rss-news',
    label: 'News Stream (RSS + Wiki SSE + HN + Bluesky + Reddit · 4p)',
    intervalMs: 240_000,
    retainMs: 6 * 3_600_000,
    countItems: (items) => Math.max(items.length, newsStream.getUnifiedNews().length),
    fetcher: async () => (await fetchCuratedRssNews()).filter(isRelevantNews),
  });

  scheduler.registerCollector<TechCyberSnapshot>({
    id: 'tech-cyber',
    label: 'AI · GitHub Trending · Cyber NVD/KEV (5p)',
    intervalMs: 300_000,
    retainMs: 8 * 3_600_000,
    countItems: (snap) =>
      snap.items.length +
      (snap.githubTrending?.daily.length ?? 0) +
      (snap.frontierModels?.length ?? 0) +
      (snap.hfTrendingModels?.length ?? 0),
    fetcher: (prev) => fetchTechCyberIntelligence(prev),
  });

  scheduler.registerCollector<PolicyLegalSnapshot>({
    id: 'policy-legal',
    label: 'Policy Radar VN (Bộ tứ NQ · Bộ KH&CN · Công báo · 5p)',
    intervalMs: 300_000,
    retainMs: 12 * 3_600_000,
    countItems: (snap) => snap.items.length,
    fetcher: () => fetchVietnamPolicyLegal(),
  });

  scheduler.registerCollector<HptCompanyIntelSnapshot>({
    id: 'hpt-intel',
    label: 'Tin về HPT (HNX/UBCK + Đấu thầu + Reddit/YT/Diễn đàn · 5p)',
    intervalMs: 300_000,
    retainMs: 12 * 3_600_000,
    countItems: (snap) => snap.items.length + (snap.stock ? 1 : 0),
    fetcher: (prev, getLatest) => fetchHptCompanyIntelligence(prev, getLatest),
  });

  scheduler.registerCollector<TechEventsSnapshot>({
    id: 'tech-events',
    label: 'Sự kiện công nghệ (dev.events · Eventbrite VN · 6h)',
    intervalMs: 6 * 3_600_000,
    retainMs: 48 * 3_600_000,
    countItems: (snap) => snap.items.length,
    fetcher: () => fetchTechEvents(),
  });

  scheduler.registerCollector<AiBubbleSnapshot>({
    id: 'ai-bubble',
    label: 'AI Bubble Index (aistockbubbleindex.com · 30p)',
    intervalMs: 1_800_000,
    retainMs: 48 * 3_600_000,
    countItems: (snap) => snap.headlines.length + 1,
    fetcher: () => fetchAiBubble(),
  });

  scheduler.registerCollector<AiForecastsSnapshot>({
    id: 'ai-forecasts',
    label: 'Dự báo AI (Polymarket · Kalshi · Manifold · Brief · 15p)',
    intervalMs: 900_000,
    retainMs: 12 * 3_600_000,
    countItems: (snap) => snap.markets.length + snap.briefs.length,
    fetcher: () => fetchAiForecasts(),
  });

  scheduler.registerCollector<AiSitrepSnapshot>({
    id: 'ai-sitrep',
    label: 'Bản tin Tình báo AI Sitrep (Groq LPU · 30p)',
    intervalMs: 1_800_000,
    retainMs: 6 * 3_600_000,
    countItems: (snap) => snap.bullets.length,
    validate: (snap) => snap?.format === 'daily-v2',
    fetcher: () => generateAiSitrep(store, true),
  });

  const binanceStream = new BinanceRealtimeStream(hub, store);
  const vnLiveStream = new VnLiveStream(hub, store);

  return {
    store,
    hub,
    scheduler,
    binanceStream,
    vnLiveStream,
    polymarketStream,
    vesselManager,
    newsStream,
    regimeLedger,
    signalLedger,
    forecastLedger,
    telegramAlerter,
  };
}

async function main(): Promise<void> {
  const {
    store,
    hub,
    scheduler,
    binanceStream,
    vnLiveStream,
    polymarketStream,
    vesselManager,
    newsStream,
    regimeLedger,
    signalLedger,
    forecastLedger,
  } = buildProductionRuntime();
  await store.hydrateFromDisk();
  signalLedger.ingestStoreSnapshot(
    store,
    store.get<NewsItem[]>('rss-news') ?? [],
    regimeLedger,
  );
  forecastLedger.evaluateStoreOutcomes(store);
  scheduler.startAll({ runImmediately: true });
  // Outcomes come from the sources that publish them (Manifold, CISA KEV, PortWatch), a few times a day.
  const settleOutcomes = () =>
    void settleLedgerOutcomes(forecastLedger).catch((error) =>
      console.warn('[forecast-ledger] settle', error instanceof Error ? error.message : String(error)),
    );
  setTimeout(settleOutcomes, 60_000).unref();
  setInterval(settleOutcomes, 6 * 3_600_000).unref();
  // Dead-man switch (e.g. healthchecks.io): the outside service alerts when these pings stop.
  const heartbeatUrl = process.env.HEARTBEAT_URL?.trim();
  if (heartbeatUrl) {
    const ping = () =>
      void fetch(heartbeatUrl, { signal: AbortSignal.timeout(8_000) }).catch(() =>
        console.warn('[heartbeat] ping failed'),
      );
    ping();
    setInterval(ping, 5 * 60_000).unref();
  }
  // Refresh AI Sitrep once at +7.5s after initial upstream collectors populate RAM
  const warmupSitrepTimer = setTimeout(() => {
    // A restart must not spend quota on a briefing that is still fresh on disk.
    const previous = store.get<AiSitrepSnapshot>('ai-sitrep');
    if (previous?.provider !== 'deterministic' && previous && Date.now() - previous.generatedAt < 1_800_000) return;
    void scheduler.refreshCollector('ai-sitrep');
  }, 7_500);
  if (typeof warmupSitrepTimer.unref === 'function') warmupSitrepTimer.unref();
  binanceStream.start();
  vnLiveStream.start();
  polymarketStream.start();
  vesselManager.start();
  newsStream.start();

  const app = createApp(scheduler, hub, {
    aisStreamConfigured: vesselManager.isAisStreamConfigured(),
    getLiveVessels: () => vesselManager.getCombinedVessels(),
    getUnifiedNews: () => newsStream.getUnifiedNews(),
    getNewsStreamStats: () => newsStream.getStats(),
    regimeLedger,
    signalLedger,
    forecastLedger,
    getSignalIntel: () => signalLedger.getLatestSnapshot(),
    getForecastVerification: () => forecastLedger.getSummary(),
  });

  const clientDistDir = resolve(process.cwd(), 'dist/client');
  if (process.env.NODE_ENV === 'production' && existsSync(clientDistDir)) {
    const staticCompress = compress();
    app.use('/*', async (c, next) => {
      if (c.req.path.startsWith('/api/')) {
        await next();
        return;
      }
      if (!isAllowedRequestHost(c.req.url, c.req.header('host'))) {
        return c.text('Host not allowed', 403);
      }
      await staticCompress(c, next);
      if (c.req.path.startsWith('/assets/')) {
        c.header('Cache-Control', 'public, max-age=31536000, immutable');
      } else {
        // Use no-cache instead of no-store so browser Back-Forward Cache (bfcache) remains eligible
        c.header('Cache-Control', 'no-cache');
      }
    });
    app.use('/*', serveStatic({ root: './dist/client' }));
    app.get('*', serveStatic({ path: './dist/client/index.html' }));
  }

  const server = serve(
    {
      fetch: app.fetch,
      port: PORT,
      hostname: HOST,
    },
    (info) => {
      console.log(
        `[worldmonitor-api] Realtime Server on http://${HOST}:${info.port} (SSE /api/stream + Binance WS + Polymarket WS + VN Live + Open AIS)`,
      );
    },
  );

  const shutdown = () => {
    binanceStream.stop();
    vnLiveStream.stop();
    polymarketStream.stop();
    vesselManager.stop();
    newsStream.stop();
    scheduler.stopAll();
    signalLedger.flush();
    forecastLedger.flush();
    server.close(() => process.exit(0));
  };
  process.on('SIGINT', shutdown);
  process.on('SIGTERM', shutdown);
}

const isDirectEntry =
  process.env.VITEST !== 'true' &&
  Boolean(process.argv[1]) &&
  resolve(fileURLToPath(import.meta.url)) === resolve(process.argv[1]);

if (isDirectEntry) {
  main().catch((err) => {
    console.error('[worldmonitor-api] Fatal startup error:', err);
    process.exit(1);
  });
}
