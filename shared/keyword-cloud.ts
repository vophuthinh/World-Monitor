/**
 * Hot Topics Pulse v2: bilingual entity & domain keyphrase extraction with C-Value set-union
 * subsumption, publisher-root deduplication, per-domain baseline lift, 6h velocity surge scoring,
 * co-occurring story context facets, and 3-tab (`news` | `tech` | `policy`) click alignment.
 */
import { createSearchMatcher } from './search';

export type CloudKind = 'news' | 'tech' | 'policy' | 'trend';

export interface CloudDoc {
  text: string;
  /** Optional untranslated original headline (e.g. English RSS title before GTX translation). */
  rawTitle?: string;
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
  /** Co-occurring event/story facet when >= 60% of the topic's reports converge on one angle. */
  context?: string;
  /** True when multi-outlet coverage surged within the last 6 hours. */
  surging?: boolean;
  /** Newest representative headline for tooltip preview. */
  leadHeadline?: string;
  /** Short extra line for the tooltip, e.g. search volume of a trend. */
  note?: string;
  /** External page opened on click, for words that are not backed by items in the app. */
  href?: string;
}

/** A cloud word once checked against the lists a click opens; `target` is the tab that holds its items. */
export interface ResolvedCloudWord extends CloudWord {
  target: 'news' | 'tech' | 'policy';
}

const WINDOW_MS = 24 * 3_600_000;
const SURGE_WINDOW_MS = 6 * 3_600_000;
/** Earlier items used as the "normal" rate that today is compared against (per domain). */
const BASELINE_MS = 14 * 24 * 3_600_000;
/** Fewer earlier items than this in a domain and the comparison is too noisy to trust. */
const MIN_BASELINE_DOCS = 50;
const MAX_LIFT = 3;
/** Neutral lift prior for <24h-only streams (like `news`) so domains with 14d caches (`MAX_LIFT=3`) do not starve breaking news. */
const NO_BASELINE_PRIOR_LIFT = 2.4;
const DEFAULT_LIMIT = 36;

const VI_TONE_RE = /[ăâđêôơưáàảãạấầẩẫậắằẳẵặéèẻẽẹếềểễệíìỉĩịóòỏõọốồổỗộớờởỡợúùủũụứừửữựýỳỷỹỵ]/i;

// Always-stop function words, prepositions, pronouns, and auxiliaries (never part of a named entity).
const VI_STRICT_STOP = new Set(
  (
    'của và là có cho với trong được không này đó những các một để khi từ đã sẽ đang cũng như về tại theo sau trước ' +
    'hơn nhất rất còn nhưng nếu thì mà bị vì do ở ra vào lên xuống đến tới nên phải cần muốn nhiều ít lại đều ' +
    'chỉ vẫn cả hay hoặc bởi đây kia ấy nào gì đâu sao bao năm tháng giờ tuần hôm nay qua hết chưa luôn chúng tôi ' +
    'họ chị ông bà người dùng tin viet the'
  ).split(' '),
);

// Syllables that act as stopwords when lowercase ("anh ấy", "ngày mới", "tăng mạnh")
// but MUST be preserved when capitalized inside proper names ("Vương quốc Anh", "Thái Lan", "Hồ Chí Minh").
const VI_LOWERCASE_ONLY_STOP = new Set(
  (
    'anh nam gia tai can dai moi sau tuan ngay tang giam cu ' +
    'minh thanh linh hoang tran nguyen huong lan van thi duc hai hung quang phong dung'
  ).split(' '),
);

const EN_STOP = new Set(
  (
    'the and for are but not you all any can had her was one our out has have his how its may new now old see two way ' +
    'who did get him she too use that this with from they will would there their what about which when your said says ' +
    'after over into than then them been being were more most also just only like such very much many some other ' +
    'could should while where these those here amid across against between during before under until still year ' +
    'years today week first last news report reports say told live update updates watch video photos'
  ).split(' '),
);

// Currency & generic unit/role acronyms that appear in numbers/URLs ("550 tỷ USD") rather than naming a topic.
const ASCII_UNIT_STOP = new Set(
  'usd vnd eur gbp jpy cny aud cad chf sgd hkd krw thb twd rub inr ceo cfo cto coo url api sdk pdf app web'.split(' '),
);

// Vietnamese monosyllabic ASCII phonotactics: blocks toneless Vietnamese syllables ("Trung", "Quang", "Thanh", "Binh")
// from masquerading as foreign brand unigrams ("Nvidia", "Ukraine", "Iran", "Claude", "Trump").
const VI_ASCII_SYLLABLE_RE =
  /^(?:ngh|ng|nh|ch|gh|gi|kh|ph|qu|th|tr|[bcdghklmnpqrstvx])?(?:uyet|uyen|uong|uoc|uoi|uay|uynh|uych|uya|uyu|oang|oanh|oach|oan|oat|oac|oap|oai|oay|oeo|oen|oet|oa|oe|iet|ien|iec|ieu|yem|yen|yet|yeu|ang|anh|ach|ung|uc|inh|ich|ong|oc|eng|ech|ai|ao|au|ay|eo|eu|ia|iu|oi|ua|ui|uu|uy|am|an|ap|at|ac|em|en|ep|et|ec|im|in|ip|it|om|on|op|ot|um|un|up|ut|[aeiouy])$/i;

// Non-topic modifier/predicate/boilerplate syllables rejected from lowercase Vietnamese n-grams
// (eliminates GTX translation idioms "càng tăng", "bối cảnh" and vague bigrams "trực tuyến", "thủ tục", "chế độ", "dự báo").
const VI_NON_TOPIC_WORDS = new Set([
  'càng',
  'bối',
  'trực',
  'nhân',
  'cán',
  'nghiêm',
  'khẩn',
  'kịp',
  'đồng',
  'liên',
  'tích',
  'tiêu',
  'nhanh',
  'mạnh',
  'rộng',
  'sâu',
]);

// Two-word phrases that appear in everyday news/advisories/circulars without naming a concrete topic.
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
  'thứ bảy',
  'chủ nhật',
  'mục tiêu',
  'hệ thống',
  'mở rộng',
  'tăng trưởng',
  'kiểm tra',
  'đề xuất',
  'tuyên bố',
  'đóng cửa',
  'đối mặt',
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
  'nâng cấp',
  'chia sẻ',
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
  // Generic headlines/translation artifacts verified from live World Monitor feeds:
  'càng tăng',
  'bối cảnh',
  'trực tuyến',
  'thủ tục',
  'chế độ',
  'dự báo',
  'nhân viên',
  'cải cách',
  'vương quốc',
  'tổng thống',
  'thủ tướng',
  'bộ trưởng',
  'toàn văn',
  'hiện đại',
  'điện thoại',
  'ngân hàng',
  'sân bay',
  'chiến tranh',
  'quân sự',
  'quốc phòng',
  'vũ khí',
  'trung tâm',
  'hiện nay',
  'vừa qua',
  'sắp tới',
  'liên quan',
  'ghi nhận',
  'nhận định',
  'ước tính',
  'tác động',
  'ảnh hưởng',
  'nguy cơ',
  'khả năng',
  'xu hướng',
  'cơ hội',
  'thách thức',
  'biện pháp',
  'phương án',
  'quyết định',
  'hướng dẫn',
  'tiêu chuẩn',
  'điều kiện',
  'người dùng',
  'khách hàng',
  'quản trị',
  'quản trị viên',
  'thay đổi',
  'thử nghiệm',
  'đột phá',
  'giải quyết',
  'hành động',
  'thảo luận',
  'đàm phán',
  'xử lý',
  'điều tra',
  'phê duyệt',
  'ứng phó',
  'khôi phục',
  'duy trì',
  'bảo đảm',
  'đảm bảo',
  'cam kết',
  'thúc đẩy',
  'ngăn chặn',
  'cung cấp',
  'trí tuệ',
  'sở hữu',
  'giọng nói',
  'hình ảnh',
  'âm thanh',
  'màn hình',
  'hiệu quả',
  'an toàn',
  'bền vững',
  'đồng bộ',
  'minh bạch',
  'chặt chẽ',
  'nghị quyết',
  'nghị định',
  'thông tư',
  'công văn',
  'chỉ thị',
  'sửa đổi',
  'dự thảo',
  'quy trình',
  'eo biển',
  'bán đảo',
  'quần đảo',
  'kênh đào',
  'xây dựng',
  'bảo vệ',
  'đào tạo',
  'chiến dịch',
  'làm việc',
  'công việc',
  'công cụ',
  'vi phạm',
  'giao dịch',
  'phần mềm',
  'tiết kiệm',
  'giám sát',
  'trò chơi',
  'đặc vụ',
  'đại lý',
  'lý ai',
  'chức năng',
]);

const VN_PROPER_PLACES = new Map<string, string>([
  ['đà nẵng', 'Đà Nẵng'],
  ['hà nội', 'Hà Nội'],
  ['hải phòng', 'Hải Phòng'],
  ['cần thơ', 'Cần Thơ'],
  ['tp hcm', 'TP.HCM'],
  ['tphcm', 'TP.HCM'],
  ['hồ chí minh', 'Hồ Chí Minh'],
  ['tp hồ chí minh', 'TP. Hồ Chí Minh'],
  ['nha trang', 'Nha Trang'],
  ['đà lạt', 'Đà Lạt'],
  ['phú quốc', 'Phú Quốc'],
  ['vũng tàu', 'Vũng Tàu'],
  ['hội an', 'Hội An'],
  ['hạ long', 'Hạ Long'],
  ['quy nhơn', 'Quy Nhơn'],
  ['quảng ninh', 'Quảng Ninh'],
  ['thanh hóa', 'Thanh Hóa'],
  ['nghệ an', 'Nghệ An'],
  ['hà tĩnh', 'Hà Tĩnh'],
  ['quảng bình', 'Quảng Bình'],
  ['quảng trị', 'Quảng Trị'],
  ['thừa thiên huế', 'Thừa Thiên Huế'],
  ['quảng nam', 'Quảng Nam'],
  ['quảng ngãi', 'Quảng Ngãi'],
  ['bình định', 'Bình Định'],
  ['phú yên', 'Phú Yên'],
  ['khánh hòa', 'Khánh Hòa'],
  ['ninh thuận', 'Ninh Thuận'],
  ['bình thuận', 'Bình Thuận'],
  ['lâm đồng', 'Lâm Đồng'],
  ['đắk lắk', 'Đắk Lắk'],
  ['đắk nông', 'Đắk Nông'],
  ['gia lai', 'Gia Lai'],
  ['kon tum', 'Kon Tum'],
  ['bình dương', 'Bình Dương'],
  ['đồng nai', 'Đồng Nai'],
  ['bình phước', 'Bình Phước'],
  ['tây ninh', 'Tây Ninh'],
  ['long an', 'Long An'],
  ['tiền giang', 'Tiền Giang'],
  ['bến tre', 'Bến Tre'],
  ['trà vinh', 'Trà Vinh'],
  ['vĩnh long', 'Vĩnh Long'],
  ['đồng tháp', 'Đồng Tháp'],
  ['an giang', 'An Giang'],
  ['kiên giang', 'Kiên Giang'],
  ['hậu giang', 'Hậu Giang'],
  ['sóc trăng', 'Sóc Trăng'],
  ['bạc liêu', 'Bạc Liêu'],
  ['cà mau', 'Cà Mau'],
  ['bắc ninh', 'Bắc Ninh'],
  ['bắc giang', 'Bắc Giang'],
  ['hải dương', 'Hải Dương'],
  ['hưng yên', 'Hưng Yên'],
  ['thái bình', 'Thái Bình'],
  ['nam định', 'Nam Định'],
  ['ninh bình', 'Ninh Bình'],
  ['hà nam', 'Hà Nam'],
  ['vĩnh phúc', 'Vĩnh Phúc'],
  ['phú thọ', 'Phú Thọ'],
  ['thái nguyên', 'Thái Nguyên'],
  ['lạng sơn', 'Lạng Sơn'],
  ['cao bằng', 'Cao Bằng'],
  ['bắc kạn', 'Bắc Kạn'],
  ['tuyên quang', 'Tuyên Quang'],
  ['hà giang', 'Hà Giang'],
  ['lào cai', 'Lào Cai'],
  ['yên bái', 'Yên Bái'],
  ['sơn la', 'Sơn La'],
  ['điện biên', 'Điện Biên'],
  ['lai châu', 'Lai Châu'],
  ['hòa bình', 'Hòa Bình'],
  ['biển đông', 'Biển Đông'],
  ['hoàng sa', 'Hoàng Sa'],
  ['trường sa', 'Trường Sa'],
]);

const OUTLET_FAMILY_RULES: ReadonlyArray<[RegExp, string]> = [
  [/^vnexpress\b/i, 'vnexpress'],
  [/^cafef\b/i, 'cafef'],
  [/^vietstock\b/i, 'vietstock'],
  [/^tuổi\s*trẻ\b|^tuoitre\b/i, 'tuoitre'],
  [/^thanh\s*niên\b|^thanhnien\b/i, 'thanhnien'],
  [/^vietnamplus\b/i, 'vietnamplus'],
  [/^vneconomy\b/i, 'vneconomy'],
  [/^báo\s*đầu\s*tư\b|^baodautu\b/i, 'baodautu'],
  [/^(?:báo\s*chính\s*phủ|cổng\s*chính\s*sách|xây\s*dựng\s*chính\s*sách|chính\s*phủ|công\s*báo)\b/i, 'chinhphu'],
  [/^bbc\b/i, 'bbc'],
  [/^reuters\b/i, 'reuters'],
  [/^google\s*news\b/i, 'googlenews'],
  [/^(?:microsoft|ms\s*learn|azure)\b/i, 'microsoft'],
];

/** Collapses publisher sub-feeds ("CafeF Chứng khoán" / "CafeF Vĩ mô") so 1 outlet cannot fake a multi-source trend. */
export function normalizeCloudOutlet(rawSource: string): string {
  const clean = rawSource.normalize('NFC').trim();
  if (!clean) return 'unknown';
  for (const [re, root] of OUTLET_FAMILY_RULES) {
    if (re.test(clean)) return root;
  }
  return clean
    .replace(/\s*\([^)]*\)\s*$/, '')
    .replace(/\s+(?:—|–|·|-|\|)\s+.*$/, '')
    .trim()
    .toLowerCase();
}

const isUpper = (ch: string) => ch !== ch.toLowerCase();
const hasInnerUpper = (s: string) => s.length >= 3 && /[a-z][A-Z]/.test(s);
const isAsciiLetters = (s: string) => /^[A-Za-z]+(?:-[A-Za-z]+)*$/.test(s);
const STOP_PHRASE_RE = new RegExp(`(?<![\\p{L}\\p{N}])(?:${[...STOP_PHRASES].join('|')})(?![\\p{L}\\p{N}])`, 'giu');
const MAX_PHRASE_WORDS = 4;
const capitalize = (s: string) => (s ? s[0].toUpperCase() + s.slice(1) : s);

// Compound tech & security identifiers extracted intact BEFORE punctuation splitting (so ASP.NET never splits into "NET", and "GPT-4o." drops trailing period).
const TECH_COMPOUND_RE =
  /(?<![\p{L}\p{N}])(?:ASP\.NET|\.NET(?:\s*\d+)?|Next\.js|Node\.js|Nuxt\.js|Vue\.js|Zero-day|0-day|Wi-Fi\s*\d+|GPT-\d(?:[A-Za-z0-9.-]*[A-Za-z0-9])?|APT\d{1,3}|UNC\d{3,5})(?![\p{L}\p{N}])/giu;

// Structured Vietnamese legal document references ("Nghị quyết số 57-NQ/TW" -> "Nghị quyết 57").
const LEGAL_CODE_RE =
  /(?<![\p{L}\p{N}])(Nghị\s+quyết|Nghị\s+định|Thông\s+tư|Chỉ\s+thị|Quyết\s+định)\s+(?:số\s+)?(\d{1,4})(?:[-/][\p{L}\p{N}/-]+)?(?![\p{L}\p{N}])/giu;

// Geographic / institutional prefixes followed by a capitalized proper name ("eo biển Hormuz" -> "Eo biển Hormuz", "Vương quốc Anh" -> "Vương quốc Anh").
// Note: omit the `i` flag so `\p{Lu}` strictly matches uppercase proper-name initials rather than swallowing lowercase verbs after the name.
const PREFIXED_ENTITY_RE =
  /(?<![\p{L}\p{N}])([Ee]o\s+biển|[Vv]ịnh|[Kk]ênh\s+đào|[Bb]án\s+đảo|[Qq]uần\s+đảo|[Vv]ương\s+quốc|[Ll]iên\s+minh|[Ll]iên\s+bang)\s+((?:Nhà\s+nước|châu\s+Âu|\p{Lu}\p{L}+(?:\s+\p{Lu}\p{L}+){0,2}))(?![\p{L}\p{N}])/gu;

const FIXED_INSTITUTION_RE =
  /(?<![\p{L}\p{N}])([Nn]gân\s+hàng\s+Nhà\s+nước|[Ll]iên\s+[Hh]ợp\s+[Qq]uốc|[Ll]ầu\s+[Nn]ăm\s+[Gg]óc|[Nn]hà\s+[Tt]rắng|[Tt]ổng\s+thống\s+(?:Mỹ|Nga|Pháp|Hàn\s+Quốc|Ukraine)|[Tt]hủ\s+tướng\s+(?:Chính\s+phủ|Anh|Nhật(?:\s+Bản)?|Ấn\s+Độ))(?![\p{L}\p{N}])/gu;

interface Candidate {
  key: string;
  form: string;
  /** True when the candidate is a true proper-name / technical / legal entity rather than a lowercase noun modifier phrase. */
  properEntity?: boolean;
}

function canonicalTechForm(raw: string): string {
  const trimmed = raw.trim().replace(/\s+/g, ' ');
  if (/^asp\.net$/i.test(trimmed)) return 'ASP.NET';
  if (/^\.net/i.test(trimmed)) return trimmed.toUpperCase();
  if (/^zero-day$/i.test(trimmed)) return 'Zero-day';
  if (/^0-day$/i.test(trimmed)) return '0-day';
  if (/^(?:apt|unc)\d+/i.test(trimmed)) return trimmed.toUpperCase();
  if (/^gpt-/i.test(trimmed)) return `GPT-${trimmed.slice(4)}`;
  return trimmed;
}

function extractRawTitleAnchors(rawTitle: string): Candidate[] {
  const out: Candidate[] = [];
  const clean = rawTitle.normalize('NFC').replace(/https?:\/\/\S+/g, ' ');
  for (const cve of clean.match(/\bCVE-\d{4}-\d{4,7}\b/gi) ?? []) {
    out.push({ key: cve.toLowerCase(), form: cve.toUpperCase(), properEntity: true });
  }
  for (const m of clean.matchAll(TECH_COMPOUND_RE)) {
    const form = canonicalTechForm(m[0]);
    out.push({ key: form.toLowerCase(), form, properEntity: true });
  }
  const stripped = clean.replace(/\bCVE-\d{4}-\d{4,7}\b/gi, ' ').replace(TECH_COMPOUND_RE, ' ');
  for (const tok of stripped.split(/[\s.,;:!?()[\]"“”‘’|–—/]+/)) {
    if (!tok || tok.length < 3 || !isAsciiLetters(tok)) continue;
    const low = tok.toLowerCase();
    if (EN_STOP.has(low) || ASCII_UNIT_STOP.has(low)) continue;
    // Recover CamelCase product/threat codenames ("NemesIIS", "ClickFix", "SharePoint", "FortiOS")
    // without duplicating ALL-CAPS country/generic acronyms ("UK" vs "Vương quốc Anh", "US" vs "Mỹ").
    if (hasInnerUpper(tok)) {
      out.push({ key: low, form: tok, properEntity: true });
    }
  }
  return out;
}

function extractCandidates(text: string, rawTitle?: string): Candidate[] {
  const out: Candidate[] = [];
  if (rawTitle) {
    out.push(...extractRawTitleAnchors(rawTitle));
  }
  let clean = text
    .normalize('NFC')
    .replace(/https?:\/\/\S+/g, ' ')
    .replace(/&(?:#\d{1,7}|#x[0-9a-fA-F]{1,6}|[a-zA-Z][a-zA-Z0-9]{1,12});/g, ' ');
  const isVi = VI_TONE_RE.test(clean);

  const cves = clean.match(/\bCVE-\d{4}-\d{4,7}\b/gi) ?? [];
  for (const cve of cves) out.push({ key: cve.toLowerCase(), form: cve.toUpperCase(), properEntity: true });
  clean = clean.replace(/\bCVE-\d{4}-\d{4,7}\b/gi, ' | ');

  for (const m of clean.matchAll(TECH_COMPOUND_RE)) {
    const form = canonicalTechForm(m[0]);
    out.push({ key: form.toLowerCase(), form, properEntity: true });
  }
  clean = clean.replace(TECH_COMPOUND_RE, ' | ');

  for (const m of clean.matchAll(LEGAL_CODE_RE)) {
    const kindLabel = capitalize(m[1].replace(/\s+/g, ' ').toLowerCase());
    const num = m[2];
    const form = `${kindLabel} ${num}`;
    out.push({ key: form.toLowerCase(), form, properEntity: true });
  }
  clean = clean.replace(LEGAL_CODE_RE, ' | ');

  for (const m of clean.matchAll(FIXED_INSTITUTION_RE)) {
    const raw = m[1].replace(/\s+/g, ' ').trim();
    const form = capitalize(raw);
    out.push({ key: form.toLowerCase(), form, properEntity: true });
  }

  for (const m of clean.matchAll(PREFIXED_ENTITY_RE)) {
    const prefix = capitalize(m[1].replace(/\s+/g, ' ').toLowerCase());
    const proper = m[2].replace(/\s+/g, ' ').trim();
    const form = `${prefix} ${proper}`;
    const key = form.toLowerCase();
    if (!STOP_PHRASES.has(key)) {
      out.push({ key, form, properEntity: true });
    }
  }

  // Replace boilerplate phrases with clause breaks so neighbors never pair up across them.
  const split = clean.replace(STOP_PHRASE_RE, ' | ');
  for (const clause of split.split(/[.,;:!?()[\]"“”‘’|–—/]+|\s-\s/)) {
    const tokens = clause.split(/\s+/).filter((t) => /^\p{L}+(?:-\p{L}+)*$/u.test(t) && t.length >= 2);

    const isStrictStop = (t: string) =>
      VI_STRICT_STOP.has(t.toLowerCase()) ||
      EN_STOP.has(t.toLowerCase()) ||
      ASCII_UNIT_STOP.has(t.toLowerCase());
    const isUnigramStop = (t: string) => isStrictStop(t) || VI_LOWERCASE_ONLY_STOP.has(t.toLowerCase());

    for (let i = 0; i < tokens.length; i += 1) {
      const raw = tokens[i];
      const low = raw.toLowerCase();

      if (!isUnigramStop(raw) && isAsciiLetters(raw)) {
        const allCaps = raw.length >= 2 && raw === raw.toUpperCase();
        const camel = hasInnerUpper(raw);
        const named = isUpper(raw[0]);
        const foreignBrandInVi =
          named && raw.length >= 3 && (allCaps || camel || !VI_ASCII_SYLLABLE_RE.test(raw));
        const ok = isVi ? foreignBrandInVi : allCaps || camel || raw.length >= 4;
        if (ok) out.push({ key: low, form: raw, properEntity: isUpper(raw[0]) });
      }

      // Phrases of 2..4 words; C-Value set-union subsumption drops nested fragments later.
      for (let n = 2; n <= MAX_PHRASE_WORDS && i + n <= tokens.length; n += 1) {
        const words = tokens.slice(i, i + n);
        if (words.some(isStrictStop)) break;

        // Lowercase-only stops ("anh", "lan", "nam", "minh") break the phrase ONLY when not capitalized as proper names.
        const hasLowerStop = words.some((w, idx) => {
          const wLow = w.toLowerCase();
          if (!VI_LOWERCASE_ONLY_STOP.has(wLow)) return false;
          if (!isUpper(w[0])) return true;
          // At clause start (i === 0, idx === 0), require the next word to also be capitalized ("Thanh Hóa", "Gia Lai").
          if (i === 0 && idx === 0 && !isUpper(words[1][0])) return true;
          return false;
        });
        if (hasLowerStop) break;

        const key = words.map((w) => w.toLowerCase()).join(' ');
        if (STOP_PHRASES.has(key)) continue;

        const allNamed = words.every((w) => isUpper(w[0]));
        const hasAnyTailUpper = words.slice(1).some((w) => isUpper(w[0]));
        const startsWithForeignProper =
          hasInnerUpper(words[0]) ||
          (isAsciiLetters(words[0]) && isUpper(words[0][0]) && !VI_ASCII_SYLLABLE_RE.test(words[0]));
        // Require the final word of a mixed-case phrase to be the proper noun ("eo biển Hormuz", "chiến dịch ClickFix"),
        // never allowing a dangling lowercase verb after a proper noun ("ClickFix nhắm", "chiến dịch ClickFix nhắm").
        const endsWithProper = isUpper(words[words.length - 1][0]) && hasAnyTailUpper;

        if (allNamed) {
          out.push({ key, form: words.join(' '), properEntity: true });
        } else if (isVi && endsWithProper) {
          out.push({ key, form: [capitalize(words[0].toLowerCase()), ...words.slice(1)].join(' ') });
        } else if (!hasAnyTailUpper && !startsWithForeignProper && isVi && VI_TONE_RE.test(key)) {
          const lowWords = words.map((w) => w.toLowerCase());
          if (lowWords.some((w) => VI_NON_TOPIC_WORDS.has(w))) continue;
          out.push({ key, form: capitalize(key) });
        }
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

type DomainKind = Exclude<CloudKind, 'trend'>;

export function buildKeywordCloud(
  docs: readonly CloudDoc[],
  trends: readonly CloudTrend[],
  now: number,
  limit = DEFAULT_LIMIT,
): CloudWord[] {
  const stats = new Map<
    string,
    {
      docIds: Set<number>;
      recent6hDocIds: Set<number>;
      outlets: Set<string>;
      forms: Map<string, number>;
      kinds: Map<CloudKind, number>;
      properEntity: boolean;
    }
  >();
  const todayDocsList: CloudDoc[] = [];
  const todayDocsByKind: Record<DomainKind, number> = { news: 0, tech: 0, policy: 0 };
  const baselineDocsByKind: Record<DomainKind, number> = { news: 0, tech: 0, policy: 0 };
  const baselineByKind: Record<DomainKind, Map<string, number>> = {
    news: new Map(),
    tech: new Map(),
    policy: new Map(),
  };

  for (const d of docs) {
    const age = now - d.publishedAt;
    if (!(d.publishedAt > 0) || d.publishedAt - now > 3_600_000) continue;
    const isToday = age <= WINDOW_MS;
    if (!isToday && age > BASELINE_MS) continue;

    const candidates = extractCandidates(d.text, d.rawTitle);
    const seen = new Map<string, boolean>();

    if (!isToday) {
      for (const c of candidates) {
        if (seen.has(c.key)) continue;
        seen.set(c.key, true);
        const bMap = baselineByKind[d.kind];
        bMap.set(c.key, (bMap.get(c.key) ?? 0) + 1);
      }
      baselineDocsByKind[d.kind] += 1;
      continue;
    }

    const docIdx = todayDocsList.length;
    todayDocsList.push(d);
    todayDocsByKind[d.kind] += 1;
    const isRecent6h = age <= SURGE_WINDOW_MS;
    const outlet = normalizeCloudOutlet(d.source);

    for (const c of candidates) {
      const prevProper = seen.get(c.key);
      if (prevProper !== undefined) {
        if (c.properEntity && !prevProper) {
          seen.set(c.key, true);
          const existing = stats.get(c.key);
          if (existing) existing.properEntity = true;
        }
        continue;
      }
      seen.set(c.key, Boolean(c.properEntity));
      let s = stats.get(c.key);
      if (!s) {
        s = {
          docIds: new Set(),
          recent6hDocIds: new Set(),
          outlets: new Set(),
          forms: new Map(),
          kinds: new Map(),
          properEntity: Boolean(c.properEntity),
        };
        stats.set(c.key, s);
      } else if (c.properEntity) {
        s.properEntity = true;
      }
      s.docIds.add(docIdx);
      if (isRecent6h) s.recent6hDocIds.add(docIdx);
      s.outlets.add(outlet);
      s.forms.set(c.form, (s.forms.get(c.form) ?? 0) + 1);
      s.kinds.set(d.kind, (s.kinds.get(d.kind) ?? 0) + 1);
    }
  }

  const anchorRank = (form: string, key: string): number => {
    if (
      /^cve-\d{4}-/i.test(key) ||
      /^(?:nghị quyết|nghị định|thông tư|chỉ thị|quyết định)\s+\d+/i.test(key)
    ) {
      return 2;
    }
    const words = form.split(/\s+/);
    if (words.length === 1 && (isUpper(form[0]) || form.startsWith('.'))) return 1;
    if (words.length >= 2 && words.slice(1).some((w) => isUpper(w[0]))) return 1;
    return 0;
  };
  // Per-domain baseline lift prevents tech/policy 14-day caches from skewing <24h news streams.
  const hasBaselineFor = (kind: DomainKind) =>
    baselineDocsByKind[kind] >= MIN_BASELINE_DOCS && todayDocsByKind[kind] > 0;

  const liftOf = (key: string, kind: DomainKind, kindDocsToday: number) => {
    if (!hasBaselineFor(kind)) return NO_BASELINE_PRIOR_LIFT;
    const baseCount = baselineByKind[kind].get(key) ?? 0;
    const denomToday = Math.max(todayDocsByKind[kind], 20);
    return kindDocsToday / denomToday / ((baseCount + 0.5) / (baselineDocsByKind[kind] + 1));
  };

  // Two independent outlets minimum: one publisher repeating across sub-feeds is not a trend.
  const scored = [...stats.entries()]
    .filter(([, s]) => s.docIds.size >= 2 && s.outlets.size >= 2)
    .map(([key, s]) => {
      const dominantKind = mostCommon(s.kinds) as DomainKind;
      const kindDocsToday = s.kinds.get(dominantKind) ?? s.docIds.size;
      const baseCount = baselineByKind[dominantKind].get(key) ?? 0;
      const lift = liftOf(key, dominantKind, kindDocsToday);
      const docCount = s.docIds.size;
      const recentRatio = docCount > 0 ? s.recent6hDocIds.size / docCount : 0;
      const velocityBoost = 1 + 0.35 * recentRatio;
      const surging = s.recent6hDocIds.size >= 3 && recentRatio >= 0.6;
      return {
        key,
        docIds: s.docIds,
        docs: docCount,
        sources: s.outlets.size,
        baseCount,
        lift,
        surging,
        properEntity: s.properEntity,
        score: (docCount + 0.6 * (s.outlets.size - 1)) * Math.min(lift, MAX_LIFT) * velocityBoost,
        form: mostCommon(s.forms),
        kind: dominantKind as CloudKind,
      };
    })
    .filter((t) => !hasBaselineFor(t.kind as DomainKind) || t.baseCount === 0 || t.lift >= 1)
    .sort(
      (a, b) =>
        b.score - a.score ||
        anchorRank(b.form, b.key) - anchorRank(a.form, a.key) ||
        a.key.localeCompare(b.key),
    );

  // C-Value set-union subsumption: drop a shorter term when the union of longer phrases containing it
  // accounts for >= 80% of its documents (or leaves < 2 independent documents for a 1-word fragment).
  // Proper-noun unigrams ("Ukraine", "Nvidia") are only subsumed by true multi-word proper entities ("Donald Trump"),
  // never by lowercase modifier phrases ("biên giới Ukraine", "doanh thu Nvidia").
  const kept: typeof scored = [];
  for (const t of scored) {
    const paddedT = ` ${t.key} `;
    const isSingleWord = !t.key.includes(' ');
    const isProperUnigram = isSingleWord && t.properEntity && anchorRank(t.form, t.key) >= 1;
    const coveredDocs = new Set<number>();
    for (const u of scored) {
      if (u === t || u.key.length <= t.key.length) continue;
      if (isProperUnigram && !u.properEntity) continue;
      if (` ${u.key} `.includes(paddedT)) {
        for (const id of u.docIds) {
          if (t.docIds.has(id)) coveredDocs.add(id);
        }
      }
    }
    const independentDocs = t.docs - coveredDocs.size;
    const subsumed =
      coveredDocs.size >= t.docs * 0.8 || (isSingleWord && coveredDocs.size > 0 && independentDocs < 2);
    if (!subsumed) kept.push(t);
  }

  // Enrich each surviving topic with a newest leadHeadline and optional co-occurring story context facet.
  const findLeadHeadline = (docIds: Set<number>): string | undefined => {
    let newestTs = -1;
    let best: string | undefined;
    for (const id of docIds) {
      const d = todayDocsList[id];
      if (d && d.publishedAt > newestTs) {
        newestTs = d.publishedAt;
        best = d.text;
      }
    }
    return best;
  };

  const findStoryContext = (
    t: (typeof kept)[number],
    blockedContextKeys?: ReadonlySet<string>,
  ): { label: string; key: string; sharedDocs: number } | undefined => {
    const minCoDocs = Math.max(2, Math.ceil(t.docs * 0.6));
    const tTokens = new Set(t.key.split(/\s+/));
    let bestFacet: (typeof kept)[number] | undefined;
    let bestCo = 0;
    for (const f of kept) {
      if (f === t) continue;
      if (blockedContextKeys?.has(f.key)) continue;
      if (f.key.split(/\s+/).some((tok) => tTokens.has(tok))) continue;
      let co = 0;
      const coOutlets = new Set<string>();
      for (const id of t.docIds) {
        if (f.docIds.has(id)) {
          co += 1;
          coOutlets.add(normalizeCloudOutlet(todayDocsList[id].source));
        }
      }
      if (co >= minCoDocs && coOutlets.size >= 2) {
        if (co > bestCo || (co === bestCo && (!bestFacet || f.score > bestFacet.score))) {
          bestCo = co;
          bestFacet = f;
        }
      }
    }
    return bestFacet ? { label: capitalize(bestFacet.form), key: bestFacet.key, sharedDocs: bestCo } : undefined;
  };

  // Fuse mirror story-cluster chips:
  // 1) When topic A already displays facet B ("Gemini · Google", "Fed · Lãi suất") and B has < 2 independent docs outside A, absorb B.
  // 2) When an emitted CVE chip already covers a single-word campaign/codename ("NemesIIS") or lowercase concept with < 2 independent docs, absorb it.
  // 3) Never allow symmetric [A · B] + [B · A] mirror labels even when B has independent stories.
  const absorbedKeys = new Set<string>();
  const fusedPool: Array<(typeof kept)[number] & { contextLabel?: string; contextKey?: string }> = [];
  for (const t of kept) {
    if (absorbedKeys.has(t.key)) continue;

    // Check if an already-emitted CVE cluster already covers a single-word pure-letter vulnerability codename ("NemesIIS")
    // or a lowercase descriptor already displayed as context
    const tRank = anchorRank(t.form, t.key);
    const isPureLetterSingleProper = tRank === 1 && !t.key.includes(' ') && /^[A-Za-z]+$/.test(t.form);
    const coveredByEmitted = fusedPool.some((prev) => {
      if (tRank >= 2 || (tRank === 1 && !isPureLetterSingleProper)) return false;
      if (isPureLetterSingleProper && !/^cve-\d{4}-/i.test(prev.key)) return false;
      let overlap = 0;
      for (const id of t.docIds) {
        if (prev.docIds.has(id)) overlap += 1;
      }
      return overlap >= 2 && t.docs - overlap < 2 && (isPureLetterSingleProper || prev.contextKey === t.key);
    });
    if (coveredByEmitted) {
      absorbedKeys.add(t.key);
      continue;
    }

    // Block symmetric mirror context: if an earlier chip `prev` already used `t` as its context, `t` cannot pick `prev` back.
    const mirrorBlocked = new Set<string>();
    for (const prev of fusedPool) {
      if (prev.contextKey === t.key) mirrorBlocked.add(prev.key);
    }

    const facet = findStoryContext(t, mirrorBlocked);
    if (facet) {
      const targetEntry = kept.find((k) => k.key === facet.key);
      if (targetEntry && !absorbedKeys.has(targetEntry.key) && targetEntry.docs <= t.docs) {
        const targetRank = anchorRank(targetEntry.form, targetEntry.key);
        const isMultiWordProper = targetRank >= 1 && targetEntry.key.includes(' ');
        if (!isMultiWordProper) {
          let overlap = 0;
          for (const id of targetEntry.docIds) {
            if (t.docIds.has(id)) overlap += 1;
          }
          if (overlap >= 2 && targetEntry.docs - overlap < 2) {
            absorbedKeys.add(targetEntry.key);
          }
        }
      }
    }
    fusedPool.push({
      ...t,
      ...(facet ? { contextLabel: facet.label, contextKey: facet.key } : {}),
    });
  }

  const keptFormByKey = new Map(kept.map((k) => [k.key, k.form]));
  const trendWords: CloudWord[] = [];
  const maxLog = Math.log10(Math.max(1, ...trends.map((t) => t.trafficScore)) + 1);
  for (const t of trends) {
    const rawTerm = t.query.trim().replace(/\s+/g, ' ');
    const lowTerm = rawTerm.toLowerCase();
    if (!rawTerm || trendWords.some((w) => w.term.toLowerCase() === lowTerm)) continue;
    const corpusForm = keptFormByKey.get(lowTerm);
    const placeForm = VN_PROPER_PLACES.get(lowTerm);
    const term =
      placeForm ??
      (corpusForm && corpusForm !== corpusForm.toLowerCase()
        ? capitalize(corpusForm)
        : rawTerm === lowTerm
          ? capitalize(rawTerm)
          : rawTerm);
    const ratio = maxLog > 0 ? Math.log10(Math.max(0, t.trafficScore) + 1) / maxLog : 1;
    trendWords.push({ term, docs: 0, sources: 0, weight: 0.35 + 0.35 * ratio, kind: 'trend' });
  }
  const trendKeys = new Set(trendWords.map((w) => w.term.toLowerCase()));

  const newsPool = fusedPool.filter((t) => !trendKeys.has(t.key));
  const maxScore = newsPool[0]?.score ?? 0;
  const minScore = newsPool.at(-1)?.score ?? 0;
  // Do not let unverified raw Trends queries starve news/tech/policy candidates before resolveCloudWords filters Trends.
  const newsWords: CloudWord[] = newsPool.slice(0, limit).map((t) => {
    const leadHeadline = findLeadHeadline(t.docIds);
    return {
      term: capitalize(t.form),
      docs: t.docs,
      sources: t.sources,
      weight: maxScore > minScore ? 0.25 + 0.75 * ((t.score - minScore) / (maxScore - minScore)) : 0.6,
      kind: t.kind,
      ...(t.contextLabel ? { context: t.contextLabel } : {}),
      ...(t.surging ? { surging: true } : {}),
      ...(leadHeadline ? { leadHeadline } : {}),
    };
  });

  return [...trendWords.slice(0, limit), ...newsWords]
    .sort((a, b) => b.weight - a.weight || a.term.localeCompare(b.term))
    .slice(0, limit);
}

export interface CloudTarget {
  text: string;
  headline?: string;
  source: string;
  publishedAt: number;
}

function escapeRegExp(s: string): string {
  return s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

function buildExactViPattern(term: string): RegExp {
  const escaped = escapeRegExp(term.normalize('NFC'))
    .replace(/\s+/g, '\\s+')
    .replace(
      /^(Nghị\\s\+quyết|Nghị\\s\+định|Thông\\s\+tư|Chỉ\\s\+thị|Quyết\\s\+định)\\s\+(?=\d)/iu,
      '$1\\s+(?:số\\s+)?',
    );
  return new RegExp(`(?<![\\p{L}\\p{N}])${escaped}(?![\\p{L}\\p{N}])`, 'iu');
}

/**
 * Makes each word agree with what a click shows across all 3 destination tabs (`news`, `tech`, `policy`):
 * counts recent 24h whole-word hits, requires >= 2 independent publisher roots (1 for Google Trends),
 * recomputes `surging` and `leadHeadline` from the winning tab's matched items, and aligns `kind` with `target`.
 */
export function resolveCloudWords(
  words: readonly CloudWord[],
  news: readonly CloudTarget[],
  tech: readonly CloudTarget[],
  now: number,
  policy: readonly CloudTarget[] = [],
): ResolvedCloudWord[] {
  const recent = (items: readonly CloudTarget[]) =>
    items.filter((d) => d.publishedAt > 0 && now - d.publishedAt <= WINDOW_MS && d.publishedAt - now <= 3_600_000);
  const lists = { news: recent(news), tech: recent(tech), policy: recent(policy) };
  const out: ResolvedCloudWord[] = [];

  for (const w of words) {
    const foldedMatcher = createSearchMatcher(w.term, { wholeWord: true });
    // Enforce exact NFC diacritic matching on all document-extracted terms (and accented Trend queries)
    // so toneless or accented terms ("Trung", "Ba Lan", "Chế độ") never count tone-different Vietnamese words.
    const exactViRe = w.kind !== 'trend' || VI_TONE_RE.test(w.term) ? buildExactViPattern(w.term) : null;
    const matches = (hay: string) =>
      foldedMatcher(hay) && (!exactViRe || exactViRe.test(hay.normalize('NFC')));

    const hits = {
      news: lists.news.filter((d) => matches(d.text)),
      tech: lists.tech.filter((d) => matches(d.text)),
      policy: lists.policy.filter((d) => matches(d.text)),
    };

    // Pick the tab holding the most hits (breaking ties in favor of the word's detected domain).
    const candidates: Array<'news' | 'tech' | 'policy'> = ['news', 'tech', 'policy'];
    candidates.sort((a, b) => {
      const diff = hits[b].length - hits[a].length;
      if (diff !== 0) return diff;
      if (a === w.kind) return -1;
      if (b === w.kind) return 1;
      return 0;
    });
    const target = candidates[0];
    const found = hits[target];
    const sources = new Set(found.map((d) => normalizeCloudOutlet(d.source))).size;
    if (w.kind === 'trend' ? found.length < 1 : found.length < 2 || sources < 2) continue;

    let recent6h = 0;
    let newestTs = -1;
    let targetHeadline: string | undefined;
    for (const item of found) {
      if (now - item.publishedAt <= SURGE_WINDOW_MS) recent6h += 1;
      if (item.publishedAt > newestTs) {
        newestTs = item.publishedAt;
        targetHeadline = item.headline ?? item.text.trim();
      }
    }
    const surging = recent6h >= 3 && recent6h / found.length >= 0.6;

    const { surging: _oldSurging, leadHeadline: _oldLead, ...rest } = w;
    out.push({
      ...rest,
      kind: w.kind === 'trend' ? 'trend' : target,
      docs: found.length,
      sources,
      target,
      ...(surging ? { surging: true } : {}),
      ...(targetHeadline ? { leadHeadline: targetHeadline } : {}),
    });
  }
  return out;
}
