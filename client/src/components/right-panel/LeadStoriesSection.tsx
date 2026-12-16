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
  if (lead.length === 0) return loading ? <SectionSkeleton minHeight={209} /> : null;
  return (
    <section aria-labelledby="lead-stories-title" className="rounded-lg border border-slate-800 bg-[#0a1220] p-3">
      <h2 id="lead-stories-title" className="text-[17px] font-semibold text-slate-100">
        Tin được nhiều nguồn đưa
      </h2>
      <ol className="mt-2 divide-y divide-slate-800">
        {lead.map((n) => (
          <li key={n.id} className="py-2 first:pt-0 last:pb-0">
            <a
              href={safeHref(n.url)}
              target="_blank"
              rel="noopener noreferrer"
              className="block text-[15px] leading-snug font-semibold text-slate-100 transition hover:text-cyan-300"
            >
              {translateVi ? n.titleVi || n.title : n.title}
            </a>
            <p className="mt-0.5 text-xs text-slate-400">
              {n.source}
              {(n.corroborationCount ?? 1) > 1 ? ` · ${n.corroborationCount} nguồn` : ''} · {formatRelativeTime(n.publishedAt)}
            </p>
          </li>
        ))}
      </ol>
    </section>
  );
}
