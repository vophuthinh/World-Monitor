import type { CSSProperties } from 'react';
import { Fire, Hash } from '@phosphor-icons/react';
import type { CloudKind, ResolvedCloudWord } from '@shared/keyword-cloud';

const KIND_LABEL: Record<CloudKind, string> = {
  news: 'Google Trends',
  tech: 'Wikipedia',
  policy: 'GDELT (báo chí thế giới)',
  trend: 'Mastodon',
};

const MAX_WORDS = 24;
const MIN_PX = 13;
const MAX_PX = 26;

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
  const maxWeight = Math.max(0.0001, ...shown.map((w) => w.weight));

  return (
    <section className="@container rounded-lg border border-slate-800 bg-[#0a1220] p-3" aria-labelledby="keyword-cloud-title">
      <div className="flex flex-wrap items-baseline justify-between gap-x-2">
        <h2 id="keyword-cloud-title" className="flex items-center gap-1.5 text-[17px] font-semibold text-slate-100">
          <Hash size={13} weight="bold" aria-hidden="true" className="text-cyan-400" />
          <span>Chủ đề nóng hôm nay</span>
        </h2>
        <span className="text-xs text-slate-400">Đang được tìm kiếm, đọc và bàn tán nhiều nhất trên mạng</span>
      </div>

      <ul className="kw-rank mt-3 grid gap-x-6 gap-y-0.5 @2xl:grid-cols-2">
        {shown.map((w) => {
          // Long phrases would dominate at full size, so cap them by length.
          const lenCap = w.term.length > 28 ? 15 : w.term.length > 18 ? 19 : MAX_PX;
          const px = Math.min(lenCap, Math.round(MIN_PX + (w.weight / maxWeight) ** 1.4 * (MAX_PX - MIN_PX)));
          const tooltip =
            w.docs > 0
              ? `${w.docs} bài · ${w.sources} nguồn độc lập trong 24 giờ${w.surging ? ' (đang tăng tốc 6h qua)' : ''}${w.leadHeadline ? `\n— ${w.leadHeadline}` : ''}`
              : `${KIND_LABEL[w.kind]}${w.note ? ` · ${w.note}` : ''}${w.leadHeadline ? `\n— ${w.leadHeadline}` : ''}`;
          const ariaLabel = `${w.term}${w.context ? `, ${w.context}` : ''} — ${KIND_LABEL[w.kind]}${w.docs > 0 ? `, ${w.docs} bài trong 24 giờ` : ''}${w.surging ? ', đang tăng tốc' : ''}`;
          return (
            <li key={`${w.kind}:${w.term}`}>
              <button
                type="button"
                data-kind={w.kind}
                onClick={() => onPick(w)}
                title={tooltip}
                aria-label={ariaLabel}
                style={{ '--kw-size': `${px}px`, '--kw-w': `${Math.round(8 + (w.weight / maxWeight) ** 1.4 * 92)}%` } as CSSProperties}
                className="kw-chip flex w-full items-baseline gap-1.5 rounded px-1.5 py-1 text-left font-semibold leading-tight transition"
              >
                <span className="min-w-0 truncate" title={w.term}>{w.term}</span>
                {w.context && <span className="text-xs font-normal text-slate-400">{w.context}</span>}
                {w.surging && (
                  <Fire
                    data-surging="true"
                    size={Math.max(11, Math.round(px * 0.45))}
                    weight="fill"
                    aria-hidden="true"
                    className="kw-surge-flame shrink-0 self-start"
                  />
                )}
                {w.docs > 0 && (
                  <sup className="ml-auto pl-2 text-xs font-medium text-slate-400 tabular-nums">{w.docs}</sup>
                )}
              </button>
            </li>
          );
        })}
      </ul>

      <div className="mt-3 flex flex-wrap items-center gap-1.5 text-xs text-slate-400">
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
        <span className="ml-1">Thanh càng dài càng được quan tâm nhiều. Bấm để mở nguồn gốc.</span>
      </div>
    </section>
  );
}
