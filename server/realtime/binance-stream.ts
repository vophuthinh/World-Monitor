import type { LivePriceTick, MarketSnapshot } from '@shared/types';
import type { SnapshotStore } from '../cache/snapshot-store';
import type { RealtimeHub } from './hub';

const BINANCE_COMBINED_WS_URL =
  'wss://stream.binance.com:9443/stream?streams=btcusdt@miniTicker/ethusdt@miniTicker/bnbusdt@miniTicker/solusdt@miniTicker/xrpusdt@miniTicker/dogeusdt@miniTicker/adausdt@miniTicker/trxusdt@miniTicker/paxgusdt@miniTicker';

const PAIR_TO_DISPLAY: Record<string, string> = {
  BTCUSDT: 'BTC',
  ETHUSDT: 'ETH',
  BNBUSDT: 'BNB',
  SOLUSDT: 'SOL',
  XRPUSDT: 'XRP',
  DOGEUSDT: 'DOGE',
  ADAUSDT: 'ADA',
  TRXUSDT: 'TRX',
  PAXGUSDT: 'PAXG',
};

interface BinanceMiniTickerFrame {
  stream?: string;
  data?: {
    s?: string; // Symbol e.g. BTCUSDT
    c?: string; // Close/latest price
    o?: string; // Open price 24h ago
    q?: string; // 24h quote volume in USDT
  };
}

export function parseBinanceCombinedTick(rawJson: string): LivePriceTick | null {
  try {
    const parsed = JSON.parse(rawJson) as BinanceMiniTickerFrame;
    const rawSym = parsed?.data?.s?.toUpperCase() ?? '';
    const symbol = PAIR_TO_DISPLAY[rawSym];
    if (!symbol) return null;

    const close = Number(parsed.data?.c);
    const open = Number(parsed.data?.o);
    const quoteVol = Number(parsed.data?.q ?? 0);
    if (!Number.isFinite(close) || close <= 0) return null;

    const changePct =
      Number.isFinite(open) && open > 0 ? ((close - open) / open) * 100 : 0;

    return {
      symbol,
      price: Number(close.toFixed(close >= 100 ? 2 : close >= 1 ? 4 : 5)),
      changePercent24h: Number(changePct.toFixed(2)),
      ...(Number.isFinite(quoteVol) && quoteVol > 0 ? { volume24hUsd: Math.round(quoteVol) } : {}),
    };
  } catch {
    return null;
  }
}

const WS_HANDSHAKE_TIMEOUT_MS = 15_000;
const WS_LIVENESS_TIMEOUT_MS = 90_000;

export class BinanceRealtimeStream {
  private ws: WebSocket | null = null;
  private flushTimer: ReturnType<typeof setInterval> | null = null;
  private reconnectTimer: ReturnType<typeof setTimeout> | null = null;
  private handshakeTimer: ReturnType<typeof setTimeout> | null = null;
  private livenessTimer: ReturnType<typeof setTimeout> | null = null;
  private stopped = false;
  private backoffMs = 2_000;
  private readonly pendingTicks = new Map<string, LivePriceTick>();

  constructor(
    private readonly hub: RealtimeHub,
    private readonly store: SnapshotStore,
  ) {}

  start(): void {
    this.stopped = false;
    this.connect();

    // Coalesce high-frequency exchange ticks into smooth 1.5-second pushes
    this.flushTimer = setInterval(() => {
      this.flushTicks();
    }, 1_500);
    if (typeof this.flushTimer.unref === 'function') {
      this.flushTimer.unref();
    }
  }

  stop(): void {
    this.stopped = true;
    this.clearWatchdogs();
    if (this.flushTimer) clearInterval(this.flushTimer);
    if (this.reconnectTimer) clearTimeout(this.reconnectTimer);
    this.flushTimer = null;
    this.reconnectTimer = null;
    this.backoffMs = 2_000;
    const active = this.ws;
    this.ws = null;
    try {
      active?.close();
    } catch {
      // Ignore close error
    }
  }

  private clearWatchdogs(): void {
    if (this.handshakeTimer) {
      clearTimeout(this.handshakeTimer);
      this.handshakeTimer = null;
    }
    if (this.livenessTimer) {
      clearTimeout(this.livenessTimer);
      this.livenessTimer = null;
    }
  }

  private armLivenessWatchdog(ws: WebSocket): void {
    if (this.livenessTimer) clearTimeout(this.livenessTimer);
    this.livenessTimer = setTimeout(() => {
      if (this.ws !== ws || this.stopped) return;
      this.handleSocketStallOrClose(ws);
    }, WS_LIVENESS_TIMEOUT_MS);
    if (typeof this.livenessTimer.unref === 'function') {
      this.livenessTimer.unref();
    }
  }

  private handleSocketStallOrClose(ws: WebSocket): void {
    if (this.ws !== ws) return;
    this.ws = null;
    this.clearWatchdogs();
    try {
      ws.close();
    } catch {
      // Ignore close error
    }
    if (this.stopped) return;
    const delay = this.backoffMs;
    this.backoffMs = Math.min(30_000, this.backoffMs * 2);
    if (this.reconnectTimer) clearTimeout(this.reconnectTimer);
    this.reconnectTimer = setTimeout(() => this.connect(), delay);
    if (typeof this.reconnectTimer.unref === 'function') {
      this.reconnectTimer.unref();
    }
  }

  private connect(): void {
    if (this.reconnectTimer) {
      clearTimeout(this.reconnectTimer);
      this.reconnectTimer = null;
    }
    if (this.stopped || typeof globalThis.WebSocket !== 'function') return;
    const openState = WebSocket.OPEN ?? 1;
    const connectingState = WebSocket.CONNECTING ?? 0;
    if (
      this.ws &&
      (this.ws.readyState === openState || this.ws.readyState === connectingState)
    ) {
      return;
    }

    try {
      const ws = new WebSocket(BINANCE_COMBINED_WS_URL);
      this.ws = ws;
      this.clearWatchdogs();
      this.handshakeTimer = setTimeout(() => {
        if (this.ws !== ws || this.stopped) return;
        this.handleSocketStallOrClose(ws);
      }, WS_HANDSHAKE_TIMEOUT_MS);
      if (typeof this.handshakeTimer.unref === 'function') {
        this.handshakeTimer.unref();
      }

      ws.onopen = () => {
        if (this.ws !== ws) {
          try {
            ws.close();
          } catch {
            // Ignore
          }
          return;
        }
        if (this.handshakeTimer) {
          clearTimeout(this.handshakeTimer);
          this.handshakeTimer = null;
        }
        this.backoffMs = 2_000;
        this.armLivenessWatchdog(ws);
      };

      ws.onmessage = (event) => {
        if (this.ws !== ws || this.stopped) return;
        if (this.handshakeTimer) {
          clearTimeout(this.handshakeTimer);
          this.handshakeTimer = null;
        }
        this.armLivenessWatchdog(ws);
        const tick = parseBinanceCombinedTick(String(event.data));
        if (tick) {
          this.pendingTicks.set(tick.symbol, tick);
        }
      };

      ws.onerror = () => {
        try {
          ws.close();
        } catch {
          // Handled in onclose / watchdog
        }
      };

      ws.onclose = () => {
        this.handleSocketStallOrClose(ws);
      };
    } catch {
      // Schedule retry if initial socket creation threw
      this.clearWatchdogs();
      if (!this.stopped) {
        const delay = this.backoffMs;
        this.backoffMs = Math.min(30_000, this.backoffMs * 2);
        this.reconnectTimer = setTimeout(() => this.connect(), delay);
        if (typeof this.reconnectTimer.unref === 'function') {
          this.reconnectTimer.unref();
        }
      }
    }
  }

  private flushTicks(): void {
    if (this.pendingTicks.size === 0) return;

    const ticks = [...this.pendingTicks.values()];
    this.pendingTicks.clear();
    const now = Date.now();

    // Update warm RAM snapshot immutably so held snapshot references are never mutated in-place
    if (this.store.get<MarketSnapshot>('markets-crypto', now)) {
      const tickBySym = new Map(ticks.map((t) => [t.symbol, t]));
      this.store.replaceDataInMemory<MarketSnapshot>('markets-crypto', (currentSnap) => {
        let cryptoChanged = false;
        const nextCrypto = currentSnap.crypto.map((coin) => {
          const live = tickBySym.get(coin.symbol);
          if (!live) return coin;
          cryptoChanged = true;
          return {
            ...coin,
            marketDataFetchedAt: coin.marketDataFetchedAt ?? coin.updatedAt,
            priceUsd: live.price,
            changePercent24h: live.changePercent24h,
            updatedAt: now,
            retained: false,
          };
        });

        let nextQuotes = currentSnap.quotes;
        let quotesChanged = false;
        const goldTick = tickBySym.get('PAXG');
        if (goldTick) {
          quotesChanged = true;
          const existingIdx = currentSnap.quotes.findIndex((q) => q.symbol === 'PAXG');
          if (existingIdx >= 0) {
            nextQuotes = currentSnap.quotes.map((q, idx) =>
              idx === existingIdx
                ? {
                    ...q,
                    price: goldTick.price,
                    changePercent24h: goldTick.changePercent24h,
                    updatedAt: now,
                    retained: false,
                  }
                : q,
            );
          } else {
            nextQuotes = [
              ...currentSnap.quotes,
              {
                symbol: 'PAXG',
                name: 'PAX Gold / USDT',
                group: 'commodity',
                price: goldTick.price,
                changePercent24h: goldTick.changePercent24h,
                unit: 'USD/oz',
                updatedAt: now,
                source: 'Binance PAXG/USDT Realtime',
                retained: false,
              },
            ];
          }
        }

        if (!cryptoChanged && !quotesChanged) return currentSnap;
        return {
          ...currentSnap,
          crypto: cryptoChanged ? nextCrypto : currentSnap.crypto,
          quotes: quotesChanged ? nextQuotes : currentSnap.quotes,
          updatedAt: now,
        };
      });
    }

    this.hub.publish({
      type: 'price_tick',
      ticks,
      ts: now,
    });
  }
}
