# AGENTS.md — Project Context for AI Agents

Project: `/Users/vophuthinh/Code/worldmonitor` — independent World Monitor (`Trạm tin`). Calls free/keyless upstream APIs directly (no dependency on `worldmonitor.app`). Vietnam / East Sea (Biển Đông) / ASEAN focus. Phase 1 is done; project has evolved into a panel-only 6-tab intelligence workstation.

## Locked Decisions (do not re-ask)
- Build independent, call upstream APIs directly. Reference `koala73/worldmonitor` patterns from `docs/reference/koala73-source-refs/` instead of re-fetching from GitHub.
- Stack: TypeScript monorepo. `Hono` backend (port `8787`, binds `127.0.0.1`), `React 19` + `Vite` + `Tailwind v4` (port `5174`), `Vitest`.
- One command to run: `npm run dev`. No external cloud services.
- License: AGPL-3.0.

## Layout
- `server/app.ts` — Hono routes, security guards, rate limiters, SSE endpoint. `server/index.ts` — registers 19 collectors, starts scheduler, SSE hub, and realtime streams.
- `server/collectors/` — one orchestrator per data source with focused sub-modules:
  - `markets-crypto.ts` -> `markets/{crypto,crypto-derivatives,fx-yahoo,vn-gold-stocks,vn-stock-chart,vn-microstructure,vn-history,vn-valuation-macro,vn-official-macro,vn-fuel,fred}.ts`
  - `hpt-company-intel.ts` -> `hpt/{config,sources,ai,ct-radar,apify-social}.ts`
  - `vietnam-policy-legal.ts` -> `legal/{vn-legal-graph,vn-legal-validity,feeds,ai-summary}.ts`
  - `polymarket-news.ts` -> `news/{feeds,dedup}.ts`
  - `tech-cyber-intel.ts` -> `tech/{feeds,normalizers,polite-fetch,release-comms}.ts`
  - `vietnam-env-outages.ts` + `forecast-ensemble.ts`, `cloudflare-radar.ts` (Cloudflare Radar API v4), `space-weather.ts` (NOAA SWPC), `world-attention.ts` (Wikipedia + GDELT GKG + Mastodon), `vietnam-forecast.ts`, `maritime-vessels.ts`, `cyber-threats.ts`, `earthquakes.ts`, `natural-events.ts`, `geopolitics-gdelt.ts`, `google-trends.ts`, `macro-worldbank.ts`.
- `server/cache/` — scheduler + 2-tier store (immutable RAM + serialized atomic `.cache/*.json` writes).
- `server/realtime/` — SSE hub, Binance / VN Live (`SSI`) / Polymarket / unified news streams with handshake & liveness watchdogs.
- `server/lib/` — Groq/Gemini AI (`groq-intel`, `groq-budget`), IOC/CVE + Shodan/GreyNoise/FIRST.org EPSS scanner (`ioc-scanner`), marketing brief (`marketing-brief`), Telegram alerter, regime ledger, feed-date parser, translator, HTTP URL/SSRF/byte-cap helpers (`http.ts`).
- `shared/` — types, sovereignty & MISP threat-actor registries (`sea-sovereignty-text.ts`, `registries/{misp-galaxy-profiles,vietnam-sovereignty}.ts`), `keyword-cloud.ts`, `vn-legal-network.ts`, `domain-phishing-radar.ts`, `maritime-freshness.ts`, `vn-live.ts`, `vn-stock-quant.ts` (`vnstock-js/indicators` Bollinger/MACD/S-R/O'Neil + VN T+2.5 backtest), `macro-health.ts` barrel over `macro/{calibration,core,inputs,vietnam,vietnam-forecast,observation-freshness,us,compass-signals,compass,allocation,quant-risk}.ts`, `intelligence.ts`, `catalysts-chokepoints.ts`, `search.ts`.
- `client/src/` — `App.tsx`, `components/` (`TopCommandBar`, `CommandPaletteModal`, `LiveOverlays`, `RightIntelPanel` rendering `<main>`), `components/right-panel/` (6 tabs; first eager, 5 lazy with 3-tab LRU mount cache), `hooks/useMonitorData.ts`. There is no map UI: the dashboard is panel-only (map UI and map-only static geo bundles were removed Dec 2026; spatial collectors remain for intelligence posture, CII, and cross-correlation panels).
- `tests/` — 68 Vitest files covering collectors, macro engines, security guardrails, and jsdom React interaction suites.

## Collectors (19 ids in `server/index.ts`)
`maritime-vessels` (AISStream + Digitraffic commercial cargo & tanker shipping), `cyber-threats` (Feodo, C2Intel, SANS DShield, IPSUM, Emerging Threats, FireHOL, Blocklist.de), `gps-outages`, `cloudflare-radar` (Cloudflare Radar API v4 outages, traffic anomalies, VN/global BGP hijacks & route leaks, VN L7/L3 DDoS & AI crawler share), `earthquakes` (USGS), `natural-events` (EONET+GDACS+NWS+FIRMS), `geopolitics-gdelt`, `space-weather` (NOAA SWPC Kp, G/R/S scales, L1 solar wind & IMF Bz), `vietnam-env` (Open-Meteo marine/air/Red River & Mekong GloFAS + 6-model `forecast-ensemble.ts` + NCHMF), `markets-crypto` (quotes, crypto, VN30, VN gold, domestic retail fuel, HOSE microstructure, crypto derivatives, FRED, VN macro pulse), `macro-worldbank`, `polymarket`, `google-trends`, `world-attention` (Wikipedia EN/VI most-read + GDELT GKG top persons + Mastodon trending tags), `rss-news` (multi-source velocity + 3-layer dedup), `tech-cyber` (170+ sources incl. 75 Microsoft, MS Learn & MVP/analyst feeds across 5 pillars, APAC/EU CERTs, APT labs, CISA KEV, NVD, GitHub Advisories & OSS Malware, EPSS, Ransomware.live, HF Daily Papers, GitHub Trending), `policy-legal` (VN legal graph + detail enrichment + `vbpl.vn` validity & TimLuat lookup), `hpt-intel` (HNX/VSDC + bidding + press + CT SSL phishing radar + Apify social), `ai-sitrep`. Intervals 45s–6h; tuned to avoid 429s — do not shorten without checking.

## API (all under `/api`)
`GET /stream` (SSE), `/health`, `/bootstrap`, `/live-fast`, `/ioc-lookup`, `/vn-stock-chart`, `/vietnam-forecast`, `/marketing-brief`, `/legal-validity`, `/ai-sitrep`; `POST /ai-sitrep/refresh`, `/ai-ask`, `/policy-summarize`, `/refresh/:collectorName`. AI, forecast, lookup, and refresh endpoints are rate-limited. Guards on `/api/*`: Host allowlist (anti DNS-rebinding on both API and static routes), `Sec-Fetch-Site: cross-site` block across `/api/*` (anti CSRF & anti cross-site SSE exhaustion), `Origin` check on writes, CORS whitelist (localhost + `ALLOWED_ORIGINS`). Client IP = socket address; rightmost `X-Forwarded-For` (or `X-Real-IP` fallback) only trusted with `TRUST_PROXY=1`. SSE capped at 200 clients and slow readers are dropped (`MAX_SSE_CLIENTS`, `SSE_MAX_QUEUED_FRAMES` in `server/app.ts`); long-lived in-process Maps use `setBounded` (`server/lib/bounded-map.ts`). Every response carries CSP and `nosniff` (inline-script hashes are read from `dist/client/index.html`). `/live-fast?vessels=0&quakes=0` omits layers a streaming client already has. Outbound requests through `server/lib/http.ts` are spaced per host (`HOST_GAP_MS`), pause a host on 429 (or 503 + `Retry-After`) and a URL on 403; raw `fetch` calls bypass this. Bodies capped at 16 KB; outbound responses streaming-capped at 10–30 MB with redirect SSRF validation; one shared 20s cooldown for all AI-sitrep triggers. `/policy-summarize` takes only `id` and reads title/relations from the server snapshot.

## Main workstation tabs
`intel` (Live Intel + World Attention Word Cloud + News by Country + NOAA SWPC Space Weather + 6-model VN Ensemble), `techCyber` (AI/Cyber + Microsoft Tech & Learn Hub + MISP Galaxy + EPSS % + Ransomware.live), `news` (Unified Firehose + Multi-Source Velocity), `policy` (Vietnam Policy/Legal Knowledge Graph + `vbpl.vn` live validity + TimLuat), `markets` (5-zone Markets + TradingView VPVR/Anchored VWAP/T+2.5 Backtest + Squarified Treemap + HOSE Screener + VN Retail Fuel + Macro Health + Investment Compass), `hpt` (HPT Corporate Radar + SSL CT Brand/Phishing Radar + Sentiment Filter; alerts via Telegram run headless from `.env`, no UI config).

## Env (`.env`, optional — app runs without any)
`AISSTREAM_API_KEY`, `GROQ_API_KEY`, `GEMINI_API_KEY`, `GITHUB_TOKEN`, `CLOUDFLARE_API_TOKEN`, `FRED_API_KEY`, `NASA_FIRMS_API_KEY`, `TELEGRAM_BOT_TOKEN`, `TELEGRAM_CHAT_ID`, `HEARTBEAT_URL`, `SERPER_API_KEY`, `APIFY_API_TOKEN`, `SEARXNG_BASE_URL`, `HPT_TELEGRAM_CHANNELS`, `GOOGLE_CSE_API_KEY`, `GOOGLE_CSE_CX`, `META_PAGE_ID`, `META_PAGE_ACCESS_TOKEN`, `PORT`, `HOST`, `ALLOWED_ORIGINS` (also extends allowed Host names), `FRAME_ANCESTORS` (CSP iframe allowlist), `TRUST_PROXY`. Never commit `.env`.

## Commands
`npm run dev` · `npm test` · `npm run typecheck` · `npm run build` · `npm start`. Verify with typecheck + tests + build before claiming done.

## Known Debt & Maintenance Notes
- Macro engines (`shared/macro/{us,vietnam,compass}.ts`): missing series/indicators are omitted from metrics and scores, never replaced by invented defaults; unknown pillar data uses neutral prior `NEUTRAL_SCORE = 52`. All policy targets and scoring centers live in `shared/macro/calibration.ts` (calibrated Dec 2026: `VN_CPI_TARGET_PCT = 4.5`, one centre per variable shared by score, z-score, compass and benchmark: USD/VND `26,150` (warn above `26,350`), overnight interbank `5.2%` (warn at `6.5%`), GDP score centre `6.0%`, VN ERP `1.8%`) — revisit `calibration.ts` periodically as SBV/Fed regimes evolve.
- Client tests include React interaction tests in jsdom; continue checking real-browser rendering, keyboard/screen-reader navigation, and contrast when changing UI components. Measure server+shared coverage with `npx vitest run --coverage --coverage.include='server/**/*.ts' --coverage.include='shared/**/*.ts'`.
- Several unofficial upstream sources (Yahoo v8 UA, Reddit, public Telegram, NCHMF, domestic fuel tables, GitHub Trending HTML) can change markup or rate-limit; collector health is exposed at `/api/health` and shown in `TopCommandBar` while 2-tier `.cache/*.json` preserves last known good data with explicit `retained` flags.

## Reference Library (consult, do not re-fetch)
- `docs/reference/koala73-source-refs/` — koala73 modules (military classifier, EONET/GDACS, chokepoints, finance geo, etc.).
- `docs/reference/worldmonitor-apis/` — 551 upstream APIs, 247 endpoints, `openapi.json`, `feeds.ts`.
- `docs/superpowers/specs/2026-11-22-custom-worldmonitor-design.md` — original Phase 1 spec (historical).
- `docs/superpowers/plans/2026-11-22-worldmonitor-phase1.md` — Phase 1 plan (done).
- `HANDOFF_CONTEXT.md`, `docs/chat-history/` — history of the initial session only.
