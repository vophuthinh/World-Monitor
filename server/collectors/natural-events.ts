import { parseFeedDate } from '../lib/feed-date';
import { sanitizeSeaSovereigntyText } from '@shared/registries/vietnam-sovereignty';
import type { GeoPointFeature, SeverityLevel } from '@shared/types';
import { NAMED_APP_UA, fetchJsonWithTimeout, fetchTextWithTimeout, sanitizeHttpUrl } from '../lib/http';
import { decodeHtmlEntities } from './news/dedup';

const EONET_URL = 'https://eonet.gsfc.nasa.gov/api/v3/events?status=open&limit=100';
const GDACS_MAP_URL = 'https://www.gdacs.org/gdacsapi/api/events/geteventlist/MAP';
const NWS_SEVERE_ALERTS_URL =
  'https://api.weather.gov/alerts/active?status=actual&severity=Extreme,Severe';
const NOAA_NHC_FEEDS = [
  'https://www.nhc.noaa.gov/index-at.xml',
  'https://www.nhc.noaa.gov/index-ep.xml',
] as const;
const JMA_TYPHOON_URL = 'https://www.jma.go.jp/bosai/typhoon/data/targetTc.json';
const JTWC_CYCLONE_RSS_URL = 'https://www.metoc.navy.mil/jtwc/rss/jtwc.rss';
const HKO_FND_URL =
  'https://data.weather.gov.hk/weatherAPI/opendata/weather.php?dataType=fnd&lang=en';
const WHO_DON_URL =
  'https://www.who.int/api/news/diseaseoutbreaknews?sf_provider=dynamicProvider372&sf_culture=en&$top=8&$orderby=PublicationDateAndTime%20desc';
const NASA_FIRMS_SEA_MODIS_URL =
  'https://firms.modaps.eosdis.nasa.gov/data/active_fire/modis-c6.1/csv/MODIS_C6_1_SouthEast_Asia_24h.csv';
const WILDFIRE_MAX_AGE_MS = 14 * 24 * 60 * 60 * 1000;

interface EonetEvent {
  id?: string;
  title?: string;
  categories?: Array<{ id?: string; title?: string }>;
  sources?: Array<{ id?: string; url?: string }>;
  geometry?: Array<{
    date?: string;
    type?: string;
    coordinates?: unknown;
    magnitudeValue?: number | null;
    magnitudeUnit?: string | null;
  }>;
}

export interface EonetPayload {
  events?: EonetEvent[];
}

interface GdacsFeature {
  geometry?: {
    type?: string;
    coordinates?: number[];
  };
  properties?: {
    eventtype?: string;
    eventid?: string | number;
    name?: string;
    description?: string;
    alertlevel?: string;
    country?: string;
    fromdate?: string;
    todate?: string;
    url?: { report?: string } | string;
    severitydata?: { severity?: number; severitytext?: string; severityunit?: string };
  };
}

export interface GdacsPayload {
  features?: GdacsFeature[];
}

function extractCoordinates(type?: string, rawCoords?: unknown): [number, number] | null {
  if (type === 'Point' && Array.isArray(rawCoords) && rawCoords.length >= 2) {
    const lon = Number(rawCoords[0]);
    const lat = Number(rawCoords[1]);
    if (Number.isFinite(lat) && Number.isFinite(lon) && Math.abs(lat) <= 90 && Math.abs(lon) <= 180) {
      return [lon, lat];
    }
  }
  if (type === 'Polygon' && Array.isArray(rawCoords) && Array.isArray(rawCoords[0])) {
    const ring = rawCoords[0] as unknown[];
    let sumLon = 0;
    let sumLat = 0;
    let count = 0;
    for (const pt of ring) {
      if (Array.isArray(pt) && pt.length >= 2) {
        const lon = Number(pt[0]);
        const lat = Number(pt[1]);
        if (Number.isFinite(lat) && Number.isFinite(lon)) {
          sumLon += lon;
          sumLat += lat;
          count += 1;
        }
      }
    }
    if (count > 0) {
      const lon = sumLon / count;
      const lat = sumLat / count;
      if (Math.abs(lat) <= 90 && Math.abs(lon) <= 180) return [lon, lat];
    }
  }
  return null;
}

function severityForEonetCategory(catId: string, magVal?: number | null): SeverityLevel {
  if (catId === 'volcanoes') return 'high';
  if (catId === 'severeStorms') return (magVal ?? 0) >= 64 ? 'critical' : 'high';
  if (catId === 'floods' || catId === 'landslides') return 'medium';
  if (catId === 'wildfires') return 'medium';
  return 'low';
}

export function normalizeEonetEvents(payload: EonetPayload, now = Date.now()): GeoPointFeature[] {
  if (!payload || !Array.isArray(payload.events)) {
    throw new Error('Malformed NASA EONET payload');
  }

  const out: GeoPointFeature[] = [];
  for (const ev of payload.events) {
    const cat = ev.categories?.[0];
    const catId = String(cat?.id ?? 'natural').trim();
    // Earthquakes are served by USGS feed with higher fidelity
    if (catId === 'earthquakes') continue;

    const latestGeo = ev.geometry?.[ev.geometry.length - 1];
    if (!latestGeo) continue;
    const coords = extractCoordinates(latestGeo.type, latestGeo.coordinates);
    if (!coords) continue;

    const ts = latestGeo.date ? Date.parse(latestGeo.date) : now;
    const validTs = Number.isFinite(ts) ? ts : now;
    if (catId === 'wildfires' && now - validTs > WILDFIRE_MAX_AGE_MS) {
      continue;
    }

    const [lon, lat] = coords;
    const mag = typeof latestGeo.magnitudeValue === 'number' ? latestGeo.magnitudeValue : undefined;
    const unit = latestGeo.magnitudeUnit ?? '';

    const cleanCatTitle = cat?.title ? decodeHtmlEntities(cat.title) : '';
    const cleanEvTitle = ev.title ? decodeHtmlEntities(ev.title) : '';

    out.push({
      id: `eonet:${ev.id ?? `${lat.toFixed(2)}-${lon.toFixed(2)}`}`,
      layer: 'natural',
      title: sanitizeSeaSovereigntyText(cleanEvTitle || cleanCatTitle || 'Natural Event'),
      subtitle: `NASA EONET · ${cleanCatTitle || catId}${mag ? ` (${mag} ${unit})` : ''}`,
      category: catId,
      severity: severityForEonetCategory(catId, mag),
      lat,
      lon,
      timestamp: validTs,
      source: 'NASA EONET v3',
      url: sanitizeHttpUrl(ev.sources?.[0]?.url),
      magnitude: mag,
      meta: {
        eventCategory: cleanCatTitle || catId,
        magnitudeValue: mag ?? null,
        magnitudeUnit: unit || null,
        provider: 'NASA EONET',
      },
    });
  }

  return out;
}

const GDACS_TYPE_MAP: Record<string, { category: string; label: string }> = {
  TC: { category: 'severeStorms', label: 'Bão nhiệt đới / Siêu bão' },
  FL: { category: 'floods', label: 'Lũ lụt lớn' },
  VO: { category: 'volcanoes', label: 'Núi lửa phun trào' },
  WF: { category: 'wildfires', label: 'Cháy rừng quy mô lớn' },
  DR: { category: 'drought', label: 'Hạn hán nghiêm trọng' },
  EQ: { category: 'earthquakes', label: 'Động đất' },
};

function severityForGdacsAlert(alert?: string): SeverityLevel {
  const level = (alert ?? '').toLowerCase();
  if (level === 'red') return 'critical';
  if (level === 'orange') return 'high';
  return 'medium';
}

export function normalizeGdacsEvents(payload: GdacsPayload, now = Date.now()): GeoPointFeature[] {
  if (!payload || !Array.isArray(payload.features)) {
    throw new Error('Malformed GDACS GeoJSON payload');
  }

  const seenIds = new Set<string>();
  const out: GeoPointFeature[] = [];

  for (const feat of payload.features) {
    const props = feat.properties;
    if (!props) continue;
    const evType = String(props.eventtype ?? '').toUpperCase();
    // Skip EQ duplicates since USGS handles earthquakes
    if (!evType || evType === 'EQ') continue;

    const coords = extractCoordinates(feat.geometry?.type, feat.geometry?.coordinates);
    if (!coords) continue;

    const key = `gdacs:${evType}:${props.eventid ?? ''}`;
    if (seenIds.has(key)) continue;
    seenIds.add(key);

    const [lon, lat] = coords;
    const typeMeta = GDACS_TYPE_MAP[evType] ?? { category: 'natural', label: evType };
    const ts = props.todate ? Date.parse(props.todate) : props.fromdate ? Date.parse(props.fromdate) : now;
    const reportUrl =
      typeof props.url === 'string'
        ? props.url
        : typeof props.url?.report === 'string'
          ? props.url.report
          : undefined;
    const sevText = props.severitydata?.severitytext ? decodeHtmlEntities(props.severitydata.severitytext) : '';

    const cleanCountry = props.country ? sanitizeSeaSovereigntyText(decodeHtmlEntities(props.country)) : '';
    const cleanName = props.name ? sanitizeSeaSovereigntyText(decodeHtmlEntities(props.name)) : '';

    out.push({
      id: key,
      layer: 'natural',
      title: cleanName || `${typeMeta.label}${cleanCountry ? ` — ${cleanCountry}` : ''}`,
      subtitle: `GDACS ${String(props.alertlevel ?? 'Green').toUpperCase()} · ${typeMeta.label}${sevText ? ` · ${sevText}` : ''}`,
      category: typeMeta.category,
      severity: severityForGdacsAlert(props.alertlevel),
      lat,
      lon,
      timestamp: Number.isFinite(ts) ? ts : now,
      source: 'UN / EC GDACS',
      url: sanitizeHttpUrl(reportUrl),
      meta: {
        alertLevel: props.alertlevel ?? 'Green',
        eventType: typeMeta.label,
        country: cleanCountry || null,
        severityDetail: sevText || null,
        provider: 'GDACS',
      },
    });
  }

  return out;
}

export function parseNasaFirmsCsv(
  csvText: string,
  now = Date.now(),
  maxHotspots = 38,
  regionLabel = 'ĐNÁ',
): GeoPointFeature[] {
  if (!csvText) return [];
  const lines = csvText.trim().split(/\r?\n/);
  if (lines.length < 2) return [];

  const header = lines[0].toLowerCase();
  const isViirs = header.includes('bright_ti4') || header.includes('instrument');

  const cellBest = new Map<string, { feat: GeoPointFeature; frp: number }>();

  for (let i = 1; i < lines.length; i++) {
    const cols = lines[i].split(',');
    if (cols.length < 12) continue;
    const lat = Number(cols[0]);
    const lon = Number(cols[1]);
    const brightness = Number(cols[2]);
    const acqDate = cols[5]?.trim() ?? '';
    const acqTime = cols[6]?.trim().padStart(4, '0') ?? '0000';
    const satellite = cols[7]?.trim() || (isViirs ? 'N20' : 'MODIS');
    const instrument = isViirs ? (cols[8]?.trim() || 'VIIRS') : 'MODIS';

    let confidencePct = 0;
    let frp = 0;
    if (isViirs) {
      const confCode = (cols[9]?.trim() ?? '').toLowerCase();
      confidencePct =
        confCode === 'h'
          ? 92
          : confCode === 'n'
            ? 75
            : confCode === 'l'
              ? 35
              : Number(confCode) || 70;
      frp = Number(cols[12]);
    } else {
      confidencePct = Number(cols[8]);
      frp = Number(cols[11]);
    }

    if (!Number.isFinite(lat) || !Number.isFinite(lon)) continue;
    const minFrp = isViirs ? 12 : 25;
    if (confidencePct < 70 && (Number.isFinite(frp) ? frp : 0) < minFrp) {
      continue;
    }

    // Deduplicate dense 375m/1km satellite fire pixels into 0.25° (~27km) regional clusters
    const gridKey = `${Math.round(lat * 4) / 4}:${Math.round(lon * 4) / 4}`;
    const parsedTs = acqDate
      ? Date.parse(`${acqDate}T${acqTime.slice(0, 2)}:${acqTime.slice(2, 4)}:00Z`)
      : now;
    const validTs = Number.isFinite(parsedTs) ? parsedTs : now;
    const frpVal = Number.isFinite(frp) ? Math.round(frp * 10) / 10 : 10;
    const severity: SeverityLevel = frpVal >= 90 ? 'critical' : frpVal >= 25 ? 'high' : 'medium';

    const candidate: GeoPointFeature = {
      id: `firms:${gridKey}`,
      layer: 'natural',
      title: `Điểm nhiệt Vệ tinh ${regionLabel} (${frpVal} MW FRP)`,
      subtitle: `NASA FIRMS ${instrument} (${satellite}) · Độ tin cậy ${confidencePct}% · Độ sáng ${Math.round(brightness)}K`,
      category: 'wildfires',
      severity,
      lat,
      lon,
      timestamp: validTs,
      source: isViirs ? 'NASA FIRMS VIIRS 375m NRT' : 'NASA FIRMS MODIS (24h)',
      url: 'https://firms.modaps.eosdis.nasa.gov/map/',
      magnitude: frpVal,
      meta: {
        provider: isViirs ? 'NASA FIRMS VIIRS 375m' : 'NASA FIRMS MODIS',
        instrument,
        satellite,
        fireRadiativePowerMW: frpVal,
        confidencePct,
        region: regionLabel,
      },
    };

    const existing = cellBest.get(gridKey);
    if (!existing || frpVal > existing.frp) {
      cellBest.set(gridKey, { feat: candidate, frp: frpVal });
    }
  }

  return [...cellBest.values()]
    .sort((a, b) => b.frp - a.frp)
    .slice(0, maxHotspots)
    .map((x) => x.feat);
}

async function fetchNasaFirmsHotspots(now: number): Promise<GeoPointFeature[]> {
  const firmsKey = process.env.NASA_FIRMS_API_KEY?.trim();
  if (firmsKey) {
    try {
      const seaUrl = `https://firms.modaps.eosdis.nasa.gov/api/area/csv/${encodeURIComponent(firmsKey)}/VIIRS_NOAA20_NRT/92,0,126,25/2`;
      const conflictUrl = `https://firms.modaps.eosdis.nasa.gov/api/area/csv/${encodeURIComponent(firmsKey)}/VIIRS_NOAA20_NRT/28,12,58,52/1`;

      const [seaRes, confRes] = await Promise.allSettled([
        fetchTextWithTimeout(seaUrl, { timeoutMs: 10_000, retries: 0, userAgent: NAMED_APP_UA }),
        fetchTextWithTimeout(conflictUrl, { timeoutMs: 10_000, retries: 0, userAgent: NAMED_APP_UA }),
      ]);

      const merged: GeoPointFeature[] = [];
      if (seaRes.status === 'fulfilled') {
        merged.push(...parseNasaFirmsCsv(seaRes.value.text, now, 32, 'ĐNÁ / Biển Đông'));
      }
      if (confRes.status === 'fulfilled') {
        merged.push(...parseNasaFirmsCsv(confRes.value.text, now, 22, 'Đông Âu / Trung Đông'));
      }
      if (merged.length > 0) return merged;
    } catch {
      // Fall back to public MODIS 24h CSV
    }
  }

  const res = await fetchTextWithTimeout(NASA_FIRMS_SEA_MODIS_URL, {
    timeoutMs: 9_000,
    retries: 0,
    userAgent: NAMED_APP_UA,
  });
  return parseNasaFirmsCsv(res.text, now, 36, 'ĐNÁ');
}

export interface NwsAlertsGeoJsonPayload {
  features?: Array<{
    id?: string;
    geometry?: {
      type?: string;
      coordinates?: unknown;
    } | null;
    properties?: {
      id?: string;
      event?: string;
      headline?: string;
      severity?: string;
      areaDesc?: string;
      sent?: string;
      web?: string;
    };
  }>;
}

export function normalizeNwsWeatherAlerts(
  payload: NwsAlertsGeoJsonPayload,
  now = Date.now(),
  maxAlerts = 18,
): GeoPointFeature[] {
  const features = payload?.features;
  if (!Array.isArray(features)) return [];

  const out: GeoPointFeature[] = [];
  for (const feat of features) {
    const props = feat?.properties;
    if (!props?.event || !feat.geometry) continue;

    const coords = extractCoordinates(feat.geometry.type, feat.geometry.coordinates);
    if (!coords) continue;

    const [lon, lat] = coords;
    const isExtreme = String(props.severity ?? '').toLowerCase() === 'extreme';
    const ts = props.sent ? Date.parse(props.sent) : now;
    const cleanEvent = decodeHtmlEntities(props.event);
    const cleanHeadline = props.headline ? decodeHtmlEntities(props.headline) : '';
    const areaShort = decodeHtmlEntities(props.areaDesc ?? '').split(';').slice(0, 2).join(', ').trim();

    out.push({
      id: `nws:${props.id ?? feat.id ?? `${lat.toFixed(2)}:${lon.toFixed(2)}`}`,
      layer: 'natural',
      title: `NWS ${cleanEvent}${areaShort ? ` — ${areaShort}` : ''}`,
      subtitle: cleanHeadline || `NOAA Weather.gov · ${props.severity ?? 'Severe'}`,
      category: /flood/i.test(cleanEvent) ? 'floods' : 'severeStorms',
      severity: isExtreme ? 'critical' : 'high',
      lat,
      lon,
      timestamp: Number.isFinite(ts) ? ts : now,
      source: 'NOAA NWS Weather.gov',
      url: sanitizeHttpUrl(props.web) ?? 'https://www.weather.gov',
      meta: {
        provider: 'NWS Weather.gov',
        event: cleanEvent,
        severity: props.severity ?? 'Severe',
        area: areaShort || null,
      },
    });

    if (out.length >= maxAlerts) break;
  }

  return out;
}

export function parseNoaaNhcCycloneRss(xml: string, now = Date.now()): GeoPointFeature[] {
  if (!xml) return [];
  const items = [...xml.matchAll(/<item>([\s\S]*?)<\/item>/gi)];
  const out: GeoPointFeature[] = [];

  const readTag = (block: string, tag: string): string => {
    const m = block.match(new RegExp(`<${tag}[^>]*>([\\s\\S]*?)<\\/${tag}>`, 'i'));
    return m ? decodeHtmlEntities(m[1]) : '';
  };

  for (const m of items) {
    const block = m[1];
    const centerRaw = readTag(block, 'nhc:center');
    if (!centerRaw) continue;

    const parts = centerRaw.split(/[,\s]+/).map(Number);
    if (parts.length < 2 || !Number.isFinite(parts[0]) || !Number.isFinite(parts[1])) continue;
    const [lat, lon] = parts;

    const name = readTag(block, 'nhc:name') || 'Tropical Cyclone';
    const cycType = readTag(block, 'nhc:type') || 'Cyclone';
    const windMph = Number(readTag(block, 'nhc:wind') || 0);
    const pressure = readTag(block, 'nhc:pressure');
    const link = sanitizeHttpUrl(readTag(block, 'link')) ?? 'https://www.nhc.noaa.gov/';
    const pubDate = readTag(block, 'pubDate');
    const ts = pubDate ? parseFeedDate(pubDate) : now;

    out.push({
      id: `nhc:${name.toLowerCase().replace(/\s+/g, '-')}`,
      layer: 'natural',
      title: `${cycType} ${name}${windMph > 0 ? ` (${windMph} mph)` : ''}`,
      subtitle: `NOAA NHC · Tâm bão ${lat.toFixed(1)}°, ${lon.toFixed(1)}°${pressure ? ` · Áp suất ${pressure}` : ''}`,
      category: 'severeStorms',
      severity: windMph >= 74 ? 'critical' : 'high',
      lat,
      lon,
      timestamp: Number.isFinite(ts) ? ts : now,
      source: 'NOAA National Hurricane Center',
      url: link,
      magnitude: windMph > 0 ? windMph : undefined,
      meta: {
        provider: 'NOAA NHC',
        cycloneName: name,
        cycloneType: cycType,
        maxWindMph: windMph || null,
        centralPressure: pressure || null,
      },
    });
  }

  return out;
}

export function normalizeJmaTyphoons(payload: unknown, now = Date.now()): GeoPointFeature[] {
  if (!Array.isArray(payload)) return [];
  const out: GeoPointFeature[] = [];

  for (const raw of payload) {
    if (!raw || typeof raw !== 'object') continue;
    const obj = raw as Record<string, unknown>;
    const tcId = String(obj.tropicalCycloneId ?? obj.id ?? obj.tcId ?? '').trim();
    const rawName = String(obj.enName ?? obj.name ?? obj.typhoonName ?? '').trim();
    if (!tcId && !rawName) continue;

    const rawLat = Number(obj.lat ?? obj.latitude ?? (Array.isArray(obj.center) ? obj.center[0] : Number.NaN));
    const rawLon = Number(obj.lon ?? obj.longitude ?? obj.lng ?? (Array.isArray(obj.center) ? obj.center[1] : Number.NaN));
    const hasCoords =
      Number.isFinite(rawLat) &&
      Number.isFinite(rawLon) &&
      Math.abs(rawLat) <= 90 &&
      Math.abs(rawLon) <= 180;
    const lat = hasCoords ? rawLat : 18.0;
    const lon = hasCoords ? rawLon : 118.0;

    const pressureNum = Number(obj.pressure ?? obj.centralPressure ?? Number.NaN);
    const windNum = Number(obj.maxWind ?? obj.wind ?? obj.maxWindSpeed ?? Number.NaN);
    const pressure = Number.isFinite(pressureNum) && pressureNum > 0 ? pressureNum : undefined;
    const maxWind = Number.isFinite(windNum) && windNum > 0 ? windNum : undefined;

    const rawTs = String(obj.issueTime ?? obj.validTime ?? obj.datetime ?? obj.updated ?? '').trim();
    const parsedTs = rawTs ? Date.parse(rawTs) : Number.NaN;
    const timestamp = Number.isFinite(parsedTs) ? parsedTs : now;

    const isTyphoonStrength =
      (pressure !== undefined && pressure <= 975) || (maxWind !== undefined && maxWind >= 64);
    const cleanName = sanitizeSeaSovereigntyText(decodeHtmlEntities(rawName || tcId));
    const detailParts = [
      'JMA Tây Bắc TBD',
      hasCoords ? `Tâm ${lat.toFixed(1)}°N, ${lon.toFixed(1)}°E` : 'Khu vực Tây Bắc TBD / Biển Đông',
      pressure !== undefined ? `${pressure} hPa` : '',
      maxWind !== undefined ? `Gió cực đại ${maxWind}` : '',
    ].filter(Boolean);

    out.push({
      id: `jma:${(tcId || cleanName).toLowerCase().replace(/\s+/g, '-')}`,
      layer: 'natural',
      title: /\b(typhoon|storm|depression|bão)\b/i.test(cleanName)
        ? cleanName
        : `Bão Tây Bắc TBD: ${cleanName}`,
      subtitle: detailParts.join(' · '),
      category: 'severeStorms',
      severity: isTyphoonStrength ? 'critical' : 'high',
      lat,
      lon,
      timestamp,
      source: 'JMA Typhoon',
      url:
        sanitizeHttpUrl(obj.url) ??
        'https://www.jma.go.jp/bosai/map.html#contents=typhoon&lang=en',
      magnitude: maxWind,
      meta: {
        provider: 'JMA',
        cycloneId: tcId || null,
        cycloneName: cleanName || null,
        pressureHpa: pressure ?? null,
        maxWind: maxWind ?? null,
      },
    });
  }

  return out;
}

export function parseJtwcCycloneRss(xml: string, now = Date.now()): GeoPointFeature[] {
  if (!xml) return [];
  const items = [...xml.matchAll(/<item\b[^>]*>([\s\S]*?)<\/item>/gi)];
  const out: GeoPointFeature[] = [];
  const seenIds = new Set<string>();

  const readXmlField = (block: string, tag: string): string => {
    const m = block.match(new RegExp(`<${tag}[^>]*>([\\s\\S]*?)<\\/${tag}>`, 'i'));
    if (!m) return '';
    const unwrapped = m[1].replace(/<!\[CDATA\[([\s\S]*?)\]\]>/gi, '$1');
    return decodeHtmlEntities(unwrapped).trim();
  };

  for (const m of items) {
    const block = m[1];
    const rawTitle = readXmlField(block, 'title').replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ').trim();
    const rawDescHtml = readXmlField(block, 'description');
    const plainDesc = rawDescHtml.replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ').trim();
    const combined = `${rawTitle} ${plainDesc}`.trim();
    if (!combined) continue;

    if (/no\s+(?:current(?:ly)?|active)\s+tropical|currently\s+no\s+(?:active\s+)?tropical/i.test(combined)) {
      continue;
    }

    const windMatch = combined.match(/(\d{2,3})\s*(?:kt|knots)\b/i);
    const windKt = windMatch ? Number(windMatch[1]) : undefined;
    const isMajor =
      /\b(?:super\s+typhoon|category\s*[345])\b/i.test(combined) ||
      (windKt !== undefined && windKt >= 96);

    if ((/\bSH\s*\d{2}\b/i.test(combined) || /^Southern Hemisphere\b/i.test(rawTitle)) && !isMajor) {
      continue;
    }

    // Ignore pure basin-header items that do not actually contain an active warning/cyclone
    if (
      !/\b(?:typhoon|tropical\s+(?:cyclone|storm|depression)|super\s+typhoon|warning\s*#?\s*\d+|(?:WP|IO|SH)\s*\d{2}|\d{2}[WAB])\b/i.test(
        combined,
      )
    ) {
      continue;
    }

    const coordMatch = combined.match(
      /(\d+(?:\.\d+)?)\s*°?\s*([NS])[\s,/]+(\d+(?:\.\d+)?)\s*°?\s*([EW])/i,
    );
    let lat = 16.5;
    let lon = 114.5;
    if (coordMatch) {
      const parsedLat = Number(coordMatch[1]) * (coordMatch[2].toUpperCase() === 'S' ? -1 : 1);
      const parsedLon = Number(coordMatch[3]) * (coordMatch[4].toUpperCase() === 'W' ? -1 : 1);
      if (
        Number.isFinite(parsedLat) &&
        Number.isFinite(parsedLon) &&
        Math.abs(parsedLat) <= 90 &&
        Math.abs(parsedLon) <= 180
      ) {
        lat = parsedLat;
        lon = parsedLon;
      }
    } else if (/\b(?:IO\s*\d{2}|\d{2}[AB]|north indian|bay of bengal|arabian sea)\b/i.test(combined)) {
      lat = 15.0;
      lon = 88.0;
    } else if (/\bSH\s*\d{2}\b/i.test(combined)) {
      lat = -16.0;
      lon = 120.0;
    }

    const hrefMatch = rawDescHtml.match(/href=["']([^"']+)["']/i);
    const link =
      sanitizeHttpUrl(readXmlField(block, 'link')) ??
      sanitizeHttpUrl(hrefMatch?.[1], 'https://www.metoc.navy.mil/jtwc/') ??
      'https://www.metoc.navy.mil/jtwc/jtwc.html';

    const pubDate = readXmlField(block, 'pubDate');
    const parsedTs = pubDate ? parseFeedDate(pubDate) : Number.NaN;
    const timestamp = Number.isFinite(parsedTs) ? parsedTs : now;

    const cleanTitle = sanitizeSeaSovereigntyText(rawTitle || 'JTWC Tropical Cyclone Warning');
    const cleanDesc = sanitizeSeaSovereigntyText(plainDesc);
    const idSlug = cleanTitle.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '');
    const id = `jtwc:${idSlug || `${lat.toFixed(1)}-${lon.toFixed(1)}`}`;
    if (seenIds.has(id)) continue;
    seenIds.add(id);

    const isCritical =
      /\b(?:super\s+typhoon|typhoon)\b/i.test(combined) || (windKt !== undefined && windKt >= 64);

    out.push({
      id,
      layer: 'natural',
      title: cleanTitle,
      subtitle: cleanDesc ? `JTWC · ${cleanDesc.slice(0, 180)}` : `JTWC · Tâm ${lat.toFixed(1)}°, ${lon.toFixed(1)}°`,
      category: 'severeStorms',
      severity: isCritical ? 'critical' : 'high',
      lat,
      lon,
      timestamp,
      source: 'JTWC',
      url: link,
      ...(windKt !== undefined ? { magnitude: windKt } : {}),
      meta: {
        provider: 'JTWC',
        maxWindKt: windKt ?? null,
      },
    });
  }

  return out;
}

export function normalizeHkoCycloneSituation(
  payload: unknown,
  now = Date.now(),
): GeoPointFeature[] {
  if (!payload || typeof payload !== 'object') return [];
  const obj = payload as Record<string, unknown>;
  const rawSituation = typeof obj.generalSituation === 'string' ? obj.generalSituation.trim() : '';
  if (!rawSituation) return [];

  if (
    !/\b(tropical cyclone|typhoon|severe tropical storm|tropical depression|super typhoon)\b/i.test(
      rawSituation,
    ) ||
    /\bno\s+(?:active\s+)?tropical\s+cyclone\b/i.test(rawSituation)
  ) {
    return [];
  }

  const cleanSituation = sanitizeSeaSovereigntyText(decodeHtmlEntities(rawSituation));
  const updateRaw = typeof obj.updateTime === 'string' ? Date.parse(obj.updateTime) : Number.NaN;
  const timestamp = Number.isFinite(updateRaw) ? updateRaw : now;
  const isCritical = /\b(super typhoon|typhoon|severe tropical storm)\b/i.test(rawSituation);

  return [
    {
      id: 'hko:scs-cyclone-situation',
      layer: 'natural',
      title: `HKO Biển Đông: ${cleanSituation.slice(0, 110)}${cleanSituation.length > 110 ? '…' : ''}`,
      subtitle: `Đài Khí tượng Hồng Kông (HKO) · ${cleanSituation}`,
      category: 'severeStorms',
      severity: isCritical ? 'critical' : 'high',
      lat: 19.5,
      lon: 114.2,
      timestamp,
      source: 'HKO',
      url: 'https://www.hko.gov.hk/en/wxinfo/currwx/tc.htm',
      meta: {
        provider: 'HKO',
        generalSituation: cleanSituation,
      },
    },
  ];
}

const WHO_COUNTRY_COORDS: ReadonlyArray<{
  pattern: RegExp;
  country: string;
  lat: number;
  lon: number;
  isRegional?: boolean;
}> = [
    { pattern: /\b(?:viet\s*nam|vietnam)\b/i, country: 'Việt Nam', lat: 16.05, lon: 108.0, isRegional: true },
    { pattern: /\bcambodia\b/i, country: 'Campuchia', lat: 11.55, lon: 104.92, isRegional: true },
    { pattern: /\b(?:lao\s+people'?s\s+democratic\s+republic|laos|lao\s+pdr)\b/i, country: 'Lào', lat: 17.97, lon: 102.63, isRegional: true },
    { pattern: /\bthailand\b/i, country: 'Thái Lan', lat: 13.75, lon: 100.5, isRegional: true },
    { pattern: /\bmyanmar\b/i, country: 'Myanmar', lat: 19.76, lon: 96.07, isRegional: true },
    { pattern: /\bmalaysia\b/i, country: 'Malaysia', lat: 3.14, lon: 101.69, isRegional: true },
    { pattern: /\bsingapore\b/i, country: 'Singapore', lat: 1.35, lon: 103.82, isRegional: true },
    { pattern: /\bindonesia\b/i, country: 'Indonesia', lat: -6.2, lon: 106.82, isRegional: true },
    { pattern: /\bphilippines\b/i, country: 'Philippines', lat: 14.6, lon: 120.98, isRegional: true },
    { pattern: /\bbrunei\b/i, country: 'Brunei', lat: 4.9, lon: 114.94, isRegional: true },
    { pattern: /\btimor-leste\b/i, country: 'Timor-Leste', lat: -8.55, lon: 125.56, isRegional: true },
    { pattern: /\bhong\s+kong\b/i, country: 'Hong Kong', lat: 22.32, lon: 114.17, isRegional: true },
    { pattern: /\btaiwan\b/i, country: 'Đài Loan', lat: 23.8, lon: 121.0, isRegional: true },
    { pattern: /\bchina\b/i, country: 'Trung Quốc', lat: 35.86, lon: 104.19, isRegional: true },
    { pattern: /\bjapan\b/i, country: 'Nhật Bản', lat: 35.68, lon: 139.76 },
    { pattern: /\b(?:republic\s+of\s+korea|south\s+korea)\b/i, country: 'Hàn Quốc', lat: 37.56, lon: 126.98 },
    { pattern: /\bindia\b/i, country: 'Ấn Độ', lat: 20.59, lon: 78.96 },
    { pattern: /\bbangladesh\b/i, country: 'Bangladesh', lat: 23.68, lon: 90.35 },
    { pattern: /\bpakistan\b/i, country: 'Pakistan', lat: 30.38, lon: 69.35 },
    { pattern: /\baustralia\b/i, country: 'Úc', lat: -25.27, lon: 133.78 },
    { pattern: /\b(?:democratic\s+republic\s+of\s+the\s+congo|dr\s+congo|\bdrc\b)\b/i, country: 'CHDC Congo', lat: -4.04, lon: 21.76 },
    { pattern: /\brwanda\b/i, country: 'Rwanda', lat: -1.94, lon: 29.87 },
    { pattern: /\buganda\b/i, country: 'Uganda', lat: 1.37, lon: 32.29 },
    { pattern: /\bburundi\b/i, country: 'Burundi', lat: -3.37, lon: 29.92 },
    { pattern: /\bkenya\b/i, country: 'Kenya', lat: -0.02, lon: 37.91 },
    { pattern: /\b(?:united\s+republic\s+of\s+tanzania|tanzania)\b/i, country: 'Tanzania', lat: -6.37, lon: 34.89 },
    { pattern: /\bethiopia\b/i, country: 'Ethiopia', lat: 9.15, lon: 40.49 },
    { pattern: /\bsudan\b/i, country: 'Sudan', lat: 15.5, lon: 32.56 },
    { pattern: /\bnigeria\b/i, country: 'Nigeria', lat: 9.08, lon: 8.68 },
    { pattern: /\bghana\b/i, country: 'Ghana', lat: 7.95, lon: -1.02 },
    { pattern: /\bguinea\b/i, country: 'Guinea', lat: 9.95, lon: -9.7 },
    { pattern: /\bsouth\s+africa\b/i, country: 'Nam Phi', lat: -30.56, lon: 22.94 },
    { pattern: /\bsaudi\s+arabia\b/i, country: 'Ả Rập Xê Út', lat: 23.89, lon: 45.08 },
    { pattern: /\bunited\s+arab\s+emirates\b/i, country: 'UAE', lat: 23.42, lon: 53.85 },
    { pattern: /\bqatar\b/i, country: 'Qatar', lat: 25.35, lon: 51.18 },
    { pattern: /\boman\b/i, country: 'Oman', lat: 21.47, lon: 55.98 },
    { pattern: /\biran\b/i, country: 'Iran', lat: 32.43, lon: 53.69 },
    { pattern: /\biraq\b/i, country: 'Iraq', lat: 33.22, lon: 43.68 },
    { pattern: /\byemen\b/i, country: 'Yemen', lat: 15.55, lon: 48.52 },
    { pattern: /\b(?:united\s+states(?:\s+of\s+america)?|\busa\b)\b/i, country: 'Hoa Kỳ', lat: 38.9, lon: -77.04 },
    { pattern: /\bcanada\b/i, country: 'Canada', lat: 45.42, lon: -75.7 },
    { pattern: /\bmexico\b/i, country: 'Mexico', lat: 23.63, lon: -102.55 },
    { pattern: /\bbrazil\b/i, country: 'Brazil', lat: -14.24, lon: -51.93 },
    { pattern: /\bargentina\b/i, country: 'Argentina', lat: -38.42, lon: -63.62 },
    { pattern: /\b(?:united\s+kingdom|great\s+britain)\b/i, country: 'Vương quốc Anh', lat: 51.51, lon: -0.12 },
    { pattern: /\bfrance\b/i, country: 'Pháp', lat: 48.85, lon: 2.35 },
    { pattern: /\bgermany\b/i, country: 'Đức', lat: 52.52, lon: 13.4 },
  ];

function geolocateWhoOutbreakTitle(title: string): {
  country: string;
  lat: number;
  lon: number;
  isRegional: boolean;
} {
  if (!/\bglobal\b/i.test(title)) {
    for (const entry of WHO_COUNTRY_COORDS) {
      if (entry.pattern.test(title)) {
        return {
          country: entry.country,
          lat: entry.lat,
          lon: entry.lon,
          isRegional: Boolean(entry.isRegional),
        };
      }
    }
  }
  // Geneva WHO Headquarters fallback when global or unspecified
  return { country: 'Toàn cầu (WHO Geneva)', lat: 46.23, lon: 6.13, isRegional: false };
}

export function normalizeWhoDiseaseOutbreaks(
  payload: unknown,
  now = Date.now(),
): GeoPointFeature[] {
  const rows = Array.isArray((payload as { value?: unknown })?.value)
    ? ((payload as { value: unknown[] }).value)
    : [];
  const out: GeoPointFeature[] = [];

  for (const row of rows.slice(0, 10)) {
    if (!row || typeof row !== 'object') continue;
    const item = row as Record<string, unknown>;
    const rawTitle = decodeHtmlEntities(
      String(item.Title ?? '')
        .replace(/<[^>]+>/g, ' ')
        .replace(/\s+/g, ' '),
    ).trim();
    if (!rawTitle) continue;

    const urlName = String(item.UrlName ?? '').trim().replace(/^\/+/, '');
    const url =
      (urlName
        ? sanitizeHttpUrl(
          `https://www.who.int/emergencies/disease-outbreak-news/item/${encodeURI(urlName)}`,
        )
        : undefined) ?? 'https://www.who.int/emergencies/disease-outbreak-news';

    const rawSummary = decodeHtmlEntities(
      String(item.Summary ?? item.Overview ?? '')
        .replace(/<[^>]+>/g, ' ')
        .replace(/\s+/g, ' '),
    ).trim();
    const cleanTitle = sanitizeSeaSovereigntyText(rawTitle);
    const cleanSummary = sanitizeSeaSovereigntyText(rawSummary).slice(0, 260);

    const pubRaw = item.PublicationDateAndTime
      ? Date.parse(String(item.PublicationDateAndTime))
      : Number.NaN;
    const timestamp = Number.isFinite(pubRaw) ? pubRaw : now;
    const geo = geolocateWhoOutbreakTitle(rawTitle);
    const isHighPriority =
      geo.isRegional ||
      /\b(ebola|marburg|nipah|avian influenza|h5n1|mers|mpox|cholera|plague|lassa)\b/i.test(rawTitle);

    const itemId = String(item.UrlName ?? item.Id ?? cleanTitle.toLowerCase().replace(/\s+/g, '-')).trim();

    out.push({
      id: `who:${itemId}`,
      layer: 'natural',
      title: cleanTitle,
      subtitle: cleanSummary
        ? `WHO DON · ${geo.country} · ${cleanSummary}`
        : `WHO Disease Outbreak News · ${geo.country}`,
      category: 'natural',
      severity: isHighPriority ? 'high' : 'medium',
      lat: geo.lat,
      lon: geo.lon,
      timestamp,
      source: 'WHO DON',
      url,
      meta: {
        eventType: 'disease_outbreak',
        source: 'WHO DON',
        url,
        summary: cleanSummary || null,
        country: geo.country,
      },
    });
  }

  return out;
}

export async function fetchNaturalEvents(): Promise<GeoPointFeature[]> {
  const now = Date.now();
  const [
    eonetRes,
    gdacsRes,
    firmsRes,
    nwsRes,
    jmaFeatures,
    jtwcFeatures,
    hkoFeatures,
    whoFeatures,
    ...nhcResults
  ] = await Promise.all([
    fetchJsonWithTimeout<EonetPayload>(EONET_URL, {
      timeoutMs: 12_000,
      retries: 1,
      userAgent: NAMED_APP_UA,
    })
      .then((data) => normalizeEonetEvents(data, now))
      .then(
        (value) => ({ status: 'fulfilled' as const, value }),
        (reason) => ({ status: 'rejected' as const, reason }),
      ),
    fetchJsonWithTimeout<GdacsPayload>(GDACS_MAP_URL, {
      timeoutMs: 35_000,
      retries: 1,
      // Named application UA avoids GDACS F5 HTML challenge
      userAgent: NAMED_APP_UA,
    })
      .then((data) => normalizeGdacsEvents(data, now))
      .then(
        (value) => ({ status: 'fulfilled' as const, value }),
        (reason) => ({ status: 'rejected' as const, reason }),
      ),
    fetchNasaFirmsHotspots(now).then(
      (value) => ({ status: 'fulfilled' as const, value }),
      (reason) => ({ status: 'rejected' as const, reason }),
    ),
    fetchJsonWithTimeout<NwsAlertsGeoJsonPayload>(NWS_SEVERE_ALERTS_URL, {
      timeoutMs: 10_000,
      retries: 0,
      userAgent: '(WorldMonitorVN/1.0, contact@worldmonitor.vn)',
      headers: { Accept: 'application/geo+json' },
    })
      .then((data) => normalizeNwsWeatherAlerts(data, now, 16))
      .then(
        (value) => ({ status: 'fulfilled' as const, value }),
        (reason) => ({ status: 'rejected' as const, reason }),
      ),
    fetchJsonWithTimeout<unknown>(JMA_TYPHOON_URL, {
      timeoutMs: 8_000,
      retries: 0,
      userAgent: NAMED_APP_UA,
    })
      .then((data) => normalizeJmaTyphoons(data, now))
      .catch(() => [] as GeoPointFeature[]),
    fetchTextWithTimeout(JTWC_CYCLONE_RSS_URL, {
      timeoutMs: 8_000,
      retries: 0,
      userAgent: NAMED_APP_UA,
    })
      .then((r) => parseJtwcCycloneRss(r.text, now))
      .catch(() => [] as GeoPointFeature[]),
    fetchJsonWithTimeout<unknown>(HKO_FND_URL, {
      timeoutMs: 8_000,
      retries: 0,
      userAgent: NAMED_APP_UA,
    })
      .then((data) => normalizeHkoCycloneSituation(data, now))
      .catch(() => [] as GeoPointFeature[]),
    fetchJsonWithTimeout<unknown>(WHO_DON_URL, {
      timeoutMs: 9_000,
      retries: 0,
      userAgent: NAMED_APP_UA,
    })
      .then((data) => normalizeWhoDiseaseOutbreaks(data, now))
      .catch(() => [] as GeoPointFeature[]),
    ...NOAA_NHC_FEEDS.map((url) =>
      fetchTextWithTimeout(url, { timeoutMs: 8_000, retries: 0, userAgent: NAMED_APP_UA })
        .then((r) => parseNoaaNhcCycloneRss(r.text, now))
        .catch(() => [] as GeoPointFeature[]),
    ),
  ]);

  const extraFeatures: GeoPointFeature[] = [
    ...jmaFeatures,
    ...jtwcFeatures,
    ...hkoFeatures,
    ...whoFeatures,
    ...nhcResults.flat(),
  ];

  if (
    eonetRes.status === 'rejected' &&
    gdacsRes.status === 'rejected' &&
    firmsRes.status === 'rejected' &&
    nwsRes.status === 'rejected' &&
    extraFeatures.length === 0
  ) {
    throw new Error(
      `Natural event sources failed: EONET=${eonetRes.reason?.message ?? eonetRes.reason}; GDACS=${gdacsRes.reason?.message ?? gdacsRes.reason}`,
    );
  }

  const merged = [
    ...extraFeatures,
    ...(gdacsRes.status === 'fulfilled' ? gdacsRes.value : []),
    ...(nwsRes.status === 'fulfilled' ? nwsRes.value : []),
    ...(eonetRes.status === 'fulfilled' ? eonetRes.value : []),
    ...(firmsRes.status === 'fulfilled' ? firmsRes.value : []),
  ];

  return merged.sort((a, b) => b.timestamp - a.timestamp);
}
