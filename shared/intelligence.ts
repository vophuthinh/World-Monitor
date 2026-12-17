import { createSearchMatcher } from './search';
import type {
  GeoPointFeature,
  MitreTechniqueTag,
  NewsItem,
  PortWatchChokepointStat,
  PortWatchSnapshot,
  PredictionItem,
  TechCyberItem,
} from './types';

export type PostureLevel = 'NORMAL' | 'ELEVATED' | 'CRITICAL';

export interface TheaterPostureSummary {
  id: string;
  name: string;
  lat: number;
  lon: number;
  zoom: number;
  posture: PostureLevel;
  score: number;
  seaCount: number;
  conflictCount: number;
  cyberCount: number;
  dailyTransits?: number;
  dailyTankers?: number;
  transitDeltaPct?: number;
}

interface TheaterBoxSpec {
  id: string;
  name: string;
  lat: number;
  lon: number;
  zoom: number;
  bbox: [number, number, number, number]; // [latMin, lonMin, latMax, lonMax]
}

const THEATER_SPECS: readonly TheaterBoxSpec[] = [
  {
    id: 'east-sea',
    name: 'Biển Đông & Việt Nam',
    lat: 14.5,
    lon: 111.5,
    zoom: 4.8,
    bbox: [3.0, 102.0, 23.2, 121.2],
  },
  {
    id: 'taiwan-strait',
    name: 'Eo biển Đài Loan',
    lat: 24.2,
    lon: 120.5,
    zoom: 5.8,
    bbox: [21.0, 116.5, 27.5, 124.5],
  },
  {
    id: 'hormuz-gulf',
    name: 'Eo biển Hormuz & Vịnh Ba Tư',
    lat: 26.2,
    lon: 55.2,
    zoom: 5.3,
    bbox: [22.0, 47.5, 31.5, 60.5],
  },
  {
    id: 'red-sea-levant',
    name: 'Biển Đỏ · Bab el-Mandeb · Levant',
    lat: 21.5,
    lon: 39.2,
    zoom: 4.6,
    bbox: [11.0, 31.0, 36.5, 45.5],
  },
  {
    id: 'eastern-europe',
    name: 'Đông Âu & Biển Đen',
    lat: 47.8,
    lon: 33.5,
    zoom: 4.7,
    bbox: [41.0, 21.0, 56.5, 42.5],
  },
  {
    id: 'korean-peninsula',
    name: 'Bán đảo Triều Tiên & Nhật Bản',
    lat: 37.5,
    lon: 128.5,
    zoom: 5.2,
    bbox: [32.0, 123.5, 43.0, 141.5],
  },
];

function inBbox(pt: { lat: number; lon: number }, bbox: [number, number, number, number]): boolean {
  return pt.lat >= bbox[0] && pt.lat <= bbox[2] && pt.lon >= bbox[1] && pt.lon <= bbox[3];
}

/** Unicode-aware word boundary regex so Vietnamese diacritics (`Đài Loan`, `Hoa Kỳ`, `phóng xạ`) match reliably. */
function uWordRegex(alternation: string): RegExp {
  return new RegExp(`(?<![\\p{L}\\p{N}])(?:${alternation})(?![\\p{L}\\p{N}])`, 'iu');
}

function resolveTheaterPortWatch(
  theaterId: string,
  portWatch?: PortWatchSnapshot | null,
): { dailyTransits: number; dailyTankers: number; transitDeltaPct?: number } | undefined {
  if (!portWatch?.chokepoints?.length) return undefined;
  const byId = new Map(portWatch.chokepoints.map((c) => [c.portId, c]));

  let matched: PortWatchChokepointStat[] = [];
  if (theaterId === 'east-sea') {
    matched = (['chokepoint14', 'chokepoint27', 'chokepoint25'] as const)
      .map((id) => byId.get(id))
      .filter((x): x is PortWatchChokepointStat => Boolean(x));
    if (matched.length === 0) {
      const malacca = byId.get('chokepoint5');
      if (malacca) matched = [malacca];
    }
  } else if (theaterId === 'taiwan-strait') {
    const tw = byId.get('chokepoint11');
    if (tw) matched = [tw];
  } else if (theaterId === 'hormuz-gulf') {
    const hm = byId.get('chokepoint6');
    if (hm) matched = [hm];
  } else if (theaterId === 'red-sea-levant') {
    const red = byId.get('chokepoint4') ?? byId.get('chokepoint1');
    if (red) matched = [red];
  }

  if (matched.length === 0) return undefined;
  const dailyTransits = matched.reduce((sum, s) => sum + s.latestTotal, 0);
  const dailyTankers = matched.reduce((sum, s) => sum + s.latestTanker, 0);
  const withBase = matched.filter(
    (s) => s.baseline30dTotal !== undefined && s.baseline30dTotal > 0 && s.transitDeltaPct !== undefined,
  );
  let transitDeltaPct: number | undefined;
  if (withBase.length > 0) {
    const sum7 = withBase.reduce((sum, s) => sum + s.avg7dTotal, 0);
    const sum30 = withBase.reduce((sum, s) => sum + (s.baseline30dTotal ?? 0), 0);
    if (sum30 > 0) {
      transitDeltaPct = Number((((sum7 - sum30) / sum30) * 100).toFixed(1));
    }
  }
  return {
    dailyTransits,
    dailyTankers,
    ...(transitDeltaPct !== undefined ? { transitDeltaPct } : {}),
  };
}

export function computeTheaterPostures(input: {
  vessels: readonly GeoPointFeature[];
  geopolitics: readonly GeoPointFeature[];
  cyberThreats: readonly GeoPointFeature[];
  portWatch?: PortWatchSnapshot | null;
}): TheaterPostureSummary[] {
  return THEATER_SPECS.map((spec) => {
    let seaCount = 0;
    for (const f of input.vessels) {
      if (inBbox(f, spec.bbox)) seaCount += 1;
    }

    let conflictCount = 0;
    let criticalConflictCount = 0;
    for (const c of input.geopolitics) {
      if (inBbox(c, spec.bbox)) {
        conflictCount += 1;
        if (c.severity === 'critical' || c.severity === 'high') criticalConflictCount += 1;
      }
    }

    let cyberCount = 0;
    for (const f of input.cyberThreats) {
      if (inBbox(f, spec.bbox)) cyberCount += 1;
    }

    const pw = resolveTheaterPortWatch(spec.id, input.portWatch);
    const transitDropBoost =
      pw?.transitDeltaPct !== undefined && pw.transitDeltaPct < -5
        ? Math.min(18, Math.round(Math.abs(pw.transitDeltaPct) * 0.5))
        : 0;

    const rawScore =
      10 +
      Math.min(18, seaCount * 0.1) +
      transitDropBoost +
      conflictCount * 5 +
      criticalConflictCount * 6 +
      cyberCount * 3;

    const score = Math.min(98, Math.max(12, Math.round(rawScore)));
    const posture: PostureLevel = score >= 65 ? 'CRITICAL' : score >= 36 ? 'ELEVATED' : 'NORMAL';

    return {
      id: spec.id,
      name: spec.name,
      lat: spec.lat,
      lon: spec.lon,
      zoom: spec.zoom,
      posture,
      score,
      seaCount,
      conflictCount,
      cyberCount,
      ...(pw
        ? {
            dailyTransits: pw.dailyTransits,
            dailyTankers: pw.dailyTankers,
            ...(pw.transitDeltaPct !== undefined ? { transitDeltaPct: pw.transitDeltaPct } : {}),
          }
        : {}),
    };
  });
}

export type CiiBand = 'LOW' | 'MODERATE' | 'ELEVATED' | 'HIGH' | 'CRITICAL';

export interface CountryInstabilityEntry {
  code: string;
  name: string;
  lat: number;
  lon: number;
  score: number;
  band: CiiBand;
  isVietnam?: boolean;
  conflictComponent: number;
  cyberComponent: number;
  newsComponent: number;
}

interface CountryRiskSeed {
  code: string;
  name: string;
  baseline: number;
  lat: number;
  lon: number;
  bbox: [number, number, number, number];
  keywords: RegExp;
  isVietnam?: boolean;
}

const COUNTRY_RISK_SEEDS: readonly CountryRiskSeed[] = [
  {
    code: 'VN',
    name: 'Việt Nam',
    baseline: 16,
    lat: 16.0,
    lon: 108.0,
    bbox: [8.0, 102.0, 23.5, 115.0],
    keywords: uWordRegex('việt nam|vietnam|hà nội|hanoi|tp\\.?\\s*hcm|đà nẵng'),
    isVietnam: true,
  },
  {
    code: 'UA',
    name: 'Ukraine',
    baseline: 82,
    lat: 49.0,
    lon: 31.4,
    bbox: [44.0, 22.0, 52.5, 40.5],
    keywords: uWordRegex('ukraine|kyiv|kharkiv|odesa|donetsk'),
  },
  {
    code: 'IL',
    name: 'Israel / Levant',
    baseline: 76,
    lat: 31.8,
    lon: 35.0,
    bbox: [29.5, 34.0, 34.5, 36.5],
    keywords: uWordRegex('israel|gaza|tel aviv|jerusalem|hezbollah|lebanon'),
  },
  {
    code: 'IR',
    name: 'Iran',
    baseline: 71,
    lat: 32.4,
    lon: 53.7,
    bbox: [25.0, 44.0, 39.8, 63.3],
    keywords: uWordRegex('iran|tehran|hormuz|natanz|irgc'),
  },
  {
    code: 'RU',
    name: 'Nga (Russia)',
    baseline: 68,
    lat: 55.75,
    lon: 37.62,
    bbox: [41.2, 27.0, 70.0, 145.0],
    keywords: uWordRegex('russia|moscow|kremlin|nga'),
  },
  {
    code: 'MM',
    name: 'Myanmar',
    baseline: 69,
    lat: 19.76,
    lon: 96.07,
    bbox: [9.8, 92.2, 28.5, 101.2],
    keywords: uWordRegex('myanmar|yangon|mandalay'),
  },
  {
    code: 'KP',
    name: 'Triều Tiên (DPRK)',
    baseline: 64,
    lat: 39.03,
    lon: 125.75,
    bbox: [37.7, 124.2, 43.0, 130.7],
    keywords: uWordRegex('north korea|dprk|pyongyang|triều tiên|lazarus'),
  },
  {
    code: 'TW',
    name: 'Đài Loan (Taiwan)',
    baseline: 48,
    lat: 23.8,
    lon: 121.0,
    bbox: [21.8, 119.5, 25.5, 122.3],
    keywords: uWordRegex('taiwan|taipei|đài loan|tsmc'),
  },
  {
    code: 'CN',
    name: 'Trung Quốc',
    baseline: 38,
    lat: 35.86,
    lon: 104.19,
    bbox: [18.2, 73.5, 53.5, 134.8],
    keywords: uWordRegex('china|beijing|trung quốc|pla|bắc kinh'),
  },
  {
    code: 'PH',
    name: 'Philippines',
    baseline: 36,
    lat: 14.6,
    lon: 120.98,
    bbox: [5.0, 117.0, 19.5, 126.6],
    keywords: uWordRegex('philippines|manila|luzon'),
  },
  {
    code: 'US',
    name: 'Hoa Kỳ',
    baseline: 29,
    lat: 38.9,
    lon: -77.04,
    bbox: [24.5, -125.0, 49.5, -66.9],
    keywords: uWordRegex('united states|pentagon|washington|white house|fed|hoa kỳ'),
  },
  {
    code: 'TH',
    name: 'Thái Lan',
    baseline: 26,
    lat: 13.75,
    lon: 100.5,
    bbox: [5.6, 97.3, 20.5, 105.6],
    keywords: uWordRegex('thái lan|thailand|bangkok|phuket|chiang mai'),
  },
  {
    code: 'ID',
    name: 'Indonesia',
    baseline: 25,
    lat: -6.2,
    lon: 106.82,
    bbox: [-11.0, 95.0, 5.9, 141.0],
    keywords: uWordRegex('indonesia|jakarta|nusantara|surabaya|natuna'),
  },
  {
    code: 'KH',
    name: 'Campuchia',
    baseline: 24,
    lat: 11.55,
    lon: 104.92,
    bbox: [10.35, 102.3, 14.5, 107.5],
    keywords: uWordRegex('campuchia|cambodia|phnom penh|phnôm pênh|sihanoukville'),
  },
  {
    code: 'LA',
    name: 'Lào',
    baseline: 21,
    lat: 17.97,
    lon: 102.63,
    bbox: [13.9, 100.1, 22.5, 107.7],
    keywords: uWordRegex('lào|laos|vientiane|viêng chăn|luang prabang'),
  },
  {
    code: 'MY',
    name: 'Malaysia',
    baseline: 20,
    lat: 3.14,
    lon: 101.69,
    bbox: [0.85, 99.6, 7.4, 119.3],
    keywords: uWordRegex('malaysia|kuala lumpur|putrajaya|johor|penang'),
  },
  {
    code: 'SG',
    name: 'Singapore',
    baseline: 12,
    lat: 1.35,
    lon: 103.82,
    bbox: [1.15, 103.6, 1.48, 104.1],
    keywords: uWordRegex('singapore'),
  },
];

function matchesCountryFeature(pt: GeoPointFeature, seed: CountryRiskSeed): boolean {
  const iso = typeof pt.meta?.country === 'string' ? pt.meta.country.trim().toUpperCase() : '';
  if (/^[A-Z]{2}$/.test(iso)) {
    return iso === seed.code;
  }
  if (!inBbox(pt, seed.bbox)) return false;

  // Disambiguate untagged coordinates where coarse rectangular country boxes overlap neighbors
  if (seed.code === 'VN') {
    if (pt.lat >= 18.15 && pt.lon >= 108.55) return false; // Hainan / Guangdong / Shenzhen / HK
    if (pt.lat >= 21.55 && pt.lon >= 108.1) return false; // Guangxi / Guangdong borderlands
    if (pt.lat >= 10.45 && pt.lat < 14.2 && pt.lon < 105.6) return false; // Cambodia interior
    if (pt.lat >= 14.2 && pt.lat < 19.5 && pt.lon < 104.2) return false; // Laos / Thailand interior
  } else if (seed.code === 'CN') {
    if (inBbox(pt, [21.8, 119.5, 25.5, 122.3])) return false; // Taiwan
    if (inBbox(pt, [37.7, 124.2, 43.0, 130.7])) return false; // DPRK
    if (inBbox(pt, [9.8, 92.2, 28.5, 101.2])) return false; // Myanmar
    if (pt.lat < 21.5 && pt.lon >= 102.0 && pt.lon <= 115.0 && !(pt.lat >= 18.15 && pt.lon >= 108.55)) {
      return false; // Vietnam mainland & East Sea archipelagos
    }
  } else if (seed.code === 'RU') {
    if (inBbox(pt, [44.0, 22.0, 52.5, 40.5])) return false; // Ukraine
  } else if (seed.code === 'KH') {
    if (pt.lon >= 106.05 && pt.lat < 12.2) return false; // Southern Vietnam / HCMC / Mekong Delta east
    if (pt.lon >= 107.35) return false; // Vietnam Central Highlands
  } else if (seed.code === 'LA') {
    if (pt.lat >= 19.5 && pt.lon >= 104.8) return false; // Northern Vietnam / Hanoi
    if (pt.lat < 19.5 && pt.lon >= 106.2) return false; // North-Central Vietnam coast
    if (pt.lat < 18.0 && pt.lon < 102.3) return false; // Northeast Thailand interior
  } else if (seed.code === 'TH') {
    if (pt.lat >= 10.4 && pt.lat < 14.2 && pt.lon >= 102.5) return false; // Cambodia
    if (pt.lat >= 17.8 && pt.lon >= 102.2) return false; // Laos
    if (pt.lat < 6.4 && pt.lon >= 100.1 && pt.lon <= 103.6 && pt.lat < 5.9) return false; // Peninsular Malaysia
  } else if (seed.code === 'MY') {
    if (inBbox(pt, [1.15, 103.6, 1.48, 104.1])) return false; // Singapore
  } else if (seed.code === 'ID') {
    if (inBbox(pt, [1.15, 103.6, 1.48, 104.1])) return false; // Singapore
    if (pt.lat >= 1.25 && pt.lon >= 99.6 && pt.lon <= 104.6) return false; // Peninsular Malaysia
    if (pt.lat >= 1.5 && pt.lon >= 109.5 && pt.lon <= 119.3) return false; // Malaysian Borneo / Brunei
  }
  return true;
}

function scoreToBand(score: number): CiiBand {
  if (score >= 75) return 'CRITICAL';
  if (score >= 58) return 'HIGH';
  if (score >= 40) return 'ELEVATED';
  if (score >= 25) return 'MODERATE';
  return 'LOW';
}

export function computeCountryInstabilityScores(input: {
  geopolitics: readonly GeoPointFeature[];
  cyberThreats: readonly GeoPointFeature[];
  news: readonly NewsItem[];
}): CountryInstabilityEntry[] {
  const normalizedNews = input.news.map((n) =>
    `${n.title} ${n.titleVi ?? ''} ${n.matchedLocation ?? ''}`.normalize('NFC'),
  );

  const rows = COUNTRY_RISK_SEEDS.map((seed) => {
    let conflicts = 0;
    for (const g of input.geopolitics) {
      if (matchesCountryFeature(g, seed)) conflicts += 1;
    }

    let cyber = 0;
    for (const c of input.cyberThreats) {
      if (matchesCountryFeature(c, seed)) cyber += 1;
    }

    let newsMentions = 0;
    for (const text of normalizedNews) {
      if (seed.keywords.test(text)) newsMentions += 1;
    }

    const conflictComponent = Math.min(100, seed.baseline + conflicts * 6);
    const cyberComponent = Math.min(100, Math.round(seed.baseline * 0.5 + cyber * 5));
    const newsComponent = Math.min(100, Math.round(seed.baseline * 0.55 + newsMentions * 4));

    const eventScore =
      conflictComponent * 0.45 +
      cyberComponent * 0.28 +
      newsComponent * 0.27;

    const composite = Math.min(97, Math.max(8, Math.round(seed.baseline * 0.45 + eventScore * 0.55)));

    return {
      code: seed.code,
      name: seed.name,
      lat: seed.lat,
      lon: seed.lon,
      score: composite,
      band: scoreToBand(composite),
      isVietnam: seed.isVietnam,
      conflictComponent,
      cyberComponent,
      newsComponent,
    };
  });

  // Sort Vietnam first for quick reference, then descending by instability score
  return rows.sort((a, b) => {
    if (a.isVietnam) return -1;
    if (b.isVietnam) return 1;
    return b.score - a.score;
  });
}

export interface CountryNewsGroup {
  code: string;
  name: string;
  isVietnam?: boolean;
  items: NewsItem[];
}

/** Group news by country using the CII keyword seeds. Newest first; countries with no news are dropped; Vietnam first, then most mentioned. */
export function groupNewsByCountry(news: readonly NewsItem[]): CountryNewsGroup[] {
  const newest = [...news].sort((a, b) => b.publishedAt - a.publishedAt);
  const groups = COUNTRY_RISK_SEEDS.map((seed) => ({
    code: seed.code,
    name: seed.name,
    isVietnam: seed.isVietnam,
    items: newest.filter((n) => seed.keywords.test(`${n.title} ${n.titleVi ?? ''} ${n.matchedLocation ?? ''}`.normalize('NFC'))),
  })).filter((g) => g.items.length > 0);
  return groups.sort((a, b) => (a.isVietnam ? -1 : b.isVietnam ? 1 : b.items.length - a.items.length));
}

export type IntelTopicId =
  | 'cyber'
  | 'nuclear'
  | 'sanctions'
  | 'intelligence'
  | 'maritime';

export interface UnifiedIntelFeedItem {
  id: string;
  title: string;
  titleVi?: string;
  source: string;
  publishedAt: number;
  url: string;
  cveId?: string;
  matchedLat?: number;
  matchedLon?: number;
  matchedLocation?: string;
}

const TOPIC_IDS: readonly IntelTopicId[] = ['cyber', 'nuclear', 'sanctions', 'intelligence', 'maritime'];

const TOPIC_MATCHERS: Record<IntelTopicId, RegExp> = {
  cyber: uWordRegex(
    'cyber|ransomware|malware|zero-day|0-day|cve-\\d{4}-\\d+|apt\\d*|phishing|data breach|hack|botnet|ddos|backdoor|exploit|an ninh mạng|tin tặc|mã độc|lỗ hổng',
  ),
  nuclear: uWordRegex(
    'nuclear|uranium|enrichment|iaea|plutonium|warhead|icbm|reactor|zaporizhzhia|natanz|yongbyon|hạt nhân|phóng xạ|làm giàu uranium',
  ),
  sanctions: uWordRegex(
    'sanctions?|embargo|tariffs?|trade war|export controls?|blacklist|ofac|trừng phạt|cấm vận|thuế quan|chiến tranh thương mại',
  ),
  intelligence: uWordRegex(
    'espionage|spy|intelligence agency|cia|mossad|mi6|fsb|mss|reconnaissance|surveillance|covert|osint|bellingcat|gián điệp|tình báo|trinh sát',
  ),
  maritime: uWordRegex(
    'tankers?|cargo (?:ship|vessel)s?|container (?:ship|vessel|port)s?|freight|shipping (?:lane|route|line)s?|strait of hormuz|south china sea|biển đông|hoàng sa|trường sa|malacca|red sea|biển đỏ|bab el-mandeb|suez|piracy|tàu biển|tàu hàng|cảng biển|eo biển',
  ),
};

export function classifyLiveIntelTopics(
  news: readonly NewsItem[],
  techItems: readonly TechCyberItem[],
): Record<IntelTopicId, UnifiedIntelFeedItem[]> {
  const buckets: Record<IntelTopicId, UnifiedIntelFeedItem[]> = {
    cyber: [],
    nuclear: [],
    sanctions: [],
    intelligence: [],
    maritime: [],
  };

  const seenByTopic: Record<IntelTopicId, Set<string>> = {
    cyber: new Set(),
    nuclear: new Set(),
    sanctions: new Set(),
    intelligence: new Set(),
    maritime: new Set(),
  };

  const ingestItem = (item: UnifiedIntelFeedItem) => {
    const hay = `${item.title} ${item.titleVi ?? ''} ${item.source} ${item.cveId ?? ''}`.normalize('NFC');
    let cleanUrl: string | undefined;
    for (const topicId of TOPIC_IDS) {
      if (TOPIC_MATCHERS[topicId].test(hay)) {
        cleanUrl ??= item.url.split(/[?#]/)[0];
        if (!seenByTopic[topicId].has(cleanUrl)) {
          seenByTopic[topicId].add(cleanUrl);
          buckets[topicId].push(item);
        }
      }
    }
  };

  for (const n of news) {
    ingestItem({
      id: n.id,
      title: n.title,
      titleVi: n.titleVi,
      source: n.source,
      publishedAt: n.publishedAt,
      url: n.url,
      matchedLat: n.matchedLat,
      matchedLon: n.matchedLon,
      matchedLocation: n.matchedLocation,
    });
  }

  for (const t of techItems) {
    if (t.subCategory !== 'cyber' && !t.cveId) continue;
    ingestItem({
      id: t.id,
      title: t.title,
      titleVi: t.titleVi,
      source: t.source,
      publishedAt: t.publishedAt,
      url: t.url,
      cveId: t.cveId,
      matchedLat: t.matchedLat,
      matchedLon: t.matchedLon,
      matchedLocation: t.matchedLocation,
    });
  }

  for (const topicId of TOPIC_IDS) {
    buckets[topicId] = buckets[topicId]
      .sort((a, b) => b.publishedAt - a.publishedAt)
      .slice(0, 35);
  }

  return buckets;
}

export interface TrendingSpikeItem {
  term: string;
  mentions: number;
  sourceCount: number;
  kind: 'cve' | 'flashpoint' | 'tech_ai' | 'macro';
  searchQuery?: string;
  targetTab?: 'news' | 'tech';
}

const WATCHED_SPIKE_ENTITIES: ReadonlyArray<{
  label: string;
  kind: TrendingSpikeItem['kind'];
  pattern: RegExp;
}> = [
  { label: 'Biển Đông', kind: 'flashpoint', pattern: uWordRegex('biển đông|south china sea|trường sa|hoàng sa') },
  { label: 'Hormuz / Iran', kind: 'flashpoint', pattern: uWordRegex('hormuz|iran|tehran') },
  { label: 'Ukraine / Nga', kind: 'flashpoint', pattern: uWordRegex('ukraine|kyiv|russia|moscow') },
  { label: 'Đài Loan / TSMC', kind: 'flashpoint', pattern: uWordRegex('taiwan|đài loan|tsmc') },
  { label: 'Biển Đỏ / Levant', kind: 'flashpoint', pattern: uWordRegex('red sea|biển đỏ|israel|gaza|lebanon') },
  { label: 'Zero-Day / Ransomware', kind: 'cve', pattern: uWordRegex('zero-day|0-day|ransomware|exploit') },
  { label: 'OpenAI / GPT', kind: 'tech_ai', pattern: uWordRegex('openai|chatgpt|gpt-\\d(?:[a-z0-9.-]*[a-z0-9])?|stargate') },
  { label: 'Gemini / DeepMind', kind: 'tech_ai', pattern: uWordRegex('gemini|deepmind|alphafold|alphagenome') },
  { label: 'NVIDIA / Chip AI', kind: 'tech_ai', pattern: uWordRegex('nvidia|blackwell|gpu|semiconductor|bán dẫn') },
  { label: 'Thuế quan / Fed', kind: 'macro', pattern: uWordRegex('tariffs?|thuế quan|federal reserve|fed|lãi suất') },
];

export function detectTrendingSpikes(
  news: readonly NewsItem[],
  techItems: readonly TechCyberItem[],
): TrendingSpikeItem[] {
  const allDocs: Array<{ text: string; source: string; tab: 'news' | 'tech' }> = [];
  for (const n of news) {
    allDocs.push({ text: `${n.title} ${n.titleVi ?? ''}`.normalize('NFC'), source: n.source, tab: 'news' });
  }
  for (const t of techItems) {
    allDocs.push({ text: `${t.title} ${t.titleVi ?? ''} ${t.cveId ?? ''}`.normalize('NFC'), source: t.source, tab: 'tech' });
  }

  const cveMap = new Map<string, { mentions: number; newsHits: number; techHits: number; sources: Set<string> }>();
  for (const doc of allDocs) {
    const matches = doc.text.match(/\bCVE-\d{4}-\d{4,7}\b/gi);
    if (!matches) continue;
    // Deduplicate identical CVE tokens within a single bilingual document (`title` + `titleVi` + `cveId`)
    const seenInDoc = new Set<string>();
    for (const raw of matches) {
      seenInDoc.add(raw.toUpperCase());
    }
    for (const cve of seenInDoc) {
      const entry = cveMap.get(cve) ?? { mentions: 0, newsHits: 0, techHits: 0, sources: new Set<string>() };
      entry.mentions += 1;
      if (doc.tab === 'news') entry.newsHits += 1;
      else entry.techHits += 1;
      entry.sources.add(doc.source);
      cveMap.set(cve, entry);
    }
  }

  const out: TrendingSpikeItem[] = [];

  for (const [cve, data] of cveMap) {
    if (data.mentions >= 1) {
      out.push({
        term: cve,
        mentions: data.mentions,
        sourceCount: data.sources.size,
        kind: 'cve',
        searchQuery: cve,
        targetTab: data.newsHits > data.techHits ? 'news' : 'tech',
      });
    }
  }

  const viDiacriticRe =
    /[ăâđêôơưáàảãạấầẩẫậắằẳẵặéèẻẽẹếềểễệíìỉĩịóòỏõọốồổỗộớờởỡợúùủũụứừửữựýỳỷỹỵ]/i;

  for (const entity of WATCHED_SPIKE_ENTITIES) {
    const globalPattern = new RegExp(entity.pattern.source, 'giu');
    let mentions = 0;
    let newsHits = 0;
    let techHits = 0;
    const sources = new Set<string>();
    const matchedTexts = { news: [] as string[], tech: [] as string[] };
    const tokenHits = {
      news: new Map<string, { count: number; raw: string; observed: boolean }>(),
      tech: new Map<string, { count: number; raw: string; observed: boolean }>(),
    };
    const registerCandidate = (
      tab: 'news' | 'tech',
      rawToken: string,
      observed: boolean,
    ) => {
      const low = rawToken.toLowerCase();
      const bucket = tokenHits[tab];
      const prev = bucket.get(low);
      bucket.set(low, {
        count: (prev?.count ?? 0) + (observed ? 1 : 0),
        raw: prev?.observed ? prev.raw : rawToken,
        observed: Boolean(prev?.observed || observed),
      });
    };

    for (const doc of allDocs) {
      const matches = [...doc.text.matchAll(globalPattern)];
      if (matches.length === 0) continue;
      mentions += 1;
      if (doc.tab === 'news') newsHits += 1;
      else techHits += 1;
      sources.add(doc.source);
      matchedTexts[doc.tab].push(doc.text);

      const seenInDoc = new Set<string>();
      for (const m of matches) {
        const matched = m[0].trim();
        if (!matched) continue;
        const low = matched.toLowerCase();
        if (seenInDoc.has(low)) continue;
        seenInDoc.add(low);
        registerCandidate(doc.tab, matched, true);

        // Register base singular / model-family stems when valid so prefix search matches maximum articles
        if (/s$/i.test(matched) && matched.length >= 5) {
          const singular = matched.slice(0, -1);
          if (entity.pattern.test(singular)) {
            registerCandidate(doc.tab, singular, false);
          }
        } else if (/^gpt-\d[a-z0-9.-]+$/i.test(matched)) {
          const baseGpt = matched.slice(0, 5);
          if (entity.pattern.test(baseGpt)) {
            registerCandidate(doc.tab, baseGpt, false);
          }
        }
      }
    }
    if (mentions >= 2) {
      const defaultTab: 'news' | 'tech' = entity.kind === 'cve' || entity.kind === 'tech_ai' ? 'tech' : 'news';
      const targetTab: 'news' | 'tech' =
        techHits > newsHits ? 'tech' : newsHits > techHits ? 'news' : defaultTab;
      const rankCandidatesForTab = (tab: 'news' | 'tech') => {
        const docsInTab = matchedTexts[tab];
        const bucket = tokenHits[tab];
        return [...bucket.entries()]
          .map(([low, entry]) => {
            const matcher = createSearchMatcher(entry.raw);
            let docCoverage = 0;
            for (const txt of docsInTab) {
              if (matcher(txt)) docCoverage += 1;
            }
            const hasVi = viDiacriticRe.test(entry.raw) ? 1 : 0;
            const isInflectedPlural =
              /s$/i.test(low) && low.length >= 5 && bucket.has(low.slice(0, -1)) ? 1 : 0;
            return {
              ...entry,
              docCoverage,
              hasVi,
              isBaseStem: 1 - isInflectedPlural,
            };
          })
          .sort(
            (a, b) =>
              b.docCoverage - a.docCoverage ||
              b.hasVi - a.hasVi ||
              b.isBaseStem - a.isBaseStem ||
              Number(b.observed) - Number(a.observed) ||
              b.count - a.count,
          );
      };
      const winningTokens = rankCandidatesForTab(targetTab);
      const fallbackTokens = rankCandidatesForTab(targetTab === 'news' ? 'tech' : 'news');
      const bestQuery = winningTokens[0]?.raw ?? fallbackTokens[0]?.raw ?? entity.label.split(' / ')[0];
      out.push({
        term: entity.label,
        mentions,
        sourceCount: sources.size,
        kind: entity.kind,
        searchQuery: bestQuery,
        targetTab,
      });
    }
  }

  return out
    .sort((a, b) => b.mentions * 2 + b.sourceCount - (a.mentions * 2 + a.sourceCount))
    .slice(0, 10);
}

function getHotSeriesDedupeBucket(title: string): string | null {
  const low = title.toLowerCase();
  if (/what price will bitcoin hit/.test(low)) return 'series:btc-price-hit';
  if (/what price will ethereum hit/.test(low)) return 'series:eth-price-hit';
  if (/what price will solana hit/.test(low)) return 'series:sol-price-hit';
  return null;
}

export function selectTopHotPolymarket(
  predictions: readonly PredictionItem[],
  limit = 5,
): PredictionItem[] {
  const sorted = predictions.toSorted(
    (a, b) => (b.volume24hUsd ?? b.volumeUsd) - (a.volume24hUsd ?? a.volumeUsd),
  );

  const usedBuckets = new Set<string>();
  const picked: PredictionItem[] = [];

  for (const item of sorted) {
    const bucket = getHotSeriesDedupeBucket(item.title);
    if (bucket) {
      if (usedBuckets.has(bucket)) continue;
      usedBuckets.add(bucket);
    }
    picked.push(item);
    if (picked.length >= limit) break;
  }

  return picked;
}

const MITRE_TECHNIQUE_RULES: ReadonlyArray<{
  id: string;
  name: string;
  pattern: RegExp;
}> = [
  { id: 'T1566', name: 'Phishing', pattern: uWordRegex('phish(?:ing)?|spear-?phish(?:ing)?|smishing|vishing|lừa đảo') },
  { id: 'T1486', name: 'Ransomware', pattern: uWordRegex('ransomware|lockbit|blackcat|alphv|cl0p|akira|mã hóa tống tiền') },
  {
    id: 'T1190',
    name: 'Exploit Public App',
    pattern: uWordRegex('rce|remote code execution|zero-day|0-day|sql injection|sqli|ssrf|path traversal|auth bypass|cve-\\d{4}-\\d+'),
  },
  { id: 'T1071', name: 'C2 Protocol', pattern: uWordRegex('cobalt\\s*strike|sliver|brute\\s*ratel|c2|command and control|botnet|beacon') },
  { id: 'T1195', name: 'Supply Chain', pattern: uWordRegex('supply[- ]chain|npm package|pypi|malicious package|chuỗi cung ứng') },
  { id: 'T1498', name: 'DDoS Impact', pattern: uWordRegex('ddos|denial[- ]of[- ]service|botnet flood|tấn công từ chối dịch vụ') },
  { id: 'T1059', name: 'Command Exec', pattern: uWordRegex('powershell|shellcode|reverse shell|bash script|command injection') },
  { id: 'T1003', name: 'Credential Theft', pattern: uWordRegex('infostealer|stealer|mimikatz|credentials?|password dump|session token|cookie theft') },
  { id: 'T1110', name: 'Brute Force', pattern: uWordRegex('brute[- ]?force|credential stuffing|password spray|ssh attack') },
  { id: 'T1485', name: 'Data Wiper', pattern: uWordRegex('wiper|destructive malware|sabotage|scada|ics attack') },
  { id: 'T1505', name: 'Web Shell', pattern: uWordRegex('webshell|web shell|backdoor|cửa hậu') },
  { id: 'T1041', name: 'Data Exfil', pattern: uWordRegex('data breach|exfiltrat\\p{L}*|leaked database|rò rỉ dữ liệu|đánh cắp dữ liệu') },
];

export function detectMitreTechniques(text: string, maxTags = 3): MitreTechniqueTag[] {
  if (!text) return [];
  const normalized = text.normalize('NFC');
  const out: MitreTechniqueTag[] = [];
  for (const rule of MITRE_TECHNIQUE_RULES) {
    if (rule.pattern.test(normalized)) {
      out.push({ id: rule.id, name: rule.name });
      if (out.length >= maxTags) break;
    }
  }
  return out;
}

export interface GlobalThreatAssessment {
  defcon: 2 | 3 | 4 | 5;
  score: number; // 0..100
  label: string;
  summary: string;
}

/** Global score over a fixed 24h of signals, so the map's time filter never changes it. */
export function computeGlobalThreat24h(
  layers: Record<'vessels' | 'geopolitics' | 'cyberThreats' | 'earthquakes', readonly GeoPointFeature[]>,
  now: number,
): GlobalThreatAssessment {
  const maxFutureSkewMs = 5 * 60_000;
  // timestamp <= 0 means undated, kept as the time filter does; reject bogus far-future timestamps.
  const isRecent = (f: GeoPointFeature) =>
    f.timestamp <= 0 || (f.timestamp <= now + maxFutureSkewMs && now - f.timestamp <= 24 * 3_600_000);

  const geopolitics = layers.geopolitics.filter(isRecent);
  const cyberThreats = layers.cyberThreats.filter(isRecent);
  const vessels = layers.vessels.filter(isRecent);

  let earthquakeMajorCount = 0;
  for (const e of layers.earthquakes) {
    if (isRecent(e) && (e.magnitude ?? 0) >= 5.0) earthquakeMajorCount += 1;
  }

  let geopoliticsCriticalCount = 0;
  for (const g of geopolitics) {
    if (g.severity === 'critical') geopoliticsCriticalCount += 1;
  }

  return computeGlobalThreatLevel({
    theaterPostures: computeTheaterPostures({
      vessels,
      geopolitics,
      cyberThreats,
    }),
    cyberCount: cyberThreats.length,
    earthquakeMajorCount,
    geopoliticsCriticalCount,
  });
}

export function computeGlobalThreatLevel(input: {
  theaterPostures: readonly TheaterPostureSummary[];
  cyberCount: number;
  earthquakeMajorCount: number;
  geopoliticsCriticalCount: number;
}): GlobalThreatAssessment {
  let criticalTheaters = 0;
  let elevatedTheaters = 0;
  let scoreSum = 0;
  for (const t of input.theaterPostures) {
    scoreSum += t.score;
    if (t.posture === 'CRITICAL') criticalTheaters += 1;
    else if (t.posture === 'ELEVATED') elevatedTheaters += 1;
  }
  const avgTheater = input.theaterPostures.length > 0 ? scoreSum / input.theaterPostures.length : 28;

  const rawScore =
    avgTheater * 0.45 +
    criticalTheaters * 14 +
    elevatedTheaters * 6 +
    Math.min(18, input.cyberCount * 0.16) +
    Math.min(12, input.geopoliticsCriticalCount * 0.9) +
    Math.min(8, input.earthquakeMajorCount * 2);

  const score = Math.max(12, Math.min(96, Math.round(rawScore)));

  if (score >= 74 || criticalTheaters >= 2) {
    return {
      defcon: 2,
      score,
      label: 'DEFCON 2 · NGUY CƠ CAO',
      summary:
        input.cyberCount > 0
          ? `${criticalTheaters} chiến trường CRITICAL · ${input.cyberCount} C2/APT hoạt động`
          : `${criticalTheaters} chiến trường CRITICAL · Xung đột địa chính trị cường độ cao`,
    };
  }
  if (score >= 52 || criticalTheaters >= 1) {
    return {
      defcon: 3,
      score,
      label: 'DEFCON 3 · CẢNH GIÁC TĂNG CƯỜNG',
      summary: `${criticalTheaters} điểm nóng xung đột · ${input.cyberCount} C2/APT hoạt động`,
    };
  }
  if (score >= 34 || elevatedTheaters >= 1) {
    return {
      defcon: 4,
      score,
      label: 'DEFCON 4 · GIÁM SÁT CHỦ ĐỘNG',
      summary: 'Hoạt động địa chính trị & không gian mạng ở ngưỡng kiểm soát',
    };
  }
  return {
    defcon: 5,
    score,
    label: 'DEFCON 5 · ỔN ĐỊNH',
    summary: 'Tình hình các khu vực chiến lược ổn định',
  };
}
