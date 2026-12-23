import { memo, useState } from 'react';
import { CalendarCheck, Coins, HandCoins, UserSwitch } from '@phosphor-icons/react';
import { isMeetingDateOnly } from '@shared/corporate-events';
import type { VnCorporateActionEvent, VnMarketCorporateCalendar } from '@shared/types';
import { safeHref } from '../../../lib/safe-href';

function formatIsoVi(iso?: string): string {
  if (!iso) return '—';
  const parts = iso.slice(0, 10).split('-');
  return parts.length === 3 ? `${parts[2]}/${parts[1]}/${parts[0]}` : iso;
}

function eventValueBadge(ev: VnCorporateActionEvent): string | undefined {
  if (ev.cashVndPerShare !== undefined) {
    return `${ev.cashVndPerShare.toLocaleString('vi-VN')} đ/cp`;
  }
  if (ev.ratioLabel) {
    return `Tỷ lệ ${ev.ratioLabel}`;
  }
  return undefined;
}

export interface VnCorporateCalendarSectionProps {
  calendar?: VnMarketCorporateCalendar;
  onPickSymbol?: (symbol: string) => void;
  embedded?: boolean;
}

export const VnCorporateCalendarSection = memo(function VnCorporateCalendarSection({
  calendar,
  onPickSymbol,
  embedded = false,
}: VnCorporateCalendarSectionProps) {
  const [tab, setTab] = useState<'dividends' | 'insiders'>('dividends');

  if (!calendar) return null;
  const dividendRows =
    calendar.upcomingEvents.length > 0
      ? [...calendar.upcomingEvents, ...calendar.recentEvents.slice(0, 6)]
      : calendar.recentEvents;
  const insiderRows = calendar.insiderDeals;

  if (dividendRows.length === 0 && insiderRows.length === 0) return null;

  const wrapperClass = embedded
    ? 'space-y-2.5'
    : 'rounded-lg border border-slate-800 bg-[#0a1220] p-3 space-y-2.5';

  return (
    <section className={wrapperClass} aria-label="Lịch chốt quyền cổ tức GDKHQ và giao dịch cổ đông nội bộ">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-center gap-1.5">
          <CalendarCheck size={15} weight="duotone" className="shrink-0 text-amber-400" aria-hidden="true" />
          <h3 className="font-mono text-xs font-bold tracking-wider text-slate-100">
            LỊCH CHỐT QUYỀN CỔ TỨC (GDKHQ) &amp; GIAO DỊCH NỘI BỘ (169 MÃ &amp; HPT)
          </h3>
        </div>

        <div className="flex items-center gap-1 font-mono text-xs" role="group" aria-label="Chuyển bảng sự kiện doanh nghiệp">
          <button
            type="button"
            aria-pressed={tab === 'dividends'}
            onClick={() => setTab('dividends')}
            className={`inline-flex items-center gap-1 rounded border px-2 py-0.5 font-semibold transition ${
              tab === 'dividends'
                ? 'border-amber-500/55 bg-amber-500/15 text-amber-200'
                : 'border-slate-800 bg-slate-900/80 text-slate-400 hover:text-slate-200'
            }`}
          >
            <Coins size={12} aria-hidden="true" />
            <span>Cổ tức &amp; ĐHĐCĐ ({dividendRows.length})</span>
          </button>
          <button
            type="button"
            aria-pressed={tab === 'insiders'}
            onClick={() => setTab('insiders')}
            className={`inline-flex items-center gap-1 rounded border px-2 py-0.5 font-semibold transition ${
              tab === 'insiders'
                ? 'border-cyan-500/55 bg-cyan-500/15 text-cyan-200'
                : 'border-slate-800 bg-slate-900/80 text-slate-400 hover:text-slate-200'
            }`}
          >
            <UserSwitch size={12} aria-hidden="true" />
            <span>Giao dịch Nội bộ ({insiderRows.length})</span>
          </button>
        </div>
      </div>

      {tab === 'dividends' ? (
        <ul className="divide-y divide-slate-800/80 rounded-md border border-slate-800/90 bg-slate-900/50 px-2.5 font-mono text-xs">
          {dividendRows.slice(0, 10).map((ev) => {
            const valBadge = eventValueBadge(ev);
            return (
              <li key={ev.id} className="flex flex-wrap items-center justify-between gap-2 py-2">
                <div className="min-w-0 flex-1 space-y-0.5">
                  <div className="flex flex-wrap items-center gap-1.5">
                    {onPickSymbol ? (
                      <button
                        type="button"
                        onClick={() => onPickSymbol(ev.symbol)}
                        className="rounded border border-cyan-500/50 bg-cyan-500/15 px-1.5 py-0.5 font-bold text-cyan-200 transition hover:bg-cyan-500/30"
                      >
                        {ev.symbol}
                      </button>
                    ) : (
                      <span className="rounded border border-cyan-500/40 bg-cyan-500/15 px-1.5 py-0.5 font-bold text-cyan-200">
                        {ev.symbol}
                      </span>
                    )}
                    <span
                      className={`rounded border px-1.5 py-0.5 text-[10px] font-semibold ${
                        ev.isUpcoming
                          ? 'border-emerald-500/45 bg-emerald-500/15 text-emerald-200'
                          : 'border-slate-700 bg-slate-800 text-slate-300'
                      }`}
                    >
                      {isMeetingDateOnly(ev) ? (ev.isUpcoming ? 'SẮP HỌP' : 'ĐÃ HỌP') : ev.isUpcoming ? 'SẮP GDKHQ' : 'ĐÃ CHỐT'} ·{' '}
                      {formatIsoVi(ev.exRightDate)}
                    </span>
                    {valBadge && (
                      <span className="inline-flex items-center gap-1 rounded border border-amber-500/45 bg-amber-500/15 px-1.5 py-0.5 text-[11px] font-bold text-amber-200">
                        <HandCoins size={11} aria-hidden="true" />
                        <span>{valBadge}</span>
                      </span>
                    )}
                  </div>
                  <p className="font-sans text-xs text-slate-200">{ev.note}</p>
                </div>
              </li>
            );
          })}
        </ul>
      ) : (
        <ul className="divide-y divide-slate-800/80 rounded-md border border-slate-800/90 bg-slate-900/50 px-2.5 font-mono text-xs">
          {insiderRows.slice(0, 10).map((deal) => {
            const href = safeHref(deal.url);
            return (
              <li key={deal.id} className="flex flex-wrap items-center justify-between gap-2 py-2">
                <div className="min-w-0 flex-1 space-y-0.5">
                  <div className="flex flex-wrap items-center gap-1.5">
                    {onPickSymbol ? (
                      <button
                        type="button"
                        onClick={() => onPickSymbol(deal.symbol)}
                        className="rounded border border-cyan-500/50 bg-cyan-500/15 px-1.5 py-0.5 font-bold text-cyan-200 transition hover:bg-cyan-500/30"
                      >
                        {deal.symbol}
                      </button>
                    ) : (
                      <span className="rounded border border-cyan-500/40 bg-cyan-500/15 px-1.5 py-0.5 font-bold text-cyan-200">
                        {deal.symbol}
                      </span>
                    )}
                    <span
                      className={`rounded border px-1.5 py-0.5 text-[10px] font-bold ${
                        deal.action === 'buy'
                          ? 'border-emerald-500/50 bg-emerald-500/15 text-emerald-200'
                          : deal.action === 'sell'
                            ? 'border-rose-500/50 bg-rose-500/15 text-rose-200'
                            : 'border-slate-700 bg-slate-800 text-slate-300'
                      }`}
                    >
                      {deal.action === 'buy'
                        ? deal.status === 'completed'
                          ? 'ĐÃ MUA'
                          : 'ĐK MUA'
                        : deal.action === 'sell'
                          ? deal.status === 'completed'
                            ? 'ĐÃ BÁN'
                            : 'ĐK BÁN'
                          : 'NỘI BỘ'}
                    </span>
                    {deal.volumeShares !== undefined && (
                      <span className="text-[11px] font-semibold text-slate-200 tabular-nums">
                        {deal.volumeShares.toLocaleString('vi-VN')} CP
                      </span>
                    )}
                    {deal.date && <span className="text-[11px] text-slate-400">{formatIsoVi(deal.date)}</span>}
                  </div>
                  {href ? (
                    <a
                      href={href}
                      target="_blank"
                      rel="noreferrer"
                      className="block font-sans text-xs text-slate-200 hover:text-cyan-200"
                    >
                      {deal.actorSummary}
                    </a>
                  ) : (
                    <p className="font-sans text-xs text-slate-200">{deal.actorSummary}</p>
                  )}
                </div>
              </li>
            );
          })}
        </ul>
      )}
    </section>
  );
});
