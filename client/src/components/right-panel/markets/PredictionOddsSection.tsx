import { ChartBar } from '@phosphor-icons/react';
import { PredictionRow } from '../PredictionRow';
import type { PredictionItem } from '@shared/types';

export function PredictionOddsSection({ topMacroGeopoliticsPredictions, translateVi }: {
  topMacroGeopoliticsPredictions: PredictionItem[];
  translateVi: boolean;
}) {
  if (!(topMacroGeopoliticsPredictions.length > 0)) return null;
  return (
    <section>
      <div className="flex items-center justify-between gap-2">
        <h2 className="flex items-center gap-1.5 text-[17px] font-semibold text-slate-100">
          <ChartBar size={14} weight="duotone" className="shrink-0 text-cyan-400" />
          <span>Thị trường đang kỳ vọng gì</span>
        </h2>
        <span className="font-mono text-xs text-slate-400">Polymarket</span>
      </div>
      <p className="mt-0.5 text-xs text-slate-400">
        Xác suất quy đổi từ giá hợp đồng trên Polymarket, không phải dự báo do hệ thống tự xây.
      </p>

      <div className="mt-2 divide-y divide-slate-800/80 overflow-hidden rounded-md border border-slate-800 bg-slate-900/65">
        {topMacroGeopoliticsPredictions.map((item) => (
          <PredictionRow key={item.id} item={item} translateVi={translateVi} />
        ))}
      </div>
    </section>
  );
}
