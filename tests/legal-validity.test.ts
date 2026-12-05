import { describe, expect, it } from 'vitest';
import { pickVbplMatches } from '../server/collectors/legal/vn-legal-validity';
import { extractVbcpDocId } from '../server/collectors/legal/vn-legal-graph';

describe('pickVbplMatches', () => {
  it('keeps only the exact document number and formats status and dates', () => {
    const matches = pickVbplMatches(
      [
        { id: '1', docNum: '13/2023/NĐ-CP', effFrom: '2023-07-01T00:00:00', effTo: '2026-01-01T00:00:00', effStatus: { name: 'Hết hiệu lực toàn bộ' } },
        { id: '2', docNum: '113/2023/NĐ-CP' },
      ],
      '13/2023/nđ-cp',
    );
    expect(matches).toHaveLength(1);
    expect(matches[0]).toMatchObject({
      status: 'Hết hiệu lực toàn bộ',
      effectiveFrom: '01/07/2023',
      effectiveTo: '01/01/2026',
      url: 'https://vbpl.vn/van-ban/chi-tiet/1',
    });
  });
});

describe('extractVbcpDocId', () => {
  it('accepts only the exact government host', () => {
    expect(extractVbcpDocId('https://vanban.chinhphu.vn/?pageid=27160&docid=220507&classid=1')).toBe('220507');
    for (const url of [
      'https://evil.example/?x=vanban.chinhphu.vn&pageid=27160&docid=1',
      'https://vanban.chinhphu.vn.evil.example/?pageid=27160&docid=1',
      'https://vanban.chinhphu.vn@127.0.0.1/?pageid=27160&docid=1',
      'not a url',
    ]) {
      expect(extractVbcpDocId(url)).toBeUndefined();
    }
  });
});
