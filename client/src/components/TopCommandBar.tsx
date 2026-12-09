import { memo, useEffect, useRef, useState } from 'react';
import {
  ArrowClockwise,
  ArrowsClockwise,
  Broadcast,
  CheckCircle,
  Clock,
  ClockCounterClockwise,
  Command,
  Compass,
  CornersIn,
  CornersOut,
  Cube,
  Globe,
  Lightning,
  MagnifyingGlass,
  MapTrifold,
  NavigationArrow,
  Pulse,
  Ruler,
  Rows,
  SidebarSimple,
  Sun,
  Moon,
  Television,
  WarningCircle,
  X,
} from '@phosphor-icons/react';
import type {
  BasemapTheme,
  CollectorId,
  CryptoQuote,
  FearGreedSnapshot,
  MapLayerId,
  MarketQuote,
  SourceHealth,
  TheaterViewPreset,
  TimeWindow,
} from '@shared/types';
import type { FlashDirection, SearchHit } from '../hooks/useMonitorData';

interface TopCommandBarProps {
  isGlobe: boolean;
  onToggleGlobe: () => void;
  theme: 'light' | 'dark';
  onToggleTheme: () => void;
  basemap: BasemapTheme;
  onChangeBasemap: (theme: BasemapTheme) => void;
  theaters: readonly TheaterViewPreset[];
  activeTheaterId: string;
  onSelectTheater: (preset: TheaterViewPreset) => void;
  timeWindow: TimeWindow;
  onChangeTimeWindow: (tw: TimeWindow) => void;
  searchQuery: string;
  onChangeSearch: (q: string) => void;
  searchResults: SearchHit[];
  onPickSearchHit: (hit: SearchHit) => void;
  health: SourceHealth[];
  refreshingIds: Set<string>;
  onForceRefresh: (id: CollectorId | 'polymarket-news') => void;
  quotes: MarketQuote[];
  crypto: CryptoQuote[];
  fearGreed: FearGreedSnapshot | null;
  layerCounts: Record<MapLayerId, number>;
  streamConnected: boolean;
  liveTickCount: number;
  priceFlashes: Record<string, FlashDirection>;
  deadReckoning: boolean;
  onToggleDeadReckoning: () => void;
  liveTvOpen: boolean;
  onToggleLiveTv: () => void;
  desktopIntelOpen?: boolean;
  onToggleDesktopIntel?: () => void;
  viewMode?: 'map' | 'panel';
  onToggleViewMode?: () => void;
  rulerOpen?: boolean;
  onToggleRuler?: () => void;
  replayOpen?: boolean;
  onToggleReplay24h?: () => void;
  onOpenCommandPalette?: () => void;
}

const TIME_OPTIONS: ReadonlyArray<{ id: TimeWindow; label: string }> = [
  { id: '6h', label: '6H' },
  { id: '24h', label: '24H' },
  { id: '7d', label: '7D' },
  { id: 'all', label: 'ALL' },
];

const LiveClockLine = memo(function LiveClockLine() {
  const [nowTime, setNowTime] = useState(() => new Date());

  useEffect(() => {
    const t = setInterval(() => {
      if (typeof document !== 'undefined' && document.hidden) return;
      setNowTime(new Date());
    }, 1000);
    return () => clearInterval(t);
  }, []);

  const vnClock = nowTime.toLocaleTimeString('en-GB', {
    timeZone: 'Asia/Ho_Chi_Minh',
    hour: '2-digit',
    minute: '2-digit',
    second: '2-digit',
  });
  const utcClock = nowTime.toLocaleTimeString('en-GB', {
    timeZone: 'UTC',
    hour: '2-digit',
    minute: '2-digit',
  });

  return (
    <div className="font-mono text-[11px] text-slate-400 tabular-nums">
      VN {vnClock} · UTC {utcClock}
    </div>
  );
});

export const TopCommandBar = memo(function TopCommandBar({
  isGlobe,
  onToggleGlobe,
  theme,
  onToggleTheme,
  basemap,
  onChangeBasemap,
  theaters,
  activeTheaterId,
  onSelectTheater,
  timeWindow,
  onChangeTimeWindow,
  searchQuery,
  onChangeSearch,
  searchResults,
  onPickSearchHit,
  health,
  refreshingIds,
  onForceRefresh,
  quotes,
  crypto,
  fearGreed,
  layerCounts,
  streamConnected,
  liveTickCount,
  priceFlashes,
  deadReckoning,
  onToggleDeadReckoning,
  liveTvOpen,
  onToggleLiveTv,
  desktopIntelOpen = true,
  onToggleDesktopIntel,
  viewMode = 'map',
  onToggleViewMode,
  rulerOpen = false,
  onToggleRuler,
  replayOpen = false,
  onToggleReplay24h,
  onOpenCommandPalette,
}: TopCommandBarProps) {
  const [healthOpen, setHealthOpen] = useState(false);
  const [searchFocused, setSearchFocused] = useState(false);
  const [isFullscreen, setIsFullscreen] = useState(false);
  const searchInputRef = useRef<HTMLInputElement | null>(null);

  useEffect(() => {
    const onFsChange = () => {
      setIsFullscreen(Boolean(document.fullscreenElement));
    };
    document.addEventListener('fullscreenchange', onFsChange);
    return () => document.removeEventListener('fullscreenchange', onFsChange);
  }, []);

  const toggleFullscreen = () => {
    if (!document.fullscreenElement) {
      void document.documentElement.requestFullscreen?.();
    } else {
      void document.exitFullscreen?.();
    }
  };

  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (
        e.key === '/' &&
        !e.metaKey &&
        !e.ctrlKey &&
        !e.altKey &&
        document.activeElement !== searchInputRef.current
      ) {
        const activeEl = document.activeElement as HTMLElement | null;
        const tag = activeEl?.tagName;
        if (tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT' || activeEl?.isContentEditable) {
          return;
        }
        e.preventDefault();
        searchInputRef.current?.focus();
      }
      if (e.key === 'Escape') {
        setHealthOpen(false);
        setSearchFocused(false);
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, []);

  const okCount = health.filter((h) => h.status === 'ok').length;
  const staleCount = health.filter((h) => h.status === 'stale').length;
  const errorCount = health.filter((h) => h.status === 'error').length;
  const warmingCount = health.filter((h) => h.status === 'warming').length;

  const findQuote = (sym: string) => quotes.find((q) => q.symbol === sym);
  const usdVnd = findQuote('USD/VND');
  const vnIdx = findQuote('VN-Index') ?? findQuote('VNM ETF');
  const sp500 = findQuote('S&P 500');
  const gold = findQuote('Gold');
  const brent = findQuote('Brent Crude');
  const btc = crypto.find((c) => c.symbol === 'BTC');
  const eth = crypto.find((c) => c.symbol === 'ETH');
  const sol = crypto.find((c) => c.symbol === 'SOL');

  const tickerItems = [
    usdVnd && { key: 'USD/VND', label: 'USD/VND', price: usdVnd.price.toLocaleString('en-US'), chg: usdVnd.changePercent24h, highlight: true },
    vnIdx && { key: vnIdx.symbol, label: vnIdx.symbol, price: vnIdx.price.toLocaleString('en-US'), chg: vnIdx.changePercent24h, highlight: true },
    btc && { key: 'BTC', label: 'BTC', price: `$${btc.priceUsd.toLocaleString('en-US', { maximumFractionDigits: 0 })}`, chg: btc.changePercent24h },
    eth && { key: 'ETH', label: 'ETH', price: `$${eth.priceUsd.toLocaleString('en-US', { maximumFractionDigits: 2 })}`, chg: eth.changePercent24h },
    sol && { key: 'SOL', label: 'SOL', price: `$${sol.priceUsd.toLocaleString('en-US', { maximumFractionDigits: 2 })}`, chg: sol.changePercent24h },
    gold && { key: 'Gold', label: 'GOLD', price: `$${gold.price.toLocaleString('en-US', { maximumFractionDigits: 2 })}`, chg: gold.changePercent24h },
    sp500 && { key: 'S&P 500', label: 'S&P 500', price: sp500.price.toLocaleString('en-US'), chg: sp500.changePercent24h },
    brent && { key: 'Brent Crude', label: 'BRENT', price: `$${brent.price.toFixed(2)}`, chg: brent.changePercent24h },
  ].filter((x): x is NonNullable<typeof x> => Boolean(x));

  return (
    <header className="top-command-bar relative z-30 shrink-0 border-b border-slate-800 bg-[#090e18]/98 select-none">
      {/* Row 1: Brand + Unified Search + Restrained Map Controls */}
      <div className="flex flex-wrap items-center justify-between gap-1.5 px-2.5 py-1.5 sm:gap-2 sm:px-3">
        <div className="flex items-center gap-2.5">
          <div className="flex h-7 w-7 shrink-0 items-center justify-center rounded-md border border-cyan-500/40 bg-cyan-500/12 text-cyan-300">
            <Compass size={16} weight="duotone" />
          </div>
          <div>
            <div className="flex items-center gap-1.5">
              <span className="font-mono text-xs font-bold tracking-wide text-slate-100">
                WORLD MONITOR
              </span>
              <span
                className={`inline-flex items-center gap-1 rounded border px-1.5 py-0.2 font-mono text-[10px] font-semibold ${
                  streamConnected
                    ? 'border-emerald-500/40 bg-emerald-500/12 text-emerald-300'
                    : 'border-amber-500/40 bg-amber-500/12 text-amber-300'
                }`}
                title="Luồng đẩy trực tiếp SSE + Binance WebSocket 1s"
              >
                <Broadcast size={10} className={streamConnected ? 'animate-pulse text-emerald-400' : ''} />
                <span className="sm:hidden">{streamConnected ? 'LIVE' : 'SYNC'}</span>
                <span className="hidden sm:inline tabular-nums">
                  {streamConnected ? `LIVE · ${liveTickCount}` : 'ĐANG KẾT NỐI'}
                </span>
              </span>
            </div>
            <div className="hidden sm:block">
              <LiveClockLine />
            </div>
          </div>
        </div>

        <div className="mask-scroll-right flex w-full items-center gap-1 overflow-x-auto py-0.5 lg:w-auto lg:overflow-visible lg:py-0 [scrollbar-width:none] [&::-webkit-scrollbar]:hidden">
          {/* Unified Instant Search */}
          <search
            className="relative w-36 shrink-0 sm:w-52"
            onBlur={(e) => {
              if (!e.currentTarget.contains(e.relatedTarget as Node | null)) {
                setSearchFocused(false);
              }
            }}
          >
            <MagnifyingGlass
              size={13}
              className="pointer-events-none absolute left-2.5 top-1/2 -translate-y-1/2 text-slate-400"
            />
            <input
              ref={searchInputRef}
              id="global-monitor-search"
              name="globalSearch"
              type="text"
              value={searchQuery}
              onFocus={() => setSearchFocused(true)}
              onChange={(e) => onChangeSearch(e.target.value)}
              placeholder="Tìm tàu, tin... (/)"
              aria-label="Tìm kiếm toàn cục"
              className="min-h-8 w-full rounded-md border border-slate-700/85 bg-[#0a1220] py-1 pl-7 pr-6 text-base text-slate-100 placeholder:text-slate-500 focus:border-cyan-400 focus:outline-none sm:min-h-7 sm:text-xs"
            />
            {searchQuery && (
              <button
                type="button"
                onClick={() => onChangeSearch('')}
                aria-label="Xóa tìm kiếm"
                className="absolute right-1 top-1/2 flex h-6 w-6 -translate-y-1/2 items-center justify-center rounded text-slate-400 hover:text-slate-200"
              >
                <X size={12} />
              </button>
            )}

            {searchFocused && searchQuery.trim().length > 0 && (
              <div className="fixed inset-x-2 top-20 z-50 max-h-80 overflow-y-auto rounded-lg border border-slate-700 bg-[#0a1220] p-1 shadow-xl sm:absolute sm:inset-x-0 sm:top-full sm:mt-1.5">
                {searchResults.length === 0 ? (
                  <div className="px-3 py-4 text-center text-xs text-slate-400">
                    Không tìm thấy kết quả cho &ldquo;{searchQuery}&rdquo;
                  </div>
                ) : (
                  searchResults.map((hit) => (
                    <button
                      key={hit.id}
                      type="button"
                      onMouseDown={(e) => e.preventDefault()}
                      onClick={() => {
                        onPickSearchHit(hit);
                        setSearchFocused(false);
                      }}
                      className="flex min-h-9 w-full items-start gap-2 rounded-md px-2.5 py-1.5 text-left transition hover:bg-slate-800/75"
                    >
                      <span className="mt-0.5 shrink-0 rounded border border-cyan-500/30 bg-cyan-500/10 px-1.5 py-0.2 font-mono text-[10px] font-semibold text-cyan-300">
                        {hit.badge}
                      </span>
                      <div className="min-w-0 flex-1">
                        <div className="truncate text-xs font-medium text-slate-100">{hit.title}</div>
                        <div className="truncate text-[11px] text-slate-400">{hit.subtitle}</div>
                      </div>
                    </button>
                  ))
                )}
              </div>
            )}
          </search>

          {/* Time Window Filter */}
          <div className="flex shrink-0 items-center rounded-md border border-slate-800 bg-[#0a1220] p-0.5" role="group" aria-label="Bộ lọc thời gian">
            <Clock size={12} className="mx-1 hidden text-slate-400 sm:block" />
            {TIME_OPTIONS.map((opt) => (
              <button
                key={opt.id}
                type="button"
                onClick={() => onChangeTimeWindow(opt.id)}
                aria-pressed={timeWindow === opt.id}
                className={`min-h-7 rounded px-1.5 py-0.5 font-mono text-[11px] font-medium transition sm:min-h-6 ${
                  timeWindow === opt.id
                    ? 'bg-cyan-500/20 font-semibold text-cyan-200'
                    : 'text-slate-400 hover:text-slate-200'
                }`}
              >
                {opt.label}
              </button>
            ))}
          </div>

          {/* Map-only controls: hidden in panel-only view mode */}
          {viewMode === 'map' && (
          <>
          {/* Dead-Reckoning Live Motion Toggle */}
          <button
            type="button"
            onClick={onToggleDeadReckoning}
            aria-label="Trượt mượt"
            title="Ngoại suy chuyển động mượt (Dead-Reckoning) cho Tàu hàng & Dầu AIS theo vận tốc thực"
            className={`hidden min-h-7 shrink-0 items-center gap-1 rounded-md border px-2 py-1 text-[11px] font-medium transition sm:inline-flex ${
              deadReckoning
                ? 'border-cyan-500/45 bg-cyan-500/15 text-cyan-200'
                : 'border-slate-800 bg-[#0a1220] text-slate-400 hover:text-slate-200'
            }`}
          >
            <NavigationArrow size={12} weight={deadReckoning ? 'fill' : 'regular'} />
            <span className="hidden 2xl:inline">Trượt mượt</span>
          </button>

          {/* Live TV PiP Toggle */}
          <button
            type="button"
            onClick={onToggleLiveTv}
            aria-pressed={liveTvOpen}
            aria-label="Mở hoặc đóng truyền hình trực tiếp Live TV"
            title="Mở cửa sổ truyền hình tin tức quốc tế trực tiếp (DW / France24 / Al Jazeera)"
            className={`inline-flex min-h-8 min-w-8 shrink-0 items-center justify-center gap-1 rounded-md border px-2 py-1 text-[11px] font-medium transition sm:min-h-7 sm:min-w-0 ${
              liveTvOpen
                ? 'border-cyan-500/50 bg-cyan-500/18 text-cyan-200'
                : 'border-slate-800 bg-[#0a1220] text-slate-300 hover:border-slate-700'
            }`}
          >
            <Television size={14} />
            <span className="hidden md:inline">Live TV</span>
          </button>

          {onToggleRuler && (
            <button
              type="button"
              onClick={onToggleRuler}
              aria-pressed={rulerOpen}
              aria-label="Bật hoặc tắt thước đo hải lý và vòng bán kính EEZ"
              title="Thước đo Hải lý (nm/km), Phương vị, ETA & Vòng bán kính 200nm EEZ"
              className={`inline-flex min-h-8 min-w-8 shrink-0 items-center justify-center gap-1 rounded-md border px-2 py-1 text-[11px] font-medium transition sm:min-h-7 sm:min-w-0 ${
                rulerOpen
                  ? 'border-cyan-500/50 bg-cyan-500/18 text-cyan-200'
                  : 'border-slate-800 bg-[#0a1220] text-slate-300 hover:border-cyan-500/45 hover:text-cyan-200'
              }`}
            >
              <Ruler size={14} />
              <span className="hidden 2xl:inline">Đo hải lý</span>
            </button>
          )}

          {onToggleReplay24h && (
            <button
              type="button"
              onClick={onToggleReplay24h}
              aria-pressed={replayOpen}
              aria-label="Bật hoặc tắt thanh tua ngược diễn biến 24 giờ"
              title="Tua ngược & Phát lại diễn biến 24 giờ trên bản đồ"
              className={`inline-flex min-h-8 min-w-8 shrink-0 items-center justify-center gap-1 rounded-md border px-2 py-1 text-[11px] font-medium transition sm:min-h-7 sm:min-w-0 ${
                replayOpen
                  ? 'border-cyan-500/50 bg-cyan-500/18 text-cyan-200'
                  : 'border-slate-800 bg-[#0a1220] text-slate-300 hover:border-cyan-500/45 hover:text-cyan-200'
              }`}
            >
              <ClockCounterClockwise size={14} />
              <span className="hidden 2xl:inline">Tua 24h</span>
            </button>
          )}
          </>
          )}

          {onOpenCommandPalette && (
            <button
              type="button"
              onClick={onOpenCommandPalette}
              aria-label="Mở hộp lệnh nhanh (Cmd+K hoặc Ctrl+K)"
              title="Mở Hộp lệnh nhanh (⌘K / Ctrl+K) - Tìm nhanh tọa độ, mã CK, quét CVE, xuất báo cáo"
              className="inline-flex min-h-8 min-w-8 shrink-0 items-center justify-center gap-0.5 rounded-md border border-cyan-500/35 bg-cyan-500/10 px-2 py-1 font-mono text-[11px] font-semibold text-cyan-200 transition hover:bg-cyan-500/20 sm:min-h-7 sm:min-w-0"
            >
              <Command size={12} />
              <span>K</span>
            </button>
          )}

          {viewMode === 'map' && (
          <>
          {/* 2D Mercator <-> 3D Globe Toggle */}
          <button
            type="button"
            onClick={onToggleGlobe}
            className={`inline-flex min-h-8 shrink-0 items-center gap-1 rounded-md border px-2 py-1 font-mono text-[11px] font-semibold transition active:scale-[0.98] sm:min-h-7 ${
              isGlobe
                ? 'border-cyan-500/50 bg-cyan-500/18 text-cyan-200'
                : 'border-slate-800 bg-[#0a1220] text-slate-200 hover:border-slate-700'
            }`}
          >
            {isGlobe ? <Globe size={14} weight="duotone" className="text-cyan-300" /> : <MapTrifold size={14} />}
            <span>{isGlobe ? '3D' : '2D'}</span>
            <Cube size={11} className="hidden opacity-60 sm:inline" />
          </button>

          {/* Basemap Selector */}
          <select
            id="basemap-theme-select"
            name="basemapTheme"
            aria-label="Chọn bản đồ nền"
            value={basemap}
            onChange={(e) => onChangeBasemap(e.target.value as BasemapTheme)}
            className="hidden min-h-7 shrink-0 rounded-md border border-slate-800 bg-[#0a1220] px-2 py-1 text-[11px] text-slate-300 focus:border-cyan-400 focus:outline-none md:block"
          >
            <option value="dark-matter">Dark Matter</option>
            <option value="voyager">Voyager</option>
            <option value="positron">Positron Light</option>
          </select>
          </>
          )}

          {/* Application Theme Toggle */}
          <button
            type="button"
            onClick={onToggleTheme}
            title={theme === 'light' ? 'Chuyển sang giao diện tối' : 'Chuyển sang giao diện sáng'}
            aria-label={theme === 'light' ? 'Chuyển sang giao diện tối' : 'Chuyển sang giao diện sáng'}
            className="inline-flex min-h-8 min-w-8 shrink-0 items-center justify-center gap-1 rounded-md border border-slate-800 bg-[#0a1220] px-2 py-1 text-[11px] font-medium text-slate-300 transition hover:border-cyan-500/45 hover:text-cyan-200 sm:min-h-7 sm:min-w-0"
          >
            {theme === 'light' ? <Moon size={14} weight="duotone" /> : <Sun size={14} weight="duotone" />}
            <span className="hidden 2xl:inline">{theme === 'light' ? 'Tối' : 'Sáng'}</span>
          </button>

          {/* View Mode: Map + Panel vs Panel-only (no map) */}
          {onToggleViewMode && (
            <button
              type="button"
              onClick={onToggleViewMode}
              aria-pressed={viewMode === 'panel'}
              title={viewMode === 'panel' ? 'Quay lại chế độ Bản đồ + Bảng' : 'Chế độ chỉ Bảng (ẩn bản đồ, bảng toàn màn hình)'}
              aria-label={viewMode === 'panel' ? 'Chế độ bản đồ' : 'Chế độ chỉ bảng'}
              className={`inline-flex min-h-8 min-w-8 shrink-0 items-center justify-center gap-1 rounded-md border px-2 py-1 text-[11px] font-medium transition sm:min-h-7 sm:min-w-0 ${
                viewMode === 'panel'
                  ? 'border-cyan-500/50 bg-cyan-500/18 text-cyan-200'
                  : 'border-slate-800 bg-[#0a1220] text-slate-300 hover:border-cyan-500/45 hover:text-cyan-200'
              }`}
            >
              {viewMode === 'panel' ? <MapTrifold size={14} weight="duotone" /> : <Rows size={14} weight="duotone" />}
              <span className="hidden 2xl:inline">{viewMode === 'panel' ? 'Bản đồ' : 'Chỉ bảng'}</span>
            </button>
          )}

          {/* Desktop Right Intel Panel Collapse/Expand (Full-Map Mode) */}
          {onToggleDesktopIntel && viewMode === 'map' && (
            <button
              type="button"
              onClick={onToggleDesktopIntel}
              aria-label={desktopIntelOpen ? 'Ẩn bảng' : 'Hiện bảng'}
              title={desktopIntelOpen ? 'Thu gọn Bảng Intel để mở rộng Bản đồ toàn khung' : 'Hiện lại Bảng Intel bên phải'}
              className={`hidden min-h-7 shrink-0 items-center gap-1 rounded-md border px-2 py-1 text-[11px] font-medium transition lg:inline-flex ${
                desktopIntelOpen
                  ? 'border-slate-800 bg-[#0a1220] text-slate-300 hover:border-cyan-500/45 hover:text-cyan-200'
                  : 'border-cyan-500/50 bg-cyan-500/18 text-cyan-200'
              }`}
            >
              <SidebarSimple size={14} weight={desktopIntelOpen ? 'duotone' : 'regular'} />
              <span className="hidden 2xl:inline">{desktopIntelOpen ? 'Ẩn bảng' : 'Hiện bảng'}</span>
            </button>
          )}

          {/* Browser Native Fullscreen Toggle */}
          <button
            type="button"
            onClick={toggleFullscreen}
            title={isFullscreen ? 'Thoát Toàn màn hình (Esc)' : 'Mở Toàn màn hình (Phím F)'}
            aria-label={isFullscreen ? 'Thoát toàn màn hình' : 'Toàn màn hình'}
            className={`hidden min-h-7 shrink-0 items-center gap-1 rounded-md border px-2 py-1 text-[11px] font-medium transition sm:inline-flex ${
              isFullscreen
                ? 'border-cyan-500/50 bg-cyan-500/18 text-cyan-200'
                : 'border-slate-800 bg-[#0a1220] text-slate-300 hover:border-cyan-500/45 hover:text-cyan-200'
            }`}
          >
            {isFullscreen ? <CornersIn size={14} /> : <CornersOut size={14} />}
          </button>

          {/* Upstream Health Diagnostics Pill & Popover */}
          <div className="relative shrink-0">
            <button
              type="button"
              onClick={() => {
                setHealthOpen((v) => !v);
              }}
              aria-label={`Trạng thái nguồn dữ liệu: ${okCount} trên ${health.length || 10} hoạt động tốt`}
              className="inline-flex min-h-8 items-center gap-1.5 rounded-md border border-slate-800 bg-[#0a1220] px-2 py-1 font-mono text-[11px] text-slate-200 transition hover:border-cyan-500/40 sm:min-h-7"
            >
              <span
                className={`h-2 w-2 rounded-full ${
                  errorCount > 0
                    ? 'bg-rose-500'
                    : warmingCount > 0 || staleCount > 0
                      ? 'bg-amber-400 animate-pulse'
                      : 'bg-emerald-400'
                }`}
              />
              <span className="tabular-nums">
                {okCount}/{health.length || 10}
              </span>
            </button>

            {healthOpen && (
              <div className="fixed right-2.5 top-20 z-50 w-[min(355px,calc(100vw-1.25rem))] rounded-lg border border-slate-700 bg-[#0a1220] p-3 shadow-xl sm:absolute sm:right-0 sm:top-full sm:mt-1.5">
                <div className="flex items-center justify-between border-b border-slate-800 pb-2">
                  <div>
                    <div className="text-xs font-semibold text-slate-100">
                      Trạng thái nguồn dữ liệu Upstream
                    </div>
                    <div className="text-[11px] text-slate-400">
                      SSE Push · Binance WS · Cache dự phòng 2 tầng
                    </div>
                  </div>
                  <button
                    type="button"
                    onClick={() => setHealthOpen(false)}
                    className="rounded p-1 text-slate-400 hover:bg-slate-800 hover:text-slate-100"
                  >
                    <X size={14} />
                  </button>
                </div>

                <div className="mt-2 max-h-80 space-y-1.5 overflow-y-auto pr-0.5">
                  {health.map((src) => {
                    const isRefreshing = refreshingIds.has(src.id);
                    return (
                      <div
                        key={src.id}
                        className="flex items-center justify-between gap-2 rounded-md border border-slate-800 bg-slate-900/65 px-2.5 py-1.5"
                      >
                        <div className="min-w-0 flex-1">
                          <div className="flex items-center gap-1.5">
                            {src.status === 'ok' && <CheckCircle size={13} weight="fill" className="shrink-0 text-emerald-400" />}
                            {src.status === 'stale' && <WarningCircle size={13} weight="fill" className="shrink-0 text-amber-400" />}
                            {src.status === 'warming' && <Pulse size={13} className="shrink-0 animate-pulse text-sky-400" />}
                            {src.status === 'error' && <WarningCircle size={13} weight="fill" className="shrink-0 text-rose-400" />}
                            <span className="truncate text-xs font-medium text-slate-200">{src.label}</span>
                          </div>
                          <div className="mt-0.5 font-mono text-[11px] text-slate-400 tabular-nums">
                            {src.status.toUpperCase()} · {src.itemCount} mục · {Math.round(src.intervalMs / 1000)}s
                          </div>
                          {src.lastError && (
                            <div className="mt-0.5 truncate font-mono text-[11px] text-amber-400" title={src.lastError}>
                              {src.lastError}
                            </div>
                          )}
                        </div>
                        <button
                          type="button"
                          disabled={isRefreshing}
                          onClick={() => onForceRefresh(src.id)}
                          title="Làm mới nguồn này (giới hạn 10s)"
                          className="shrink-0 rounded border border-slate-700 bg-[#0a1220] p-1.5 text-slate-300 transition hover:border-cyan-500/45 hover:text-cyan-300 disabled:opacity-45"
                        >
                          {isRefreshing ? (
                            <ArrowsClockwise size={13} className="animate-spin text-cyan-300" />
                          ) : (
                            <ArrowClockwise size={13} />
                          )}
                        </button>
                      </div>
                    );
                  })}
                </div>
              </div>
            )}
          </div>
        </div>
      </div>

      {/* Row 2: Unified Single-Row Theater Navigation + Live Market Ticker (<= 74px total header height on desktop!) */}
      <div className="flex items-center justify-between gap-2 overflow-x-auto border-t border-slate-800/85 bg-slate-950/60 px-2.5 py-1 sm:px-3 [scrollbar-width:none] [&::-webkit-scrollbar]:hidden">
        <nav className={`shrink-0 items-center gap-1 ${viewMode === 'map' ? 'flex' : 'hidden'}`} aria-label="Khung nhìn khu vực">
          {theaters.map((preset) => {
            const isActive = activeTheaterId === preset.id;
            return (
              <button
                key={preset.id}
                type="button"
                title={preset.description}
                onClick={() => onSelectTheater(preset)}
                className={`inline-flex min-h-7 shrink-0 items-center rounded-md px-2 py-0.5 text-xs font-medium transition sm:min-h-6 sm:text-[11px] ${
                  isActive
                    ? 'border border-cyan-500/45 bg-cyan-500/15 font-semibold text-cyan-200'
                    : 'border border-transparent text-slate-400 hover:bg-slate-800/60 hover:text-slate-200'
                }`}
              >
                {preset.shortLabel}
              </button>
            );
          })}
        </nav>

        <div className="hidden items-center gap-2 border-l border-slate-800 pl-2.5 font-mono text-[11px] tabular-nums sm:flex">
          <span className="inline-flex shrink-0 items-center gap-1 font-semibold text-cyan-400">
            <Lightning size={11} weight="fill" />
            <span>LIVE</span>
          </span>
          {tickerItems.map((item) => {
            const flash = priceFlashes[item.key];
            return (
              <div
                key={item.key}
                className={`flex shrink-0 items-center gap-1 rounded px-1.5 py-0.2 transition-colors duration-300 ${
                  flash === 'up'
                    ? 'bg-emerald-500/20 text-emerald-200'
                    : flash === 'down'
                      ? 'bg-rose-500/20 text-rose-200'
                      : ''
                }`}
              >
                <span className={item.highlight ? 'font-semibold text-slate-200' : 'text-slate-400'}>
                  {item.label}
                </span>
                <span className="font-medium text-slate-100">{item.price}</span>
                {item.chg != null && item.chg !== 0 && (
                  <span className={item.chg > 0 ? 'text-emerald-400' : 'text-rose-400'}>
                    {item.chg > 0 ? '+' : ''}
                    {item.chg.toFixed(2)}%
                  </span>
                )}
              </div>
            );
          })}
          {fearGreed && (
            <div className="hidden items-center gap-1 border-l border-slate-800 pl-2 xl:flex">
              <span className="text-slate-400">F&amp;G</span>
              <span
                className={`font-semibold ${
                  fearGreed.value >= 60
                    ? 'text-emerald-400'
                    : fearGreed.value <= 40
                      ? 'text-amber-400'
                      : 'text-slate-200'
                }`}
              >
                {fearGreed.value}
              </span>
            </div>
          )}
        </div>
      </div>
    </header>
  );
});
