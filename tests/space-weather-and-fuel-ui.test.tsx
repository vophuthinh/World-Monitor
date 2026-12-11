// @vitest-environment jsdom
import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { SpaceWeatherSection } from '../client/src/components/right-panel/SpaceWeatherSection';
import { VnFuelSection } from '../client/src/components/right-panel/markets/VnFuelSection';

let container: HTMLDivElement;
let root: Root;

beforeEach(() => {
  Object.assign(globalThis, { IS_REACT_ACT_ENVIRONMENT: true });
  container = document.createElement('div');
  document.body.appendChild(container);
  root = createRoot(container);
});

afterEach(async () => {
  await act(async () => root.unmount());
  container.remove();
});

describe('SpaceWeatherSection & VnFuelSection UI', () => {
  it('renders NOAA SWPC telemetry and distinguishes quiet-sun localized GPS interference vs active geomagnetic storms', async () => {
    const onRefresh = vi.fn();
    await act(async () => {
      root.render(
        <SpaceWeatherSection
          spaceWeather={{
            kpCurrent: 2.67,
            kpMax24h: 3.33,
            kpHistory24h: [
              { timeTag: '2026-12-04T21:00:00', kp: 2.33 },
              { timeTag: '2026-12-05T00:00:00', kp: 2.67 },
            ],
            gScale: 0,
            rScale: 0,
            sScale: 0,
            forecastGScale24h: 1,
            forecastRMinorProbPct: 20,
            solarWindSpeedKms: 506,
            imfBtNt: 6,
            imfBzNt: -2,
            solarFluxF107: 122,
            observedAt: Date.now() - 120_000,
            updatedAt: Date.now(),
          }}
          gpsOutagesCount={4}
          onForceRefresh={onRefresh}
        />,
      );
    });

    expect(container.textContent).toContain('THỜI TIẾT KHÔNG GIAN & BÃO TỪ (NOAA SWPC)');
    expect(container.textContent).toContain('506 km/s');
    expect(container.textContent).toContain('4 điểm nhiễu GPS/BGP');

    const refreshBtn = container.querySelector('button');
    expect(refreshBtn).not.toBeNull();
    await act(async () => {
      refreshBtn!.click();
    });
    expect(onRefresh).toHaveBeenCalledWith('space-weather');

    await act(async () => {
      root.render(
        <SpaceWeatherSection
          spaceWeather={{
            kpCurrent: 6.33,
            kpMax24h: 6.33,
            kpHistory24h: [{ timeTag: '2026-12-05T03:00:00', kp: 6.33 }],
            gScale: 2,
            rScale: 1,
            sScale: 0,
            solarWindSpeedKms: 680,
            imfBtNt: 15,
            imfBzNt: -9.5,
            observedAt: Date.now() - 60_000,
            updatedAt: Date.now(),
          }}
          gpsOutagesCount={2}
        />,
      );
    });

    expect(container.textContent).toContain('Cảnh báo bão từ G2 · R1');
    expect(container.textContent).toContain('Cảnh báo tầng điện ly dị thường xích đạo (Biển Đông)');
  });

  it('renders Vietnam retail fuel Zone 1 & Zone 2 prices alongside WTI / Brent crude references', async () => {
    const now = Date.now();
    await act(async () => {
      root.render(
        <VnFuelSection
          markets={{
            quotes: [
              {
                symbol: 'WTI Crude',
                name: 'Dầu thô WTI',
                group: 'commodity',
                price: 69.45,
                changePercent24h: -1.12,
                updatedAt: now,
                source: 'Yahoo',
              },
            ],
            crypto: [],
            fearGreed: null,
            macro: [],
            vnFuel: [
              {
                code: 'RON95_V',
                name: 'Xăng RON 95-V',
                unit: 'đ/lít',
                zone1Vnd: 20880,
                zone2Vnd: 21290,
                changeVnd: -170,
                priceDate: '05/12/2026',
                updatedAt: now,
                source: 'Petrolimex · GiaXangHomNay',
              },
              {
                code: 'DO_005S',
                name: 'Dầu DO 0,05S-II',
                unit: 'đ/lít',
                zone1Vnd: 24780,
                zone2Vnd: 25270,
                changeVnd: 210,
                priceDate: '05/12/2026',
                updatedAt: now,
                source: 'Petrolimex · GiaXangHomNay',
              },
            ],
            updatedAt: now,
          }}
        />,
      );
    });

    expect(container.textContent).toContain('Petrolimex bán lẻ (đ/lít)');
    expect(container.textContent).toContain('Xăng RON 95-V');
    expect(container.textContent).toContain('20.880');
    expect(container.textContent).toContain('WTI:');
    expect(container.textContent).toContain('$69.45');
  });
});
