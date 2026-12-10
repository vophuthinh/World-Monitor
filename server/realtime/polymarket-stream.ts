import type { PredictionItem } from '@shared/types';
import type { SnapshotStore } from '../cache/snapshot-store';
import type { RealtimeHub } from './hub';

const POLYMARKET_CLOB_WS_URL = 'wss://ws-subscriptions-clob.polymarket.com/ws/market';

export interface PolymarketLiveProbTick {
  assetId: string;
  yesPercent: number;
}

interface RawBookEntry {
  price?: string | number;
  size?: string | number;
}

function clampPercent(prob0to1: number): number | null {
  if (!Number.isFinite(prob0to1) || prob0to1 < 0 || prob0to1 > 1.0001) return null;
  return Math.max(0, Math.min(100, Math.round(prob0to1 * 100)));
}

function parseFiniteNum(v: unknown): number {
  if (v === null || v === undefined) return Number.NaN;
  if (typeof v === 'string' && v.trim() === '') return Number.NaN;
  return Number(v);
}

function midProbFromSpread(bestBid: number, bestAsk: number): number {
  if (
    Number.isFinite(bestBid) &&
    Number.isFinite(bestAsk) &&
    bestBid >= 0 &&
    bestAsk > 0 &&
    bestAsk <= 1 &&
    bestAsk >= bestBid
  ) {
    if (bestBid > 0) return (bestBid + bestAsk) / 2;
    if (bestAsk <= 0.15) return bestAsk / 2;
  }
  return Number.NaN;
}

export function parsePolymarketWsMessage(raw: string): PolymarketLiveProbTick[] {
  if (!raw || raw === 'PONG' || raw === 'PING') return [];
  try {
    const parsed = JSON.parse(raw) as unknown;
    const frames = Array.isArray(parsed) ? parsed : [parsed];
    const out: PolymarketLiveProbTick[] = [];

    for (const frame of frames) {
      if (!frame || typeof frame !== 'object') continue;
      const rec = frame as Record<string, any>;
      const eventType = String(rec.event_type ?? '');

      if (eventType === 'price_change') {
        // On `price_change`, `ch.price` is an orderbook level delta, NOT a trade price!
        const entries = Array.isArray(rec.price_changes) ? rec.price_changes : [rec];
        for (const ch of entries) {
          const assetId = String(ch?.asset_id ?? rec.asset_id ?? '').trim();
          const bestBid = parseFiniteNum(ch?.best_bid);
          const bestAsk = parseFiniteNum(ch?.best_ask);
          const prob = midProbFromSpread(bestBid, bestAsk);
          const pct = clampPercent(prob);
          if (assetId && pct !== null) {
            out.push({ assetId, yesPercent: pct });
          }
        }
      } else if (eventType === 'last_trade_price') {
        if (Array.isArray(rec.price_changes)) {
          for (const ch of rec.price_changes) {
            const assetId = String(ch?.asset_id ?? '').trim();
            const bestBid = parseFiniteNum(ch?.best_bid);
            const bestAsk = parseFiniteNum(ch?.best_ask);
            const spreadMid = midProbFromSpread(bestBid, bestAsk);
            const prob = Number.isFinite(spreadMid) ? spreadMid : parseFiniteNum(ch?.price);
            const pct = clampPercent(prob);
            if (assetId && pct !== null) {
              out.push({ assetId, yesPercent: pct });
            }
          }
        } else {
          const assetId = String(rec.asset_id ?? '').trim();
          const pct = clampPercent(parseFiniteNum(rec.price));
          if (assetId && pct !== null) {
            out.push({ assetId, yesPercent: pct });
          }
        }
      } else if (Array.isArray(rec.bids) || Array.isArray(rec.asks)) {
        const assetId = String(rec.asset_id ?? '').trim();
        if (!assetId) continue;

        const bids = (Array.isArray(rec.bids) ? rec.bids : []) as RawBookEntry[];
        const asks = (Array.isArray(rec.asks) ? rec.asks : []) as RawBookEntry[];

        let maxBid = -1;
        for (const b of bids) {
          const p = parseFiniteNum(b?.price);
          if (Number.isFinite(p) && p >= 0 && p <= 1 && p > maxBid) maxBid = p;
        }
        let minAsk = 2;
        for (const a of asks) {
          const p = parseFiniteNum(a?.price);
          if (Number.isFinite(p) && p > 0 && p <= 1 && p < minAsk) minAsk = p;
        }

        let mid = Number.NaN;
        if (maxBid >= 0 && minAsk <= 1) {
          mid = midProbFromSpread(maxBid, minAsk);
        } else if (maxBid >= 0) {
          mid = maxBid;
        } else if (minAsk <= 0.15) {
          mid = minAsk;
        }

        const pct = clampPercent(mid);
        if (pct !== null) {
          out.push({ assetId, yesPercent: pct });
        }
      }
    }

    return out;
  } catch {
    return [];
  }
}

const WS_HANDSHAKE_TIMEOUT_MS = 15_000;
const WS_LIVENESS_TIMEOUT_MS = 90_000;

export class PolymarketRealtimeStream {
  private ws: WebSocket | null = null;
  private flushTimer: ReturnType<typeof setInterval> | null = null;
  private pingTimer: ReturnType<typeof setInterval> | null = null;
  private reconnectTimer: ReturnType<typeof setTimeout> | null = null;
  private handshakeTimer: ReturnType<typeof setTimeout> | null = null;
  private livenessTimer: ReturnType<typeof setTimeout> | null = null;
  private stopped = false;
  private backoffMs = 2_500;
  private subscribedTokenKey = '';
  private activeTokenIds: string[] = [];
  private readonly pendingTicks = new Map<string, number>();

  constructor(
    private readonly hub: RealtimeHub,
    private readonly store: SnapshotStore,
  ) {}

  start(): void {
    this.stopped = false;
    const warm = this.store.get<PredictionItem[]>('polymarket');
    if (warm && warm.length > 0) {
      this.syncTokens(warm);
    }

    this.flushTimer = setInterval(() => {
      this.flushTicks();
    }, 1_500);
    if (typeof this.flushTimer.unref === 'function') {
      this.flushTimer.unref();
    }

    this.pingTimer = setInterval(() => {
      try {
        if (this.ws && this.ws.readyState === (WebSocket.OPEN ?? 1)) {
          this.ws.send('PING');
        }
      } catch {
        // Ignore ping errors
      }
    }, 20_000);
    if (typeof this.pingTimer.unref === 'function') {
      this.pingTimer.unref();
    }
  }

  stop(): void {
    this.stopped = true;
    this.clearWatchdogs();
    if (this.flushTimer) clearInterval(this.flushTimer);
    if (this.pingTimer) clearInterval(this.pingTimer);
    if (this.reconnectTimer) clearTimeout(this.reconnectTimer);
    this.flushTimer = null;
    this.pingTimer = null;
    this.reconnectTimer = null;
    this.backoffMs = 2_500;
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
    this.backoffMs = Math.min(30_000, Math.max(2_500, this.backoffMs * 2));
    if (this.reconnectTimer) clearTimeout(this.reconnectTimer);
    this.reconnectTimer = setTimeout(() => this.connect(), delay);
    if (typeof this.reconnectTimer.unref === 'function') {
      this.reconnectTimer.unref();
    }
  }

  syncTokens(predictions: PredictionItem[]): void {
    const tokens = [
      ...new Set(
        predictions
          .map((p) => p.clobTokenId?.trim())
          .filter((t): t is string => Boolean(t && t.length > 0)),
      ),
    ].slice(0, 30);

    if (tokens.length === 0) return;

    const nextKey = tokens.join(',');
    const changed = nextKey !== this.subscribedTokenKey;
    this.activeTokenIds = tokens;
    this.subscribedTokenKey = nextKey;

    if (this.stopped) return;

    const closedState = WebSocket.CLOSED ?? 3;
    const openState = WebSocket.OPEN ?? 1;
    if (!this.ws || this.ws.readyState === closedState) {
      this.connect();
    } else if (changed && this.ws.readyState === openState) {
      // Close active socket and let ws.onclose reconnect without spawning duplicate sockets while CLOSING;
      // arm a 5s closing watchdog so a half-open CLOSING socket that never fires onclose still recovers.
      const closingWs = this.ws;
      this.backoffMs = 200;
      this.clearWatchdogs();
      this.handshakeTimer = setTimeout(() => {
        this.handshakeTimer = null;
        if (this.ws !== closingWs || this.stopped) return;
        this.ws = null;
        this.connect();
      }, 5_000);
      if (typeof this.handshakeTimer.unref === 'function') {
        this.handshakeTimer.unref();
      }
      try {
        closingWs.close();
      } catch {
        // Handled by onclose or closing watchdog
      }
    }
  }

  private connect(): void {
    if (this.reconnectTimer) {
      clearTimeout(this.reconnectTimer);
      this.reconnectTimer = null;
    }
    if (this.stopped || this.activeTokenIds.length === 0 || typeof globalThis.WebSocket !== 'function') {
      return;
    }
    const openState = WebSocket.OPEN ?? 1;
    const connectingState = WebSocket.CONNECTING ?? 0;
    const closingState = WebSocket.CLOSING ?? 2;
    if (
      this.ws &&
      (this.ws.readyState === openState ||
        this.ws.readyState === connectingState ||
        this.ws.readyState === closingState)
    ) {
      return;
    }

    try {
      const ws = new WebSocket(POLYMARKET_CLOB_WS_URL);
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
        this.backoffMs = 2_500;
        this.armLivenessWatchdog(ws);
        try {
          ws.send(
            JSON.stringify({
              assets_ids: this.activeTokenIds,
              type: 'market',
            }),
          );
        } catch {
          // Ignore send race
        }
      };

      ws.onmessage = async (event) => {
        if (this.ws !== ws || this.stopped) return;
        if (this.handshakeTimer) {
          clearTimeout(this.handshakeTimer);
          this.handshakeTimer = null;
        }
        this.armLivenessWatchdog(ws);
        let rawText = '';
        if (typeof event.data === 'string') {
          rawText = event.data;
        } else if (
          event.data instanceof Blob ||
          (event.data && typeof (event.data as { text?: unknown }).text === 'function')
        ) {
          rawText = await (event.data as Blob).text();
          if (this.ws !== ws || this.stopped || ws.readyState !== (WebSocket.OPEN ?? 1)) return;
        } else if (event.data instanceof ArrayBuffer) {
          rawText = new TextDecoder().decode(event.data);
        }
        if (this.ws !== ws || this.stopped || ws.readyState !== (WebSocket.OPEN ?? 1)) return;
        const ticks = parsePolymarketWsMessage(rawText);
        for (const t of ticks) {
          this.pendingTicks.set(t.assetId, t.yesPercent);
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
      this.clearWatchdogs();
      if (!this.stopped) {
        const delay = this.backoffMs;
        this.backoffMs = Math.min(30_000, Math.max(2_500, this.backoffMs * 2));
        this.reconnectTimer = setTimeout(() => this.connect(), delay);
        if (typeof this.reconnectTimer.unref === 'function') {
          this.reconnectTimer.unref();
        }
      }
    }
  }

  private flushTicks(): void {
    if (this.pendingTicks.size === 0) return;

    const updates = new Map(this.pendingTicks);
    this.pendingTicks.clear();
    const now = Date.now();

    const current = this.store.get<PredictionItem[]>('polymarket', now);
    if (!current || current.length === 0) return;

    const flashedIds: Record<string, 'up' | 'down'> = {};
    let mutated = false;

    const nextPredictions = current.map((item) => {
      if (!item.clobTokenId) return item;
      const nextPct = updates.get(item.clobTokenId);
      if (nextPct === undefined || nextPct === item.yesPercent) return item;
      flashedIds[item.id] = nextPct > item.yesPercent ? 'up' : 'down';
      mutated = true;
      return {
        ...item,
        yesPercent: nextPct,
        updatedAt: now,
      };
    });

    if (mutated) {
      this.store.replaceDataInMemory<PredictionItem[]>('polymarket', () => nextPredictions);
      this.hub.publish({
        type: 'polymarket_update',
        predictions: nextPredictions,
        flashedIds,
        ts: now,
      });
    }
  }
}
