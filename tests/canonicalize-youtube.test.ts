import { describe, expect, it } from 'vitest';
import { canonicalizeNewsUrl } from '../server/collectors/news/dedup';

describe('canonicalizeNewsUrl', () => {
  it('keeps the video id of YouTube watch links apart', () => {
    const a = canonicalizeNewsUrl('https://www.youtube.com/watch?v=AAA&utm_source=x');
    const b = canonicalizeNewsUrl('https://www.youtube.com/watch?v=BBB');
    expect(a).not.toBe(b);
    expect(canonicalizeNewsUrl('https://www.youtube.com/watch?v=AAA')).toBe(a);
  });
  it('still drops tracking params elsewhere', () => {
    expect(canonicalizeNewsUrl('https://example.com/a/?utm_source=x')).toBe('example.com/a');
  });
});
