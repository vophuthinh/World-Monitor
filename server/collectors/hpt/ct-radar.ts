import { analyzeCtCertificateEntries, type RawCtLogCertificate } from '@shared/domain-phishing-radar';
import type { HptBrandRadarSummary, HptCtDomainEntry } from '@shared/types';
import { DEFAULT_BROWSER_UA, fetchJsonWithTimeout } from '../../lib/http';

const CT_CACHE_TTL_MS = 6 * 3_600_000; // Polite 6h cadence for public crt.sh logs
const crtShUrl = (q: string) => `https://crt.sh/?q=${encodeURIComponent(q)}&output=json`;
// ponytail: crt.sh is substring search only, so Punycode and 1-char typo domains are never fetched.
// A CertStream feed would be needed to cover those.
const CT_QUERIES = [
  { url: crtShUrl('%.hpt.vn'), maxRows: 250 },
  { url: crtShUrl('%hpt-vn%'), maxRows: 150 },
  { url: crtShUrl('%hptvietnam%'), maxRows: 150 },
  { url: crtShUrl('%hptcyber%'), maxRows: 150 },
  { url: crtShUrl('%hptgroup%'), maxRows: 150 },
];

let cachedRadar: HptBrandRadarSummary | null = null;
let lastAttemptMs = 0;

export function resetCtBrandRadarCacheForTest(): void {
  cachedRadar = null;
  lastAttemptMs = 0;
}

/**
 * Passively inspects public Certificate Transparency (`crt.sh`) logs for both
 * verified `*.hpt.vn` TLS infrastructure and suspicious brand-impersonation certificates.
 * Never throws; retains previous snapshot if `crt.sh` is temporarily busy.
 */
export async function fetchHptCtBrandRadar(
  now = Date.now(),
  previous?: HptBrandRadarSummary,
): Promise<HptBrandRadarSummary | undefined> {
  const baseline = cachedRadar ?? previous;
  if (baseline && now - baseline.updatedAt < CT_CACHE_TTL_MS && !baseline.retained) {
    return baseline;
  }
  if (lastAttemptMs > 0 && now - lastAttemptMs < 30 * 60_000) {
    return baseline;
  }
  lastAttemptMs = now;

  const results = await Promise.allSettled(
    CT_QUERIES.map(({ url }) =>
      fetchJsonWithTimeout<RawCtLogCertificate[]>(url, {
        timeoutMs: 6_500,
        retries: 0,
        userAgent: DEFAULT_BROWSER_UA,
      }),
    ),
  );

  const rows: RawCtLogCertificate[] = [];
  let succeeded = 0;
  results.forEach((res, i) => {
    if (res.status === 'fulfilled' && Array.isArray(res.value)) {
      succeeded += 1;
      rows.push(...res.value.slice(0, CT_QUERIES[i].maxRows));
    }
  });

  if (succeeded === 0) {
    if (baseline) cachedRadar = { ...baseline, retained: true };
    return cachedRadar ?? undefined;
  }

  const partial = succeeded < CT_QUERIES.length;
  const analyzed = analyzeCtCertificateEntries(rows, 'hpt.vn');
  // On a partial outage keep earlier findings the failed queries would have returned.
  const merge = (fresh: HptCtDomainEntry[], old: HptCtDomainEntry[] | undefined, cap: number) =>
    partial && old
      ? [...new Map([...old, ...fresh].map((e) => [e.domain, e])).values()].slice(0, cap)
      : fresh;
  const next: HptBrandRadarSummary = {
    verifiedAssets: merge(analyzed.verifiedAssets, baseline?.verifiedAssets, 16),
    suspiciousLookalikes: merge(analyzed.suspiciousLookalikes, baseline?.suspiciousLookalikes, 10),
    scannedCertCount: rows.length,
    updatedAt: now,
    retained: partial,
  };
  cachedRadar = next;
  return next;
}
