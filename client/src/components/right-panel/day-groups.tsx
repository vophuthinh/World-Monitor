import { Buildings, CalendarBlank, Cpu, Newspaper, Scales } from '@phosphor-icons/react';
import { formatRelativeTime } from './shared';

const VN_TZ = 'Asia/Ho_Chi_Minh';
const dayKeyFmt = new Intl.DateTimeFormat('en-CA', { timeZone: VN_TZ });
const clockFmt = new Intl.DateTimeFormat('vi-VN', { timeZone: VN_TZ, hour: '2-digit', minute: '2-digit', hour12: false });
const WEEKDAYS = ['Chủ nhật', 'Thứ hai', 'Thứ ba', 'Thứ tư', 'Thứ năm', 'Thứ sáu', 'Thứ bảy'];
const DAY_MS = 86_400_000;

const viDate = (key: string) => key.split('-').reverse().join('/');

/** Calendar day in Vietnam time as "yyyy-mm-dd"; '' when there is no usable date. */
export const dayKeyOf = (ts: number) => (ts > 0 ? dayKeyFmt.format(ts) : '');

/** Newest first; items without a date go last. Array.sort is stable, so equal times keep the server order. */
export function sortNewestFirst<T>(items: T[], tsOf: (item: T) => number): T[] {
  return items.sort((a, b) => (tsOf(b) > 0 ? tsOf(b) : -Infinity) - (tsOf(a) > 0 ? tsOf(a) : -Infinity) || 0);
}

/** True when `index` starts a new day, so the list can print a heading above it. */
export function startsNewDay<T>(items: readonly T[], index: number, keyOf: (item: T) => string): boolean {
  return index === 0 || keyOf(items[index]) !== keyOf(items[index - 1]);
}

/** Clock time, plus how long ago for today's items (earlier days already sit under a day heading). */
export function ItemTime({ ts }: { ts: number }) {
  if (!(ts > 0)) return <>chưa rõ giờ</>;
  const today = dayKeyOf(ts) === dayKeyOf(Date.now());
  return (
    <>
      {clockFmt.format(ts)}
      {today && <span className="item-rel">{formatRelativeTime(ts)}</span>}
    </>
  );
}

export function DayHeading({ dayKey }: { dayKey: string }) {
  const now = Date.now();
  let name = 'Không rõ ngày';
  if (dayKey) {
    if (dayKey === dayKeyOf(now)) name = 'Hôm nay';
    else if (dayKey === dayKeyOf(now - DAY_MS)) name = 'Hôm qua';
    else if (dayKey > dayKeyOf(now)) name = 'Sắp tới';
    else name = WEEKDAYS[new Date(`${dayKey}T12:00:00Z`).getUTCDay()];
  }
  return (
    <h3 className="day-heading sticky top-0 z-10 flex items-center gap-2 bg-[#0a1220] px-3 py-2 text-xs font-semibold text-slate-300">
      <CalendarBlank size={14} weight="bold" aria-hidden="true" className="shrink-0 text-slate-400" />
      <span>{name}</span>
      {dayKey && <span className="font-normal text-slate-400 tabular-nums">{viDate(dayKey)}</span>}
      <span aria-hidden="true" className="h-px flex-1 bg-slate-800" />
    </h3>
  );
}

const FEED_ICONS = { news: Newspaper, tech: Cpu, policy: Scales, hpt: Buildings } as const;

/** Title above a news list, so it stands apart from the boards and the day headings. */
export function FeedHeading({ tone, title, count, unit = 'tin' }: { tone: keyof typeof FEED_ICONS; title: string; count: number; unit?: string }) {
  const Icon = FEED_ICONS[tone];
  return (
    <header className="feed-heading">
      <div className="flex items-center gap-2 px-5 py-2.5">
        <Icon size={16} weight="bold" aria-hidden="true" className="shrink-0 text-cyan-300" />
        <h3 className="sec-title flex min-w-0 flex-1 items-center gap-1.5 text-sm font-bold text-slate-100">{title}</h3>
        <span className="shrink-0 text-xs tabular-nums text-slate-400">{count} {unit}</span>
      </div>
    </header>
  );
}
