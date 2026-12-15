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
    const lines = md.split('\n');
    for (const [title, url] of [['news', 'https://a.test/1'], ['cve', 'https://b.test/2'], ['policy', 'https://c.test/3'], ['hpt', 'https://d.test/4']]) {
      expect(lines.some((l) => l.includes(title) && l.includes(`(${url})`))).toBe(true);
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
