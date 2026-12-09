import { describe, expect, it } from 'vitest';
import { type CloudDoc, buildKeywordCloud } from '../shared/keyword-cloud';

const NOW = Date.parse('2026-12-09T08:00:00Z');
const HOUR = 3_600_000;

const doc = (text: string, source: string, hoursAgo = 1, kind: CloudDoc['kind'] = 'news'): CloudDoc => ({
  text,
  source,
  publishedAt: NOW - hoursAgo * HOUR,
  kind,
});
const terms = (docs: CloudDoc[]) => buildKeywordCloud(docs, [], NOW).map((w) => w.term);

describe('buildKeywordCloud', () => {
  it('surfaces a Vietnamese phrase reported by two outlets', () => {
    const words = terms([
      doc('Giá vàng SJC lập đỉnh mới trong phiên sáng', 'VnExpress'),
      doc('Giá vàng thế giới giảm nhẹ sau báo cáo việc làm', 'CafeF'),
      doc('Chứng khoán đi ngang chờ thông tin mới', 'Vietstock'),
    ]);
    expect(words).toContain('Giá vàng');
  });

  it('needs two different outlets, so one outlet repeating itself is not a trend', () => {
    const words = terms([
      doc('Giá vàng SJC lập đỉnh mới', 'VnExpress'),
      doc('Giá vàng tiếp tục tăng mạnh', 'VnExpress'),
    ]);
    expect(words).not.toContain('Giá vàng');
  });

  it('ignores items older than 24 hours', () => {
    const words = terms([
      doc('Giá vàng SJC lập đỉnh mới', 'VnExpress', 30),
      doc('Giá vàng thế giới giảm nhẹ', 'CafeF', 26),
    ]);
    expect(words).not.toContain('Giá vàng');
  });

  it('drops phrases made of function words', () => {
    const words = terms([
      doc('Đây là một bài viết của chúng tôi', 'A'),
      doc('Đây là một bài viết của họ', 'B'),
    ]);
    expect(words.join('|')).not.toMatch(/là một|của chúng|đây là/i);
  });

  it('keeps brand names and acronyms from Vietnamese headlines as single words', () => {
    const words = terms([
      doc('Nvidia công bố chip mới cho trung tâm dữ liệu', 'A'),
      doc('Cổ phiếu Nvidia tăng sau báo cáo quý', 'B'),
    ]);
    expect(words).toContain('Nvidia');
  });

  it('groups capitalised English names and keeps CVE ids', () => {
    const words = terms([
      doc('Federal Reserve holds rates; CVE-2026-1234 exploited in the wild', 'Reuters'),
      doc('Federal Reserve signals patience as CVE-2026-1234 patch ships', 'BBC'),
    ]);
    expect(words).toContain('Federal Reserve');
    expect(words).toContain('CVE-2026-1234');
    expect(words).not.toContain('Federal');
  });

  it('counts a phrase once per item even if it repeats inside the headline', () => {
    const words = buildKeywordCloud(
      [doc('Giá vàng, giá vàng, giá vàng', 'A'), doc('Giá vàng hôm nay', 'B')],
      [],
      NOW,
    );
    expect(words.find((w) => w.term === 'Giá vàng')?.docs).toBe(2);
  });

  it('scales weight between 0 and 1 and puts the most reported term first', () => {
    const docs = [
      doc('Giá vàng tăng', 'A'),
      doc('Giá vàng giảm', 'B'),
      doc('Giá vàng đi ngang', 'C'),
      doc('Lãi suất giảm', 'A'),
      doc('Lãi suất tăng', 'B'),
    ];
    const words = buildKeywordCloud(docs, [], NOW);
    const top = [...words].sort((a, b) => b.weight - a.weight)[0];
    expect(top.term).toBe('Giá vàng');
    for (const w of words) {
      expect(w.weight).toBeGreaterThan(0);
      expect(w.weight).toBeLessThanOrEqual(1);
    }
  });

  it('ranks a phrase that is new today above one that appears every day', () => {
    // 80 earlier items, half of them about "bản vá": a standing topic, not today's news.
    const earlier = Array.from({ length: 80 }, (_, i) =>
      doc(i % 2 ? 'Bản vá khẩn cấp được phát hành' : 'Một tin khác về thể thao', i % 3 ? 'A' : 'B', 30 + i),
    );
    const today = [
      doc('Bản vá bảo mật mới', 'A'),
      doc('Bản vá cho Windows', 'B'),
      doc('Bản vá tuần này', 'C'),
      doc('Thuế quan mới của Mỹ', 'A'),
      doc('Thuế quan tác động xuất khẩu', 'B'),
    ];
    const words = buildKeywordCloud([...earlier, ...today], [], NOW);
    const weight = (t: string) => words.find((w) => w.term === t)?.weight ?? 0;
    expect(weight('Thuế quan')).toBeGreaterThan(weight('Bản vá'));
  });

  it('drops a phrase that is less common today than on earlier days', () => {
    const earlier = Array.from({ length: 100 }, (_, i) => doc('Bản vá khẩn cấp được phát hành', i % 2 ? 'A' : 'B', 30 + i));
    const today = [doc('Bản vá mới', 'A'), doc('Bản vá nữa', 'B'), ...Array.from({ length: 40 }, () => doc('Tin khác hẳn', 'C'))];
    expect(terms([...earlier, ...today])).not.toContain('Bản vá');
  });

  it('shows the full three-word phrase instead of its two halves', () => {
    const words = terms([
      doc('Gián đoạn chuỗi cung ứng chip toàn cầu', 'A'),
      doc('Chuỗi cung ứng bán dẫn bị ảnh hưởng', 'B'),
    ]);
    expect(words).toContain('Chuỗi cung ứng');
    expect(words).not.toContain('Chuỗi cung');
    expect(words).not.toContain('Cung ứng');
  });

  it('skips boilerplate wording that every news day uses', () => {
    const words = terms([
      doc('Cảnh báo lỗ hổng nghiêm trọng, cập nhật bản vá ngay', 'A'),
      doc('Cảnh báo lỗ hổng mới, cập nhật bản vá', 'B'),
    ]);
    expect(words.join('|').toLowerCase()).not.toMatch(/cảnh báo|cập nhật|lỗ hổng|bản vá/);
  });

  it('adds Google Trends queries as hot words, ranked by traffic', () => {
    const words = buildKeywordCloud(
      [doc('Giá xăng tăng mạnh', 'A'), doc('Lịch thi đấu vòng 5', 'B')],
      [
        { query: 'Giá xăng', trafficScore: 200_000 },
        { query: 'Lịch thi đấu', trafficScore: 2_000 },
      ],
      NOW,
    );
    expect(words.map((w) => w.term)).toEqual(['Giá xăng', 'Lịch thi đấu']);
    expect(words[0].kind).toBe('trend');
    expect(words[0].weight).toBeGreaterThan(words[1].weight);
  });

  it('drops a trend query that no report today mentions', () => {
    const words = buildKeywordCloud([doc('Giá xăng tăng mạnh', 'A')], [{ query: 'mưa đá', trafficScore: 90_000 }], NOW);
    expect(words).toEqual([]);
  });

  it('drops a trend query that only tech or policy items mention', () => {
    const words = buildKeywordCloud([doc('Mưa đá phá hỏng hạ tầng', 'A', 1, 'tech')], [{ query: 'mưa đá', trafficScore: 90_000 }], NOW);
    expect(words).toEqual([]);
  });

  it('shows a trend query once when news mentions it too', () => {
    const words = buildKeywordCloud(
      [doc('Giá vàng SJC lập đỉnh mới', 'A'), doc('Giá vàng thế giới giảm', 'B')],
      [{ query: 'giá vàng', trafficScore: 50_000 }],
      NOW,
    );
    expect(words.filter((w) => w.term.toLowerCase() === 'giá vàng')).toHaveLength(1);
  });

  it('returns nothing for no data and respects the limit', () => {
    expect(buildKeywordCloud([], [], NOW)).toEqual([]);
    const name = (i: number) => `Zq${String.fromCharCode(97 + (i % 26))}${String.fromCharCode(97 + Math.floor(i / 26))}`;
    const many = Array.from({ length: 30 }, (_, i) => [
      doc(`Chủ đề ${name(i)} nổi bật`, 'A'),
      doc(`Chủ đề ${name(i)} tiếp diễn`, 'B'),
    ]).flat();
    expect(buildKeywordCloud(many, [], NOW, 100).length).toBeGreaterThan(8);
    expect(buildKeywordCloud(many, [], NOW, 8)).toHaveLength(8);
  });
});
