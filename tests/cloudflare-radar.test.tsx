// @vitest-environment jsdom
import React, { act } from 'react';
import { createRoot } from 'react-dom/client';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { CloudflareRadarSection } from '../client/src/components/right-panel/CloudflareRadarSection';
import { sanitizeSourceError } from '../server/cache/snapshot-store';
import {
  fetchCloudflareRadar,
  normalizeIodaVietnamTelemetry,
  normalizeRadarAnomalies,
  normalizeRadarBgpHijacks,
  normalizeRadarBgpLeaks,
  normalizeRadarOutages,
  normalizeRadarTopDomains,
  normalizeRadarVnTelemetry,
} from '../server/collectors/cloudflare-radar';
import TechCyberTab from '../client/src/components/right-panel/TechCyberTab';
import { LiveIntelTab, countActiveGpsBgpOutages } from '../client/src/components/right-panel/LiveIntelTab';

Object.assign(globalThis, { IS_REACT_ACT_ENVIRONMENT: true });

afterEach(() => {
  vi.unstubAllEnvs();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

describe('Cloudflare Radar API v4 Collector, Security Redaction & UI Panels', () => {
  it('redacts Cloudflare scannable User/Account API tokens (cfut_*, cfat_*) in sanitizeSourceError', () => {
    const leaked = sanitizeSourceError(
      new Error('Failed header cfut_dummyTokenValue1234567890abcdef and cfat_accountSecret987654321'),
    );
    expect(leaked).not.toContain('cfut_');
    expect(leaked).not.toContain('cfat_');
    expect(leaked).toContain('[redacted]');
  });

  it('returns configured: false cleanly without errors when CLOUDFLARE_API_TOKEN is unset', async () => {
    vi.stubEnv('CLOUDFLARE_API_TOKEN', '');
    vi.stubGlobal('fetch', vi.fn(async () => new Response('offline', { status: 503 })));
    const snap = await fetchCloudflareRadar();
    expect(snap.configured).toBe(false);
    expect(snap.outages).toEqual([]);
    expect(snap.bgpHijacks).toEqual([]);
    expect(snap.vnTelemetry).toBeNull();
  });

  it('normalizes live Cloudflare Radar API v4 outages, anomalies, Vietnam BGP hijacks/leaks, VN DDoS L7/L3, AI bots, and top domains', () => {
    const now = Date.parse('2026-12-11T08:00:00Z');

    const outages = normalizeRadarOutages(
      {
        annotations: [
          {
            id: '1759',
            description: 'A severe storm caused power outages.',
            startDate: '2026-12-09T00:45:00Z',
            endDate: '2026-12-10T09:30:00Z',
            locationsDetails: [{ name: 'Paraguay', code: 'PY' }],
            linkedUrl: 'https://x.com/CloudflareRadar/status/2130610476849549684',
            outage: { outageCause: 'WEATHER', outageType: 'NATIONWIDE' },
          },
          {
            id: '1801',
            description: 'Submarine cable fault affecting Vietnam international capacity.',
            startDate: '2026-12-11T06:00:00Z',
            endDate: null,
            locationsDetails: [{ name: 'Vietnam', code: 'VN' }],
            linkedUrl: 'javascript:alert(1)',
            outage: { outageCause: 'CABLE_CUT', outageType: 'NATIONWIDE' },
          },
        ],
      },
      now,
    );
    expect(outages).toHaveLength(2);
    // Vietnam/ASEAN ongoing cable cut prioritized at index 0 with dangerous URL stripped
    expect(outages[0].id).toBe('1801');
    expect(outages[0].isVietnamOrAsean).toBe(true);
    expect(outages[0].ongoing).toBe(true);
    expect(outages[0].causeLabelVi).toBe('Đứt cáp quang');
    expect(outages[0].linkedUrl).toBeUndefined();

    const anomalies = normalizeRadarAnomalies(
      {
        trafficAnomalies: [
          {
            uuid: 'anom-1',
            type: 'ASN',
            status: 'VERIFIED',
            startDate: '2026-12-11T07:00:00Z',
            endDate: null,
            asnDetails: { asn: 7552, name: 'Viettel Group', locations: { code: 'VN', name: 'Vietnam' } },
          },
        ],
      },
      now,
    );
    expect(anomalies[0].isVietnamOrAsean).toBe(true);
    expect(anomalies[0].targetLabel).toContain('AS7552 Viettel Group');

    const hijacks = normalizeRadarBgpHijacks([
      {
        asn_info: [
          { asn: 7552, org_name: 'Viettel Group', country_code: 'VN' },
          { asn: 63752, org_name: 'Hoa Binh Department of Information and Communications', country_code: 'VN' },
        ],
        events: [
          {
            id: 177246,
            hijacker_asn: 7552,
            hijacker_country: 'VN',
            victim_asns: [63752],
            victim_countries: ['VN'],
            prefixes: ['2001:df0:6480::/48'],
            confidence_score: 12,
            is_stale: false,
            on_going_count: 1,
            max_hijack_ts: '2026-12-11T07:14:46.250',
            tags: [{ name: 'rpki_new_origin_invalid', score: 8 }],
          },
        ],
      },
    ]);
    expect(hijacks).toHaveLength(1);
    expect(hijacks[0].isVietnamInvolved).toBe(true);
    expect(hijacks[0].rpkiInvalid).toBe(true);
    expect(hijacks[0].hijackerOrg).toBe('Viettel Group');
    expect(hijacks[0].victimOrgs[0]).toContain('Hoa Binh');

    const leaks = normalizeRadarBgpLeaks({
      asn_info: [{ asn: 48957, org_name: 'Example Transit' }],
      events: [
        {
          id: 697424,
          leak_asn: 48957,
          countries: ['VN', 'SG'],
          prefix_count: 14,
          peer_count: 3,
          finished: false,
          detected_ts: '2026-12-11T07:04:19',
        },
      ],
    });
    expect(leaks[0].ongoing).toBe(true);
    expect(leaks[0].leakOrg).toBe('Example Transit');

    const vnTelemetry = normalizeRadarVnTelemetry({
      botClass: { summary_0: { human: '73.14', bot: '26.86' }, meta: { lastUpdated: '2026-12-11T06:50:00Z' } },
      l3Proto: { summary_0: { TCP: '51.17', UDP: '48.83', GRE: '0.005', ICMP: '0.001' } },
      l7Origins: {
        top_0: [
          { originCountryAlpha2: 'US', originCountryName: 'United States', value: '21.47' },
          { originCountryAlpha2: 'CN', originCountryName: 'China', value: '9.30' },
        ],
      },
      l7Industries: {
        top_0: [{ name: 'Computer Software', value: '29.27' }],
      },
      aiBots: {
        summary_0: { Googlebot: '70.4', ClaudeBot: '3.5', GPTBot: '2.4', other: '1.0' },
      },
    });
    expect(vnTelemetry?.humanPct).toBe(73.1);
    expect(vnTelemetry?.l7AttackOrigins[0]?.labelVi).toBe('Mỹ');
    expect(vnTelemetry?.l7TargetIndustries[0]?.labelVi).toBe('Phần mềm & Ứng dụng');
    expect(vnTelemetry?.aiCrawlers.some((b) => b.label === 'ClaudeBot')).toBe(true);

    const domains = normalizeRadarTopDomains({
      top_0: [
        { rank: 1, domain: 'google.com', categories: [{ name: 'Search Engines' }] },
        { rank: 4, domain: 'zalo.me', categories: [{ name: 'Instant Messengers' }] },
      ],
    });
    expect(domains.map((d) => d.domain)).toEqual(['google.com', 'zalo.me']);
  });

  it('renders both intel and cyber CloudflareRadarSection variants cleanly', async () => {
    const snapshot = {
      configured: true,
      outages: [
        {
          id: '1801',
          description: 'Submarine cable fault',
          descriptionVi: 'Đứt cáp quang biển ảnh hưởng lưu lượng quốc tế',
          cause: 'CABLE_CUT',
          causeLabelVi: 'Đứt cáp quang',
          outageType: 'NATIONWIDE',
          locations: [{ code: 'VN', name: 'Việt Nam' }],
          asns: [],
          startDate: Date.now() - 3_600_000,
          endDate: null,
          ongoing: true,
          isVietnamOrAsean: true,
        },
      ],
      anomalies: [],
      bgpHijacks: [
        {
          id: 177246,
          hijackerAsn: 7552,
          hijackerOrg: 'Viettel Group',
          hijackerCountry: 'VN',
          victimAsns: [63752],
          victimOrgs: ['Sở TT&TT Hòa Bình'],
          victimCountries: ['VN'],
          prefixes: ['2001:df0:6480::/48'],
          confidenceScore: 12,
          rpkiInvalid: true,
          detectedAt: Date.now() - 900_000,
          ongoing: true,
          isVietnamInvolved: true,
        },
      ],
      bgpLeaks: [],
      vnTelemetry: {
        humanPct: 73.1,
        botPct: 26.9,
        l3ProtocolPct: { tcp: 51.2, udp: 48.8, icmp: 0, gre: 0 },
        l7AttackOrigins: [{ label: 'United States', labelVi: 'Mỹ', code: 'US', sharePct: 21.5 }],
        l7TargetIndustries: [{ label: 'Computer Software', labelVi: 'Phần mềm & Ứng dụng', sharePct: 29.3 }],
        aiCrawlers: [
          { label: 'ClaudeBot', sharePct: 3.5 },
          { label: 'GPTBot', sharePct: 2.4 },
        ],
      },
      vnTopDomains: [
        { rank: 1, domain: 'google.com' },
        { rank: 4, domain: 'zalo.me' },
      ],
      updatedAt: Date.now(),
    };

    const container = document.createElement('div');
    document.body.appendChild(container);
    const root = createRoot(container);
    try {
      await act(async () => {
        root.render(
          <div>
            <CloudflareRadarSection radar={snapshot} variant="intel" />
            <CloudflareRadarSection radar={snapshot} variant="cyber" />
          </div>,
        );
      });
      expect(container.textContent).toContain('Hạ tầng Internet, Cáp biển & Định tuyến BGP (Cloudflare Radar)');
      expect(container.textContent).toContain('1 BGP VN');
      expect(container.textContent).toContain('Viettel Group');
      expect(container.textContent).toContain('Cloudflare Radar Việt Nam (7 ngày)');
      expect(container.textContent).toContain('ClaudeBot');
      expect(container.textContent).toContain('zalo.me');
    } finally {
      await act(async () => root.unmount());
      container.remove();
    }
  });

  it('normalizes Georgia Tech CAIDA IODA v2 Vietnam BGP, /24 ping, latency, packet loss, Google Search SARIMA & 7d outage events', () => {
    const now = 1_766_000_000_000;
    const signalsPayload = {
      data: [
        [
          { datasource: 'bgp', from: 1765985600, until: 1766000000, step: 300, values: [63500, null, 63749, 63749] },
          { datasource: 'ping-slash24', from: 1765985600, until: 1766000000, step: 600, values: [36636, 36547] },
          {
            datasource: 'ping-slash24-latency',
            from: 1765985600,
            until: 1766000000,
            step: 600,
            values: [[{ agg_values: { median_latency: 235, p90_latency: 269, mean_latency: 250 } }]],
          },
          {
            datasource: 'ping-slash24-loss',
            from: 1765985600,
            until: 1766000000,
            step: 600,
            values: [[{ agg_values: { loss_pct: 27.4, probe_count: 49543 } }]],
          },
          {
            datasource: 'gtr-sarima',
            from: 1765985600,
            until: 1766000000,
            step: 300,
            values: [[{ agg_values: { observed: 5323751770, predicted: 5365068640, threshold: 4580389410 } }]],
          },
        ],
      ],
    };
    const eventsPayload = {
      data: [
        {
          id: 'vn-ev-1',
          location: 'country/VN',
          location_name: 'Vietnam',
          datasource: 'ping-slash24',
          start: 1765900000,
          duration: 1800,
          score: 412.5,
        },
      ],
    };

    const telemetry = normalizeIodaVietnamTelemetry(signalsPayload, eventsPayload, now);
    expect(telemetry).not.toBeNull();
    expect(telemetry?.bgpPrefixes).toBe(63749);
    expect(telemetry?.bgpDeltaPct).toBeCloseTo(0.39, 2);
    expect(telemetry?.activeSlash24s).toBe(36547);
    expect(telemetry?.slash24DeltaPct).toBeCloseTo(-0.24, 2);
    expect(telemetry?.medianLatencyMs).toBe(235);
    expect(telemetry?.p90LatencyMs).toBe(269);
    expect(telemetry?.packetLossPct).toBe(27.4);
    expect(telemetry?.googleSearchRatioPct).toBe(99.2);
    expect(telemetry?.googleTrafficAlert).toBe(false);
    expect(telemetry?.events).toHaveLength(1);
    expect(telemetry?.events[0]).toMatchObject({
      id: 'vn-ev-1',
      datasource: 'ping-slash24',
      durationSec: 1800,
      score: 412.5,
    });

    // Alert triggers when observed < threshold
    const alertTelemetry = normalizeIodaVietnamTelemetry(
      {
        data: [
          [
            {
              datasource: 'gtr-sarima',
              values: [[{ agg_values: { observed: 4100000000, predicted: 5365068640, threshold: 4580389410 } }]],
            },
          ],
        ],
      },
      { data: [] },
      now,
    );
    expect(alertTelemetry?.googleTrafficAlert).toBe(true);
    expect(alertTelemetry?.googleSearchRatioPct).toBe(76.4);
  });

  it('fetches keyless CAIDA IODA v2 when CLOUDFLARE_API_TOKEN is unset and retains previous.iodaVn on transient error', async () => {
    vi.stubEnv('CLOUDFLARE_API_TOKEN', '');
    vi.stubGlobal(
      'fetch',
      vi.fn(async (input: RequestInfo | URL) => {
        const u = String(input);
        if (u.includes('api.ioda.inetintel.cc.gatech.edu/v2/signals/raw/country/VN')) {
          return new Response(
            JSON.stringify({
              data: [
                [
                  { datasource: 'bgp', values: [63700, 63749] },
                  { datasource: 'ping-slash24', values: [36500, 36547] },
                ],
              ],
            }),
            { status: 200, headers: { 'content-type': 'application/json' } },
          );
        }
        if (u.includes('api.ioda.inetintel.cc.gatech.edu/v2/outages/events')) {
          return new Response(JSON.stringify({ data: [] }), {
            status: 200,
            headers: { 'content-type': 'application/json' },
          });
        }
        return new Response('not found', { status: 404 });
      }),
    );

    const freshSnap = await fetchCloudflareRadar();
    expect(freshSnap.configured).toBe(false);
    expect(freshSnap.iodaVn?.bgpPrefixes).toBe(63749);
    expect(freshSnap.iodaVn?.retained).toBeUndefined();

    // Now simulate transient upstream IODA failure -> retains previous.iodaVn with retained: true
    vi.stubGlobal('fetch', vi.fn(async () => new Response('gateway timeout', { status: 504 })));
    const retainedSnap = await fetchCloudflareRadar(freshSnap);
    expect(retainedSnap.configured).toBe(false);
    expect(retainedSnap.iodaVn?.bgpPrefixes).toBe(63749);
    expect(retainedSnap.iodaVn?.retained).toBe(true);
  });

  it('renders keyless CAIDA IODA VN block standalone (configured: false), alongside Cloudflare Radar, and in TechCyberTab all & cyber views', async () => {
    const keylessSnapshot = {
      configured: false,
      outages: [],
      anomalies: [],
      bgpHijacks: [],
      bgpLeaks: [],
      vnTelemetry: null,
      vnTopDomains: [],
      iodaVn: {
        bgpPrefixes: 63749,
        bgpDeltaPct: 0.12,
        activeSlash24s: 36547,
        slash24DeltaPct: -0.24,
        medianLatencyMs: 235,
        p90LatencyMs: 269,
        packetLossPct: 27.4,
        googleSearchRatioPct: 99.2,
        googleTrafficAlert: false,
        events: [],
        updatedAt: Date.now(),
      },
      updatedAt: Date.now(),
    };

    const container = document.createElement('div');
    document.body.appendChild(container);
    const root = createRoot(container);
    try {
      await act(async () => {
        root.render(<CloudflareRadarSection radar={keylessSnapshot} variant="intel" />);
      });
      expect(container.textContent).toContain('CAIDA IODA');
      expect(container.textContent).toContain('63,749');
      expect(container.textContent).toContain('235 ms');
      expect(container.textContent).toContain('99.2%');

      await act(async () => {
        root.render(
          <TechCyberTab
            techCyber={{ items: [], infraStatus: [], activeSourceCount: 1, updatedAt: Date.now() }}
            cyberThreats={[]}
            cloudflareRadar={keylessSnapshot}
            translateVi={true}
            onToggleTranslateVi={() => {}}
            jumpPayload={null}
          />,
        );
      });
      // Visible in default 'all' filter view
      expect(container.textContent).toContain('CAIDA IODA');
      expect(container.textContent).toContain('63,749');

      // Switch to 'cyber' filter view -> still visible without duplicate
      const cyberBtn = Array.from(container.querySelectorAll('button')).find((b) =>
        b.textContent?.includes('Cyber · NVD'),
      );
      expect(cyberBtn).toBeDefined();
      await act(async () => {
        cyberBtn!.click();
      });
      expect(container.textContent).toContain('CAIDA IODA');
    } finally {
      await act(async () => root.unmount());
      container.remove();
    }
  });

  it('filters out nominal bgp_watch / NOMINAL / info heartbeat entries in countActiveGpsBgpOutages', () => {
    const nominalVnBgp = {
      id: 'bgp:VN',
      layer: 'gpsOutages' as const,
      title: 'Định tuyến BGP Quốc gia: Việt Nam (VNIX / Quốc tế)',
      category: 'bgp_watch',
      severity: 'info' as const,
      lat: 21.03,
      lon: 105.85,
      timestamp: Date.now(),
      source: 'RIPE NCC Stat RIS BGP',
      meta: { countryCode: 'VN', status: 'NOMINAL' },
    };
    const realGpsJam = {
      id: 'gpsjam:ew-vn-fir',
      layer: 'gpsOutages' as const,
      title: 'Nhiễu GPS/GNSS: FIR Hà Nội / TP.HCM (Trung Bộ – Biển Đông)',
      category: 'gps_jamming',
      severity: 'high' as const,
      lat: 16.05,
      lon: 108.2,
      timestamp: Date.now(),
      source: 'ADS-B Live GNSS Integrity (NIC≤4)',
      meta: { jammedAircraft: 3 },
    };

    expect(countActiveGpsBgpOutages(undefined)).toBe(0);
    expect(countActiveGpsBgpOutages([nominalVnBgp])).toBe(0);
    expect(countActiveGpsBgpOutages([nominalVnBgp, realGpsJam])).toBe(1);
  });

  it('renders keyless CAIDA IODA on LiveIntelTab and suppresses false GPS/BGP warning when only nominal bgp:VN is present', async () => {
    const nominalVnBgp = {
      id: 'bgp:VN',
      layer: 'gpsOutages' as const,
      title: 'Định tuyến BGP Quốc gia: Việt Nam (VNIX / Quốc tế)',
      category: 'bgp_watch',
      severity: 'info' as const,
      lat: 21.03,
      lon: 105.85,
      timestamp: Date.now(),
      source: 'RIPE NCC Stat RIS BGP',
      meta: { countryCode: 'VN', status: 'NOMINAL' },
    };

    const container = document.createElement('div');
    document.body.appendChild(container);
    const root = createRoot(container);
    try {
      await act(async () => {
        root.render(
          <LiveIntelTab
            predictions={[]}
            news={[]}
            vessels={[]}
            geopolitics={[]}
            cyberThreats={[]}
            gpsOutages={[nominalVnBgp]}
            spaceWeather={{
              kpCurrent: 2.0,
              kpMax24h: 2.67,
              kpHistory24h: [{ timeTag: '2026-12-17T06:00:00', kp: 2.0 }],
              gScale: 0,
              rScale: 0,
              sScale: 0,
              observedAt: Date.now() - 60_000,
              updatedAt: Date.now(),
            }}
            cloudflareRadar={{
              configured: false,
              outages: [],
              anomalies: [],
              bgpHijacks: [],
              bgpLeaks: [],
              vnTelemetry: null,
              vnTopDomains: [],
              iodaVn: {
                bgpPrefixes: 63749,
                activeSlash24s: 36547,
                medianLatencyMs: 235,
                p90LatencyMs: 269,
                packetLossPct: 27.4,
                googleSearchRatioPct: 99.2,
                googleTrafficAlert: false,
                events: [],
                updatedAt: Date.now(),
              },
              updatedAt: Date.now(),
            }}
            predictionFlashes={{}}
            streamConnected={true}
            translateVi={true}
            onJumpToTechCyber={() => {}}
            onJumpToNews={() => {}}
          />,
        );
      });
      // Wait for lazy SpaceWeatherSection chunk to resolve
      await act(async () => {
        await new Promise((r) => setTimeout(r, 40));
      });
      expect(container.textContent).toContain('CAIDA IODA');
      expect(container.textContent).toContain('63,749');
      expect(container.textContent).toContain('THỜI TIẾT KHÔNG GIAN & BÃO TỪ (NOAA SWPC)');
      expect(container.textContent).not.toContain('điểm nhiễu GPS/BGP ghi nhận');
      expect(container.textContent).toContain('điều kiện truyền sóng ngắn HF hàng hải và định vị vệ tinh GPS/GNSS bình thường');
    } finally {
      await act(async () => root.unmount());
      container.remove();
    }
  });
});
