// @vitest-environment jsdom
import { act } from 'react';
import { createRoot } from 'react-dom/client';
import { afterEach, describe, expect, it, vi } from 'vitest';

import {
  analyzeCtCertificateEntries,
  scoreBrandDomainCandidate,
} from '../shared/domain-phishing-radar';
import { matchThreatActorProfile } from '../shared/registries/misp-galaxy-profiles';
import type { MarketOhlcBar, PolicyLegalItem, VietnamEnvLocation } from '../shared/types';
import { buildVietnamLegalGraph } from '../shared/vn-legal-network';
import {
  computeAnchoredVwap,
  computeSquarifiedTreemap,
  computeVolumeProfile,
} from '../shared/vn-stock-quant';
import {
  buildCycloneVortexSamples,
  buildWindVectorSamples,
  meteorologicalToUvKmh,
  sampleWindVectorAt,
} from '../shared/wind-field';

import {
  fetchHptCtBrandRadar,
  resetCtBrandRadarCacheForTest,
} from '../server/collectors/hpt/ct-radar';

import { FeatureInspector } from '../client/src/components/FeatureInspector';
import PolicyLegalTab from '../client/src/components/right-panel/PolicyLegalTab';
import { VnMarketHeatmapSection } from '../client/src/components/right-panel/markets/VnMarketHeatmapSection';

describe('Open-Source Upgrades Suite (TradingView VPVR/VWAP, HOSE Treemap, Legal Graph, Wind/VIIRS, MISP & CT Radar)', () => {
  afterEach(() => {
    resetCtBrandRadarCacheForTest();
    vi.restoreAllMocks();
    vi.unstubAllGlobals();
  });

  it('computes Volume Profile POC + 70% Value Area and swing-low Anchored VWAP accurately', () => {
    const bars: MarketOhlcBar[] = [
      { time: '2026-11-01', open: 22, high: 22.5, low: 21.5, close: 21.8, volume: 120_000 },
      { time: '2026-11-02', open: 21.8, high: 22.0, low: 19.8, close: 20.0, volume: 300_000 }, // Swing low = 19.8
      { time: '2026-11-03', open: 20.0, high: 21.4, low: 20.0, close: 21.2, volume: 250_000 },
      { time: '2026-11-04', open: 21.1, high: 21.5, low: 20.9, close: 21.3, volume: 950_000 }, // Heavy POC cluster ~21.2
      { time: '2026-11-05', open: 21.3, high: 21.6, low: 21.0, close: 21.4, volume: 880_000 }, // Heavy POC cluster ~21.3
      { time: '2026-11-06', open: 21.4, high: 23.2, low: 21.4, close: 23.0, volume: 210_000 },
      { time: '2026-11-07', open: 23.0, high: 23.8, low: 22.8, close: 23.5, volume: 160_000 },
    ];

    const profile = computeVolumeProfile(bars, 16, 0.7);
    expect(profile).not.toBeNull();
    expect(profile!.pocPrice).toBeGreaterThanOrEqual(20.8);
    expect(profile!.pocPrice).toBeLessThanOrEqual(21.7);
    expect(profile!.valPrice).toBeLessThanOrEqual(profile!.pocPrice);
    expect(profile!.vahPrice).toBeGreaterThanOrEqual(profile!.pocPrice);

    const vaVol = profile!.bins
      .filter((b) => b.inValueArea)
      .reduce((acc, b) => acc + b.volume, 0);
    expect(vaVol / profile!.totalVolume).toBeGreaterThanOrEqual(0.69);

    // Zero-volume index series returns null cleanly
    expect(
      computeVolumeProfile(bars.map((b) => ({ ...b, volume: 0 }))),
    ).toBeNull();

    // Anchored VWAP anchors at the swing low ('2026-11-02')
    const avwap = computeAnchoredVwap(bars, 'swing_low');
    expect(avwap.length).toBe(6);
    expect(avwap[0].time).toBe('2026-11-02');
    expect(avwap[0].anchorTime).toBe('2026-11-02');
    expect(avwap[avwap.length - 1].value).toBeGreaterThan(20.5);
    expect(avwap[avwap.length - 1].value).toBeLessThan(23.5);
  });

  it('conserves exact area in Squarified Treemap and triggers ticker jump in VnMarketHeatmapSection', async () => {
    Object.assign(globalThis, { IS_REACT_ACT_ENVIRONMENT: true });

    const rects = computeSquarifiedTreemap(
      [
        { id: 'FPT', weight: 420, data: 'FPT' },
        { id: 'VCB', weight: 310, data: 'VCB' },
        { id: 'HPG', weight: 280, data: 'HPG' },
        { id: 'MWG', weight: 190, data: 'MWG' },
        { id: 'BAD', weight: -10, data: 'BAD' },
      ],
      100,
      100,
    );
    expect(rects).toHaveLength(4);
    const totalArea = rects.reduce((acc, r) => acc + r.w * r.h, 0);
    expect(totalArea).toBeCloseTo(10_000, 3);

    const picked: string[] = [];
    const container = document.createElement('div');
    document.body.appendChild(container);
    const root = createRoot(container);

    try {
      await act(async () => {
        root.render(
          <VnMarketHeatmapSection
            vn30={[
              { symbol: 'FPT', name: 'FPT', sector: 'CNTT', priceThousandVnd: 135, changePercent: 2.4, volume: 5_000_000, sparkline: [], updatedAt: 1 },
              { symbol: 'VCB', name: 'VCB', sector: 'Ngân hàng', priceThousandVnd: 92, changePercent: -0.6, volume: 2_200_000, sparkline: [], updatedAt: 1 },
              { symbol: 'HPG', name: 'HPG', sector: 'Thép', priceThousandVnd: 27.5, changePercent: 1.8, volume: 18_000_000, sparkline: [], updatedAt: 1 },
              { symbol: 'MWG', name: 'MWG', sector: 'Bán lẻ', priceThousandVnd: 61, changePercent: 6.8, volume: 7_500_000, sparkline: [], updatedAt: 1 },
            ]}
            hose={{
              indexValue: 1285,
              changePercent: 0.75,
              advances: 240,
              declines: 130,
              unchanged: 55,
              ceiling: 12,
              floor: 4,
              matchedValueBillionVnd: 16_900,
              putThroughValueBillionVnd: 1_600,
              totalValueBillionVnd: 18_500,
              foreignBuyBillionVnd: 1_900,
              foreignSellBillionVnd: 1_450,
              foreignNetBillionVnd: 450,
              topForeignNetBuy: [{ symbol: 'FPT', name: 'FPT', netValueBillionVnd: 210, changePercent: 2.4 }],
              topForeignNetSell: [],
              sectorFlows: [
                { id: 'bank', name: 'Ngân hàng', tradedValueBillionVnd: 6200, foreignNetBillionVnd: 180, changePercentWeighted: 0.9, advances: 16, declines: 4, stockCount: 20 },
                { id: 'tech', name: 'Công nghệ', tradedValueBillionVnd: 2400, foreignNetBillionVnd: 260, changePercentWeighted: 2.3, advances: 5, declines: 1, stockCount: 6 },
                { id: 'steel', name: 'Thép', tradedValueBillionVnd: 1950, foreignNetBillionVnd: -75, changePercentWeighted: 1.4, advances: 4, declines: 2, stockCount: 6 },
              ],
              source: 'VNDirect',
              updatedAt: 1,
            }}
            onPickSymbol={(sym) => picked.push(sym)}
          />,
        );
      });

      const fptTile = Array.from(container.querySelectorAll('button')).find((b) =>
        b.textContent?.includes('FPT'),
      );
      expect(fptTile).toBeDefined();
      await act(async () => {
        fptTile!.click();
      });
      expect(picked).toEqual(['FPT']);

      // Switch to HOSE Sectors mode & Foreign Flow color mode
      const sectorBtn = Array.from(container.querySelectorAll('button')).find((b) =>
        b.textContent?.includes('Ngành HOSE'),
      );
      await act(async () => {
        sectorBtn!.click();
      });
      expect(container.textContent).toContain('Ngân hàng');
    } finally {
      await act(async () => root.unmount());
      container.remove();
    }
  });

  it('builds directed Vietnam Legal Knowledge Graph and toggles interactive graph view in PolicyLegalTab', async () => {
    Object.assign(globalThis, { IS_REACT_ACT_ENVIRONMENT: true });

    const sampleItems: PolicyLegalItem[] = [
      {
        id: 'nd-101',
        title: 'Nghị định 101/2026/NĐ-CP sửa đổi Nghị định 45/2024/NĐ-CP về dữ liệu số',
        docCode: '101/2026/NĐ-CP',
        docType: 'nghi_dinh',
        typeBadge: 'NGHỊ ĐỊNH',
        sector: 'Chuyển đổi số',
        source: 'Chính phủ',
        effectiveDate: '2027-01-15',
        effectiveStatus: 'upcoming',
        pillarResolution: '57',
        legalRelations: [
          {
            kind: 'amends',
            label: 'Sửa đổi 45/2024/NĐ-CP',
            targetCode: '45/2024/NĐ-CP',
            clauseRef: 'Điều 8',
          },
        ],
        publishedAt: 1_796_500_000_000,
        url: 'https://chinhphu.vn/101',
        highlights: ['Điểm mới 1', 'Điểm mới 2'],
      },
      {
        id: 'tt-12',
        title: 'Thông tư 12/2026/TT-BKHCN hướng dẫn Nghị định 45/2024/NĐ-CP và bãi bỏ 03/2021/TT-BKHCN',
        docCode: '12/2026/TT-BKHCN',
        docType: 'quyet_dinh_tt',
        typeBadge: 'THÔNG TƯ',
        sector: 'KH&CN',
        source: 'Bộ KH&CN',
        isMost: true,
        pillarResolution: '57',
        legalRelations: [
          {
            kind: 'guides',
            label: 'Hướng dẫn 45/2024/NĐ-CP',
            targetCode: '45/2024/NĐ-CP',
          },
          {
            kind: 'repeals',
            label: 'Bãi bỏ 03/2021/TT-BKHCN',
            targetCode: '03/2021/TT-BKHCN',
          },
        ],
        publishedAt: 1_796_510_000_000,
        url: 'https://mst.gov.vn/12',
        highlights: ['Hướng dẫn chi tiết'],
      },
    ];

    const graph = buildVietnamLegalGraph(sampleItems);
    expect(graph.edges.length).toBeGreaterThanOrEqual(4); // 3 explicit + 2 NQ 57 pillar links
    expect(graph.hubs.some((h) => h.code === '45/2024/NĐ-CP')).toBe(true);
    expect(graph.hubs.some((h) => h.code === '57-NQ/TW')).toBe(true);

    const container = document.createElement('div');
    document.body.appendChild(container);
    const root = createRoot(container);

    try {
      await act(async () => {
        root.render(
          <PolicyLegalTab
            policyLegal={{
              items: sampleItems,
              activeSourceCount: 10,
              aiSummaryEnabled: true,
              updatedAt: 1_796_510_000_000,
            }}
          />,
        );
      });

      const graphToggle = Array.from(container.querySelectorAll('button')).find((b) =>
        b.textContent?.includes('Đồ thị Pháp lý'),
      );
      expect(graphToggle).toBeDefined();
      await act(async () => {
        graphToggle!.click();
      });

      expect(container.querySelector('svg')).not.toBeNull();
      expect(container.textContent).toContain('MẠNG LƯỚI DẪN CHIẾU');
      expect(container.textContent).toContain('45/2024/NĐ-CP');
    } finally {
      await act(async () => root.unmount());
      container.remove();
    }
  });

  it('interpolates meteorological wind vectors accurately and blends counter-clockwise NH cyclone inflow', () => {
    // North wind (FROM 0°) blows due South (u = 0, v < 0); East wind (FROM 90°) blows due West (u < 0, v = 0)
    const north = meteorologicalToUvKmh(30, 0);
    expect(north.uKmh).toBeCloseTo(0, 5);
    expect(north.vKmh).toBeCloseTo(-30, 5);

    const east = meteorologicalToUvKmh(25, 90);
    expect(east.uKmh).toBeCloseTo(-25, 5);
    expect(east.vKmh).toBeCloseTo(0, 5);

    const stations: VietnamEnvLocation[] = [
      {
        id: 'vn-hoang-sa',
        name: 'QĐ. Hoàng Sa',
        region: 'maritime',
        lat: 16.53,
        lon: 111.62,
        tempC: 28,
        windKmh: 36,
        windGustKmh: 48,
        windDirDeg: 45, // NE monsoon -> blows SW (u < 0, v < 0)
        beaufortScale: 5,
        weatherCode: 1,
        weatherLabel: 'Quang mây',
        stormWarning: false,
      },
    ];
    const samples = buildWindVectorSamples(stations);
    const sampled = sampleWindVectorAt(16.5, 111.6, samples);
    expect(sampled.uKmh).toBeLessThan(-20);
    expect(sampled.vKmh).toBeLessThan(-20);

    // Active typhoon centered at (15°N, 114°E): point due East (15°N, 114.6°E) must blow Northward (CCW: v > 0)
    const vortices = buildCycloneVortexSamples({
      updatedAt: 1,
      cyclones: [
        {
          id: 'tc-1',
          eventId: 1,
          episodeId: 1,
          name: 'TYPHOON TEST',
          alertLevel: 'Red',
          windKmh: 140,
          intensityText: '140 km/h',
          lat: 15.0,
          lon: 114.0,
          fromDate: '2026-12-06',
          toDate: '2026-12-07',
          updatedAt: 1,
          countries: 'VN',
          source: 'JTWC',
          reportUrl: 'https://gdacs.org',
          track: [],
          cone: null,
        },
      ],
    });
    const eastWall = sampleWindVectorAt(15.0, 114.65, [], vortices);
    expect(eastWall.vKmh).toBeGreaterThan(80); // Strong counter-clockwise northward flow on eastern eyewall
    expect(eastWall.uKmh).toBeLessThan(0); // Inward cross-isobar inflow toward eye (westward)
  });

  it('enriches threat actors from MISP Galaxy in FeatureInspector and detects HPT lookalike certificates in CT Radar', async () => {
    Object.assign(globalThis, { IS_REACT_ACT_ENVIRONMENT: true });

    // 1. MISP Galaxy matching
    const mustang = matchThreatActorProfile('New Bronze President / Earth Preta campaign targeting ASEAN maritime');
    expect(mustang?.id).toBe('mustang-panda');
    expect(matchThreatActorProfile('Benign weather forecast in Hanoi')).toBeNull();

    const container = document.createElement('div');
    document.body.appendChild(container);
    const root = createRoot(container);
    try {
      await act(async () => {
        root.render(
          <FeatureInspector
            selected={{
              kind: 'point',
              feature: {
                id: 'apt:oceanlotus',
                layer: 'cyberThreats',
                title: 'OceanLotus C2 Node',
                subtitle: 'Active APT32 infrastructure',
                category: 'apt',
                severity: 'critical',
                lat: 16.0,
                lon: 108.2,
                timestamp: 1_796_500_000_000,
                source: 'ThreatFeed',
                meta: { ip: '198.51.100.42' },
              },
            }}
            onClose={() => {}}
            onFlyTo={() => {}}
          />,
        );
      });
      expect(container.textContent).toContain('HỒ SƠ MISP GALAXY');
      expect(container.textContent).toContain('APT32 (OceanLotus)');
    } finally {
      await act(async () => root.unmount());
      container.remove();
    }

    // 2. Certificate Transparency Brand & Phishing Scorer
    expect(scoreBrandDomainCandidate('*.hsoc.hpt.vn', 'hpt.vn')?.kind).toBe('verified_asset');
    const spoof = scoreBrandDomainCandidate('login.hpt-vn.xyz', 'hpt.vn');
    expect(spoof?.kind).toBe('suspicious_lookalike');
    expect(spoof!.riskScore).toBeGreaterThanOrEqual(75);
    expect(scoreBrandDomainCandidate('unrelated-company.com', 'hpt.vn')).toBeNull();

    vi.stubGlobal(
      'fetch',
      vi.fn(async (url: string | URL) => {
        const u = String(url);
        if (u.includes('%.hpt.vn') || u.includes('%25.hpt.vn')) {
          return new Response(
            JSON.stringify([
              { name_value: 'hsoc.hpt.vn\nmail.hpt.vn', issuer_name: "C=US, O=Let's Encrypt, CN=R11", entry_timestamp: '2026-12-01T00:00:00' },
            ]),
            { status: 200 },
          );
        }
        return new Response(
          JSON.stringify([
            { name_value: 'portal.hpt-vn.top', issuer_name: 'CN=ZeroSSL', entry_timestamp: '2026-12-04T00:00:00' },
          ]),
          { status: 200 },
        );
      }),
    );

    const radar = await fetchHptCtBrandRadar(1_796_550_000_000);
    expect(radar).toBeDefined();
    expect(radar!.verifiedAssets.map((a) => a.domain)).toEqual(
      expect.arrayContaining(['hsoc.hpt.vn', 'mail.hpt.vn']),
    );
    expect(radar!.suspiciousLookalikes[0].domain).toBe('portal.hpt-vn.top');

    const analyzed = analyzeCtCertificateEntries([
      { name_value: '*.cloud.hpt.vn', entry_timestamp: '2026-11-20' },
      { name_value: 'sso.hpt-vietnam.click', entry_timestamp: '2026-11-25' },
    ]);
    expect(analyzed.verifiedAssets).toHaveLength(1);
    expect(analyzed.suspiciousLookalikes).toHaveLength(1);
  });
});
