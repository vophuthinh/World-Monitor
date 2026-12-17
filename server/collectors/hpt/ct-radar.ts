import dnsPromises from 'node:dns/promises';
import { analyzeCtCertificateEntries, type RawCtLogCertificate } from '@shared/domain-phishing-radar';
import type { HptBrandRadarSummary, HptCtDomainEntry } from '@shared/types';
import { sanitizeSourceError } from '../../cache/snapshot-store';
import { DEFAULT_BROWSER_UA, fetchJsonWithTimeout } from '../../lib/http';

const CT_CACHE_TTL_MS = 6 * 3_600_000; // Polite 6h cadence for public crt.sh logs
const CT_TIMEOUT_MS = 40_000;
const CT_QUERY_ATTEMPTS = 2;
let retryDelayMs = 8_000;
export const CERTSTREAM_WS_URL = 'wss://certstream.calidog.io';
const CERTSTREAM_SAMPLE_MS = 2_000;
const CERTSTREAM_BUFFER_MAX = 300;
const DNS_CHECK_TIMEOUT_MS = 1_500;
const MAX_LOOKALIKE_DOMAINS = 12;

const crtShUrl = (q: string) => `https://crt.sh/?q=${encodeURIComponent(q)}&output=json`;
const CT_QUERIES = [
  { url: crtShUrl('%.hpt.vn'), maxRows: 250 },
  { url: crtShUrl('%hpt-vn%'), maxRows: 150 },
  { url: crtShUrl('%hptvietnam%'), maxRows: 150 },
  { url: crtShUrl('%hptcyber%'), maxRows: 150 },
  { url: crtShUrl('%hptgroup%'), maxRows: 150 },
];

export interface CertStreamSocketLike {
  addEventListener(type: string, listener: (event?: any) => void): void;
  close(): void;
}

export interface DnsResolverLike {
  resolve4(hostname: string): Promise<string[]>;
  resolveMx(hostname: string): Promise<Array<{ exchange: string; priority: number }>>;
}

export interface CtBrandRadarOptions {
  createWebSocket?: (url: string) => CertStreamSocketLike;
  certStreamUrl?: string;
  sampleDurationMs?: number;
  dnsResolver?: DnsResolverLike;
}

let cachedRadar: HptBrandRadarSummary | null = null;
let lastAttemptMs = 0;
let certStreamBuffer: RawCtLogCertificate[] = [];

export function setCtRetryDelayForTest(ms: number): void {
  retryDelayMs = ms;
}

export function resetCtBrandRadarCacheForTest(): void {
  cachedRadar = null;
  lastAttemptMs = 0;
  certStreamBuffer = [];
}

const CERTSTREAM_DOMAIN_CANDIDATE_RE = /(\.vn$|^xn--|\.xn--|hpt)/i;

export function extractCertStreamCandidateRows(rawMessage: unknown): RawCtLogCertificate[] {
  let msg = rawMessage;
  if (typeof msg === 'string') {
    try {
      msg = JSON.parse(msg) as unknown;
    } catch {
      return [];
    }
  }
  if (!msg || typeof msg !== 'object') return [];
  const rec = msg as Record<string, any>;
  if (rec.message_type !== 'certificate_update') return [];

  const allDomains: unknown[] = Array.isArray(rec.data?.leaf_cert?.all_domains)
    ? rec.data.leaf_cert.all_domains
    : [];
  const matched = allDomains
    .filter((d): d is string => typeof d === 'string')
    .map((d) => d.trim().toLowerCase().replace(/\.$/, ''))
    .filter((d) => Boolean(d) && CERTSTREAM_DOMAIN_CANDIDATE_RE.test(d));

  if (matched.length === 0) return [];

  const issuerObj = rec.data?.leaf_cert?.issuer;
  const issuerName =
    typeof issuerObj?.CN === 'string' && issuerObj.CN.trim()
      ? `CN=${issuerObj.CN.trim()}`
      : typeof issuerObj?.O === 'string' && issuerObj.O.trim()
        ? `O=${issuerObj.O.trim()}`
        : typeof issuerObj?.aggregated === 'string'
          ? issuerObj.aggregated
          : undefined;
  const seenSec = Number(rec.data?.seen);
  const entryTimestamp =
    Number.isFinite(seenSec) && seenSec > 0
      ? new Date(seenSec * 1000).toISOString()
      : new Date().toISOString();

  return [
    {
      name_value: matched.join('\n'),
      issuer_name: issuerName,
      entry_timestamp: entryTimestamp,
    },
  ];
}

/**
 * Bounded 2-second CertStream sampler (`wss://certstream.calidog.io`) that captures `.vn`, `xn--`,
 * and `hpt` certificate issuances so 1-char `.vn` typosquats and Punycode homographs missed by
 * `crt.sh` substring search are fed into the brand phishing scorer.
 * Disabled under `VITEST === 'true'` unless an explicit `createWebSocket` mock/factory is supplied.
 */
export async function sampleCertStreamCertificates(options?: {
  url?: string;
  durationMs?: number;
  maxCerts?: number;
  createWebSocket?: (url: string) => CertStreamSocketLike;
}): Promise<RawCtLogCertificate[]> {
  if (process.env.VITEST === 'true' && !options?.createWebSocket) {
    return [];
  }
  const createWs =
    options?.createWebSocket ??
    (typeof globalThis.WebSocket === 'function'
      ? (u: string) => new WebSocket(u) as unknown as CertStreamSocketLike
      : null);
  if (!createWs) return [];

  const url = options?.url ?? CERTSTREAM_WS_URL;
  const durationMs = Math.max(10, Math.min(options?.durationMs ?? CERTSTREAM_SAMPLE_MS, 5_000));
  const maxCerts = options?.maxCerts ?? 120;
  const collected: RawCtLogCertificate[] = [];

  return new Promise<RawCtLogCertificate[]>((resolve) => {
    let settled = false;
    let ws: CertStreamSocketLike | null = null;
    let timer: ReturnType<typeof setTimeout> | null = null;

    const finish = () => {
      if (settled) return;
      settled = true;
      if (timer) clearTimeout(timer);
      try {
        ws?.close();
      } catch {
        // Ignore close errors
      }
      if (collected.length > 0) {
        certStreamBuffer = [...collected, ...certStreamBuffer].slice(0, CERTSTREAM_BUFFER_MAX);
      }
      resolve(collected);
    };

    timer = setTimeout(finish, durationMs);
    if (typeof (timer as { unref?: () => void }).unref === 'function') {
      (timer as { unref: () => void }).unref();
    }

    try {
      ws = createWs(url);
      ws.addEventListener('message', (event: any) => {
        if (settled) return;
        const payload = event && typeof event === 'object' && 'data' in event ? event.data : event;
        const rows = extractCertStreamCandidateRows(payload);
        if (rows.length > 0) {
          collected.push(...rows);
          if (collected.length >= maxCerts) {
            finish();
          }
        }
      });
      ws.addEventListener('error', finish);
      ws.addEventListener('close', finish);
    } catch {
      finish();
    }
  });
}

function withTimeoutFallback<T>(promise: Promise<T>, timeoutMs: number, fallback: T): Promise<T> {
  return new Promise<T>((resolve) => {
    let done = false;
    const timer = setTimeout(() => {
      if (!done) {
        done = true;
        resolve(fallback);
      }
    }, timeoutMs);
    if (typeof (timer as { unref?: () => void }).unref === 'function') {
      (timer as { unref: () => void }).unref();
    }
    promise
      .then((val) => {
        if (!done) {
          done = true;
          clearTimeout(timer);
          resolve(val);
        }
      })
      .catch(() => {
        if (!done) {
          done = true;
          clearTimeout(timer);
          resolve(fallback);
        }
      });
  });
}

export async function enrichLookalikeDomainsWithDns(
  entries: readonly HptCtDomainEntry[],
  options?: {
    timeoutMs?: number;
    maxDomains?: number;
    resolver?: DnsResolverLike;
  },
): Promise<HptCtDomainEntry[]> {
  const capped = entries.slice(0, options?.maxDomains ?? MAX_LOOKALIKE_DOMAINS);
  if (capped.length === 0) return [];

  const isMockedDefaultDns =
    'mock' in (dnsPromises.resolve4 as unknown as Record<string, unknown>) ||
    'mock' in (dnsPromises.resolveMx as unknown as Record<string, unknown>);
  if (process.env.VITEST === 'true' && !options?.resolver && !isMockedDefaultDns) {
    return [...capped];
  }

  const resolver: DnsResolverLike = options?.resolver ?? dnsPromises;
  const timeoutMs = options?.timeoutMs ?? DNS_CHECK_TIMEOUT_MS;

  return Promise.all(
    capped.map(async (entry) => {
      const cleanDomain = entry.domain.replace(/^\*\./, '').trim();
      const [ipv4s, mxs] = await Promise.all([
        withTimeoutFallback(
          resolver.resolve4(cleanDomain).catch(() => [] as string[]),
          timeoutMs,
          [] as string[],
        ),
        withTimeoutFallback(
          resolver
            .resolveMx(cleanDomain)
            .catch(() => [] as Array<{ exchange: string; priority: number }>),
          timeoutMs,
          [] as Array<{ exchange: string; priority: number }>,
        ),
      ]);
      const validIps = Array.isArray(ipv4s)
        ? ipv4s.filter((ip) => typeof ip === 'string' && ip.trim().length > 0)
        : [];
      const validMxs = Array.isArray(mxs)
        ? mxs.filter((m) => m && typeof m.exchange === 'string' && m.exchange.trim().length > 0)
        : [];
      const dnsActive = validIps.length > 0 || validMxs.length > 0;
      return {
        ...entry,
        dnsActive,
        ...(validIps[0] ? { resolvedIp: validIps[0] } : {}),
      };
    }),
  );
}

/**
 * Passively inspects public Certificate Transparency (`crt.sh`) logs plus bounded CertStream
 * certificate updates for verified `*.hpt.vn` TLS infrastructure and suspicious brand-impersonation
 * certificates, enriched with active DNS A/MX verification.
 * Never throws; retains previous snapshot if `crt.sh` is temporarily busy.
 */
export async function fetchHptCtBrandRadar(
  now = Date.now(),
  previous?: HptBrandRadarSummary,
  options?: CtBrandRadarOptions,
): Promise<HptBrandRadarSummary | undefined> {
  const baseline = cachedRadar ?? previous;
  if (baseline && now - baseline.updatedAt < CT_CACHE_TTL_MS && !baseline.retained && !baseline.partial) {
    return baseline;
  }
  if (lastAttemptMs > 0 && now - lastAttemptMs < 30 * 60_000) {
    return baseline;
  }
  lastAttemptMs = now;

  const certStreamPromise = sampleCertStreamCertificates({
    url: options?.certStreamUrl,
    durationMs: options?.sampleDurationMs,
    createWebSocket: options?.createWebSocket,
  }).catch(() => [] as RawCtLogCertificate[]);

  // One at a time: crt.sh is slow (10-30s a query) and answers 502 under load.
  const rows: RawCtLogCertificate[] = [];
  let succeeded = 0;
  let primaryOk = false;
  for (const [index, { url, maxRows }] of CT_QUERIES.entries()) {
    // crt.sh often answers 404/502 or stalls under load and works a few seconds later: try each query twice.
    for (let attempt = 0; attempt < CT_QUERY_ATTEMPTS; attempt += 1) {
      if (attempt > 0) await new Promise((r) => setTimeout(r, retryDelayMs));
      try {
        const value = await fetchJsonWithTimeout<RawCtLogCertificate[]>(url, {
          timeoutMs: CT_TIMEOUT_MS,
          retries: 0,
          maxBytes: 25 * 1024 * 1024,
          userAgent: DEFAULT_BROWSER_UA,
        });
        if (!Array.isArray(value)) continue;
        succeeded += 1;
        if (index === 0) primaryOk = true;
        rows.push(...value.slice(0, maxRows));
        break;
      } catch {
        // retried, then counted as a failed query below
      }
    }
  }

  await certStreamPromise;
  const combinedRows = [...rows, ...certStreamBuffer];

  if (succeeded === 0 && combinedRows.length === 0) {
    if (baseline) cachedRadar = { ...baseline, retained: true };
    return cachedRadar ?? undefined;
  }

  const partial = succeeded < CT_QUERIES.length;
  const analyzed = analyzeCtCertificateEntries(combinedRows, 'hpt.vn');
  // On a partial outage keep earlier findings the failed queries would have returned.
  // Fresh entries go first so a new lookalike is not cut off by the cap.
  const merge = (fresh: HptCtDomainEntry[], old: HptCtDomainEntry[] | undefined, cap: number) =>
    partial && old
      ? [...new Map([...old, ...fresh].map((e) => [e.domain, e])).values()]
          .sort((x, y) => Number(!fresh.includes(x)) - Number(!fresh.includes(y)))
          .slice(0, cap)
      : fresh.slice(0, cap);

  const mergedLookalikes = merge(
    analyzed.suspiciousLookalikes,
    baseline?.suspiciousLookalikes,
    MAX_LOOKALIKE_DOMAINS,
  );
  const dnsEnrichedLookalikes = await enrichLookalikeDomainsWithDns(mergedLookalikes, {
    maxDomains: MAX_LOOKALIKE_DOMAINS,
    resolver: options?.dnsResolver,
  });

  const next: HptBrandRadarSummary = {
    verifiedAssets: merge(analyzed.verifiedAssets, baseline?.verifiedAssets, 16),
    suspiciousLookalikes: dnsEnrichedLookalikes,
    scannedCertCount: combinedRows.length,
    updatedAt: now,
    partial,
    queriesOk: succeeded,
    queriesTotal: CT_QUERIES.length,
    primaryOk,
  };
  cachedRadar = next;
  return next;
}

/**
 * Non-blocking read for the HPT collector: returns the last known radar at once and
 * refreshes in the background, so a result shows up on a later collector cycle.
 */
export function getHptCtBrandRadar(
  now = Date.now(),
  previous?: HptBrandRadarSummary,
): HptBrandRadarSummary | undefined {
  const current = cachedRadar ?? previous;
  void fetchHptCtBrandRadar(now, previous).catch((err) => {
    console.warn(`[hpt] CT radar refresh failed: ${sanitizeSourceError(err)}`);
  });
  return current;
}
