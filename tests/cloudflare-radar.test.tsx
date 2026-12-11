// @vitest-environment jsdom
import React, { act } from 'react';
import { createRoot } from 'react-dom/client';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { CloudflareRadarSection } from '../client/src/components/right-panel/CloudflareRadarSection';
import { sanitizeSourceError } from '../server/cache/snapshot-store';
import {
  fetchCloudflareRadar,
  normalizeRadarAnomalies,
  normalizeRadarBgpHijacks,
  normalizeRadarBgpLeaks,
  normalizeRadarOutages,
  normalizeRadarTopDomains,
  normalizeRadarVnTelemetry,
} from '../server/collectors/cloudflare-radar';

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
});
