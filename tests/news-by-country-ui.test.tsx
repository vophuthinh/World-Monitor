// @vitest-environment jsdom
import { act } from 'react';
import { createRoot } from 'react-dom/client';
import { describe, expect, it, vi } from 'vitest';
import {
  NewsByCountrySection,
  type NewsByCountrySectionProps,
} from '../client/src/components/right-panel/NewsByCountrySection';
import { computeCountryInstabilityScores } from '../shared/intelligence';
import type { NewsItem } from '../shared/types';

function makeNews(overrides: Partial<NewsItem> & { id: string; title: string }): NewsItem {
  return {
    source: 'VnExpress',
    category: 'world',
    publishedAt: Date.now() - 60_000,
    url: `https://example.com/${overrides.id}`,
    ...overrides,
  };
}

async function mountSection(props: NewsByCountrySectionProps) {
  Object.assign(globalThis, { IS_REACT_ACT_ENVIRONMENT: true });
  const container = document.createElement('div');
  document.body.appendChild(container);
  const root = createRoot(container);
  await act(async () => {
    root.render(<NewsByCountrySection {...props} />);
  });
  return {
    container,
    rerender: async (nextProps: NewsByCountrySectionProps) => {
      await act(async () => {
        root.render(<NewsByCountrySection {...nextProps} />);
      });
    },
    unmount: async () => {
      await act(async () => {
        root.unmount();
      });
      container.remove();
    },
  };
}

describe('NewsByCountrySection editorial ledger UI & accessibility', () => {
  it('renders single-line ARIA tabs, lead headline above a wire grid, sanitizes em/en-dashes, and supports keyboard navigation', async () => {
    const sampleNews: NewsItem[] = [
      makeNews({
        id: 'vn-1',
        title: 'Vietnam central bank — liquidity update',
        titleVi: 'Ngân hàng Nhà nước Việt Nam — ổn định thanh khoản',
        source: 'CafeF Vĩ mô – Đầu tư',
        category: 'vietnam',
        matchedLocation: 'Hà Nội',
        corroborationCount: 3,
        corroboratedSources: ['CafeF Vĩ mô – Đầu tư', 'VnEconomy', 'Tuổi Trẻ'],
        publishedAt: Date.now() - 30_000,
      }),
      makeNews({
        id: 'vn-2',
        title: 'Da Nang port logistics expansion',
        titleVi: 'Đà Nẵng mở rộng hạ tầng cảng biển',
        source: 'VietnamPlus',
        category: 'vietnam',
        publishedAt: Date.now() - 50_000,
      }),
      makeNews({
        id: 'ru-1',
        title: 'Moscow announces Arctic shipping corridor',
        titleVi: 'Moscow công bố hành lang vận tải Bắc Cực',
        source: 'Reuters World',
        publishedAt: Date.now() - 120_000,
      }),
      makeNews({
        id: 'us-1',
        title: 'Fed signals measured rate path at Washington briefing',
        titleVi: 'Fed phát tín hiệu lộ trình lãi suất thận trọng tại Washington',
        source: 'Bloomberg',
        publishedAt: Date.now() - 90_000,
      }),
    ];

    const ciiScores = computeCountryInstabilityScores({
      geopolitics: [],
      cyberThreats: [],
      news: sampleNews,
    });
    const onJumpToNews = vi.fn();

    const view = await mountSection({
      news: sampleNews,
      ciiScores,
      translateVi: true,
      onJumpToNews,
    });

    // Clean country display names on ARIA tablist without English parentheticals
    const tabs = Array.from(view.container.querySelectorAll<HTMLButtonElement>('button[role="tab"]'));
    expect(tabs.map((t) => t.textContent?.trim())).toEqual(['Việt Nam2', 'Nga1', 'Hoa Kỳ1']);
    expect(view.container.textContent).not.toContain('Nga (Russia)');

    // Zero em-dashes or en-dashes rendered anywhere in visible text
    expect(view.container.textContent).not.toMatch(/[—–]/);
    expect(view.container.textContent).toContain('CafeF Vĩ mô - Đầu tư');
    expect(view.container.textContent).toContain('Ngân hàng Nhà nước Việt Nam - ổn định thanh khoản');

    // Lead dispatch + wire ledger both present for Vietnam (2 items)
    expect(view.container.querySelector('h3')?.textContent).toContain(
      'Ngân hàng Nhà nước Việt Nam - ổn định thanh khoản',
    );
    expect(view.container.querySelectorAll('.nbc-wire-list li').length).toBe(1);
    expect(view.container.textContent).toContain('Đông Nam Á');
    expect(view.container.textContent).toContain('CII');
    expect(view.container.textContent).toContain('3 nguồn');
    expect(view.container.textContent).toContain('Hà Nội');

    // Toggling translateVi=false displays original English headline (still dash-sanitized)
    await view.rerender({
      news: sampleNews,
      ciiScores,
      translateVi: false,
      onJumpToNews,
    });
    expect(view.container.querySelector('h3')?.textContent).toBe(
      'Vietnam central bank - liquidity update',
    );

    // Keyboard ArrowRight switches tab from VN -> RU (1 item -> no empty wire list!)
    await act(async () => {
      tabs[0].dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowRight', bubbles: true }));
    });
    expect(view.container.textContent).toContain('Á - Âu');
    expect(view.container.querySelectorAll('.nbc-wire-list li').length).toBe(0);

    // Clicking US tab ("Hoa Kỳ") and triggering "Mở Tin nóng" resolves highest-hit keyword
    const usTab = tabs.find((b) => b.textContent?.includes('Hoa Kỳ'));
    expect(usTab).toBeTruthy();
    await act(async () => {
      usTab!.click();
    });
    expect(view.container.textContent).toContain('Bắc Mỹ');

    const jumpBtn = Array.from(view.container.querySelectorAll<HTMLButtonElement>('button')).find(
      (b) => b.textContent?.includes('Mở Tin nóng'),
    );
    expect(jumpBtn).toBeTruthy();
    await act(async () => {
      jumpBtn!.click();
    });
    expect(onJumpToNews).toHaveBeenCalledTimes(1);
    expect(['Washington', 'Fed']).toContain(onJumpToNews.mock.calls[0][0]);

    await view.unmount();
  });

  it('supports inline progressive disclosure into the wire grid when > 5 dispatches exist', async () => {
    const items: NewsItem[] = Array.from({ length: 7 }, (_, idx) =>
      makeNews({
        id: `ir-${idx + 1}`,
        title: `Iran Hormuz maritime update #${idx + 1}`,
        publishedAt: Date.now() - idx * 60_000,
      }),
    );

    const view = await mountSection({ news: items });
    // 1 lead + 4 primary wire items = 5 visible by default
    expect(view.container.querySelectorAll('a.nbc-dispatch-link').length).toBe(5);
    expect(view.container.textContent).toContain('Xem thêm 2 tin');

    const expandBtn = Array.from(
      view.container.querySelectorAll<HTMLButtonElement>('button'),
    ).find((b) => b.textContent?.includes('Xem thêm 2 tin'));
    expect(expandBtn).toBeTruthy();
    await act(async () => {
      expandBtn!.click();
    });
    expect(view.container.querySelectorAll('a.nbc-dispatch-link').length).toBe(7);
    expect(view.container.querySelectorAll('.nbc-wire-list li').length).toBe(6);
    expect(view.container.textContent).toContain('Thu gọn');

    await view.unmount();
  });
});
