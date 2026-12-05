import type maplibregl from 'maplibre-gl';
import type { GeoPointFeature, MapLayerId } from '@shared/types';

export function syncStrategicInfrastructureMapLayers(params: {
  map: maplibregl.Map;
  isLight: boolean;
  activeLayers: Record<MapLayerId, boolean>;
  chokepoints: GeoPointFeature[];
  financeCenters: GeoPointFeature[];
  nuclear: GeoPointFeature[];
  militaryBases: GeoPointFeature[];
  aiDatacenters: GeoPointFeature[];
  upsertPointSource: (id: string, pts: GeoPointFeature[]) => boolean;
}): void {
  const {
    map,
    isLight,
    activeLayers,
    chokepoints,
    financeCenters,
    nuclear,
    militaryBases,
    aiDatacenters,
    upsertPointSource,
  } = params;

  // 4. Chokepoints
  if (upsertPointSource('chokepoints-src', chokepoints)) {
    map.addLayer({
      id: 'chokepoints-circle',
      type: 'circle',
      source: 'chokepoints-src',
      paint: {
        'circle-radius': 6.5,
        'circle-color': '#0ea5e9',
        'circle-stroke-width': 2,
        'circle-stroke-color': '#bae6fd',
        'circle-opacity': 0.9,
      },
    });
    map.addLayer({
      id: 'chokepoints-label',
      type: 'symbol',
      source: 'chokepoints-src',
      minzoom: 2.2,
      layout: {
        'text-field': ['get', 'shortLabel'],
        'text-size': 10.5,
        'text-offset': [0, 1.15],
        'text-anchor': 'top',
      },
      paint: {
        'text-color': isLight ? '#075985' : '#7dd3fc',
        'text-halo-color': isLight ? '#ffffff' : '#05080f',
        'text-halo-width': 1.4,
      },
    });
  }
  const chokeVis = activeLayers.chokepoints ? 'visible' : 'none';
  if (map.getLayer('chokepoints-circle')) map.setLayoutProperty('chokepoints-circle', 'visibility', chokeVis);
  if (map.getLayer('chokepoints-label')) map.setLayoutProperty('chokepoints-label', 'visibility', chokeVis);

  // 5. Finance Centers
  if (upsertPointSource('finance-src', financeCenters)) {
    map.addLayer({
      id: 'finance-circle',
      type: 'circle',
      source: 'finance-src',
      paint: {
        'circle-radius': ['case', ['==', ['get', 'isVietnam'], 1], 7, 4.8],
        'circle-color': ['case', ['==', ['get', 'isVietnam'], 1], '#10b981', '#34d399'],
        'circle-stroke-width': ['case', ['==', ['get', 'isVietnam'], 1], 2.2, 1.2],
        'circle-stroke-color': ['case', ['==', ['get', 'isVietnam'], 1], '#fef08a', '#052e16'],
      },
    });
    map.addLayer({
      id: 'finance-label',
      type: 'symbol',
      source: 'finance-src',
      minzoom: 3.2,
      layout: {
        'text-field': ['get', 'shortLabel'],
        'text-size': 10,
        'text-offset': [0, 1.05],
        'text-anchor': 'top',
      },
      paint: {
        'text-color': isLight ? '#065f46' : '#6ee7b7',
        'text-halo-color': isLight ? '#ffffff' : '#05080f',
        'text-halo-width': 1.3,
      },
    });
  }
  const finVis = activeLayers.financeCenters ? 'visible' : 'none';
  if (map.getLayer('finance-circle')) map.setLayoutProperty('finance-circle', 'visibility', finVis);
  if (map.getLayer('finance-label')) map.setLayoutProperty('finance-label', 'visibility', finVis);

  // 6. Nuclear Sites
  if (upsertPointSource('nuclear-src', nuclear)) {
    map.addLayer({
      id: 'nuclear-circle',
      type: 'circle',
      source: 'nuclear-src',
      paint: {
        'circle-radius': ['match', ['get', 'severity'], 'critical', 7.5, 'high', 6, 4.8],
        'circle-color': ['match', ['get', 'severity'], 'critical', '#ef4444', 'high', '#eab308', '#fde047'],
        'circle-stroke-width': 1.8,
        'circle-stroke-color': '#090d16',
        'circle-opacity': 0.9,
      },
    });
  }
  if (map.getLayer('nuclear-circle')) {
    map.setLayoutProperty('nuclear-circle', 'visibility', activeLayers.nuclear ? 'visible' : 'none');
  }

  // 6b. Military Bases & Orbital Spaceports
  if (upsertPointSource('milbases-src', militaryBases)) {
    map.addLayer({
      id: 'milbases-circle',
      type: 'circle',
      source: 'milbases-src',
      paint: {
        'circle-radius': ['case', ['==', ['get', 'isVietnam'], 1], 7, 5.2],
        'circle-color': [
          'match',
          ['get', 'category'],
          'spaceport',
          '#38bdf8',
          '#6366f1',
        ],
        'circle-stroke-width': 1.8,
        'circle-stroke-color': ['case', ['==', ['get', 'isVietnam'], 1], '#fde047', '#e0e7ff'],
        'circle-opacity': 0.9,
      },
    });
    map.addLayer({
      id: 'milbases-label',
      type: 'symbol',
      source: 'milbases-src',
      minzoom: 3.6,
      layout: {
        'text-field': ['get', 'shortLabel'],
        'text-size': 9.8,
        'text-offset': [0, 1.05],
        'text-anchor': 'top',
      },
      paint: {
        'text-color': isLight ? '#3730a3' : '#a5b4fc',
        'text-halo-color': isLight ? '#ffffff' : '#05080f',
        'text-halo-width': 1.4,
      },
    });
  }
  const baseVis = activeLayers.militaryBases ? 'visible' : 'none';
  if (map.getLayer('milbases-circle')) map.setLayoutProperty('milbases-circle', 'visibility', baseVis);
  if (map.getLayer('milbases-label')) map.setLayoutProperty('milbases-label', 'visibility', baseVis);

  // 6c. AI Superclusters, Semiconductor Fabs & Critical Minerals
  if (upsertPointSource('aidc-src', aiDatacenters)) {
    map.addLayer({
      id: 'aidc-circle',
      type: 'circle',
      source: 'aidc-src',
      paint: {
        'circle-radius': ['case', ['==', ['get', 'isVietnam'], 1], 6.8, 5.4],
        'circle-color': [
          'match',
          ['get', 'category'],
          'semiconductor_fab',
          '#a855f7',
          'critical_mineral',
          '#14b8a6',
          '#8b5cf6',
        ],
        'circle-stroke-width': 1.8,
        'circle-stroke-color': ['case', ['==', ['get', 'isVietnam'], 1], '#fde047', '#f3e8ff'],
        'circle-opacity': 0.92,
      },
    });
    map.addLayer({
      id: 'aidc-label',
      type: 'symbol',
      source: 'aidc-src',
      minzoom: 3.4,
      layout: {
        'text-field': ['get', 'shortLabel'],
        'text-size': 9.8,
        'text-offset': [0, 1.05],
        'text-anchor': 'top',
      },
      paint: {
        'text-color': isLight ? '#6b21a8' : '#d8b4fe',
        'text-halo-color': isLight ? '#ffffff' : '#05080f',
        'text-halo-width': 1.4,
      },
    });
  }
  const aidcVis = activeLayers.aiDatacenters ? 'visible' : 'none';
  if (map.getLayer('aidc-circle')) map.setLayoutProperty('aidc-circle', 'visibility', aidcVis);
  if (map.getLayer('aidc-label')) map.setLayoutProperty('aidc-label', 'visibility', aidcVis);
}

export function syncKineticAndNaturalMapLayers(params: {
  map: maplibregl.Map;
  activeLayers: Record<MapLayerId, boolean>;
  geopolitics: GeoPointFeature[];
  natural: GeoPointFeature[];
  earthquakes: GeoPointFeature[];
  initialVessels: GeoPointFeature[];
  initialMilitary: GeoPointFeature[];
  upsertPointSource: (id: string, pts: GeoPointFeature[]) => boolean;
}): void {
  const {
    map,
    activeLayers,
    geopolitics,
    natural,
    earthquakes,
    initialVessels,
    initialMilitary,
    upsertPointSource,
  } = params;

  // 7. Geopolitics GDELT
  if (upsertPointSource('geopolitics-src', geopolitics)) {
    map.addLayer({
      id: 'geopolitics-circle',
      type: 'circle',
      source: 'geopolitics-src',
      paint: {
        'circle-radius': ['interpolate', ['linear'], ['get', 'magnitude'], 1, 4.5, 30, 9.5],
        'circle-color': ['match', ['get', 'severity'], 'critical', '#f97316', 'high', '#fb923c', '#fdba74'],
        'circle-opacity': 0.76,
        'circle-stroke-width': 1.2,
        'circle-stroke-color': '#431407',
      },
    });
  }
  if (map.getLayer('geopolitics-circle')) {
    map.setLayoutProperty('geopolitics-circle', 'visibility', activeLayers.geopolitics ? 'visible' : 'none');
  }

  // 8. Natural Events
  if (upsertPointSource('natural-src', natural)) {
    map.addLayer({
      id: 'natural-circle',
      type: 'circle',
      source: 'natural-src',
      paint: {
        'circle-radius': ['match', ['get', 'severity'], 'critical', 8.5, 'high', 6.8, 5.2],
        'circle-color': ['match', ['get', 'severity'], 'critical', '#ec4899', 'high', '#f59e0b', '#a855f7'],
        'circle-stroke-width': 1.8,
        'circle-stroke-color': '#ffffff',
        'circle-opacity': 0.88,
      },
    });
  }
  if (map.getLayer('natural-circle')) {
    map.setLayoutProperty('natural-circle', 'visibility', activeLayers.natural ? 'visible' : 'none');
  }

  // 9. Earthquakes
  if (upsertPointSource('earthquakes-src', earthquakes)) {
    map.addLayer({
      id: 'earthquakes-halo',
      type: 'circle',
      source: 'earthquakes-src',
      paint: {
        'circle-radius': ['interpolate', ['linear'], ['get', 'magnitude'], 2.5, 6, 5.0, 14, 7.0, 26],
        'circle-color': ['match', ['get', 'severity'], 'critical', '#f43f5e', 'high', '#fb7185', '#f97316'],
        'circle-opacity': 0.22,
      },
    });
    map.addLayer({
      id: 'earthquakes-circle',
      type: 'circle',
      source: 'earthquakes-src',
      paint: {
        'circle-radius': ['interpolate', ['linear'], ['get', 'magnitude'], 2.5, 3.5, 5.0, 7.5, 7.0, 13],
        'circle-color': [
          'match',
          ['get', 'severity'],
          'critical',
          '#e11d48',
          'high',
          '#f43f5e',
          'medium',
          '#fb923c',
          '#fbbf24',
        ],
        'circle-stroke-width': 1.4,
        'circle-stroke-color': '#fff1f2',
        'circle-opacity': 0.92,
      },
    });
  }
  const eqVis = activeLayers.earthquakes ? 'visible' : 'none';
  if (map.getLayer('earthquakes-halo')) map.setLayoutProperty('earthquakes-halo', 'visibility', eqVis);
  if (map.getLayer('earthquakes-circle')) map.setLayoutProperty('earthquakes-circle', 'visibility', eqVis);

  // 10. Maritime AIS Live Vessels
  if (upsertPointSource('vessels-src', initialVessels)) {
    map.addLayer({
      id: 'vessels-layer',
      type: 'symbol',
      source: 'vessels-src',
      layout: {
        'icon-image': [
          'match',
          ['get', 'category'],
          'naval_patrol',
          'ship-naval',
          'tanker',
          'ship-tanker',
          'cargo',
          'ship-cargo',
          'ship-default',
        ],
        'icon-size': ['interpolate', ['linear'], ['zoom'], 1.5, 0.5, 5, 0.72, 9, 0.9],
        'icon-rotate': ['get', 'heading'],
        'icon-rotation-alignment': 'map',
        'icon-allow-overlap': true,
        'icon-ignore-placement': true,
      },
    });
  }
  if (map.getLayer('vessels-layer')) {
    map.setLayoutProperty('vessels-layer', 'visibility', activeLayers.vessels ? 'visible' : 'none');
  }

  // 11. Military Aircraft (Topmost directional tactical layer)
  if (upsertPointSource('military-src', initialMilitary)) {
    map.addLayer({
      id: 'military-layer',
      type: 'symbol',
      source: 'military-src',
      layout: {
        'icon-image': [
          'match',
          ['get', 'category'],
          'bomber',
          'jet-bomber',
          'vip',
          'jet-vip',
          'awacs',
          'jet-awacs',
          ['recon', 'drone', 'special_ops'],
          'jet-recon',
          'fighter',
          'jet-fighter',
          'tanker',
          'jet-tanker',
          'jet-default',
        ],
        'icon-size': ['interpolate', ['linear'], ['zoom'], 1.5, 0.55, 5, 0.78, 8, 0.95],
        'icon-rotate': ['get', 'heading'],
        'icon-rotation-alignment': 'map',
        'icon-allow-overlap': true,
        'icon-ignore-placement': true,
      },
    });
  }
  if (map.getLayer('military-layer')) {
    map.setLayoutProperty('military-layer', 'visibility', activeLayers.military ? 'visible' : 'none');
  }
}
