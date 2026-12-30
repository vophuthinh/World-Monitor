// @vitest-environment jsdom
import { describe, it, expect } from 'vitest';
import { renderToStaticMarkup } from 'react-dom/server';
import { UpcomingLegalCard } from '../client/src/components/right-panel/HomeSideCards';
import type { PolicyLegalSnapshot } from '../shared/types';

const doc = (id: string, title: string, effectiveDate?: string) =>
  ({ id, title, effectiveDate, docCode: `${id}/2026` }) as PolicyLegalSnapshot['items'][number];

describe('UpcomingLegalCard', () => {
  it('lists only documents not yet in force, nearest first', () => {
    const html = renderToStaticMarkup(
      <UpcomingLegalCard
        policy={{ items: [doc('a', 'Xa', '01/01/2099'), doc('b', 'Cũ', '01/01/2000'), doc('c', 'Gần', '01/01/2098'), doc('d', 'Không ngày')] } as PolicyLegalSnapshot}
      />,
    );
    expect(html).not.toContain('Cũ');
    expect(html).not.toContain('Không ngày');
    expect(html.indexOf('Gần')).toBeLessThan(html.indexOf('Xa'));
  });
});
