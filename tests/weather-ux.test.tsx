// @vitest-environment jsdom
import { act } from 'react';
import { createRoot } from 'react-dom/client';
import { describe, expect, it, vi } from 'vitest';
import {
  buildRadarZoomOpacity,
  upgradeRadarTileHiDpi,
  vietnamWeatherStationsToFeatures,
} from '../client/src/components/map/weather-and-sovereignty-layers';
import { VietnamEnvSection } from '../client/src/components/right-panel/VietnamEnvSection';
import { SpotWeatherCard, WeatherMapHud } from '../client/src/components/WeatherMapHud';
import { VIETNAM_STATIONS } from '../server/collectors/vietnam-env-outages';
import { normalizeSpotWeatherPayload, resolveNearestPlaceHint } from '../server/lib/spot-weather';
import type { SpotWeatherResult, VietnamEnvLocation } from '../shared/types';

Object.assign(globalThis, { IS_REACT_ACT_ENVIRONMENT: true });

describe('Expanded 15-station Vietnam & East Sea weather UX + Spot Weather probe', () => {
  it('covers Mekong Delta (Cần Thơ, Cà Mau), Central Highlands, North-Central and strategic islands with 15 stations', () => {
    expect(VIETNAM_STATIONS).toHaveLength(15);
    const ids = VIETNAM_STATIONS.map((s) => s.id);
    // Legacy 0..5 order preserved
    expect(ids.slice(0, 6)).toEqual([
      'vn-hcmc',
      'vn-hanoi',
      'vn-danang',
      'vn-haiphong',
      'vn-hoang-sa',
      'vn-truong-sa',
    ]);
    expect(ids).toContain('vn-cantho');
    expect(ids).toContain('vn-camau');
    expect(ids).toContain('vn-pleiku');
    expect(ids).toContain('vn-phuquoc');
    expect(ids).toContain('vn-condao');
    expect(ids).toContain('vn-bachlongvi');
  });

  it('resolves local Mekong Delta place hints (Trà Vinh / Tiểu Cần / Sóc Trăng) and normalizes Open-Meteo spot weather', () => {
    expect(resolveNearestPlaceHint(9.813, 106.191)).toContain('Tiểu Cần · Trà Vinh');
    expect(resolveNearestPlaceHint(9.92, 106.33)).toContain('Trà Vinh');

    const now = Date.parse('2026-12-05T06:15:00Z'); // 13:15 ICT
    const normalized = normalizeSpotWeatherPayload(
      9.813,
      106.191,
      {
        utc_offset_seconds: 7 * 3600,
        current: {
          temperature_2m: 28.4,
          apparent_temperature: 33.2,
          relative_humidity_2m: 86,
          precipitation: 6.4,
          cloud_cover: 92,
          uv_index: 4.5,
          wind_speed_10m: 24,
          wind_direction_10m: 135,
          wind_gusts_10m: 44,
          weather_code: 80,
        },
        daily: { precipitation_probability_max: [82] },
        hourly: {
          time: ['2026-12-05T13:00', '2026-12-05T14:00', '2026-12-05T15:00'],
          temperature_2m: [28.4, 27.9, 27.5],
          precipitation: [6.4, 3.2, 0],
          precipitation_probability: [85, 65, 20],
          wind_speed_10m: [24, 20, 14],
        },
      },
      null,
      now,
    );

    expect(normalized).toMatchObject({
      placeHint: 'Tiểu Cần · Trà Vinh',
      tempC: 28.4,
      feelsLikeC: 33.2,
      precipMm: 6.4,
      rainProbPct: 82,
      windDirLabel: 'ĐN',
      weatherLabel: 'Mưa rào',
      stormWarning: false,
    });
    expect(normalized.hourly).toHaveLength(3);
    expect(normalized.hourly[0].rainMm).toBe(6.4);
  });

  it('upgrades RainViewer tiles to 512px HiDPI, attenuates zoom opacity at z>=8.8, and creates readable vector station badges', () => {
    const upgraded = upgradeRadarTileHiDpi('https://tilecache.rainviewer.com/v2/radar/123/256/{z}/{x}/{y}/6/1_1.png');
    expect(upgraded.tileSize).toBe(512);
    expect(upgraded.url).toContain('/512/{z}/{x}/{y}/');

    const expr = buildRadarZoomOpacity(0.6) as unknown[];
    expect(expr[0]).toBe('interpolate');
    // At zoom 2 and 7 -> 0.6; at zoom 10.5 -> ~0.156 (much softer than 0.6 so stretched tiles never pixel-block)
    expect(expr).toContain(0.6);
    const z10Idx = expr.indexOf(10.5);
    expect(Number(expr[z10Idx + 1])).toBeLessThan(0.25);

    const sampleLoc: VietnamEnvLocation = {
      id: 'vn-cantho',
      name: 'Cần Thơ · ĐBSCL',
      region: 'mainland',
      lat: 10.0452,
      lon: 105.7469,
      tempC: 29.6,
      precipMm: 3.8,
      windKmh: 18,
      windGustKmh: 32,
      windDirLabel: 'TN',
      beaufortScale: 4,
      weatherCode: 80,
      weatherLabel: 'Mưa rào',
      stormWarning: false,
    };
    const features = vietnamWeatherStationsToFeatures([sampleLoc], 1_700_000_000_000);
    expect(features).toHaveLength(1);
    expect(features[0].layer).toBe('weatherStation');
    expect(features[0].severity).toBe('high');
    expect(String(features[0].meta.shortName)).toContain('Cần Thơ 30°C');
    expect(String(features[0].meta.shortName)).toContain('Mưa rào 3.8mm');
  });

  it('renders WeatherMapHud intensity legend, toggles, SpotWeatherCard 6h rain bars, and VietnamEnvSection region filters', async () => {
    const container = document.createElement('div');
    document.body.appendChild(container);
    const root = createRoot(container);

    const toggleStations = vi.fn();
    const toggleSpot = vi.fn();
    const spotSample: SpotWeatherResult = {
      lat: 9.813,
      lon: 106.191,
      placeHint: 'Gần Tiểu Cần · Trà Vinh (~4 km)',
      tempC: 28.5,
      feelsLikeC: 33.0,
      humidityPct: 85,
      precipMm: 5.2,
      rainProbPct: 80,
      windKmh: 22,
      windGustKmh: 38,
      windDirLabel: 'ĐN',
      beaufortScale: 4,
      weatherCode: 80,
      weatherLabel: 'Mưa rào',
      stormWarning: false,
      hourly: [
        { time: '2026-12-05T13:00', tempC: 28.5, rainMm: 5.2, rainProbPct: 80, windKmh: 22 },
        { time: '2026-12-05T14:00', tempC: 28.0, rainMm: 1.4, rainProbPct: 55, windKmh: 18 },
      ],
      observedAt: Date.now(),
    };

    const manyStations: VietnamEnvLocation[] = VIETNAM_STATIONS.map((st, idx) => ({
      id: st.id,
      name: st.name,
      region: st.region,
      lat: st.lat,
      lon: st.lon,
      tempC: 27 + (idx % 5),
      windKmh: 14,
      windGustKmh: 24,
      beaufortScale: 3,
      weatherCode: idx === 6 ? 80 : 1,
      weatherLabel: idx === 6 ? 'Mưa rào' : 'Ít mây',
      stormWarning: false,
    }));

    try {
      await act(async () => {
        root.render(
          <div>
            <WeatherMapHud
              weatherRadar={{
                host: 'https://tilecache.rainviewer.com',
                path: '/v2/radar/1',
                tileUrlTemplate: 'https://tilecache.rainviewer.com/v2/radar/1/256/{z}/{x}/{y}/6/1_1.png',
                frameTime: 1_700_000_000,
                generatedAt: 1_700_000_000_000,
                pastFrames: [
                  { time: 1_699_999_400, path: '/v2/radar/0', tileUrlTemplate: 't0' },
                  { time: 1_700_000_000, path: '/v2/radar/1', tileUrlTemplate: 't1' },
                ],
              }}
              radarFrames={[
                { time: 1_699_999_400, path: '/v2/radar/0', tileUrlTemplate: 't0' },
                { time: 1_700_000_000, path: '/v2/radar/1', tileUrlTemplate: 't1' },
              ]}
              radarFrameIndex={1}
              radarPlaying={false}
              onToggleRadarPlay={vi.fn()}
              onChangeRadarFrame={vi.fn()}
              showWeatherStations={true}
              onToggleWeatherStations={toggleStations}
              spotProbeEnabled={true}
              onToggleSpotProbe={toggleSpot}
            />
            <SpotWeatherCard
              coords={{ lat: 9.813, lon: 106.191 }}
              data={spotSample}
              loading={false}
              error={null}
              onRetry={vi.fn()}
              onClose={vi.fn()}
            />
            <VietnamEnvSection
              vietnamEnv={{
                locations: manyStations,
                maxSeaGustKmh: 28,
                updatedAt: 1_700_000_000_000,
              }}
              onFlyToLocation={vi.fn()}
            />
          </div>,
        );
      });

      const text = container.textContent ?? '';
      expect(text).toContain('Mưa nhỏ');
      expect(text).toContain('Mưa vừa');
      expect(text).toContain('Mưa to');
      expect(text).toContain('Mưa rất to · Dông');
      expect(text).toContain('Gần Tiểu Cần · Trà Vinh (~4 km)');
      expect(text).toContain('5.2 mm/h');
      expect(text).toContain('1/15 trạm đang mưa');

      // Switch VietnamEnvSection filter to Nam Bộ & ĐBSCL
      const mekongBtn = [...container.querySelectorAll('button')].find((b) =>
        b.textContent?.includes('Nam Bộ & ĐBSCL'),
      )!;
      await act(async () => {
        mekongBtn.click();
      });
      expect(container.textContent).toContain('Cần Thơ · ĐBSCL');
      expect(container.textContent).toContain('Mũi Cà Mau');
    } finally {
      await act(async () => root.unmount());
      container.remove();
    }
  });
});
