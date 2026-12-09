// @vitest-environment jsdom
import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import NewsFirehoseTab, { type NewsFirehoseTabProps } from '../client/src/components/right-panel/NewsFirehoseTab';
import type { NewsItem } from '../shared/types';

const now = Date.parse('2026-12-05T00:00:00Z');
const news: NewsItem[] = [
  { id: '1', title: 'Tin Hà Nội', source: 'VTV', category: 'vietnam', streamSource: 'rss', publishedAt: now - 30 * 60_000, url: 'https://example.com/1', matchedLocation: 'Hà Nội' },
  { id: '2', title: 'Tin Đà Nẵng', source: 'VTV', category: 'vietnam', streamSource: 'rss', publishedAt: now - 2 * 3_600_000, url: 'https://example.com/2', matchedLocation: 'Đà Nẵng' },
  { id: '3', title: 'Hanoi global event', titleVi: 'Sự kiện Hà Nội', source: 'Reddit', category: 'osint_live', streamSource: 'reddit', publishedAt: now - 10 * 60_000, url: 'https://example.com/3', matchedLocation: 'Hà Nội' },
  { id: '4', title: 'Tin không rõ ngày', source: 'VTV', category: 'vietnam', streamSource: 'rss', publishedAt: 0, url: 'https://example.com/4' },
];

let container: HTMLDivElement;
let root: Root;
let props: NewsFirehoseTabProps;

async function select(label: string, value: string) {
  const element = container.querySelector<HTMLSelectElement>(`select[aria-label="${label}"]`);
  expect(element).not.toBeNull();
  await act(async () => {
    element!.value = value;
    element!.dispatchEvent(new Event('change', { bubbles: true }));
  });
}

function headlines() {
  return [...container.querySelectorAll('article')].map((article) => article.querySelector('a')?.textContent);
}

beforeEach(() => {
  Object.assign(globalThis, { IS_REACT_ACT_ENVIRONMENT: true });
  vi.useFakeTimers();
  vi.setSystemTime(now);
  container = document.createElement('div');
  document.body.appendChild(container);
  root = createRoot(container);
  props = {
    news, onFlyToLocation: vi.fn(), translateVi: false,
    onToggleTranslateVi: vi.fn(), jumpPayload: null,
  };
});

afterEach(async () => {
  await act(async () => root.unmount());
  container.remove();
  vi.useRealTimers();
});

describe('news filters', () => {
  it('combines source, time, recognized location and stream with existing category and resets them', async () => {
    await act(async () => root.render(<NewsFirehoseTab {...props} />));
    await select('Nguồn báo', 'VTV');
    await select('Thời gian', '1');
    await select('Địa điểm được nhận diện', 'Hà Nội');
    await select('Loại luồng', 'rss');
    expect(headlines()).toEqual(['Tin Hà Nội']);
    expect(container.textContent).toContain('1 tin phù hợp trong 4 tin hiện có');
    expect(container.textContent).toContain('4 đang chọn');

    const worldButton = [...container.querySelectorAll('button')].find((button) => button.textContent?.includes('Thế giới & Quốc phòng'));
    await act(async () => worldButton?.click());
    expect(headlines()).toEqual([]);
    expect(container.textContent).toContain('Không có bản tin nào khớp');

    const allButton = [...container.querySelectorAll('button')].find((button) => button.textContent?.startsWith('Tất cả ('));
    await act(async () => allButton?.click());
    const clear = [...container.querySelectorAll('button')].find((button) => button.textContent === 'Xóa bộ lọc bổ sung');
    await act(async () => clear?.click());
    expect(headlines()).toHaveLength(4);
  });

  it('updates the time window while open and excludes undated news', async () => {
    await act(async () => root.render(<NewsFirehoseTab {...props} />));
    await select('Thời gian', '1');
    expect(headlines()).toEqual(['Hanoi global event', 'Tin Hà Nội']); // newest first
    await act(async () => vi.advanceTimersByTime(31 * 60_000));
    expect(headlines()).toEqual(['Hanoi global event']);
  });

  it('includes new live items arriving between timer ticks', async () => {
    await act(async () => root.render(<NewsFirehoseTab {...props} />));
    await select('Thời gian', '1');
    await act(async () => vi.advanceTimersByTime(10_000));
    const liveItem = { ...news[0]!, id: 'live', title: 'Tin vừa đến', publishedAt: Date.now() };
    await act(async () => root.render(<NewsFirehoseTab {...props} news={[liveItem]} />));
    expect(headlines()).toEqual(['Tin vừa đến']);
  });

  it('preserves selected values when news changes and clears filters for a map jump', async () => {
    await act(async () => root.render(<NewsFirehoseTab {...props} />));
    await select('Nguồn báo', 'VTV');
    await select('Địa điểm được nhận diện', 'Đà Nẵng');
    await act(async () => root.render(<NewsFirehoseTab {...props} news={[news[2]!]} />));
    expect(container.querySelector<HTMLSelectElement>('select[aria-label="Nguồn báo"]')?.value).toBe('VTV');
    expect(container.querySelector<HTMLSelectElement>('select[aria-label="Địa điểm được nhận diện"]')?.value).toBe('Đà Nẵng');
    expect(headlines()).toEqual([]);
    await act(async () => root.render(<NewsFirehoseTab {...props} news={[news[2]!]} jumpPayload={{ seq: 1, query: 'Hanoi' }} />));
    expect(headlines()).toEqual(['Hanoi global event']);
  });

  it('retains existing pagination and resets it when a filter changes', async () => {
    const many = Array.from({ length: 30 }, (_, index) => ({ ...news[0]!, id: `${index}`, title: `Tin ${index}` }));
    await act(async () => root.render(<NewsFirehoseTab {...props} news={many} />));
    expect(headlines()).toHaveLength(25);
    const more = [...container.querySelectorAll('button')].find((button) => button.textContent?.includes('Xem thêm'));
    await act(async () => more?.click());
    expect(headlines()).toHaveLength(30);
    await select('Nguồn báo', 'VTV');
    expect(headlines()).toHaveLength(25);
  });
});
