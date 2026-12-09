# AGENTS.md — Project Context for AI Agents

Project: `/Users/vophuthinh/Code/worldmonitor` — independent World Monitor. Calls free/keyless upstream APIs directly (no dependency on `worldmonitor.app`). Vietnam / East Sea (Biển Đông) / ASEAN focus. Phase 1 is done; project has grown well past the original spec.

## Locked Decisions (do not re-ask)
- Build independent, call upstream APIs directly. Reference `koala73/worldmonitor` patterns from `docs/reference/koala73-source-refs/` instead of re-fetching from GitHub.
- Stack: TypeScript monorepo. `Hono` backend (port `8787`, binds `127.0.0.1`), `React 19` + `Vite` + `Tailwind v4` (port `5174`), `Vitest`.
- One command to run: `npm run dev`. No external cloud services.
- License: AGPL-3.0.

## Layout
- `server/app.ts` — Hono routes. `server/index.ts` — registers 21 collectors, starts scheduler, SSE hub, streams.
- `server/collectors/` — one orchestrator per data source with focused sub-modules:
  - `markets-crypto.ts` -> `markets/{crypto,crypto-derivatives,fx-yahoo,vn-gold-stocks,vn-stock-chart,vn-microstructure,vn-valuation-macro,vn-fuel,fred}.ts`
  - `hpt-company-intel.ts` -> `hpt/{config,sources,ai,ct-radar,apify-social}.ts`
  - `vietnam-policy-legal.ts` -> `legal/{vn-legal-graph,feeds,ai-summary}.ts`
  - `polymarket-news.ts` -> `news/{feeds,dedup}.ts`
  - `tech-cyber-intel.ts` -> `tech/{feeds,normalizers}.ts`
  - `orbital-satellites.ts` (CelesTrak NORAD GP), `space-weather.ts` (NOAA SWPC).
- `server/cache/` — scheduler + 2-tier store (RAM + atomic `.cache/*.json`).
- `server/realtime/` — SSE hub, Binance / Polymarket / unified news streams.
- `server/lib/` — Groq/Gemini AI (`groq-intel`), IOC/CVE + Shodan/GreyNoise/FIRST.org EPSS scanner (`ioc-scanner`), point weather (`spot-weather`), Telegram alerter, regime ledger, feed-date parser, translator.
- `shared/` — types, static registries (`registries/`), `orbital.ts` (SGP4 `satellite.js` propagation), `geodesic.ts` (great-circle ruler, ETA & 12nm/200nm EEZ rings), `vn-stock-quant.ts` (`vnstock-js/indicators` Bollinger/MACD/S-R/O'Neil + VN T+2.5 backtest), `macro-health.ts` barrel over `macro/{calibration,core,inputs,vietnam,us,compass-signals,compass,allocation,quant-risk}.ts`, `intelligence.ts`, catalysts/chokepoints, dead-reckoning.
- `client/src/` — `App.tsx`, `components/` (top bar, command palette, live alert stack, `RightIntelPanel`), `components/right-panel/` (6 tabs; first eager, 5 lazy), `hooks/useMonitorData.ts`. There is no map UI: the dashboard is panel-only (the map was removed Dec 2026; collectors and `shared/geodesic.ts`, `dead-reckoning.ts`, `orbital.ts` are kept for the data panels and tests).
- `tests/` — 65 Vitest files, 487 tests.

## Collectors (21 ids in `server/index.ts`)
`maritime-vessels` (AISStream + Digitraffic commercial cargo & tanker shipping), `orbital-satellites` (CelesTrak NORAD GP + SGP4), `cyber-threats` (Feodo, C2Intel, SANS DShield, IPSUM, Emerging Threats, FireHOL, Blocklist.de), `gps-outages`, `earthquakes` (USGS), `natural-events` (EONET+GDACS+NHC+FIRMS), `geopolitics-gdelt`, `weather-radar` (RainViewer), `tropical-cyclones` (GDACS/JTWC tracks), `weather-satellite` (JMA Himawari-9 B13), `vietnam-env` (Open-Meteo marine/air/GloFAS + 6-model `forecast-ensemble.ts` + NCHMF), `space-weather` (NOAA SWPC Kp, G/R/S scales, L1 solar wind & IMF Bz), `markets-crypto` (quotes, crypto, VN30, VN gold, domestic retail fuel, FRED, VN macro pulse), `macro-worldbank`, `polymarket`, `google-trends`, `rss-news` (multi-source velocity + 3-layer dedup), `tech-cyber` (170+ sources incl. 75 Microsoft, MS Learn & MVP/analyst feeds across 5 pillars, APAC/EU CERTs, APT labs, CISA KEV, NVD, GitHub Advisories & OSS Malware, EPSS, Ransomware.live, HF Daily Papers, GitHub Trending), `policy-legal` (VN legal graph + detail enrichment + TimLuat lookup), `hpt-intel`, `ai-sitrep`. Intervals 30s–6h; tuned to avoid 429s — do not shorten without checking.

## API (all under `/api`)
`GET /stream` (SSE), `/health`, `/bootstrap`, `/live-fast`, `/ioc-lookup`, `/spot-weather`, `/vn-stock-chart`, `/country/:code`, `/ai-sitrep`; `POST /ai-sitrep/refresh`, `/ai-ask`, `/policy-summarize`, `/refresh/:collectorName`. AI and refresh endpoints are rate-limited. Guards on `/api/*`: Host allowlist (anti DNS-rebinding), Origin/`Sec-Fetch-Site` check on writes (anti CSRF), CORS whitelist (localhost + `ALLOWED_ORIGINS`). Client IP = socket address; `X-Forwarded-For` only trusted with `TRUST_PROXY=1`. SSE capped at 200 clients and slow readers are dropped (`MAX_SSE_CLIENTS`, `SSE_MAX_QUEUED_FRAMES` in `server/app.ts`); long-lived in-process Maps use `setBounded` (`server/lib/bounded-map.ts`). Bodies capped at 16 KB; one shared 20s cooldown for all AI-sitrep triggers. `/policy-summarize` takes only `id` and reads title/relations from the server snapshot.

## Right panel tabs
`intel` (Live Intel + NOAA SWPC Space Weather + 6-model VN Ensemble), `techCyber` (AI/Cyber + Microsoft Tech & Learn Hub + EPSS % + Ransomware.live), `news` (Unified Firehose + Multi-Source Velocity), `policy` (Vietnam Policy/Legal Graph + TimLuat), `markets` (5-zone Markets + VN Stock Quant/Screener/Valuation + VN Retail Fuel + Macro Health + Investment Compass), `hpt` (HPT Corporate Radar; alerts via Telegram run headless from `.env`, no UI config).

## Env (`.env`, optional — app runs without any)
`AISSTREAM_API_KEY`, `GROQ_API_KEY`, `GEMINI_API_KEY`, `FRED_API_KEY`, `NASA_FIRMS_API_KEY`, `RESTCOUNTRIES_API_KEY`, `TELEGRAM_BOT_TOKEN`, `TELEGRAM_CHAT_ID`, `SERPER_API_KEY`, `APIFY_API_TOKEN`, `SEARXNG_BASE_URL`, `HPT_TELEGRAM_CHANNELS`, `GOOGLE_CSE_API_KEY`, `GOOGLE_CSE_CX`, `META_PAGE_ID`, `META_PAGE_ACCESS_TOKEN`, `PORT`, `HOST`, `ALLOWED_ORIGINS` (also extends allowed Host names), `TRUST_PROXY`. Never commit `.env`.

## Commands
`npm run dev` · `npm test` · `npm run typecheck` · `npm run build` · `npm start`. Verify with typecheck + tests + build before claiming done.

## Known Debt & Maintenance Notes
- Macro engines (`shared/macro/{us,vietnam,compass}.ts`): missing series/indicators are omitted from metrics and scores, never replaced by invented defaults; unknown pillar data uses neutral prior `NEUTRAL_SCORE = 52`. All policy targets and scoring centers live in `shared/macro/calibration.ts` (calibrated Dec 2026: `VN_CPI_TARGET_PCT = 4.5`, one centre per variable shared by score, z-score, compass and benchmark: USD/VND `26,150` (warn above `26,350`), overnight interbank `5.2%` (warn at `6.5%`), GDP score centre `6.0%`, VN ERP `1.8%`) — revisit `calibration.ts` periodically as SBV/Fed regimes evolve.
- Client tests include React interaction tests in jsdom; continue checking real-browser rendering, keyboard/screen-reader navigation, and contrast when changing UI components. Measure server+shared coverage with `npx vitest run --coverage --coverage.include='server/**/*.ts' --coverage.include='shared/**/*.ts'`.
- Several unofficial upstream sources (Yahoo v8 UA, Reddit, public Telegram, NCHMF, domestic fuel tables) can change markup or rate-limit; collector health is exposed at `/api/health` and shown in `TopCommandBar` while 2-tier `.cache/*.json` preserves last known good data with explicit `retained` flags.

## Reference Library (consult, do not re-fetch)
- `docs/reference/koala73-source-refs/` — koala73 modules (military classifier, EONET/GDACS, chokepoints, finance geo, etc.).
- `docs/reference/worldmonitor-apis/` — 551 upstream APIs, 247 endpoints, `openapi.json`, `feeds.ts`.
- `docs/superpowers/specs/2026-11-22-custom-worldmonitor-design.md` — original Phase 1 spec (historical).
- `docs/superpowers/plans/2026-11-22-worldmonitor-phase1.md` — Phase 1 plan (done).
- `HANDOFF_CONTEXT.md`, `docs/chat-history/` — history of the initial session only.
