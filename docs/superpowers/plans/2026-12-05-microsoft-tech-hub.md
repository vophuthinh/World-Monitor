# Microsoft Tech & Learn Hub Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Add a dedicated `🪟 Microsoft` category with 3 topic branches (`Công nghệ mới`, `Use Case & Kiến trúc`, `Microsoft Learn`) and an `Azure` cloud status pill inside `TechCyberTab` without adding stock tickers or a separate background collector.

**Architecture:** Extend `TechSubCategory` with `'microsoft'` and tag Microsoft feeds with `msTopic` (`'product_news' | 'use_cases' | 'ms_learn'`) inside the existing `tech-cyber` collector. Teach `parseTechFeedXml` to filter root hub URLs and sort `learn.microsoft.com/api/search/rss` items newest-first, parse `azure.status.microsoft` RSS into `TechInfraStatus`, and render a compact `MicrosoftTechPanel` sub-header when `🪟 Microsoft` is selected in `TechCyberTab`.

**Tech Stack:** TypeScript, Hono, `fast-xml-parser`, React 19, Tailwind CSS v4, Vitest + Testing Library.

**Spec:** `docs/superpowers/specs/2026-12-05-microsoft-tech-hub-design.md`

## Global Constraints

- 100% keyless upstream endpoints (`HTTP 200` verified); do not shorten `tech-cyber` scheduler intervals.
- Exclude `MSFT` stock quotes and do not register a 23rd collector in `server/index.ts`.
- Keep `truncateLargeRssOrAtomXml` protection for multi-megabyte RSS feeds (`M365 Roadmap` ~3 MB), while reading enough entries on `learn.microsoft.com/api/search/rss` to sort by `pubDate` after dropping static root hub URLs (`<= 3` path segments).
- Raise `mergeBalancedTechItems` total item cap from `260` to `330` so adding Microsoft feeds does not crowd out existing AI/Cyber/VN feeds.

## Review Focus

1. **Groq `judgeTitles('tech')` rejecting non-AI/non-chip Microsoft articles:** `server/lib/news-relevance.ts` restricts `'tech'` verdicts to AI, cyber, and semiconductors, which would drop Azure networking architectures, VS Code, M365, and enterprise case studies when `GROQ_API_KEY` is set. `isTechArticle` / `needsJudging` must treat `subCategory === 'microsoft'` as on-topic by construction while still applying `AD_TITLE_RE` to block webinar/Magic Quadrant promos.
2. **`learn.microsoft.com/api/search/rss` returning static product root hubs first:** Relevance-sorted RSS puts `/en-us/dotnet/` or `/en-us/power-platform/` ahead of `What's new in Copilot Studio`. `parseTechFeedXml` must drop `learn.microsoft.com` URLs with `<= 3` path segments (e.g. `/en-us/dotnet/`, `/en-us/azure/foundry/`), sort remaining entries by `publishedAt` descending, and then take `maxItems`.
3. **Multi-megabyte `M365 Roadmap` XML (~3 MB):** Must pass through `truncateLargeRssOrAtomXml(xml, limit + 4)` so `XMLParser` never parses 2,400+ items on every refresh.
4. **Azure Status RSS (`azure.status.microsoft`) empty vs active incident:** An empty `<channel>` (`0` `<item>` tags) means `operational`; one or more `<item>` entries indicate an active `degraded`/`outage` incident and should surface the latest incident title in `description`.
5. **Switching away from `🪟 Microsoft` with a sub-topic filter active:** Selecting `🤖 AI & ML` or `Tất cả` after choosing `📘 MS Learn` must not leave `filteredTech` empty due to a stale `msTopic` filter.

---

### Task 1: Shared Types, Microsoft Feed Catalog, MS Learn Parser & Azure Status

**Files:**
- Modify: `shared/types.ts:1027-1052`
- Modify: `server/collectors/tech/feeds.ts:1-171`
- Modify: `server/collectors/tech/normalizers.ts:61-90`
- Modify: `server/collectors/tech-cyber-intel.ts:29-69,122-176,239-288,340-425,545-555`
- Test: `tests/tech-cyber.test.ts`

**Interfaces:**
- Produces in `shared/types.ts`:
  - `export type TechSubCategory = 'ai' | 'github_release' | 'cyber' | 'tech_infra' | 'microsoft' | 'vn_tech';`
  - `export type MicrosoftTechTopic = 'product_news' | 'use_cases' | 'ms_learn';`
  - `TechCyberItem.msTopic?: MicrosoftTechTopic;`
- Produces in `server/collectors/tech/feeds.ts`:
  - `TechFeedDefinition.msTopic?: MicrosoftTechTopic;`
  - `export const AZURE_STATUS_RSS_URL = 'https://azure.status.microsoft/en-us/status/feed/';`
  - `export const AZURE_STATUS_PAGE_URL = 'https://azure.status.microsoft/en-us/status';`
- Produces in `server/collectors/tech/normalizers.ts` (re-exported from `server/collectors/tech-cyber-intel.ts`):
  - `export function normalizeAzureStatusRss(xml: string, pageUrl?: string): TechInfraStatus`

- [ ] **Step 1: Write the failing tests in `tests/tech-cyber.test.ts`**

Add tests at the bottom of the `describe(...)` block in `tests/tech-cyber.test.ts`:

```ts
  it('registers Microsoft feeds across all 3 topics (product_news, use_cases, ms_learn) with unique URLs', () => {
    const msFeeds = TECH_CYBER_FEEDS.filter((f) => f.subCategory === 'microsoft');
    expect(msFeeds.length).toBeGreaterThanOrEqual(15);

    const topics = new Set(msFeeds.map((f) => f.msTopic));
    expect(topics).toEqual(new Set(['product_news', 'use_cases', 'ms_learn']));

    const msNames = msFeeds.map((f) => f.name).join(' | ');
    expect(msNames).toContain('Azure Updates');
    expect(msNames).toContain('Microsoft Foundry');
    expect(msNames).toContain('Customer Stories');
    expect(msNames).toContain('Azure Architecture Center');
    expect(msNames).toContain('MS Learn');
  });

  it('filters static root hubs from learn.microsoft.com/api/search/rss and sorts newest articles first', () => {
    const learnFeed = TECH_CYBER_FEEDS.find(
      (f) => f.subCategory === 'microsoft' && f.url.includes('learn.microsoft.com/api/search/rss'),
    );
    expect(learnFeed).toBeDefined();

    const xml = `<?xml version="1.0" encoding="utf-8"?><rss version="2.0"><channel>
      <item>
        <title>.NET documentation - .NET</title>
        <link>https://learn.microsoft.com/en-us/dotnet/</link>
        <pubDate>Fri, 09 Oct 2026 12:14:00 GMT</pubDate>
      </item>
      <item>
        <title>Microsoft Foundry documentation</title>
        <link>https://learn.microsoft.com/en-us/azure/foundry/</link>
        <pubDate>Tue, 17 Nov 2026 19:54:00 GMT</pubDate>
      </item>
      <item>
        <title>Build a multi-agent workflow in Azure Architecture Center - Microsoft Learn</title>
        <link>https://learn.microsoft.com/en-us/azure/architecture/ai-ml/idea/multi-agent-workflow</link>
        <pubDate>Tue, 01 Dec 2026 08:00:00 GMT</pubDate>
      </item>
      <item>
        <title>What's new in Copilot Studio - Microsoft Copilot Studio</title>
        <link>https://learn.microsoft.com/en-us/microsoft-copilot-studio/whats-new</link>
        <pubDate>Fri, 04 Dec 2026 01:04:00 GMT</pubDate>
      </item>
    </channel></rss>`;

    const parsed = parseTechFeedXml(xml, { ...learnFeed!, maxItems: 2 });
    expect(parsed).toHaveLength(2);
    expect(parsed[0].url).toBe('https://learn.microsoft.com/en-us/microsoft-copilot-studio/whats-new');
    expect(parsed[0].msTopic).toBe('ms_learn');
    expect(parsed[1].url).toBe('https://learn.microsoft.com/en-us/azure/architecture/ai-ml/idea/multi-agent-workflow');
    expect(parsed[1].title).toBe('Build a multi-agent workflow in Azure Architecture Center');
  });

  it('keeps legitimate Microsoft Cloud/Use-Case articles in isTechArticle while still blocking webinar/Magic Quadrant promos', () => {
    expect(
      isTechArticle({
        source: 'Azure Architecture Center',
        subCategory: 'microsoft',
        title: 'Hub-spoke network topology with Azure Firewall',
      }),
    ).toBe(true);
    expect(
      isTechArticle({
        source: 'Microsoft Official Blog',
        subCategory: 'microsoft',
        title: 'Microsoft named a Leader in the 2026 Magic Quadrant for Cloud',
      }),
    ).toBe(false);
  });

  it('normalizes Azure Status RSS for operational (empty channel) vs active incident feeds', () => {
    const healthy = normalizeAzureStatusRss(
      `<?xml version="1.0" encoding="utf-8"?><rss version="2.0"><channel><title>Azure Status</title></channel></rss>`,
    );
    expect(healthy).toEqual({
      name: 'Azure',
      level: 'operational',
      description: 'Operational',
      url: 'https://azure.status.microsoft/en-us/status',
    });

    const incident = normalizeAzureStatusRss(
      `<?xml version="1.0" encoding="utf-8"?><rss version="2.0"><channel>
        <item><title>Major outage impacting Azure OpenAI in Southeast Asia</title></item>
      </channel></rss>`,
    );
    expect(incident.name).toBe('Azure');
    expect(incident.level).toBe('outage');
    expect(incident.description).toContain('Azure OpenAI in Southeast Asia');
  });
```

(Also import `isTechArticle` and `normalizeAzureStatusRss` from `../server/collectors/tech-cyber-intel` in `tests/tech-cyber.test.ts`.)

- [ ] **Step 2: Run Vitest on `tests/tech-cyber.test.ts` to verify failure**

Run: `npx vitest run tests/tech-cyber.test.ts`
Expected: FAIL (`normalizeAzureStatusRss` is not exported / `msFeeds` is empty).

- [ ] **Step 3: Implement types, Microsoft feeds, MS Learn RSS handling, `isTechArticle` guard, cap bump, and `normalizeAzureStatusRss`**

1. In `shared/types.ts`, add `'microsoft'` to `TechSubCategory`, export `MicrosoftTechTopic = 'product_news' | 'use_cases' | 'ms_learn'`, and add `msTopic?: MicrosoftTechTopic` to `TechCyberItem`.
2. In `server/collectors/tech/feeds.ts`, add `msTopic?: MicrosoftTechTopic` to `TechFeedDefinition`, export `AZURE_STATUS_RSS_URL` and `AZURE_STATUS_PAGE_URL`, and register the verified Microsoft feeds under section `// 5. Hệ sinh thái Microsoft, Use Cases & Microsoft Learn`:
   - `product_news`:
     - `Microsoft Official Blog` (`https://blogs.microsoft.com/feed/`, `maxItems: 3`)
     - `Azure Blog` (`https://azure.microsoft.com/en-us/blog/feed/`, `maxItems: 4`)
     - `Azure Updates (GA & Preview)` (`https://www.microsoft.com/releasecommunications/api/v2/azure/rss`, `maxItems: 4`)
     - `Microsoft Foundry (AI Agents)` (`https://devblogs.microsoft.com/foundry/feed/`, `maxItems: 4`)
     - `MS Semantic Kernel` (`https://devblogs.microsoft.com/semantic-kernel/feed/`, `maxItems: 3`)
     - `Microsoft 365 & Copilot Blog` (`https://www.microsoft.com/en-us/microsoft-365/blog/feed/`, `maxItems: 3`)
     - `M365 & Copilot Dev` (`https://devblogs.microsoft.com/microsoft365dev/feed/`, `maxItems: 3`)
     - `M365 Roadmap` (`https://www.microsoft.com/releasecommunications/api/v2/m365/rss`, `maxItems: 3`)
     - `Microsoft Research` (`https://www.microsoft.com/en-us/research/feed/`, `maxItems: 3`)
     - `Microsoft DevBlogs` (`https://devblogs.microsoft.com/feed/`, `maxItems: 3`)
     - `VS Code Blog` (`https://code.visualstudio.com/feed.xml`, `maxItems: 3`)
     - `Microsoft Security Blog` (`https://www.microsoft.com/en-us/security/blog/feed/`, `maxItems: 3`)
     - `Release · MS AutoGen` (`https://github.com/microsoft/autogen/releases.atom`, `maxItems: 2`)
     - `Release · MS MarkItDown` (`https://github.com/microsoft/markitdown/releases.atom`, `maxItems: 2`)
   - `use_cases`:
     - `Microsoft Source · AI` (`https://news.microsoft.com/source/topics/ai/feed/`, `maxItems: 4`)
     - `Microsoft Customer Stories` (`https://news.google.com/rss/search?q=site:microsoft.com/en/customers+when:45d&hl=en-US&gl=US&ceid=US:en`, `maxItems: 4`)
     - `Azure Architecture Center` (`https://news.google.com/rss/search?q=site:learn.microsoft.com/en-us/azure/architecture+when:60d&hl=en-US&gl=US&ceid=US:en`, `maxItems: 4`)
   - `ms_learn`:
     - `MS Learn · What's New` (`https://learn.microsoft.com/api/search/rss?search=%22What%27s+new%22+Copilot+Foundry+Azure+Agent&locale=en-us&%24filter=category%20eq%20%27Documentation%27`, `maxItems: 4`)
     - `MS Learn · Architecture & Adoption` (`https://learn.microsoft.com/api/search/rss?search=workload+use+cases+AI+agent+security&locale=en-us&scope=Azure%20Architecture%20Center`, `maxItems: 4`)
     - `MS Learn · Cập nhật mới` (`https://news.google.com/rss/search?q=(site:learn.microsoft.com/en-us/azure+OR+site:learn.microsoft.com/en-us/copilot+OR+site:learn.microsoft.com/en-us/microsoft-copilot-studio)+(%22What%27s+new%22+OR+%22use+cases%22+OR+%22architecture%22)+when:30d&hl=en-US&gl=US&ceid=US:en`, `maxItems: 4`)
3. In `server/collectors/tech/normalizers.ts`, implement `normalizeAzureStatusRss(xml, pageUrl = 'https://azure.status.microsoft/en-us/status')`: extract `<item>[\s\S]*?<title[^>]*>([\s\S]*?)<\/title>` matches; if none, return `{ name: 'Azure', level: 'operational', description: 'Operational', url: pageUrl }`; otherwise clean CDATA/entities on the first item title and classify `level` as `'outage'` when `/\b(major|critical|outage|down)\b/i` matches or `'degraded'` otherwise.
4. In `server/collectors/tech-cyber-intel.ts`:
   - In `parseTechFeedXml`: detect `isMsLearnSearchRss = feed.url.includes('learn.microsoft.com/api/search/rss')`; pass `isMsLearnSearchRss ? 60 : limit + 4` to `truncateLargeRssOrAtomXml`; for `learn.microsoft.com` URLs on `isMsLearnSearchRss`, skip static root hub links where `new URL(url).pathname.replace(/\/+$/, '').split('/').filter(Boolean).length <= 3` (note: `/en-us/microsoft-copilot-studio/whats-new` has 3 segments after locale -> total 3 segments `['en-us', 'microsoft-copilot-studio', 'whats-new']`, whereas `/en-us/dotnet` has 2 segments `['en-us', 'dotnet']` and `/en-us/azure/foundry` has 3 segments ending without `whats-new`/`release-notes` — specifically treat a `learn.microsoft.com` path as a static root hub when segments length `<= 2`, OR segments length `=== 3` and the 3rd segment does NOT match `/whats-new|release-notes|overview-/i`); strip trailing `\s+-\s+Microsoft Learn$` from titles; sort collected `isMsLearnSearchRss` items by `b.publishedAt - a.publishedAt` before `.slice(0, limit)`; format `Release · ` titles identically when `feed.name.startsWith('Release · ')`; attach `...(feed.msTopic ? { msTopic: feed.msTopic } : {})`.
   - Update `needsJudging` to accept `{ source: string; cveId?: string; subCategory?: TechSubCategory }` and return `false` when `item.subCategory === 'microsoft'` (while `isTechArticle` still runs `AD_TITLE_RE` first!).
   - Increase `mergeBalancedTechItems` slice cap from `260` to `330` (`maxTotal = 330`).
   - Fetch `AZURE_STATUS_RSS_URL` in `fetchTechCyberIntelligence` alongside `statusResults` and include normalized `Azure` status in `infraStatus`.

- [ ] **Step 4: Run `tests/tech-cyber.test.ts` to verify all tests pass**

Run: `npx vitest run tests/tech-cyber.test.ts`
Expected: PASS.

---

### Task 2: `MicrosoftTechPanel` & `TechCyberTab` UI Integration

**Files:**
- Create: `client/src/components/right-panel/MicrosoftTechPanel.tsx`
- Modify: `client/src/components/right-panel/shared.tsx:57-73`
- Modify: `client/src/components/right-panel/TechCyberTab.tsx:10-25,49-65,105-151,209-284`
- Test: `tests/microsoft-tech-ui.test.tsx`

**Interfaces:**
- Consumes from `@shared/types`: `MicrosoftTechTopic`, `TechSubCategory`, `TechCyberItem`, `TechCyberSnapshot`.
- Produces `client/src/components/right-panel/MicrosoftTechPanel.tsx`:
  - `export type MsTopicFilter = 'all' | MicrosoftTechTopic;`
  - `export function MicrosoftTechPanel(props: { msTopicFilter: MsTopicFilter; setMsTopicFilter: (f: MsTopicFilter) => void; counts: { total: number; product_news: number; use_cases: number; ms_learn: number }; searchQuery: string; onForceRefresh?: (id: CollectorId | 'polymarket-news') => void; refreshingIds?: ReadonlySet<string> }): JSX.Element`

- [ ] **Step 1: Write the failing UI interaction test in `tests/microsoft-tech-ui.test.tsx`**

```tsx
// @vitest-environment jsdom
import { describe, expect, it, vi } from 'vitest';
import { fireEvent, render, screen } from '@testing-library/react';
import TechCyberTab from '../client/src/components/right-panel/TechCyberTab';
import type { TechCyberSnapshot } from '@shared/types';

const SNAPSHOT: TechCyberSnapshot = {
  updatedAt: 1_796_460_000_000,
  activeSourceCount: 120,
  infraStatus: [
    { name: 'Azure', level: 'operational', description: 'Operational', url: 'https://azure.status.microsoft/en-us/status' },
  ],
  githubTrending: { daily: [], weekly: [] },
  items: [
    {
      id: 'ms:1',
      title: 'What is new in Microsoft Foundry Agents',
      titleVi: 'Có gì mới trong Microsoft Foundry Agents',
      source: 'Microsoft Foundry (AI Agents)',
      subCategory: 'microsoft',
      msTopic: 'product_news',
      publishedAt: 1_796_459_000_000,
      url: 'https://devblogs.microsoft.com/foundry/agents',
    },
    {
      id: 'ms:2',
      title: 'Zurich reaches 93% Copilot adoption with Azure AI',
      titleVi: 'Zurich đạt 93% tỷ lệ áp dụng Copilot với Azure AI',
      source: 'Microsoft Customer Stories',
      subCategory: 'microsoft',
      msTopic: 'use_cases',
      publishedAt: 1_796_458_000_000,
      url: 'https://www.microsoft.com/en/customers/story/zurich',
    },
    {
      id: 'ms:3',
      title: 'Multi-agent workflow design on Microsoft Learn',
      titleVi: 'Thiết kế luồng đa tác tử trên Microsoft Learn',
      source: 'MS Learn · Architecture & Adoption',
      subCategory: 'microsoft',
      msTopic: 'ms_learn',
      publishedAt: 1_796_457_000_000,
      url: 'https://learn.microsoft.com/en-us/azure/architecture/ai-ml/idea/multi-agent',
    },
    {
      id: 'ai:1',
      title: 'OpenAI releases new eval suite',
      source: 'OpenAI News',
      subCategory: 'ai',
      publishedAt: 1_796_456_000_000,
      url: 'https://openai.com/news/eval',
    },
  ],
};

describe('Microsoft Tech & Learn Hub in TechCyberTab', () => {
  it('filters Microsoft news across all 3 sub-topics, links to learn.microsoft.com search, and resets sub-filter when switching categories', () => {
    render(
      <TechCyberTab
        techCyber={SNAPSHOT}
        cyberThreats={[]}
        onFlyToLocation={vi.fn()}
        translateVi={true}
        onToggleTranslateVi={vi.fn()}
        jumpPayload={null}
      />,
    );

    expect(screen.getByText('Azure')).toBeTruthy();

    fireEvent.click(screen.getByRole('button', { name: /🪟 Microsoft \(3\)/i }));
    expect(screen.getByText('Có gì mới trong Microsoft Foundry Agents')).toBeTruthy();
    expect(screen.getByText('Zurich đạt 93% tỷ lệ áp dụng Copilot với Azure AI')).toBeTruthy();
    expect(screen.getByText('Thiết kế luồng đa tác tử trên Microsoft Learn')).toBeTruthy();

    // Filter to Use Case & Kiến trúc only
    fireEvent.click(screen.getByRole('button', { name: /Use Case & Kiến trúc \(1\)/i }));
    expect(screen.getByText('Zurich đạt 93% tỷ lệ áp dụng Copilot với Azure AI')).toBeTruthy();
    expect(screen.queryByText('Có gì mới trong Microsoft Foundry Agents')).toBeNull();

    // Filter to MS Learn only and verify dynamic learn.microsoft.com search link
    fireEvent.click(screen.getByRole('button', { name: /MS Learn \(1\)/i }));
    expect(screen.getByText('Thiết kế luồng đa tác tử trên Microsoft Learn')).toBeTruthy();

    const searchInput = screen.getByLabelText(/Tìm tin AI Machine Learning An ninh mạng/i);
    fireEvent.change(searchInput, { target: { value: 'multi-agent' } });
    const learnLink = screen.getByRole('link', { name: /Tra cứu MS Learn/i });
    expect(learnLink.getAttribute('href')).toContain('learn.microsoft.com/en-us/search/?terms=multi-agent');

    // Clear search and switch to AI & ML: stale ms_learn filter must NOT hide OpenAI item
    fireEvent.change(searchInput, { target: { value: '' } });
    fireEvent.click(screen.getByRole('button', { name: /🤖 AI & ML \(1\)/i }));
    expect(screen.getByText('OpenAI releases new eval suite')).toBeTruthy();
  });
});
```

- [ ] **Step 2: Run Vitest on `tests/microsoft-tech-ui.test.tsx` to verify failure**

Run: `npx vitest run tests/microsoft-tech-ui.test.tsx`
Expected: FAIL (`Unable to find an accessible element with the role "button" and name "/🪟 Microsoft (3)/i"`).

- [ ] **Step 3: Implement `MicrosoftTechPanel.tsx`, badge styles in `shared.tsx`, and `TechCyberTab.tsx` wiring**

1. Create `client/src/components/right-panel/MicrosoftTechPanel.tsx` with:
   - Header `HỆ SINH THÁI MICROSOFT & LEARN`, refresh button (`onForceRefresh('tech-cyber')`), and external link `Tra cứu MS Learn` pointing to `https://learn.microsoft.com/en-us/search/?terms=${encodeURIComponent(q)}` when `searchQuery.trim()` is non-empty or `https://learn.microsoft.com/en-us/` otherwise.
   - 4 accessible `aria-pressed` filter buttons (`min-h-9 sm:min-h-0` mobile-friendly touch targets): `Tất cả (${counts.total})`, `🚀 Công nghệ mới (${counts.product_news})`, `🏢 Use Case & Kiến trúc (${counts.use_cases})`, `📘 MS Learn (${counts.ms_learn})`.
2. In `client/src/components/right-panel/shared.tsx`, update `techBadgeStyle(item)` for `item.subCategory === 'microsoft'`:
   - `ms_learn`: `'border border-indigo-400/45 bg-indigo-500/18 text-indigo-200'`
   - `use_cases`: `'border border-amber-400/45 bg-amber-500/15 text-amber-200'`
   - default (`product_news`): `'border border-sky-400/45 bg-sky-500/18 text-sky-200'`
3. In `client/src/components/right-panel/TechCyberTab.tsx`:
   - Track `const [msTopicFilter, setMsTopicFilter] = useState<MsTopicFilter>('all')`, reset `visibleLimit` when `msTopicFilter` changes, and only apply `msTopicFilter` inside `filteredTech` when `techFilter === 'microsoft' && msTopicFilter !== 'all'` (also reset `setMsTopicFilter('all')` when switching to another category).
   - Count `microsoft` and per-`msTopic` totals in `techCounts`.
   - Add `{ id: 'microsoft', label: \`🪟 Microsoft (\${techCounts.microsoft})\` }` to the category pill bar and render `<MicrosoftTechPanel ... />` when `techFilter === 'microsoft'`.
   - Update search input placeholder to mention Microsoft / MS Learn (`"Tìm Microsoft, MS Learn, GitHub Trending, OpenAI, lỗ hổng CVE..."`).

- [ ] **Step 4: Run full verification (`typecheck`, `vitest`, `build`)**

Run: `npm run typecheck && npm test && npm run build`
Expected: `0` TypeScript errors, all Vitest suites PASS, Vite + esbuild production build succeeds.
