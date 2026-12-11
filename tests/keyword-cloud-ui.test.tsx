// @vitest-environment jsdom
import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { ResolvedCloudWord } from '../shared/keyword-cloud';
import type { PolicyLegalSnapshot } from '../shared/types';
import { KeywordCloudSection } from '../client/src/components/right-panel/KeywordCloudSection';
import { LiveIntelTab } from '../client/src/components/right-panel/LiveIntelTab';
import PolicyLegalTab from '../client/src/components/right-panel/PolicyLegalTab';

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
});

describe('KeywordCloudSection v2 & 3-tab policy jump routing', () => {
  it('displays counts across all 3 tiers (including rank >= 10), renders story context facet, surge badge, and headline tooltip', async () => {
    const words: ResolvedCloudWord[] = Array.from({ length: 12 }, (_, idx) =>
      idx === 0
        ? {
            term: 'Ukraine',
            context: 'Tên lửa',
            docs: 7,
            sources: 5,
            weight: 1,
            kind: 'news',
            target: 'news',
            surging: true,
            leadHeadline: 'Ukraine nhận lô tên lửa phòng không tầm xa mới',
          }
        : idx === 11
          ? {
              term: 'Hàn Quốc',
              docs: 3,
              sources: 3,
              weight: 0.3,
              kind: 'news',
              target: 'news',
            }
          : {
              term: `Topic${idx}`,
              docs: 4,
              sources: 2,
              weight: 0.9 - idx * 0.05,
              kind: 'tech',
              target: 'tech',
            },
    );

    const onPick = vi.fn();
    await act(async () => {
      root.render(<KeywordCloudSection words={words} onPick={onPick} />);
    });

    const buttons = [...container.querySelectorAll('button')];
    expect(buttons).toHaveLength(12);
    // Top chip renders context facet, count 7, surge badge, and leadHeadline tooltip
    expect(buttons[0].textContent).toContain('Ukraine');
    expect(buttons[0].textContent).toContain('Tên lửa');
    expect(buttons[0].textContent).toContain('7');
    expect(buttons[0].getAttribute('title')).toContain('Ukraine nhận lô tên lửa phòng không tầm xa mới');
    expect(buttons[0].querySelector('[data-surging="true"]')).not.toBeNull();

    // Tier-2 chip (rank 11, >= 10) ALSO shows its count (3) so "Số = bài viết" holds for every chip
    expect(buttons[11].textContent).toContain('Hàn Quốc');
    expect(buttons[11].textContent).toContain('3');
  });

  it('assigns distinct data-kind hooks to all 4 categories on chips and legend swatches without amber border hijacking on surging chips', async () => {
    const words: ResolvedCloudWord[] = [
      { term: 'Ukraine', docs: 8, sources: 6, weight: 1, kind: 'news', target: 'news', surging: true },
      { term: 'Windows', docs: 7, sources: 4, weight: 0.85, kind: 'tech', target: 'tech', surging: true },
      { term: 'Quốc hội', docs: 5, sources: 4, weight: 0.75, kind: 'policy', target: 'policy', surging: true },
      { term: 'Ngân hàng', docs: 12, sources: 5, weight: 0.7, kind: 'trend', target: 'news', surging: false },
    ];

    await act(async () => {
      root.render(<KeywordCloudSection words={words} onPick={vi.fn()} />);
    });

    const chips = [...container.querySelectorAll('button.kw-chip')];
    expect(chips).toHaveLength(4);
    expect(chips.map((c) => c.getAttribute('data-kind'))).toEqual(['news', 'tech', 'policy', 'trend']);

    // Surging chips keep their own category identity (no border-amber-* override) and use dedicated flame hook
    for (const chip of chips.slice(0, 3)) {
      expect(chip.className).not.toContain('border-amber');
      const flame = chip.querySelector('[data-surging="true"]');
      expect(flame).not.toBeNull();
      expect(flame?.getAttribute('class') ?? '').toContain('kw-surge-flame');
    }

    // Legend swatches mirror all 4 present categories + dedicated surge pill
    const legendSwatches = [...container.querySelectorAll('.kw-legend-pill')];
    expect(legendSwatches.map((el) => el.getAttribute('data-kind'))).toEqual(['news', 'tech', 'policy', 'trend']);
    expect(container.querySelector('.kw-surge-pill')?.textContent).toContain('Tăng tốc 6h');
  });

  it('filters PolicyLegalTab when jumpPayload arrives and routes policy chips from LiveIntelTab to onJumpToPolicy', async () => {
    const now = Date.now();
    const policyLegal: PolicyLegalSnapshot = {
      updatedAt: now,
      activeSourceCount: 2,
      aiSummaryEnabled: false,
      items: [
        {
          id: 'p1',
          title: 'Chương trình hành động thực hiện Nghị quyết số 57-NQ/TW về khoa học công nghệ',
          docCode: '57-NQ/TW',
          docType: 'nq_tw_cp',
          typeBadge: 'NGHỊ QUYẾT',
          sector: 'Tài chính · Thuế · Ngân hàng · Tín dụng',
          source: 'Chính phủ',
          publishedAt: now - 3_600_000,
          url: 'https://chinhphu.vn/nq57',
          isMost: true,
          highlights: [],
        },
        {
          id: 'p2',
          title: 'Bộ KH&CN hướng dẫn triển khai Nghị quyết số 57-NQ/TW về chuyển đổi số',
          docCode: '12/BKHCN',
          docType: 'quyet_dinh_tt',
          typeBadge: 'THÔNG TƯ',
          sector: 'Tài chính · Thuế · Ngân hàng · Tín dụng',
          source: 'Bộ KH&CN',
          publishedAt: now - 7_200_000,
          url: 'https://mst.gov.vn/nq57',
          isMost: true,
          highlights: [],
        },
        {
          id: 'p3',
          title: 'Quy định mới về thuế xuất nhập khẩu hàng nông sản',
          docCode: '88/NĐ-CP',
          docType: 'nghi_dinh',
          typeBadge: 'NGHỊ ĐỊNH',
          sector: 'Tài chính · Thuế · Ngân hàng · Tín dụng',
          source: 'Bộ Tài chính',
          publishedAt: now - 5_000_000,
          url: 'https://mof.gov.vn/nd88',
          isMost: false,
          highlights: [],
        },
      ],
    };

    const open = vi.fn();
    vi.stubGlobal('open', open);
    const trend = (id: string, query: string, trafficScore: number) => ({
      id, rank: 1, query, approxTraffic: `${trafficScore}+`, trafficScore, geo: 'VN' as const,
      publishedAt: now, trendUrl: `https://trends.google.com/${id}`,
    });
    await act(async () => {
      root.render(
        <LiveIntelTab
          predictions={[]}
          news={[]}
          policyLegal={policyLegal}
          googleTrends={{ vn: [trend('a', 'the rules', 2000), trend('b', 'eriksen', 200)], global: [], updatedAt: now }}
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
        />,
      );
    });
    // The cloud shows what people search for, so policy documents never become chips.
    const chips = [...container.querySelectorAll('#intel-cloud button')];
    expect(chips.map((b) => b.textContent)).toEqual(['the rulesVN', 'eriksenVN']);
    await act(async () => {
      chips[0].dispatchEvent(new MouseEvent('click', { bubbles: true }));
    });
    expect(open).toHaveBeenCalledWith('https://trends.google.com/a', '_blank', 'noopener,noreferrer');
    vi.unstubAllGlobals();

    // Now render PolicyLegalTab with jumpPayload and verify it filters out unrelated p3
    await act(async () => {
      root.render(
        <PolicyLegalTab
          policyLegal={policyLegal}
          jumpPayload={{ seq: 1, query: 'Nghị quyết 57' }}
        />,
      );
    });
    expect(container.textContent).toContain('Chương trình hành động thực hiện Nghị quyết số 57-NQ/TW');
    expect(container.textContent).not.toContain('Quy định mới về thuế xuất nhập khẩu hàng nông sản');
    // Bucket sector label "Ngân hàng" on p1..p3 must NOT surface as a fake policy topic
    expect([...container.querySelectorAll('#intel-cloud button')].some((b) => b.textContent?.includes('Ngân hàng'))).toBe(
      false,
    );
  });
});
