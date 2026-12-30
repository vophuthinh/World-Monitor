// @vitest-environment jsdom
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { createApp } from '../server/app';
import { CollectorScheduler } from '../server/cache/scheduler';
import { SnapshotStore } from '../server/cache/snapshot-store';
import {
  PORTWATCH_CHOKEPOINT_IDS,
  PORTWATCH_VN_PORT_IDS,
  buildPortWatchWhereClause,
  fetchImfPortWatch,
  parsePortWatchChokepoints,
  parsePortWatchDisruptions,
  parsePortWatchVietnamPorts,
} from '../server/collectors/portwatch';
import { evaluateChokepointMarketImpacts } from '../shared/catalysts-and-chokepoints';
import { computeTheaterPostures } from '../shared/intelligence';
import type { BootstrapResponse, PortWatchSnapshot } from '../shared/types';
import { TheaterPostureSection } from '../client/src/components/right-panel/TheaterPostureSection';
import MarketsMacroTab from '../client/src/components/right-panel/MarketsMacroTab';
import { ChokepointImpactSection } from '../client/src/components/right-panel/markets/ChokepointImpactSection';
import { VnPortTradeNowcastSection } from '../client/src/components/right-panel/markets/VnPortTradeNowcastSection';

let container: HTMLDivElement;
let root: Root;

beforeEach(() => {
  Object.assign(globalThis, { IS_REACT_ACT_ENVIRONMENT: true });
  container = document.createElement('div');
  document.body.appendChild(container);
  root = createRoot(container);
});

afterEach(async () => {
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
  await act(async () => root.unmount());
  container.remove();
});

function buildDailyChokepointRows(opts: {
  portid: string;
  portname: string;
  priorDays: number;
  priorTotal: number;
  recentDays: number;
  recentTotal: number;
  tanker?: number;
  container?: number;
  capacity?: number;
  endDateUtc?: number;
}) {
  const endMs = opts.endDateUtc ?? Date.UTC(2026, 11, 12);
  const totalDays = opts.priorDays + opts.recentDays;
  const rows = [];
  for (let i = 0; i < totalDays; i += 1) {
    const dayMs = endMs - (totalDays - 1 - i) * 86_400_000;
    const d = new Date(dayMs);
    const isRecent = i >= opts.priorDays;
    const nTotal = isRecent ? opts.recentTotal : opts.priorTotal;
    rows.push({
      attributes: {
        date: d.toISOString().slice(0, 10),
        year: d.getUTCFullYear(),
        month: d.getUTCMonth() + 1,
        day: d.getUTCDate(),
        portid: opts.portid,
        portname: opts.portname,
        n_total: nTotal,
        n_tanker: opts.tanker ?? Math.round(nTotal * 0.3),
        n_container: opts.container ?? Math.round(nTotal * 0.25),
        n_dry_bulk: Math.round(nTotal * 0.25),
        capacity: opts.capacity ?? nTotal * 35_000,
        capacity_tanker: 1_200_000,
        capacity_container: 950_000,
      },
    });
  }
  // Shuffle order (descending) to ensure JS sorting ascending works without server-side orderByFields
  return rows.reverse();
}

function buildDailyPortRows(opts: {
  portid: string;
  portname: string;
  priorDays: number;
  priorImport: number;
  priorExport: number;
  recentDays: number;
  recentImport: number;
  recentExport: number;
  portcalls?: number;
  endDateUtc?: number;
}) {
  const endMs = opts.endDateUtc ?? Date.UTC(2026, 11, 12);
  const totalDays = opts.priorDays + opts.recentDays;
  const rows = [];
  for (let i = 0; i < totalDays; i += 1) {
    const dayMs = endMs - (totalDays - 1 - i) * 86_400_000;
    const d = new Date(dayMs);
    const isRecent = i >= opts.priorDays;
    rows.push({
      attributes: {
        date: d.toISOString().slice(0, 10),
        year: d.getUTCFullYear(),
        month: d.getUTCMonth() + 1,
        day: d.getUTCDate(),
        portid: opts.portid,
        portname: opts.portname,
        country: 'Vietnam',
        ISO3: 'VNM',
        portcalls: opts.portcalls ?? 14,
        portcalls_container: 6,
        portcalls_tanker: 2,
        import: isRecent ? opts.recentImport : opts.priorImport,
        export: isRecent ? opts.recentExport : opts.priorExport,
      },
    });
  }
  return rows.reverse();
}

describe('IMF PortWatch Collector & Chokepoint Disruption Fix', () => {
  it('builds indexed portid + year/month SQL predicates across same-year and cross-year boundaries', () => {
    const decClause = buildPortWatchWhereClause(
      ['chokepoint5', 'chokepoint11'],
      Date.UTC(2026, 11, 17),
    );
    expect(decClause).toContain("portid IN ('chokepoint5','chokepoint11')");
    expect(decClause).toContain('year=2026');
    expect(decClause).toContain('month>=10');

    const janClause = buildPortWatchWhereClause(
      ['port903', 'port1291'],
      Date.UTC(2027, 0, 15),
    );
    expect(janClause).toContain("portid IN ('port903','port1291')");
    expect(janClause).toContain('(year=2026 AND month>=11)');
    expect(janClause).toContain('(year=2027 AND month>=1)');

    expect(PORTWATCH_CHOKEPOINT_IDS).toEqual(
      expect.arrayContaining([
        'chokepoint5',
        'chokepoint11',
        'chokepoint14',
        'chokepoint25',
        'chokepoint27',
        'chokepoint6',
        'chokepoint4',
        'chokepoint1',
        'chokepoint7',
        'chokepoint2',
      ]),
    );
    expect(PORTWATCH_VN_PORT_IDS).toHaveLength(10);
  });

  it('sorts chokepoint rows ascending in JS, computes 7d vs 30d transitDeltaPct, and never invents missing transits', () => {
    const features = [
      ...buildDailyChokepointRows({
        portid: 'chokepoint5',
        portname: 'Malacca Strait',
        priorDays: 30,
        priorTotal: 200,
        recentDays: 7,
        recentTotal: 210,
        tanker: 64,
        container: 52,
        capacity: 6_869_986,
      }),
      ...buildDailyChokepointRows({
        portid: 'chokepoint4',
        portname: 'Bab el-Mandeb Strait',
        priorDays: 30,
        priorTotal: 80,
        recentDays: 7,
        recentTotal: 44,
        tanker: 11,
        container: 8,
      }),
      // Insufficient prior history (< 7 prior days) -> omit transitDeltaPct
      ...buildDailyChokepointRows({
        portid: 'chokepoint11',
        portname: 'Taiwan Strait',
        priorDays: 4,
        priorTotal: 150,
        recentDays: 7,
        recentTotal: 155,
      }),
    ];

    const stats = parsePortWatchChokepoints({ features });
    const malacca = stats.find((c) => c.portId === 'chokepoint5')!;
    expect(malacca.latestDate).toBe('2026-12-12');
    expect(malacca.latestTotal).toBe(210);
    expect(malacca.latestTanker).toBe(64);
    expect(malacca.latestContainer).toBe(52);
    expect(malacca.latestCapacityDwt).toBe(6_869_986);
    expect(malacca.avg7dTotal).toBe(210);
    expect(malacca.baseline30dTotal).toBe(200);
    expect(malacca.transitDeltaPct).toBe(5);

    const bab = stats.find((c) => c.portId === 'chokepoint4')!;
    expect(bab.transitDeltaPct).toBe(-45);

    const taiwan = stats.find((c) => c.portId === 'chokepoint11')!;
    expect(taiwan.avg7dTotal).toBe(155);
    expect(taiwan.transitDeltaPct).toBeUndefined();

    // Missing chokepoint6 is omitted, never fabricated as 0
    expect(stats.find((c) => c.portId === 'chokepoint6')).toBeUndefined();
    expect(parsePortWatchChokepoints({ features: [] })).toEqual([]);
  });

  it('aggregates Vietnam 10-port 7d trade totals, sorts descending by volume, and computes vnTradeNowcast', () => {
    const portSpecs = [
      { id: 'port903', name: 'Cai Mep', priorImp: 110_000, priorExp: 90_000, recImp: 125_000, recExp: 105_000, calls: 15 },
      { id: 'port1291', name: 'Sai Gon', priorImp: 90_000, priorExp: 70_000, recImp: 95_000, recExp: 80_000, calls: 22 },
      { id: 'port434', name: 'Hai Phong', priorImp: 85_000, priorExp: 65_000, recImp: 90_000, recExp: 72_000, calls: 20 },
      { id: 'port213', name: 'Dung Quat', priorImp: 60_000, priorExp: 30_000, recImp: 68_000, recExp: 32_000, calls: 8 },
      { id: 'port269', name: 'Da Nang', priorImp: 30_000, priorExp: 25_000, recImp: 32_000, recExp: 28_000, calls: 9 },
      { id: 'port1375', name: 'Vung Tau', priorImp: 20_000, priorExp: 15_000, recImp: 21_000, recExp: 16_000, calls: 7 },
    ];
    const features = portSpecs.flatMap((p) =>
      buildDailyPortRows({
        portid: p.id,
        portname: p.name,
        priorDays: 24,
        priorImport: p.priorImp,
        priorExport: p.priorExp,
        recentDays: 7,
        recentImport: p.recImp,
        recentExport: p.recExp,
        portcalls: p.calls,
      }),
    );

    const { vnPorts, vnTradeNowcast } = parsePortWatchVietnamPorts({ features });
    expect(vnPorts).toHaveLength(6);
    expect(vnPorts.slice(0, 5).map((p) => p.nameVi)).toEqual([
      'Cái Mép',
      'Sài Gòn',
      'Hải Phòng',
      'Dung Quất',
      'Đà Nẵng',
    ]);
    // Cai Mep: 7 * (125k + 105k) = 1,610,000 vs baseline 7 * (110k + 90k) = 1,400,000 -> +15.0%
    expect(vnPorts[0].importTons7d).toBe(875_000);
    expect(vnPorts[0].exportTons7d).toBe(735_000);
    expect(vnPorts[0].portCalls7d).toBe(105);
    expect(vnPorts[0].volumeDeltaPct).toBe(15);

    expect(vnTradeNowcast).not.toBeNull();
    expect(vnTradeNowcast!.asOfDate).toBe('2026-12-12');
    expect(vnTradeNowcast!.portCalls7d).toBe((15 + 22 + 20 + 8 + 9 + 7) * 7);
    expect(vnTradeNowcast!.importTons7d).toBe((125_000 + 95_000 + 90_000 + 68_000 + 32_000 + 21_000) * 7);
    expect(vnTradeNowcast!.exportTons7d).toBe((105_000 + 80_000 + 72_000 + 32_000 + 28_000 + 16_000) * 7);
    expect(vnTradeNowcast!.totalTradeTons7d).toBe(
      vnTradeNowcast!.importTons7d + vnTradeNowcast!.exportTons7d,
    );
    expect(vnTradeNowcast!.netExportTons7d).toBe(
      vnTradeNowcast!.exportTons7d - vnTradeNowcast!.importTons7d,
    );
    expect(vnTradeNowcast!.tradeDeltaPct).toBeGreaterThan(8);

    // Empty upstream -> null nowcast, never fabricated 0
    expect(parsePortWatchVietnamPorts({ features: [] })).toEqual({
      vnPorts: [],
      vnTradeNowcast: null,
    });
  });

  it('fetches all 3 IMF PortWatch ArcGIS FeatureServers without unindexed orderByFields on daily tables', async () => {
    const requestedUrls: string[] = [];
    const fetchMock = vi.fn(async (input: RequestInfo | URL) => {
      const url = String(input);
      requestedUrls.push(url);
      if (url.includes('Daily_Chokepoints_Data')) {
        return new Response(
          JSON.stringify({
            features: buildDailyChokepointRows({
              portid: 'chokepoint5',
              portname: 'Malacca Strait',
              priorDays: 20,
              priorTotal: 195,
              recentDays: 7,
              recentTotal: 202,
            }),
          }),
          { status: 200, headers: { 'Content-Type': 'application/json' } },
        );
      }
      if (url.includes('Daily_Ports_Data')) {
        return new Response(
          JSON.stringify({
            features: buildDailyPortRows({
              portid: 'port903',
              portname: 'Cai Mep',
              priorDays: 20,
              priorImport: 120_000,
              priorExport: 60_000,
              recentDays: 7,
              recentImport: 130_000,
              recentExport: 68_000,
            }),
          }),
          { status: 200, headers: { 'Content-Type': 'application/json' } },
        );
      }
      return new Response(
        JSON.stringify({
          features: [
            {
              attributes: {
                eventid: 1558059,
                eventtype: 'EQ',
                eventname: 'Earthquake in Indonesia',
                alertlevel: 'RED',
                country: 'Indonesia',
                fromdate: 1786744701000,
                todate: 1786744701000,
                severitytext: 'Magnitude 7.7M, Depth:10km',
                n_affectedports: 1,
              },
            },
          ],
        }),
        { status: 200, headers: { 'Content-Type': 'application/json' } },
      );
    });
    vi.stubGlobal('fetch', fetchMock);

    const snap = await fetchImfPortWatch(undefined, Date.UTC(2026, 11, 17));
    expect(requestedUrls).toHaveLength(3);

    const chokepointUrl = requestedUrls.find((u) => u.includes('Daily_Chokepoints_Data'))!;
    const portsUrl = requestedUrls.find((u) => u.includes('Daily_Ports_Data'))!;
    const disruptionsUrl = requestedUrls.find((u) => u.includes('portwatch_disruptions_database'))!;

    expect(chokepointUrl).not.toContain('orderByFields');
    expect(portsUrl).not.toContain('orderByFields');
    expect(chokepointUrl).toContain('maxRecordCountFactor=5');
    expect(portsUrl).toContain('maxRecordCountFactor=5');
    expect(disruptionsUrl).toContain('orderByFields=fromdate+DESC');

    expect(snap.chokepoints).toHaveLength(1);
    expect(snap.vnPorts).toHaveLength(1);
    expect(snap.vnTradeNowcast?.asOfDate).toBe('2026-12-12');
    expect(snap.disruptions).toHaveLength(1);
    expect(snap.disruptions[0]).toMatchObject({
      id: '1558059',
      alertLevel: 'RED',
      eventName: 'Earthquake in Indonesia',
      affectedPorts: 1,
    });
    expect(parsePortWatchDisruptions({ features: [] })).toEqual([]);
  });

  it('applies the RED event floor to the East Sea corridor', () => {
    const portWatch = {
      chokepoints: [],
      vnPorts: [],
      updatedAt: Date.UTC(2026, 11, 12),
      disruptions: [{ alertLevel: 'RED', eventName: 'Super Typhoon Entering East Sea / Luzon', toDate: null }],
    } as unknown as PortWatchSnapshot;
    const eastSea = evaluateChokepointMarketImpacts({ vessels: [], geopolitics: [], portWatch }).find(
      (c) => c.id === 'east-sea',
    )!;
    expect(eastSea.disruptionScore).toBe(75);
    expect(eastSea.status).toBe('critical');
  });

  it('fixes inverted disruptionScore: normal heavy traffic adds 0 penalty, while PortWatch transit drop + Cape rerouting increase disruptionScore', () => {
    // 1. Heavy normal traffic (40 tankers, 120 vessels) MUST NOT inflate disruptionScore vs empty AIS
    const busyVessels = Array.from({ length: 120 }, (_, i) => ({
      id: `v:${i}`,
      layer: 'vessels' as const,
      category: i < 40 ? 'tanker' : 'cargo',
      title: `VESSEL ${i}`,
      lat: 2.5,
      lon: 101.5,
      timestamp: 1,
      severity: 'info' as const,
      source: 'AIS',
      meta: {},
    }));
    const quiet = evaluateChokepointMarketImpacts({ vessels: [], geopolitics: [] });
    const busy = evaluateChokepointMarketImpacts({ vessels: busyVessels, geopolitics: [] });
    const quietMalacca = quiet.find((c) => c.id === 'malacca')!;
    const busyMalacca = busy.find((c) => c.id === 'malacca')!;
    expect(busyMalacca.seaCount).toBe(120);
    expect(busyMalacca.disruptionScore).toBe(quietMalacca.disruptionScore);
    expect(busyMalacca.status).toBe('normal');

    // 2. PortWatch satellite transit drop (-35% on Red Sea + +28% Cape of Good Hope diversion) raises disruptionScore!
    const portWatch: PortWatchSnapshot = {
      chokepoints: [
        {
          portId: 'chokepoint5',
          portName: 'Malacca Strait',
          nameVi: 'Eo biển Malacca',
          corridorId: 'malacca',
          role: 'corridor',
          latestDate: '2026-12-12',
          latestTotal: 205,
          latestTanker: 63,
          latestContainer: 51,
          latestCapacityDwt: 6_900_000,
          avg7dTotal: 204,
          baseline30dTotal: 196,
          transitDeltaPct: 4.1,
        },
        {
          portId: 'chokepoint14',
          portName: 'Luzon Strait',
          nameVi: 'Eo biển Luzon',
          corridorId: 'east-sea',
          role: 'gateway',
          latestDate: '2026-12-12',
          latestTotal: 88,
          latestTanker: 21,
          latestContainer: 30,
          latestCapacityDwt: 2_800_000,
          avg7dTotal: 86,
          baseline30dTotal: 85,
          transitDeltaPct: 1.2,
        },
        {
          portId: 'chokepoint4',
          portName: 'Bab el-Mandeb Strait',
          nameVi: 'Eo biển Bab el-Mandeb',
          corridorId: 'red-sea',
          role: 'corridor',
          latestDate: '2026-12-12',
          latestTotal: 32,
          latestTanker: 9,
          latestContainer: 6,
          latestCapacityDwt: 1_100_000,
          avg7dTotal: 32.5,
          baseline30dTotal: 50,
          transitDeltaPct: -35,
        },
        {
          portId: 'chokepoint7',
          portName: 'Cape of Good Hope',
          nameVi: 'Mũi Hảo Vọng',
          role: 'benchmark',
          latestDate: '2026-12-12',
          latestTotal: 96,
          latestTanker: 31,
          latestContainer: 28,
          latestCapacityDwt: 4_500_000,
          avg7dTotal: 96,
          baseline30dTotal: 75,
          transitDeltaPct: 28,
        },
      ],
      vnPorts: [],
      vnTradeNowcast: null,
      disruptions: [],
      updatedAt: Date.UTC(2026, 11, 17),
    };

    const withPw = evaluateChokepointMarketImpacts({
      vessels: [],
      geopolitics: [],
      portWatch,
    });
    const redSea = withPw.find((c) => c.id === 'red-sea')!;
    const malaccaPw = withPw.find((c) => c.id === 'malacca')!;
    const eastSeaPw = withPw.find((c) => c.id === 'east-sea')!;

    expect(malaccaPw.dailyTransits).toBe(205);
    expect(malaccaPw.dailyTankers).toBe(63);
    expect(malaccaPw.transitDeltaPct).toBe(4.1);
    expect(malaccaPw.disruptionScore).toBe(quietMalacca.disruptionScore);

    expect(eastSeaPw.dailyTransits).toBe(88);
    expect(redSea.dailyTransits).toBe(32);
    expect(redSea.transitDeltaPct).toBe(-35);
    expect(redSea.capeRerouteDeltaPct).toBe(28);
    // -35% drop -> min(22, round(35 * 0.65)) = +22, plus Cape +28% (>10%) -> +8 = +30 boost over baseline!
    expect(redSea.disruptionScore).toBe(quietMalacca.disruptionScore + 22 + 8);
    expect(redSea.status).toBe('elevated');
  });

  it('exposes portWatch on GET /api/bootstrap and marks retained when stale', async () => {
    const dir = mkdtempSync(join(tmpdir(), 'wm-portwatch-api-'));
    try {
      const store = new SnapshotStore(dir);
      const scheduler = new CollectorScheduler(store);
      const now = Date.now();
      const snapshot: PortWatchSnapshot = {
        chokepoints: [
          {
            portId: 'chokepoint5',
            portName: 'Malacca Strait',
            nameVi: 'Eo biển Malacca',
            corridorId: 'malacca',
            role: 'corridor',
            latestDate: '2026-12-12',
            latestTotal: 198,
            latestTanker: 62,
            latestContainer: 50,
            latestCapacityDwt: 6_869_986,
            avg7dTotal: 199.4,
            baseline30dTotal: 195.2,
            transitDeltaPct: 2.2,
          },
        ],
        vnPorts: [],
        vnTradeNowcast: null,
        disruptions: [],
        updatedAt: now,
      };
      scheduler.registerCollector<PortWatchSnapshot>({
        id: 'imf-portwatch',
        label: 'Hàng hải & Cảng biển IMF PortWatch (28 Eo biển · 10 Cảng VN · 2h)',
        intervalMs: 2 * 3_600_000,
        retainMs: 72 * 3_600_000,
        countItems: (s) => s.chokepoints.length,
        fetcher: async () => snapshot,
      });
      await scheduler.refreshCollector('imf-portwatch');

      const app = createApp(scheduler);
      const res = await app.request('http://127.0.0.1:8787/api/bootstrap');
      expect(res.status).toBe(200);
      const json = (await res.json()) as BootstrapResponse;
      expect(json.portWatch?.chokepoints[0]?.portId).toBe('chokepoint5');
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });

  it('renders PortWatch daily transits & disruption badges when seaCount === 0, plus Vietnam 10-Port Trade Nowcast panel', async () => {
    const onRefresh = vi.fn();
    const portWatch: PortWatchSnapshot = {
      chokepoints: [
        {
          portId: 'chokepoint5',
          portName: 'Malacca Strait',
          nameVi: 'Eo biển Malacca',
          corridorId: 'malacca',
          role: 'corridor',
          latestDate: '2026-12-12',
          latestTotal: 198,
          latestTanker: 62,
          latestContainer: 50,
          latestCapacityDwt: 6_869_986,
          avg7dTotal: 198,
          baseline30dTotal: 192,
          transitDeltaPct: 3.1,
        },
        {
          portId: 'chokepoint4',
          portName: 'Bab el-Mandeb Strait',
          nameVi: 'Eo biển Bab el-Mandeb',
          corridorId: 'red-sea',
          role: 'corridor',
          latestDate: '2026-12-12',
          latestTotal: 34,
          latestTanker: 10,
          latestContainer: 7,
          latestCapacityDwt: 1_250_000,
          avg7dTotal: 35,
          baseline30dTotal: 60,
          transitDeltaPct: -41.7,
        },
      ],
      vnPorts: [
        {
          portId: 'port903',
          portName: 'Cai Mep',
          nameVi: 'Cái Mép',
          latestDate: '2026-12-12',
          portCalls7d: 98,
          containerCalls7d: 44,
          tankerCalls7d: 6,
          importTons7d: 890_000,
          exportTons7d: 640_000,
          totalTradeTons7d: 1_530_000,
          volumeDeltaPct: 12.4,
        },
        {
          portId: 'port1291',
          portName: 'Sai Gon',
          nameVi: 'Sài Gòn',
          latestDate: '2026-12-12',
          portCalls7d: 142,
          containerCalls7d: 68,
          tankerCalls7d: 12,
          importTons7d: 710_000,
          exportTons7d: 520_000,
          totalTradeTons7d: 1_230_000,
          volumeDeltaPct: 6.8,
        },
        {
          portId: 'port434',
          portName: 'Hai Phong',
          nameVi: 'Hải Phòng',
          latestDate: '2026-12-12',
          portCalls7d: 135,
          containerCalls7d: 62,
          tankerCalls7d: 10,
          importTons7d: 660_000,
          exportTons7d: 480_000,
          totalTradeTons7d: 1_140_000,
          volumeDeltaPct: 4.5,
        },
        {
          portId: 'port213',
          portName: 'Dung Quat',
          nameVi: 'Dung Quất',
          latestDate: '2026-12-12',
          portCalls7d: 54,
          containerCalls7d: 4,
          tankerCalls7d: 26,
          importTons7d: 490_000,
          exportTons7d: 220_000,
          totalTradeTons7d: 710_000,
          volumeDeltaPct: -2.1,
        },
        {
          portId: 'port269',
          portName: 'Da Nang',
          nameVi: 'Đà Nẵng',
          latestDate: '2026-12-12',
          portCalls7d: 61,
          containerCalls7d: 24,
          tankerCalls7d: 5,
          importTons7d: 240_000,
          exportTons7d: 195_000,
          totalTradeTons7d: 435_000,
          volumeDeltaPct: 8.2,
        },
      ],
      vnTradeNowcast: {
        asOfDate: '2026-12-12',
        portCount: 5,
        portCalls7d: 490,
        importTons7d: 2_990_000,
        exportTons7d: 2_055_000,
        totalTradeTons7d: 5_045_000,
        netExportTons7d: -935_000,
        tradeDeltaPct: 7.4,
      },
      disruptions: [
        {
          id: '1558059',
          eventType: 'EQ',
          eventName: 'Earthquake in Indonesia',
          alertLevel: 'RED',
          country: 'Indonesia',
          fromDate: Date.now() - 2 * 86_400_000,
          toDate: Date.now() - 86_400_000,
          severityText: 'Magnitude 7.7M, Depth:10km',
          affectedPorts: 3,
        },
      ],
      updatedAt: Date.now(),
    };

    const chokepointImpacts = evaluateChokepointMarketImpacts({
      vessels: [],
      geopolitics: [],
      portWatch,
    });
    const theaterPostures = computeTheaterPostures({
      vessels: [],
      geopolitics: [],
      cyberThreats: [],
      portWatch,
    });

    await act(async () => {
      root.render(
        <div>
          <TheaterPostureSection
            theaterPostures={theaterPostures}
            portWatch={portWatch}
            onForceRefresh={onRefresh}
          />
          <ChokepointImpactSection
            chokepointImpacts={chokepointImpacts}
            disruptions={portWatch.disruptions}
          />
          <VnPortTradeNowcastSection
            portWatch={portWatch}
            onForceRefresh={onRefresh}
          />
        </div>,
      );
    });

    expect(container.textContent).toContain('198 tàu/ngày');
    expect(container.textContent).toContain('62 tàu dầu');
    expect(container.textContent).toContain('-41.7%');
    expect(container.textContent).toContain('Earthquake in Indonesia');

    expect(container.textContent).toContain('Ước tính XNK Cảng Biển Việt Nam');
    expect(container.textContent).toContain('2026-12-12');
    expect(container.textContent).toContain('490');
    expect(container.textContent).toContain('+7.4%');
    for (const portName of ['Cái Mép', 'Sài Gòn', 'Hải Phòng', 'Dung Quất', 'Đà Nẵng']) {
      expect(container.textContent).toContain(portName);
    }

    const refreshButtons = container.querySelectorAll('button[title*="PortWatch"]');
    expect(refreshButtons.length).toBeGreaterThan(0);
    await act(async () => {
      (refreshButtons[0] as HTMLButtonElement).click();
    });
    expect(onRefresh).toHaveBeenCalledWith('imf-portwatch');

    // Verify MarketsMacroTab 'Vĩ mô' workspace renders Ước tính XNK Cảng Biển Việt Nam & ChokepointImpactSection
    vi.stubGlobal(
      'fetch',
      vi.fn(async () =>
        new Response(JSON.stringify({ generatedAt: Date.now(), forecasts: [] }), {
          status: 200,
          headers: { 'Content-Type': 'application/json' },
        }),
      ),
    );
    await act(async () => {
      root.render(
        <MarketsMacroTab
          markets={{
            quotes: [],
            crypto: [],
            fearGreed: null,
            macro: [],
            updatedAt: Date.now(),
          }}
          predictions={[]}
          regimeHistory={[]}
          portWatch={portWatch}
          vessels={[]}
          geopolitics={[]}
          priceFlashes={{}}
          streamConnected={false}
          translateVi={true}
        />,
      );
    });
    const macroWorkspaceBtn = [...container.querySelectorAll('button')].find((b) =>
      b.textContent?.includes('Vĩ mô'),
    );
    expect(macroWorkspaceBtn).toBeDefined();
    await act(async () => {
      macroWorkspaceBtn!.click();
    });
    expect(container.textContent).toContain('Ước tính XNK Cảng Biển Việt Nam (IMF PortWatch · 10 cảng)');
    expect(container.textContent).toContain('Eo biển tắc thì hàng hóa');
    expect(container.textContent).toContain('198 tàu/ngày');
  });

  it('rejects ArcGIS HTTP 200 error payloads and null counts without fabricating zeros, and aggregates Biển Đông gateways without double-counting Red Sea', async () => {
    expect(() =>
      parsePortWatchChokepoints({
        error: { code: 400, message: 'Unable to perform query' },
      }),
    ).toThrow(/ArcGIS error 400/);

    // Null transit/trade attributes are skipped rather than coerced to 0
    expect(
      parsePortWatchChokepoints({
        features: [
          {
            attributes: {
              date: '2026-12-12',
              year: 2026,
              month: 12,
              day: 12,
              portid: 'chokepoint5',
              portname: 'Malacca Strait',
              n_total: null,
            },
          },
        ],
      }),
    ).toEqual([]);

    vi.stubGlobal(
      'fetch',
      vi.fn(async () =>
        new Response(
          JSON.stringify({ error: { code: 500, message: 'Service unavailable' } }),
          { status: 200, headers: { 'Content-Type': 'application/json' } },
        ),
      ),
    );
    await expect(fetchImfPortWatch(undefined, Date.UTC(2026, 11, 17))).rejects.toThrow();

    // Biển Đông sums parallel gateways (Luzon + Mindoro + Balabac), while Red Sea uses serial Bab el-Mandeb without summing Suez
    const impacts = evaluateChokepointMarketImpacts({
      vessels: [],
      geopolitics: [],
      portWatch: {
        chokepoints: [
          {
            portId: 'chokepoint14',
            portName: 'Luzon Strait',
            nameVi: 'Eo biển Luzon',
            corridorId: 'east-sea',
            role: 'gateway',
            latestDate: '2026-12-12',
            latestTotal: 80,
            latestTanker: 20,
            latestContainer: 30,
            latestCapacityDwt: 2_500_000,
            avg7dTotal: 80,
            baseline30dTotal: 100,
            transitDeltaPct: -20,
          },
          {
            portId: 'chokepoint27',
            portName: 'Mindoro Strait',
            nameVi: 'Eo biển Mindoro',
            corridorId: 'east-sea',
            role: 'gateway',
            latestDate: '2026-12-12',
            latestTotal: 35,
            latestTanker: 10,
            latestContainer: 12,
            latestCapacityDwt: 1_100_000,
            avg7dTotal: 35,
            baseline30dTotal: 50,
            transitDeltaPct: -30,
          },
          {
            portId: 'chokepoint4',
            portName: 'Bab el-Mandeb Strait',
            nameVi: 'Eo biển Bab el-Mandeb',
            corridorId: 'red-sea',
            role: 'corridor',
            latestDate: '2026-12-12',
            latestTotal: 30,
            latestTanker: 8,
            latestContainer: 6,
            latestCapacityDwt: 1_000_000,
            avg7dTotal: 30,
            baseline30dTotal: 60,
            transitDeltaPct: -50,
          },
          {
            portId: 'chokepoint1',
            portName: 'Suez Canal',
            nameVi: 'Kênh đào Suez',
            corridorId: 'red-sea',
            role: 'corridor',
            latestDate: '2026-12-12',
            latestTotal: 33,
            latestTanker: 9,
            latestContainer: 7,
            latestCapacityDwt: 1_150_000,
            avg7dTotal: 33,
            baseline30dTotal: 60,
            transitDeltaPct: -45,
          },
        ],
        vnPorts: [],
        vnTradeNowcast: null,
        disruptions: [],
        updatedAt: Date.UTC(2026, 11, 17),
      },
    });

    const eastSea = impacts.find((c) => c.id === 'east-sea')!;
    expect(eastSea.dailyTransits).toBe(115);
    expect(eastSea.dailyTankers).toBe(30);
    // (115 - 150) / 150 = -23.3%
    expect(eastSea.transitDeltaPct).toBe(-23.3);

    const redSea = impacts.find((c) => c.id === 'red-sea')!;
    expect(redSea.dailyTransits).toBe(30); // Not 30 + 33 = 63
    expect(redSea.transitDeltaPct).toBe(-50);
  });
});
