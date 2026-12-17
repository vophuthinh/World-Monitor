import type { HptCtDomainEntry } from './types';

export interface RawCtLogCertificate {
  name_value?: string;
  common_name?: string;
  issuer_name?: string;
  entry_timestamp?: string;
  not_before?: string;
}

const PHISHING_LURE_KEYWORDS = [
  'login',
  'signin',
  'auth',
  'sso',
  'verify',
  'portal',
  'secure',
  'update',
  'mail',
  'webmail',
  'vpn',
  'admin',
  'support',
  'account',
  'hr',
  'invoice',
  'payment',
] as const;

const GENERIC_SECOND_LEVEL = new Set(['com', 'net', 'org', 'edu', 'gov', 'co', 'ac']);

const KNOWN_BENIGN_VN_SLDS = new Set([
  'fpt',
  'hat',
  'hot',
  'hit',
  'hpc',
  'hpg',
  'htv',
  'vpt',
  'spt',
]);

const SUSPICIOUS_TLDS = new Set([
  'xyz',
  'top',
  'click',
  'shop',
  'online',
  'site',
  'live',
  'icu',
  'buzz',
  'tk',
  'ml',
  'ga',
  'cf',
  'gq',
  'zip',
  'mov',
]);

const BRAND_IDENTITY_AFFIXES = [
  'vn',
  'vietnam',
  'cyber',
  'hsoc',
  'corp',
  'tech',
  'group',
] as const;

const HOMOGLYPH_CHAR_MAP: Record<string, string> = {
  đ: 'd',
  ð: 'd',
  ø: 'o',
  ł: 'l',
  ß: 'ss',
  // Cyrillic lowercase lookalikes
  а: 'a',
  в: 'b',
  е: 'e',
  і: 'i',
  ј: 'j',
  к: 'k',
  м: 'm',
  н: 'h',
  о: 'o',
  р: 'p',
  с: 'c',
  т: 't',
  у: 'y',
  х: 'x',
  // Greek lowercase lookalikes
  α: 'a',
  β: 'b',
  ε: 'e',
  η: 'h',
  ι: 'i',
  κ: 'k',
  ν: 'v',
  ο: 'o',
  ρ: 'p',
  τ: 't',
  υ: 'u',
  χ: 'x',
  // Digit lookalikes
  '0': 'o',
  '1': 'l',
};

function escapeRegExp(s: string): string {
  return s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

/**
 * Pure TypeScript RFC 3492 Punycode label decoder (works identically in browser and Node,
 * including mixed-script / non-UTS46 labels like `xn--ht-21a` -> `hǄt`).
 */
function decodePunycodeLabel(encoded: string): string | null {
  if (!encoded || encoded.length > 63) return null;
  const base = 36;
  const tMin = 1;
  const tMax = 26;
  const skew = 38;
  const damp = 700;
  let bias = 72;
  let n = 128;

  const adapt = (deltaArg: number, numPoints: number, firstTime: boolean): number => {
    let delta = firstTime ? Math.floor(deltaArg / damp) : Math.floor(deltaArg / 2);
    delta += Math.floor(delta / numPoints);
    let k = 0;
    const threshold = Math.floor(((base - tMin) * tMax) / 2);
    while (delta > threshold) {
      delta = Math.floor(delta / (base - tMin));
      k += base;
    }
    return k + Math.floor(((base - tMin + 1) * delta) / (delta + skew));
  };

  const basicEnd = encoded.lastIndexOf('-');
  const out: number[] = [];
  for (let j = 0; j < (basicEnd > 0 ? basicEnd : 0); j += 1) {
    const cp = encoded.charCodeAt(j);
    if (cp >= 0x80) return null;
    out.push(cp);
  }

  let i = 0;
  let idx = basicEnd >= 0 ? basicEnd + 1 : 0;
  while (idx < encoded.length) {
    const oldi = i;
    let w = 1;
    for (let k = base; ; k += base) {
      if (idx >= encoded.length) return null;
      const cp = encoded.charCodeAt(idx);
      idx += 1;
      const digit =
        cp >= 48 && cp <= 57
          ? cp - 22
          : cp >= 65 && cp <= 90
            ? cp - 65
            : cp >= 97 && cp <= 122
              ? cp - 97
              : base;
      if (digit >= base) return null;
      if (i > Number.MAX_SAFE_INTEGER - digit * w) return null;
      i += digit * w;
      const t = k <= bias ? tMin : k >= bias + tMax ? tMax : k - bias;
      if (digit < t) break;
      if (w > Math.floor(Number.MAX_SAFE_INTEGER / (base - t))) return null;
      w *= base - t;
    }
    const len = out.length + 1;
    bias = adapt(i - oldi, len, oldi === 0);
    n += Math.floor(i / len);
    if (n > 0x10ffff || (n >= 0xd800 && n <= 0xdfff)) return null;
    i %= len;
    out.splice(i, 0, n);
    i += 1;
  }

  return out.length > 0 ? String.fromCodePoint(...out) : null;
}

function foldHomoglyphs(text: string, normForm: 'NFD' | 'NFKC' = 'NFD'): string {
  const decomposed =
    normForm === 'NFKC'
      ? text.normalize('NFKC').normalize('NFD')
      : text.normalize('NFD');
  const stripped = decomposed.replace(/\p{M}/gu, '').toLowerCase();
  let out = '';
  for (const ch of stripped) {
    out += HOMOGLYPH_CHAR_MAP[ch] ?? ch;
  }
  return out;
}

function matchesIdnBrandHomograph(domainParts: readonly string[], brandToken: string): boolean {
  const prefixParts = domainParts.slice(0, -1);
  for (const part of prefixParts) {
    if (!part.startsWith('xn--')) continue;
    if (part.includes(brandToken)) return true;
    const decoded = decodePunycodeLabel(part.slice(4));
    if (!decoded) continue;
    const lowDecoded = decoded.toLowerCase();
    const nfdFolded = foldHomoglyphs(lowDecoded, 'NFD');
    const nfkcFolded = foldHomoglyphs(lowDecoded, 'NFKC');
    if (nfdFolded.includes(brandToken) || nfkcFolded.includes(brandToken)) {
      return true;
    }
    for (const variant of [lowDecoded, nfdFolded, nfkcFolded]) {
      for (const seg of variant.split(/[-_]+/)) {
        const codePoints = [...seg];
        if (
          codePoints.length >= brandToken.length &&
          codePoints.length <= brandToken.length + 1 &&
          levenshteinDistance(codePoints.join(''), brandToken) <= 1
        ) {
          return true;
        }
      }
    }
  }
  return false;
}

function levenshteinDistance(a: string, b: string): number {
  if (a === b) return 0;
  if (a.length === 0) return b.length;
  if (b.length === 0) return a.length;

  const prev = new Uint16Array(b.length + 1);
  const curr = new Uint16Array(b.length + 1);
  for (let j = 0; j <= b.length; j += 1) prev[j] = j;

  for (let i = 1; i <= a.length; i += 1) {
    curr[0] = i;
    const ca = a.charCodeAt(i - 1);
    for (let j = 1; j <= b.length; j += 1) {
      const cost = ca === b.charCodeAt(j - 1) ? 0 : 1;
      curr[j] = Math.min(
        prev[j] + 1,
        curr[j - 1] + 1,
        prev[j - 1] + cost,
      );
    }
    prev.set(curr);
  }
  return prev[b.length];
}

function isAdjacentTransposition(a: string, b: string): boolean {
  if (a.length !== b.length || a.length < 2) return false;
  let diffIdx = -1;
  for (let i = 0; i < a.length; i += 1) {
    if (a[i] !== b[i]) {
      if (diffIdx !== -1) return false;
      if (i + 1 >= a.length || a[i] !== b[i + 1] || a[i + 1] !== b[i]) return false;
      diffIdx = i;
      i += 1;
    }
  }
  return diffIdx !== -1;
}

function normalizeCandidateDomain(raw: string): string | null {
  const cleaned = raw
    .trim()
    .toLowerCase()
    .replace(/^\*\./, '')
    .replace(/\.$/, '');
  if (!cleaned || cleaned.includes(' ') || !cleaned.includes('.')) return null;
  if (!/^[a-z0-9.-]+$/.test(cleaned)) return null;
  return cleaned;
}

/**
 * Scores a domain against an official corporate domain (e.g. `hpt.vn`),
 * adapting `x0rz/phishing_catcher` Certificate Transparency heuristics.
 */
export function scoreBrandDomainCandidate(
  rawDomain: string,
  officialRoot = 'hpt.vn',
  meta?: { issuer?: string; loggedAt?: string },
): HptCtDomainEntry | null {
  const domain = normalizeCandidateDomain(rawDomain);
  if (!domain) return null;

  const root = officialRoot.toLowerCase();
  const brandToken = root.split('.')[0]; // 'hpt'

  // 1. Official verified corporate domain or subdomain (`hpt.vn` or `*.hpt.vn`)
  if (domain === root || domain.endsWith(`.${root}`)) {
    return {
      domain,
      kind: 'verified_asset',
      riskScore: 0,
      reasons: ['Chứng chỉ TLS thuộc miền chính thức ' + root],
      issuer: meta?.issuer,
      loggedAt: meta?.loggedAt,
    };
  }

  // Extract registrable-like label before TLD/SLD (e.g. `hpt-vn.com` -> `hpt-vn`, `login.hpt-vietnam.xyz` -> `login.hpt-vietnam`)
  const parts = domain.split('.');
  const tld = parts[parts.length - 1];
  const sldLabel =
    parts.length >= 3 && (tld === 'vn' || tld === 'uk' || tld === 'sg') && GENERIC_SECOND_LEVEL.has(parts[parts.length - 2])
      ? parts[parts.length - 3]
      : parts[parts.length - 2];
  const prefixText = parts.slice(0, -1).join('.');

  let score = 0;
  const reasons: string[] = [];

  // Punycode IDN homograph check (decodes `xn--` via RFC 3492 + folds diacritics/homoglyphs + Levenshtein <= 1)
  if (domain.includes('xn--') && matchesIdnBrandHomograph(parts, brandToken)) {
    score += 65;
    reasons.push('Tên miền mã hóa Punycode (IDN Homograph)');
  }

  // Direct `<brand>[-_.]?<affix|lure>` AND `<affix|lure>[-_.]?<brand>` spoofing (`hpt-vn`, `login-hpt.com`, `hpt-sso.vn`, `sso-login-hpt.com`)
  const escapedBrand = escapeRegExp(brandToken);
  const spoofAffixAlt = [...BRAND_IDENTITY_AFFIXES, ...PHISHING_LURE_KEYWORDS].map(escapeRegExp).join('|');
  const brandSpoofRe = new RegExp(
    `(?:^|[._-])(?:${escapedBrand}[-_.]?(?:${spoofAffixAlt})|(?:${spoofAffixAlt})[-_.]?${escapedBrand})(?:$|[._-])`,
    'i',
  );
  if (brandSpoofRe.test(prefixText)) {
    score += 55;
    reasons.push(`Giả mạo cụm nhận diện thương hiệu (${sldLabel})`);
  } else if (
    sldLabel !== brandToken &&
    !sldLabel.startsWith('xn--') &&
    !KNOWN_BENIGN_VN_SLDS.has(sldLabel) &&
    sldLabel.length >= 3 &&
    sldLabel.length <= 7 &&
    (levenshteinDistance(sldLabel.replace(/1/g, 'l').replace(/0/g, 'o'), brandToken) === 1 ||
      isAdjacentTransposition(sldLabel, brandToken)) &&
    domain.endsWith('.vn')
  ) {
    score += 48;
    reasons.push(`Tên miền .vn sai khác 1 ký tự (Typosquatting: ${sldLabel})`);
  } else if (sldLabel === brandToken && !domain.endsWith(`.${root}`)) {
    // Exact `hpt.<suspicious-tld>` combined with phishing lure or risky TLD
    if (SUSPICIOUS_TLDS.has(tld)) {
      score += 48;
      reasons.push(`Đăng ký trùng tên ngắn trên TLD rủi ro cao (.${tld})`);
    }
  }

  const matchedLures = PHISHING_LURE_KEYWORDS.filter((kw) =>
    new RegExp(`(?:^|[._-])${kw}(?:$|[._-])`, 'i').test(prefixText),
  );
  if (matchedLures.length > 0 && (score > 0 || sldLabel.includes(brandToken))) {
    score += Math.min(35, matchedLures.length * 20);
    reasons.push(`Chứa từ khóa mồi nhử đăng nhập (${matchedLures.slice(0, 2).join(', ')})`);
  }

  if (score > 0 && SUSPICIOUS_TLDS.has(tld) && !reasons.some((r) => r.includes('TLD'))) {
    score += 18;
    reasons.push(`TLD lừa đảo phổ biến (.${tld})`);
  }

  if (score < 45) return null;

  return {
    domain,
    kind: 'suspicious_lookalike',
    riskScore: Math.min(100, score),
    reasons,
    issuer: meta?.issuer,
    loggedAt: meta?.loggedAt,
  };
}

function cleanIssuerName(raw?: string): string | undefined {
  if (!raw) return undefined;
  const cnMatch = raw.match(/CN=([^,/]+)/i) ?? raw.match(/O=([^,/]+)/i);
  const label = (cnMatch ? cnMatch[1] : raw).replace(/^"|"$/g, '').trim();
  return label ? label.slice(0, 48) : undefined;
}

/**
 * Parses `crt.sh` JSON rows into deduplicated official corporate TLS assets
 * and high-risk lookalike domains.
 */
export function analyzeCtCertificateEntries(
  rows: readonly RawCtLogCertificate[],
  officialRoot = 'hpt.vn',
): {
  verifiedAssets: HptCtDomainEntry[];
  suspiciousLookalikes: HptCtDomainEntry[];
} {
  const verifiedMap = new Map<string, HptCtDomainEntry>();
  const suspiciousMap = new Map<string, HptCtDomainEntry>();

  for (const row of rows) {
    const rawNames = `${row.name_value ?? ''}\n${row.common_name ?? ''}`
      .split(/\r?\n/)
      .map((s) => s.trim())
      .filter(Boolean);
    const issuer = cleanIssuerName(row.issuer_name);
    const loggedAt = (row.entry_timestamp ?? row.not_before)?.slice(0, 10);

    for (const rawName of rawNames) {
      const evaluated = scoreBrandDomainCandidate(rawName, officialRoot, { issuer, loggedAt });
      if (!evaluated) continue;

      if (evaluated.kind === 'verified_asset') {
        const prev = verifiedMap.get(evaluated.domain);
        if (!prev || (evaluated.loggedAt && (!prev.loggedAt || evaluated.loggedAt > prev.loggedAt))) {
          verifiedMap.set(evaluated.domain, evaluated);
        }
      } else {
        const prev = suspiciousMap.get(evaluated.domain);
        if (!prev || evaluated.riskScore > prev.riskScore) {
          suspiciousMap.set(evaluated.domain, evaluated);
        }
      }
    }
  }

  const verifiedAssets = [...verifiedMap.values()]
    .toSorted((a, b) => (b.loggedAt ?? '').localeCompare(a.loggedAt ?? '') || a.domain.localeCompare(b.domain))
    .slice(0, 16);

  const suspiciousLookalikes = [...suspiciousMap.values()]
    .toSorted((a, b) => b.riskScore - a.riskScore || (b.loggedAt ?? '').localeCompare(a.loggedAt ?? ''))
    .slice(0, 12);

  return { verifiedAssets, suspiciousLookalikes };
}

export function analyzePhishingDomains(
  domains: readonly string[],
  officialRoot = 'hpt.vn',
): {
  verifiedAssets: HptCtDomainEntry[];
  suspiciousLookalikes: HptCtDomainEntry[];
} {
  return analyzeCtCertificateEntries(
    domains.map((name_value) => ({ name_value })),
    officialRoot,
  );
}
