import { describe, expect, it } from 'vitest';
import { parseTechFeedXml } from '../server/collectors/tech-cyber-intel';

const rdf = `<?xml version="1.0"?>
<rdf:RDF xmlns="http://purl.org/rss/1.0/" xmlns:rdf="http://www.w3.org/1999/02/22-rdf-syntax-ns#" xmlns:dc="http://purl.org/dc/elements/1.1/">
<channel rdf:about="https://slashdot.org/"><title>Slashdot</title></channel>
<item rdf:about="https://slashdot.org/story/1"><title>Chip makers announce new fab</title><link>https://slashdot.org/story/1</link><dc:date>2026-12-18T06:03:21+00:00</dc:date></item>
</rdf:RDF>`;

describe('parseTechFeedXml', () => {
  it('reads RSS 1.0 (RDF) items and dc:date', () => {
    const [item] = parseTechFeedXml(rdf, { name: 'Slashdot', subCategory: 'tech_infra', url: 'https://x.test/rdf', maxItems: 3 });
    expect(item.title).toBe('Chip makers announce new fab');
    expect(item.publishedAt).toBe(Date.parse('2026-12-18T06:03:21+00:00'));
  });
});
