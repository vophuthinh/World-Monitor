import { createSearchMatcher } from '@shared/search';
import { classifyHeadlineSignals, extractVnTickers } from '@shared/vn-ticker-tags';
import { Fragment, memo, useDeferredValue, useEffect, useMemo, useRef, useState } from 'react';
import {
  ArrowSquareOut,
  Broadcast,
  ChartLineUp,
  ClockCounterClockwise,
  Fire,
  GlobeHemisphereEast,
  Lightning,
  MagnifyingGlass,
  Pulse,
  Sparkle,
  SquaresFour,
  Translate,
  TrendDown,
  TrendUp,
  Warning,
} from '@phosphor-icons/react';
import type {
  MacroImpactTag,
  NewsItem,
  NewsStreamSource,
  NewsStreamStats,
  StoryLifecyclePhase,
} from '@shared/types';
import { type NewsFilterId, sourceBadgeStyle } from './shared';
import { DayHeading, FeedHeading, ItemTime, dayKeyOf, sortNewestFirst, startsNewDay } from './day-groups';
import { safeHref } from '../../lib/safe-href';
import { VietnamFlagIcon } from '../ui/TacticalIcons';

export interface NewsJumpPayload {
  seq: number;
  query: string;
}

export interface NewsFirehoseTabProps {
  news: NewsItem[];
  newsStreamStats?: NewsStreamStats;
  freshNewsIds?: ReadonlySet<string>;
  translateVi: boolean;
  onToggleTranslateVi: () => void;
  jumpPayload: NewsJumpPayload | null;
  onConsumeJump?: (seq: number) => void;
  onOpenStockChart?: (symbol: string) => void;
}

const STREAM_LABELS: Record<NewsStreamSource, string> = {
  rss: 'RSS',
  wikimedia: 'Wikimedia',
  hackernews: 'Hacker News',
  reddit: 'Reddit',
};

type LifecycleFilterId = 'all' | Exclude<StoryLifecyclePhase, 'steady'>;

const MACRO_IMPACT_LABELS_VI: Record<MacroImpactTag, string> = {
  trade_tariff: 'Thuế quan & XNK',
  rates: 'Lãi suất',
  fx: 'Tỷ giá',
  cpi_fuel: 'Xăng dầu & CPI',
  cyber_breach: 'An ninh mạng',
  semi_ai: 'Bán dẫn & AI',
  policy_reg: 'Chính sách',
  geopolitics: 'Địa chính trị',
};

const normalizeSourceOption = (s: string) => s.replace(/\s*\(▲\d+\)\s*$/, '').trim();

function renderLifecycleBadge(item: NewsItem) {
  const hasVelocity =
    typeof item.velocityPerHour === 'number' &&
    Number.isFinite(item.velocityPerHour) &&
    item.velocityPerHour > 0;

  switch (item.lifecycle) {
    case 'emerging':
      return (
        <span
          title="Chủ đề mới bùng phát trên nhiều nguồn độc lập"
          className="inline-flex shrink-0 items-center gap-1 rounded border border-rose-500/45 bg-rose-500/15 px-1.5 py-0.5 text-[11px] font-semibold text-rose-200 tabular-nums"
        >
          <Sparkle size={10} weight="fill" aria-hidden="true" className="text-rose-300" />
          <span>
            {hasVelocity ? `Mới xuất hiện · ${item.velocityPerHour!.toFixed(1)} ng/giờ` : 'Mới xuất hiện'}
          </span>
        </span>
      );
    case 'accelerating':
      return (
        <span
          title="Tốc độ lan truyền đa nguồn đang tăng nhanh"
          className="inline-flex shrink-0 items-center gap-1 rounded border border-cyan-500/45 bg-cyan-500/15 px-1.5 py-0.5 text-[11px] font-semibold text-cyan-200 tabular-nums"
        >
          <TrendUp size={10} weight="bold" aria-hidden="true" className="text-cyan-300" />
          <span>
            {hasVelocity ? `Đang lan rộng · ${item.velocityPerHour!.toFixed(1)} ng/giờ` : 'Đang lan rộng'}
          </span>
        </span>
      );
    case 'peaking':
      return (
        <span
          title="Cụm tin đã bão hòa đa nguồn, có khả năng đã phản ánh vào giá"
          className="inline-flex shrink-0 items-center gap-1 rounded border border-amber-500/40 bg-amber-500/12 px-1.5 py-0.5 text-[11px] font-medium text-amber-200"
        >
          <Warning size={10} weight="fill" aria-hidden="true" className="text-amber-300" />
          <span>Đã phổ biến</span>
        </span>
      );
    case 'resurgent':
      return (
        <span
          title="Chủ đề quay trở lại với diễn biến mới sau giai đoạn lắng xuống"
          className="inline-flex shrink-0 items-center gap-1 rounded border border-violet-500/45 bg-violet-500/15 px-1.5 py-0.5 text-[11px] font-semibold text-violet-200"
        >
          <ClockCounterClockwise size={10} weight="bold" aria-hidden="true" className="text-violet-300" />
          <span>Nóng trở lại</span>
        </span>
      );
    default:
      return null;
  }
}

const NewsFirehoseTab = memo(function NewsFirehoseTab({
  news,
  newsStreamStats,
  freshNewsIds,
  translateVi,
  onToggleTranslateVi,
  jumpPayload,
  onConsumeJump,
  onOpenStockChart,
}: NewsFirehoseTabProps) {
  const [newsFilter, setNewsFilter] = useState<NewsFilterId>('all');
  const [lifecycleFilter, setLifecycleFilter] = useState<LifecycleFilterId>('all');
  const [newsQuery, setNewsQuery] = useState('');
  const [visibleLimit, setVisibleLimit] = useState(25);
  const [sourceFilter, setSourceFilter] = useState('');
  const [locationFilter, setLocationFilter] = useState('');
  const [streamFilter, setStreamFilter] = useState('');
  const [hoursFilter, setHoursFilter] = useState('');
  const [now, setNow] = useState(Date.now);
  const lastJumpSeqRef = useRef<number>(0);

  const deferredNewsQuery = useDeferredValue(newsQuery);

  useEffect(() => {
    setVisibleLimit(25);
  }, [newsFilter, lifecycleFilter, deferredNewsQuery, sourceFilter, locationFilter, streamFilter, hoursFilter]);

  useEffect(() => {
    if (!hoursFilter) return;
    setNow(Date.now());
    const timer = window.setInterval(() => setNow(Date.now()), 60_000);
    return () => window.clearInterval(timer);
  }, [hoursFilter]);

  useEffect(() => {
    if (!jumpPayload || jumpPayload.seq === lastJumpSeqRef.current) return;
    lastJumpSeqRef.current = jumpPayload.seq;
    setNewsFilter('all');
    setLifecycleFilter('all');
    setNewsQuery(jumpPayload.query);
    setSourceFilter('');
    setLocationFilter('');
    setStreamFilter('');
    setHoursFilter('');
    onConsumeJump?.(jumpPayload.seq);
  }, [jumpPayload, onConsumeJump]);

  const sources = useMemo(() => {
    const values = new Set(
      news.map((item) => normalizeSourceOption(item.source)).filter(Boolean),
    );
    if (sourceFilter) values.add(normalizeSourceOption(sourceFilter));
    return [...values].sort((a, b) => a.localeCompare(b, 'vi'));
  }, [news, sourceFilter]);

  const locations = useMemo(() => {
    const values = new Set(news.flatMap((item) => item.matchedLocation ? [item.matchedLocation] : []));
    if (locationFilter) values.add(locationFilter);
    return [...values].sort((a, b) => a.localeCompare(b, 'vi'));
  }, [news, locationFilter]);

  const bbcCount = useMemo(
    () => news.filter((n) => n.source.startsWith('BBC ')).length,
    [news],
  );

  const multiSourceCount = useMemo(
    () => news.filter((n) => (n.corroborationCount ?? 1) >= 2).length,
    [news],
  );

  const financeNewsCount = useMemo(
    () => news.filter((n) => n.category === 'finance').length,
    [news],
  );

  const lifecycleCounts = useMemo(() => {
    const counts = { emerging: 0, accelerating: 0, peaking: 0, resurgent: 0 };
    for (const item of news) {
      if (item.lifecycle && item.lifecycle !== 'steady') {
        counts[item.lifecycle] += 1;
      }
    }
    return counts;
  }, [news]);

  const filteredNews = useMemo(() => {
    const q = deferredNewsQuery.trim();
    const matches = createSearchMatcher(q);
    const currentTime = Date.now();
    const matched = news.filter((item) => {
      if (newsFilter === 'hot_multi') {
        if ((item.corroborationCount ?? 1) < 2) return false;
      } else if (newsFilter === 'bbc') {
        if (!item.source.startsWith('BBC ')) return false;
      } else if (newsFilter !== 'all' && item.category !== newsFilter) {
        return false;
      }
      if (lifecycleFilter !== 'all' && item.lifecycle !== lifecycleFilter) return false;
      if (sourceFilter && normalizeSourceOption(item.source) !== normalizeSourceOption(sourceFilter)) return false;
      if (locationFilter && item.matchedLocation !== locationFilter) return false;
      if (streamFilter && item.streamSource !== streamFilter) return false;
      if (hoursFilter && (!Number.isFinite(item.publishedAt) || item.publishedAt <= 0 ||
        item.publishedAt < currentTime - Number(hoursFilter) * 3_600_000 || item.publishedAt > currentTime)) return false;
      if (
        q &&
        !matches(`${item.title} ${item.titleVi ?? ''} ${item.source} ${(item.corroboratedSources ?? []).join(' ')} ${item.matchedLocation ?? ''} ${item.tickers?.join(' ') ?? (item.category === 'vietnam' || item.category === 'finance' ? extractVnTickers(item.title).join(' ') : '')} ${(item.impactTags ?? []).map((t) => MACRO_IMPACT_LABELS_VI[t] ?? t).join(' ')}`)
      ) {
        return false;
      }
      return true;
    });

    if (newsFilter === 'hot_multi') {
      return matched.toSorted(
        (a, b) =>
          (b.corroborationCount ?? 1) - (a.corroborationCount ?? 1) ||
          b.publishedAt - a.publishedAt,
      );
    }
    return matched;
  }, [news, newsFilter, lifecycleFilter, deferredNewsQuery, sourceFilter, locationFilter, streamFilter, hoursFilter, now]);
  const sortedNews = useMemo(
    () =>
      newsFilter === 'hot_multi'
        ? filteredNews
        : sortNewestFirst([...filteredNews], (x) => x.publishedAt),
    [filteredNews, newsFilter],
  );

  const extraFilterCount = [sourceFilter, locationFilter, streamFilter, hoursFilter, lifecycleFilter !== 'all'].filter(Boolean).length;

  return (
    <div className="min-h-0 flex-1 overflow-y-auto bg-[#0a1220]">
      <div className="m-3 mb-0 space-y-2 rounded-xl border border-slate-800 bg-[#0a1220] p-3">
        <div className="flex flex-wrap items-start justify-between gap-2">
        <div>
          <h2 className="text-[17px] font-semibold text-slate-100">Tin tức mới nhất</h2>
          <p className="mt-0.5 text-xs text-slate-400">Tin mới không đồng nghĩa cảnh báo khẩn cấp. Kiểm tra hướng dẫn từ cơ quan chức năng địa phương.</p>
        </div>
          <button
            type="button"
            aria-pressed={translateVi}
            onClick={onToggleTranslateVi}
            className={`inline-flex items-center gap-1 rounded border px-2 py-0.5 font-mono text-xs font-semibold transition ${
              translateVi
                ? 'border-cyan-500/50 bg-cyan-500/20 text-cyan-200 hover:bg-cyan-500/25'
                : 'border-slate-800 bg-[#0a1220] text-slate-400 hover:text-slate-200'
            }`}
          >
            <Translate size={12} weight="bold" />
            <span>{translateVi ? 'Dịch VI: BẬT' : 'Dịch VI: TẮT'}</span>
          </button>
        </div>

        <div className="flex flex-wrap gap-x-4 gap-y-0 border-b border-slate-800">
          {(
            [
              {
                id: 'all',
                label: `Tất cả (${news.length})`,
                icon: <SquaresFour size={13} weight="duotone" aria-hidden="true" className="shrink-0 text-slate-300" />,
              },
              {
                id: 'hot_multi',
                label: `Đa nguồn (${multiSourceCount})`,
                icon: <Fire size={13} weight="duotone" aria-hidden="true" className="shrink-0 text-amber-300" />,
              },
              {
                id: 'bbc',
                label: `BBC World (${bbcCount})`,
                icon: <Broadcast size={13} weight="duotone" aria-hidden="true" className="shrink-0 text-red-400" />,
              },
              {
                id: 'osint_live',
                label: 'Nguồn mở trực tiếp',
                icon: <Lightning size={13} weight="duotone" aria-hidden="true" className="shrink-0 text-cyan-300" />,
              },
              {
                id: 'vietnam',
                label: 'Việt Nam',
                icon: <VietnamFlagIcon size={13} />,
              },
              {
                id: 'world',
                label: 'Thế giới & Quốc phòng',
                icon: <GlobeHemisphereEast size={13} weight="duotone" aria-hidden="true" className="shrink-0 text-sky-300" />,
              },
              {
                id: 'finance',
                label: `Kinh tế & Tài chính (${financeNewsCount})`,
                icon: <ChartLineUp size={13} weight="duotone" aria-hidden="true" className="shrink-0 text-emerald-300" />,
              },
            ] as const
          ).filter((cat) => cat.id !== 'bbc' || bbcCount > 0 || newsFilter === 'bbc').map((cat) => (
            <button
              key={cat.id}
              type="button"
              aria-pressed={newsFilter === cat.id}
              onClick={() => setNewsFilter(cat.id)}
              className={`-mb-px inline-flex items-center gap-1.5 border-b-2 px-0.5 py-1.5 text-[13px] font-medium transition ${
                newsFilter === cat.id
                  ? 'border-cyan-400 font-semibold text-cyan-200'
                  : 'border-transparent text-slate-400 hover:text-slate-200'
              }`}
            >
              {cat.icon}
              <span>{cat.label}</span>
            </button>
          ))}
        </div>

        <div className="relative">
          <MagnifyingGlass
            size={13}
            aria-hidden="true"
            className="pointer-events-none absolute left-2.5 top-1/2 -translate-y-1/2 text-slate-500"
          />
          <input
            id="news-firehose-search"
            name="newsQuery"
            type="text"
            value={newsQuery}
            onChange={(e) => setNewsQuery(e.target.value)}
            placeholder="Tìm BBC World, tin Tiếng Việt, OSINT hoặc địa danh..."
            aria-label="Tìm tin tức"
            className="min-h-9 w-full rounded-md border border-slate-800 bg-slate-900/70 py-1.5 pl-7 pr-7 text-base text-slate-100 placeholder:text-slate-500 focus:border-cyan-400 focus:outline-none sm:min-h-0 sm:text-xs"
          />
          {newsQuery && (
            <button
              type="button"
              aria-label="Xóa từ khóa tìm kiếm"
              onClick={() => setNewsQuery('')}
              className="absolute right-1.5 top-1/2 flex h-6 w-6 -translate-y-1/2 items-center justify-center rounded text-sm leading-none text-slate-400 transition hover:bg-slate-800 hover:text-slate-100"
            >
              ×
            </button>
          )}
        </div>

        <details className="rounded-md border border-slate-800 bg-slate-900/70">
          <summary className="cursor-pointer px-2.5 py-1.5 text-xs font-medium text-slate-200">
            Bộ lọc{extraFilterCount > 0 ? ` (${extraFilterCount} đang chọn)` : ''}
          </summary>
        <div className="flex flex-wrap items-center gap-1.5 border-t border-slate-800 px-2.5 py-2" role="group" aria-label="Lọc theo vòng đời câu chuyện">
          {(
            [
              {
                id: 'all',
                label: 'Tất cả',
                count: undefined,
                icon: <Pulse size={12} weight="bold" aria-hidden="true" className="shrink-0 text-slate-300" />,
                activeClass: 'border-cyan-500/55 bg-cyan-500/18 text-cyan-200',
              },
              {
                id: 'emerging',
                label: 'Mới xuất hiện',
                count: lifecycleCounts.emerging,
                icon: <Sparkle size={12} weight="fill" aria-hidden="true" className="shrink-0 text-rose-300" />,
                activeClass: 'border-rose-500/55 bg-rose-500/18 text-rose-200',
              },
              {
                id: 'accelerating',
                label: 'Đang lan rộng',
                count: lifecycleCounts.accelerating,
                icon: <TrendUp size={12} weight="bold" aria-hidden="true" className="shrink-0 text-cyan-300" />,
                activeClass: 'border-cyan-500/55 bg-cyan-500/18 text-cyan-200',
              },
              {
                id: 'peaking',
                label: 'Đã phổ biến',
                count: lifecycleCounts.peaking,
                icon: <Warning size={12} weight="fill" aria-hidden="true" className="shrink-0 text-amber-300" />,
                activeClass: 'border-amber-500/55 bg-amber-500/18 text-amber-200',
              },
              {
                id: 'resurgent',
                label: 'Nóng trở lại',
                count: lifecycleCounts.resurgent,
                icon: <ClockCounterClockwise size={12} weight="bold" aria-hidden="true" className="shrink-0 text-violet-300" />,
                activeClass: 'border-violet-500/55 bg-violet-500/18 text-violet-200',
              },
            ] as const
          ).map((pill) => (
            <button
              key={pill.id}
              type="button"
              aria-pressed={lifecycleFilter === pill.id}
              onClick={() => setLifecycleFilter(pill.id)}
              className={`inline-flex items-center gap-1 rounded border px-2 py-0.5 font-mono text-xs font-medium transition ${
                lifecycleFilter === pill.id
                  ? pill.activeClass
                  : 'border-slate-800 bg-slate-900/70 text-slate-400 hover:border-slate-700 hover:text-slate-200'
              }`}
            >
              {pill.icon}
              <span>{pill.label}</span>
              {typeof pill.count === 'number' && pill.count > 0 && (
                <span className="rounded bg-slate-950/70 px-1 text-[11px] tabular-nums text-slate-300">
                  {pill.count}
                </span>
              )}
            </button>
          ))}
        </div>
          <div className="grid grid-cols-2 gap-2 border-t border-slate-800 p-2.5 text-xs">
            <label className="flex min-w-0 flex-col gap-1 text-slate-300">
              Nguồn báo
              <select id="news-source-filter" name="newsSource" aria-label="Nguồn báo" value={sourceFilter} onChange={(e) => setSourceFilter(e.target.value)}
                className="min-h-9 w-full min-w-0 rounded border border-slate-800 bg-[#0a1220] px-2 py-1 text-base text-slate-100 focus:border-cyan-400 sm:min-h-0 sm:text-xs">
                <option value="">Tất cả nguồn</option>
                {sources.map((source) => <option key={source} value={source}>{source}</option>)}
              </select>
            </label>
            <label className="flex min-w-0 flex-col gap-1 text-slate-300">
              Thời gian
              <select id="news-hours-filter" name="newsHours" aria-label="Thời gian" value={hoursFilter} onChange={(e) => setHoursFilter(e.target.value)}
                className="min-h-9 w-full min-w-0 rounded border border-slate-800 bg-[#0a1220] px-2 py-1 text-base text-slate-100 focus:border-cyan-400 sm:min-h-0 sm:text-xs">
                <option value="">Mọi thời gian</option>
                <option value="1">1 giờ qua</option>
                <option value="6">6 giờ qua</option>
                <option value="24">24 giờ qua</option>
                <option value="168">7 ngày qua</option>
              </select>
            </label>
            <label className="flex min-w-0 flex-col gap-1 text-slate-300">
              Địa điểm được nhận diện
              <select id="news-location-filter" name="newsLocation" aria-label="Địa điểm được nhận diện" value={locationFilter} onChange={(e) => setLocationFilter(e.target.value)}
                className="min-h-9 w-full min-w-0 rounded border border-slate-800 bg-[#0a1220] px-2 py-1 text-base text-slate-100 focus:border-cyan-400 sm:min-h-0 sm:text-xs">
                <option value="">Tất cả địa điểm</option>
                {locations.map((location) => <option key={location} value={location}>{location}</option>)}
              </select>
            </label>
            <label className="flex min-w-0 flex-col gap-1 text-slate-300">
              Loại nguồn
              <select id="news-stream-filter" name="newsStream" aria-label="Loại nguồn" value={streamFilter} onChange={(e) => setStreamFilter(e.target.value)}
                className="min-h-9 w-full min-w-0 rounded border border-slate-800 bg-[#0a1220] px-2 py-1 text-base text-slate-100 focus:border-cyan-400 sm:min-h-0 sm:text-xs">
                <option value="">Tất cả luồng</option>
                {Object.entries(STREAM_LABELS).map(([id, label]) => <option key={id} value={id}>{label}</option>)}
              </select>
            </label>
            {extraFilterCount > 0 && (
              <button type="button" onClick={() => {
                setSourceFilter('');
                setLocationFilter('');
                setStreamFilter('');
                setHoursFilter('');
                setLifecycleFilter('all');
              }} className="col-span-2 justify-self-start font-medium text-cyan-300 hover:text-cyan-200">
                Xóa bộ lọc bổ sung
              </button>
            )}
          </div>
          <div className="flex flex-wrap items-center gap-1.5 border-t border-slate-800 px-2.5 py-2 font-mono text-xs">
            {(
              [
                ['RSS', newsStreamStats?.rssCount ?? 0],
                ['Wikimedia', newsStreamStats?.wikimediaCount ?? 0],
                ['HN', newsStreamStats?.hnCount ?? 0],
                ['Reddit', newsStreamStats?.redditCount ?? 0],
              ] as const
            )
              .filter(([, count]) => count > 0)
              .map(([label, count]) => (
                <span
                  key={label}
                  className="rounded border border-slate-800 bg-[#0a1220] px-1.5 py-0.5 text-slate-300 tabular-nums"
                >
                  {label} {count}
                </span>
              ))}
          </div>
        </details>
        <p className="text-xs text-slate-400" aria-live="polite">
          {filteredNews.length} tin phù hợp trong {news.length} tin hiện có
        </p>
      </div>

      <div className="intel-feed-list divide-y divide-slate-800/80 bg-[#0a1220]">
        {filteredNews.length === 0 ? (
          <div className="py-10 text-center text-[13px] text-slate-400">
            Không có bản tin nào khớp điều kiện lọc.
          </div>
        ) : (
          <>
            <FeedHeading tone="news" title="Tin nóng mới nhất" count={sortedNews.length} />
            {sortedNews.slice(0, visibleLimit).map((item, index, shown) => {
              const dayKey = dayKeyOf(item.publishedAt);
              const isTranslated =
                Boolean(item.titleVi) && item.titleVi !== item.title && item.category !== 'vietnam';
              const headline = translateVi ? item.titleVi || item.title : item.title;
              const isFresh = freshNewsIds?.has(item.id) ?? false;
              const needsSignalFallback =
                item.sentimentScore === undefined || item.impactTags === undefined;
              const fallbackSignals = needsSignalFallback
                ? classifyHeadlineSignals(`${item.title} ${item.titleVi ?? ''}`)
                : null;
              const sentimentScore =
                typeof item.sentimentScore === 'number' && Number.isFinite(item.sentimentScore)
                  ? item.sentimentScore
                  : (fallbackSignals?.sentimentScore ?? 0);
              const impactTags =
                item.impactTags !== undefined
                  ? item.impactTags
                  : (fallbackSignals?.impactTags ?? []);
              const effectiveTickers =
                item.tickers && item.tickers.length > 0
                  ? item.tickers
                  : item.category === 'vietnam' || item.category === 'finance'
                    ? extractVnTickers(item.title)
                    : [];
              const lifecycleBadge = renderLifecycleBadge(item);

              return (
                <Fragment key={item.id}>
                {startsNewDay(shown, index, (x) => dayKeyOf(x.publishedAt)) && <DayHeading dayKey={dayKey} />}
                <article
                  className={`perf-card px-4 py-3.5 transition-colors duration-500 hover:bg-slate-900/65 ${
                    isFresh ? 'bg-cyan-500/12' : ''
                  }`}
                >
                  <div className="mt-1.5 flex items-center justify-between gap-2 text-xs">
                    <div className="flex min-w-0 flex-wrap items-center gap-1.5">
                      <span className={`truncate rounded px-1.5 py-0.5 font-semibold ${sourceBadgeStyle(item)}`}>
                        {item.source}
                      </span>
                      {(item.corroborationCount ?? 1) >= 2 && (
                        <span
                          title={
                            item.corroboratedSources && item.corroboratedSources.length > 0
                              ? `Cùng đưa tin: ${item.corroboratedSources.join(', ')}`
                              : `${item.corroborationCount} tòa soạn độc lập cùng đưa tin`
                          }
                          className="inline-flex shrink-0 items-center gap-0.5 rounded border border-amber-400/50 bg-amber-500/20 px-1.5 py-0.5 text-xs font-semibold text-amber-200"
                        >
                          <Fire size={10} weight="fill" className="text-orange-400" />
                          {item.corroborationCount} nguồn
                        </span>
                      )}
                      {lifecycleBadge}
                      {item.isLiveStream && (
                        <span className="inline-flex shrink-0 items-center gap-0.5 rounded bg-cyan-500/20 px-1 py-0.5 text-xs font-semibold text-cyan-200">
                          <Lightning size={9} weight="fill" />
                          LIVE
                        </span>
                      )}
                      {translateVi && isTranslated && (
                        <span className="shrink-0 rounded bg-emerald-500/20 px-1 py-0.5 text-xs text-emerald-200">
                          VI
                        </span>
                      )}
                    </div>
                    <span className="shrink-0 font-medium text-slate-300 tabular-nums">
                      {<ItemTime ts={item.publishedAt} />}
                    </span>
                  </div>

                  <a
                    href={safeHref(item.url)}
                    target="_blank"
                    rel="noreferrer"
                    className="block text-[15px] font-semibold leading-snug text-slate-100 hover:text-cyan-300"
                  >
                    {headline}
                  </a>

                  {translateVi && isTranslated && (
                    <p className="mt-0.5 line-clamp-1 text-xs text-slate-500" title={item.title}>
                      Gốc: {item.title}
                    </p>
                  )}

                  <div className="mt-1.5 flex items-center justify-between gap-2">
                    <span className="flex min-w-0 flex-wrap items-center gap-1 font-mono text-xs text-slate-400">
                      {effectiveTickers.map((ticker) => (
                        <button
                          key={ticker}
                          type="button"
                          aria-label={`Xem biểu đồ mã ${ticker}`}
                          title={`Xem biểu đồ kỹ thuật mã ${ticker}`}
                          onClick={() => onOpenStockChart?.(ticker)}
                          className="cursor-pointer rounded border border-slate-700 bg-slate-900/70 px-1.5 py-0.5 font-semibold text-sky-300 transition hover:border-cyan-400/60 hover:bg-cyan-500/15 hover:text-cyan-200 focus-visible:outline-2 focus-visible:outline-cyan-400"
                        >
                          {ticker}
                        </button>
                      ))}
                      {sentimentScore >= 0.35 && (
                        <span className="inline-flex items-center gap-0.5 rounded border border-emerald-500/40 bg-emerald-500/12 px-1.5 py-0.5 text-[11px] font-medium text-emerald-200">
                          <TrendUp size={10} weight="bold" aria-hidden="true" />
                          <span>Tích cực</span>
                        </span>
                      )}
                      {sentimentScore <= -0.35 && (
                        <span className="inline-flex items-center gap-0.5 rounded border border-rose-500/40 bg-rose-500/12 px-1.5 py-0.5 text-[11px] font-medium text-rose-200">
                          <TrendDown size={10} weight="bold" aria-hidden="true" />
                          <span>Tiêu cực</span>
                        </span>
                      )}
                      {impactTags.slice(0, 3).map((tag) => (
                        <span
                          key={tag}
                          className="rounded border border-slate-700/90 bg-slate-900/80 px-1.5 py-0.5 text-[11px] text-slate-300"
                        >
                          {MACRO_IMPACT_LABELS_VI[tag] ?? tag}
                        </span>
                      ))}
                      {item.matchedLocation}
                    </span>
                    <a
                      href={safeHref(item.url)}
                      target="_blank"
                      rel="noreferrer"
                      className="inline-flex shrink-0 items-center gap-0.5 whitespace-nowrap text-xs text-slate-400 hover:text-slate-200"
                    >
                      Mở nguồn <ArrowSquareOut size={11} />
                    </a>
                  </div>
                </article>
                </Fragment>
              );
            })}
            {filteredNews.length > visibleLimit && (
              <div className="p-3 text-center">
                <button
                  type="button"
                  onClick={() => setVisibleLimit((v) => v + 40)}
                  className="rounded border border-slate-800 bg-slate-900/80 px-3 py-1.5 font-mono text-xs text-slate-300 transition hover:border-cyan-500/50 hover:text-cyan-200"
                >
                  Xem thêm ({filteredNews.length - visibleLimit} tin còn lại)
                </button>
              </div>
            )}
          </>
        )}
      </div>
    </div>
  );
});

export default NewsFirehoseTab;
