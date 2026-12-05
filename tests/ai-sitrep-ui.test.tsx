// @vitest-environment jsdom
import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { LiveIntelTab, type LiveIntelTabProps } from '../client/src/components/right-panel/LiveIntelTab';

let container: HTMLDivElement;
let root: Root;
let props: LiveIntelTabProps;

beforeEach(() => {
  Object.assign(globalThis, { IS_REACT_ACT_ENVIRONMENT: true });
  container = document.createElement('div');
  document.body.appendChild(container);
  root = createRoot(container);
  props = {
    predictions: [], news: [], military: [], vessels: [], earthquakes: [], geopolitics: [], cyberThreats: [],
    predictionFlashes: {}, streamConnected: false, onFlyToLocation: vi.fn(),
    translateVi: false, onToggleTranslateVi: vi.fn(), onJumpToTechCyber: vi.fn(), onJumpToNews: vi.fn(),
  };
});

afterEach(async () => {
  await act(async () => root.unmount());
  container.remove();
  vi.unstubAllGlobals();
});

it('ignores legacy summaries and reports refresh errors without replacing the current report', async () => {
  const legacy = { headline: 'Bản tin cũ', bullets: [], provider: 'deterministic' as const, model: 'old', latencyMs: 1, generatedAt: 1 };
  await act(async () => root.render(<LiveIntelTab {...props} aiSitrep={legacy} />));
  expect(container.textContent).not.toContain('Bản tin cũ');
  const current = { ...legacy, format: 'daily-v2' as const, headline: 'Bản tin mới', generatedAt: Date.now() };
  await act(async () => root.render(<LiveIntelTab {...props} aiSitrep={current} />));
  expect(container.textContent).toContain('Bản tin mới');
  vi.stubGlobal('fetch', vi.fn(async () => new Response(JSON.stringify({ error: 'Hãy chờ thêm' }), { status: 429 })));
  const refresh = container.querySelector<HTMLButtonElement>('button[title^="Tổng hợp lại"]');
  await act(async () => refresh?.click());
  expect(container.querySelector('[role="alert"]')?.textContent).toContain('Hãy chờ thêm');
  expect(container.textContent).toContain('Bản tin mới');
});

it('shows deterministic fallback as a summary rather than a direct AI response', async () => {
  vi.stubGlobal('fetch', vi.fn(async () => new Response(JSON.stringify({
    question: 'Tin Việt Nam và thế giới nổi bật?', answer: 'Không thể tạo câu trả lời AI lúc này.',
    provider: 'deterministic', model: 'rule-engine-v1', latencyMs: 1, answeredAt: Date.now(),
  }), { status: 200 })));
  await act(async () => root.render(<LiveIntelTab {...props} />));
  const prompt = [...container.querySelectorAll('button')].find((button) => button.textContent === 'Tin Việt Nam và thế giới nổi bật?');
  await act(async () => prompt?.click());
  expect(container.textContent).toContain('Không thể tạo câu trả lời AI lúc này.');
  expect(container.textContent).not.toContain('TRẢ LỜI TRỰC TIẾP');
  expect(container.querySelector('button[aria-label="Đóng câu trả lời"]')).not.toBeNull();
});

it('provides shortcuts to the main sections even when there are no trending items', async () => {
  await act(async () => root.render(<LiveIntelTab {...props} />));
  const links = [...container.querySelectorAll<HTMLAnchorElement>('nav[aria-label="Đi tới mục Live Intel"] a')];
  expect(links).toHaveLength(4);
  for (const link of links) {
    expect(container.querySelector(link.getAttribute('href')!)).not.toBeNull();
  }
});
