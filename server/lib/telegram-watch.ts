import { existsSync, readFileSync } from 'node:fs';
import { mkdir, rename, writeFile } from 'node:fs/promises';
import { resolve } from 'node:path';
import type {
  CollectorId,
  HptCompanyIntelSnapshot,
  MarketSnapshot,
  NewsItem,
  PolicyLegalSnapshot,
  CloudflareRadarSnapshot,
  TechCyberSnapshot,
  VietnamEnvSnapshot,
} from '@shared/types';
import type { GeoPointFeature } from '@shared/types';
import type { SnapshotStore } from '../cache/snapshot-store';
import { buildVietnamCyberForecard } from '@shared/cyber-ai-forecard';
import { sanitizeHttpUrl } from './http';
import type { TelegramAlertEngine } from './telegram-alerter';

export interface WatchAlert {
  key: string;
  html: string;
}

// shortcut: fixed watchlist and thresholds; the UI watchlist lives in the browser only. Move to .env if they need changing often.
const WATCHLIST = new Set(['FPT', 'VCB', 'HPG', 'HPT']);
const MIN_TENDER_FIT = 60;
const OFFICES = [
  { lat: 21.03, lon: 105.85 }, // Hà Nội
  { lat: 10.78, lon: 106.7 }, // TP.HCM
];
const OFFICE_RADIUS_KM = 300;
const DAY_MS = 86_400_000;
const IT_POLICY_RE = /an ninh mạng|an toàn thông tin|dữ liệu|chuyển đổi số|điện toán đám mây|trí tuệ nhân tạo|công nghệ thông tin/i;

const esc = (s: string) => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');

function alert(key: string, header: string, title: string, detail: string, rawUrl?: string): WatchAlert {
  const url = sanitizeHttpUrl(rawUrl);
  return {
    key,
    html: [
      `<b>${esc(header)}</b>`,
      esc(title),
      detail ? esc(detail) : '',
      url ? `<a href="${esc(url)}">Xem nguồn</a>` : '',
    ].filter(Boolean).join('\n'),
  };
}

function distanceKm(aLat: number, aLon: number, bLat: number, bLon: number): number {
  const rad = Math.PI / 180;
  const x = (bLon - aLon) * rad * Math.cos(((aLat + bLat) / 2) * rad);
  return Math.hypot(x, (bLat - aLat) * rad) * 6371;
}

/** High-severity alerts per rule. A rule is absent while its source has no data, so it is not baselined early. */
export function buildWatchAlerts(collectorId: string, store: SnapshotStore, now: number): Record<string, WatchAlert[]> {
  const get = <T>(id: CollectorId) => store.get<T>(id, now);
  const fresh = (ts: number, days: number) => now - ts <= days * DAY_MS;

  if (collectorId === 'tech-cyber') {
    const techCyber = get<TechCyberSnapshot>('tech-cyber');
    if (!techCyber) return {};
    const { imminentCves } = buildVietnamCyberForecard({
      techCyber,
      cloudflareRadar: get<CloudflareRadarSnapshot>('cloudflare-radar'),
      now,
    });
    return {
      cve: imminentCves
        .filter((c) => c.isVnEnterpriseStack && fresh(c.publishedAt, 14)
          && (c.inCisaKev || ((c.cvssScore ?? 0) >= 9 && (c.epssPercent ?? 0) >= 50)))
        .map((c) => alert(`cve:${c.cveId}`, `🛡 LỖ HỔNG ${c.matchedStackLabel ?? ''}`, `${c.cveId} · ${c.title}`, c.reasonsVi.join(' · '), c.url)),
    };
  }

  if (collectorId === 'hpt-intel') {
    const procurement = get<HptCompanyIntelSnapshot>('hpt-intel')?.publicProcurement;
    if (!procurement) return {};
    return {
      tender: procurement.openIctTenders
        .filter((t) => (t.fitScore ?? 0) >= MIN_TENDER_FIT)
        .map((t) => alert(`tender:${t.tbmtCode}`, `💼 GÓI THẦU PHÙ HỢP (${t.fitScore})`, t.title,
          [t.procuringEntity, t.priceDisplay, t.countdownLabel].filter(Boolean).join(' · '), t.muasamcongUrl)),
    };
  }

  if (collectorId === 'policy-legal') {
    const policy = get<PolicyLegalSnapshot>('policy-legal');
    if (!policy) return {};
    return {
      policy: policy.items
        // docCode keeps real legal documents and drops news articles about them.
        .filter((p) => p.docCode && fresh(p.publishedAt, 7) && IT_POLICY_RE.test(p.title))
        .map((p) => alert(`legal:${p.id}`, `📜 ${p.typeBadge}`, p.title, p.issuingBody ?? p.source, p.url)),
    };
  }

  if (collectorId === 'markets-crypto') {
    const calendar = get<MarketSnapshot>('markets-crypto')?.vnCorporateCalendar;
    if (!calendar) return {};
    return {
      stock: [
        ...calendar.upcomingEvents
          .filter((e) => WATCHLIST.has(e.symbol) && e.isUpcoming && e.exRightDate)
          .map((e) => alert(`event:${e.id}`, `📅 ${e.symbol}: GDKHQ ${e.exRightDate}`, e.typeLabel, e.note)),
        ...calendar.insiderDeals
          .filter((d) => WATCHLIST.has(d.symbol) && fresh(Date.parse(d.date), 7))
          .map((d) => alert(`insider:${d.id}`, `👤 ${d.symbol}: giao dịch nội bộ`, d.title, d.date, d.url)),
      ],
    };
  }

  if (collectorId === 'rss-news') {
    const news = get<NewsItem[]>('rss-news');
    if (!news) return {};
    return {
      stockNews: news
        .filter((n) => fresh(n.publishedAt, 1) && (n.sentimentScore ?? 0) <= -0.5 && n.tickers?.some((t) => WATCHLIST.has(t)))
        .map((n) => alert(`news:${n.id}`, `📉 TIN XẤU ${n.tickers!.filter((t) => WATCHLIST.has(t)).join(', ')}`, n.titleVi ?? n.title, n.source, n.url)),
    };
  }

  if (collectorId === 'vietnam-env') {
    const env = get<VietnamEnvSnapshot>('vietnam-env');
    if (!env?.alerts) return {};
    return {
      storm: env.alerts
        .filter((a) => a.severity === 'critical' && fresh(a.publishedAt, 1))
        .map((a) => alert(`storm:${a.id}`, `🌀 ${a.badge}`, a.title, a.source, a.url)),
    };
  }

  if (collectorId === 'natural-events') {
    const events = get<GeoPointFeature[]>('natural-events');
    if (!events) return {};
    return {
      hazard: events
        .filter((e) => (e.severity === 'critical' || e.severity === 'high')
          && (e.category === 'severeStorms' || e.category === 'floods' || e.category === 'earthquakes')
          && OFFICES.some((o) => distanceKm(o.lat, o.lon, e.lat, e.lon) <= OFFICE_RADIUS_KM))
        .map((e) => alert(`hazard:${e.id}`, '⚠️ THIÊN TAI GẦN VĂN PHÒNG', e.title, e.source ?? '', e.url)),
    };
  }

  return {};
}

const MAX_SENT_KEYS = 1_000;

/**
 * Sends each watch alert once; state is kept in `.cache/telegram-watch.json` so restarts do not repeat it.
 * The first pass of each rule only records what already exists, so boot never floods the chat.
 */
export class WatchAlerter {
  private readonly filePath: string;
  private state: { baselined: string[]; seen: string[] } = { baselined: [], seen: [] };
  private chain: Promise<void> = Promise.resolve();

  constructor(cacheDir: string, private readonly alerter: Pick<TelegramAlertEngine, 'sendMessageHtml'>) {
    this.filePath = resolve(cacheDir, 'telegram-watch.json');
    try {
      if (existsSync(this.filePath)) {
        const parsed = JSON.parse(readFileSync(this.filePath, 'utf8')) as { baselined?: unknown; seen?: unknown };
        if (Array.isArray(parsed.baselined) && Array.isArray(parsed.seen)) {
          this.state = { baselined: parsed.baselined, seen: parsed.seen };
        }
      }
    } catch {
      // Corrupt file: rules baseline again, nothing is re-sent.
    }
  }

  evaluate(collectorId: string, store: SnapshotStore, now = Date.now()): Promise<void> {
    this.chain = this.chain.then(async () => {
      for (const [rule, alerts] of Object.entries(buildWatchAlerts(collectorId, store, now))) {
        const unseen = alerts.filter((a) => !this.state.seen.includes(a.key));
        if (!this.state.baselined.includes(rule)) {
          this.state.baselined.push(rule);
          this.state.seen.push(...unseen.map((a) => a.key));
        } else {
          // At most 3 per run; the rest stay unseen and go out on the next refresh.
          for (const a of unseen.slice(0, 3)) {
            // retryable_failure also covers missing credentials: try again on the next run.
            if ((await this.alerter.sendMessageHtml(a.html)) !== 'retryable_failure') this.state.seen.push(a.key);
          }
        }
        this.state.seen = this.state.seen.slice(-MAX_SENT_KEYS);
        await this.save();
      }
    }).catch((err) => console.error('[telegram] watch alert failed:', err instanceof Error ? err.message : String(err)));
    return this.chain;
  }

  private async save(): Promise<void> {
    const tmp = `${this.filePath}.${process.pid}.tmp`;
    await mkdir(resolve(this.filePath, '..'), { recursive: true });
    await writeFile(tmp, JSON.stringify(this.state), 'utf8');
    await rename(tmp, this.filePath);
  }
}
