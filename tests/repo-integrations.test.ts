import { describe, expect, it } from 'vitest';
import { propagateConstellation } from '../shared/orbital';
import { parseGiaXangHomNayHtml, parseWebGiaPetrolimexHtml } from '../server/collectors/markets/vn-fuel';
import { normalizeCelesTrakCatalog } from '../server/collectors/orbital-satellites';
import { deduplicateNewsItems } from '../server/collectors/polymarket-news';
import { normalizeNoaaSpaceWeather } from '../server/collectors/space-weather';
import { normalizeRansomwareLiveVictims } from '../server/collectors/tech-cyber-intel';
import { parseFirstOrgEpssPayload } from '../server/lib/ioc-scanner';

describe('Open-Source Repo Integrations (Multi-Source Velocity, EPSS + Ransomware.live, VietFuel, Satellite-JS SGP4)', () => {
  it('counts genuinely independent outlets in deduplicateNewsItems without inflating sub-feeds of the same publisher', () => {
    const t0 = Date.parse('2026-12-05T02:00:00Z');
    const items = deduplicateNewsItems([
      {
        id: 'vne-1',
        title: 'Ngân hàng Nhà nước công bố gói tín dụng ưu đãi hạ tầng số quốc gia',
        source: 'VnExpress Kinh doanh',
        category: 'finance',
        publishedAt: t0,
        url: 'https://vnexpress.net/goi-tin-dung-ha-tang-so.html',
      },
      {
        id: 'vne-2',
        title: 'Ngân hàng Nhà nước công bố gói tín dụng ưu đãi hạ tầng số quốc gia',
        source: 'VnExpress Tin mới',
        category: 'vietnam',
        publishedAt: t0 + 30_000,
        url: 'https://vnexpress.net/goi-tin-dung-ha-tang-so.html?utm_source=rss',
      },
      {
        id: 'ct-1',
        title: 'Ngân hàng Nhà nước công bố gói tín dụng ưu đãi hạ tầng số quốc gia - Báo Công Thương',
        source: 'Báo Công Thương',
        category: 'finance',
        publishedAt: t0 + 120_000,
        url: 'https://congthuong.vn/goi-tin-dung-ha-tang-so.html',
      },
      {
        id: 'cf-1',
        title: 'Ngân hàng Nhà nước công bố gói tín dụng ưu đãi hạ tầng số...',
        source: 'CafeF Tài chính – NH',
        category: 'finance',
        publishedAt: t0 + 180_000,
        url: 'https://cafef.vn/goi-tin-dung-ha-tang-so.chn',
      },
    ]);

    expect(items).toHaveLength(1);
    // VnExpress Kinh doanh + VnExpress Tin mới count as 1 ("VnExpress") + Báo Công Thương + CafeF = 3 distinct outlets
    expect(items[0].corroborationCount).toBe(3);
    expect(items[0].corroboratedSources).toEqual(['Báo Công Thương', 'CafeF']);
  });

  it('parses FIRST.org EPSS probabilities and normalizes Ransomware.live victims while skipping redacted rows', () => {
    const epssMap = parseFirstOrgEpssPayload({
      data: [{ cve: 'cve-2024-3400', epss: '0.9412000', percentile: '0.9985000' }],
    });
    expect(epssMap.get('CVE-2024-3400')).toEqual({
      epssPercent: 94.12,
      epssPercentile: 99.9,
    });

    const victims = normalizeRansomwareLiveVictims([
      {
        victim: 'S... G...',
        group: 'SilentRansomGroup',
        description: 'Redacted entry - full company name pending disclosure',
        discovered: '2026-12-05T02:00:00Z',
        url: 'https://www.ransomware.live/id/redacted',
      },
      {
        victim: 'Global Logistics Corp',
        group: 'Qilin',
        country: 'US',
        activity: 'Transportation',
        discovered: '2026-12-05T01:30:00Z',
        url: 'https://www.ransomware.live/id/us1',
      },
      {
        victim: 'Mekong Industrial Mfg',
        group: 'LockBit3',
        country: 'VN',
        activity: 'Manufacturing',
        discovered: '2026-12-04T20:00:00Z',
        url: 'https://www.ransomware.live/id/vn1',
      },
    ]);

    expect(victims).toHaveLength(2);
    // VN/APAC victim prioritized first with critical severity and geo-matched coordinates
    expect(victims[0].title).toContain('Mekong Industrial Mfg (VN)');
    expect(victims[0].severity).toBe('critical');
    expect(victims[0].matchedLocation).toContain('Việt Nam');
    expect(victims[1].title).toContain('Global Logistics Corp (US)');
  });

  it('parses Vietnam domestic retail fuel prices from both GiaXangHomNay (with period delta) and WebGia Petrolimex', () => {
    const gxhnHtml = `
      <div>Giá xăng dầu ngày 05/12/2026</div>
      <table class="table-petro">
        <tbody>
          <tr>
            <td><a href="#RON95V">Xăng E10 RON 95 Mức 5</a></td>
            <td>0</td>
            <td>-170</td>
            <td>20,880</td>
            <td>21,290</td>
          </tr>
          <tr>
            <td><a href="#RON92II">Xăng E5 RON 92 Mức 2</a></td>
            <td>0</td>
            <td>-550</td>
            <td>17,840</td>
            <td>18,190</td>
          </tr>
          <tr>
            <td>Dầu DO 0,05S Mức 2</td>
            <td>0</td>
            <td>+210</td>
            <td>24,780</td>
            <td>25,270</td>
          </tr>
        </tbody>
      </table>
    `;
    const primary = parseGiaXangHomNayHtml(gxhnHtml, 1_700_000_000_000);
    expect(primary).toHaveLength(3);
    expect(primary[0]).toMatchObject({
      code: 'E10_RON95_V',
      zone1Vnd: 20880,
      zone2Vnd: 21290,
      changeVnd: -170,
      priceDate: '05/12/2026',
    });
    expect(primary[1]).toMatchObject({
      code: 'E5_RON92',
      zone1Vnd: 17840,
      changeVnd: -550,
    });
    expect(primary[2]).toMatchObject({
      code: 'DO_005S',
      zone1Vnd: 24780,
      changeVnd: 210,
    });

    const webGiaHtml = `
      <table class="table">
        <thead><tr><th>Sản phẩm</th><th>Vùng 1</th><th>Vùng 2</th></tr></thead>
        <tbody>
          <tr><th><a>Xăng E10 RON 95 mức 5</a></th><td>20.880</td><td>21.290</td></tr>
          <tr><th><a>Xăng E10 RON 95 mức 3</a></th><td>18.580</td><td>18.950</td></tr>
          <tr><th><a>Xăng RON 95-III</a></th><td>19.080</td><td>19.460</td></tr>
          <tr><th><a>Dầu DO 0,05S mức 2</a></th><td>24.780</td><td>25.270</td></tr>
        </tbody>
      </table>
    `;
    const fallback = parseWebGiaPetrolimexHtml(webGiaHtml, 1_700_000_000_000);
    // E10 and plain RON 95 rows are separate products: both survive dedup.
    expect(fallback.map((q) => q.code)).toEqual(['RON95_III', 'E10_RON95_V', 'E10_RON95_III', 'DO_005S']);
    expect(fallback[1].zone1Vnd).toBe(20880);
  });

  it('propagates SGP4 orbital positions & antimeridian-safe LEO ground tracks for VNREDSat-1 and VINASAT-2', () => {
    const snap = normalizeCelesTrakCatalog([
      [
        {
          OBJECT_NAME: 'VNREDSAT 1',
          OBJECT_ID: '2013-021B',
          EPOCH: '2026-12-04T20:45:07.225344',
          MEAN_MOTION: 14.69671284,
          ECCENTRICITY: 0.0001421,
          INCLINATION: 98.0342,
          RA_OF_ASC_NODE: 48.1205,
          ARG_OF_PERICENTER: 91.4412,
          MEAN_ANOMALY: 268.6911,
          EPHEMERIS_TYPE: 0,
          CLASSIFICATION_TYPE: 'U',
          NORAD_CAT_ID: 39160,
          ELEMENT_SET_NO: 999,
          REV_AT_EPOCH: 72910,
          BSTAR: 0.0000412,
          MEAN_MOTION_DOT: 0.0000051,
          MEAN_MOTION_DDOT: 0,
        },
        {
          OBJECT_NAME: 'VINASAT-2',
          OBJECT_ID: '2012-023B',
          EPOCH: '2026-12-04T18:00:00.000000',
          MEAN_MOTION: 1.00271234,
          ECCENTRICITY: 0.0002105,
          INCLINATION: 0.0312,
          RA_OF_ASC_NODE: 85.112,
          ARG_OF_PERICENTER: 180.5,
          MEAN_ANOMALY: 120.2,
          NORAD_CAT_ID: 38332,
          BSTAR: 0,
          MEAN_MOTION_DOT: 0,
          MEAN_MOTION_DDOT: 0,
        },
      ],
    ]);

    expect(snap.satellites).toHaveLength(2);
    const propagated = propagateConstellation(snap, Date.parse('2026-12-05T03:00:00Z'), true);
    expect(propagated.points).toHaveLength(2);

    const vnredsat = propagated.points.find((p) => p.id === 'sat:39160')!;
    expect(vnredsat.layer).toBe('orbits');
    expect(vnredsat.meta.isVietnam).toBe(1);
    expect(Number(vnredsat.meta.altitudeKm)).toBeGreaterThan(550);
    expect(Number(vnredsat.meta.altitudeKm)).toBeLessThan(780);

    // LEO VNREDSat-1 generates a ground track; GEO VINASAT-2 (~35,786 km) skips ground-track line
    expect(propagated.tracks).toHaveLength(1);
    expect(propagated.tracks[0].id).toBe('orbit-track:39160');
    for (const seg of propagated.tracks[0].segments) {
      for (let i = 1; i < seg.length; i += 1) {
        expect(Math.abs(seg[i][0] - seg[i - 1][0])).toBeLessThanOrEqual(170);
      }
    }
  });

  it('normalizes NOAA SWPC Kp bars, G/R/S storm scales, L1 solar wind, IMF Bz, and omits missing optional feeds without inventing defaults', () => {
    const now = Date.parse('2026-12-05T04:05:00Z');
    const full = normalizeNoaaSpaceWeather(
      {
        scales: {
          '0': {
            DateStamp: '2026-12-05',
            TimeStamp: '04:00:00',
            G: { Scale: '2', Text: 'moderate' },
            R: { Scale: '1', Text: 'minor' },
            S: { Scale: '0', Text: 'none' },
          },
          '1': {
            G: { Scale: '3', Text: 'strong' },
            R: { MinorProb: '45', MajorProb: '10' },
            S: { Prob: '5' },
          },
        },
        kp: [
          { time_tag: '2026-12-04T06:00:00', Kp: 2.33 },
          { time_tag: '2026-12-04T09:00:00', Kp: 2.67 },
          { time_tag: '2026-12-04T12:00:00', Kp: 3.0 },
          { time_tag: '2026-12-04T15:00:00', Kp: 3.67 },
          { time_tag: '2026-12-04T18:00:00', Kp: 4.33 },
          { time_tag: '2026-12-04T21:00:00', Kp: 5.0 },
          { time_tag: '2026-12-05T00:00:00', Kp: 6.33 },
          { time_tag: '2026-12-05T03:00:00', Kp: 5.67 },
        ],
        windSpeed: [{ proton_speed: 642.4, time_tag: '2026-12-05T04:02:00Z' }],
        windMag: [{ bt: 14.24, bz_gsm: -9.82, time_tag: '2026-12-05T04:02:00Z' }],
        flux10cm: [{ flux: 168, time_tag: '2026-12-04T20:00:00' }],
      },
      now,
    );

    expect(full).toMatchObject({
      kpCurrent: 5.67,
      kpMax24h: 6.33,
      gScale: 2,
      rScale: 1,
      sScale: 0,
      forecastGScale24h: 3,
      forecastRMinorProbPct: 45,
      forecastRMajorProbPct: 10,
      forecastSProbPct: 5,
      solarWindSpeedKms: 642,
      imfBtNt: 14.2,
      imfBzNt: -9.8,
      solarFluxF107: 168,
    });
    expect(full.kpHistory24h).toHaveLength(8);

    // Partial response (optional L1 summary endpoints offline): never invents fake solar wind / IMF / F10.7 numbers
    const partial = normalizeNoaaSpaceWeather(
      {
        kp: [{ time_tag: '2026-12-05T03:00:00', Kp: 2.0 }],
      },
      now,
    );
    expect(partial.kpCurrent).toBe(2);
    expect(partial.solarWindSpeedKms).toBeUndefined();
    expect(partial.imfBzNt).toBeUndefined();
    expect(partial.solarFluxF107).toBeUndefined();
  });
});
