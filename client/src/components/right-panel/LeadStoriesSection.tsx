import { useEffect, useState } from 'react';
import type { NewsItem } from '@shared/types';
import { safeHref } from '../../lib/safe-href';
import { SectionSkeleton, formatRelativeTime } from './shared';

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
  const story = (n: NewsItem, isMain: boolean) => (
    <a
      href={safeHref(n.url)}
      target="_blank"
      rel="noopener noreferrer"
      className={`group flex h-full items-start gap-3 rounded-lg border p-3 transition hover:-translate-y-0.5 hover:border-cyan-400 motion-reduce:hover:translate-y-0 ${
        isMain ? 'border-cyan-500/30 bg-cyan-500/10' : 'border-slate-800 bg-slate-900/70'
      }`}
    >
      <span className="flex w-12 shrink-0 flex-col items-center rounded-md bg-cyan-500/10 py-1 text-cyan-300">
        <span className="text-lg font-bold tabular-nums leading-none">{n.corroborationCount}</span>
        <span className="text-xs font-semibold">nguồn</span>
      </span>
      <span className="block min-w-0">
        <span className="block text-sm font-semibold leading-snug text-slate-100 underline-offset-4 group-hover:underline">
          {translateVi ? n.titleVi || n.title : n.title}
        </span>
        <span className="mt-1.5 block text-xs text-slate-400">
          {n.source} · {formatRelativeTime(n.publishedAt)}
        </span>
      </span>
    </a>
  );
  return (
    <section aria-labelledby="lead-stories-title" className="rounded-lg border border-slate-800 bg-[#0a1220] p-3">
      <div className="mb-3 flex items-end gap-2 border-b border-slate-800">
        <h2 id="lead-stories-title" className="-mb-px border-b-2 border-cyan-400 pb-1.5 text-[17px] font-bold text-slate-100">
          Tin được nhiều nguồn đưa
        </h2>
        <span className="ml-auto pb-1.5 text-xs text-slate-400">12 giờ qua</span>
      </div>
      <ul className="grid gap-2 md:grid-cols-3">
        {lead.map((n, index) => (
          <li key={n.id}>{story(n, index === 0)}</li>
        ))}
      </ul>
    </section>
  );
}
