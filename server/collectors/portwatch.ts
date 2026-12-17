import type {
  PortWatchChokepointStat,
  PortWatchDisruptionItem,
  PortWatchSnapshot,
  PortWatchVietnamPortStat,
  StrategicCorridorId,
  VietnamPortTradeNowcast,
} from '@shared/types';
import { NAMED_APP_UA, fetchJsonWithTimeout } from '../lib/http';

const PORTWATCH_BASE_URL =
  'https://services9.arcgis.com/weJ1QsnbMYJlCHdG/ArcGIS/rest/services';

interface ChokepointMeta {
  nameVi: string;
  corridorId?: StrategicCorridorId;
  role: 'corridor' | 'gateway' | 'benchmark';
  order: number;
}

const CHOKEPOINT_META: Readonly<Record<string, ChokepointMeta>> = {
  chokepoint5: { nameVi: 'Eo biển Malacca', corridorId: 'malacca', role: 'corridor', order: 1 },
  chokepoint11: { nameVi: 'Eo biển Đài Loan', corridorId: 'taiwan', role: 'corridor', order: 2 },
  chokepoint14: { nameVi: 'Eo biển Luzon', corridorId: 'east-sea', role: 'gateway', order: 3 },
  chokepoint27: { nameVi: 'Eo biển Mindoro', corridorId: 'east-sea', role: 'gateway', order: 4 },
  chokepoint25: { nameVi: 'Eo biển Balabac', corridorId: 'east-sea', role: 'gateway', order: 5 },
  chokepoint6: { nameVi: 'Eo biển Hormuz', corridorId: 'hormuz', role: 'corridor', order: 6 },
  chokepoint4: { nameVi: 'Eo biển Bab el-Mandeb', corridorId: 'red-sea', role: 'corridor', order: 7 },
  chokepoint1: { nameVi: 'Kênh đào Suez', corridorId: 'red-sea', role: 'corridor', order: 8 },
  chokepoint7: { nameVi: 'Mũi Hảo Vọng', role: 'benchmark', order: 9 },
  chokepoint2: { nameVi: 'Kênh đào Panama', role: 'benchmark', order: 10 },
};

const VN_PORT_NAMES_VI: Readonly<Record<string, string>> = {
  port903: 'Cái Mép',
  port1291: 'Sài Gòn',
  port434: 'Hải Phòng',
  port213: 'Dung Quất',
  port269: 'Đà Nẵng',
  port1078: 'Quy Nhơn',
  port473: 'Hòn Gai',
  port819: 'Nghệ Tĩnh',
  port1375: 'Vũng Tàu',
  port983: 'Cần Thơ',
};

export const PORTWATCH_CHOKEPOINT_IDS = Object.keys(CHOKEPOINT_META);
export const PORTWATCH_VN_PORT_IDS = Object.keys(VN_PORT_NAMES_VI);

interface ArcGisFeatureResponse<T> {
  features?: Array<{ attributes?: T }>;
  error?: {
    code?: number;
    message?: string;
  };
}

interface RawChokepointAttr {
  date?: string | number | null;
  year?: number | null;
  month?: number | null;
  day?: number | null;
  portid?: string | null;
  portname?: string | null;
  n_total?: number | string | null;
  n_container?: number | string | null;
  n_tanker?: number | string | null;
  n_dry_bulk?: number | string | null;
  capacity?: number | string | null;
  capacity_tanker?: number | string | null;
  capacity_container?: number | string | null;
}

interface RawPortAttr {
  date?: string | number | null;
  year?: number | null;
  month?: number | null;
  day?: number | null;
  portid?: string | null;
  portname?: string | null;
  portcalls?: number | string | null;
  portcalls_container?: number | string | null;
  portcalls_tanker?: number | string | null;
  import?: number | string | null;
  export?: number | string | null;
}

interface RawDisruptionAttr {
  eventid?: number | string | null;
  eventtype?: string | null;
  eventname?: string | null;
  alertlevel?: string | null;
  country?: string | null;
  fromdate?: number | string | null;
  todate?: number | string | null;
  severitytext?: string | null;
  n_affectedports?: number | string | null;
}

function finiteNonNeg(raw: unknown): number | null {
  if (raw === null || raw === undefined || raw === '' || typeof raw === 'boolean') return null;
  const n = typeof raw === 'number' ? raw : Number(raw);
  return Number.isFinite(n) && n >= 0 ? n : null;
}

function resolveIsoDate(attr: {
  date?: string | number | null;
  year?: number | null;
  month?: number | null;
  day?: number | null;
}): string | null {
  const y = finiteNonNeg(attr.year);
  const m = finiteNonNeg(attr.month);
  const d = finiteNonNeg(attr.day);
  if (
    y !== null &&
    m !== null &&
    d !== null &&
    Number.isInteger(y) &&
    Number.isInteger(m) &&
    Number.isInteger(d) &&
    y >= 2000 &&
    m >= 1 &&
    m <= 12 &&
    d >= 1 &&
    d <= 31
  ) {
    return `${y}-${String(m).padStart(2, '0')}-${String(d).padStart(2, '0')}`;
  }

  if (typeof attr.date === 'string') {
    const match = attr.date.trim().match(/^(\d{4}-\d{2}-\d{2})/);
    if (match) return match[1]!;
    const parsed = Date.parse(attr.date);
    if (Number.isFinite(parsed)) return new Date(parsed).toISOString().slice(0, 10);
  } else if (typeof attr.date === 'number' && Number.isFinite(attr.date) && attr.date > 0) {
    return new Date(attr.date).toISOString().slice(0, 10);
  }

  return null;
}

/**
 * Builds an indexed ArcGIS SQL predicate filtering `portid IN (...)` and the last ~65 days
 * by `year`/`month` so ArcGIS never executes an unindexed full-table scan.
 */
export function buildPortWatchWhereClause(
  portIds: readonly string[],
  nowMs = Date.now(),
): string {
  const cutoff = new Date(nowMs - 65 * 86_400_000);
  const nowDate = new Date(nowMs);
  const y1 = cutoff.getUTCFullYear();
  const m1 = cutoff.getUTCMonth() + 1;
  const y2 = nowDate.getUTCFullYear();

  const quotedIds = portIds.map((id) => `'${id.replace(/[^a-zA-Z0-9_-]/g, '')}'`).join(',');
  const datePredicate =
    y1 === y2
      ? `(year=${y1} AND month>=${m1})`
      : `((year=${y1} AND month>=${m1}) OR (year=${y2} AND month>=1))`;

  return `portid IN (${quotedIds}) AND ${datePredicate}`;
}

function ensureArcGisOk<T>(resp: ArcGisFeatureResponse<T>, label: string): Array<{ attributes?: T }> {
  if (resp.error) {
    throw new Error(
      `IMF PortWatch ${label} ArcGIS error ${resp.error.code ?? ''}: ${resp.error.message ?? 'query failed'}`.trim(),
    );
  }
  return Array.isArray(resp.features) ? resp.features : [];
}

export function parsePortWatchChokepoints(
  resp: ArcGisFeatureResponse<RawChokepointAttr>,
): PortWatchChokepointStat[] {
  const features = ensureArcGisOk(resp, 'chokepoints');

  interface NormalizedChokepointRow {
    date: string;
    portId: string;
    portName: string;
    total: number;
    tanker: number;
    container: number;
    dryBulk?: number;
    capacityDwt: number;
  }

  const byPort = new Map<string, Map<string, NormalizedChokepointRow>>();
  for (const feature of features) {
    const attr = feature?.attributes;
    if (!attr) continue;
    const portId = typeof attr.portid === 'string' ? attr.portid.trim() : '';
    if (!portId) continue;
    const date = resolveIsoDate(attr);
    const total = finiteNonNeg(attr.n_total);
    if (!date || total === null) continue;

    const tanker = finiteNonNeg(attr.n_tanker) ?? 0;
    const container = finiteNonNeg(attr.n_container) ?? 0;
    const dryBulk = finiteNonNeg(attr.n_dry_bulk) ?? undefined;
    const capacityDwt = finiteNonNeg(attr.capacity) ?? 0;
    const portName =
      typeof attr.portname === 'string' && attr.portname.trim()
        ? attr.portname.trim()
        : CHOKEPOINT_META[portId]?.nameVi ?? portId;

    let dateMap = byPort.get(portId);
    if (!dateMap) {
      dateMap = new Map();
      byPort.set(portId, dateMap);
    }
    dateMap.set(date, {
      date,
      portId,
      portName,
      total,
      tanker,
      container,
      dryBulk,
      capacityDwt,
    });
  }

  const results: PortWatchChokepointStat[] = [];
  for (const [portId, dateMap] of byPort.entries()) {
    const rows = [...dateMap.values()].sort((a, b) => a.date.localeCompare(b.date));
    if (rows.length === 0) continue;

    const latest = rows[rows.length - 1]!;
    const recentStart = Math.max(0, rows.length - 7);
    const recent7 = rows.slice(recentStart);
    const prior30 = rows.slice(Math.max(0, recentStart - 30), recentStart);

    const avg7dRaw = recent7.reduce((sum, r) => sum + r.total, 0) / recent7.length;
    const avg7dTotal = Number(avg7dRaw.toFixed(1));

    let baseline30dTotal: number | undefined;
    let transitDeltaPct: number | undefined;
    if (prior30.length >= 7) {
      const baseRaw = prior30.reduce((sum, r) => sum + r.total, 0) / prior30.length;
      baseline30dTotal = Number(baseRaw.toFixed(1));
      if (baseline30dTotal > 0) {
        transitDeltaPct = Number(
          (((avg7dTotal - baseline30dTotal) / baseline30dTotal) * 100).toFixed(1),
        );
      }
    }

    const meta = CHOKEPOINT_META[portId];
    results.push({
      portId,
      portName: latest.portName,
      nameVi: meta?.nameVi ?? latest.portName,
      ...(meta?.corridorId ? { corridorId: meta.corridorId } : {}),
      role: meta?.role ?? 'benchmark',
      latestDate: latest.date,
      latestTotal: Math.round(latest.total),
      latestTanker: Math.round(latest.tanker),
      latestContainer: Math.round(latest.container),
      ...(latest.dryBulk !== undefined ? { latestDryBulk: Math.round(latest.dryBulk) } : {}),
      latestCapacityDwt: Math.round(latest.capacityDwt),
      avg7dTotal,
      ...(baseline30dTotal !== undefined ? { baseline30dTotal } : {}),
      ...(transitDeltaPct !== undefined ? { transitDeltaPct } : {}),
    });
  }

  return results.sort(
    (a, b) => (CHOKEPOINT_META[a.portId]?.order ?? 99) - (CHOKEPOINT_META[b.portId]?.order ?? 99),
  );
}

export function parsePortWatchVietnamPorts(resp: ArcGisFeatureResponse<RawPortAttr>): {
  vnPorts: PortWatchVietnamPortStat[];
  vnTradeNowcast: VietnamPortTradeNowcast | null;
} {
  const features = ensureArcGisOk(resp, 'Vietnam ports');

  interface NormalizedPortRow {
    date: string;
    portId: string;
    portName: string;
    portCalls: number;
    containerCalls: number;
    tankerCalls: number;
    importTons: number;
    exportTons: number;
  }

  const byPort = new Map<string, Map<string, NormalizedPortRow>>();
  for (const feature of features) {
    const attr = feature?.attributes;
    if (!attr) continue;
    const portId = typeof attr.portid === 'string' ? attr.portid.trim() : '';
    if (!portId) continue;
    const date = resolveIsoDate(attr);
    const portCalls = finiteNonNeg(attr.portcalls);
    const importTons = finiteNonNeg(attr.import);
    const exportTons = finiteNonNeg(attr.export);
    if (!date || portCalls === null || importTons === null || exportTons === null) continue;

    const portName =
      typeof attr.portname === 'string' && attr.portname.trim()
        ? attr.portname.trim()
        : VN_PORT_NAMES_VI[portId] ?? portId;

    let dateMap = byPort.get(portId);
    if (!dateMap) {
      dateMap = new Map();
      byPort.set(portId, dateMap);
    }
    dateMap.set(date, {
      date,
      portId,
      portName,
      portCalls,
      containerCalls: finiteNonNeg(attr.portcalls_container) ?? 0,
      tankerCalls: finiteNonNeg(attr.portcalls_tanker) ?? 0,
      importTons,
      exportTons,
    });
  }

  const vnPorts: PortWatchVietnamPortStat[] = [];
  let sumRecentDailyAvg = 0;
  let sumPriorDailyAvg = 0;
  let deltaEligibleCount = 0;

  for (const [portId, dateMap] of byPort.entries()) {
    const rows = [...dateMap.values()].sort((a, b) => a.date.localeCompare(b.date));
    if (rows.length === 0) continue;

    const latest = rows[rows.length - 1]!;
    const recentStart = Math.max(0, rows.length - 7);
    const recent7 = rows.slice(recentStart);
    const prior = rows.slice(Math.max(0, recentStart - 30), recentStart);

    const portCalls7d = Math.round(recent7.reduce((sum, r) => sum + r.portCalls, 0));
    const containerCalls7d = Math.round(recent7.reduce((sum, r) => sum + r.containerCalls, 0));
    const tankerCalls7d = Math.round(recent7.reduce((sum, r) => sum + r.tankerCalls, 0));
    const importTons7d = Math.round(recent7.reduce((sum, r) => sum + r.importTons, 0));
    const exportTons7d = Math.round(recent7.reduce((sum, r) => sum + r.exportTons, 0));
    const totalTradeTons7d = importTons7d + exportTons7d;

    let volumeDeltaPct: number | undefined;
    if (recent7.length === 7 && prior.length >= 14) {
      const priorTotalTrade = prior.reduce((sum, r) => sum + r.importTons + r.exportTons, 0);
      const priorDailyAvg = priorTotalTrade / prior.length;
      const prior7dEquivalent = priorDailyAvg * 7;
      if (prior7dEquivalent > 0) {
        volumeDeltaPct = Number(
          (((totalTradeTons7d - prior7dEquivalent) / prior7dEquivalent) * 100).toFixed(1),
        );
      }
      sumRecentDailyAvg += totalTradeTons7d / 7;
      sumPriorDailyAvg += priorDailyAvg;
      deltaEligibleCount += 1;
    }

    vnPorts.push({
      portId,
      portName: latest.portName,
      nameVi: VN_PORT_NAMES_VI[portId] ?? latest.portName,
      latestDate: latest.date,
      portCalls7d,
      containerCalls7d,
      tankerCalls7d,
      importTons7d,
      exportTons7d,
      totalTradeTons7d,
      ...(volumeDeltaPct !== undefined ? { volumeDeltaPct } : {}),
    });
  }

  vnPorts.sort((a, b) => b.totalTradeTons7d - a.totalTradeTons7d);

  if (vnPorts.length === 0) {
    return { vnPorts: [], vnTradeNowcast: null };
  }

  const asOfDate = vnPorts.reduce(
    (maxDate, p) => (p.latestDate > maxDate ? p.latestDate : maxDate),
    vnPorts[0]!.latestDate,
  );
  const portCalls7d = vnPorts.reduce((sum, p) => sum + p.portCalls7d, 0);
  const importTons7d = vnPorts.reduce((sum, p) => sum + p.importTons7d, 0);
  const exportTons7d = vnPorts.reduce((sum, p) => sum + p.exportTons7d, 0);
  const totalTradeTons7d = importTons7d + exportTons7d;
  const netExportTons7d = exportTons7d - importTons7d;
  const tradeDeltaPct =
    deltaEligibleCount > 0 && sumPriorDailyAvg > 0
      ? Number((((sumRecentDailyAvg - sumPriorDailyAvg) / sumPriorDailyAvg) * 100).toFixed(1))
      : undefined;

  return {
    vnPorts,
    vnTradeNowcast: {
      asOfDate,
      portCount: vnPorts.length,
      portCalls7d,
      importTons7d,
      exportTons7d,
      totalTradeTons7d,
      netExportTons7d,
      ...(tradeDeltaPct !== undefined ? { tradeDeltaPct } : {}),
    },
  };
}

function parseTimestamp(raw: unknown): number | null {
  if (typeof raw === 'number' && Number.isFinite(raw) && raw > 0) return raw;
  if (typeof raw === 'string' && raw.trim()) {
    const num = Number(raw);
    if (Number.isFinite(num) && num > 0) return num;
    const parsed = Date.parse(raw);
    if (Number.isFinite(parsed)) return parsed;
  }
  return null;
}

export function parsePortWatchDisruptions(
  resp: ArcGisFeatureResponse<RawDisruptionAttr>,
): PortWatchDisruptionItem[] {
  const features = ensureArcGisOk(resp, 'disruptions');
  const out: PortWatchDisruptionItem[] = [];
  const seen = new Set<string>();

  for (const feature of features) {
    const attr = feature?.attributes;
    if (!attr) continue;
    const id = attr.eventid !== null && attr.eventid !== undefined ? String(attr.eventid).trim() : '';
    const eventName = typeof attr.eventname === 'string' ? attr.eventname.trim() : '';
    const fromDate = parseTimestamp(attr.fromdate);
    if (!id || !eventName || fromDate === null || seen.has(id)) continue;
    seen.add(id);

    const rawAlert = typeof attr.alertlevel === 'string' ? attr.alertlevel.trim().toUpperCase() : '';
    const alertLevel: PortWatchDisruptionItem['alertLevel'] =
      rawAlert === 'RED' || rawAlert === 'ORANGE' || rawAlert === 'GREEN' ? rawAlert : 'INFO';

    out.push({
      id,
      eventType: typeof attr.eventtype === 'string' && attr.eventtype.trim() ? attr.eventtype.trim() : 'DISRUPTION',
      eventName,
      alertLevel,
      ...(typeof attr.country === 'string' && attr.country.trim() ? { country: attr.country.trim() } : {}),
      fromDate,
      toDate: parseTimestamp(attr.todate),
      ...(typeof attr.severitytext === 'string' && attr.severitytext.trim()
        ? { severityText: attr.severitytext.trim() }
        : {}),
      affectedPorts: Math.round(finiteNonNeg(attr.n_affectedports) ?? 0),
    });
  }

  return out.sort((a, b) => b.fromDate - a.fromDate);
}

export async function fetchImfPortWatch(
  prev?: PortWatchSnapshot | null,
  now = Date.now(),
): Promise<PortWatchSnapshot> {
  const chokepointWhere = buildPortWatchWhereClause(PORTWATCH_CHOKEPOINT_IDS, now);
  const vnPortsWhere = buildPortWatchWhereClause(PORTWATCH_VN_PORT_IDS, now);

  const chokepointsUrl =
    `${PORTWATCH_BASE_URL}/Daily_Chokepoints_Data/FeatureServer/0/query` +
    `?where=${encodeURIComponent(chokepointWhere)}` +
    `&outFields=date,year,month,day,portid,portname,n_total,n_container,n_tanker,n_dry_bulk,capacity,capacity_tanker,capacity_container` +
    `&maxRecordCountFactor=5&f=json`;

  const vnPortsUrl =
    `${PORTWATCH_BASE_URL}/Daily_Ports_Data/FeatureServer/0/query` +
    `?where=${encodeURIComponent(vnPortsWhere)}` +
    `&outFields=date,year,month,day,portid,portname,portcalls,portcalls_container,portcalls_tanker,import,export` +
    `&maxRecordCountFactor=5&f=json`;

  const disruptionsUrl =
    `${PORTWATCH_BASE_URL}/portwatch_disruptions_database/FeatureServer/0/query` +
    `?where=1%3D1` +
    `&outFields=eventid,eventtype,eventname,alertlevel,country,fromdate,todate,severitytext,n_affectedports` +
    `&orderByFields=fromdate+DESC&resultRecordCount=10&f=json`;

  const [cpRes, portsRes, disRes] = await Promise.allSettled([
    fetchJsonWithTimeout<ArcGisFeatureResponse<RawChokepointAttr>>(chokepointsUrl, {
      timeoutMs: 18_000,
      retries: 1,
      userAgent: NAMED_APP_UA,
    }),
    fetchJsonWithTimeout<ArcGisFeatureResponse<RawPortAttr>>(vnPortsUrl, {
      timeoutMs: 18_000,
      retries: 1,
      userAgent: NAMED_APP_UA,
    }),
    fetchJsonWithTimeout<ArcGisFeatureResponse<RawDisruptionAttr>>(disruptionsUrl, {
      timeoutMs: 15_000,
      retries: 1,
      userAgent: NAMED_APP_UA,
    }),
  ]);

  let chokepoints: PortWatchChokepointStat[] = [];
  let cpOk = false;
  if (cpRes.status === 'fulfilled') {
    try {
      chokepoints = parsePortWatchChokepoints(cpRes.value);
      cpOk = chokepoints.length > 0;
    } catch {
      cpOk = false;
    }
  }

  let vnPorts: PortWatchVietnamPortStat[] = [];
  let vnTradeNowcast: VietnamPortTradeNowcast | null = null;
  let portsOk = false;
  if (portsRes.status === 'fulfilled') {
    try {
      const parsed = parsePortWatchVietnamPorts(portsRes.value);
      vnPorts = parsed.vnPorts;
      vnTradeNowcast = parsed.vnTradeNowcast;
      portsOk = vnPorts.length > 0;
    } catch {
      portsOk = false;
    }
  }

  if (!cpOk && !portsOk) {
    const reason =
      cpRes.status === 'rejected'
        ? cpRes.reason
        : portsRes.status === 'rejected'
          ? portsRes.reason
          : new Error('IMF PortWatch returned no chokepoint or Vietnam port records');
    throw reason instanceof Error ? reason : new Error(String(reason));
  }

  let disruptions: PortWatchDisruptionItem[] = [];
  if (disRes.status === 'fulfilled') {
    try {
      disruptions = parsePortWatchDisruptions(disRes.value);
    } catch {
      disruptions = prev?.disruptions ?? [];
    }
  } else if (prev?.disruptions) {
    disruptions = prev.disruptions;
  }

  const partialRetained = (!cpOk && Boolean(prev?.chokepoints.length)) || (!portsOk && Boolean(prev?.vnPorts.length));

  return {
    chokepoints: cpOk ? chokepoints : prev?.chokepoints ?? [],
    vnPorts: portsOk ? vnPorts : prev?.vnPorts ?? [],
    vnTradeNowcast: portsOk ? vnTradeNowcast : prev?.vnTradeNowcast ?? null,
    disruptions,
    updatedAt: now,
    ...(partialRetained ? { retained: true } : {}),
  };
}
