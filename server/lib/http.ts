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
}

export type FetchRetryOptions = HttpFetchOptions;

const DANGEROUS_URL_SCHEME_RE = /^(?:javascript|data|vbscript|mailto)\s*:/i;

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

export async function fetchTextWithTimeout(url: string, options: HttpFetchOptions = {}): Promise<{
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
  } = options;

  const hostLabel = (() => {
    try {
      return new URL(url).hostname;
    } catch {
      return 'upstream';
    }
  })();

  let lastError: unknown;
  for (let attempt = 0; attempt <= retries; attempt += 1) {
    if (attempt > 0 && retryDelayMs > 0) {
      await sleep(retryDelayMs * attempt);
    }
    const byteAbort = new AbortController();
    const signal =
      typeof AbortSignal.any === 'function'
        ? AbortSignal.any([AbortSignal.timeout(timeoutMs), byteAbort.signal])
        : AbortSignal.timeout(timeoutMs);
    try {
      const response = await fetch(url, {
        method,
        body,
        headers: {
          'User-Agent': userAgent,
          ...headers,
        },
        signal,
      });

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
      const text = new TextDecoder().decode(bytes);
      return { text, contentType, status: response.status };
    } catch (error) {
      lastError = error;
      if ((error as { noRetry?: boolean })?.noRetry) {
        break;
      }
    }
  }

  throw lastError instanceof Error ? lastError : new Error(String(lastError));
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
