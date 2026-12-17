import dnsPromises from 'node:dns/promises';
import { isIP } from 'node:net';
import type {
  IocLookupResult,
  IocPackageAdvisory,
  IocPhishStatsMatch,
  SeverityLevel,
} from '@shared/types';
import { defangPhishingUrl, type RawPhishStatsEntry } from '../collectors/tech/normalizers';
import { setBounded } from './bounded-map';
import {
  DEFAULT_BROWSER_UA,
  NAMED_APP_UA,
  fetchJsonWithTimeout,
  isPrivateOrReservedHost,
  sanitizeHttpUrl,
} from './http';
import { globalViTranslator } from './translator';

const IOC_RESULT_TTL_MS = 15 * 60_000;
const CISA_KEV_CACHE_TTL_MS = 6 * 3_600_000;
const CISA_KEV_CATALOG_URL =
  'https://www.cisa.gov/sites/default/files/feeds/known_exploited_vulnerabilities.json';
const DNS_LOOKUP_TIMEOUT_MS = 1_500;

const iocResultCache = new Map<string, { expiresAt: number; result: IocLookupResult }>();

export interface CisaKevEntryMeta {
  dateAdded?: string;
  knownRansomwareCampaignUse?: string;
}

let cisaKevCache: { loadedAt: number; entries: Map<string, CisaKevEntryMeta> } | null = null;

export function setCisaKevCatalogCache(payload: unknown, now = Date.now()): void {
  const vulns = (payload as { vulnerabilities?: unknown[] } | null)?.vulnerabilities;
  if (!Array.isArray(vulns)) return;
  const entries = new Map<string, CisaKevEntryMeta>();
  for (const raw of vulns) {
    if (!raw || typeof raw !== 'object') continue;
    const rec = raw as {
      cveID?: unknown;
      dateAdded?: unknown;
      knownRansomwareCampaignUse?: unknown;
    };
    const cveId = String(rec.cveID ?? '').trim().toUpperCase();
    if (!cveId.startsWith('CVE-')) continue;
    entries.set(cveId, {
      ...(typeof rec.dateAdded === 'string' && rec.dateAdded.trim()
        ? { dateAdded: rec.dateAdded.trim() }
        : {}),
      ...(typeof rec.knownRansomwareCampaignUse === 'string' && rec.knownRansomwareCampaignUse.trim()
        ? { knownRansomwareCampaignUse: rec.knownRansomwareCampaignUse.trim() }
        : {}),
    });
  }
  cisaKevCache = { loadedAt: now, entries };
}

export function resetIocLookupCacheForTest(): void {
  iocResultCache.clear();
  cisaKevCache = null;
}

async function resolveCisaKevMeta(
  upperCve: string,
  now: number,
): Promise<{ loaded: boolean; entry?: CisaKevEntryMeta }> {
  if (!cisaKevCache || now - cisaKevCache.loadedAt >= CISA_KEV_CACHE_TTL_MS) {
    const fetched = await fetchJsonWithTimeout<unknown>(CISA_KEV_CATALOG_URL, {
      timeoutMs: 5_500,
      retries: 0,
      maxBytes: 25 * 1024 * 1024,
      userAgent: NAMED_APP_UA,
    }).catch(() => null);
    if (fetched) {
      setCisaKevCatalogCache(fetched, now);
    }
  }
  if (!cisaKevCache) return { loaded: false };
  return { loaded: true, entry: cisaKevCache.entries.get(upperCve) };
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
  const cvssSeverity = String(
    metric?.baseSeverity ??
      (cvssScore && cvssScore >= 9 ? 'CRITICAL' : cvssScore && cvssScore >= 7 ? 'HIGH' : 'MEDIUM'),
  ).toUpperCase();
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
  const unique = [
    ...new Set(
      cveIds
        .map((c) => c.trim().toUpperCase())
        .filter((c) => /^CVE-\d{4}-\d{4,}$/.test(c)),
    ),
  ].slice(0, 30);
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

const VALID_DOMAIN_RE =
  /^(?=.{1,253}$)(?:[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?\.)+(?:[a-z]{2,63}|xn--[a-z0-9-]{2,59})$/i;

function extractDomainCandidate(rawQuery: string): string | null {
  const trimmed = rawQuery.trim();
  if (!trimmed || /\s/.test(trimmed)) return null;

  let host = '';
  if (/^https?:\/\//i.test(trimmed)) {
    const safeUrl = sanitizeHttpUrl(trimmed);
    if (!safeUrl) return null;
    try {
      host = new URL(safeUrl).hostname.toLowerCase().replace(/\.$/, '');
    } catch {
      return null;
    }
  } else if (/^[a-z0-9.-]+\.[a-z0-9-]{2,63}\//i.test(trimmed)) {
    const safeUrl = sanitizeHttpUrl(`https://${trimmed}`);
    if (!safeUrl) return null;
    try {
      host = new URL(safeUrl).hostname.toLowerCase().replace(/\.$/, '');
    } catch {
      return null;
    }
  } else {
    host = trimmed.toLowerCase().replace(/\.$/, '');
  }

  if (!host || isIP(host) !== 0 || isPrivateOrReservedHost(host)) return null;
  if (!VALID_DOMAIN_RE.test(host)) return null;
  return host;
}

function resolveIpv4WithTimeout(
  host: string,
  customResolve4?: (hostname: string) => Promise<string[]>,
): Promise<string[]> {
  const fn = customResolve4 ?? ((h: string) => dnsPromises.resolve4(h));
  return new Promise<string[]>((resolve) => {
    let settled = false;
    const timer = setTimeout(() => {
      if (!settled) {
        settled = true;
        resolve([]);
      }
    }, DNS_LOOKUP_TIMEOUT_MS);
    if (typeof (timer as { unref?: () => void }).unref === 'function') {
      (timer as { unref: () => void }).unref();
    }
    fn(host)
      .then((ips) => {
        if (!settled) {
          settled = true;
          clearTimeout(timer);
          resolve(Array.isArray(ips) ? ips.filter((ip) => isPublicIpv4(ip)) : []);
        }
      })
      .catch(() => {
        if (!settled) {
          settled = true;
          clearTimeout(timer);
          resolve([]);
        }
      });
  });
}

const PACKAGE_ECOSYSTEM_MAP: Record<
  string,
  { osvEcosystem: string; depsSystem: string; prefix: string }
> = {
  npm: { osvEcosystem: 'npm', depsSystem: 'NPM', prefix: 'npm' },
  pypi: { osvEcosystem: 'PyPI', depsSystem: 'PYPI', prefix: 'pypi' },
  cargo: { osvEcosystem: 'crates.io', depsSystem: 'CARGO', prefix: 'cargo' },
  go: { osvEcosystem: 'Go', depsSystem: 'GO', prefix: 'go' },
};

function normalizeAdvisorySeverity(vuln: Record<string, any>): string | undefined {
  const raw =
    vuln?.database_specific?.severity ??
    vuln?.ecosystem_specific?.severity ??
    '';
  const upper = String(raw).trim().toUpperCase();
  if (upper === 'CRITICAL') return 'CRITICAL';
  if (upper === 'HIGH') return 'HIGH';
  if (upper === 'MODERATE' || upper === 'MEDIUM') return 'MEDIUM';
  if (upper === 'LOW') return 'LOW';
  const scoreVal = Number(vuln?.severity?.[0]?.score);
  if (Number.isFinite(scoreVal) && scoreVal > 0) {
    if (scoreVal >= 9) return 'CRITICAL';
    if (scoreVal >= 7) return 'HIGH';
    if (scoreVal >= 4) return 'MEDIUM';
    return 'LOW';
  }
  return undefined;
}

export interface IocLookupOptions {
  resolve4?: (hostname: string) => Promise<string[]>;
}

async function lookupPublicIp(ip: string, now: number): Promise<IocLookupResult> {
  const cachedIp = iocResultCache.get(`ip:${ip}`);
  if (cachedIp && cachedIp.expiresAt > now) {
    return cachedIp.result;
  }

  const fetchGreyNoise = async (): Promise<RawGreyNoiseCommunity | null> => {
    try {
      const resp = await fetch(
        `https://api.greynoise.io/v3/community/${encodeURIComponent(ip)}`,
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
      `https://internetdb.shodan.io/${encodeURIComponent(ip)}`,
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
      `https://ipwho.is/${encodeURIComponent(ip)}`,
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
    shodanData = { ip, ports: [], vulns: [], cpes: [], hostnames: [], tags: [] };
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
      new Error(
        'Các nguồn tình báo IP (Shodan / GreyNoise / GeoIP) tạm thời không phản hồi, vui lòng thử lại sau.',
      ),
      { status: 503 },
    );
  }

  const result = normalizeShodanInternetDb(ip, shodanData, geoData, gnData);
  if (!shodanError) {
    setBounded(iocResultCache, `ip:${ip}`, { expiresAt: now + IOC_RESULT_TTL_MS, result }, 400);
  }
  return result;
}

export async function lookupLiveIocOrCve(
  rawQuery: string,
  options?: IocLookupOptions,
): Promise<IocLookupResult> {
  const q = rawQuery.trim();
  const ipv4CandidateRe = /^\d{1,3}(?:\.\d{1,3}){3}$/;
  const cveRe = /^CVE-\d{4}-\d{4,}$/i;
  const pkgMatch = /^(npm|pypi|cargo|go):(.+)$/i.exec(q);
  const now = Date.now();

  if (ipv4CandidateRe.test(q)) {
    if (!isPublicIpv4(q)) {
      throw new Error(
        'Chỉ hỗ trợ tra cứu địa chỉ IPv4 công cộng hợp lệ (không nhận IP nội bộ / loopback / dải dự trữ)',
      );
    }
    return lookupPublicIp(q, now);
  }

  if (isIP(q) === 6) {
    if (isPrivateOrReservedHost(q)) {
      throw new Error(
        'Chỉ hỗ trợ tra cứu địa chỉ IPv6 công cộng hợp lệ (không nhận IP nội bộ / loopback / dải dự trữ)',
      );
    }
    return lookupPublicIp(q.toLowerCase(), now);
  }

  if (cveRe.test(q)) {
    const upperCve = q.toUpperCase();
    const cachedCve = iocResultCache.get(`cve:${upperCve}`);
    if (cachedCve && cachedCve.expiresAt > now) {
      return cachedCve.result;
    }
    const nvdApiKey = process.env.NVD_API_KEY?.trim();
    const [nvdPayload, epssMap, kevInfo] = await Promise.all([
      fetchJsonWithTimeout<unknown>(
        `https://services.nvd.nist.gov/rest/json/cves/2.0?cveId=${encodeURIComponent(upperCve)}`,
        {
          timeoutMs: 8_000,
          retries: 0,
          userAgent: NAMED_APP_UA,
          ...(nvdApiKey ? { headers: { apiKey: nvdApiKey } } : {}),
        },
      ),
      fetchFirstOrgEpssBatch([upperCve]),
      resolveCisaKevMeta(upperCve, now),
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
    if (kevInfo.entry) {
      normalized.inCisaKev = true;
      if (kevInfo.entry.dateAdded) normalized.kevDateAdded = kevInfo.entry.dateAdded;
      if (kevInfo.entry.knownRansomwareCampaignUse) {
        normalized.kevRansomwareUse = kevInfo.entry.knownRansomwareCampaignUse;
      }
      normalized.riskLevel = 'critical';
    } else if (kevInfo.loaded) {
      normalized.inCisaKev = false;
    }
    if (normalized.description) {
      const [vi] = await globalViTranslator.translateBatch([normalized.description]);
      normalized.descriptionVi = vi || normalized.description;
    }
    setBounded(
      iocResultCache,
      `cve:${upperCve}`,
      { expiresAt: now + IOC_RESULT_TTL_MS, result: normalized },
      400,
    );
    return normalized;
  }

  if (pkgMatch) {
    const ecoKey = pkgMatch[1].toLowerCase();
    const pkgName = pkgMatch[2].trim();
    const eco = PACKAGE_ECOSYSTEM_MAP[ecoKey];
    if (!eco || !pkgName || pkgName.length > 160 || !/^[A-Za-z0-9@._/-]+$/.test(pkgName)) {
      throw new Error('Tên gói mã nguồn mở không hợp lệ (ví dụ: npm:lodash, pypi:requests, cargo:hyper)');
    }
    const cacheKey = `pkg:${eco.prefix}:${pkgName}`;
    const cachedPkg = iocResultCache.get(cacheKey);
    if (cachedPkg && cachedPkg.expiresAt > now) {
      return cachedPkg.result;
    }

    const [osvRes, depsRes] = await Promise.allSettled([
      fetchJsonWithTimeout<{ vulns?: Array<Record<string, any>> }>('https://api.osv.dev/v1/query', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ package: { name: pkgName, ecosystem: eco.osvEcosystem } }),
        timeoutMs: 7_000,
        retries: 0,
        userAgent: NAMED_APP_UA,
      }),
      fetchJsonWithTimeout<{
        versions?: Array<{ versionKey?: { version?: string }; isDefault?: boolean }>;
      }>(
        `https://api.deps.dev/v3/systems/${eco.depsSystem}/packages/${encodeURIComponent(pkgName)}`,
        { timeoutMs: 6_000, retries: 0, userAgent: NAMED_APP_UA },
      ),
    ]);

    if (osvRes.status === 'rejected' && depsRes.status === 'rejected') {
      throw Object.assign(
        new Error('Dịch vụ quét gói OSV.dev / deps.dev tạm thời không phản hồi, vui lòng thử lại sau.'),
        { status: 503 },
      );
    }

    const rawVulns =
      osvRes.status === 'fulfilled' && Array.isArray(osvRes.value?.vulns)
        ? osvRes.value.vulns
        : [];
    const versions =
      depsRes.status === 'fulfilled' && Array.isArray(depsRes.value?.versions)
        ? depsRes.value.versions
        : [];
    const latestVersion =
      versions.find((v) => v?.isDefault)?.versionKey?.version ??
      versions[versions.length - 1]?.versionKey?.version;

    const advisories: IocPackageAdvisory[] = rawVulns.slice(0, 6).map((v) => {
      const id = String(v?.id ?? '').trim();
      const aliases: unknown[] = Array.isArray(v?.aliases) ? v.aliases : [];
      const cveAlias = aliases.find(
        (a): a is string => typeof a === 'string' && /^CVE-\d{4}-\d{4,}$/i.test(a),
      );
      const summary = String(v?.summary || v?.details || id)
        .replace(/\s+/g, ' ')
        .trim()
        .slice(0, 200);
      const severity = normalizeAdvisorySeverity(v);
      return {
        id,
        ...(cveAlias ? { cveId: cveAlias.toUpperCase() } : {}),
        summary,
        ...(severity ? { severity } : {}),
      };
    });

    const hasCritical = advisories.some((a) => a.severity === 'CRITICAL');
    const hasHigh = advisories.some((a) => a.severity === 'HIGH');
    let riskLevel: SeverityLevel = 'low';
    if (hasCritical || rawVulns.length >= 10) riskLevel = 'critical';
    else if (hasHigh || rawVulns.length >= 1) riskLevel = 'high';

    const result: IocLookupResult = {
      kind: 'package',
      query: `${eco.prefix}:${pkgName}`,
      riskLevel,
      packageEcosystem: eco.osvEcosystem,
      packageName: pkgName,
      ...(latestVersion ? { latestVersion } : {}),
      vulnCount: rawVulns.length,
      packageAdvisories: advisories,
      referenceUrl: `https://osv.dev/list?ecosystem=${encodeURIComponent(eco.osvEcosystem)}&q=${encodeURIComponent(pkgName)}`,
    };
    setBounded(iocResultCache, cacheKey, { expiresAt: now + IOC_RESULT_TTL_MS, result }, 400);
    return result;
  }

  const domainHost = extractDomainCandidate(q);
  if (domainHost) {
    const cacheKey = `domain:${domainHost}`;
    const cachedDomain = iocResultCache.get(cacheKey);
    if (cachedDomain && cachedDomain.expiresAt > now) {
      return cachedDomain.result;
    }

    const urlhausKey = process.env.URLHAUS_AUTH_KEY?.trim();
    const [resolvedIps, phishPayload, urlhausPayload] = await Promise.all([
      resolveIpv4WithTimeout(domainHost, options?.resolve4),
      fetchJsonWithTimeout<unknown>(
        `https://phishstats.info:2096/api/phishing?_where=(url,like,~${encodeURIComponent(domainHost)}~)&_sort=-id&_size=5`,
        { timeoutMs: 6_000, retries: 0, userAgent: NAMED_APP_UA },
      ).catch(() => null),
      urlhausKey
        ? fetchJsonWithTimeout<{ query_status?: string; url_count?: string | number; urls?: unknown[] }>(
            'https://urlhaus-api.abuse.ch/v1/host/',
            {
              method: 'POST',
              headers: {
                'Auth-Key': urlhausKey,
                'Content-Type': 'application/x-www-form-urlencoded',
              },
              body: new URLSearchParams({ host: domainHost }).toString(),
              timeoutMs: 5_500,
              retries: 0,
              userAgent: NAMED_APP_UA,
            },
          ).catch(() => null)
        : Promise.resolve(null),
    ]);

    const shodanData =
      resolvedIps.length > 0
        ? await fetchJsonWithTimeout<RawShodanInternetDb>(
            `https://internetdb.shodan.io/${encodeURIComponent(resolvedIps[0])}`,
            { timeoutMs: 5_500, retries: 0, userAgent: NAMED_APP_UA },
          ).catch(() => null)
        : null;

    const phishMatches: IocPhishStatsMatch[] = [];
    if (Array.isArray(phishPayload)) {
      for (const raw of phishPayload.slice(0, 5)) {
        if (!raw || typeof raw !== 'object') continue;
        const row = raw as RawPhishStatsEntry;
        const cleanUrl = sanitizeHttpUrl(row.url);
        if (!cleanUrl) continue;
        const numScore = Number(row.score);
        phishMatches.push({
          url: cleanUrl,
          defangedUrl: defangPhishingUrl(cleanUrl),
          ...(typeof row.ip === 'string' && row.ip.trim() ? { ip: row.ip.trim() } : {}),
          ...(row.score !== null && row.score !== undefined && Number.isFinite(numScore)
            ? { score: Number(numScore.toFixed(1)) }
            : {}),
          ...(typeof row.date === 'string' && row.date ? { date: row.date } : {}),
          ...(typeof row.title === 'string' && row.title.trim()
            ? { title: row.title.trim().slice(0, 120) }
            : {}),
        });
      }
    }

    const urlhausCount =
      urlhausPayload?.query_status === 'ok'
        ? Number(urlhausPayload.url_count ?? urlhausPayload.urls?.length ?? 0) || 0
        : undefined;

    const ports = Array.isArray(shodanData?.ports) ? shodanData.ports.slice(0, 24) : [];
    const vulns = Array.isArray(shodanData?.vulns) ? shodanData.vulns.slice(0, 20) : [];
    const cpes = Array.isArray(shodanData?.cpes)
      ? shodanData.cpes.map((c) => c.replace(/^cpe:\/[aoh]:/, '')).slice(0, 12)
      : [];
    const tags = Array.isArray(shodanData?.tags) ? shodanData.tags.slice(0, 10) : [];
    const hostnames = Array.isArray(shodanData?.hostnames) ? shodanData.hostnames.slice(0, 8) : [];

    const maxPhishScore = phishMatches.reduce((m, r) => Math.max(m, r.score ?? 0), 0);
    let riskLevel: SeverityLevel = 'low';
    if (
      maxPhishScore >= 6 ||
      phishMatches.length >= 2 ||
      (urlhausCount ?? 0) > 0 ||
      vulns.length >= 2
    ) {
      riskLevel = 'critical';
    } else if (phishMatches.length >= 1 || vulns.length === 1) {
      riskLevel = 'high';
    }

    const result: IocLookupResult = {
      kind: 'domain',
      query: domainHost,
      riskLevel,
      resolvedIps,
      ports,
      vulns,
      cpes,
      hostnames,
      tags,
      phishStatsCount: phishMatches.length,
      ...(phishMatches.length > 0 ? { phishStatsMatches: phishMatches } : {}),
      ...(urlhausPayload?.query_status ? { urlhausStatus: urlhausPayload.query_status } : {}),
      ...(urlhausCount !== undefined ? { urlhausUrlCount: urlhausCount } : {}),
      referenceUrl: `https://urlscan.io/domain/${encodeURIComponent(domainHost)}`,
    };
    setBounded(iocResultCache, cacheKey, { expiresAt: now + IOC_RESULT_TTL_MS, result }, 400);
    return result;
  }

  throw new Error(
    'Nhập địa chỉ IP (45.148.10.240), mã CVE (CVE-2024-38477), tên miền/URL (tuvan.acman.vn) hoặc gói OSS (npm:lodash)',
  );
}
