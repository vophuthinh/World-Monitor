import { afterEach, describe, expect, it, vi } from 'vitest';
import { buildExecutiveBriefingMarkdown, printExecutiveBriefing } from '../client/src/lib/briefing-export';
import type { BootstrapResponse } from '@shared/types';

afterEach(() => vi.unstubAllGlobals());

describe('briefing source links', () => {
  it('gives every news, CVE, policy and HPT line its source URL', () => {
    const data = {
      markets: { quotes: [], crypto: [] },
      news: [{ source: 'A', title: 'news', url: 'https://a.test/1' }],
      techCyber: { items: [{ subCategory: 'cyber', source: 'B', title: 'cve', url: 'https://b.test/2' }] },
      policyLegal: { items: [{ typeBadge: 'ND', title: 'policy', source: 'C', url: 'https://c.test/3' }] },
      hptIntel: { items: [{ badge: 'HPT', title: 'hpt', source: 'D', url: 'https://d.test/4' }] },
    } as unknown as BootstrapResponse;
    const md = buildExecutiveBriefingMarkdown(data);
    for (const url of ['https://a.test/1', 'https://b.test/2', 'https://c.test/3', 'https://d.test/4']) {
      expect(md).toContain(`(${url})`);
    }
  });

  it('makes URLs clickable in the printed report, http(s) only', () => {
    let html = '';
    vi.stubGlobal('window', {});
    const win = { document: { write: (s: string) => (html = s), close() {} }, focus() {}, print() {} };
    printExecutiveBriefing(
      '- x (https://a.test/?q=1&r="2)\n- y (javascript:alert(1))',
      win as unknown as Window,
    );
    expect(html).toContain('<a href="https://a.test/?q=1&amp;r=&quot;2" target="_blank" rel="noopener noreferrer">');
    expect(html).not.toContain('href="javascript:');
  });
});
