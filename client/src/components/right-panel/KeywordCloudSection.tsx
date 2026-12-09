import { Hash } from '@phosphor-icons/react';
import { hierarchy, pack } from 'd3-hierarchy';
import { useMemo } from 'react';
import type { CloudKind, CloudWord } from '@shared/keyword-cloud';

const KIND_STYLE: Record<CloudKind, { bubble: string; dot: string; label: string }> = {
  news: { bubble: 'border-cyan-400/60 bg-cyan-500/20 text-slate-100', dot: 'bg-cyan-400', label: 'Tin tức' },
  tech: {
    bubble: 'border-emerald-400/60 bg-emerald-500/20 text-slate-100',
    dot: 'bg-emerald-400',
    label: 'Công nghệ & an ninh mạng',
  },
  policy: { bubble: 'border-amber-400/60 bg-amber-500/20 text-slate-100', dot: 'bg-amber-400', label: 'Chính sách' },
  trend: { bubble: 'border-rose-400/60 bg-rose-500/20 text-slate-100', dot: 'bg-rose-400', label: 'Google Trends VN' },
};

const MAX_WORDS = 15;

/** Circle packing on a 100x100 board: bubble area follows the word's weight, so size alone shows what is hottest. */
function layout(words: readonly CloudWord[]) {
  const root = hierarchy<{ w?: CloudWord; children?: { w: CloudWord }[] }>({ children: words.map((w) => ({ w })) })
    // Flatten a little so the smallest bubbles stay big enough to hold a label.
    .sum((d) => (d.w ? 0.15 + d.w.weight : 0));
  return pack<{ w?: CloudWord }>().size([100, 100]).padding(0.8)(root).leaves();
}

export function KeywordCloudSection({
  words,
  onPick,
}: {
  words: readonly CloudWord[];
  onPick: (word: CloudWord) => void;
}) {
  const shown = useMemo(() => words.slice(0, MAX_WORDS), [words]);
  const bubbles = useMemo(() => layout(shown), [shown]);
  if (shown.length === 0) return null;
  const present = new Set(shown.map((w) => w.kind));
  return (
    <section className="rounded-lg border border-slate-800 bg-[#0a1220] p-3" aria-labelledby="keyword-cloud-title">
      <div className="flex flex-wrap items-baseline justify-between gap-x-2">
        <h2 id="keyword-cloud-title" className="flex items-center gap-1.5 text-[13px] font-semibold text-slate-100">
          <Hash size={13} weight="bold" className="text-cyan-400" />
          <span>Chủ đề nóng hôm nay</span>
        </h2>
        <span className="text-[11px] text-slate-400">Bong bóng càng to càng nhiều nguồn nhắc trong 24 giờ qua</span>
      </div>

      <div className="mx-auto mt-2 w-full max-w-[560px] [container-type:inline-size]">
        <div className="relative aspect-square w-full">
          {bubbles.map((b) => {
            const w = b.data.w as CloudWord;
            const longest = Math.max(...w.term.split(' ').map((s) => s.length));
            // Font in cqw (1% of board width): fit the longest word inside the circle, cap by radius.
            const font = Math.min(b.r * 0.46, (b.r * 1.6) / (longest * 0.62));
            return (
              <button
                key={`${w.kind}:${w.term}`}
                type="button"
                onClick={() => onPick(w)}
                title={w.docs > 0 ? `${w.term} · ${w.docs} bài · ${w.sources} nguồn` : `${w.term} · ${KIND_STYLE.trend.label}`}
                className={`absolute flex flex-col items-center justify-center rounded-full border text-center font-semibold leading-[1.1] transition hover:brightness-125 hover:ring-2 hover:ring-white/40 ${KIND_STYLE[w.kind].bubble}`}
                style={{
                  left: `${b.x - b.r}%`,
                  top: `${b.y - b.r}%`,
                  width: `${b.r * 2}%`,
                  height: `${b.r * 2}%`,
                  fontSize: `${font}cqw`,
                }}
              >
                <span className="[overflow-wrap:anywhere]">{w.term}</span>
                {w.docs > 0 && b.r > 11 && <span className="mt-0.5 font-mono text-[0.62em] font-medium opacity-70">{w.docs}</span>}
              </button>
            );
          })}
        </div>
      </div>

      <div className="mt-3 flex flex-wrap items-center gap-x-3 gap-y-0.5 text-[11px] text-slate-400">
        {(Object.keys(KIND_STYLE) as CloudKind[])
          .filter((k) => present.has(k))
          .map((k) => (
            <span key={k} className="inline-flex items-center gap-1">
              <span className={`h-1.5 w-1.5 rounded-full ${KIND_STYLE[k].dot}`} />
              {KIND_STYLE[k].label}
            </span>
          ))}
        <span>· Số = bài viết · Bấm vào để lọc tin</span>
      </div>
    </section>
  );
}
