export const VANBAN_CHINHPHU_LIST_URL = 'https://vanban.chinhphu.vn/he-thong-van-ban?classid=1&mode=1';
export const CHINHPHU_DRAFTS_URL = 'https://chinhphu.vn/du-thao-vbqppl';
export const MST_VANBAN_LIST_URL = 'https://mst.gov.vn/van-ban-phap-luat.htm';
export const NCA_VN_POLICY_JSON_URL =
  'https://www.nca.org.vn/statics/hoat-dong/du-thao-luat/vi/index.json';

export interface LegalRssFeedDef {
  name: string;
  url: string;
  maxItems: number;
}

export const VIETNAM_LEGAL_FEEDS: readonly LegalRssFeedDef[] = [
  // 1. Official Government Gazette & Policy Portals
  {
    name: 'Công báo Chính phủ (Văn bản mới)',
    url: 'https://congbao.chinhphu.vn/cac-van-ban-moi-ban-hanh.rss',
    maxItems: 14,
  },
  {
    name: 'Công báo Chính phủ (Số mới đăng)',
    url: 'https://congbao.chinhphu.vn/cac-so-cong-bao-moi-dang.rss',
    maxItems: 8,
  },
  {
    name: 'Xây dựng Chính sách & Pháp luật',
    url: 'https://xaydungchinhsach.chinhphu.vn/chinh-sach-moi.rss',
    maxItems: 10,
  },
  {
    name: 'Cổng Chính sách & Pháp luật (Tin mới)',
    url: 'https://xaydungchinhsach.chinhphu.vn/tin-moi-nhat.rss',
    maxItems: 8,
  },
  {
    name: 'Báo Điện tử Chính phủ (Chính sách)',
    url: 'https://baochinhphu.vn/chinh-sach-va-cuoc-song.rss',
    maxItems: 8,
  },
  {
    name: 'Thư Viện Pháp Luật',
    url: 'https://thuvienphapluat.vn/rss.xml',
    maxItems: 10,
  },
  {
    name: 'LuatVietnam (Văn bản mới)',
    url: 'https://luatvietnam.vn/rss/van-ban-moi.rss',
    maxItems: 18,
  },

  // 2. Official Bộ Khoa học và Công nghệ (mst.gov.vn + Tia Sáng + Chính phủ KH&CN)
  {
    name: 'Bộ Khoa học & Công nghệ (Tiêu điểm CS)',
    url: 'https://mst.gov.vn/rss/tieu-diem-chinh-sach.rss',
    maxItems: 12,
  },
  {
    name: 'Bộ Khoa học & Công nghệ (mst.gov.vn)',
    url: 'https://mst.gov.vn/rss/tin-tuc-su-kien.rss',
    maxItems: 10,
  },
  {
    name: 'Tạp chí Tia Sáng (Bộ KH&CN)',
    url: 'https://tiasang.com.vn/rss/nen-tang-kien-tao.rss',
    maxItems: 8,
  },
  {
    name: 'Báo Chính phủ · Khoa học & Công nghệ',
    url: 'https://baochinhphu.vn/khoa-hoc-cong-nghe.rss',
    maxItems: 8,
  },
  {
    name: 'Xây dựng Chính sách · KH&CN',
    url: 'https://xaydungchinhsach.chinhphu.vn/khoa-hoc-cong-nghe.rss',
    maxItems: 8,
  },
  {
    name: 'Tạp chí An ninh mạng · Hành lang pháp lý',
    url: 'https://tapchianninhmang.vn/rss/hanh-lang-phap-ly.xml',
    maxItems: 8,
  },
  {
    name: 'Google News · Bộ Khoa học & Công nghệ',
    url: 'https://news.google.com/rss/search?q=%22B%E1%BB%99+Khoa+h%E1%BB%8Dc+v%C3%A0+C%C3%B4ng+ngh%E1%BB%87%22+OR+%22TT-BKHCN%22+OR+%22Q%C4%90-BKHCN%22&hl=vi&gl=VN&ceid=VN:vi',
    maxItems: 10,
  },

  // 3. "Bộ tứ Nghị quyết Chiến lược" (Nghị quyết 57, 59, 66, 68) + Nghị định mới
  {
    name: 'Nghị quyết 57 · KHCN & Chuyển đổi số',
    url: 'https://news.google.com/rss/search?q=%22Ngh%E1%BB%8B+quy%E1%BA%BFt+57%22+OR+%2257-NQ%2FTW%22&hl=vi&gl=VN&ceid=VN:vi',
    maxItems: 10,
  },
  {
    name: 'Nghị quyết 59 · Hội nhập quốc tế',
    url: 'https://news.google.com/rss/search?q=%22Ngh%E1%BB%8B+quy%E1%BA%BFt+59%22+OR+%2259-NQ%2FTW%22&hl=vi&gl=VN&ceid=VN:vi',
    maxItems: 9,
  },
  {
    name: 'Nghị quyết 66 · Thể chế & Pháp luật',
    url: 'https://news.google.com/rss/search?q=%22Ngh%E1%BB%8B+quy%E1%BA%BFt+66%22+OR+%2266-NQ%2FTW%22&hl=vi&gl=VN&ceid=VN:vi',
    maxItems: 9,
  },
  {
    name: 'Nghị quyết 68 · Kinh tế tư nhân',
    url: 'https://news.google.com/rss/search?q=%22Ngh%E1%BB%8B+quy%E1%BA%BFt+68%22+OR+%2268-NQ%2FTW%22&hl=vi&gl=VN&ceid=VN:vi',
    maxItems: 10,
  },
  {
    name: 'Google News · Nghị định & Nghị quyết mới',
    url: 'https://news.google.com/rss/search?q=%22Ngh%E1%BB%8B+%C4%91%E1%BB%8Bnh%22+OR+%22Ngh%E1%BB%8B+quy%E1%BA%BFt%22+Ch%C3%ADnh+ph%E1%BB%A7&hl=vi&gl=VN&ceid=VN:vi',
    maxItems: 8,
  },

  // 4. Effective-Date & Upcoming Compliance Watch ("Sắp có hiệu lực / Có hiệu lực từ...")
  {
    name: 'Hiệu lực thi hành · Chính sách & Văn bản mới áp dụng',
    url: 'https://news.google.com/rss/search?q=(%22ch%C3%ADnh+s%C3%A1ch+m%E1%BB%9Bi+c%C3%B3+hi%E1%BB%87u+l%E1%BB%B1c%22+OR+%22c%C3%B3+hi%E1%BB%87u+l%E1%BB%B1c+t%E1%BB%AB+ng%C3%A0y%22+OR+%22c%C3%B3+hi%E1%BB%87u+l%E1%BB%B1c+t%E1%BB%AB+th%C3%A1ng%22)+(Lu%E1%BA%ADt+OR+%22Ngh%E1%BB%8B+%C4%91%E1%BB%8Bnh%22+OR+%22Th%C3%B4ng+t%C6%B0%22)&hl=vi&gl=VN&ceid=VN:vi',
    maxItems: 12,
  },
  {
    name: 'Hiệu lực thi hành · Thuế · Đấu thầu · Dữ liệu & ATTT',
    url: 'https://news.google.com/rss/search?q=(%22c%C3%B3+hi%E1%BB%87u+l%E1%BB%B1c+t%E1%BB%AB%22+OR+%22s%E1%BA%AFp+c%C3%B3+hi%E1%BB%87u+l%E1%BB%B1c%22)+(%22thu%E1%BA%BF%22+OR+%22%C4%91%E1%BA%A5u+th%E1%BA%A7u%22+OR+%22ch%E1%BB%A9ng+kho%C3%A1n%22+OR+%22d%E1%BB%AF+li%E1%BB%87u%22+OR+%22an+to%C3%A0n+th%C3%B4ng+tin%22+OR+%22doanh+nghi%E1%BB%87p%22)&hl=vi&gl=VN&ceid=VN:vi',
    maxItems: 10,
  },

  // 5. Legislative & Sectoral Policy Organs (Quốc hội, Bộ Tài chính, Kiểm toán NN, NHNN, Đấu thầu, Công Thương)
  {
    name: 'Đại biểu Nhân dân · Quốc hội & Dự thảo Luật',
    url: 'https://news.google.com/rss/search?q=site:daibieunhandan.vn+(%22Qu%E1%BB%91c+h%E1%BB%99i%22+OR+%22d%E1%BB%B1+th%E1%BA%A3o+Lu%E1%BA%ADt%22+OR+%22Ngh%E1%BB%8B+quy%E1%BA%BFt%22)+when:7d&hl=vi&gl=VN&ceid=VN:vi',
    maxItems: 8,
  },
  {
    name: 'Thời báo Tài chính VN · Thuế & Hải quan (Bộ Tài chính)',
    url: 'https://news.google.com/rss/search?q=site:thoibaotaichinhvietnam.vn+(%22Ngh%E1%BB%8B+%C4%91%E1%BB%8Bnh%22+OR+%22Th%C3%B4ng+t%C6%B0%22+OR+%22thu%E1%BA%BF%22+OR+%22h%E1%BA%A3i+quan%22)+when:7d&hl=vi&gl=VN&ceid=VN:vi',
    maxItems: 8,
  },
  {
    name: 'Báo Kiểm toán · Kiểm toán Nhà nước & Ngân sách',
    url: 'https://news.google.com/rss/search?q=site:baokiemtoan.vn+(%22ki%E1%BB%83m+to%C3%A1n%22+OR+%22ng%C3%A2n+s%C3%A1ch%22+OR+%22%C4%91%E1%BA%A7u+t%C6%B0+c%C3%B4ng%22)+when:14d&hl=vi&gl=VN&ceid=VN:vi',
    maxItems: 6,
  },
  {
    name: 'Thời báo Ngân hàng · Chính sách NHNN',
    url: 'https://news.google.com/rss/search?q=site:thoibaonganhang.vn+(%22Th%C3%B4ng+t%C6%B0%22+OR+%22Ngh%E1%BB%8B+%C4%91%E1%BB%8Bnh%22+OR+%22NHNN%22+OR+%22ch%C3%ADnh+s%C3%A1ch%22)+when:7d&hl=vi&gl=VN&ceid=VN:vi',
    maxItems: 8,
  },
  {
    name: 'Báo Đấu Thầu · Quy định & Đầu tư công',
    url: 'https://news.google.com/rss/search?q=site:baodauthau.vn+(%22Ngh%E1%BB%8B+%C4%91%E1%BB%8Bnh%22+OR+%22Th%C3%B4ng+t%C6%B0%22+OR+%22Lu%E1%BA%ADt+%C4%90%E1%BA%A5u+th%E1%BA%A7u%22+OR+%22ch%C3%ADnh+s%C3%A1ch%22)+when:7d&hl=vi&gl=VN&ceid=VN:vi',
    maxItems: 8,
  },
  {
    name: 'Báo Công Thương · Chính sách Thương mại & Năng lượng',
    url: 'https://news.google.com/rss/search?q=site:congthuong.vn+(%22Ngh%E1%BB%8B+%C4%91%E1%BB%8Bnh%22+OR+%22Th%C3%B4ng+t%C6%B0%22+OR+%22B%E1%BB%99+C%C3%B4ng+Th%C6%B0%C6%A1ng%22+OR+%22xu%E1%BA%A5t+nh%E1%BA%ADp+kh%E1%BA%A9u%22)+when:7d&hl=vi&gl=VN&ceid=VN:vi',
    maxItems: 8,
  },
];

export const SECTOR_RULES: ReadonlyArray<{ label: string; pattern: RegExp }> = [
  {
    label: 'Hội nhập Quốc tế trong tình hình mới (NQ 59)',
    pattern: /\b(nghị quyết\s*(?:số\s*)?59\b|59-nq\/tw|hội nhập quốc tế)\b/i,
  },
  {
    label: 'Phát triển Kinh tế tư nhân (NQ 68)',
    pattern: /\b(nghị quyết\s*(?:số\s*)?68\b|68-nq\/tw|kinh tế tư nhân)\b/i,
  },
  {
    label: 'Cải cách Thể chế & Pháp luật (NQ 66)',
    pattern: /\b(nghị quyết\s*(?:số\s*)?66\b|66-nq\/tw|thủ tục hành chính|tổ chức bộ máy|tinh gọn|phân cấp|phân quyền)\b/i,
  },
  {
    label: 'Khoa học - Công nghệ & Đổi mới sáng tạo',
    pattern:
      /\b(khoa học|công nghệ|đổi mới sáng tạo|bán dẫn|trí tuệ nhân tạo|ai\b|nghiên cứu|phóng xạ|hạt nhân|sở hữu trí tuệ|tiêu chuẩn đo lường|nghị quyết\s*(?:số\s*)?57\b|57-nq\/tw|bkhcn)\b/i,
  },
  {
    label: 'Chuyển đổi số · Viễn thông · Dữ liệu',
    pattern: /\b(chuyển đổi số|dữ liệu|viễn thông|tần số|băng tần|mạng|chính phủ số|giao dịch điện tử|căn cước|định danh)\b/i,
  },
  {
    label: 'Tài chính · Thuế · Ngân hàng · Tín dụng',
    pattern: /\b(tài chính|thuế|ngân sách|tín dụng|ngân hàng|lãi suất|chứng khoán|trái phiếu|hải quan|kho bạc|tiền tệ)\b/i,
  },
  {
    label: 'Đất đai · Xây dựng · Nhà ở · Bất động sản',
    pattern: /\b(đất đai|nhà ở|bất động sản|xây dựng|quy hoạch|đô thị|giải phóng mặt bằng)\b/i,
  },
  {
    label: 'Đầu tư công · Hạ tầng · Năng lượng',
    pattern: /\b(đầu tư công|cao tốc|đường sắt|sân bay|điện lực|năng lượng|dầu khí|giao thông|cảng biển)\b/i,
  },
  {
    label: 'Doanh nghiệp · Thương mại · Xuất nhập khẩu',
    pattern: /\b(doanh nghiệp|thương mại|xuất khẩu|nhập khẩu|đầu tư)\b/i,
  },
  {
    label: 'Lao động · Tiền lương · An sinh · Y tế · Giáo dục',
    pattern: /\b(tiền lương|bảo hiểm|lao động|y tế|giáo dục|đào tạo|học phí|người có công|dân tộc thiểu số)\b/i,
  },
];

export const PILLAR_RESOLUTION_CONTEXT: Record<'57' | '59' | '66' | '68', string> = {
  '57': 'Trụ cột Nghị quyết 57-NQ/TW: Đột phá phát triển khoa học, công nghệ, đổi mới sáng tạo & chuyển đổi số quốc gia.',
  '59': 'Trụ cột Nghị quyết 59-NQ/TW: Chủ động, tích cực hội nhập quốc tế sâu rộng trong tình hình mới.',
  '66': 'Trụ cột Nghị quyết 66-NQ/TW: Đổi mới toàn diện công tác xây dựng và thi hành pháp luật kỷ nguyên mới.',
  '68': 'Trụ cột Nghị quyết 68-NQ/TW: Phát triển kinh tế tư nhân trở thành một động lực quan trọng nhất của nền kinh tế.',
};
