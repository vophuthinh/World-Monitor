import { describe, expect, it } from 'vitest';
import { isTechArticle, parseTechFeedXml } from '../server/collectors/tech-cyber-intel';

describe('parseTechFeedXml excerpt', () => {
  it('lấy content:encoded, bỏ thẻ HTML', () => {
    const xml = '<rss><channel><item><title>Big story about servers</title><link>https://a.example/p</link><description>short</description><content:encoded><![CDATA[<p>Full <b>body</b></p>]]></content:encoded></item></channel></rss>';
    const [item] = parseTechFeedXml(xml, { name: 'S', url: 'https://a.example/feed', subCategory: 'ai' } as never);
    expect(item?.excerpt).toBe('Full body');
  });
});

describe('isTechArticle nguồn Việt', () => {
  it('giữ bài vn_tech không có từ khóa công nghệ', () => {
    expect(isTechArticle({ source: 'Dân Trí Công nghệ', title: 'Du lịch Ninh Bình đặt mục tiêu mới', subCategory: 'vn_tech' })).toBe(true);
  });
});
