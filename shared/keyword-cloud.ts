/**
 * Word cloud of what is being reported today: phrases that several outlets used in the last 24 hours,
 * plus Google Trends queries. Pure so it can be tested without the UI.
 */
import { createSearchMatcher } from './search';

export type CloudKind = 'news' | 'tech' | 'policy' | 'trend';

export interface CloudDoc {
  text: string;
  source: string;
  publishedAt: number;
  kind: Exclude<CloudKind, 'trend'>;
}

export interface CloudTrend {
  query: string;
  trafficScore: number;
}

export interface CloudWord {
  term: string;
  /** Items that mention it (0 for a trend query that no item repeats). */
  docs: number;
  sources: number;
  /** 0 < weight <= 1, for sizing. */
  weight: number;
  kind: CloudKind;
}

/** A cloud word once checked against the lists a click opens; `target` is the tab that holds its items. */
export interface ResolvedCloudWord extends CloudWord {
  target: 'news' | 'tech';
}

const WINDOW_MS = 24 * 3_600_000;
/** Earlier items used as the "normal" rate that today is compared against. */
const BASELINE_MS = 14 * 24 * 3_600_000;
/** Fewer earlier items than this and the comparison is too noisy to trust. */
const MIN_BASELINE_DOCS = 50;
const MAX_LIFT = 3;
const DEFAULT_LIMIT = 36;

const VI_TONE_RE = /[ăâđêôơưáàảãạấầẩẫậắằẳẵặéèẻẽẹếềểễệíìỉĩịóòỏõọốồổỗộớờởỡợúùủũụứừửữựýỳỷỹỵ]/i;

// Function words and generic news verbs: a phrase containing one of them says nothing about the topic.
const VI_STOP = new Set(
  (
    'của và là có cho với trong được không này đó những các một để khi từ đã sẽ đang cũng như về tại theo sau trước ' +
    'hơn nhất rất còn nhưng nếu thì mà bị vì do ở ra vào lên xuống đến tới nên phải cần muốn nhiều ít mới cũ lại đều ' +
    'chỉ vẫn cả hay hoặc bởi đây kia ấy nào gì đâu sao bao năm tháng ngày giờ tuần hôm nay qua hết chưa luôn chúng tôi ' +
    'họ anh chị ông bà người tin nam viet the gia tai can dai moi sau tuan ngay tang giam ' +
    'minh thanh linh hoang tran nguyen huong lan van thi duc hai hung quang tuan phong dung'
  ).split(' '),
);

const EN_STOP = new Set(
  (
    'the and for are but not you all any can had her was one our out has have his how its may new now old see two way ' +
    'who did get him she too use that this with from they will would there their what about which when your said says ' +
    'after over into than then them been being were more most also just only like such very much many some other ' +
    'could should while where these those here amid across against between during before under until still year ' +
    'years today week first last news report reports says say told live update updates watch video photos'
  ).split(' '),
);

// Two-word phrases that appear in nearly every Vietnamese headline.
const STOP_PHRASES = new Set([
  'việt nam',
  'công ty',
  'thành phố',
  'tập đoàn',
  'thị trường',
  'cho biết',
  'tiếp tục',
  'hôm nay',
  'cổ phần',
  'nhà nước',
  'doanh nghiệp',
  'bài viết',
  'cổ phiếu',
  // Wording every day's headlines use, in security advisories and press releases alike.
  'cảnh báo',
  'cập nhật',
  'yêu cầu',
  'kế hoạch',
  'dự kiến',
  'kêu gọi',
  'nguy hiểm',
  'tiết lộ',
  'sản xuất',
  'toàn cầu',
  'chủ tịch',
  'xác thực',
  'lỗ hổng',
  'tấn công',
  'bản vá',
  'phát hành',
  'phiên bản',
  'ninh mạng',
  'sử dụng',
  'công bố',
  'quy định',
  'dữ liệu',
  'kiểm soát',
  'bảo mật',
  'điều hành',
  'giám đốc',
  'chủ động',
  'hạn chế',
  'nghĩa vụ',
  'huy động',
  'thứ hai',
  'thứ ba',
  'thứ tư',
  'thứ năm',
  'thứ sáu',
  // Abstract nouns and verbs that fit any story: they show up in every day's feed without naming a topic.
  'mục tiêu',
  'hệ thống',
  'mở rộng',
  'tăng trưởng',
  'kiểm tra',
  'đề xuất',
  'tuyên bố',
  'đóng cửa',
  'kinh tế',
  'đầu tư',
  'chính trị',
  'khai thác',
  'khắc phục',
  'hoàn thiện',
  'thương mại',
  'chứng khoán',
  'phát triển',
  'quản lý',
  'hợp tác',
  'thực hiện',
  'triển khai',
  'hỗ trợ',
  'tăng cường',
  'đẩy mạnh',
  'nâng cao',
  'tình hình',
  'vấn đề',
  'kết quả',
  'thông tin',
  'quốc tế',
  'quốc gia',
  'chính phủ',
  'chính sách',
  'giải pháp',
  'dự án',
  'hoạt động',
  'nhiệm vụ',
  'phối hợp',
  'bổ sung',
  'điều chỉnh',
  'đánh giá',
  'nghiên cứu',
  'ứng dụng',
  'công nghệ',
  'thị trường',
  'người dân',
  'xã hội',
  'kinh doanh',
  'sản phẩm',
  'dịch vụ',
  'nguồn lực',
  'cơ chế',
  'lĩnh vực',
  'giai đoạn',
  'chương trình',
  'hội nghị',
  'cuộc họp',
  'ban hành',
  'thông báo',
  'thông qua',
  'tổ chức',
  'quy mô',
  'bất ngờ',
  'quan trọng',
  'trên máy',
  'máy chủ',
  'đáng chú ý',
  'mới nhất',
  'chính thức',
  'đầu tiên',
  'lớn nhất',
  'thông điệp',
]);

const isUpper = (ch: string) => ch !== ch.toLowerCase();
const isAsciiLetters = (s: string) => /^[A-Za-z]+(?:-[A-Za-z]+)*$/.test(s);
const STOP_PHRASE_RE = new RegExp(`(?<![\\p{L}\\p{N}])(?:${[...STOP_PHRASES].join('|')})(?![\\p{L}\\p{N}])`, 'giu');
const MAX_PHRASE_WORDS = 4;
const capitalize = (s: string) => (s ? s[0].toUpperCase() + s.slice(1) : s);

interface Candidate {
  key: string;
  form: string;
}

function extractCandidates(text: string): Candidate[] {
  const out: Candidate[] = [];
  const clean = text.normalize('NFC').replace(/https?:\/\/\S+/g, ' ');
  const isVi = VI_TONE_RE.test(clean);

  const cves = clean.match(/\bCVE-\d{4}-\d{4,7}\b/gi) ?? [];
  for (const cve of cves) out.push({ key: cve.toLowerCase(), form: cve.toUpperCase() });
  const body = clean.replace(/\bCVE-\d{4}-\d{4,7}\b/gi, ' ');

  // A boilerplate phrase breaks the clause, so its neighbours never pair up with half of it.
  const split = body.replace(STOP_PHRASE_RE, ' | ');
  for (const clause of split.split(/[.,;:!?()[\]"“”‘’|–—/]+|\s-\s/)) {
    const tokens = clause.split(/\s+/).filter((t) => /^\p{L}+(?:-\p{L}+)*$/u.test(t) && t.length >= 2);
    const isStop = (t: string) => VI_STOP.has(t.toLowerCase()) || EN_STOP.has(t.toLowerCase());
    for (let i = 0; i < tokens.length; i += 1) {
      const raw = tokens[i];
      const low = raw.toLowerCase();

      if (!isStop(raw) && isAsciiLetters(raw)) {
        const allCaps = raw.length >= 2 && raw === raw.toUpperCase();
        const named = isUpper(raw[0]);
        const ok = isVi ? named && raw.length >= 3 : allCaps || raw.length >= 4;
        if (ok) out.push({ key: low, form: raw });
      }

      // Phrases of 2..4 words; the longest one that still holds replaces its parts later.
      for (let n = 2; n <= MAX_PHRASE_WORDS && i + n <= tokens.length; n += 1) {
        const words = tokens.slice(i, i + n);
        if (words.some(isStop)) break;
        const key = words.map((w) => w.toLowerCase()).join(' ');
        const allNamed = words.every((w) => isUpper(w[0]));
        if (allNamed) out.push({ key, form: words.join(' ') });
        else if (isVi && VI_TONE_RE.test(key)) out.push({ key, form: capitalize(key) });
      }
    }
  }
  return out;
}

function mostCommon<T>(counts: Map<T, number>): T {
  let best!: T;
  let bestN = -1;
  for (const [k, n] of counts) {
    if (n > bestN) {
      best = k;
      bestN = n;
    }
  }
  return best;
}

export function buildKeywordCloud(
  docs: readonly CloudDoc[],
  trends: readonly CloudTrend[],
  now: number,
  limit = DEFAULT_LIMIT,
): CloudWord[] {
  const stats = new Map<
    string,
    { docs: number; sources: Set<string>; forms: Map<string, number>; kinds: Map<CloudKind, number> }
  >();
  const baseline = new Map<string, number>();
  let todayDocs = 0;
  let baselineDocs = 0;

  for (const d of docs) {
    const age = now - d.publishedAt;
    if (!(d.publishedAt > 0) || d.publishedAt - now > 3_600_000) continue;
    const isToday = age <= WINDOW_MS;
    if (!isToday && age > BASELINE_MS) continue;
    const seen = new Set<string>();
    for (const c of extractCandidates(d.text)) {
      if (seen.has(c.key)) continue;
      seen.add(c.key);
      if (!isToday) {
        baseline.set(c.key, (baseline.get(c.key) ?? 0) + 1);
        continue;
      }
      const s = stats.get(c.key) ?? { docs: 0, sources: new Set(), forms: new Map(), kinds: new Map() };
      s.docs += 1;
      s.sources.add(d.source);
      s.forms.set(c.form, (s.forms.get(c.form) ?? 0) + 1);
      s.kinds.set(d.kind, (s.kinds.get(d.kind) ?? 0) + 1);
      stats.set(c.key, s);
    }
    if (isToday) todayDocs += 1;
    else baselineDocs += 1;
  }

  // A phrase is news only if today uses it more than usual; generic wording is common every day.
  const hasBaseline = baselineDocs >= MIN_BASELINE_DOCS && todayDocs > 0;
  const liftOf = (key: string, n: number) =>
    hasBaseline ? n / todayDocs / (((baseline.get(key) ?? 0) + 0.5) / (baselineDocs + 1)) : 1;

  // Two outlets minimum: one outlet repeating itself is not a trend.
  const scored = [...stats.entries()]
    .filter(([, s]) => s.docs >= 2 && s.sources.size >= 2)
    .map(([key, s]) => {
      const lift = liftOf(key, s.docs);
      return {
        key,
        docs: s.docs,
        sources: s.sources.size,
        lift,
        score: (s.docs + 0.5 * (s.sources.size - 1)) * Math.min(lift, MAX_LIFT),
        form: mostCommon(s.forms),
        kind: mostCommon(s.kinds) as CloudKind,
      };
    })
    .filter((t) => !hasBaseline || t.lift >= 1)
    .sort((a, b) => b.score - a.score || a.key.localeCompare(b.key));

  // Prefer the phrase over a word inside it when nearly every report uses the phrase.
  const kept: typeof scored = [];
  for (const t of scored) {
    const covered = scored.some(
      (u) => u !== t && u.key.length > t.key.length && ` ${u.key} `.includes(` ${t.key} `) && u.docs >= t.docs * 0.8,
    );
    if (!covered) kept.push(t);
  }

  const trendWords: CloudWord[] = [];
  const maxLog = Math.log10(Math.max(1, ...trends.map((t) => t.trafficScore)) + 1);
  for (const t of trends) {
    const term = t.query.trim();
    if (!term || trendWords.some((w) => w.term.toLowerCase() === term.toLowerCase())) continue;
    const ratio = maxLog > 0 ? Math.log10(Math.max(0, t.trafficScore) + 1) / maxLog : 1;
    trendWords.push({ term, docs: 0, sources: 0, weight: 0.35 + 0.35 * ratio, kind: 'trend' });
  }
  const trendKeys = new Set(trendWords.map((w) => w.term.toLowerCase()));

  const newsPool = kept.filter((t) => !trendKeys.has(t.key));
  const maxScore = newsPool[0]?.score ?? 0;
  const minScore = newsPool.at(-1)?.score ?? 0;
  const newsWords: CloudWord[] = newsPool.slice(0, Math.max(0, limit - trendWords.length)).map((t) => ({
    term: capitalize(t.form),
    docs: t.docs,
    sources: t.sources,
    weight: maxScore > minScore ? 0.25 + 0.75 * ((t.score - minScore) / (maxScore - minScore)) : 0.6,
    kind: t.kind,
  }));

  return [...trendWords.slice(0, limit), ...newsWords].sort((a, b) => b.weight - a.weight || a.term.localeCompare(b.term));
}

export interface CloudTarget {
  text: string;
  source: string;
  publishedAt: number;
}

/**
 * Makes each word agree with what a click shows: the term is searched with the same matcher the tabs use,
 * in the news list and the tech list. The word opens the list with more hits, its count is that list's
 * 24-hour whole-word hit count (a click may list a few more prefix hits), and a word with no hit (policy-only wording, a Trends query nobody wrote about) is dropped.
 */
export function resolveCloudWords(
  words: readonly CloudWord[],
  news: readonly CloudTarget[],
  tech: readonly CloudTarget[],
  now: number,
): ResolvedCloudWord[] {
  const recent = (items: readonly CloudTarget[]) =>
    items.filter((d) => d.publishedAt > 0 && now - d.publishedAt <= WINDOW_MS && d.publishedAt - now <= 3_600_000);
  const lists = { news: recent(news), tech: recent(tech) };
  const out: ResolvedCloudWord[] = [];
  for (const w of words) {
    const matches = createSearchMatcher(w.term, { wholeWord: true });
    const hits = {
      news: lists.news.filter((d) => matches(d.text)),
      tech: lists.tech.filter((d) => matches(d.text)),
    };
    const target = hits.tech.length > hits.news.length ? 'tech' : 'news';
    const found = hits[target];
    // Same bar as detection: a phrase needs two reports from two outlets; a Trends query needs one.
    const sources = new Set(found.map((d) => d.source)).size;
    if (w.kind === 'trend' ? found.length < 1 : found.length < 2 || sources < 2) continue;
    out.push({ ...w, docs: found.length, sources, target });
  }
  return out;
}
