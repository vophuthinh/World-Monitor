import { memo, useCallback, useMemo, useState } from 'react';
import {
  ArrowCounterClockwise,
  Flame,
  Lightning,
  Sliders,
  TrendDown,
  TrendUp,
  Warning,
} from '@phosphor-icons/react';
import type {
  InvestmentCompassReport,
  MarketSnapshot,
  NewsItem,
  PortWatchSnapshot,
  PredictionItem,
  VietnamEnvSnapshot,
  WorkstationSignalSnapshot,
} from '@shared/types';
import {
  WHAT_IF_CORRIDOR_OPTIONS,
  WHAT_IF_PRESETS,
  buildDefaultWhatIfInputs,
  findDefaultedBaselines,
  runWhatIfMacroStressSimulation,
  type WhatIfCorridorId,
  type WhatIfStressInputs,
} from '@shared/what-if-simulator';

export interface WhatIfStressSimulatorSectionProps {
  now?: number;
  markets: MarketSnapshot;
  baselineCompass?: InvestmentCompassReport | null;
  portWatch?: PortWatchSnapshot;
  vietnamEnv?: VietnamEnvSnapshot;
  news?: readonly NewsItem[];
  signalIntel?: WorkstationSignalSnapshot;
  predictions?: readonly PredictionItem[];
  onPickSymbol?: (symbol: string) => void;
  embedded?: boolean;
}

function formatSigned(val: number, decimals = 2, suffix = ''): string {
  const rounded = Number(val.toFixed(decimals));
  const clean = Object.is(rounded, -0) ? 0 : rounded;
  return `${clean > 0 ? '+' : ''}${clean.toFixed(decimals)}${suffix}`;
}

export const WhatIfStressSimulatorSection = memo(function WhatIfStressSimulatorSection({
  now,
  markets,
  baselineCompass,
  portWatch,
  vietnamEnv,
  news,
  signalIntel,
  predictions,
  onPickSymbol,
  embedded = false,
}: WhatIfStressSimulatorSectionProps) {
  const brentQuotePrice = markets.quotes.find((q) => q.symbol === 'Brent Crude')?.price;
  const wtiQuotePrice = markets.quotes.find((q) => q.symbol === 'WTI Crude')?.price;
  const usdVndQuotePrice = markets.quotes.find((q) => q.symbol === 'USD/VND')?.price;

  // Ignore 1.5s BTC/ETH/PAXG streaming price ticks so macro simulation never re-runs unnecessarily
  const defaults = useMemo(
    () => buildDefaultWhatIfInputs(markets),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [
      markets.updatedAt,
      markets.vnFuel,
      markets.vnMacroPulse,
      markets.vnSbvFxBand,
      brentQuotePrice,
      wtiQuotePrice,
      usdVndQuotePrice,
    ],
  );
  const [activePresetId, setActivePresetId] = useState<string>('baseline');
  const [customInputs, setCustomInputs] = useState<WhatIfStressInputs | null>(null);

  const effectiveInputs = customInputs ?? defaults;

  const applyPreset = useCallback(
    (presetId: string) => {
      setActivePresetId(presetId);
      if (presetId === 'baseline') {
        setCustomInputs(null);
        return;
      }
      const preset = WHAT_IF_PRESETS.find((p) => p.id === presetId);
      if (preset) {
        setCustomInputs(preset.apply(defaults));
      }
    },
    [defaults],
  );

  const updateInput = useCallback(
    <K extends keyof WhatIfStressInputs>(key: K, value: WhatIfStressInputs[K]) => {
      setActivePresetId('custom');
      setCustomInputs((prev) => ({ ...(prev ?? defaults), [key]: value }));
    },
    [defaults],
  );

  const sim = useMemo(
    () =>
      runWhatIfMacroStressSimulation(effectiveInputs, {
        now,
        markets,
        portWatch,
        vietnamEnv,
        news,
        signalIntel,
        predictions,
        ...(baselineCompass !== undefined
          ? { precomputedBaselineCompass: baselineCompass }
          : {}),
      }),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [
      effectiveInputs,
      now,
      markets.updatedAt,
      markets.vnFuel,
      markets.vnMacroPulse,
      markets.vnSbvFxBand,
      markets.fred,
      markets.macro,
      brentQuotePrice,
      wtiQuotePrice,
      usdVndQuotePrice,
      baselineCompass,
      portWatch,
      vietnamEnv,
      news,
      signalIntel,
      predictions,
    ],
  );

  const defaultedBaselines = findDefaultedBaselines(markets);
  const wrapperClass = embedded
    ? 'space-y-3'
    : 'rounded-lg border border-slate-800 bg-[#0a1220] p-3 space-y-3';

  return (
    <section className={wrapperClass} aria-label="Bàn giả lập cú sốc vĩ mô và hành lang hàng hải What-If">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-center gap-1.5">
          <Sliders size={15} weight="duotone" className="shrink-0 text-amber-400" aria-hidden="true" />
          <h3 className="font-mono text-xs font-bold tracking-wider text-slate-100">
            BÀN GIẢ LẬP CÚ SỐC WHAT-IF (STRESS-TEST VĨ MÔ &amp; EO BIỂN)
          </h3>
        </div>
        <div className="flex items-center gap-1.5 font-mono text-[11px]">
          {sim.isStressed && (
            <button
              type="button"
              onClick={() => applyPreset('baseline')}
              className="inline-flex items-center gap-1 rounded border border-cyan-500/45 bg-cyan-500/15 px-2 py-0.5 font-semibold text-cyan-200 transition hover:bg-cyan-500/25"
            >
              <ArrowCounterClockwise size={11} weight="bold" aria-hidden="true" />
              <span>Đặt lại thực tế</span>
            </button>
          )}
        </div>
      </div>

      {defaultedBaselines.length > 0 && (
        <p className="font-mono text-[11px] text-amber-300">
          Chưa có giá thị trường cho {defaultedBaselines.join(', ')}: đang dùng số giả định, không phải giá thật.
        </p>
      )}

      {/* Preset Scenario Bar */}
      <div className="flex flex-wrap gap-1.5 font-mono text-xs" role="group" aria-label="Kịch bản giả lập sẵn">
        {WHAT_IF_PRESETS.map((preset) => {
          const active = activePresetId === preset.id;
          return (
            <button
              key={preset.id}
              type="button"
              aria-pressed={active}
              title={preset.summary}
              onClick={() => applyPreset(preset.id)}
              className={`rounded border px-2 py-1 font-medium transition ${
                active
                  ? 'border-amber-500/60 bg-amber-500/20 text-amber-200'
                  : 'border-slate-800 bg-slate-900/75 text-slate-300 hover:border-slate-700 hover:text-slate-100'
              }`}
            >
              {preset.label}
            </button>
          );
        })}
      </div>

      {/* Shock Controls Grid */}
      <div className="grid grid-cols-1 gap-2.5 rounded-md border border-slate-800/90 bg-slate-900/55 p-2.5 sm:grid-cols-2">
        <label className="block space-y-1 font-mono text-xs">
          <div className="flex items-center justify-between text-slate-300">
            <span>Giá dầu Brent thế giới</span>
            <span className="font-bold text-amber-300 tabular-nums">
              ${effectiveInputs.brentPriceUsd}/bbl (Gốc ${sim.brentBaselineUsd})
            </span>
          </div>
          <input
            type="range"
            min={55}
            max={135}
            step={1}
            value={effectiveInputs.brentPriceUsd}
            onChange={(e) => updateInput('brentPriceUsd', Number(e.target.value))}
            className="w-full accent-amber-400"
          />
        </label>

        <label className="block space-y-1 font-mono text-xs">
          <div className="flex items-center justify-between text-slate-300">
            <span>Cú sốc Tỷ giá USD/VND</span>
            <span className="font-bold text-cyan-300 tabular-nums">
              {formatSigned(effectiveInputs.usdVndShiftPct, 1, '%')} ({sim.usdVndStressed.toLocaleString('vi-VN')}đ)
            </span>
          </div>
          <input
            type="range"
            min={-2.5}
            max={4.5}
            step={0.1}
            value={effectiveInputs.usdVndShiftPct}
            onChange={(e) => updateInput('usdVndShiftPct', Number(e.target.value))}
            className="w-full accent-cyan-400"
          />
        </label>

        <div className="space-y-1 font-mono text-xs">
          <div className="flex items-center justify-between gap-2 text-slate-300">
            <label htmlFor="whatif-corridor-select">Đứt gãy Hành lang Hàng hải</label>
            <span className="font-bold text-rose-300 tabular-nums">
              {effectiveInputs.corridorId === 'none' ? '0%' : `-${effectiveInputs.corridorDropPct}% tàu`}
            </span>
          </div>
          <div className="flex items-center gap-1.5">
            <select
              id="whatif-corridor-select"
              value={effectiveInputs.corridorId}
              onChange={(e) => {
                const nextId = e.target.value as WhatIfCorridorId;
                setActivePresetId('custom');
                setCustomInputs((prev) => {
                  const base = prev ?? defaults;
                  return {
                    ...base,
                    corridorId: nextId,
                    corridorDropPct: nextId === 'none' ? 0 : Math.max(25, base.corridorDropPct || 40),
                  };
                });
              }}
              className="rounded border border-slate-700 bg-slate-950 px-1.5 py-1 text-xs text-slate-200"
            >
              {WHAT_IF_CORRIDOR_OPTIONS.map((opt) => (
                <option key={opt.id} value={opt.id}>
                  {opt.label}
                </option>
              ))}
            </select>
            <input
              type="range"
              aria-label="Mức sụt giảm lưu lượng tàu qua eo biển"
              min={0}
              max={80}
              step={5}
              disabled={effectiveInputs.corridorId === 'none'}
              value={effectiveInputs.corridorId === 'none' ? 0 : effectiveInputs.corridorDropPct}
              onChange={(e) => updateInput('corridorDropPct', Number(e.target.value))}
              className="flex-1 accent-rose-400 disabled:opacity-40"
            />
          </div>
        </div>

        <div className="space-y-1 font-mono text-xs">
          <div className="flex items-center justify-between text-slate-300">
            <label htmlFor="whatif-rate-range">Cú sốc Lãi suất (Fed / Liên NH)</label>
            <span className="font-bold text-indigo-300 tabular-nums">
              {effectiveInputs.rateDeltaBps > 0 ? '+' : ''}
              {effectiveInputs.rateDeltaBps} bps
            </span>
          </div>
          <div className="flex items-center gap-2">
            <input
              id="whatif-rate-range"
              type="range"
              min={-100}
              max={150}
              step={5}
              value={effectiveInputs.rateDeltaBps}
              onChange={(e) => updateInput('rateDeltaBps', Number(e.target.value))}
              className="flex-1 accent-indigo-400"
            />
            <button
              type="button"
              aria-pressed={effectiveInputs.evnNorthDrought}
              onClick={() => updateInput('evnNorthDrought', !effectiveInputs.evnNorthDrought)}
              title="Giả lập hồ thủy điện miền Bắc về sát mực nước chết (<20%)"
              className={`inline-flex shrink-0 items-center gap-1 rounded border px-1.5 py-0.5 text-[11px] font-semibold transition ${
                effectiveInputs.evnNorthDrought
                  ? 'border-amber-500/60 bg-amber-500/20 text-amber-200'
                  : 'border-slate-700 bg-slate-950 text-slate-400 hover:text-slate-200'
              }`}
            >
              <Lightning size={11} weight="fill" aria-hidden="true" />
              <span>Hạn thủy điện</span>
            </button>
          </div>
        </div>
      </div>

      {/* 4-Card Output Impact Strip */}
      <div className="grid grid-cols-2 gap-2 font-mono lg:grid-cols-4">
        <div className="rounded-md border border-slate-800 bg-slate-950/75 p-2">
          <div className="flex items-center gap-1 text-[11px] text-slate-400">
            <Flame size={12} className="text-amber-400" aria-hidden="true" />
            <span>Xăng RON 95 dự phóng</span>
          </div>
          <div className="mt-0.5 text-sm font-bold text-slate-100 tabular-nums">
            {sim.ron95StressedVnd.toLocaleString('vi-VN')} đ/l
          </div>
          <div
            className={`text-[11px] font-semibold tabular-nums ${
              sim.ron95DeltaVnd > 0
                ? 'text-rose-300'
                : sim.ron95DeltaVnd < 0
                  ? 'text-emerald-300'
                  : 'text-slate-400'
            }`}
          >
            {sim.ron95DeltaVnd === 0
              ? 'Không đổi vs hiện tại'
              : `${sim.ron95DeltaVnd > 0 ? '+' : ''}${sim.ron95DeltaVnd.toLocaleString('vi-VN')} đ/lít`}
          </div>
        </div>

        <div className="rounded-md border border-slate-800 bg-slate-950/75 p-2">
          <div className="text-[11px] text-slate-400">CPI Tháng tới &amp; P(&gt;4.5%)</div>
          <div className="mt-0.5 text-sm font-bold text-slate-100 tabular-nums">
            {sim.cpiStressedPct !== undefined ? `${sim.cpiStressedPct.toFixed(2)}%` : '—'}
          </div>
          <div
            className={`text-[11px] font-semibold tabular-nums ${
              sim.cpiDeltaPp > 0.05
                ? 'text-rose-300'
                : sim.cpiDeltaPp < -0.05
                  ? 'text-emerald-300'
                  : 'text-slate-400'
            }`}
          >
            Δ {formatSigned(sim.cpiDeltaPp, 2, ' đ%')}
            {sim.cpiProbAboveTargetStressedPct !== undefined
              ? ` · P(>4.5%): ${sim.cpiProbAboveTargetStressedPct.toFixed(1)}%`
              : ''}
          </div>
        </div>

        <div className="rounded-md border border-slate-800 bg-slate-950/75 p-2">
          <div className="text-[11px] text-slate-400">GDP Quý &amp; XNK Cảng</div>
          <div className="mt-0.5 text-sm font-bold text-slate-100 tabular-nums">
            {sim.gdpStressedPct !== undefined ? `${sim.gdpStressedPct.toFixed(2)}%` : '—'}
          </div>
          <div
            className={`text-[11px] font-semibold tabular-nums ${
              sim.gdpDeltaPp < -0.05
                ? 'text-rose-300'
                : sim.gdpDeltaPp > 0.05
                  ? 'text-emerald-300'
                  : 'text-slate-400'
            }`}
          >
            Δ {formatSigned(sim.gdpDeltaPp, 2, ' đ%')}
            {sim.exportMomentumStressedPct !== undefined
              ? ` · XNK ${formatSigned(sim.exportMomentumStressedPct, 1, '%')}`
              : ''}
          </div>
        </div>

        <div className="rounded-md border border-slate-800 bg-slate-950/75 p-2">
          <div className="text-[11px] text-slate-400">La bàn Rủi ro &amp; Trần NHNN</div>
          <div className="mt-0.5 text-sm font-bold text-slate-100 tabular-nums">
            {sim.compassScoreStressed !== undefined ? `${sim.compassScoreStressed}/100` : '—'}
            {sim.compassScoreDelta !== undefined && sim.compassScoreDelta !== 0 && (
              <span
                className={`ml-1 text-xs ${
                  sim.compassScoreDelta > 0 ? 'text-emerald-300' : 'text-rose-300'
                }`}
              >
                ({sim.compassScoreDelta > 0 ? '+' : ''}
                {sim.compassScoreDelta})
              </span>
            )}
          </div>
          <div className="truncate text-[11px] text-slate-300 tabular-nums">
            {sim.sbvBandUtilizationStressedPct !== undefined
              ? `Biên +5% NHNN: ${sim.sbvBandUtilizationStressedPct.toFixed(0)}%`
              : sim.compassStanceLabelStressed ?? 'Ổn định'}
          </div>
        </div>
      </div>

      {sim.sbvBandUtilizationStressedPct !== undefined && sim.sbvBandUtilizationStressedPct >= 85 && (
        <div
          role="status"
          className="flex items-start gap-1.5 rounded border border-rose-500/50 bg-rose-950/40 px-2.5 py-1.5 font-mono text-xs text-rose-200"
        >
          <Warning size={14} weight="fill" className="mt-0.5 shrink-0 text-rose-400" aria-hidden="true" />
          <span>
            Tỷ giá giả lập ({sim.usdVndStressed.toLocaleString('vi-VN')}đ) đã ăn hết{' '}
            <strong>{sim.sbvBandUtilizationStressedPct.toFixed(1)}%</strong> biên độ trần +5% NHNN
            {sim.sbvCeilingVnd ? ` (trần ${sim.sbvCeilingVnd.toLocaleString('vi-VN')}đ)` : ''} — ngưỡng kích hoạt phát hành tín phiếu hút VND hoặc bán ngoại tệ can thiệp.
          </span>
        </div>
      )}

      {/* Beneficiaries vs Vulnerable Sectors & Clickable VN Tickers */}
      <div className="grid grid-cols-1 gap-2.5 md:grid-cols-2">
        <div className="rounded-md border border-emerald-500/30 bg-emerald-950/15 p-2.5">
          <div className="mb-1.5 flex items-center gap-1 font-mono text-xs font-bold text-emerald-300">
            <TrendUp size={13} weight="bold" aria-hidden="true" />
            <span>NHÓM HƯỞNG LỢI / PHÒNG THỦ TỐT</span>
          </div>
          <div className="space-y-2">
            {sim.beneficiaries.map((grp) => (
              <div key={grp.sectorLabel} className="space-y-1">
                <div className="text-xs font-semibold text-slate-100">{grp.sectorLabel}</div>
                <p className="text-[11px] leading-snug text-slate-400">{grp.rationale}</p>
                <div className="flex flex-wrap gap-1 pt-0.5">
                  {grp.tickers.map((sym) =>
                    onPickSymbol ? (
                      <button
                        key={sym}
                        type="button"
                        onClick={() => onPickSymbol(sym)}
                        className="rounded border border-emerald-500/45 bg-emerald-500/15 px-1.5 py-0.5 font-mono text-[11px] font-bold text-emerald-200 transition hover:bg-emerald-500/30"
                      >
                        {sym}
                      </button>
                    ) : (
                      <span
                        key={sym}
                        className="rounded border border-emerald-500/35 bg-emerald-500/10 px-1.5 py-0.5 font-mono text-[11px] font-semibold text-emerald-200"
                      >
                        {sym}
                      </span>
                    ),
                  )}
                </div>
              </div>
            ))}
          </div>
        </div>

        <div className="rounded-md border border-rose-500/30 bg-rose-950/15 p-2.5">
          <div className="mb-1.5 flex items-center gap-1 font-mono text-xs font-bold text-rose-300">
            <TrendDown size={13} weight="bold" aria-hidden="true" />
            <span>NHÓM CHỊU ÁP LỰC BIÊN LỢI NHUẬN / VỐN</span>
          </div>
          <div className="space-y-2">
            {sim.vulnerable.map((grp) => (
              <div key={grp.sectorLabel} className="space-y-1">
                <div className="text-xs font-semibold text-slate-100">{grp.sectorLabel}</div>
                <p className="text-[11px] leading-snug text-slate-400">{grp.rationale}</p>
                <div className="flex flex-wrap gap-1 pt-0.5">
                  {grp.tickers.map((sym) =>
                    onPickSymbol ? (
                      <button
                        key={sym}
                        type="button"
                        onClick={() => onPickSymbol(sym)}
                        className="rounded border border-rose-500/45 bg-rose-500/15 px-1.5 py-0.5 font-mono text-[11px] font-bold text-rose-200 transition hover:bg-rose-500/30"
                      >
                        {sym}
                      </button>
                    ) : (
                      <span
                        key={sym}
                        className="rounded border border-rose-500/35 bg-rose-500/10 px-1.5 py-0.5 font-mono text-[11px] font-semibold text-rose-200"
                      >
                        {sym}
                      </span>
                    ),
                  )}
                </div>
              </div>
            ))}
          </div>
        </div>
      </div>
    </section>
  );
});
