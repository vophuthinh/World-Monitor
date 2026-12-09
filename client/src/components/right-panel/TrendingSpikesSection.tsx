import { Fire } from '@phosphor-icons/react';
import type { detectTrendingSpikes } from '@shared/intelligence';

export function TrendingSpikesSection({ trendingSpikes, onJumpToNews, onJumpToTechCyber }: {
  trendingSpikes: ReturnType<typeof detectTrendingSpikes>;
  onJumpToNews: (query: string) => void;
  onJumpToTechCyber: (opts: { query?: string; scanIoc?: string }) => void;
}) {
  if (!(trendingSpikes.length > 0)) return null;
  return (
    <section className="rounded-lg border border-slate-800 bg-[#0a1220] p-3">
      <h2 className="flex items-center gap-1.5 text-[13px] font-semibold text-slate-100">
        <Fire size={13} className="text-amber-400" weight="fill" />
        <span>Từ khóa &amp; lỗ hổng tăng đột biến</span>
      </h2>
      <div className="mt-2 flex flex-wrap gap-1.5">
        {trendingSpikes.map((sp) => (
          <button
            key={sp.term}
            type="button"
            onClick={() => {
              const keyword = sp.searchQuery ?? sp.term.split(' / ')[0];
              const dest =
                sp.targetTab ?? (sp.kind === 'cve' || sp.kind === 'tech_ai' ? 'tech' : 'news');
              if (dest === 'tech') {
                onJumpToTechCyber({ query: keyword });
              } else {
                onJumpToNews(keyword);
              }
            }}
            className={`inline-flex items-center gap-1 rounded border px-2 py-0.5 font-mono text-xs transition ${
              sp.kind === 'cve'
                ? 'border-rose-500/45 bg-rose-500/12 text-rose-200 hover:bg-rose-500/20'
                : 'border-slate-800 bg-slate-900/75 text-slate-200 hover:border-cyan-500/45 hover:text-cyan-200'
            }`}
          >
            <span className="font-semibold">{sp.term}</span>
            <span className="text-slate-400">×{sp.mentions}</span>
          </button>
        ))}
      </div>
    </section>
  );
}
