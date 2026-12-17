import { useId, useMemo, useRef, useState, type KeyboardEvent } from 'react';
import { ArrowUpRight, CaretDown } from '@phosphor-icons/react';
import {
  type CiiBand,
  type CountryInstabilityEntry,
  type CountryNewsGroup,
  groupNewsByCountry,
} from '@shared/intelligence';
import { createSearchMatcher, foldSearchText } from '@shared/search';
import type { NewsItem } from '@shared/types';
import { safeHref } from '../../lib/safe-href';
import { formatRelativeTime } from './shared';

const MAX_HEADLINES = 5;
const EXPANDED_HEADLINES = 11;

interface CountryDisplayMeta {
  label: string;
  region: string;
  queries: readonly string[];
}

const COUNTRY_META: Record<string, CountryDisplayMeta> = {
  VN: {
    label: 'Việt Nam',
    region: 'Đông Nam Á',
    queries: ['Việt Nam', 'Hà Nội', 'TP.HCM', 'Đà Nẵng', 'Vietnam'],
  },
  UA: {
    label: 'Ukraine',
    region: 'Đông Âu',
    queries: ['Ukraine', 'Kyiv', 'Kharkiv', 'Odesa', 'Donetsk'],
  },
  IL: {
    label: 'Israel',
    region: 'Trung Đông / Levant',
    queries: ['Israel', 'Gaza', 'Lebanon', 'Jerusalem', 'Hezbollah', 'Tel Aviv'],
  },
  IR: {
    label: 'Iran',
    region: 'Trung Đông / Hormuz',
    queries: ['Iran', 'Tehran', 'Hormuz', 'Natanz', 'IRGC'],
  },
  RU: {
    label: 'Nga',
    region: 'Á - Âu',
    queries: ['Nga', 'Russia', 'Moscow', 'Kremlin'],
  },
  MM: {
    label: 'Myanmar',
    region: 'Đông Nam Á',
    queries: ['Myanmar', 'Yangon', 'Mandalay'],
  },
  KP: {
    label: 'Triều Tiên',
    region: 'Đông Bắc Á',
    queries: ['Triều Tiên', 'North Korea', 'DPRK', 'Pyongyang', 'Lazarus'],
  },
  TW: {
    label: 'Đài Loan',
    region: 'Eo biển Đài Loan',
    queries: ['Đài Loan', 'Taiwan', 'Taipei', 'TSMC'],
  },
  CN: {
    label: 'Trung Quốc',
    region: 'Đông Á',
    queries: ['Trung Quốc', 'China', 'Bắc Kinh', 'Beijing', 'PLA'],
  },
  PH: {
    label: 'Philippines',
    region: 'Biển Đông / ASEAN',
    queries: ['Philippines', 'Manila', 'Luzon'],
  },
  US: {
    label: 'Hoa Kỳ',
    region: 'Bắc Mỹ',
    queries: ['Hoa Kỳ', 'Washington', 'Fed', 'Pentagon', 'White House', 'United States'],
  },
  SG: {
    label: 'Singapore',
    region: 'Eo biển Malacca',
    queries: ['Singapore'],
  },
  TH: {
    label: 'Thái Lan',
    region: 'Đông Nam Á',
    queries: ['Thái Lan', 'Thailand', 'Bangkok', 'Phuket', 'Chiang Mai'],
  },
  MY: {
    label: 'Malaysia',
    region: 'Eo biển Malacca / ASEAN',
    queries: ['Malaysia', 'Kuala Lumpur', 'Putrajaya', 'Johor', 'Penang'],
  },
  ID: {
    label: 'Indonesia',
    region: 'Đông Nam Á / Hàng hải',
    queries: ['Indonesia', 'Jakarta', 'Nusantara', 'Surabaya', 'Natuna'],
  },
  KH: {
    label: 'Campuchia',
    region: 'Tiểu vùng Mekong / ASEAN',
    queries: ['Campuchia', 'Cambodia', 'Phnom Penh', 'Sihanoukville'],
  },
  LA: {
    label: 'Lào',
    region: 'Tiểu vùng Mekong / ASEAN',
    queries: ['Lào', 'Laos', 'Vientiane', 'Viêng Chăn', 'Luang Prabang'],
  },
};

const CII_BAND_LABEL_VI: Record<CiiBand, string> = {
  LOW: 'Ổn định',
  MODERATE: 'Theo dõi',
  ELEVATED: 'Cảnh giác',
  HIGH: 'Bất ổn cao',
  CRITICAL: 'Xung đột nóng',
};

function ciiRiskTone(band: CiiBand): 'normal' | 'elevated' | 'high' {
  if (band === 'CRITICAL' || band === 'HIGH') return 'high';
  if (band === 'ELEVATED') return 'elevated';
  return 'normal';
}

function cleanDashes(raw: string): string {
  return raw.replace(/\s*[—–]\s*/g, ' - ').trim();
}

function getCountryMeta(group: CountryNewsGroup): CountryDisplayMeta {
  const known = COUNTRY_META[group.code];
  if (known) return known;
  const cleanLabel = cleanDashes(
    group.name.replace(/\s*\([^)]+\)\s*/g, '').replace(/\s*\/\s*/g, ' / '),
  );
  return {
    label: cleanLabel || group.name,
    region: 'Quốc tế',
    queries: [cleanLabel || group.name],
  };
}

function resolveBestJumpQuery(group: CountryNewsGroup, meta: CountryDisplayMeta): string {
  let bestTerm = meta.queries[0] ?? meta.label;
  let bestHits = -1;
  for (const candidate of meta.queries) {
    const matcher = createSearchMatcher(candidate);
    let hits = 0;
    for (const item of group.items) {
      const hay = `${item.title} ${item.titleVi ?? ''} ${item.source} ${(item.corroboratedSources ?? []).join(' ')} ${item.matchedLocation ?? ''}`;
      if (matcher(hay)) hits += 1;
    }
    if (hits > bestHits) {
      bestHits = hits;
      bestTerm = candidate;
    }
  }
  return bestTerm;
}

function buildContextLine(item: NewsItem, countryLabel: string): string | null {
  const parts: string[] = [];
  if (
    item.matchedLocation &&
    foldSearchText(item.matchedLocation) !== foldSearchText(countryLabel)
  ) {
    parts.push(cleanDashes(item.matchedLocation));
  }
  const corroboration = item.corroborationCount ?? 1;
  const extraSources = (item.corroboratedSources ?? [])
    .filter((src) => src && src !== item.source)
    .map(cleanDashes);
  if (corroboration >= 2) {
    if (extraSources.length > 0) {
      parts.push(`${corroboration} nguồn (${extraSources.slice(0, 2).join(', ')})`);
    } else {
      parts.push(`${corroboration} nguồn kiểm chứng`);
    }
  } else if (item.isLiveStream) {
    parts.push('Luồng trực tiếp');
  }
  if (parts.length === 0) return null;
  return parts.join(' · ');
}

function Byline({ item, context }: { item: NewsItem; context: string | null }) {
  return (
    <div className="mt-2 flex items-center gap-2 text-xs font-medium text-[var(--nbc-ink-muted)]">
      <span className="truncate text-[var(--nbc-ink-secondary)]">{cleanDashes(item.source)}</span>
      <span className="shrink-0">{formatRelativeTime(item.publishedAt)}</span>
      {context && <span className="truncate">{context}</span>}
      <ArrowUpRight
        size={12}
        weight="bold"
        aria-hidden="true"
        className="nbc-arrow ml-auto shrink-0 transition-transform"
      />
    </div>
  );
}

export interface NewsByCountrySectionProps {
  news: readonly NewsItem[];
  ciiScores?: readonly CountryInstabilityEntry[];
  translateVi?: boolean;
  onJumpToNews?: (query: string) => void;
}

export function NewsByCountrySection({
  news,
  ciiScores,
  translateVi = true,
  onJumpToNews,
}: NewsByCountrySectionProps) {
  const baseId = useId();
  const groups = useMemo(() => groupNewsByCountry(news), [news]);
  const [picked, setPicked] = useState<string | null>(null);
  const [expandedCode, setExpandedCode] = useState<string | null>(null);
  const tabRefs = useRef<Map<string, HTMLButtonElement>>(new Map());

  const ciiByCode = useMemo(() => {
    const map = new Map<string, CountryInstabilityEntry>();
    if (!ciiScores) return map;
    for (const row of ciiScores) {
      map.set(row.code, row);
    }
    return map;
  }, [ciiScores]);

  const active = groups.find((g) => g.code === picked) ?? groups[0];
  const activeMeta = active ? getCountryMeta(active) : null;
  const activeCii = active ? ciiByCode.get(active.code) : undefined;
  const isExpanded = Boolean(active && expandedCode === active.code);

  const bestJumpQuery = useMemo(
    () => (active && activeMeta ? resolveBestJumpQuery(active, activeMeta) : ''),
    [active, activeMeta],
  );

  const limit = isExpanded ? EXPANDED_HEADLINES : MAX_HEADLINES;
  const visibleItems = active ? active.items.slice(0, limit) : [];
  const [leadItem, ...wireItems] = visibleItems;
  const leadContext = leadItem && activeMeta ? buildContextLine(leadItem, activeMeta.label) : null;
  const maxCount = Math.max(1, ...groups.map((g) => g.items.length));

  const handleTabKeyDown = (e: KeyboardEvent<HTMLButtonElement>, index: number) => {
    if (groups.length <= 1) return;
    let nextIdx = -1;
    if (e.key === 'ArrowRight') {
      nextIdx = (index + 1) % groups.length;
    } else if (e.key === 'ArrowLeft') {
      nextIdx = (index - 1 + groups.length) % groups.length;
    } else if (e.key === 'Home') {
      nextIdx = 0;
    } else if (e.key === 'End') {
      nextIdx = groups.length - 1;
    }
    if (nextIdx >= 0) {
      e.preventDefault();
      const targetGroup = groups[nextIdx];
      setPicked(targetGroup.code);
      tabRefs.current.get(targetGroup.code)?.focus();
    }
  };

  const panelId = `${baseId}-panel`;
  const activeTabId = active ? `${baseId}-tab-${active.code}` : undefined;

  return (
    <section
      className="nbc-shell @container overflow-hidden rounded-lg"
      aria-labelledby="news-by-country-heading"
    >
      <div className="nbc-rule-b px-4 pt-3.5">
        <div className="flex items-center justify-between gap-3">
          <h2
            id="news-by-country-heading"
            className="text-[14px] font-semibold tracking-tight text-[var(--nbc-ink)]"
          >
            Tin theo quốc gia
          </h2>

          {active && activeMeta && onJumpToNews && (
            <button
              type="button"
              onClick={() => onJumpToNews(bestJumpQuery)}
              className="nbc-action inline-flex min-h-7 shrink-0 items-center gap-1 rounded-md px-2.5 py-1 text-xs font-medium whitespace-nowrap active:translate-y-[1px]"
            >
              <span>Mở Tin nóng</span>
              <ArrowUpRight size={12} weight="bold" aria-hidden="true" />
            </button>
          )}
        </div>

        {active && (
          <div
            role="tablist"
            aria-label="Chọn quốc gia"
            className="mt-2.5 flex gap-1.5 overflow-x-auto pb-3 [scrollbar-width:none] [&::-webkit-scrollbar]:hidden"
          >
            {groups.map((g, idx) => {
              const isSelected = g.code === active.code;
              const meta = getCountryMeta(g);
              return (
                <button
                  key={g.code}
                  ref={(el) => {
                    if (el) tabRefs.current.set(g.code, el);
                    else tabRefs.current.delete(g.code);
                  }}
                  id={`${baseId}-tab-${g.code}`}
                  type="button"
                  role="tab"
                  tabIndex={isSelected ? 0 : -1}
                  aria-selected={isSelected}
                  aria-controls={panelId}
                  onClick={() => setPicked(g.code)}
                  onKeyDown={(e) => handleTabKeyDown(e, idx)}
                  data-hue={[...g.code].reduce((h, ch) => h + ch.charCodeAt(0), 0) % 8}
                  className="nbc-tab flex min-w-[88px] shrink-0 flex-col gap-1 rounded-md px-2.5 pt-1.5 pb-2 text-left whitespace-nowrap active:translate-y-[1px]"
                >
                  <span className="flex items-baseline justify-between gap-3">
                    <span className="text-[12.5px] font-medium">{meta.label}</span>
                    <span className="nbc-tab-count text-[15px] leading-none font-semibold tabular-nums">
                      {g.items.length}
                    </span>
                  </span>
                  <span aria-hidden="true" className="nbc-track">
                    <span style={{ width: `${(g.items.length / maxCount) * 100}%` }} />
                  </span>
                </button>
              );
            })}
          </div>
        )}
      </div>

      {!active || !activeMeta || !leadItem ? (
        <div className="px-4 py-5 text-xs font-medium text-[var(--nbc-ink-muted)]">
          Chưa có bản tin nào khớp danh sách quốc gia đang theo dõi.
        </div>
      ) : (
        <div id={panelId} role="tabpanel" aria-labelledby={activeTabId}>
          <div className="nbc-posture flex flex-wrap items-center justify-between gap-x-4 gap-y-1 px-4 py-2 text-[11.5px] font-medium">
            <span className="text-[var(--nbc-ink-secondary)]">{activeMeta.region}</span>
            {activeCii && (
              <span
                data-risk={ciiRiskTone(activeCii.band)}
                className="nbc-cii-text inline-flex items-center gap-2"
                title={`Chỉ số bất ổn CII ${activeCii.score}/100 (Xung đột ${activeCii.conflictComponent}, Mạng ${activeCii.cyberComponent}, Tin tức ${activeCii.newsComponent})`}
              >
                <span>Bất ổn CII</span>
                <span aria-hidden="true" className="nbc-track nbc-meter w-24">
                  <span style={{ width: `${activeCii.score}%` }} />
                </span>
                <span className="font-semibold tabular-nums">{activeCii.score}/100</span>
                <span>{CII_BAND_LABEL_VI[activeCii.band]}</span>
              </span>
            )}
          </div>

          <a
            href={safeHref(leadItem.url)}
            target="_blank"
            rel="noopener noreferrer"
            className="nbc-dispatch-link nbc-lead group block px-4 py-4"
          >
            <h3 className="nbc-headline max-w-[60ch] text-[17px] leading-[1.35] font-semibold tracking-[-0.012em] text-balance transition-colors @2xl:text-[18px]">
              {cleanDashes(translateVi ? leadItem.titleVi || leadItem.title : leadItem.title)}
            </h3>
            <Byline item={leadItem} context={leadContext} />
          </a>

          {wireItems.length > 0 && (
            <ul className="nbc-wire-list grid grid-cols-1 @2xl:grid-cols-2">
              {wireItems.map((item) => (
                <li key={item.id}>
                  <a
                    href={safeHref(item.url)}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="nbc-dispatch-link group flex h-full flex-col justify-between px-4 py-3"
                  >
                    <div className="nbc-headline text-[13.5px] leading-[1.4] font-semibold transition-colors">
                      {cleanDashes(translateVi ? item.titleVi || item.title : item.title)}
                    </div>
                    <Byline item={item} context={buildContextLine(item, activeMeta.label)} />
                  </a>
                </li>
              ))}
            </ul>
          )}

          {active.items.length > MAX_HEADLINES && (
            <div className="nbc-rule-t flex items-center justify-between gap-2 px-4 py-2 text-xs font-medium">
              <button
                type="button"
                onClick={() => setExpandedCode(isExpanded ? null : active.code)}
                className="inline-flex min-h-7 items-center gap-1 text-[var(--nbc-accent-ink)] whitespace-nowrap transition-opacity hover:opacity-85 active:translate-y-[1px]"
              >
                <span>
                  {isExpanded
                    ? 'Thu gọn'
                    : `Xem thêm ${Math.min(active.items.length, EXPANDED_HEADLINES) - MAX_HEADLINES} tin`}
                </span>
                <CaretDown
                  size={12}
                  weight="bold"
                  aria-hidden="true"
                  className={`transition-transform ${isExpanded ? 'rotate-180' : ''}`}
                />
              </button>
              <span className="text-xs text-[var(--nbc-ink-muted)]">
                <span className="tabular-nums">
                  {visibleItems.length}/{active.items.length}
                </span>{' '}
                bản tin
              </span>
            </div>
          )}
        </div>
      )}
    </section>
  );
}
