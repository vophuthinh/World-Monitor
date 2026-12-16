import { useEffect, useState } from 'react';
import type { NewsItem } from '@shared/types';
import { safeHref } from '../../lib/safe-href';
import { SectionSkeleton, TAG, formatRelativeTime } from './shared';

const WINDOW_MS = 12 * 3_600_000;
const COUNT = 3;

/** The few stories most outlets repeated in the last 12 hours, newest first among equals. */
export function pickLeadStories(news: readonly NewsItem[], now = Date.now()): NewsItem[] {
  return news
    .filter((n) => n.url && Number.isFinite(n.publishedAt) && n.publishedAt <= now && now - n.publishedAt <= WINDOW_MS && (n.corroborationCount ?? 1) > 1)
    .sort((a, b) => (b.corroborationCount ?? 1) - (a.corroborationCount ?? 1) || b.publishedAt - a.publishedAt)
    .slice(0, COUNT);
}

export function LeadStoriesSection({ news, translateVi, loading = false }: { news: readonly NewsItem[]; translateVi: boolean; loading?: boolean }) {
  // Re-check the 12 h cutoff every minute so an unchanged feed does not keep an expired lead.
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    const id = setInterval(() => setNow(Date.now()), 60_000);
    return () => clearInterval(id);
  }, []);
  const lead = pickLeadStories(news, now);
  if (lead.length === 0) return loading ? <SectionSkeleton minHeight={255} /> : null;
  return (
    <section aria-labelledby="lead-stories-title" className="rounded-lg border border-slate-800 bg-[#0a1220] p-3">
      <div className="flex items-center gap-2">
        <span aria-hidden className="h-4 w-1 rounded-full bg-cyan-400" />
        <h2 id="lead-stories-title" className="text-[17px] font-semibold text-slate-100">
          Tin được nhiều nguồn đưa
        </h2>
        <span className="ml-auto text-xs text-slate-400">12 giờ qua</span>
      </div>
      <ol className="mt-2 space-y-1">
        {lead.map((n, i) => (
          <li key={n.id}>
            <a
              href={safeHref(n.url)}
              target="_blank"
              rel="noopener noreferrer"
              className="group flex gap-3 rounded-md px-2 py-2 transition hover:bg-cyan-500/10"
            >
              <span className="mt-0.5 w-5 shrink-0 text-center text-lg leading-none font-bold text-cyan-300 tabular-nums">{i + 1}</span>
              <span className="min-w-0 flex-1">
                <span className="block text-[15px] leading-snug font-semibold text-slate-100 transition group-hover:text-cyan-300">
                  {translateVi ? n.titleVi || n.title : n.title}
                </span>
                <span className="mt-1 flex flex-wrap items-center gap-x-2 gap-y-1 text-xs text-slate-400">
                  <span className={`rounded px-1.5 py-0.5 font-semibold tabular-nums ${TAG.cyan}`}>{n.corroborationCount} nguồn</span>
                  <span>{n.source}</span>
                  <span aria-hidden>·</span>
                  <span>{formatRelativeTime(n.publishedAt)}</span>
                </span>
              </span>
            </a>
          </li>
        ))}
      </ol>
    </section>
  );
}
