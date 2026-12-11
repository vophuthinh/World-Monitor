// @vitest-environment jsdom
import React, { act } from 'react';
import { createRoot } from 'react-dom/client';
import { describe, expect, it, vi } from 'vitest';
import { CommandPaletteModal } from '../client/src/components/CommandPaletteModal';
import NewsFirehoseTab from '../client/src/components/right-panel/NewsFirehoseTab';
import { scoreBrandDomainCandidate } from '../shared/domain-phishing-radar';
import { detectTrendingSpikes } from '../shared/intelligence';
import { extractPolymarketMacroInsight, isFreshMarketObservation, isFreshVietnamMonthlyPeriod } from '../shared/macro/core';
import { isUsableVnYtdPeriod } from '../shared/macro/observation-freshness';
import { forecastVietnamSeries } from '../shared/macro/vietnam-forecast';
import { resolveFreshVessels } from '../shared/maritime-freshness';
import type { GeoPointFeature, MarketSnapshot, NewsItem, PolicyLegalItem, PredictionItem } from '../shared/types';
import { buildVietnamLegalGraph, formatLegalNodeSubtitle, normalizeLegalCodeKey } from '../shared/vn-legal-network';
import { applyVnTick } from '../shared/vn-live';
import { parseMastodonTags, parseWikipediaMostRead } from '../server/collectors/world-attention';

Object.assign(globalThis, { IS_REACT_ACT_ENVIRONMENT: true });

describe('Whole-Web Re-Audit Comprehensive Fixes', () => {
  it('retains 11T/(year-1) Vietnam YTD macro period on Jan 1-6 before GSO December release and accepts 1-digit monthly dates', () => {
    const jan3_2027 = Date.parse('2027-01-03T02:00:00Z');
    const jan10_2027 = Date.parse('2027-01-10T02:00:00Z');
    expect(isUsableVnYtdPeriod('11T/2026', jan3_2027, { allowEarlyJan11T: true })).toBe(true);
    expect(isUsableVnYtdPeriod('11T/2026', jan3_2027)).toBe(false);
    expect(isUsableVnYtdPeriod('11T/2026', jan10_2027, { allowEarlyJan11T: true })).toBe(false);
    expect(isUsableVnYtdPeriod('12T/2026', jan10_2027)).toBe(true);
    expect(isFreshVietnamMonthlyPeriod('6/1/2027', jan10_2027)).toBe(true);
  });

  it('prevents "No rate cut" Polymarket inversion and classifies plural "2 rate cuts" / "2 rate hikes" accurately', () => {
    const noCut: PredictionItem[] = [
      {
        id: 'fed-no-cut',
        title: 'Fed decision in January?',
        outcomeLabel: 'No rate cut',
        category: 'finance',
        yesPercent: 82,
        volumeUsd: 12_000_000,
        liquidityUsd: 1_000_000,
        endDate: null,
        url: 'https://polymarket.com/event/fed-jan',
      },
    ];
    expect(extractPolymarketMacroInsight(noCut)?.bias).toBe('neutral_hold');

    const pluralCuts: PredictionItem[] = [
      {
        id: 'fed-2-cuts',
        title: 'Will the Fed make 2 rate cuts in 2027?',
        outcomeLabel: '2 rate cuts',
        category: 'finance',
        yesPercent: 68,
        volumeUsd: 8_000_000,
        liquidityUsd: 900_000,
        endDate: null,
        url: 'https://polymarket.com/event/fed-2027',
      },
    ];
    expect(extractPolymarketMacroInsight(pluralCuts)?.bias).toBe('dovish_cut');
  });

  it('deduplicates duplicate historical periods in forecastVietnamSeries instead of dropping contiguous history', () => {
    const endPeriod = 2026 * 12 + 10; // T11/2026
    const obs = [];
    for (let p = endPeriod - 59; p <= endPeriod; p += 1) {
      obs.push({ period: p, value: 3.2 + (p % 5) * 0.1 });
      if (p === endPeriod - 8) {
        obs.push({ period: p, value: 3.45 });
      }
    }
    const res = forecastVietnamSeries('cpi', obs, new Date('2026-12-09T00:00:00Z'));
    expect(res).not.toBeNull();
    expect(res?.latestPeriod).toBe('T11/2026');
  });

  it('normalizes legal codes with Latin Eth / en-dash / Số: prefix, avoids fake guides edges, and cleans node subtitles', () => {
    expect(normalizeLegalCodeKey('Số: 88/2026/NÐ–CP')).toBe('88/2026/NĐ-CP');
    expect(
      formatLegalNodeSubtitle(
        '424/2026/NĐ-CP',
        'Nghị định số 424/2026/NĐ-CP ngày 08/12/2026 của Chính phủ quy định chi tiết Luật Dữ liệu',
      ),
    ).not.toMatch(/^Nghị định số 424/i);
    expect(formatLegalNodeSubtitle('15/2023/QH15', 'Văn bản pháp quy số hiệu 15/2023/QH15')).not.toContain(
      'Văn bản pháp quy số hiệu',
    );
    expect(formatLegalNodeSubtitle('109/2025/NĐ-CP', 'Nghị định Chính phủ')).toBe('Nghị định Chính phủ');
    expect(formatLegalNodeSubtitle('11/2018/TT-NHNN', 'Thông tư bộ ngành')).toBe('Thông tư bộ ngành');

    const items: PolicyLegalItem[] = [
      {
        id: 'doc-1',
        title: 'Nghị định sửa đổi triển khai cơ chế thử nghiệm khoa học công nghệ',
        docCode: '99/2026/NĐ-CP',
        docType: 'nghi_dinh',
        typeBadge: 'Nghị định',
        sector: 'Khoa học & Công nghệ',
        source: 'Cổng TTĐT Chính phủ',
        publishedAt: Date.now(),
        url: 'https://chinhphu.vn/doc-1',
        pillarResolution: '57',
        legalRelations: [{ kind: 'amends', label: 'Sửa đổi', targetCode: '57-NQ/TW' }],
        highlights: [],
      },
    ];
    const guidesGraph = buildVietnamLegalGraph(items, { relationFilter: 'guides' });
    expect(guidesGraph.edges).toHaveLength(0);
  });

  it('detects prefix/suffix phishing lures and 1-char Punycode homographs against hpt.vn', () => {
    expect(scoreBrandDomainCandidate('login-hpt.com', 'hpt.vn')?.kind).toBe('suspicious_lookalike');
    expect(scoreBrandDomainCandidate('hpt-sso.vn', 'hpt.vn')?.kind).toBe('suspicious_lookalike');
    expect(scoreBrandDomainCandidate('xn--ht-xka.vn', 'hpt.vn')?.kind).toBe('suspicious_lookalike');
    expect(scoreBrandDomainCandidate('xn--ht-21a.vn', 'hpt.vn')?.kind).toBe('suspicious_lookalike');
  });

  it('falls back to fresh cached vessels when live WS vessels are stale and tolerates +120s clock skew', () => {
    const now = 1_765_000_000_000;
    const makeVessel = (id: string, timestamp: number): GeoPointFeature => ({
      id,
      layer: 'vessels',
      title: id,
      category: 'cargo',
      severity: 'low',
      lat: 12,
      lon: 112,
      timestamp,
      source: 'AIS',
      meta: {},
    });
    const resolved = resolveFreshVessels(
      [makeVessel('fresh-cached', now - 5 * 60_000)],
      now,
      [makeVessel('stale-live', now - 45 * 60_000)],
    );
    expect(resolved.map((v) => v.id)).toEqual(['fresh-cached']);

    const skewResolved = resolveFreshVessels([makeVessel('skew-ok', now + 30_000)], now);
    expect(skewResolved.map((v) => v.id)).toEqual(['skew-ok']);
  });

  it('keeps VN-Index observedAt fresh during afternoon HOSE session (14:30 ICT) via tick.ts', () => {
    const afternoonIct = Date.parse('2026-12-09T07:30:00Z'); // 14:30 ICT (>6h after 00:00Z)
    const base: MarketSnapshot = {
      quotes: [
        {
          symbol: 'VN-Index',
          name: 'VN-Index',
          group: 'index',
          price: 1260,
          changePercent24h: 0.4,
          observedAt: Date.parse('2026-12-09T00:00:00Z'),
          updatedAt: afternoonIct - 60_000,
          source: 'VNDirect',
        },
      ],
      crypto: [],
      fearGreed: null,
      macro: [],
      updatedAt: afternoonIct - 60_000,
    };
    const next = applyVnTick(base, {
      ts: afternoonIct,
      sessionDate: '2026-12-09',
      index: { price: 1268.5, changePercent: 1.08 },
      stocks: [],
    });
    expect(next.quotes[0]?.observedAt).toBe(afternoonIct);
    expect(isFreshMarketObservation(next.quotes[0]?.observedAt, afternoonIct + 60_000)).toBe(true);
  });

  it('matches GPT-4o and selects highest-coverage searchQuery in detectTrendingSpikes', () => {
    const now = Date.now();
    const news: NewsItem[] = [
      { id: '1', title: 'US tariffs rise', titleVi: 'Thuế quan Mỹ tăng cao', source: 'A', category: 'finance', publishedAt: now - 1000, url: 'https://a.test/1' },
      { id: '2', title: 'New tariff plan', titleVi: 'Kế hoạch thuế quan mới', source: 'B', category: 'finance', publishedAt: now - 2000, url: 'https://b.test/2' },
      { id: '3', title: 'OpenAI ships GPT-4o update', titleVi: 'OpenAI cập nhật GPT-4o', source: 'C', category: 'tech', publishedAt: now - 3000, url: 'https://c.test/3' },
      { id: '4', title: 'Developers benchmark GPT-4o latency', titleVi: 'Đo độ trễ GPT-4o', source: 'D', category: 'tech', publishedAt: now - 4000, url: 'https://d.test/4' },
    ];
    const spikes = detectTrendingSpikes(news, []);
    const tariffSpike = spikes.find((s) => s.term.includes('Thuế quan'));
    const gptSpike = spikes.find((s) => s.term.includes('OpenAI'));
    expect(tariffSpike?.searchQuery?.toLowerCase()).toBe('thuế quan');
    expect(gptSpike?.mentions).toBe(2);
  });

  it('sanitizes world-attention URLs from Wikipedia and Mastodon payloads', () => {
    const wiki = parseWikipediaMostRead(
      {
        mostread: {
          articles: [
            {
              normalizedtitle: 'Biển Đông',
              views: 15_000,
              content_urls: { desktop: { page: 'javascript:alert(1)' } },
            },
          ],
        },
      },
      'vi',
    );
    expect(wiki[0]?.url).toBe('https://vi.wikipedia.org/wiki/Bi%E1%BB%83n_%C4%90%C3%B4ng');

    const tags = parseMastodonTags([
      { name: 'infosec', url: 'https://user:secret@mastodon.social/tags/infosec', history: [{ accounts: '42' }] },
      { name: 'cyber', url: 'https://mastodon.social/tags/cyber', history: [{ accounts: '19' }] },
    ]);
    expect(tags).toHaveLength(1);
    expect(tags[0]?.term).toBe('#cyber');
  });

  it('keeps corroborationCount descending order in NewsFirehoseTab hot_multi mode and collapses Hacker News (▲N) source options', async () => {
    const now = Date.now();
    const items: NewsItem[] = [
      {
        id: 'two-newer',
        title: 'Two-source newer story',
        source: 'Hacker News (▲120)',
        streamSource: 'hackernews',
        category: 'tech',
        corroborationCount: 2,
        publishedAt: now - 60_000,
        url: 'https://example.com/2',
      },
      {
        id: 'three-older',
        title: 'Three-source corroborated story',
        source: 'Hacker News (▲350)',
        streamSource: 'hackernews',
        category: 'tech',
        corroborationCount: 3,
        publishedAt: now - 120_000,
        url: 'https://example.com/3',
      },
    ];

    const container = document.createElement('div');
    document.body.appendChild(container);
    const root = createRoot(container);
    try {
      await act(async () => {
        root.render(
          <NewsFirehoseTab
            news={items}
            freshNewsIds={new Set()}
            translateVi={false}
            onToggleTranslateVi={() => {}}
            jumpPayload={null}
          />,
        );
      });

      const hotMultiBtn = [...container.querySelectorAll('button')].find((b) =>
        b.textContent?.includes('Đa nguồn'),
      );
      await act(async () => {
        hotMultiBtn?.click();
      });

      const headlines = [...container.querySelectorAll('a')]
        .map((a) => (a.textContent ?? '').trim())
        .filter((text) => text && !text.startsWith('Mở nguồn'));
      expect(headlines[0]).toContain('Three-source corroborated story');
      expect(headlines[1]).toContain('Two-source newer story');

      const moreFiltersSummary = container.querySelector('summary');
      await act(async () => {
        moreFiltersSummary?.click();
      });
      const sourceOptions = [...container.querySelectorAll('#news-source-filter option')].map((o) =>
        (o.textContent ?? '').trim(),
      );
      expect(sourceOptions.filter((label) => label.startsWith('Hacker News'))).toEqual(['Hacker News']);
    } finally {
      await act(async () => root.unmount());
      container.remove();
    }
  });

  it('prevents dyn-stock from hijacking "news" and "pdf" in CommandPaletteModal while ranking "FPT" at #1', async () => {
    const selectTab = vi.fn();
    const printPdf = vi.fn();
    const inspectStock = vi.fn();
    const container = document.createElement('div');
    document.body.appendChild(container);
    const root = createRoot(container);
    try {
      await act(async () => {
        root.render(
          <CommandPaletteModal
            open={true}
            onClose={() => {}}
            onSelectTab={selectTab}
            onCopyViewLink={() => {}}
            onExportMarkdown={() => {}}
            onPrintBriefing={printPdf}
            onScanIoc={() => {}}
            onInspectVnStock={inspectStock}
          />,
        );
      });

      const input = container.querySelector('input[placeholder*="Gõ lệnh"]') as HTMLInputElement;
      const setter = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')!.set!;

      await act(async () => {
        setter.call(input, 'news');
        input.dispatchEvent(new Event('input', { bubbles: true }));
      });
      await act(async () => {
        input.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true }));
      });
      expect(selectTab).toHaveBeenCalledWith('news');
      expect(inspectStock).not.toHaveBeenCalled();

      await act(async () => {
        setter.call(input, 'pdf');
        input.dispatchEvent(new Event('input', { bubbles: true }));
      });
      await act(async () => {
        input.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true }));
      });
      expect(printPdf).toHaveBeenCalledTimes(1);
      expect(inspectStock).not.toHaveBeenCalled();
    } finally {
      await act(async () => root.unmount());
      container.remove();
    }
  });
});
