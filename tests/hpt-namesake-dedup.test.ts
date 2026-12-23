import { describe, expect, it } from 'vitest';
import { deduplicateHptItems, isCleanHptItem } from '../server/collectors/hpt-company-intel';
import { areSameHptStory, canonicalizeHptUrl, isAuthenticHptMention, isHptSelfSocialPost } from '../server/collectors/hpt/config';
import { parseApifyFacebookPostsJson } from '../server/collectors/hpt/sources';

const now = Date.parse('2026-12-08T00:00:00Z');
const fb = (postText: string, name = 'Nguyen Van A') =>
  parseApifyFacebookPostsJson(
    [{ url: 'https://www.facebook.com/nva/posts/123456789012', postText, author: { name }, timestamp: now - 1000 }],
    now,
  );

describe('HPT namesake: labour export fraud', () => {
  it('rejects the Bắc Ninh company that shares the HPT name', () => {
    expect(isAuthenticHptMention('Giám đốc Công ty HPT công nghệ bị bắt')).toBe(true);
    const title = 'Giám đốc Công ty HPT người phường Tân An, Bắc Ninh lừa đảo xuất khẩu lao động. Ai dính thì liên hệ công an';
    expect(isAuthenticHptMention(title)).toBe(false);
    expect(isAuthenticHptMention('Giám đốc Công ty HPT công nghệ bị bắt', '', 'https://x.vn/giam-doc-hpt-lua-dao-xuat-khau-lao-dong.html')).toBe(false);
  });
});

describe('HPT namesake, self-post and filing dedup rules', () => {
  it.each([
    'HPT TRANS tuyển nhân viên/ thực tập sinh giao nhận hiện trường có lương',
    'Công ty HPT Trans cần giao nhận hàng hoá, dịch vụ công nghệ logistics',
    'Công ty HPT Logistics khai trương kho công nghệ mới',
    'Công ty Cổ phần Đầu tư HPT công bố dự án công nghệ mới',
    'Tập đoàn HPT Land mở bán dự án công nghệ xanh',
    'Công ty xây dựng HPT thi công nhà xưởng công nghệ cao',
    'Hợp tác cùng HPT Travel tổ chức tour công nghệ',
  ])('rejects another company: %s', (text) => {
    expect(isAuthenticHptMention(text)).toBe(false);
    expect(fb(text)).toHaveLength(0);
  });

  it.each(['HPT SOC', 'HPT Hà Nội'])('rejects a post authored by %s', (name) => {
    expect(fb('Công ty Công nghệ Tin học HPT triển khai giải pháp công nghệ', name)).toHaveLength(0);
  });

  it('keeps third-party mentions of the real company', () => {
    expect(fb('Nhà đầu tư HPT chờ Công ty Công nghệ Tin học HPT trả cổ tức')).toHaveLength(1);
    expect(isAuthenticHptMention('Liên danh Viettel - Tin học HPT trúng gói thầu công nghệ')).toBe(true);
  });

  const filing = (title: string, day: number, url: string) => ({
    id: url,
    title,
    url,
    publishedAt: now - day * 86_400_000,
    category: 'exchange_filing' as const,
    badge: 'UBCKNN / HNX',
    source: url,
    sentiment: 'neutral' as const,
  });

  it.each([
    [
      'HPT: Nhận được tài liệu Báo cáo Kết quả phát hành cổ phiếu để trả cổ tức của HPT',
      'HPT: Ủy ban chứng khoán Nhà nước nhận được tài liệu Báo cáo Kết quả phát hành cổ phiếu để trả cổ tức của HPT',
    ],
    [
      'HPT: Điều chỉnh thông tin số lượng chứng khoán đăng ký – mã chứng khoán HPT',
      'HPT: Công văn của VDSC v/v Điều chỉnh thông tin số lượng chứng khoán đăng ký – mã chứng khoán HPT',
    ],
  ])('merges one filing reported by two sources', (a, b) => {
    expect(deduplicateHptItems([filing(a, 1, 'https://cafef.vn/a'), filing(b, 0, 'https://vietstock.vn/b')])).toHaveLength(1);
    // the same wording months apart is a different filing
    expect(deduplicateHptItems([filing(a, 90, 'https://cafef.vn/a'), filing(b, 0, 'https://vietstock.vn/b')])).toHaveLength(2);
  });

  const press = (title: string, day: number, url: string, category: 'it_press_partner' | 'bidding_project') => ({
    ...filing(title, day, url),
    category,
  });

  it('merges two CafeF slugs of one article id', () => {
    expect(
      deduplicateHptItems([
        filing('HPT: Nghị quyết Hội đồng quản trị', 0, 'https://cafef.vn/du-lieu/HPT-3030153/hpt-nghi-quyet-hoi-dong-quan-tri.chn'),
        filing('HPT: Nghị quyết HĐQT thông qua việc sửa đổi Điều lệ', 0, 'https://cafef.vn/du-lieu/HPT-3030153/hpt-nghi-quyet-hdqt-thong-qua.chn'),
      ]),
    ).toHaveLength(1);
  });

  it('merges a generic filing title with the specific one from another outlet the same day', () => {
    const generic = filing('HPT: Nghị quyết Hội đồng quản trị', 0, 'https://news.google.com/rss/articles/abc');
    const specific = filing(
      'HPT: Nghị quyết HĐQT thông qua việc sửa đổi Điều lệ và điều chỉnh Giấy chứng nhận Đăng ký doanh nghiệp',
      0,
      'https://cafef.vn/du-lieu/HPT-3030153/hpt-nghi-quyet-hdqt-thong-qua-viec-sua-doi.chn',
    );
    const merged = deduplicateHptItems([generic, specific]);
    expect(merged).toHaveLength(1);
    // the specific headline is the one worth showing
    expect(merged[0].title).toContain('sửa đổi Điều lệ');
    // two days apart is a different filing
    expect(deduplicateHptItems([generic, { ...specific, publishedAt: specific.publishedAt - 2 * 86_400_000 }])).toHaveLength(2);
  });

  it('keeps two specific resolutions on the same day apart', () => {
    const a = filing('HPT: Nghị quyết HĐQT thông qua việc sửa đổi Điều lệ', 0, 'https://cafef.vn/du-lieu/HPT-1/a.chn');
    const b = filing('HPT: Nghị quyết HĐQT thông qua việc bổ nhiệm Tổng giám đốc', 0, 'https://cafef.vn/du-lieu/HPT-2/b.chn');
    expect(deduplicateHptItems([a, b])).toHaveLength(2);
  });

  it('merges a headline that another outlet only extends', () => {
    const short = press('HPT và Saigon Co.op đưa AI vào trải nghiệm mua sắm', 0, 'https://a.vn/1', 'bidding_project');
    const long = press('HPT cùng Saigon Co.op đưa AI vào trải nghiệm mua sắm tại TP.HCM', 0, 'https://b.vn/2', 'it_press_partner');
    expect(deduplicateHptItems([short, long])).toHaveLength(1);
    expect(deduplicateHptItems([short, { ...long, publishedAt: long.publishedAt - 30 * 86_400_000 }])).toHaveLength(2);
  });

  it.each([
    ['Cổ phiếu HPT - BSC', 'https://www.bsc.com.vn/co-phieu/HPT'],
    ['CTCP Dịch vụ Công nghệ Tin học HPT - Hà Nội - HNX', 'https://www.hnx.vn/cophieu-etfs/chi-tiet-chung-khoan-uc-HPT.html'],
    ['Ông Ngô Vi Đồng Chủ tịch HĐQT Công nghệ Tin học HPT', 'https://dauthau.asia/businesslistings/detail/CONG-TY-HPT'],
  ])('rejects a profile page: %s', (title, url) => {
    expect(isCleanHptItem({ ...filing(title, 0, url), source: 'SearXNG' })).toBe(false);
  });

  it('rejects the company D-Day promo reached through a wrapped Facebook link', () => {
    const title = '🎤 KHÁCH MỜI CHIA SẺ VỀ HPT D-DAY 2026 𝐇𝐏𝐓 𝐃-𝐃𝐀𝐘 𝟐𝟎𝟐𝟔 công nghệ thật';
    expect(isCleanHptItem({ ...filing(title, 0, 'https://news.google.com/rss/articles/x'), source: 'Facebook' })).toBe(false);
  });

  it('does not merge a headline into a longer one about a different period', () => {
    const item = (title: string, url: string) => ({ title, url, publishedAt: now, category: 'it_press_partner' });
    const q3 = item('HPT công bố kết quả kinh doanh quý 3 tăng trưởng mạnh doanh thu lợi nhuận', 'https://a.vn/q3');
    const q4 = item('HPT công bố kết quả kinh doanh quý 4 tăng trưởng mạnh doanh thu lợi nhuận nhờ AI', 'https://b.vn/q4');
    const q3Long = item('HPT công bố kết quả kinh doanh quý 3 tăng trưởng mạnh doanh thu lợi nhuận nhờ AI', 'https://c.vn/q3');
    expect(areSameHptStory(q3, q4)).toBe(false);
    expect(areSameHptStory(q3, q3Long)).toBe(true);
  });

  it('merges a generic board-resolution headline into the full filing title of the same day', () => {
    const day = Date.UTC(2026, 10, 27);
    const vietstock = { title: 'HPT: Nghị quyết Hội đồng quản trị', url: 'https://news.google.com/rss/articles/abc', publishedAt: day + 15 * 3_600_000, category: 'it_press_partner' };
    const cafef = { title: 'HPT: Nghị quyết HĐQT thông qua việc sửa đổi Điều lệ và điều chỉnh Giấy chứng nhận Đăng ký doanh nghiệp', url: 'https://cafef.vn/du-lieu/HPT-3030153/a.chn', publishedAt: day, category: 'exchange_filing' };
    expect(areSameHptStory(vietstock, cafef)).toBe(true);
    expect(areSameHptStory(cafef, vietstock)).toBe(true);
  });

  it('keeps a generic headline separate from a different resolution a week later', () => {
    const day = Date.UTC(2026, 10, 27);
    const generic = { title: 'HPT: Nghị quyết Hội đồng quản trị', url: 'https://news.google.com/rss/articles/abc', publishedAt: day, category: 'it_press_partner' };
    const later = { title: 'HPT: Nghị quyết HĐQT thông qua kế hoạch phát hành cổ phiếu', url: 'https://cafef.vn/du-lieu/HPT-3040000/a.chn', publishedAt: day + 7 * 86_400_000, category: 'exchange_filing' };
    expect(areSameHptStory(generic, later)).toBe(false);
  });

  it('treats the s.cafef.vn copy of a filing as the same filing', () => {
    expect(canonicalizeHptUrl('https://s.cafef.vn/du-lieu/HPT-3030153/a.chn')).toBe(
      canonicalizeHptUrl('https://cafef.vn/du-lieu/HPT-3030153/b.chn'),
    );
  });

  it('keeps a partner post about HPT D-Day but drops the wrapped promo', () => {
    const text = 'Proud to speak at HPT D-Day 2026 about zero trust';
    expect(isHptSelfSocialPost('https://www.linkedin.com/posts/partner_activity-123', text, '', 'LinkedIn')).toBe(false);
    expect(isHptSelfSocialPost('https://news.google.com/rss/articles/abc', `${text} - LinkedIn`, '', 'LinkedIn')).toBe(true);
  });

  it('recognises the company page title written in styled letters', () => {
    expect(isHptSelfSocialPost('https://www.facebook.com/watch/?v=123', '𝐇𝐏𝐓 𝐕𝐢𝐞𝐭𝐧𝐚𝐦 𝐂𝐨𝐫𝐩𝐨𝐫𝐚𝐭𝐢𝐨𝐧 - Videos', '', 'Facebook')).toBe(true);
  });
});
