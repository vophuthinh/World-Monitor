import { memo, useState, type ReactNode } from 'react';
import {
  ArrowsClockwise,
  ArrowSquareOut,
  CalendarBlank,
  CaretDown,
  Globe,
  GraphicsCard,
  MapPin,
  VideoCamera,
} from '@phosphor-icons/react';
import type { CollectorId, TechEventItem, TechEventsSnapshot } from '@shared/types';
import { safeHref } from '../../lib/safe-href';
import { MicrosoftLogoIcon, VietnamFlagIcon } from '../ui/TacticalIcons';
import { formatRelativeTime } from './shared';

type Scope = 'vn' | 'ms' | 'nv' | 'world';

// One colour and mark per group, shared by the filter buttons and the rows.
const SCOPES: Record<Scope, { label: string; match: (e: TechEventItem) => boolean; logo: ReactNode; tone: string }> = {
  vn: { label: 'Việt Nam', match: (e) => e.isVietnam, logo: <VietnamFlagIcon />, tone: 'border-rose-500/45 bg-rose-500/15 text-rose-200' },
  ms: { label: 'Microsoft', match: (e) => e.isMicrosoft, logo: <MicrosoftLogoIcon />, tone: 'border-sky-500/45 bg-sky-500/15 text-sky-200' },
  nv: { label: 'NVIDIA', match: (e) => e.isNvidia, logo: <GraphicsCard size={13} weight="fill" aria-hidden="true" />, tone: 'border-lime-500/45 bg-lime-500/15 text-lime-200' },
  world: { label: 'Quốc tế', match: (e) => !e.isVietnam, logo: <Globe size={13} weight="bold" aria-hidden="true" />, tone: 'border-amber-500/45 bg-amber-500/15 text-amber-200' },
};

const DAY_MS = 86_400_000;
const COLLAPSED_COUNT = 6;
// Sources publish dates only (midnight UTC), so read them in UTC or the day shifts west of Greenwich.
const rangeFmt = new Intl.DateTimeFormat('vi-VN', { day: '2-digit', month: '2-digit', timeZone: 'UTC' });

function countdown(e: TechEventItem, now: number): { text: string; live: boolean } | null {
  const today = Math.floor(now / DAY_MS) * DAY_MS;
  if (e.startsAt <= today && today <= e.endsAt) return { text: 'Đang diễn ra', live: true };
  const days = Math.round((e.startsAt - today) / DAY_MS);
  if (days === 1) return { text: 'Ngày mai', live: false };
  return days > 1 && days <= 60 ? { text: `${days} ngày nữa`, live: false } : null;
}

function EventRow({ e, now }: { e: TechEventItem; now: number }) {
  const start = new Date(e.startsAt);
  const when = countdown(e, now);
  const range = e.endsAt > e.startsAt ? `${rangeFmt.format(e.startsAt)} – ${rangeFmt.format(e.endsAt)}` : null;
  const group = SCOPES[e.isMicrosoft ? 'ms' : e.isNvidia ? 'nv' : e.isVietnam ? 'vn' : 'world'];
  return (
    <li>
      <a
        href={safeHref(e.url)}
        target="_blank"
        rel="noopener noreferrer"
        className="group flex items-center gap-3 rounded-md border border-slate-800 bg-slate-900/50 p-2 transition hover:border-cyan-500/50 hover:bg-slate-900/80"
      >
        <span className={`flex h-12 w-12 shrink-0 flex-col items-center justify-center rounded-md border leading-none ${group.tone}`}>
          <span className="font-mono text-lg font-semibold tabular-nums">
            {String(start.getUTCDate()).padStart(2, '0')}
          </span>
          <span className="mt-1 text-[11px] font-medium">T{start.getUTCMonth() + 1}</span>
        </span>

        <div className="min-w-0 flex-1">
          <p className="line-clamp-2 text-[13px] font-semibold leading-snug text-slate-100">{e.title}</p>
          <div className="mt-1 flex flex-wrap items-center gap-x-2 gap-y-1 text-xs text-slate-400">
            <span className="inline-flex items-center gap-1">
              {e.online ? (
                <VideoCamera size={12} aria-hidden="true" className="text-slate-500" />
              ) : (
                <MapPin size={12} aria-hidden="true" className="text-slate-500" />
              )}
              {e.online ? 'Trực tuyến' : e.city ?? 'Chưa rõ địa điểm'}
            </span>
            {range && <span className="font-mono tabular-nums">{range}</span>}
            <span className={`inline-flex items-center gap-1 rounded border px-1.5 py-px text-[11px] font-medium ${group.tone}`}>
              {group.logo}
              {group.label}
            </span>
            <span className="text-slate-500">{e.source}</span>
          </div>
        </div>

        <div className="flex shrink-0 flex-col items-end gap-1">
          {when && (
            <span
              className={`rounded border px-1.5 py-0.5 text-[11px] font-semibold ${
                when.live
                  ? 'border-emerald-500/40 bg-emerald-500/15 text-emerald-300'
                  : 'border-slate-700 bg-slate-900/70 text-slate-300'
              }`}
            >
              {when.text}
            </span>
          )}
          <ArrowSquareOut size={12} aria-hidden="true" className="text-slate-500 transition group-hover:text-cyan-300" />
        </div>
      </a>
    </li>
  );
}

export const TechEventsSection = memo(function TechEventsSection({
  techEvents,
  onForceRefresh,
  refreshingIds,
}: {
  techEvents?: TechEventsSnapshot;
  onForceRefresh?: (collectorId: CollectorId | 'polymarket-news') => void;
  refreshingIds?: ReadonlySet<string>;
}) {
  const [scope, setScope] = useState<Scope>('vn');
  const [expanded, setExpanded] = useState(false);
  const all = techEvents?.items ?? [];
  const items = all.filter(SCOPES[scope].match);
  const shown = expanded ? items : items.slice(0, COLLAPSED_COUNT);
  const now = Date.now();

  return (
    <section className="rounded-lg border border-slate-800 bg-[#0a1220] p-3">
      <div className="flex flex-wrap items-center justify-between gap-1.5">
        <h2 className="sec-title flex items-center gap-1.5 text-[17px] font-semibold text-slate-100">
          <CalendarBlank size={13} className="text-cyan-400" weight="bold" />
          <span>Sự kiện công nghệ</span>
        </h2>
        {onForceRefresh && (
          <button
            type="button"
            onClick={() => onForceRefresh('tech-events')}
            title="Làm mới danh sách sự kiện"
            className="inline-flex min-w-8 items-center justify-center rounded border border-slate-800 bg-slate-900/75 px-1.5 py-0.5 text-slate-300 sm:min-w-6 transition hover:border-cyan-500/50 hover:text-cyan-200"
          >
            <ArrowsClockwise size={10} className={refreshingIds?.has('tech-events') ? 'animate-spin text-cyan-300' : ''} />
          </button>
        )}
      </div>

      <div className="mt-2 flex flex-wrap gap-1" role="group" aria-label="Lọc sự kiện">
        {(Object.keys(SCOPES) as Scope[]).map((s) => (
          <button
            key={s}
            type="button"
            aria-pressed={scope === s}
            onClick={() => {
              setScope(s);
              setExpanded(false);
            }}
            className={`inline-flex items-center gap-1 rounded border px-2 py-0.5 text-xs font-medium transition ${SCOPES[s].tone} ${
              scope === s ? 'font-bold !border-current' : ''
            }`}
          >
            {SCOPES[s].logo}
            {SCOPES[s].label} ({all.filter(SCOPES[s].match).length})
          </button>
        ))}
      </div>

      {shown.length === 0 ? (
        <p className="mt-3 rounded-md border border-dashed border-slate-800 py-5 text-center text-xs text-slate-400">
          {techEvents ? 'Chưa có sự kiện sắp tới trong nhóm này.' : 'Đang tải sự kiện...'}
        </p>
      ) : (
        <ul className="mt-2 space-y-1.5">
          {shown.map((e) => (
            <EventRow key={e.id} e={e} now={now} />
          ))}
        </ul>
      )}

      <div className="mt-2 flex items-center justify-between text-xs text-slate-400">
        {items.length > COLLAPSED_COUNT ? (
          <button
            type="button"
            onClick={() => setExpanded((v) => !v)}
            aria-expanded={expanded}
            className="inline-flex items-center gap-1 rounded px-1 py-0.5 font-medium text-cyan-300 hover:text-cyan-200"
          >
            <CaretDown size={11} className={expanded ? 'rotate-180' : ''} aria-hidden="true" />
            {expanded ? 'Thu gọn' : `Xem thêm ${items.length - COLLAPSED_COUNT} sự kiện`}
          </button>
        ) : (
          <span />
        )}
        {techEvents?.updatedAt ? (
          <span className="font-mono">Cập nhật {formatRelativeTime(techEvents.updatedAt)}</span>
        ) : null}
      </div>
    </section>
  );
});
