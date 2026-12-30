import { Gauge } from '@phosphor-icons/react';
import { formatCompactUsd } from '../shared';
import type { CryptoQuote, MarketSnapshot } from '@shared/types';
import type { FlashDirection } from '../../../hooks/useMonitorData';

const FEAR_GREED_VI: Record<string, string> = {
  'Extreme Fear': 'Rất sợ hãi',
  Fear: 'Sợ hãi',
  Neutral: 'Trung tính',
  Greed: 'Tham lam',
  'Extreme Greed': 'Rất tham lam',
};

export function CryptoSentimentSection({ markets, priceFlashes, volatileCrypto }: {
  markets: MarketSnapshot;
  priceFlashes: Record<string, FlashDirection>;
  volatileCrypto: CryptoQuote[];
}) {
  const now = Date.now();
  const sentimentIsStale = markets.fearGreed && (
    markets.fearGreed.retained || !Number.isFinite(markets.fearGreed.updatedAt) ||
    markets.fearGreed.updatedAt <= 0 || markets.fearGreed.updatedAt > now ||
    now - markets.fearGreed.updatedAt > 7 * 86_400_000
  );
  return (
    <section>
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h2 className="text-[17px] font-semibold text-slate-100">
          Tiền số &amp; tâm lý thị trường
        </h2>
        {markets.fearGreed && (
          <span className="inline-flex items-center gap-1 font-mono text-xs text-cyan-300 tabular-nums">
            <Gauge size={13} />
            Tâm lý: {markets.fearGreed.value}/100 ({FEAR_GREED_VI[markets.fearGreed.classification] ?? markets.fearGreed.classification}){sentimentIsStale ? ' · dữ liệu cũ' : ''}
          </span>
        )}
      </div>

      {markets.fearGreed && (
        <div className="mt-2 rounded-md border border-slate-800 bg-slate-900/70 p-2">
          <div className="h-2 w-full overflow-hidden rounded-full bg-slate-800">
            <div
              className="h-full rounded-full transition-all duration-500"
              style={{
                width: `${markets.fearGreed.value}%`,
                backgroundColor:
                  markets.fearGreed.value >= 60
                    ? '#22c55e'
                    : markets.fearGreed.value <= 35
                      ? '#ef4444'
                      : '#fbbf24',
              }}
            />
          </div>
        </div>
      )}

      <div className="mt-2 divide-y divide-slate-800/80 rounded-md border border-slate-800 bg-slate-900/65">
        {volatileCrypto.map((coin) => {
          const up = coin.changePercent24h !== null && coin.changePercent24h >= 0;
          const flash = priceFlashes[coin.symbol];
          return (
            <div
              key={coin.id}
              className={`flex items-center justify-between gap-2 px-2.5 py-2 transition-colors duration-300 ${
                flash === 'up'
                  ? 'bg-emerald-500/20'
                  : flash === 'down'
                    ? 'bg-rose-500/20'
                    : ''
              }`}
            >
              <div className="min-w-0">
                <span className="font-mono text-[13px] font-semibold text-slate-100">
                  {coin.symbol}
                </span>
                <span className="ml-1.5 text-xs text-slate-400">{coin.name}</span>
                {coin.retained && <span className="ml-1 text-xs text-amber-300">dữ liệu cũ</span>}
              </div>
              <div className="shrink-0 text-right font-mono tabular-nums">
                <div
                  className={`text-[13px] font-semibold ${
                    flash === 'up'
                      ? 'text-emerald-200'
                      : flash === 'down'
                        ? 'text-rose-200'
                        : 'text-slate-100'
                  }`}
                >
                  $
                  {coin.priceUsd.toLocaleString('en-US', {
                    maximumFractionDigits: coin.priceUsd >= 10 ? 2 : 4,
                  })}
                </div>
                <div className="text-xs">
                  <span className={coin.changePercent24h === null ? 'text-slate-400' : up ? 'text-emerald-400' : 'text-rose-400'}>
                    {coin.changePercent24h === null ? 'không rõ' : `${up ? '+' : ''}${coin.changePercent24h.toFixed(2)}%`}
                  </span>
                  <span className="ml-1.5 text-slate-400">
                    Vốn hóa {formatCompactUsd(coin.marketCapUsd)}
                  </span>
                </div>
              </div>
            </div>
          );
        })}
      </div>
    </section>
  );
}
