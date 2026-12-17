import { describe, expect, it } from 'vitest';
import { extractNchmfSummary, parseNchmfIndexHtml } from '../server/collectors/vietnam-env-outages';

const L = (slug: string, text: string) =>
  `<a href="https://www.nchmf.gov.vn/kttv/vi-VN/1/${slug}-post1.html">${text}</a>`;

describe('NCHMF direct bulletins', () => {
  it('keeps weather alerts, drops hydrology bulletins, reads the date as VN time', () => {
    const html =
      L('a', 'TIN KHÔNG KHÍ LẠNH TĂNG CƯỜNG VÀ RÉT(17/12/2026 21:30:00)') +
      L('b', 'TIN CẢNH BÁO LŨ QUÉT DO MƯA LŨ HOẶC DÒNG CHẢY(17/12/2026 10:00:00)') +
      L('c', 'Bản tin dự báo dòng chảy 10 ngày tới(17/12/2026)') +
      L('d', 'Trang chủ');
    const out = parseNchmfIndexHtml(html);
    expect(out.map((x) => x.badge)).toEqual(['GIÓ MÙA · BIỂN', 'LŨ · MƯA LỚN']);
    expect(out[0].publishedAt).toBe(Date.parse('2026-12-17T21:30:00+07:00'));
    expect(out[0].title).toBe('Tin không khí lạnh tăng cường và rét');
  });

  it('returns a short plain-text summary, or undefined when the body is missing', () => {
    const body = `<div class="text-content-news"><p>📍 Diễn biến: ${'gió mạnh '.repeat(80)}</p><script>x()</script></div>`;
    const s = extractNchmfSummary(body)!;
    expect(s.startsWith('Diễn biến:')).toBe(true);
    expect(s.length).toBeLessThanOrEqual(322);
    expect(s).not.toContain('x()');
    expect(extractNchmfSummary('<html></html>')).toBeUndefined();
  });
});
