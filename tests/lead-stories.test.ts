import { describe, expect, it } from 'vitest';
import { pickLeadStories } from '../client/src/components/right-panel/LeadStoriesSection';
import type { NewsItem } from '../shared/types';

const NOW = 1_800_000_000_000;
const item = (id: string, over: Partial<NewsItem>): NewsItem => ({
  id, title: id, source: 'S', category: 'world', publishedAt: NOW - 3_600_000, url: `https://x.test/${id}`, ...over,
});

describe('pickLeadStories', () => {
  it('keeps multi-source stories from the last 12h, most corroborated first, max 3', () => {
    const list = [
      item('solo', { corroborationCount: 1 }),
      item('old', { corroborationCount: 9, publishedAt: NOW - 13 * 3_600_000 }),
      item('a', { corroborationCount: 2 }),
      item('b', { corroborationCount: 5 }),
      item('c', { corroborationCount: 3 }),
      item('d', { corroborationCount: 4 }),
    ];
    expect(pickLeadStories(list, NOW).map((n) => n.id)).toEqual(['b', 'd', 'c']);
  });
  it('returns nothing when no story has more than one source', () => {
    expect(pickLeadStories([item('solo', {})], NOW)).toEqual([]);
  });
  it('breaks ties newest first, and skips no-url, future and non-finite timestamps', () => {
    const list = [
      item('older', { corroborationCount: 3, publishedAt: NOW - 5 * 3_600_000 }),
      item('newer', { corroborationCount: 3, publishedAt: NOW - 1 * 3_600_000 }),
      item('nourl', { corroborationCount: 9, url: '' }),
      item('future', { corroborationCount: 9, publishedAt: NOW + 3_600_000 }),
      item('nan', { corroborationCount: 9, publishedAt: Number.NaN }),
    ];
    expect(pickLeadStories(list, NOW).map((n) => n.id)).toEqual(['newer', 'older']);
  });
});
