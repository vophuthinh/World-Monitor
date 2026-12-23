import { useEffect, useMemo, useRef, useState } from 'react';
import {
  ChartLineUp,
  Command,
  MagnifyingGlass,
  ShieldWarning,
  X,
} from '@phosphor-icons/react';
import { createSearchMatcher } from '@shared/search';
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
  onSelectTab: (tab: RightTabId) => void;
  onCopyViewLink: () => void;
  onExportMarkdown: () => void;
  onPrintBriefing: () => void;
  onScanIoc: (iocOrCve: string) => void;
  onInspectVnStock: (symbol: string) => void;
}

const NON_TICKER_UI_KEYWORDS = new Set([
  'pdf',
  'csv',
  'rss',
  'api',
  'tab',
  'all',
  'new',
  'hot',
]);

function isCandidateVnTicker(raw: string): boolean {
  if (NON_TICKER_UI_KEYWORDS.has(raw.toLowerCase())) return false;
  if (/^[A-Za-z]{3}$/.test(raw)) return true;
  if (/^FUE[A-Za-z0-9]{5}$/i.test(raw)) return true;
  return /^[A-Za-z](?=[A-Za-z0-9]*\d)[A-Za-z0-9]{2,7}$/.test(raw);
}

export function CommandPaletteModal({
  open,
  onClose,
  onSelectTab,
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

  const baseActions = useMemo<PaletteAction[]>(
    () => [
      // Tools & Reports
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
        label: 'Sao chép Link Chuyên mục hiện tại',
        hint: 'Copy URL',
        keywords: 'sao chep link chia se url bookmark',
        run: onCopyViewLink,
      },
      // Tabs
      {
        id: 'tab-intel',
        group: 'Chuyên mục chính',
        label: 'Mở tab Live Intel (Tổng quan, Bản tin AI, Thời tiết & Biển Đông)',
        hint: 'Tab 1',
        keywords: 'live intel tong quan ai sitrep thoi tiet',
        run: () => onSelectTab('intel'),
      },
      {
        id: 'tab-cyber',
        group: 'Chuyên mục chính',
        label: 'Mở tab Công nghệ & Cyber (AI, An ninh mạng, CERT, CVE EPSS & Tra cứu IOC)',
        hint: 'Tab 2',
        keywords: 'ai ml cyber an ninh mang cve ioc shodan greynoise',
        run: () => onSelectTab('techCyber'),
      },
      {
        id: 'tab-news',
        group: 'Chuyên mục chính',
        label: 'Mở tab Tin nóng Đa nguồn (Firehose Việt Nam & Quốc tế)',
        hint: 'Tab 3',
        keywords: 'tin nong bao chi da nguon news',
        run: () => onSelectTab('news'),
      },
      {
        id: 'tab-policy',
        group: 'Chuyên mục chính',
        label: 'Mở tab Chính sách & Pháp luật Việt Nam',
        hint: 'Tab 4',
        keywords: 'chinh sach phap luat nghi dinh thong tu nghi quyet',
        run: () => onSelectTab('policy'),
      },
      {
        id: 'tab-markets',
        group: 'Chuyên mục chính',
        label: 'Mở tab Thị trường & Vĩ mô (VN-Index, Nến, Vàng, Xăng dầu, Rủi ro)',
        hint: 'Tab 5',
        keywords: 'thi truong vi mo chung khoan vang xang dau hose vn30 quant',
        run: () => onSelectTab('markets'),
      },
      {
        id: 'tab-hpt',
        group: 'Chuyên mục chính',
        label: 'Mở tab Theo dõi Cổ phiếu HPT (UPCoM)',
        hint: 'Tab 6',
        keywords: 'hpt co phieu cong ty tin hoc',
        run: () => onSelectTab('hpt'),
      },

    ],
    [onCopyViewLink, onExportMarkdown, onPrintBriefing, onSelectTab],
  );

  const filteredActions = useMemo<PaletteAction[]>(() => {
    const trimmed = query.trim();
    const iocDynamic: PaletteAction[] = [];
    const stockDynamic: PaletteAction[] = [];

    if (/^(\d{1,3}\.){3}\d{1,3}$/.test(trimmed) || /^CVE-\d{4}-\d{4,}$/i.test(trimmed)) {
      iocDynamic.push({
        id: `dyn-ioc:${trimmed}`,
        group: 'Tác vụ Thông minh',
        label: `Quét trực tiếp IOC / CVE "${trimmed.toUpperCase()}" (Shodan + GreyNoise + NVD + EPSS)`,
        hint: 'Quét ngay',
        keywords: trimmed,
        run: () => onScanIoc(trimmed),
      });
    } else if (isCandidateVnTicker(trimmed)) {
      const upper = trimmed.toUpperCase();
      stockDynamic.push({
        id: `dyn-stock:${upper}`,
        group: 'Tác vụ Thông minh',
        label: `Mở biểu đồ nến & RSI(14) mã cổ phiếu Việt Nam "${upper}"`,
        hint: 'Biểu đồ nến',
        keywords: upper,
        run: () => onInspectVnStock(upper),
      });
    }

    const dynamic = [...iocDynamic, ...stockDynamic];
    if (!trimmed) return [...dynamic, ...baseActions].slice(0, 18);
    const matcher = createSearchMatcher(trimmed);
    const matched = baseActions.filter((a) => matcher(`${a.label} ${a.group} ${a.keywords}`));
    const ordered = matched.length > 0 ? [...iocDynamic, ...matched, ...stockDynamic] : dynamic;
    return ordered.slice(0, 18);
  }, [baseActions, onInspectVnStock, onScanIoc, query]);

  const safeActiveIndex =
    filteredActions.length > 0 ? Math.min(activeIndex, filteredActions.length - 1) : -1;

  useEffect(() => {
    if (!open || safeActiveIndex < 0) return;
    activeOptionRef.current?.scrollIntoView?.({ block: 'nearest' });
  }, [safeActiveIndex, open]);

  if (!open) return null;

  const executeItem = (item: PaletteAction | undefined) => {
    if (!item) return;
    item.run();
    onClose();
  };

  const getOptionId = (id: string) => `cmd-opt-${id.replace(/[^a-zA-Z0-9_-]/g, '-')}`;
  const activeOptionId =
    safeActiveIndex >= 0 && filteredActions[safeActiveIndex]
      ? getOptionId(filteredActions[safeActiveIndex].id)
      : undefined;

  return (
    <dialog
      ref={dialogRef}
      {...({ closedby: 'any' } as Record<string, string>)}
      aria-label="Hộp lệnh điều hành nhanh Trạm tin"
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
          setActiveIndex(() =>
            filteredActions.length ? (safeActiveIndex + 1) % filteredActions.length : 0,
          );
        } else if (e.key === 'ArrowUp') {
          e.preventDefault();
          setActiveIndex(() =>
            filteredActions.length
              ? (safeActiveIndex - 1 + filteredActions.length) % filteredActions.length
              : 0,
          );
        } else if (e.key === 'Enter') {
          e.preventDefault();
          executeItem(safeActiveIndex >= 0 ? filteredActions[safeActiveIndex] : undefined);
        }
      }}
      className="command-palette-dialog m-0 mt-3 mx-auto w-[min(580px,calc(100vw-1rem))] max-w-[580px] overflow-hidden rounded-lg border border-slate-800 bg-[#0a1220] p-0 text-slate-100 shadow-2xl sm:mt-[10vh] sm:w-[min(580px,calc(100vw-1.5rem))]"
    >
      <div className="w-full overflow-hidden">
        <div className="flex items-center gap-2 border-b border-slate-800 px-3 py-2 sm:px-3.5 sm:py-2.5">
          <MagnifyingGlass size={16} aria-hidden="true" className="shrink-0 text-cyan-400" weight="bold" />
          <input
            ref={inputRef}
            id="command-palette-search"
            name="commandPaletteQuery"
            type="text"
            role="combobox"
            aria-expanded="true"
            aria-autocomplete="list"
            aria-controls="command-palette-listbox"
            aria-activedescendant={activeOptionId}
            value={query}
            onChange={(e) => {
              setQuery(e.target.value);
              setActiveIndex(0);
            }}
            placeholder="Gõ lệnh, mã CK (FPT, HPT) hoặc IP/CVE..."
            aria-label="Tìm lệnh điều hành nhanh"
            className="min-h-9 min-w-0 flex-1 bg-transparent text-base text-slate-100 placeholder:text-slate-500 focus:outline-none sm:min-h-0 sm:text-sm"
          />
          <kbd className="hidden rounded border border-slate-800 bg-slate-900/80 px-1.5 py-0.5 font-mono text-xs text-slate-400 sm:inline-block">
            ESC
          </kbd>
          <button
            type="button"
            onClick={onClose}
            aria-label="Đóng hộp lệnh"
            className="inline-flex min-h-9 min-w-9 items-center justify-center rounded p-1 text-slate-400 hover:bg-slate-800 hover:text-slate-100 sm:min-h-0 sm:min-w-0"
          >
            <X size={16} aria-hidden="true" />
          </button>
        </div>

        <div
          id="command-palette-listbox"
          role={filteredActions.length > 0 ? 'listbox' : undefined}
          aria-label={filteredActions.length > 0 ? 'Danh sách lệnh điều hành' : undefined}
          className="max-h-[42dvh] divide-y divide-slate-800/70 overflow-y-auto sm:max-h-[56vh]"
        >
          {filteredActions.length === 0 ? (
            <div className="px-4 py-6 text-center text-xs text-slate-400">
              Không có lệnh khớp. Bạn có thể nhập mã cổ phiếu 3 ký tự (VD: <code className="text-cyan-300">FPT</code>,{' '}
              <code className="text-cyan-300">HPT</code>) hoặc địa chỉ IP / mã <code className="text-cyan-300">CVE-YYYY-NNNN</code>.
            </div>
          ) : (
            filteredActions.map((act, idx) => {
              const selected = idx === safeActiveIndex;
              return (
                <button
                  key={act.id}
                  id={getOptionId(act.id)}
                  ref={selected ? activeOptionRef : undefined}
                  type="button"
                  role="option"
                  aria-selected={selected}
                  onMouseEnter={() => setActiveIndex(idx)}
                  onClick={() => executeItem(act)}
                  className={`flex w-full items-center justify-between gap-3 px-3.5 py-2 text-left transition ${
                    selected ? 'bg-cyan-500/15 text-cyan-200' : 'text-slate-200 hover:bg-slate-900/70'
                  }`}
                >
                  <div className="min-w-0">
                    <div className="text-xs font-medium text-slate-400">
                      {act.group}
                    </div>
                    <div className="truncate text-xs font-medium">{act.label}</div>
                  </div>
                  <span className="shrink-0 rounded border border-slate-800 bg-slate-900/80 px-2 py-0.5 font-mono text-xs text-cyan-300">
                    {act.hint}
                  </span>
                </button>
              );
            })
          )}
        </div>

        <div className="flex flex-wrap items-center justify-between gap-2 border-t border-slate-800 bg-slate-900/70 px-3.5 py-1.5 font-sans text-xs text-slate-400">
          <div className="flex items-center gap-3">
            <span className="inline-flex items-center gap-1">
              <Command size={11} aria-hidden="true" className="text-cyan-400" /> ↑↓ Di chuyển · Enter Thực thi
            </span>
            <span className="hidden sm:inline-flex items-center gap-1">
              <ChartLineUp size={11} aria-hidden="true" className="text-emerald-400" /> Gõ mã CK để mở nến
            </span>
            <span className="hidden md:inline-flex items-center gap-1">
              <ShieldWarning size={11} aria-hidden="true" className="text-rose-400" /> Gõ IP/CVE để quét
            </span>
          </div>
        </div>
      </div>
    </dialog>
  );
}
