/**
 * Cloudflare Radar API v4 Live Internet, BGP, Outage, DDoS & AI Bot Telemetry Collector.
 *
 * Official API docs: https://developers.cloudflare.com/radar/
 * Base URL: https://api.cloudflare.com/client/v4/radar/
 *
 * Runs cleanly with zero failure when `CLOUDFLARE_API_TOKEN` is unset (`configured: false`),
 * and automatically activates 11 telemetry feeds focused on Vietnam (`location=VN`), ASEAN & Global
 * infrastructure disruptions when `CLOUDFLARE_API_TOKEN` (`Radar: Read`) is configured in `.env`.
 */

import { sanitizeSeaSovereigntyText } from '@shared/registries/vietnam-sovereignty';
import type {
  CloudflareRadarAnomalyItem,
  CloudflareRadarBgpHijackItem,
  CloudflareRadarBgpLeakItem,
  CloudflareRadarOutageItem,
  CloudflareRadarShareRow,
  CloudflareRadarSnapshot,
  CloudflareRadarTopDomain,
  CloudflareRadarVnTelemetry,
  IodaOutageEvent,
  IodaVietnamTelemetry,
} from '@shared/types';
import { NAMED_APP_UA, fetchJsonWithTimeout, sanitizeHttpUrl } from '../lib/http';
import { globalViTranslator } from '../lib/translator';

const RADAR_BASE = 'https://api.cloudflare.com/client/v4/radar';
const IODA_BASE = 'https://api.ioda.inetintel.cc.gatech.edu/v2';

const ASEAN_OR_VN_CODES = new Set([
  'VN',
  'SG',
  'TH',
  'MY',
  'ID',
  'PH',
  'KH',
  'LA',
  'MM',
  'BN',
  'TL',
  'HK',
  'TW',
]);

const OUTAGE_CAUSE_VI: Record<string, string> = {
  CABLE_CUT: 'Đứt cáp quang',
  POWER_OUTAGE: 'Mất điện diện rộng',
  WEATHER: 'Thời tiết cực đoan',
  GOVERNMENT_DIRECTED: 'Hạn chế từ nhà chức trách',
  TECHNICAL_PROBLEM: 'Sự cố kỹ thuật mạng',
  NETWORK_CONGESTION: 'Nghẽn mạng',
  CYBER_ATTACK: 'Tấn công mạng',
  FIRE: 'Hỏa hoạn hạ tầng',
  MAINTENANCE: 'Bảo trì hạ tầng',
  UNKNOWN: 'Chưa rõ nguyên nhân',
};

const INDUSTRY_LABEL_VI: Record<string, string> = {
  'Computer Software': 'Phần mềm & Ứng dụng',
  'Information Technology and Services': 'CNTT & Dịch vụ số',
  Telecommunications: 'Viễn thông · ISP',
  'Banking': 'Ngân hàng',
  'Financial Services': 'Dịch vụ Tài chính',
  Insurance: 'Bảo hiểm',
  Retail: 'Bán lẻ · Thương mại điện tử',
  'Gambling & Casinos': 'Cờ bạc trực tuyến',
  'Adult Entertainment': 'Nội dung người lớn',
  'Computer Games': 'Trò chơi trực tuyến',
  Gaming: 'Trò chơi trực tuyến',
  Media: 'Truyền thông · Báo chí',
  'Online Media': 'Truyền thông số',
  'Government Administration': 'Cơ quan Nhà nước',
  Education: 'Giáo dục',
  'Hospital & Health Care': 'Y tế',
  'Airlines/Aviation': 'Hàng không',
  'Logistics and Supply Chain': 'Logistics & Chuỗi cung ứng',
};

const COUNTRY_NAME_VI: Record<string, string> = {
  VN: 'Việt Nam',
  US: 'Mỹ',
  CN: 'Trung Quốc',
  SG: 'Singapore',
  ID: 'Indonesia',
  TH: 'Thái Lan',
  MY: 'Malaysia',
  PH: 'Philippines',
  JP: 'Nhật Bản',
  KR: 'Hàn Quốc',
  TW: 'Đài Loan',
  HK: 'Hồng Kông',
  IN: 'Ấn Độ',
  RU: 'Nga',
  DE: 'Đức',
  GB: 'Anh',
  FR: 'Pháp',
  NL: 'Hà Lan',
  BR: 'Brazil',
  CA: 'Canada',
  AU: 'Úc',
  UA: 'Ukraina',
  IL: 'Israel',
};

interface CloudflareEnvelope<T> {
  success?: boolean;
  result?: T;
  errors?: Array<{ code?: number; message?: string }>;
}

function parseRadarUtcTimestamp(raw: unknown): number | null {
  if (typeof raw !== 'string' || !raw.trim()) return null;
  const trimmed = raw.trim();
  const iso = /[Z+-]\d*:?\d*$/.test(trimmed) ? trimmed : `${trimmed.replace(' ', 'T')}Z`;
  const ts = Date.parse(iso);
  return Number.isFinite(ts) ? ts : null;
}

function roundPct(raw: unknown): number {
  const n = Number(raw);
  if (!Number.isFinite(n) || n < 0) return 0;
  return Math.round(n * 10) / 10;
}

export function normalizeRadarOutages(rawResult: unknown, now = Date.now()): CloudflareRadarOutageItem[] {
  const annotations = (rawResult as { annotations?: unknown[] })?.annotations;
  if (!Array.isArray(annotations)) return [];

  const items: CloudflareRadarOutageItem[] = [];
  for (const entry of annotations) {
    if (!entry || typeof entry !== 'object') continue;
    const rec = entry as Record<string, any>;
    const id = String(rec.id ?? '').trim();
    const description = sanitizeSeaSovereigntyText(String(rec.description ?? '').trim());
    const startDate = parseRadarUtcTimestamp(rec.startDate);
    if (!id || !description || startDate === null) continue;

    const endDate = parseRadarUtcTimestamp(rec.endDate);
    const cause = String(rec.outage?.outageCause ?? 'UNKNOWN').trim().toUpperCase() || 'UNKNOWN';
    const outageType = String(rec.outage?.outageType ?? rec.scope ?? 'NETWORK').trim().toUpperCase();

    const locations: Array<{ code: string; name: string }> = Array.isArray(rec.locationsDetails)
      ? rec.locationsDetails
          .map((loc: any) => {
            const code = String(loc?.code ?? '').trim().toUpperCase();
            const rawName = String(loc?.name ?? code).trim();
            return code ? { code, name: COUNTRY_NAME_VI[code] ?? rawName } : null;
          })
          .filter((x: { code: string; name: string } | null): x is { code: string; name: string } => Boolean(x))
      : Array.isArray(rec.locations)
        ? rec.locations
            .map((c: unknown) => String(c ?? '').trim().toUpperCase())
            .filter(Boolean)
            .map((code: string) => ({ code, name: COUNTRY_NAME_VI[code] ?? code }))
        : [];

    const asns: Array<{ asn: number; name: string }> = Array.isArray(rec.asnsDetails)
      ? rec.asnsDetails
          .map((a: any) => {
            const asn = Number(a?.asn);
            const name = String(a?.name ?? `AS${asn}`).trim();
            return Number.isInteger(asn) && asn > 0 ? { asn, name } : null;
          })
          .filter((x: { asn: number; name: string } | null): x is { asn: number; name: string } => Boolean(x))
      : [];

    const isVietnamOrAsean = locations.some((l) => ASEAN_OR_VN_CODES.has(l.code));
    const ongoing = endDate === null || endDate > now;
    const linkedUrl = sanitizeHttpUrl(typeof rec.linkedUrl === 'string' ? rec.linkedUrl : undefined);

    items.push({
      id,
      description,
      cause,
      causeLabelVi: OUTAGE_CAUSE_VI[cause] ?? OUTAGE_CAUSE_VI.UNKNOWN,
      outageType,
      locations,
      asns,
      startDate,
      endDate,
      ongoing,
      ...(linkedUrl ? { linkedUrl } : {}),
      isVietnamOrAsean,
    });
  }

  return items
    .sort((a, b) => {
      if (a.isVietnamOrAsean !== b.isVietnamOrAsean) return a.isVietnamOrAsean ? -1 : 1;
      if (a.ongoing !== b.ongoing) return a.ongoing ? -1 : 1;
      return b.startDate - a.startDate;
    })
    .slice(0, 10);
}

export function normalizeRadarAnomalies(rawResult: unknown, now = Date.now()): CloudflareRadarAnomalyItem[] {
  const list = (rawResult as { trafficAnomalies?: unknown[] })?.trafficAnomalies;
  if (!Array.isArray(list)) return [];

  const out: CloudflareRadarAnomalyItem[] = [];
  for (const entry of list) {
    if (!entry || typeof entry !== 'object') continue;
    const rec = entry as Record<string, any>;
    const uuid = String(rec.uuid ?? '').trim();
    const startDate = parseRadarUtcTimestamp(rec.startDate);
    if (!uuid || startDate === null) continue;

    const endDate = parseRadarUtcTimestamp(rec.endDate);
    const rawType = String(rec.type ?? 'LOCATION').toUpperCase();
    const type: CloudflareRadarAnomalyItem['type'] =
      rawType === 'ASN' ? 'ASN' : rawType === 'ORIGIN' ? 'ORIGIN' : 'LOCATION';
    const status = String(rec.status ?? 'VERIFIED').toUpperCase();

    const locCode = String(
      rec.locationDetails?.code ?? rec.asnDetails?.locations?.code ?? '',
    )
      .trim()
      .toUpperCase();
    const locName =
      COUNTRY_NAME_VI[locCode] ??
      String(rec.locationDetails?.name ?? rec.asnDetails?.locations?.name ?? locCode).trim();
    const asnNum = Number(rec.asnDetails?.asn);
    const asn = Number.isInteger(asnNum) && asnNum > 0 ? asnNum : undefined;
    const asnName = String(rec.asnDetails?.name ?? '').trim();

    const targetLabel =
      type === 'ASN' && asn
        ? `AS${asn} ${asnName}${locName ? ` (${locName})` : ''}`.trim()
        : locName || String(rec.originDetails?.name ?? 'Mạng toàn cầu');

    out.push({
      uuid,
      type,
      status,
      targetLabel,
      ...(locCode ? { countryCode: locCode } : {}),
      ...(asn ? { asn } : {}),
      startDate,
      endDate,
      ongoing: endDate === null || endDate > now,
      ...(rec.outageId ? { outageId: String(rec.outageId) } : {}),
      isVietnamOrAsean: Boolean(locCode && ASEAN_OR_VN_CODES.has(locCode)),
    });
  }

  return out
    .sort((a, b) => {
      if (a.isVietnamOrAsean !== b.isVietnamOrAsean) return a.isVietnamOrAsean ? -1 : 1;
      if (a.ongoing !== b.ongoing) return a.ongoing ? -1 : 1;
      return b.startDate - a.startDate;
    })
    .slice(0, 8);
}

export function normalizeRadarBgpHijacks(
  rawResults: readonly unknown[],
): CloudflareRadarBgpHijackItem[] {
  const asnOrgMap = new Map<number, { org: string; country: string }>();
  for (const res of rawResults) {
    const asnInfo = (res as { asn_info?: unknown[] })?.asn_info;
    if (!Array.isArray(asnInfo)) continue;
    for (const row of asnInfo) {
      const asn = Number((row as any)?.asn);
      if (!Number.isInteger(asn) || asn <= 0) continue;
      asnOrgMap.set(asn, {
        org: String((row as any)?.org_name ?? '').trim() || `AS${asn}`,
        country: String((row as any)?.country_code ?? '').trim().toUpperCase(),
      });
    }
  }

  const byId = new Map<number, CloudflareRadarBgpHijackItem>();
  for (const res of rawResults) {
    const events = (res as { events?: unknown[] })?.events;
    if (!Array.isArray(events)) continue;
    for (const ev of events) {
      if (!ev || typeof ev !== 'object') continue;
      const rec = ev as Record<string, any>;
      const id = Number(rec.id);
      const hijackerAsn = Number(rec.hijacker_asn);
      if (!Number.isInteger(id) || !Number.isInteger(hijackerAsn) || byId.has(id)) continue;

      const hijackerMeta = asnOrgMap.get(hijackerAsn);
      const hijackerCountry = String(rec.hijacker_country ?? hijackerMeta?.country ?? '')
        .trim()
        .toUpperCase();
      const victimAsns: number[] = Array.isArray(rec.victim_asns)
        ? rec.victim_asns.map((n: unknown) => Number(n)).filter((n: number) => Number.isInteger(n) && n > 0)
        : [];
      const victimCountries: string[] = Array.isArray(rec.victim_countries)
        ? [
            ...new Set(
              rec.victim_countries
                .map((c: unknown) => String(c ?? '').trim().toUpperCase())
                .filter(Boolean),
            ),
          ]
        : [];
      const prefixes: string[] = Array.isArray(rec.prefixes)
        ? rec.prefixes.map((p: unknown) => String(p ?? '').trim()).filter(Boolean).slice(0, 4)
        : [];
      const confidenceScore = Number(rec.confidence_score) || 0;
      const rpkiInvalid =
        Array.isArray(rec.tags) &&
        rec.tags.some((t: any) => String(t?.name ?? '').includes('rpki_new_origin_invalid') && Number(t?.score) > 0);
      const detectedAt =
        parseRadarUtcTimestamp(rec.max_hijack_ts ?? rec.min_hijack_ts) ?? Date.now();
      const ongoing = !rec.is_stale && Number(rec.on_going_count ?? 0) > 0;
      const isVietnamInvolved =
        hijackerCountry === 'VN' || victimCountries.includes('VN');

      byId.set(id, {
        id,
        hijackerAsn,
        hijackerOrg: hijackerMeta?.org || `AS${hijackerAsn}`,
        hijackerCountry,
        victimAsns,
        victimOrgs: victimAsns.map((a) => asnOrgMap.get(a)?.org || `AS${a}`),
        victimCountries,
        prefixes,
        confidenceScore,
        rpkiInvalid,
        detectedAt,
        ongoing,
        isVietnamInvolved,
      });
    }
  }

  return [...byId.values()]
    .sort((a, b) => {
      if (a.isVietnamInvolved !== b.isVietnamInvolved) return a.isVietnamInvolved ? -1 : 1;
      if (a.ongoing !== b.ongoing) return a.ongoing ? -1 : 1;
      return b.confidenceScore - a.confidenceScore || b.detectedAt - a.detectedAt;
    })
    .slice(0, 10);
}

export function normalizeRadarBgpLeaks(rawResult: unknown): CloudflareRadarBgpLeakItem[] {
  const asnOrgMap = new Map<number, string>();
  const asnInfo = (rawResult as { asn_info?: unknown[] })?.asn_info;
  if (Array.isArray(asnInfo)) {
    for (const row of asnInfo) {
      const asn = Number((row as any)?.asn);
      if (Number.isInteger(asn) && asn > 0) {
        asnOrgMap.set(asn, String((row as any)?.org_name ?? '').trim() || `AS${asn}`);
      }
    }
  }

  const events = (rawResult as { events?: unknown[] })?.events;
  if (!Array.isArray(events)) return [];

  const out: CloudflareRadarBgpLeakItem[] = [];
  for (const ev of events) {
    if (!ev || typeof ev !== 'object') continue;
    const rec = ev as Record<string, any>;
    const id = Number(rec.id);
    const leakAsn = Number(rec.leak_asn);
    if (!Number.isInteger(id) || !Number.isInteger(leakAsn)) continue;
    const countries: string[] = Array.isArray(rec.countries)
      ? [...new Set(rec.countries.map((c: unknown) => String(c ?? '').trim().toUpperCase()).filter(Boolean))]
      : [];
    out.push({
      id,
      leakAsn,
      leakOrg: asnOrgMap.get(leakAsn) || `AS${leakAsn}`,
      countries,
      prefixCount: Number(rec.prefix_count) || 0,
      peerCount: Number(rec.peer_count) || 0,
      detectedAt: parseRadarUtcTimestamp(rec.detected_ts ?? rec.max_ts) ?? Date.now(),
      ongoing: rec.finished === false,
    });
  }

  return out
    .sort((a, b) => {
      const aVn = a.countries.includes('VN');
      const bVn = b.countries.includes('VN');
      if (aVn !== bVn) return aVn ? -1 : 1;
      return b.detectedAt - a.detectedAt;
    })
    .slice(0, 6);
}

export function normalizeRadarVnTelemetry(inputs: {
  botClass?: unknown;
  l3Proto?: unknown;
  l7Origins?: unknown;
  l7Industries?: unknown;
  aiBots?: unknown;
}): CloudflareRadarVnTelemetry | null {
  const botSummary = (inputs.botClass as { summary_0?: Record<string, unknown>; meta?: any })?.summary_0;
  const protoSummary = (inputs.l3Proto as { summary_0?: Record<string, unknown> })?.summary_0;
  const originsTop = (inputs.l7Origins as { top_0?: unknown[] })?.top_0;
  const industriesTop = (inputs.l7Industries as { top_0?: unknown[] })?.top_0;
  const aiSummary = (inputs.aiBots as { summary_0?: Record<string, unknown> })?.summary_0;

  if (!botSummary && !protoSummary && !Array.isArray(originsTop) && !Array.isArray(industriesTop) && !aiSummary) {
    return null;
  }

  const l7AttackOrigins: CloudflareRadarShareRow[] = Array.isArray(originsTop)
    ? originsTop
        .map((r: any): CloudflareRadarShareRow | null => {
          const code = String(r?.originCountryAlpha2 ?? '').trim().toUpperCase();
          const rawName = String(r?.originCountryName ?? code).trim();
          const sharePct = roundPct(r?.value);
          if (!rawName || sharePct <= 0) return null;
          return {
            label: rawName,
            labelVi: COUNTRY_NAME_VI[code] ?? rawName,
            ...(code ? { code } : {}),
            sharePct,
          };
        })
        .filter((x): x is CloudflareRadarShareRow => x !== null)
        .slice(0, 6)
    : [];

  const l7TargetIndustries: CloudflareRadarShareRow[] = Array.isArray(industriesTop)
    ? industriesTop
        .map((r: any): CloudflareRadarShareRow | null => {
          const label = String(r?.name ?? '').trim();
          const sharePct = roundPct(r?.value);
          if (!label || sharePct <= 0) return null;
          return {
            label,
            labelVi: INDUSTRY_LABEL_VI[label] ?? label,
            sharePct,
          };
        })
        .filter((x): x is CloudflareRadarShareRow => x !== null)
        .slice(0, 5)
    : [];

  const aiCrawlers: CloudflareRadarShareRow[] = aiSummary && typeof aiSummary === 'object'
    ? Object.entries(aiSummary)
        .filter(([name]) => name !== 'other')
        .map(([label, val]) => ({ label, sharePct: roundPct(val) }))
        .filter((r) => r.sharePct > 0)
        .sort((a, b) => b.sharePct - a.sharePct)
        .slice(0, 7)
    : [];

  const lastUpdated =
    parseRadarUtcTimestamp((inputs.botClass as any)?.meta?.lastUpdated) ?? undefined;

  return {
    humanPct: roundPct(botSummary?.human),
    botPct: roundPct(botSummary?.bot),
    l3ProtocolPct: {
      tcp: roundPct(protoSummary?.TCP),
      udp: roundPct(protoSummary?.UDP),
      icmp: roundPct(protoSummary?.ICMP),
      gre: roundPct(protoSummary?.GRE),
    },
    l7AttackOrigins,
    l7TargetIndustries,
    aiCrawlers,
    ...(lastUpdated ? { lastUpdated } : {}),
  };
}

export function normalizeRadarTopDomains(rawResult: unknown): CloudflareRadarTopDomain[] {
  const list = (rawResult as { top_0?: unknown[] })?.top_0;
  if (!Array.isArray(list)) return [];
  const out: CloudflareRadarTopDomain[] = [];
  for (const row of list) {
    if (!row || typeof row !== 'object') continue;
    const rec = row as Record<string, any>;
    const rank = Number(rec.rank);
    const domain = String(rec.domain ?? '').trim().toLowerCase();
    if (!Number.isInteger(rank) || rank <= 0 || !domain) continue;
    const category = Array.isArray(rec.categories) && rec.categories[0]?.name
      ? String(rec.categories[0].name).trim()
      : undefined;
    out.push({
      rank,
      domain,
      ...(category ? { category } : {}),
    });
  }
  return out.sort((a, b) => a.rank - b.rank).slice(0, 10);
}

function extractNumericSeries(values: unknown): { latest: number; deltaPct?: number } | null {
  if (!Array.isArray(values)) return null;
  const nums = values.filter((v): v is number => typeof v === 'number' && Number.isFinite(v));
  if (nums.length === 0) return null;
  const earliest = nums[0];
  const latest = nums[nums.length - 1];
  const deltaPct =
    nums.length >= 2 && earliest > 0
      ? Number((((latest - earliest) / earliest) * 100).toFixed(2))
      : undefined;
  return { latest, ...(deltaPct !== undefined ? { deltaPct } : {}) };
}

function unwrapLatestAggValues(node: unknown): Record<string, unknown> | null {
  if (!node) return null;
  if (Array.isArray(node)) {
    for (let i = node.length - 1; i >= 0; i -= 1) {
      const found = unwrapLatestAggValues(node[i]);
      if (found) return found;
    }
    return null;
  }
  if (typeof node === 'object') {
    const rec = node as Record<string, unknown>;
    if (rec.agg_values && typeof rec.agg_values === 'object' && !Array.isArray(rec.agg_values)) {
      return rec.agg_values as Record<string, unknown>;
    }
  }
  return null;
}

function roundFiniteNonNeg(raw: unknown, decimals = 1): number | undefined {
  if (raw === null || raw === undefined || raw === '') return undefined;
  const n = Number(raw);
  if (!Number.isFinite(n) || n < 0) return undefined;
  const factor = 10 ** decimals;
  return Math.round(n * factor) / factor;
}

export function normalizeIodaOutageEvents(rawPayload: unknown): IodaOutageEvent[] {
  const list = Array.isArray((rawPayload as { data?: unknown })?.data)
    ? ((rawPayload as { data: unknown[] }).data)
    : Array.isArray(rawPayload)
      ? rawPayload
      : [];
  const out: IodaOutageEvent[] = [];
  for (const row of list) {
    if (!row || typeof row !== 'object') continue;
    const rec = row as Record<string, any>;
    const startRaw = Number(rec.start);
    if (!Number.isFinite(startRaw) || startRaw <= 0) continue;
    const startTime = startRaw < 1e12 ? startRaw * 1000 : startRaw;
    const durationSec = Math.max(0, Math.round(Number(rec.duration) || 0));
    const score = Math.round((Number(rec.score) || 0) * 10) / 10;
    const datasource = String(rec.datasource ?? 'overall').trim() || 'overall';
    const location = String(rec.location ?? 'country/VN').trim() || 'country/VN';
    const rawLocName = String(rec.location_name ?? rec.locationName ?? 'Việt Nam').trim();
    const locationName =
      rawLocName.toLowerCase() === 'vietnam'
        ? 'Việt Nam'
        : sanitizeSeaSovereigntyText(rawLocName || 'Việt Nam');
    const id = String(rec.id ?? `${datasource}:${startRaw}`).trim();

    out.push({
      id,
      location,
      locationName,
      datasource,
      startTime,
      durationSec,
      score,
    });
  }
  return out.sort((a, b) => b.startTime - a.startTime).slice(0, 8);
}

export function normalizeIodaVietnamTelemetry(
  signalsPayload: unknown,
  eventsPayload: unknown,
  now = Date.now(),
): IodaVietnamTelemetry | null {
  const rawData = (signalsPayload as { data?: unknown })?.data;
  const seriesList: Array<Record<string, any>> = Array.isArray(rawData)
    ? rawData
        .flatMap((entry) => (Array.isArray(entry) ? entry : [entry]))
        .filter((x): x is Record<string, any> => Boolean(x && typeof x === 'object'))
    : [];

  let bgpPrefixes: number | undefined;
  let bgpDeltaPct: number | undefined;
  let activeSlash24s: number | undefined;
  let slash24DeltaPct: number | undefined;
  let medianLatencyMs: number | undefined;
  let p90LatencyMs: number | undefined;
  let packetLossPct: number | undefined;
  let googleSearchRatioPct: number | undefined;
  let googleTrafficAlert: boolean | undefined;

  for (const series of seriesList) {
    const ds = String(series.datasource ?? '').trim();
    if (ds === 'bgp') {
      const parsed = extractNumericSeries(series.values);
      if (parsed) {
        bgpPrefixes = Math.round(parsed.latest);
        bgpDeltaPct = parsed.deltaPct;
      }
    } else if (ds === 'ping-slash24') {
      const parsed = extractNumericSeries(series.values);
      if (parsed) {
        activeSlash24s = Math.round(parsed.latest);
        slash24DeltaPct = parsed.deltaPct;
      }
    } else if (ds === 'ping-slash24-latency') {
      const agg = unwrapLatestAggValues(series.values);
      if (agg) {
        medianLatencyMs = roundFiniteNonNeg(agg.median_latency, 1);
        p90LatencyMs = roundFiniteNonNeg(agg.p90_latency, 1);
      }
    } else if (ds === 'ping-slash24-loss') {
      const agg = unwrapLatestAggValues(series.values);
      if (agg) {
        packetLossPct = roundFiniteNonNeg(agg.loss_pct, 1);
      }
    } else if (ds === 'gtr-sarima') {
      const agg = unwrapLatestAggValues(series.values);
      if (agg) {
        const observed = Number(agg.observed);
        const predicted = Number(agg.predicted);
        const threshold = Number(agg.threshold);
        if (Number.isFinite(observed) && Number.isFinite(predicted) && predicted > 0) {
          googleSearchRatioPct = Number(((observed / predicted) * 100).toFixed(1));
          googleTrafficAlert = Number.isFinite(threshold) ? observed < threshold : false;
        }
      }
    }
  }

  const events = normalizeIodaOutageEvents(eventsPayload);
  const hasSignal =
    bgpPrefixes !== undefined ||
    activeSlash24s !== undefined ||
    medianLatencyMs !== undefined ||
    packetLossPct !== undefined ||
    googleSearchRatioPct !== undefined;
  const hasEvents = events.length > 0;

  if (!hasSignal && !hasEvents) {
    return null;
  }

  return {
    ...(bgpPrefixes !== undefined ? { bgpPrefixes } : {}),
    ...(bgpDeltaPct !== undefined ? { bgpDeltaPct } : {}),
    ...(activeSlash24s !== undefined ? { activeSlash24s } : {}),
    ...(slash24DeltaPct !== undefined ? { slash24DeltaPct } : {}),
    ...(medianLatencyMs !== undefined ? { medianLatencyMs } : {}),
    ...(p90LatencyMs !== undefined ? { p90LatencyMs } : {}),
    ...(packetLossPct !== undefined ? { packetLossPct } : {}),
    ...(googleSearchRatioPct !== undefined ? { googleSearchRatioPct } : {}),
    ...(googleTrafficAlert !== undefined ? { googleTrafficAlert } : {}),
    events,
    updatedAt: now,
  };
}

async function fetchIodaVietnamTelemetry(
  now: number,
  previousIoda?: IodaVietnamTelemetry,
): Promise<IodaVietnamTelemetry | undefined> {
  const untilSec = Math.floor(now / 1000);
  const fromSec = untilSec - 14_400;
  const eventsFromSec = untilSec - 7 * 86_400;

  const [signalsPayload, eventsPayload] = await Promise.all([
    fetchJsonWithTimeout<unknown>(
      `${IODA_BASE}/signals/raw/country/VN?from=${fromSec}&until=${untilSec}`,
      {
        timeoutMs: 6_500,
        retries: 0,
        userAgent: NAMED_APP_UA,
      },
    ).catch(() => null),
    fetchJsonWithTimeout<unknown>(
      `${IODA_BASE}/outages/events?entityType=country&entityCode=VN&from=${eventsFromSec}&until=${untilSec}&limit=8`,
      {
        timeoutMs: 6_500,
        retries: 0,
        userAgent: NAMED_APP_UA,
      },
    ).catch(() => null),
  ]);

  const fresh = normalizeIodaVietnamTelemetry(signalsPayload, eventsPayload, now);
  if (fresh) return fresh;
  if (previousIoda) {
    return {
      ...previousIoda,
      retained: true,
    };
  }
  return undefined;
}

async function fetchRadarEndpoint(pathWithQuery: string, token: string): Promise<unknown> {
  const payload = await fetchJsonWithTimeout<CloudflareEnvelope<unknown>>(
    `${RADAR_BASE}/${pathWithQuery}`,
    {
      timeoutMs: 10_000,
      retries: 1,
      userAgent: NAMED_APP_UA,
      headers: {
        Authorization: `Bearer ${token}`,
      },
    },
  );
  if (!payload || payload.success === false || !payload.result) {
    const msg = payload?.errors?.[0]?.message ?? 'Cloudflare Radar API returned unsuccessful payload';
    throw new Error(msg);
  }
  return payload.result;
}

export async function fetchCloudflareRadar(
  previous?: CloudflareRadarSnapshot | null,
): Promise<CloudflareRadarSnapshot> {
  const now = Date.now();
  const token = process.env.CLOUDFLARE_API_TOKEN?.trim();

  // Keyless out-of-the-box mode: fetch Georgia Tech CAIDA IODA v2 Vietnam internet telemetry even without CLOUDFLARE_API_TOKEN
  if (!token) {
    const iodaVn = await fetchIodaVietnamTelemetry(now, previous?.iodaVn);
    return {
      configured: false,
      outages: [],
      anomalies: [],
      bgpHijacks: [],
      bgpLeaks: [],
      vnTelemetry: null,
      vnTopDomains: [],
      ...(iodaVn ? { iodaVn } : {}),
      updatedAt: now,
    };
  }

  const [
    iodaVn,
    [
      outagesRes,
      anomaliesRes,
      hijacksVnRes,
      hijacksGlobalRes,
      leaksRes,
      l7OriginsVnRes,
      l7IndustriesVnRes,
      l3ProtoVnRes,
      botClassVnRes,
      aiBotsVnRes,
      topDomainsVnRes,
    ],
  ] = await Promise.all([
    fetchIodaVietnamTelemetry(now, previous?.iodaVn),
    Promise.allSettled([
      fetchRadarEndpoint('annotations/outages?limit=12&dateRange=30d&format=json', token),
      fetchRadarEndpoint('traffic_anomalies?limit=10&dateRange=7d&format=json', token),
      fetchRadarEndpoint('bgp/hijacks/events?per_page=8&dateRange=30d&location=VN&format=json', token),
      fetchRadarEndpoint('bgp/hijacks/events?per_page=8&dateRange=7d&minConfidence=8&format=json', token),
      fetchRadarEndpoint('bgp/leaks/events?per_page=6&dateRange=7d&format=json', token),
      fetchRadarEndpoint('attacks/layer7/top/locations/origin?location=VN&limit=6&dateRange=7d&format=json', token),
      fetchRadarEndpoint('attacks/layer7/top/industry?location=VN&limit=5&dateRange=7d&format=json', token),
      fetchRadarEndpoint('attacks/layer3/summary/protocol?location=VN&dateRange=7d&format=json', token),
      fetchRadarEndpoint('http/summary/bot_class?location=VN&dateRange=7d&format=json', token),
      fetchRadarEndpoint('ai/bots/summary/user_agent?location=VN&dateRange=7d&format=json', token),
      fetchRadarEndpoint('ranking/top?location=VN&limit=10&format=json', token),
    ]),
  ]);

  const allResults = [
    outagesRes,
    anomaliesRes,
    hijacksVnRes,
    hijacksGlobalRes,
    leaksRes,
    l7OriginsVnRes,
    l7IndustriesVnRes,
    l3ProtoVnRes,
    botClassVnRes,
    aiBotsVnRes,
    topDomainsVnRes,
  ];
  const fulfilledCount = allResults.filter((r) => r.status === 'fulfilled').length;
  if (fulfilledCount === 0) {
    const firstErr = allResults.find((r): r is PromiseRejectedResult => r.status === 'rejected')?.reason;
    throw firstErr instanceof Error ? firstErr : new Error('All Cloudflare Radar API v4 endpoints failed');
  }

  let outages =
    outagesRes.status === 'fulfilled'
      ? normalizeRadarOutages(outagesRes.value, now)
      : previous?.outages ?? [];

  if (outages.length > 0 && outagesRes.status === 'fulfilled') {
    try {
      const translated = await globalViTranslator.translateBatch(outages.map((o) => o.description));
      outages = outages.map((item, idx) => ({
        ...item,
        descriptionVi: sanitizeSeaSovereigntyText(translated[idx] || item.description),
      }));
    } catch {
      // Keep original English outage descriptions if translator fails
    }
  }

  const anomalies =
    anomaliesRes.status === 'fulfilled'
      ? normalizeRadarAnomalies(anomaliesRes.value, now)
      : previous?.anomalies ?? [];

  const hijackPayloads = [
    ...(hijacksVnRes.status === 'fulfilled' ? [hijacksVnRes.value] : []),
    ...(hijacksGlobalRes.status === 'fulfilled' ? [hijacksGlobalRes.value] : []),
  ];
  const bgpHijacks =
    hijackPayloads.length > 0
      ? normalizeRadarBgpHijacks(hijackPayloads)
      : previous?.bgpHijacks ?? [];

  const bgpLeaks =
    leaksRes.status === 'fulfilled'
      ? normalizeRadarBgpLeaks(leaksRes.value)
      : previous?.bgpLeaks ?? [];

  const vnTelemetry =
    normalizeRadarVnTelemetry({
      botClass: botClassVnRes.status === 'fulfilled' ? botClassVnRes.value : undefined,
      l3Proto: l3ProtoVnRes.status === 'fulfilled' ? l3ProtoVnRes.value : undefined,
      l7Origins: l7OriginsVnRes.status === 'fulfilled' ? l7OriginsVnRes.value : undefined,
      l7Industries: l7IndustriesVnRes.status === 'fulfilled' ? l7IndustriesVnRes.value : undefined,
      aiBots: aiBotsVnRes.status === 'fulfilled' ? aiBotsVnRes.value : undefined,
    }) ??
    previous?.vnTelemetry ??
    null;

  const vnTopDomains =
    topDomainsVnRes.status === 'fulfilled'
      ? normalizeRadarTopDomains(topDomainsVnRes.value)
      : previous?.vnTopDomains ?? [];

  return {
    configured: true,
    outages,
    anomalies,
    bgpHijacks,
    bgpLeaks,
    vnTelemetry,
    vnTopDomains,
    ...(iodaVn ? { iodaVn } : {}),
    updatedAt: now,
  };
}
