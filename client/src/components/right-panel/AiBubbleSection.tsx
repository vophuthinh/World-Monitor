import { memo, useState } from 'react';
import { ArrowSquareOut, CaretDown, Gauge } from '@phosphor-icons/react';
import type { AiBubbleBand, AiBubbleSnapshot } from '@shared/types';
import { safeHref } from '../../lib/safe-href';
import { formatRelativeTime } from './shared';

const SOURCE_URL = 'https://aistockbubbleindex.com/';
const COLLAPSED_HEADLINES = 3;

// Bars use fixed vivid hex: the light theme remaps Tailwind's palette and turned bg-*-400 into dull tones.
const BAND_HEX: Record<AiBubbleBand, string> = {
  low: '#10d46e',
  moderate: '#ffb800',
  elevated: '#ff6a00',
  extreme: '#ff2a4b',
};

// Official AI Stock Bubble Index methodology widths: 0–29 Low (30), 30–59 Moderate (30), 60–79 Elevated (20), 80–100 Extreme (20).
const BAND_SPAN: Record<AiBubbleBand, number> = {
  low: 30,
  moderate: 30,
  elevated: 20,
  extreme: 20,
};

const BAND: Record<AiBubbleBand, { label: string; pill: string; bar: string }> = {
  low: { label: 'Thấp', pill: 'border-emerald-500/45 bg-emerald-500/15 text-emerald-200', bar: 'bg-emerald-400' },
  moderate: { label: 'Vừa', pill: 'border-amber-500/50 bg-amber-500/20 text-amber-200', bar: 'bg-amber-400' },
  elevated: { label: 'Cao', pill: 'border-orange-500/55 bg-orange-500/20 text-orange-200', bar: 'bg-orange-400' },
  extreme: { label: 'Cực đoan', pill: 'border-rose-500/55 bg-rose-500/20 text-rose-200', bar: 'bg-rose-400' },
};

const DRIVER_VI: Record<string, string> = {
  'Valuation pressure': 'Áp lực định giá',
  'Infrastructure intensity': 'Cường độ hạ tầng',
  'Funding hype': 'Cơn sốt vốn',
  'Market concentration': 'Tập trung thị trường',
  'Revenue uncertainty': 'Bất định doanh thu',
  'Attention intensity': 'Mức chú ý',
};

const SCALE: readonly AiBubbleBand[] = ['low', 'moderate', 'elevated', 'extreme'];
const SCALE_LABEL: Record<AiBubbleBand, string> = { low: 'Thấp', moderate: 'Vừa', elevated: 'Cao', extreme: 'Cực đoan' };

const driverBar = (v: number) => BAND_HEX[v >= 80 ? 'extreme' : v >= 60 ? 'elevated' : v >= 30 ? 'moderate' : 'low'];

export const AiBubbleSection = memo(function AiBubbleSection({ aiBubble, translateVi }: { aiBubble?: AiBubbleSnapshot; translateVi: boolean }) {
  const [expanded, setExpanded] = useState(false);
  const band = aiBubble ? BAND[aiBubble.band] : null;
  const activeBandIdx = aiBubble ? SCALE.indexOf(aiBubble.band) : -1;
  const headlines = aiBubble?.headlines ?? [];
  const shown = expanded ? headlines : headlines.slice(0, COLLAPSED_HEADLINES);

  return (
    <section className="rounded-lg border border-slate-800 bg-[#0a1220] p-3">
      <h2 className="flex items-center gap-1.5 text-[17px] font-semibold text-slate-100">
        <Gauge size={14} weight="fill" className="text-cyan-400" aria-hidden="true" />
        AI Bubble Index: Today&apos;s Risk Score
      </h2>

      {aiBubble && band && (
        <div className="mt-2 flex flex-wrap items-center gap-x-5 gap-y-2">
          <div className="flex items-baseline gap-1.5">
            <span className="font-mono text-4xl font-semibold leading-none tabular-nums text-slate-50">{aiBubble.score}</span>
            <span className="font-mono text-sm text-slate-500">/100</span>
            <span className={`ml-1 rounded border px-1.5 py-0.5 text-xs font-bold ${band.pill}`}>
              {band.label}
              {aiBubble.delta !== 0 && ` (${aiBubble.delta > 0 ? '+' : ''}${aiBubble.delta})`}
            </span>
          </div>
          <div className="min-w-[10rem] flex-1">
            <div className="relative">
              <div className="flex h-2.5 gap-0.5 overflow-hidden rounded-full">
                {SCALE.map((b, idx) => {
                  const isLit = idx <= activeBandIdx;
                  return (
                    <span
                      key={b}
                      data-bubble-band={b}
                      data-lit={isLit ? 'true' : 'false'}
                      className={isLit ? 'opacity-100' : 'opacity-[0.22]'}
                      style={{ flexGrow: BAND_SPAN[b], flexBasis: 0, backgroundColor: BAND_HEX[b] }}
                    />
                  );
                })}
              </div>
              <span
                aria-hidden="true"
                className="absolute -top-[3px] h-4 w-0.5 rounded-full bg-slate-50 shadow ring-1 ring-slate-950/50"
                style={{ left: `calc(${Math.min(100, Math.max(0, aiBubble.score))}% - 1px)` }}
              />
            </div>
            <div
              className="mt-1 grid text-center text-[11px]"
              style={{ gridTemplateColumns: '30fr 30fr 20fr 20fr' }}
              aria-hidden="true"
            >
              {SCALE.map((b, idx) => (
                <span
                  key={b}
                  className={
                    idx === activeBandIdx
                      ? 'font-semibold text-slate-100'
                      : idx < activeBandIdx
                        ? 'font-medium text-slate-300'
                        : 'text-slate-500'
                  }
                >
                  {SCALE_LABEL[b]}
                </span>
              ))}
            </div>
          </div>
        </div>
      )}

      {aiBubble && band ? (
        <>
          {aiBubble.drivers.length > 0 && (
            <ul className="mt-2 grid grid-cols-1 gap-x-4 gap-y-1 sm:grid-cols-2">
              {aiBubble.drivers.map((d) => (
                <li key={d.name} className="flex items-center gap-2 text-xs text-slate-400">
                  <span className="w-32 shrink-0 truncate">{DRIVER_VI[d.name] ?? d.name}</span>
                  <span
                    role="progressbar"
                    aria-label={d.name}
                    aria-valuenow={d.value}
                    aria-valuemin={0}
                    aria-valuemax={100}
                    className="h-1.5 flex-1 overflow-hidden rounded bg-slate-800"
                  >
                    <span className="block h-full rounded" style={{ width: `${Math.min(100, d.value)}%`, backgroundColor: driverBar(d.value) }} />
                  </span>
                  <span className="w-7 text-right font-mono tabular-nums text-slate-200">{d.value}</span>
                </li>
              ))}
            </ul>
          )}

          {shown.length > 0 && (
            <ul className="mt-2 space-y-1">
              {shown.map((h) => (
                <li key={h.id}>
                  <a
                    href={safeHref(h.url)}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="group flex items-start gap-2 rounded px-1 py-0.5 text-xs hover:bg-slate-900/70"
                  >
                    <span className="min-w-0 flex-1">
                      <span className="line-clamp-2 font-medium leading-snug text-slate-100">{translateVi ? h.titleVi || h.title : h.title}</span>
                      <span className="text-slate-500">
                        {h.source} · {formatRelativeTime(h.publishedAt)}
                        {h.company ? ` · ${h.company}` : ''}
                      </span>
                    </span>
                    <ArrowSquareOut size={11} aria-hidden="true" className="mt-0.5 shrink-0 text-slate-500 group-hover:text-cyan-300" />
                  </a>
                </li>
              ))}
            </ul>
          )}
          {headlines.length > COLLAPSED_HEADLINES && (
            <button
              type="button"
              onClick={() => setExpanded((v) => !v)}
              aria-expanded={expanded}
              className="mt-1 inline-flex items-center gap-1 px-1 text-xs font-medium text-cyan-300 hover:text-cyan-200"
            >
              <CaretDown size={11} className={expanded ? 'rotate-180' : ''} aria-hidden="true" />
              {expanded ? 'Thu gọn' : `Xem thêm ${headlines.length - COLLAPSED_HEADLINES} tin`}
            </button>
          )}

          <p className="mt-2 text-xs leading-snug text-slate-500">
            Nguồn:{' '}
            <a href={SOURCE_URL} target="_blank" rel="noopener noreferrer" className="text-cyan-300 hover:text-cyan-200">
              AI Stock Bubble Index
            </a>{' '}
            · số liệu ngày {aiBubble.asOf}, cập nhật mỗi ngày · ước tính nghiên cứu từ tín hiệu công khai, không phải dự báo hay khuyến nghị đầu tư.
          </p>
        </>
      ) : (
        <p className="mt-2 rounded-md border border-dashed border-slate-800 py-4 text-center text-xs text-slate-400">Đang tải chỉ số...</p>
      )}
    </section>
  );
});
