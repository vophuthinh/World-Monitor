// @vitest-environment jsdom
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { RightIntelPanel } from '../client/src/components/RightIntelPanel';
import { LiveIntelTab } from '../client/src/components/right-panel/LiveIntelTab';
import NewsFirehoseTab from '../client/src/components/right-panel/NewsFirehoseTab';
import { VnFuelSection } from '../client/src/components/right-panel/markets/VnFuelSection';
import { SnapshotStore } from '../server/cache/snapshot-store';
import {
  fetchUsCrudeInventoryPulse,
  parseEiaCrudeInventory,
} from '../server/collectors/markets/eia-energy';
import { markMarketSnapshotRetained } from '../server/collectors/markets-crypto';
import {
  fetchWorldAttention,
  parseBlueskyTrends,
} from '../server/collectors/world-attention';
import { buildProductionRuntime } from '../server/index';
import { resetHostGuard } from '../server/lib/http';
import { RealtimeHub } from '../server/realtime/hub';
import {
  BLUESKY_CURATED_ACTORS,
  UnifiedNewsStreamService,
  fetchBlueskyOsintNews,
  normalizeBlueskyAuthorFeed,
} from '../server/realtime/news-stream';
import type { MarketSnapshot, NewsItem } from '../shared/types';

let container: HTMLDivElement;
let root: Root;
const tempDirs: string[] = [];

function makeTempDir(): string {
  const dir = mkdtempSync(join(tmpdir(), 'wm-slice9-'));
  tempDirs.push(dir);
  return dir;
}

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
  while (tempDirs.length > 0) {
    const dir = tempDirs.pop();
    if (dir) rmSync(dir, { recursive: true, force: true });
  }
});

describe('Slice 9 — Part A.1: Bluesky Public AppView Trending Topics in world-attention', () => {
  it('normalizes Bluesky getTrends payload, sanitizes relative/malicious links, and formats postCount notes', () => {
    const items = parseBlueskyTrends({
      trends: [
        {
          topic: 'ba77f5f17f19',
          displayName: '  Burnham to cut public spending  ',
          description: 'Andy Burnham warns of tough decisions, with social care and AI reform expected.',
          link: '/profile/did:plc:qrz3lhbyuxbeilrc6nekdqme/feed/ba77f5f17f19',
          startedAt: '2026-12-16T08:20:00Z',
          postCount: 1850,
          status: 'hot',
          category: 'politics',
        },
        {
          topic: 'ai-chip-export',
          displayName: 'Semiconductor export rules',
          link: 'https://bsky.app/profile/did:plc:abc/feed/ai-chip-export',
          postCount: 620,
        },
        {
          topic: 'bad-scheme',
          displayName: 'Malicious trend',
          link: 'javascript:alert(1)',
          postCount: 9999,
        },
        {
          topic: 'bad-creds',
          displayName: 'Credentialed URL',
          link: 'https://user:secret@bsky.app/feed/1',
          postCount: 500,
        },
      ],
    });

    expect(items).toHaveLength(2);
    expect(items[0]).toMatchObject({
      id: 'bluesky:ba77f5f17f19',
      term: 'Burnham to cut public spending',
      source: 'bluesky',
      score: 1,
      url: 'https://bsky.app/profile/did:plc:qrz3lhbyuxbeilrc6nekdqme/feed/ba77f5f17f19',
    });
    expect(items[0]?.note).toContain('1.850');
    expect(items[0]?.note).toContain('Andy Burnham');

    expect(items[1]).toMatchObject({
      id: 'bluesky:ai-chip-export',
      term: 'Semiconductor export rules',
      source: 'bluesky',
      url: 'https://bsky.app/profile/did:plc:abc/feed/ai-chip-export',
    });
    expect(items[1]!.score).toBeGreaterThan(0);
    expect(items[1]!.score).toBeLessThan(1);
  });

  it('fetches Bluesky trends in fetchWorldAttention and retains previous Bluesky items when auxiliary endpoint fails', async () => {
    const fetchMock = vi.fn(async (input: string | URL | Request) => {
      const url = String(input instanceof Request ? input.url : input);
      if (url.includes('public.api.bsky.app/xrpc/app.bsky.unspecced.getTrends')) {
        return new Response(
          JSON.stringify({
            trends: [
              {
                topic: 'fed-rates',
                displayName: 'Federal Reserve outlook',
                link: '/profile/did:plc:xyz/feed/fed-rates',
                postCount: 2400,
              },
            ],
          }),
          { status: 200, headers: { 'Content-Type': 'application/json' } },
        );
      }
      return new Response('unavailable', { status: 503 });
    });
    vi.stubGlobal('fetch', fetchMock);

    const snap1 = await fetchWorldAttention(null);
    expect(snap1.items.some((i) => i.source === 'bluesky' && i.term === 'Federal Reserve outlook')).toBe(
      true,
    );

    // Next cycle: Bluesky fails, Mastodon succeeds -> previous Bluesky items are retained
    vi.stubGlobal(
      'fetch',
      vi.fn(async (input: string | URL | Request) => {
        const url = String(input instanceof Request ? input.url : input);
        if (url.includes('mastodon.social')) {
          return new Response(
            JSON.stringify([
              {
                name: 'cybersecurity',
                url: 'https://mastodon.social/tags/cybersecurity',
                history: [{ accounts: '85' }],
              },
            ]),
            { status: 200, headers: { 'Content-Type': 'application/json' } },
          );
        }
        return new Response('rate limited', { status: 429 });
      }),
    );

    const snap2 = await fetchWorldAttention(snap1);
    expect(snap2.items.some((i) => i.source === 'mastodon' && i.term === '#cybersecurity')).toBe(true);
    expect(snap2.items.some((i) => i.source === 'bluesky' && i.term === 'Federal Reserve outlook')).toBe(
      true,
    );
  });

  it('renders Bluesky chip & legend pill in LiveIntelTab KeywordCloudSection and registers updated collector label', async () => {
    const now = Date.parse('2026-12-17T10:00:00Z');
    await act(async () => {
      root.render(
        <LiveIntelTab
          predictions={[]}
          news={[]}
          worldAttention={{
            updatedAt: now,
            items: [
              {
                id: 'bluesky:t1',
                term: 'Burnham to cut public spending',
                source: 'bluesky',
                score: 1,
                url: 'https://bsky.app/profile/did:plc:qrz3lhbyuxbeilrc6nekdqme/feed/ba77f5f17f19',
                note: '1.850 bài đăng',
              },
            ],
          }}
          vessels={[]}
          geopolitics={[]}
          cyberThreats={[]}
          predictionFlashes={{}}
          streamConnected={false}
          translateVi={true}
          onJumpToTechCyber={vi.fn()}
          onJumpToNews={vi.fn()}
        />,
      );
    });

    const chip = container.querySelector('#intel-cloud button.kw-chip[data-kind="bluesky"]');
    expect(chip).not.toBeNull();
    expect(chip?.textContent).toContain('Burnham to cut public spending');
    const legend = container.querySelector('#intel-cloud .kw-legend-pill[data-kind="bluesky"]');
    expect(legend?.textContent).toBe('Bluesky');

    const runtime = buildProductionRuntime(makeTempDir());
    const health = runtime.store.getAllHealth(now);
    const wa = health.find((h) => h.id === 'world-attention');
    expect(wa?.label).toBe('World Attention (Wikipedia · GDELT · Mastodon · Bluesky · 30p)');
  });
});

describe('Slice 9 — Part A.2: Keyless Bluesky Author Feeds in UnifiedNewsStreamService', () => {
  it('normalizes Bluesky author feed posts: prefers embed.external.title >= 15 chars, falls back to clamped record.text, skips < 20 chars, and resolves safe URLs', () => {
    expect(BLUESKY_CURATED_ACTORS).toEqual([
      'reuters.com',
      'apnews.com',
      'bloomberg.com',
      'ft.com',
      'bellingcat.com',
      'simonwillison.net',
    ]);

    const items = normalizeBlueskyAuthorFeed({
      feed: [
        // 1. Prefer embed.external.title (>= 15 chars) & embed.external.uri
        {
          post: {
            uri: 'at://did:plc:reuters/app.bsky.feed.post/3n4u4rxzxxn2p',
            author: { handle: 'reuters.com', displayName: 'Reuters' },
            record: {
              text: 'Short intro',
              createdAt: '2026-12-17T08:00:00Z',
            },
            embed: {
              external: {
                uri: 'https://www.reuters.com/world/asia-pacific/south-china-sea-patrols-2026-12-17/',
                title: 'South China Sea naval patrols intensify near disputed shoal',
              },
            },
          },
        },
        // 2. Fallback to first sentence/line of record.text & bsky.app post permalink when embed is absent or external title < 15 chars
        {
          post: {
            uri: 'at://did:plc:bellingcat/app.bsky.feed.post/3n4u5abc999zz',
            author: { handle: 'bellingcat.com', displayName: 'Bellingcat' },
            record: {
              text: `${'Satellite imagery confirms new radar installation in Taiwan Strait '.repeat(4)}\nSecond line ignored.`,
              createdAt: '2026-12-17T08:30:00Z',
            },
            embed: {
              external: {
                uri: 'javascript:alert(1)',
                title: 'Too short',
              },
            },
          },
        },
        // 3. Skip posts < 20 chars when no >= 15 char external title exists
        {
          post: {
            uri: 'at://did:plc:ft/app.bsky.feed.post/3n4u5short111',
            author: { handle: 'ft.com', displayName: 'Financial Times' },
            record: {
              text: 'Brief update!',
              createdAt: '2026-12-17T08:45:00Z',
            },
          },
        },
      ],
    });

    expect(items).toHaveLength(2);
    expect(items[0]).toMatchObject({
      id: 'bluesky:reuters.com:3n4u4rxzxxn2p',
      title: 'South China Sea naval patrols intensify near disputed shoal',
      source: 'Bluesky · Reuters',
      streamSource: 'bluesky',
      url: 'https://www.reuters.com/world/asia-pacific/south-china-sea-patrols-2026-12-17/',
      publishedAt: Date.parse('2026-12-17T08:00:00Z'),
    });

    expect(items[1]?.id).toBe('bluesky:bellingcat.com:3n4u5abc999zz');
    expect(items[1]?.streamSource).toBe('bluesky');
    expect(items[1]?.url).toBe('https://bsky.app/profile/bellingcat.com/post/3n4u5abc999zz');
    expect(items[1]!.title.length).toBeLessThanOrEqual(185);
    expect(items[1]?.title).not.toContain('Second line ignored');
  });

  it('isolates per-actor failures in fetchBlueskyOsintNews and counts blueskyCount in UnifiedNewsStreamService.getStats()', async () => {
    const now = Date.now();
    vi.stubGlobal(
      'fetch',
      vi.fn(async (input: string | URL | Request) => {
        const url = String(input instanceof Request ? input.url : input);
        if (url.includes('getAuthorFeed') && url.includes('actor=reuters.com')) {
          return new Response(
            JSON.stringify({
              feed: [
                {
                  post: {
                    uri: 'at://did:plc:reuters/app.bsky.feed.post/3n4live111',
                    author: { handle: 'reuters.com', displayName: 'Reuters' },
                    record: {
                      text: 'Federal Reserve signals cautious interest rate stance amid inflation data',
                      createdAt: new Date(now - 60_000).toISOString(),
                    },
                  },
                },
              ],
            }),
            { status: 200, headers: { 'Content-Type': 'application/json' } },
          );
        }
        return new Response('upstream error', { status: 502 });
      }),
    );

    const fetched = await fetchBlueskyOsintNews();
    expect(fetched).toHaveLength(1);
    expect(fetched[0]?.streamSource).toBe('bluesky');

    const store = new SnapshotStore(makeTempDir());
    const hub = new RealtimeHub();
    const service = new UnifiedNewsStreamService(hub, store);
    const added = service.ingestBatchItems(fetched, false);
    expect(added).toHaveLength(1);
    expect(service.getStats().blueskyCount).toBe(1);
  });
});

describe('Slice 9 — Part B: NewsFirehoseTab Full Stream Telemetry & Clickable VN Ticker Chips', () => {
  it('renders RSS, Wikimedia, HN, Bluesky, Reddit telemetry badges when > 0, filters by Bluesky stream origin, and jumps to Markets stock chart on ticker chip click', async () => {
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
        source: 'Bluesky · Reuters',
        category: 'osint_live',
        streamSource: 'bluesky',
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
            blueskyCount: 5,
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
    expect(container.textContent).toContain('Bluesky 5');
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

    // Filter by Bluesky stream origin
    const streamSelect = container.querySelector<HTMLSelectElement>('select[aria-label="Loại luồng"]');
    expect(streamSelect).not.toBeNull();
    await act(async () => {
      streamSelect!.value = 'bluesky';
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
