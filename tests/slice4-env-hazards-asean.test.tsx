// @vitest-environment jsdom
import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import {
  fetchVietnamReservoirs,
  fetchVietnamAirportMetars,
  normalizeVietnamAirportMetars,
  parseEvnReservoirsHtml,
} from '../server/collectors/vietnam-reservoirs-metar';
import {
  fetchVietnamEnvironment,
  normalizeRiverDischarge,
} from '../server/collectors/vietnam-env-outages';
import { resetForecastEnsembleCache } from '../server/collectors/forecast-ensemble';
import {
  fetchNaturalEvents,
  normalizeHkoCycloneSituation,
  normalizeJmaTyphoons,
  normalizeWhoDiseaseOutbreaks,
  parseJtwcCycloneRss,
} from '../server/collectors/natural-events';
import { matchGeoLocation } from '../server/collectors/news/feeds';
import { computeCountryInstabilityScores, groupNewsByCountry } from '../shared/intelligence';
import type { GeoPointFeature, VietnamEnvSnapshot } from '../shared/types';
import { LiveIntelTab } from '../client/src/components/right-panel/LiveIntelTab';
import { RegionalHazardsSection } from '../client/src/components/right-panel/RegionalHazardsSection';
import { VietnamEnvSection } from '../client/src/components/right-panel/VietnamEnvSection';

describe('Slice 4: EVN Hydropower Reservoirs, VN Airport METARs & Mekong Cần Thơ Discharge', () => {
  afterEach(() => {
    vi.restoreAllMocks();
    vi.unstubAllGlobals();
    resetForecastEnsembleCache();
  });

  it('parses EVN hydropower reservoir HTML rows with regional headers, useful storage %, spilling flags, and skips headers/legends', () => {
    const sampleHtml = `
      <table>
        <tr><th>Tên hồ</th><th>Thời điểm</th><th>Htl</th><th>Hdbt</th><th>Hc</th><th>Qve</th><th>ΣQx</th><th>Qxt</th><th>Qxm</th><th>Ncxs</th><th>Ncxm</th></tr>
        <tr><td colspan="11">Đông Bắc Bộ</td></tr>
        <tr>
          <td>Tuyên Quang Đồng bộ lúc: 14:15 17/12</td>
          <td>17/12 13:00</td>
          <td>119.51</td>
          <td>120</td>
          <td>90</td>
          <td>233</td>
          <td>565.78</td>
          <td>0</td>
          <td>565.78</td>
          <td>0</td>
          <td>0</td>
        </tr>
        <tr><td colspan="11">Tây Bắc Bộ</td></tr>
        <tr>
          <td>Hòa Bình Đồng bộ lúc: 14:20 17/12</td>
          <td>17/12 14:00</td>
          <td>116.4</td>
          <td>117</td>
          <td>80</td>
          <td>1850</td>
          <td>3920.5</td>
          <td>1720.5</td>
          <td>2200</td>
          <td>1</td>
          <td>0</td>
        </tr>
        <tr>
          <td>Sơn La Đồng bộ lúc: 14:20 17/12</td>
          <td>17/12 14:00</td>
          <td>214.8</td>
          <td>215</td>
          <td>175</td>
          <td>1620</td>
          <td>1590</td>
          <td>0</td>
          <td>1590</td>
          <td>0</td>
          <td>0</td>
        </tr>
        <tr><td colspan="11">Chú thích ký hiệu: Htl: Mực nước thượng lưu (m); Hdbt: Mực nước dâng bình thường (m)</td></tr>
      </table>
    `;

    const dams = parseEvnReservoirsHtml(sampleHtml);
    expect(dams).toHaveLength(3);

    expect(dams[0]).toMatchObject({
      name: 'Tuyên Quang',
      region: 'Đông Bắc Bộ',
      syncedAtLabel: '14:15 17/12',
      observedLabel: '17/12 13:00',
      waterLevelM: 119.51,
      normalLevelM: 120,
      deadLevelM: 90,
      usefulStoragePct: 98.4,
      inflowM3s: 233,
      totalDischargeM3s: 565.78,
      spillwayDischargeM3s: 0,
      turbineDischargeM3s: 565.78,
      deepGatesOpen: 0,
      surfaceGatesOpen: 0,
      isSpilling: false,
    });

    expect(dams[1]).toMatchObject({
      name: 'Hòa Bình',
      region: 'Tây Bắc Bộ',
      spillwayDischargeM3s: 1720.5,
      deepGatesOpen: 1,
      isSpilling: true,
    });
    expect(dams[1].usefulStoragePct).toBeCloseTo(98.4, 1);

    expect(dams[2]).toMatchObject({
      name: 'Sơn La',
      region: 'Tây Bắc Bộ',
      usefulStoragePct: 99.5,
      isSpilling: false,
    });
  });

  it('normalizes 5 Vietnam international airport METARs in canonical order with flight categories and Unix ms timestamps', () => {
    const metars = normalizeVietnamAirportMetars([
      {
        icaoId: 'VVPQ',
        fltCat: 'VFR',
        temp: 29,
        dewp: 24,
        wdir: 'VRB',
        wspd: 5,
        wgst: null,
        visib: '6+',
        altim: 1010.2,
        obsTime: 1797489000,
        rawOb: 'METAR VVPQ 170630Z VRB05KT 9999 FEW018 29/24 Q1010 NOSIG',
      },
      {
        icaoId: 'VVNB',
        fltCat: 'MVFR',
        temp: 16,
        dewp: 13,
        wdir: 60,
        wspd: 8,
        wgst: 18,
        visib: '6+',
        altim: 1018,
        obsTime: 1797489000,
        rawOb: 'METAR VVNB 170630Z 06008G18KT 9999 FEW012 SCT017 OVC020 16/13 Q1018 NOSIG',
      },
    ]);

    expect(metars.map((m) => m.icaoId)).toEqual(['VVNB', 'VVPQ']);
    expect(metars[0]).toMatchObject({
      icaoId: 'VVNB',
      name: 'Nội Bài (Hà Nội)',
      flightCategory: 'MVFR',
      tempC: 16,
      dewpointC: 13,
      windDirDeg: 60,
      windSpeedKt: 8,
      windGustKt: 18,
      visibility: '6+',
      altimeterHpa: 1018,
      observedAt: 1797489000 * 1000,
    });
    expect(metars[1]).toMatchObject({
      icaoId: 'VVPQ',
      name: 'Phú Quốc',
      flightCategory: 'VFR',
      tempC: 29,
      windSpeedKt: 5,
    });
    expect(metars[1].windDirDeg).toBeUndefined();
  });

  it('supports Cần Thơ (Mekong / Sông Hậu) in normalizeRiverDischarge and retains prev reservoirs & airports on upstream failure', async () => {
    const rivers = normalizeRiverDischarge([
      { latitude: 10.775, longitude: 106.725, daily: { time: ['2026-12-17'], river_discharge: [410] } },
      { latitude: 20.975, longitude: 105.875, daily: { time: ['2026-12-17'], river_discharge: [1420] } },
      { latitude: 10.05, longitude: 105.775, daily: { time: ['2026-12-17'], river_discharge: [8950] } },
    ]);
    expect(rivers).toHaveLength(3);
    expect(rivers[2].city).toContain('Cần Thơ');
    expect(rivers[2].forecast[0].dischargeM3s).toBe(8950);

    const forecast = Array.from({ length: 15 }, () => ({
      current: { temperature_2m: 26, wind_speed_10m: 10 },
    }));

    let failSubsources = false;
    vi.stubGlobal(
      'fetch',
      vi.fn(async (input: RequestInfo | URL) => {
        const u = String(input);
        if (u.includes('api.open-meteo.com/v1/forecast') && !u.includes('models=')) {
          return new Response(JSON.stringify(forecast), { status: 200 });
        }
        if (u.includes('hochuathuydien.evn.com.vn')) {
          if (failSubsources) return new Response('gateway timeout', { status: 503 });
          return new Response(
            `<table>
              <tr><td>Đông Nam Bộ</td></tr>
              <tr><td>Trị An Đồng bộ lúc: 14:00 17/12</td><td>17/12 14:00</td><td>61.8</td><td>62</td><td>50</td><td>410</td><td>390</td><td>0</td><td>390</td><td>0</td><td>0</td></tr>
            </table>`,
            { status: 200 },
          );
        }
        if (u.includes('aviationweather.gov/api/data/metar')) {
          if (failSubsources) return new Response('error', { status: 502 });
          return new Response(
            JSON.stringify([
              {
                icaoId: 'VVTS',
                fltCat: 'VFR',
                temp: 31,
                dewp: 23,
                wdir: 120,
                wspd: 9,
                wgst: null,
                visib: '6+',
                altim: 1011,
                obsTime: 1797489000,
                rawOb: 'METAR VVTS 170630Z 12009KT 9999 SCT020 31/23 Q1011 NOSIG',
              },
            ]),
            { status: 200 },
          );
        }
        return new Response('[]', { status: 200 });
      }),
    );

    const fresh = await fetchVietnamEnvironment();
    expect(fresh.reservoirs).toHaveLength(1);
    expect(fresh.reservoirs?.[0].name).toBe('Trị An');
    expect(fresh.reservoirsRetained).toBeUndefined();
    expect(fresh.airports).toHaveLength(1);
    expect(fresh.airports?.[0].name).toBe('Tân Sơn Nhất (TP.HCM)');
    expect(fresh.airportsRetained).toBeUndefined();

    // Now simulate EVN failing / returning 0 dams and METAR failing -> retains previous!
    failSubsources = true;
    const retained = await fetchVietnamEnvironment(fresh);
    expect(retained.reservoirs).toEqual(fresh.reservoirs);
    expect(retained.reservoirsRetained).toBe(true);
    expect(retained.airports).toEqual(fresh.airports);
    expect(retained.airportsRetained).toBe(true);

    // Direct helper error isolation
    await expect(fetchVietnamReservoirs()).resolves.toEqual([]);
    await expect(fetchVietnamAirportMetars()).resolves.toEqual([]);
  });
});

describe('Slice 4: Western Pacific / Biển Đông Typhoons (JMA, JTWC, HKO) & WHO Disease Outbreak News', () => {
  const fixedNow = Date.parse('2026-12-17T08:00:00Z');

  afterEach(() => {
    vi.restoreAllMocks();
    vi.unstubAllGlobals();
  });

  it('normalizes JMA targetTc.json active typhoons and handles empty [] cleanly', () => {
    expect(normalizeJmaTyphoons([], fixedNow)).toEqual([]);
    const features = normalizeJmaTyphoons(
      [
        {
          tropicalCycloneId: 'TC2628',
          enName: 'Pabuk',
          latitude: 14.8,
          longitude: 113.4,
          pressure: 970,
          maxWind: 70,
        },
        {
          id: 'TC2629',
          name: 'TD-a',
        },
      ],
      fixedNow,
    );
    expect(features).toHaveLength(2);
    expect(features[0]).toMatchObject({
      layer: 'natural',
      source: 'JMA Typhoon',
      category: 'severeStorms',
      lat: 14.8,
      lon: 113.4,
      severity: 'critical',
    });
    expect(features[0].title).toContain('Pabuk');
    // Defaults to WPAC [18.0, 118.0] when coordinates are omitted
    expect(features[1].lat).toBe(18.0);
    expect(features[1].lon).toBe(118.0);
  });

  it('parses JTWC Tropical Cyclone RSS warnings, skipping "no current tropical" and non-major SH storms', () => {
    const rss = `<?xml version="1.0" encoding="UTF-8"?>
      <rss version="2.0">
        <channel>
          <item>
            <title>Current Northwest Pacific/North Indian Ocean* Systems</title>
            <description>No current tropical cyclone warnings.</description>
          </item>
          <item>
            <title>Tropical Cyclone SH05 (Chido) Warning #03</title>
            <description>Located near 15.2S 62.4E with max winds 45 kt.</description>
            <link>https://www.metoc.navy.mil/jtwc/products/sh0526web.txt</link>
          </item>
          <item>
            <title>Typhoon WP28 (Pabuk) Warning #07</title>
            <description>Located near 15.6N 112.9E over the South China Sea, maximum sustained winds 75 kt.</description>
            <link>https://www.metoc.navy.mil/jtwc/products/wp2826web.txt</link>
            <pubDate>Thu, 17 Dec 2026 06:00:00 GMT</pubDate>
          </item>
          <item>
            <title>Tropical Depression 29W Warning #01</title>
            <description>Developing over Philippine Sea moving westward.</description>
            <link>https://www.metoc.navy.mil/jtwc/products/wp2926web.txt</link>
          </item>
        </channel>
      </rss>`;

    const items = parseJtwcCycloneRss(rss, fixedNow);
    expect(items).toHaveLength(2);
    expect(items[0]).toMatchObject({
      source: 'JTWC',
      category: 'severeStorms',
      lat: 15.6,
      lon: 112.9,
      url: 'https://www.metoc.navy.mil/jtwc/products/wp2826web.txt',
    });
    expect(items[0].subtitle).toContain('Biển Đông');
    // Defaults WPAC warnings without explicit lat/lon to [16.5, 114.5]
    expect(items[1]).toMatchObject({
      source: 'JTWC',
      lat: 16.5,
      lon: 114.5,
    });
  });

  it('emits HKO cyclone feature at [19.5, 114.2] ONLY when generalSituation mentions an active tropical cyclone', () => {
    expect(
      normalizeHkoCycloneSituation(
        { generalSituation: 'Under the influence of the northeast monsoon, the weather is fine and dry over Guangdong.' },
        fixedNow,
      ),
    ).toEqual([]);

    const active = normalizeHkoCycloneSituation(
      {
        generalSituation:
          'Severe Tropical Storm Pabuk over the central part of the South China Sea is moving towards the coast of central Vietnam.',
        updateTime: '2026-12-17T14:00:00+08:00',
      },
      fixedNow,
    );
    expect(active).toHaveLength(1);
    expect(active[0]).toMatchObject({
      source: 'HKO',
      category: 'severeStorms',
      lat: 19.5,
      lon: 114.2,
    });
    expect(active[0].title + ' ' + (active[0].subtitle ?? '')).toContain('Biển Đông');
  });

  it('normalizes WHO Disease Outbreak News with country geolocation and Geneva fallback', async () => {
    const whoPayload = {
      value: [
        {
          Id: 'don-1',
          Title: 'Avian Influenza A(H5N1) - Viet Nam',
          UrlName: '2026-DON540',
          PublicationDateAndTime: '2026-12-16T10:00:00Z',
          Summary: '<p>Human case of avian influenza A(H5N1) notified in Mekong Delta.</p>',
        },
        {
          Id: 'don-2',
          Title: 'Mpox - Democratic Republic of the Congo',
          UrlName: '2026-DON539',
          PublicationDateAndTime: '2026-12-15T10:00:00Z',
          Summary: 'Clade Ib transmission update.',
        },
        {
          Id: 'don-3',
          Title: "WHO's Global Public Health Intelligence Annual Surveillance Update",
          UrlName: '2026-DON538',
          PublicationDateAndTime: '2026-12-14T10:00:00Z',
          Summary: 'Multi-region summary.',
        },
      ],
    };

    const outbreaks = normalizeWhoDiseaseOutbreaks(whoPayload, fixedNow);
    expect(outbreaks).toHaveLength(3);

    expect(outbreaks[0]).toMatchObject({
      layer: 'natural',
      source: 'WHO DON',
      url: 'https://www.who.int/emergencies/disease-outbreak-news/item/2026-DON540',
      meta: {
        eventType: 'disease_outbreak',
        source: 'WHO DON',
        url: 'https://www.who.int/emergencies/disease-outbreak-news/item/2026-DON540',
        summary: 'Human case of avian influenza A(H5N1) notified in Mekong Delta.',
      },
    });
    // Vietnam coordinates (~16, ~108)
    expect(outbreaks[0].lat).toBeGreaterThan(8);
    expect(outbreaks[0].lat).toBeLessThan(24);
    expect(outbreaks[0].lon).toBeGreaterThan(102);
    expect(outbreaks[0].lon).toBeLessThan(115);

    // DRC coordinates (~-4, ~21.7)
    expect(outbreaks[1].lat).toBeLessThan(5);
    expect(outbreaks[1].lon).toBeGreaterThan(12);
    expect(outbreaks[1].lon).toBeLessThan(32);

    // Unspecified/global falls back to Geneva WHO HQ [46.23, 6.13]
    expect(outbreaks[2].lat).toBeCloseTo(46.23, 2);
    expect(outbreaks[2].lon).toBeCloseTo(6.13, 2);

    // Integration through fetchNaturalEvents with isolated failures
    vi.stubGlobal(
      'fetch',
      vi.fn(async (input: RequestInfo | URL) => {
        const u = String(input);
        if (u.includes('eonet.gsfc.nasa.gov')) return new Response(JSON.stringify({ events: [] }), { status: 200 });
        if (u.includes('who.int/api/news/diseaseoutbreaknews')) return new Response(JSON.stringify(whoPayload), { status: 200 });
        if (u.includes('jma.go.jp/bosai/typhoon/data/targetTc.json')) {
          return new Response(JSON.stringify([{ id: 'TC2628', enName: 'Pabuk', lat: 15.1, lon: 113.2 }]), { status: 200 });
        }
        return new Response('unavailable', { status: 503 });
      }),
    );

    const merged = await fetchNaturalEvents();
    expect(merged.some((f) => f.source === 'JMA Typhoon')).toBe(true);
    expect(merged.filter((f) => f.source === 'WHO DON')).toHaveLength(3);
  });
});

describe('Slice 4: Full ASEAN CII Coverage & Expanded GEO_GAZETTEER', () => {
  it('includes TH, MY, ID, KH, LA in CII scores and News-by-Country grouping without polluting existing seeds', () => {
    const cii = computeCountryInstabilityScores({
      geopolitics: [],
      cyberThreats: [],
      news: [
        {
          id: 'kh-1',
          title: 'Phnom Penh hosts Mekong infrastructure talks in Cambodia',
          source: 'CNA',
          category: 'world',
          publishedAt: 1000,
          url: 'https://example.com/kh',
        },
        {
          id: 'la-1',
          title: 'Vientiane expands cross-border rail connectivity in Laos',
          source: 'VTV',
          category: 'world',
          publishedAt: 2000,
          url: 'https://example.com/la',
        },
      ],
    });

    const codes = cii.map((c) => c.code);
    expect(codes).toEqual(expect.arrayContaining(['VN', 'TH', 'MY', 'ID', 'KH', 'LA', 'PH', 'SG', 'MM']));

    const groups = groupNewsByCountry([
      {
        id: 'my-1',
        title: 'Kuala Lumpur semiconductor investment surge in Malaysia',
        source: 'Nikkei',
        category: 'finance',
        publishedAt: 3000,
        url: 'https://example.com/my1',
      },
      {
        id: 'my-2',
        title: 'Johor data center corridor expands in Malaysia',
        source: 'CNA',
        category: 'tech',
        publishedAt: 3200,
        url: 'https://example.com/my2',
      },
      {
        id: 'th-1',
        title: 'Bangkok central bank holds policy rate steady in Thailand',
        source: 'Bangkok Post',
        category: 'finance',
        publishedAt: 2500,
        url: 'https://example.com/th',
      },
      {
        id: 'id-1',
        title: 'Jakarta maritime patrol near Natuna in Indonesia',
        source: 'Antara',
        category: 'world',
        publishedAt: 2000,
        url: 'https://example.com/id',
      },
    ]);
    expect(groups.map((g) => g.code)).toEqual(['MY', 'TH', 'ID']);
  });

  it('geolocates ASEAN capitals/straits and Vietnamese coastal/border provinces in GEO_GAZETTEER', () => {
    expect(matchGeoLocation('Hải quan Quảng Ninh thông quan hàng hóa tại Móng Cái')?.name).toContain('Quảng Ninh');
    expect(matchGeoLocation('Cửa khẩu Hữu Nghị Lạng Sơn tăng năng lực thông quan')?.name).toContain('Lạng Sơn');
    expect(matchGeoLocation('Tàu tuần tra cập cảng quốc tế Cam Ranh, Khánh Hòa')?.name).toMatch(/Khánh Hòa|Cam Ranh/);
    expect(matchGeoLocation('Đảo Phú Quốc đón đường bay quốc tế mới')?.name).toContain('Phú Quốc');
    expect(matchGeoLocation('Cần Thơ đẩy mạnh logistics sông Hậu')?.name).toContain('Cần Thơ');
    expect(matchGeoLocation('Hội nghị thượng đỉnh tại Kuala Lumpur, Malaysia')?.name).toContain('Malaysia');
    expect(matchGeoLocation('Phnom Penh công bố quy hoạch giao thông mới')?.name).toContain('Campuchia');
    expect(matchGeoLocation('Đường sắt kết nối Viêng Chăn với cảng Vũng Áng')?.name).toContain('Lào');
  });
});

describe('Slice 4 UI: RegionalHazardsSection, VietnamEnvSection (EVN + METAR) & LiveIntelTab Wiring', () => {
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

  it('renders EVN reservoirs (spilling + strategic dams) and 5 VN airport METAR badges with rawOb tooltips in VietnamEnvSection', async () => {
    const snapshot: VietnamEnvSnapshot = {
      updatedAt: Date.now(),
      maxSeaGustKmh: 28,
      locations: [
        {
          id: 'vn-hanoi',
          name: 'Hà Nội',
          region: 'mainland',
          lat: 21.0285,
          lon: 105.8542,
          tempC: 17.5,
          windKmh: 12,
          windGustKmh: 18,
          beaufortScale: 3,
          weatherCode: 2,
          weatherLabel: 'Ít mây',
          stormWarning: false,
        },
      ],
      reservoirs: [
        {
          id: 'evn:tuyen-quang',
          name: 'Tuyên Quang',
          region: 'Đông Bắc Bộ',
          syncedAtLabel: '14:15 17/12',
          observedLabel: '17/12 13:00',
          waterLevelM: 119.51,
          normalLevelM: 120,
          deadLevelM: 90,
          usefulStoragePct: 98.4,
          inflowM3s: 233,
          totalDischargeM3s: 565.78,
          spillwayDischargeM3s: 0,
          turbineDischargeM3s: 565.78,
          deepGatesOpen: 0,
          surfaceGatesOpen: 0,
          isSpilling: false,
        },
        {
          id: 'evn:hoa-binh',
          name: 'Hòa Bình',
          region: 'Tây Bắc Bộ',
          observedLabel: '17/12 14:00',
          waterLevelM: 116.5,
          normalLevelM: 117,
          deadLevelM: 80,
          usefulStoragePct: 98.6,
          inflowM3s: 1900,
          totalDischargeM3s: 3800,
          spillwayDischargeM3s: 1600,
          turbineDischargeM3s: 2200,
          deepGatesOpen: 1,
          surfaceGatesOpen: 0,
          isSpilling: true,
        },
      ],
      airports: [
        {
          icaoId: 'VVNB',
          name: 'Nội Bài (Hà Nội)',
          flightCategory: 'MVFR',
          tempC: 16,
          dewpointC: 13,
          windDirDeg: 60,
          windSpeedKt: 8,
          altimeterHpa: 1018,
          rawOb: 'METAR VVNB 170630Z 06008KT 9999 OVC020 16/13 Q1018 NOSIG',
        },
        {
          icaoId: 'VVTS',
          name: 'Tân Sơn Nhất (TP.HCM)',
          flightCategory: 'VFR',
          tempC: 31,
          windSpeedKt: 10,
          altimeterHpa: 1011,
          rawOb: 'METAR VVTS 170630Z 12010KT 9999 SCT025 31/23 Q1011 NOSIG',
        },
      ],
    };

    await act(async () => {
      root.render(<VietnamEnvSection vietnamEnv={snapshot} />);
    });

    expect(container.textContent).toContain('Hồ chứa Thủy điện EVN');
    expect(container.textContent).toContain('Hòa Bình');
    expect(container.textContent).toContain('Tuyên Quang');
    expect(container.textContent).toMatch(/1.*xả tràn/i);

    expect(container.textContent).toContain('METAR');
    expect(container.textContent).toContain('VVNB');
    expect(container.textContent).toContain('MVFR');
    expect(container.textContent).toContain('1018 hPa');
    const metarEl = container.querySelector('[title*="METAR VVNB 170630Z"]');
    expect(metarEl).not.toBeNull();
  });

  it('prioritizes regional Biển Đông/ASEAN hazards and filters across Tất cả, Bão & Thiên tai, Động đất USGS, and Dịch tễ WHO tabs on LiveIntelTab', async () => {
    const now = Date.now();
    const earthquakes: GeoPointFeature[] = [
      {
        id: 'eq:micro-us',
        layer: 'earthquakes',
        title: 'M2.9 — 12km NW of The Geysers, CA',
        subtitle: 'Độ sâu 2.1 km',
        category: 'seismic',
        severity: 'low',
        lat: 38.8,
        lon: -122.8,
        timestamp: now - 10_000,
        source: 'USGS Earthquake Hazards Program',
        url: 'https://earthquake.usgs.gov/earthquakes/eventpage/nc1',
        magnitude: 2.9,
        meta: { magnitude: 2.9 },
      },
      {
        id: 'eq:luzon-reg',
        layer: 'earthquakes',
        title: 'M4.9 — West of Luzon, Philippines',
        subtitle: 'Độ sâu 18.0 km',
        category: 'seismic',
        severity: 'medium',
        lat: 16.2,
        lon: 119.5,
        timestamp: now - 120_000,
        source: 'USGS Earthquake Hazards Program',
        url: 'https://earthquake.usgs.gov/earthquakes/eventpage/us1',
        magnitude: 4.9,
        meta: { magnitude: 4.9 },
      },
      {
        id: 'eq:chile-major',
        layer: 'earthquakes',
        title: 'M6.1 — Antofagasta, Chile',
        subtitle: 'Độ sâu 45.0 km',
        category: 'major_quake',
        severity: 'critical',
        lat: -23.6,
        lon: -70.4,
        timestamp: now - 60_000,
        source: 'USGS Earthquake Hazards Program',
        url: 'https://earthquake.usgs.gov/earthquakes/eventpage/us2',
        magnitude: 6.1,
        meta: { magnitude: 6.1 },
      },
    ];

    const natural: GeoPointFeature[] = [
      {
        id: 'jma:TC2628',
        layer: 'natural',
        title: 'Bão Tây Bắc TBD: Pabuk',
        subtitle: 'JMA · 970 hPa · 70 kt',
        category: 'severeStorms',
        severity: 'critical',
        lat: 15.2,
        lon: 113.4,
        timestamp: now - 300_000,
        source: 'JMA Typhoon',
        url: 'https://www.jma.go.jp/bosai/map.html#contents=typhoon&lang=en',
        meta: { provider: 'JMA' },
      },
      {
        id: 'who:2026-DON540',
        layer: 'natural',
        title: 'Avian Influenza A(H5N1) - Viet Nam',
        subtitle: 'WHO Disease Outbreak News',
        category: 'natural',
        severity: 'high',
        lat: 16.0,
        lon: 108.0,
        timestamp: now - 400_000,
        source: 'WHO DON',
        url: 'https://www.who.int/emergencies/disease-outbreak-news/item/2026-DON540',
        meta: {
          eventType: 'disease_outbreak',
          source: 'WHO DON',
          url: 'https://www.who.int/emergencies/disease-outbreak-news/item/2026-DON540',
          summary: 'Human case notified in southern province.',
        },
      },
    ];

    await act(async () => {
      root.render(
        <LiveIntelTab
          predictions={[]}
          news={[]}
          vessels={[]}
          geopolitics={[]}
          cyberThreats={[]}
          earthquakes={earthquakes}
          natural={natural}
          predictionFlashes={{}}
          streamConnected={false}
          translateVi={true}
          onJumpToTechCyber={vi.fn()}
          onJumpToNews={vi.fn()}
        />,
      );
      await import('../client/src/components/right-panel/NewsByCountrySection');
    });

    expect(container.textContent).toContain('Thiên tai · Động đất · Dịch tễ Khu vực & Toàn cầu');
    // Micro-quake M2.9 outside region must be filtered out, while regional M4.9 & global M6.1 appear
    expect(container.textContent).not.toContain('The Geysers');
    expect(container.textContent).toContain('Pabuk');
    expect(container.textContent).toContain('West of Luzon');
    expect(container.textContent).toContain('Antofagasta, Chile');
    expect(container.textContent).toContain('Avian Influenza A(H5N1) - Viet Nam');

    // Test standalone RegionalHazardsSection filter tabs
    await act(async () => {
      root.render(<RegionalHazardsSection earthquakes={earthquakes} natural={natural} />);
    });

    const hazardLinks = [...container.querySelectorAll<HTMLAnchorElement>('a[href]')].map((a) => a.textContent ?? '');
    // Regional Biển Đông typhoon Pabuk ranks ahead of global Chile earthquake
    const pabukIdx = hazardLinks.findIndex((t) => t.includes('Pabuk'));
    const chileIdx = hazardLinks.findIndex((t) => t.includes('Chile'));
    expect(pabukIdx).toBeGreaterThanOrEqual(0);
    expect(chileIdx).toBeGreaterThan(pabukIdx);

    const buttons = [...container.querySelectorAll<HTMLButtonElement>('button')];
    const whoTab = buttons.find((b) => b.textContent?.includes('Dịch tễ WHO'))!;
    const usgsTab = buttons.find((b) => b.textContent?.includes('Động đất USGS'))!;
    const stormTab = buttons.find((b) => b.textContent?.includes('Bão & Thiên tai'))!;
    const allTab = buttons.find((b) => b.textContent?.includes('Tất cả'))!;
    expect(whoTab && usgsTab && stormTab && allTab).toBeTruthy();

    await act(async () => whoTab.click());
    expect(container.textContent).toContain('Avian Influenza A(H5N1) - Viet Nam');
    expect(container.textContent).not.toContain('Antofagasta, Chile');

    await act(async () => usgsTab.click());
    expect(container.textContent).toContain('West of Luzon');
    expect(container.textContent).toContain('Antofagasta, Chile');
    expect(container.textContent).not.toContain('Avian Influenza');

    await act(async () => stormTab.click());
    expect(container.textContent).toContain('Pabuk');
    expect(container.textContent).not.toContain('Antofagasta, Chile');
  });
});
