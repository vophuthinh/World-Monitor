import { afterEach, expect, it, vi } from 'vitest';
import { isRelevantNews } from '../server/collectors/news/dedup';
import { isTechArticle } from '../server/collectors/tech-cyber-intel';
import { canUseModel, coolDownModel, recordUsage, resetGroqUsage } from '../server/lib/groq-budget';
import { judgeTitles } from '../server/lib/news-relevance';
import { verdictFor } from '../server/lib/news-verdicts';

afterEach(() => {
  vi.unstubAllGlobals();
  vi.unstubAllEnvs();
});

const reply = (content: string) =>
  vi.fn(async () => new Response(JSON.stringify({ choices: [{ message: { content } }] }), { status: 200 }));
const news = (title: string) => isRelevantNews({ id: 'x', title, source: 'VTV', category: 'world', publishedAt: 0, url: 'https://a.vn/x' });

it('lets the model verdict override the keyword rules, asking once per title', async () => {
  vi.stubEnv('GROQ_API_KEY', 'test');
  const fetchMock = reply('KEEP=2;CHECKED=10');
  vi.stubGlobal('fetch', fetchMock);
  const titles = ['Chính phủ dự lễ kỷ niệm trường làng', 'Giá cà phê Tây Nguyên lập đỉnh', ...Array.from({ length: 8 }, (_, i) => `Tin đệm ${i}`)];
  fetchMock.mockImplementation(async () => new Response(JSON.stringify({ choices: [{ message: { content: 'KEEP=2;CHECKED=10' } }] }), { status: 200 }));
  await judgeTitles('news', titles, 1_000_000);
  await judgeTitles('news', titles, 2_000_000);
  expect(fetchMock).toHaveBeenCalledTimes(1);
  expect(news(titles[0])).toBe(false);
  expect(news(titles[1])).toBe(true);
  expect(isTechArticle({ source: 'Release · x', title: 'v1' })).toBe(true);
});

it('keeps no verdict when the reply does not account for every title', async () => {
  vi.stubEnv('GROQ_API_KEY', 'test');
  vi.stubGlobal('fetch', reply('KEEP=1;CHECKED=7'));
  const titles = ['Tiêu đề chưa chấm', ...Array.from({ length: 9 }, (_, i) => `Đệm ${i}`)];
  await judgeTitles('tech', titles, 3_000_000);
  expect(verdictFor('tech', 'Tiêu đề chưa chấm')).toBeUndefined();
});

it('stops using a model before its daily quota runs out, and while it is rate limited', () => {
  resetGroqUsage();
  recordUsage('m', 70_000, 0);
  expect(canUseModel('m', 5_000, 0.4, 1)).toBe(true);
  expect(canUseModel('m', 15_000, 0.4, 1)).toBe(false);
  expect(canUseModel('m', 15_000, 0.9, 1)).toBe(true);
  expect(canUseModel('m', 15_000, 0.4, 25 * 3_600_000)).toBe(true);
  coolDownModel('m', 30, 0);
  expect(canUseModel('m', 1, 0.9, 29_000)).toBe(false);
  expect(canUseModel('m', 1, 0.9, 31_000)).toBe(true);
  resetGroqUsage();
});

it('judges a handful of leftovers only after a long quiet spell, per feed', async () => {
  vi.stubEnv('GROQ_API_KEY', 'test');
  const fetchMock = reply('KEEP=1;CHECKED=1');
  vi.stubGlobal('fetch', fetchMock);
  await judgeTitles('news', ['Tin lẻ một'], 100_000_000);
  await judgeTitles('news', ['Tin lẻ hai'], 100_120_000);
  expect(fetchMock).toHaveBeenCalledTimes(1);
  await judgeTitles('news', ['Tin lẻ hai'], 100_700_000);
  expect(fetchMock).toHaveBeenCalledTimes(2);
});
