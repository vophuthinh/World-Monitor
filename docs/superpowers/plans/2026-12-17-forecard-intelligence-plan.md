# Forecard Intelligence System Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Transform `Trạm tin`'s 23 collectors and ~300 news/OSINT/cyber/policy/corporate feeds from ephemeral reading lists into a self-verifying, cross-domain **Forecard (`Forecast + Scorecard`)** intelligence system across all 6 workstation tabs.

**Architecture:** Option B (`Hybrid Deterministic Quant + Zero-Extra-Call Piggybacked LLM Tagging`). All forecasting formulas, Welford rolling Z-scores, multi-sensor bridge nowcasts, Brier/MAE verification ledgers, and cross-domain causal attributions run in deterministic pure TypeScript (`shared/` + `server/lib/`), operating 100% keylessly while optionally piggybacking onto the existing 15-minute 40-headline `openai/gpt-oss-20b` batch filter in `server/lib/news-relevance.ts` for semantic sentiment & domain tags with zero extra API calls.

**Tech Stack:** TypeScript monorepo, Hono (`server/`), React 19 + Tailwind v4 (`client/`), atomic `.cache/*.json` persistence, Vitest (`jsdom` + node).

**Spec:** `docs/superpowers/specs/2026-12-17-forecard-intelligence-design.md`

## Global Constraints

- **DO NOT touch `server/lib/telegram-alerter.ts`**: User explicitly ruled out Telegram alert modifications (`"đừng làm cái telegram"`). Keep `telegram-alerter.ts` 100% unchanged.
- **Preserve unstaged working-tree edits**: Never run `git checkout --` or `git reset` on user-modified working-tree files (`RightIntelPanel.tsx`, `MacroHealthSection.tsx`, `TechCyberTab.tsx`, `polymarket-news.ts`, `news-stream.ts`, `hpt/sources.ts`, `natural-events.ts`, `catalysts-and-chokepoints.ts`, etc.). Always read and build incrementally on top of current file contents.
- **Keyless-first & zero invented defaults**: Every Forecard must function with zero API keys (`npm run dev`), omit missing series cleanly rather than inventing numbers, and surface holdout `MAE` / `Brier Score` / `[Min..Max]` model spread honestly.
- **Memory & disk discipline**: Persist ledgers atomically (`writeFileSync` tmp + `renameSync`) in `.cache/`, bounded to `<= 90` days and `< 3 MB` total so Docker's `768 MB` Node heap limit is respected.
- **Guardrails**: All outbound HTTP calls (if any) must use `server/lib/http.ts`; UI icons use `@phosphor-icons/react` (no raw OS emojis in UI badges where vector icons belong) and semantic accessible buttons/ARIA labels.

## Review Focus

1. Backward-compatible `.cache/news-verdicts-v2.json` parsing when upgrading `news-verdicts.ts` from 3-tuple `[key, keep, at]` to extended metadata `[key, keep, at, sentiment?, tag?]` so existing cached verdicts never crash or trigger re-judging storms.
2. Zero division / `NaN` protection in Welford Z-score (`std === 0` or `< 4` historical buckets -> `zScore: 0`), `velocityPerHour` (`dtMs < 15 * 60_000` clamped to `0.25h` floor so instantaneous 2-feed matches don't explode to `Infinity` outlets/hour), and Brier/MAE verification when `evaluationCount === 0`.
3. `VietnamForecastSection` Bridge Ensemble never fabricating GDP/CPI forecasts when both World Bank GEM and WiChart/NSO are stale/missing, while properly bridging a 1-period World Bank GEM lag when fresh NSO/WiChart data exists.
4. `ForecastVerificationLedger` capturing Polymarket/Kalshi/Manifold probabilities *before* resolution and resolving them cleanly when a market closes/settles without memory leaks.
5. `server/lib/telegram-alerter.ts` remaining 100% untouched (`git diff` empty).

---

### Task 1: Server-Side 120+ VN Ticker/Sector Tagger, Bilingual Sentiment Lexicon, Piggybacked LLM Multi-Tagging & Story Lifecycle Velocity

**Files:**
- Modify: `shared/types.ts`
- Modify: `shared/vn-ticker-tags.ts`
- Modify: `server/lib/news-verdicts.ts`
- Modify: `server/lib/news-relevance.ts`
- Modify: `server/collectors/news/dedup.ts`
- Modify: `server/collectors/polymarket-news.ts`
- Modify: `server/realtime/news-stream.ts`
- Test: `tests/forecard-task1-signals.test.ts`

- [ ] **Step 1:** Write failing TDD tests in `tests/forecard-task1-signals.test.ts` covering: 120+ ticker & 11-sector extraction (incl. `HPT`, banks, ports, power, securities, industrial parks), deterministic bilingual VI/EN sentiment (`-1..+1`, handling Vietnamese negation `"không tăng"`, `"giảm lãi suất"` vs `"lợi nhuận giảm"`) & macro impact tags, backward-compatible `news-verdicts.ts` 3-tuple/5-tuple load & piggybacked `judgeTitles` parsing (`"1|+|trade_tariff, 3|--|cyber_breach"` + legacy `"1, 3"`), and `dedup.ts` `firstSeenAt`, clamped `velocityPerHour`, and `StoryLifecyclePhase` (`emerging`, `accelerating`, `peaking`, `resurgent`, `steady`).
- [ ] **Step 2:** Run `npx vitest run tests/forecard-task1-signals.test.ts` -> confirm FAIL.
- [ ] **Step 3:** Implement expanded `shared/vn-ticker-tags.ts`, `news-verdicts.ts`, `news-relevance.ts`, and `dedup.ts` enrichment wired into `polymarket-news.ts` and `news-stream.ts`.
- [ ] **Step 4:** Run `npm run typecheck && npx vitest run` -> confirm 100% PASS.
- [ ] **Step 5:** Commit Task 1 atomically.

---

### Task 2: Longitudinal `SignalHistoryLedger` (90-Day Time-Series & Delta Engine) & Self-Verifying `ForecastVerificationLedger` (MAE & Brier Score)

**Files:**
- Create: `server/lib/signal-ledger.ts`
- Create: `server/lib/forecast-ledger.ts`
- Modify: `shared/types.ts`
- Modify: `server/index.ts`
- Modify: `server/app.ts`
- Modify: `client/src/hooks/useMonitorData.ts`
- Test: `tests/forecard-task2-ledgers.test.ts`

- [ ] **Step 1:** Write failing TDD tests in `tests/forecard-task2-ledgers.test.ts` covering: atomic `.cache/signal-ledger.json` persistence, hourly-to-daily compaction (7d hourly + 83d daily cap), Welford/rolling 14d Z-score (`std=0` safe), Polymarket/Kalshi `probDelta6h`/`probDelta24h` tracking, `computeWorkstationDelta` summary, and `ForecastVerificationLedger` (`.cache/forecast-ledger.json`) continuous `MAE` vs `naiveBaselineMae` + probabilistic `Brier Score` grading when horizon expires.
- [ ] **Step 2:** Run `npx vitest run tests/forecard-task2-ledgers.test.ts` -> confirm FAIL.
- [ ] **Step 3:** Implement `SignalHistoryLedger` and `ForecastVerificationLedger`, wire collector updates in `server/index.ts`, expose `signalIntel` & `forecastVerification` on `/api/bootstrap` and `/api/live-fast` in `server/app.ts`, and expose in `useMonitorData.ts`.
- [ ] **Step 4:** Run `npm run typecheck && npx vitest run` -> confirm 100% PASS.
- [ ] **Step 5:** Commit Task 2 atomically.

---

### Task 3: Markets Forecard #1A — Multi-Sensor Vietnam Macro Bridge Ensemble Nowcast (GDP, CPI & Maritime Exports)

**Files:**
- Create: `shared/macro/vietnam-bridge-nowcast.ts`
- Modify: `shared/types.ts`
- Modify: `server/collectors/vietnam-forecast.ts`
- Modify: `server/app.ts`
- Modify: `client/src/components/right-panel/markets/VietnamForecastSection.tsx`
- Modify: `client/src/components/right-panel/MarketsMacroTab.tsx`
- Test: `tests/forecard-task3-vn-bridge-nowcast.test.tsx`

- [ ] **Step 1:** Write failing TDD tests in `tests/forecard-task3-vn-bridge-nowcast.test.tsx` covering: bridging 1-period World Bank GEM lag with fresh WiChart/NSO CPI/GDP, 3-model ensemble (`persistence`, `physical_news_bridge` using Petrolimex fuel + USD/VND + PortWatch 10-port trade delta + WiChart PMI/IIP/FDI + EVN reservoir useful storage + news supply-shock score, `financial_expectations`), `[min..max]` spread, probability of CPI exceeding `4.5%` statutory target, driver attribution list with grounded news links, holdout MAE gate, and `VietnamForecastSection` UI rendering in both `overview` (compact summary) and `macro_risk` (full Forecard).
- [ ] **Step 2:** Run `npx vitest run tests/forecard-task3-vn-bridge-nowcast.test.tsx` -> confirm FAIL.
- [ ] **Step 3:** Implement `vietnam-bridge-nowcast.ts`, wire live `SnapshotStore` inputs into `/api/vietnam-forecast` (`server/app.ts`) + `ForecastVerificationLedger`, and upgrade `VietnamForecastSection.tsx` & `MarketsMacroTab.tsx`.
- [ ] **Step 4:** Run `npm run typecheck && npx vitest run` -> confirm 100% PASS.
- [ ] **Step 5:** Commit Task 3 atomically.

---

### Task 4: Markets Forecard #1B — 5-Session News × Microstructure × VN30F1M Alpha Forecard, Chart News/Filing Pins & Catalyst T+2.5 Backtest

**Files:**
- Create: `shared/vn-news-alpha-forecard.ts`
- Create: `client/src/components/right-panel/markets/VnNewsAlphaForecardSection.tsx`
- Modify: `shared/vn-stock-quant.ts`
- Modify: `client/src/components/right-panel/markets/InteractiveChartSection.tsx`
- Modify: `client/src/components/right-panel/MarketsMacroTab.tsx`
- Modify: `client/src/components/RightIntelPanel.tsx`
- Test: `tests/forecard-task4-news-alpha-chart.test.tsx`

- [ ] **Step 1:** Write failing TDD tests in `tests/forecard-task4-news-alpha-chart.test.tsx` covering: 4-regime sector & stock divergence classification (`confirmed_catalyst`, `contrarian_absorption`, `news_exhaustion`, `stealth_squeeze`) joining news Z-score/sentiment + `activeBuyPct`/`foreignNetBillionVnd` + `VN30F1M` basis/foreign net, matching news & HPT filing pins onto `InteractiveChartSection` candlestick dates, `'volume_catalyst_surge'` T+2.5 backtest preset in `vn-stock-quant.ts`, and `VnNewsAlphaForecardSection` UI interaction.
- [ ] **Step 2:** Run `npx vitest run tests/forecard-task4-news-alpha-chart.test.tsx` -> confirm FAIL.
- [ ] **Step 3:** Implement `vn-news-alpha-forecard.ts`, `VnNewsAlphaForecardSection.tsx`, candlestick news/filing event markers in `InteractiveChartSection.tsx`, and the 4th T+2.5 catalyst preset in `vn-stock-quant.ts`.
- [ ] **Step 4:** Run `npm run typecheck && npx vitest run` -> confirm 100% PASS.
- [ ] **Step 5:** Commit Task 4 atomically.

---

### Task 5: `Live Intel` Forecard #2 (`Delta Briefing` + `72h Corridor/Hazard Escalation Forecard`) & `Công nghệ & Cyber` Forecard #3 (`7-Day VN Cyber Exploit Forecard` + `Cross-Venue AI Forecast Consensus`)

**Files:**
- Create: `shared/intel-forecard.ts`
- Create: `shared/cyber-ai-forecard.ts`
- Create: `client/src/components/right-panel/DeltaBriefingSection.tsx`
- Create: `client/src/components/right-panel/CorridorEscalationForecardSection.tsx`
- Create: `client/src/components/right-panel/CyberExploitForecardSection.tsx`
- Modify: `server/collectors/tech-cyber-intel.ts`
- Modify: `client/src/components/right-panel/LiveIntelTab.tsx`
- Modify: `client/src/components/right-panel/TechCyberTab.tsx`
- Modify: `client/src/components/right-panel/AiForecastsSection.tsx`
- Test: `tests/forecard-task5-intel-cyber.test.tsx`

- [ ] **Step 1:** Write failing TDD tests in `tests/forecard-task5-intel-cyber.test.tsx` covering: `DeltaBriefing` checkpoint diffing (`localStorage` + `signalIntel` 24h deltas), 72h corridor disruption probability (`0..100%`) + second-order Vietnam impact chains, `TechCyberItem.inCisaKev` enrichment + 7-day VN enterprise CVE imminence ranking & 4-sector VN cyber weather, and cross-venue AI forecast question clustering (`Polymarket` vs `Kalshi` vs `Manifold` vs `Metaculus` consensus & spread `Δ%` + OpenRouter median $/1M token summary).
- [ ] **Step 2:** Run `npx vitest run tests/forecard-task5-intel-cyber.test.tsx` -> confirm FAIL.
- [ ] **Step 3:** Implement `intel-forecard.ts`, `cyber-ai-forecard.ts`, `inCisaKev` tagging on `TechCyberItem`, `DeltaBriefingSection.tsx`, `CorridorEscalationForecardSection.tsx`, `CyberExploitForecardSection.tsx`, and cross-venue consensus in `AiForecastsSection.tsx`.
- [ ] **Step 4:** Run `npm run typecheck && npx vitest run` -> confirm 100% PASS.
- [ ] **Step 5:** Commit Task 5 atomically.

---

### Task 6: `Chính sách` Forecard #4 (`30–90 Day Regulatory Impact & Pipeline Forecard`) & `HPT` Forecard #5 (`HPT Demand/Tender Catalyst, Sentiment-Liquidity & Brand Threat Forecard`)

**Files:**
- Create: `shared/policy-forecard.ts`
- Create: `shared/hpt-forecard.ts`
- Create: `client/src/components/right-panel/PolicyImpactForecardSection.tsx`
- Create: `client/src/components/right-panel/HptExecutiveForecardSection.tsx`
- Modify: `server/collectors/hpt/ai.ts`
- Modify: `server/collectors/hpt-company-intel.ts`
- Modify: `client/src/components/right-panel/PolicyLegalTab.tsx`
- Modify: `client/src/components/right-panel/HptCorporateTab.tsx`
- Modify: `client/src/components/RightIntelPanel.tsx`
- Test: `tests/forecard-task6-policy-hpt.test.tsx`

- [ ] **Step 1:** Write failing TDD tests in `tests/forecard-task6-policy-hpt.test.tsx` covering: 30–90 day regulatory pressure scoring by sector (hub centrality + active `du_thao` deadlines + upcoming `effectiveDate`s + NQ 57/59/66/68 -> affected VN stock tickers), HPT 3-pillar business demand catalyst score (`HSOC Cyber`, `Microsoft/Cloud`, `System Integration/Gov-Banking Tenders` joining `policy-legal` + `tech-cyber` + `WB/baodauthau`), HPT `mergeDuplicateHptItems` preserving `sentiment` + `aiVerified` & disk cache `.cache/hpt-ai-sentiment.json`, and active DNS phishing risk level.
- [ ] **Step 2:** Run `npx vitest run tests/forecard-task6-policy-hpt.test.tsx` -> confirm FAIL.
- [ ] **Step 3:** Implement `policy-forecard.ts`, `hpt-forecard.ts`, HPT AI sentiment persistence fix, `PolicyImpactForecardSection.tsx`, and `HptExecutiveForecardSection.tsx` (without touching `telegram-alerter.ts`!).
- [ ] **Step 4:** Run `npm run typecheck && npx vitest run` -> confirm 100% PASS.
- [ ] **Step 5:** Commit Task 6 atomically.

---

### Task 7: `Tin nóng` Narrative Lifecycle UI, `AI Sitrep v3` Causal & 24h–7d Forecast Synthesis, Documentation & Final Verification

**Files:**
- Modify: `client/src/components/right-panel/NewsFirehoseTab.tsx`
- Modify: `server/lib/groq-intel.ts`
- Modify: `client/src/components/right-panel/AiSitrepCopilotSection.tsx`
- Modify: `README.md`
- Modify: `AGENTS.md`
- Test: `tests/forecard-task7-lifecycle-sitrep.test.tsx`

- [ ] **Step 1:** Write failing TDD tests in `tests/forecard-task7-lifecycle-sitrep.test.tsx` covering: `NewsFirehoseTab` narrative lifecycle badges (`Mới nổ`, `Đang lan`, `Đạt đỉnh`, `Tái bùng phát`), lifecycle filter pills & sentiment tags; `buildMonitorLiveContext` including all 23 collectors (`imf-portwatch`, EVN reservoirs/METARs, WPAC typhoons/WHO DON, `world-attention`, `ai-forecasts`, `ai-bubble`) + Forecard/Ledger 24h deltas; `generateAiSitrep` preserving genuine LLM causal/forecast bullets instead of overwriting 3 bullets with static quote lists while upgrading keyless deterministic fallback with Forecard insights; and verifying `telegram-alerter.ts` is untouched.
- [ ] **Step 2:** Run `npx vitest run tests/forecard-task7-lifecycle-sitrep.test.tsx` -> confirm FAIL.
- [ ] **Step 3:** Implement `NewsFirehoseTab.tsx` lifecycle UX, `groq-intel.ts` `AI Sitrep v3`, `AiSitrepCopilotSection.tsx`, and update `README.md` & `AGENTS.md`.
- [ ] **Step 4:** Run `npm run typecheck && npx vitest run && npm run build` -> confirm 100% PASS & `git diff main..HEAD -- server/lib/telegram-alerter.ts` is empty.
- [ ] **Step 5:** Commit Task 7 atomically.
