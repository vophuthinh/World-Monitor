import { analyzeCtCertificateEntries, type RawCtLogCertificate } from '@shared/domain-phishing-radar';
import type { HptBrandRadarSummary } from '@shared/types';
import { DEFAULT_BROWSER_UA, fetchJsonWithTimeout } from '../../lib/http';

const CT_CACHE_TTL_MS = 6 * 3_600_000; // Polite 6h cadence for public crt.sh logs
const CRT_SH_HPT_OFFICIAL_URL = 'https://crt.sh/?q=%25.hpt.vn&output=json';
const CRT_SH_HPT_LOOKALIKE_URL = 'https://crt.sh/?q=%25hpt-vn%25&output=json';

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
  if (lastAttemptMs > 0 && now - lastAttemptMs < 30 * 60_000 && baseline) {
    return baseline;
  }
  lastAttemptMs = now;

  const [officialRes, lookalikeRes] = await Promise.allSettled([
    fetchJsonWithTimeout<RawCtLogCertificate[]>(CRT_SH_HPT_OFFICIAL_URL, {
      timeoutMs: 6_500,
      retries: 0,
      userAgent: DEFAULT_BROWSER_UA,
    }),
    fetchJsonWithTimeout<RawCtLogCertificate[]>(CRT_SH_HPT_LOOKALIKE_URL, {
      timeoutMs: 6_500,
      retries: 0,
      userAgent: DEFAULT_BROWSER_UA,
    }),
  ]);

  const rows: RawCtLogCertificate[] = [];
  let anySucceeded = false;

  if (officialRes.status === 'fulfilled' && Array.isArray(officialRes.value)) {
    anySucceeded = true;
    rows.push(...officialRes.value.slice(0, 250));
  }
  if (lookalikeRes.status === 'fulfilled' && Array.isArray(lookalikeRes.value)) {
    anySucceeded = true;
    rows.push(...lookalikeRes.value.slice(0, 150));
  }

  if (!anySucceeded) {
    return baseline ? { ...baseline, retained: true } : undefined;
  }

  const analyzed = analyzeCtCertificateEntries(rows, 'hpt.vn');
  const next: HptBrandRadarSummary = {
    verifiedAssets: analyzed.verifiedAssets,
    suspiciousLookalikes: analyzed.suspiciousLookalikes,
    scannedCertCount: rows.length,
    updatedAt: now,
    retained: false,
  };
  cachedRadar = next;
  return next;
}
