import { AD_TITLE_RE, isTechArticle } from '../server/collectors/tech-cyber-intel';
import { VietnamTranslator } from '../server/lib/translator';
import { clusterSameEvent, isRelevantNews } from '../server/collectors/news/dedup';
import type { NewsItem } from '@shared/types';
import { describe, expect, it } from 'vitest';
import { createSearchMatcher } from '../shared/search';

describe('map search matching', () => {
  it('ignores Vietnamese marks and matches from the start of a word only', () => {
    expect(createSearchMatcher('hoang sa')('Quần đảo Hoàng Sa')).toBe(true);
    expect(createSearchMatcher('da nang')('TP. Đà Nẵng')).toBe(true);
    expect(createSearchMatcher('HPT')('Điều lệ trường THPT')).toBe(false);
    expect(createSearchMatcher('HPT')('HPT: Nghị quyết HĐQT')).toBe(true);
    expect(createSearchMatcher('44228')('CVE-2021-44228')).toBe(true);
    expect(createSearchMatcher('c++ (')('c++ (x)')).toBe(true);
    expect(createSearchMatcher('  ')('abc')).toBe(false);
  });
});

it('drops off-topic news but keeps real events', () => {
  const news = (title: string, extra: Partial<NewsItem> = {}) =>
    isRelevantNews({ id: 'x', title, source: 'VTV', category: 'world', publishedAt: 0, url: 'https://a.vn/x', ...extra });
  expect(news('Đội tuyển bóng đá Việt Nam hội quân')).toBe(false);
  expect(news('Rực rỡ sắc màu Lễ hội trái cây')).toBe(false);
  expect(news('Cháy lớn tại lễ hội, 5 người thiệt mạng')).toBe(true);
  expect(news('Tin thường', { url: 'https://a.vn/the-thao/x' })).toBe(false);
  expect(news('Chính phủ ban hành nghị định mới')).toBe(true);
  expect(news('Không ai ngờ quán phở này đông khách')).toBe(false);
  expect(news('Du khách Ai Cập mê bánh mì')).toBe(false);
  expect(news('Giới trẻ bùng nổ trào lưu chụp ảnh')).toBe(false);
  expect(news('Ứng dụng AI trong trường học')).toBe(true);
  for (const title of ['Giá điện sắp tăng', 'Sân bay Long Thành đón chuyến bay đầu tiên', 'Vaccine mới ngừa ung thư được cấp phép', 'Triệt phá đường dây ma túy lớn', 'Claude still falls for old jailbreak exploits']) {
    expect(news(title)).toBe(true);
  }
  expect(news('OpenAI releases a new model')).toBe(true);
  expect(news('Quảng Ninh giảm nhựa dùng một lần tại khu di sản')).toBe(false);
  expect(news('Phụ nữ trong lĩnh vực hạt nhân', { source: 'IAEA · x' })).toBe(false);
  expect(news('Tuyên bố về tình hình Ukraine', { source: 'IAEA · x' })).toBe(true);
  expect(news('Gaza — Giao tranh Quân sự / Không kích', { id: 'gdelt-geo:2' })).toBe(false);
  expect(news('Navies expand patrols in South China Sea', { id: 'gdelt-doc:x' })).toBe(false);
});

it('folds reports of one event into one item and leaves other events alone', () => {
  const item = (id: string, source: string, title: string) =>
    ({ id, source, title, category: 'world', publishedAt: 0, url: `https://${id}.vn/x` }) as NewsItem;
  const out = clusterSameEvent([
    item('a', 'RTÉ News', 'Cháy xe tải trong đường hầm cao tốc ở Trung Quốc, 26 người thiệt mạng'),
    item('b', 'Al Jazeera', 'Hỏa hoạn ở đường hầm giao thông Trung Quốc, 26 người thiệt mạng'),
    item('c', 'VTV', 'Giá vàng miếng SJC tăng mạnh 2,5 triệu đồng một lượng'),
    item('d', 'VTV', 'Thủ tướng thăm chính thức Nhật Bản trong tuần này'),
  ]);
  expect(out.map((n) => n.id)).toEqual(['a', 'c', 'd']);
  expect(out[0].corroborationCount).toBe(2);
});

it('keeps product names out of the machine translator', async () => {
  const translator = new VietnamTranslator(async (lines) => lines.map((line) => `VI ${line}`));
  const [out] = await translator.translateBatch(['Anthropic and Gemini news']);
  expect(out).toBe('VI Anthropic and Gemini news');
  const lossy = new VietnamTranslator(async (lines) => lines.map(() => 'mất tên'));
  expect((await lossy.translateBatch(['Claude update']))[0]).toBe('Claude update');
});

it('recognises coupon posts without catching ordinary tech news', () => {
  expect(AD_TITLE_RE.test('Hungryroot Coupon Codes: 30% Off This December 2026')).toBe(true);
  expect(AD_TITLE_RE.test('Power off exploit hits routers')).toBe(false);
});

it('requires a tech keyword from general-interest outlets only', () => {
  const keep = (source: string, title: string) => isTechArticle({ source, title });
  expect(keep('GenK', 'Xôn xao loạt video "thằn lằn bay" lượn qua Mexico, nhà cổ sinh vật học vạch trần sự thật')).toBe(false);
  expect(keep('GenK', 'OpenAI ra mắt mô hình mới')).toBe(true);
  expect(keep('VnExpress Số hóa', 'Áo giáp sắt 2.200 năm trong khu lăng mộ')).toBe(false);
  expect(keep('SecurityWeek', 'Patch now')).toBe(true);
});

it('drops routine forecasts and vendor promos, keeping storm warnings', () => {
  const news = (title: string) => isRelevantNews({ id: 'x', title, source: 'VTV', url: 'https://a.vn/x' } as NewsItem);
  expect(news('THỜI TIẾT HÔM NAY 5/12: Bắc Bộ nắng, Biển Đông sóng cao')).toBe(false);
  expect(news('Dự báo thời tiết ngày mai: bão số 10 đổ bộ, lũ lên nhanh')).toBe(true);
  expect(AD_TITLE_RE.test('CrowdStrike Named a Leader in the 2026 Frost Radar')).toBe(true);
});

it('folds one tunnel fire across languages and one acquisition, not articles sharing a topic', () => {
  const item = (id: string, title: string, titleVi?: string) =>
    ({ id, title, titleVi, source: id, category: 'world', publishedAt: 0, url: `https://${id}.vn/x` }) as NewsItem;
  const fire = clusterSameEvent([
    item('a', 'Fire breaks out in Chinese traffic tunnel, kills 26', 'Hỏa hoạn ở đường hầm giao thông Trung Quốc, 26 người thiệt mạng'),
    item('b', 'Xe tải cháy chắn ngang hầm ở Trung Quốc: Loạt ô tô kẹt cứng, 26 người chết'),
    item('c', 'Giá vàng miếng SJC tăng mạnh 2,5 triệu đồng một lượng'),
  ]);
  expect(fire.map((n) => n.id)).toEqual(['a', 'c']);
  const tech = clusterSameEvent(
    [
      item('d', 'F5 to acquire AI agent security specialist Zenity for $700M'),
      item('e', 'F5 to buy AI agent security firm Zenity for about $700 million'),
      item('f', 'NSA urging rapid transition to post-quantum cryptography'),
      item('g', 'Joint statement on transition to post-quantum cryptography'),
      item('h', 'Preparing for post-quantum cryptography transition today'),
    ],
    { threshold: 0.26, namesOnly: true },
  );
  expect(tech.map((n) => n.id)).toEqual(['d', 'f', 'g', 'h']);
});

import { parseGdeltGkgPersons, parseMastodonTags, parseWikipediaMostRead } from '../server/collectors/world-attention';

it('parses world attention sources and drops index and adult pages', () => {
  const wiki = parseWikipediaMostRead({ mostread: { articles: [
    { normalizedtitle: 'Deaths in 2026', views: 900 },
    { normalizedtitle: 'Frank Miller', views: 233, description: 'American comic artist' },
    { normalizedtitle: 'Việt Nam', views: 100 },
    { normalizedtitle: 'Tình dục với động vật', views: 90 },
  ] } }, 'en');
  expect(wiki.map((w) => w.term)).toEqual(['Frank Miller', 'Việt Nam']);
  expect(wiki[0].score).toBe(1);
  expect(wiki[0].note).toContain('American comic artist');
  const row = (persons: string) => Object.assign(new Array(14).fill(''), { 11: persons }).join('\t');
  const gdelt = parseGdeltGkgPersons([
    row('donald trump;los angeles;trump'), row('donald trump;jensen huang'), row('donald trump'), row('jensen huang'),
  ].join('\n'), 8, 2);
  expect(gdelt.map((g) => [g.term, g.score === 1])).toEqual([['Donald Trump', true], ['Jensen Huang', false]]);
  expect(parseMastodonTags([
    { name: 'a', url: 'https://m/tags/a', history: [{ accounts: '5' }] },
    { name: 'b', url: 'https://m/tags/b', history: [{ accounts: '50' }] },
    { name: 'c', url: 'https://m/tags/c', history: [{ accounts: '0' }] },
  ]).map((t) => t.term)).toEqual(['#b', '#a']);
});
