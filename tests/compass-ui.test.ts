import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it } from 'vitest';
import { InvestmentCompassSection } from '../client/src/components/right-panel/InvestmentCompassSection';
import { RegimeHistoryTimelineChart } from '../client/src/components/right-panel/shared';
import { MarketOverviewSection } from '../client/src/components/right-panel/markets/MarketOverviewSection';

describe('risk appetite presentation', () => {
  it('shows signals but no portfolio weights or untested asset lists', () => {
    const history = [26, 27].map((day) => ({ date: `2026-11-${day}`, compassScore: 55, vnIndexPrice: 1650, stance: 'cautious' as const, equitiesWeightPct: 31 }));
    const html = renderToStaticMarkup(createElement(InvestmentCompassSection, {
      investmentCompass: {
        riskAppetiteScore: 55, stance: 'cautious', stanceLabel: 'THẬN TRỌNG', summary: 'Tóm tắt',
        allocations: [{ id: 'equities', label: 'Cổ phiếu chất lượng', weightPct: 31, note: 'n', colorHex: '#000' }],
        favoredAssets: ['Nhóm A'], watchAssets: ['Nhóm B'], avoidAssets: ['Nhóm C'],
        signals: [{ id: 's', label: 'Tín hiệu A', category: 'liquidity', valueDisplay: '1', subtext: 'x', signalBadge: 'B', tone: 'neutral' }],
      },
      regimeHistory: history,
    })) + renderToStaticMarkup(createElement(RegimeHistoryTimelineChart, { history }));

    expect(html).toContain('Tín hiệu A');
    expect(html).toContain('VN-Index 1,650');
    expect(html).not.toMatch(/TỶ TRỌNG|Cổ phiếu chất lượng|31%|CP 31|Nhóm [ABC]|NHÓM/);
  });
});

describe('markets tab layout', () => {
  it('shows key prices, unavailable data and stale source observations honestly', () => {
    const now = 1_800_000_000_000;
    const html = renderToStaticMarkup(createElement(MarketOverviewSection, {
      now,
      priceFlashes: {},
      markets: {
        quotes: [
          { symbol: 'VN-Index', name: 'VN', group: 'index', price: 1659.55, changePercent24h: 0.59, observedAt: now, updatedAt: now, source: 'HOSE' },
          { symbol: 'USD/VND', name: 'USD', group: 'fx', price: 26073, changePercent24h: null, updatedAt: now, source: 'Yahoo' },
        ],
        crypto: [], fearGreed: null, macro: [], updatedAt: now,
      },
    }));
    expect(html).toContain('1,659.55');
    expect(html).toContain('+0.59%');
    expect(html).toContain('26,073');
    expect(html).toContain('Không rõ thời điểm');
    expect(html).toContain('Dữ liệu cũ hoặc chưa rõ');
    expect(html).toContain('Chưa có dữ liệu');
    expect(html).toContain('href="#market-details"');
  });

  it('labels a weekend close as the last session, not as stale, unless the fetch failed', () => {
    const now = 1_800_000_000_000;
    const render = (retained: boolean, ageMs: number) => renderToStaticMarkup(createElement(MarketOverviewSection, {
      now,
      priceFlashes: {},
      markets: {
        quotes: [{ symbol: 'S&P 500', name: 'S&P', group: 'index', price: 7297, changePercent24h: -1, observedAt: now - ageMs, updatedAt: now, source: 'Yahoo', retained }],
        crypto: [], fearGreed: null, macro: [], updatedAt: now,
      },
    }));
    const weekend = render(false, 30 * 3_600_000);
    expect(weekend).toContain('Giá phiên gần nhất');
    expect(weekend).not.toContain('Dữ liệu cũ');
    expect(render(true, 30 * 3_600_000)).toContain('Dữ liệu cũ');
    expect(render(false, 8 * 86_400_000)).toContain('Dữ liệu cũ');
  });

  it('keeps overnight domestic gold and daily FX quiet, and shows a daily VN-Index bar as a date', () => {
    const now = Date.UTC(2026, 11, 5, 14);
    const html = renderToStaticMarkup(createElement(MarketOverviewSection, {
      now,
      priceFlashes: {},
      markets: {
        quotes: [
          { symbol: 'VN-Index', name: 'VN', group: 'index', price: 1659, changePercent24h: 0, observedAt: Date.UTC(2026, 11, 4), updatedAt: now, source: 'HOSE' },
          { symbol: 'USD/VND', name: 'USD', group: 'fx', price: 26075, changePercent24h: null, observedAt: now - 12 * 3_600_000, updatedAt: now, source: 'ER' },
        ],
        vnGold: [{ code: 'SJC', name: 'SJC', buyPerLuongMillionVnd: 135, sellPerLuongMillionVnd: 137, spreadMillionVnd: 2,
          changeBuyPercent: 0, changeSellPercent: 1.09, observedAt: now - 30 * 3_600_000, updatedAt: now, source: 'x' }],
        crypto: [], fearGreed: null, macro: [], updatedAt: now,
      },
    }));
    expect(html).toContain('Tỷ giá công bố gần nhất');
    expect(html).toContain('Giá niêm yết gần nhất');
    expect(html).toContain('+1.09%');
    expect(html).toContain('theo Mi Hồng');
    expect(html).toContain('4/12/2026');
    expect(html).not.toContain('07:00:00');
    expect(html).not.toContain('Dữ liệu cũ');
  });

  it('folds the reference sections below the two key panels, closed by default', async () => {
    const { default: MarketsMacroTab } = await import('../client/src/components/right-panel/MarketsMacroTab');
    const html = renderToStaticMarkup(createElement(MarketsMacroTab, {
      markets: { quotes: [], crypto: [], fearGreed: null, macro: [], updatedAt: 1,
        vn30: [{ symbol: 'FPT', name: 'FPT', sector: 'x', priceThousandVnd: 45, changePercent: 1, volume: 1, sparkline: [], updatedAt: 1 }] },
      predictions: [], regimeHistory: [], military: [], vessels: [], geopolitics: [], priceFlashes: {},
      streamConnected: true, onFlyToLocation: () => {}, translateVi: true,
    }));
    expect(html.indexOf('Toàn cảnh giá')).toBeLessThan(html.indexOf('Phân tích thị trường'));
    expect(html.indexOf('Phân tích thị trường')).toBeLessThan(html.indexOf('Dữ liệu chi tiết'));
    expect(html).toMatch(/<details(?![^>]*open)[^>]*><summary[^>]*>Cổ phiếu VN30<\/summary>[\s\S]*FPT/);
    // A section without data gets no empty fold.
    expect(html).not.toContain('>Vàng trong nước</summary>');
  });
});
