import { isFreshMarketObservation } from '@shared/macro/core';
import type { MarketSnapshot } from '@shared/types';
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
    { label: 'VN-Index', value: vnIndex?.price, unit: 'điểm', change: vnIndex?.changePercent24h, time: vnIndex?.liveAt ?? vnIndex?.observedAt, retained: vnIndex?.retained, quietDays: 7, quietLabel: 'Giá phiên gần nhất', flash: priceFlashes['VN-Index'], digits: 2 },
    { label: 'USD/VND', value: usdVnd?.price, unit: 'VND / USD', change: usdVnd?.changePercent24h, time: usdVnd?.liveAt ?? usdVnd?.observedAt, retained: usdVnd?.retained, quietDays: 2, quietLabel: 'Tỷ giá công bố gần nhất', flash: priceFlashes['USD/VND'], digits: 0 },
    { label: 'Vàng SJC · giá bán', value: sjc?.sellPerLuongMillionVnd, unit: 'triệu ₫ / lượng', change: sjc?.changeSellPercent || null, changeNote: '· theo Mi Hồng', time: sjc?.observedAt, retained: sjc?.retained, quietDays: 2, quietLabel: 'Giá niêm yết gần nhất', digits: 2 },
    { label: 'Vàng thế giới', value: gold?.price, unit: 'USD / oz', change: gold?.changePercent24h, time: gold?.liveAt ?? gold?.observedAt, retained: gold?.retained, quietDays: 7, quietLabel: 'Giá phiên gần nhất', flash: priceFlashes.Gold, digits: 2 },
    { label: 'S&P 500', value: sp500?.price, unit: 'điểm', change: sp500?.changePercent24h, time: sp500?.liveAt ?? sp500?.observedAt, retained: sp500?.retained, quietDays: 7, quietLabel: 'Giá phiên gần nhất', flash: priceFlashes['S&P 500'], digits: 2 },
    { label: 'Bitcoin', value: btc?.priceUsd, unit: 'USD / BTC', change: btc?.changePercent24h, time: btc?.updatedAt, retained: btc?.retained, flash: priceFlashes.BTC, digits: 2 },
  ];

  return (
    <section aria-labelledby="market-overview-heading" className="rounded-lg border border-slate-800 bg-[#0a1220] p-3">
      <div className="flex flex-wrap items-baseline justify-between gap-2">
        <div>
          <h2 id="market-overview-heading" className="text-[17px] font-semibold text-slate-100">Toàn cảnh giá</h2>
        </div>
        <span className="text-xs text-slate-400">Thời điểm theo từng nguồn</span>
      </div>
      <div className="mt-2.5 grid grid-cols-2 gap-2 @4xl:grid-cols-3">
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
            <div key={card.label} className={`min-w-0 rounded-md border bg-slate-900/75 p-2.5 transition-colors ${
              card.flash === 'up' ? 'border-emerald-400' : card.flash === 'down' ? 'border-rose-400' : 'border-slate-800'
            }`}>
              <div className="truncate text-xs font-medium text-slate-300">{card.label}</div>
              <div className="mt-0.5 flex flex-wrap items-baseline gap-x-1.5">
                <span className="font-mono text-xl font-bold text-slate-100 tabular-nums">
                  {available ? value.toLocaleString('en-US', { maximumFractionDigits: card.digits }) : '-'}
                </span>
                <span className="text-xs text-slate-400">{card.unit}</span>
              </div>
              {available ? (
                <>
                  {card.change != null && Number.isFinite(card.change) && (
                    <div className={`mt-1 font-mono text-xs font-semibold tabular-nums ${card.change >= 0 ? 'text-emerald-300' : 'text-rose-300'}`}>
                      {card.change >= 0 ? '+' : ''}{card.change.toFixed(2)}% <span className="font-sans text-xs font-normal text-slate-400">{card.changeNote ?? (card.label === 'Bitcoin' ? '· 24 giờ' : '· phiên trước')}</span>
                    </div>
                  )}
                  <div className="mt-0.5 truncate text-xs text-slate-400">
                    {timestamp && Number.isFinite(timestamp.getTime()) && timestamp.getTime() > 0
                      // A daily bar is stamped midnight UTC: show the date only, not a made-up 07:00.
                      ? card.label === 'VN-Index' && timestamp.getTime() % 86_400_000 === 0
                        ? timestamp.toLocaleDateString('vi-VN')
                        : timestamp.toLocaleString('vi-VN')
                      : 'Không rõ thời điểm'}
                  </div>
                  {quiet && <div className="mt-0.5 text-xs text-slate-400">{card.quietLabel}</div>}
                  {stale && <div className="mt-0.5 text-xs font-semibold text-amber-300">Dữ liệu cũ hoặc chưa rõ</div>}
                </>
              ) : <div className="mt-1 text-xs text-slate-400">Chưa có dữ liệu</div>}
            </div>
          );
        })}
      </div>
      <nav aria-label="Đi tới mục thị trường" className="mt-2.5 flex flex-wrap gap-x-4 gap-y-1.5 border-t border-slate-800/80 pt-2 text-xs font-semibold text-cyan-300">
        <a
          className="hover:underline underline-offset-2"
          href="#market-analysis"
          onClick={(e) => {
            e.preventDefault();
            document.getElementById('market-analysis')?.scrollIntoView({ behavior: 'smooth' });
          }}
        >
          Phân tích vĩ mô ↓
        </a>
        <a
          className="hover:underline underline-offset-2"
          href="#market-details"
          onClick={(e) => {
            e.preventDefault();
            document.getElementById('market-details')?.scrollIntoView({ behavior: 'smooth' });
          }}
        >
          Xem dữ liệu chi tiết ↓
        </a>
      </nav>
    </section>
  );
}
