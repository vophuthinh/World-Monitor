import { ArrowsClockwise, PaperPlaneRight, Sparkle } from '@phosphor-icons/react';
import { FormattedAiMarkdown, formatRelativeTime, renderInlineMarkdown } from './shared';
import type { AiAskResponse, AiSitrepSnapshot } from '@shared/types';

export function AiSitrepCopilotSection({ effectiveSitrep, sitrepRefreshing, sitrepError, refreshAiSitrep, askInput, setAskInput, askLoading, askError, askReply, setAskReply, submitAiQuestion }: {
  effectiveSitrep: AiSitrepSnapshot | null;
  sitrepRefreshing: boolean;
  sitrepError: string | null;
  refreshAiSitrep: () => Promise<void>;
  askInput: string;
  setAskInput: (value: string) => void;
  askLoading: boolean;
  askError: string | null;
  askReply: AiAskResponse | null;
  setAskReply: (value: AiAskResponse | null) => void;
  submitAiQuestion: (overridePrompt?: string) => Promise<void>;
}) {
  return (
    <section className="rounded border border-emerald-500/35 bg-gradient-to-b from-[#0d1829] to-[#0a1220] p-2.5 shadow-lg">
      <div className="flex flex-wrap items-center justify-between gap-1.5">
        <h2 className="flex items-center gap-1.5 font-mono text-xs font-semibold tracking-wider text-emerald-200">
          <Sparkle size={13} className="text-emerald-400" weight="fill" />
          <span>BẢN TIN &amp; TRỢ LÝ AI</span>
          <span className="rounded border border-emerald-500/45 bg-emerald-500/15 px-1.5 py-0.2 font-mono text-xs font-bold uppercase text-emerald-300">
            {effectiveSitrep?.provider === 'groq-lpu'
              ? `GROQ LPU · ${effectiveSitrep.latencyMs}ms`
              : effectiveSitrep?.provider === 'gemini'
                ? 'GEMINI AI'
                : effectiveSitrep ? 'TỔNG HỢP TỰ ĐỘNG' : 'CHƯA CÓ BẢN TIN'}
          </span>
        </h2>

        <button
          type="button"
          onClick={() => void refreshAiSitrep()}
          disabled={sitrepRefreshing}
          title="Tổng hợp lại Bản tin AI Sitrep từ dữ liệu mới nhất"
          className="inline-flex items-center gap-1 rounded border border-slate-700/90 bg-slate-900/90 px-1.5 py-0.5 font-mono text-xs text-slate-300 transition hover:border-emerald-400/50 hover:text-emerald-200 disabled:opacity-50"
        >
          <ArrowsClockwise
            size={10}
            className={sitrepRefreshing ? 'animate-spin text-emerald-300' : ''}
          />
          <span>{sitrepRefreshing ? 'Đang phân tích...' : 'Làm mới AI'}</span>
        </button>
      </div>
      <p className="mt-1 text-xs text-slate-400">
        Tin tức · Thị trường · Chính sách · Thời tiết · Công nghệ · HPT
      </p>

      {effectiveSitrep ? (
        <div className="mt-1.5 space-y-1.5">
          <p className="text-xs text-slate-400">Bản tin tạo {formatRelativeTime(effectiveSitrep.generatedAt)} · Dữ liệu tùy nguồn có thể cập nhật chậm.</p>
          <div className="text-[13px] font-semibold leading-snug text-slate-100">
            {renderInlineMarkdown(effectiveSitrep.headline)}
          </div>
          <ul className="space-y-1 rounded border border-slate-800/85 bg-[#080e19]/90 p-2 text-xs leading-snug text-slate-200">
            {effectiveSitrep.bullets.map((b, idx) => (
              <li key={idx} className="flex flex-col items-start gap-0.5 sm:flex-row sm:gap-1.5">
                <span className="mt-0.5 shrink-0 rounded border border-emerald-500/35 bg-emerald-500/12 px-1 py-0.1 font-mono text-xs font-bold text-emerald-300">
                  {b.tag}
                </span>
                <span className="text-slate-200">{renderInlineMarkdown(b.text)}</span>
              </li>
            ))}
          </ul>
        </div>
      ) : (
        <div className="mt-1.5 py-2 text-center text-xs text-slate-400">
          Chưa có bản tin. Chọn “Làm mới AI” để tổng hợp dữ liệu hiện có.
        </div>
      )}
      {sitrepError && (
        <div role="alert" className="mt-1.5 rounded border border-rose-500/40 bg-rose-950/40 px-2 py-1 text-xs text-rose-200">
          Không thể làm mới bản tin: {sitrepError}
        </div>
      )}

      <h3 className="mt-3 text-xs font-semibold text-slate-200">Hỏi về dữ liệu hiện có</h3>
      <form
        onSubmit={(e) => {
          e.preventDefault();
          void submitAiQuestion();
        }}
        className="mt-2 flex items-center gap-1.5"
      >
        <input
          id="ai-copilot-question"
          name="aiQuestion"
          type="text"
          aria-label="Câu hỏi cho trợ lý AI"
          maxLength={400}
          disabled={askLoading}
          value={askInput}
          onChange={(e) => setAskInput(e.target.value)}
          placeholder="Ví dụ: Thị trường Việt Nam hôm nay thế nào?"
          className="min-h-9 min-w-0 flex-1 rounded border border-slate-700/95 bg-[#070b12] px-2.5 py-1 text-base text-slate-100 placeholder:text-slate-500 focus:border-emerald-400 focus:outline-none sm:min-h-0 sm:px-2 sm:text-xs"
        />
        <button
          type="submit"
          disabled={askLoading || !askInput.trim()}
          className="inline-flex min-h-9 shrink-0 items-center gap-1 rounded border border-emerald-500/50 bg-emerald-500/20 px-2.5 py-1 font-mono text-xs font-semibold text-emerald-100 transition hover:bg-emerald-500/30 disabled:opacity-50 sm:min-h-0"
        >
          <PaperPlaneRight size={11} weight="fill" />
          <span>{askLoading ? 'Đang trả lời...' : 'Hỏi AI'}</span>
        </button>
      </form>

      <div className="mt-1.5 flex flex-wrap gap-1 font-mono text-xs">
        {[
          'Tin Việt Nam và thế giới nổi bật?',
          'Giá vàng SJC, USD/VND & VN-Index?',
          'Chính sách mới đáng chú ý?',
          'Thời tiết và chất lượng không khí?',
          'Tin công nghệ và an ninh mạng?',
          'Thông tin mới về HPT?',
        ].map((chip) => (
          <button
            key={chip}
            type="button"
            disabled={askLoading}
            onClick={() => void submitAiQuestion(chip)}
            className="rounded border border-slate-800 bg-slate-900/90 px-1.5 py-0.5 text-slate-300 transition hover:border-emerald-500/45 hover:text-emerald-200 disabled:opacity-50"
          >
            {chip}
          </button>
        ))}
      </div>

      {askError && (
        <div role="alert" className="mt-1.5 rounded border border-rose-500/40 bg-rose-950/40 px-2 py-1 text-xs text-rose-200">
          {askError}
        </div>
      )}

      {askReply && (
        <div className="mt-2 rounded border border-emerald-500/40 bg-[#070d17] p-2.5 text-xs leading-relaxed text-slate-100">
          <div className="flex items-center justify-between gap-2 border-b border-slate-800 pb-1 font-mono text-xs text-emerald-300">
            <span>
              {askReply.provider === 'deterministic' ? 'TỔNG HỢP TỰ ĐỘNG' : `TRẢ LỜI AI (${askReply.model} · ${askReply.latencyMs}ms)`}
            </span>
            <button
              type="button"
              aria-label="Đóng câu trả lời"
              onClick={() => setAskReply(null)}
              className="text-slate-400 hover:text-slate-50"
            >
              ×
            </button>
          </div>
          <FormattedAiMarkdown text={askReply.answer} />
        </div>
      )}
    </section>
  );
}
