import { Suspense, lazy, useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { ArrowsClockwise, WarningDiamond } from '@phosphor-icons/react';
import type { CryptoQuote, MarketQuote, MarketSnapshot, SourceHealth } from '@shared/types';
import { LiveAlertStack } from './components/LiveOverlays';
import { RightIntelPanel } from './components/RightIntelPanel';
import type { RightTabId } from './components/right-panel/shared';
import { TopCommandBar } from './components/TopCommandBar';
import { type SearchHit, useMonitorData } from './hooks/useMonitorData';
import { safeHref } from './lib/safe-href';
import { scheduleBackgroundTask } from './lib/scheduler';
import { buildShareableViewUrl, parseUrlViewHash, serializeUrlViewHash } from './lib/url-state';

const LazyCommandPaletteModal = lazy(() =>
  import('./components/CommandPaletteModal').then((m) => ({ default: m.CommandPaletteModal })),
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

export function App() {
  const {
    data,
    filteredData,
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
    searchQuery,
    setSearchQuery,
    searchResults,
    forceRefresh,
    reloadBootstrap,
  } = useMonitorData();

  const initialUrlState = useMemo(
    () => (typeof window !== 'undefined' ? parseUrlViewHash(window.location.hash) : {}),
    [],
  );

  const [theme, setTheme] = useState<'light' | 'dark'>(() => {
    if (typeof window === 'undefined') return 'light';
    try {
      const saved = window.localStorage?.getItem('world-monitor-theme');
      return saved === 'dark' || saved === 'light' ? saved : 'light';
    } catch {
      return 'light';
    }
  });

  // Command Palette ⌘K, Controlled Tab Sync & URL Deep-Link
  const [commandPaletteOpen, setCommandPaletteOpen] = useState<boolean>(false);
  const [currentRightTab, setCurrentRightTab] = useState<RightTabId>(() => initialUrlState.tab ?? 'intel');
  const [externalNavRequest, setExternalNavRequest] = useState<{
    seq: number;
    tab: RightTabId;
    scanIoc?: string;
    stockSymbol?: string;
  } | null>(() => (initialUrlState.tab ? { seq: 1, tab: initialUrlState.tab } : null));
  const [shareToast, setShareToast] = useState<string | null>(null);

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
    if (typeof window === 'undefined' || !window.history?.replaceState) return;
    return scheduleBackgroundTask(
      () => {
        const nextHash = serializeUrlViewHash({ tab: currentRightTab });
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
  }, [currentRightTab]);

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
      setCurrentRightTab(opts.tab);
      setExternalNavRequest((prev) => ({ seq: (prev?.seq ?? 0) + 1, ...opts }));
    },
    [],
  );

  const handleCopyShareLink = useCallback(() => {
    const url = buildShareableViewUrl({ tab: currentRightTab });
    void navigator.clipboard?.writeText(url);
    showTemporaryToast('Đã sao chép liên kết vào Clipboard');
  }, [currentRightTab, showTemporaryToast]);

  const handleDownloadBriefingMd = useCallback(async () => {
    const { buildExecutiveBriefingMarkdown, downloadBriefingMarkdown } = await import(
      './lib/briefing-export'
    );
    const md = buildExecutiveBriefingMarkdown(data);
    downloadBriefingMarkdown(md);
    showTemporaryToast('Đã xuất tệp Báo cáo Tổng hợp (.md)');
  }, [data, showTemporaryToast]);

  const handlePrintBriefingPdf = useCallback(async () => {
    const popup =
      typeof window !== 'undefined' ? window.open('', '_blank', 'width=900,height=760') : null;
    try {
      const { buildExecutiveBriefingMarkdown, printExecutiveBriefing } = await import(
        './lib/briefing-export'
      );
      const md = buildExecutiveBriefingMarkdown(data);
      printExecutiveBriefing(md, popup);
    } catch {
      popup?.close();
    }
  }, [data]);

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

  const handleToggleTheme = useCallback(() => {
    setTheme((t) => (t === 'dark' ? 'light' : 'dark'));
  }, []);
  const handleOpenCommandPalette = useCallback(() => setCommandPaletteOpen(true), []);
  const handleCloseCommandPalette = useCallback(() => setCommandPaletteOpen(false), []);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if ((e.metaKey || e.ctrlKey) && (e.key === 'k' || e.key === 'K')) {
        e.preventDefault();
        setCommandPaletteOpen((v) => !v);
        return;
      }
      if (e.key === 'Escape') {
        if (commandPaletteOpen) setCommandPaletteOpen(false);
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
  }, [commandPaletteOpen]);

  const handlePickSearchHit = useCallback(
    (hit: SearchHit) => {
      setSearchQuery('');
      const href = safeHref(hit.url);
      if (href) window.open(href, '_blank', 'noopener,noreferrer');
    },
    [setSearchQuery],
  );

  return (
    <div className="app-shell fixed inset-0 flex h-[100dvh] w-[100dvw] flex-col overflow-hidden bg-[#070b12] text-slate-100">
      <TopCommandBar
        theme={theme}
        onToggleTheme={handleToggleTheme}
        searchQuery={searchQuery}
        onChangeSearch={setSearchQuery}
        searchResults={searchResults}
        onPickSearchHit={handlePickSearchHit}
        health={data?.health ?? EMPTY_HEALTH}
        refreshingIds={refreshingIds}
        onForceRefresh={forceRefresh}
        quotes={data?.markets.quotes ?? EMPTY_QUOTES}
        crypto={data?.markets.crypto ?? EMPTY_CRYPTO}
        vnGold={data?.markets.vnGold}
        vnFuel={data?.markets.vnFuel}
        streamConnected={streamConnected}
        liveTickCount={liveTickCount}
        priceFlashes={priceFlashes}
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
        <div className="h-full min-w-0 flex-1">
          <RightIntelPanel
            fullWidth
            initialTab={currentRightTab}
            markets={data?.markets ?? EMPTY_MARKETS}
            predictions={filteredData.predictions}
            googleTrends={data?.googleTrends}
            worldAttention={data?.worldAttention}
            news={filteredData.news}
            techCyber={data?.techCyber}
            techEvents={data?.techEvents}
            aiBubble={data?.aiBubble}
            aiForecasts={data?.aiForecasts}
            portWatch={data?.portWatch}
            policyLegal={data?.policyLegal}
            vietnamEnv={data?.vietnamEnv}
            spaceWeather={data?.spaceWeather}
            cloudflareRadar={data?.cloudflareRadar}
            hptIntel={data?.hptIntel}
            hptSourceStale={data?.health.some((source) => source.id === 'hpt-intel' && (source.status === 'stale' || source.status === 'error'))}
            aiSitrep={data?.aiSitrep}
            regimeHistory={data?.regimeHistory}
            signalIntel={data?.signalIntel}
            forecastVerification={data?.forecastVerification}
            vessels={filteredData.vessels}
            geopolitics={filteredData.geopolitics}
            cyberThreats={filteredData.cyberThreats}
            gpsOutages={filteredData.gpsOutages}
            earthquakes={filteredData.earthquakes}
            natural={filteredData.natural}
            newsStreamStats={data?.newsStreamStats}
            freshNewsIds={freshNewsIds}
            priceFlashes={priceFlashes}
            predictionFlashes={predictionFlashes}
            refreshingIds={refreshingIds}
            onForceRefresh={forceRefresh}
            streamConnected={streamConnected}
            externalNavRequest={externalNavRequest}
            onActiveTabChange={setCurrentRightTab}
          />
        </div>

        {/* Floating top-right breaking alerts and share toast */}
        <div className="pointer-events-none absolute right-3 top-3 z-20 flex flex-col items-end gap-2.5">
          {shareToast && (
            <div
              role="status"
              className="inline-flex items-center gap-1.5 rounded-lg border border-emerald-500/45 bg-[#0a1220]/95 px-3 py-1.5 font-mono text-xs font-semibold text-emerald-200 shadow-lg backdrop-blur-md"
            >
              <span>{shareToast}</span>
            </div>
          )}
          <LiveAlertStack alerts={breakingAlerts} onDismiss={dismissAlert} onMuteAll={() => setAlertsMuted(true)} />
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
      </div>

      {commandPaletteOpen && (
        <Suspense fallback={null}>
          <LazyCommandPaletteModal
            open={commandPaletteOpen}
            onClose={handleCloseCommandPalette}
            onSelectTab={(tab) => requestPanelNav({ tab })}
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
