import type maplibregl from 'maplibre-gl';
import type { GeoJSONSource } from 'maplibre-gl';
import { type CyberAttackArc, advanceCyberArcPackets } from '@shared/cyber-arcs';
import type { OrbitalGroundTrack } from '@shared/orbital';
import type { GeoPointFeature, MapLayerId, OrbitalSatelliteSnapshot } from '@shared/types';
import { ensureOrbitalModule, getCachedOrbitalModule } from '../../lib/lazy-orbital';
import {
  cyberArcsToFeatureCollection,
  cyberPacketsToFeatureCollection,
  pointsToFeatureCollection,
} from './map-utils';

export function orbitalTracksToFeatureCollection(
  tracks: readonly OrbitalGroundTrack[],
): GeoJSON.FeatureCollection {
  return {
    type: 'FeatureCollection',
    features: tracks.map((trk) => ({
      type: 'Feature',
      properties: {
        featureId: trk.id,
        role: trk.role,
        isVietnam: trk.isVietnam ? 1 : 0,
      },
      geometry: {
        type: 'MultiLineString',
        coordinates: trk.segments,
      },
    })),
  };
}

export function syncCyberAndGpsMapLayers(params: {
  map: maplibregl.Map;
  isLight: boolean;
  activeLayers: Record<MapLayerId, boolean>;
  cyberArcs: CyberAttackArc[];
  cyberThreats: GeoPointFeature[];
  gpsOutages: GeoPointFeature[];
  appliedData: Record<string, unknown>;
  upsertPointSource: (sourceId: string, list: GeoPointFeature[]) => boolean;
}): void {
  const {
    map,
    isLight,
    activeLayers,
    cyberArcs,
    cyberThreats,
    gpsOutages,
    appliedData,
    upsertPointSource,
  } = params;

  const existingArcs = map.getSource('cyber-arcs-src') as GeoJSONSource | undefined;
  if (!existingArcs) {
    map.addSource('cyber-arcs-src', {
      type: 'geojson',
      data: cyberArcsToFeatureCollection(cyberArcs),
    });
    appliedData['cyber-arcs-src'] = cyberArcs;
    map.addLayer({
      id: 'cyber-arcs-glow',
      type: 'line',
      source: 'cyber-arcs-src',
      paint: {
        'line-color': ['case', ['==', ['get', 'isApt'], 1], '#f43f5e', '#d946ef'],
        'line-width': ['case', ['==', ['get', 'isApt'], 1], 3.2, 2.0],
        'line-opacity': 0.16,
        'line-blur': 2,
      },
    });
    map.addLayer({
      id: 'cyber-arcs-line',
      type: 'line',
      source: 'cyber-arcs-src',
      paint: {
        'line-color': ['case', ['==', ['get', 'isApt'], 1], '#fb7185', '#e879f9'],
        'line-width': ['case', ['==', ['get', 'isApt'], 1], 1.35, 0.95],
        'line-opacity': 0.52,
        'line-dasharray': [2.5, 2],
      },
    });
  } else if (appliedData['cyber-arcs-src'] !== cyberArcs) {
    existingArcs.setData(cyberArcsToFeatureCollection(cyberArcs));
    appliedData['cyber-arcs-src'] = cyberArcs;
  }

  const existingPkts = map.getSource('cyber-packets-src') as GeoJSONSource | undefined;
  if (!existingPkts) {
    const initialPkts = activeLayers.cyberArcs ? advanceCyberArcPackets(cyberArcs, Date.now()) : [];
    map.addSource('cyber-packets-src', {
      type: 'geojson',
      data: cyberPacketsToFeatureCollection(initialPkts),
    });
    map.addLayer({
      id: 'cyber-packets-layer',
      type: 'circle',
      source: 'cyber-packets-src',
      paint: {
        'circle-radius': ['case', ['==', ['get', 'isApt'], 1], 3.6, 2.8],
        'circle-color': ['case', ['==', ['get', 'isApt'], 1], '#fda4af', '#f0abfc'],
        'circle-stroke-width': 1.2,
        'circle-stroke-color': '#ffffff',
        'circle-opacity': 0.95,
      },
    });
  } else if (activeLayers.cyberArcs) {
    existingPkts.setData(cyberPacketsToFeatureCollection(advanceCyberArcPackets(cyberArcs, Date.now())));
  }

  const arcsVis = activeLayers.cyberArcs ? 'visible' : 'none';
  if (map.getLayer('cyber-arcs-glow')) map.setLayoutProperty('cyber-arcs-glow', 'visibility', arcsVis);
  if (map.getLayer('cyber-arcs-line')) map.setLayoutProperty('cyber-arcs-line', 'visibility', arcsVis);
  if (map.getLayer('cyber-packets-layer')) map.setLayoutProperty('cyber-packets-layer', 'visibility', arcsVis);

  if (upsertPointSource('cyber-src', cyberThreats)) {
    map.addLayer({
      id: 'cyber-halo',
      type: 'circle',
      source: 'cyber-src',
      paint: {
        'circle-radius': ['match', ['get', 'category'], 'apt_group', 13, 9],
        'circle-color': '#d946ef',
        'circle-opacity': 0.22,
      },
    });
    map.addLayer({
      id: 'cyber-circle',
      type: 'circle',
      source: 'cyber-src',
      paint: {
        'circle-radius': ['match', ['get', 'category'], 'apt_group', 6.5, 4.2],
        'circle-color': ['match', ['get', 'category'], 'apt_group', '#e879f9', '#d946ef'],
        'circle-stroke-width': 1.5,
        'circle-stroke-color': '#fae8ff',
        'circle-opacity': 0.92,
      },
    });
  }
  const cyberVis = activeLayers.cyberThreats ? 'visible' : 'none';
  if (map.getLayer('cyber-halo')) map.setLayoutProperty('cyber-halo', 'visibility', cyberVis);
  if (map.getLayer('cyber-circle')) map.setLayoutProperty('cyber-circle', 'visibility', cyberVis);

  if (upsertPointSource('gps-outages-src', gpsOutages)) {
    map.addLayer({
      id: 'gps-outages-halo',
      type: 'circle',
      source: 'gps-outages-src',
      paint: {
        'circle-radius': ['interpolate', ['linear'], ['get', 'magnitude'], 2, 14, 25, 28],
        'circle-color': [
          'match',
          ['get', 'category'],
          'gps_jamming',
          '#f59e0b',
          'bgp_outage',
          '#f43f5e',
          '#38bdf8',
        ],
        'circle-opacity': 0.2,
        'circle-stroke-width': 1.2,
        'circle-stroke-color': '#fbbf24',
      },
    });
    map.addLayer({
      id: 'gps-outages-circle',
      type: 'circle',
      source: 'gps-outages-src',
      paint: {
        'circle-radius': ['match', ['get', 'severity'], 'critical', 7.5, 'high', 6.2, 5.0],
        'circle-color': [
          'match',
          ['get', 'category'],
          'gps_jamming',
          '#fbbf24',
          'bgp_outage',
          '#fb7185',
          '#38bdf8',
        ],
        'circle-stroke-width': 1.8,
        'circle-stroke-color': '#05080f',
        'circle-opacity': 0.95,
      },
    });
    map.addLayer({
      id: 'gps-outages-label',
      type: 'symbol',
      source: 'gps-outages-src',
      minzoom: 3.1,
      layout: {
        'text-field': ['get', 'shortLabel'],
        'text-size': 10,
        'text-offset': [0, 1.15],
        'text-anchor': 'top',
      },
      paint: {
        'text-color': isLight ? '#92400e' : '#fde68a',
        'text-halo-color': isLight ? '#ffffff' : '#05080f',
        'text-halo-width': 1.5,
      },
    });
  }
  const gpsVis = activeLayers.gpsOutages ? 'visible' : 'none';
  if (map.getLayer('gps-outages-halo')) map.setLayoutProperty('gps-outages-halo', 'visibility', gpsVis);
  if (map.getLayer('gps-outages-circle')) map.setLayoutProperty('gps-outages-circle', 'visibility', gpsVis);
  if (map.getLayer('gps-outages-label')) map.setLayoutProperty('gps-outages-label', 'visibility', gpsVis);
}

export function syncOrbitalMapLayers(params: {
  map: maplibregl.Map;
  isLight: boolean;
  enabled: boolean;
  orbitalSatellites: OrbitalSatelliteSnapshot | null;
  pointLookup: Map<string, GeoPointFeature>;
  appliedData: Record<string, unknown>;
  nowMs?: number;
}): void {
  const {
    map,
    isLight,
    enabled,
    orbitalSatellites,
    pointLookup,
    appliedData,
    nowMs = Date.now(),
  } = params;

  const cachedOrbital = enabled ? getCachedOrbitalModule() : null;
  if (enabled && !cachedOrbital && orbitalSatellites) {
    void ensureOrbitalModule().then((mod) => {
      if (!map.getLayer('orbits-circle')) return;
      if (map.getLayoutProperty('orbits-circle', 'visibility') !== 'visible') return;
      const freshNow = Date.now();
      const propagated = mod.propagateConstellation(orbitalSatellites, freshNow, true);
      for (const pt of propagated.points) {
        pointLookup.set(pt.id, pt);
      }
      const nextTrackSrc = map.getSource('orbits-track-src') as GeoJSONSource | undefined;
      const nextPtSrc = map.getSource('orbits-src') as GeoJSONSource | undefined;
      nextTrackSrc?.setData(orbitalTracksToFeatureCollection(propagated.tracks));
      nextPtSrc?.setData(pointsToFeatureCollection(propagated.points));
      appliedData['orbits-track-src'] = `${orbitalSatellites.updatedAt}:${Math.floor(freshNow / 180_000)}`;
    });
  }

  const trackSrc = map.getSource('orbits-track-src') as GeoJSONSource | undefined;
  const trackKey = enabled && orbitalSatellites ? `${orbitalSatellites.updatedAt}:${Math.floor(nowMs / 180_000)}` : 'off';
  const needTracks = enabled && (!trackSrc || appliedData['orbits-track-src'] !== trackKey);

  const { points, tracks } =
    enabled && cachedOrbital
      ? cachedOrbital.propagateConstellation(orbitalSatellites, nowMs, needTracks)
      : { points: [] as GeoPointFeature[], tracks: [] as OrbitalGroundTrack[] };

  for (const pt of points) {
    pointLookup.set(pt.id, pt);
  }

  if (!trackSrc) {
    map.addSource('orbits-track-src', {
      type: 'geojson',
      data: orbitalTracksToFeatureCollection(tracks),
    });
    appliedData['orbits-track-src'] = trackKey;
    map.addLayer({
      id: 'orbits-track-line',
      type: 'line',
      source: 'orbits-track-src',
      paint: {
        'line-color': [
          'case',
          ['==', ['get', 'isVietnam'], 1],
          '#facc15',
          ['==', ['get', 'role'], 'sar_recon'],
          '#38bdf8',
          ['==', ['get', 'role'], 'space_station'],
          '#f472b6',
          '#94a3b8',
        ],
        'line-width': ['case', ['==', ['get', 'isVietnam'], 1], 1.7, 1.15],
        'line-opacity': ['case', ['==', ['get', 'isVietnam'], 1], 0.68, 0.42],
        'line-dasharray': [3, 2],
      },
    });
  } else if (appliedData['orbits-track-src'] !== trackKey) {
    trackSrc.setData(orbitalTracksToFeatureCollection(tracks));
    appliedData['orbits-track-src'] = trackKey;
  }

  const ptSrc = map.getSource('orbits-src') as GeoJSONSource | undefined;
  if (!ptSrc) {
    map.addSource('orbits-src', {
      type: 'geojson',
      data: pointsToFeatureCollection(points),
    });
    map.addLayer({
      id: 'orbits-halo',
      type: 'circle',
      source: 'orbits-src',
      paint: {
        'circle-radius': ['case', ['==', ['get', 'isVietnam'], 1], 14, 10],
        'circle-color': [
          'case',
          ['==', ['get', 'isVietnam'], 1],
          '#facc15',
          ['==', ['get', 'category'], 'space_station'],
          '#f472b6',
          '#38bdf8',
        ],
        'circle-opacity': 0.24,
      },
    });
    map.addLayer({
      id: 'orbits-circle',
      type: 'circle',
      source: 'orbits-src',
      paint: {
        'circle-radius': ['case', ['==', ['get', 'isVietnam'], 1], 6.5, 5.2],
        'circle-color': [
          'case',
          ['==', ['get', 'isVietnam'], 1],
          '#eab308',
          ['==', ['get', 'category'], 'space_station'],
          '#ec4899',
          ['==', ['get', 'category'], 'sar_recon'],
          '#06b6d4',
          '#60a5fa',
        ],
        'circle-stroke-width': 1.8,
        'circle-stroke-color': '#ffffff',
        'circle-opacity': 0.96,
      },
    });
    map.addLayer({
      id: 'orbits-label',
      type: 'symbol',
      source: 'orbits-src',
      layout: {
        'text-field': ['get', 'shortLabel'],
        'text-size': 10.5,
        'text-offset': [0, 1.15],
        'text-anchor': 'top',
        'text-allow-overlap': false,
      },
      paint: {
        'text-color': [
          'case',
          ['==', ['get', 'isVietnam'], 1],
          isLight ? '#854d0e' : '#fef08a',
          isLight ? '#0f172a' : '#e0f2fe',
        ],
        'text-halo-color': isLight ? '#ffffff' : '#05080f',
        'text-halo-width': 1.5,
      },
    });
  } else if (enabled) {
    ptSrc.setData(pointsToFeatureCollection(points));
  }

  const vis = enabled ? 'visible' : 'none';
  if (map.getLayer('orbits-track-line')) map.setLayoutProperty('orbits-track-line', 'visibility', vis);
  if (map.getLayer('orbits-halo')) map.setLayoutProperty('orbits-halo', 'visibility', vis);
  if (map.getLayer('orbits-circle')) map.setLayoutProperty('orbits-circle', 'visibility', vis);
  if (map.getLayer('orbits-label')) map.setLayoutProperty('orbits-label', 'visibility', vis);
}

export function tickOrbitalPositions(
  map: maplibregl.Map,
  orbitalSatellites: OrbitalSatelliteSnapshot | null,
  pointLookup: Map<string, GeoPointFeature>,
  nowMs = Date.now(),
): void {
  if (!orbitalSatellites) return;
  const ptSrc = map.getSource('orbits-src') as GeoJSONSource | undefined;
  if (!ptSrc) return;
  const cachedOrbital = getCachedOrbitalModule();
  if (!cachedOrbital) {
    void ensureOrbitalModule();
    return;
  }
  const { points } = cachedOrbital.propagateConstellation(orbitalSatellites, nowMs, false);
  for (const pt of points) {
    pointLookup.set(pt.id, pt);
  }
  ptSrc.setData(pointsToFeatureCollection(points));
}
