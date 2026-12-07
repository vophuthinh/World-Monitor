// @vitest-environment jsdom
import { act } from 'react';
import { createRoot } from 'react-dom/client';
import { afterEach, expect, it, vi } from 'vitest';
import { VietnamForecastSection } from '../client/src/components/right-panel/markets/VietnamForecastSection';

afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

it('refreshes forecasts and hides expired values when the Vietnam month changes', async () => {
  vi.useFakeTimers();
  Object.assign(globalThis, { IS_REACT_ACT_ENVIRONMENT: true });
  const before = Date.parse('2026-12-31T16:59:00Z');
  const response = {
    generatedAt: before,
    forecasts: [{
      indicator: 'cpi', latestPeriod: 'T11/2026', targetPeriod: 'T12/2026',
      latestValue: 4.48, forecast: 4.5, stale: false, underperformed: false,
      evaluationCount: 24, modelMae: 1, baselineMae: 2, model: 'last',
    }],
  };
  const fetchMock = vi.fn().mockResolvedValue({ ok: true, json: async () => response });
  vi.stubGlobal('fetch', fetchMock);
  const container = document.createElement('div');
  document.body.appendChild(container);
  const root = createRoot(container);
  try {
    await act(async () => { root.render(<VietnamForecastSection now={before} />); });
    expect(container.textContent).toContain('4.48%');
    expect(container.textContent).toContain('4.50%');
    await act(async () => { await vi.advanceTimersByTimeAsync(5 * 60_000); });
    expect(fetchMock).toHaveBeenCalledTimes(2);
    await act(async () => { root.render(<VietnamForecastSection now={before + 60_000} />); });
    expect(fetchMock).toHaveBeenCalledTimes(3);
    expect(container.textContent).not.toContain('4.48%');
    expect(container.textContent).not.toContain('4.50%');
    expect(container.textContent).toContain('dữ liệu nguồn đã cũ');
  } finally {
    await act(async () => root.unmount());
    container.remove();
  }
});

it('reports refresh failures and retries without overlapping requests', async () => {
  vi.useFakeTimers();
  Object.assign(globalThis, { IS_REACT_ACT_ENVIRONMENT: true });
  let resolveRequest!: (value: { ok: boolean; json: () => Promise<object> }) => void;
  const pending = new Promise<{ ok: boolean; json: () => Promise<object> }>((resolve) => { resolveRequest = resolve; });
  const fetchMock = vi.fn().mockReturnValueOnce(pending).mockResolvedValueOnce({
    ok: false,
  }).mockResolvedValue({
    ok: true, json: async () => ({ generatedAt: Date.now(), forecasts: [] }),
  });

  vi.stubGlobal('fetch', fetchMock);
  const container = document.createElement('div');
  document.body.appendChild(container);
  const root = createRoot(container);
  try {
    await act(async () => { root.render(<VietnamForecastSection now={Date.parse('2026-12-06T12:00:00Z')} />); });
    await act(async () => { await vi.advanceTimersByTimeAsync(5 * 60_000); });
    expect(fetchMock).toHaveBeenCalledTimes(1);
    await act(async () => { resolveRequest({ ok: true, json: async () => ({ generatedAt: Date.now(), forecasts: [] }) }); });
    await act(async () => { await vi.advanceTimersByTimeAsync(5 * 60_000); });
    expect(container.querySelector('[role="alert"]')?.textContent).toContain('Không thể tải');
    await act(async () => { await vi.advanceTimersByTimeAsync(5 * 60_000); });
    expect(container.querySelector('[role="alert"]')).toBeNull();
  } finally {
    await act(async () => root.unmount());
    container.remove();
  }
});

it('ignores a late response from the previous month', async () => {
  Object.assign(globalThis, { IS_REACT_ACT_ENVIRONMENT: true });
  let resolveOld!: (value: { ok: boolean; json: () => Promise<object> }) => void;
  const pending = new Promise<{ ok: boolean; json: () => Promise<object> }>((resolve) => { resolveOld = resolve; });
  const makeResponse = (value: number) => ({
    ok: true, json: async () => ({
      generatedAt: Date.parse('2027-01-01T00:00:00Z'),
      forecasts: [{ indicator: 'cpi', latestPeriod: 'T12/2026', targetPeriod: 'T1/2027',
        latestValue: value, forecast: value, stale: false, evaluationCount: 24,
        modelMae: 1, baselineMae: 2, model: 'last' }],
    }),
  });
  const fetchMock = vi.fn().mockReturnValueOnce(pending).mockResolvedValueOnce(makeResponse(3.21));
  vi.stubGlobal('fetch', fetchMock);
  const container = document.createElement('div');
  document.body.appendChild(container);
  const root = createRoot(container);
  try {
    await act(async () => { root.render(<VietnamForecastSection now={Date.parse('2026-12-31T16:59:00Z')} />); });
    await act(async () => { root.render(<VietnamForecastSection now={Date.parse('2026-12-31T17:00:00Z')} />); });
    expect(container.textContent).toContain('3.21%');
    await act(async () => { resolveOld(makeResponse(9.99)); });
    expect(container.textContent).toContain('3.21%');
    expect(container.textContent).not.toContain('9.99%');
  } finally {
    await act(async () => root.unmount());
    container.remove();
  }
});
