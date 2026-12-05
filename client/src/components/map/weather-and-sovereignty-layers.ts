import type maplibregl from 'maplibre-gl';
import type { GeoJSONSource } from 'maplibre-gl';
import type {
  GeoLineFeature,
  GeoPointFeature,
  MapLayerId,
  TropicalCycloneSnapshot,
  VietnamArchipelagoZone,
  VietnamSeaLabel,
  WeatherRadarSnapshot,
  WeatherSatelliteSnapshot,
} from '@shared/types';
import {
  cablesToFeatureCollection,
  cyclonesToFeatureCollections,
  seaLabelsToFeatureCollection,
  zonesToFeatureCollection,
} from './map-utils';

export function syncWeatherAndCycloneMapLayers(params: {
  map: maplibregl.Map;
  isLight: boolean;
  activeLayers: Record<MapLayerId, boolean>;
  radarOpacity: number;
  weatherRadar: WeatherRadarSnapshot | null;
  weatherSatellite: WeatherSatelliteSnapshot | null;
  tropicalCyclones: TropicalCycloneSnapshot | null;
  appliedRadarPathRef: { current: string | null };
  appliedSatelliteRef: { current: string | null };
  appliedData: Record<string, unknown>;
}): void {
  const {
    map,
    isLight,
    activeLayers,
    radarOpacity,
    weatherRadar,
    weatherSatellite,
    tropicalCyclones,
    appliedRadarPathRef,
    appliedSatelliteRef,
    appliedData,
  } = params;

  // 1. Weather Radar Raster Overlay — maxzoom: 7 prevents RainViewer z>=8 "Zoom Level Not Supported" watermark tiles
  const desiredTile = weatherRadar?.tileUrlTemplate ?? null;
  if (desiredTile && appliedRadarPathRef.current !== desiredTile) {
    if (map.getLayer('radar-layer')) map.removeLayer('radar-layer');
    if (map.getSource('radar-src')) map.removeSource('radar-src');
    map.addSource('radar-src', {
      type: 'raster',
      tiles: [desiredTile],
      tileSize: 256,
      maxzoom: 7,
      attribution: 'RainViewer',
    });
    map.addLayer(
      {
        id: 'radar-layer',
        type: 'raster',
        source: 'radar-src',
        layout: {
          visibility: activeLayers.weatherRadar ? 'visible' : 'none',
        },
        paint: {
          'raster-opacity': radarOpacity,
          'raster-fade-duration': 180,
          'raster-resampling': 'linear',
        },
      },
      map.getLayer('vn-zones-fill') ? 'vn-zones-fill' : undefined,
    );
    appliedRadarPathRef.current = desiredTile;
  } else if (map.getLayer('radar-layer')) {
    map.setLayoutProperty(
      'radar-layer',
      'visibility',
      activeLayers.weatherRadar && desiredTile ? 'visible' : 'none',
    );
    map.setPaintProperty('radar-layer', 'raster-opacity', radarOpacity);
  }

  // 1b. Himawari-9 infrared raster (JMA). Sits below the radar; tiles exist up to zoom 5, MapLibre overscales beyond.
  const desiredSatellite = weatherSatellite?.tileUrlTemplate ?? null;
  if (desiredSatellite && appliedSatelliteRef.current !== desiredSatellite) {
    if (map.getLayer('satellite-layer')) map.removeLayer('satellite-layer');
    if (map.getSource('satellite-src')) map.removeSource('satellite-src');
    map.addSource('satellite-src', {
      type: 'raster',
      tiles: [desiredSatellite],
      tileSize: 256,
      minzoom: 3, // JMA publishes no tiles below z3
      maxzoom: weatherSatellite?.maxZoom ?? 5,
      attribution: weatherSatellite?.attribution ?? 'JMA',
    });
    map.addLayer(
      {
        id: 'satellite-layer',
        type: 'raster',
        source: 'satellite-src',
        layout: { visibility: activeLayers.satellite ? 'visible' : 'none' },
        paint: { 'raster-opacity': 0.5, 'raster-fade-duration': 180, 'raster-resampling': 'linear' },
      },
      map.getLayer('radar-layer') ? 'radar-layer' : map.getLayer('vn-zones-fill') ? 'vn-zones-fill' : undefined,
    );
    appliedSatelliteRef.current = desiredSatellite;
  } else if (map.getLayer('satellite-layer')) {
    map.setLayoutProperty(
      'satellite-layer',
      'visibility',
      activeLayers.satellite && desiredSatellite ? 'visible' : 'none',
    );
  }

  // 1c. Active tropical cyclones (JTWC via GDACS): forecast cone, past/forecast track, current position.
  const cycloneList = tropicalCyclones?.cyclones ?? [];
  const cycloneVisibility = activeLayers.cyclones ? 'visible' : 'none';
  if (!map.getSource('cyclone-pos-src')) {
    const fc = cyclonesToFeatureCollections(cycloneList);
    map.addSource('cyclone-cones-src', { type: 'geojson', data: fc.cones });
    map.addSource('cyclone-tracks-src', { type: 'geojson', data: fc.tracks });
    map.addSource('cyclone-pos-src', { type: 'geojson', data: fc.positions });
    appliedData['cyclones'] = tropicalCyclones;
    map.addLayer({
      id: 'cyclone-cone-fill',
      type: 'fill',
      source: 'cyclone-cones-src',
      layout: { visibility: cycloneVisibility },
      paint: { 'fill-color': ['get', 'color'], 'fill-opacity': 0.14 },
    });
    map.addLayer({
      id: 'cyclone-cone-line',
      type: 'line',
      source: 'cyclone-cones-src',
      layout: { visibility: cycloneVisibility },
      paint: { 'line-color': ['get', 'color'], 'line-width': 1.2, 'line-opacity': 0.7, 'line-dasharray': [2, 2] },
    });
    map.addLayer({
      id: 'cyclone-track',
      type: 'line',
      source: 'cyclone-tracks-src',
      layout: { visibility: cycloneVisibility, 'line-cap': 'round', 'line-join': 'round' },
      paint: { 'line-color': ['get', 'color'], 'line-width': 2.6, 'line-opacity': 0.95 },
    });
    map.addLayer({
      id: 'cyclone-position',
      type: 'circle',
      source: 'cyclone-pos-src',
      layout: { visibility: cycloneVisibility },
      paint: {
        'circle-radius': ['interpolate', ['linear'], ['zoom'], 2, 5, 6, 9],
        'circle-color': ['get', 'color'],
        'circle-stroke-color': '#ffffff',
        'circle-stroke-width': 2,
      },
    });
    map.addLayer({
      id: 'cyclone-label',
      type: 'symbol',
      source: 'cyclone-pos-src',
      layout: {
        visibility: cycloneVisibility,
        'text-field': ['get', 'label'],
        'text-size': 12,
        'text-offset': [0, 1.4],
        'text-anchor': 'top',
        'text-allow-overlap': true,
      },
      paint: {
        'text-color': isLight ? '#7f1d1d' : '#fecaca',
        'text-halo-color': isLight ? '#f8fafc' : '#05080f',
        'text-halo-width': 1.8,
      },
    });
  } else {
    if (appliedData['cyclones'] !== tropicalCyclones) {
      const fc = cyclonesToFeatureCollections(cycloneList);
      (map.getSource('cyclone-cones-src') as GeoJSONSource).setData(fc.cones);
      (map.getSource('cyclone-tracks-src') as GeoJSONSource).setData(fc.tracks);
      (map.getSource('cyclone-pos-src') as GeoJSONSource).setData(fc.positions);
      appliedData['cyclones'] = tropicalCyclones;
    }
    for (const id of ['cyclone-cone-fill', 'cyclone-cone-line', 'cyclone-track', 'cyclone-position', 'cyclone-label']) {
      if (map.getLayer(id)) map.setLayoutProperty(id, 'visibility', cycloneVisibility);
    }
  }
}

export function syncVietnamSovereigntyAndCableMapLayers(params: {
  map: maplibregl.Map;
  isLight: boolean;
  cablesVisible: boolean;
  vietnamZones: VietnamArchipelagoZone[];
  vietnamSeaLabels: VietnamSeaLabel[];
  cables: GeoLineFeature[];
  individualIslands: GeoPointFeature[];
  archipelagoAnchors: GeoPointFeature[];
  appliedData: Record<string, unknown>;
  upsertPointSource: (id: string, pts: GeoPointFeature[]) => boolean;
}): void {
  const {
    map,
    isLight,
    cablesVisible,
    vietnamZones,
    vietnamSeaLabels,
    cables,
    individualIslands,
    archipelagoAnchors,
    appliedData,
    upsertPointSource,
  } = params;

  // 2. Permanent Vietnam Maritime Sovereignty Zones & Cartography (Hoàng Sa, Trường Sa, Biển Đông)
  const existingVnZones = map.getSource('vn-zones-src') as GeoJSONSource | undefined;
  if (!existingVnZones) {
    const vnZonesGeo = zonesToFeatureCollection(vietnamZones);
    map.addSource('vn-zones-src', { type: 'geojson', data: vnZonesGeo });
    appliedData['vn-zones-src'] = vietnamZones;
    map.addLayer({
      id: 'vn-zones-fill',
      type: 'fill',
      source: 'vn-zones-src',
      paint: {
        'fill-color': isLight ? '#dc2626' : '#f59e0b',
        'fill-opacity': isLight ? 0.06 : 0.05,
      },
    });
    map.addLayer({
      id: 'vn-zones-outline',
      type: 'line',
      source: 'vn-zones-src',
      paint: {
        'line-color': isLight ? '#dc2626' : '#fbbf24',
        'line-width': ['interpolate', ['linear'], ['zoom'], 2, 1.0, 5, 1.55, 9, 2.1],
        'line-opacity': isLight ? 0.65 : 0.68,
        'line-dasharray': [3, 2],
      },
    });
  } else if (appliedData['vn-zones-src'] !== vietnamZones) {
    existingVnZones.setData(zonesToFeatureCollection(vietnamZones));
    appliedData['vn-zones-src'] = vietnamZones;
  }

  const existingVnSea = map.getSource('vn-sea-src') as GeoJSONSource | undefined;
  if (!existingVnSea) {
    const vnSeaGeo = seaLabelsToFeatureCollection(vietnamSeaLabels);
    map.addSource('vn-sea-src', { type: 'geojson', data: vnSeaGeo });
    appliedData['vn-sea-src'] = vietnamSeaLabels;
    map.addLayer({
      id: 'vn-sea-label',
      type: 'symbol',
      source: 'vn-sea-src',
      filter: ['>=', ['zoom'], ['get', 'minZoom']],
      layout: {
        'text-field': ['get', 'name'],
        'text-size': ['interpolate', ['linear'], ['zoom'], 2.4, 10.5, 5, 14.5, 8, 18],
        'text-letter-spacing': 0.28,
        'text-allow-overlap': true,
      },
      paint: {
        'text-color': isLight ? '#0369a1' : '#38bdf8',
        'text-halo-color': isLight ? '#f8fafc' : '#05080f',
        'text-halo-width': 1.9,
        'text-opacity': 0.88,
      },
    });
  } else if (appliedData['vn-sea-src'] !== vietnamSeaLabels) {
    existingVnSea.setData(seaLabelsToFeatureCollection(vietnamSeaLabels));
    appliedData['vn-sea-src'] = vietnamSeaLabels;
  }

  // 3. Submarine Cables
  const existingCables = map.getSource('cables-src') as GeoJSONSource | undefined;
  if (!existingCables) {
    const cablesGeo = cablesToFeatureCollection(cables);
    map.addSource('cables-src', { type: 'geojson', data: cablesGeo });
    appliedData['cables-src'] = cables;
    map.addLayer({
      id: 'cables-line-layer',
      type: 'line',
      source: 'cables-src',
      layout: {
        'line-cap': 'round',
        'line-join': 'round',
        visibility: cablesVisible ? 'visible' : 'none',
      },
      paint: {
        'line-color': ['case', ['==', ['get', 'vietnamConnected'], 1], '#2dd4bf', '#0284c7'],
        'line-width': ['case', ['==', ['get', 'vietnamConnected'], 1], 2.1, 1.25],
        'line-opacity': ['case', ['==', ['get', 'vietnamConnected'], 1], 0.85, 0.48],
        'line-dasharray': [2, 1.5],
      },
    });
    map.addLayer({
      id: 'cables-hit-layer',
      type: 'line',
      source: 'cables-src',
      layout: {
        visibility: cablesVisible ? 'visible' : 'none',
      },
      paint: {
        'line-color': '#000000',
        'line-width': 10,
        'line-opacity': 0.01,
      },
    });
  } else {
    if (appliedData['cables-src'] !== cables) {
      existingCables.setData(cablesToFeatureCollection(cables));
      appliedData['cables-src'] = cables;
    }
    const vis = cablesVisible ? 'visible' : 'none';
    if (map.getLayer('cables-line-layer')) map.setLayoutProperty('cables-line-layer', 'visibility', vis);
    if (map.getLayer('cables-hit-layer')) map.setLayoutProperty('cables-hit-layer', 'visibility', vis);
  }

  // 3b. Vietnam Sovereignty Archipelago Anchors & Individual Islands
  if (upsertPointSource('vn-islands-src', individualIslands)) {
    map.addLayer({
      id: 'vn-islands-circle',
      type: 'circle',
      source: 'vn-islands-src',
      minzoom: 4.1,
      paint: {
        'circle-radius': ['interpolate', ['linear'], ['zoom'], 4.1, 3.3, 6.5, 5.0, 9.5, 6.8],
        'circle-color': '#da251d',
        'circle-stroke-width': 1.8,
        'circle-stroke-color': '#ffcd00',
        'circle-opacity': 0.95,
      },
    });
    map.addLayer({
      id: 'vn-islands-label',
      type: 'symbol',
      source: 'vn-islands-src',
      minzoom: 4.8,
      layout: {
        'text-field': ['get', 'shortLabel'],
        'text-size': ['interpolate', ['linear'], ['zoom'], 4.8, 9.5, 7, 11.2, 10, 13],
        'text-offset': [0, 0.95],
        'text-anchor': 'top',
      },
      paint: {
        'text-color': isLight ? '#991b1b' : '#fef08a',
        'text-halo-color': isLight ? '#ffffff' : '#05080f',
        'text-halo-width': 1.6,
      },
    });
  }

  if (upsertPointSource('vn-archipelago-src', archipelagoAnchors)) {
    map.addLayer({
      id: 'vn-archipelago-symbol',
      type: 'symbol',
      source: 'vn-archipelago-src',
      minzoom: 2.0,
      layout: {
        'icon-image': 'vn-star-badge',
        'icon-size': ['interpolate', ['linear'], ['zoom'], 2, 0.55, 5, 0.78, 8, 0.92],
        'icon-allow-overlap': true,
        'text-field': ['concat', ['get', 'shortLabel'], '\n(VIỆT NAM)'],
        'text-size': ['interpolate', ['linear'], ['zoom'], 2.2, 9.5, 4.8, 12, 8, 14],
        'text-offset': [0, 1.15],
        'text-anchor': 'top',
        'text-allow-overlap': true,
      },
      paint: {
        'text-color': isLight ? '#b91c1c' : '#fde047',
        'text-halo-color': isLight ? '#ffffff' : '#05080f',
        'text-halo-width': 2.0,
      },
    });
  }
}
