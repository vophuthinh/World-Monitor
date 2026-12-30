// @vitest-environment jsdom
import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { RightIntelPanel } from '../client/src/components/RightIntelPanel';
import NewsFirehoseTab from '../client/src/components/right-panel/NewsFirehoseTab';
import { VnFuelSection } from '../client/src/components/right-panel/markets/VnFuelSection';
import {
  fetchUsCrudeInventoryPulse,
  parseEiaCrudeInventory,
} from '../server/collectors/markets/eia-energy';
import { markMarketSnapshotRetained } from '../server/collectors/markets-crypto';
import { resetHostGuard } from '../server/lib/http';
import type { MarketSnapshot, NewsItem } from '../shared/types';

let container: HTMLDivElement;
let root: Root;

beforeEach(() => {
  Object.assign(globalThis, { IS_REACT_ACT_ENVIRONMENT: true });
  container = document.createElement('div');
  document.body.appendChild(container);
  root = createRoot(container);
});

afterEach(async () => {
  await act(async () => root.unmount());
  container.remove();
  resetHostGuard({ spacing: true });
  vi.restoreAllMocks();
  vi.unstubAllEnvs();
  vi.unstubAllGlobals();
});

describe('Slice 9 — Part B: NewsFirehoseTab Full Stream Telemetry & Clickable VN Ticker Chips', () => {
  it('renders RSS, Wikimedia, HN, Reddit telemetry badges when > 0, filters by Reddit stream origin, and jumps to Markets stock chart on ticker chip click', async () => {
    const now = Date.parse('2026-12-17T09:00:00Z');
    const items: NewsItem[] = [
      {
        id: 'vn-stock-1',
        title: 'Cổ phiếu FPT và VCB dẫn dắt thanh khoản thị trường chứng khoán hôm nay',
        source: 'VnExpress Kinh doanh',
        category: 'finance',
        streamSource: 'rss',
        publishedAt: now - 120_000,
        url: 'https://vnexpress.net/co-phieu-fpt-vcb-1.html',
      },
      {
        id: 'bsky-1',
        title: 'Federal Reserve holds interest rates steady as oil markets react',
        source: 'r/worldnews',
        category: 'osint_live',
        streamSource: 'reddit',
        publishedAt: now - 60_000,
        url: 'https://bsky.app/profile/reuters.com/post/3n4u4rxzxxn2p',
      },
    ];

    const onOpenStockChart = vi.fn();
    await act(async () => {
      root.render(
        <NewsFirehoseTab
          news={items}
          newsStreamStats={{
            wikimediaConnected: true,
            rssCount: 42,
            wikimediaCount: 2,
            hnCount: 7,
            redditCount: 3,
          }}
          translateVi={false}
          onToggleTranslateVi={vi.fn()}
          jumpPayload={null}
          onOpenStockChart={onOpenStockChart}
        />,
      );
    });

    expect(container.textContent).toContain('RSS 42');
    expect(container.textContent).toContain('Wikimedia 2');
    expect(container.textContent).toContain('HN 7');
    expect(container.textContent).toContain('Reddit 3');

    // Clickable VN stock ticker button chip
    const fptChip = container.querySelector<HTMLButtonElement>(
      'button[type="button"][aria-label="Xem biểu đồ mã FPT"]',
    );
    expect(fptChip).not.toBeNull();
    await act(async () => {
      fptChip!.click();
    });
    expect(onOpenStockChart).toHaveBeenCalledWith('FPT');

    // Filter by Reddit stream origin
    const streamSelect = container.querySelector<HTMLSelectElement>('select[aria-label="Loại nguồn"]');
    expect(streamSelect).not.toBeNull();
    await act(async () => {
      streamSelect!.value = 'reddit';
      streamSelect!.dispatchEvent(new Event('change', { bubbles: true }));
    });
    const articles = [...container.querySelectorAll('article')];
    expect(articles).toHaveLength(1);
    expect(articles[0]?.textContent).toContain('Federal Reserve holds interest rates steady');

    // Full RightIntelPanel wiring: clicking ticker chip switches active tab to 'markets' and requests chart
    const onActiveTabChange = vi.fn();
    vi.stubGlobal(
      'fetch',
      vi.fn(async (input: string | URL | Request) => {
        const url = String(input instanceof Request ? input.url : input);
        if (url.includes('/api/vn-stock-chart?symbol=FPT')) {
          return new Response(
            JSON.stringify({
              symbol: 'FPT',
              name: 'CTCP FPT',
              unit: 'nghìn ₫',
              fundamentals: {
                symbol: 'FPT',
                companyName: 'CTCP FPT',
              },
              bars: [
                { time: '2026-12-15', open: 138, high: 141, low: 137.5, close: 140, volume: 3_200_000 },
                { time: '2026-12-16', open: 140, high: 143, low: 139.5, close: 142.5, volume: 4_100_000 },
              ],
              updatedAt: now,
            }),
            { status: 200, headers: { 'Content-Type': 'application/json' } },
          );
        }
        return new Response('{}', { status: 404 });
      }),
    );

    const markets: MarketSnapshot = {
      quotes: [],
      crypto: [],
      fearGreed: null,
      macro: [],
      chartSeries: [
        {
          symbol: 'VN-Index',
          name: 'VN-Index',
          unit: 'pts',
          bars: [
            { time: '2026-12-15', open: 1260, high: 1268, low: 1258, close: 1265 },
            { time: '2026-12-16', open: 1265, high: 1274, low: 1263, close: 1271 },
          ],
          updatedAt: now,
        },
      ],
      updatedAt: now,
    };

    // Preload lazy MarketsMacroTab & InteractiveChartSection chunks so click transition resolves deterministically
    await import('../client/src/components/right-panel/MarketsMacroTab');
    await import('../client/src/components/right-panel/markets/InteractiveChartSection');

    await act(async () => {
      root.render(
        <RightIntelPanel
          fullWidth
          initialTab="news"
          markets={markets}
          predictions={[]}
          news={items}
          vessels={[]}
          geopolitics={[]}
          cyberThreats={[]}
          priceFlashes={{}}
          streamConnected={true}
          onActiveTabChange={onActiveTabChange}
        />,
      );
    });
    // Wait for lazy NewsFirehoseTab chunk
    await act(async () => {
      await new Promise((r) => setTimeout(r, 40));
    });

    const panelFptChip = container.querySelector<HTMLButtonElement>(
      'button[type="button"][aria-label="Xem biểu đồ mã FPT"]',
    );
    expect(panelFptChip).not.toBeNull();
    await act(async () => {
      panelFptChip!.click();
    });
    for (let i = 0; i < 10 && !container.textContent?.includes('CTCP FPT'); i += 1) {
      await act(async () => {
        await new Promise((r) => setTimeout(r, 30));
      });
    }

    expect(onActiveTabChange).toHaveBeenCalledWith('markets');
    expect(container.textContent).toContain('CTCP FPT');
  });
});

describe('Slice 9 — Part C: Optional EIA_API_KEY U.S. Weekly Crude & SPR Inventory Pulse', () => {
  it('returns undefined with 0 network calls when EIA_API_KEY is unset, and parses SAX/SCS mbbl + WoW changeMbbl when configured', async () => {
    vi.stubEnv('EIA_API_KEY', '');
    const fetchSpy = vi.fn();
    vi.stubGlobal('fetch', fetchSpy);

    const unconfigured = await fetchUsCrudeInventoryPulse();
    expect(unconfigured).toBeUndefined();
    expect(fetchSpy).not.toHaveBeenCalled();

    const samplePayload = {
      response: {
        data: [
          { period: '2026-12-11', duoarea: 'NUS', product: 'EPC0', process: 'SAX', series: 'WCESTUS1', value: '421950' },
          { period: '2026-12-11', duoarea: 'NUS', product: 'EPC0', process: 'SCS', series: 'WCSSTUS1', value: '392500' },
          { period: '2026-12-11', duoarea: 'NUS', product: 'EPC0', process: 'SAE', series: 'WCESTP11', value: '814450' },
          { period: '2026-12-04', duoarea: 'NUS', product: 'EPC0', process: 'SAX', series: 'WCESTUS1', value: '425350' },
          { period: '2026-12-04', duoarea: 'NUS', product: 'EPC0', process: 'SCS', series: 'WCSSTUS1', value: '391800' },
          { period: '2026-12-04', duoarea: 'NUS', product: 'EPC0', process: 'SAE', series: 'WCESTP11', value: '817150' },
        ],
      },
    };

    const parsed = parseEiaCrudeInventory(samplePayload, 1_765_960_000_000);
    expect(parsed).toEqual({
      period: '2026-12-11',
      commercialMbbl: 421.95,
      changeMbbl: -3.4,
      sprMbbl: 392.5,
      sprChangeMbbl: 0.7,
      updatedAt: 1_765_960_000_000,
    });

    vi.stubEnv('EIA_API_KEY', 'test-eia-key-123');
    vi.stubGlobal(
      'fetch',
      vi.fn(async (input: string | URL | Request) => {
        const url = String(input instanceof Request ? input.url : input);
        expect(url).toContain('api.eia.gov/v2/petroleum/stoc/wstk/data/');
        expect(url).toContain('api_key=test-eia-key-123');
        return new Response(JSON.stringify(samplePayload), {
          status: 200,
          headers: { 'Content-Type': 'application/json' },
        });
      }),
    );

    const live = await fetchUsCrudeInventoryPulse(1_765_960_000_000);
    expect(live?.commercialMbbl).toBe(421.95);
    expect(live?.changeMbbl).toBe(-3.4);
  });

  it('marks usCrudeInventory as retained on stale MarketSnapshot and renders Tồn kho Dầu thô Mỹ (EIA Tuần) strip in VnFuelSection', async () => {
    const now = Date.parse('2026-12-17T10:00:00Z');
    const snap: MarketSnapshot = {
      quotes: [
        {
          symbol: 'WTI Crude',
          name: 'Dầu thô WTI',
          group: 'commodity',
          price: 70.12,
          changePercent24h: 0.85,
          updatedAt: now,
          source: 'Yahoo',
        },
      ],
      crypto: [],
      fearGreed: null,
      macro: [],
      vnFuel: [
        {
          code: 'RON95_V',
          name: 'Xăng RON 95-V',
          unit: 'đ/lít',
          zone1Vnd: 20880,
          zone2Vnd: 21290,
          changeVnd: -170,
          updatedAt: now,
          source: 'Petrolimex',
        },
      ],
      usCrudeInventory: {
        period: '2026-12-11',
        commercialMbbl: 421.95,
        changeMbbl: -3.4,
        sprMbbl: 392.5,
        sprChangeMbbl: 0.7,
        updatedAt: now,
        retained: false,
      },
      updatedAt: now,
    };

    const retainedSnap = markMarketSnapshotRetained(snap, now);
    expect(retainedSnap.usCrudeInventory?.retained).toBe(true);

    await act(async () => {
      root.render(<VnFuelSection markets={snap} />);
    });

    expect(container.textContent).toContain('Tồn kho Dầu thô Mỹ (EIA Tuần)');
    expect(container.textContent).toContain('2026-12-11');
    expect(container.textContent).toContain('421.95 mbbl');
    expect(container.textContent).toContain('-3.4 mbbl');
    expect(container.textContent).toContain('392.5 mbbl');
  });
});
