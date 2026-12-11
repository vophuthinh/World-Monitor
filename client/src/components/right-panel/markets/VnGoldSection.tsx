import { ArrowsClockwise, Coins } from '@phosphor-icons/react';
import type { CollectorId, MarketSnapshot } from '@shared/types';
import { isFreshDomesticGold, isFreshGoldComparison } from '@shared/macro/core';

export function VnGoldSection({ markets, onForceRefresh, refreshingIds }: {
  markets: MarketSnapshot;
  onForceRefresh?: (collectorId: CollectorId | 'polymarket-news') => void;
  refreshingIds?: ReadonlySet<string>;
}) {
  if (!(markets.vnGold && markets.vnGold.length > 0)) return null;
  const now = Date.now();
  const gold = markets.quotes.find((quote) => quote.symbol === 'Gold');
  const fx = markets.quotes.find((quote) => quote.symbol === 'USD/VND');
  return (
    <section>
      <div className="flex items-center justify-between gap-2">
        <h2 className="flex items-center gap-1.5 text-[13px] font-semibold text-slate-100">
          <Coins size={14} className="shrink-0 text-amber-400" weight="duotone" />
          <span>Giá vàng trong nước <span className="font-normal text-xs text-slate-400">(triệu ₫ / lượng)</span></span>
        </h2>
        {onForceRefresh && (
          <button
            type="button"
            onClick={() => onForceRefresh('markets-crypto')}
            title="Làm mới Giá vàng SJC, VN30 & Thị trường"
            aria-label="Làm mới giá vàng trong nước"
            className="inline-flex min-h-7 min-w-7 items-center justify-center rounded-md border border-slate-700 bg-slate-900/75 text-slate-300 transition hover:border-cyan-400/50 hover:text-cyan-200"
          >
            <ArrowsClockwise
              size={11}
              className={refreshingIds?.has('markets-crypto') ? 'animate-spin text-cyan-300' : ''}
            />
          </button>
        )}
      </div>

      <div className="mt-2 divide-y divide-slate-800/85 rounded-md border border-slate-800 bg-slate-900/65">
        {markets.vnGold.map((g) => (
          <div key={g.code} className="px-2.5 py-2">
            <div className="flex items-start justify-between gap-2">
              <div className="min-w-0">
                <div className="flex flex-wrap items-center gap-1.5">
                  <span className="rounded border border-amber-400/45 bg-amber-500/15 px-1.5 py-0.5 font-mono text-[11px] font-bold text-amber-200">
                    {g.code}
                  </span>
                  <span className="text-[13px] leading-tight font-semibold text-slate-100">{g.name}</span>
                  {(g.retained || !isFreshDomesticGold(g.observedAt, now)) && (
                    <span className="text-[11px] text-amber-300">dữ liệu cũ hoặc chưa rõ</span>
                  )}
                </div>
                {g.worldParityPerLuongMillionVnd !== undefined &&
                  g.premiumVsWorldMillionVnd !== undefined && (
                    <div className="mt-0.5 font-mono text-[11px] text-slate-400 tabular-nums">
                      Quy đổi TG{isFreshGoldComparison(g, gold, fx, now) ? ''
                        : g.retained || !gold || gold.retained || !fx || fx.retained ? ' (tham chiếu cũ hoặc chưa rõ)'
                        : ' (so với giá đóng cửa gần nhất)'}: {g.worldParityPerLuongMillionVnd.toFixed(2)} tr · Chênh{' '}
                      <span
                        className={
                          g.premiumVsWorldMillionVnd >= 0 ? 'font-semibold text-amber-300' : 'font-semibold text-emerald-300'
                        }
                      >
                        {g.premiumVsWorldMillionVnd >= 0 ? '+' : ''}
                        {g.premiumVsWorldMillionVnd.toFixed(2)} tr
                      </span>
                    </div>
                  )}
              </div>

              <div className="shrink-0 text-right font-mono tabular-nums">
                <div className="text-[13px]">
                  <span className="text-[11px] text-slate-400">M </span>
                  <strong className="text-emerald-300">
                    {g.buyPerLuongMillionVnd.toFixed(2)}
                  </strong>
                  <span className="mx-1 text-slate-500">/</span>
                  <span className="text-[11px] text-slate-400">B </span>
                  <strong className="text-amber-300">
                    {g.sellPerLuongMillionVnd.toFixed(2)}
                  </strong>
                </div>
                <div className="mt-0.5 text-[11px] text-slate-400">
                  Biên {g.spreadMillionVnd.toFixed(2)} tr
                  {g.updatedLabel ? ` · ${g.updatedLabel}` : ' · không rõ thời điểm nguồn'}
                </div>
              </div>
            </div>
          </div>
        ))}
      </div>
    </section>
  );
}
