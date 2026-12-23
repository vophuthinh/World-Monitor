import { lookup as dnsLookup } from 'node:dns';
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { Agent } from 'undici';
import { setBounded } from './bounded-map';

export const DEFAULT_BROWSER_UA =
  'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/134.0.0.0 Safari/537.36';

/**
 * Named application User-Agent required by GDACS (whose F5 bot defense serves an HTML
 * JS challenge to browser UAs) and polite public APIs (USGS, NASA EONET, World Bank).
 */
export const NAMED_APP_UA = 'WorldMonitor-VN/1.0 (+https://localhost:8787; open-source-tactical-monitor)';

export const DEFAULT_MAX_BYTES = 10 * 1024 * 1024;

export interface HttpFetchOptions {
  method?: 'GET' | 'POST';
  body?: string;
  timeoutMs?: number;
  retries?: number;
  retryDelayMs?: number;
  userAgent?: string;
  headers?: Record<string, string>;
  maxBytes?: number;
  allowedHosts?: readonly string[];
  /** The URL carries personal data: never keep it as a pause or cache key (pauses go to disk). */
  sensitiveUrl?: boolean;
}

export type FetchRetryOptions = HttpFetchOptions;

const DANGEROUS_URL_SCHEME_RE = /^(?:javascript|data|vbscript|mailto)\s*:/i;
const MAX_REDIRECT_HOPS = 5;

export function isLinkLocalOrMetadataHost(rawHost: string): boolean {
  const host = rawHost.trim().toLowerCase().replace(/^\[|\]$/g, '').replace(/\.$/, '');
  if (!host) return true;
  if (
    host === 'metadata.google.internal' ||
    host === 'metadata' ||
    host.endsWith('.internal') ||
    /^169\.254\./.test(host) ||
    /^::ffff:(?:169\.254\.|a9fe:)/i.test(host) ||
    /^fe[89ab][0-9a-f]:/i.test(host)
  ) {
    return true;
  }
  return false;
}

/** IPv4 inside IPv6 (::ffff:7f00:1, ::ffff:127.0.0.1, 64:ff9b::7f00:1, ::7f00:1) as dotted quad; Node's URL parser emits the hex form. */
function embeddedIpv4(host: string): string | undefined {
  const dotted = host.match(/^(?:::ffff:|64:ff9b::|::)(\d+\.\d+\.\d+\.\d+)$/i);
  if (dotted) return dotted[1];
  const hex = host.match(/^(?:::ffff:|64:ff9b::|::)([0-9a-f]{1,4}):([0-9a-f]{1,4})$/i);
  if (!hex) return undefined;
  const n = (parseInt(hex[1], 16) << 16) | parseInt(hex[2], 16);
  return [n >>> 24, (n >>> 16) & 255, (n >>> 8) & 255, n & 255].join('.');
}

export function isPrivateOrReservedHost(rawHost: string): boolean {
  const host = rawHost.trim().toLowerCase().replace(/^\[|\]$/g, '').replace(/\.$/, '');
  if (!host || isLinkLocalOrMetadataHost(host)) return true;
  if (
    host === 'localhost' ||
    host.endsWith('.localhost') ||
    host.endsWith('.local') ||
    host === '::1' ||
    host === '::' ||
    host === '0:0:0:0:0:0:0:1' ||
    host === '0:0:0:0:0:0:0:0' ||
    /^f[cd][0-9a-f]{2}:/i.test(host)
  ) {
    return true;
  }

  const ipv4Candidate = embeddedIpv4(host) ?? host;
  if (/^\d+(?:\.\d+){3}$/.test(ipv4Candidate)) {
    const parts = ipv4Candidate.split('.').map(Number);
    if (parts.some((n) => !Number.isInteger(n) || n < 0 || n > 255)) return true;
    const [a, b] = parts;
    if (a === 0 || a === 10 || a === 127 || a >= 224) return true;
    if (a === 100 && b >= 64 && b <= 127) return true;
    if (a === 169 && b === 254) return true;
    if (a === 172 && b >= 16 && b <= 31) return true;
    if (a === 192 && b === 168) return true;
  }
  // Numeric/hex/octal single-integer or IPv6 mapped loopback representations
  if (/^(?:0x[0-9a-f]+|\d+)$/i.test(host)) return true;

  return false;
}

// Allowlist, not a denylist: every new keyed source names its key header differently, and a header
// missing from a denylist would leak on a cross-origin redirect.
const CROSS_ORIGIN_SAFE_HEADER_RE =
  /^(?:accept|accept-language|accept-encoding|content-type|user-agent|referer|cache-control|range|if-none-match|if-modified-since)$/i;

/** Like fetch's own redirect handling, but stricter: to another origin, forward only plain request metadata. */
export function stripCredentialHeaders(headers: Record<string, string>): Record<string, string> {
  return Object.fromEntries(Object.entries(headers).filter(([k]) => CROSS_ORIGIN_SAFE_HEADER_RE.test(k)));
}

/**
 * Validates the address a hostname really resolves to, at connect time (no TOCTOU window), so a public
 * name whose DNS points at a private/metadata IP (DNS rebinding) is refused.
 */
export function guardedLookup(
  hostname: string,
  options: any,
  callback: (err: NodeJS.ErrnoException | null, address?: any, family?: number) => void,
): void {
  dnsLookup(hostname, options, (err, address, family) => {
    if (err) return callback(err);
    const list: Array<{ address: string }> = Array.isArray(address) ? address : [{ address: String(address) }];
    const bad = list.find((a) => isPrivateOrReservedHost(a.address));
    if (bad) {
      return callback(
        Object.assign(new Error(`Blocked SSRF: "${hostname}" resolves to private/reserved address`), {
          code: 'ESSRF',
          noRetry: true,
        }),
      );
    }
    callback(null, address, family);
  });
}

// Node's default 250 ms per address is shorter than the RTT to China, so every attempt aborted.
const guardedAgent = new Agent({ connect: { lookup: guardedLookup, autoSelectFamilyAttemptTimeout: 2_000 } });

export function sanitizeHttpUrl(raw: unknown, baseOrigin?: string): string | undefined {
  if (typeof raw !== 'string') return undefined;
  const trimmed = raw.trim();
  if (!trimmed) return undefined;
  const strippedControl = trimmed.replace(/[\u0000-\u001f\u007f]+/g, '');
  if (!strippedControl || DANGEROUS_URL_SCHEME_RE.test(strippedControl)) {
    return undefined;
  }
  try {
    const u = baseOrigin !== undefined ? new URL(trimmed, baseOrigin) : new URL(trimmed);
    if (
      (u.protocol !== 'http:' && u.protocol !== 'https:') ||
      !u.hostname ||
      Boolean(u.username) ||
      Boolean(u.password)
    ) {
      return undefined;
    }
    return u.toString();
  } catch {
    return undefined;
  }
}

export async function readResponseBytesWithLimit(
  response: Response,
  maxBytes: number,
  hostLabel: string,
  onAbort?: () => void,
): Promise<Uint8Array> {
  const rawContentLength = response.headers?.get?.('content-length');
  const declaredBytes = rawContentLength !== null && rawContentLength !== undefined ? Number(rawContentLength) : Number.NaN;
  if (Number.isFinite(declaredBytes) && declaredBytes > maxBytes) {
    if (response.body && typeof response.body.cancel === 'function') {
      await response.body.cancel().catch(() => {});
    }
    onAbort?.();
    throw Object.assign(
      new Error(`Response from ${hostLabel} exceeded maxBytes (${declaredBytes} > ${maxBytes} bytes)`),
      { noRetry: true },
    );
  }

  if (!response.body || typeof response.body.getReader !== 'function') {
    const fallbackText = await response.text();
    const encoded = new TextEncoder().encode(fallbackText);
    if (encoded.byteLength > maxBytes) {
      onAbort?.();
      throw Object.assign(
        new Error(`Response from ${hostLabel} exceeded maxBytes (${encoded.byteLength} > ${maxBytes} bytes)`),
        { noRetry: true },
      );
    }
    return encoded;
  }

  const reader = response.body.getReader();
  const chunks: Uint8Array[] = [];
  let totalBytes = 0;

  try {
    while (true) {
      const { done, value } = await reader.read();
      if (done) break;
      if (!value || value.byteLength === 0) continue;
      totalBytes += value.byteLength;
      if (totalBytes > maxBytes) {
        await reader.cancel().catch(() => {});
        onAbort?.();
        throw Object.assign(
          new Error(`Response from ${hostLabel} exceeded maxBytes (${totalBytes} > ${maxBytes} bytes)`),
          { noRetry: true },
        );
      }
      chunks.push(value);
    }
  } finally {
    try {
      reader.releaseLock();
    } catch {
      // Ignore release errors after cancel
    }
  }

  if (chunks.length === 0) return new Uint8Array(0);
  if (chunks.length === 1) return chunks[0];
  const merged = new Uint8Array(totalBytes);
  let offset = 0;
  for (const chunk of chunks) {
    merged.set(chunk, offset);
    offset += chunk.byteLength;
  }
  return merged;
}

function sleep(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

/**
 * Outbound politeness shared by every caller: collectors hitting one host take turns, a 429 (or a
 * 503 with Retry-After) pauses that host, and a 403 pauses that URL, so a refusal is not hammered.
 * Pauses are saved to `host-pauses.json` (see loadHostPauses), so a restart does not hammer a host that just refused.
 */
const DEFAULT_GAP_MS = 250;
const HOST_GAP_MS: Record<string, number> = {
  'news.google.com': 1_000,
  'vnexpress.net': 1_000,
  'www.reddit.com': 2_000,
  // Small sites whose HTML we read: one request every couple of seconds at most.
  'aistockbubbleindex.com': 2_000,
  'dev.events': 2_000,
  'techmeme.com': 2_000,
  'www.techmeme.com': 2_000,
  'www.eventbrite.com': 2_000,
  'www.investmentbrief.ai': 1_500,
  'api.manifold.markets': 500,
  // muasamcong.mof.gov.vn EGP APIs spaced 5s apart.
  'muasamcong.mof.gov.vn': 5_000,
};
const FIRST_PAUSE_MS = 60_000;
const MAX_BACKOFF_MS = 3_600_000;
const MAX_RETRY_AFTER_MS = 6 * 3_600_000;
const REFUSED_URL_PAUSE_MS = 3_600_000;

const nextSlot = new Map<string, number>();
const paused = new Map<string, { until: number; status: number }>(); // key: host or full URL
const strikes = new Map<string, number>();
let pauseFile: string | null = null;

/** Reads saved pauses and keeps writing them to cacheDir; expired ones are dropped. */
export function loadHostPauses(cacheDir: string): void {
  pauseFile = join(cacheDir, 'host-pauses.json');
  try {
    const rows = JSON.parse(readFileSync(pauseFile, 'utf8')) as Array<[string, { until: number; status: number }]>;
    const now = Date.now();
    for (const [key, p] of rows) if (p && p.until > now && typeof key === 'string') paused.set(key, p);
  } catch {
    // first run or unreadable file: start with no pauses
  }
}

function savePauses(): void {
  if (!pauseFile) return;
  try {
    mkdirSync(dirname(pauseFile), { recursive: true });
    const now = Date.now();
    const live = [...paused].filter(([, p]) => p.until > now);
    writeFileSync(pauseFile, JSON.stringify(live), 'utf8');
  } catch {
    // saving is best effort: a failed write only loses the restart memory
  }
}

/**
 * Conditional GET: a feed that sends an ETag or Last-Modified is asked "changed since?" next time, and
 * a 304 costs the host almost nothing. Bodies are small and the map is bounded, so memory stays ~18 MB.
 */
const MAX_VALIDATED = 60;
const MAX_VALIDATED_BYTES = 300_000;
interface Validated {
  etag?: string;
  lastModified?: string;
  result: { bytes: Uint8Array; text: string; contentType: string; status: number };
}
const validated = new Map<string, Validated>();

// Off under Vitest, like the scheduler's startup stagger: mocked fetches need no politeness.
let spacing = process.env.VITEST !== 'true';

export function resetHostGuard(options: { spacing?: boolean } = {}): void {
  spacing = options.spacing ?? process.env.VITEST !== 'true';
  nextSlot.clear();
  paused.clear();
  strikes.clear();
  validated.clear();
  pauseFile = null;
}

function assertNotPaused(url: string, host: string): void {
  const now = Date.now();
  const pause = [paused.get(host), paused.get(url)].find((p) => p && p.until > now);
  if (!pause) return;
  const left = pause.until - now;
  const seconds = Math.ceil(left / 1000);
  throw Object.assign(new Error(`HTTP ${pause.status} from ${host}: paused for ${seconds}s, request not sent`), {
    status: pause.status,
    retryAfter: String(seconds),
    noRetry: true,
  });
}

/** Returns a promise only when the caller has to queue, so an idle host is fetched synchronously. */
function waitForTurn(url: string): Promise<void> | undefined {
  const host = new URL(url).hostname;
  assertNotPaused(url, host);
  if (!spacing) return;
  const now = Date.now();
  const at = Math.max(now, nextSlot.get(host) ?? 0);
  setBounded(nextSlot, host, at + (HOST_GAP_MS[host] ?? DEFAULT_GAP_MS), 1_000);
  if (at <= now) return;
  // Check again: the host may have refused an earlier request while this one queued.
  return sleep(at - now).then(() => assertNotPaused(url, host));
}

function noteResponse(
  url: string,
  status: number,
  retryAfter: string | null | undefined,
  sensitiveUrl = false,
): void {
  const host = new URL(url).hostname;
  const now = Date.now();
  if (status < 400) {
    strikes.delete(host);
    return;
  }
  const seconds = Number(retryAfter || Number.NaN);
  const asked = Number.isFinite(seconds) ? seconds * 1000 : Date.parse(retryAfter ?? '') - now;
  if (status === 429 || (status === 503 && asked > 0)) {
    // Replies to requests already in flight belong to the same burst: do not escalate on them.
    const active = (paused.get(host)?.until ?? 0) > now;
    const strike = (strikes.get(host) ?? 0) + (active ? 0 : 1);
    setBounded(strikes, host, strike, 1_000);
    const ms =
      asked > 0
        ? Math.min(asked, MAX_RETRY_AFTER_MS)
        : Math.min(FIRST_PAUSE_MS * 2 ** Math.max(0, strike - 1), MAX_BACKOFF_MS);
    setBounded(paused, host, { until: Math.max(now + ms, paused.get(host)?.until ?? 0), status }, 1_000);
    savePauses();
  } else if (status === 403 && !sensitiveUrl) {
    setBounded(paused, url, { until: now + REFUSED_URL_PAUSE_MS, status }, 1_000);
    savePauses();
  }
}

export function decodeHttpBytes(bytes: Uint8Array): string {
  if (bytes.length >= 2 && bytes[0] === 0xff && bytes[1] === 0xfe) {
    return new TextDecoder('utf-16le').decode(bytes).replace(/^\uFEFF/, '');
  }
  if (bytes.length >= 2 && bytes[0] === 0xfe && bytes[1] === 0xff) {
    return new TextDecoder('utf-16be').decode(bytes).replace(/^\uFEFF/, '');
  }
  return new TextDecoder('utf-8').decode(bytes).replace(/^\uFEFF/, '');
}

async function fetchRawWithTimeout(url: string, options: HttpFetchOptions = {}): Promise<{
  bytes: Uint8Array;
  text: string;
  contentType: string;
  status: number;
}> {
  const {
    method = 'GET',
    body,
    timeoutMs = 12_000,
    retries = 1,
    retryDelayMs = 450,
    userAgent = NAMED_APP_UA,
    headers = {},
    maxBytes = DEFAULT_MAX_BYTES,
    allowedHosts,
    sensitiveUrl = false,
  } = options;

  const hostLabelOf = (targetUrl: string): string => {
    try {
      return new URL(targetUrl).hostname;
    } catch {
      return 'upstream';
    }
  };
  const normalizedAllowedHosts = allowedHosts?.map((h) => h.trim().toLowerCase()).filter(Boolean);
  const callerConditional = Object.keys(headers).some((k) => /^if-(?:none-match|modified-since)$/i.test(k));
  const cacheable = method === 'GET' && body === undefined && !callerConditional && !sensitiveUrl;
  const known = cacheable ? validated.get(url) : undefined;
  const conditionalHeaders: Record<string, string> = {
    ...(known?.etag ? { 'If-None-Match': known.etag } : {}),
    ...(known?.lastModified ? { 'If-Modified-Since': known.lastModified } : {}),
  };

  let lastError: unknown;
  for (let attempt = 0; attempt <= retries; attempt += 1) {
    if (attempt > 0 && retryDelayMs > 0) {
      await sleep(retryDelayMs * attempt);
    }
    const byteAbort = new AbortController();
    try {
      let currentUrl = url;
      let currentMethod: 'GET' | 'POST' = method;
      let currentBody = body;
      let response: Response | null = null;
      let hostLabel = hostLabelOf(currentUrl);

      if (normalizedAllowedHosts && normalizedAllowedHosts.length > 0) {
        const initialHost = hostLabel.toLowerCase();
        if (isLinkLocalOrMetadataHost(initialHost) || !normalizedAllowedHosts.includes(initialHost)) {
          throw Object.assign(
            new Error(`Request host "${initialHost}" is not permitted by allowedHosts`),
            { noRetry: true },
          );
        }
      }

      const originUrl = new URL(url).origin;
      for (let hop = 0; hop <= MAX_REDIRECT_HOPS; hop += 1) {
        const crossOrigin = new URL(currentUrl).origin !== originUrl;
        hostLabel = hostLabelOf(currentUrl);
        const turn = waitForTurn(currentUrl);
        if (turn) await turn;
        // Timeout per hop, started after the turn: time spent queueing is not the upstream being slow.
        const signal =
          typeof AbortSignal.any === 'function'
            ? AbortSignal.any([AbortSignal.timeout(timeoutMs), byteAbort.signal])
            : AbortSignal.timeout(timeoutMs);
        const hopResp = await fetch(currentUrl, {
          method: currentMethod,
          body: currentBody,
          redirect: 'manual',
          // Explicit allowlists (e.g. an internal SearXNG) may legitimately be private; everything else is DNS-guarded.
          ...(normalizedAllowedHosts?.length ? {} : { dispatcher: guardedAgent }),
          headers: {
            'User-Agent': userAgent,
            ...conditionalHeaders,
            ...(crossOrigin ? stripCredentialHeaders(headers) : headers),
          },
          signal,
        });

        if (hopResp.status === 304 && known) {
          if (hopResp.body && typeof hopResp.body.cancel === 'function') await hopResp.body.cancel().catch(() => {});
          noteResponse(currentUrl, 304, null);
          return known.result;
        }

        if (hopResp.status >= 300 && hopResp.status < 400) {
          const rawLocation = hopResp.headers?.get?.('location');
          if (hopResp.body && typeof hopResp.body.cancel === 'function') {
            await hopResp.body.cancel().catch(() => {});
          }
          if (hop === MAX_REDIRECT_HOPS) {
            throw Object.assign(new Error(`Too many redirects from ${hostLabel}`), { noRetry: true });
          }
          const nextUrl = sanitizeHttpUrl(rawLocation, currentUrl);
          if (!nextUrl) {
            throw Object.assign(
              new Error(`Blocked unsafe or missing redirect Location from ${hostLabel}`),
              { noRetry: true },
            );
          }
          const nextHost = new URL(nextUrl).hostname.toLowerCase();
          if (isLinkLocalOrMetadataHost(nextHost)) {
            throw Object.assign(
              new Error(`Blocked SSRF redirect to link-local/metadata host "${nextHost}"`),
              { noRetry: true },
            );
          }
          if (normalizedAllowedHosts && normalizedAllowedHosts.length > 0) {
            if (!normalizedAllowedHosts.includes(nextHost)) {
              throw Object.assign(
                new Error(`Blocked redirect to untrusted host "${nextHost}"`),
                { noRetry: true },
              );
            }
          } else if (isPrivateOrReservedHost(nextHost)) {
            throw Object.assign(
              new Error(`Blocked SSRF redirect to private/reserved host "${nextHost}"`),
              { noRetry: true },
            );
          }
          if (
            (hopResp.status === 301 || hopResp.status === 302 || hopResp.status === 303) &&
            currentMethod === 'POST'
          ) {
            currentMethod = 'GET';
            currentBody = undefined;
          }
          currentUrl = nextUrl;
          continue;
        }

        noteResponse(currentUrl, hopResp.status, hopResp.headers?.get?.('retry-after'), sensitiveUrl);
        response = hopResp;
        break;
      }

      if (!response) {
        throw Object.assign(new Error(`Too many redirects from ${hostLabel}`), { noRetry: true });
      }

      if (!response.ok) {
        const errBytes = await readResponseBytesWithLimit(response, Math.min(maxBytes, 16_384), hostLabel).catch(
          () => new Uint8Array(0),
        );
        const snippet = new TextDecoder()
          .decode(errBytes)
          .slice(0, 180)
          .replace(/\s+/g, ' ')
          .trim();
        const err = new Error(`HTTP ${response.status} from ${hostLabel}${snippet ? `: ${snippet}` : ''}`);
        Object.assign(err, { status: response.status, retryAfter: response.headers?.get('retry-after') });
        // Do not retry 4xx client/rate-limit responses
        if (response.status >= 400 && response.status < 500) {
          Object.assign(err, { noRetry: true });
        }
        throw err;
      }

      const contentType = response.headers?.get?.('content-type') ?? '';
      const bytes = await readResponseBytesWithLimit(response, maxBytes, hostLabel, () => byteAbort.abort());
      const text = decodeHttpBytes(bytes);
      const result = { bytes, text, contentType, status: response.status };
      const etag = response.headers?.get?.('etag') ?? undefined;
      const lastModified = response.headers?.get?.('last-modified') ?? undefined;
      if (cacheable && (etag || lastModified) && bytes.length <= MAX_VALIDATED_BYTES) {
        setBounded(validated, url, { etag, lastModified, result }, MAX_VALIDATED);
      } else if (known) {
        validated.delete(url);
      }
      return result;
    } catch (error) {
      lastError = error;
      if ((error as { noRetry?: boolean })?.noRetry) {
        break;
      }
    }
  }

  throw lastError instanceof Error ? lastError : new Error(String(lastError));
}

export async function fetchBytesWithTimeout(url: string, options: HttpFetchOptions = {}): Promise<{
  bytes: Uint8Array;
  contentType: string;
  status: number;
}> {
  const { bytes, contentType, status } = await fetchRawWithTimeout(url, options);
  return { bytes, contentType, status };
}

export async function fetchTextWithTimeout(url: string, options: HttpFetchOptions = {}): Promise<{
  text: string;
  contentType: string;
  status: number;
}> {
  const { text, contentType, status } = await fetchRawWithTimeout(url, options);
  return { text, contentType, status };
}

export async function fetchJsonWithTimeout<T>(url: string, options: HttpFetchOptions = {}): Promise<T> {
  const { text, contentType } = await fetchTextWithTimeout(url, {
    ...options,
    headers: {
      Accept: 'application/json',
      ...options.headers,
    },
  });

  const trimmed = text.trim();
  if (!trimmed) {
    throw new Error(`Empty JSON response from ${new URL(url).hostname}`);
  }

  // Guard against HTML bot-challenge pages or plain-text rate limit messages served with 200 OK
  if (trimmed.startsWith('<!DOCTYPE') || trimmed.startsWith('<html')) {
    throw new Error(`Received HTML challenge instead of JSON from ${new URL(url).hostname} (${contentType})`);
  }

  try {
    return JSON.parse(trimmed) as T;
  } catch {
    throw new Error(
      `Invalid JSON from ${new URL(url).hostname}: ${trimmed.slice(0, 140).replace(/\s+/g, ' ')}`,
    );
  }
}
