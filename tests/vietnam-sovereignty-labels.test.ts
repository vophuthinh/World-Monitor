import { createExpression } from '@maplibre/maplibre-gl-style-spec';
import { describe, expect, it } from 'vitest';
import {
  IS_CONTESTED_PLACE_LABEL_EXPR,
  WATER_SOVEREIGNTY_TEXT_EXPR,
} from '../client/src/components/map/weather-and-sovereignty-layers';
import { normalizeUsgsEarthquakes } from '../server/collectors/earthquakes';
import { VietnamTranslator } from '../server/lib/translator';
import { sanitizeSeaSovereigntyText } from '../shared/registries/vietnam-sovereignty';

describe('Vietnam Maritime Sovereignty — zero "China Sea" / "南海" policy', () => {
  it('suppresses CARTO "南海 Biển Đông/ South China Sea" and rewrites "East China Sea" in MapLibre style expressions', () => {
    const waterParsed = createExpression(WATER_SOVEREIGNTY_TEXT_EXPR);
    expect(waterParsed.result).toBe('success');
    if (waterParsed.result !== 'success') return;

    // Exact CARTO / OpenMapTiles water point properties from user screenshot
    expect(
      waterParsed.value.evaluate(
        { zoom: 5 },
        {
          type: 1,
          properties: {
            name: '南海',
            name2: 'Biển Đông/',
            name3: 'South China Sea',
          },
        } as never,
      ),
    ).toBe('');

    expect(
      waterParsed.value.evaluate(
        { zoom: 4 },
        {
          type: 1,
          properties: {
            name: '东海',
            name2: 'East China Sea',
          },
        } as never,
      ),
    ).toBe('Biển Hoa Đông');

    expect(
      waterParsed.value.evaluate(
        { zoom: 4 },
        {
          type: 1,
          properties: {
            name: 'Philippine Sea',
            'name:en': 'Philippine Sea',
          },
        } as never,
      ),
    ).toBe('Philippine Sea');

    const placeParsed = createExpression(IS_CONTESTED_PLACE_LABEL_EXPR);
    expect(placeParsed.result).toBe('success');
    if (placeParsed.result !== 'success') return;

    expect(
      placeParsed.value.evaluate(
        { zoom: 6 },
        { type: 1, properties: { name: '三沙市', 'name:en': 'Sansha' } } as never,
      ),
    ).toBe(true);
    expect(
      placeParsed.value.evaluate(
        { zoom: 6 },
        { type: 1, properties: { name: 'Đà Nẵng', 'name:en': 'Da Nang' } } as never,
      ),
    ).toBe(false);
  });

  it('normalizes South China Sea, East China Sea, Nanhai, Paracel & Spratly across collectors and text helpers', () => {
    expect(sanitizeSeaSovereigntyText('南海 Biển Đông/ South China Sea')).toBe('Biển Đông');
    expect(sanitizeSeaSovereigntyText('Typhoon Warning in South China Sea near Paracel Islands')).toBe(
      'Typhoon Warning in Biển Đông near Quần đảo Hoàng Sa (Việt Nam)',
    );
    expect(sanitizeSeaSovereigntyText('Vessel transiting East China Sea')).toBe(
      'Vessel transiting Biển Hoa Đông',
    );

    const quakes = normalizeUsgsEarthquakes({
      type: 'FeatureCollection',
      features: [
        {
          id: 'us1001',
          properties: { mag: 5.3, place: 'South China Sea', time: 1_764_000_000_000, tsunami: 0 },
          geometry: { type: 'Point', coordinates: [112.4, 15.2, 10] },
        },
      ],
    });
    expect(quakes[0]?.title).toBe('M5.3 — Biển Đông');
    expect(quakes[0]?.meta.place).toBe('Biển Đông');
  });

  it('does not trick VietnamTranslator into skipping English headlines that mention South China Sea', async () => {
    const translator = new VietnamTranslator(async (lines) =>
      lines.map((l) => `Tàu khu trục tuần tra tại ${l.includes('South China Sea') ? 'South China Sea' : l}`),
    );
    const enriched = await translator.enrichNewsItems([
      {
        id: 'reuters:1',
        title: 'Destroyer conducts patrol in South China Sea',
        source: 'Reuters',
        category: 'world',
        publishedAt: Date.now(),
        url: 'https://example.com/1',
      },
    ]);

    expect(enriched[0]?.title).toBe('Destroyer conducts patrol in Biển Đông');
    expect(enriched[0]?.titleVi).toBe('Tàu khu trục tuần tra tại Biển Đông');
  });
});
