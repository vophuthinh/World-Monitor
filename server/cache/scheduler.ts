import type { CollectorId, HptCompanyIntelSnapshot, MarketSnapshot, PredictionItem } from '@shared/types';
import { mergeLiveHptStock } from '../collectors/hpt-company-intel';
import { mergeLiveMarketFields } from '../collectors/markets-crypto';
import { mergeLivePolymarketPredictions } from '../collectors/polymarket-news';
import type { CollectorRegistration, SnapshotStore } from './snapshot-store';

export interface ManagedCollector<T = unknown> extends CollectorRegistration<T> {
  fetcher: (previous: T | null, getLatest?: () => T | null) => Promise<T>;
}

export type CollectorSyncHook = (id: CollectorId, data: unknown, succeeded: boolean) => void;

function remergeInFlightLiveFields<T>(
  id: CollectorId,
  fresh: T,
  latestInStore: T | null,
  fetchStartedAt: number,
): T {
  if (!fresh || !latestInStore) return fresh;
  const now = Date.now();
  if (id === 'markets-crypto') {
    return mergeLiveMarketFields(
      fresh as unknown as MarketSnapshot,
      latestInStore as unknown as MarketSnapshot,
      fetchStartedAt,
      now,
    ) as unknown as T;
  }
  if (id === 'hpt-intel') {
    const freshHpt = fresh as unknown as HptCompanyIntelSnapshot;
    const heldHpt = latestInStore as unknown as HptCompanyIntelSnapshot;
    const mergedStock = mergeLiveHptStock(freshHpt.stock, fetchStartedAt, heldHpt.stock, now);
    return mergedStock !== freshHpt.stock
      ? ({ ...freshHpt, stock: mergedStock, stockRetained: false } as unknown as T)
      : fresh;
  }
  if (id === 'polymarket' && Array.isArray(fresh) && Array.isArray(latestInStore)) {
    return mergeLivePolymarketPredictions(
      fresh as unknown as PredictionItem[],
      latestInStore as unknown as PredictionItem[],
      now,
    ) as unknown as T;
  }
  return fresh;
}

export class CollectorScheduler {
  private readonly collectors = new Map<CollectorId, ManagedCollector<any>>();
  private readonly timers = new Map<CollectorId, ReturnType<typeof setTimeout>>();
  private running = false;

  constructor(
    private readonly store: SnapshotStore,
    private readonly onSync?: CollectorSyncHook,
  ) {}

  registerCollector<T>(collector: ManagedCollector<T>): void {
    this.store.register(collector);
    this.collectors.set(collector.id, collector);
  }

  getStore(): SnapshotStore {
    return this.store;
  }

  hasCollector(id: string): id is CollectorId {
    return this.collectors.has(id as CollectorId);
  }

  async refreshCollector(id: CollectorId): Promise<unknown> {
    const collector = this.collectors.get(id);
    if (!collector) {
      throw new Error(`Unknown collector: ${id}`);
    }
    const fetchStartedAt = Date.now();
    const previous = this.store.get(id);
    const updated = await this.store.refresh(id, async () => {
      const fresh = await collector.fetcher(previous, () => this.store.get(id));
      return remergeInFlightLiveFields(id, fresh, this.store.get(id), fetchStartedAt);
    });
    if (this.onSync) {
      // A failing hook must never reject: callers use `void refreshCollector(...)` and Node
      // would turn the unhandled rejection into a process crash.
      try {
        this.onSync(id, updated, this.store.getHealth(id)?.consecutiveFailures === 0);
      } catch (err) {
        console.error(`[scheduler] onSync hook failed for ${id}:`, (err as Error)?.message);
      }
    }
    return updated;
  }

  startAll(options: { runImmediately?: boolean } = {}): void {
    if (this.running) return;
    this.running = true;
    const { runImmediately = true } = options;
    const enableStartupStagger = process.env.VITEST !== 'true';
    let startupDelayMs = 0;
    let index = 0;

    for (const collector of this.collectors.values()) {
      if (runImmediately) {
        const existing = this.store.get(collector.id);
        const health = this.store.getHealth(collector.id);
        const isFreshEnough =
          existing !== null &&
          health?.lastSuccessAt !== null &&
          health?.lastSuccessAt !== undefined &&
          Date.now() - health.lastSuccessAt < collector.intervalMs;

        if (!isFreshEnough) {
          if (enableStartupStagger && startupDelayMs > 0) {
            const cid = collector.id;
            const d = startupDelayMs;
            const bootTimer = setTimeout(() => {
              if (this.running) void this.refreshCollector(cid);
            }, d);
            if (typeof bootTimer.unref === 'function') bootTimer.unref();
          } else {
            void this.refreshCollector(collector.id);
          }
          startupDelayMs += 350;
        }
      }

      // Spread repeat runs: with plain setInterval, every collector with the same period fires within
      // ~350 ms of the others for ever. Each one gets its own phase inside min(period, 5 min).
      const phaseMs = enableStartupStagger
        ? Math.floor((index / this.collectors.size) * Math.min(collector.intervalMs, 300_000))
        : 0;
      const cid = collector.id;
      const tick = () => {
        if (!this.running) return;
        void this.refreshCollector(cid);
        // ±10 % so periods never lock into a fixed beat that looks like a bot to the hosts being read.
        schedule(enableStartupStagger ? collector.intervalMs * (0.9 + Math.random() * 0.2) : collector.intervalMs);
      };
      const schedule = (delayMs: number) => {
        const timer = setTimeout(tick, delayMs);
        if (typeof timer.unref === 'function') timer.unref();
        this.timers.set(cid, timer);
      };
      schedule(collector.intervalMs + phaseMs);
      index += 1;
    }
  }

  stopAll(): void {
    for (const timer of this.timers.values()) {
      clearTimeout(timer);
    }
    this.timers.clear();
    this.running = false;
  }
}
