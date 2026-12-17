import { describe, expect, it } from 'vitest';
import { CURATED_RSS_FEEDS, normalizeSignificantEarthquakeNews, parseRssFeedXml, selectNewsWindow } from '../server/collectors/polymarket-news';
import {
  VietnamTranslator,
  isLikelyVietnamese,
  parseGoogleGtxResponse,
} from '../server/lib/translator';
import {
  WikimediaBurstDetector,
  normalizeHackerNewsItems,
} from '../server/realtime/news-stream';

describe('Unified OSINT Realtime News Stream & Auto-Vietnamese Translator', () => {
  it('detects native Vietnamese headlines accurately and parses Google GTX translation payloads', () => {
    expect(isLikelyVietnamese('Áp thấp nhiệt đới mạnh lên trên Biển Đông')).toBe(true);
    expect(isLikelyVietnamese('Thủ tướng chỉ đạo thúc đẩy giải ngân đầu tư công')).toBe(true);
    expect(isLikelyVietnamese('Federal Reserve holds interest rates steady amid inflation')).toBe(false);

    const sampleGtx = [
      [
        ['Tàu chở dầu đổi hướng gần eo biển Hormuz\n', 'Oil tankers reroute near Strait of Hormuz\n'],
        ['Cục Dự trữ Liên bang giữ nguyên lãi suất', 'Federal Reserve holds interest rates'],
      ],
    ];
    expect(parseGoogleGtxResponse(sampleGtx)).toBe(
      'Tàu chở dầu đổi hướng gần eo biển Hormuz\nCục Dự trữ Liên bang giữ nguyên lãi suất',
    );
  });

  it('caches translated headlines in VietnamTranslator and skips network for Vietnamese text', async () => {
    let networkCalls = 0;
    const translator = new VietnamTranslator(async (texts) => {
      networkCalls += 1;
      return texts.map((t) => `[VI] ${t}`);
    });

    const firstBatch = await translator.translateBatch([
      ' Tin nóng tại Hà Nội: VN-Index tăng mạnh ',
      'Oil prices surge after Red Sea tanker incident',
    ]);

    expect(firstBatch[0]).toBe('Tin nóng tại Hà Nội: VN-Index tăng mạnh');
    expect(firstBatch[1]).toBe('[VI] Oil prices surge after Red Sea tanker incident');
    expect(networkCalls).toBe(1);

    // Second call with already cached headline makes 0 network calls
    const secondBatch = await translator.translateBatch([
      'Oil prices surge after Red Sea tanker incident',
    ]);
    expect(secondBatch[0]).toBe('[VI] Oil prices surge after Red Sea tanker incident');
    expect(networkCalls).toBe(1);
  });

  it('includes major Vietnamese newspapers (VnExpress, Tuổi Trẻ, Thanh Niên, Dân Trí) in CURATED_RSS_FEEDS', () => {
    const names = CURATED_RSS_FEEDS.map((f) => f.name).join(' | ');
    expect(names).toContain('VnExpress');
    expect(names).toContain('Tuổi Trẻ');
    expect(names).toContain('Thanh Niên');
    expect(names).toContain('Dân Trí');
    expect(CURATED_RSS_FEEDS.filter((f) => f.category === 'vietnam').length).toBeGreaterThanOrEqual(8);
  });

  it.each([
    ['VietnamPlus Thế giới', 'vietnam'],
    ['France 24 Châu Á', 'world'],
    ['UN News', 'world'],
    ['ASEAN', 'world'],
    ['WHO', 'world'],
  ] as const)('imports %s news with its source and category', (name, category) => {
    const feed = CURATED_RSS_FEEDS.find((item) => item.name === name);
    expect(feed).toBeDefined();
    if (!feed) throw new Error(`${name} feed is not configured`);
    expect(feed.category).toBe(category);

    const [item] = parseRssFeedXml(`<rss><channel><item>
      <title>News update</title><link>https://example.com/news</link>
      <pubDate>Fri, 04 Dec 2026 08:00:00 GMT</pubDate>
    </item></channel></rss>`, feed.name, feed.category);

    expect(item).toMatchObject({
      source: name,
      category,
      streamSource: 'rss',
      url: 'https://example.com/news',
      publishedAt: Date.parse('2026-12-04T08:00:00Z'),
    });
  });

  it.each([
    ['VietnamPlus Tin mới', 'vietnam', 'https://vietnamplus.vn/rss/home.rss'],
    ['Báo Chính phủ Tin mới', 'vietnam', 'https://baochinhphu.vn/rss/'],
    ['BBC Tin nổi bật', 'world', 'https://feeds.bbci.co.uk/news/rss.xml'],
    ['VTV Thế giới', 'vietnam', 'https://vtv.vn/rss/the-gioi.rss'],
    ['VTV Kinh tế', 'vietnam', 'https://vtv.vn/rss/kinh-te.rss'],
    ['VTV Xã hội', 'vietnam', 'https://vtv.vn/rss/xa-hoi.rss'],
    ['VietNamNet Thế giới', 'vietnam', 'https://vietnamnet.vn/rss/the-gioi.rss'],
    ['VietNamNet Kinh doanh', 'vietnam', 'https://vietnamnet.vn/rss/kinh-doanh.rss'],
    ['Euronews', 'world', 'https://www.euronews.com/rss'],
    ['Le Monde English', 'world', 'https://www.lemonde.fr/en/rss/une.xml'],
    ['RTÉ News', 'world', 'https://www.rte.ie/feeds/rss/?index=/news/'],
  ] as const)('configures %s with its direct RSS feed and category', (name, category, url) => {
    expect(CURATED_RSS_FEEDS).toContainEqual({ name, category, url });
  });

  it('uses the USGS event time and excludes old, future and undated earthquakes', () => {
    const now = Date.parse('2026-12-05T00:00:00Z');
    const feature = {
      id: 'abc',
      properties: { title: 'M 6.1 - example', mag: 6.1, place: 'Example', time: now - 60_000, url: 'https://earthquake.usgs.gov/earthquakes/eventpage/abc' },
      geometry: { coordinates: [105, 10] },
    };
    const result = normalizeSignificantEarthquakeNews({ features: [
      feature,
      { ...feature, id: 'old', properties: { ...feature.properties, time: now - 24 * 3_600_000 - 1 } },
      { ...feature, id: 'future', properties: { ...feature.properties, time: now + 1 } },
      { ...feature, id: 'undated', properties: { ...feature.properties, time: null } },
    ] }, now);
    expect(result).toHaveLength(1);
    expect(result[0]).toMatchObject({
      source: 'USGS · Động đất đáng chú ý',
      publishedAt: now - 60_000,
      matchedLat: 10,
      matchedLon: 105,
    });
    expect(() => normalizeSignificantEarthquakeNews({}, now)).toThrow('Malformed USGS');
  });

  it('detects Wikipedia EventStreams human edit bursts while ignoring bots and Talk namespaces', () => {
    const detector = new WikimediaBurstDetector({ burstThreshold: 3, windowMs: 180_000 });
    const t0 = 1_700_000_000_000;

    // Bot edit ignored
    expect(
      detector.ingestEvent(
        {
          bot: true,
          namespace: 0,
          type: 'edit',
          wiki: 'enwiki',
          title: '2026 Luzon earthquake',
          user: 'ClueBot',
          meta: { uri: 'https://en.wikipedia.org/wiki/2026_Luzon_earthquake' },
        },
        t0,
      ),
    ).toBeNull();

    // 3 rapid human edits by distinct users trigger an OSINT burst item
    expect(
      detector.ingestEvent(
        {
          bot: false,
          namespace: 0,
          type: 'edit',
          wiki: 'enwiki',
          title: 'Strait of Malacca',
          user: 'EditorA',
          comment: 'Update maritime incident',
          meta: { uri: 'https://en.wikipedia.org/wiki/Strait_of_Malacca' },
        },
        t0 + 1_000,
      ),
    ).toBeNull();

    expect(
      detector.ingestEvent(
        {
          bot: false,
          namespace: 0,
          type: 'edit',
          wiki: 'enwiki',
          title: 'Strait of Malacca',
          user: 'EditorB',
          comment: 'Add coast guard source',
          meta: { uri: 'https://en.wikipedia.org/wiki/Strait_of_Malacca' },
        },
        t0 + 5_000,
      ),
    ).toBeNull();

    const burstItem = detector.ingestEvent(
      {
        bot: false,
        namespace: 0,
        type: 'edit',
        wiki: 'enwiki',
        title: 'Strait of Malacca',
        user: 'EditorC',
        comment: 'Confirmed explosion report',
        meta: { uri: 'https://en.wikipedia.org/wiki/Strait_of_Malacca' },
      },
      t0 + 9_000,
    );

    expect(burstItem).not.toBeNull();
    expect(burstItem?.streamSource).toBe('wikimedia');
    expect(burstItem?.category).toBe('osint_live');
    expect(burstItem?.matchedLocation).toContain('Malacca');

    const edit = (title: string, user: string) =>
      detector.ingestEvent({ bot: false, namespace: 0, type: 'edit', wiki: 'viwiki', title, user }, t0 + 10_000);
    // No crisis topic, however many people edit.
    for (const user of ['A', 'B', 'C', 'D']) expect(edit('Giải bóng đá', user)).toBeNull();
    // One person editing repeatedly.
    for (let i = 0; i < 4; i += 1) expect(edit('Bão số 9', 'A')).toBeNull();
    // Vietnamese keyword starting with a non-ASCII letter.
    expect(edit('Động đất Kon Tum', 'A')).toBeNull();
    expect(edit('Động đất Kon Tum', 'B')).not.toBeNull();
  });

  it('normalizes Hacker News Firebase stories and GDELT DOC 2.0 articles cleanly', () => {
    const hn = normalizeHackerNewsItems([
      {
        id: 9001,
        title: 'OpenAI releases new reasoning architecture for autonomous agents',
        score: 340,
        time: 1_700_000_000,
        url: 'https://example.com/ai-agents',
      },
      {
        id: 9002,
        title: 'Ask HN: Semiconductor supply chain impact in Taiwan',
        score: 95,
        time: 1_700_000_100,
      },
    ]);

    expect(hn).toHaveLength(2);
    expect(hn[0].streamSource).toBe('hackernews');
    expect(hn[0].category).toBe('tech');
    expect(hn[1].url).toBe('https://news.ycombinator.com/item?id=9002');
    expect(hn[1].matchedLocation).toBe('Đài Loan');
  });
});

describe('selectNewsWindow', () => {
  const item = (id: number, category: 'world' | 'vietnam' | 'finance') =>
    ({ id: String(id), title: `t${id}`, source: 's', category, publishedAt: 1000 - id, url: `https://x/${id}` }) as never;

  it('keeps a floor of Vietnamese items that newest-first would drop', () => {
    const sorted = [...Array.from({ length: 150 }, (_, i) => item(i, 'world')), ...Array.from({ length: 80 }, (_, i) => item(150 + i, 'vietnam'))];
    const out = selectNewsWindow(sorted, 100);
    expect(out).toHaveLength(100);
    expect(out.filter((i) => i.category === 'vietnam')).toHaveLength(60);
    expect(out.map((i) => i.publishedAt)).toEqual([...out.map((i) => i.publishedAt)].sort((a, b) => b - a));
  });

  it('returns everything when under the size', () => {
    expect(selectNewsWindow([item(1, 'world'), item(2, 'vietnam')], 100)).toHaveLength(2);
  });
});
