import { CaretDown, ArrowsClockwise, Sparkle, Target, TrendUp } from '@phosphor-icons/react';
import { FormattedAiMarkdown, formatRelativeTime, renderInlineMarkdown, probabilityTone } from './shared';
import type { AiAskResponse, AiSitrepSnapshot } from '@shared/types';

const BULLET_TAG_TONE_DEFAULT = 'border-cyan-500/40 bg-cyan-500/12 text-cyan-200';
// One accent per briefing section so the list can be scanned by colour.
const BULLET_TAG_TONE: Record<string, string> = {
  'TIN NỔI BẬT': 'border-rose-500/45 bg-rose-500/15 text-rose-200',
  'THỊ TRƯỜNG & VÀNG SJC': 'border-amber-500/45 bg-amber-500/15 text-amber-200',
  'CHÍNH SÁCH': 'border-sky-500/45 bg-sky-500/15 text-sky-200',
  'THỜI TIẾT & MÔI TRƯỜNG': 'border-teal-500/45 bg-teal-500/15 text-teal-200',
  'CÔNG NGHỆ': 'border-violet-500/45 bg-violet-500/15 text-violet-200',
  HPT: 'border-cyan-500/45 bg-cyan-500/15 text-cyan-200',
};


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
    <section className="rounded-lg border border-slate-800 bg-[#0a1220] p-3">
      <div className="flex flex-wrap items-center justify-between gap-1.5">
        <h2 className="flex items-center gap-1.5 text-[17px] font-semibold text-slate-100">
          <Sparkle size={18} className="text-cyan-400" weight="fill" />
          <span>Bản tin &amp; trợ lý AI</span>
          {/* Name no model or latency; only say when the text is not from an AI. */}
          {!['groq-lpu', 'requesty', 'gemini'].includes(effectiveSitrep?.provider ?? '') && (
            <span className="rounded border border-cyan-500/35 bg-cyan-500/12 px-1.5 py-0.5 text-xs font-semibold text-cyan-200">
              {effectiveSitrep ? 'TỔNG HỢP TỰ ĐỘNG' : 'CHƯA CÓ BẢN TIN'}
            </span>
          )}
        </h2>

        <button
          type="button"
          onClick={() => void refreshAiSitrep()}
          disabled={sitrepRefreshing}
          title="Tổng hợp lại Bản tin AI từ dữ liệu mới nhất"
          className="inline-flex items-center gap-1 rounded border border-slate-800 bg-slate-900/75 px-2 py-0.5 text-xs font-medium text-slate-300 transition hover:border-cyan-500/45 hover:text-cyan-200 disabled:opacity-50"
        >
          <ArrowsClockwise
            size={11}
            className={sitrepRefreshing ? 'animate-spin text-cyan-300' : ''}
          />
          <span>{sitrepRefreshing ? 'Đang phân tích...' : 'Làm mới AI'}</span>
        </button>
      </div>
      <p className="mt-1 text-xs text-slate-400">
        Tin tức · Thị trường · Chính sách · Thời tiết · Công nghệ · HPT
      </p>

      {effectiveSitrep ? (
        <div className="mt-2 space-y-2">
          <p className="text-xs text-slate-400">Bản tin tạo {formatRelativeTime(effectiveSitrep.generatedAt)} · Dữ liệu tùy nguồn có thể cập nhật chậm.</p>
          <div className="text-[13px] font-semibold leading-snug text-slate-100">
            {renderInlineMarkdown(effectiveSitrep.headline)}
          </div>
          <ul className="space-y-1.5 rounded-md border border-slate-800/80 bg-slate-900/70 p-2.5 text-xs leading-snug text-slate-200">
            {effectiveSitrep.bullets.map((b, idx) => (
              <li key={idx} className="flex flex-col items-start gap-0.5 sm:flex-row sm:gap-1.5">
                <span className={`mt-0.5 shrink-0 rounded border px-1.5 py-0.5 text-xs font-semibold ${BULLET_TAG_TONE[b.tag] ?? BULLET_TAG_TONE_DEFAULT}`}>
                  {b.tag}
                </span>
                <span className="text-slate-200">{renderInlineMarkdown(b.text)}</span>
              </li>
            ))}
          </ul>

        </div>
      ) : (
        <div className="mt-2 rounded-md border border-slate-800/80 bg-slate-900/70 px-3 py-3 text-center text-xs text-slate-400">
          Chưa có bản tin. Chọn &ldquo;Làm mới AI&rdquo; để tổng hợp dữ liệu hiện có.
        </div>
      )}
      {sitrepError && (
        <div role="alert" className="mt-2 rounded-md border border-rose-500/40 bg-rose-950/40 px-2.5 py-1.5 text-xs text-rose-200">
          Không thể làm mới bản tin: {sitrepError}
        </div>
      )}

      <h3 className="mt-3 flex items-center gap-1.5 border-t border-slate-800 pt-3 text-sm font-semibold text-slate-200">
        <Sparkle size={15} weight="fill" aria-hidden="true" className="shrink-0 text-cyan-400" />
        Hỏi trợ lý AI
      </h3>
      <form
        onSubmit={(e) => {
          e.preventDefault();
          void submitAiQuestion();
        }}
        className="mt-1.5 flex items-center gap-1.5"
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
          placeholder="Hỏi AI, ví dụ: Thị trường Việt Nam hôm nay thế nào?"
          className="min-h-9 min-w-0 flex-1 rounded-md border border-slate-800 bg-slate-900/70 px-2.5 py-1.5 text-base text-slate-100 placeholder:text-slate-500 focus:border-cyan-400 focus:outline-none sm:min-h-0 sm:text-xs"
        />
        <button
          type="submit"
          disabled={askLoading || !askInput.trim()}
          className="inline-flex min-h-9 shrink-0 items-center gap-1 rounded-md border border-cyan-500/50 bg-cyan-500/18 px-3 py-1.5 text-xs font-semibold text-cyan-200 transition hover:bg-cyan-500/25 disabled:opacity-50 sm:min-h-0"
        >
          <Sparkle size={11} weight="fill" aria-hidden="true" />
          <span>{askLoading ? 'Đang trả lời...' : 'Hỏi AI'}</span>
        </button>
      </form>

      <div className="mt-2 space-y-1.5 text-xs">
        {[
          {
            title: 'Dự báo & phân tích',
            tone: 'border-cyan-500/45 bg-cyan-500/15 text-cyan-200',
            chips: ['Dự báo rủi ro 72h tới?', 'Ngành nào đang hút dòng tiền & tin tốt?', 'Lỗ hổng CVE nào nguy hiểm nhất cho VN tuần này?'],
          },
          {
            title: 'Tin & giá hôm nay',
            tone: 'border-amber-500/45 bg-amber-500/15 text-amber-200',
            chips: ['Tin Việt Nam và thế giới nổi bật?', 'Giá vàng SJC, USD/VND & VN-Index?', 'Chính sách mới đáng chú ý?'],
          },
          {
            title: 'Thời tiết, công nghệ, HPT',
            tone: 'border-emerald-500/45 bg-emerald-500/15 text-emerald-200',
            chips: ['Thời tiết và chất lượng không khí?', 'Tin công nghệ và an ninh mạng?', 'Thông tin mới về HPT?'],
          },
        ].map((group) => (
          <div key={group.title} role="group" aria-label={group.title} className="flex flex-col gap-1 sm:flex-row sm:items-start">
            <span className="font-semibold text-slate-400 sm:w-40 sm:shrink-0 sm:pt-1.5">{group.title}</span>
            <div className="flex min-w-0 flex-wrap gap-1">
              {group.chips.map((chip) => (
                <button
                  key={chip}
                  type="button"
                  disabled={askLoading}
                  onClick={() => void submitAiQuestion(chip)}
                  className={`min-h-7 rounded-md border px-2 py-0.5 font-semibold transition hover:brightness-95 disabled:opacity-50 ${group.tone}`}
                >
                  {chip}
                </button>
              ))}
            </div>
          </div>
        ))}
      </div>

      {askError && (
        <div role="alert" className="mt-2 rounded-md border border-rose-500/40 bg-rose-950/40 px-2.5 py-1.5 text-xs text-rose-200">
          {askError}
        </div>
      )}

      {askReply && (
        <div className="mt-2 rounded-md border border-cyan-500/35 bg-slate-900/70 p-2.5 text-xs leading-relaxed text-slate-100">
          <div className="flex items-center justify-between gap-2 border-b border-slate-800 pb-1 font-mono text-xs text-cyan-300">
            <span>
              {askReply.provider === 'deterministic' ? 'TỔNG HỢP TỰ ĐỘNG' : 'TRẢ LỜI AI'}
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
      {(effectiveSitrep?.forecastOutlooks?.length ?? 0) > 0 && (
      <details className="group/ai mt-2 border-t border-slate-800">
        <summary className="flex min-h-9 cursor-pointer items-center justify-between gap-2 py-2 text-[13px] font-semibold text-cyan-300">
          <span>Xem dự báo 24h – 7 ngày</span>
          <CaretDown size={14} weight="bold" aria-hidden="true" className="transition-transform group-open/ai:rotate-180" />
        </summary>
          {effectiveSitrep?.forecastOutlooks && effectiveSitrep.forecastOutlooks.length > 0 && (
            <div className="rounded-md bg-slate-900/80 p-2.5">
              <div className="flex flex-wrap items-center justify-between gap-1.5 border-b border-slate-800/90 pb-1.5">
                <h3 className="flex items-center gap-1.5 text-xs font-semibold text-cyan-200">
                  <TrendUp size={13} weight="bold" aria-hidden="true" className="shrink-0 text-cyan-400" />
                  <span>Dự báo 24h – 7 ngày</span>
                </h3>
                <span className="font-mono text-[11px] text-slate-400">Tổng hợp dự báo</span>
              </div>
              <ul className="mt-2 space-y-2 text-xs leading-snug">
                {effectiveSitrep.forecastOutlooks.map((outlook, idx) => (
                  <li
                    key={`${outlook.horizon}-${outlook.domain}-${idx}`}
                    className="rounded border border-slate-800/90 bg-[#0a1220]/80 p-2"
                  >
                    <div className="flex flex-wrap items-center gap-1.5 font-mono text-xs">
                      <span className="rounded border border-cyan-500/45 bg-cyan-500/15 px-1.5 py-0.5 font-semibold text-cyan-200">
                        {outlook.horizon}
                      </span>
                      <span className="rounded border border-slate-700 bg-slate-900 px-1.5 py-0.5 font-semibold text-slate-200">
                        {outlook.domain}
                      </span>
                      {typeof outlook.confidencePct === 'number' && Number.isFinite(outlook.confidencePct) && (
                        <span
                          title="Chỉ số tổng hợp 0–100 từ các dự báo, không phải xác suất đã hiệu chỉnh"
                          className={`rounded border border-slate-700 bg-slate-900 px-1.5 py-0.5 font-semibold tabular-nums ${probabilityTone(outlook.confidencePct).text}`}
                        >
                          Mức {probabilityTone(outlook.confidencePct).word} · {Math.round(outlook.confidencePct)}/100
                        </span>
                      )}
                    </div>
                    <p className="mt-1 max-w-none text-xs leading-relaxed text-slate-200">
                      {renderInlineMarkdown(outlook.prediction)}
                    </p>
                    {outlook.triggerToWatch && (
                      <p className="mt-1 flex max-w-none items-start gap-1 font-mono text-xs text-slate-400">
                        <Target size={12} weight="bold" aria-hidden="true" className="mt-0.5 shrink-0 text-cyan-400" />
                        <span>Theo dõi: {outlook.triggerToWatch}</span>
                      </p>
                    )}
                  </li>
                ))}
              </ul>
            </div>
          )}
      </details>
      )}
    </section>
  );
}
