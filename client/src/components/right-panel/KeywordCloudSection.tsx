import type { CSSProperties } from 'react';
import { Fire, Hash } from '@phosphor-icons/react';
import type { CloudKind, ResolvedCloudWord } from '@shared/keyword-cloud';
import { SectionSkeleton } from './shared';

const KIND_LABEL: Record<CloudKind, string> = {
  news: 'Google Trends',
  tech: 'Wikipedia',
  policy: 'GDELT (báo chí thế giới)',
  trend: 'Mastodon',
  bluesky: 'Bluesky',
};

const MAX_WORDS = 28;
const MIN_PX = 13;
const MAX_PX = 26;

// Visual order only: biggest words in the middle, smaller ones alternating outward, so the
// cloud reads as a shape. DOM order stays by rank for keyboard and screen readers.
const cloudOrder = (rank: number) => (rank % 2 === 0 ? 1000 + rank : 1000 - rank);

export function KeywordCloudSection({
  words,
  onPick,
  loading = false,
}: {
  words: readonly ResolvedCloudWord[];
  onPick: (word: ResolvedCloudWord) => void;
  loading?: boolean;
}) {
  if (words.length === 0) return loading ? <SectionSkeleton minHeight={386} /> : null;
  const shown = words.slice(0, MAX_WORDS);
  const present = new Set(shown.map((w) => w.kind));
  const anySurging = shown.some((w) => w.surging);
  const maxWeight = Math.max(0.0001, ...shown.map((w) => w.weight));

  return (
    <section className="@container rounded-lg border border-slate-800 bg-[#0a1220] p-3" aria-labelledby="keyword-cloud-title">
      <div className="flex flex-wrap items-baseline justify-between gap-x-2">
        <h2 id="keyword-cloud-title" className="sec-title flex items-center gap-1.5 text-[17px] font-semibold text-slate-100">
          <Hash size={13} weight="bold" aria-hidden="true" className="text-cyan-400" />
          <span>Chủ đề nóng hôm nay</span>
        </h2>
        <span className="text-xs text-slate-400">Đang được tìm kiếm, đọc và bàn tán nhiều nhất trên mạng</span>
      </div>

      <ul className="mt-3 flex flex-wrap items-baseline justify-center gap-x-3 gap-y-1 px-1 py-0.5 sm:mt-4 sm:gap-x-5 sm:gap-y-1.5 sm:px-2 sm:py-1">
        {shown.map((w, rank) => {
          // Long phrases would dominate at full size, so cap them by length.
          const lenCap = w.term.length > 28 ? 15 : w.term.length > 18 ? 19 : MAX_PX;
          const px = Math.min(lenCap, Math.round(MIN_PX + (w.weight / maxWeight) ** 1.4 * (MAX_PX - MIN_PX)));
          const tooltip =
            w.docs > 0
              ? `${w.docs} bài · ${w.sources} nguồn độc lập trong 24 giờ${w.surging ? ' (đang tăng tốc 6h qua)' : ''}${w.leadHeadline ? `\n— ${w.leadHeadline}` : ''}`
              : `${KIND_LABEL[w.kind]}${w.note ? ` · ${w.note}` : ''}${w.leadHeadline ? `\n— ${w.leadHeadline}` : ''}`;
          const srExtra = `${KIND_LABEL[w.kind]}${w.docs > 0 ? `, ${w.docs} bài trong 24 giờ` : ''}${w.surging ? ', đang tăng tốc' : ''}`;
          return (
            <li key={`${w.kind}:${w.term}`} style={{ order: cloudOrder(rank) }}>
              <button
                type="button"
                data-kind={w.kind}
                onClick={() => onPick(w)}
                title={tooltip}
                style={{ '--kw-size': `${px}px` } as CSSProperties}
                className="kw-chip inline-flex items-baseline gap-1 rounded px-1 py-0.5 font-semibold leading-tight tracking-tight transition sm:px-1.5"
              >
                <span>{w.term}</span>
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
                  <sup aria-hidden="true" className="font-mono text-xs font-medium text-slate-400 tabular-nums">{w.docs}</sup>
                )}
                {/* Name starts with the visible text, so voice control and screen readers agree. */}
                <span className="sr-only">{` — ${srExtra}`}</span>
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
        <span className="ml-1">Chữ càng to càng được quan tâm nhiều. Bấm để mở nguồn gốc.</span>
      </div>
    </section>
  );
}
