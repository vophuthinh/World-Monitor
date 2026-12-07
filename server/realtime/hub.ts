import type { BreakingAlertItem, GeoPointFeature, RealtimeServerEvent } from '@shared/types';

export type RealtimeSubscriber = (event: RealtimeServerEvent) => void;

const sseEncoder = new TextEncoder();
const encodedFrameCache = new WeakMap<RealtimeServerEvent, Uint8Array>();

/** Encodes a `RealtimeServerEvent` once per broadcast and reuses the `Uint8Array` across all SSE clients. */
export function encodeSseEventFrame(event: RealtimeServerEvent): Uint8Array {
  let bytes = encodedFrameCache.get(event);
  if (!bytes) {
    bytes = sseEncoder.encode(`data: ${JSON.stringify(event)}\n\n`);
    encodedFrameCache.set(event, bytes);
  }
  return bytes;
}

export function isInAsiaEastSeaTheater(lat: number, lon: number): boolean {
  // Covers Việt Nam, Biển Đông, Eo biển Malacca, ASEAN, Eo biển Đài Loan, Biển Hoa Đông, Nhật Bản, Hàn Quốc & Tây Thái Bình Dương
  return lat >= -10 && lat <= 46 && lon >= 92 && lon <= 148;
}

function isAlertCandidate(f: GeoPointFeature): boolean {
  const inAsia = isInAsiaEastSeaTheater(f.lat, f.lon);
  return (
    (f.layer === 'earthquakes' && ((f.magnitude ?? 0) >= 5.8 || (inAsia && (f.magnitude ?? 0) >= 4.8))) ||
    (f.layer === 'natural' && f.severity === 'critical')
  );
}

export class RealtimeHub {
  private readonly subscribers = new Set<RealtimeSubscriber>();
  private readonly seenAlertIds = new Set<string>();
  private readonly seededInitial = new Map<string, number>();

  subscribe(listener: RealtimeSubscriber): () => void {
    this.subscribers.add(listener);
    return () => {
      this.subscribers.delete(listener);
    };
  }

  subscriberCount(): number {
    return this.subscribers.size;
  }

  publish(event: RealtimeServerEvent): void {
    for (const listener of this.subscribers) {
      try {
        listener(event);
      } catch {
        // Isolate individual subscriber write errors
      }
    }
  }

  /**
   * Scans newly refreshed features and emits breaking_alert events ONLY for high-signal events:
   * - Major earthquakes (M5.8+ globally, or M4.8+ in Biển Đông / Asia) & critical natural disasters
   */
  ingestForAlerts(sourceKey: string, features: readonly GeoPointFeature[], now = Date.now()): void {
    const firstSeenAt = this.seededInitial.get(sourceKey);
    if (firstSeenAt === undefined) {
      this.seededInitial.set(sourceKey, now);
      for (const f of features) {
        if (isAlertCandidate(f)) this.seenAlertIds.add(f.id);
      }
      return;
    }

    // AIS WebSocket streams trickle initial ship inventory over the first ~20s after socket open;
    // seed those quietly so cold boot never spams alerts.
    if (sourceKey === 'maritime-ws' && now - firstSeenAt < 20_000) {
      for (const f of features) {
        if (isAlertCandidate(f)) this.seenAlertIds.add(f.id);
      }
      return;
    }

    for (const f of features) {
      if (this.seenAlertIds.has(f.id) || !isAlertCandidate(f)) continue;
      this.seenAlertIds.add(f.id);

      const badge = f.layer === 'earthquakes' ? 'SEISMIC ALERT' : 'DISASTER ALERT';

      const corridor = typeof f.meta?.corridor === 'string' ? f.meta.corridor : '';
      const baseSubtitle = f.subtitle ?? f.source;
      const subtitle =
        corridor && !baseSubtitle.includes(corridor)
          ? `${corridor} · ${baseSubtitle}`
          : baseSubtitle;

      const alert: BreakingAlertItem = {
        id: f.id,
        severity: f.severity === 'critical' ? 'critical' : 'high',
        badge,
        title: f.title,
        subtitle,
        lat: f.lat,
        lon: f.lon,
        timestamp: now,
      };

      this.publish({ type: 'breaking_alert', alert });
    }

    // Bound memory of seenAlertIds
    if (this.seenAlertIds.size > 5_000) {
      const keep = [...this.seenAlertIds].slice(-2_500);
      this.seenAlertIds.clear();
      for (const id of keep) this.seenAlertIds.add(id);
    }
  }
}
