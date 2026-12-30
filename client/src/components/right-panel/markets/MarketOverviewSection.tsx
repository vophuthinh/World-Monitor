import { isFreshMarketObservation } from '@shared/macro/core';
import type { MarketSnapshot } from '@shared/types';
import { Bank, ChartLineUp, Coins, CurrencyBtc, CurrencyDollar, GlobeHemisphereEast } from '@phosphor-icons/react';
import type { FlashDirection } from '../../../hooks/useMonitorData';

export function MarketOverviewSection({ markets, priceFlashes, now }: {
  markets: MarketSnapshot;
  priceFlashes: Record<string, FlashDirection>;
  now: number;
}) {
  const quote = (symbol: string) => markets.quotes.find((item) => item.symbol === symbol);
  const vnIndex = quote('VN-Index');
  const usdVnd = quote('USD/VND');
  const gold = quote('Gold');
  const sp500 = quote('S&P 500');
  const sjc = markets.vnGold?.find((item) => item.code === 'SJC');
  const btc = markets.crypto.find((item) => item.symbol === 'BTC');

  const cards = [
    { label: 'VN-Index', Icon: ChartLineUp, value: vnIndex?.price, unit: 'điểm', change: vnIndex?.changePercent24h, time: vnIndex?.liveAt ?? vnIndex?.observedAt, retained: vnIndex?.retained, quietDays: 7, quietLabel: 'Giá phiên gần nhất', flash: priceFlashes['VN-Index'], digits: 2 },
    { label: 'USD/VND', Icon: CurrencyDollar, value: usdVnd?.price, unit: 'VND / USD', change: usdVnd?.changePercent24h, time: usdVnd?.liveAt ?? usdVnd?.observedAt, retained: usdVnd?.retained, quietDays: 2, quietLabel: 'Tỷ giá công bố gần nhất', flash: priceFlashes['USD/VND'], digits: 0 },
    { label: 'Vàng SJC · giá bán', Icon: Coins, value: sjc?.sellPerLuongMillionVnd, unit: 'triệu ₫ / lượng', change: sjc?.changeSellPercent || null, changeNote: '· theo Mi Hồng', time: sjc?.observedAt, retained: sjc?.retained, quietDays: 2, quietLabel: 'Giá niêm yết gần nhất', digits: 2 },
    { label: 'Vàng thế giới', Icon: GlobeHemisphereEast, value: gold?.price, unit: 'USD / oz', change: gold?.changePercent24h, time: gold?.liveAt ?? gold?.observedAt, retained: gold?.retained, quietDays: 7, quietLabel: 'Giá phiên gần nhất', flash: priceFlashes.Gold, digits: 2 },
    { label: 'S&P 500', Icon: Bank, value: sp500?.price, unit: 'điểm', change: sp500?.changePercent24h, time: sp500?.liveAt ?? sp500?.observedAt, retained: sp500?.retained, quietDays: 7, quietLabel: 'Giá phiên gần nhất', flash: priceFlashes['S&P 500'], digits: 2 },
    { label: 'Bitcoin', Icon: CurrencyBtc, value: btc?.priceUsd, unit: 'USD / BTC', change: btc?.changePercent24h, time: btc?.updatedAt, retained: btc?.retained, flash: priceFlashes.BTC, digits: 2 },
  ];

  return (
    <section aria-labelledby="market-overview-heading" className="rounded-lg border border-slate-800 bg-[#0a1220] p-3">
      <div className="flex flex-wrap items-baseline justify-between gap-2">
        <div>
          <h2 id="market-overview-heading" className="text-[17px] font-semibold text-slate-100">Toàn cảnh giá</h2>
        </div>
        <div className="flex flex-wrap items-center gap-x-4 gap-y-1">
        <span className="text-xs text-slate-400">Thời điểm theo từng nguồn</span>
      <nav aria-label="Đi tới mục thị trường" className="flex flex-wrap items-center gap-x-4 gap-y-1 text-xs font-semibold text-cyan-300">
        <a
          className="inline-flex items-center hover:underline underline-offset-2"
          href="#market-analysis"
          onClick={(e) => {
            e.preventDefault();
            document.getElementById('market-analysis')?.scrollIntoView({ behavior: 'smooth' });
          }}
        >
          Phân tích vĩ mô ↓
        </a>
        <a
          className="inline-flex items-center hover:underline underline-offset-2"
          href="#market-details"
          onClick={(e) => {
            e.preventDefault();
            document.getElementById('market-details')?.scrollIntoView({ behavior: 'smooth' });
          }}
        >
          Xem dữ liệu chi tiết ↓
        </a>
      </nav>
        </div>
      </div>
      <div className="mt-2 grid grid-cols-2 gap-px overflow-hidden rounded-lg border border-[var(--border-hairline)] bg-[var(--border-hairline)] @2xl:grid-cols-3 @6xl:grid-cols-6">
        {cards.map((card) => {
          const value = card.value;
          const available = value !== undefined && Number.isFinite(value);
          // Sub-second WebSocket ticks can advance up to ~60s ahead of the minute-granularity `now` prop
          const effectiveNow =
            card.time !== undefined && card.time > now && card.time - now <= 120_000 ? card.time : now;
          const old = available && !isFreshMarketObservation(card.time, effectiveNow);
          // Some sources stand still for days (closed market, daily publication); failed fetches arrive as retained.
          const quiet = old && card.quietDays !== undefined && !card.retained &&
            card.time !== undefined && card.time <= effectiveNow && effectiveNow - card.time <= card.quietDays * 86_400_000;
          const stale = available && (card.retained || (old && !quiet));
          const timestamp = card.time === undefined ? null : new Date(card.time);
          return (
            <div key={card.label} className={`min-w-0 bg-[#0a1220] px-3 py-2 ring-inset transition-shadow ${
              card.flash === 'up' ? 'ring-1 ring-emerald-400' : card.flash === 'down' ? 'ring-1 ring-rose-400' : ''
            }`}>
              <div className="flex items-center gap-1.5 text-xs font-medium text-slate-300">
                <span className="flex size-5 shrink-0 items-center justify-center rounded bg-cyan-500/10 text-cyan-300">
                  <card.Icon size={13} weight="bold" aria-hidden="true" />
                </span>
                <span className="truncate">{card.label}</span>
              </div>
              <div className="mt-0.5 flex flex-wrap items-baseline gap-x-1.5">
                <span className="font-mono text-lg font-bold text-slate-100 tabular-nums">
                  {available ? value.toLocaleString('en-US', { maximumFractionDigits: card.digits }) : '-'}
                </span>
                <span className="text-xs text-slate-400">{card.unit}</span>
              </div>
              {available ? (
                <>
                  {card.change != null && Number.isFinite(card.change) && (
                    <div className={`font-mono text-xs font-semibold tabular-nums ${card.change >= 0 ? 'text-emerald-300' : 'text-rose-300'}`}>
                      {card.change >= 0 ? '+' : ''}{card.change.toFixed(2)}% <span className="font-sans text-xs font-normal text-slate-400">{card.changeNote ?? (card.label === 'Bitcoin' ? '· 24 giờ' : '· phiên trước')}</span>
                    </div>
                  )}
                  <div className="truncate text-[11px] text-slate-400">
                    {timestamp && Number.isFinite(timestamp.getTime()) && timestamp.getTime() > 0
                      // A daily bar is stamped midnight UTC: show the date only, not a made-up 07:00.
                      ? card.label === 'VN-Index' && timestamp.getTime() % 86_400_000 === 0
                        ? timestamp.toLocaleDateString('vi-VN')
                        : timestamp.toLocaleString('vi-VN')
                      : 'Không rõ thời điểm'}
                  </div>
                  {quiet && <div className="truncate text-[11px] text-slate-400">{card.quietLabel}</div>}
                  {stale && <div className="mt-0.5 text-xs font-semibold text-amber-300">Dữ liệu cũ hoặc chưa rõ</div>}
                </>
              ) : <div className="mt-1 text-xs text-slate-400">Chưa có dữ liệu</div>}
            </div>
          );
        })}
      </div>
    </section>
  );
}
