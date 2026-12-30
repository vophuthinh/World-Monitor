import { describe, it, expect } from 'vitest';
import { isChipCloudItem } from '../client/src/lib/chip-cloud';

describe('isChipCloudItem', () => {
  it('keeps chip and cloud stories and drops the rest of the general tech feed', () => {
    for (const title of ['Moore Threads unveils new GPUs', 'Đài Loan siết xuất khẩu bán dẫn', '摩尔线程发布新芯片', 'Google Cloud outage']) {
      expect(isChipCloudItem({ title }), title).toBe(true);
    }
    for (const title of ["Apple TV's latest canceled shows make sense", 'Why You Keep Getting Stuck on LeetCode', 'Walmart reopens stores in Beijing', 'Chipotle raises prices']) {
      expect(isChipCloudItem({ title }), title).toBe(false);
    }
  });
});
