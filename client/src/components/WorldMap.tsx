import { memo, useEffect, useMemo, useRef } from 'react';
import maplibregl from 'maplibre-gl';
import type { GeoJSONSource } from 'maplibre-gl';
import {
  type CyberAttackArc,
  advanceCyberArcPackets,
} from '@shared/cyber-arcs';
import { advanceDeadReckoning } from '@shared/dead-reckoning';
import { sanitizeSeaSovereigntyText } from '@shared/sea-sovereignty-text';
import type {
  BasemapTheme,
  GeoLineFeature,
  GeoPointFeature,
  InspectableFeature,
  MapLayerId,
  OrbitalSatelliteSnapshot,
  TropicalCycloneSnapshot,
  VietnamArchipelagoZone,
  VietnamEnvSnapshot,
  VietnamSeaLabel,
  WeatherRadarSnapshot,
  WeatherSatelliteSnapshot,
} from '@shared/types';

import type { CameraTarget } from '../hooks/useMonitorData';

import {
  CARTO_STYLE_URLS,
  JET_PALETTE,
  VESSEL_PALETTE,
  createJetSprite,
  createVesselSprite,
  createVietnamStarSprite,
  cyberPacketsToFeatureCollection,
  pointsToFeatureCollection,
} from './map/map-utils';
import {
  syncCyberAndGpsMapLayers,
  syncOrbitalMapLayers,
  tickOrbitalPositions,
} from './map/orbital-and-cyber-layers';
import {
  syncKineticAndNaturalMapLayers,
  syncStrategicInfrastructureMapLayers,
} from './map/strategic-and-kinetic-layers';
import {
  syncVietnamSovereigntyAndCableMapLayers,
  syncWeatherAndCycloneMapLayers,
  vietnamWeatherStationsToFeatures,
} from './map/weather-and-sovereignty-layers';

type TacticalRulerModule = typeof import('./map/tactical-ruler-layers');
let cachedRulerLayersMod: TacticalRulerModule | null = null;
function loadRulerLayersModule(): Promise<TacticalRulerModule> {
  if (cachedRulerLayersMod) return Promise.resolve(cachedRulerLayersMod);
  return import('./map/tactical-ruler-layers').then((m) => {
    cachedRulerLayersMod = m;
    return m;
  });
}
import type { GeodesicWaypoint, StrategicRangeAnchor } from '@shared/geodesic';

export interface WorldMapProps {
  isGlobe: boolean;
  basemap: BasemapTheme;
  activeLayers: Record<MapLayerId, boolean>;
  radarOpacity: number;
  weatherRadar: WeatherRadarSnapshot | null;
  tropicalCyclones: TropicalCycloneSnapshot | null;
  weatherSatellite: WeatherSatelliteSnapshot | null;
  orbitalSatellites: OrbitalSatelliteSnapshot | null;
  military: GeoPointFeature[];
  vessels: GeoPointFeature[];
  cyberThreats: GeoPointFeature[];
  cyberArcs: CyberAttackArc[];
  gpsOutages: GeoPointFeature[];
  militaryAnchorMs: number;
  vesselsAnchorMs: number;
  deadReckoning: boolean;
  earthquakes: GeoPointFeature[];
  natural: GeoPointFeature[];
  geopolitics: GeoPointFeature[];
  militaryBases: GeoPointFeature[];
  aiDatacenters: GeoPointFeature[];
  chokepoints: GeoPointFeature[];
  nuclear: GeoPointFeature[];
  financeCenters: GeoPointFeature[];
  cables: GeoLineFeature[];
  vietnamSovereignty: GeoPointFeature[];
  vietnamZones: VietnamArchipelagoZone[];
  vietnamSeaLabels: VietnamSeaLabel[];
  vietnamEnv?: VietnamEnvSnapshot | null;
  showWeatherStations?: boolean;
  spotProbeEnabled?: boolean;
  spotWeatherPin?: { lat: number; lon: number; label?: string } | null;
  rulerActive?: boolean;
  rulerWaypoints?: readonly GeodesicWaypoint[];
  rangeAnchor?: StrategicRangeAnchor | null;
  cameraTarget: CameraTarget | null;
  onSelectFeature: (item: InspectableFeature) => void;
  onPickSpotWeather?: (lat: number, lon: number) => void;
  onAddRulerWaypoint?: (wp: GeodesicWaypoint) => void;
}

const CLICKABLE_LAYERS = [
  'military-layer',
  'vessels-layer',
  'weather-stations-circle',
  'weather-stations-label',
  'orbits-circle',
  'orbits-label',
  'cyber-circle',
  'gps-outages-circle',
  'vn-archipelago-symbol',
  'vn-islands-circle',
  'vn-islands-label',
  'earthquakes-circle',
  'natural-circle',
  'geopolitics-circle',
  'milbases-circle',
  'aidc-circle',
  'chokepoints-circle',
  'nuclear-circle',
  'finance-circle',
  'cables-hit-layer',
] as const;

export const WorldMap = memo(function WorldMap({
  isGlobe,
  basemap,
  activeLayers,
  radarOpacity,
  weatherRadar,
  tropicalCyclones,
  weatherSatellite,
  orbitalSatellites,
  military,
  vessels,
  cyberThreats,
  cyberArcs,
  gpsOutages,
  militaryAnchorMs,
  vesselsAnchorMs,
  deadReckoning,
  earthquakes,
  natural,
  geopolitics,
  militaryBases,
  aiDatacenters,
  chokepoints,
  nuclear,
  financeCenters,
  cables,
  vietnamSovereignty,
  vietnamZones,
  vietnamSeaLabels,
  vietnamEnv = null,
  showWeatherStations = true,
  spotProbeEnabled = true,
  spotWeatherPin = null,
  rulerActive = false,
  rulerWaypoints = [],
  rangeAnchor = null,
  cameraTarget,
  onSelectFeature,
  onPickSpotWeather,
  onAddRulerWaypoint,
}: WorldMapProps) {
  const containerRef = useRef<HTMLDivElement | null>(null);
  const mapRef = useRef<maplibregl.Map | null>(null);
  const popupRef = useRef<maplibregl.Popup | null>(null);
  const appliedRadarPathRef = useRef<string | null>(null);
  const appliedSatelliteRef = useRef<string | null>(null);
  const appliedDataRef = useRef<Record<string, unknown>>({});
  const movingDataRef = useRef<Partial<Record<'military' | 'vessels', {
    input: GeoPointFeature[];
    anchor: number;
    enabled: boolean;
    points: GeoPointFeature[];
  }>>>({});
  const currentBasemapRef = useRef<BasemapTheme>(basemap);
  const archipelagoAnchors = useMemo(() => vietnamSovereignty.filter((f) => f.category === 'archipelago'), [vietnamSovereignty]);
  const individualIslands = useMemo(() => vietnamSovereignty.filter((f) => f.category !== 'archipelago'), [vietnamSovereignty]);
  const weatherStationFeatures = useMemo(
    () => (vietnamEnv?.locations ? vietnamWeatherStationsToFeatures(vietnamEnv.locations, vietnamEnv.updatedAt) : []),
    [vietnamEnv?.locations, vietnamEnv?.updatedAt],
  );

  const pointLookupRef = useRef<Map<string, GeoPointFeature>>(new Map());
  const cableLookupRef = useRef<Map<string, GeoLineFeature>>(new Map());
  const latestPropsRef = useRef({
    isGlobe,
    basemap,
    activeLayers,
    radarOpacity,
    weatherRadar,
    tropicalCyclones,
    weatherSatellite,
    orbitalSatellites,
    military,
    vessels,
    cyberThreats,
    cyberArcs,
    gpsOutages,
    militaryAnchorMs,
    vesselsAnchorMs,
    deadReckoning,
    earthquakes,
    natural,
    geopolitics,
    militaryBases,
    aiDatacenters,
    chokepoints,
    nuclear,
    financeCenters,
    cables,
    vietnamSovereignty,
    archipelagoAnchors,
    individualIslands,
    vietnamZones,
    vietnamSeaLabels,
    weatherStationFeatures,
    showWeatherStations,
    spotProbeEnabled,
    spotWeatherPin,
    rulerActive,
    rulerWaypoints,
    rangeAnchor,
    onPickSpotWeather,
    onAddRulerWaypoint,
  });

  latestPropsRef.current = {
    isGlobe,
    basemap,
    activeLayers,
    radarOpacity,
    weatherRadar,
    tropicalCyclones,
    weatherSatellite,
    orbitalSatellites,
    military,
    vessels,
    cyberThreats,
    cyberArcs,
    gpsOutages,
    militaryAnchorMs,
    vesselsAnchorMs,
    deadReckoning,
    earthquakes,
    natural,
    geopolitics,
    militaryBases,
    aiDatacenters,
    chokepoints,
    nuclear,
    financeCenters,
    cables,
    vietnamSovereignty,
    archipelagoAnchors,
    individualIslands,
    vietnamZones,
    vietnamSeaLabels,
    weatherStationFeatures,
    showWeatherStations,
    spotProbeEnabled,
    spotWeatherPin,
    rulerActive,
    rulerWaypoints,
    rangeAnchor,
    onPickSpotWeather,
    onAddRulerWaypoint,
  };

  useEffect(() => {
    const ptMap = new Map<string, GeoPointFeature>();
    for (const list of [
      vietnamSovereignty,
      weatherStationFeatures,
      military,
      vessels,
      cyberThreats,
      gpsOutages,
      earthquakes,
      natural,
      geopolitics,
      militaryBases,
      aiDatacenters,
      chokepoints,
      nuclear,
      financeCenters,
    ]) {
      for (const item of list) ptMap.set(item.id, item);
    }
    pointLookupRef.current = ptMap;

    const cbMap = new Map<string, GeoLineFeature>();
    for (const cb of cables) cbMap.set(cb.id, cb);
    cableLookupRef.current = cbMap;
  }, [
    vietnamSovereignty,
    military,
    vessels,
    cyberThreats,
    gpsOutages,
    earthquakes,
    natural,
    geopolitics,
    militaryBases,
    aiDatacenters,
    chokepoints,
    nuclear,
    financeCenters,
    cables,
    weatherStationFeatures,
  ]);

  const ensureLayersAndData = (map: maplibregl.Map) => {
    if (!map.isStyleLoaded()) return;
    const state = latestPropsRef.current;
    const isLight = state.basemap !== 'dark-matter';

    try {
      const projection = state.isGlobe ? 'globe' : 'mercator';
      if (map.getProjection()?.type !== projection) map.setProjection({ type: projection });
    } catch {
      // Safe fallback
    }

    // Dark Matter ships black land on a grey sea; repaint so land is lighter than water.
    if (!isLight) {
      for (const id of ['background', 'landcover', 'park_national_park', 'park_nature_reserve', 'landuse', 'water']) {
        if (!map.getLayer(id)) continue;
        const prop = id === 'background' ? 'background-color' : 'fill-color';
        map.setPaintProperty(id, prop, id === 'water' ? '#0b111d' : '#222c3f');
      }
    }

    for (const [iconName, color] of Object.entries(JET_PALETTE)) {
      if (!map.hasImage(iconName)) {
        map.addImage(iconName, createJetSprite(color), { pixelRatio: 2 });
      }
    }
    for (const [iconName, color] of Object.entries(VESSEL_PALETTE)) {
      if (!map.hasImage(iconName)) {
        map.addImage(iconName, createVesselSprite(color), { pixelRatio: 2 });
      }
    }
    if (!map.hasImage('vn-star-badge')) {
      map.addImage('vn-star-badge', createVietnamStarSprite(), { pixelRatio: 2 });
    }

    const upsertPointSource = (id: string, pts: GeoPointFeature[]) => {
      const src = map.getSource(id) as GeoJSONSource | undefined;
      if (!src) {
        map.addSource(id, { type: 'geojson', data: pointsToFeatureCollection(pts) });
        appliedDataRef.current[id] = pts;
        return true;
      }
      if (appliedDataRef.current[id] !== pts) {
        src.setData(pointsToFeatureCollection(pts));
        appliedDataRef.current[id] = pts;
      }
      return false;
    };

    const movingPoints = (id: 'military' | 'vessels', input: GeoPointFeature[], anchor: number, maxAge: number) => {
      const cached = movingDataRef.current[id];
      if (map.getSource(`${id}-src`) && cached && cached.input === input && cached.anchor === anchor && cached.enabled === state.deadReckoning) {
        return cached.points;
      }
      const points = state.deadReckoning ? advanceDeadReckoning(input, Date.now(), maxAge) : input;
      movingDataRef.current[id] = { input, anchor, enabled: state.deadReckoning, points };
      return points;
    };

    syncWeatherAndCycloneMapLayers({
      map,
      isLight,
      activeLayers: state.activeLayers,
      radarOpacity: state.radarOpacity,
      weatherRadar: state.weatherRadar,
      weatherSatellite: state.weatherSatellite,
      tropicalCyclones: state.tropicalCyclones,
      weatherStationFeatures: state.weatherStationFeatures,
      showWeatherStations: state.showWeatherStations,
      spotWeatherPin: state.spotWeatherPin,
      appliedRadarPathRef,
      appliedSatelliteRef,
      appliedData: appliedDataRef.current,
    });

    syncVietnamSovereigntyAndCableMapLayers({
      map,
      isLight,
      cablesVisible: state.activeLayers.cables,
      vietnamZones: state.vietnamZones,
      vietnamSeaLabels: state.vietnamSeaLabels,
      cables: state.cables,
      individualIslands: state.individualIslands,
      archipelagoAnchors: state.archipelagoAnchors,
      appliedData: appliedDataRef.current,
      upsertPointSource,
    });

    syncStrategicInfrastructureMapLayers({
      map,
      isLight,
      activeLayers: state.activeLayers,
      chokepoints: state.chokepoints,
      financeCenters: state.financeCenters,
      nuclear: state.nuclear,
      militaryBases: state.militaryBases,
      aiDatacenters: state.aiDatacenters,
      upsertPointSource,
    });

    syncCyberAndGpsMapLayers({
      map,
      isLight,
      activeLayers: state.activeLayers,
      cyberArcs: state.cyberArcs,
      cyberThreats: state.cyberThreats,
      gpsOutages: state.gpsOutages,
      appliedData: appliedDataRef.current,
      upsertPointSource,
    });

    syncOrbitalMapLayers({
      map,
      isLight,
      enabled: state.activeLayers.orbits,
      orbitalSatellites: state.orbitalSatellites,
      pointLookup: pointLookupRef.current,
      appliedData: appliedDataRef.current,
    });

    syncKineticAndNaturalMapLayers({
      map,
      activeLayers: state.activeLayers,
      geopolitics: state.geopolitics,
      natural: state.natural,
      earthquakes: state.earthquakes,
      initialVessels: movingPoints('vessels', state.vessels, state.vesselsAnchorMs, 30),
      initialMilitary: movingPoints('military', state.military, state.militaryAnchorMs, 22),
      upsertPointSource,
    });

    const needsRulerSync =
      state.rulerWaypoints.length > 0 ||
      state.rangeAnchor !== null ||
      Boolean(map.getSource('tactical-ruler-pts-src')) ||
      Boolean(map.getSource('tactical-rings-src'));
    if (needsRulerSync) {
      if (cachedRulerLayersMod) {
        cachedRulerLayersMod.syncTacticalRulerAndRangeLayers({
          map,
          isLight,
          waypoints: state.rulerWaypoints,
          rangeAnchor: state.rangeAnchor,
          appliedData: appliedDataRef.current,
        });
      } else {
        void loadRulerLayersModule().then((mod) => {
          if (!mapRef.current || !map.isStyleLoaded()) return;
          mod.syncTacticalRulerAndRangeLayers({
            map,
            isLight: latestPropsRef.current.basemap !== 'dark-matter',
            waypoints: latestPropsRef.current.rulerWaypoints,
            rangeAnchor: latestPropsRef.current.rangeAnchor,
            appliedData: appliedDataRef.current,
          });
        });
      }
    }
  };

  useEffect(() => {
    if (!containerRef.current || mapRef.current) return;

    const map = new maplibregl.Map({
      container: containerRef.current,
      style: CARTO_STYLE_URLS[basemap],
      center: [109.5, 14.8],
      zoom: 4.5,
      attributionControl: { compact: true },
    });

    map.addControl(new maplibregl.NavigationControl({ visualizePitch: true }), 'bottom-right');

    const popup = new maplibregl.Popup({
      closeButton: false,
      closeOnClick: false,
      offset: 10,
      maxWidth: '280px',
    });
    popupRef.current = popup;

    map.on('style.load', () => {
      appliedRadarPathRef.current = null;
      appliedSatelliteRef.current = null;
      appliedDataRef.current = {};
      ensureLayersAndData(map);
    });

    let hoverRafId: number | null = null;
    map.on('mousemove', (e) => {
      if (map.isMoving() || hoverRafId !== null) return;
      const pt = e.point;
      const lngLat = e.lngLat;

      hoverRafId = requestAnimationFrame(() => {
        hoverRafId = null;
        if (map.isMoving()) return;
        const availableLayers = CLICKABLE_LAYERS.filter((id) => Boolean(map.getLayer(id)));
        if (availableLayers.length === 0) return;

        const rendered = map.queryRenderedFeatures(pt, { layers: [...availableLayers] });
        if (!rendered.length) {
          map.getCanvas().style.cursor = '';
          popup.remove();
          return;
        }

        map.getCanvas().style.cursor = 'pointer';
        const top = rendered[0];
        const title = sanitizeSeaSovereigntyText(String(top.properties?.title ?? ''));
        const subtitle = sanitizeSeaSovereigntyText(String(top.properties?.subtitle ?? ''));

        popup
          .setLngLat(lngLat)
          .setHTML(
            `<div style="font-size:12px;font-weight:600;line-height:1.3;">${title.replace(/</g, '&lt;')}</div>` +
              (subtitle
                ? `<div style="font-size: 11px;opacity:0.8;margin-top:2px;line-height:1.35;">${subtitle.slice(0, 110).replace(/</g, '&lt;')}</div>`
                : ''),
          )
          .addTo(map);
      });
    });

    map.on('click', (e) => {
      const availableLayers = CLICKABLE_LAYERS.filter((id) => Boolean(map.getLayer(id)));
      const rendered =
        availableLayers.length > 0
          ? map.queryRenderedFeatures(e.point, { layers: [...availableLayers] })
          : [];

      if (latestPropsRef.current.rulerActive && latestPropsRef.current.onAddRulerWaypoint) {
        const topHit = rendered[0];
        const hitId = topHit ? String(topHit.properties?.featureId ?? '') : '';
        const foundPt = hitId ? pointLookupRef.current.get(hitId) : undefined;
        if (foundPt) {
          const rawSpeed = Number(foundPt.meta.speedKt ?? foundPt.meta.sogKt ?? Number.NaN);
          latestPropsRef.current.onAddRulerWaypoint({
            lat: foundPt.lat,
            lon: foundPt.lon,
            label: String(foundPt.meta.shortName ?? foundPt.title).split('\n')[0].slice(0, 28),
            ...(Number.isFinite(rawSpeed) && rawSpeed > 0.5 ? { speedKt: rawSpeed } : {}),
          });
        } else {
          latestPropsRef.current.onAddRulerWaypoint({
            lat: Number(e.lngLat.lat.toFixed(4)),
            lon: Number(e.lngLat.lng.toFixed(4)),
          });
        }
        return;
      }

      if (!rendered.length) {
        if (latestPropsRef.current.activeLayers.weatherRadar && latestPropsRef.current.spotProbeEnabled) {
          latestPropsRef.current.onPickSpotWeather?.(e.lngLat.lat, e.lngLat.lng);
        }
        return;
      }

      const top = rendered[0];
      const featureId = String(top.properties?.featureId ?? '');
      if (!featureId) return;

      if (top.layer.id === 'cables-hit-layer') {
        const foundCable = cableLookupRef.current.get(featureId);
        if (foundCable) {
          onSelectFeature({ kind: 'cable', feature: foundCable });
        }
        return;
      }

      const foundPoint = pointLookupRef.current.get(featureId);
      if (foundPoint) {
        onSelectFeature({ kind: 'point', feature: foundPoint });
      }
    });

    mapRef.current = map;

    let resizeRaf: number | null = null;
    const resizeObserver =
      typeof ResizeObserver !== 'undefined'
        ? new ResizeObserver(() => {
            if (resizeRaf !== null) cancelAnimationFrame(resizeRaf);
            resizeRaf = requestAnimationFrame(() => {
              resizeRaf = null;
              map.resize();
            });
          })
        : null;
    if (resizeObserver && containerRef.current) {
      resizeObserver.observe(containerRef.current);
    }

    return () => {
      if (resizeRaf !== null) cancelAnimationFrame(resizeRaf);
      resizeObserver?.disconnect();
      popup.remove();
      map.remove();
      mapRef.current = null;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // Continuous Dead-Reckoning interpolation loop (auto-pauses when tab is hidden)
  useEffect(() => {
    if (!deadReckoning) return;
    let tickStep = 0;
    const timer = setInterval(() => {
      if (typeof document !== 'undefined' && document.hidden) return;
      if (
        typeof window !== 'undefined' &&
        typeof window.matchMedia === 'function' &&
        window.matchMedia('(prefers-reduced-motion: reduce)').matches
      ) {
        return;
      }
      const map = mapRef.current;
      if (!map || !map.isStyleLoaded() || map.isMoving()) return;
      const state = latestPropsRef.current;
      const now = Date.now();
      tickStep += 1;

      if (state.activeLayers.military && state.military.length > 0) {
        const milSrc = map.getSource('military-src') as GeoJSONSource | undefined;
        if (milSrc) {
          const advanced = advanceDeadReckoning(state.military, now, 36);
          milSrc.setData(pointsToFeatureCollection(advanced));
        }
      }

      // Vessels move slowly (~10-18 kn), so updating WebGL buffers every 3s saves 67% GPU upload cost
      if (tickStep % 2 === 0 && state.activeLayers.vessels && state.vessels.length > 0) {
        const vslSrc = map.getSource('vessels-src') as GeoJSONSource | undefined;
        if (vslSrc) {
          const advancedVessels = advanceDeadReckoning(state.vessels, now, 50);
          vslSrc.setData(pointsToFeatureCollection(advancedVessels));
        }
      }

      // Update cyber packets only when cyberArcs layer is explicitly toggled ON
      if (tickStep % 2 === 0 && state.activeLayers.cyberArcs && state.cyberArcs.length > 0) {
        const pktSrc = map.getSource('cyber-packets-src') as GeoJSONSource | undefined;
        if (pktSrc) {
          pktSrc.setData(cyberPacketsToFeatureCollection(advanceCyberArcPackets(state.cyberArcs, now)));
        }
      }

      // Propagate real-time SGP4 satellite positions every 3s when orbits layer is ON
      if (tickStep % 2 === 0 && state.activeLayers.orbits && state.orbitalSatellites) {
        tickOrbitalPositions(map, state.orbitalSatellites, pointLookupRef.current, now);
      }
    }, 1_500);

    return () => clearInterval(timer);
  }, [deadReckoning]);

  useEffect(() => {
    const map = mapRef.current;
    if (!map || currentBasemapRef.current === basemap) return;
    currentBasemapRef.current = basemap;
    appliedRadarPathRef.current = null;
    appliedSatelliteRef.current = null;
    appliedDataRef.current = {};
    map.setStyle(CARTO_STYLE_URLS[basemap]);
  }, [basemap]);

  useEffect(() => {
    const map = mapRef.current;
    if (!map) return;
    const sync = () => {
      if (map.isMoving()) {
        map.once('moveend', sync);
        return;
      }
      if (!map.isStyleLoaded()) {
        map.once('idle', sync);
        return;
      }
      ensureLayersAndData(map);
    };
    sync();
    return () => {
      map.off('moveend', sync);
      map.off('idle', sync);
    };
  }, [
    isGlobe,
    basemap,
    activeLayers,
    radarOpacity,
    weatherRadar,
    tropicalCyclones,
    weatherSatellite,
    orbitalSatellites,
    military,
    vessels,
    cyberThreats,
    cyberArcs,
    gpsOutages,
    militaryAnchorMs,
    vesselsAnchorMs,
    deadReckoning,
    earthquakes,
    natural,
    geopolitics,
    militaryBases,
    aiDatacenters,
    chokepoints,
    nuclear,
    financeCenters,
    cables,
    vietnamSovereignty,
    vietnamZones,
    vietnamSeaLabels,
    weatherStationFeatures,
    showWeatherStations,
    spotWeatherPin,
    rulerWaypoints,
    rangeAnchor,
  ]);

  useEffect(() => {
    const map = mapRef.current;
    if (!map || !cameraTarget) return;
    const reducedMotion =
      typeof window !== 'undefined' &&
      typeof window.matchMedia === 'function' &&
      window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    map.flyTo({
      center: [cameraTarget.lon, cameraTarget.lat],
      zoom: cameraTarget.zoom,
      duration: reducedMotion ? 0 : 1350,
      essential: true,
    });
  }, [cameraTarget]);

  return (
    <div
      ref={containerRef}
      role="region"
      aria-label="Bản đồ chiến thuật tương tác World Monitor"
      className="h-full w-full bg-[#070b12]"
    />
  );
});
