import { useEffect, useRef, useState } from 'react';
import { ArrowSquareOut, Scales } from '@phosphor-icons/react';
import type { LegalValidityMatch } from '@shared/types';
import { safeHref } from '../../lib/safe-href';

function statusStyle(status = ''): string {
  const s = status.toLowerCase();
  if (s.includes('một phần') || s.includes('chưa') || s.includes('ngưng')) {
    return 'border-amber-500/50 bg-amber-500/15 text-amber-200';
  }
  if (s.startsWith('hết')) return 'border-rose-500/50 bg-rose-500/15 text-rose-200';
  if (s.startsWith('còn')) return 'border-emerald-500/50 bg-emerald-500/15 text-emerald-200';
  return 'border-slate-700 bg-slate-800 text-slate-300';
}

type State = 'idle' | 'loading' | { matches: LegalValidityMatch[] } | { error: string };

export function LegalValidity({ docCode, fallbackUrl }: { docCode: string; fallbackUrl: string }) {
  const [state, setState] = useState<State>('idle');
  const abortRef = useRef<AbortController | null>(null);

  useEffect(() => {
    abortRef.current?.abort();
    setState('idle');
    return () => {
      abortRef.current?.abort();
    };
  }, [docCode]);

  const check = async () => {
    abortRef.current?.abort();
    const ctrl = new AbortController();
    abortRef.current = ctrl;
    setState('loading');
    try {
      const resp = await fetch(`/api/legal-validity?code=${encodeURIComponent(docCode)}`, {
        signal: ctrl.signal,
      });
      const body = (await resp.json()) as { matches?: LegalValidityMatch[]; error?: string };
      if (ctrl.signal.aborted) return;
      setState(
        resp.ok && body.matches
          ? { matches: body.matches }
          : { error: body.error ?? 'Chưa tra được, thử lại sau.' },
      );
    } catch {
      if (!ctrl.signal.aborted) {
        setState({ error: 'Chưa tra được, thử lại sau.' });
      }
    }
  };

  const fallback = (
    <a href={safeHref(fallbackUrl)} target="_blank" rel="noreferrer" className="underline hover:text-slate-100">
      Tra trên TimLuat.vn
    </a>
  );

  if (typeof state === 'string' || 'error' in state) {
    return (
      <div className="mt-1.5 flex flex-wrap items-center gap-2 text-xs text-slate-300" aria-live="polite">
        <button
          type="button"
          disabled={state === 'loading'}
          onClick={() => void check()}
          className="inline-flex items-center gap-1 rounded border border-cyan-500/45 bg-cyan-500/15 px-2 py-1 font-semibold text-cyan-200 transition hover:bg-cyan-500/25 disabled:opacity-50"
        >
          <Scales size={13} />
          {state === 'loading' ? 'Đang tra...' : 'Còn hiệu lực không?'}
        </button>
        {typeof state !== 'string' && (
          <>
            <span>{state.error}</span>
            {fallback}
          </>
        )}
      </div>
    );
  }

  return (
    <div className="mt-1.5 space-y-1.5 text-xs text-slate-300" aria-live="polite">
      {state.matches.length === 0 && (
        <p>
          Không thấy số hiệu {docCode} trên CSDL quốc gia (vbpl.vn), có thể chưa cập nhật. {fallback}
        </p>
      )}
      {state.matches.map((m) => (
        <div key={m.url} className={`rounded border px-2.5 py-1.5 ${statusStyle(m.status)}`}>
          <p className="text-[13px] font-bold">{m.status ?? 'vbpl.vn chưa ghi tình trạng'}</p>
          <p>
            {[
              m.effectiveFrom && `Hiệu lực từ ${m.effectiveFrom}`,
              m.effectiveTo && `hết hiệu lực ${m.effectiveTo}`,
              m.agency,
            ]
              .filter(Boolean)
              .join(' · ')}
          </p>
          <a
            href={safeHref(m.url)}
            target="_blank"
            rel="noreferrer"
            title={m.title}
            className="inline-flex items-center gap-0.5 underline"
          >
            Nguồn: vbpl.vn (Bộ Tư pháp) <ArrowSquareOut size={11} />
          </a>
        </div>
      ))}
    </div>
  );
}
