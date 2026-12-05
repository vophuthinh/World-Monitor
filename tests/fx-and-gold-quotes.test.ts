import { afterEach, expect, it, vi } from 'vitest';
import type { MarketSnapshot } from '@shared/types';
import { fetchMarketsAndCrypto } from '../server/collectors/markets-crypto';

afterEach(() => {
  vi.unstubAllEnvs();
  vi.unstubAllGlobals();
});

it('shows a daily change for FX majors and holds gold steady when a closed session changes price', async () => {
  const now = Date.now();
  const closedAt = Math.floor((now - 5 * 3_600_000) / 1000);
  const chart = (price: number, previousClose: number) =>
    new Response(JSON.stringify({ chart: { result: [{ meta: { regularMarketPrice: price, previousClose, regularMarketTime: closedAt } }] } }));
  vi.stubEnv('FRED_API_KEY', '');
  vi.stubGlobal('fetch', vi.fn(async (url: string | URL | Request) => {
    const target = String(url);
    if (target.includes('open.er-api')) return new Response(JSON.stringify({ time_last_update_unix: Math.floor(now / 1000) - 60, rates: { EUR: 0.92, JPY: 160 } }));
    if (target.includes('GC%3DF')) return chart(3820.1, 3770.9);
    if (target.includes('EURUSD%3DX')) return chart(1.0834, 1.08);
    if (target.includes('JPY%3DX') && !target.includes('AUD')) return chart(190, 160);
    return new Response('unavailable', { status: 404 });
  }));
  const previous: MarketSnapshot = {
    quotes: [{ symbol: 'Gold', name: 'Gold', group: 'commodity', price: 3783.3, changePercent24h: 0.33, observedAt: closedAt * 1000, updatedAt: now, source: 'Yahoo Finance Chart v8' }],
    crypto: [], fearGreed: null, macro: [], updatedAt: now,
  };

  const { quotes } = await fetchMarketsAndCrypto(previous);
  const of = (symbol: string) => quotes.find((q) => q.symbol === symbol);

  expect(of('Gold')).toMatchObject({ price: 3783.3, changePercent24h: 0.33 });
  expect(of('EUR/USD')).toMatchObject({ price: 1.0834, changePercent24h: 0.31 });
  // 190 strays more than 2% from the reference rate, so the reference stays.
  expect(of('USD/JPY')).toMatchObject({ price: 160, changePercent24h: null });
}, 30_000);
