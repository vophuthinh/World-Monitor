// @vitest-environment jsdom
import { describe, it, expect } from 'vitest';
import { renderToStaticMarkup } from 'react-dom/server';
import { UpcomingLegalCard, CityWeatherCard } from '../client/src/components/right-panel/HomeSideCards';
import type { PolicyLegalSnapshot, VietnamEnvSnapshot } from '../shared/types';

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

describe('CityWeatherCard', () => {
  it('shows the storm icon on a wind warning with a normal weather code', () => {
    const render = (stormWarning: boolean) =>
      renderToStaticMarkup(
        <CityWeatherCard
          env={{ locations: [{ id: 'vn-hcmc', name: 'TP.HCM', weatherCode: 1, weatherLabel: 'Ít mây', tempC: 30, stormWarning }] } as unknown as VietnamEnvSnapshot}
        />,
      );
    expect(render(true)).toContain('text-amber-300');
    expect(render(false)).not.toContain('text-amber-300');
  });
});
