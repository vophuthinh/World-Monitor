import { Fire, Hash } from '@phosphor-icons/react';
import type { CloudKind, ResolvedCloudWord } from '@shared/keyword-cloud';

const KIND_STYLE: Record<CloudKind, { dot: string; label: string }> = {
  news: { dot: 'bg-cyan-400', label: 'Tin tức' },
  tech: { dot: 'bg-emerald-400', label: 'Công nghệ & an ninh mạng' },
  policy: { dot: 'bg-amber-400', label: 'Chính sách' },
  trend: { dot: 'bg-rose-400', label: 'Google Trends VN' },
};

const MAX_WORDS = 24;
// Rank decides the size, so the eye reads the list from the biggest chip down: top 3, next 7, the rest.
const tierOf = (rank: number) => (rank < 3 ? 0 : rank < 10 ? 1 : 2);
const TIER_CLS = [
  'px-3.5 py-2 text-lg font-semibold',
  'px-3 py-1.5 text-[15px] font-medium',
  'px-2.5 py-1 text-[13px] font-medium',
];

export function KeywordCloudSection({
  words,
  onPick,
}: {
  words: readonly ResolvedCloudWord[];
  onPick: (word: ResolvedCloudWord) => void;
}) {
  if (words.length === 0) return null;
  const shown = words.slice(0, MAX_WORDS);
  const present = new Set(shown.map((w) => w.kind));
  const anySurging = shown.some((w) => w.surging);

  return (
    <section className="rounded-lg border border-slate-800 bg-[#0a1220] p-3" aria-labelledby="keyword-cloud-title">
      <div className="flex flex-wrap items-baseline justify-between gap-x-2">
        <h2 id="keyword-cloud-title" className="flex items-center gap-1.5 text-[13px] font-semibold text-slate-100">
          <Hash size={13} weight="bold" aria-hidden="true" className="text-cyan-400" />
          <span>Chủ đề nóng hôm nay</span>
        </h2>
        <span className="text-[11px] text-slate-400">Thực thể &amp; sự kiện đa nguồn trong 24 giờ qua</span>
      </div>

      <ul className="mt-3 flex flex-wrap items-center gap-2">
        {shown.map((w, rank) => {
          const tier = tierOf(rank);
          const tooltip =
            w.docs > 0
              ? `${w.docs} bài · ${w.sources} nguồn độc lập trong 24 giờ${w.surging ? ' (đang tăng tốc 6h qua)' : ''}${w.leadHeadline ? `\n— ${w.leadHeadline}` : ''}`
              : KIND_STYLE[w.kind].label;
          const ariaLabel = `${w.term}${w.context ? `, ${w.context}` : ''} — ${KIND_STYLE[w.kind].label}${w.docs > 0 ? `, ${w.docs} bài trong 24 giờ` : ''}${w.surging ? ', đang tăng tốc' : ''}`;
          return (
            <li key={`${w.kind}:${w.term}`}>
              <button
                type="button"
                onClick={() => onPick(w)}
                title={tooltip}
                aria-label={ariaLabel}
                className={`inline-flex items-center gap-1.5 rounded-md border bg-slate-900/70 font-[family-name:system-ui] leading-tight tracking-normal text-slate-100 transition hover:border-cyan-500/55 hover:bg-slate-900 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-cyan-400 ${
                  w.surging ? 'border-amber-500/40' : 'border-slate-700/80'
                } ${TIER_CLS[tier]}`}
              >
                <span aria-hidden="true" className={`h-2 w-2 shrink-0 rounded-full ${KIND_STYLE[w.kind].dot}`} />
                <span>{w.term}</span>
                {w.context && (
                  <span className="text-[0.88em] font-normal text-slate-400">· {w.context}</span>
                )}
                {w.surging && (
                  <Fire
                    data-surging="true"
                    size={tier === 0 ? 14 : 12}
                    weight="fill"
                    aria-hidden="true"
                    className="shrink-0 text-amber-400"
                  />
                )}
                {w.docs > 0 && (
                  <span className="font-mono text-[11px] font-medium text-slate-400 tabular-nums">{w.docs}</span>
                )}
              </button>
            </li>
          );
        })}
      </ul>

      <div className="mt-3 flex flex-wrap items-center gap-x-3 gap-y-0.5 text-[11px] text-slate-400">
        {(Object.keys(KIND_STYLE) as CloudKind[])
          .filter((k) => present.has(k))
          .map((k) => (
            <span key={k} className="inline-flex items-center gap-1">
              <span aria-hidden="true" className={`h-1.5 w-1.5 rounded-full ${KIND_STYLE[k].dot}`} />
              {KIND_STYLE[k].label}
            </span>
          ))}
        {anySurging && (
          <span className="inline-flex items-center gap-0.5 text-amber-300/90">
            <Fire size={11} weight="fill" aria-hidden="true" />
            Tăng tốc 6h
          </span>
        )}
        <span>· Số = bài trong 24h · Bấm vào để lọc tin</span>
      </div>
    </section>
  );
}
