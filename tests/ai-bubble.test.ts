import { describe, expect, it } from 'vitest';
import { parseAiBubbleHome, parseAiBubbleSignals } from '../server/collectors/ai-bubble';

const dataset = JSON.stringify({
  '@type': 'Dataset',
  variableMeasured: [
    { '@type': 'PropertyValue', name: 'Valuation pressure', value: 65 },
    { '@type': 'PropertyValue', name: 'Attention intensity', value: 100 },
    { '@type': 'PropertyValue', name: 'Broken', value: 'x' },
  ],
});
const home = `<html><script type="application/ld+json">{oops</script><script type="application/ld+json">${dataset}</script>
<p>The AI Bubble Index reads <!-- -->62<!-- -->/100 (<!-- -->elevated<!-- --> risk) as of <!-- -->2026-12-16<!-- -->.</p>
<div>Observed reading 62 /100 Elevated risk <span>-3</span> since prior reading</div><div>Evidence 7 reviewed headlines</div></html>`;

const article = (iso: string, href: string, title: string, meta = '<span>Reuters</span><span>AI valuations</span><span>Oracle</span>') =>
  `<article class="headline-item"><time dateTime="${iso}">x</time><div><div class="headline-meta">${meta}</div><h3><a href="${href}" rel="noreferrer" target="_blank">${title}<!-- --> <svg></svg></a></h3><p class="headline-why">Why</p></div></article>`;

describe('AI Bubble Index collector', () => {
  it('parses score, band, date, delta, evidence and drivers; skips malformed JSON-LD and non-numeric drivers', () => {
    const r = parseAiBubbleHome(home);
    expect(r).toMatchObject({ score: 62, band: 'elevated', asOf: '2026-12-16', delta: -3, evidenceCount: 7 });
    expect(r.drivers).toEqual([
      { name: 'Valuation pressure', value: 65 },
      { name: 'Attention intensity', value: 100 },
    ]);
  });

  it('treats a missing delta as 0 and throws when the hero sentence is gone', () => {
    expect(parseAiBubbleHome(home.replace('<span>-3</span> since prior reading', '')).delta).toBe(0);
    expect(() => parseAiBubbleHome('<html>redesigned</html>')).toThrow(/hero reading/);
    expect(() => parseAiBubbleHome(home.replace('elevated', 'wobbly'))).toThrow(/hero reading/);
  });

  it('parses headlines newest-first, decodes entities, drops unsafe links', () => {
    const html =
      article('2026-12-15T11:00:00.000Z', 'https://example.com/a?oc=5&amp;x=1', 'Micron&#x27;s report') +
      article('2026-12-15T18:00:00.000Z', 'https://example.com/b', 'Oracle jumps') +
      article('2026-12-15T19:00:00.000Z', 'javascript:alert(1)', 'Bad') +
      article('not-a-date', 'https://example.com/c', 'No date');
    const out = parseAiBubbleSignals(html);
    expect(out.map((h) => h.title)).toEqual(['Oracle jumps', "Micron's report"]);
    expect(out[0]).toMatchObject({ source: 'Reuters', topic: 'AI valuations', company: 'Oracle', url: 'https://example.com/b' });
    expect(out[1].url).toBe('https://example.com/a?oc=5&x=1');
  });
});
