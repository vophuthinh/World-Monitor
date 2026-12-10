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
    'hơn nhất rất còn nhưng nếu thì mà bị vì do ở à ạ ư ừ ra vào lên xuống đến tới nên phải muốn nhiều ít lại đều ' +
    'chỉ vẫn cả hay hoặc bởi đây kia ấy nào gì đâu sao bao năm tháng giờ tuần hôm nay qua hết chưa luôn chúng tôi ' +
    'họ chị ông bà người dùng tin viet the'
  ).split(' '),
);

// Accurate Unicode NFC Vietnamese function/filler/temporal/verb words that stop lowercase phrases
// ("anh ấy", "ngày mới", "tăng mạnh", "cần làm") while preserving capitalized proper names
// ("Vương quốc Anh", "Cần Thơ") and never killing thanh-ngang compounds ("Thanh khoản", "Cáp quang", "Linh kiện", "Phong tỏa", "Tai nạn").
const VI_LOWERCASE_ONLY_STOP = new Set(
  'anh cần ngày ngay mới cũ tăng giảm vừa sắp thêm mỗi mọi nhằm gồm cùng giữa quanh suốt nhờ khiến giúp'.split(' '),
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

// Pure degree/adverbial modifier syllables rejected from lowercase Vietnamese n-grams
// (eliminates GTX translation idioms "càng tăng", "khẩn cấp", "nghiêm trọng" without blocking "Trí tuệ nhân tạo").
const VI_NON_TOPIC_WORDS = new Set([
  'càng',
  'bối',
  'nghiêm',
  'khẩn',
  'kịp',
  'nhanh',
  'mạnh',
  'rộng',
  'sâu',
]);

// Clause-break boilerplate phrases (safe to split into clause boundaries BEFORE tokenization because they are
// never sub-parts of legitimate compound entities like "Trợ lý AI", "Phần mềm độc hại", "Vi phạm dữ liệu", "Trí tuệ nhân tạo", "Luật An ninh mạng").
const CLAUSE_BREAK_PHRASES = new Set([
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
  'sử dụng',
  'công bố',
  'quy định',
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
  'giọng nói',
  'hình ảnh',
  'âm thanh',
  'màn hình',
  'hiệu quả',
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
  'đào tạo',
  'chiến dịch',
  'làm việc',
  'công việc',
  'công cụ',
  'giao dịch',
  'tiết kiệm',
  'giám sát',
  'trò chơi',
  'đặc vụ',
  'đại lý',
  'chức năng',
  'gián đoạn',
  'cáo buộc',
  'phát hiện',
  'báo cáo',
  'giới thiệu',
  'cải thiện',
  'cài đặt',
]);

// Generic / truncated 2-word candidates rejected ONLY AFTER n-gram extraction so they never slice inside
// real 3-4 word compounds ("Trợ lý AI", "Khung pháp lý AI", "Phần mềm độc hại", "Vi phạm dữ liệu", "Trí tuệ nhân tạo", "Luật An ninh mạng", "Xuất nhập khẩu").
const POST_ONLY_STOP_PHRASES = new Set([
  'phần mềm',
  'trợ lý',
  'pháp lý',
  'khung pháp',
  'lý ai',
  'độc hại',
  'vi phạm',
  'dữ liệu',
  'trung tâm',
  'cơ sở',
  'bảo vệ',
  'rò rỉ',
  'trí tuệ',
  'nhân tạo',
  'sở hữu',
  'ninh mạng',
  'an ninh',
  'luật an',
  'dự luật',
  'an toàn',
  'thông tin',
  'xuất nhập',
  'nước ngoài',
  'cán bộ',
  'tích cực',
  'tiêu cực',
  'cá nhân',
  'nguyên nhân',
  'nhân sự',
  'chú ý',
  'đồng ý',
  'lưu ý',
  'ý kiến',
  'mối đe',
  'khu vực',
]);

const STOP_PHRASES = new Set([...CLAUSE_BREAK_PHRASES, ...POST_ONLY_STOP_PHRASES]);

const VN_PROPER_PLACES = new Map<string, string>([
  ['việt nam', 'Việt Nam'],
  ['đông nam á', 'Đông Nam Á'],
  ['đà nẵng', 'Đà Nẵng'],
  ['hà nội', 'Hà Nội'],
  ['hải phòng', 'Hải Phòng'],
  ['cần thơ', 'Cần Thơ'],
  ['tp.hcm', 'TP.HCM'],
  ['tp. hcm', 'TP.HCM'],
  ['tp hcm', 'TP.HCM'],
  ['tphcm', 'TP.HCM'],
  ['hồ chí minh', 'Hồ Chí Minh'],
  ['tp. hồ chí minh', 'TP. Hồ Chí Minh'],
  ['tp.hồ chí minh', 'TP. Hồ Chí Minh'],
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
const escapeRegExp = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
const CLAUSE_BREAK_RE = new RegExp(
  `(?<![\\p{L}\\p{N}])(?:${[...CLAUSE_BREAK_PHRASES].map(escapeRegExp).join('|')})(?![\\p{L}\\p{N}])`,
  'giu',
);
const MAX_PHRASE_WORDS = 4;
const MAX_PROPER_PHRASE_WORDS = 5;
const capitalize = (s: string) => (s ? s[0].toUpperCase() + s.slice(1) : s);

// Compound tech & security identifiers extracted intact BEFORE punctuation splitting (so ASP.NET never splits into "NET", and "GPT-4o." drops trailing period).
const TECH_COMPOUND_RE =
  /(?<![\p{L}\p{N}])(?:ASP\.NET|\.NET(?:\s*\d+)?|Next\.js|Node\.js|Nuxt\.js|Vue\.js|Zero-day|0-day|Wi-Fi\s*\d+|GPT-\d(?:[A-Za-z0-9.-]*[A-Za-z0-9])?|APT\d{1,3}|UNC\d{3,5})(?![\p{L}\p{N}])/giu;

const TECH_COMPOUND_KEY_RE =
  /^(?:asp\.net|\.net(?:\s*\d+)?|next\.js|node\.js|nuxt\.js|vue\.js|zero-day|0-day|wi-fi\s*\d+|gpt-\d[a-z0-9.-]*)$/i;

const TP_HCM_ABBREV_RE =
  /(?<![\p{L}\p{N}])(?:TP\.?\s*Hồ\s+Chí\s+Minh|TP\.\s*HCM|TP\s+HCM|TPHCM)(?![\p{L}\p{N}])/giu;

const ASIA_PACIFIC_HYPHEN_RE =
  /(?<![\p{L}\p{N}])[Cc]hâu\s+Á\s*[-–—]\s*Thái\s+Bình\s+Dương(?![\p{L}\p{N}])/gu;

// Leader title + optional country/institution immediately preceding a person's proper name
// ("Tổng thống Mỹ Donald Trump" -> separates "Mỹ" | "Donald Trump" so "Mỹ Donald Trump" never forms).
const LEADER_TITLE_BEFORE_PERSON_RE =
  /(?<![\p{L}\p{N}])(?:[Pp]hó\s+)?(?:[Tt]ổng\s+thống|[Tt]hủ\s+tướng|[Bb]ộ\s+trưởng(?:\s+(?:Quốc\s+phòng|Ngoại\s+giao|Tài\s+chính|Thương\s+mại|Công\s+Thương|Công\s+an|Tư\s+pháp))?|[Nn]goại\s+trưởng|[Cc]hủ\s+tịch|[Tt]ổng\s+[Bb]í\s+thư|[Tt]hống\s+đốc)(?:\s+(Chính\s+phủ|Quốc\s+hội|nước|Mỹ|Hoa\s+Kỳ|Nga|Pháp|Đức|Anh|Ý|Nhật(?:\s+Bản)?|Hàn\s+Quốc|Triều\s+Tiên|Trung\s+Quốc|Đài\s+Loan|Ấn\s+Độ|Ukraine|Israel|Iran|Thổ\s+Nhĩ\s+Kỳ|Canada|Australia|Úc|Indonesia|Thái\s+Lan|Philippines|Malaysia|Singapore|Fed))?\s+(?=(\p{Lu}\p{L}+(?:\s+\p{Lu}\p{L}+)+|\p{Lu}[A-Za-z]{2,}(?![\p{L}])))/gu;

// Structured Vietnamese legal document references ("Nghị quyết số 57-NQ/TW" -> "Nghị quyết 57").
const LEGAL_CODE_RE =
  /(?<![\p{L}\p{N}])(Nghị\s+quyết|Nghị\s+định|Thông\s+tư|Chỉ\s+thị|Quyết\s+định)\s+(?:số\s+)?(\d{1,4})(?:[-/][\p{L}\p{N}/-]+)?(?![\p{L}\p{N}])/giu;

// Geographic / institutional prefixes followed by a capitalized proper name ("eo biển Hormuz" -> "Eo biển Hormuz", "Vương quốc Anh" -> "Vương quốc Anh").
// Note: omit the `i` flag so `\p{Lu}` strictly matches uppercase proper-name initials rather than swallowing lowercase verbs after the name.
const PREFIXED_ENTITY_RE =
  /(?<![\p{L}\p{N}])([Ee]o\s+biển|[Vv]ịnh|[Kk]ênh\s+đào|[Bb]án\s+đảo|[Qq]uần\s+đảo|[Vv]ương\s+quốc|[Ll]iên\s+minh|[Ll]iên\s+bang)\s+((?:Nhà\s+nước|châu\s+Âu|\p{Lu}\p{L}*(?:\s+\p{Lu}\p{L}*){0,2}))(?![\p{L}\p{N}])/gu;

const FIXED_INSTITUTION_RE =
  /(?<![\p{L}\p{N}])([Nn]gân\s+hàng\s+Nhà\s+nước|[Ll]iên\s+[Hh]ợp\s+[Qq]uốc|[Ll]ầu\s+[Nn]ăm\s+[Gg]óc|[Nn]hà\s+[Tt]rắng|[Tt]ổng\s+thống\s+(?:Mỹ|Nga|Pháp|Hàn\s+Quốc|Ukraine)|[Tt]hủ\s+tướng\s+(?:Chính\s+phủ|Anh|Nhật(?:\s+Bản)?|Ấn\s+Độ))(?![\p{L}\p{N}])/gu;

const TREND_UPPER_ACRONYM_RE = /^(?:u\d{2}|ai|fdi|gdp|cpi|sjc|pnj|evn|aff|asean|vff|ubnd|nhnn)$/i;

const SUBSTRING_PROPER_PLACES: ReadonlyArray<[RegExp, string]> = [...VN_PROPER_PLACES.entries()]
  .filter(([k]) => k !== 'hòa bình')
  .sort((a, b) => b[0].length - a[0].length)
  .map(([k, canonical]) => [
    new RegExp(`(?<![\\p{L}\\p{N}])${escapeRegExp(k).replace(/\s+/g, '\\s+')}(?![\\p{L}\\p{N}])`, 'giu'),
    canonical,
  ]);

function normalizeTopicFusionKey(raw: string): string {
  const clean = raw.normalize('NFC').trim().replace(/\s+/g, ' ').toLowerCase();
  if (/^tp\.?\s*hcm$/.test(clean)) return 'tp.hcm';
  if (/^tp\.?\s*hồ\s+chí\s+minh$/.test(clean)) return 'tp. hồ chí minh';
  return clean;
}

function formatTrendQuery(rawTerm: string, keptFormByKey: ReadonlyMap<string, string>): string {
  const lowTerm = rawTerm.toLowerCase();
  const exactPlace = VN_PROPER_PLACES.get(lowTerm);
  if (exactPlace) return exactPlace;

  const corpusForm = keptFormByKey.get(normalizeTopicFusionKey(lowTerm));
  if (corpusForm && corpusForm !== corpusForm.toLowerCase()) {
    return capitalize(corpusForm);
  }

  let formatted = rawTerm === lowTerm ? capitalize(rawTerm) : rawTerm;
  formatted = formatted
    .split(' ')
    .map((tok, idx) => {
      if (TREND_UPPER_ACRONYM_RE.test(tok)) return tok.toUpperCase();
      return idx === 0 ? capitalize(tok) : tok;
    })
    .join(' ');

  for (const [re, canonical] of SUBSTRING_PROPER_PLACES) {
    formatted = formatted.replace(re, canonical);
  }
  return formatted;
}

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

  for (const m of clean.matchAll(TP_HCM_ABBREV_RE)) {
    if (/hồ\s+chí\s+minh/iu.test(m[0])) {
      out.push({ key: 'tp. hồ chí minh', form: 'TP. Hồ Chí Minh', properEntity: true });
    } else {
      out.push({ key: 'tp.hcm', form: 'TP.HCM', properEntity: true });
    }
  }
  clean = clean.replace(TP_HCM_ABBREV_RE, ' | ');

  clean = clean.replace(ASIA_PACIFIC_HYPHEN_RE, 'Châu Á Thái Bình Dương');

  for (const m of clean.matchAll(LEGAL_CODE_RE)) {
    const kindLabel = capitalize(m[1].replace(/\s+/g, ' ').toLowerCase());
    const num = m[2];
    const form = `${kindLabel} ${num}`;
    out.push({ key: form.toLowerCase(), form, properEntity: true });
  }
  clean = clean.replace(LEGAL_CODE_RE, ' | ');

  // Separate leader titles (+ optional country/body) from a following person's proper name
  // so "Tổng thống Mỹ Donald Trump" extracts "Donald Trump" instead of "Mỹ Donald Trump".
  clean = clean.replace(
    LEADER_TITLE_BEFORE_PERSON_RE,
    (full, country: string | undefined, personPeek: string) => {
      if (!personPeek.includes(' ') && VI_ASCII_SYLLABLE_RE.test(personPeek)) {
        return full;
      }
      if (country && !/^(?:Chính\s+phủ|Quốc\s+hội|nước)$/iu.test(country)) {
        return ` | ${country} | `;
      }
      return ' | ';
    },
  );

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

  // Replace pure clause-break boilerplate phrases with clause boundaries without slicing inside compound nouns.
  const split = clean.replace(CLAUSE_BREAK_RE, ' | ');
  for (const clause of split.split(/[.,;:!?()[\]"“”‘’|–—/]+|\s-\s/)) {
    // Keep 1-char tokens during windowing so preposition "ở" acts as a strict stopword boundary
    // and capitalized 1-char Vietnamese syllables ("Á" in "Đông Nam Á", "Châu Á Thái Bình Dương", "Ý") stay intact.
    const tokens = clause.split(/\s+/).filter((t) => /^\p{L}+(?:-\p{L}+)*$/u.test(t));

    const isStrictStop = (t: string) => {
      const lowTok = t.toLowerCase();
      if ((t === 'a' || t === 'i') && !isUpper(t[0])) return true;
      return VI_STRICT_STOP.has(lowTok) || EN_STOP.has(lowTok) || ASCII_UNIT_STOP.has(lowTok);
    };
    const isUnigramStop = (t: string) => isStrictStop(t) || VI_LOWERCASE_ONLY_STOP.has(t.toLowerCase());

    for (let i = 0; i < tokens.length; i += 1) {
      const raw = tokens[i];
      const low = raw.toLowerCase();

      if (raw.length >= 2 && !isUnigramStop(raw) && isAsciiLetters(raw)) {
        const allCaps = raw.length >= 2 && raw === raw.toUpperCase();
        const camel = hasInnerUpper(raw);
        const named = isUpper(raw[0]);
        const foreignBrandInVi =
          named && raw.length >= 3 && (allCaps || camel || !VI_ASCII_SYLLABLE_RE.test(raw));
        const ok = isVi ? foreignBrandInVi : allCaps || camel || raw.length >= 4;
        if (ok) out.push({ key: low, form: raw, properEntity: isUpper(raw[0]) });
      }

      // Phrases of 2..4 words (up to 5 when all words are capitalized proper names like "Châu Á Thái Bình Dương").
      for (let n = 2; n <= MAX_PROPER_PHRASE_WORDS && i + n <= tokens.length; n += 1) {
        const words = tokens.slice(i, i + n);
        if (words.some(isStrictStop)) break;

        // Lowercase-only stops ("anh", "cần", "ngày", "mới", "tăng", "giảm") break the phrase ONLY when not capitalized as proper names.
        const hasLowerStop = words.some((w, idx) => {
          const wLow = w.toLowerCase();
          if (!VI_LOWERCASE_ONLY_STOP.has(wLow)) return false;
          if (!isUpper(w[0])) return true;
          // At clause start (i === 0, idx === 0), require the next word to also be capitalized ("Cần Thơ").
          if (i === 0 && idx === 0 && !isUpper(words[1][0])) return true;
          return false;
        });
        if (hasLowerStop) break;

        const allNamed = words.every((w) => isUpper(w[0]));
        if (n > MAX_PHRASE_WORDS && !allNamed) continue;

        const key = words.map((w) => w.toLowerCase()).join(' ');
        if (key.length < 2 || STOP_PHRASES.has(key)) continue;

        const hasAnyTailUpper = words.slice(1).some((w) => isUpper(w[0]));
        const startsWithForeignProper =
          hasInnerUpper(words[0]) ||
          (isAsciiLetters(words[0]) && isUpper(words[0][0]) && !VI_ASCII_SYLLABLE_RE.test(words[0]));
        // Require the final word of a mixed-case phrase to be the proper noun ("eo biển Hormuz", "trợ lý AI"),
        // never allowing a dangling lowercase verb after a proper noun ("ClickFix nhắm").
        const endsWithProper = isUpper(words[words.length - 1][0]) && hasAnyTailUpper;
        // Vietnamese statutory law titles capitalize only the first syllable after "Luật" / "Bộ luật" ("Luật An ninh mạng").
        const lawHeadIdx =
          words[0].toLowerCase() === 'luật'
            ? 1
            : words.length >= 3 && words[0].toLowerCase() === 'bộ' && words[1].toLowerCase() === 'luật'
              ? 2
              : -1;
        const isViLawTitle =
          isVi &&
          lawHeadIdx > 0 &&
          words.length > lawHeadIdx &&
          isUpper(words[lawHeadIdx][0]) &&
          words.slice(lawHeadIdx + 1).every((w) => !isUpper(w[0])) &&
          VI_TONE_RE.test(key);

        if (allNamed) {
          out.push({ key, form: words.join(' '), properEntity: true });
        } else if (isViLawTitle) {
          out.push({ key, form: [capitalize(words[0].toLowerCase()), ...words.slice(1)].join(' '), properEntity: true });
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
  return out.filter((c) => c.key.length >= 2 && !STOP_PHRASES.has(c.key));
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

/**
 * Calibrates 6h velocity surge (`🔥`) against the corpus-wide 6h share so `<6h`-heavy live buffers
 * (`corpus6hShare >= 0.75`) only light `🔥` on top high-velocity multi-outlet clusters (~25% cap).
 */
function selectSurgingIndices(
  items: ReadonlyArray<{ recent6h: number; total: number; sources: number; tieScore: number }>,
  corpus6hDocs: number,
  corpusTotalDocs: number,
): Set<number> {
  const result = new Set<number>();
  if (items.length === 0) return result;
  const corpus6hShare = corpusTotalDocs > 0 ? corpus6hDocs / corpusTotalDocs : 0;

  if (corpus6hShare >= 0.75) {
    const minRecent6h = Math.max(4, Math.min(8, Math.ceil(corpus6hDocs * 0.02)));
    const minShare = Math.max(0.75, corpus6hShare - 0.05);
    const eligible = items
      .map((it, idx) => {
        const share = it.total > 0 ? it.recent6h / it.total : 0;
        const velocity = it.recent6h * (1 + 0.25 * it.sources) * share;
        return { idx, it, share, velocity };
      })
      .filter(({ it, share }) => it.recent6h >= minRecent6h && it.sources >= 3 && share >= minShare)
      .sort((a, b) => b.velocity - a.velocity || b.it.tieScore - a.it.tieScore);

    const maxSurging = items.length >= 4 ? Math.max(1, Math.floor(items.length * 0.25)) : 1;
    for (const e of eligible.slice(0, maxSurging)) {
      result.add(e.idx);
    }
    return result;
  }

  const minShare = Math.max(0.6, corpus6hShare + 0.1);
  items.forEach((it, idx) => {
    const share = it.total > 0 ? it.recent6h / it.total : 0;
    if (it.recent6h >= 3 && it.sources >= 2 && share >= minShare) {
      result.add(idx);
    }
  });
  return result;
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
  let todayRecent6hCount = 0;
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
    if (isRecent6h) todayRecent6hCount += 1;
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

  const isCveKey = (key: string) => /^cve-\d{4}-/i.test(key);
  const isTechCompoundKey = (key: string) => TECH_COMPOUND_KEY_RE.test(key);
  const anchorRank = (form: string, key: string): number => {
    if (
      isCveKey(key) ||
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
      const recent6h = s.recent6hDocIds.size;
      const recentRatio = docCount > 0 ? recent6h / docCount : 0;
      const velocityBoost = 1 + 0.35 * recentRatio;
      return {
        key,
        docIds: s.docIds,
        recent6h,
        docs: docCount,
        sources: s.outlets.size,
        baseCount,
        lift,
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

  // C-Value subsumption:
  // - Proper entities (both 1-word "Ukraine"/"Nvidia" AND 2-word "Biển Đông"/"Trung Quốc"/"Việt Nam"/"Đài Loan")
  //   can ONLY be covered by true longer proper entities (`u.properEntity`), never by modifier phrases ("Căng thẳng Biển Đông").
  // - Multi-word proper entities and high-doc parent topics ("Giá vàng") are only subsumed when a SINGLE longer phrase
  //   covers all of their occurrences, preventing modifier unions ("Giá vàng SJC" + "Giá vàng thế giới") from deleting the parent.
  const kept: typeof scored = [];
  for (const t of scored) {
    const paddedT = ` ${t.key} `;
    const isSingleWord = !t.key.includes(' ');
    const isProper = t.properEntity && anchorRank(t.form, t.key) >= 1;
    const coveredDocs = new Set<number>();
    let maxSingleCover = 0;
    for (const u of scored) {
      if (u === t || u.key.length <= t.key.length) continue;
      if (isProper && !u.properEntity) continue;
      if (` ${u.key} `.includes(paddedT)) {
        let singleCover = 0;
        for (const id of u.docIds) {
          if (t.docIds.has(id)) {
            coveredDocs.add(id);
            singleCover += 1;
          }
        }
        if (singleCover > maxSingleCover) maxSingleCover = singleCover;
      }
    }
    const independentDocs = t.docs - coveredDocs.size;
    let subsumed: boolean;
    if (!isSingleWord) {
      subsumed = isProper || t.docs >= 3 ? maxSingleCover >= t.docs : maxSingleCover >= t.docs * 0.8;
    } else {
      subsumed = coveredDocs.size >= t.docs * 0.8 || (coveredDocs.size > 0 && independentDocs < 2);
    }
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
    emittedTermKeys?: ReadonlySet<string>,
  ): { label: string; key: string; sharedDocs: number } | undefined => {
    const minCoDocs = Math.max(2, Math.ceil(t.docs * 0.6));
    const tTokens = new Set(t.key.split(/\s+/));
    let bestFacet: (typeof kept)[number] | undefined;
    let bestCo = 0;
    let bestFresh = -1;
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
        const isFresh = emittedTermKeys?.has(f.key) ? 0 : 1;
        if (
          co > bestCo ||
          (co === bestCo && isFresh > bestFresh) ||
          (co === bestCo && isFresh === bestFresh && (!bestFacet || f.score > bestFacet.score))
        ) {
          bestCo = co;
          bestFresh = isFresh;
          bestFacet = f;
        }
      }
    }
    return bestFacet ? { label: capitalize(bestFacet.form), key: bestFacet.key, sharedDocs: bestCo } : undefined;
  };

  // Fuse & deduplicate overlapping story-cluster chips:
  // 1) Never absorb `CVE-\d{4}-\d+` (`rank === 2`) or technical hyphenated/dotted tokens (`asp.net`, `gpt-4o`)
  //    as a mere `context` subtitle under a broader non-CVE org like `"Microsoft"`.
  // 2) Suppress redundant lower-ranked duplicate chips from an already-emitted story cluster when `overlap / t.docs >= 0.75`
  //    and `< 2` independent articles exist outside the emitted chip.
  // 3) Never allow symmetric [A · B] + [B · A] mirror labels even when B has >= 2 independent stories.
  const absorbedKeys = new Set<string>();
  const fusedPool: Array<(typeof kept)[number] & { contextLabel?: string; contextKey?: string }> = [];
  for (const t of kept) {
    if (absorbedKeys.has(t.key)) continue;

    const tRank = anchorRank(t.form, t.key);
    const tIsMultiWordProper = tRank >= 1 && t.key.includes(' ');
    const tIsProtectedTech = isTechCompoundKey(t.key);

    // Block symmetric mirror context (`[A · B]` + `[B · A]`) and avoid repeating a context label already shown on a co-extensive chip.
    const mirrorBlocked = new Set<string>();
    for (const prev of fusedPool) {
      if (prev.contextKey === t.key) mirrorBlocked.add(prev.key);
      if (prev.contextKey) {
        let overlap = 0;
        for (const id of t.docIds) {
          if (prev.docIds.has(id)) overlap += 1;
        }
        if (t.docs > 0 && overlap / t.docs >= 0.75) {
          mirrorBlocked.add(prev.contextKey);
        }
      }
    }

    const emittedTermKeys = new Set(fusedPool.map((prev) => prev.key));
    const facet = findStoryContext(t, mirrorBlocked, emittedTermKeys);

    const coveredByEmitted =
      tRank < 2 &&
      !tIsMultiWordProper &&
      fusedPool.some((prev) => {
        const prevIsCve = isCveKey(prev.key);
        if (tIsProtectedTech && !prevIsCve) return false;
        let overlap = 0;
        for (const id of t.docIds) {
          if (prev.docIds.has(id)) overlap += 1;
        }
        if (!(t.docs > 0 && overlap / t.docs >= 0.75 && t.docs - overlap < 2)) {
          return false;
        }
        // Ensure `prev` and `t` belong to the same story cluster (rather than `prev` being a broad 60-doc umbrella across 30 unrelated 2-doc stories)
        const sameStoryCluster =
          (prev.docs > 0 && overlap / prev.docs >= 0.5) ||
          prev.contextKey === t.key ||
          (tRank === 0 && facet?.key === prev.key);
        return sameStoryCluster;
      });
    if (coveredByEmitted) {
      absorbedKeys.add(t.key);
      continue;
    }
    if (facet) {
      const targetEntry = kept.find((k) => k.key === facet.key);
      if (targetEntry && !absorbedKeys.has(targetEntry.key) && targetEntry.docs <= t.docs) {
        const targetRank = anchorRank(targetEntry.form, targetEntry.key);
        const isMultiWordProper = targetRank >= 1 && targetEntry.key.includes(' ');
        const isProtectedAnchorOrTech =
          targetRank >= 2 || (isTechCompoundKey(targetEntry.key) && !isCveKey(t.key));
        if (!isMultiWordProper && !isProtectedAnchorOrTech) {
          let overlap = 0;
          for (const id of targetEntry.docIds) {
            if (t.docIds.has(id)) overlap += 1;
          }
          if (targetEntry.docs > 0 && overlap / targetEntry.docs >= 0.75 && targetEntry.docs - overlap < 2) {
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

  const maxScore = fusedPool[0]?.score ?? 0;
  const minScore = fusedPool.at(-1)?.score ?? 0;
  const slicedNewsPool = fusedPool.slice(0, limit);
  const surgingNewsIndices = selectSurgingIndices(
    slicedNewsPool.map((t) => ({
      recent6h: t.recent6h,
      total: t.docs,
      sources: t.sources,
      tieScore: t.score,
    })),
    todayRecent6hCount,
    todayDocsList.length,
  );

  const newsWords: CloudWord[] = slicedNewsPool.map((t, idx) => {
    const leadHeadline = findLeadHeadline(t.docIds);
    return {
      term: capitalize(t.form),
      docs: t.docs,
      sources: t.sources,
      weight: maxScore > minScore ? 0.25 + 0.75 * ((t.score - minScore) / (maxScore - minScore)) : 0.6,
      kind: t.kind,
      ...(t.contextLabel ? { context: t.contextLabel } : {}),
      ...(surgingNewsIndices.has(idx) ? { surging: true } : {}),
      ...(leadHeadline ? { leadHeadline } : {}),
    };
  });

  const newsWordByFusionKey = new Map<string, CloudWord>();
  for (const nw of newsWords) {
    newsWordByFusionKey.set(normalizeTopicFusionKey(nw.term), nw);
  }

  const keptFormByKey = new Map(kept.map((k) => [normalizeTopicFusionKey(k.key), k.form]));
  const trendWords: CloudWord[] = [];
  const seenTrendKeys = new Set<string>();
  const maxLog = Math.log10(Math.max(1, ...trends.map((t) => t.trafficScore)) + 1);
  for (const t of trends) {
    const rawTerm = t.query.trim().replace(/\s+/g, ' ');
    if (!rawTerm) continue;
    const term = formatTrendQuery(rawTerm, keptFormByKey);
    const fusionKey = normalizeTopicFusionKey(term);
    if (seenTrendKeys.has(fusionKey)) continue;
    seenTrendKeys.add(fusionKey);

    const ratio = maxLog > 0 ? Math.log10(Math.max(0, t.trafficScore) + 1) / maxLog : 1;
    const trendWeight = 0.35 + 0.35 * ratio;
    const existingNewsCluster = newsWordByFusionKey.get(fusionKey);
    if (existingNewsCluster) {
      // Preserve rich news cluster (`docs`, `sources`, `context`, `surging`, `leadHeadline`, `kind`) and merge max weight
      existingNewsCluster.weight = Math.max(existingNewsCluster.weight, trendWeight);
      continue;
    }
    trendWords.push({ term, docs: 0, sources: 0, weight: trendWeight, kind: 'trend' });
  }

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

const TP_HCM_TERM_RE = /(?<![\p{L}\p{N}])TP\.?\s*HCM(?![\p{L}\p{N}])/giu;
const TP_HO_CHI_MINH_TERM_RE = /(?<![\p{L}\p{N}])TP\.?\s*Hồ\s+Chí\s+Minh(?![\p{L}\p{N}])/giu;

function buildFoldedTermMatcher(term: string): (hay: string) => boolean {
  if (TP_HO_CHI_MINH_TERM_RE.test(term)) {
    TP_HO_CHI_MINH_TERM_RE.lastIndex = 0;
    const variants = [
      term.replace(TP_HO_CHI_MINH_TERM_RE, 'TP. Hồ Chí Minh'),
      term.replace(TP_HO_CHI_MINH_TERM_RE, 'TP.Hồ Chí Minh'),
      term.replace(TP_HO_CHI_MINH_TERM_RE, 'TP Hồ Chí Minh'),
      term.replace(TP_HO_CHI_MINH_TERM_RE, 'Thành phố Hồ Chí Minh'),
    ];
    const matchers = variants.map((v) => createSearchMatcher(v, { wholeWord: true }));
    return (hay: string) => matchers.some((fn) => fn(hay));
  }
  if (TP_HCM_TERM_RE.test(term)) {
    TP_HCM_TERM_RE.lastIndex = 0;
    const variants = [
      term.replace(TP_HCM_TERM_RE, 'TP.HCM'),
      term.replace(TP_HCM_TERM_RE, 'TP. HCM'),
      term.replace(TP_HCM_TERM_RE, 'TP HCM'),
      term.replace(TP_HCM_TERM_RE, 'TPHCM'),
    ];
    const matchers = variants.map((v) => createSearchMatcher(v, { wholeWord: true }));
    return (hay: string) => matchers.some((fn) => fn(hay));
  }
  return createSearchMatcher(term, { wholeWord: true });
}

function buildExactViPattern(term: string): RegExp {
  const escaped = escapeRegExp(term.normalize('NFC'))
    .replace(/\s+/g, '\\s+')
    .replace(/TP\\\.?(?:\\s\+)?Hồ\\s\+Chí\\s\+Minh/giu, '(?:TP\\.?\\s*Hồ\\s+Chí\\s+Minh|Thành\\s+phố\\s+Hồ\\s+Chí\\s+Minh)')
    .replace(/TP\\\.?(?:\\s\+)?HCM/giu, 'TP\\.?\\s*HCM')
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
  const allRecentDocs = [...lists.news, ...lists.tech, ...lists.policy];
  const allRecent6hCount = allRecentDocs.filter((d) => now - d.publishedAt <= SURGE_WINDOW_MS).length;

  const pending: Array<{
    word: Omit<ResolvedCloudWord, 'surging'>;
    recent6h: number;
  }> = [];

  for (const w of words) {
    const foldedMatcher = buildFoldedTermMatcher(w.term);
    const hasTpAbbrev = /\btp\.?\s*(?:hcm|hồ\s+chí\s+minh)\b/iu.test(w.term);
    // Enforce exact NFC diacritic matching on all document-extracted terms (and accented Trend queries)
    // so toneless or accented terms ("Trung", "Ba Lan", "Chế độ") never count tone-different Vietnamese words.
    const exactViRe =
      w.kind !== 'trend' || VI_TONE_RE.test(w.term) || hasTpAbbrev ? buildExactViPattern(w.term) : null;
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

    const { surging: _oldSurging, leadHeadline: _oldLead, ...rest } = w;
    pending.push({
      recent6h,
      word: {
        ...rest,
        kind: w.kind === 'trend' ? 'trend' : target,
        docs: found.length,
        sources,
        target,
        ...(targetHeadline ? { leadHeadline: targetHeadline } : {}),
      },
    });
  }

  const surgingIndices = selectSurgingIndices(
    pending.map((p) => ({
      recent6h: p.recent6h,
      total: p.word.docs,
      sources: p.word.sources,
      tieScore: p.word.weight,
    })),
    allRecent6hCount,
    allRecentDocs.length,
  );

  return pending.map((p, idx) => ({
    ...p.word,
    ...(surgingIndices.has(idx) ? { surging: true } : {}),
  }));
}
