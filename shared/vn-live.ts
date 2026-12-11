import type { MarketSnapshot, VnLiveTick } from './types';

/** Patches intraday prices onto a snapshot. Daily indicators (moving averages, RSI) stay as collected. */
export function applyVnTick(markets: MarketSnapshot, tick: VnLiveTick): MarketSnapshot {
  const parsedSession = Date.parse(`${tick.sessionDate}T00:00:00Z`);
  const sessionStartMs = Number.isFinite(parsedSession) ? parsedSession : 0;
  const tickObservedMs = Number.isFinite(tick.ts) && tick.ts > 0 ? tick.ts : sessionStartMs;
  const newer = (observedAt: number | undefined) => {
    const prev = observedAt !== undefined && Number.isFinite(observedAt) ? observedAt : 0;
    const best = Math.max(prev, tickObservedMs);
    return best > 0 ? best : observedAt;
  };
  const stocks = new Map(tick.stocks.map((s) => [s.symbol, s]));
  return {
    ...markets,
    quotes: markets.quotes.map((quote) =>
      quote.symbol === 'VN-Index' && tick.index
        ? { ...quote, price: tick.index.price, changePercent24h: tick.index.changePercent,
            observedAt: newer(quote.observedAt), updatedAt: tick.ts, liveAt: tick.ts, retained: false }
        : quote),
    vn30: markets.vn30?.map((quote) => {
      const live = stocks.get(quote.symbol);
      return live
        ? { ...quote, priceThousandVnd: live.priceThousandVnd, closeThousandVnd: live.priceThousandVnd,
            changePercent: live.changePercent, volume: live.volume,
            observedAt: newer(quote.observedAt), updatedAt: tick.ts, liveAt: tick.ts, retained: false }
        : quote;
    }),
  };
}
