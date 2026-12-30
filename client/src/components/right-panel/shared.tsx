import { useEffect, useState, type ReactNode } from 'react';
import type { CiiBand, IntelTopicId, PostureLevel } from '@shared/intelligence';
import type {
  AqiBand,
  NewsCategory,
  NewsItem,
  PolicyLegalItem,
  RegimeHistoryPoint,
  TechCyberItem,
} from '@shared/types';

export type RightTabId = 'intel' | 'techCyber' | 'news' | 'policy' | 'markets' | 'hpt';
export type NewsFilterId = 'all' | 'hot_multi' | 'bbc' | NewsCategory;

/**
 * Holds a section's place while the first data loads, so the sections below do not jump when it
 * arrives (CLS). It gives up after a few seconds, so a source that stays empty leaves no blank card.
 */
export function SectionSkeleton({ minHeight }: { minHeight: number }) {
  const [waiting, setWaiting] = useState(true);
  useEffect(() => {
    const id = setTimeout(() => setWaiting(false), 4_000);
    return () => clearTimeout(id);
  }, []);
  return waiting ? (
    <div aria-hidden="true" className="rounded-lg border border-slate-800 bg-[#0a1220]" style={{ minHeight }} />
  ) : null;
}

/** Wraps a section that grows when its first data arrives, so what sits below it does not jump (CLS). */
export function ReserveSpace({ minHeight, active, children }: { minHeight: number; active: boolean; children: ReactNode }) {
  const [waiting, setWaiting] = useState(true);
  useEffect(() => {
    const id = setTimeout(() => setWaiting(false), 4_000);
    return () => clearTimeout(id);
  }, []);
  return <div style={active && waiting ? { minHeight } : undefined}>{children}</div>;
}

export function formatCompactUsd(val: number | null): string {
  if (val === null || !Number.isFinite(val) || val <= 0) return '—';
  if (val >= 1_000_000_000_000) return `$${(val / 1_000_000_000_000).toFixed(2)}T`;
  if (val >= 1_000_000_000) return `$${(val / 1_000_000_000).toFixed(0)}B`;
  if (val >= 1_000_000) return `$${(val / 1_000_000).toFixed(1)}M`;
  if (val >= 1_000) return `$${(val / 1_000).toFixed(0)}K`;
  return `$${val.toFixed(0)}`;
}

export function formatRelativeTime(ts: number): string {
  if (!ts || ts <= 0) return 'Cố định';
  const diffSec = Math.max(1, Math.round((Date.now() - ts) / 1_000));
  if (diffSec < 60) return `${diffSec}s trước`;
  const diffMin = Math.round(diffSec / 60);
  if (diffMin < 60) return `${diffMin}p trước`;
  const diffHr = Math.round(diffMin / 60);
  if (diffHr < 24) return `${diffHr}h trước`;
  return `${Math.round(diffHr / 24)}d trước`;
}

/** One recipe for every news/tech/policy tag, so equal-weight tags look equally bright in every tab. */
export const TAG = {
  emerald: 'border border-emerald-500/50 bg-emerald-500/20 text-emerald-200',
  sky: 'border border-sky-500/50 bg-sky-500/20 text-sky-200',
  orange: 'border border-orange-500/50 bg-orange-500/20 text-orange-200',
  amber: 'border border-amber-500/50 bg-amber-500/20 text-amber-200',
  rose: 'border border-rose-500/50 bg-rose-500/20 text-rose-200',
  red: 'border border-red-500/50 bg-red-500/20 text-red-200',
  teal: 'border border-teal-500/50 bg-teal-500/20 text-teal-200',
  indigo: 'border border-indigo-500/50 bg-indigo-500/20 text-indigo-200',
  yellow: 'border border-yellow-500/50 bg-yellow-500/20 text-yellow-200',
  cyan: 'border border-cyan-500/50 bg-cyan-500/20 text-cyan-200',
} as const;

export function sourceBadgeStyle(item: NewsItem): string {
  if (item.source.startsWith('BBC ')) return TAG.red;
  if (item.streamSource === 'wikimedia') return TAG.sky;
  if (item.streamSource === 'reddit' || item.streamSource === 'hackernews') return TAG.orange;
  if (item.category === 'vietnam') return TAG.emerald;
  if (item.category === 'finance') return TAG.amber;
  return TAG.sky;
}

export function techBadgeStyle(item: TechCyberItem): string {
  if (item.subCategory === 'github_release') return TAG.emerald;
  if (item.subCategory === 'cyber') return item.severity === 'critical' ? TAG.rose : TAG.amber;
  if (item.subCategory === 'ai') return TAG.teal;
  if (item.subCategory === 'quantum') return TAG.amber;
  if (item.subCategory === 'microsoft') {
    if (item.msTopic === 'ms_learn') return TAG.indigo;
    if (item.msTopic === 'use_cases') return TAG.amber;
    return TAG.sky;
  }
  if (item.subCategory === 'vn_tech') return TAG.emerald;
  return TAG.cyan;
}

export const LEVEL_LABEL_VI: Record<CiiBand | PostureLevel, string> = {
  CRITICAL: 'NGUY CẤP',
  HIGH: 'CAO',
  ELEVATED: 'TĂNG CAO',
  MODERATE: 'VỪA',
  LOW: 'THẤP',
  NORMAL: 'BÌNH THƯỜNG',
};

export const POSTURE_BADGE: Record<PostureLevel, string> = {
  CRITICAL: 'border-rose-500/55 bg-rose-500/20 text-rose-200',
  ELEVATED: 'border-amber-500/50 bg-amber-500/18 text-amber-200',
  NORMAL: 'border-emerald-500/40 bg-emerald-500/15 text-emerald-300',
};

export const CII_BAND_STYLE: Record<CiiBand, { badge: string; bar: string }> = {
  CRITICAL: { badge: 'text-rose-300 bg-rose-500/20 border-rose-500/45', bar: '#ef4444' },
  HIGH: { badge: 'text-orange-300 bg-orange-500/20 border-orange-500/45', bar: '#f97316' },
  ELEVATED: { badge: 'text-amber-300 bg-amber-500/20 border-amber-500/45', bar: '#fbbf24' },
  MODERATE: { badge: 'text-sky-300 bg-sky-500/15 border-sky-500/35', bar: '#38bdf8' },
  LOW: { badge: 'text-emerald-300 bg-emerald-500/15 border-emerald-500/40', bar: '#22c55e' },
};

/** One four-step scale for every 0-100 score, same cut points as the AI bubble meter. */
export function probabilityTone(pct: number): { bar: string; text: string; word: string } {
  if (pct >= 80) return { bar: '#ef4444', text: 'text-rose-300', word: 'rất cao' };
  if (pct >= 60) return { bar: '#f97316', text: 'text-orange-300', word: 'cao' };
  if (pct >= 30) return { bar: '#fbbf24', text: 'text-amber-300', word: 'vừa' };
  return { bar: '#22c55e', text: 'text-emerald-300', word: 'thấp' };
}


export const INTEL_TOPIC_TABS: ReadonlyArray<{ id: IntelTopicId | 'c2_ioc'; label: string }> = [
  { id: 'cyber', label: 'Tấn công mạng' },
  { id: 'c2_ioc', label: 'Máy chủ độc hại & nhóm tấn công' },
  { id: 'maritime', label: 'Hàng hải' },
  { id: 'nuclear', label: 'Hạt nhân' },
  { id: 'sanctions', label: 'Trừng phạt' },
  { id: 'intelligence', label: 'Tình báo' },
];

export function legalBadgeStyle(item: PolicyLegalItem): string {
  if (item.docType === 'nq_tw_cp') return TAG.rose;
  if (item.docType === 'nghi_dinh') return TAG.emerald;
  if (item.docType === 'luat_qh') return TAG.yellow;
  if (item.docType === 'quyet_dinh_tt') return TAG.sky;
  if (item.docType === 'du_thao') return TAG.amber;
  return TAG.teal;
}

export const AQI_BADGE_STYLE: Record<AqiBand, { label: string; cls: string }> = {
  good: { label: 'Tốt', cls: 'border-emerald-500/45 bg-emerald-500/15 text-emerald-300' },
  moderate: { label: 'TB', cls: 'border-yellow-500/45 bg-yellow-500/15 text-yellow-200' },
  sensitive: { label: 'Kém', cls: 'border-orange-500/50 bg-orange-500/20 text-orange-200' },
  unhealthy: { label: 'Xấu', cls: 'border-rose-500/50 bg-rose-500/20 text-rose-200' },
  hazardous: { label: 'Nguy hại', cls: 'border-red-500/60 bg-red-600/30 text-red-100' },
};

export const VN_ENV_DISPLAY_ORDER: Record<string, number> = {
  'vn-hcmc': 0,
  'vn-hanoi': 1,
  'vn-danang': 2,
  'vn-cantho': 3,
  'vn-hoang-sa': 4,
  'vn-truong-sa': 5,
  'vn-haiphong': 6,
  'vn-vinh': 7,
  'vn-hue': 8,
  'vn-nhatrang': 9,
  'vn-pleiku': 10,
  'vn-camau': 11,
  'vn-phuquoc': 12,
  'vn-condao': 13,
  'vn-bachlongvi': 14,
};

export function MiniSparkline({ values, positive }: { values?: number[]; positive: boolean }) {
  if (!values || values.length < 2) return null;
  const w = 52;
  const h = 18;
  const min = Math.min(...values);
  const max = Math.max(...values);
  const span = max - min || 1;
  const pts = values
    .map((v, idx) => {
      const x = (idx / (values.length - 1)) * (w - 2) + 1;
      const y = h - 2 - ((v - min) / span) * (h - 4);
      return `${x.toFixed(1)},${y.toFixed(1)}`;
    })
    .join(' ');

  return (
    <svg width={w} height={h} viewBox={`0 0 ${w} ${h}`} className="shrink-0 overflow-visible">
      <polyline
        fill="none"
        stroke={positive ? 'var(--color-emerald-400)' : 'var(--color-rose-400)'}
        strokeWidth="1.5"
        strokeLinecap="round"
        strokeLinejoin="round"
        points={pts}
      />
    </svg>
  );
}

export function RegimeHistoryTimelineChart({ history }: { history: readonly RegimeHistoryPoint[] }) {
  if (history.length < 2) {
    return (
      <p className="mt-2 text-xs text-slate-400">
        Chưa đủ 2 ngày ghi nhận thực để hiển thị lịch sử.
      </p>
    );
  }
  const w = 310;
  const h = 54;
  const padX = 4;
  const padY = 6;
  const compassVals = history.map((p) => p.compassScore);
  const hasFullVnMacro = history.every((p) => typeof p.vnMacroScore === 'number');
  const macroVals = hasFullVnMacro ? history.map((p) => p.vnMacroScore as number) : [];
  const allVals = [...compassVals, ...macroVals];
  const minVal = Math.max(10, Math.min(...allVals) - 5);
  const maxVal = Math.min(98, Math.max(...allVals) + 5);
  const span = Math.max(8, maxVal - minVal);

  const toPoints = (vals: number[]) =>
    vals
      .map((v, i) => {
        const x = padX + (i / (vals.length - 1)) * (w - padX * 2);
        const y = h - padY - ((v - minVal) / span) * (h - padY * 2);
        return `${x.toFixed(1)},${y.toFixed(1)}`;
      })
      .join(' ');

  const first = history[0];
  const latest = history[history.length - 1];
  const deltaCompass = latest.compassScore - first.compassScore;
  // First day scored with the latest formula, when older rows used another one.
  const formulaChange = history.findIndex((p, i) => i > 0 && p.scoringVersion !== history[i - 1].scoringVersion);
  const changeX = padX + (formulaChange / (history.length - 1)) * (w - padX * 2);
  const reconstructedCount = history.filter((p) => p.reconstructed).length;
  const observedCount = history.length - reconstructedCount;

  return (
    <div className="mt-2 rounded-md border border-slate-800 bg-slate-900/65 p-2 font-mono">
      <div className="mb-1 flex flex-wrap items-center justify-between gap-1 text-xs">
        <span className="flex flex-wrap items-center gap-1 font-bold text-slate-200">
          <span>
            {reconstructedCount > 0
              ? `Ước tính dao động ngắn hạn (${observedCount} ngày thực · ${reconstructedCount} ước tính)`
              : `Nhật ký điểm hàng ngày (${observedCount} ngày)`}
          </span>
          {reconstructedCount > 0 && (
            <span className="rounded border border-amber-500/45 bg-amber-500/15 px-1 py-0.5 text-xs font-bold text-amber-200">
              KHÔNG DÙNG BACKTEST
            </span>
          )}
        </span>
        <span
          className={`font-semibold tabular-nums ${
            deltaCompass >= 0 ? 'text-emerald-300' : 'text-rose-300'
          }`}
        >
          Chịu rủi ro {deltaCompass >= 0 ? '+' : ''}
          {deltaCompass}đ ({first.date.slice(5)} → {latest.date.slice(5)})
        </span>
      </div>
      <svg viewBox={`0 0 ${w} ${h}`} className="h-[52px] w-full overflow-visible text-slate-500">
        <line
          x1={padX}
          y1={h / 2}
          x2={w - padX}
          y2={h / 2}
          stroke="currentColor"
          strokeDasharray="2 3"
          strokeWidth="1"
        />
        {formulaChange > 0 && (
          <line x1={changeX} y1={0} x2={changeX} y2={h} stroke="var(--color-amber-400)" strokeDasharray="4 2" strokeWidth="1" />
        )}
        {hasFullVnMacro && (
          <polyline
            fill="none"
            stroke="var(--color-sky-400)"
            strokeOpacity="0.65"
            strokeWidth="1.25"
            strokeDasharray="3 2"
            strokeLinecap="round"
            points={toPoints(macroVals)}
          />
        )}
        <polyline
          fill="none"
          stroke="var(--color-emerald-400)"
          strokeWidth="2"
          strokeLinecap="round"
          strokeLinejoin="round"
          points={toPoints(compassVals)}
        />
      </svg>
      <div className="mt-0.5 flex items-center justify-between text-xs text-slate-400 tabular-nums">
        <span className="flex items-center gap-2">
          <span className="text-emerald-300">━ Mức chịu rủi ro ({latest.compassScore})</span>
          {latest.vnMacroScore !== undefined && (
            <span className="text-sky-300">┄ Vĩ mô VN ({latest.vnMacroScore})</span>
          )}
        </span>
        {latest.vnIndexPrice && (
          <span className="text-slate-300">
            VN-Index {Math.round(latest.vnIndexPrice).toLocaleString('en-US')}
          </span>
        )}
      </div>
      {formulaChange > 0 && (
        <p className="mt-1 text-xs leading-snug text-amber-200">
          ┆ Công thức chấm điểm đổi từ {history[formulaChange].date.slice(5)}: điểm trước và sau mốc này không so sánh trực tiếp được.
        </p>
      )}
      <p className="mt-1 text-xs leading-snug text-slate-500">
        {reconstructedCount > 0
          ? 'Các phiên ước tính dựng lại từ giá đóng cửa chỉ số và giữ cố định số vĩ mô hiện hành; không phải lịch sử vĩ mô thực.'
          : 'Ghi nhận điểm tổng hợp mỗi ngày khi ứng dụng chạy; không thay thế chuỗi dữ liệu kinh tế gốc theo kỳ thống kê.'}
      </p>
    </div>
  );
}

export function renderInlineMarkdown(raw: string): ReactNode[] {
  const tokenRe = /(\*\*[^*]+\*\*|`[^`]+`|\*(?!\s)[^*\n]+(?<!\s)\*)/g;
  const parts = raw.split(tokenRe);
  return parts.map((part, idx) => {
    if (part.startsWith('**') && part.endsWith('**') && part.length > 4) {
      return (
        <strong key={idx} className="font-semibold text-slate-50">
          {part.slice(2, -2)}
        </strong>
      );
    }
    if (part.startsWith('`') && part.endsWith('`') && part.length > 2) {
      return (
        <code
          key={idx}
          className="rounded border border-slate-700/80 bg-slate-800/90 px-1 py-0.5 font-mono text-xs text-cyan-200"
        >
          {part.slice(1, -1)}
        </code>
      );
    }
    if (part.startsWith('*') && part.endsWith('*') && part.length > 2) {
      return (
        <em key={idx} className="italic text-slate-300">
          {part.slice(1, -1)}
        </em>
      );
    }
    return part.replace(/\*\*/g, '');
  });
}

export function FormattedAiMarkdown({ text }: { text: string }) {
  const lines = text
    .split(/\r?\n/)
    .map((l) => l.trim())
    .filter(Boolean);

  return (
    <div className="mt-1.5 space-y-1.5 text-xs leading-relaxed text-slate-200">
      {lines.map((line, idx) => {
        const headingMatch = line.match(/^#{1,4}\s+(.+)$/);
        if (headingMatch) {
          return (
            <div
              key={idx}
              className="pt-0.5 font-mono text-xs font-bold uppercase tracking-wider text-emerald-300"
            >
              {renderInlineMarkdown(headingMatch[1])}
            </div>
          );
        }

        const bulletMatch = line.match(/^(?:[-*•+]|\d+[.)])\s+(.+)$/);
        if (bulletMatch) {
          const content = bulletMatch[1].trim();
          const tagMatch = content.match(/^\[([^\]]{2,34})\]\s*:?\s*(.+)$/);
          if (tagMatch) {
            return (
              <div key={idx} className="flex items-start gap-1.5">
                <span className="mt-0.5 shrink-0 rounded border border-emerald-500/35 bg-emerald-500/12 px-1 py-0.5 font-mono text-xs font-bold text-emerald-300">
                  {tagMatch[1]}
                </span>
                <span className="min-w-0 flex-1">{renderInlineMarkdown(tagMatch[2])}</span>
              </div>
            );
          }

          return (
            <div key={idx} className="flex items-start gap-2">
              <span className="mt-1.5 h-1.5 w-1.5 shrink-0 rounded-full bg-emerald-400" />
              <span className="min-w-0 flex-1">{renderInlineMarkdown(content)}</span>
            </div>
          );
        }

        return (
          <p key={idx} className="leading-relaxed text-slate-200">
            {renderInlineMarkdown(line)}
          </p>
        );
      })}
    </div>
  );
}
