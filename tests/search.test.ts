import { describe, expect, it } from 'vitest';
import { createSearchMatcher } from '../shared/search';

describe('map search matching', () => {
  it('ignores Vietnamese marks and matches from the start of a word only', () => {
    expect(createSearchMatcher('hoang sa')('Quần đảo Hoàng Sa')).toBe(true);
    expect(createSearchMatcher('da nang')('TP. Đà Nẵng')).toBe(true);
    expect(createSearchMatcher('HPT')('Điều lệ trường THPT')).toBe(false);
    expect(createSearchMatcher('HPT')('HPT: Nghị quyết HĐQT')).toBe(true);
    expect(createSearchMatcher('44228')('CVE-2021-44228')).toBe(true);
    expect(createSearchMatcher('c++ (')('c++ (x)')).toBe(true);
    expect(createSearchMatcher('  ')('abc')).toBe(false);
  });
});
