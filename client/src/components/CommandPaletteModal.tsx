import { useEffect, useMemo, useRef, useState } from 'react';
import {
  ChartLineUp,
  ClockCounterClockwise,
  Command,
  Crosshair,
  DownloadSimple,
  Globe,
  LinkSimple,
  MagnifyingGlass,
  Printer,
  Ruler,
  ShieldWarning,
  SlidersHorizontal,
  X,
} from '@phosphor-icons/react';
import { createSearchMatcher } from '@shared/search';
import type { MapLayerId, TheaterViewPreset } from '@shared/types';
import type { RightTabId } from './right-panel/shared';

interface PaletteAction {
  id: string;
  group: string;
  label: string;
  hint: string;
  keywords: string;
  run: () => void;
}

interface CommandPaletteModalProps {
  open: boolean;
  onClose: () => void;
  theaters: readonly TheaterViewPreset[];
  activeLayers: Record<MapLayerId, boolean>;
  onSelectTab: (tab: RightTabId) => void;
  onFlyTo: (lat: number, lon: number, zoom?: number) => void;
  onToggleLayer: (id: MapLayerId) => void;
  onToggleRuler: () => void;
  onToggleReplay24h: () => void;
  onToggleGlobe: () => void;
  onOpenWindy: () => void;
  onCopyViewLink: () => void;
  onExportMarkdown: () => void;
  onPrintBriefing: () => void;
  onScanIoc: (iocOrCve: string) => void;
  onInspectVnStock: (symbol: string) => void;
}

const LAYER_QUICK_LABELS: ReadonlyArray<{ id: MapLayerId; label: string }> = [
  { id: 'vessels', label: 'Lớp Tàu hàng & Tàu dầu AIS Live' },
  { id: 'weatherRadar', label: 'Lớp Radar Mưa & 15 Trạm Khí tượng' },
  { id: 'cyclones', label: 'Lớp Đường đi Bão & Áp thấp (JTWC)' },
  { id: 'cables', label: 'Lớp Tuyến Cáp quang Biển kết nối VN' },
  { id: 'orbits', label: 'Lớp Quỹ đạo Vệ tinh Live (SGP4)' },
  { id: 'cyberThreats', label: 'Lớp Đe dọa Mạng C2 / APT' },
  { id: 'gpsOutages', label: 'Lớp Nhiễu GPS/GNSS & Sự cố BGP' },
  { id: 'earthquakes', label: 'Lớp Động đất USGS' },
];

export function CommandPaletteModal({
  open,
  onClose,
  theaters,
  activeLayers,
  onSelectTab,
  onFlyTo,
  onToggleLayer,
  onToggleRuler,
  onToggleReplay24h,
  onToggleGlobe,
  onOpenWindy,
  onCopyViewLink,
  onExportMarkdown,
  onPrintBriefing,
  onScanIoc,
  onInspectVnStock,
}: CommandPaletteModalProps) {
  const [query, setQuery] = useState('');
  const [activeIndex, setActiveIndex] = useState(0);
  const dialogRef = useRef<HTMLDialogElement | null>(null);
  const inputRef = useRef<HTMLInputElement | null>(null);
  const activeOptionRef = useRef<HTMLButtonElement | null>(null);
  const previousFocusRef = useRef<HTMLElement | null>(null);

  useEffect(() => {
    const dialog = dialogRef.current;
    if (open) {
      previousFocusRef.current =
        typeof document !== 'undefined' ? (document.activeElement as HTMLElement | null) : null;
      if (dialog) {
        if (typeof dialog.showModal === 'function') {
          if (!dialog.open) dialog.showModal();
        } else {
          dialog.setAttribute('open', '');
        }
      }
      setQuery('');
      setActiveIndex(0);
      queueMicrotask(() => inputRef.current?.focus());
      return () => {
        const prev = previousFocusRef.current;
        if (prev && typeof prev.focus === 'function' && prev.isConnected) {
          queueMicrotask(() => prev.focus());
        }
      };
    }
    if (dialog && (dialog.open || dialog.hasAttribute('open'))) {
      if (typeof dialog.close === 'function') {
        dialog.close();
      } else {
        dialog.removeAttribute('open');
      }
    }
  }, [open]);

  useEffect(() => {
    if (!open) return;
    activeOptionRef.current?.scrollIntoView?.({ block: 'nearest' });
  }, [activeIndex, open]);

  const baseActions = useMemo<PaletteAction[]>(
    () => [
      // Tools & Reports
      {
        id: 'tool-ruler',
        group: 'Công cụ Chiến thuật & Báo cáo',
        label: 'Bật/Tắt Thước đo Hải lý (nm/km), ETA & Vòng 200nm EEZ',
        hint: 'Đo khoảng cách',
        keywords: 'thuoc do hai ly nm km eta eez ban kinh hoang sa truong sa ruler',
        run: onToggleRuler,
      },
      {
        id: 'tool-replay',
        group: 'Công cụ Chiến thuật & Báo cáo',
        label: 'Bật/Tắt Thanh Tua ngược Diễn biến 24 giờ trên Bản đồ',
        hint: 'Replay 24h',
        keywords: 'tua nguoc phat lai 24h lich su timeline replay',
        run: onToggleReplay24h,
      },
      {
        id: 'tool-export-md',
        group: 'Công cụ Chiến thuật & Báo cáo',
        label: 'Tải Báo cáo Tổng hợp Hàng ngày (.md Markdown)',
        hint: 'Xuất file .md',
        keywords: 'xuat bao cao tai file markdown sitrep tong hop download',
        run: onExportMarkdown,
      },
      {
        id: 'tool-print-pdf',
        group: 'Công cụ Chiến thuật & Báo cáo',
        label: 'In / Lưu PDF Báo cáo Tổng hợp Hàng ngày',
        hint: 'In / PDF',
        keywords: 'in pdf bao cao sitrep print export',
        run: onPrintBriefing,
      },
      {
        id: 'tool-copy-link',
        group: 'Công cụ Chiến thuật & Báo cáo',
        label: 'Sao chép Link Góc nhìn Bản đồ & Chuyên mục hiện tại',
        hint: 'Copy URL',
        keywords: 'sao chep link chia se url bookmark goc nhin',
        run: onCopyViewLink,
      },
      {
        id: 'tool-globe',
        group: 'Công cụ Chiến thuật & Báo cáo',
        label: 'Chuyển đổi Bản đồ Mercator 2D / Địa cầu 3D',
        hint: '2D / 3D',
        keywords: 'dia cau 3d 2d globe map',
        run: onToggleGlobe,
      },
      {
        id: 'tool-windy',
        group: 'Công cụ Chiến thuật & Báo cáo',
        label: 'Mở Bản đồ Dòng chảy Gió & Sóng Biển Đông (Windy)',
        hint: 'Windy ECMWF',
        keywords: 'gio bao song bien dong windy thoi tiet',
        run: onOpenWindy,
      },

      // Tabs
      {
        id: 'tab-intel',
        group: 'Chuyên mục Cột phải',
        label: 'Mở tab Live Intel (Tổng quan, Sitrep AI, Thời tiết & Biển Đông)',
        hint: 'Tab 1',
        keywords: 'live intel tong quan ai sitrep thoi tiet',
        run: () => onSelectTab('intel'),
      },
      {
        id: 'tab-cyber',
        group: 'Chuyên mục Cột phải',
        label: 'Mở tab AI & ML (An ninh mạng, CERT, CVE EPSS & Tra cứu IOC)',
        hint: 'Tab 2',
        keywords: 'ai ml cyber an ninh mang cve ioc shodan greynoise',
        run: () => onSelectTab('techCyber'),
      },
      {
        id: 'tab-news',
        group: 'Chuyên mục Cột phải',
        label: 'Mở tab Tin nóng Đa nguồn (Firehose Việt Nam & Quốc tế)',
        hint: 'Tab 3',
        keywords: 'tin nong bao chi da nguon news',
        run: () => onSelectTab('news'),
      },
      {
        id: 'tab-policy',
        group: 'Chuyên mục Cột phải',
        label: 'Mở tab Chính sách & Pháp luật Việt Nam',
        hint: 'Tab 4',
        keywords: 'chinh sach phap luat nghi dinh thong tu nghi quyet',
        run: () => onSelectTab('policy'),
      },
      {
        id: 'tab-markets',
        group: 'Chuyên mục Cột phải',
        label: 'Mở tab Thị trường & Vĩ mô (VN-Index, Nến, Vàng, Xăng dầu, Quant)',
        hint: 'Tab 5',
        keywords: 'thi truong vi mo chung khoan vang xang dau hose vn30',
        run: () => onSelectTab('markets'),
      },
      {
        id: 'tab-hpt',
        group: 'Chuyên mục Cột phải',
        label: 'Mở tab Theo dõi Cổ phiếu HPT (UPCoM)',
        hint: 'Tab 6',
        keywords: 'hpt co phieu cong ty tin hoc',
        run: () => onSelectTab('hpt'),
      },

      // Strategic Fly-To Locations
      {
        id: 'fly-hoang-sa',
        group: 'Bay nhanh tới Tọa độ',
        label: 'Bay tới Quần đảo Hoàng Sa (Đà Nẵng, Việt Nam)',
        hint: '16.53°N, 111.62°E',
        keywords: 'hoang sa bien dong chu quyen',
        run: () => onFlyTo(16.53, 111.62, 6.8),
      },
      {
        id: 'fly-truong-sa',
        group: 'Bay nhanh tới Tọa độ',
        label: 'Bay tới Quần đảo Trường Sa (Khánh Hòa, Việt Nam)',
        hint: '8.64°N, 111.92°E',
        keywords: 'truong sa bien dong chu quyen',
        run: () => onFlyTo(8.64, 111.92, 6.5),
      },
      {
        id: 'fly-mekong',
        group: 'Bay nhanh tới Tọa độ',
        label: 'Bay tới Cần Thơ · Đồng bằng Sông Cửu Long',
        hint: '10.05°N, 105.75°E',
        keywords: 'can tho dbscl mien tay tra vinh soc trang',
        run: () => onFlyTo(10.0452, 105.7469, 8.2),
      },
      ...theaters.map((th) => ({
        id: `theater:${th.id}`,
        group: 'Bay nhanh tới Tọa độ',
        label: `Góc nhìn Chiến trường: ${th.label}`,
        hint: `Zoom ${th.zoom}`,
        keywords: `${th.label} ${th.shortLabel} ${th.description}`,
        run: () => onFlyTo(th.lat, th.lon, th.zoom),
      })),

      // Map Layers
      ...LAYER_QUICK_LABELS.map((ly) => ({
        id: `layer:${ly.id}`,
        group: 'Lớp Dữ liệu Bản đồ',
        label: `${activeLayers[ly.id] ? 'Tắt' : 'Bật'} ${ly.label}`,
        hint: activeLayers[ly.id] ? 'ĐANG BẬT' : 'ĐANG TẮT',
        keywords: `lop layer ${ly.label} ${ly.id}`,
        run: () => onToggleLayer(ly.id),
      })),
    ],
    [
      activeLayers,
      onCopyViewLink,
      onExportMarkdown,
      onFlyTo,
      onOpenWindy,
      onPrintBriefing,
      onSelectTab,
      onToggleGlobe,
      onToggleLayer,
      onToggleReplay24h,
      onToggleRuler,
      theaters,
    ],
  );

  const filteredActions = useMemo<PaletteAction[]>(() => {
    const trimmed = query.trim();
    const dynamic: PaletteAction[] = [];

    if (/^(\d{1,3}\.){3}\d{1,3}$/.test(trimmed) || /^CVE-\d{4}-\d{4,}$/i.test(trimmed)) {
      dynamic.push({
        id: `dyn-ioc:${trimmed}`,
        group: 'Tác vụ Thông minh',
        label: `Quét trực tiếp IOC / CVE "${trimmed.toUpperCase()}" (Shodan + GreyNoise + NVD + EPSS)`,
        hint: 'Quét ngay',
        keywords: trimmed,
        run: () => onScanIoc(trimmed),
      });
    } else if (/^[A-Za-z0-9]{3,5}$/.test(trimmed)) {
      const upper = trimmed.toUpperCase();
      dynamic.push({
        id: `dyn-stock:${upper}`,
        group: 'Tác vụ Thông minh',
        label: `Mở biểu đồ nến & RSI(14) mã cổ phiếu Việt Nam "${upper}"`,
        hint: 'Biểu đồ nến',
        keywords: upper,
        run: () => onInspectVnStock(upper),
      });
    }

    if (!trimmed) return [...dynamic, ...baseActions].slice(0, 18);
    const matcher = createSearchMatcher(trimmed);
    const matched = baseActions.filter((a) => matcher(`${a.label} ${a.group} ${a.keywords}`));
    return [...dynamic, ...matched].slice(0, 18);
  }, [baseActions, onInspectVnStock, onScanIoc, query]);

  useEffect(() => {
    setActiveIndex(0);
  }, [query]);

  if (!open) return null;

  const executeItem = (item: PaletteAction | undefined) => {
    if (!item) return;
    item.run();
    onClose();
  };

  return (
    <dialog
      ref={dialogRef}
      {...({ closedby: 'any' } as Record<string, string>)}
      aria-label="Hộp lệnh điều hành nhanh World Monitor"
      onClose={onClose}
      onClick={(e) => {
        const dialog = dialogRef.current;
        if (!dialog) return;
        if (typeof HTMLDialogElement !== 'undefined' && 'closedBy' in HTMLDialogElement.prototype) {
          return;
        }
        if (e.target === dialog) {
          const rect = dialog.getBoundingClientRect();
          const clickedOutsideBox =
            rect.width > 0 &&
            rect.height > 0 &&
            (e.clientX < rect.left ||
              e.clientX > rect.right ||
              e.clientY < rect.top ||
              e.clientY > rect.bottom);
          if (clickedOutsideBox || rect.width === 0) {
            onClose();
          }
        }
      }}
      onKeyDown={(e) => {
        if (e.key === 'Escape') {
          e.stopPropagation();
          onClose();
        } else if (e.key === 'ArrowDown') {
          e.preventDefault();
          setActiveIndex((prev) => (filteredActions.length ? (prev + 1) % filteredActions.length : 0));
        } else if (e.key === 'ArrowUp') {
          e.preventDefault();
          setActiveIndex((prev) =>
            filteredActions.length ? (prev - 1 + filteredActions.length) % filteredActions.length : 0,
          );
        } else if (e.key === 'Enter') {
          e.preventDefault();
          executeItem(filteredActions[activeIndex]);
        }
      }}
      className="command-palette-dialog m-0 mt-3 mx-auto w-[min(580px,calc(100vw-1rem))] max-w-[580px] overflow-hidden rounded-lg border border-slate-800 bg-[#0a1220] p-0 text-slate-100 shadow-2xl sm:mt-[10vh] sm:w-[min(580px,calc(100vw-1.5rem))]"
    >
      <div className="w-full overflow-hidden">
        <div className="flex items-center gap-2 border-b border-slate-800 px-3 py-2 sm:px-3.5 sm:py-2.5">
          <MagnifyingGlass size={16} className="shrink-0 text-cyan-400" weight="bold" />
          <input
            ref={inputRef}
            id="command-palette-search"
            name="commandPaletteQuery"
            type="text"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder="Gõ lệnh, tọa độ, mã CK (FPT, HPT) hoặc IP/CVE..."
            aria-label="Tìm lệnh điều hành nhanh"
            className="min-h-9 min-w-0 flex-1 bg-transparent text-base text-slate-100 placeholder:text-slate-500 focus:outline-none sm:min-h-0 sm:text-sm"
          />
          <kbd className="hidden rounded border border-slate-800 bg-slate-900/80 px-1.5 py-0.5 font-mono text-[10px] text-slate-400 sm:inline-block">
            ESC
          </kbd>
          <button
            type="button"
            onClick={onClose}
            aria-label="Đóng hộp lệnh"
            className="inline-flex min-h-9 min-w-9 items-center justify-center rounded p-1 text-slate-400 hover:bg-slate-800 hover:text-slate-100 sm:min-h-0 sm:min-w-0"
          >
            <X size={16} />
          </button>
        </div>

        <div className="max-h-[42dvh] divide-y divide-slate-800/70 overflow-y-auto sm:max-h-[56vh]">
          {filteredActions.length === 0 ? (
            <div className="px-4 py-6 text-center text-xs text-slate-400">
              Không có lệnh khớp. Bạn có thể nhập mã cổ phiếu 3 ký tự (VD: <code className="text-cyan-300">FPT</code>,{' '}
              <code className="text-cyan-300">HPT</code>) hoặc địa chỉ IP / mã <code className="text-cyan-300">CVE-YYYY-NNNN</code>.
            </div>
          ) : (
            filteredActions.map((act, idx) => {
              const selected = idx === activeIndex;
              return (
                <button
                  key={act.id}
                  ref={selected ? activeOptionRef : undefined}
                  type="button"
                  onMouseEnter={() => setActiveIndex(idx)}
                  onClick={() => executeItem(act)}
                  className={`flex w-full items-center justify-between gap-3 px-3.5 py-2 text-left transition ${
                    selected ? 'bg-cyan-500/15 text-cyan-200' : 'text-slate-200 hover:bg-slate-900/70'
                  }`}
                >
                  <div className="min-w-0">
                    <div className="text-[11px] font-medium text-slate-400">
                      {act.group}
                    </div>
                    <div className="truncate text-xs font-medium">{act.label}</div>
                  </div>
                  <span className="shrink-0 rounded border border-slate-800 bg-slate-900/80 px-2 py-0.5 font-mono text-[10px] text-cyan-300">
                    {act.hint}
                  </span>
                </button>
              );
            })
          )}
        </div>

        <div className="flex flex-wrap items-center justify-between gap-2 border-t border-slate-800 bg-slate-900/70 px-3.5 py-1.5 font-mono text-[10px] text-slate-400">
          <div className="flex items-center gap-3">
            <span className="inline-flex items-center gap-1">
              <Command size={11} className="text-cyan-400" /> ↑↓ Di chuyển · Enter Thực thi
            </span>
            <span className="hidden sm:inline-flex items-center gap-1">
              <ChartLineUp size={11} className="text-emerald-400" /> Gõ mã CK để mở nến
            </span>
            <span className="hidden md:inline-flex items-center gap-1">
              <ShieldWarning size={11} className="text-rose-400" /> Gõ IP/CVE để quét
            </span>
          </div>
          <div className="flex items-center gap-2">
            <Ruler size={11} />
            <ClockCounterClockwise size={11} />
            <LinkSimple size={11} />
            <DownloadSimple size={11} />
            <Printer size={11} />
            <Globe size={11} />
            <Crosshair size={11} />
            <SlidersHorizontal size={11} />
          </div>
        </div>
      </div>
    </dialog>
  );
}
