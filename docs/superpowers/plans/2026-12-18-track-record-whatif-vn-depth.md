# Forecast Track-Record UI, What-If Stress Simulator & Vietnam Institutional Depth Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Deliver five transparent decision-support and Vietnam-specific institutional analysis capabilities on `Trạm tin`: (1) Forecast Track-Record & Calibration UI over `forecast-ledger.ts` and `outcome-resolver.ts`, (2) client-side `< 2ms` `What-If` Macro & Corridor Stress-Test Simulator, (3) HNX Vietnam Government Bond Yield Curve (`1Y–20Y`) & SBV Daily Central Rate `±5%` Band Utilization, (4) VN Corporate Actions (`GDKHQ`), Insider Deals & 4–8 Period Revenue/NPAT Growth for 169 tickers + `HPT`, and (5) 1-click Legal Amendment Comparison & Compliance Checklist Assistant on `PolicyLegalTab`.

**Architecture:** Keyless-first TypeScript modules across `shared/`, `server/`, and `client/src/`. Outbound calls go exclusively through `server/lib/http.ts` with 2-tier retention and zero invented defaults. Pre-existing unstaged user edits in `MacroHealthSection.tsx`, `natural-events.ts`, and `catalysts-and-chokepoints.ts` are preserved untouched; `server/lib/telegram-alerter.ts` is strictly excluded.

**Tech Stack:** TypeScript, Hono, React 19, Tailwind CSS v4, `@phosphor-icons/react`, Vitest + Testing Library (`jsdom`).

---

### Task 1: Forecast Track-Record & Reliability UI (`forecast-ledger.ts` -> `ForecastTrackRecordSection.tsx`)

**Files:**
- Modify: `shared/types.ts`
- Modify: `server/lib/forecast-ledger.ts`
- Create: `client/src/components/right-panel/ForecastTrackRecordSection.tsx`
- Modify: `client/src/components/right-panel/LiveIntelTab.tsx`
- Modify: `client/src/components/right-panel/MarketsMacroTab.tsx`
- Test: `tests/track-record-and-whatif.test.tsx`

- [ ] Extend `ForecastVerificationSummary` with `calibrationBins` (5 probability buckets `0–20%..80–100%`), `recentEvaluated` (up to 30 latest settled rows), and `upcomingPending` (up to 20 soonest pending rows).
- [ ] Populate `calibrationBins`, `recentEvaluated`, and `upcomingPending` in `ForecastVerificationLedger.getSummary()`.
- [ ] Build `ForecastTrackRecordSection.tsx` with accessible SVG Reliability Curve, Domain MAE/Brier vs Naive Baseline Leaderboard, and Resolved/Pending Audit Table with domain filter pills.
- [ ] Mount in `LiveIntelTab.tsx` and `MarketsMacroTab.tsx` (`macro_risk` + `overview` folded drawer).

### Task 2: Interactive `What-If` Macro & Corridor Stress-Test Simulator

**Files:**
- Create: `shared/what-if-simulator.ts`
- Create: `client/src/components/right-panel/markets/WhatIfStressSimulatorSection.tsx`
- Modify: `client/src/components/right-panel/MarketsMacroTab.tsx`
- Test: `tests/track-record-and-whatif.test.tsx`

- [ ] Build pure `< 2ms` `runWhatIfMacroStressSimulation` in `shared/what-if-simulator.ts` accepting Brent USD/bbl, corridor disruption (`hormuz` / `east_sea` / `red_sea` / `malacca` `0..80%`), `USD/VND` `%` shock, rate shock (`bps`), and Northern EVN hydropower drought toggle, plus 6 presets.
- [ ] Compute baseline vs stressed deltas for domestic `RON95` retail fuel (`đ/lít`), next-month Vietnam `CPI YoY %` & `P(CPI > 4.5%)`, `GDP Quý YoY %` & PortWatch export momentum, SBV `+5%` FX ceiling utilization, `InvestmentCompass` score/stance, and clickable Beneficiary vs Vulnerable VN tickers.
- [ ] Build `WhatIfStressSimulatorSection.tsx` and mount in `MarketsMacroTab.tsx` (`macro_risk` + `overview` folded drawer).

### Task 3 (Pillar 4.2): Vietnam G-Bond Yield Curve (`2Y / 5Y / 10Y / 15Y`) & SBV Central Rate `±5%` Band Utilization

**Files:**
- Modify: `shared/types.ts`
- Create: `server/collectors/markets/vn-bond-fx-band.ts`
- Modify: `server/collectors/markets-crypto.ts`
- Modify: `server/app.ts`
- Modify: `client/src/hooks/useMonitorData.ts`
- Modify: `shared/macro/vietnam.ts`
- Create: `client/src/components/right-panel/markets/VnYieldCurveAndSbvBandSection.tsx`
- Modify: `client/src/components/right-panel/MarketsMacroTab.tsx`
- Test: `tests/vn-bond-curve-and-sbv-band.test.tsx`

- [ ] Implement `fetchVietnamYieldCurve` (official HNX `/ModuleReportBonds/Bond_YieldCurve/SearchAndNextPageYieldCurveData` `1Y–20Y` Par/Spot yields, `10Y-2Y` slope, `VN10Y - US10Y` spread) and `fetchVietnamSbvFxBand` (dated NHNN central rate `Tỷ giá trung tâm`, statutory `±5%` ceiling/floor, exact distance to ceiling in VND & `%`, and upper-band utilization `%` with `>= 85%` intervention-zone alert).
- [ ] Wire into `MarketSnapshot`, `LiveFastResponse`, `useMonitorData.ts`, and `buildVietnamMacroHealth` (`shared/macro/vietnam.ts`).
- [ ] Build `VnYieldCurveAndSbvBandSection.tsx` and mount in `MarketsMacroTab.tsx` (`gold_fx`, `macro_risk`, and `overview` folded drawer).

### Task 4 (Pillar 4.1): VN Corporate Actions (`GDKHQ`), Insider Deals & 4–8Q Quarterly Revenue/NPAT Growth (`169 tickers & HPT`)

**Files:**
- Modify: `shared/types.ts`
- Create: `server/collectors/markets/vn-corporate-intel.ts`
- Modify: `server/collectors/markets-crypto.ts`
- Modify: `server/app.ts`
- Modify: `client/src/hooks/useMonitorData.ts`
- Create: `client/src/components/right-panel/markets/VnCorporateCalendarSection.tsx`
- Create: `client/src/components/right-panel/markets/VnSymbolEarningsAndEventsPanel.tsx`
- Modify: `client/src/components/right-panel/markets/InteractiveChartSection.tsx`
- Modify: `client/src/components/right-panel/MarketsMacroTab.tsx`
- Modify: `client/src/components/right-panel/HptCorporateTab.tsx`
- Test: `tests/vn-corporate-actions-earnings.test.tsx`

- [ ] Implement market-wide `fetchVnMarketCorporateCalendar` (VNDirect `/v4/events` dividends/AGM + `/v4/news` `investor_trans_register,investor_trans_result` filtered to the 169 tracked tickers + `HPT`, cached 15m) and per-symbol `fetchVnSymbolCorporateIntel` (cached 30m, exposed on rate-limited `GET /api/vn-stock-intel?symbol=SYM`, computing 4–8 quarters of Revenue & NPAT + YoY `%`, with UPCoM annual/AGM-plan fallback for `HPT`).
- [ ] Build `VnCorporateCalendarSection.tsx` for `MarketsMacroTab` (`vn_stocks` + `overview`) and `VnSymbolEarningsAndEventsPanel.tsx` for `InteractiveChartSection.tsx` and `HptCorporateTab.tsx`.

### Task 5 (Pillar 4.3): Legal Amendment Comparison & Compliance Checklist Assistant (`PolicyLegalTab`)

**Files:**
- Modify: `shared/types.ts`
- Create: `server/collectors/legal/clause-impact.ts`
- Modify: `server/app.ts`
- Modify: `client/src/components/right-panel/PolicyLegalTab.tsx`
- Test: `tests/legal-clause-impact.test.tsx`

- [ ] Implement `analyzePolicyClauseImpact` (`server/collectors/legal/clause-impact.ts`) and rate-limited `POST /api/policy-clause-impact` (`{ id }` lookup from server `PolicyLegalSnapshot`, parent relation resolution, Groq/Gemini JSON generation + instant deterministic clause/sector/countdown checklist fallback when keyless).
- [ ] Add `"Đối chiếu sửa đổi & Checklist tuân thủ"` button and interactive 3-section drawer (Core Clause Changes, Affected Businesses & Clickable VN Tickers, Checkable Pre-Effective Compliance Milestones) to `PolicyLegalTab.tsx`.
