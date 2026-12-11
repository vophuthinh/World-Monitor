# Hot Topics Pulse v2 (Hybrid Entity, C-Value & Story-Cluster Velocity) Implementation Plan

**Goal:** Replace the noisy n-gram word cloud in `shared/keyword-cloud.ts` and `KeywordCloudSection.tsx` with a zero-cost, pure-TypeScript bilingual Entity + C-Value + Story-Cluster Velocity engine, and wire 3-tab click navigation (`news`, `tech`, `policy`).

**Spec / Research:** `docs/superpowers/specs/2026-12-09-hot-topics-cloud-research.md`

## Tasks

- [ ] **Task 1: `shared/keyword-cloud.ts` v2 (Dual-title entity extraction, Vietnamese phonotactic unigram guard, C-Value set-union subsumption, per-domain baseline, velocity surge, story context facet, and 3-tab `resolveCloudWords`)**
  - Files: `shared/keyword-cloud.ts`, `tests/keyword-cloud.test.ts`
  - Verify RED -> GREEN with `npx vitest run tests/keyword-cloud.test.ts` and verify against real `.cache/{rss-news,tech-cyber,policy-legal,google-trends}.json`.
- [ ] **Task 2: `KeywordCloudSection.tsx` UI upgrade & `PolicyLegalTab` cross-tab jump wiring**
  - Files: `client/src/components/right-panel/KeywordCloudSection.tsx`, `client/src/components/right-panel/PolicyLegalTab.tsx`, `client/src/components/right-panel/LiveIntelTab.tsx`, `client/src/components/RightIntelPanel.tsx`, `tests/keyword-cloud-ui.test.tsx`
  - Verify RED -> GREEN with `npx vitest run tests/keyword-cloud-ui.test.tsx`, then full `npm test`, `npm run typecheck`, `npm run build`, and independent Senior Code Reviewer pass.
