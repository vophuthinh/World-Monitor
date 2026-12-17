import { CalendarBlank } from '@phosphor-icons/react';
import type { buildMarketCatalystCalendar } from '@shared/catalysts-and-chokepoints';
import { UsFlagIcon, VietnamFlagIcon } from '../../ui/TacticalIcons';

export function CatalystCalendarSection({
  catalystCalendar,
  confirmedReleaseDates,
  embedded = false,
}: {
  catalystCalendar: ReturnType<typeof buildMarketCatalystCalendar>;
  confirmedReleaseDates?: Readonly<Record<string, string>>;
  embedded?: boolean;
}) {
  if (!(catalystCalendar.length > 0)) return null;

  const content = (
    <>
      {!embedded && (
        <div className="mb-2 flex items-center justify-between gap-2">
          <h2 className="flex items-center gap-1.5 font-mono text-sm font-semibold tracking-wider text-slate-200">
            <CalendarBlank size={13} weight="duotone" className="shrink-0 text-cyan-400" />
            <span>LỊCH SỰ KIỆN XÚC TÁC &amp; ĐÁO HẠN SẮP TỚI</span>
          </h2>
          <span className="font-mono text-xs text-slate-400">Giờ VN</span>
        </div>
      )}
      <div className="space-y-1.5">
        {catalystCalendar.slice(0, 7).map((ev) => {
          const directConfirmed = Boolean(confirmedReleaseDates?.[ev.id]);
          const isEstimated = directConfirmed ? false : Boolean(ev.estimated);
          const scheduleSource =
            ev.scheduleSource ?? (directConfirmed ? 'Lịch FRED/BLS' : 'Lịch tĩnh');
          const badgeCls =
            ev.urgency === 'imminent'
              ? 'border-rose-500/50 bg-rose-500/20 text-rose-200'
              : ev.urgency === 'soon'
                ? 'border-amber-500/45 bg-amber-500/18 text-amber-200'
                : 'border-slate-700 bg-slate-800/90 text-slate-300';
          return (
            <div
              key={ev.id}
              className="flex items-center justify-between gap-2.5 rounded-md border border-slate-800 bg-slate-900/70 px-2.5 py-2"
            >
              <div className="min-w-0">
                <div className="flex items-center gap-1.5">
                  {ev.region === 'VN' ? <VietnamFlagIcon size={13} /> : <UsFlagIcon size={13} />}
                  <span className="text-xs font-semibold text-slate-100">
                    {ev.title}
                  </span>
                </div>
                <div className="mt-0.5 text-xs leading-snug text-slate-400">
                  {ev.impactNote.replace(/\s*[—–]\s*/g, ' - ')}
                </div>
              </div>
              <div className="shrink-0 text-right font-mono tabular-nums">
                <span
                  className={`inline-block rounded border px-1.5 py-0.5 text-xs font-bold ${badgeCls}`}
                >
                  {ev.daysUntil === 0 ? 'HÔM NAY' : `Còn ${ev.daysUntil} ngày`}
                </span>
                <div className="mt-0.5 text-xs text-slate-400">
                  {ev.dateLabel}
                  {isEstimated ? ' · Ước tính' : ` · ${scheduleSource}`}
                </div>
              </div>
            </div>
          );
        })}
      </div>
      <p className="mt-2 text-xs leading-snug text-slate-400">
        Ngày ước tính và lịch tĩnh có thể thay đổi; kiểm tra lịch chính thức trước khi giao dịch. Không hiển thị FOMC khi hết lịch tĩnh.
      </p>
    </>
  );

  if (embedded) return <div>{content}</div>;

  return (
    <section className="rounded-lg border border-slate-800 bg-[#0a1220] p-3">
      {content}
    </section>
  );
}
