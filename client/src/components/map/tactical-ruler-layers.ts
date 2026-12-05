import type maplibregl from 'maplibre-gl';
import type { GeoJSONSource } from 'maplibre-gl';
import {
  type GeodesicWaypoint,
  type StrategicRangeAnchor,
  buildGeodesicCircleRing,
  destinationPoint,
  KM_PER_NAUTICAL_MILE,
  measureGeodesicPath,
} from '@shared/geodesic';

export function syncTacticalRulerAndRangeLayers(params: {
  map: maplibregl.Map;
  isLight: boolean;
  waypoints: readonly GeodesicWaypoint[];
  rangeAnchor: StrategicRangeAnchor | null;
  appliedData: Record<string, unknown>;
}): void {
  const { map, isLight, waypoints, rangeAnchor, appliedData } = params;
  const measurement = measureGeodesicPath(waypoints);

  // 1. Geodesic Range Rings (12 nm Territorial Sea & 200 nm EEZ / Radar Envelope)
  const ringsKey = rangeAnchor ? `${rangeAnchor.id}:${rangeAnchor.lat}:${rangeAnchor.lon}` : 'none';
  const ringsVisible = rangeAnchor ? 'visible' : 'none';
  const buildRingsData = () => {
    if (!rangeAnchor) {
      return {
        polygons: { type: 'FeatureCollection' as const, features: [] },
        labels: { type: 'FeatureCollection' as const, features: [] },
      };
    }
    const ring12 = buildGeodesicCircleRing(rangeAnchor.lat, rangeAnchor.lon, 12, 64);
    const ring200 = buildGeodesicCircleRing(rangeAnchor.lat, rangeAnchor.lon, 200, 96);
    const north12 = destinationPoint(rangeAnchor.lat, rangeAnchor.lon, 0, 12 * KM_PER_NAUTICAL_MILE);
    const north200 = destinationPoint(rangeAnchor.lat, rangeAnchor.lon, 0, 200 * KM_PER_NAUTICAL_MILE);

    return {
      polygons: {
        type: 'FeatureCollection' as const,
        features: [
          {
            type: 'Feature' as const,
            geometry: { type: 'Polygon' as const, coordinates: [ring200] },
            properties: { kind: 'eez200' },
          },
          {
            type: 'Feature' as const,
            geometry: { type: 'Polygon' as const, coordinates: [ring12] },
            properties: { kind: 'sea12' },
          },
        ],
      },
      labels: {
        type: 'FeatureCollection' as const,
        features: [
          {
            type: 'Feature' as const,
            geometry: { type: 'Point' as const, coordinates: north12 },
            properties: { label: `${rangeAnchor.name} · 12 nm (22 km)` },
          },
          {
            type: 'Feature' as const,
            geometry: { type: 'Point' as const, coordinates: north200 },
            properties: { label: `${rangeAnchor.name} · Vùng 200 nm EEZ (370 km)` },
          },
        ],
      },
    };
  };

  if (!map.getSource('tactical-rings-src')) {
    const data = buildRingsData();
    map.addSource('tactical-rings-src', { type: 'geojson', data: data.polygons });
    map.addSource('tactical-rings-label-src', { type: 'geojson', data: data.labels });
    appliedData['tactical-rings'] = ringsKey;

    map.addLayer({
      id: 'tactical-rings-fill',
      type: 'fill',
      source: 'tactical-rings-src',
      layout: { visibility: ringsVisible },
      paint: {
        'fill-color': ['match', ['get', 'kind'], 'sea12', '#22d3ee', '#f59e0b'],
        'fill-opacity': ['match', ['get', 'kind'], 'sea12', 0.08, 0.04],
      },
    });
    map.addLayer({
      id: 'tactical-rings-line',
      type: 'line',
      source: 'tactical-rings-src',
      layout: { visibility: ringsVisible },
      paint: {
        'line-color': ['match', ['get', 'kind'], 'sea12', '#22d3ee', '#fbbf24'],
        'line-width': ['match', ['get', 'kind'], 'sea12', 1.8, 1.5],
        'line-dasharray': [3, 2],
        'line-opacity': 0.85,
      },
    });
    map.addLayer({
      id: 'tactical-rings-label',
      type: 'symbol',
      source: 'tactical-rings-label-src',
      layout: {
        visibility: ringsVisible,
        'text-field': ['get', 'label'],
        'text-size': 11,
        'text-offset': [0, -0.6],
        'text-allow-overlap': true,
      },
      paint: {
        'text-color': isLight ? '#92400e' : '#fde68a',
        'text-halo-color': isLight ? '#f8fafc' : '#05080f',
        'text-halo-width': 1.9,
      },
    });
  } else {
    if (appliedData['tactical-rings'] !== ringsKey) {
      const data = buildRingsData();
      (map.getSource('tactical-rings-src') as GeoJSONSource).setData(data.polygons);
      (map.getSource('tactical-rings-label-src') as GeoJSONSource).setData(data.labels);
      appliedData['tactical-rings'] = ringsKey;
    }
    for (const id of ['tactical-rings-fill', 'tactical-rings-line', 'tactical-rings-label']) {
      if (map.getLayer(id)) map.setLayoutProperty(id, 'visibility', ringsVisible);
    }
  }

  // 2. Geodesic Ruler Great-Circle Lines, Waypoint Dots & Segment Distance Labels
  const rulerVisible = waypoints.length > 0 ? 'visible' : 'none';
  const buildRulerGeoJson = () => ({
    lines: {
      type: 'FeatureCollection' as const,
      features: measurement.legs.map((leg, i) => ({
        type: 'Feature' as const,
        geometry: { type: 'LineString' as const, coordinates: leg.arcCoords },
        properties: { idx: i },
      })),
    },
    points: {
      type: 'FeatureCollection' as const,
      features: waypoints.map((wp, i) => ({
        type: 'Feature' as const,
        geometry: { type: 'Point' as const, coordinates: [wp.lon, wp.lat] },
        properties: {
          idx: i + 1,
          label: wp.label ? `${i + 1}. ${wp.label}` : `Điểm ${i + 1}`,
        },
      })),
    },
    midLabels: {
      type: 'FeatureCollection' as const,
      features: measurement.legs.map((leg) => ({
        type: 'Feature' as const,
        geometry: { type: 'Point' as const, coordinates: leg.midpoint },
        properties: {
          label: `${leg.distanceNm} nm (${leg.distanceKm} km) · ${leg.bearingDeg}° ${leg.compassVi}`,
        },
      })),
    },
  });

  if (!map.getSource('tactical-ruler-pts-src')) {
    const geo = buildRulerGeoJson();
    map.addSource('tactical-ruler-line-src', { type: 'geojson', data: geo.lines });
    map.addSource('tactical-ruler-pts-src', { type: 'geojson', data: geo.points });
    map.addSource('tactical-ruler-mid-src', { type: 'geojson', data: geo.midLabels });
    appliedData['tactical-ruler'] = waypoints;

    map.addLayer({
      id: 'tactical-ruler-line',
      type: 'line',
      source: 'tactical-ruler-line-src',
      layout: { visibility: rulerVisible, 'line-cap': 'round', 'line-join': 'round' },
      paint: {
        'line-color': '#22d3ee',
        'line-width': 2.5,
        'line-dasharray': [2, 1.5],
      },
    });
    map.addLayer({
      id: 'tactical-ruler-pts',
      type: 'circle',
      source: 'tactical-ruler-pts-src',
      layout: { visibility: rulerVisible },
      paint: {
        'circle-radius': 5.5,
        'circle-color': '#22d3ee',
        'circle-stroke-color': '#ffffff',
        'circle-stroke-width': 2,
      },
    });
    map.addLayer({
      id: 'tactical-ruler-pts-label',
      type: 'symbol',
      source: 'tactical-ruler-pts-src',
      layout: {
        visibility: rulerVisible,
        'text-field': ['get', 'label'],
        'text-size': 11,
        'text-offset': [0, 1.1],
        'text-anchor': 'top',
        'text-allow-overlap': true,
      },
      paint: {
        'text-color': isLight ? '#0f172a' : '#e0f2fe',
        'text-halo-color': isLight ? '#f8fafc' : '#05080f',
        'text-halo-width': 2,
      },
    });
    map.addLayer({
      id: 'tactical-ruler-mid-label',
      type: 'symbol',
      source: 'tactical-ruler-mid-src',
      layout: {
        visibility: rulerVisible,
        'text-field': ['get', 'label'],
        'text-size': 11.5,
        'text-offset': [0, -0.8],
        'text-allow-overlap': true,
      },
      paint: {
        'text-color': isLight ? '#0e7490' : '#67e8f9',
        'text-halo-color': isLight ? '#f8fafc' : '#05080f',
        'text-halo-width': 2.2,
      },
    });
  } else {
    if (appliedData['tactical-ruler'] !== waypoints) {
      const geo = buildRulerGeoJson();
      (map.getSource('tactical-ruler-line-src') as GeoJSONSource).setData(geo.lines);
      (map.getSource('tactical-ruler-pts-src') as GeoJSONSource).setData(geo.points);
      (map.getSource('tactical-ruler-mid-src') as GeoJSONSource).setData(geo.midLabels);
      appliedData['tactical-ruler'] = waypoints;
    }
    for (const id of [
      'tactical-ruler-line',
      'tactical-ruler-pts',
      'tactical-ruler-pts-label',
      'tactical-ruler-mid-label',
    ]) {
      if (map.getLayer(id)) map.setLayoutProperty(id, 'visibility', rulerVisible);
    }
  }
}
