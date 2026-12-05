import { existsSync } from 'node:fs';
import { resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { serve } from '@hono/node-server';
import { serveStatic } from '@hono/node-server/serve-static';
import { compress } from 'hono/compress';
import type {
  AiSitrepSnapshot,
  GeoPointFeature,
  GoogleTrendsSnapshot,
  HptCompanyIntelSnapshot,
  MacroCountryIndicator,
  MarketSnapshot,
  NewsItem,
  OrbitalSatelliteSnapshot,
  PolicyLegalSnapshot,
  PredictionItem,
  SpaceWeatherSnapshot,
  TechCyberSnapshot,
  TropicalCycloneSnapshot,
  VietnamEnvSnapshot,
  WeatherSatelliteSnapshot,
} from '@shared/types';
import { createApp } from './app';
import { CollectorScheduler } from './cache/scheduler';
import { SnapshotStore } from './cache/snapshot-store';
import { fetchCyberThreats } from './collectors/cyber-threats';
import { fetchEarthquakes } from './collectors/earthquakes';
import { fetchGeopoliticsGdelt } from './collectors/geopolitics-gdelt';
import { fetchGoogleTrendsRealtime } from './collectors/google-trends';
import { fetchHptCompanyIntelligence } from './collectors/hpt-company-intel';
import { fetchWorldBankMacro } from './collectors/macro-worldbank';
import { MaritimeVesselStreamManager } from './collectors/maritime-vessels';
import { fetchMarketsAndCrypto, getRetainedMarketSnapshot } from './collectors/markets-crypto';
import { fetchMilitaryFlights } from './collectors/military-flights';
import { fetchNaturalEvents } from './collectors/natural-events';
import { isRelevantNews } from './collectors/news/dedup';
import { fetchCuratedRssNews, fetchPolymarketPredictions } from './collectors/polymarket-news';
import { fetchTechCyberIntelligence } from './collectors/tech-cyber-intel';
import { fetchGpsAndBgpOutages, fetchVietnamEnvironment } from './collectors/vietnam-env-outages';
import { fetchVietnamPolicyLegal } from './collectors/vietnam-policy-legal';
import { fetchTropicalCyclones } from './collectors/tropical-cyclones';
import { fetchWeatherRadar } from './collectors/weather-radar';
import { fetchWeatherSatellite } from './collectors/weather-satellite';
import { fetchOrbitalSatellites } from './collectors/orbital-satellites';
import { fetchSpaceWeather } from './collectors/space-weather';
import { generateAiSitrep } from './lib/groq-intel';
import { loadVerdicts } from './lib/news-verdicts';
import { loadGroqUsage } from './lib/groq-budget';
import { RegimeHistoryLedger } from './lib/regime-ledger';
import { TelegramAlertEngine } from './lib/telegram-alerter';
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
  loadGroqUsage(cacheDir);
  const hub = new RealtimeHub();
  const regimeLedger = new RegimeHistoryLedger(cacheDir);
  const telegramAlerter = new TelegramAlertEngine(cacheDir);
  const vesselManager = new MaritimeVesselStreamManager(hub, process.env.AISSTREAM_API_KEY);
  const newsStream = new UnifiedNewsStreamService(hub, store);
  const polymarketStream = new PolymarketRealtimeStream(hub, store);

  const scheduler = new CollectorScheduler(store, (id, data, succeeded) => {
    const now = Date.now();
    if (!succeeded) {
      hub.publish({ type: 'collector_sync', collectorId: id, health: store.getAllHealth(now), ts: now });
      return;
    }
    if (id === 'military-flights' && Array.isArray(data)) {
      const flights = data as GeoPointFeature[];
      hub.ingestForAlerts(id, flights);
      hub.publish({ type: 'military_update', military: flights, ts: now });
    } else if (id === 'maritime-vessels' && Array.isArray(data)) {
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

    if (id === 'markets-crypto' || id === 'macro-worldbank' || id === 'polymarket') {
      const rawMarkets = getRetainedMarketSnapshot(store, now);
      const macro =
        store.get<MacroCountryIndicator[]>('macro-worldbank', now) ?? rawMarkets?.macro ?? [];
      const preds = store.get<PredictionItem[]>('polymarket', now) ?? [];
      regimeLedger.recordSnapshot(rawMarkets, macro, preds, now);
    }

    void telegramAlerter.evaluateCollectorUpdate(id, store);

    hub.publish({
      type: 'collector_sync',
      collectorId: id,
      health: store.getAllHealth(now),
      ts: now,
    });
  });

  // 30s multi-provider ADS-B military aircraft polling (adsb.fi + adsb.lol failover) + client Dead-Reckoning
  scheduler.registerCollector({
    id: 'military-flights',
    label: 'Quân sự ADS-B (adsb.fi + adsb.lol · 30s)',
    intervalMs: 30_000,
    retainMs: 30 * 60_000,
    countItems: (items) => items.length,
    fetcher: () => fetchMilitaryFlights(),
  });

  // Real-time AISStream Biển Đông/Malacca WebSocket + 45s Open AIS snapshot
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
    label: 'Địa chính trị (GDELT v2 · 10p)',
    intervalMs: 600_000,
    retainMs: 12 * 3_600_000,
    countItems: (items) => items.length,
    fetcher: () => fetchGeopoliticsGdelt(),
  });

  scheduler.registerCollector({
    id: 'weather-radar',
    label: 'Radar Mưa/Bão (RainViewer · 5p)',
    intervalMs: 300_000,
    retainMs: 2 * 3_600_000,
    countItems: (radar) => (radar ? radar.pastFrames.length : 0),
    fetcher: () => fetchWeatherRadar(),
  });

  scheduler.registerCollector<TropicalCycloneSnapshot>({
    id: 'tropical-cyclones',
    label: 'Bão & Áp thấp nhiệt đới (JTWC qua GDACS · 15p)',
    intervalMs: 900_000,
    retainMs: 6 * 3_600_000,
    countItems: (snap) => snap.cyclones.length,
    fetcher: () => fetchTropicalCyclones(),
  });

  scheduler.registerCollector<WeatherSatelliteSnapshot>({
    id: 'weather-satellite',
    label: 'Ảnh vệ tinh Himawari-9 hồng ngoại (JMA · 5p)',
    intervalMs: 300_000,
    retainMs: 2 * 3_600_000,
    countItems: (snap) => snap.frames.length,
    fetcher: () => fetchWeatherSatellite(),
  });

  scheduler.registerCollector<OrbitalSatelliteSnapshot>({
    id: 'orbital-satellites',
    label: 'Quỹ đạo Vệ tinh CelesTrak SGP4 (VNREDSat-1 · ISS · SAR · 2h)',
    intervalMs: 2 * 3_600_000,
    retainMs: 48 * 3_600_000,
    countItems: (snap) => snap.satellites.length,
    fetcher: () => fetchOrbitalSatellites(),
  });

  scheduler.registerCollector<SpaceWeatherSnapshot>({
    id: 'space-weather',
    label: 'Thời tiết Không gian & Bão từ NOAA SWPC (Kp · G/R/S · 5p)',
    intervalMs: 300_000,
    retainMs: 6 * 3_600_000,
    countItems: (snap) => snap.kpHistory24h.length || 1,
    fetcher: () => fetchSpaceWeather(),
  });

  scheduler.registerCollector<VietnamEnvSnapshot>({
    id: 'vietnam-env',
    label: 'Khí tượng, Sóng Biển Đông, NCHMF & AQI VN (5p)',
    intervalMs: 300_000,
    retainMs: 4 * 3_600_000,
    countItems: (snap) => snap.locations.length + (snap.alerts?.length ?? 0),
    fetcher: () => fetchVietnamEnvironment(),
  });

  scheduler.registerCollector<MarketSnapshot>({
    id: 'markets-crypto',
    label: 'Tài chính, Vàng SJC, VN30, FRED & Crypto (+ WS · 2p)',
    intervalMs: 120_000,
    retainMs: 6 * 3_600_000,
    retainExpiredForDiagnostics: true,
    countItems: (snap) =>
      snap.quotes.length + snap.crypto.length + (snap.vnGold?.length ?? 0) + (snap.vn30?.length ?? 0),
    fetcher: (prev) => fetchMarketsAndCrypto(prev),
  });

  scheduler.registerCollector({
    id: 'macro-worldbank',
    label: 'Vĩ mô 8 nền kinh tế (World Bank · 6h)',
    intervalMs: 21_600_000,
    retainMs: 7 * 86_400_000,
    countItems: (rows) => rows.length,
    fetcher: () => fetchWorldBankMacro(),
  });

  scheduler.registerCollector({
    id: 'polymarket',
    label: 'Polymarket Top Hot (+ CLOB Live WS · 90s)',
    intervalMs: 90_000,
    retainMs: 6 * 3_600_000,
    countItems: (items) => items.length,
    fetcher: () => fetchPolymarketPredictions(),
  });

  scheduler.registerCollector<GoogleTrendsSnapshot>({
    id: 'google-trends',
    label: 'Google Trends Realtime (VN + Thế giới · 3p)',
    intervalMs: 180_000,
    retainMs: 6 * 3_600_000,
    countItems: (snap) => snap.vn.length + snap.global.length,
    fetcher: () => fetchGoogleTrendsRealtime(),
  });

  scheduler.registerCollector({
    id: 'rss-news',
    label: 'News Stream (RSS + Wiki SSE + Reddit · 4p)',
    intervalMs: 240_000,
    retainMs: 6 * 3_600_000,
    countItems: (items) => Math.max(items.length, newsStream.getUnifiedNews().length),
    fetcher: async () => (await fetchCuratedRssNews()).filter(isRelevantNews),
  });

  scheduler.registerCollector<TechCyberSnapshot>({
    id: 'tech-cyber',
    label: 'AI · GitHub Trending & Releases · Cyber NVD/KEV (5p)',
    intervalMs: 300_000,
    retainMs: 8 * 3_600_000,
    countItems: (snap) =>
      snap.items.length + (snap.githubTrending?.daily.length ?? 0),
    fetcher: () => fetchTechCyberIntelligence(),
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
    fetcher: (prev) => fetchHptCompanyIntelligence(prev),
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
  } = buildProductionRuntime();
  await store.hydrateFromDisk();
  scheduler.startAll({ runImmediately: true });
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
  });

  const clientDistDir = resolve(process.cwd(), 'dist/client');
  if (process.env.NODE_ENV === 'production' && existsSync(clientDistDir)) {
    const staticCompress = compress();
    app.use('/*', async (c, next) => {
      if (c.req.path.startsWith('/api/')) {
        await next();
        return;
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
        `[worldmonitor-api] Realtime Server on http://${HOST}:${info.port} (SSE /api/stream + Binance WS + 10s ADS-B + Open AIS)`,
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
