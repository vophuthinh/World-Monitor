import { buildPortWatchWhereClause } from '../collectors/portwatch';
import { NAMED_APP_UA, fetchJsonWithTimeout, type HttpFetchOptions } from './http';
import type { ForecastVerificationLedger } from './forecast-ledger';

/**
 * Reads real outcomes back from the sources that publish them, so the ledger scores forecasts against facts
 * that were not part of the forecast itself:
 *  - Manifold binary markets: the market's own resolution (YES / NO).
 *  - cyber_7d: the full CISA KEV catalogue, not only the CVEs the feed happens to rank.
 *  - corridor_72h: the PortWatch transit count of the three days after the forecast.
 */
export type FetchJson = <T>(url: string, options?: HttpFetchOptions) => Promise<T>;

const KEV_URL = 'https://www.cisa.gov/sites/default/files/feeds/known_exploited_vulnerabilities.json';
const MANIFOLD_MARKET_URL = 'https://api.manifold.markets/v0/market/';
const PORTWATCH_CHOKEPOINTS_URL =
  'https://services9.arcgis.com/weJ1QsnbMYJlCHdG/ArcGIS/rest/services/Daily_Chokepoints_Data/FeatureServer/0/query';
const DAY_MS = 86_400_000;
/** A transit count this far under its 30-day baseline counts as a realised disruption. */
const DISRUPTION_TRANSIT_DELTA_PCT = -15;
/** PortWatch publishes with a lag; after this long without the days we need, the forecast is left unscored. */
const CORRIDOR_GIVE_UP_AFTER_MS = 30 * DAY_MS;
const MAX_MANIFOLD_LOOKUPS_PER_RUN = 15;

const unscorable = new Set<string>();

interface ManifoldMarket {
  isResolved?: boolean;
  resolution?: string;
}

export async function settleManifold(
  ledger: ForecastVerificationLedger,
  nowMs: number,
  fetchJson: FetchJson,
): Promise<number> {
  const due = ledger
    .getPendingRecords('prediction_manifold')
    .filter((r) => r.horizonAt <= nowMs && !unscorable.has(r.targetKey))
    .slice(0, MAX_MANIFOLD_LOOKUPS_PER_RUN);
  let settled = 0;
  for (const record of due) {
    const id = record.targetKey.replace(/^manifold:/, '');
    if (!/^[A-Za-z0-9_-]{4,40}$/.test(id)) continue;
    try {
      const market = await fetchJson<ManifoldMarket>(`${MANIFOLD_MARKET_URL}${id}`, {
        timeoutMs: 10_000,
        retries: 0,
        userAgent: NAMED_APP_UA,
      });
      if (!market.isResolved) continue;
      if (market.resolution === 'YES' || market.resolution === 'NO') {
        settled += ledger.settleRecord('prediction_manifold', record.targetKey, market.resolution === 'YES' ? 1 : 0, nowMs);
      } else {
        // CANCEL or a partial (MKT) resolution has no yes/no answer to score against
        unscorable.add(record.targetKey);
      }
    } catch {
      // Source down or slow: try again next run
    }
  }
  return settled;
}

interface KevCatalog {
  vulnerabilities?: Array<{ cveID?: string }>;
}

export async function settleCyber(
  ledger: ForecastVerificationLedger,
  nowMs: number,
  fetchJson: FetchJson,
): Promise<number> {
  const pending = ledger.getPendingRecords('cyber_7d');
  if (pending.length === 0) return 0;
  let kev: Set<string>;
  try {
    const catalog = await fetchJson<KevCatalog>(KEV_URL, { timeoutMs: 25_000, retries: 1, userAgent: NAMED_APP_UA });
    kev = new Set((catalog.vulnerabilities ?? []).map((v) => (v.cveID ?? '').toUpperCase()).filter(Boolean));
    // A near-empty catalogue means a failed or partial download, not "nothing is in KEV"
    if (kev.size < 100) return 0;
  } catch {
    return 0;
  }
  let settled = 0;
  for (const record of pending) {
    const inKev = kev.has(record.targetKey.toUpperCase());
    if (inKev) settled += ledger.settleRecord('cyber_7d', record.targetKey, 1, nowMs);
    else if (nowMs >= record.horizonAt) settled += ledger.settleRecord('cyber_7d', record.targetKey, 0, nowMs);
  }
  return settled;
}

interface ChokepointRow {
  attributes?: { portid?: string; year?: number; month?: number; day?: number; n_total?: number | string | null };
}

function isoDay(year: number, month: number, day: number): string {
  return `${year}-${String(month).padStart(2, '0')}-${String(day).padStart(2, '0')}`;
}

export async function settleCorridors(
  ledger: ForecastVerificationLedger,
  nowMs: number,
  fetchJson: FetchJson,
): Promise<number> {
  const due = ledger
    .getPendingRecords('corridor_72h')
    .filter((r) => r.meta && nowMs >= r.horizonAt && nowMs - r.horizonAt <= CORRIDOR_GIVE_UP_AFTER_MS);
  if (due.length === 0) return 0;
  const portIds = [...new Set(due.flatMap((r) => r.meta!.portIds))];
  const url =
    `${PORTWATCH_CHOKEPOINTS_URL}?where=${encodeURIComponent(buildPortWatchWhereClause(portIds, nowMs))}` +
    '&outFields=year,month,day,portid,n_total&maxRecordCountFactor=5&f=json';
  const totals = new Map<string, number>();
  try {
    const resp = await fetchJson<{ features?: ChokepointRow[]; error?: unknown }>(url, {
      timeoutMs: 18_000,
      retries: 1,
      userAgent: NAMED_APP_UA,
    });
    if (resp.error) return 0;
    for (const feature of resp.features ?? []) {
      const a = feature.attributes;
      const total = Number(a?.n_total);
      if (!a?.portid || !a.year || !a.month || !a.day || !Number.isFinite(total) || total < 0) continue;
      totals.set(`${a.portid}|${isoDay(a.year, a.month, a.day)}`, total);
    }
  } catch {
    return 0;
  }

  let settled = 0;
  for (const record of due) {
    const meta = record.meta!;
    const issue = Date.parse(`${meta.issueDate}T00:00:00Z`);
    if (!Number.isFinite(issue) || meta.baselineTotal <= 0) continue;
    const days = [1, 2, 3].map((n) => new Date(issue + n * DAY_MS).toISOString().slice(0, 10));
    let realised = 0;
    let complete = true;
    for (const portId of meta.portIds) {
      const values = days.map((d) => totals.get(`${portId}|${d}`));
      if (values.some((v) => v === undefined)) {
        complete = false;
        break;
      }
      realised += (values as number[]).reduce((s, v) => s + v, 0) / values.length;
    }
    if (!complete) continue;
    const deltaPct = ((realised - meta.baselineTotal) / meta.baselineTotal) * 100;
    settled += ledger.settleRecord('corridor_72h', record.targetKey, deltaPct <= DISRUPTION_TRANSIT_DELTA_PCT ? 1 : 0, nowMs);
  }
  return settled;
}

export async function settleLedgerOutcomes(
  ledger: ForecastVerificationLedger,
  nowMs = Date.now(),
  fetchJson: FetchJson = fetchJsonWithTimeout,
): Promise<{ manifold: number; cyber: number; corridor: number }> {
  return {
    manifold: await settleManifold(ledger, nowMs, fetchJson),
    cyber: await settleCyber(ledger, nowMs, fetchJson),
    corridor: await settleCorridors(ledger, nowMs, fetchJson),
  };
}
