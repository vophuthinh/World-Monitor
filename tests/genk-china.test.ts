import { describe, expect, it } from 'vitest';
import { genkCategoryHtmlToRss, parseTechFeedXml } from '../server/collectors/tech-cyber-intel';
import { TECH_CYBER_FEEDS } from '../server/collectors/tech/feeds';

const feed = TECH_CYBER_FEEDS.find((f) => f.name === 'GenK Trung Quốc')!;
const link = '/xiaomi-ra-mat-may-cao-rau-165261218104110835.chn';
const html =
  `<a href="${link}"><img></a>\n<a data-box=""\n title="Xiaomi &quot;ra mắt&quot; máy"\n href="${link}"\n class="x">x</a>` +
  `<a href="/khong-co-title-165261218104110836.chn">y</a>`;

describe('genkCategoryHtmlToRss', () => {
  it('dedupes links, decodes the title and reads the time from the article id', () => {
    const items = parseTechFeedXml(genkCategoryHtmlToRss(html), feed, Date.parse('2026-12-18T05:00:00Z'));
    expect(items).toHaveLength(1);
    expect(items[0].title).toBe('Xiaomi "ra mắt" máy');
    expect(items[0].publishedAt).toBe(Date.parse('2026-12-18T10:41:10+07:00'));
  });

  it('returns nothing for a page with no article links', () => {
    expect(parseTechFeedXml(genkCategoryHtmlToRss('<html></html>'), feed)).toEqual([]);
  });
});
