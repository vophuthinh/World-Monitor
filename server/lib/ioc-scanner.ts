import type { IocLookupResult, SeverityLevel } from '@shared/types';
import { setBounded } from './bounded-map';
import { DEFAULT_BROWSER_UA, NAMED_APP_UA, fetchJsonWithTimeout } from './http';
import { globalViTranslator } from './translator';

const IOC_RESULT_TTL_MS = 15 * 60_000;
const iocResultCache = new Map<string, { expiresAt: number; result: IocLookupResult }>();

export function resetIocLookupCacheForTest(): void {
  iocResultCache.clear();
}

/**
 * Validates that a dotted-quad IPv4 string is syntactically valid (0..255 octets) and
 * globally routable (rejects RFC1918 private, loopback, link-local, CGNAT, multicast, reserved).
 */
export function isPublicIpv4(raw: string): boolean {
  const parts = raw.trim().split('.');
  if (parts.length !== 4) return false;
  const octets: number[] = [];
  for (const p of parts) {
    if (!/^(?:0|[1-9]\d{0,2})$/.test(p)) return false;
    const n = Number(p);
    if (!Number.isInteger(n) || n < 0 || n > 255) return false;
    octets.push(n);
  }
  const [a, b, c] = octets;
  if (a === 0 || a === 10 || a === 127) return false;
  if (a === 100 && b >= 64 && b <= 127) return false; // RFC 6598 CGNAT
  if (a === 169 && b === 254) return false; // Link-local
  if (a === 172 && b >= 16 && b <= 31) return false; // RFC 1918
  if (a === 192 && b === 0 && (c === 0 || c === 2)) return false; // IETF / TEST-NET-1
  if (a === 192 && b === 168) return false; // RFC 1918
  if (a === 198 && (b === 18 || b === 19)) return false; // Benchmarking
  if (a === 198 && b === 51 && c === 100) return false; // TEST-NET-2
  if (a === 203 && b === 0 && c === 113) return false; // TEST-NET-3
  if (a >= 224) return false; // Multicast & Reserved/Broadcast
  return true;
}

interface RawShodanInternetDb {
  ip?: string;
  ports?: number[];
  vulns?: string[];
  cpes?: string[];
  hostnames?: string[];
  tags?: string[];
}

interface RawIpGeoInfo {
  country?: string;
  city?: string;
  org?: string;
}

export interface RawGreyNoiseCommunity {
  ip?: string;
  noise?: boolean;
  riot?: boolean;
  classification?: string;
  name?: string;
  link?: string;
  last_seen?: string;
}

export function normalizeShodanInternetDb(
  ip: string,
  payload: RawShodanInternetDb | null,
  geo?: RawIpGeoInfo | null,
  greynoise?: RawGreyNoiseCommunity | null,
): IocLookupResult {
  const ports = Array.isArray(payload?.ports) ? payload.ports.slice(0, 24) : [];
  const vulns = Array.isArray(payload?.vulns) ? payload.vulns.slice(0, 20) : [];
  const cpes = Array.isArray(payload?.cpes)
    ? payload.cpes.map((c) => c.replace(/^cpe:\/[aoh]:/, '')).slice(0, 12)
    : [];
  const hostnames = Array.isArray(payload?.hostnames) ? payload.hostnames.slice(0, 8) : [];
  const tags = Array.isArray(payload?.tags) ? payload.tags.slice(0, 10) : [];

  const gnClassRaw = String(greynoise?.classification ?? '').toLowerCase();
  const gnClassification: IocLookupResult['greynoiseClassification'] =
    gnClassRaw === 'malicious' || gnClassRaw === 'benign' || gnClassRaw === 'unknown'
      ? gnClassRaw
      : undefined;
  const gnNoise = typeof greynoise?.noise === 'boolean' ? greynoise.noise : undefined;
  const gnRiot = typeof greynoise?.riot === 'boolean' ? greynoise.riot : undefined;
  const gnActor =
    typeof greynoise?.name === 'string' && greynoise.name.trim() && greynoise.name !== 'unknown'
      ? greynoise.name.trim()
      : undefined;
  const gnLastSeen =
    typeof greynoise?.last_seen === 'string' && greynoise.last_seen.trim()
      ? greynoise.last_seen.trim()
      : undefined;
  const gnLink =
    typeof greynoise?.link === 'string' && greynoise.link.startsWith('https://')
      ? greynoise.link.trim()
      : undefined;

  const hasMaliciousTag = tags.some((t) => /compromised|c2|malware|botnet|tor|scanner/i.test(t));
  let riskLevel: SeverityLevel = 'low';
  if (
    vulns.length >= 2 ||
    (vulns.length >= 1 && hasMaliciousTag) ||
    gnClassification === 'malicious'
  ) {
    riskLevel = 'critical';
  } else if (vulns.length === 1 || hasMaliciousTag || (gnNoise === true && gnRiot !== true)) {
    riskLevel = 'high';
  }
  // Open ports alone or known GreyNoise RIOT business infrastructure without CVEs remain low risk.

  return {
    kind: 'ip',
    query: ip,
    riskLevel,
    ports,
    vulns,
    cpes,
    hostnames,
    tags,
    country: geo?.country,
    city: geo?.city,
    org: geo?.org,
    ...(gnClassification ? { greynoiseClassification: gnClassification } : {}),
    ...(gnNoise !== undefined ? { greynoiseScannerNoise: gnNoise } : {}),
    ...(gnRiot !== undefined ? { greynoiseRiot: gnRiot } : {}),
    ...(gnActor ? { greynoiseActorName: gnActor } : {}),
    ...(gnLastSeen ? { greynoiseLastSeen: gnLastSeen } : {}),
    ...(gnLink ? { greynoiseUrl: gnLink } : {}),
    referenceUrl: `https://www.shodan.io/host/${encodeURIComponent(ip)}`,
  };
}

export function normalizeNvdCveLookup(cveId: string, payload: unknown): IocLookupResult | null {
  const rec = payload as Record<string, any> | null;
  const firstVuln = rec?.vulnerabilities?.[0]?.cve;
  if (!firstVuln) return null;

  const id = String(firstVuln.id ?? cveId).toUpperCase();
  const descriptions: Array<{ lang?: string; value?: string }> = Array.isArray(firstVuln.descriptions)
    ? firstVuln.descriptions
    : [];
  const enDesc =
    descriptions.find((d) => d.lang === 'en')?.value ?? descriptions[0]?.value ?? '';

  const v31 = firstVuln.metrics?.cvssMetricV31?.[0]?.cvssData;
  const v40 = firstVuln.metrics?.cvssMetricV40?.[0]?.cvssData;
  const v30 = firstVuln.metrics?.cvssMetricV30?.[0]?.cvssData;
  const v2 = firstVuln.metrics?.cvssMetricV2?.[0]?.cvssData;
  const metric = v31 ?? v40 ?? v30 ?? v2;

  const cvssScore = typeof metric?.baseScore === 'number' ? metric.baseScore : undefined;
  const cvssSeverity = String(metric?.baseSeverity ?? (cvssScore && cvssScore >= 9 ? 'CRITICAL' : cvssScore && cvssScore >= 7 ? 'HIGH' : 'MEDIUM')).toUpperCase();
  const vectorString = typeof metric?.vectorString === 'string' ? metric.vectorString : undefined;

  let riskLevel: SeverityLevel = 'medium';
  if (cvssSeverity === 'CRITICAL' || (cvssScore ?? 0) >= 9.0) riskLevel = 'critical';
  else if (cvssSeverity === 'HIGH' || (cvssScore ?? 0) >= 7.0) riskLevel = 'high';
  else if (cvssSeverity === 'LOW') riskLevel = 'low';

  return {
    kind: 'cve',
    query: id,
    riskLevel,
    cvssScore,
    cvssSeverity,
    vectorString,
    description: enDesc.slice(0, 420),
    publishedAt: typeof firstVuln.published === 'string' ? firstVuln.published : undefined,
    referenceUrl: `https://nvd.nist.gov/vuln/detail/${encodeURIComponent(id)}`,
  };
}

export interface FirstOrgEpssScore {
  epssPercent: number;
  epssPercentile: number;
}

export function parseFirstOrgEpssPayload(payload: unknown): Map<string, FirstOrgEpssScore> {
  const out = new Map<string, FirstOrgEpssScore>();
  const rows = (payload as { data?: unknown[] } | null)?.data;
  if (!Array.isArray(rows)) return out;

  for (const raw of rows) {
    const row = raw as { cve?: unknown; epss?: unknown; percentile?: unknown };
    const cve = String(row?.cve ?? '').trim().toUpperCase();
    const epssProb = Number(row?.epss);
    const percentileProb = Number(row?.percentile);
    if (!cve.startsWith('CVE-') || !Number.isFinite(epssProb) || epssProb < 0 || epssProb > 1) {
      continue;
    }
    out.set(cve, {
      epssPercent: Number((epssProb * 100).toFixed(2)),
      epssPercentile: Number.isFinite(percentileProb)
        ? Number((percentileProb * 100).toFixed(1))
        : 0,
    });
  }
  return out;
}

export async function fetchFirstOrgEpssBatch(
  cveIds: readonly string[],
): Promise<Map<string, FirstOrgEpssScore>> {
  const unique = [...new Set(cveIds.map((c) => c.trim().toUpperCase()).filter((c) => /^CVE-\d{4}-\d{4,}$/.test(c)))].slice(
    0,
    30,
  );
  if (unique.length === 0) return new Map();

  try {
    const payload = await fetchJsonWithTimeout<unknown>(
      `https://api.first.org/data/v1/epss?cve=${encodeURIComponent(unique.join(','))}`,
      { timeoutMs: 5_000, retries: 0, userAgent: NAMED_APP_UA },
    );
    return parseFirstOrgEpssPayload(payload);
  } catch {
    return new Map();
  }
}

export async function lookupLiveIocOrCve(rawQuery: string): Promise<IocLookupResult> {
  const q = rawQuery.trim();
  const ipv4CandidateRe = /^\d{1,3}(?:\.\d{1,3}){3}$/;
  const cveRe = /^CVE-\d{4}-\d{4,}$/i;
  const now = Date.now();

  if (ipv4CandidateRe.test(q)) {
    if (!isPublicIpv4(q)) {
      throw new Error('Chỉ hỗ trợ tra cứu địa chỉ IPv4 công cộng hợp lệ (không nhận IP nội bộ / loopback / dải dự trữ)');
    }
    const cachedIp = iocResultCache.get(`ip:${q}`);
    if (cachedIp && cachedIp.expiresAt > now) {
      return cachedIp.result;
    }

    const fetchGreyNoise = async (): Promise<RawGreyNoiseCommunity | null> => {
      try {
        const resp = await fetch(
          `https://api.greynoise.io/v3/community/${encodeURIComponent(q)}`,
          {
            headers: { 'User-Agent': DEFAULT_BROWSER_UA, Accept: 'application/json' },
            signal: AbortSignal.timeout(4_500),
          },
        );
        if (resp.status !== 200 && resp.status !== 404) return null;
        return (await resp.json()) as RawGreyNoiseCommunity;
      } catch {
        return null;
      }
    };

    const [shodanRes, geoRes, gnRes] = await Promise.allSettled([
      fetchJsonWithTimeout<RawShodanInternetDb>(
        `https://internetdb.shodan.io/${encodeURIComponent(q)}`,
        { timeoutMs: 6_500, retries: 0, userAgent: NAMED_APP_UA },
      ),
      fetchJsonWithTimeout<{
        success?: boolean;
        country?: string;
        city?: string;
        org?: string;
        isp?: string;
        connection?: { org?: string; isp?: string };
      }>(
        `https://ipwho.is/${encodeURIComponent(q)}`,
        { timeoutMs: 4_500, retries: 0, userAgent: NAMED_APP_UA },
      ),
      fetchGreyNoise(),
    ]);

    let shodanData: RawShodanInternetDb | null = null;
    let shodanError = false;
    if (shodanRes.status === 'fulfilled') {
      shodanData = shodanRes.value;
    } else if ((shodanRes.reason as { status?: number } | undefined)?.status === 404) {
      // Shodan InternetDB returns HTTP 404 when an IP is clean / not indexed (0 open ports)
      shodanData = { ip: q, ports: [], vulns: [], cpes: [], hostnames: [], tags: [] };
    } else {
      shodanError = true;
    }

    const geoData =
      geoRes.status === 'fulfilled' && geoRes.value.success !== false
        ? {
            country: geoRes.value.country,
            city: geoRes.value.city,
            org:
              geoRes.value.connection?.org ||
              geoRes.value.connection?.isp ||
              geoRes.value.org ||
              geoRes.value.isp,
          }
        : null;
    const gnData = gnRes.status === 'fulfilled' ? gnRes.value : null;

    if (shodanError && !geoData && !gnData) {
      throw Object.assign(
        new Error('Các nguồn tình báo IP (Shodan / GreyNoise / GeoIP) tạm thời không phản hồi, vui lòng thử lại sau.'),
        { status: 503 },
      );
    }

    const result = normalizeShodanInternetDb(q, shodanData, geoData, gnData);
    if (!shodanError) {
      setBounded(iocResultCache, `ip:${q}`, { expiresAt: now + IOC_RESULT_TTL_MS, result }, 400);
    }
    return result;
  }

  if (cveRe.test(q)) {
    const upperCve = q.toUpperCase();
    const cachedCve = iocResultCache.get(`cve:${upperCve}`);
    if (cachedCve && cachedCve.expiresAt > now) {
      return cachedCve.result;
    }
    const [nvdPayload, epssMap] = await Promise.all([
      fetchJsonWithTimeout<unknown>(
        `https://services.nvd.nist.gov/rest/json/cves/2.0?cveId=${encodeURIComponent(upperCve)}`,
        { timeoutMs: 8_000, retries: 0, userAgent: NAMED_APP_UA },
      ),
      fetchFirstOrgEpssBatch([upperCve]),
    ]);
    const normalized = normalizeNvdCveLookup(upperCve, nvdPayload);
    if (!normalized) {
      throw new Error(`Không tìm thấy mã lỗ hổng ${upperCve} trên cơ sở dữ liệu NIST NVD`);
    }
    const epss = epssMap.get(upperCve);
    if (epss) {
      normalized.epssPercent = epss.epssPercent;
      normalized.epssPercentile = epss.epssPercentile;
      if (epss.epssPercent >= 50) {
        normalized.riskLevel = 'critical';
      }
    }
    if (normalized.description) {
      const [vi] = await globalViTranslator.translateBatch([normalized.description]);
      normalized.descriptionVi = vi || normalized.description;
    }
    setBounded(iocResultCache, `cve:${upperCve}`, { expiresAt: now + IOC_RESULT_TTL_MS, result: normalized }, 400);
    return normalized;
  }

  throw new Error('Nhập địa chỉ IPv4 (ví dụ: 45.148.10.240) hoặc mã CVE (ví dụ: CVE-2024-38477)');
}
