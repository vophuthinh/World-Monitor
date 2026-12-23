import { getConnInfo } from '@hono/node-server/conninfo';
import { Hono } from 'hono';
import type { Context } from 'hono';
import { compress } from 'hono/compress';
import { secureHeaders } from 'hono/secure-headers';
import { createHash } from 'node:crypto';
import { existsSync, readFileSync } from 'node:fs';
import { bodyLimit } from 'hono/body-limit';
import { cors } from 'hono/cors';
import { collectExpiredMacroNotices } from '@shared/macro-health';
import { buildVietnamMacroBridgeForecard } from '@shared/macro/vietnam-bridge-nowcast';
import { resolveFreshVessels } from '@shared/maritime-freshness';
import type {
  AiBubbleSnapshot,
  AiForecastsSnapshot,
  AiSitrepSnapshot,
  BootstrapResponse,
  CloudflareRadarSnapshot,
  ForecastVerificationSummary,
  GeoPointFeature,
  GoogleTrendsSnapshot,
  TechEventsSnapshot,
  WorldAttentionSnapshot,
  HptCompanyIntelSnapshot,
  LiveFastResponse,
  MacroCountryIndicator,
  MarketSnapshot,
  NewsItem,
  NewsStreamStats,
  PolicyLegalSnapshot,
  PortWatchSnapshot,
  PredictionItem,
  RealtimeServerEvent,
  SpaceWeatherSnapshot,
  TechCyberSnapshot,
  VietnamEnvSnapshot,
  WorkstationSignalSnapshot,
} from '@shared/types';
import type { CollectorScheduler } from './cache/scheduler';
import { sanitizeSourceError } from './cache/snapshot-store';
import { getRetainedMarketSnapshot, markMarketSnapshotRetained } from './collectors/markets-crypto';
import { fetchVnStockChartSeries, isValidVnStockSymbol } from './collectors/markets/vn-stock-chart';
import {
  fetchVnSymbolCorporateIntel,
  isValidVnEquitySymbol,
} from './collectors/markets/vn-corporate-intel';
import { fetchVietnamForecasts, syncVietnamBridgeWithLedger } from './collectors/vietnam-forecast';
import { lookupLegalValidity } from './collectors/legal/vn-legal-validity';
import { analyzePolicyClauseImpact } from './collectors/legal/clause-impact';
import { summarizeSinglePolicyItemWithAi } from './collectors/vietnam-policy-legal';
import {
  answerMonitorQuestion,
  buildDeterministicSitrep,
  generateAiSitrep,
} from './lib/groq-intel';
import { lookupLiveIocOrCve } from './lib/ioc-scanner';
import { buildMarketingBrief } from './lib/marketing-brief';
import { setBounded } from './lib/bounded-map';
import type { ForecastVerificationLedger } from './lib/forecast-ledger';
import type { RegimeHistoryLedger } from './lib/regime-ledger';
import type { SignalHistoryLedger } from './lib/signal-ledger';
import { RealtimeHub, encodeSseEventFrame } from './realtime/hub';

/** Cap on simultaneous live (SSE) connections; the API has no login, so anyone on the network can open one. */
export const MAX_SSE_CLIENTS = 200;
/** A client that lets this many frames pile up unread is dropped instead of buffered without bound. */
const SSE_MAX_QUEUED_FRAMES = 64;
const encoder = new TextEncoder();

const DEFAULT_TRUSTED_ORIGINS = new Set([
  'http://localhost:5173',
  'http://127.0.0.1:5173',
  'http://localhost:5174',
  'http://127.0.0.1:5174',
  'http://localhost:8787',
  'http://127.0.0.1:8787',
]);

function resolveAllowedOrigin(origin: string): string | null {
  if (!origin) return null;
  if (DEFAULT_TRUSTED_ORIGINS.has(origin)) return origin;
  const extra = (process.env.ALLOWED_ORIGINS ?? '')
    .split(',')
    .map((s) => s.trim())
    .filter(Boolean);
  return extra.includes(origin) ? origin : null;
}

function allowedHostnames(): Set<string> {
  const hosts = new Set(['localhost', '127.0.0.1', '[::1]']);
  for (const o of (process.env.ALLOWED_ORIGINS ?? '').split(',')) {
    try {
      hosts.add(new URL(o.trim()).hostname.toLowerCase());
    } catch {
      // ignore malformed entry
    }
  }
  return hosts;
}

export function isAllowedRequestHost(reqUrl: string, rawHostHeader?: string): boolean {
  const allowed = allowedHostnames();
  try {
    const urlHost = new URL(reqUrl).hostname.toLowerCase();
    if (!allowed.has(urlHost)) return false;
  } catch {
    return false;
  }

  if (rawHostHeader !== undefined) {
    const trimmed = rawHostHeader.trim();
    if (!trimmed || /[/?#@\\\s]/.test(trimmed)) return false;
    try {
      const parsedHost = new URL(`http://${trimmed}`);
      if (parsedHost.username || parsedHost.password || parsedHost.pathname !== '/') {
        return false;
      }
      if (!allowed.has(parsedHost.hostname.toLowerCase())) return false;
    } catch {
      return false;
    }
  }

  return true;
}

const RATE_LIMIT_MAP_MAX = 5_000;

/** Socket address by default; rightmost X-Forwarded-For (or X-Real-IP fallback) only when TRUST_PROXY=1. */
function clientIpOf(c: Context): string {
  if (process.env.TRUST_PROXY === '1') {
    const xffParts = (c.req.header('x-forwarded-for') ?? '')
      .split(',')
      .map((part) => part.trim())
      .filter(Boolean);
    if (xffParts.length > 0) {
      return xffParts[xffParts.length - 1];
    }
    const realIp = c.req.header('x-real-ip')?.trim();
    if (realIp) return realIp;
  }
  try {
    return getConnInfo(c).remote.address ?? 'local';
  } catch {
    return 'local';
  }
}

/** CSP hashes for the inline theme/bootstrap script of the built page, so they never drift. */
export function inlineScriptHashes(htmlPath = 'dist/client/index.html'): string[] {
  if (!existsSync(htmlPath)) return [];
  return [...readFileSync(htmlPath, 'utf8').matchAll(/<script>([\s\S]*?)<\/script>/g)].map(
    (m) => `'sha256-${createHash('sha256').update(m[1]!).digest('base64')}'`,
  );
}

export function createApp(
  scheduler: CollectorScheduler,
  hub: RealtimeHub = new RealtimeHub(),
  options: {
    aisStreamConfigured?: boolean;
    getLiveVessels?: () => GeoPointFeature[];
    getUnifiedNews?: () => NewsItem[];
    getNewsStreamStats?: () => NewsStreamStats;
    regimeLedger?: RegimeHistoryLedger;
    signalLedger?: SignalHistoryLedger;
    forecastLedger?: ForecastVerificationLedger;
    getSignalIntel?: () => WorkstationSignalSnapshot | undefined;
    getForecastVerification?: () => ForecastVerificationSummary | undefined;
  } = {},
): Hono {
  const app = new Hono();
  const store = scheduler.getStore();
  let vietnamForecastCache: Awaited<ReturnType<typeof fetchVietnamForecasts>> | undefined;
  let vietnamForecastRequest: ReturnType<typeof fetchVietnamForecasts> | undefined;
  let lastSitrepRefreshMs = 0;
  const policySummaryBuckets = new Map<string, number[]>();
  const policyClauseBuckets = new Map<string, number[]>();
  const SITREP_COOLDOWN_MS = 20_000;
  /** One shared cooldown for every path that triggers an AI sitrep call. */
  const claimSitrep = (): { ok: boolean; retryAfterMs: number } => {
    const now = Date.now();
    if (now - lastSitrepRefreshMs < SITREP_COOLDOWN_MS) {
      return { ok: false, retryAfterMs: SITREP_COOLDOWN_MS - (now - lastSitrepRefreshMs) };
    }
    lastSitrepRefreshMs = now;
    return { ok: true, retryAfterMs: 0 };
  };

  app.use(
    '*',
    secureHeaders({
      contentSecurityPolicy: {
        defaultSrc: ["'self'"],
        scriptSrc: ["'self'", ...inlineScriptHashes()],
        styleSrc: ["'self'", "'unsafe-inline'"],
        imgSrc: ["'self'", 'data:'],
        objectSrc: ["'none'"],
        baseUri: ["'self'"],
        formAction: ["'self'"],
        // Space-separated origins that may iframe the dashboard, e.g. a SharePoint site.
        frameAncestors: ["'self'", ...(process.env.FRAME_ANCESTORS?.split(/\s+/).filter(Boolean) ?? [])],
      },
      // frame-ancestors covers framing; X-Frame-Options cannot express an allowlist.
      xFrameOptions: false,
      strictTransportSecurity: false,
    }),
  );

  // Anti DNS-rebinding & malformed Host protection: only answer for valid, known Host names.
  app.use('/api/*', async (c, next) => {
    if (!isAllowedRequestHost(c.req.url, c.req.header('host'))) {
      return c.json({ error: 'Host not allowed' }, 403);
    }
    await next();
  });

  // Anti CSRF & cross-site SSE/API exhaustion: block cross-site browser requests across all /api/*
  // endpoints (including GET /api/stream) unless Origin is explicitly allowlisted, and reject
  // untrusted Origin headers on state-mutating methods.
  app.use('/api/*', async (c, next) => {
    const origin = c.req.header('origin');
    const secFetchSite = c.req.header('sec-fetch-site')?.trim().toLowerCase();
    if (secFetchSite === 'cross-site' && (!origin || !resolveAllowedOrigin(origin))) {
      return c.json({ error: 'Cross-site request blocked' }, 403);
    }
    if (!['GET', 'HEAD', 'OPTIONS'].includes(c.req.method)) {
      if (origin && !resolveAllowedOrigin(origin)) {
        return c.json({ error: 'Origin not allowed' }, 403);
      }
    }
    await next();
  });

  // All JSON bodies here are tiny (question <= 400 chars, a doc id).
  app.use('/api/*', bodyLimit({ maxSize: 16 * 1024, onError: (c) => c.json({ error: 'Payload too large' }, 413) }));

  app.use(
    '/api/*',
    cors({
      origin: (origin) => resolveAllowedOrigin(origin),
    }),
  );

  // Never apply gzip/deflate middleware to /api/stream, as compression buffers small SSE frames
  const gzipMiddleware = compress();
  app.use('/api/*', async (c, next) => {
    if (c.req.path === '/api/stream') {
      await next();
      return;
    }
    return gzipMiddleware(c, next);
  });

  app.get('/api/stream', (c) => {
    if (hub.subscriberCount() >= MAX_SSE_CLIENTS) {
      return c.json({ error: 'Too many live connections, retry shortly' }, 503, { 'Retry-After': '30' });
    }
    const abortSignal = c.req.raw.signal;
    let cleanupFn: (() => void) | null = null;

    const stream = new ReadableStream<Uint8Array>({
      start(controller) {
        const pushBytes = (bytes: Uint8Array) => {
          // desiredSize <= 0 means the client is not reading: stop buffering for it.
          if ((controller.desiredSize ?? 1) <= 0) {
            cleanupFn?.();
            return;
          }
          try {
            controller.enqueue(bytes);
          } catch {
            // Stream closed
          }
        };
        const pushFrame = (frame: string) => {
          pushBytes(encoder.encode(frame));
        };
        const sendEvent = (event: RealtimeServerEvent) => {
          pushBytes(encodeSseEventFrame(event));
        };

        sendEvent({
          type: 'connected',
          serverTime: Date.now(),
          aisStreamConfigured: Boolean(options.aisStreamConfigured),
        });

        const unsubscribe = hub.subscribe(sendEvent);
        const heartbeat = setInterval(() => {
          pushFrame(`: ping ${Date.now()}\n\n`);
        }, 15_000);
        if (typeof heartbeat.unref === 'function') {
          heartbeat.unref();
        }

        cleanupFn = () => {
          unsubscribe();
          clearInterval(heartbeat);
          try {
            controller.close();
          } catch {
            // Already closed
          }
        };

        abortSignal.addEventListener('abort', cleanupFn, { once: true });
      },
      cancel() {
        cleanupFn?.();
      },
    }, new CountQueuingStrategy({ highWaterMark: SSE_MAX_QUEUED_FRAMES }));

    return new Response(stream, {
      status: 200,
      headers: {
        'Content-Type': 'text/event-stream; charset=utf-8',
        'Cache-Control': 'no-cache, no-transform',
        Connection: 'keep-alive',
        'X-Accel-Buffering': 'no',
      },
    });
  });

  app.get('/api/health', (c) => {
    return c.json(store.getAllHealth());
  });

  const vietnamForecastBuckets = new Map<string, number[]>();
  let vietnamForecastFailedAt = 0;
  const VIETNAM_FORECAST_FAIL_COOLDOWN_MS = 10_000;

  // The bridge is the same for a minute; recomputing it per request also rewrote the ledger on every hit.
  const VIETNAM_BRIDGE_TTL_MS = 60_000;
  let vietnamBridgeMemo:
    | { base: Awaited<ReturnType<typeof fetchVietnamForecasts>>; at: number; payload: unknown }
    | undefined;

  const buildVietnamForecastPayload = (
    base: Awaited<ReturnType<typeof fetchVietnamForecasts>>,
    now: number,
  ) => {
    if (vietnamBridgeMemo && vietnamBridgeMemo.base === base && now - vietnamBridgeMemo.at < VIETNAM_BRIDGE_TTL_MS) {
      return vietnamBridgeMemo.payload as ReturnType<typeof computeVietnamForecastPayload>;
    }
    const payload = computeVietnamForecastPayload(base, now);
    vietnamBridgeMemo = { base, at: now, payload };
    return payload;
  };

  const computeVietnamForecastPayload = (
    base: Awaited<ReturnType<typeof fetchVietnamForecasts>>,
    now: number,
  ) => {
    const rawMarkets = getRetainedMarketSnapshot(store, now);
    const portWatchSnap = (() => {
      const snap = store.get<PortWatchSnapshot>('imf-portwatch', now);
      if (!snap) return undefined;
      const h = store.getHealth('imf-portwatch', now);
      return h?.status === 'stale' || h?.status === 'error' ? { ...snap, retained: true } : snap;
    })();
    const vietnamEnv = store.get<VietnamEnvSnapshot>('vietnam-env', now) ?? undefined;
    const liveUnifiedNews = options.getUnifiedNews?.();
    const resolvedNews =
      liveUnifiedNews && liveUnifiedNews.length > 0
        ? liveUnifiedNews
        : (store.get<NewsItem[]>('rss-news', now) ?? []);
    const signalIntel = options.getSignalIntel?.() ?? options.signalLedger?.getLatestSnapshot();
    const verification =
      options.getForecastVerification?.() ?? options.forecastLedger?.getSummary(now);
    const predictions = store.get<PredictionItem[]>('polymarket', now) ?? [];

    const rawForecard = buildVietnamMacroBridgeForecard({
      now,
      baseForecasts: base.forecasts,
      markets: rawMarkets,
      portWatch: portWatchSnap,
      vietnamEnv,
      news: resolvedNews,
      signalIntel,
      verification,
      predictions,
    });
    const bridgeForecard = syncVietnamBridgeWithLedger(rawForecard, options.forecastLedger, now);
    return {
      ...base,
      bridgeForecard,
    };
  };

  app.get('/api/vietnam-forecast', async (c) => {
    const now = Date.now();
    const clientIp = clientIpOf(c);
    const recent = (vietnamForecastBuckets.get(clientIp) ?? []).filter((t) => now - t < 60_000);
    if (recent.length >= 15) {
      return c.json({ error: 'Tra cứu dự báo Việt Nam quá nhanh, vui lòng đợi ít giây.' }, 429);
    }
    setBounded(vietnamForecastBuckets, clientIp, [...recent, now], RATE_LIMIT_MAP_MAX);

    const currentMonth = new Date(now + 7 * 3_600_000).toISOString().slice(0, 7);
    const cachedMonth = vietnamForecastCache
      ? new Date(vietnamForecastCache.generatedAt + 7 * 3_600_000).toISOString().slice(0, 7)
      : '';
    const isFresh =
      Boolean(vietnamForecastCache) &&
      now - vietnamForecastCache!.generatedAt < 6 * 3_600_000 &&
      currentMonth === cachedMonth;

    if (isFresh && vietnamForecastCache) {
      return c.json(buildVietnamForecastPayload(vietnamForecastCache, now));
    }

    if (
      vietnamForecastFailedAt > 0 &&
      now - vietnamForecastFailedAt < VIETNAM_FORECAST_FAIL_COOLDOWN_MS
    ) {
      if (vietnamForecastCache) {
        return c.json(buildVietnamForecastPayload(vietnamForecastCache, now));
      }
      return c.json({ error: 'Không thể tải dữ liệu dự báo Việt Nam từ World Bank' }, 503);
    }

    try {
      vietnamForecastRequest ??= fetchVietnamForecasts(new Date(now));
      try {
        vietnamForecastCache = await vietnamForecastRequest;
        vietnamForecastFailedAt = 0;
      } finally {
        vietnamForecastRequest = undefined;
      }
      return c.json(buildVietnamForecastPayload(vietnamForecastCache, Date.now()));
    } catch (error) {
      vietnamForecastFailedAt = Date.now();
      console.error('[vietnam-forecast]', sanitizeSourceError(error));
      if (vietnamForecastCache) {
        return c.json(buildVietnamForecastPayload(vietnamForecastCache, now));
      }
      return c.json({ error: 'Không thể tải dữ liệu dự báo Việt Nam từ World Bank' }, 503);
    }
  });

  app.get('/api/marketing-brief', (c) => {
    const now = Date.now();
    const liveUnifiedNews = options.getUnifiedNews?.();
    const resolvedNews =
      liveUnifiedNews && liveUnifiedNews.length > 0
        ? liveUnifiedNews
        : store.get<NewsItem[]>('rss-news', now) ?? [];
    const items = buildMarketingBrief(
      store.get<TechCyberSnapshot>('tech-cyber', now),
      store.get<PolicyLegalSnapshot>('policy-legal', now),
      resolvedNews,
    );
    return c.json({ items });
  });

  const iocLookupBuckets = new Map<string, number[]>();
  app.get('/api/ioc-lookup', async (c) => {
    const q = (c.req.query('q') ?? '').trim();
    if (!q) {
      return c.json({ error: 'Thiếu tham số q (IP, mã CVE, tên miền, email, @username hoặc gói OSS)' }, 400);
    }
    if (q.length > 512) {
      return c.json({ error: 'Tham số truy vấn IOC quá dài (tối đa 512 ký tự)' }, 400);
    }
    const now = Date.now();
    const clientIp = clientIpOf(c);
    const recent = (iocLookupBuckets.get(clientIp) ?? []).filter((t) => now - t < 60_000);
    if (recent.length >= 15) {
      return c.json({ error: 'Tra cứu IOC/CVE quá nhanh, vui lòng đợi ít giây.' }, 429);
    }
    setBounded(iocLookupBuckets, clientIp, [...recent, now], RATE_LIMIT_MAP_MAX);
    try {
      const result = await lookupLiveIocOrCve(q);
      return c.json(result);
    } catch (err) {
      const status = (err as { status?: number })?.status === 503 ? 503 : 400;
      return c.json(
        { error: err instanceof Error ? err.message : 'Không thể tra cứu IOC/CVE' },
        status,
      );
    }
  });

  const vnStockChartBuckets = new Map<string, number[]>();
  app.get('/api/vn-stock-chart', async (c) => {
    const symbol = (c.req.query('symbol') ?? '').trim().toUpperCase();
    if (!isValidVnStockSymbol(symbol)) {
      return c.json({ error: 'Mã chứng khoán/phái sinh không hợp lệ (ví dụ: FPT, VCB, HPG, HPT, VN30F1M)' }, 400);
    }
    const now = Date.now();
    const clientIp = clientIpOf(c);
    const recent = (vnStockChartBuckets.get(clientIp) ?? []).filter((t) => now - t < 60_000);
    if (recent.length >= 30) {
      return c.json({ error: 'Tra cứu biểu đồ cổ phiếu quá nhanh, vui lòng đợi ít giây.' }, 429);
    }
    setBounded(vnStockChartBuckets, clientIp, [...recent, now], RATE_LIMIT_MAP_MAX);
    try {
      return c.json(await fetchVnStockChartSeries(symbol, now));
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Không thể tải biểu đồ cổ phiếu';
      return c.json({ error: msg }, msg.startsWith('Không tìm thấy') ? 404 : 502);
    }
  });

  const vnStockIntelBuckets = new Map<string, number[]>();
  app.get('/api/vn-stock-intel', async (c) => {
    const symbol = (c.req.query('symbol') ?? '').trim().toUpperCase();
    if (!isValidVnEquitySymbol(symbol)) {
      return c.json({ error: 'Mã cổ phiếu Việt Nam không hợp lệ (ví dụ: FPT, VCB, HPG, HPT)' }, 400);
    }
    const now = Date.now();
    const clientIp = clientIpOf(c);
    const recent = (vnStockIntelBuckets.get(clientIp) ?? []).filter((t) => now - t < 60_000);
    if (recent.length >= 30) {
      return c.json({ error: 'Tra cứu BCTC & cổ tức quá nhanh, vui lòng đợi ít giây.' }, 429);
    }
    setBounded(vnStockIntelBuckets, clientIp, [...recent, now], RATE_LIMIT_MAP_MAX);
    try {
      return c.json(await fetchVnSymbolCorporateIntel(symbol, now));
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Không thể tải dữ liệu BCTC & cổ tức';
      return c.json({ error: msg }, 502);
    }
  });

  app.get('/api/ai-sitrep', async (c) => {
    const existing = store.get<AiSitrepSnapshot>('ai-sitrep');
    if (existing) {
      return c.json(existing);
    }
    if (claimSitrep().ok) {
      if (store.getRegistration('ai-sitrep')) {
        const refreshed = await store.refresh('ai-sitrep', () => generateAiSitrep(store, false));
        return c.json(
          refreshed ?? store.get<AiSitrepSnapshot>('ai-sitrep') ?? buildDeterministicSitrep(store),
        );
      }
      const sitrep = await generateAiSitrep(store, false);
      store.set('ai-sitrep', sitrep, 6 * 3_600_000, sitrep.bullets.length);
      return c.json(sitrep);
    }
    return c.json(store.get<AiSitrepSnapshot>('ai-sitrep') ?? buildDeterministicSitrep(store));
  });

  app.post('/api/ai-sitrep/refresh', async (c) => {
    const claim = claimSitrep();
    if (!claim.ok) {
      return c.json(
        {
          error: 'Bản tin AI Sitrep vừa mới cập nhật, vui lòng đợi ít giây.',
          retryAfterMs: claim.retryAfterMs,
        },
        429,
      );
    }
    if (store.getRegistration('ai-sitrep')) {
      const refreshed = await store.refresh('ai-sitrep', () => generateAiSitrep(store, true));
      return c.json(
        refreshed ?? store.get<AiSitrepSnapshot>('ai-sitrep') ?? buildDeterministicSitrep(store),
      );
    }
    const sitrep = await generateAiSitrep(store, true);
    store.set('ai-sitrep', sitrep, 6 * 3_600_000, sitrep.bullets.length);
    return c.json(sitrep);
  });

  app.post('/api/ai-ask', async (c) => {
    try {
      const body = (await c.req.json()) as { question?: string };
      const clientIp = clientIpOf(c);
      const res = await answerMonitorQuestion(String(body?.question ?? ''), store, clientIp);
      return c.json(res);
    } catch (err) {
      const status = (err as { status?: number })?.status === 429 ? 429 : 400;
      return c.json(
        { error: err instanceof Error ? err.message : 'Không thể xử lý câu hỏi AI' },
        status,
      );
    }
  });

  const legalValidityBuckets = new Map<string, number[]>();
  app.get('/api/legal-validity', async (c) => {
    const code = (c.req.query('code') ?? '').trim();
    if (!/^\d[\p{L}\d/.-]{2,59}$/u.test(code)) {
      return c.json({ error: 'Số hiệu văn bản không hợp lệ' }, 400);
    }
    const now = Date.now();
    const clientIp = clientIpOf(c);
    const recent = (legalValidityBuckets.get(clientIp) ?? []).filter((t) => now - t < 60_000);
    if (recent.length >= 20) {
      return c.json({ error: 'Tra quá nhanh, thử lại sau 1 phút.' }, 429);
    }
    setBounded(legalValidityBuckets, clientIp, [...recent, now], RATE_LIMIT_MAP_MAX);
    try {
      return c.json({ matches: await lookupLegalValidity(code) });
    } catch (error) {
      console.warn('[legal-validity]', error instanceof Error ? error.message : error);
      return c.json({ error: 'vbpl.vn chưa phản hồi, thử lại sau.' }, 502);
    }
  });

  app.post('/api/policy-summarize', async (c) => {
    try {
      const body = (await c.req.json()) as { id?: string };
      if (typeof body?.id !== 'string' || !body.id || body.id.length > 2000) {
        return c.json({ error: 'Thiếu mã văn bản cần tóm tắt' }, 400);
      }

      const now = Date.now();
      const clientIp = clientIpOf(c);
      const windowMs = 60_000;
      const recent = (policySummaryBuckets.get(clientIp) ?? []).filter((t) => now - t < windowMs);
      if (recent.length >= 6) {
        policySummaryBuckets.set(clientIp, recent);
        return c.json(
          {
            error: 'Đang đạt giới hạn tóm tắt AI (tối đa 6 văn bản/phút), vui lòng thử lại sau ít giây.',
            retryAfterMs: windowMs - (now - recent[0]),
          },
          429,
        );
      }
      setBounded(policySummaryBuckets, clientIp, [...recent, now], RATE_LIMIT_MAP_MAX);

      // Never trust client-supplied title/docCode: they feed the AI prompt and the result is
      // persisted on the item, so take them from the server-side snapshot by id.
      const currentPolicy = store.get<PolicyLegalSnapshot>('policy-legal');
      const target = currentPolicy?.items.find((item) => item.id === body.id);
      if (!currentPolicy || !target) {
        return c.json({ error: 'Không tìm thấy văn bản' }, 404);
      }

      const summary = await summarizeSinglePolicyItemWithAi({
        id: target.id,
        title: target.title,
        docCode: target.docCode,
        sector: target.sector,
        source: target.source,
        issuingBody: target.issuingBody,
        signer: target.signer,
        issuedDate: target.issuedDate,
        effectiveDate: target.effectiveDate,
        legalRelations: target.legalRelations,
      });

      const patched = await store.patchData<PolicyLegalSnapshot>('policy-legal', (latestPolicy) => ({
        ...latestPolicy,
        items: latestPolicy.items.map((item) =>
          item.id === summary.id ? { ...item, highlights: summary.highlights, aiSummarized: true } : item,
        ),
      }));
      if (!patched) {
        const updatedPolicy: PolicyLegalSnapshot = {
          ...currentPolicy,
          items: currentPolicy.items.map((item) =>
            item.id === summary.id ? { ...item, highlights: summary.highlights, aiSummarized: true } : item,
          ),
        };
        store.set('policy-legal', updatedPolicy, 12 * 3_600_000, updatedPolicy.items.length);
      }

      return c.json(summary);
    } catch (err) {
      return c.json(
        { error: err instanceof Error ? err.message : 'Không thể tóm tắt văn bản bằng AI' },
        400,
      );
    }
  });

  app.post('/api/policy-clause-impact', async (c) => {
    try {
      const body = (await c.req.json()) as { id?: string };
      if (typeof body?.id !== 'string' || !body.id || body.id.length > 2000) {
        return c.json({ error: 'Thiếu mã văn bản cần đối chiếu sửa đổi' }, 400);
      }

      const now = Date.now();
      const clientIp = clientIpOf(c);
      const windowMs = 60_000;
      const recent = (policyClauseBuckets.get(clientIp) ?? []).filter((t) => now - t < windowMs);
      if (recent.length >= 10) {
        policyClauseBuckets.set(clientIp, recent);
        return c.json(
          {
            error: 'Đang đạt giới hạn phân tích điều khoản (tối đa 10 văn bản/phút), vui lòng thử lại sau ít giây.',
            retryAfterMs: windowMs - (now - recent[0]!),
          },
          429,
        );
      }
      setBounded(policyClauseBuckets, clientIp, [...recent, now], RATE_LIMIT_MAP_MAX);

      const currentPolicy = store.get<PolicyLegalSnapshot>('policy-legal');
      const target = currentPolicy?.items.find((item) => item.id === body.id);
      if (!currentPolicy || !target) {
        return c.json({ error: 'Không tìm thấy văn bản trong phiên hiện tại' }, 404);
      }

      const impact = await analyzePolicyClauseImpact(target, currentPolicy.items, now);
      return c.json(impact);
    } catch (err) {
      return c.json(
        { error: err instanceof Error ? err.message : 'Không thể đối chiếu điều khoản lúc này' },
        503,
      );
    }
  });

  app.get('/api/bootstrap', (c) => {
    const now = Date.now();
    const rawMarkets = getRetainedMarketSnapshot(store, now);
    const diagnosticMarkets = rawMarkets ? null : store.getDiagnosticSnapshot<MarketSnapshot>('markets-crypto');
    const expiredMacroNotices = diagnosticMarkets
      ? collectExpiredMacroNotices(markMarketSnapshotRetained(diagnosticMarkets, now), now)
      : undefined;
    const wbHealth = store.getHealth('macro-worldbank', now);
    const wbRaw = store.get<MacroCountryIndicator[]>('macro-worldbank', now) ?? rawMarkets?.macro ?? [];
    const wbRetained = wbHealth?.status === 'stale' || wbHealth?.status === 'error';
    const macro = wbRetained ? wbRaw.map((row) => ({ ...row, retained: true })) : wbRaw;
    const predictionsPayload = store.get<PredictionItem[]>('polymarket', now) ?? [];

    const liveWsVessels = options.getLiveVessels?.();
    const resolvedVessels = resolveFreshVessels(
      store.get<GeoPointFeature[]>('maritime-vessels', now) ?? [], now, liveWsVessels,
    ).slice(0, 750);

    const liveUnifiedNews = options.getUnifiedNews?.();
    const resolvedNews = (
      liveUnifiedNews && liveUnifiedNews.length > 0
        ? liveUnifiedNews
        : store.get<NewsItem[]>('rss-news', now) ?? []
    ).slice(0, 140);

    const payload: BootstrapResponse = {
      serverTime: now,
      layers: {
        vessels: resolvedVessels,
        cyberThreats: store.get<GeoPointFeature[]>('cyber-threats', now) ?? [],
        gpsOutages: store.get<GeoPointFeature[]>('gps-outages', now) ?? [],
        earthquakes: store.get<GeoPointFeature[]>('earthquakes', now) ?? [],
        natural: store.get<GeoPointFeature[]>('natural-events', now) ?? [],
        geopolitics: store.get<GeoPointFeature[]>('geopolitics-gdelt', now) ?? [],
      },
      markets: {
        quotes: rawMarkets?.quotes ?? [],
        crypto: rawMarkets?.crypto ?? [],
        fearGreed: rawMarkets?.fearGreed ?? null,
        macro,
        vnGold: rawMarkets?.vnGold ?? [],
        ...(rawMarkets?.vnFuel ? { vnFuel: rawMarkets.vnFuel } : {}),
        ...(rawMarkets?.usCrudeInventory ? { usCrudeInventory: rawMarkets.usCrudeInventory } : {}),
        ...(rawMarkets?.vnYieldCurve ? { vnYieldCurve: rawMarkets.vnYieldCurve } : {}),
        ...(rawMarkets?.vnSbvFxBand ? { vnSbvFxBand: rawMarkets.vnSbvFxBand } : {}),
        ...(rawMarkets?.vnCorporateCalendar
          ? { vnCorporateCalendar: rawMarkets.vnCorporateCalendar }
          : {}),
        vn30: rawMarkets?.vn30 ?? [],
        ...(rawMarkets?.hoseMicrostructure ? { hoseMicrostructure: rawMarkets.hoseMicrostructure } : {}),
        ...(rawMarkets?.cryptoDerivatives ? { cryptoDerivatives: rawMarkets.cryptoDerivatives } : {}),
        ...(rawMarkets?.chartSeries ? { chartSeries: rawMarkets.chartSeries } : {}),
        fred: rawMarkets?.fred ?? [],
        ...(rawMarkets?.centralBankRates ? { centralBankRates: rawMarkets.centralBankRates } : {}),
        ...(rawMarkets?.confirmedReleaseDates
          ? { confirmedReleaseDates: rawMarkets.confirmedReleaseDates }
          : {}),
        ...(rawMarkets?.vnMacroPulse ? { vnMacroPulse: rawMarkets.vnMacroPulse } : {}),
        ...(rawMarkets?.crossChecks ? { crossChecks: rawMarkets.crossChecks } : {}),
        ...(expiredMacroNotices ? { expiredMacroNotices } : {}),
        updatedAt: rawMarkets?.updatedAt ?? now,
      },
      predictions: predictionsPayload,
      news: resolvedNews,
      health: store.getAllHealth(now),
      aisStreamConfigured: Boolean(options.aisStreamConfigured),
      newsStreamStats: options.getNewsStreamStats?.(),
      techCyber: store.get<TechCyberSnapshot>('tech-cyber', now) ?? undefined,
      policyLegal: store.get<PolicyLegalSnapshot>('policy-legal', now) ?? undefined,
      googleTrends: store.get<GoogleTrendsSnapshot>('google-trends', now) ?? undefined,
      worldAttention: store.get<WorldAttentionSnapshot>('world-attention', now) ?? undefined,
      vietnamEnv: store.get<VietnamEnvSnapshot>('vietnam-env', now) ?? undefined,
      spaceWeather: store.get<SpaceWeatherSnapshot>('space-weather', now) ?? undefined,
      cloudflareRadar: (() => {
        const snap = store.get<CloudflareRadarSnapshot>('cloudflare-radar', now);
        if (!snap) return undefined;
        const h = store.getHealth('cloudflare-radar', now);
        return h?.status === 'stale' || h?.status === 'error' ? { ...snap, retained: true } : snap;
      })(),
      hptIntel: store.get<HptCompanyIntelSnapshot>('hpt-intel', now) ?? undefined,
      techEvents: store.get<TechEventsSnapshot>('tech-events', now) ?? undefined,
      aiBubble: store.get<AiBubbleSnapshot>('ai-bubble', now) ?? undefined,
      aiForecasts: store.get<AiForecastsSnapshot>('ai-forecasts', now) ?? undefined,
      portWatch: (() => {
        const snap = store.get<PortWatchSnapshot>('imf-portwatch', now);
        if (!snap) return undefined;
        const h = store.getHealth('imf-portwatch', now);
        return h?.status === 'stale' || h?.status === 'error' ? { ...snap, retained: true } : snap;
      })(),
      aiSitrep: store.get<AiSitrepSnapshot>('ai-sitrep', now) ?? undefined,
      regimeHistory: options.regimeLedger
        ? options.regimeLedger.getHistory()
        : undefined,
      ...(() => {
        const signalIntel = options.getSignalIntel?.() ?? options.signalLedger?.getLatestSnapshot();
        const forecastVerification =
          options.getForecastVerification?.() ?? options.forecastLedger?.getSummary(now);
        return {
          ...(signalIntel ? { signalIntel } : {}),
          ...(forecastVerification ? { forecastVerification } : {}),
        };
      })(),
    };

    return c.json(payload);
  });

  app.get('/api/live-fast', (c) => {
    const now = Date.now();
    const rawMarkets = getRetainedMarketSnapshot(store, now);
    const diagnosticMarkets = rawMarkets ? null : store.getDiagnosticSnapshot<MarketSnapshot>('markets-crypto');
    const expiredMacroNotices = diagnosticMarkets
      ? collectExpiredMacroNotices(markMarketSnapshotRetained(diagnosticMarkets, now), now)
      : undefined;

    const liveWsVessels = options.getLiveVessels?.();
    const resolvedVessels = resolveFreshVessels(
      store.get<GeoPointFeature[]>('maritime-vessels', now) ?? [], now, liveWsVessels,
    ).slice(0, 750);

    const payload: LiveFastResponse = {
      serverTime: now,
      // A client on a live SSE stream already has these; they are most of the payload.
      ...(c.req.query('vessels') === '0' ? {} : { vessels: resolvedVessels }),
      ...(c.req.query('quakes') === '0' ? {} : { earthquakes: store.get<GeoPointFeature[]>('earthquakes', now) ?? [] }),
      quotes: rawMarkets?.quotes ?? [],
      crypto: rawMarkets?.crypto ?? [],
      fearGreed: rawMarkets?.fearGreed ?? null,
      vnGold: rawMarkets?.vnGold ?? [],
      ...(rawMarkets?.vnFuel ? { vnFuel: rawMarkets.vnFuel } : {}),
      ...(rawMarkets?.vnYieldCurve ? { vnYieldCurve: rawMarkets.vnYieldCurve } : {}),
      ...(rawMarkets?.vnSbvFxBand ? { vnSbvFxBand: rawMarkets.vnSbvFxBand } : {}),
      ...(rawMarkets?.vnCorporateCalendar
        ? { vnCorporateCalendar: rawMarkets.vnCorporateCalendar }
        : {}),
      vn30: rawMarkets?.vn30 ?? [],
      ...(rawMarkets?.hoseMicrostructure ? { hoseMicrostructure: rawMarkets.hoseMicrostructure } : {}),
      ...(rawMarkets?.cryptoDerivatives ? { cryptoDerivatives: rawMarkets.cryptoDerivatives } : {}),
      fred: rawMarkets?.fred ?? [],
      ...(rawMarkets?.centralBankRates ? { centralBankRates: rawMarkets.centralBankRates } : {}),
      ...(rawMarkets?.confirmedReleaseDates
        ? { confirmedReleaseDates: rawMarkets.confirmedReleaseDates }
        : {}),
      ...(rawMarkets?.vnMacroPulse ? { vnMacroPulse: rawMarkets.vnMacroPulse } : {}),
      ...(rawMarkets?.crossChecks ? { crossChecks: rawMarkets.crossChecks } : {}),
      ...(expiredMacroNotices ? { expiredMacroNotices } : {}),
      predictions: store.get<PredictionItem[]>('polymarket', now) ?? [],
      googleTrends: store.get<GoogleTrendsSnapshot>('google-trends', now),
      spaceWeather: store.get<SpaceWeatherSnapshot>('space-weather', now) ?? undefined,
      cloudflareRadar: (() => {
        const snap = store.get<CloudflareRadarSnapshot>('cloudflare-radar', now);
        if (!snap) return undefined;
        const h = store.getHealth('cloudflare-radar', now);
        return h?.status === 'stale' || h?.status === 'error' ? { ...snap, retained: true } : snap;
      })(),
      health: store.getAllHealth(now),
      ...(() => {
        const signalIntel = options.getSignalIntel?.() ?? options.signalLedger?.getLatestSnapshot();
        const forecastVerification =
          options.getForecastVerification?.() ?? options.forecastLedger?.getSummary(now);
        return {
          ...(signalIntel ? { signalIntel } : {}),
          ...(forecastVerification ? { forecastVerification } : {}),
        };
      })(),
    };

    return c.json(payload);
  });

  app.post('/api/refresh/:collectorName', async (c) => {
    const name = c.req.param('collectorName');

    if (name === 'polymarket-news') {
      const targets = (['polymarket', 'rss-news'] as const).filter((id) => scheduler.hasCollector(id));
      if (targets.length === 0) {
        return c.json({ error: 'Unknown collector' }, 404);
      }
      for (const id of targets) {
        const claim = store.tryClaimForceRefresh(id);
        if (!claim.allowed) {
          return c.json(
            {
              error: 'Rate limit active for collector refresh',
              retryAfterMs: claim.retryAfterMs,
            },
            429,
          );
        }
      }
      await Promise.all(targets.map((id) => scheduler.refreshCollector(id)));
      return c.json({ ok: true, refreshed: targets, health: store.getAllHealth() });
    }

    if (!scheduler.hasCollector(name)) {
      return c.json({ error: `Unknown collector "${name}"` }, 404);
    }

    if (name === 'ai-sitrep') {
      const sitrepClaim = claimSitrep();
      if (!sitrepClaim.ok) {
        return c.json(
          { error: 'AI sitrep cooldown active', retryAfterMs: sitrepClaim.retryAfterMs },
          429,
        );
      }
    }

    const claim = store.tryClaimForceRefresh(name);
    if (!claim.allowed) {
      return c.json(
        {
          error: 'Force refresh cooldown active (minimum 10s interval)',
          retryAfterMs: claim.retryAfterMs,
        },
        429,
      );
    }

    await scheduler.refreshCollector(name);
    return c.json({
      ok: true,
      collector: name,
      health: store.getHealth(name),
    });
  });

  return app;
}
