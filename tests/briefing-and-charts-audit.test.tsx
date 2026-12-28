// @vitest-environment jsdom
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  buildExecutiveBriefingMarkdown,
  printExecutiveBriefing,
} from '../client/src/lib/briefing-export';
import { KeywordCloudSection } from '../client/src/components/right-panel/KeywordCloudSection';
import { LegalKnowledgeGraphView } from '../client/src/components/right-panel/LegalKnowledgeGraphView';
import {
  MiniSparkline,
  RegimeHistoryTimelineChart,
} from '../client/src/components/right-panel/shared';
import { VnMarketHeatmapSection } from '../client/src/components/right-panel/markets/VnMarketHeatmapSection';
import { InteractiveChartSection } from '../client/src/components/right-panel/markets/InteractiveChartSection';
import { FredSection } from '../client/src/components/right-panel/markets/FredSection';
import { MarketOverviewSection } from '../client/src/components/right-panel/markets/MarketOverviewSection';
import { VietnamEnvSection } from '../client/src/components/right-panel/VietnamEnvSection';
import { SpaceWeatherSection } from '../client/src/components/right-panel/SpaceWeatherSection';
import type {
  BootstrapResponse,
  MarketChartSeries,
  MarketSnapshot,
  PolicyLegalItem,
  RegimeHistoryPoint,
  SpaceWeatherSnapshot,
  VietnamEnvSnapshot,
  Vn30StockQuote,
} from '../shared/types';

const ROOT_DIR = resolve(__dirname, '..');

let container: HTMLDivElement;
let root: Root;

beforeEach(() => {
  Object.assign(globalThis, { IS_REACT_ACT_ENVIRONMENT: true });
  container = document.createElement('div');
  document.body.appendChild(container);
  root = createRoot(container);
});

afterEach(async () => {
  vi.restoreAllMocks();
  await act(async () => root.unmount());
  container.remove();
});

describe('Task 1: briefing-export.ts', () => {
  it('opens print window without noopener/noreferrer and wraps bullets in <ul>', () => {
    vi.useFakeTimers();
    const writtenChunks: string[] = [];
    const fakeWin = {
      document: {
        write: vi.fn((chunk: string) => {
          writtenChunks.push(chunk);
        }),
        close: vi.fn(),
      },
      focus: vi.fn(),
      print: vi.fn(),
    };
    const openSpy = vi
      .spyOn(window, 'open')
      .mockReturnValue(fakeWin as unknown as Window);

    const md = [
      '# BÁO CÁO TỔNG HỢP TRẠM TIN',
      '- Thời điểm trích xuất: **10:00** (GMT+7)',
      '',
      '## 2. Thị trường Tài chính',
      '- **VN-Index**: 1,650 (+0.50%)',
      '- **WTI Crude**: 68.4 USD/bbl (-1.10%)',
      '',
      'Đoạn tóm tắt cuối.',
    ].join('\n');

    printExecutiveBriefing(md);

    expect(openSpy).toHaveBeenCalledWith('', '_blank', 'width=900,height=760');
    const featuresArg = openSpy.mock.calls[0]?.[2] ?? '';
    expect(featuresArg).not.toContain('noopener');
    expect(featuresArg).not.toContain('noreferrer');

    const html = writtenChunks.join('');
    const parsed = new DOMParser().parseFromString(html, 'text/html');
    const uls = [...parsed.body.querySelectorAll('ul')];
    expect(uls.length).toBe(2);
    expect(uls[1]?.querySelectorAll('li')).toHaveLength(2);
    // Zero orphan <li> directly under <body>
    const directBodyLis = [...parsed.body.children].filter((el) => el.tagName === 'LI');
    expect(directBodyLis).toHaveLength(0);

    vi.advanceTimersByTime(300);
    expect(fakeWin.print).toHaveBeenCalledTimes(1);
    vi.useRealTimers();
  });

  it('includes WTI Crude (with WTI fallback) and guards aiSitrep format === daily-v2', () => {
    const now = 1_800_000_000_000;
    const baseData = {
      markets: {
        quotes: [
          { symbol: 'VN-Index', name: 'VN-Index', group: 'index', price: 1650, changePercent24h: 0.5, updatedAt: now, source: 'HOSE' },
          { symbol: 'WTI Crude', name: 'Dầu thô WTI', group: 'commodity', price: 68.45, unit: 'USD/bbl', changePercent24h: -1.2, updatedAt: now, source: 'Yahoo' },
        ],
        crypto: [],
        fearGreed: null,
        macro: [],
        updatedAt: now,
      },
      news: [],
      aiSitrep: {
        format: 'daily-v2' as const,
        headline: 'Điểm nóng Biển Đông và tỷ giá',
        bullets: [{ tag: 'VĨ MÔ', text: 'Thanh khoản ổn định' }],
        provider: 'deterministic' as const,
        model: 'det',
        latencyMs: 1,
        generatedAt: now,
      },
    } as unknown as BootstrapResponse;

    const md = buildExecutiveBriefingMarkdown(baseData, now);
    expect(md).toContain('**WTI Crude**: 68.45 USD/bbl (-1.20%)');
    expect(md).toContain('Điểm nóng Biển Đông và tỷ giá');

    // Fallback to 'WTI' and undefined aiSitrep.format
    const fallbackData = {
      ...baseData,
      markets: {
        ...baseData.markets,
        quotes: [
          { symbol: 'WTI', name: 'Dầu WTI', group: 'commodity', price: 67.1, unit: 'USD/bbl', changePercent24h: 0.4, updatedAt: now, source: 'Yahoo' },
        ],
      },
      aiSitrep: {
        headline: 'Bản tin không gắn trường format',
        bullets: [{ tag: 'TIN', text: 'Ổn định' }],
        provider: 'deterministic' as const,
        model: 'det',
        latencyMs: 1,
        generatedAt: now,
      },
    } as unknown as BootstrapResponse;
    const mdFallback = buildExecutiveBriefingMarkdown(fallbackData, now);
    expect(mdFallback).toContain('**WTI**: 67.1 USD/bbl (+0.40%)');
    expect(mdFallback).toContain('Bản tin không gắn trường format');

    // Legacy / unrecognized format should be excluded
    const staleFormatData = {
      ...baseData,
      aiSitrep: {
        ...baseData.aiSitrep!,
        format: 'legacy-v1' as unknown as 'daily-v2',
      },
    } as BootstrapResponse;
    const mdNoStale = buildExecutiveBriefingMarkdown(staleFormatData, now);
    expect(mdNoStale).not.toContain('Điểm nóng Biển Đông và tỷ giá');
  });
});

describe('Task 2: index.html, index.css & KeywordCloudSection', () => {
  it('removes unused preconnect/dns-prefetch links from client/index.html', () => {
    const html = readFileSync(resolve(ROOT_DIR, 'client/index.html'), 'utf8');
    expect(html).not.toContain('basemaps.cartocdn.com');
    expect(html).not.toContain('tilecache.rainviewer.com');
  });

  it('configures pointer cursors, 5.5rem list rail, differentiated light-mode cyan/yellow, and warm dark-mode policy amber in index.css', () => {
    const css = readFileSync(resolve(ROOT_DIR, 'client/src/index.css'), 'utf8');
    expect(css).toMatch(/button:not\(:disabled\)[\s\S]*?cursor:\s*pointer/);
    expect(css).toContain('grid-template-columns: 5.5rem minmax(0, 72rem);');
    expect(css).toContain('--color-cyan-100: #164e63; --color-cyan-200: #164e63; --color-cyan-300: #0c6e87; --color-cyan-400: #0c6e87;');
    expect(css).toContain('--color-yellow-300: #946107; --color-yellow-400: #946107;');
    expect(css).toContain('rgba(245, 158, 11, 0.16)');
    expect(css).toMatch(/\.kw-chip\[data-kind="policy"\][\s\S]*?--kw-text: #fcd34d;/);
  });

  it('does not force system-ui font on KeywordCloudSection chips so Be Vietnam Pro renders Vietnamese cleanly', async () => {
    await act(async () => {
      root.render(
        <KeywordCloudSection
          words={[
            { term: 'Nghị quyết 57', docs: 6, sources: 4, weight: 1, kind: 'policy', target: 'policy' },
            { term: 'Biển Đông', docs: 4, sources: 3, weight: 0.6, kind: 'news', target: 'news' },
          ]}
          onPick={vi.fn()}
        />,
      );
    });
    const chip = container.querySelector('button.kw-chip') as HTMLButtonElement | null;
    expect(chip).not.toBeNull();
    expect(chip!.className).not.toContain('system-ui');
    expect(chip!.style.getPropertyValue('--kw-size')).toBe('26px');
    const css = readFileSync(resolve(ROOT_DIR, 'client/src/index.css'), 'utf8');
    expect(css).toContain('clamp(12px, calc(var(--kw-size, 14px) * 0.72), 26px)');
  });
});

describe('Task 3: Light Mode Contrast & Font Fixes (LegalKnowledgeGraphView, shared, VnMarketHeatmapSection)', () => {
  it('uses theme-adapting CSS variables and var(--font-sans)/var(--font-mono) in LegalKnowledgeGraphView', async () => {
    const now = Date.now();
    const items: PolicyLegalItem[] = [
      {
        id: 'doc-1',
        title: 'Nghị định sửa đổi Luật Đất đai 2024',
        docCode: '88/2026/NĐ-CP',
        docType: 'nghi_dinh',
        typeBadge: 'NGHỊ ĐỊNH',
        sector: 'Đất đai',
        source: 'Chính phủ',
        publishedAt: now,
        url: 'https://chinhphu.vn/88',
        highlights: [],
        legalRelations: [
          { kind: 'amends', label: 'Sửa đổi', targetCode: '31/2024/QH15' },
        ],
      },
      {
        id: 'doc-2',
        title: 'Luật Đất đai số 31/2024/QH15',
        docCode: '31/2024/QH15',
        docType: 'luat_qh',
        typeBadge: 'LUẬT',
        sector: 'Đất đai',
        source: 'Quốc hội',
        publishedAt: now - 86_400_000,
        url: 'https://chinhphu.vn/31',
        highlights: [],
      },
    ];

    await act(async () => {
      root.render(
        <LegalKnowledgeGraphView
          items={items}
          onDemandPolicyAi={{}}
          policyAiLoadingIds={new Set()}
          policyAiErrors={{}}
          onRequestAiSummary={vi.fn()}
        />,
      );
    });

    const svg = container.querySelector('svg[role="group"]');
    expect(svg).not.toBeNull();
    const svgHtml = svg!.outerHTML;

    // No hardcoded dark-mode pastel edge strokes or JetBrains Mono fallback
    expect(svgHtml).not.toMatch(/#fbbf24|#34d399|#38bdf8|#c084fc|#fb7185/);
    expect(svgHtml).toContain('var(--color-sky-400)');
    expect(svgHtml).not.toContain('JetBrains Mono, monospace');
    expect(svgHtml).toContain('var(--font-sans)');
    expect(svgHtml).toContain('var(--font-mono)');
    // Selected node fill mixes against var(--bg-elevated) for Light Mode contrast
    expect(svgHtml).not.toContain('rgba(8, 145, 178, 0.26)');
    expect(svgHtml).toContain('var(--bg-elevated)');
  });

  it('uses theme-adapting CSS variables in MiniSparkline and RegimeHistoryTimelineChart', async () => {
    const history: RegimeHistoryPoint[] = [
      {
        date: '2026-12-01',
        compassScore: 50,
        vnMacroScore: 58,
        stance: 'cautious',
        equitiesWeightPct: 35,
        scoringVersion: 1,
      },
      {
        date: '2026-12-02',
        compassScore: 62,
        vnMacroScore: 64,
        stance: 'cautious',
        equitiesWeightPct: 50,
        scoringVersion: 2,
      },
    ];

    await act(async () => {
      root.render(
        <div>
          <MiniSparkline values={[10, 12, 15]} positive={true} />
          <MiniSparkline values={[15, 12, 9]} positive={false} />
          <RegimeHistoryTimelineChart history={history} />
        </div>,
      );
    });

    const html = container.innerHTML;
    expect(html).not.toContain('#34d399');
    expect(html).not.toContain('#fb7185');
    expect(html).not.toContain('#fbbf24');
    expect(html).not.toContain('#38bdf8');
    expect(html).toContain('var(--color-emerald-400)');
    expect(html).toContain('var(--color-rose-400)');
    expect(html).toContain('var(--color-amber-400)');
    expect(html).toContain('var(--color-sky-400)');
    expect(html).toContain('text-slate-500');
    expect(html).not.toContain('text-slate-700');
  });

  it('renders VnMarketHeatmapSection tiles with theme-aware washes, opacity-85 sub-text, and cyan ring hover', async () => {
    const now = Date.now();
    const vn30: Vn30StockQuote[] = [
      { symbol: 'FPT', name: 'FPT', sector: 'Tech', priceThousandVnd: 135, changePercent: 6.8, volume: 3_000_000, sparkline: [], updatedAt: now },
      { symbol: 'VCB', name: 'VCB', sector: 'Bank', priceThousandVnd: 92, changePercent: 2.1, volume: 2_500_000, sparkline: [], updatedAt: now },
      { symbol: 'HPG', name: 'HPG', sector: 'Steel', priceThousandVnd: 27, changePercent: -1.8, volume: 8_000_000, sparkline: [], updatedAt: now },
      { symbol: 'SSI', name: 'SSI', sector: 'Sec', priceThousandVnd: 34, changePercent: -6.8, volume: 5_000_000, sparkline: [], updatedAt: now },
    ];

    await act(async () => {
      root.render(<VnMarketHeatmapSection vn30={vn30} onPickSymbol={vi.fn()} />);
    });

    const group = container.querySelector('[role="group"]')!;
    const tileButtons = [...group.querySelectorAll('button')];
    expect(tileButtons).toHaveLength(4);
    const groupHtml = group.innerHTML;
    expect(groupHtml).not.toContain('hover:brightness-125');
    expect(groupHtml).toContain('hover:ring-1');
    expect(groupHtml).toContain('opacity-85');
    expect(groupHtml).not.toMatch(/text-(?:emerald|rose|purple|cyan)-200/);

    const src = readFileSync(
      resolve(ROOT_DIR, 'client/src/components/right-panel/markets/VnMarketHeatmapSection.tsx'),
      'utf8',
    );
    expect(src).not.toContain("isTiny ? 'text-[11px]' : 'text-[11px]'");
    expect(src).not.toContain("isCompact ? 'text-[11px]' : 'text-[11px]'");
  });
});

describe('Task 4: InteractiveChartSection, FredSection, MarketOverviewSection, VietnamEnvSection & SpaceWeatherSection', () => {
  it('keeps InteractiveChartSection mounted when custom stock returns < 2 bars and sets aria-pressed on timeframe & mode buttons', async () => {
    const bars = Array.from({ length: 20 }, (_, i) => ({
      time: `2026-11-${String(i + 1).padStart(2, '0')}`,
      open: 1200 + i,
      high: 1210 + i,
      low: 1195 + i,
      close: 1205 + i,
      volume: 100_000,
    }));
    const series: MarketChartSeries[] = [
      { symbol: 'VN-Index', name: 'VN-Index', unit: 'điểm', bars, updatedAt: Date.now() },
    ];

    vi.spyOn(globalThis, 'fetch').mockResolvedValue({
      ok: true,
      json: async () => ({
        symbol: 'XYZ',
        name: 'XYZ Corp',
        bars: [{ time: '2026-11-20', open: 10, high: 10, low: 10, close: 10 }],
        updatedAt: Date.now(),
      }),
    } as Response);

    await act(async () => {
      root.render(<InteractiveChartSection chartSeries={series} />);
    });

    const tf6Button = [...container.querySelectorAll('button')].find((b) => b.textContent === '6T');
    const tf3Button = [...container.querySelectorAll('button')].find((b) => b.textContent === '3T');
    const modePriceBtn = [...container.querySelectorAll('button')].find((b) => b.textContent === 'Nến + MA');
    const modeMacdBtn = [...container.querySelectorAll('button')].find((b) => b.textContent === 'MACD');
    const modeDdBtn = [...container.querySelectorAll('button')].find((b) => b.textContent === 'Drawdown %');

    expect(tf6Button?.getAttribute('aria-pressed')).toBe('true');
    expect(tf3Button?.getAttribute('aria-pressed')).toBe('false');
    expect(modePriceBtn?.getAttribute('aria-pressed')).toBe('true');
    expect(modeMacdBtn?.getAttribute('aria-pressed')).toBe('false');
    expect(modeDdBtn?.getAttribute('aria-pressed')).toBe('false');

    const input = container.querySelector('#vn-stock-ticker-input') as HTMLInputElement;
    const form = input.closest('form')!;
    await act(async () => {
      const setter = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')?.set;
      setter?.call(input, 'XYZ');
      input.dispatchEvent(new Event('input', { bubbles: true }));
    });
    await act(async () => {
      form.dispatchEvent(new Event('submit', { bubbles: true, cancelable: true }));
    });

    // Chart section MUST remain mounted on VN-Index and display a friendly Vietnamese error
    expect(container.querySelector('section')).not.toBeNull();
    expect(container.textContent).toContain('1,224 điểm');
    expect(container.textContent).toMatch(/XYZ.*(chưa có đủ dữ liệu|Không tải được)/i);
  });

  it('returns null from FredSection when filtered displayed observations are empty', async () => {
    const markets: MarketSnapshot = {
      quotes: [],
      crypto: [],
      fearGreed: null,
      macro: [],
      updatedAt: Date.now(),
      fred: [
        {
          id: 'CPIAUCSL',
          label: 'CPI Mỹ',
          subtitle: 'YoY',
          value: 2.7,
          change: -0.1,
          unit: '%',
          date: '2026-11-01',
          pillar: 'inflation',
          fetchedAt: Date.now(),
          sparkline: [2.8, 2.7],
        },
      ],
    };

    await act(async () => {
      root.render(<FredSection markets={markets} />);
    });
    expect(container.innerHTML).toBe('');
  });

  it('smooth-scrolls MarketOverviewSection anchor links without clobbering window.location.hash', async () => {
    window.location.hash = '#tab=markets';
    const targetAnalysis = document.createElement('div');
    targetAnalysis.id = 'market-analysis';
    targetAnalysis.scrollIntoView = vi.fn();
    const targetDetails = document.createElement('div');
    targetDetails.id = 'market-details';
    targetDetails.scrollIntoView = vi.fn();
    document.body.append(targetAnalysis, targetDetails);

    try {
      await act(async () => {
        root.render(
          <MarketOverviewSection
            now={Date.now()}
            priceFlashes={{}}
            markets={{ quotes: [], crypto: [], fearGreed: null, macro: [], updatedAt: Date.now() }}
          />,
        );
      });

      const analysisLink = container.querySelector('a[href="#market-analysis"]') as HTMLAnchorElement;
      const detailsLink = container.querySelector('a[href="#market-details"]') as HTMLAnchorElement;

      const ev1 = new MouseEvent('click', { bubbles: true, cancelable: true });
      analysisLink.dispatchEvent(ev1);
      expect(ev1.defaultPrevented).toBe(true);
      expect(targetAnalysis.scrollIntoView).toHaveBeenCalledWith({ behavior: 'smooth' });

      const ev2 = new MouseEvent('click', { bubbles: true, cancelable: true });
      detailsLink.dispatchEvent(ev2);
      expect(ev2.defaultPrevented).toBe(true);
      expect(targetDetails.scrollIntoView).toHaveBeenCalledWith({ behavior: 'smooth' });
      expect(window.location.hash).toBe('#tab=markets');
    } finally {
      targetAnalysis.remove();
      targetDetails.remove();
    }
  });

  it('removes stale map references from VietnamEnvSection and SpaceWeatherSection', async () => {
    const now = Date.now();
    const vietnamEnv: VietnamEnvSnapshot = {
      updatedAt: now,
      maxSeaGustKmh: 18,
      locations: [
        {
          id: 'vn-hanoi',
          name: 'Hà Nội',
          region: 'mainland',
          lat: 21.02,
          lon: 105.85,
          tempC: 24,
          precipMm: 0,
          windKmh: 10,
          windGustKmh: 16,
          beaufortScale: 2,
          weatherCode: 1,
          weatherLabel: 'Quang mây',
          stormWarning: false,
        },
      ],
    };

    const spaceWeather: SpaceWeatherSnapshot = {
      kpCurrent: 2.0,
      kpMax24h: 2.7,
      kpHistory24h: [],
      gScale: 0,
      rScale: 0,
      sScale: 0,
      observedAt: now,
      updatedAt: now,
    };

    await act(async () => {
      root.render(
        <div>
          <VietnamEnvSection vietnamEnv={vietnamEnv} />
          <SpaceWeatherSection spaceWeather={spaceWeather} gpsOutagesCount={4} />
        </div>,
      );
    });

    expect(container.textContent).not.toContain('phóng bản đồ');
    expect(container.textContent).not.toContain('trên bản đồ');
    expect(container.textContent).toMatch(/4.*(khu vực|điểm).*ghi nhận/i);
  });
});
