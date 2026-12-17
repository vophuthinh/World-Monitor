import { useMemo, useState } from 'react';
import { Funnel, MagnifyingGlass, Sparkle, TrendUp, UsersThree, Lightning } from '@phosphor-icons/react';
import { createSearchMatcher } from '@shared/search';
import type { VnScreenerStock, VnStockExchangeId } from '@shared/types';

export type VnScreenerPreset = 'quality_roe' | 'active_buy' | 'foreign_net' | 'flow' | 'liquidity';
export type VnScreenerExchangeFilter = 'ALL' | VnStockExchangeId;

const EXCHANGE_PILLS: ReadonlyArray<{ id: VnScreenerExchangeFilter; label: string }> = [
  { id: 'ALL', label: 'Tất cả' },
  { id: 'HOSE', label: 'HOSE' },
  { id: 'HNX', label: 'HNX' },
  { id: 'UPCOM', label: 'UPCoM' },
];

export function VnStockScreenerSection({
  stocks,
  onPickSymbol,
}: {
  stocks: readonly VnScreenerStock[];
  onPickSymbol?: (symbol: string) => void;
}) {
  const [preset, setPreset] = useState<VnScreenerPreset>('quality_roe');
  const [exchangeFilter, setExchangeFilter] = useState<VnScreenerExchangeFilter>('ALL');
  const [query, setQuery] = useState('');

  const exchangeScopedStocks = useMemo(
    () =>
      exchangeFilter === 'ALL'
        ? stocks
        : stocks.filter((s) => (s.exchange ?? 'HOSE') === exchangeFilter),
    [stocks, exchangeFilter],
  );

  const counts = useMemo(() => {
    const qualityRoe = exchangeScopedStocks.filter(
      (s) =>
        (s.roePct ?? -999) >= 15 &&
        (s.sector === 'Ngân hàng' || s.debtToEquity === undefined || s.debtToEquity <= 2.2),
    ).length;
    const activeBuy = exchangeScopedStocks.filter(
      (s) => (s.activeBuyPct ?? 0) >= 55 && (s.changePercent ?? 0) >= 0,
    ).length;
    const foreignNet = exchangeScopedStocks.filter((s) => s.foreignNetBillionVnd >= 2).length;
    return {
      quality_roe: qualityRoe,
      active_buy: activeBuy,
      foreign_net: foreignNet,
      flow: exchangeScopedStocks.filter((s) => s.flowScore !== undefined).length,
      liquidity: exchangeScopedStocks.length,
    };
  }, [exchangeScopedStocks]);

  const filtered = useMemo(() => {
    const matcher = query.trim() ? createSearchMatcher(query) : null;
    let base = matcher
      ? exchangeScopedStocks.filter((s) =>
          matcher(`${s.symbol} ${s.name} ${s.sector ?? ''} ${s.exchange ?? 'HOSE'}`),
        )
      : [...exchangeScopedStocks];

    if (preset === 'quality_roe') {
      const quality = base.filter(
        (s) =>
          (s.roePct ?? -999) >= 15 &&
          (s.sector === 'Ngân hàng' || s.debtToEquity === undefined || s.debtToEquity <= 2.2),
      );
      base = (quality.length > 0 ? quality : base).toSorted(
        (a, b) => (b.roePct ?? -999) - (a.roePct ?? -999),
      );
    } else if (preset === 'active_buy') {
      const inflow = base.filter(
        (s) => (s.activeBuyPct ?? 0) >= 55 && (s.changePercent ?? 0) >= 0,
      );
      base = (inflow.length > 0 ? inflow : base).toSorted(
        (a, b) => (b.activeBuyPct ?? 0) - (a.activeBuyPct ?? 0) || b.tradedValueBillionVnd - a.tradedValueBillionVnd,
      );
    } else if (preset === 'foreign_net') {
      const fBuy = base.filter((s) => s.foreignNetBillionVnd > 0);
      base = (fBuy.length > 0 ? fBuy : base).toSorted(
        (a, b) => b.foreignNetBillionVnd - a.foreignNetBillionVnd,
      );
    } else if (preset === 'flow') {
      base = base
        .filter((s) => s.flowScore !== undefined)
        .toSorted((a, b) => (b.flowScore ?? 0) - (a.flowScore ?? 0));
    } else {
      base = base.toSorted((a, b) => b.tradedValueBillionVnd - a.tradedValueBillionVnd);
    }

    return base.slice(0, 14);
  }, [exchangeScopedStocks, preset, query]);

  if (stocks.length === 0) return null;

  const tabs = [
    {
      id: 'quality_roe' as const,
      label: `ROE cao (${counts.quality_roe})`,
      icon: <Sparkle size={12} weight="duotone" />,
    },
    {
      id: 'active_buy' as const,
      label: `Mua CĐ (${counts.active_buy})`,
      icon: <Lightning size={12} weight="duotone" />,
    },
    {
      id: 'foreign_net' as const,
      label: `Ngoại gom (${counts.foreign_net})`,
      icon: <UsersThree size={12} weight="duotone" />,
    },
    {
      id: 'flow' as const,
      label: `Dòng tiền (${counts.flow})`,
      icon: <TrendUp size={12} weight="duotone" />,
    },
    {
      id: 'liquidity' as const,
      label: `Thanh khoản (${counts.liquidity})`,
      icon: <TrendUp size={12} weight="duotone" />,
    },
  ];

  return (
    <section className="rounded-lg border border-slate-800 bg-[#0a1220] p-3">
      <div className="flex flex-wrap items-center justify-between gap-1.5">
        <h3 className="flex items-center gap-1.5 font-mono text-sm font-semibold tracking-wider text-slate-200">
          <Funnel size={13} className="text-cyan-400" weight="duotone" />
          <span>BỘ LỌC CỔ PHIẾU HOSE · HNX · UPCoM</span>
        </h3>
        <div
          role="group"
          aria-label="Lọc theo sàn chứng khoán"
          className="inline-flex items-center gap-1 font-mono text-xs"
        >
          {EXCHANGE_PILLS.map((ex) => {
            const active = exchangeFilter === ex.id;
            return (
              <button
                key={ex.id}
                type="button"
                data-exchange-filter={ex.id}
                aria-pressed={active}
                onClick={() => setExchangeFilter(ex.id)}
                className={`min-h-6 rounded border px-1.5 py-0.5 font-semibold transition ${
                  active
                    ? 'border-cyan-500/55 bg-cyan-500/15 text-cyan-200'
                    : 'border-slate-800 bg-slate-900/70 text-slate-400 hover:text-slate-200'
                }`}
              >
                {ex.label}
              </button>
            );
          })}
        </div>
      </div>

      <div className="mt-2 flex items-center gap-1 overflow-x-auto whitespace-nowrap pb-0.5 [scrollbar-width:none] [&::-webkit-scrollbar]:hidden">
        {tabs.map((t) => {
          const isActive = preset === t.id;
          return (
            <button
              key={t.id}
              type="button"
              aria-pressed={isActive}
              onClick={() => setPreset(t.id)}
              className={`inline-flex min-h-7 shrink-0 items-center gap-1 rounded-md px-2 py-0.5 text-xs font-semibold transition sm:min-h-6 ${
                isActive
                  ? 'border border-cyan-500/50 bg-cyan-500/15 text-cyan-200'
                  : 'border border-slate-800 bg-slate-900/70 text-slate-400 hover:text-slate-200'
              }`}
            >
              <span className={isActive ? 'text-cyan-300' : 'text-slate-400'}>{t.icon}</span>
              <span>{t.label}</span>
            </button>
          );
        })}
      </div>

      <div className="relative mt-2">
        <MagnifyingGlass
          size={12}
          aria-hidden="true"
          className="pointer-events-none absolute left-2.5 top-1/2 -translate-y-1/2 text-slate-500"
        />
        <input
          id="vn-screener-search"
          name="screenerSearch"
          type="text"
          value={query}
          onChange={(e) => setQuery(e.target.value)}
          placeholder="Tìm mã hoặc ngành (FPT, VCB, Ngân hàng, Thép...)"
          aria-label="Tìm mã cổ phiếu trong bộ lọc HOSE"
          className="min-h-9 w-full rounded-md border border-slate-800 bg-slate-900/70 py-1 pl-7 pr-7 text-base text-slate-100 placeholder:text-slate-500 focus:border-cyan-400 focus:outline-none sm:min-h-7 sm:text-xs"
        />
        {query && (
          <button
            type="button"
            aria-label="Xóa từ khóa tìm kiếm"
            onClick={() => setQuery('')}
            className="absolute right-1.5 top-1/2 flex h-6 w-6 -translate-y-1/2 items-center justify-center rounded text-sm leading-none text-slate-400 transition hover:bg-slate-800 hover:text-slate-100"
          >
            ×
          </button>
        )}
      </div>

      <div className="mt-2 overflow-x-auto rounded-md border border-slate-800">
        <table data-testid="vn-screener-table" className="w-full text-left font-mono text-xs">
          <thead className="bg-slate-900/85 text-xs text-slate-400">
            <tr>
              <th className="px-2 py-1.5 font-medium">Mã</th>
              <th className="px-1.5 py-1.5 text-right font-medium">Giá · %</th>
              <th className="px-1.5 py-1.5 text-right font-medium">Mua CĐ · Áp lực</th>
              <th className="px-1.5 py-1.5 text-right font-medium">Ngoại</th>
              <th className="px-2 py-1.5 text-right font-medium">ROE · GTGD</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-slate-800/75 bg-slate-900/35">
            {filtered.map((row) => {
              const up = (row.changePercent ?? 0) >= 0;
              const ab = row.activeBuyPct;
              const rowExchange = row.exchange ?? 'HOSE';
              return (
                <tr key={row.symbol} className="hover:bg-slate-800/45">
                  <td className="px-2 py-1.5">
                    <button
                      type="button"
                      onClick={() => onPickSymbol?.(row.symbol)}
                      className="text-left transition hover:text-cyan-300"
                      title={`${row.name} - Bấm để xem biểu đồ nến, P/E, ROE & Backtest`}
                    >
                      <div className="inline-flex items-center gap-1">
                        <span className="font-bold text-slate-100 underline decoration-slate-700 underline-offset-2">
                          {row.symbol}
                        </span>
                        {rowExchange !== 'HOSE' && (
                          <span className="rounded border border-slate-700 bg-slate-900 px-1 py-px text-[10px] font-semibold text-cyan-300">
                            {rowExchange === 'UPCOM' ? 'UPCoM' : rowExchange}
                          </span>
                        )}
                      </div>
                      {row.sector && (
                        <div className="max-w-[160px] truncate font-sans text-xs text-slate-400 sm:max-w-[210px]">
                          {row.sector}
                        </div>
                      )}
                    </button>
                  </td>
                  <td className="px-1.5 py-1.5 text-right tabular-nums">
                    <div className="font-semibold text-slate-100">{row.priceThousandVnd.toFixed(2)}</div>
                    {row.changePercent !== null && (
                      <div className={`text-xs font-semibold ${up ? 'text-emerald-300' : 'text-rose-300'}`}>
                        {up ? '+' : ''}
                        {row.changePercent.toFixed(2)}%
                      </div>
                    )}
                  </td>
                  <td className="px-1.5 py-1.5 text-right tabular-nums">
                    {ab !== undefined ? (
                      <span
                        className={`inline-block rounded px-1.5 py-0.5 text-xs font-bold ${
                          ab >= 55
                            ? 'bg-emerald-500/18 text-emerald-300'
                            : ab <= 45
                              ? 'bg-rose-500/18 text-rose-300'
                              : 'bg-slate-800 text-slate-300'
                        }`}
                      >
                        {ab}%
                      </span>
                    ) : (
                      <span className="text-slate-500">-</span>
                    )}
                    {row.netPressurePct !== undefined && (
                      <div
                        title="Áp lực trong phiên (%) và điểm dòng tiền"
                        className={`mt-0.5 whitespace-nowrap text-xs font-semibold ${
                          row.netPressurePct > 0 ? 'text-emerald-300' : row.netPressurePct < 0 ? 'text-rose-300' : 'text-slate-400'
                        }`}
                      >
                        {row.netPressurePct > 0 ? '+' : ''}
                        {row.netPressurePct.toFixed(1)}
                        {row.flowScore !== undefined && <span className="text-slate-400"> · {row.flowScore.toFixed(1)}</span>}
                      </div>
                    )}
                  </td>
                  <td
                    className={`px-1.5 py-1.5 text-right font-semibold tabular-nums ${
                      row.foreignNetBillionVnd > 0
                        ? 'text-emerald-300'
                        : row.foreignNetBillionVnd < 0
                          ? 'text-rose-300'
                          : 'text-slate-400'
                    }`}
                  >
                    {row.foreignNetBillionVnd > 0 ? '+' : ''}
                    {row.foreignNetBillionVnd.toFixed(1)}
                  </td>
                  <td className="px-2 py-1.5 text-right tabular-nums">
                    <div className="font-semibold text-amber-200">
                      {row.roePct !== undefined ? `${row.roePct.toFixed(1)}%` : '-'}
                    </div>
                    <div className="text-xs text-slate-400">
                      {row.tradedValueBillionVnd.toFixed(0)} tỷ
                    </div>
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>
      <p className="mt-1.5 text-xs text-slate-400">
        Áp lực: vị trí giá trong biên phiên so tham chiếu (%). Số sau dấu · là điểm dòng tiền: áp lực nhân hệ số khối lượng so trung bình 60 phiên,
        quy đổi theo đường khối lượng trong phiên. Chỉ cho biết hôm nay tiền đang chạy vào đâu. Backtest HOSE 12/2024–12/2026: điểm cao không đi kèm giá tăng tiếp (hơi ngược), đừng dùng làm tín hiệu mua. ROE, nợ/vốn, cổ tức: tệp tỷ số tĩnh vnstock-js, không ghi kỳ báo cáo; có thể chậm vài quý.
      </p>
    </section>
  );
}
