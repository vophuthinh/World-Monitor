// @vitest-environment jsdom
import { act } from 'react';
import { createRoot } from 'react-dom/client';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { VnSymbolEarningsAndEventsPanel } from '../client/src/components/right-panel/markets/VnSymbolEarningsAndEventsPanel';

afterEach(() => vi.unstubAllGlobals());

describe('VN symbol intel panel', () => {
  it('drops the failure notice when switching back to a cached symbol', async () => {
    Object.assign(globalThis, { IS_REACT_ACT_ENVIRONMENT: true });
    vi.stubGlobal('fetch', async (u: unknown) =>
      String(u).includes('VCB')
        ? new Response(JSON.stringify({ symbol: 'VCB', financials: [], events: [], insiderDeals: [], updatedAt: 0 }))
        : new Response('down', { status: 502 }),
    );
    const container = document.createElement('div');
    const root = createRoot(container);
    const show = (symbol: string) =>
      act(async () => root.render(<VnSymbolEarningsAndEventsPanel symbol={symbol} />));

    await show('VCB');
    await show('TCB');
    expect(container.textContent).toContain('Chưa tải được đầy đủ dữ liệu của TCB');
    await show('VCB');
    expect(container.textContent).not.toContain('Chưa tải được');
    await act(async () => root.unmount());
  });

  it('labels a meeting date as a meeting, not an ex-rights date', async () => {
    Object.assign(globalThis, { IS_REACT_ACT_ENVIRONMENT: true });
    const event = { symbol: 'HPT', typeLabel: '', isUpcoming: false };
    vi.stubGlobal('fetch', async () =>
      new Response(
        JSON.stringify({
          symbol: 'HPT',
          financials: [],
          events: [
            { ...event, id: '2', kind: 'agm', note: 'ĐHĐCĐ', exRightDate: '2026-07-31', executionDate: '2026-07-31' },
          ],
          insiderDeals: [],
          updatedAt: 0,
        }),
      ),
    );
    const container = document.createElement('div');
    const root = createRoot(container);
    await act(async () => root.render(<VnSymbolEarningsAndEventsPanel symbol="HPT" />));

    expect(container.textContent).toContain('Ngày họp: 31/07/2026');
    await act(async () => root.unmount());
  });
});
