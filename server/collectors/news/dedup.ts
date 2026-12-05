import type { NewsItem } from '@shared/types';
import { verdictFor } from '../../lib/news-verdicts';

const NAMED_HTML_ENTITIES: Record<string, string> = {
  quot: '"',
  apos: "'",
  amp: '&',
  lt: '<',
  gt: '>',
  nbsp: ' ',
  ndash: '–',
  mdash: '—',
  lsquo: '‘',
  rsquo: '’',
  ldquo: '“',
  rdquo: '”',
  hellip: '…',
  agrave: 'à',
  aacute: 'á',
  acirc: 'â',
  atilde: 'ã',
  egrave: 'è',
  eacute: 'é',
  ecirc: 'ê',
  igrave: 'ì',
  iacute: 'í',
  itilde: 'ĩ',
  ograve: 'ò',
  oacute: 'ó',
  ocirc: 'ô',
  otilde: 'õ',
  ugrave: 'ù',
  uacute: 'ú',
  utilde: 'ũ',
  yacute: 'ý',
  Agrave: 'À',
  Aacute: 'Á',
  Acirc: 'Â',
  Atilde: 'Ã',
  Egrave: 'È',
  Eacute: 'É',
  Ecirc: 'Ê',
  Igrave: 'Ì',
  Iacute: 'Í',
  Ograve: 'Ò',
  Oacute: 'Ó',
  Ocirc: 'Ô',
  Otilde: 'Õ',
  Ugrave: 'Ù',
  Uacute: 'Ú',
  Yacute: 'Ý',
};

export function decodeHtmlEntities(input: string): string {
  return input
    .replace(/<!\[CDATA\[([\s\S]*?)\]\]>/g, '$1')
    .replace(/<[^>]+>/g, '')
    // Some feeds encode twice ("&amp;apos;"): unwrap that layer first.
    .replace(/&amp;(?=(?:#\d+|#x[0-9a-fA-F]+|[a-zA-Z]+);)/g, '&')
    .replace(/&#x([0-9a-fA-F]+);/g, (_, hex: string) => {
      const code = parseInt(hex, 16);
      return Number.isFinite(code) && code > 0 ? String.fromCodePoint(code) : '';
    })
    .replace(/&#(\d+);/g, (_, dec: string) => {
      const code = parseInt(dec, 10);
      return Number.isFinite(code) && code > 0 ? String.fromCodePoint(code) : '';
    })
    .replace(/&([a-zA-Z]+);/g, (full, name: string) => NAMED_HTML_ENTITIES[name] ?? full)
    .replace(/\s+/g, ' ')
    .trim();
}

export function canonicalizeNewsUrl(rawUrl: string): string {
  const trimmed = rawUrl.trim();
  if (!trimmed) return '';
  try {
    const parsed = new URL(trimmed);
    const host = parsed.hostname.toLowerCase().replace(/^(?:www|m|amp)\./, '');
    const path = parsed.pathname.replace(/\/+$/, '') || '/';
    // Preserve item IDs for Hacker News / forum links where pathname alone is generic
    const itemParam = parsed.searchParams.get('id') ?? parsed.searchParams.get('docid');
    return itemParam ? `${host}${path}?id=${itemParam}` : `${host}${path}`;
  } catch {
    return trimmed.split('?')[0].toLowerCase();
  }
}

export function normalizeNewsHeadlineKey(rawTitle: string): string {
  return rawTitle
    .normalize('NFC')
    .toLowerCase()
    .replace(/\s+[-|–—]\s+[^-|–—]{2,42}$/u, '')
    .replace(/[^\p{L}\p{N}\s]/gu, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

const NEWS_DEDUP_STOPWORDS = new Set([
  'the', 'and', 'for', 'with', 'from', 'that', 'this', 'into', 'over', 'after', 'amid', 'says', 'new',
  'của', 'và', 'các', 'những', 'trong', 'trên', 'với', 'cho', 'khi', 'được', 'theo', 'về', 'tại', 'từ', 'mới', 'năm', 'ngày',
]);

export function truncateLargeRssOrAtomXml(xml: string, maxItems = 12): string {
  if (xml.length <= 120_000) return xml;
  const isAtom = !xml.includes('</item>') && xml.includes('</entry>');
  const closeTag = isAtom ? '</entry>' : '</item>';
  let idx = 0;
  let count = 0;
  while (count < maxItems) {
    const pos = xml.indexOf(closeTag, idx);
    if (pos === -1) break;
    idx = pos + closeTag.length;
    count += 1;
  }
  if (count > 0 && idx < xml.length) {
    return isAtom ? `${xml.slice(0, idx)}</feed>` : `${xml.slice(0, idx)}</channel></rss>`;
  }
  return xml;
}

function tokenizeHeadlineForDedup(key: string): { words: Set<string>; numbers: Set<string> } {
  const words = new Set<string>();
  const numbers = new Set<string>();
  for (const tok of key.split(' ')) {
    if (!tok) continue;
    if (/^\d+$/.test(tok)) {
      // Ignore current calendar years alone when checking conflicting numbers, keep specific numbers
      if (tok.length <= 3 || Number(tok) < 2024 || Number(tok) > 2030) {
        numbers.add(tok);
      }
      words.add(tok);
      continue;
    }
    if (tok.length >= 2 && !NEWS_DEDUP_STOPWORDS.has(tok)) {
      words.add(tok);
    }
  }
  return { words, numbers };
}

/**
 * Detects whether two headlines refer to the same underlying news event (exact match,
 * Google News `...` prefix truncation, or >=80% content-token containment within 36h)
 * while refusing to merge headlines that cite different specific numbers (e.g. NQ 57 vs NQ 68).
 */
export function areSameNewsStory(
  titleA: string,
  publishedAtA: number,
  titleB: string,
  publishedAtB: number,
): boolean {
  const keyA = normalizeNewsHeadlineKey(titleA);
  const keyB = normalizeNewsHeadlineKey(titleB);
  if (!keyA || !keyB) return false;
  if (keyA === keyB && keyA.length >= 20) return true;

  const withinWindow = Math.abs(publishedAtA - publishedAtB) <= 36 * 3_600_000;
  if (!withinWindow) return false;

  const shorter = keyA.length <= keyB.length ? keyA : keyB;
  const longer = keyA.length <= keyB.length ? keyB : keyA;
  if (shorter.length >= 28 && longer.startsWith(shorter)) {
    return true;
  }

  const tokA = tokenizeHeadlineForDedup(keyA);
  const tokB = tokenizeHeadlineForDedup(keyB);
  if (tokA.words.size < 6 || tokB.words.size < 6) return false;

  // Never merge two stories that cite distinct specific numbers (e.g. Decree 415 vs Decree 416)
  if (tokA.numbers.size > 0 && tokB.numbers.size > 0) {
    let sharedNum = false;
    for (const n of tokA.numbers) {
      if (tokB.numbers.has(n)) {
        sharedNum = true;
        break;
      }
    }
    if (!sharedNum) return false;
  }

  let overlap = 0;
  for (const w of tokA.words) {
    if (tokB.words.has(w)) overlap += 1;
  }
  const minSize = Math.min(tokA.words.size, tokB.words.size);
  const unionSize = tokA.words.size + tokB.words.size - overlap;
  return overlap >= 5 && overlap / minSize >= 0.8 && overlap / unionSize >= 0.62;
}

function isGoogleWrappedNewsUrl(url: string): boolean {
  return url.includes('news.google.com/rss/') || url.includes('news.google.com/articles/');
}

export function extractOutletRootName(source: string): string {
  const s = source.trim();
  const prefixes = [
    'VnExpress',
    'Tuổi Trẻ',
    'Thanh Niên',
    'Dân Trí',
    'VietnamPlus',
    'VTV',
    'VietNamNet',
    'Người Lao Động',
    'CafeF',
    'Vietstock',
    'BBC',
    'CNBC',
    'MarketWatch',
    'Hacker News',
    'GDELT',
    'Reddit',
    'Wikimedia SSE',
  ];
  for (const p of prefixes) {
    if (s === p || s.startsWith(`${p} `) || s.startsWith(`${p} ·`)) return p;
  }
  return s;
}

/** What merging needs; both news items and tech items have it. */
type Story = Omit<NewsItem, 'category' | 'streamSource' | 'isLiveStream'>;

export function mergeCorroboratedNewsItem<T extends Story>(existing: T, incoming: T): T {
  const incomingBetterUrl =
    isGoogleWrappedNewsUrl(existing.url) && !isGoogleWrappedNewsUrl(incoming.url);
  const primary = incomingBetterUrl ? incoming : existing;
  const secondary = incomingBetterUrl ? existing : incoming;

  const primaryRoot = extractOutletRootName(primary.source);
  const distinctRoots = new Set<string>([primaryRoot]);
  const corroborated: string[] = [];

  for (const src of [
    ...(existing.corroboratedSources ?? []),
    ...(incoming.corroboratedSources ?? []),
    secondary.source,
  ]) {
    const root = extractOutletRootName(src);
    if (!root || distinctRoots.has(root)) continue;
    distinctRoots.add(root);
    if (corroborated.length < 5) corroborated.push(root);
  }

  const totalCount = distinctRoots.size;
  return {
    ...primary,
    titleVi: primary.titleVi ?? secondary.titleVi,
    matchedLat: primary.matchedLat ?? secondary.matchedLat,
    matchedLon: primary.matchedLon ?? secondary.matchedLon,
    matchedLocation: primary.matchedLocation ?? secondary.matchedLocation,
    ...(totalCount >= 2
      ? {
          corroborationCount: totalCount,
          corroboratedSources: corroborated,
        }
      : {}),
  };
}

export function deduplicateNewsItems(items: readonly NewsItem[]): NewsItem[] {
  const byUrl = new Map<string, number>();
  const byTitle = new Map<string, number>();
  const out: NewsItem[] = [];

  for (const item of items) {
    const urlKey = canonicalizeNewsUrl(item.url);
    const titleKey = normalizeNewsHeadlineKey(item.title);
    let existingIdx =
      (urlKey ? byUrl.get(urlKey) : undefined) ??
      (titleKey.length >= 20 ? byTitle.get(titleKey) : undefined);

    if (existingIdx === undefined && titleKey.length >= 24) {
      const fuzzyIdx = out.findIndex((existing) =>
        areSameNewsStory(existing.title, existing.publishedAt, item.title, item.publishedAt),
      );
      if (fuzzyIdx !== -1) existingIdx = fuzzyIdx;
    }

    if (existingIdx === undefined) {
      const idx = out.length;
      out.push(item);
      if (urlKey) byUrl.set(urlKey, idx);
      if (titleKey.length >= 20) byTitle.set(titleKey, idx);
      continue;
    }

    const merged = mergeCorroboratedNewsItem(out[existingIdx], item);
    out[existingIdx] = merged;
    const mergedUrlKey = canonicalizeNewsUrl(merged.url);
    if (mergedUrlKey) byUrl.set(mergedUrlKey, existingIdx);
  }

  return out;
}

// ponytail: keyword rules, so some noise slips through; edit these lists, or classify with the LLM if they stop being enough.
const word = (list: string) => new RegExp(`(?<![\\p{L}\\p{N}])(${list})(?![\\p{L}\\p{N}])`, 'iu');
const OFF_TOPIC_TITLE_RE = word(
  'bóng đá|bóng chuyền|bóng rổ|v-league|world cup|huy chương|giải vô địch|vô địch giải|hlv|cầu thủ|hoa hậu|ca sĩ|diễn viên|showbiz|bộ phim|tử vi|xổ số|ẩm thực|lễ hội|hiến máu|chùm ảnh|' +
    'football|soccer|premier league|champions league|nba|npb|kbo|tennis|golf|badminton|celebrity|box office|k-pop|horoscope|recipe',
);
const OFF_TOPIC_URL_RE = /\/(the-thao|giai-tri|du-lich|sports?|entertainment|lifestyle)[/-]/i;
/** Upper case only: lower-case "ai" is the Vietnamese word for "who", and "Ai Cập" is Egypt. */
const AI_RE = /(?<![\p{L}\p{N}])AI(?![\p{L}\p{N}])/u;
/** A death, fire or attack is news even at a festival or a football match. */
const ALWAYS_RELEVANT_RE = word(
  'thiệt mạng|tử vong|cháy|hỏa hoạn|(?<!bùng )nổ|sập|giẫm đạp|tấn công|khủng bố|killed|dead|deaths|fire|explosion|stampede|attack',
);
const IAEA_NEWSWORTHY_RE = word('ukraine|zaporizhzhia|iran|dprk|triều tiên|fukushima|sự cố|incident|accident');
/** Only these topics stay in the feed: geopolitics, economy, state policy, tech and cyber, disasters. */
const TOPIC_RE = word(
  // Geopolitics and security
  'chiến tranh|chiến sự|quân sự|quân đội|tên lửa|hải quân|không kích|giao tranh|xung đột|trừng phạt|ngừng bắn|hạt nhân|đảo chính|bầu cử|biểu tình|biển đông|hoàng sa|trường sa|chủ quyền|con tin|' +
    'hormuz|eo biển|quốc phòng|máy bay chiến đấu|uav|luận tội|defen[cs]e|fighter jets?|drones?|impeach\\w*|war|military|missiles?|navy|troops|airstrikes?|sanctions?|ceasefire|nuclear|coup|elections?|protests?|hostages?|south china sea|ukraine|gaza|taiwan|đài loan|' +
    // Economy and markets
    'kinh tế|gdp|cpi|lạm phát|lãi suất|tỷ giá|giá vàng|xăng dầu|giá xăng|giá dầu|chứng khoán|vn-index|cổ phiếu|trái phiếu|ngân hàng|xuất khẩu|nhập khẩu|thuế quan|đầu tư|fdi|tăng trưởng|bất động sản|tiền mã hóa|' +
    'economy|inflation|interest rates?|tariffs?|trade|stocks?|markets?|oil|gold|bitcoin|crypto|fed|central bank|' +
    // State policy
    'thủ tướng|chính phủ|quốc hội|bộ chính trị|tổng bí thư|chủ tịch nước|nghị định|nghị quyết|thông tư|dự thảo luật|tổng thống|president|prime minister|' +
    // Tech and cyber
    'trí tuệ nhân tạo|bán dẫn|chip|an ninh mạng|tấn công mạng|mã độc|lừa đảo trực tuyến|chuyển đổi số|hpt|semiconductors?|cyber\\w*|hack\\w*|ransomware|malware|data breach|vulnerabilit\\w*|openai|nvidia|' +
    // Infrastructure and energy
    'giá điện|sân bay|cao tốc|đường sắt|metro|power prices?|airports?|railways?|' +
    // Health and serious crime
    'vắc xin|vaccines?|ung thư|cancer|virus|ma túy|tội phạm|khởi tố|truy nã|drug trafficking|arrest(ed|s)?|' +
    // More tech and security terms
    'llm|jailbreaks?|ssh|encryption|mã hóa|post-quantum|pqc|claude|anthropic|gemini|gpt[\\w.-]*|linux|security|' +
    // Disasters and health emergencies
    'thiên tai|sốt xuất huyết|bão|áp thấp|lũ|lũ lụt|sạt lở|động đất|sóng thần|núi lửa|hạn hán|dịch bệnh|earthquake|tsunami|typhoon|cyclone|hurricane|floods?|volcano|wildfire|outbreak',
);

/** A routine daily forecast; one that names a storm or flood is still news. */
const DAILY_FORECAST_RE = /^(dự báo )?thời tiết (hôm nay|ngày mai|đêm nay|ngày \d)/i;
const SEVERE_WEATHER_RE = word('bão|áp thấp|lũ|lũ lụt|ngập|sạt lở|lốc|mưa đá');

export function isRelevantNews(item: NewsItem): boolean {
  // GDELT stays on the map only: its event labels and headlines misread too often for a news feed.
  if (item.id.startsWith('gdelt-')) return false;
  if (item.id.startsWith('snapi:')) return false; // space news is outside the chosen topics
  if (DAILY_FORECAST_RE.test(item.title) && !SEVERE_WEATHER_RE.test(item.title)) return false;
  // The model's verdict wins; the keyword rules below only cover titles it has not judged.
  const verdict = verdictFor('news', item.title);
  if (verdict !== undefined) return verdict;
  const text = `${item.title} ${item.titleVi ?? ''}`;
  if (item.source.startsWith('IAEA')) return IAEA_NEWSWORTHY_RE.test(text);
  if (ALWAYS_RELEVANT_RE.test(text)) return true;
  return (TOPIC_RE.test(text) || AI_RE.test(text)) && !OFF_TOPIC_TITLE_RE.test(text) && !OFF_TOPIC_URL_RE.test(item.url);
}

const EVENT_STOP_WORDS = new Set(
  'a an the of in on at to for and or is are was be by as with from after near over says said new its his her us ' +
    'của và là các những một trong tại với cho về sau khi được bị đã đang sẽ có không người đến từ theo do vào ra ở gần nói cho biết mới'.split(' '),
);
const eventWords = (title: string) =>
  new Set(title.toLowerCase().split(/[^\p{L}\p{N}]+/u).filter((w) => w.length > 1 && !EVENT_STOP_WORDS.has(w)));

/**
 * Folds reports of one event into a single item with a source count. Rare shared words weigh more
 * than common ones; items are compared with the first of each group only, so groups cannot chain.
 */
// ponytail: word overlap, O(n²) over ~240 titles; reports worded very differently stay apart.
export function clusterSameEvent<T extends Story>(
  items: readonly T[],
  // `namesOnly`: for tech headlines, where many stories share a topic's words. Compare original
  // titles and require a word that no third headline uses (a company or product name).
  { threshold = 0.3, namesOnly = false } = {},
): T[] {
  const docs = items.map((item) => ({
    vi: eventWords(namesOnly ? item.title : item.titleVi || item.title),
    raw: eventWords(item.title),
  }));
  const df = new Map<string, number>();
  for (const doc of docs) for (const w of new Set([...doc.vi, ...doc.raw])) df.set(w, (df.get(w) ?? 0) + 1);
  const weight = (w: string) => Math.log(1 + items.length / (df.get(w) ?? 1));
  const norm = (set: Set<string>) => Math.sqrt([...set].reduce((sum, w) => sum + weight(w) ** 2, 0));
  const similarity = (a: Set<string>, b: Set<string>) => {
    const shared = [...a].filter((w) => b.has(w));
    if (shared.length < 3) return 0;
    const numbersA = [...a].filter((w) => /^\d+$/.test(w));
    // Different figures usually mean different events (serial updates, casualty counts of two fires).
    if (numbersA.length && [...b].some((w) => /^\d+$/.test(w)) && !numbersA.some((w) => b.has(w))) return 0;
    if (namesOnly && !shared.some((w) => df.get(w) === 2)) return 0;
    const score = shared.reduce((sum, w) => sum + weight(w) ** 2, 0) / (norm(a) * norm(b));
    // A shared uncommon figure (a death toll) is strong evidence, which lets two languages' wording meet.
    const sameFigure = shared.some((w) => /^\d{2,}$/.test(w) && !/^20[23]\d$/.test(w) && (df.get(w) ?? 0) <= 3);
    return sameFigure ? score * 1.6 : score;
  };

  const groups: Array<{ item: T; doc: (typeof docs)[number] }> = [];
  items.forEach((item, i) => {
    const doc = docs[i];
    const group = groups.find(
      (g) =>
        Math.abs(g.item.publishedAt - item.publishedAt) <= 36 * 3_600_000 &&
        Math.max(similarity(g.doc.vi, doc.vi), similarity(g.doc.raw, doc.raw)) >= threshold,
    );
    if (group) group.item = mergeCorroboratedNewsItem(group.item, item);
    else groups.push({ item, doc });
  });
  return groups.map((g) => g.item);
}
