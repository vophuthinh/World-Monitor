import type maplibregl from 'maplibre-gl';
import type { GeoJSONSource } from 'maplibre-gl';
import type {
  GeoLineFeature,
  GeoPointFeature,
  MapLayerId,
  SeverityLevel,
  TropicalCycloneSnapshot,
  VietnamArchipelagoZone,
  VietnamEnvLocation,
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

const PRIMARY_MAP_STATION_IDS = new Set([
  'vn-hanoi',
  'vn-danang',
  'vn-hcmc',
  'vn-cantho',
  'vn-hoang-sa',
  'vn-truong-sa',
]);

const CARTO_WATER_LABEL_LAYERS = [
  'watername_sea',
  'watername_ocean',
  'watername_lake',
  'watername_lake_line',
  'waterway_label',
] as const;

const CARTO_PLACE_LAYERS = [
  'place_hamlet',
  'place_suburbs',
  'place_villages',
  'place_town',
  'place_country_2',
  'place_country_1',
  'place_state',
  'place_city_r6',
  'place_city_r5',
  'place_city_dot_r7',
  'place_city_dot_r4',
  'place_city_dot_r2',
  'place_city_dot_z7',
  'place_capital_dot_z7',
] as const;

const COMBINED_TILE_NAME_RAW_EXPR: maplibregl.ExpressionSpecification = [
  'concat',
  ['coalesce', ['get', 'name'], ''],
  ' ',
  ['coalesce', ['get', 'name2'], ''],
  ' ',
  ['coalesce', ['get', 'name3'], ''],
  ' ',
  ['coalesce', ['get', 'name:en'], ''],
  ' ',
  ['coalesce', ['get', 'name:vi'], ''],
  ' ',
  ['coalesce', ['get', 'name_en'], ''],
];

const COMBINED_TILE_NAME_LOWER_EXPR: maplibregl.ExpressionSpecification = [
  'downcase',
  COMBINED_TILE_NAME_RAW_EXPR,
];

const IS_SUPPRESSED_BASIN_LABEL_EXPR: maplibregl.ExpressionSpecification = [
  'any',
  ['in', 'south china sea', COMBINED_TILE_NAME_LOWER_EXPR],
  ['in', '南海', COMBINED_TILE_NAME_RAW_EXPR],
  ['in', 'biển đông', COMBINED_TILE_NAME_LOWER_EXPR],
  ['in', 'bien dong', COMBINED_TILE_NAME_LOWER_EXPR],
  ['in', 'nanhai', COMBINED_TILE_NAME_LOWER_EXPR],
  ['in', 'gulf of tonkin', COMBINED_TILE_NAME_LOWER_EXPR],
  ['in', '北部湾', COMBINED_TILE_NAME_RAW_EXPR],
  ['in', 'beibu', COMBINED_TILE_NAME_LOWER_EXPR],
  ['in', 'vịnh bắc bộ', COMBINED_TILE_NAME_LOWER_EXPR],
  ['in', 'gulf of thailand', COMBINED_TILE_NAME_LOWER_EXPR],
  ['in', 'vịnh thái lan', COMBINED_TILE_NAME_LOWER_EXPR],
];

const IS_EAST_CHINA_SEA_LABEL_EXPR: maplibregl.ExpressionSpecification = [
  'any',
  ['in', 'east china sea', COMBINED_TILE_NAME_LOWER_EXPR],
  ['in', '东海', COMBINED_TILE_NAME_RAW_EXPR],
  ['in', '東海', COMBINED_TILE_NAME_RAW_EXPR],
];

export const WATER_SOVEREIGNTY_TEXT_EXPR: maplibregl.ExpressionSpecification = [
  'case',
  IS_SUPPRESSED_BASIN_LABEL_EXPR,
  '',
  IS_EAST_CHINA_SEA_LABEL_EXPR,
  'Biển Hoa Đông',
  ['in', 'china sea', COMBINED_TILE_NAME_LOWER_EXPR],
  'Biển Đông',
  ['coalesce', ['get', 'name:vi'], ['get', 'name:en'], ['get', 'name']],
];

export const IS_CONTESTED_PLACE_LABEL_EXPR: maplibregl.ExpressionSpecification = [
  'any',
  ['in', 'sansha', COMBINED_TILE_NAME_LOWER_EXPR],
  ['in', '三沙', COMBINED_TILE_NAME_RAW_EXPR],
  ['in', 'xisha', COMBINED_TILE_NAME_LOWER_EXPR],
  ['in', '西沙', COMBINED_TILE_NAME_RAW_EXPR],
  ['in', 'nansha', COMBINED_TILE_NAME_LOWER_EXPR],
  ['in', '南沙', COMBINED_TILE_NAME_RAW_EXPR],
  ['in', 'yongxing', COMBINED_TILE_NAME_LOWER_EXPR],
  ['in', '永兴', COMBINED_TILE_NAME_RAW_EXPR],
  ['in', 'zhongsha', COMBINED_TILE_NAME_LOWER_EXPR],
  ['in', '中沙', COMBINED_TILE_NAME_RAW_EXPR],
  ['in', 'huangyan', COMBINED_TILE_NAME_LOWER_EXPR],
  ['in', '黄岩', COMBINED_TILE_NAME_RAW_EXPR],
  ['in', 'paracel', COMBINED_TILE_NAME_LOWER_EXPR],
  ['in', 'spratly', COMBINED_TILE_NAME_LOWER_EXPR],
];

/**
 * Strips CARTO/OSM vector basemap labels containing "South China Sea", "China Sea", "南海",
 * or illegitimate administrative claims ("Sansha / 三沙", "Xisha / 西沙", "Nansha / 南沙")
 * so only sovereign Vietnamese cartography ("BIỂN ĐÔNG", "QUẦN ĐẢO HOÀNG SA / TRƯỜNG SA (VIỆT NAM)") renders.
 */
export function sanitizeBasemapSovereigntyLabels(
  map: maplibregl.Map,
  appliedData: Record<string, unknown>,
): void {
  if (appliedData['basemap-sovereignty-sanitized']) return;
  appliedData['basemap-sovereignty-sanitized'] = true;

  const canFilter =
    typeof (map as { getFilter?: unknown }).getFilter === 'function' &&
    typeof (map as { setFilter?: unknown }).setFilter === 'function';

  for (const layerId of CARTO_WATER_LABEL_LAYERS) {
    if (!map.getLayer(layerId)) continue;
    map.setLayoutProperty(layerId, 'text-field', WATER_SOVEREIGNTY_TEXT_EXPR);
    if (canFilter) {
      const existing = map.getFilter(layerId);
      const nextFilter = existing
        ? (['all', existing, ['!', IS_SUPPRESSED_BASIN_LABEL_EXPR]] as maplibregl.FilterSpecification)
        : (['!', IS_SUPPRESSED_BASIN_LABEL_EXPR] as maplibregl.FilterSpecification);
      map.setFilter(layerId, nextFilter);
    }
  }

  for (const layerId of CARTO_PLACE_LAYERS) {
    if (!map.getLayer(layerId)) continue;
    if (canFilter) {
      const existing = map.getFilter(layerId);
      const nextFilter = existing
        ? (['all', existing, ['!', IS_CONTESTED_PLACE_LABEL_EXPR]] as maplibregl.FilterSpecification)
        : (['!', IS_CONTESTED_PLACE_LABEL_EXPR] as maplibregl.FilterSpecification);
      map.setFilter(layerId, nextFilter);
    } else {
      map.setLayoutProperty(layerId, 'text-field', [
        'case',
        IS_CONTESTED_PLACE_LABEL_EXPR,
        '',
        ['coalesce', ['get', 'name:vi'], ['get', 'name:en'], ['get', 'name']],
      ]);
    }
  }
}

/** BMP-only weather symbols (<= U+26FF) guaranteed to exist in CARTO OpenMapTiles PBF glyph stacks (zero HTTP 404s). */
export function mapWeatherGlyph(code: number, stormWarning = false): string {
  if (stormWarning || code >= 95) return '⛈';
  if (code >= 51) return '☂';
  if (code >= 45) return '≋';
  if (code === 3) return '☁';
  if (code >= 1) return '⛅';
  return '☀';
}

export function buildRadarZoomOpacity(baseOpacity: number): maplibregl.ExpressionSpecification {
  const clamped = Math.max(0.1, Math.min(0.95, baseOpacity));
  return [
    'interpolate',
    ['linear'],
    ['zoom'],
    2,
    clamped,
    7,
    clamped,
    8.8,
    Number((clamped * 0.54).toFixed(3)),
    10.5,
    Number((clamped * 0.26).toFixed(3)),
    12.5,
    Number((clamped * 0.14).toFixed(3)),
  ];
}

export function upgradeRadarTileHiDpi(tileUrlTemplate: string): { url: string; tileSize: 256 | 512 } {
  if (tileUrlTemplate.includes('/256/')) {
    return { url: tileUrlTemplate.replace('/256/', '/512/'), tileSize: 512 };
  }
  return { url: tileUrlTemplate, tileSize: 256 };
}

export function vietnamWeatherStationsToFeatures(
  locations: readonly VietnamEnvLocation[],
  updatedAt = Date.now(),
): GeoPointFeature[] {
  return locations.map((loc) => {
    const isRaining = loc.weatherCode >= 51 || (loc.precipMm ?? 0) >= 0.4;
    const severity: SeverityLevel = loc.stormWarning || loc.weatherCode >= 95
      ? 'critical'
      : isRaining || loc.beaufortScale >= 6
        ? 'high'
        : loc.weatherCode === 3 || (loc.rainProbPct ?? 0) >= 60
          ? 'medium'
          : 'low';

    const shortPlace = loc.name.replace(/\s*·.*$/, '');
    const glGlyph = mapWeatherGlyph(loc.weatherCode, loc.stormWarning);
    const secondLine =
      loc.region === 'maritime'
        ? `${loc.weatherLabel}${loc.waveHeightM !== undefined ? ` · Sóng ${loc.waveHeightM.toFixed(1)}m` : ` · Cấp ${loc.beaufortScale}`}`
        : isRaining
          ? `${loc.weatherLabel}${loc.precipMm ? ` ${loc.precipMm}mm` : ''} · Cấp ${loc.beaufortScale}`
          : `${loc.weatherLabel}${
              loc.rainProbPct !== undefined && loc.rainProbPct >= 40
                ? ` · Mưa ${loc.rainProbPct}%`
                : loc.usAqi !== undefined
                  ? ` · AQI ${loc.usAqi}`
                  : ''
            }`;

    const mapLabel = `${glGlyph} ${shortPlace} ${Math.round(loc.tempC)}°C\n${secondLine}`;
    const minStationZoom = PRIMARY_MAP_STATION_IDS.has(loc.id) ? 3.6 : 5.2;

    const subtitleParts = [
      `${loc.tempC}°C · ${loc.weatherLabel}`,
      `Gió cấp ${loc.beaufortScale}${loc.windDirLabel ? ` (${loc.windDirLabel})` : ''} · giật ${loc.windGustKmh} km/h`,
    ];
    if (loc.waveHeightM !== undefined) subtitleParts.push(`Sóng ${loc.waveHeightM.toFixed(1)}m`);
    else if (loc.rainProbPct !== undefined) subtitleParts.push(`XS mưa ${loc.rainProbPct}%`);

    return {
      id: `wx:${loc.id}`,
      layer: 'weatherStation',
      title: `${loc.name} — ${loc.tempC}°C (${loc.weatherLabel})`,
      subtitle: subtitleParts.join(' · '),
      category: loc.region === 'maritime' ? 'maritime_weather' : 'mainland_weather',
      severity,
      lat: loc.lat,
      lon: loc.lon,
      timestamp: updatedAt,
      source: 'Open-Meteo Khí tượng & Hải văn VN',
      url: 'https://nchmf.gov.vn',
      meta: {
        shortName: mapLabel,
        minStationZoom,
        wxState: loc.stormWarning || loc.weatherCode >= 95 ? 'storm' : isRaining ? 'rain' : loc.weatherCode === 3 ? 'cloudy' : 'clear',
        nhietDo: `${loc.tempC}°C${loc.tempMinC !== undefined && loc.tempMaxC !== undefined ? ` (${loc.tempMinC}–${loc.tempMaxC}°C)` : ''}`,
        trangThai: loc.stormWarning ? `Cảnh báo dông/biển động · ${loc.weatherLabel}` : loc.weatherLabel,
        luongMuaHienTai: loc.precipMm !== undefined ? `${loc.precipMm} mm` : '0 mm',
        xacSuatMua: loc.rainProbPct !== undefined ? `${loc.rainProbPct}%` : null,
        gioVaGiat: `Cấp ${loc.beaufortScale}${loc.windDirLabel ? ` hướng ${loc.windDirLabel}` : ''} (${loc.windKmh}–${loc.windGustKmh} km/h)`,
        doAm: loc.humidityPct !== undefined ? `${loc.humidityPct}%` : null,
        songBien: loc.waveHeightM !== undefined ? `${loc.waveHeightM.toFixed(2)} m${loc.wavePeriodS ? ` (${loc.wavePeriodS}s)` : ''}` : null,
        nhietDoMatBien: loc.seaSurfaceTempC !== undefined ? `${loc.seaSurfaceTempC}°C` : null,
        chiSoAqi: loc.usAqi !== undefined ? `US AQI ${loc.usAqi}${loc.pm25 !== undefined ? ` (PM2.5 ${loc.pm25})` : ''}` : null,
        chiSoUv: loc.uvIndex !== undefined ? `${loc.uvIndex}` : null,
      },
    };
  });
}

export function syncWeatherAndCycloneMapLayers(params: {
  map: maplibregl.Map;
  isLight: boolean;
  activeLayers: Record<MapLayerId, boolean>;
  radarOpacity: number;
  weatherRadar: WeatherRadarSnapshot | null;
  weatherSatellite: WeatherSatelliteSnapshot | null;
  tropicalCyclones: TropicalCycloneSnapshot | null;
  weatherStationFeatures?: GeoPointFeature[];
  showWeatherStations?: boolean;
  showNightLights?: boolean;
  spotWeatherPin?: { lat: number; lon: number; label?: string } | null;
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
    weatherStationFeatures = [],
    showWeatherStations = true,
    showNightLights = false,
    spotWeatherPin = null,
    appliedRadarPathRef,
    appliedSatelliteRef,
    appliedData,
  } = params;

  // 0. NASA GIBS Suomi-NPP VIIRS Nighttime Lights (Black Marble, keyless WMTS up to zoom 8)
  const NASA_VIIRS_NIGHT_TILE_URL =
    'https://gibs.earthdata.nasa.gov/wmts/epsg3857/best/VIIRS_CityLights_2012/default/default/GoogleMapsCompatible_Level8/{z}/{y}/{x}.jpg';
  if (showNightLights && !map.getSource('nasa-nightlights-src')) {
    map.addSource('nasa-nightlights-src', {
      type: 'raster',
      tiles: [NASA_VIIRS_NIGHT_TILE_URL],
      tileSize: 256,
      minzoom: 1, // the z0 tile is solid black
      maxzoom: 8,
      attribution: 'NASA Earthdata GIBS · VIIRS',
    });
    const nightBeforeId = [
      'satellite-layer',
      'radar-layer',
      'cyclone-cone-fill',
      'weather-stations-halo',
      'spot-weather-pin-ring',
      'vn-zones-fill',
    ].find((id) => Boolean(map.getLayer(id)));
    map.addLayer(
      {
        id: 'nasa-nightlights-layer',
        type: 'raster',
        source: 'nasa-nightlights-src',
        layout: { visibility: 'visible' },
        paint: {
          'raster-opacity': isLight ? 0.42 : 0.68,
          'raster-contrast': 0.18,
          'raster-fade-duration': 200,
          'raster-resampling': 'linear',
        },
      },
      nightBeforeId,
    );
  } else if (map.getLayer('nasa-nightlights-layer')) {
    map.setLayoutProperty(
      'nasa-nightlights-layer',
      'visibility',
      showNightLights ? 'visible' : 'none',
    );
    map.setPaintProperty('nasa-nightlights-layer', 'raster-opacity', isLight ? 0.42 : 0.68);
  }

  // 1. Weather Radar Raster Overlay — HiDPI 512px tiles + maxzoom: 7 + zoom-adaptive opacity to prevent blurry pixel blocks
  const desiredTile = weatherRadar?.tileUrlTemplate ?? null;
  const zoomOpacityExpr = buildRadarZoomOpacity(radarOpacity);
  if (desiredTile && appliedRadarPathRef.current !== desiredTile) {
    const upgraded = upgradeRadarTileHiDpi(desiredTile);
    if (map.getLayer('radar-layer')) map.removeLayer('radar-layer');
    if (map.getSource('radar-src')) map.removeSource('radar-src');
    map.addSource('radar-src', {
      type: 'raster',
      // MapLibre's worker needs an absolute URL; our proxy template is relative.
      tiles: [upgraded.url.startsWith('/') ? `${window.location.origin}${upgraded.url}` : upgraded.url],
      tileSize: upgraded.tileSize,
      maxzoom: 7,
      attribution: 'RainViewer',
    });
    const radarBeforeId = [
      'cyclone-cone-fill',
      'weather-stations-halo',
      'spot-weather-pin-ring',
      'vn-zones-fill',
    ].find((id) => Boolean(map.getLayer(id)));
    map.addLayer(
      {
        id: 'radar-layer',
        type: 'raster',
        source: 'radar-src',
        layout: {
          visibility: activeLayers.weatherRadar ? 'visible' : 'none',
        },
        paint: {
          'raster-opacity': zoomOpacityExpr,
          'raster-fade-duration': 180,
          'raster-resampling': 'linear',
        },
      },
      radarBeforeId,
    );
    appliedRadarPathRef.current = desiredTile;
  } else if (map.getLayer('radar-layer')) {
    map.setLayoutProperty(
      'radar-layer',
      'visibility',
      activeLayers.weatherRadar && desiredTile ? 'visible' : 'none',
    );
    map.setPaintProperty('radar-layer', 'raster-opacity', zoomOpacityExpr);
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
    const satBeforeId = [
      'radar-layer',
      'cyclone-cone-fill',
      'weather-stations-halo',
      'spot-weather-pin-ring',
      'vn-zones-fill',
    ].find((id) => Boolean(map.getLayer(id)));
    map.addLayer(
      {
        id: 'satellite-layer',
        type: 'raster',
        source: 'satellite-src',
        layout: { visibility: activeLayers.satellite ? 'visible' : 'none' },
        paint: { 'raster-opacity': 0.5, 'raster-fade-duration': 180, 'raster-resampling': 'linear' },
      },
      satBeforeId,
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

  // 1d. Crisp vector Vietnam & East Sea weather station badges (readable at all zoom levels)
  const wxVisible = activeLayers.weatherRadar && showWeatherStations && weatherStationFeatures.length > 0 ? 'visible' : 'none';
  const wxFc: GeoJSON.FeatureCollection = {
    type: 'FeatureCollection',
    features: weatherStationFeatures.map((pt) => ({
      type: 'Feature',
      geometry: { type: 'Point', coordinates: [pt.lon, pt.lat] },
      properties: {
        featureId: pt.id,
        title: pt.title,
        subtitle: pt.subtitle ?? '',
        shortName: String(pt.meta.shortName ?? pt.title),
        minStationZoom: Number(pt.meta.minStationZoom ?? 4),
        wxState: String(pt.meta.wxState ?? 'clear'),
      },
    })),
  };

  if (!map.getSource('weather-stations-src')) {
    map.addSource('weather-stations-src', { type: 'geojson', data: wxFc });
    appliedData['weather-stations-src'] = weatherStationFeatures;
    const zoomFilter: maplibregl.FilterSpecification = ['>=', ['zoom'], ['get', 'minStationZoom']];
    const stateColorExpr: maplibregl.ExpressionSpecification = [
      'match',
      ['get', 'wxState'],
      'storm',
      '#f43f5e',
      'rain',
      '#38bdf8',
      'cloudy',
      '#fbbf24',
      '#34d399',
    ];

    map.addLayer({
      id: 'weather-stations-halo',
      type: 'circle',
      source: 'weather-stations-src',
      filter: zoomFilter,
      layout: { visibility: wxVisible },
      paint: {
        'circle-radius': ['interpolate', ['linear'], ['zoom'], 3.5, 8, 8, 13],
        'circle-color': stateColorExpr,
        'circle-opacity': 0.22,
        'circle-blur': 0.45,
      },
    });
    map.addLayer({
      id: 'weather-stations-circle',
      type: 'circle',
      source: 'weather-stations-src',
      filter: zoomFilter,
      layout: { visibility: wxVisible },
      paint: {
        'circle-radius': ['interpolate', ['linear'], ['zoom'], 3.5, 4.2, 8, 6.2],
        'circle-color': stateColorExpr,
        'circle-stroke-color': isLight ? '#0f172a' : '#f8fafc',
        'circle-stroke-width': 1.6,
      },
    });
    map.addLayer({
      id: 'weather-stations-label',
      type: 'symbol',
      source: 'weather-stations-src',
      filter: zoomFilter,
      layout: {
        visibility: wxVisible,
        'text-field': ['get', 'shortName'],
        'text-size': ['interpolate', ['linear'], ['zoom'], 3.6, 10.5, 6, 11.5, 9, 12.5],
        'text-line-height': 1.25,
        'text-offset': [0, 0.85],
        'text-anchor': 'top',
        'text-max-width': 14,
        'text-optional': true,
        'symbol-sort-key': ['get', 'minStationZoom'],
      },
      paint: {
        'text-color': isLight ? '#0f172a' : '#f1f5f9',
        'text-halo-color': isLight ? 'rgba(248,250,252,0.95)' : 'rgba(6,11,20,0.94)',
        'text-halo-width': 2.1,
      },
    });
  } else {
    if (appliedData['weather-stations-src'] !== weatherStationFeatures) {
      (map.getSource('weather-stations-src') as GeoJSONSource).setData(wxFc);
      appliedData['weather-stations-src'] = weatherStationFeatures;
    }
    for (const id of ['weather-stations-halo', 'weather-stations-circle', 'weather-stations-label']) {
      if (map.getLayer(id)) map.setLayoutProperty(id, 'visibility', wxVisible);
    }
  }

  // 1e. Active Spot-Weather Pin (click-anywhere local point probe)
  const pinFc: GeoJSON.FeatureCollection = {
    type: 'FeatureCollection',
    features: spotWeatherPin
      ? [
          {
            type: 'Feature',
            geometry: { type: 'Point', coordinates: [spotWeatherPin.lon, spotWeatherPin.lat] },
            properties: { label: spotWeatherPin.label ?? '' },
          },
        ]
      : [],
  };
  const pinVisible = spotWeatherPin ? 'visible' : 'none';
  if (!map.getSource('spot-weather-pin-src')) {
    map.addSource('spot-weather-pin-src', { type: 'geojson', data: pinFc });
    appliedData['spot-weather-pin-src'] = spotWeatherPin;
    map.addLayer({
      id: 'spot-weather-pin-ring',
      type: 'circle',
      source: 'spot-weather-pin-src',
      layout: { visibility: pinVisible },
      paint: {
        'circle-radius': 13,
        'circle-color': 'rgba(56, 189, 248, 0.16)',
        'circle-stroke-color': '#38bdf8',
        'circle-stroke-width': 2,
      },
    });
    map.addLayer({
      id: 'spot-weather-pin-dot',
      type: 'circle',
      source: 'spot-weather-pin-src',
      layout: { visibility: pinVisible },
      paint: {
        'circle-radius': 4.5,
        'circle-color': '#38bdf8',
        'circle-stroke-color': '#ffffff',
        'circle-stroke-width': 1.8,
      },
    });
  } else {
    if (appliedData['spot-weather-pin-src'] !== spotWeatherPin) {
      (map.getSource('spot-weather-pin-src') as GeoJSONSource).setData(pinFc);
      appliedData['spot-weather-pin-src'] = spotWeatherPin;
    }
    for (const id of ['spot-weather-pin-ring', 'spot-weather-pin-dot']) {
      if (map.getLayer(id)) map.setLayoutProperty(id, 'visibility', pinVisible);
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

  // 2. Sanitize CARTO basemap vector labels ("南海 / South China Sea" -> suppressed in favor of BIỂN ĐÔNG)
  sanitizeBasemapSovereigntyLabels(map, appliedData);

  // 2b. Permanent Vietnam Maritime Sovereignty Zones & Cartography (Hoàng Sa, Trường Sa, Biển Đông)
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
