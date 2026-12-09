// @vitest-environment jsdom
import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { CommandPaletteModal } from '../client/src/components/CommandPaletteModal';
import { RightIntelPanel } from '../client/src/components/RightIntelPanel';
import { TopCommandBar } from '../client/src/components/TopCommandBar';
import HptCorporateTab from '../client/src/components/right-panel/HptCorporateTab';
import { IocCyberPanel } from '../client/src/components/right-panel/IocCyberPanel';
import { LiveIntelTab } from '../client/src/components/right-panel/LiveIntelTab';
import MarketsMacroTab from '../client/src/components/right-panel/MarketsMacroTab';
import NewsFirehoseTab from '../client/src/components/right-panel/NewsFirehoseTab';
import PolicyLegalTab from '../client/src/components/right-panel/PolicyLegalTab';
import TechCyberTab from '../client/src/components/right-panel/TechCyberTab';
import { TrendingSpikesSection } from '../client/src/components/right-panel/TrendingSpikesSection';
import { MarketOverviewSection } from '../client/src/components/right-panel/markets/MarketOverviewSection';
import { useMonitorData } from '../client/src/hooks/useMonitorData';
import { buildExecutiveBriefingMarkdown } from '../client/src/lib/briefing-export';
import type {
  BootstrapResponse,
  MarketSnapshot,
  RealtimeServerEvent,
  SourceHealth,
} from '../shared/types';

const FIXED_NOW = Date.parse('2026-12-09T12:00:00Z');

class MockEventSource {
  static instances: MockEventSource[] = [];
  url: string;
  onopen: (() => void) | null = null;
  onerror: (() => void) | null = null;
  onmessage: ((ev: { data: string }) => void) | null = null;
  closed = false;

  constructor(url: string) {
    this.url = url;
    MockEventSource.instances.push(this);
  }

  emit(event: RealtimeServerEvent) {
    this.onmessage?.({ data: JSON.stringify(event) });
  }

  close() {
    this.closed = true;
  }
}

function makeEmptyMarkets(now = FIXED_NOW): MarketSnapshot {
  return {
    quotes: [],
    crypto: [],
    fearGreed: null,
    macro: [],
    updatedAt: now,
  };
}

function makeBaseBootstrap(overrides: Partial<BootstrapResponse> = {}): BootstrapResponse {
  return {
    serverTime: FIXED_NOW,
    layers: {
      vessels: [],
      cyberThreats: [],
      gpsOutages: [],
      earthquakes: [],
      natural: [],
      geopolitics: [],
    },
    staticGeo: {
      chokepoints: [],
      nuclear: [],
      financeCenters: [],
      aiDatacenters: [],
      cables: [],
      vietnamSovereignty: [],
      vietnamZones: [],
      vietnamSeaLabels: [],
    },
    markets: makeEmptyMarkets(),
    predictions: [],
    news: [],
    theaters: [],
    health: [],
    ...overrides,
  };
}

function setReactInputValue(input: HTMLInputElement, value: string) {
  const setter = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')?.set;
  setter?.call(input, value);
  input.dispatchEvent(new Event('input', { bubbles: true }));
  input.dispatchEvent(new Event('change', { bubbles: true }));
}

let container: HTMLDivElement;
let root: Root;

beforeEach(() => {
  Object.assign(globalThis, { IS_REACT_ACT_ENVIRONMENT: true });
  MockEventSource.instances = [];
  vi.stubGlobal('EventSource', MockEventSource);
  container = document.createElement('div');
  document.body.appendChild(container);
  root = createRoot(container);
});

afterEach(async () => {
  await act(async () => root.unmount());
  container.remove();
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

describe('Slice 2B — Navigation, Mobile Header, Global Search, LRU Eviction & Freshness Audit', () => {
  it('clears retained=true on Bitcoin when a live price_tick arrives so false stale warning disappears', async () => {
    vi.useFakeTimers();
    vi.setSystemTime(FIXED_NOW);

    const bootstrap = makeBaseBootstrap({
      markets: {
        ...makeEmptyMarkets(FIXED_NOW),
        crypto: [
          {
            id: 'bitcoin',
            symbol: 'BTC',
            name: 'Bitcoin',
            priceUsd: 98_500,
            changePercent24h: 1.5,
            marketCapUsd: 1_900_000_000_000,
            volume24hUsd: 40_000_000_000,
            updatedAt: FIXED_NOW - 72 * 3_600_000,
            retained: true,
          },
        ],
      },
    });

    vi.stubGlobal(
      'fetch',
      vi.fn(async () => new Response(JSON.stringify(bootstrap), { status: 200 })),
    );

    function Harness() {
      const { data, priceFlashes } = useMonitorData();
      if (!data) return <div>loading</div>;
      return (
        <MarketOverviewSection
          markets={data.markets}
          priceFlashes={priceFlashes}
          now={Date.now()}
        />
      );
    }

    await act(async () => {
      root.render(<Harness />);
    });

    expect(container.textContent).toContain('Dữ liệu cũ hoặc chưa rõ');
    const es = MockEventSource.instances[0];
    expect(es).toBeDefined();

    // Even if price matches or changes, live tick must clear retained=false and refresh updatedAt
    await act(async () => {
      es!.emit({
        type: 'price_tick',
        ts: FIXED_NOW,
        ticks: [{ symbol: 'BTC', price: 98_620, changePercent24h: 1.62 }],
      });
    });

    expect(container.textContent).toContain('98,620');
    expect(container.textContent).not.toContain('Dữ liệu cũ hoặc chưa rõ');

    // Even when a sub-second WS tick timestamp (ts = FIXED_NOW + 25_000) advances ahead of the 60s calendarNow prop (FIXED_NOW),
    // MarketOverviewSection must treat it as fresh rather than failing `observedAt <= now`!
    await act(async () => {
      es.emit({
        type: 'price_tick',
        ts: FIXED_NOW + 25_000,
        ticks: [{ symbol: 'BTC', price: 98_750, changePercent24h: 1.85 }],
      });
    });
    expect(container.textContent).toContain('98,750');
    expect(container.textContent).not.toContain('Dữ liệu cũ hoặc chưa rõ');
  });

  it('ignores fast-collector syncs for /api/bootstrap, coalesces slow collector bursts with 4s debounce & 10s min-gap, and humanizes timeout/network errors into Vietnamese', async () => {
    vi.useFakeTimers();
    vi.setSystemTime(FIXED_NOW);

    let bootstrapCalls = 0;
    const bootstrapPayload = makeBaseBootstrap();
    const fetchMock = vi.fn(async (input: RequestInfo | URL) => {
      const url = String(input);
      if (url === '/api/bootstrap') {
        bootstrapCalls += 1;
        return new Response(JSON.stringify(bootstrapPayload), { status: 200 });
      }
      return new Response('{}', { status: 200 });
    });
    vi.stubGlobal('fetch', fetchMock);

    let latestError: string | null = null;
    let triggerReload: (() => Promise<BootstrapResponse | null>) | null = null;

    function Harness() {
      const state = useMonitorData();
      latestError = state.error;
      triggerReload = state.reloadBootstrap;
      return <div>{state.error ?? 'ok'}</div>;
    }

    await act(async () => {
      root.render(<Harness />);
    });
    expect(bootstrapCalls).toBe(1);
    const es = MockEventSource.instances[0]!;

    // Fast collectors covered by SSE / live-fast must NOT schedule /api/bootstrap
    for (const fastId of [
      'maritime-vessels',
      'earthquakes',
      'polymarket',
      'google-trends',
      'space-weather',
    ] as const) {
      await act(async () => {
        es.emit({ type: 'collector_sync', collectorId: fastId, health: [], ts: Date.now() });
      });
    }

    await act(async () => {
      vi.advanceTimersByTime(15_000);
    });
    expect(bootstrapCalls).toBe(1);

    // Reset clock right after a fresh bootstrap reload to test 10s minimum gap + 4s debounce
    await act(async () => {
      await triggerReload!();
    });
    expect(bootstrapCalls).toBe(2);

    // Burst of 4 slow collectors completing 1s apart right after bootstrap
    for (const slowId of ['rss-news', 'tech-cyber', 'policy-legal', 'hpt-intel'] as const) {
      await act(async () => {
        vi.advanceTimersByTime(1_000);
        es.emit({ type: 'collector_sync', collectorId: slowId, health: [], ts: Date.now() });
      });
    }

    // At +4s since reload (0s since last event), neither 4s debounce nor 10s min-gap has elapsed
    expect(bootstrapCalls).toBe(2);

    // Advance +4s (+8s since reload): 4s debounce passed, but 10s min-gap since reload not yet reached!
    await act(async () => {
      vi.advanceTimersByTime(4_000);
    });
    expect(bootstrapCalls).toBe(2);

    // Advance remaining +2.5s (+10.5s since reload): coalesced into ONE single /api/bootstrap fetch
    await act(async () => {
      vi.advanceTimersByTime(2_500);
    });
    expect(bootstrapCalls).toBe(3);

    // Test timeout & network error humanization
    fetchMock.mockRejectedValueOnce(new DOMException('signal timed out', 'TimeoutError'));
    await act(async () => {
      await triggerReload!();
    });
    expect(latestError).toBe('Máy chủ phản hồi chậm (quá thời gian chờ)');

    fetchMock.mockRejectedValueOnce(new TypeError('Failed to fetch'));
    await act(async () => {
      await triggerReload!();
    });
    expect(latestError).toBe('Mất kết nối tới máy chủ API');
  });

  it('prevents Global Search category starvation by reserving balanced per-category quotas while backfilling unused slots', async () => {
    const bootstrap = makeBaseBootstrap({
      predictions: Array.from({ length: 30 }, (_, i) => ({
        id: `p${i}`,
        title: `AI prediction market ${i}`,
        category: 'crypto_tech',
        yesPercent: 60,
        volumeUsd: 2_000_000,
        liquidityUsd: 500_000,
        endDate: null,
        url: `https://polymarket.com/${i}`,
      })),
      news: Array.from({ length: 30 }, (_, i) => ({
        id: `n${i}`,
        title: `AI global news ${i}`,
        source: 'Reuters',
        category: 'world',
        publishedAt: FIXED_NOW - 1_000,
        url: `https://example.com/news/${i}`,
      })),
      techCyber: {
        updatedAt: FIXED_NOW,
        activeSourceCount: 3,
        infraStatus: [],
        items: Array.from({ length: 8 }, (_, i) => ({
          id: `t${i}`,
          title: `AI cyber advisory ${i}`,
          source: 'CISA',
          subCategory: 'cyber',
          publishedAt: FIXED_NOW - 1_000,
          url: `https://example.com/tech/${i}`,
        })),
      },
      policyLegal: {
        updatedAt: FIXED_NOW,
        activeSourceCount: 2,
        aiSummaryEnabled: false,
        items: Array.from({ length: 8 }, (_, i) => ({
          id: `l${i}`,
          title: `Nghị định AI số ${i}`,
          docCode: `${i}/NĐ-CP`,
          docType: 'nghi_dinh',
          typeBadge: 'NGHỊ ĐỊNH',
          sector: 'KH&CN',
          source: 'Chính phủ',
          publishedAt: FIXED_NOW - 1_000,
          url: `https://example.com/policy/${i}`,
          highlights: [],
        })),
      },
      hptIntel: {
        stock: null,
        sourceCount: 2,
        aiSentimentEnabled: false,
        updatedAt: FIXED_NOW,
        items: Array.from({ length: 5 }, (_, i) => ({
          id: `h${i}`,
          title: `HPT triển khai giải pháp AI ${i}`,
          category: 'it_press_partner',
          badge: 'ĐỐI TÁC',
          source: 'ICTNews',
          publishedAt: FIXED_NOW - 1_000,
          url: `https://example.com/hpt/${i}`,
          sentiment: 'positive',
        })),
      },
      googleTrends: {
        updatedAt: FIXED_NOW,
        global: [],
        vn: Array.from({ length: 5 }, (_, i) => ({
          id: `g${i}`,
          rank: i + 1,
          query: `AI xu hướng ${i}`,
          approxTraffic: '50K+',
          trafficScore: 50_000,
          geo: 'VN',
          publishedAt: FIXED_NOW - 1_000,
          trendUrl: `https://trends.google.com/${i}`,
        })),
      },
    });

    vi.stubGlobal(
      'fetch',
      vi.fn(async () => new Response(JSON.stringify(bootstrap), { status: 200 })),
    );

    let results: ReturnType<typeof useMonitorData>['searchResults'] = [];
    let updateQuery: ((q: string) => void) | null = null;

    function Harness() {
      const state = useMonitorData();
      results = state.searchResults;
      updateQuery = state.setSearchQuery;
      return <div>{state.searchResults.length}</div>;
    }

    await act(async () => {
      root.render(<Harness />);
    });

    await act(async () => {
      updateQuery!('AI');
    });

    expect(results).toHaveLength(24);
    expect(results.filter((r) => r.id.startsWith('pm:'))).toHaveLength(5);
    expect(results.filter((r) => r.id.startsWith('nw:'))).toHaveLength(7);
    expect(results.filter((r) => r.id.startsWith('tc:'))).toHaveLength(4);
    expect(results.filter((r) => r.id.startsWith('pl:'))).toHaveLength(4);
    expect(results.filter((r) => r.id.startsWith('hpt:'))).toHaveLength(2);
    expect(results.filter((r) => r.id.startsWith('gt:'))).toHaveLength(2);

    // Backfill check: query matching ONLY policy items returns all 8 (>4 quota)
    await act(async () => {
      updateQuery!('Nghị định AI số');
    });
    expect(results.filter((r) => r.id.startsWith('pl:'))).toHaveLength(8);
  });

  it('fixes TopCommandBar mobile wrap, hidden Row 2 on mobile, search Escape/reopen + keyboard nav, and Upstream Health popover UX', async () => {
    const onChangeSearch = vi.fn();
    const onPickSearchHit = vi.fn();
    const health: SourceHealth[] = [
      {
        id: 'rss-news',
        label: 'Báo chí Đa nguồn',
        status: 'stale',
        itemCount: 42,
        intervalMs: 120_000,
        retainMs: 600_000,
        lastSuccessAt: FIXED_NOW - 200_000,
        lastAttemptAt: FIXED_NOW,
        retainedUntil: FIXED_NOW + 400_000,
        consecutiveFailures: 2,
        firstFailureAt: FIXED_NOW - 120_000,
        lastError: 'The operation was aborted due to timeout',
      },
      {
        id: 'hpt-intel',
        label: 'HPT Radar',
        status: 'error',
        itemCount: 0,
        intervalMs: 300_000,
        retainMs: 600_000,
        lastSuccessAt: null,
        lastAttemptAt: FIXED_NOW,
        retainedUntil: null,
        consecutiveFailures: 1,
        firstFailureAt: FIXED_NOW,
        lastError: 'TypeError: fetch failed',
      },
    ];

    const hits = [
      { id: 'pl:1', kind: 'news' as const, badge: '57-NQ/TW', title: 'Nghị quyết 57', subtitle: 'Chính phủ' },
      { id: 'tc:2', kind: 'news' as const, badge: 'CYBER', title: 'Cảnh báo CVE', subtitle: 'CISA' },
    ];

    const renderBar = (query: string) =>
      root.render(
        <TopCommandBar
          theme="dark"
          onToggleTheme={vi.fn()}
          timeWindow="24h"
          onChangeTimeWindow={vi.fn()}
          searchQuery={query}
          onChangeSearch={onChangeSearch}
          searchResults={hits}
          onPickSearchHit={onPickSearchHit}
          health={health}
          refreshingIds={new Set()}
          onForceRefresh={vi.fn()}
          quotes={[{ symbol: 'VN-Index', name: 'VN-Index', group: 'index', price: 1280, changePercent24h: 0.5, updatedAt: FIXED_NOW, source: 'SSI' }]}
          crypto={[]}
          fearGreed={null}
          streamConnected={true}
          liveTickCount={12}
          priceFlashes={{}}
          onOpenCommandPalette={vi.fn()}
        />,
      );

    await act(async () => {
      renderBar('Nghị');
    });

    const input = container.querySelector<HTMLInputElement>('#global-command-search');
    expect(input).not.toBeNull();
    expect(input?.getAttribute('name')).toBe('globalSearch');

    const searchEl = container.querySelector('search');
    expect(searchEl?.className).toContain('min-w-[9.5rem]');
    expect(searchEl?.className).toContain('flex-1');
    expect(container.innerHTML).not.toContain('mask-scroll-right');

    // Outer Row 2 div must have `hidden` and `sm:flex` so mobile <640px renders no empty bordered strip
    const headerChildren = [...container.querySelectorAll('header > div')];
    expect(headerChildren).toHaveLength(2);
    expect(headerChildren[0]!.className).toContain('flex-wrap');
    expect(headerChildren[1]!.className).toContain('hidden');
    expect(headerChildren[1]!.className).toContain('sm:flex');

    // Focus search -> results open -> Escape closes -> typing reopens -> ArrowDown/ArrowUp/Enter picks hit
    await act(async () => {
      input!.focus();
    });
    expect(container.textContent).toContain('Nghị quyết 57');

    await act(async () => {
      input!.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }));
    });
    expect(container.textContent).not.toContain('Nghị quyết 57');

    // Typing while still focused after Escape must reopen dropdown
    await act(async () => {
      setReactInputValue(input!, 'Nghị quyết');
      renderBar('Nghị quyết');
    });
    expect(onChangeSearch).toHaveBeenCalledWith('Nghị quyết');
    expect(container.textContent).toContain('Nghị quyết 57');

    // ArrowDown -> index 0, ArrowDown -> index 1, ArrowUp -> index 0, Enter -> picks hits[0]
    await act(async () => {
      input!.dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowDown', bubbles: true }));
    });
    await act(async () => {
      input!.dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowDown', bubbles: true }));
    });
    await act(async () => {
      input!.dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowUp', bubbles: true }));
    });
    await act(async () => {
      input!.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true }));
    });
    expect(onPickSearchHit).toHaveBeenCalledWith(hits[0]);

    // Upstream Health popover: aria-expanded, aria-label on close, font-sans on "mục", Vietnamese error translation, outside pointerdown close
    const healthBtn = container.querySelector<HTMLButtonElement>('button[aria-label^="Trạng thái nguồn dữ liệu"]');
    expect(healthBtn?.getAttribute('aria-expanded')).toBe('false');

    await act(async () => {
      healthBtn!.click();
    });
    expect(healthBtn?.getAttribute('aria-expanded')).toBe('true');

    const closeHealthBtn = container.querySelector<HTMLButtonElement>('button[aria-label="Đóng trạng thái nguồn dữ liệu"]');
    expect(closeHealthBtn).not.toBeNull();

    const mucSpan = [...container.querySelectorAll('span')].find((s) => s.textContent?.trim() === 'mục');
    expect(mucSpan?.className).toContain('font-sans');

    // Raw English errors translated in popover text
    expect(container.textContent).not.toContain('The operation was aborted due to timeout');
    expect(container.textContent).not.toContain('TypeError: fetch failed');
    expect(container.textContent).toContain('quá thời gian chờ');
    expect(container.textContent).toContain('kết nối');

    // Outside pointerdown dismisses popover
    await act(async () => {
      document.body.dispatchEvent(new Event('pointerdown', { bubbles: true }));
    });
    expect(healthBtn?.getAttribute('aria-expanded')).toBe('false');
  });

  it('adds ARIA 1.2 combobox/listbox semantics and updated Vietnamese labels to CommandPaletteModal', async () => {
    await act(async () => {
      root.render(
        <CommandPaletteModal
          open={true}
          onClose={vi.fn()}
          onSelectTab={vi.fn()}
          onCopyViewLink={vi.fn()}
          onExportMarkdown={vi.fn()}
          onPrintBriefing={vi.fn()}
          onScanIoc={vi.fn()}
          onInspectVnStock={vi.fn()}
        />,
      );
    });

    const input = container.querySelector<HTMLInputElement>('#command-palette-search');
    expect(input?.getAttribute('role')).toBe('combobox');
    expect(input?.getAttribute('aria-expanded')).toBe('true');
    expect(input?.getAttribute('aria-controls')).toBe('command-palette-listbox');

    const listbox = container.querySelector('#command-palette-listbox');
    expect(listbox?.getAttribute('role')).toBe('listbox');

    const options = [...container.querySelectorAll('[role="option"]')];
    expect(options.length).toBeGreaterThan(0);
    expect(options[0]?.getAttribute('aria-selected')).toBe('true');
    expect(input?.getAttribute('aria-activedescendant')).toBe(options[0]?.id);

    expect(container.textContent).toContain('Chuyên mục chính');
    expect(container.textContent).not.toContain('Chuyên mục Cột phải');

    const dialog = container.querySelector('dialog')!;
    const footer = dialog.querySelector('div.border-t');
    expect(footer?.className).toContain('font-sans');
    expect(footer?.className).not.toContain('font-mono');
  });

  it('consumes jump payloads in RightIntelPanel so 3-tab LRU eviction and remount never replay stale IOC scans', async () => {
    const fetchMock = vi.fn(async (input: RequestInfo | URL) => {
      const url = String(input);
      if (url.startsWith('/api/ioc-lookup')) {
        return new Response(
          JSON.stringify({
            kind: 'cve',
            query: 'CVE-2024-38477',
            riskLevel: 'critical',
            cvssScore: 9.8,
            cvssSeverity: 'CRITICAL',
            referenceUrl: 'https://nvd.nist.gov/vuln/detail/CVE-2024-38477',
          }),
          { status: 200 },
        );
      }
      return new Response('{}', { status: 200 });
    });
    vi.stubGlobal('fetch', fetchMock);

    const renderPanel = (navReq: { seq: number; tab: 'techCyber'; scanIoc?: string } | null) =>
      root.render(
        <RightIntelPanel
          fullWidth
          markets={makeEmptyMarkets()}
          predictions={[]}
          news={[]}
          vessels={[]}
          geopolitics={[]}
          cyberThreats={[]}
          priceFlashes={{}}
          streamConnected={false}
          externalNavRequest={navReq}
        />,
      );

    await act(async () => {
      renderPanel({ seq: 1, tab: 'techCyber', scanIoc: 'CVE-2024-38477' });
    });
    // Wait for lazy TechCyberTab import & initial IOC scan
    await vi.waitFor(() => {
      expect(fetchMock).toHaveBeenCalledTimes(1);
    });

    const clickNavTab = async (label: string) => {
      const btn = [...container.querySelectorAll<HTMLButtonElement>('nav[aria-label="Chuyên mục bảng Intel"] button')].find(
        (b) => b.textContent?.includes(label),
      );
      expect(btn).toBeDefined();
      await act(async () => {
        btn!.click();
      });
    };

    // Visit 3 other tabs to evict techCyber from MAX_CACHED_TABS=3
    await clickNavTab('Tin nóng');
    await clickNavTab('Chính sách');
    await clickNavTab('Thị trường');

    // Remount techCyber by clicking AI & ML
    await clickNavTab('AI & ML');
    await act(async () => {
      await Promise.resolve();
    });

    // Must NOT replay /api/ioc-lookup!
    expect(fetchMock).toHaveBeenCalledTimes(1);
  });

  it('supports inline × clear buttons & id/name on tab search inputs, PolicyLegalTab .item-rel & Văn bản label, TrendingSpikes routing, LiveIntel hash guard + Sitrep export sync, HPT formatting, Markets FRED guard, and IocCyberPanel close aria-label', async () => {
    // 1. Tab search clear buttons + id/name across NewsFirehoseTab, TechCyberTab, PolicyLegalTab, HptCorporateTab
    await act(async () => {
      root.render(
        <NewsFirehoseTab
          news={[]}
          translateVi={true}
          onToggleTranslateVi={vi.fn()}
          jumpPayload={null}
        />,
      );
    });
    const newsInput = container.querySelector<HTMLInputElement>('#news-firehose-search')!;
    expect(newsInput.name).toBe('newsQuery');
    expect(container.querySelector('button[aria-label="Xóa từ khóa tìm kiếm"]')).toBeNull();
    await act(async () => setReactInputValue(newsInput, 'Biển Đông'));
    const clearNewsBtn = container.querySelector<HTMLButtonElement>('button[aria-label="Xóa từ khóa tìm kiếm"]');
    expect(clearNewsBtn).not.toBeNull();
    await act(async () => clearNewsBtn!.click());
    expect(newsInput.value).toBe('');

    await act(async () => {
      root.render(
        <TechCyberTab
          cyberThreats={[]}
          translateVi={true}
          onToggleTranslateVi={vi.fn()}
          jumpPayload={null}
        />,
      );
    });
    const techInput = container.querySelector<HTMLInputElement>('#tech-cyber-search')!;
    expect(techInput.name).toBe('techQuery');
    await act(async () => setReactInputValue(techInput, 'OpenAI'));
    const clearTechBtn = container.querySelector<HTMLButtonElement>('button[aria-label="Xóa từ khóa tìm kiếm"]');
    expect(clearTechBtn).not.toBeNull();
    await act(async () => clearTechBtn!.click());
    expect(techInput.value).toBe('');

    // 2. PolicyLegalTab: [Văn bản | Đồ thị Pháp lý], inline × clear, and .item-rel on issuedDate
    await act(async () => {
      root.render(
        <PolicyLegalTab
          policyLegal={{
            updatedAt: FIXED_NOW,
            activeSourceCount: 2,
            aiSummaryEnabled: false,
            items: [
              {
                id: 'doc1',
                title: 'Nghị định quy định chi tiết Luật Dữ liệu',
                docCode: '45/2026/NĐ-CP',
                docType: 'nghi_dinh',
                typeBadge: 'NGHỊ ĐỊNH',
                sector: 'KH&CN',
                source: 'Chính phủ',
                issuedDate: '05/12/2026',
                publishedAt: FIXED_NOW - 3_600_000,
                url: 'https://chinhphu.vn/doc1',
                highlights: [],
              },
            ],
          }}
        />,
      );
    });
    const modeButtons = [
      ...container.querySelectorAll('div[aria-label="Chế độ xem văn bản pháp luật"] button'),
    ].map((b) => b.textContent?.trim());
    expect(modeButtons).toEqual(['Văn bản', 'Đồ thị Pháp lý']);

    const itemRel = container.querySelector('article .item-rel');
    expect(itemRel?.textContent).toBe('ban hành');

    const policyInput = container.querySelector<HTMLInputElement>('#policy-legal-search')!;
    await act(async () => setReactInputValue(policyInput, 'Dữ liệu'));
    await act(async () =>
      container.querySelector<HTMLButtonElement>('button[aria-label="Xóa từ khóa tìm kiếm"]')!.click(),
    );
    expect(policyInput.value).toBe('');

    // 3. HptCorporateTab: "327.4 tỷ" spacing, category filter counts, and inline × clear button
    await act(async () => {
      root.render(
        <HptCorporateTab
          sentimentStats={{ pos: 1, neu: 1, neg: 0, total: 2 }}
          hptIntel={{
            updatedAt: FIXED_NOW,
            sourceCount: 2,
            aiSentimentEnabled: false,
            stock: {
              symbol: 'HPT',
              exchange: 'UPCoM · HNX',
              companyName: 'HPT',
              priceThousandVnd: 18.5,
              changePercent: 1.2,
              volume: 12_000,
              sparkline: [18, 18.5],
              fundamentals: { taxCode: '0301447436', marketCapBillionVnd: 327.4 },
              hqLat: 10.7,
              hqLon: 106.7,
              updatedAt: FIXED_NOW,
            },
            items: [
              {
                id: 'h1',
                title: 'HPT công bố nghị quyết HĐQT',
                category: 'exchange_filing',
                badge: 'CBTT',
                source: 'HNX',
                publishedAt: FIXED_NOW - 1_000,
                url: 'https://hnx.vn/1',
                sentiment: 'neutral',
              },
              {
                id: 'h2',
                title: 'HPT trúng gói thầu ngân hàng số',
                category: 'bidding_project',
                badge: 'ĐẤU THẦU',
                source: 'MuaSắmCông',
                publishedAt: FIXED_NOW - 2_000,
                url: 'https://muasamcong.mpi.gov.vn/2',
                sentiment: 'positive',
              },
            ],
          }}
        />,
      );
    });
    expect(container.textContent).toContain('327.4 tỷ');
    expect(container.textContent).not.toContain('327.4tỷ');
    expect(container.textContent).toContain('CBTT & Cổ đông (1)');
    expect(container.textContent).toContain('Đấu thầu & Dự án (1)');

    const hptInput = container.querySelector<HTMLInputElement>('#hpt-corporate-search')!;
    await act(async () => setReactInputValue(hptInput, 'HĐQT'));
    await act(async () =>
      container.querySelector<HTMLButtonElement>('button[aria-label="Xóa từ khóa tìm kiếm"]')!.click(),
    );
    expect(hptInput.value).toBe('');

    // 4. TrendingSpikesSection: honors searchQuery and targetTab
    const jumpNews = vi.fn();
    const jumpTech = vi.fn();
    await act(async () => {
      root.render(
        <TrendingSpikesSection
          trendingSpikes={[
            {
              term: 'Đài Loan / TSMC',
              mentions: 4,
              sourceCount: 3,
              kind: 'flashpoint',
              searchQuery: 'TSMC',
              targetTab: 'tech',
            },
          ]}
          onJumpToNews={jumpNews}
          onJumpToTechCyber={jumpTech}
        />,
      );
    });
    await act(async () => {
      container.querySelector('button')!.click();
    });
    expect(jumpTech).toHaveBeenCalledWith({ query: 'TSMC' });
    expect(jumpNews).not.toHaveBeenCalled();

    // 5. MarketsMacroTab: hides empty FRED wrapper when fred has no usable market-pillar items
    await act(async () => {
      root.render(
        <MarketsMacroTab
          markets={{
            ...makeEmptyMarkets(FIXED_NOW),
            fred: [
              {
                id: 'CPIAUCSL',
                label: 'US CPI',
                subtitle: 'Consumer Price Index',
                value: 3.1,
                change: 0.1,
                unit: '%',
                date: '2026-11-01',
                pillar: 'inflation',
                fetchedAt: FIXED_NOW,
                sparkline: [3.0, 3.1],
              },
            ],
          }}
          predictions={[]}
          regimeHistory={[]}
          vessels={[]}
          geopolitics={[]}
          priceFlashes={{}}
          streamConnected={false}
          translateVi={true}
        />,
      );
    });
    expect(container.textContent).not.toContain('Số liệu vĩ mô Mỹ (FRED)');

    // 6. IocCyberPanel: close button has aria-label="Đóng kết quả quét"
    const clearIoc = vi.fn();
    await act(async () => {
      root.render(
        <IocCyberPanel
          cyberThreats={[]}
          iocQuery="45.148.10.240"
          setIocQuery={vi.fn()}
          iocLoading={false}
          iocError={null}
          iocResult={{
            kind: 'ip',
            query: '45.148.10.240',
            riskLevel: 'high',
            ports: [443],
            referenceUrl: 'https://www.shodan.io/host/45.148.10.240',
          }}
          setIocResult={clearIoc}
          runIocScan={vi.fn()}
          translateVi={true}
        />,
      );
    });
    const closeIocBtn = container.querySelector<HTMLButtonElement>('button[aria-label="Đóng kết quả quét"]');
    expect(closeIocBtn).not.toBeNull();
    await act(async () => closeIocBtn!.click());
    expect(clearIoc).toHaveBeenCalledWith(null);

    // 7. LiveIntelTab: #intel-* jump links preserve window.location.hash and manual AI Sitrep refresh syncs into useMonitorData for export
    window.location.hash = '#tab=intel';
    const refreshedSitrep = {
      format: 'daily-v2' as const,
      headline: 'Bản tin AI vừa làm mới thủ công cho báo cáo xuất',
      bullets: [{ tag: 'VĨ MÔ', text: 'Thanh khoản ổn định' }],
      provider: 'groq-lpu' as const,
      model: 'llama-3.3-70b',
      latencyMs: 210,
      generatedAt: FIXED_NOW + 5_000,
    };

    vi.stubGlobal(
      'fetch',
      vi.fn(async (input: RequestInfo | URL) => {
        if (String(input) === '/api/ai-sitrep/refresh') {
          return new Response(JSON.stringify(refreshedSitrep), { status: 200 });
        }
        return new Response(JSON.stringify(makeBaseBootstrap()), { status: 200 });
      }),
    );

    let currentData: BootstrapResponse | null = null;
    function ExportHarness() {
      const { data } = useMonitorData();
      currentData = data;
      return (
        <LiveIntelTab
          predictions={[]}
          news={[]}
          aiSitrep={data?.aiSitrep}
          vessels={[]}
          earthquakes={[]}
          geopolitics={[]}
          cyberThreats={[]}
          predictionFlashes={{}}
          streamConnected={false}
          translateVi={true}
          onToggleTranslateVi={vi.fn()}
          onJumpToTechCyber={vi.fn()}
          onJumpToNews={vi.fn()}
        />
      );
    }

    await act(async () => {
      root.render(<ExportHarness />);
    });

    const targetSection = container.querySelector<HTMLElement>('#intel-briefing')!;
    const scrollSpy = vi.fn();
    targetSection.scrollIntoView = scrollSpy;

    const briefingJumpLink = container.querySelector<HTMLAnchorElement>('a[href="#intel-briefing"]')!;
    const clickEvent = new MouseEvent('click', { bubbles: true, cancelable: true });
    await act(async () => {
      briefingJumpLink.dispatchEvent(clickEvent);
    });
    expect(clickEvent.defaultPrevented).toBe(true);
    expect(window.location.hash).toBe('#tab=intel');
    expect(scrollSpy).toHaveBeenCalledWith({ behavior: 'smooth' });

    const refreshBtn = container.querySelector<HTMLButtonElement>('button[title^="Tổng hợp lại"]')!;
    await act(async () => {
      refreshBtn.click();
    });
    const exportedMd = buildExecutiveBriefingMarkdown(currentData, FIXED_NOW);
    expect(exportedMd).toContain('Bản tin AI vừa làm mới thủ công cho báo cáo xuất');
  });
});
