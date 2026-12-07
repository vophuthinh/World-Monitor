import { Broadcast } from '@phosphor-icons/react';
import { safeHref } from '../../lib/safe-href';
import type { Dispatch, SetStateAction } from 'react';

export function WatchlistSection({ watchlistTerms, setWatchlistTerms, newWatchTerm, setNewWatchTerm, selectedWatchTerm, setSelectedWatchTerm, watchlistHitsMap }: {
  watchlistTerms: string[];
  setWatchlistTerms: Dispatch<SetStateAction<string[]>>;
  newWatchTerm: string;
  setNewWatchTerm: (value: string) => void;
  selectedWatchTerm: string | null;
  setSelectedWatchTerm: Dispatch<SetStateAction<string | null>>;
  watchlistHitsMap: Map<string, Array<{ id: string; title: string; source: string; url: string; publishedAt: number }>>;
}) {
  return (
    <section className="rounded-lg border border-slate-800 bg-[#0a1220] p-3">
      <div className="flex items-center justify-between gap-2">
        <h2 className="flex items-center gap-1.5 text-[13px] font-semibold text-slate-100">
          <Broadcast size={13} className="text-cyan-400" weight="fill" />
          <span>Theo dõi từ khóa tự động</span>
        </h2>
        <form
          onSubmit={(e) => {
            e.preventDefault();
            const clean = newWatchTerm.trim();
            if (!clean) return;
            if (!watchlistTerms.some((t) => t.toLowerCase() === clean.toLowerCase())) {
              setWatchlistTerms((prev) => [...prev.slice(-8), clean]);
            }
            setNewWatchTerm('');
          }}
          className="flex items-center gap-1"
        >
          <input
            id="intel-watchlist-term"
            name="watchlistTerm"
            aria-label="Thêm từ khóa theo dõi"
            type="text"
            value={newWatchTerm}
            onChange={(e) => setNewWatchTerm(e.target.value)}
            placeholder="+ Thêm từ khóa..."
            className="min-h-9 w-36 rounded-md border border-slate-800 bg-slate-900/70 px-2 py-1 text-base text-slate-100 placeholder:text-slate-500 focus:border-cyan-400 focus:outline-none sm:min-h-0 sm:w-32 sm:text-xs"
          />
        </form>
      </div>

      <div className="mt-2 flex flex-wrap gap-1.5">
        {watchlistTerms.map((term) => {
          const count = watchlistHitsMap.get(term)?.length ?? 0;
          const active = selectedWatchTerm === term;
          return (
            <span
              key={term}
              className={`inline-flex items-center gap-1 rounded border px-2 py-0.5 text-xs transition ${
                active
                  ? 'border-cyan-500/55 bg-cyan-500/18 text-cyan-200'
                  : count > 0
                    ? 'border-amber-500/40 bg-amber-500/12 text-amber-200'
                    : 'border-slate-800 bg-slate-900/70 text-slate-400'
              }`}
            >
              <button
                type="button"
                onClick={() => setSelectedWatchTerm((prev) => (prev === term ? null : term))}
                className="inline-flex items-center gap-1 font-medium"
              >
                <span>{term}</span>
                <span className="rounded bg-[#0a1220] px-1 font-mono text-[11px] tabular-nums">{count}</span>
              </button>
              <button
                type="button"
                onClick={() => {
                  setWatchlistTerms((prev) => prev.filter((x) => x !== term));
                  if (selectedWatchTerm === term) setSelectedWatchTerm(null);
                }}
                title={`Xóa ${term}`}
                className="ml-0.5 text-slate-500 hover:text-rose-300"
              >
                ×
              </button>
            </span>
          );
        })}
      </div>

      {selectedWatchTerm && (
        <div className="mt-2 max-h-[160px] divide-y divide-slate-800/80 overflow-y-auto rounded-md border border-slate-800/80 bg-slate-900/70 px-2.5 py-1">
          {(watchlistHitsMap.get(selectedWatchTerm) ?? []).length === 0 ? (
            <div className="py-2 text-center text-xs text-slate-400">
              Chưa có tín hiệu mới khớp từ khóa &ldquo;{selectedWatchTerm}&rdquo;.
            </div>
          ) : (
            (watchlistHitsMap.get(selectedWatchTerm) ?? []).map((hit) => (
              <a
                key={hit.id}
                href={safeHref(hit.url)}
                target="_blank"
                rel="noreferrer"
                className="block py-1.5 text-xs leading-snug text-slate-200 hover:text-cyan-200"
              >
                <span className="mr-1.5 rounded border border-slate-800 bg-[#0a1220] px-1.5 py-0.2 font-mono text-[11px] text-cyan-300">
                  {hit.source}
                </span>
                <span>{hit.title}</span>
              </a>
            ))
          )}
        </div>
      )}
    </section>
  );
}
