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
  VESSEL_PALETTE,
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
import { WindParticleOverlayController } from './map/wind-particle-overlay';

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
  vessels: GeoPointFeature[];
  cyberThreats: GeoPointFeature[];
  cyberArcs: CyberAttackArc[];
  gpsOutages: GeoPointFeature[];
  vesselsAnchorMs: number;
  deadReckoning: boolean;
  earthquakes: GeoPointFeature[];
  natural: GeoPointFeature[];
  geopolitics: GeoPointFeature[];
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
  showWindParticles?: boolean;
  showNightLights?: boolean;
  spotProbeEnabled?: boolean;
  spotWeatherPin?: { lat: number; lon: number; label?: string } | null;
  rulerActive?: boolean;
  rulerWaypoints?: readonly GeodesicWaypoint[];
  rangeAnchor?: StrategicRangeAnchor | null;
  cameraTarget: CameraTarget | null;
  /** Camera to open at when the map is (re)mounted, e.g. after leaving panel-only mode. */
  initialView?: { lat?: number; lon?: number; zoom?: number };
  onSelectFeature: (item: InspectableFeature) => void;
  onPickSpotWeather?: (lat: number, lon: number) => void;
  onAddRulerWaypoint?: (wp: GeodesicWaypoint) => void;
  onViewportMoveEnd?: (view: { lat: number; lon: number; zoom: number }) => void;
}

const CLICKABLE_LAYERS = [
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
  vessels,
  cyberThreats,
  cyberArcs,
  gpsOutages,
  vesselsAnchorMs,
  deadReckoning,
  earthquakes,
  natural,
  geopolitics,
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
  showWindParticles = false,
  showNightLights = false,
  spotProbeEnabled = true,
  spotWeatherPin = null,
  rulerActive = false,
  rulerWaypoints = [],
  rangeAnchor = null,
  cameraTarget,
  initialView,
  onSelectFeature,
  onPickSpotWeather,
  onAddRulerWaypoint,
  onViewportMoveEnd,
}: WorldMapProps) {
  const containerRef = useRef<HTMLDivElement | null>(null);
  const mapRef = useRef<maplibregl.Map | null>(null);
  const windOverlayRef = useRef<WindParticleOverlayController | null>(null);
  const popupRef = useRef<maplibregl.Popup | null>(null);
  const appliedRadarPathRef = useRef<string | null>(null);
  const appliedSatelliteRef = useRef<string | null>(null);
  const appliedDataRef = useRef<Record<string, unknown>>({});
  const movingDataRef = useRef<Partial<Record<'vessels', {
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
    vessels,
    cyberThreats,
    cyberArcs,
    gpsOutages,
    vesselsAnchorMs,
    deadReckoning,
    earthquakes,
    natural,
    geopolitics,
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
    showNightLights,
    spotProbeEnabled,
    spotWeatherPin,
    rulerActive,
    rulerWaypoints,
    rangeAnchor,
    onPickSpotWeather,
    onAddRulerWaypoint,
    onViewportMoveEnd,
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
    vessels,
    cyberThreats,
    cyberArcs,
    gpsOutages,
    vesselsAnchorMs,
    deadReckoning,
    earthquakes,
    natural,
    geopolitics,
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
    showNightLights,
    spotProbeEnabled,
    spotWeatherPin,
    rulerActive,
    rulerWaypoints,
    rangeAnchor,
    onPickSpotWeather,
    onAddRulerWaypoint,
    onViewportMoveEnd,
  };

  useEffect(() => {
    const ptMap = new Map<string, GeoPointFeature>();
    for (const list of [
      vietnamSovereignty,
      weatherStationFeatures,
      vessels,
      cyberThreats,
      gpsOutages,
      earthquakes,
      natural,
      geopolitics,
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
    vessels,
    cyberThreats,
    gpsOutages,
    earthquakes,
    natural,
    geopolitics,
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

    const movingPoints = (id: 'vessels', input: GeoPointFeature[], anchor: number, maxAge: number) => {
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
      showNightLights: state.showNightLights,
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
      center: [initialView?.lon ?? 109.5, initialView?.lat ?? 14.8],
      zoom: initialView?.zoom ?? 4.5,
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

    const canvas = typeof map.getCanvas === 'function' ? map.getCanvas() : null;
    let hoverRafId: number | null = null;
    let lastHoverKey = '';
    const clearHoverPopup = () => {
      if (hoverRafId !== null) {
        cancelAnimationFrame(hoverRafId);
        hoverRafId = null;
      }
      lastHoverKey = '';
      if (canvas?.style) canvas.style.cursor = '';
      popup.remove();
    };

    map.on('movestart', clearHoverPopup);
    canvas?.addEventListener?.('mouseleave', clearHoverPopup);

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
          clearHoverPopup();
          return;
        }

        if (canvas?.style) canvas.style.cursor = 'pointer';
        const top = rendered[0];
        const title = sanitizeSeaSovereigntyText(String(top.properties?.title ?? ''));
        const subtitle = sanitizeSeaSovereigntyText(String(top.properties?.subtitle ?? '')).slice(0, 110);
        const hoverKey = `${String(top.properties?.featureId ?? '')}|${title}|${subtitle}`;

        popup.setLngLat(lngLat);
        if (hoverKey !== lastHoverKey) {
          lastHoverKey = hoverKey;
          const wrap = document.createElement('div');
          const titleEl = document.createElement('div');
          titleEl.style.cssText = 'font-size:12px;font-weight:600;line-height:1.3;';
          titleEl.textContent = title;
          wrap.appendChild(titleEl);
          if (subtitle) {
            const subEl = document.createElement('div');
            subEl.style.cssText = 'font-size:11px;opacity:0.8;margin-top:2px;line-height:1.35;';
            subEl.textContent = subtitle;
            wrap.appendChild(subEl);
          }
          popup.setDOMContent(wrap);
        }
        if (!popup.isOpen()) {
          popup.addTo(map);
        }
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
      if (hoverRafId !== null) cancelAnimationFrame(hoverRafId);
      if (resizeRaf !== null) cancelAnimationFrame(resizeRaf);
      windOverlayRef.current?.destroy();
      windOverlayRef.current = null;
      map.off('movestart', clearHoverPopup);
      canvas?.removeEventListener?.('mouseleave', clearHoverPopup);
      resizeObserver?.disconnect();
      popup.remove();
      map.remove();
      mapRef.current = null;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  useEffect(() => {
    const map = mapRef.current;
    if (!map || !onViewportMoveEnd) return;
    const handleMoveEnd = () => {
      if (typeof map.getCenter !== 'function' || typeof map.getZoom !== 'function') return;
      const c = map.getCenter();
      onViewportMoveEnd({
        lat: Number(c.lat.toFixed(4)),
        lon: Number(c.lng.toFixed(4)),
        zoom: Number(map.getZoom().toFixed(2)),
      });
    };
    map.on('moveend', handleMoveEnd);
    return () => {
      map.off('moveend', handleMoveEnd);
    };
  }, [onViewportMoveEnd]);

  useEffect(() => {
    const map = mapRef.current;
    const container = containerRef.current;
    if (!map || !container) return;
    if (!showWindParticles) {
      windOverlayRef.current?.setEnabled(false);
      return;
    }
    if (!windOverlayRef.current) {
      windOverlayRef.current = new WindParticleOverlayController(container, map);
    }
    windOverlayRef.current.setData(vietnamEnv, tropicalCyclones, basemap !== 'dark-matter');
    windOverlayRef.current.setEnabled(true);
  }, [showWindParticles, vietnamEnv, tropicalCyclones, basemap]);

  const hasAnimatedLayer = activeLayers.vessels || activeLayers.cyberArcs || activeLayers.orbits;

  // Continuous Dead-Reckoning interpolation loop (runs every 3s only when an animated layer is ON & visible)
  useEffect(() => {
    if (!deadReckoning || !hasAnimatedLayer) return;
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

      if (state.activeLayers.vessels && state.vessels.length > 0) {
        const vslSrc = map.getSource('vessels-src') as GeoJSONSource | undefined;
        if (vslSrc) {
          const advancedVessels = advanceDeadReckoning(state.vessels, now, 30);
          vslSrc.setData(pointsToFeatureCollection(advancedVessels));
        }
      }

      if (state.activeLayers.cyberArcs && state.cyberArcs.length > 0) {
        const pktSrc = map.getSource('cyber-packets-src') as GeoJSONSource | undefined;
        if (pktSrc) {
          pktSrc.setData(cyberPacketsToFeatureCollection(advanceCyberArcPackets(state.cyberArcs, now)));
        }
      }

      if (state.activeLayers.orbits && state.orbitalSatellites) {
        tickOrbitalPositions(map, state.orbitalSatellites, pointLookupRef.current, now);
      }
    }, 3_000);

    return () => clearInterval(timer);
  }, [deadReckoning, hasAnimatedLayer]);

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
    vessels,
    cyberThreats,
    cyberArcs,
    gpsOutages,
    vesselsAnchorMs,
    deadReckoning,
    earthquakes,
    natural,
    geopolitics,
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
    showNightLights,
    spotWeatherPin,
    rulerWaypoints,
    rangeAnchor,
  ]);

  // A remount restores initialView; do not replay the stale fly target it was mounted with.
  const mountCameraTargetRef = useRef(initialView?.lat !== undefined ? cameraTarget : null);
  useEffect(() => {
    const map = mapRef.current;
    if (!map || !cameraTarget || cameraTarget === mountCameraTargetRef.current) return;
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
      className="relative h-full w-full bg-[#070b12]"
    />
  );
});
