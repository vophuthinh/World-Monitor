import { Suspense, lazy, useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { ArrowsClockwise, SidebarSimple, WarningDiamond } from '@phosphor-icons/react';
import { THEATER_PRESETS } from '@shared/registries/theaters';
import type { GeodesicWaypoint, StrategicRangeAnchor } from '@shared/geodesic';
import type {
  BasemapTheme,
  CryptoQuote,
  GeoPointFeature,
  InspectableFeature,
  MarketQuote,
  MarketSnapshot,
  SourceHealth,
  SpotWeatherResult,
  TheaterViewPreset,
  WeatherRadarFrame,
} from '@shared/types';
import { FeatureInspector } from './components/FeatureInspector';
import { LayerControlDock } from './components/LayerControlDock';
import { LiveAlertStack, LiveTvPipWindow, WindyWeatherWindow } from './components/LiveOverlays';
import { RightIntelPanel } from './components/RightIntelPanel';
import type { RightTabId } from './components/right-panel/shared';
import { TopCommandBar } from './components/TopCommandBar';
import { SpotWeatherCard, WeatherMapHud } from './components/WeatherMapHud';
import { WorldMap } from './components/WorldMap';
import { type SearchHit, useMonitorData } from './hooks/useMonitorData';
import { safeHref } from './lib/safe-href';
import { scheduleBackgroundTask } from './lib/scheduler';
import { buildShareableViewUrl, parseUrlViewHash, serializeUrlViewHash } from './lib/url-state';

const LazyCommandPaletteModal = lazy(() =>
  import('./components/CommandPaletteModal').then((m) => ({ default: m.CommandPaletteModal })),
);
const LazyTacticalRulerHud = lazy(() =>
  import('./components/TacticalRulerHud').then((m) => ({ default: m.TacticalRulerHud })),
);
const LazyTimelineReplayBar = lazy(() =>
  import('./components/TacticalRulerHud').then((m) => ({ default: m.TimelineReplayBar })),
);

const EMPTY_MARKETS: MarketSnapshot = {
  quotes: [],
  crypto: [],
  fearGreed: null,
  macro: [],
  updatedAt: 0,
};
const EMPTY_QUOTES: MarketQuote[] = [];
const EMPTY_CRYPTO: CryptoQuote[] = [];
const EMPTY_HEALTH: SourceHealth[] = [];
const EMPTY_RADAR_FRAMES: WeatherRadarFrame[] = [];

export function App() {
  const {
    data,
    filteredData,
    cyberArcs,
    layerCounts,
    loading,
    error,
    fastError,
    refreshErrors,
    dismissRefreshError,
    refreshingIds,
    streamConnected,
    liveTickCount,
    priceFlashes,
    predictionFlashes,
    freshNewsIds,
    breakingAlerts,
    dismissAlert,
    setAlertsMuted,
    deadReckoning,
    setDeadReckoning,
    vesselsAnchorMs,
    activeLayers,
    toggleLayer,
    setAllLayers,
    applyLayerPreset,
    timeWindow,
    setTimeWindow,
    radarOpacity,
    setRadarOpacity,
    searchQuery,
    setSearchQuery,
    searchResults,
    selectedFeature,
    setSelectedFeature,
    cameraTarget,
    flyTo,
    forceRefresh,
    reloadBootstrap,
  } = useMonitorData();

  const initialUrlState = useMemo(
    () => (typeof window !== 'undefined' ? parseUrlViewHash(window.location.hash) : {}),
    [],
  );

  const [isGlobe, setIsGlobe] = useState<boolean>(() => Boolean(initialUrlState.globe));
  const [theme, setTheme] = useState<'light' | 'dark'>(() => {
    if (typeof window === 'undefined') return 'light';
    try {
      const saved = window.localStorage?.getItem('world-monitor-theme');
      return saved === 'dark' || saved === 'light' ? saved : 'light';
    } catch {
      return 'light';
    }
  });
  const [basemap, setBasemap] = useState<BasemapTheme>(() => {
    if (typeof window === 'undefined') return 'voyager';
    try {
      const saved = window.localStorage?.getItem('world-monitor-basemap-v2');
      return saved === 'dark-matter' || saved === 'voyager' || saved === 'positron'
        ? saved
        : document.documentElement.dataset.theme === 'dark' ? 'dark-matter' : 'voyager';
    } catch {
      return 'voyager';
    }
  });
  const [activeTheaterId, setActiveTheaterId] = useState<string>('east-sea-vn');
  const [mobileIntelOpen, setMobileIntelOpen] = useState<boolean>(false);
  const mobileIntelButtonRef = useRef<HTMLButtonElement>(null);
  const [desktopIntelOpen, setDesktopIntelOpen] = useState<boolean>(true);
  const [viewMode, setViewMode] = useState<'map' | 'panel'>(() => {
    try {
      return window.localStorage?.getItem('world-monitor-view-mode') === 'panel' ? 'panel' : 'map';
    } catch {
      return 'map';
    }
  });
  const [liveTvOpen, setLiveTvOpen] = useState<boolean>(false);
  const [windyOpen, setWindyOpen] = useState<boolean>(false);
  const [showWindParticles, setShowWindParticles] = useState<boolean>(false);
  const [showNightLights, setShowNightLights] = useState<boolean>(false);
  const [radarPlaying, setRadarPlaying] = useState<boolean>(false);
  const [radarFrameIndex, setRadarFrameIndex] = useState<number>(-1);
  const [showWeatherStations, setShowWeatherStations] = useState<boolean>(true);
  const [spotProbeEnabled, setSpotProbeEnabled] = useState<boolean>(true);
  const [spotWeatherCoords, setSpotWeatherCoords] = useState<{ lat: number; lon: number } | null>(null);
  const [spotWeatherData, setSpotWeatherData] = useState<SpotWeatherResult | null>(null);
  const [spotWeatherLoading, setSpotWeatherLoading] = useState<boolean>(false);
  const [spotWeatherError, setSpotWeatherError] = useState<string | null>(null);
  const spotAbortRef = useRef<AbortController | null>(null);

  // Tactical Geodesic Ruler & 12nm/200nm EEZ Range Rings (#1)
  const [rulerOpen, setRulerOpen] = useState<boolean>(false);
  const [rulerWaypoints, setRulerWaypoints] = useState<GeodesicWaypoint[]>([]);
  const [rangeAnchor, setRangeAnchor] = useState<StrategicRangeAnchor | null>(null);

  // 24-Hour Map Historical Replay Scrubber (#4)
  const [replayOpen, setReplayOpen] = useState<boolean>(false);
  const [replayOffsetHours, setReplayOffsetHours] = useState<number>(0);
  const [replayPlaying, setReplayPlaying] = useState<boolean>(false);
  const [layerDockCollapseSeq, setLayerDockCollapseSeq] = useState<number>(0);

  const isCompactScreen = useCallback(
    () =>
      typeof window !== 'undefined' &&
      (window.matchMedia?.('(max-width: 1023px)').matches || window.innerWidth < 1024),
    [],
  );

  const [isDesktopViewport, setIsDesktopViewport] = useState<boolean>(() => {
    if (typeof window === 'undefined' || typeof window.matchMedia !== 'function') return true;
    return window.matchMedia('(min-width: 1024px)').matches;
  });

  useEffect(() => {
    if (typeof window === 'undefined' || typeof window.matchMedia !== 'function') return;
    const mql = window.matchMedia('(min-width: 1024px)');
    const onChange = (e: MediaQueryListEvent) => {
      setIsDesktopViewport(e.matches);
      if (e.matches) {
        setMobileIntelOpen(false);
      }
    };
    setIsDesktopViewport(mql.matches);
    mql.addEventListener?.('change', onChange);
    return () => mql.removeEventListener?.('change', onChange);
  }, []);

  // Command Palette ⌘K, Controlled Tab Sync & URL Deep-Link (#6)
  const [commandPaletteOpen, setCommandPaletteOpen] = useState<boolean>(false);
  const [currentRightTab, setCurrentRightTab] = useState<RightTabId>(() => initialUrlState.tab ?? 'intel');
  const [mapViewport, setMapViewport] = useState<{ lat?: number; lon?: number; zoom?: number }>(() => ({
    lat: initialUrlState.lat,
    lon: initialUrlState.lon,
    zoom: initialUrlState.zoom,
  }));
  const [externalNavRequest, setExternalNavRequest] = useState<{
    seq: number;
    tab: RightTabId;
    scanIoc?: string;
    stockSymbol?: string;
  } | null>(() => (initialUrlState.tab ? { seq: 1, tab: initialUrlState.tab } : null));
  const [shareToast, setShareToast] = useState<string | null>(null);

  useEffect(() => {
    if (initialUrlState.lat !== undefined && initialUrlState.lon !== undefined) {
      flyTo(initialUrlState.lat, initialUrlState.lon, initialUrlState.zoom ?? 6.5);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // Warm the ⌘K Command Palette chunk at background priority once initial bootstrap completes
  useEffect(() => {
    const mode = (import.meta as ImportMeta & { env?: { MODE?: string } }).env?.MODE;
    if (loading || mode === 'test') return;
    return scheduleBackgroundTask(
      () => {
        void import('./components/CommandPaletteModal');
      },
      { delayMs: 2_000 },
    );
  }, [loading]);

  useEffect(() => {
    if (cameraTarget) {
      setMapViewport({
        lat: Number(cameraTarget.lat.toFixed(4)),
        lon: Number(cameraTarget.lon.toFixed(4)),
        zoom: Number(cameraTarget.zoom.toFixed(2)),
      });
    }
  }, [cameraTarget]);

  const effectiveViewLat = mapViewport.lat ?? cameraTarget?.lat;
  const effectiveViewLon = mapViewport.lon ?? cameraTarget?.lon;
  const effectiveViewZoom = mapViewport.zoom ?? cameraTarget?.zoom;

  useEffect(() => {
    if (typeof window === 'undefined' || !window.history?.replaceState) return;
    return scheduleBackgroundTask(
      () => {
        const nextHash = serializeUrlViewHash({
          lat: effectiveViewLat,
          lon: effectiveViewLon,
          zoom: effectiveViewZoom,
          tab: currentRightTab,
          globe: isGlobe,
        });
        const currentUrl = `${window.location.pathname}${window.location.search}${nextHash}`;
        if (`${window.location.pathname}${window.location.search}${window.location.hash}` !== currentUrl) {
          try {
            window.history.replaceState(null, '', currentUrl);
          } catch {
            // Ignore restricted history contexts
          }
        }
      },
      { delayMs: 400 },
    );
  }, [effectiveViewLat, effectiveViewLon, effectiveViewZoom, currentRightTab, isGlobe]);

  useEffect(() => {
    if (!replayOpen || !replayPlaying) return;
    const timer = setInterval(() => {
      setReplayOffsetHours((prev) => {
        if (prev >= 0) return -24;
        const next = Number((prev + 0.5).toFixed(1));
        return next >= 0 ? 0 : next;
      });
    }, 650);
    return () => clearInterval(timer);
  }, [replayOpen, replayPlaying]);

  useEffect(() => {
    if (replayPlaying && replayOffsetHours >= 0) {
      setReplayPlaying(false);
    }
  }, [replayPlaying, replayOffsetHours]);

  const replayFilteredLayers = useMemo(() => {
    if (!replayOpen || replayOffsetHours >= 0) {
      return {
        earthquakes: filteredData.earthquakes,
        natural: filteredData.natural,
        geopolitics: filteredData.geopolitics,
        cyberThreats: filteredData.cyberThreats,
        gpsOutages: filteredData.gpsOutages,
      };
    }
    const cutoffMs = Date.now() + replayOffsetHours * 3_600_000;
    const beforeCutoff = (pts: GeoPointFeature[]) =>
      pts.filter((p) => p.timestamp <= 0 || p.timestamp <= cutoffMs);
    return {
      earthquakes: beforeCutoff(filteredData.earthquakes),
      natural: beforeCutoff(filteredData.natural),
      geopolitics: beforeCutoff(filteredData.geopolitics),
      cyberThreats: beforeCutoff(filteredData.cyberThreats),
      gpsOutages: beforeCutoff(filteredData.gpsOutages),
    };
  }, [
    replayOpen,
    replayOffsetHours,
    filteredData.earthquakes,
    filteredData.natural,
    filteredData.geopolitics,
    filteredData.cyberThreats,
    filteredData.gpsOutages,
  ]);

  const shareToastTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const showTemporaryToast = useCallback((msg: string) => {
    if (shareToastTimerRef.current) clearTimeout(shareToastTimerRef.current);
    setShareToast(msg);
    shareToastTimerRef.current = setTimeout(() => {
      shareToastTimerRef.current = null;
      setShareToast(null);
    }, 2_400);
  }, []);

  useEffect(() => {
    return () => {
      if (shareToastTimerRef.current) clearTimeout(shareToastTimerRef.current);
    };
  }, []);

  const requestPanelNav = useCallback(
    (opts: { tab: RightTabId; scanIoc?: string; stockSymbol?: string }) => {
      setDesktopIntelOpen(true);
      if (
        typeof window !== 'undefined' &&
        (window.matchMedia?.('(max-width: 1023px)').matches || window.innerWidth < 1024)
      ) {
        setMobileIntelOpen(true);
      }
      setCurrentRightTab(opts.tab);
      setExternalNavRequest((prev) => ({ seq: (prev?.seq ?? 0) + 1, ...opts }));
    },
    [],
  );

  const handleCopyShareLink = useCallback(() => {
    const url = buildShareableViewUrl({
      lat: effectiveViewLat,
      lon: effectiveViewLon,
      zoom: effectiveViewZoom,
      tab: currentRightTab,
      globe: isGlobe,
    });
    void navigator.clipboard?.writeText(url);
    showTemporaryToast('Đã sao chép liên kết góc nhìn vào Clipboard');
  }, [effectiveViewLat, effectiveViewLon, effectiveViewZoom, currentRightTab, isGlobe, showTemporaryToast]);

  const handleDownloadBriefingMd = useCallback(async () => {
    const { buildExecutiveBriefingMarkdown, downloadBriefingMarkdown } = await import(
      './lib/briefing-export'
    );
    const md = buildExecutiveBriefingMarkdown(data);
    downloadBriefingMarkdown(md);
    showTemporaryToast('Đã xuất tệp Báo cáo Tổng hợp (.md)');
  }, [data, showTemporaryToast]);

  const handlePrintBriefingPdf = useCallback(async () => {
    const { buildExecutiveBriefingMarkdown, printExecutiveBriefing } = await import(
      './lib/briefing-export'
    );
    const md = buildExecutiveBriefingMarkdown(data);
    printExecutiveBriefing(md);
  }, [data]);

  const handleSelectMapFeature = useCallback(
    (item: InspectableFeature) => {
      spotAbortRef.current?.abort();
      setSpotWeatherCoords(null);
      if (isCompactScreen()) {
        setRulerOpen(false);
        setReplayOpen(false);
        setLayerDockCollapseSeq((n) => n + 1);
      }
      setSelectedFeature(item);
    },
    [isCompactScreen, setSelectedFeature],
  );

  const handlePickSpotWeather = useCallback(
    async (lat: number, lon: number) => {
      spotAbortRef.current?.abort();
      const ctrl = new AbortController();
      spotAbortRef.current = ctrl;
      setSelectedFeature(null);
      if (isCompactScreen()) {
        setRulerOpen(false);
        setReplayOpen(false);
        setLayerDockCollapseSeq((n) => n + 1);
      }
      setSpotWeatherCoords({ lat, lon });
      setSpotWeatherLoading(true);
      setSpotWeatherError(null);

      try {
        const resp = await fetch(
          `/api/spot-weather?lat=${encodeURIComponent(lat.toFixed(4))}&lon=${encodeURIComponent(lon.toFixed(4))}`,
          { signal: ctrl.signal },
        );
        const body = (await resp.json()) as SpotWeatherResult & { error?: string };
        if (!resp.ok) {
          throw new Error(body?.error || `HTTP ${resp.status}`);
        }
        if (!ctrl.signal.aborted) {
          setSpotWeatherData(body);
          setSpotWeatherLoading(false);
        }
      } catch (err) {
        if (ctrl.signal.aborted) return;
        setSpotWeatherError(err instanceof Error ? err.message : 'Không thể đo thời tiết điểm này');
        setSpotWeatherLoading(false);
      }
    },
    [isCompactScreen, setSelectedFeature],
  );

  const closeSpotWeather = useCallback(() => {
    spotAbortRef.current?.abort();
    setSpotWeatherCoords(null);
    setSpotWeatherError(null);
  }, []);

  const radarFrames = data?.weatherRadar?.pastFrames ?? EMPTY_RADAR_FRAMES;

  useEffect(() => {
    document.documentElement.dataset.theme = theme;
    const csMeta = document.querySelector('meta[name="color-scheme"]');
    if (csMeta) {
      csMeta.setAttribute('content', theme);
    }
    try {
      window.localStorage?.setItem('world-monitor-theme', theme);
    } catch {
      // Storage can be unavailable in privacy-restricted contexts.
    }
  }, [theme]);

  useEffect(() => {
    try {
      window.localStorage?.setItem('world-monitor-basemap-v2', basemap);
    } catch {
      // Storage can be unavailable in privacy-restricted contexts.
    }
  }, [basemap]);

  useEffect(() => {
    try {
      window.localStorage?.setItem('world-monitor-view-mode', viewMode);
    } catch {
      // Storage can be unavailable in privacy-restricted contexts.
    }
  }, [viewMode]);
  const handleToggleViewMode = useCallback(() => {
    setMobileIntelOpen(false);
    // Live TV / Windy PiPs live on the map surface; close them so hidden video does not keep playing.
    setLiveTvOpen(false);
    setWindyOpen(false);
    setViewMode((v) => (v === 'map' ? 'panel' : 'map'));
  }, []);

  const handleToggleTheme = useCallback(() => {
    const next = theme === 'dark' ? 'light' : 'dark';
    setTheme(next);
    setBasemap(next === 'dark' ? 'dark-matter' : 'voyager');
  }, [theme]);

  const handleToggleGlobe = useCallback(() => setIsGlobe((v) => !v), []);
  const handleChangeBasemap = useCallback((nextBasemap: BasemapTheme) => {
    setBasemap(nextBasemap);
    setTheme(nextBasemap === 'dark-matter' ? 'dark' : 'light');
  }, []);
  const handleToggleDeadReckoning = useCallback(() => setDeadReckoning((v) => !v), [setDeadReckoning]);
  const handleToggleLiveTv = useCallback(() => setLiveTvOpen((v) => !v), []);
  const handleToggleDesktopIntel = useCallback(() => setDesktopIntelOpen((v) => !v), []);
  const handleOpenCommandPalette = useCallback(() => setCommandPaletteOpen(true), []);
  const handleCloseCommandPalette = useCallback(() => setCommandPaletteOpen(false), []);
  const handleAddRulerWaypoint = useCallback((wp: GeodesicWaypoint) => {
    setRulerWaypoints((prev) => [...prev.slice(-7), wp]);
  }, []);
  const handleViewportMoveEnd = useCallback((view: { lat: number; lon: number; zoom: number }) => {
    setMapViewport(view);
  }, []);
  const handleCloseMobileIntel = useCallback(() => {
    setMobileIntelOpen(false);
    mobileIntelButtonRef.current?.focus();
  }, []);
  const defaultRadarIdx = Math.max(
    0,
    radarFrames.reduce((lastPast, f, idx) => (!f.isForecast ? idx : lastPast), 0),
  );
  const resolvedRadarIdx =
    radarFrameIndex >= 0 && radarFrameIndex < radarFrames.length
      ? radarFrameIndex
      : defaultRadarIdx;
  const activeRadarSnapshot = useMemo(() => {
    const radar = data?.weatherRadar;
    const frame = radar?.pastFrames[resolvedRadarIdx];
    return radar && frame
      ? { ...radar, path: frame.path, tileUrlTemplate: frame.tileUrlTemplate, frameTime: frame.time }
      : (radar ?? null);
  }, [data?.weatherRadar, resolvedRadarIdx]);

  useEffect(() => {
    if (!radarPlaying || radarFrames.length <= 1) return;
    const timer = setInterval(() => {
      setRadarFrameIndex((prev) => {
        const cur = prev >= 0 && prev < radarFrames.length ? prev : defaultRadarIdx;
        return (cur + 1) % radarFrames.length;
      });
    }, 850);
    return () => clearInterval(timer);
  }, [radarPlaying, radarFrames.length, defaultRadarIdx]);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if ((e.metaKey || e.ctrlKey) && (e.key === 'k' || e.key === 'K')) {
        e.preventDefault();
        setCommandPaletteOpen((v) => !v);
        return;
      }
      if (e.key === 'Escape') {
        if (commandPaletteOpen) {
          setCommandPaletteOpen(false);
          return;
        }
        if (mobileIntelOpen) {
          setMobileIntelOpen(false);
          mobileIntelButtonRef.current?.focus();
          return;
        }
        if (rulerOpen) {
          setRulerOpen(false);
          return;
        }
        if (replayOpen) {
          setReplayPlaying(false);
          setReplayOpen(false);
          return;
        }
        if (windyOpen) {
          setWindyOpen(false);
          return;
        }
        if (liveTvOpen) {
          setLiveTvOpen(false);
          return;
        }
        spotAbortRef.current?.abort();
        setSpotWeatherCoords(null);
        setSelectedFeature(null);
        return;
      }
      const tag = (e.target as HTMLElement | null)?.tagName;
      const isEditable =
        tag === 'INPUT' ||
        tag === 'TEXTAREA' ||
        tag === 'SELECT' ||
        (e.target as HTMLElement | null)?.isContentEditable;
      if (!isEditable && !e.metaKey && !e.ctrlKey && !e.altKey && (e.key === 'f' || e.key === 'F')) {
        e.preventDefault();
        if (!document.fullscreenElement) {
          void document.documentElement.requestFullscreen?.();
        } else {
          void document.exitFullscreen?.();
        }
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [
    commandPaletteOpen,
    liveTvOpen,
    mobileIntelOpen,
    replayOpen,
    rulerOpen,
    setSelectedFeature,
    windyOpen,
  ]);

  const handleSelectTheater = useCallback(
    (preset: TheaterViewPreset) => {
      setActiveTheaterId(preset.id);
      flyTo(preset.lat, preset.lon, preset.zoom);
    },
    [flyTo],
  );

  const handlePickSearchHit = useCallback(
    (hit: SearchHit) => {
      setSearchQuery('');
      if (hit.inspectable) {
        setSpotWeatherCoords(null);
        setSelectedFeature(hit.inspectable);
      }
      if (hit.lat !== undefined && hit.lon !== undefined) {
        if (viewMode === 'panel') {
          setViewMode('map');
          requestAnimationFrame(() => flyTo(hit.lat!, hit.lon!, 6.2));
        } else {
          flyTo(hit.lat, hit.lon, 6.2);
        }
      } else if (safeHref(hit.url)) {
        window.open(safeHref(hit.url), '_blank', 'noopener,noreferrer');
      }
    },
    [flyTo, setSearchQuery, setSelectedFeature, viewMode],
  );

  const handleToggleRuler = useCallback(() => {
    setRulerOpen((prev) => {
      const next = !prev;
      if (next && isCompactScreen()) {
        setReplayPlaying(false);
        setReplayOpen(false);
        closeSpotWeather();
        setSelectedFeature(null);
        setLayerDockCollapseSeq((n) => n + 1);
      }
      return next;
    });
  }, [closeSpotWeather, isCompactScreen, setSelectedFeature]);

  const handleToggleReplay24h = useCallback(() => {
    setReplayOpen((prev) => {
      const next = !prev;
      if (next) {
        if (replayOffsetHours === 0) setReplayOffsetHours(-12);
        if (isCompactScreen()) {
          setRulerOpen(false);
          closeSpotWeather();
          setSelectedFeature(null);
          setLayerDockCollapseSeq((n) => n + 1);
        }
      } else {
        setReplayPlaying(false);
      }
      return next;
    });
  }, [closeSpotWeather, isCompactScreen, replayOffsetHours, setSelectedFeature]);
  const openWindy = useCallback(() => setWindyOpen(true), []);
  const flyToFromMobile = useCallback((lat: number, lon: number, zoom?: number) => {
    setMobileIntelOpen(false);
    flyTo(lat, lon, zoom);
  }, [flyTo]);
  const openWindyFromMobile = useCallback(() => {
    setMobileIntelOpen(false);
    setWindyOpen(true);
  }, []);
  // Panel-only mode hides the map; switch back first so flyTo runs on a sized canvas.
  const flyToFromPanel = useCallback((lat: number, lon: number, zoom?: number) => {
    setViewMode('map');
    requestAnimationFrame(() => flyTo(lat, lon, zoom));
  }, [flyTo]);
  const openWindyFromPanel = useCallback(() => {
    setViewMode('map');
    setWindyOpen(true);
  }, []);
  const panelOnly = viewMode === 'panel';

  return (
    <div className="app-shell fixed inset-0 flex h-[100dvh] w-[100dvw] flex-col overflow-hidden bg-[#070b12] text-slate-100">
      <TopCommandBar
        isGlobe={isGlobe}
        onToggleGlobe={handleToggleGlobe}
        theme={theme}
        onToggleTheme={handleToggleTheme}
        basemap={basemap}
        onChangeBasemap={handleChangeBasemap}
        theaters={data?.theaters ?? THEATER_PRESETS}
        activeTheaterId={activeTheaterId}
        onSelectTheater={handleSelectTheater}
        timeWindow={timeWindow}
        onChangeTimeWindow={setTimeWindow}
        searchQuery={searchQuery}
        onChangeSearch={setSearchQuery}
        searchResults={searchResults}
        onPickSearchHit={handlePickSearchHit}
        health={data?.health ?? EMPTY_HEALTH}
        refreshingIds={refreshingIds}
        onForceRefresh={forceRefresh}
        quotes={data?.markets.quotes ?? EMPTY_QUOTES}
        crypto={data?.markets.crypto ?? EMPTY_CRYPTO}
        fearGreed={data?.markets.fearGreed ?? null}
        layerCounts={layerCounts}
        streamConnected={streamConnected}
        liveTickCount={liveTickCount}
        priceFlashes={priceFlashes}
        deadReckoning={deadReckoning}
        onToggleDeadReckoning={handleToggleDeadReckoning}
        liveTvOpen={liveTvOpen}
        onToggleLiveTv={handleToggleLiveTv}
        desktopIntelOpen={desktopIntelOpen}
        onToggleDesktopIntel={handleToggleDesktopIntel}
        viewMode={viewMode}
        onToggleViewMode={handleToggleViewMode}
        rulerOpen={rulerOpen}
        onToggleRuler={handleToggleRuler}
        replayOpen={replayOpen}
        onToggleReplay24h={handleToggleReplay24h}
        onOpenCommandPalette={handleOpenCommandPalette}
      />

      {error && (
        <div className="flex items-center justify-between border-b border-rose-500/40 bg-rose-950/75 px-4 py-1.5 text-xs text-rose-200">
          <span className="flex items-center gap-2">
            <WarningDiamond size={15} weight="fill" className="text-rose-400" />
            Lỗi kết nối Backend API: {error}
          </span>
          <button
            type="button"
            onClick={() => void reloadBootstrap()}
            className="inline-flex items-center gap-1 rounded border border-rose-400/40 bg-rose-500/20 px-2 py-0.5 font-medium hover:bg-rose-500/30"
          >
            <ArrowsClockwise size={13} />
            Thử lại
          </button>
        </div>
      )}
      {fastError && (
        <div role="alert" className="border-b border-amber-500/40 bg-amber-950/75 px-4 py-1.5 text-xs text-amber-200">
          Không cập nhật được dữ liệu nhanh: {fastError}. Đang hiển thị dữ liệu trước đó.
        </div>
      )}
      {Object.entries(refreshErrors).map(([id, message]) => (
        <div role="alert" key={id} className="flex items-center justify-between gap-2 border-b border-rose-500/40 bg-rose-950/75 px-4 py-1.5 text-xs text-rose-200">
          <span>Không làm mới được: {message}.</span>
          <button type="button" aria-label="Đóng thông báo" onClick={() => dismissRefreshError(id)} className="px-1 text-base leading-none">
            ×
          </button>
        </div>
      ))}

      <div className="relative flex min-h-0 flex-1 overflow-clip">
        {/* Map Canvas Viewport */}
        <main className={`relative min-w-0 flex-1 overflow-hidden ${panelOnly ? 'hidden' : ''}`}>
          {!panelOnly && (
          <WorldMap
            initialView={mapViewport}
            isGlobe={isGlobe}
            basemap={basemap}
            activeLayers={activeLayers}
            radarOpacity={radarOpacity}
            weatherRadar={activeRadarSnapshot}
            tropicalCyclones={data?.tropicalCyclones ?? null}
            weatherSatellite={data?.weatherSatellite ?? null}
            orbitalSatellites={data?.orbitalSatellites ?? null}
            vessels={filteredData.vessels}
            cyberThreats={replayFilteredLayers.cyberThreats}
            cyberArcs={cyberArcs}
            gpsOutages={replayFilteredLayers.gpsOutages}
            vesselsAnchorMs={vesselsAnchorMs}
            deadReckoning={deadReckoning}
            earthquakes={replayFilteredLayers.earthquakes}
            natural={replayFilteredLayers.natural}
            geopolitics={replayFilteredLayers.geopolitics}
            aiDatacenters={filteredData.aiDatacenters}
            chokepoints={filteredData.chokepoints}
            nuclear={filteredData.nuclear}
            financeCenters={filteredData.financeCenters}
            cables={filteredData.cables}
            vietnamSovereignty={filteredData.vietnamSovereignty}
            vietnamZones={filteredData.vietnamZones}
            vietnamSeaLabels={filteredData.vietnamSeaLabels}
            vietnamEnv={data?.vietnamEnv ?? null}
            showWeatherStations={showWeatherStations}
            showWindParticles={showWindParticles}
            showNightLights={showNightLights}
            spotProbeEnabled={spotProbeEnabled && !rulerOpen}
            spotWeatherPin={spotWeatherCoords}
            rulerActive={rulerOpen}
            rulerWaypoints={rulerWaypoints}
            rangeAnchor={rangeAnchor}
            cameraTarget={cameraTarget}
            onSelectFeature={handleSelectMapFeature}
            onPickSpotWeather={handlePickSpotWeather}
            onAddRulerWaypoint={handleAddRulerWaypoint}
            onViewportMoveEnd={handleViewportMoveEnd}
          />
          )}

          {/* Floating Left Layer Control Dock */}
          <div className="pointer-events-none absolute left-2.5 top-2.5 z-30 flex max-h-[calc(100%-1.25rem)] flex-col gap-2.5 sm:left-3 sm:top-3 sm:z-20 sm:max-h-[calc(100%-1.5rem)]">
            <LayerControlDock
              activeLayers={activeLayers}
              layerCounts={layerCounts}
              onToggleLayer={toggleLayer}
              onSetAllLayers={(enabled) => {
                setAllLayers(enabled);
                if (!enabled) {
                  setShowWindParticles(false);
                  setShowNightLights(false);
                }
              }}
              onApplyPreset={applyLayerPreset}
              radarOpacity={radarOpacity}
              onChangeRadarOpacity={setRadarOpacity}
              weatherRadar={activeRadarSnapshot}
              radarFrames={radarFrames}
              radarFrameIndex={resolvedRadarIdx}
              radarPlaying={radarPlaying}
              onToggleRadarPlay={() => setRadarPlaying((p) => !p)}
              onChangeRadarFrame={(idx) => {
                setRadarPlaying(false);
                setRadarFrameIndex(idx);
              }}
              windyOpen={windyOpen}
              onToggleWindy={() => setWindyOpen((v) => !v)}
              showWindParticles={showWindParticles}
              onToggleWindParticles={() => setShowWindParticles((v) => !v)}
              showNightLights={showNightLights}
              onToggleNightLights={() => setShowNightLights((v) => !v)}
              aisStreamConfigured={data?.aisStreamConfigured}
              collapseSignal={layerDockCollapseSeq}
              onMobileExpand={() => {
                if (isCompactScreen()) {
                  setRulerOpen(false);
                  setReplayOpen(false);
                  closeSpotWeather();
                  setSelectedFeature(null);
                }
              }}
            />
          </div>

          {/* Floating Top-Center 24h Historical Replay Bar & Share Toast (clears left LayerControlDock on lg+) */}
          <div className="pointer-events-none absolute inset-x-0 top-14 z-20 flex flex-col items-center gap-2 px-2.5 sm:px-3 lg:left-[268px] lg:right-3 lg:top-3">
            {shareToast && (
              <div
                role="status"
                className="inline-flex items-center gap-1.5 rounded-lg border border-emerald-500/45 bg-[#0a1220]/95 px-3 py-1.5 font-mono text-xs font-semibold text-emerald-200 shadow-lg backdrop-blur-md"
              >
                <span>{shareToast}</span>
              </div>
            )}
            {replayOpen && (
              <Suspense fallback={null}>
                <LazyTimelineReplayBar
                  open={replayOpen}
                  offsetHours={replayOffsetHours}
                  playing={replayPlaying}
                  visibleEventCount={
                    replayFilteredLayers.earthquakes.length +
                    replayFilteredLayers.natural.length +
                    replayFilteredLayers.geopolitics.length +
                    replayFilteredLayers.cyberThreats.length +
                    replayFilteredLayers.gpsOutages.length
                  }
                  onChangeOffsetHours={(val) => {
                    setReplayPlaying(false);
                    setReplayOffsetHours(val);
                  }}
                  onTogglePlay={() => {
                    if (replayOffsetHours >= 0) setReplayOffsetHours(-24);
                    setReplayPlaying((p) => !p);
                  }}
                  onClose={() => {
                    setReplayPlaying(false);
                    setReplayOffsetHours(0);
                    setReplayOpen(false);
                  }}
                />
              </Suspense>
            )}
          </div>

          {/* Floating Top-Right Breaking Alert Stack & Tactical Geodesic Ruler (steps down below Replay bar when replayOpen is true) */}
          <div
            className={`pointer-events-none absolute inset-x-2.5 top-14 z-20 flex flex-col items-end gap-2.5 sm:left-auto sm:right-3 ${
              replayOpen ? 'lg:top-[82px]' : 'lg:top-3'
            }`}
          >
            {rulerOpen && (
              <Suspense fallback={null}>
                <LazyTacticalRulerHud
                  open={rulerOpen}
                  waypoints={rulerWaypoints}
                  rangeAnchor={rangeAnchor}
                  onAddPresetWaypoint={(wp) => setRulerWaypoints((prev) => [...prev.slice(-7), wp])}
                  onUndoWaypoint={() => setRulerWaypoints((prev) => prev.slice(0, -1))}
                  onClearWaypoints={() => setRulerWaypoints([])}
                  onSelectRangeAnchor={setRangeAnchor}
                  onClose={() => setRulerOpen(false)}
                />
              </Suspense>
            )}
            <LiveAlertStack
              alerts={breakingAlerts}
              onDismiss={dismissAlert}
              onMuteAll={() => {
                setAlertsMuted(true);
              }}
              onFlyTo={flyTo}
            />
          </div>

          {/* Floating Bottom Weather Radar Legend & Controls HUD (clears left LayerControlDock on lg+ so HUDs never overlap) */}
          {activeLayers.weatherRadar && (
            <div
              className={`pointer-events-none absolute bottom-2.5 left-2.5 right-12 z-10 sm:bottom-3 sm:left-3 sm:right-12 sm:justify-center lg:left-[268px] lg:right-12 ${
                selectedFeature || spotWeatherCoords ? 'hidden 2xl:flex 2xl:left-[632px]' : rulerOpen ? 'hidden xl:flex' : 'flex'
              }`}
            >
              <WeatherMapHud
                weatherRadar={activeRadarSnapshot}
                radarFrames={radarFrames}
                radarFrameIndex={resolvedRadarIdx}
                radarPlaying={radarPlaying}
                onToggleRadarPlay={() => setRadarPlaying((p) => !p)}
                onChangeRadarFrame={(idx) => {
                  setRadarPlaying(false);
                  setRadarFrameIndex(idx);
                }}
                showWeatherStations={showWeatherStations}
                onToggleWeatherStations={() => setShowWeatherStations((v) => !v)}
                spotProbeEnabled={spotProbeEnabled}
                onToggleSpotProbe={() => {
                  setSpotProbeEnabled((v) => {
                    if (v) closeSpotWeather();
                    return !v;
                  });
                }}
              />
            </div>
          )}

          {/* Floating Bottom-Left Feature Inspector or Spot Weather Card (clears left LayerControlDock on lg+) */}
          {selectedFeature && (
            <div className="pointer-events-none absolute bottom-3 left-2.5 right-12 z-30 sm:bottom-4 sm:left-3 sm:right-auto sm:z-20 lg:left-[268px]">
              <FeatureInspector
                selected={selectedFeature}
                onClose={() => setSelectedFeature(null)}
                onFlyTo={flyTo}
              />
            </div>
          )}
          {!selectedFeature && spotWeatherCoords && (
            <div className="pointer-events-none absolute bottom-3 left-2.5 right-12 z-30 sm:bottom-4 sm:left-3 sm:right-auto sm:z-20 lg:left-[268px]">
              <SpotWeatherCard
                coords={spotWeatherCoords}
                data={spotWeatherData}
                loading={spotWeatherLoading}
                error={spotWeatherError}
                onRetry={() => {
                  void handlePickSpotWeather(spotWeatherCoords.lat, spotWeatherCoords.lon);
                }}
                onClose={closeSpotWeather}
              />
            </div>
          )}

          {/* Floating Bottom-Right Live News TV & Windy Weather Streamlines PiP */}
          <div className="pointer-events-none absolute bottom-10 right-2.5 z-30 flex max-h-[calc(100%-4rem)] flex-col items-end gap-2.5 overflow-y-auto sm:right-12 sm:z-20 sm:max-h-[calc(100%-3.5rem)]">
            <WindyWeatherWindow open={windyOpen} onClose={() => setWindyOpen(false)} />
            <LiveTvPipWindow open={liveTvOpen} onClose={() => setLiveTvOpen(false)} />
          </div>

          {/* Initial Boot Loading Skeleton Badge */}
          {loading && !data && (
            <div className="pointer-events-none absolute inset-x-0 top-14 z-20 flex justify-center px-3">
              <div className="flex items-center gap-2 rounded-lg border border-slate-800 bg-[#0a1220]/96 px-4 py-2 font-mono text-xs text-cyan-200 shadow-xl">
                <ArrowsClockwise size={15} className="animate-spin text-cyan-400" />
                Đang đồng bộ luồng dữ liệu Realtime từ các trạm Upstream toàn cầu...
              </div>
            </div>
          )}

          {/* Mobile/Tablet Right Panel Toggle Button */}
          <button
            ref={mobileIntelButtonRef}
            type="button"
            onClick={() => setMobileIntelOpen((v) => !v)}
            aria-expanded={mobileIntelOpen}
            aria-controls="mobile-intel-panel"
            className="absolute right-2.5 top-2.5 z-20 inline-flex min-h-10 items-center gap-1.5 rounded-lg border border-slate-800 bg-[#0a1220]/95 px-3 py-1.5 text-xs font-semibold text-cyan-200 shadow-lg lg:hidden"
          >
            <SidebarSimple size={15} />
            <span>{mobileIntelOpen ? 'Đóng Intel' : 'Bảng Intel'}</span>
          </button>
        </main>

        {/* Desktop Right Intelligence Column — single-mounted only on lg+ when mobile sheet is closed */}
        {(panelOnly || (isDesktopViewport && !mobileIntelOpen && desktopIntelOpen)) && (
          <div className={panelOnly ? 'h-full min-w-0 flex-1' : 'hidden h-full shrink-0 lg:block'}>
            <RightIntelPanel
              fullWidth={panelOnly}
              initialTab={currentRightTab}
              markets={data?.markets ?? EMPTY_MARKETS}
              predictions={filteredData.predictions}
              googleTrends={data?.googleTrends}
              news={filteredData.news}
              techCyber={data?.techCyber}
              policyLegal={data?.policyLegal}
              vietnamEnv={data?.vietnamEnv}
              spaceWeather={data?.spaceWeather}
              hptIntel={data?.hptIntel}
              hptSourceStale={data?.health.some((source) => source.id === 'hpt-intel' && (source.status === 'stale' || source.status === 'error'))}
              aiSitrep={data?.aiSitrep}
              regimeHistory={data?.regimeHistory}
              vessels={filteredData.vessels}
              earthquakes={filteredData.earthquakes}
              geopolitics={filteredData.geopolitics}
              cyberThreats={filteredData.cyberThreats}
              threatLayers={data?.layers}
              gpsOutages={filteredData.gpsOutages}
              newsStreamStats={data?.newsStreamStats}
              freshNewsIds={freshNewsIds}
              priceFlashes={priceFlashes}
              predictionFlashes={predictionFlashes}
              refreshingIds={refreshingIds}
              onForceRefresh={forceRefresh}
              streamConnected={streamConnected}
              onFlyToLocation={panelOnly ? flyToFromPanel : flyTo}
              onOpenWindy={panelOnly ? openWindyFromPanel : openWindy}
              externalNavRequest={externalNavRequest}
              onActiveTabChange={setCurrentRightTab}
            />
          </div>
        )}

        {/* Mobile Full-Screen / Slide-Over Right Intelligence Sheet */}
        {mobileIntelOpen && !panelOnly && (
          <div
            id="mobile-intel-panel"
            role="dialog"
            aria-modal="true"
            aria-label="Bảng Intel"
            className="fixed inset-0 z-50 flex flex-col bg-[#090e18] shadow-2xl sm:inset-y-0 sm:left-auto sm:right-0 sm:w-full sm:max-w-[420px] lg:hidden"
          >
            <RightIntelPanel
              initialTab={currentRightTab}
              onClose={handleCloseMobileIntel}
              markets={data?.markets ?? EMPTY_MARKETS}
              predictions={filteredData.predictions}
              googleTrends={data?.googleTrends}
              news={filteredData.news}
              techCyber={data?.techCyber}
              policyLegal={data?.policyLegal}
              vietnamEnv={data?.vietnamEnv}
              spaceWeather={data?.spaceWeather}
              hptIntel={data?.hptIntel}
              hptSourceStale={data?.health.some((source) => source.id === 'hpt-intel' && (source.status === 'stale' || source.status === 'error'))}
              aiSitrep={data?.aiSitrep}
              regimeHistory={data?.regimeHistory}
              vessels={filteredData.vessels}
              earthquakes={filteredData.earthquakes}
              geopolitics={filteredData.geopolitics}
              cyberThreats={filteredData.cyberThreats}
              threatLayers={data?.layers}
              gpsOutages={filteredData.gpsOutages}
              newsStreamStats={data?.newsStreamStats}
              freshNewsIds={freshNewsIds}
              priceFlashes={priceFlashes}
              predictionFlashes={predictionFlashes}
              refreshingIds={refreshingIds}
              onForceRefresh={forceRefresh}
              streamConnected={streamConnected}
              onFlyToLocation={flyToFromMobile}
              onOpenWindy={openWindyFromMobile}
              externalNavRequest={externalNavRequest}
              onActiveTabChange={setCurrentRightTab}
            />
          </div>
        )}
      </div>

      {commandPaletteOpen && (
        <Suspense fallback={null}>
          <LazyCommandPaletteModal
            open={commandPaletteOpen}
            onClose={handleCloseCommandPalette}
            theaters={data?.theaters ?? THEATER_PRESETS}
            activeLayers={activeLayers}
            onSelectTab={(tab) => requestPanelNav({ tab })}
            onFlyTo={flyTo}
            onToggleLayer={toggleLayer}
            onToggleRuler={handleToggleRuler}
            onToggleReplay24h={handleToggleReplay24h}
            onToggleGlobe={() => setIsGlobe((v) => !v)}
            onOpenWindy={openWindy}
            onCopyViewLink={handleCopyShareLink}
            onExportMarkdown={() => {
              void handleDownloadBriefingMd();
            }}
            onPrintBriefing={() => {
              void handlePrintBriefingPdf();
            }}
            onScanIoc={(iocOrCve) => requestPanelNav({ tab: 'techCyber', scanIoc: iocOrCve })}
            onInspectVnStock={(symbol) => requestPanelNav({ tab: 'markets', stockSymbol: symbol })}
          />
        </Suspense>
      )}
    </div>
  );
}
