import { describe, expect, it } from 'vitest';
import { mergeTechEvents, parseTechEventsHtml, parseTechmemeEvents } from '../server/collectors/tech-events';

const NOW = Date.parse('2026-12-17T10:00:00Z');
const ld = (o: unknown) => `<script type="application/ld+json">${JSON.stringify(o)}</script>`;
const ev = (over: Record<string, unknown>) => ({
  '@type': 'EducationEvent',
  name: 'X',
  startDate: '2026-12-20T00:00:00.000+00:00',
  endDate: '2026-12-20T00:00:00.000+00:00',
  url: 'https://dev.events/conferences/x',
  description: 'Tech conference in Berlin, Germany',
  eventAttendanceMode: 'https://schema.org/OfflineEventAttendanceMode',
  ...over,
});
const world = { url: 'https://dev.events/', source: 'dev.events' as const };
const vn = { ...world, url: 'https://dev.events/AS/VN', region: 'vn' as const };
const cn = { ...world, url: 'https://dev.events/AS/CN', region: 'cn' as const };
const ms = { ...world, url: 'https://dev.events/microsoft', msPage: true };

describe('tech events', () => {
  it('parses dev.events JSON-LD, drops past, cancelled and malformed items', () => {
    const html = [
      ld({ '@type': 'BreadcrumbList' }),
      ld(ev({ name: 'Keep' })),
      ld(ev({ name: 'Past', startDate: '2026-12-10', endDate: '2026-12-11', url: 'https://dev.events/p' })),
      ld(ev({ name: 'Cancelled', eventStatus: 'https://schema.org/EventCancelled', url: 'https://dev.events/c' })),
      ld(ev({ name: 'BadUrl', url: 'javascript:alert(1)' })),
      '<script type="application/ld+json">{oops</script>',
    ].join('');
    const out = parseTechEventsHtml(html, world, NOW);
    expect(out.map((e) => e.title)).toEqual(['Keep']);
    expect(out[0]).toMatchObject({ city: 'Berlin', online: false, isVietnam: false });
  });

  it('keeps an event that ends today', () => {
    const html = ld(ev({ startDate: '2026-12-16', endDate: '2026-12-17' }));
    expect(parseTechEventsHtml(html, world, NOW)).toHaveLength(1);
  });

  it('flags Vietnam events by page and by text, and reads Eventbrite ItemList location', () => {
    expect(parseTechEventsHtml(ld(ev({})), vn, NOW)[0].isVietnam).toBe(true);
    const onlineOnVn = ld(ev({ eventAttendanceMode: 'https://schema.org/OnlineEventAttendanceMode' }));
    expect(parseTechEventsHtml(onlineOnVn, vn, NOW)[0].isVietnam).toBe(false);
    const text = ld(ev({ description: 'Tech conference in Ho Chi Minh, Vietnam' }));
    expect(parseTechEventsHtml(text, world, NOW)[0]).toMatchObject({ isVietnam: true, city: 'Ho Chi Minh' });
    const eb = ld({
      '@type': 'ItemList',
      itemListElement: [
        {
          '@type': 'ListItem',
          item: {
            '@type': 'Event',
            name: 'Hanoi Conf',
            startDate: '2026-12-27',
            url: 'https://www.eventbrite.com/e/1',
            location: { name: 'Hotel', address: { addressLocality: 'Hanoi', addressCountry: 'VN' } },
          },
        },
      ],
    });
    expect(parseTechEventsHtml(eb, { ...world, source: 'eventbrite' }, NOW)[0]).toMatchObject({ city: 'Hanoi', isVietnam: true });
  });

  it('tags China and Microsoft events by page and by text', () => {
    expect(parseTechEventsHtml(ld(ev({})), cn, NOW)[0]).toMatchObject({ isChina: true, isVietnam: false });
    const shanghai = ld(ev({ description: 'Hardware conference in Shanghai, China' }));
    expect(parseTechEventsHtml(shanghai, world, NOW)[0].isChina).toBe(true);
    expect(parseTechEventsHtml(ld(ev({})), ms, NOW)[0].isMicrosoft).toBe(true);
    const net = ld(ev({ name: '.NET Conf 2026', description: 'Microsoft conference in Genova, Italy' }));
    expect(parseTechEventsHtml(net, world, NOW)[0].isMicrosoft).toBe(true);
    expect(parseTechEventsHtml(ld(ev({})), world, NOW)[0]).toMatchObject({ isChina: false, isMicrosoft: false });
  });

  it('tags NVIDIA events by title', () => {
    const gtc = ld(ev({ name: 'NVIDIA GTC 2027' }));
    expect(parseTechEventsHtml(gtc, world, NOW)[0].isNvidia).toBe(true);
    expect(parseTechEventsHtml(ld(ev({})), world, NOW)[0].isNvidia).toBe(false);
  });

  it('merges duplicates, keeping the first (Vietnam page) copy, and sorts by date', () => {
    const a = parseTechEventsHtml(ld(ev({ name: 'Dup', startDate: '2026-12-25' })), vn, NOW);
    const b = parseTechEventsHtml(ld(ev({ name: 'dup', startDate: '2026-12-25', url: 'https://dev.events/d2' })), world, NOW);
    const c = parseTechEventsHtml(ld(ev({ name: 'Early', startDate: '2026-12-18', url: 'https://dev.events/e' })), world, NOW);
    const merged = mergeTechEvents([...a, ...b, ...c]);
    expect(merged.map((e) => e.title)).toEqual(['Early', 'Dup']);
    expect(merged[1].isVietnam).toBe(true);
  });

  it('parses the Techmeme list, infers the year and skips past events', () => {
    const row = (href: string, date: string, title: string, city: string) =>
      `<div class="nf"><div class="rhov"><a href="${href}"><div>${date}</div><div>${title}</div><div>${city}</div></a></div></div>`;
    const html = [
      row('/r2/past.example_-a.htm', 'Dec 1-2', 'Past', 'Paris'),
      row('/r2/qcon_-b.htm', 'Dec 15-16', 'QCon <span>REGISTER NOW</span>', 'New York'),
      row('/r2/ces_-c.htm', 'Jan 6-9', 'CES', 'Las Vegas'),
      row('/r2/x_-d.htm', 'Jan 31-Feb 3', 'Span', 'Hanoi'),
      row('/r2/gtc_-f.htm', 'Mar 15-18', 'HYBRID: Nvidia GTC', 'San Jose'),
      row('/r2/earn_-g.htm', 'Jan 21', 'Earnings: NFLX', ''),
      row('/r2/bad_-e.htm', 'Soon', 'Bad date', 'Nowhere'),
    ].join('');
    const out = parseTechmemeEvents(html, NOW);
    expect(out.map((e) => e.title)).toEqual(['QCon', 'CES', 'Span', 'Nvidia GTC']);
    expect(new Date(out[1].startsAt).toISOString().slice(0, 10)).toBe('2027-01-06');
    expect(new Date(out[2].endsAt).toISOString().slice(0, 10)).toBe('2027-02-03');
    expect(out[1]).toMatchObject({ city: 'Las Vegas', source: 'techmeme', url: 'https://techmeme.com/r2/ces_-c.htm' });
    expect(out[2].isVietnam).toBe(true);
  });

  it('never trims the curated Techmeme list by date', () => {
    const many = Array.from({ length: 40 }, (_, i) => ({
      id: `tm:${i}`, title: `TM ${i}`, startsAt: NOW + (i + 1) * 86_400_000, endsAt: NOW + (i + 1) * 86_400_000,
      online: false, isVietnam: false, isChina: false, isMicrosoft: false, isNvidia: false, url: `https://techmeme.com/r2/${i}`, source: 'techmeme' as const,
    }));
    expect(mergeTechEvents(many)).toHaveLength(40);
  });
});
