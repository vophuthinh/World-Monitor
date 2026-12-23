import dnsPromises from 'node:dns/promises';
import { isIP } from 'node:net';
import { domainToASCII } from 'node:url';
import type {
  IocInfostealerDevice,
  IocInfostealerUrlHit,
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
  fetchTextWithTimeout,
  isPrivateOrReservedHost,
  sanitizeHttpUrl,
} from './http';
import { globalViTranslator } from './translator';

const IOC_RESULT_TTL_MS = 15 * 60_000;
const CISA_KEV_CACHE_TTL_MS = 6 * 3_600_000;
const CISA_KEV_CATALOG_URL =
  'https://www.cisa.gov/sites/default/files/feeds/known_exploited_vulnerabilities.json';
const DNS_LOOKUP_TIMEOUT_MS = 1_500;

interface CachedRootDomainOsint {
  expiresAt: number;
  rdap: ParsedRdapDomainInfo | null;
  allSubdomains: string[];
  earliestTlsMs: number | null;
  hrDomain: ParsedHudsonRockDomain | null;
}

const iocResultCache = new Map<string, { expiresAt: number; result: IocLookupResult }>();
const rootDomainOsintCache = new Map<string, CachedRootDomainOsint>();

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
  rootDomainOsintCache.clear();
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
  // A stale copy still proves a listing, but cannot prove that a CVE is not listed.
  return {
    loaded: cisaKevCache !== null && now - cisaKevCache.loadedAt < CISA_KEV_CACHE_TTL_MS,
    entry: cisaKevCache?.entries.get(upperCve),
  };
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
  return (await tryFetchEpss(cveIds)) ?? new Map();
}

/** null means FIRST.org did not answer, which is not the same as "no score for this CVE". */
async function tryFetchEpss(cveIds: readonly string[]): Promise<Map<string, FirstOrgEpssScore> | null> {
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
    return null;
  }
}

const VALID_DOMAIN_RE =
  /^(?=.{1,253}$)(?:[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?\.)+(?:[a-z]{2,63}|xn--[a-z0-9-]{2,59})$/i;

const MULTI_LEVEL_CCTLD_SLDS = new Set([
  'com',
  'net',
  'org',
  'edu',
  'gov',
  'int',
  'ac',
  'biz',
  'info',
  'name',
  'pro',
  'health',
  'id',
  'io',
  'ai',
  'co',
  'mil',
  'or',
  'ne',
  'go',
  'gr',
  'lg',
  'sch',
]);

const RESERVED_EXAMPLE_DOMAINS = new Set([
  'example.com',
  'example.org',
  'example.net',
  'example.edu',
]);

const PRIORITY_SUBDOMAIN_PREFIX_RE =
  /^(?:sso|auth|login|vpn|mail|owa|webmail|gitlab|git|erp|admin|portal|api|servicedesk|soc|siem)\b/i;

/**
 * Extracts the registrable root domain (eTLD+1) across standard gTLDs, Vietnamese 2-level zones
 * (.com.vn, .gov.vn, .io.vn, ...), and common 2-letter ccTLD registries (.co.uk, .com.au, ...).
 */
export function extractRegistrableDomain(rawHost: string): string {
  const host = rawHost.trim().toLowerCase().replace(/\.$/, '');
  const labels = host.split('.').filter(Boolean);
  if (labels.length <= 2) return labels.join('.');
  const tld = labels[labels.length - 1]!;
  const sld = labels[labels.length - 2]!;
  if (tld.length === 2 && MULTI_LEVEL_CCTLD_SLDS.has(sld)) {
    return labels.slice(-3).join('.');
  }
  return labels.slice(-2).join('.');
}

export interface ParsedRdapDomainInfo {
  registeredAt?: string;
  expiresAt?: string;
  domainAgeDays?: number;
  newlyRegistered?: boolean;
  registrar?: string;
  dnssecSigned?: boolean;
}

function extractVcardRegistrarName(entities: unknown): string | undefined {
  if (!Array.isArray(entities)) return undefined;
  for (const raw of entities) {
    if (!raw || typeof raw !== 'object') continue;
    const ent = raw as {
      roles?: unknown[];
      vcardArray?: unknown[];
      handle?: unknown;
      entities?: unknown[];
    };
    const roles = Array.isArray(ent.roles)
      ? ent.roles.map((r) => String(r).toLowerCase())
      : [];
    if (roles.includes('registrar')) {
      const vcardRows = Array.isArray(ent.vcardArray) && Array.isArray(ent.vcardArray[1])
        ? (ent.vcardArray[1] as unknown[])
        : [];
      for (const row of vcardRows) {
        if (!Array.isArray(row) || row.length < 4) continue;
        const key = String(row[0] ?? '').toLowerCase();
        const val = typeof row[3] === 'string' ? row[3].trim() : '';
        if ((key === 'fn' || key === 'org') && val) {
          return val.slice(0, 100);
        }
      }
      if (typeof ent.handle === 'string' && ent.handle.trim() && !/^\d+$/.test(ent.handle.trim())) {
        return ent.handle.trim().slice(0, 100);
      }
    }
    const nested = extractVcardRegistrarName(ent.entities);
    if (nested) return nested;
  }
  return undefined;
}

export function parseRdapDomainPayload(
  payload: unknown,
  now = Date.now(),
): ParsedRdapDomainInfo | null {
  if (!payload || typeof payload !== 'object') return null;
  const rec = payload as {
    errorCode?: unknown;
    events?: Array<{ eventAction?: unknown; eventDate?: unknown }>;
    entities?: unknown[];
    secureDNS?: { delegationSigned?: unknown };
  };
  if (rec.errorCode !== undefined && rec.errorCode !== null) return null;

  let registeredAt: string | undefined;
  let expiresAt: string | undefined;
  let domainAgeDays: number | undefined;
  let newlyRegistered: boolean | undefined;

  if (Array.isArray(rec.events)) {
    for (const ev of rec.events) {
      const action = String(ev?.eventAction ?? '').trim().toLowerCase();
      const dateStr = typeof ev?.eventDate === 'string' ? ev.eventDate.trim() : '';
      if (!dateStr) continue;
      const ms = Date.parse(dateStr);
      if (!Number.isFinite(ms)) continue;
      const isoDay = new Date(ms).toISOString().slice(0, 10);
      if ((action === 'registration' || action === 'registered') && !registeredAt) {
        registeredAt = isoDay;
        domainAgeDays = Math.max(0, Math.floor((now - ms) / 86_400_000));
        newlyRegistered = domainAgeDays <= 30;
      } else if (action === 'expiration' && !expiresAt) {
        expiresAt = isoDay;
      }
    }
  }

  const registrar = extractVcardRegistrarName(rec.entities);
  const dnssecSigned =
    typeof rec.secureDNS?.delegationSigned === 'boolean'
      ? rec.secureDNS.delegationSigned
      : undefined;

  if (!registeredAt && !expiresAt && !registrar && dnssecSigned === undefined) {
    return null;
  }

  return {
    ...(registeredAt ? { registeredAt } : {}),
    ...(expiresAt ? { expiresAt } : {}),
    ...(domainAgeDays !== undefined ? { domainAgeDays } : {}),
    ...(newlyRegistered !== undefined ? { newlyRegistered } : {}),
    ...(registrar ? { registrar } : {}),
    ...(dnssecSigned !== undefined ? { dnssecSigned } : {}),
  };
}

function parseUtcTimestampMs(raw: unknown): number | null {
  if (typeof raw !== 'string') return null;
  const trimmed = raw.trim();
  if (!trimmed) return null;
  const normalized = /[zZ]|[+-]\d{2}:?\d{2}$/.test(trimmed) ? trimmed : `${trimmed}Z`;
  const ms = Date.parse(normalized);
  return Number.isFinite(ms) && ms > 0 ? ms : null;
}

export interface CtSubdomainPivotSummary {
  subdomainCount: number;
  subdomains: string[];
  tlsFirstSeenAt?: string;
  tlsFirstSeenDays?: number;
}

function sortAndSliceSubdomains(
  allCandidates: Iterable<string>,
  rootDomain: string,
  queriedHost: string,
): { subdomainCount: number; subdomains: string[] } {
  const root = rootDomain.toLowerCase();
  const queried = queriedHost.toLowerCase();
  const suffix = `.${root}`;
  const filtered = new Set<string>();
  for (const raw of allCandidates) {
    const candidate = raw.trim().toLowerCase().replace(/^\*\./, '').replace(/\.$/, '');
    if (!candidate || candidate === root || candidate === queried) continue;
    if (!candidate.endsWith(suffix)) continue;
    if (!VALID_DOMAIN_RE.test(candidate)) continue;
    filtered.add(candidate);
  }
  const sorted = [...filtered].sort((a, b) => {
    const aPri = PRIORITY_SUBDOMAIN_PREFIX_RE.test(a) ? 0 : 1;
    const bPri = PRIORITY_SUBDOMAIN_PREFIX_RE.test(b) ? 0 : 1;
    if (aPri !== bPri) return aPri - bPri;
    return a.localeCompare(b);
  });
  return {
    subdomainCount: filtered.size,
    subdomains: sorted.slice(0, 12),
  };
}

function collectCtEntries(
  payload: unknown,
  rootDomain: string,
): { subdomains: Set<string>; earliestMs: number | null } {
  const subdomains = new Set<string>();
  let earliestMs: number | null = null;
  if (!Array.isArray(payload)) {
    return { subdomains, earliestMs };
  }
  const root = rootDomain.toLowerCase();
  const suffix = `.${root}`;

  // Scan up to 5,000 CT records so oldest certificate date is not truncated on large domains.
  for (const row of payload.slice(0, 5_000)) {
    if (!row || typeof row !== 'object') continue;
    const cert = row as {
      name_value?: unknown;
      common_name?: unknown;
      dns_names?: unknown;
      not_before?: unknown;
      entry_timestamp?: unknown;
    };

    for (const tsCandidate of [cert.not_before, cert.entry_timestamp]) {
      const ms = parseUtcTimestampMs(tsCandidate);
      if (ms !== null && (earliestMs === null || ms < earliestMs)) {
        earliestMs = ms;
      }
    }

    const tokens: string[] = [];
    if (typeof cert.name_value === 'string') tokens.push(...cert.name_value.split(/\s+/));
    if (typeof cert.common_name === 'string') tokens.push(...cert.common_name.split(/\s+/));
    if (Array.isArray(cert.dns_names)) {
      for (const dn of cert.dns_names) {
        if (typeof dn === 'string') tokens.push(dn);
      }
    }

    for (const token of tokens) {
      const candidate = token.trim().toLowerCase().replace(/^\*\./, '').replace(/\.$/, '');
      if (!candidate || candidate === root || !candidate.endsWith(suffix)) continue;
      if (!VALID_DOMAIN_RE.test(candidate)) continue;
      subdomains.add(candidate);
    }
  }

  return { subdomains, earliestMs };
}

function parseHackerTargetHostSearch(rawText: string | null, rootDomain: string): string[] {
  if (!rawText) return [];
  const trimmed = rawText.trim();
  if (!trimmed || /^(?:error\b|API count exceeded|No DNS A records)/i.test(trimmed)) {
    return [];
  }
  const root = rootDomain.toLowerCase();
  const suffix = `.${root}`;
  const out: string[] = [];
  for (const line of trimmed.split(/\r?\n/).slice(0, 1_000)) {
    const host = (line.split(',')[0] ?? '').trim().toLowerCase().replace(/\.$/, '');
    if (!host || host === root || !host.endsWith(suffix)) continue;
    if (!VALID_DOMAIN_RE.test(host)) continue;
    out.push(host);
  }
  return out;
}

export function extractSubdomainsFromCtPayload(
  payload: unknown,
  rootDomain: string,
  queriedHost: string,
  now = Date.now(),
): CtSubdomainPivotSummary {
  const { subdomains, earliestMs } = collectCtEntries(payload, rootDomain);
  const picked = sortAndSliceSubdomains(subdomains, rootDomain, queriedHost);
  const tlsFirstSeenAt =
    earliestMs !== null ? new Date(earliestMs).toISOString().slice(0, 10) : undefined;
  const tlsFirstSeenDays =
    earliestMs !== null ? Math.max(0, Math.floor((now - earliestMs) / 86_400_000)) : undefined;

  return {
    ...picked,
    ...(tlsFirstSeenAt ? { tlsFirstSeenAt } : {}),
    ...(tlsFirstSeenDays !== undefined ? { tlsFirstSeenDays } : {}),
  };
}

export interface ParsedHudsonRockDomain {
  total: number;
  employees: number;
  users: number;
  thirdParties: number;
  urls: IocInfostealerUrlHit[];
}

/** Stealer logs keep full URLs: drop credentials, query and fragment, which can hold live tokens. */
export function stripUrlSecrets(rawUrl: string): string | undefined {
  const safe = sanitizeHttpUrl(rawUrl);
  if (!safe) return undefined;
  const url = new URL(safe);
  url.username = url.password = url.search = url.hash = '';
  return url.toString();
}

export function normalizeHudsonRockDomainPayload(payload: unknown): ParsedHudsonRockDomain | null {
  if (!payload || typeof payload !== 'object') return null;
  const rec = payload as {
    total?: unknown;
    employees?: unknown;
    users?: unknown;
    third_parties?: unknown;
    data?: {
      employees_urls?: Array<{ url?: unknown; occurrence?: unknown; type?: unknown }>;
      clients_urls?: Array<{ url?: unknown; occurrence?: unknown; type?: unknown }>;
    };
  };
  if (
    rec.total === undefined &&
    rec.employees === undefined &&
    rec.users === undefined
  ) {
    return null;
  }

  const total = Math.max(0, Math.trunc(Number(rec.total) || 0));
  const employees = Math.max(0, Math.trunc(Number(rec.employees) || 0));
  const users = Math.max(0, Math.trunc(Number(rec.users) || 0));
  const thirdParties = Math.max(0, Math.trunc(Number(rec.third_parties) || 0));

  const rawUrls = [
    ...(Array.isArray(rec.data?.employees_urls)
      ? rec.data!.employees_urls.map((u) => ({ ...u, fallbackType: 'Employee' as const }))
      : []),
    ...(Array.isArray(rec.data?.clients_urls)
      ? rec.data!.clients_urls.map((u) => ({ ...u, fallbackType: 'User' as const }))
      : []),
  ];

  const urls: IocInfostealerUrlHit[] = [];
  const seen = new Set<string>();
  for (const item of rawUrls) {
    const rawUrl = typeof item.url === 'string' ? item.url.trim() : '';
    if (!rawUrl) continue;
    const withScheme = /^[a-z][a-z0-9+.-]*:\/\//i.test(rawUrl) ? rawUrl : `https://${rawUrl}`;
    const safe = stripUrlSecrets(withScheme);
    if (!safe || seen.has(safe)) continue;
    seen.add(safe);
    const occurrence = Math.max(1, Math.trunc(Number(item.occurrence) || 1));
    const type: 'Employee' | 'User' =
      String(item.type ?? '').toLowerCase() === 'employee'
        ? 'Employee'
        : item.fallbackType;
    urls.push({
      url: safe,
      defangedUrl: defangPhishingUrl(safe),
      type,
      occurrence,
    });
  }
  urls.sort((a, b) => b.occurrence - a.occurrence);

  return {
    total,
    employees,
    users,
    thirdParties,
    urls: urls.slice(0, 6),
  };
}

interface ParsedHudsonRockStealers {
  devices: IocInfostealerDevice[];
  corporateServicesCompromised: number;
  userServicesCompromised: number;
}

// Upstream masking is not ours to trust: keep one character and the mail domain only.
function maskLogin(login: string): string {
  const at = login.lastIndexOf('@');
  return `${login[0]}*****${at > 0 ? login.slice(at, at + 64) : ''}`;
}

function normalizeHudsonRockStealersPayload(payload: unknown): ParsedHudsonRockStealers | null {
  if (!payload || typeof payload !== 'object') return null;
  const rec = payload as {
    stealers?: unknown[];
    total_corporate_services?: unknown;
    total_user_services?: unknown;
  };
  if (!Array.isArray(rec.stealers)) return null;

  let corpSum = 0;
  let userSum = 0;
  const devices: IocInfostealerDevice[] = [];

  for (const raw of rec.stealers.slice(0, 8)) {
    if (!raw || typeof raw !== 'object') continue;
    const s = raw as Record<string, unknown>;
    const computerName =
      typeof s.computer_name === 'string' && s.computer_name.trim() && s.computer_name !== 'Not Found'
        ? s.computer_name.trim().slice(0, 80)
        : undefined;
    const operatingSystem =
      typeof s.operating_system === 'string' && s.operating_system.trim() && s.operating_system !== 'Not Found'
        ? s.operating_system.trim().slice(0, 80)
        : undefined;
    const stealerFamily =
      typeof s.stealer_family === 'string' && s.stealer_family.trim() && s.stealer_family !== 'Not Found'
        ? s.stealer_family.trim().slice(0, 60)
        : undefined;
    const compMs = parseUtcTimestampMs(s.date_compromised);
    const dateCompromised =
      compMs !== null
        ? new Date(compMs).toISOString().slice(0, 10)
        : typeof s.date_compromised === 'string' && /^\d{4}-\d{2}-\d{2}/.test(s.date_compromised)
          ? s.date_compromised.slice(0, 10)
          : undefined;
    const ip =
      typeof s.ip === 'string' && s.ip.trim() && s.ip.trim().toLowerCase() !== 'not found'
        ? s.ip.trim().slice(0, 45)
        : undefined;
    const corp = Number(s.total_corporate_services);
    const userSvc = Number(s.total_user_services);
    const corporateServices = Number.isFinite(corp) && corp >= 0 ? Math.trunc(corp) : undefined;
    const userServices = Number.isFinite(userSvc) && userSvc >= 0 ? Math.trunc(userSvc) : undefined;
    if (corporateServices) corpSum += corporateServices;
    if (userServices) userSum += userServices;

    // Defense-in-depth: strictly retain strings that are already masked with '*'
    const maskedLogins = Array.isArray(s.top_logins)
      ? s.top_logins
          .filter((v): v is string => typeof v === 'string' && v.includes('*') && v.trim().length > 0)
          .map((v) => maskLogin(v.trim()))
          .slice(0, 4)
      : [];

    devices.push({
      ...(computerName ? { computerName } : {}),
      ...(operatingSystem ? { operatingSystem } : {}),
      ...(stealerFamily ? { stealerFamily } : {}),
      ...(dateCompromised ? { dateCompromised } : {}),
      ...(ip ? { ip } : {}),
      ...(corporateServices !== undefined ? { corporateServices } : {}),
      ...(userServices !== undefined ? { userServices } : {}),
      ...(maskedLogins.length > 0 ? { maskedLogins } : {}),
    });
  }

  const topCorp = Number(rec.total_corporate_services);
  const topUser = Number(rec.total_user_services);

  return {
    devices,
    corporateServicesCompromised:
      Number.isFinite(topCorp) && topCorp >= 0 ? Math.trunc(topCorp) : corpSum,
    userServicesCompromised:
      Number.isFinite(topUser) && topUser >= 0 ? Math.trunc(topUser) : userSum,
  };
}

// A real "not found" answer carries `stealers: []`; anything without it must not read as clean.
function requireStealersPayload(payload: unknown): ParsedHudsonRockStealers {
  const parsed = normalizeHudsonRockStealersPayload(payload);
  if (!parsed) {
    throw Object.assign(
      new Error('Nguồn OSINT Infostealer (HudsonRock) tạm thời không phản hồi, vui lòng thử lại sau.'),
      { status: 503 },
    );
  }
  return parsed;
}

/**
 * Safely refangs SOC analyst paste patterns (`hxxps://`, `[.]`, `(.)`, `[@]`, `[:]`, `mailto:`)
 * before strict type dispatch and URL/host validation.
 */
function refangIocInput(rawQuery: string): string {
  return rawQuery
    .trim()
    .replace(/^mailto:\s*/i, '')
    .replace(/^hxxps:\/\//i, 'https://')
    .replace(/^hxxp:\/\//i, 'http://')
    .replace(/\[\.\]/g, '.')
    .replace(/\(\.\)/g, '.')
    .replace(/\[@\]/g, '@')
    .replace(/\(@\)/g, '@')
    .replace(/\[:\]/g, ':')
    .trim();
}

function normalizeAsciiHostname(rawHost: string): string {
  const cleaned = rawHost.trim().toLowerCase().replace(/\.$/, '');
  if (!cleaned) return '';
  const ascii = domainToASCII(cleaned);
  return (ascii || cleaned).toLowerCase().replace(/\.$/, '');
}

function extractEmailCandidate(rawQuery: string): { email: string; domain: string } | null {
  const trimmed = rawQuery.trim();
  if (!trimmed.includes('@') || trimmed.startsWith('@') || /\s/.test(trimmed)) return null;
  if (/^[a-z][a-z0-9+.-]*:\/\//i.test(trimmed)) return null;
  // A slash before '@' means a scheme-less URL, not a mailbox.
  if (trimmed.split('@')[0]!.includes('/')) return null;
  const m = /^([A-Za-z0-9.!#$%&'*+/=?^_`{|}~-]{1,64})@([^\s@/:]+)$/.exec(trimmed);
  if (!m) return null;
  const local = m[1]!;
  const domain = normalizeAsciiHostname(m[2]!);
  if (
    !domain ||
    isIP(domain) !== 0 ||
    isPrivateOrReservedHost(domain) ||
    !VALID_DOMAIN_RE.test(domain) ||
    RESERVED_EXAMPLE_DOMAINS.has(extractRegistrableDomain(domain)) ||
    /\.(?:test|example|invalid)$/i.test(domain)
  ) {
    throw new Error(
      'Email tra cứu không hợp lệ hoặc thuộc tên miền dự trữ / nội bộ (ví dụ hợp lệ: secops@company.vn)',
    );
  }
  return { email: `${local}@${domain}`.toLowerCase(), domain };
}

function extractUsernameCandidate(rawQuery: string): string | null {
  const trimmed = rawQuery.trim();
  if (!/^(?:@|user:|username:)/i.test(trimmed)) return null;
  const m = /^(?:@|user:|username:)([A-Za-z0-9._-]{3,64})$/i.exec(trimmed);
  if (!m) {
    throw new Error('Username OSINT không hợp lệ (dùng @username hoặc user:username, 3–64 ký tự)');
  }
  return m[1]!;
}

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
  } else if (trimmed.includes('/')) {
    const safeUrl = sanitizeHttpUrl(`https://${trimmed}`);
    if (!safeUrl) return null;
    try {
      host = new URL(safeUrl).hostname.toLowerCase().replace(/\.$/, '');
    } catch {
      return null;
    }
  } else {
    host = normalizeAsciiHostname(trimmed);
  }

  if (!host || isIP(host) !== 0 || isPrivateOrReservedHost(host)) return null;
  if (!VALID_DOMAIN_RE.test(host)) return null;
  return host;
}

async function fetchHudsonRockStealersJson(url: string): Promise<unknown> {
  let text: string;
  try {
    const resp = await fetchTextWithTimeout(url, {
      timeoutMs: 6_000,
      retries: 0,
      userAgent: NAMED_APP_UA,
      sensitiveUrl: true,
    });
    text = resp.text.trim();
  } catch (err) {
    const upstreamStatus = (err as { status?: number } | undefined)?.status;
    if (upstreamStatus === 400 || upstreamStatus === 404 || upstreamStatus === 422) {
      throw new Error(
        'Email hoặc Username này không được hỗ trợ tra cứu (thuộc tên miền dự trữ hoặc định dạng bị từ chối)',
      );
    }
    throw Object.assign(
      new Error('Nguồn OSINT Infostealer (HudsonRock) tạm thời không phản hồi, vui lòng thử lại sau.'),
      { status: 503 },
    );
  }

  if (/^(?:Cannot complete search|Invalid\b)/i.test(text)) {
    throw new Error(
      'Email hoặc Username này không được hỗ trợ tra cứu (thuộc tên miền dự trữ hoặc định dạng bị từ chối)',
    );
  }

  try {
    return JSON.parse(text) as unknown;
  } catch {
    throw Object.assign(
      new Error('Nguồn OSINT Infostealer (HudsonRock) tạm thời không phản hồi, vui lòng thử lại sau.'),
      { status: 503 },
    );
  }
}

async function resolveRootDomainOsint(
  rootDomain: string,
  now: number,
): Promise<{
  anyResponded: boolean;
  rdap: ParsedRdapDomainInfo | null;
  allSubdomains: string[];
  earliestTlsMs: number | null;
  hrDomain: ParsedHudsonRockDomain | null;
}> {
  const cached = rootDomainOsintCache.get(rootDomain);
  if (cached && cached.expiresAt > now) {
    return {
      anyResponded: true,
      rdap: cached.rdap,
      allSubdomains: cached.allSubdomains,
      earliestTlsMs: cached.earliestTlsMs,
      hrDomain: cached.hrDomain,
    };
  }

  let anyResponded = false;
  const markHttpOutcome = (err: unknown): null => {
    const st = (err as { status?: number } | undefined)?.status;
    // HTTP 404 means the upstream answered definitively ("no RDAP server for .vn", etc.)
    if (st === 404) anyResponded = true;
    return null;
  };

  const [rdapPayload, ctPayload, certSpotterPayload, hackerTargetText, hrDomainPayload] =
    await Promise.all([
      fetchJsonWithTimeout<unknown>(
        `https://rdap.org/domain/${encodeURIComponent(rootDomain)}`,
        { timeoutMs: 4_500, retries: 0, userAgent: NAMED_APP_UA },
      )
        .then((v) => {
          anyResponded = true;
          return v;
        })
        .catch(markHttpOutcome),
      fetchJsonWithTimeout<unknown>(
        `https://crt.sh/?q=${encodeURIComponent(`%.${rootDomain}`)}&output=json`,
        { timeoutMs: 3_200, retries: 0, maxBytes: 4 * 1024 * 1024, userAgent: NAMED_APP_UA },
      )
        .then((v) => {
          anyResponded = true;
          return v;
        })
        .catch(markHttpOutcome),
      fetchJsonWithTimeout<unknown>(
        `https://api.certspotter.com/v1/issuances?domain=${encodeURIComponent(rootDomain)}&include_subdomains=true&expand=dns_names`,
        { timeoutMs: 4_000, retries: 0, maxBytes: 3 * 1024 * 1024, userAgent: NAMED_APP_UA },
      )
        .then((v) => {
          anyResponded = true;
          return v;
        })
        .catch(markHttpOutcome),
      fetchTextWithTimeout(
        `https://api.hackertarget.com/hostsearch/?q=${encodeURIComponent(rootDomain)}`,
        { timeoutMs: 4_000, retries: 0, maxBytes: 1024 * 1024, userAgent: NAMED_APP_UA },
      )
        .then((v) => {
          anyResponded = true;
          return v.text;
        })
        .catch(markHttpOutcome),
      fetchJsonWithTimeout<unknown>(
        `https://cavalier.hudsonrock.com/api/json/v2/osint-tools/search-by-domain?domain=${encodeURIComponent(rootDomain)}`,
        { timeoutMs: 5_000, retries: 0, userAgent: NAMED_APP_UA },
      )
        .then((v) => {
          anyResponded = true;
          return v;
        })
        .catch(markHttpOutcome),
    ]);

  const rdap = parseRdapDomainPayload(rdapPayload, now);
  const ctA = collectCtEntries(ctPayload, rootDomain);
  const ctB = collectCtEntries(certSpotterPayload, rootDomain);
  const htHosts = parseHackerTargetHostSearch(hackerTargetText, rootDomain);
  const mergedSubs = new Set<string>([...ctA.subdomains, ...ctB.subdomains, ...htHosts]);

  let earliestTlsMs: number | null = ctA.earliestMs;
  if (ctB.earliestMs !== null && (earliestTlsMs === null || ctB.earliestMs < earliestTlsMs)) {
    earliestTlsMs = ctB.earliestMs;
  }

  const hrDomain = normalizeHudsonRockDomainPayload(hrDomainPayload);
  const allSubdomains = [...mergedSubs];

  // Cache only when the threat source answered, so an outage is retried on the next lookup.
  if (hrDomain) {
    setBounded(
      rootDomainOsintCache,
      rootDomain,
      {
        expiresAt: now + IOC_RESULT_TTL_MS,
        rdap,
        allSubdomains,
        earliestTlsMs,
        hrDomain,
      },
      300,
    );
  }

  return {
    anyResponded,
    rdap,
    allSubdomains,
    earliestTlsMs,
    hrDomain,
  };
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

  const [shodanRes, geoRes, gnRes, hrIpRes] = await Promise.allSettled([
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
    isIP(ip) === 4
      ? fetchJsonWithTimeout<unknown>(
          `https://cavalier.hudsonrock.com/api/json/v2/osint-tools/search-by-ip?ip=${encodeURIComponent(ip)}`,
          { timeoutMs: 4_500, retries: 0, userAgent: NAMED_APP_UA },
        )
      : Promise.resolve(null),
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
  const stealerInfo =
    hrIpRes.status === 'fulfilled' ? normalizeHudsonRockStealersPayload(hrIpRes.value) : null;

  if (shodanError && !geoData && !gnData && !stealerInfo?.devices.length) {
    throw Object.assign(
      new Error(
        'Các nguồn tình báo IP (Shodan / GreyNoise / GeoIP) tạm thời không phản hồi, vui lòng thử lại sau.',
      ),
      { status: 503 },
    );
  }

  const result = normalizeShodanInternetDb(ip, shodanData, geoData, gnData);
  // Only IPv4 is sent to HudsonRock; a 404 is a definitive "nothing known", anything else unreadable is an outage.
  const stealerUnavailable =
    isIP(ip) === 4 &&
    !stealerInfo &&
    !(hrIpRes.status === 'rejected' && (hrIpRes.reason as { status?: number })?.status === 404);
  // GreyNoise Community is IPv4 only; its 404 "never seen" still parses, so null means it did not answer.
  const unavailableSources = [
    ...(shodanError ? ['Shodan'] : []),
    ...(isIP(ip) === 4 && !gnData ? ['GreyNoise'] : []),
    ...(stealerUnavailable ? ['HudsonRock'] : []),
  ];
  if (unavailableSources.length > 0) result.unavailableSources = unavailableSources;
  if (stealerInfo && stealerInfo.devices.length > 0) {
    result.infostealerRecordCount = stealerInfo.devices.length;
    result.infostealerDevices = stealerInfo.devices;
    if (stealerInfo.corporateServicesCompromised > 0) {
      result.corporateServicesCompromised = stealerInfo.corporateServicesCompromised;
    }
    if (stealerInfo.userServicesCompromised > 0) {
      result.userServicesCompromised = stealerInfo.userServicesCompromised;
    }
    if (stealerInfo.corporateServicesCompromised > 0 || stealerInfo.devices.length >= 2) {
      result.riskLevel = 'critical';
    } else if (result.riskLevel === 'low' || result.riskLevel === 'medium') {
      result.riskLevel = 'high';
    }
  }
  if (unavailableSources.length === 0) {
    setBounded(iocResultCache, `ip:${ip}`, { expiresAt: now + IOC_RESULT_TTL_MS, result }, 400);
  }
  return result;
}

export async function lookupLiveIocOrCve(
  rawQuery: string,
  options?: IocLookupOptions,
): Promise<IocLookupResult> {
  const q = refangIocInput(rawQuery);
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
      tryFetchEpss([upperCve]),
      resolveCisaKevMeta(upperCve, now),
    ]);
    const normalized = normalizeNvdCveLookup(upperCve, nvdPayload);
    if (!normalized) {
      throw new Error(`Không tìm thấy mã lỗ hổng ${upperCve} trên cơ sở dữ liệu NIST NVD`);
    }
    const epss = epssMap?.get(upperCve);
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
    const unavailableSources = [...(kevInfo.loaded ? [] : ['CISA KEV']), ...(epssMap ? [] : ['EPSS'])];
    if (unavailableSources.length > 0) {
      normalized.unavailableSources = unavailableSources;
    } else {
      setBounded(
        iocResultCache,
        `cve:${upperCve}`,
        { expiresAt: now + IOC_RESULT_TTL_MS, result: normalized },
        400,
      );
    }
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

    // OSV is the only vulnerability source: without it there is no verdict. deps.dev only adds the version.
    if (osvRes.status === 'rejected') {
      throw Object.assign(
        new Error('Dịch vụ quét lỗ hổng OSV.dev tạm thời không phản hồi, vui lòng thử lại sau.'),
        { status: 503 },
      );
    }

    const rawVulns = Array.isArray(osvRes.value?.vulns) ? osvRes.value.vulns : [];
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

  const emailCandidate = extractEmailCandidate(q);
  if (emailCandidate) {
    const cacheKey = `email:${emailCandidate.email}`;
    const cachedEmail = iocResultCache.get(cacheKey);
    if (cachedEmail && cachedEmail.expiresAt > now) {
      return cachedEmail.result;
    }

    const hrPayload = await fetchHudsonRockStealersJson(
      `https://cavalier.hudsonrock.com/api/json/v2/osint-tools/search-by-email?email=${encodeURIComponent(emailCandidate.email)}`,
    );

    const parsed = requireStealersPayload(hrPayload);
    let riskLevel: SeverityLevel = 'low';
    if (parsed.corporateServicesCompromised > 0 || parsed.devices.length >= 2) {
      riskLevel = 'critical';
    } else if (parsed.devices.length === 1) {
      riskLevel = 'high';
    }

    const result: IocLookupResult = {
      kind: 'email',
      query: emailCandidate.email,
      emailDomain: emailCandidate.domain,
      riskLevel,
      infostealerRecordCount: parsed.devices.length,
      corporateServicesCompromised: parsed.corporateServicesCompromised,
      userServicesCompromised: parsed.userServicesCompromised,
      ...(parsed.devices.length > 0 ? { infostealerDevices: parsed.devices } : {}),
      referenceUrl: 'https://www.hudsonrock.com/free-tools',
    };
    setBounded(iocResultCache, cacheKey, { expiresAt: now + IOC_RESULT_TTL_MS, result }, 400);
    return result;
  }

  const usernameCandidate = extractUsernameCandidate(q);
  if (usernameCandidate) {
    const cacheKey = `user:${usernameCandidate.toLowerCase()}`;
    const cachedUser = iocResultCache.get(cacheKey);
    if (cachedUser && cachedUser.expiresAt > now) {
      return cachedUser.result;
    }

    const hrPayload = await fetchHudsonRockStealersJson(
      `https://cavalier.hudsonrock.com/api/json/v2/osint-tools/search-by-username?username=${encodeURIComponent(usernameCandidate)}`,
    );

    const parsed = requireStealersPayload(hrPayload);
    let riskLevel: SeverityLevel = 'low';
    if (parsed.corporateServicesCompromised > 0 || parsed.devices.length >= 2) {
      riskLevel = 'critical';
    } else if (parsed.devices.length === 1) {
      riskLevel = 'high';
    }

    const result: IocLookupResult = {
      kind: 'username',
      query: `@${usernameCandidate}`,
      riskLevel,
      infostealerRecordCount: parsed.devices.length,
      corporateServicesCompromised: parsed.corporateServicesCompromised,
      userServicesCompromised: parsed.userServicesCompromised,
      ...(parsed.devices.length > 0 ? { infostealerDevices: parsed.devices } : {}),
      referenceUrl: 'https://www.hudsonrock.com/free-tools',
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

    const rootDomain = extractRegistrableDomain(domainHost);
    const urlhausKey = process.env.URLHAUS_AUTH_KEY?.trim();
    let phishResponded = false;
    let urlhausResponded = false;

    const [resolvedIps, phishPayload, urlhausPayload, rootOsint] = await Promise.all([
      resolveIpv4WithTimeout(domainHost, options?.resolve4),
      fetchJsonWithTimeout<unknown>(
        `https://phishstats.info:2096/api/phishing?_where=(url,like,~${encodeURIComponent(domainHost)}~)&_sort=-id&_size=5`,
        { timeoutMs: 6_000, retries: 0, userAgent: NAMED_APP_UA },
      )
        .then((v) => {
          phishResponded = true;
          return v;
        })
        .catch((err) => {
          if ((err as { status?: number } | undefined)?.status === 404) phishResponded = true;
          return null;
        }),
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
          )
            .then((v) => {
              urlhausResponded = true;
              return v;
            })
            .catch(() => null)
        : Promise.resolve(null),
      resolveRootDomainOsint(rootDomain, now),
    ]);

    if (
      resolvedIps.length === 0 &&
      !phishResponded &&
      !urlhausResponded &&
      !rootOsint.anyResponded
    ) {
      throw Object.assign(
        new Error(
          'Các nguồn tình báo tên miền (DNS / PhishStats / RDAP / CT) tạm thời không phản hồi, vui lòng thử lại sau.',
        ),
        { status: 503 },
      );
    }

    const shodanData =
      resolvedIps.length > 0
        ? await fetchJsonWithTimeout<RawShodanInternetDb>(
            `https://internetdb.shodan.io/${encodeURIComponent(resolvedIps[0])}`,
            { timeoutMs: 5_500, retries: 0, userAgent: NAMED_APP_UA },
          ).catch(() => null)
        : null;

    const rdap = rootOsint.rdap;
    const pickedSubs = sortAndSliceSubdomains(rootOsint.allSubdomains, rootDomain, domainHost);
    const tlsFirstSeenAt =
      rootOsint.earliestTlsMs !== null
        ? new Date(rootOsint.earliestTlsMs).toISOString().slice(0, 10)
        : undefined;
    const tlsFirstSeenDays =
      rootOsint.earliestTlsMs !== null
        ? Math.max(0, Math.floor((now - rootOsint.earliestTlsMs) / 86_400_000))
        : undefined;
    const ctPivot: CtSubdomainPivotSummary = {
      ...pickedSubs,
      ...(tlsFirstSeenAt ? { tlsFirstSeenAt } : {}),
      ...(tlsFirstSeenDays !== undefined ? { tlsFirstSeenDays } : {}),
    };
    const hrDomain = rootOsint.hrDomain;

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
      vulns.length >= 2 ||
      (rdap?.domainAgeDays !== undefined && rdap.domainAgeDays <= 7) ||
      (rdap?.newlyRegistered === true && ((hrDomain?.total ?? 0) > 0 || phishMatches.length >= 1))
    ) {
      riskLevel = 'critical';
    } else if (
      phishMatches.length >= 1 ||
      vulns.length === 1 ||
      rdap?.newlyRegistered === true ||
      (hrDomain?.employees ?? 0) >= 5 ||
      (hrDomain?.total ?? 0) >= 20
    ) {
      riskLevel = 'high';
    } else if (
      (hrDomain?.total ?? 0) >= 1 ||
      (rdap?.domainAgeDays !== undefined && rdap.domainAgeDays <= 90)
    ) {
      riskLevel = 'medium';
    }

    const unavailableSources = [
      ...(phishResponded ? [] : ['PhishStats']),
      ...(hrDomain ? [] : ['HudsonRock']),
      ...(urlhausKey && !urlhausResponded ? ['URLhaus'] : []),
    ];

    const result: IocLookupResult = {
      kind: 'domain',
      ...(unavailableSources.length > 0 ? { unavailableSources } : {}),
      query: domainHost,
      rootDomain,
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
      ...(rdap?.registeredAt ? { domainRegisteredAt: rdap.registeredAt } : {}),
      ...(rdap?.expiresAt ? { domainExpiresAt: rdap.expiresAt } : {}),
      ...(rdap?.domainAgeDays !== undefined ? { domainAgeDays: rdap.domainAgeDays } : {}),
      ...(rdap?.newlyRegistered !== undefined ? { newlyRegistered: rdap.newlyRegistered } : {}),
      ...(rdap?.registrar ? { registrar: rdap.registrar } : {}),
      ...(rdap?.dnssecSigned !== undefined ? { dnssecSigned: rdap.dnssecSigned } : {}),
      ...(!rdap?.registeredAt && ctPivot.tlsFirstSeenAt
        ? {
            tlsFirstSeenAt: ctPivot.tlsFirstSeenAt,
            ...(ctPivot.tlsFirstSeenDays !== undefined
              ? { tlsFirstSeenDays: ctPivot.tlsFirstSeenDays }
              : {}),
          }
        : {}),
      ...(ctPivot.subdomainCount > 0
        ? { subdomainCount: ctPivot.subdomainCount, subdomains: ctPivot.subdomains }
        : {}),
      ...(hrDomain
        ? {
            infostealerTotal: hrDomain.total,
            infostealerEmployees: hrDomain.employees,
            infostealerUsers: hrDomain.users,
            infostealerThirdParties: hrDomain.thirdParties,
            ...(hrDomain.urls.length > 0 ? { infostealerUrls: hrDomain.urls } : {}),
          }
        : {}),
      referenceUrl: `https://urlscan.io/domain/${encodeURIComponent(domainHost)}`,
    };
    if (unavailableSources.length === 0) {
      setBounded(iocResultCache, cacheKey, { expiresAt: now + IOC_RESULT_TTL_MS, result }, 400);
    }
    return result;
  }

  throw new Error(
    'Nhập địa chỉ IP (45.148.10.240), mã CVE (CVE-2024-38477), tên miền/URL (tuvan.acman.vn), Email (secops@company.vn), @username hoặc gói OSS (npm:lodash)',
  );
}
