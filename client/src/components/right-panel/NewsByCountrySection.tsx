import { useMemo, useState } from 'react';
import type { NewsItem } from '@shared/types';
import { groupNewsByCountry } from '@shared/intelligence';
import { safeHref } from '../../lib/safe-href';
import { formatRelativeTime } from './shared';

const MAX_HEADLINES = 5;

export function NewsByCountrySection({ news }: { news: readonly NewsItem[] }) {
  const groups = useMemo(() => groupNewsByCountry(news), [news]);
  const [picked, setPicked] = useState<string | null>(null);
  const active = groups.find((g) => g.code === picked) ?? groups[0];

  return (
    <section className="rounded-lg border border-slate-800 bg-[#0a1220] p-3">
      <div className="flex items-center justify-between gap-2">
        <h2 className="text-[13px] font-semibold text-slate-100">Tin theo quốc gia</h2>
        <span className="font-mono text-[11px] text-slate-400">Số bài đang theo dõi</span>
      </div>
      {!active ? (
        <p className="mt-2 text-xs text-slate-400">Chưa có tin nào nhắc tới quốc gia trong danh sách theo dõi.</p>
      ) : (
        <>
          <div className="mt-2 flex flex-wrap gap-1.5" role="group" aria-label="Chọn quốc gia">
            {groups.map((g) => (
              <button
                key={g.code}
                type="button"
                aria-pressed={g.code === active.code}
                onClick={() => setPicked(g.code)}
                className={`min-h-7 rounded-md border px-2 py-1 text-xs transition ${
                  g.code === active.code
                    ? 'border-cyan-500/50 bg-cyan-500/15 font-semibold text-cyan-200'
                    : 'border-slate-800 bg-slate-900/70 text-slate-300 hover:border-slate-700 hover:text-slate-100'
                }`}
              >
                {g.name}{' '}
                <span
                  className={`font-mono tabular-nums ${
                    g.code === active.code ? 'text-cyan-300' : 'text-slate-400'
                  }`}
                >
                  {g.items.length}
                </span>
              </button>
            ))}
          </div>
          <ul className="mt-2 divide-y divide-slate-800/80 rounded-md border border-slate-800/80 bg-slate-900/70">
            {active.items.slice(0, MAX_HEADLINES).map((item) => (
              <li key={item.id} className="px-2.5 py-2 transition-colors hover:bg-slate-800/45">
                <a
                  href={safeHref(item.url)}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="block text-xs font-medium leading-snug text-slate-100 transition hover:text-cyan-300"
                >
                  {item.titleVi || item.title}
                </a>
                <div className="mt-0.5 font-mono text-[11px] text-slate-400 tabular-nums">
                  {item.source} · {formatRelativeTime(item.publishedAt)}
                </div>
              </li>
            ))}
          </ul>
          {active.items.length > MAX_HEADLINES && (
            <p className="mt-1.5 text-[11px] text-slate-400">
              Còn {active.items.length - MAX_HEADLINES} bài khác nhắc tới {active.name}.
            </p>
          )}
        </>
      )}
    </section>
  );
}
