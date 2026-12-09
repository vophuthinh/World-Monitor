import { Fire, Hash } from '@phosphor-icons/react';
import type { CloudKind, ResolvedCloudWord } from '@shared/keyword-cloud';

const KIND_LABEL: Record<CloudKind, string> = {
  news: 'Tin tức',
  tech: 'Công nghệ & an ninh mạng',
  policy: 'Chính sách',
  trend: 'Google Trends VN',
};

const MAX_WORDS = 20;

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
  const maxDocs = Math.max(1, ...shown.map((w) => w.docs));

  return (
    <section className="@container rounded-lg border border-slate-800 bg-[#0a1220] p-3" aria-labelledby="keyword-cloud-title">
      <div className="flex flex-wrap items-baseline justify-between gap-x-2">
        <h2 id="keyword-cloud-title" className="flex items-center gap-1.5 text-[13px] font-semibold text-slate-100">
          <Hash size={13} weight="bold" aria-hidden="true" className="text-cyan-400" />
          <span>Chủ đề nóng hôm nay</span>
        </h2>
        <span className="text-[11px] text-slate-400">Thực thể &amp; sự kiện đa nguồn trong 24 giờ qua</span>
      </div>

      <ul className="mt-3 gap-x-6 @2xl:columns-2">
        {shown.map((w, rank) => {
          const tooltip =
            w.docs > 0
              ? `${w.docs} bài · ${w.sources} nguồn độc lập trong 24 giờ${w.surging ? ' (đang tăng tốc 6h qua)' : ''}${w.leadHeadline ? `\n— ${w.leadHeadline}` : ''}`
              : KIND_LABEL[w.kind];
          const ariaLabel = `${w.term}${w.context ? `, ${w.context}` : ''} — ${KIND_LABEL[w.kind]}${w.docs > 0 ? `, ${w.docs} bài trong 24 giờ` : ''}${w.surging ? ', đang tăng tốc' : ''}`;
          return (
            <li key={`${w.kind}:${w.term}`} className="break-inside-avoid">
              <button
                type="button"
                data-kind={w.kind}
                onClick={() => onPick(w)}
                title={tooltip}
                aria-label={ariaLabel}
                className="kw-chip grid w-full grid-cols-[1.5rem_minmax(0,1fr)_4.5rem_1.75rem] items-center gap-x-2 rounded-md px-2 py-1.5 text-left transition"
              >
                <span className="font-mono text-[11px] tabular-nums text-slate-400">{rank + 1}</span>
                <span className="flex min-w-0 items-center gap-1.5">
                  <span className="truncate text-[14px] font-semibold text-slate-100">{w.term}</span>
                  {w.context && <span className="truncate text-xs text-slate-400">{w.context}</span>}
                  {w.surging && (
                    <Fire
                      data-surging="true"
                      size={13}
                      weight="fill"
                      aria-hidden="true"
                      className="kw-surge-flame shrink-0"
                    />
                  )}
                </span>
                <span aria-hidden="true" className="kw-track h-1 overflow-hidden rounded-full">
                  <span className="kw-bar block h-full rounded-full" style={{ width: `${Math.max(8, (w.docs / maxDocs) * 100)}%` }} />
                </span>
                <span className="text-right font-mono text-xs tabular-nums text-slate-300">{w.docs > 0 ? w.docs : ''}</span>
              </button>
            </li>
          );
        })}
      </ul>

      <div className="mt-3 flex flex-wrap items-center gap-1.5 text-[11px] text-slate-400">
        {(Object.keys(KIND_LABEL) as CloudKind[])
          .filter((k) => present.has(k))
          .map((k) => (
            <span
              key={k}
              data-kind={k}
              className="kw-legend-pill inline-flex items-center rounded px-2 py-0.5 font-medium"
            >
              {KIND_LABEL[k]}
            </span>
          ))}
        {anySurging && (
          <span className="kw-surge-pill inline-flex items-center gap-1 rounded px-2 py-0.5 font-medium">
            <Fire size={12} weight="fill" aria-hidden="true" className="kw-surge-flame shrink-0" />
            Tăng tốc 6h
          </span>
        )}
        <span className="ml-1">Số là bài trong 24h. Bấm để lọc tin.</span>
      </div>
    </section>
  );
}
