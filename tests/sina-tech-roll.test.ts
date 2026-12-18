import { describe, expect, it } from 'vitest';
import { parseTechFeedXml, sinaRollJsonToRss } from '../server/collectors/tech-cyber-intel';
import { TECH_CYBER_FEEDS } from '../server/collectors/tech/feeds';

describe('sinaRollJsonToRss', () => {
  const feed = TECH_CYBER_FEEDS.find((f) => f.name.startsWith('Sina Tech'))!;
  const payload = {
    result: {
      data: [
        { title: 'A & B 新品', url: 'https://finance.sina.com.cn/x.shtml', ctime: '1797563406', intro: '摘要', media_name: '新浪科技' },
        { title: '五粮液', url: 'https://finance.sina.com.cn/y.shtml', ctime: '1797563406', media_name: '新浪财经' },
        { title: '', url: 'https://x', ctime: '1', media_name: '新浪科技' },
      ],
    },
  };

  it('turns roll JSON into items parseTechFeedXml accepts', () => {
    const items = parseTechFeedXml(sinaRollJsonToRss(payload), feed, 1797570000000);
    expect(items).toHaveLength(1);
    expect(items[0].title).toBe('A & B 新品');
    expect(items[0].publishedAt).toBe(1797563406000);
  });

  it('returns an empty channel on a bad payload', () => {
    expect(parseTechFeedXml(sinaRollJsonToRss(null), feed)).toEqual([]);
  });
});
