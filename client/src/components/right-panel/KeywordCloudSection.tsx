import { Hash } from '@phosphor-icons/react';
import type { CloudKind, CloudWord } from '@shared/keyword-cloud';

const KIND_STYLE: Record<CloudKind, { cls: string; label: string }> = {
  news: { cls: 'text-cyan-300 hover:text-cyan-100', label: 'Tin tức' },
  tech: { cls: 'text-emerald-300 hover:text-emerald-100', label: 'Công nghệ & an ninh mạng' },
  policy: { cls: 'text-amber-300 hover:text-amber-100', label: 'Chính sách' },
  trend: { cls: 'text-rose-300 hover:text-rose-100', label: 'Google Trends VN' },
};

/** Biggest words in the middle, smaller ones toward the edges, so the wrapped rows read as one cloud. */
function arrangeAroundCenter(words: readonly CloudWord[]): CloudWord[] {
  const out: CloudWord[] = [];
  words.forEach((w, i) => (i % 2 === 0 ? out.push(w) : out.unshift(w)));
  return out;
}

export function KeywordCloudSection({
  words,
  onPick,
}: {
  words: readonly CloudWord[];
  onPick: (word: CloudWord) => void;
}) {
  if (words.length === 0) return null;
  const present = new Set(words.map((w) => w.kind));
  return (
    <section className="rounded-lg border border-slate-800 bg-[#0a1220] p-3" aria-labelledby="keyword-cloud-title">
      <div className="flex flex-wrap items-baseline justify-between gap-x-2">
        <h2 id="keyword-cloud-title" className="flex items-center gap-1.5 text-[13px] font-semibold text-slate-100">
          <Hash size={13} weight="bold" className="text-cyan-400" />
          <span>Chủ đề nóng hôm nay</span>
        </h2>
        <span className="text-[11px] text-slate-400">Cụm từ nhiều nguồn cùng nhắc trong 24 giờ qua</span>
      </div>

      <ul className="mt-3 flex flex-wrap items-center justify-center gap-x-3.5 gap-y-1.5 py-1">
        {arrangeAroundCenter(words).map((w) => {
          const size = Math.round(12 + w.weight ** 1.5 * 18);
          return (
            <li key={`${w.kind}:${w.term}`} className="leading-tight">
              <button
                type="button"
                onClick={() => onPick(w)}
                title={w.docs > 0 ? `${w.docs} bài · ${w.sources} nguồn` : KIND_STYLE.trend.label}
                style={{ fontSize: `${size}px` }}
                className={`rounded px-0.5 transition-colors ${w.weight > 0.6 ? 'font-bold' : 'font-medium'} ${KIND_STYLE[w.kind].cls}`}
              >
                {w.term}
              </button>
            </li>
          );
        })}
      </ul>

      <div className="mt-2 flex flex-wrap items-center justify-center gap-x-3 gap-y-0.5 text-[11px] text-slate-400">
        {(Object.keys(KIND_STYLE) as CloudKind[])
          .filter((k) => present.has(k))
          .map((k) => (
            <span key={k} className="inline-flex items-center gap-1">
              <span className={`h-1.5 w-1.5 rounded-full bg-current ${KIND_STYLE[k].cls.split(' ')[0]}`} />
              {KIND_STYLE[k].label}
            </span>
          ))}
        <span>· Bấm vào từ để lọc tin</span>
      </div>
    </section>
  );
}
