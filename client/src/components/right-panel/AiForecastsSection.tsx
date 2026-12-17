import { memo, useState } from 'react';
import { ArrowsClockwise, ArrowSquareOut, CaretDown, Newspaper, Sparkle } from '@phosphor-icons/react';
import type { AiForecastItem, AiForecastsSnapshot, CollectorId } from '@shared/types';
import { safeHref } from '../../lib/safe-href';
import { TAG, formatCompactUsd, formatRelativeTime, probabilityTone } from './shared';

type Scope = 'all' | 'agi' | 'labs' | 'infra';
type VenueFilter = 'all' | AiForecastItem['source'];

// Order mirrors how a viewer thinks: when AGI arrives, who leads the race, what it costs and who pays for it.
const SCOPES: Record<Scope, { label: string; match: (m: AiForecastItem) => boolean }> = {
  all: { label: 'Tất cả', match: () => true },
  agi: { label: 'Mốc AGI', match: (m) => m.theme === 'agi' },
  labs: { label: 'Cuộc đua lab', match: (m) => m.theme === 'labs' },
  infra: { label: 'Hạ tầng & vốn', match: (m) => m.theme === 'compute' || m.theme === 'money' },
};

const SOURCE_LABEL: Record<AiForecastItem['source'], string> = {
  polymarket: 'Polymarket',
  kalshi: 'Kalshi · CFTC',
  manifold: 'Manifold',
  metaculus: 'Metaculus',
};

const SOURCE_BADGE_STYLE: Record<AiForecastItem['source'], string> = {
  polymarket: TAG.sky,
  kalshi: TAG.emerald,
  manifold: TAG.indigo,
  metaculus: TAG.amber,
};

const VENUES: readonly { id: VenueFilter; label: string }[] = [
  { id: 'all', label: 'Mọi sàn' },
  { id: 'polymarket', label: 'Polymarket' },
  { id: 'kalshi', label: 'Kalshi · CFTC' },
  { id: 'manifold', label: 'Manifold' },
  { id: 'metaculus', label: 'Metaculus' },
];
const COLLAPSED_COUNT = 6;
const BRIEF_COUNT = 3;
const dateFmt = new Intl.DateTimeFormat('vi-VN', { day: '2-digit', month: '2-digit', year: 'numeric' });

/** AGI questions read as a timeline, so earliest deadline first; the rest keep the server's volume order. */
function sortFor(scope: Scope, items: AiForecastItem[]): AiForecastItem[] {
  if (scope !== 'agi') return items;
  return [...items].sort((a, b) => (a.closesAt ?? Infinity) - (b.closesAt ?? Infinity));
}

function MarketRow({ m, translateVi }: { m: AiForecastItem; translateVi: boolean }) {
  const pct = Math.round(m.prob * 100);
  const tone = probabilityTone(pct);
  return (
    <li>
      <a
        href={safeHref(m.url)}
        target="_blank"
        rel="noopener noreferrer"
        className="group flex items-center gap-3 rounded-md border border-slate-800 bg-slate-900/50 p-2 transition hover:border-cyan-500/50 hover:bg-slate-900/80"
      >
        <div className="w-14 shrink-0 text-center">
          <div className={`font-mono text-lg font-semibold tabular-nums ${tone.text}`}>{pct}%</div>
          <div className="mt-1 h-1 overflow-hidden rounded bg-slate-800" aria-hidden="true">
            <div className="h-full rounded" style={{ width: `${pct}%`, backgroundColor: tone.bar }} />
          </div>
        </div>
        <div className="min-w-0 flex-1">
          <p className="line-clamp-2 text-[13px] font-semibold leading-snug text-slate-100">
            {translateVi ? m.titleVi || m.title : m.title}
          </p>
          <div className="mt-1 flex flex-wrap items-center gap-x-2 gap-y-0.5 text-xs text-slate-400">
            <span>
              {m.leader ? 'Dẫn đầu: ' : 'Khả năng xảy ra'}
              {m.leader && <span className="font-medium text-slate-200">{m.leader}</span>}
            </span>
            <span className={`rounded px-1.5 py-px text-[11px] font-medium ${SOURCE_BADGE_STYLE[m.source]}`}>
              {SOURCE_LABEL[m.source]}
            </span>
            {(m.source === 'polymarket' || m.source === 'kalshi') && m.volume24h ? (
              <span className="font-mono tabular-nums">Giao dịch 24h {formatCompactUsd(m.volume24h)}</span>
            ) : null}
            {m.source === 'manifold' && m.traders ? (
              <span className="font-mono tabular-nums">{m.traders} người tham gia</span>
            ) : null}
            {m.source === 'metaculus' && m.traders ? (
              <span className="font-mono tabular-nums">{m.traders} dự báo viên</span>
            ) : null}
            {m.closesAt ? <span>đến {dateFmt.format(m.closesAt)}</span> : null}
          </div>
        </div>
        <ArrowSquareOut size={12} aria-hidden="true" className="shrink-0 text-slate-500 transition group-hover:text-cyan-300" />
      </a>
    </li>
  );
}

export const AiForecastsSection = memo(function AiForecastsSection({
  aiForecasts,
  translateVi,
  onForceRefresh,
  refreshingIds,
}: {
  aiForecasts?: AiForecastsSnapshot;
  translateVi: boolean;
  onForceRefresh?: (collectorId: CollectorId | 'polymarket-news') => void;
  refreshingIds?: ReadonlySet<string>;
}) {
  const [scope, setScope] = useState<Scope>('all');
  const [venue, setVenue] = useState<VenueFilter>('all');
  const [expanded, setExpanded] = useState(false);
  const markets = aiForecasts?.markets ?? [];
  const scopeMarkets = markets.filter(SCOPES[scope].match);
  const venueMarkets = venue === 'all' ? markets : markets.filter((m) => m.source === venue);
  const items = sortFor(
    scope,
    scopeMarkets.filter((m) => venue === 'all' || m.source === venue),
  );
  const shown = expanded ? items : items.slice(0, COLLAPSED_COUNT);
  const briefs = (aiForecasts?.briefs ?? []).slice(0, BRIEF_COUNT);

  return (
    <section className="rounded-lg border border-slate-800 bg-[#0a1220] p-3">
      <div className="flex flex-wrap items-center justify-between gap-1.5">
        <h2 className="sec-title flex items-center gap-1.5 text-[17px] font-semibold text-slate-100">
          <Sparkle size={13} className="text-cyan-400" weight="fill" />
          <span>Dự báo AI &amp; AGI</span>
        </h2>
        {onForceRefresh && (
          <button
            type="button"
            onClick={() => onForceRefresh('ai-forecasts')}
            title="Làm mới dự báo AI"
            className="inline-flex items-center rounded border border-slate-800 bg-slate-900/75 px-1.5 py-0.5 text-slate-300 transition hover:border-cyan-500/50 hover:text-cyan-200"
          >
            <ArrowsClockwise size={10} className={refreshingIds?.has('ai-forecasts') ? 'animate-spin text-cyan-300' : ''} />
          </button>
        )}
      </div>
      <p className="mt-1 text-xs text-slate-400">Xác suất do thị trường dự báo định giá, không phải dự báo của hệ thống.</p>

      <div className="mt-2 flex flex-wrap gap-1" role="group" aria-label="Lọc dự báo AI">
        {(Object.keys(SCOPES) as Scope[]).map((s) => (
          <button
            key={s}
            type="button"
            aria-pressed={scope === s}
            onClick={() => {
              setScope(s);
              setExpanded(false);
            }}
            className={`rounded border px-2 py-0.5 text-xs font-medium transition ${
              scope === s
                ? 'border-cyan-500/50 bg-cyan-500/15 font-semibold text-cyan-200'
                : 'border-slate-800 bg-slate-900/70 text-slate-400 hover:text-slate-200'
            }`}
          >
            {SCOPES[s].label} ({venueMarkets.filter(SCOPES[s].match).length})
          </button>
        ))}
      </div>

      <div className="mt-1.5 flex flex-wrap gap-1" role="group" aria-label="Lọc sàn dự báo AI">
        {VENUES.map((v) => {
          const count =
            v.id === 'all'
              ? scopeMarkets.length
              : scopeMarkets.filter((m) => m.source === v.id).length;
          return (
            <button
              key={v.id}
              type="button"
              aria-pressed={venue === v.id}
              onClick={() => {
                setVenue(v.id);
                setExpanded(false);
              }}
              className={`rounded border px-2 py-0.5 text-[11px] font-medium transition ${
                venue === v.id
                  ? 'border-cyan-500/50 bg-cyan-500/15 font-semibold text-cyan-200'
                  : 'border-slate-800 bg-slate-900/55 text-slate-400 hover:text-slate-200'
              }`}
            >
              {v.label} ({count})
            </button>
          );
        })}
      </div>

      {shown.length === 0 ? (
        <p className="mt-3 rounded-md border border-dashed border-slate-800 py-5 text-center text-xs text-slate-400">
          {aiForecasts ? 'Chưa có thị trường dự báo trong nhóm này.' : 'Đang tải dự báo...'}
        </p>
      ) : (
        <ul className="mt-2 space-y-1.5">
          {shown.map((m) => (
            <MarketRow key={m.id} m={m} translateVi={translateVi} />
          ))}
        </ul>
      )}
      {items.length > COLLAPSED_COUNT && (
        <button
          type="button"
          onClick={() => setExpanded((v) => !v)}
          aria-expanded={expanded}
          className="mt-2 inline-flex items-center gap-1 rounded px-1 py-0.5 text-xs font-medium text-cyan-300 hover:text-cyan-200"
        >
          <CaretDown size={11} className={expanded ? 'rotate-180' : ''} aria-hidden="true" />
          {expanded ? 'Thu gọn' : `Xem thêm ${items.length - COLLAPSED_COUNT} thị trường`}
        </button>
      )}

      {briefs.length > 0 && (
        <div className="mt-3 border-t border-slate-800/80 pt-2">
          <h3 className="flex items-center gap-1.5 text-xs font-semibold text-slate-200">
            <Newspaper size={12} className="text-cyan-400" aria-hidden="true" />
            Phân tích mới · AI Investment Brief
          </h3>
          <ul className="mt-1 space-y-0.5">
            {briefs.map((b) => (
              <li key={b.id}>
                <a
                  href={safeHref(b.url)}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="group flex items-start gap-2 rounded px-1 py-0.5 text-xs hover:bg-slate-900/70"
                >
                  <span className="min-w-0 flex-1">
                    <span className="line-clamp-2 font-medium leading-snug text-slate-100">{translateVi ? b.titleVi || b.title : b.title}</span>
                    <span className="text-slate-500">Exponential View · {formatRelativeTime(b.publishedAt)}</span>
                  </span>
                  <ArrowSquareOut size={11} aria-hidden="true" className="mt-0.5 shrink-0 text-slate-500 group-hover:text-cyan-300" />
                </a>
              </li>
            ))}
          </ul>
        </div>
      )}

      <p className="mt-3 text-xs leading-snug text-slate-500">
        Đồng thuận chuyên gia về thời điểm AGI:{' '}
        <a href="https://theagiclock.com/" target="_blank" rel="noopener noreferrer" className="text-cyan-300 hover:text-cyan-200">
          The AGI Clock
        </a>{' '}
        (xem trên trang gốc). Nguồn: Polymarket · Kalshi (CFTC) · Manifold · Metaculus · Exponential View
        {aiForecasts?.updatedAt ? ` · cập nhật ${formatRelativeTime(aiForecasts.updatedAt)}` : ''}.
      </p>
    </section>
  );
});
