import { describe, expect, it } from 'vitest';
import {
  parseApifyFacebookPostsJson,
  parseApifyLinkedinPostsJson,
} from '../server/collectors/hpt/sources';

const NOW = Date.parse('2026-12-08T12:00:00Z');

describe('Apify HPT social parsers', () => {
  it('keeps authentic third-party Facebook & LinkedIn mentions of HPT', () => {
    const fb = parseApifyFacebookPostsJson(
      [
        {
          url: 'https://www.facebook.com/UIT.Fanpage/posts/1515918327240833',
          postId: '1515918327240833',
          timestamp: NOW - 3_600_000,
          postText:
            'Trường ĐH Công nghệ Thông tin ĐHQG-HCM ký kết hợp tác chiến lược cùng Công ty Cổ phần Dịch vụ Công nghệ Tin học HPT về an toàn thông tin.',
          author: {
            id: '100064555',
            name: 'Trường Đại học Công nghệ Thông tin - ĐHQG TP.HCM',
            profileUrl: 'https://www.facebook.com/UIT.Fanpage',
          },
          isReshare: false,
          sharedPost: null,
        },
      ],
      NOW,
    );
    expect(fb).toHaveLength(1);
    expect(fb[0]).toMatchObject({
      id: 'hpt-apify-fb:1515918327240833',
      badge: 'FACEBOOK · CÔNG KHAI',
      source: 'Facebook · Trường Đại học Công nghệ Thông tin - ĐHQG TP.HCM',
      publishedAt: NOW - 3_600_000,
      url: 'https://www.facebook.com/UIT.Fanpage/posts/1515918327240833',
    });

    const li = parseApifyLinkedinPostsJson(
      [
        {
          id: '7330988768578920448',
          linkedinUrl:
            'https://www.linkedin.com/posts/vnisa-official_cybersecurity-activity-7330988768578920448-AbCd',
          content:
            'Chúc mừng Công nghệ Tin học HPT và trung tâm HSOC đạt giải thưởng Chìa khóa vàng An toàn thông tin Việt Nam.',
          author: {
            universalName: 'vnisa-official',
            publicIdentifier: 'vnisa-official',
            type: 'company',
            name: 'Hiệp hội An toàn thông tin Việt Nam (VNISA)',
            linkedinUrl: 'https://www.linkedin.com/company/vnisa-official',
            website: 'https://vnisa.org.vn',
          },
          postedAt: { timestamp: NOW - 7_200_000, date: '2026-12-08T10:00:00Z' },
        },
      ],
      NOW,
    );
    expect(li).toHaveLength(1);
    expect(li[0]).toMatchObject({
      id: 'hpt-apify-li:7330988768578920448',
      badge: 'LINKEDIN · MẠNG XÃ HỘI',
      source: 'LinkedIn · Hiệp hội An toàn thông tin Việt Nam (VNISA)',
      publishedAt: NOW - 7_200_000,
    });
  });

  it('blocks HPT self-authored posts (even with numeric/activity URLs) and third-party reshares of HPT posts', () => {
    const fb = parseApifyFacebookPostsJson(
      [
        {
          url: 'https://www.facebook.com/1000648123456/posts/pfbid02xyz987',
          postId: 'pfbid02xyz987',
          timestamp: NOW - 1_000_000,
          postText: 'Công nghệ Tin học HPT tiên phong giải pháp bảo mật đám mây Microsoft cho doanh nghiệp.',
          author: {
            id: '1000648123456',
            name: 'HPT Vietnam Corporation',
            profileUrl: 'https://www.facebook.com/profile.php?id=1000648123456',
          },
        },
        {
          url: 'https://www.facebook.com/nguyen.van.a/posts/99887766',
          postId: '99887766',
          timestamp: NOW - 1_000_000,
          postText: 'Bài viết rất hay từ Công nghệ Tin học HPT!',
          author: { id: '999', name: 'Nguyễn Văn A', profileUrl: 'https://www.facebook.com/nguyen.van.a' },
          isReshare: true,
          sharedPost: {
            url: 'https://www.facebook.com/1000648123456/posts/112233',
            postText: 'HPT tổng kết sự kiện công nghệ thường niên.',
            author: { name: 'Công nghệ Tin học HPT', profileUrl: 'https://www.facebook.com/HPTVietnamCorp' },
          },
        },
      ],
      NOW,
    );
    expect(fb).toEqual([]);

    const li = parseApifyLinkedinPostsJson(
      [
        {
          id: '7001',
          linkedinUrl: 'https://www.linkedin.com/posts/activity-7001-xxxx',
          content: 'HPT Cyber Security ra mắt dịch vụ giám sát HSOC thế hệ mới tại Việt Nam.',
          author: {
            universalName: 'hpt-vietnam-corporation',
            name: 'HPT Vietnam Corporation',
            linkedinUrl: 'https://www.linkedin.com/company/1234567',
            website: 'https://hpt.vn',
          },
          postedAt: { timestamp: NOW - 1_000_000 },
        },
        {
          id: '7002',
          linkedinUrl: 'https://www.linkedin.com/posts/partner-person_activity-7002-yyyy',
          content: 'Chia sẻ lại thông tin sự kiện của Công nghệ Tin học HPT.',
          author: { publicIdentifier: 'partner-person', name: 'Trần B' },
          resharedPost: {
            linkedinUrl: 'https://www.linkedin.com/posts/hpt-vietnam-corporation_activity-6999',
            author: { name: 'Life at HPT' },
          },
          postedAt: { timestamp: NOW - 1_000_000 },
        },
      ],
      NOW,
    );
    expect(li).toEqual([]);
  });

  it('handles malformed payloads, recruitment noise, and undated posts safely', () => {
    expect(parseApifyFacebookPostsJson({ error: 'invalid' }, NOW)).toEqual([]);
    expect(parseApifyLinkedinPostsJson(null, NOW)).toEqual([]);

    const undated = parseApifyFacebookPostsJson(
      [
        {
          url: 'https://www.facebook.com/baodautu/posts/556677',
          postId: '556677',
          postText: 'Liên danh Viettel và Công nghệ Tin học HPT trúng gói thầu hạ tầng CNTT 119 tỷ đồng.',
          author: { name: 'Báo Đầu Tư' },
        },
        {
          url: 'https://www.facebook.com/itjobs.vn/posts/1122',
          postId: '1122',
          timestamp: NOW - 60_000,
          postText: 'Tuyển dụng kỹ sư SOC làm việc tại Công nghệ Tin học HPT, lương hấp dẫn, gửi CV ngay.',
          author: { name: 'IT Jobs Vietnam' },
        },
      ],
      NOW,
    );
    expect(undated).toHaveLength(1);
    expect(undated[0].dateLabel).toBe('Không rõ ngày');
    expect(undated[0].publishedAt).toBe(NOW - 30 * 86_400_000);
  });
});
