import { memo, useEffect, useRef, useState } from 'react';
import {
  ArrowClockwise,
  ArrowsClockwise,
  Broadcast,
  CheckCircle,
  Clock,
  Command,
  Compass,
  CornersIn,
  CornersOut,
  Lightning,
  MagnifyingGlass,
  Pulse,
  Sun,
  Moon,
  WarningCircle,
  X,
} from '@phosphor-icons/react';
import type {
  CollectorId,
  CryptoQuote,
  FearGreedSnapshot,
  MarketQuote,
  SourceHealth,
  TimeWindow,
} from '@shared/types';
import type { FlashDirection, SearchHit } from '../hooks/useMonitorData';

interface TopCommandBarProps {
  theme: 'light' | 'dark';
  onToggleTheme: () => void;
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
  streamConnected: boolean;
  liveTickCount: number;
  priceFlashes: Record<string, FlashDirection>;
  onOpenCommandPalette?: () => void;
}

const TIME_OPTIONS: ReadonlyArray<{ id: TimeWindow; label: string }> = [
  { id: '6h', label: '6H' },
  { id: '24h', label: '24H' },
  { id: '7d', label: '7D' },
  { id: 'all', label: 'ALL' },
];

function formatUpstreamErrorVi(raw: string): string {
  const clean = raw.trim();
  const low = clean.toLowerCase();
  if (
    /aborted due to timeout|signal timed out|timed?\s*out|timeout|timeouterror|aborterror|operation was aborted|etimedout/.test(
      low,
    )
  ) {
    return 'Nguồn dữ liệu phản hồi chậm (quá thời gian chờ)';
  }
  if (
    /fetch failed|failed to fetch|networkerror|network error|load failed|econnrefused|econnreset|enotfound|socket hang up|und_err_socket/.test(
      low,
    )
  ) {
    return 'Lỗi kết nối mạng tới nguồn dữ liệu';
  }
  if (/unexpected token|not valid json|json parse/.test(low)) {
    return 'Dữ liệu phản hồi không đúng định dạng';
  }
  const httpMatch = clean.match(/\bHTTP\s+(\d{3})\b/i);
  if (httpMatch) {
    const code = Number(httpMatch[1]);
    if (code === 429) return 'Tạm giới hạn tần suất truy cập (HTTP 429)';
    if (code === 401 || code === 403) return `Nguồn từ chối truy cập (HTTP ${code})`;
    if (code === 404) return 'Không tìm thấy đường dẫn nguồn (HTTP 404)';
    if (code >= 500) return `Máy chủ nguồn tạm gián đoạn (HTTP ${code})`;
  }
  return clean;
}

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
  theme,
  onToggleTheme,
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
  streamConnected,
  liveTickCount,
  priceFlashes,
  onOpenCommandPalette,
}: TopCommandBarProps) {
  const [healthOpen, setHealthOpen] = useState(false);
  const [searchFocused, setSearchFocused] = useState(false);
  const [activeSearchIndex, setActiveSearchIndex] = useState(-1);
  const [isFullscreen, setIsFullscreen] = useState(false);
  const searchInputRef = useRef<HTMLInputElement | null>(null);
  const healthContainerRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    if (!healthOpen) return;
    const onPointerDown = (e: Event) => {
      if (healthContainerRef.current && !healthContainerRef.current.contains(e.target as Node | null)) {
        setHealthOpen(false);
      }
    };
    document.addEventListener('pointerdown', onPointerDown);
    return () => document.removeEventListener('pointerdown', onPointerDown);
  }, [healthOpen]);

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
        setActiveSearchIndex(-1);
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

  const dropdownOpen = searchFocused && searchQuery.trim().length > 0;
  const safeActiveIndex =
    activeSearchIndex >= 0 && activeSearchIndex < searchResults.length ? activeSearchIndex : -1;

  return (
    <header className="top-command-bar relative z-30 shrink-0 border-b border-slate-800 bg-[#090e18]/98 select-none">
      {/* Row 1: Brand + Unified Search + Controls (wraps cleanly into 2 compact rows at 390px with zero clipping) */}
      <div className="flex flex-wrap items-center gap-1.5 px-2.5 py-1.5 sm:gap-2 sm:px-3">
        <div className="flex shrink-0 items-center gap-2">
          <div className="flex h-7 w-7 shrink-0 items-center justify-center rounded-md border border-cyan-500/40 bg-cyan-500/12 text-cyan-300">
            <Compass size={16} weight="duotone" aria-hidden="true" />
          </div>
          <div>
            <div className="flex items-center gap-1.5">
              <span className="font-mono text-xs font-bold tracking-wide text-slate-100">
                TRẠM TIN
              </span>
              <span
                className={`inline-flex items-center gap-1 rounded border px-1.5 py-0.5 font-mono text-[11px] font-semibold ${
                  streamConnected
                    ? 'border-emerald-500/40 bg-emerald-500/12 text-emerald-300'
                    : 'border-amber-500/40 bg-amber-500/12 text-amber-300'
                }`}
                title="Luồng đẩy trực tiếp SSE + Binance WebSocket 1s"
              >
                <Broadcast
                  size={10}
                  aria-hidden="true"
                  className={streamConnected ? 'animate-pulse text-emerald-400' : ''}
                />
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

        {/* Unified Instant Search */}
        <search
          className="relative min-w-[9.5rem] flex-1 sm:max-w-xs lg:ml-auto lg:w-52 lg:max-w-none lg:flex-none"
          onBlur={(e) => {
            if (!e.currentTarget.contains(e.relatedTarget as Node | null)) {
              setSearchFocused(false);
            }
          }}
        >
          <MagnifyingGlass
            size={13}
            aria-hidden="true"
            className="pointer-events-none absolute left-2.5 top-1/2 -translate-y-1/2 text-slate-400"
          />
          <input
            ref={searchInputRef}
            id="global-command-search"
            name="globalSearch"
            type="text"
            role="combobox"
            aria-expanded={dropdownOpen}
            aria-autocomplete="list"
            aria-controls={dropdownOpen ? 'global-search-listbox' : undefined}
            aria-activedescendant={
              dropdownOpen && safeActiveIndex >= 0 ? `global-search-opt-${safeActiveIndex}` : undefined
            }
            value={searchQuery}
            onFocus={() => setSearchFocused(true)}
            onChange={(e) => {
              onChangeSearch(e.target.value);
              setSearchFocused(true);
              setActiveSearchIndex(-1);
            }}
            onKeyDown={(e) => {
              if (e.key === 'Escape') {
                if (searchFocused) {
                  e.preventDefault();
                  e.stopPropagation();
                }
                setSearchFocused(false);
                setActiveSearchIndex(-1);
                return;
              }
              if (!searchQuery.trim()) return;
              if (e.key === 'ArrowDown') {
                e.preventDefault();
                setSearchFocused(true);
                if (searchResults.length > 0) {
                  setActiveSearchIndex((prev) =>
                    prev < 0 || prev >= searchResults.length - 1 ? 0 : prev + 1,
                  );
                }
              } else if (e.key === 'ArrowUp') {
                e.preventDefault();
                setSearchFocused(true);
                if (searchResults.length > 0) {
                  setActiveSearchIndex((prev) =>
                    prev <= 0 || prev >= searchResults.length ? searchResults.length - 1 : prev - 1,
                  );
                }
              } else if (e.key === 'Enter' && dropdownOpen && searchResults.length > 0) {
                const targetHit = searchResults[safeActiveIndex >= 0 ? safeActiveIndex : 0];
                if (targetHit) {
                  e.preventDefault();
                  onPickSearchHit(targetHit);
                  setSearchFocused(false);
                  setActiveSearchIndex(-1);
                }
              }
            }}
            placeholder="Tìm tin, văn bản, HPT... (/)"
            aria-label="Tìm kiếm toàn cục"
            className="min-h-8 w-full rounded-md border border-slate-700/85 bg-[#0a1220] py-1 pl-7 pr-6 text-base text-slate-100 placeholder:text-slate-500 focus:border-cyan-400 focus:outline-none sm:min-h-7 sm:text-xs"
          />
          {searchQuery && (
            <button
              type="button"
              onClick={() => {
                onChangeSearch('');
                setActiveSearchIndex(-1);
                searchInputRef.current?.focus();
              }}
              aria-label="Xóa tìm kiếm"
              className="absolute right-1 top-1/2 flex h-6 w-6 -translate-y-1/2 items-center justify-center rounded text-slate-400 hover:text-slate-200"
            >
              <X size={12} aria-hidden="true" />
            </button>
          )}

          {dropdownOpen && (
            <div
              id="global-search-listbox"
              role={searchResults.length > 0 ? 'listbox' : undefined}
              aria-label="Kết quả tìm kiếm toàn cục"
              className="fixed inset-x-2 top-20 z-50 max-h-80 overflow-y-auto rounded-lg border border-slate-700 bg-[#0a1220] p-1 shadow-xl sm:absolute sm:inset-x-0 sm:top-full sm:mt-1.5 sm:min-w-72"
            >
              {searchResults.length === 0 ? (
                <div className="px-3 py-4 text-center text-xs text-slate-400">
                  Không tìm thấy kết quả cho &ldquo;{searchQuery}&rdquo;
                </div>
              ) : (
                searchResults.map((hit, idx) => {
                  const selected = idx === safeActiveIndex;
                  return (
                    <button
                      key={hit.id}
                      id={`global-search-opt-${idx}`}
                      type="button"
                      role="option"
                      aria-selected={selected}
                      onMouseEnter={() => setActiveSearchIndex(idx)}
                      onMouseDown={(e) => e.preventDefault()}
                      onClick={() => {
                        onPickSearchHit(hit);
                        setSearchFocused(false);
                        setActiveSearchIndex(-1);
                      }}
                      className={`flex min-h-9 w-full items-start gap-2 rounded-md px-2.5 py-1.5 text-left transition ${
                        selected ? 'bg-cyan-500/15 text-cyan-100' : 'hover:bg-slate-800/75'
                      }`}
                    >
                      <span className="mt-0.5 shrink-0 rounded border border-cyan-500/30 bg-cyan-500/10 px-1.5 py-0.5 font-mono text-[11px] font-semibold text-cyan-300">
                        {hit.badge}
                      </span>
                      <div className="min-w-0 flex-1">
                        <div className="truncate text-xs font-medium text-slate-100">{hit.title}</div>
                        <div className="truncate text-[11px] text-slate-400">{hit.subtitle}</div>
                      </div>
                    </button>
                  );
                })
              )}
            </div>
          )}
        </search>

        {/* Time Window Filter */}
        <div
          className="flex shrink-0 items-center rounded-md border border-slate-800 bg-[#0a1220] p-0.5 sm:p-1"
          role="group"
          aria-label="Bộ lọc thời gian"
        >
          <Clock size={12} aria-hidden="true" className="mx-1 hidden text-slate-400 sm:block" />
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

        {onOpenCommandPalette && (
          <button
            type="button"
            onClick={onOpenCommandPalette}
            aria-label="Mở hộp lệnh nhanh (Cmd+K hoặc Ctrl+K)"
            title="Mở Hộp lệnh nhanh (⌘K / Ctrl+K) - Tìm nhanh mã CK, quét CVE, xuất báo cáo"
            className="inline-flex min-h-8 min-w-8 shrink-0 items-center justify-center gap-0.5 rounded-md border border-cyan-500/35 bg-cyan-500/10 px-2 py-1 font-mono text-[11px] font-semibold text-cyan-200 transition hover:bg-cyan-500/20 sm:min-h-7 sm:min-w-0"
          >
            <Command size={12} aria-hidden="true" />
            <span>K</span>
          </button>
        )}

        {/* Application Theme Toggle */}
        <button
          type="button"
          onClick={onToggleTheme}
          title={theme === 'light' ? 'Chuyển sang giao diện tối' : 'Chuyển sang giao diện sáng'}
          aria-label={theme === 'light' ? 'Chuyển sang giao diện tối' : 'Chuyển sang giao diện sáng'}
          className="inline-flex min-h-8 min-w-8 shrink-0 items-center justify-center gap-1 rounded-md border border-slate-800 bg-[#0a1220] px-2 py-1 text-[11px] font-medium text-slate-300 transition hover:border-cyan-500/45 hover:text-cyan-200 sm:min-h-7 sm:min-w-0"
        >
          {theme === 'light' ? (
            <Moon size={14} weight="duotone" aria-hidden="true" />
          ) : (
            <Sun size={14} weight="duotone" aria-hidden="true" />
          )}
          <span className="hidden 2xl:inline">{theme === 'light' ? 'Tối' : 'Sáng'}</span>
        </button>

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
          {isFullscreen ? <CornersIn size={14} aria-hidden="true" /> : <CornersOut size={14} aria-hidden="true" />}
        </button>

        {/* Upstream Health Diagnostics Pill & Popover */}
        <div ref={healthContainerRef} className="relative ml-auto shrink-0 lg:ml-0">
          <button
            type="button"
            onClick={() => {
              setHealthOpen((v) => !v);
            }}
            aria-expanded={healthOpen}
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
                  aria-label="Đóng trạng thái nguồn dữ liệu"
                  className="rounded p-1 text-slate-400 hover:bg-slate-800 hover:text-slate-100"
                >
                  <X size={14} aria-hidden="true" />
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
                          {src.status === 'ok' && (
                            <CheckCircle size={13} weight="fill" aria-hidden="true" className="shrink-0 text-emerald-400" />
                          )}
                          {src.status === 'stale' && (
                            <WarningCircle size={13} weight="fill" aria-hidden="true" className="shrink-0 text-amber-400" />
                          )}
                          {src.status === 'warming' && (
                            <Pulse size={13} aria-hidden="true" className="shrink-0 animate-pulse text-sky-400" />
                          )}
                          {src.status === 'error' && (
                            <WarningCircle size={13} weight="fill" aria-hidden="true" className="shrink-0 text-rose-400" />
                          )}
                          <span className="truncate text-xs font-medium text-slate-200">{src.label}</span>
                        </div>
                        <div className="mt-0.5 font-mono text-[11px] text-slate-400 tabular-nums">
                          {src.status.toUpperCase()} · {src.itemCount} <span className="font-sans">mục</span> ·{' '}
                          {Math.round(src.intervalMs / 1000)}s
                        </div>
                        {src.lastError && (
                          <div
                            className="mt-0.5 truncate font-sans text-[11px] text-amber-400"
                            title={src.lastError}
                          >
                            {formatUpstreamErrorVi(src.lastError)}
                          </div>
                        )}
                      </div>
                      <button
                        type="button"
                        disabled={isRefreshing}
                        onClick={() => onForceRefresh(src.id)}
                        aria-label={`Làm mới ${src.label}`}
                        title="Làm mới nguồn này (giới hạn 10s)"
                        className="shrink-0 rounded border border-slate-700 bg-[#0a1220] p-1.5 text-slate-300 transition hover:border-cyan-500/45 hover:text-cyan-300 disabled:opacity-45"
                      >
                        {isRefreshing ? (
                          <ArrowsClockwise size={13} aria-hidden="true" className="animate-spin text-cyan-300" />
                        ) : (
                          <ArrowClockwise size={13} aria-hidden="true" />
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

      {/* Row 2: Live Market Ticker (hidden on <640px mobile so no empty bordered strip renders) */}
      <div className="hidden items-center justify-between gap-2 overflow-x-auto border-t border-slate-800/85 bg-slate-950/60 px-2.5 py-1 sm:flex sm:px-3 [scrollbar-width:none] [&::-webkit-scrollbar]:hidden">
        <div className="flex items-center gap-2 font-mono text-[11px] tabular-nums">
          <span className="inline-flex shrink-0 items-center gap-1 font-semibold text-cyan-400">
            <Lightning size={11} weight="fill" />
            <span>LIVE</span>
          </span>
          {tickerItems.map((item) => {
            const flash = priceFlashes[item.key];
            return (
              <div
                key={item.key}
                className={`flex shrink-0 items-center gap-1 rounded px-1.5 py-1 transition-colors duration-300 ${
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
