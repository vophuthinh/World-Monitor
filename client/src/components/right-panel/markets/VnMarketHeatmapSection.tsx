import { memo, useMemo, useState } from 'react';
import { SquaresFour } from '@phosphor-icons/react';
import { computeSquarifiedTreemap, type TreemapRect } from '@shared/vn-stock-quant';
import type { HoseMicrostructureSnapshot, Vn30StockQuote } from '@shared/types';

type HeatmapScope = 'vn30' | 'sectors';
type HeatmapColorMetric = 'change' | 'foreign';

interface HeatmapTilePayload {
  symbolOrId: string;
  label: string;
  sublabel: string;
  changePct: number | null;
  tradedBillionVnd?: number;
  foreignNetBillionVnd?: number;
  clickableSymbol?: string;
}

function tileTone(metric: HeatmapColorMetric, changePct: number, foreignNet = 0): {
  bg: string;
  border: string;
  text: string;
  sub: string;
} {
  const signal = metric === 'foreign' ? foreignNet : changePct;
  const mag = metric === 'foreign' ? Math.min(1, Math.abs(foreignNet) / 180) : Math.min(1, Math.abs(changePct) / 4.5);

  if (Math.abs(signal) < (metric === 'foreign' ? 3 : 0.08)) {
    return {
      // palette vars flip with the theme, like the text classes below
      bg: 'color-mix(in srgb, var(--color-slate-600) 25%, transparent)',
      border: 'color-mix(in srgb, var(--color-slate-600) 45%, transparent)',
      text: 'text-slate-100',
      sub: 'text-slate-300',
    };
  }
  if (signal > 0) {
    // Vietnam market convention: ceiling violet >= +6.6%, green for gainers
    if (metric === 'change' && changePct >= 6.6) {
      return {
        bg: 'rgba(147, 51, 234, 0.44)',
        border: 'rgba(192, 132, 252, 0.65)',
        text: 'text-purple-100',
        sub: 'text-purple-200',
      };
    }
    const alpha = (0.20 + mag * 0.36).toFixed(2);
    return {
      bg: `rgba(5, 150, 105, ${alpha})`,
      border: 'rgba(52, 211, 153, 0.48)',
      text: 'text-emerald-100',
      sub: 'text-emerald-200',
    };
  }
  if (metric === 'change' && changePct <= -6.6) {
    return {
      bg: 'rgba(8, 145, 178, 0.42)',
      border: 'rgba(56, 189, 248, 0.62)',
      text: 'text-cyan-100',
      sub: 'text-cyan-200',
    };
  }
  const alpha = (0.20 + mag * 0.36).toFixed(2);
  return {
    bg: `rgba(225, 29, 72, ${alpha})`,
    border: 'rgba(251, 113, 133, 0.48)',
    text: 'text-rose-100',
    sub: 'text-rose-200',
  };
}

export const VnMarketHeatmapSection = memo(function VnMarketHeatmapSection({
  vn30,
  hose,
  onPickSymbol,
}: {
  vn30?: readonly Vn30StockQuote[];
  hose?: HoseMicrostructureSnapshot;
  onPickSymbol?: (symbol: string) => void;
}) {
  const hasSectors = (hose?.sectorFlows?.length ?? 0) >= 3;
  const hasVn30 = (vn30?.length ?? 0) >= 4;
  const [scope, setScope] = useState<HeatmapScope | null>(null); // null = not picked yet, VN30 first
  const [colorMetric, setColorMetric] = useState<HeatmapColorMetric>('change');

  const activeScope: HeatmapScope = scope !== 'sectors' && hasVn30 ? 'vn30' : hasSectors ? 'sectors' : 'vn30';
  const hasForeignData =
    activeScope === 'sectors' ||
    (hose?.screenerStocks?.length ?? 0) > 0 ||
    (hose?.topForeignNetBuy?.length ?? 0) > 0 ||
    (hose?.topForeignNetSell?.length ?? 0) > 0;
  const activeMetric: HeatmapColorMetric = hasForeignData ? colorMetric : 'change';

  const layoutRects = useMemo<TreemapRect<HeatmapTilePayload>[]>(() => {
    if (activeScope === 'vn30' && vn30 && vn30.length > 0) {
      const foreignBySym = new Map<string, number>();
      const tradedBySym = new Map<string, number>();
      for (const sc of hose?.screenerStocks ?? []) {
        foreignBySym.set(sc.symbol, sc.foreignNetBillionVnd);
        if (sc.tradedValueBillionVnd > 0) tradedBySym.set(sc.symbol, sc.tradedValueBillionVnd);
      }
      for (const leader of hose?.topForeignNetBuy ?? []) {
        foreignBySym.set(leader.symbol, leader.netValueBillionVnd);
      }
      for (const leader of hose?.topForeignNetSell ?? []) {
        foreignBySym.set(leader.symbol, leader.netValueBillionVnd);
      }

      const items = vn30.slice(0, 24).map((st) => {
        const priceK = st.closeThousandVnd ?? st.priceThousandVnd;
        const estBillionVnd =
          tradedBySym.get(st.symbol) ??
          (st.volume && st.volume > 0 ? (priceK * st.volume) / 1_000_000 : undefined);
        return {
          id: st.symbol,
          weight: Math.pow(Math.max(8, estBillionVnd ?? 0), 0.65), // floor is layout only, keeps the tile clickable
          data: {
            symbolOrId: st.symbol,
            label: st.symbol,
            sublabel: `${priceK.toFixed(1)}k`,
            changePct: st.changePercent,
            tradedBillionVnd: estBillionVnd === undefined ? undefined : Number(estBillionVnd.toFixed(0)),
            foreignNetBillionVnd: foreignBySym.get(st.symbol),
            clickableSymbol: st.symbol,
          } satisfies HeatmapTilePayload,
        };
      });
      return computeSquarifiedTreemap<HeatmapTilePayload>(items, 100, 100);
    }

    if (hose?.sectorFlows && hose.sectorFlows.length > 0) {
      const items = hose.sectorFlows.slice(0, 14).map((sec) => ({
        id: sec.id,
        weight: sec.tradedValueBillionVnd > 0 ? Math.max(12, Math.pow(sec.tradedValueBillionVnd, 0.72)) : 0,
        data: {
          symbolOrId: sec.id,
          label: sec.name,
          sublabel: `${sec.tradedValueBillionVnd.toFixed(0)} tỷ`,
          changePct: sec.changePercentWeighted,
          tradedBillionVnd: sec.tradedValueBillionVnd,
          foreignNetBillionVnd: sec.foreignNetBillionVnd,
        } satisfies HeatmapTilePayload,
      }));
      return computeSquarifiedTreemap<HeatmapTilePayload>(items, 100, 100);
    }

    return [];
  }, [activeScope, vn30, hose]);

  if (layoutRects.length === 0) return null;

  return (
    <section className="rounded-lg border border-slate-800 bg-[#0a1220] p-3">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-center gap-1.5 font-mono text-xs font-semibold text-slate-200">
          <SquaresFour size={14} weight="duotone" className="text-cyan-400" />
          <span>BẢN ĐỒ NHIỆT THỊ TRƯỜNG VN (TREEMAP)</span>
        </div>

        <div className="flex flex-wrap items-center gap-1 font-mono text-[11px]">
          {hasVn30 && (
            <button
              type="button"
              aria-pressed={activeScope === 'vn30'}
              onClick={() => setScope('vn30')}
              className={`rounded border px-1.5 py-0.5 transition ${
                activeScope === 'vn30'
                  ? 'border-cyan-500/50 bg-cyan-500/15 font-semibold text-cyan-200'
                  : 'border-slate-800 bg-slate-900/75 text-slate-400 hover:text-slate-200'
              }`}
            >
              Rổ VN30
            </button>
          )}
          {hasSectors && (
            <button
              type="button"
              aria-pressed={activeScope === 'sectors'}
              onClick={() => setScope('sectors')}
              className={`rounded border px-1.5 py-0.5 transition ${
                activeScope === 'sectors'
                  ? 'border-cyan-500/50 bg-cyan-500/15 font-semibold text-cyan-200'
                  : 'border-slate-800 bg-slate-900/75 text-slate-400 hover:text-slate-200'
              }`}
            >
              Ngành HOSE
            </button>
          )}
          {hasForeignData && (
            <button
              type="button"
              aria-pressed={activeMetric === 'foreign'}
              onClick={() => setColorMetric((m) => (m === 'change' ? 'foreign' : 'change'))}
              title="Đổi thang màu giữa % biến động giá và dòng tiền Khối ngoại mua/bán ròng"
              className={`rounded border px-1.5 py-0.5 transition ${
                activeMetric === 'foreign'
                  ? 'border-amber-400/55 bg-amber-500/15 font-semibold text-amber-200'
                  : 'border-slate-800 bg-slate-900/75 text-slate-400 hover:text-slate-200'
              }`}
            >
              {activeMetric === 'foreign' ? 'Màu: Khối ngoại' : 'Màu: % Giá'}
            </button>
          )}
        </div>
      </div>

      <p className="mt-1 text-[11px] text-slate-400">
        Diện tích ô tỷ lệ với giá trị khớp lệnh ước tính;{' '}
        {activeScope === 'vn30' ? 'bấm vào ô mã cổ phiếu để mở ngay đồ thị nến & VPVR.' : 'hiển thị nhóm ngành dẫn dắt thanh khoản sàn HOSE.'}
      </p>

      <div
        role="group"
        aria-label="Bản đồ nhiệt thanh khoản và biến động cổ phiếu Việt Nam"
        className="relative mt-2.5 h-[224px] w-full overflow-hidden rounded-md border border-slate-800/90 bg-slate-950/70"
      >
        {layoutRects.map((rect) => {
          const d = rect.data;
          const missing = activeMetric === 'foreign' ? d.foreignNetBillionVnd === undefined : d.changePct === null;
          const tone = tileTone(activeMetric, d.changePct ?? 0, d.foreignNetBillionVnd ?? 0);
          const isCompact = rect.w < 13 || rect.h < 15;
          const isTiny = rect.w < 9 || rect.h < 10.5;
          const metricLabel = missing
            ? '—'
            : activeMetric === 'foreign'
              ? `${d.foreignNetBillionVnd! > 0 ? '+' : ''}${d.foreignNetBillionVnd!.toFixed(0)} tỷ`
              : `${d.changePct! > 0 ? '+' : ''}${d.changePct!.toFixed(2)}%`;
          const tooltip = `${d.label} (${missing ? 'chưa có dữ liệu' : metricLabel}) · GTGD ${
            d.tradedBillionVnd === undefined ? 'chưa có' : `~${d.tradedBillionVnd.toLocaleString('en-US')} tỷ ₫`
          }${
            d.foreignNetBillionVnd !== undefined
              ? ` · NN ${d.foreignNetBillionVnd > 0 ? '+' : ''}${d.foreignNetBillionVnd.toFixed(1)} tỷ`
              : ''
          }`;

          const commonStyle = {
            left: `${rect.x.toFixed(2)}%`,
            top: `${rect.y.toFixed(2)}%`,
            width: `${rect.w.toFixed(2)}%`,
            height: `${rect.h.toFixed(2)}%`,
            backgroundColor: tone.bg,
            borderColor: tone.border,
            borderStyle: missing ? 'dashed' : 'solid',
          };

          if (d.clickableSymbol && onPickSymbol) {
            return (
              <button
                key={rect.id}
                type="button"
                title={tooltip}
                onClick={() => onPickSymbol(d.clickableSymbol!)}
                style={commonStyle}
                className="absolute flex flex-col items-center justify-center overflow-hidden border p-0.5 text-center font-mono transition hover:z-10 hover:brightness-125 focus-visible:z-10 focus-visible:ring-2 focus-visible:ring-cyan-400 focus-visible:outline-none"
              >
                <span className={`max-w-full truncate font-bold leading-tight ${tone.text} ${isTiny ? 'text-[11px]' : 'text-[11px]'}`}>
                  {d.label}
                </span>
                {!isTiny && (
                  <span className={`max-w-full truncate leading-tight tabular-nums ${tone.sub} ${isCompact ? 'text-[11px]' : 'text-[11px]'}`}>
                    {metricLabel}
                  </span>
                )}
              </button>
            );
          }

          return (
            <div
              key={rect.id}
              title={tooltip}
              style={commonStyle}
              className="absolute flex flex-col items-center justify-center overflow-hidden border p-1 text-center font-mono"
            >
              <span className={`max-w-full truncate font-semibold leading-tight ${tone.text} ${isTiny ? 'text-[11px]' : 'text-[11px]'}`}>
                {d.label}
              </span>
              {!isTiny && (
                <span className={`max-w-full truncate leading-tight tabular-nums ${tone.sub} text-[11px]`}>
                  {metricLabel}
                </span>
              )}
              {!isCompact && (
                <span className="max-w-full truncate text-[11px] text-slate-300/80 tabular-nums">
                  {d.sublabel}
                </span>
              )}
            </div>
          );
        })}
      </div>
    </section>
  );
});
