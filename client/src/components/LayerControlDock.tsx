import { memo, useEffect, useState } from 'react';
import {
  Anchor,
  Atom,
  Bank,
  Boat,
  Broadcast,
  CaretLeft,
  CaretRight,
  CloudRain,
  Cpu,
  Hurricane,
  MoonStars,
  Planet,
  Fire,
  Pulse,
  RocketLaunch,
  ShareNetwork,
  ShieldWarning,
  SlidersHorizontal,
  Target,
  Wind,
} from '@phosphor-icons/react';
import type { MapLayerId, WeatherRadarFrame, WeatherRadarSnapshot } from '@shared/types';
import type { LayerPresetId } from '../hooks/useMonitorData';

interface LayerControlDockProps {
  activeLayers: Record<MapLayerId, boolean>;
  layerCounts: Record<MapLayerId, number>;
  onToggleLayer: (id: MapLayerId) => void;
  onSetAllLayers: (enabled: boolean) => void;
  onApplyPreset?: (preset: LayerPresetId) => void;
  radarOpacity: number;
  onChangeRadarOpacity: (val: number) => void;
  weatherRadar: WeatherRadarSnapshot | null;
  radarFrames?: WeatherRadarFrame[];
  radarFrameIndex?: number;
  radarPlaying?: boolean;
  onToggleRadarPlay?: () => void;
  onChangeRadarFrame?: (idx: number) => void;
  windyOpen?: boolean;
  onToggleWindy?: () => void;
  showWindParticles?: boolean;
  onToggleWindParticles?: () => void;
  showNightLights?: boolean;
  onToggleNightLights?: () => void;
  aisStreamConfigured?: boolean;
  collapseSignal?: number;
  onMobileExpand?: () => void;
}

const LAYER_META: ReadonlyArray<{
  id: MapLayerId;
  label: string;
  dotColor: string;
  Icon: typeof Boat;
}> = [
  { id: 'vessels', label: 'Tàu hàng & Dầu AIS', dotColor: 'bg-emerald-400', Icon: Boat },
  { id: 'cyberThreats', label: 'Đe dọa Mạng C2/APT', dotColor: 'bg-fuchsia-400', Icon: ShieldWarning },
  { id: 'cyberArcs', label: 'Tuyến Tấn công Mạng', dotColor: 'bg-pink-400', Icon: ShareNetwork },
  { id: 'gpsOutages', label: 'Nhiễu GPS & Sự cố BGP', dotColor: 'bg-amber-300', Icon: Broadcast },
  { id: 'earthquakes', label: 'Động đất USGS', dotColor: 'bg-rose-500', Icon: Pulse },
  { id: 'natural', label: 'Thiên tai & Điểm nhiệt', dotColor: 'bg-amber-400', Icon: Fire },
  { id: 'geopolitics', label: 'Điểm nóng GDELT', dotColor: 'bg-orange-500', Icon: Target },
  { id: 'aiDatacenters', label: 'AI DC · Fab · Đất hiếm', dotColor: 'bg-violet-400', Icon: Cpu },
  { id: 'chokepoints', label: 'Eo biển Chiến lược', dotColor: 'bg-sky-400', Icon: Anchor },
  { id: 'nuclear', label: 'Cơ sở Hạt nhân', dotColor: 'bg-yellow-400', Icon: Atom },
  { id: 'financeCenters', label: 'Sàn & Ngân hàng TW', dotColor: 'bg-emerald-400', Icon: Bank },
  { id: 'cables', label: 'Cáp quang Biển', dotColor: 'bg-teal-400', Icon: ShareNetwork },
  { id: 'weatherRadar', label: 'Radar Mưa/Bão', dotColor: 'bg-blue-400', Icon: CloudRain },
  { id: 'cyclones', label: 'Bão & Áp thấp (JTWC)', dotColor: 'bg-red-400', Icon: Hurricane },
  { id: 'satellite', label: 'Mây Hồng ngoại Himawari', dotColor: 'bg-slate-300', Icon: Planet },
  { id: 'orbits', label: 'Quỹ đạo Vệ tinh (SGP4)', dotColor: 'bg-yellow-300', Icon: RocketLaunch },
];

const VESSEL_ROLE_LEGEND = [
  { label: 'Tàu Hàng / Container', color: '#34d399' },
  { label: 'Tàu Dầu / LNG', color: '#f59e0b' },
  { label: 'Tàu Hàng hải AIS', color: '#38bdf8' },
];

export const LayerControlDock = memo(function LayerControlDock({
  activeLayers,
  layerCounts,
  onToggleLayer,
  onSetAllLayers,
  onApplyPreset,
  radarOpacity,
  onChangeRadarOpacity,
  weatherRadar,
  windyOpen = false,
  onToggleWindy,
  showWindParticles = false,
  onToggleWindParticles,
  showNightLights = false,
  onToggleNightLights,
  aisStreamConfigured,
  collapseSignal = 0,
  onMobileExpand,
}: LayerControlDockProps) {
  // Start collapsed below Tailwind `lg` so the dock does not cover half of a phone map.
  const [collapsed, setCollapsed] = useState(
    () => typeof window !== 'undefined' && typeof window.matchMedia === 'function'
      ? !window.matchMedia('(min-width: 1024px)').matches
      : false,
  );

  useEffect(() => {
    if (collapseSignal > 0) {
      setCollapsed(true);
    }
  }, [collapseSignal]);

  const totalCount = LAYER_META.length;
  const enabledCount = Object.values(activeLayers).filter(Boolean).length;

  if (collapsed) {
    return (
      <div className="pointer-events-auto">
        <button
          type="button"
          onClick={() => {
            onMobileExpand?.();
            setCollapsed(false);
          }}
          className="inline-flex min-h-9 items-center gap-1.5 rounded-lg border border-slate-800 bg-[#0a1220]/95 px-3 py-1.5 text-xs font-semibold text-slate-200 shadow-lg backdrop-blur-md transition hover:border-cyan-500/45 hover:text-cyan-200"
        >
          <SlidersHorizontal size={14} className="text-cyan-400" />
          <span>
            Lớp bản đồ ({enabledCount}/{totalCount})
          </span>
          <CaretRight size={13} />
        </button>
      </div>
    );
  }

  return (
    <div className="perf-isolated-overlay pointer-events-auto flex max-h-full min-h-0 w-[min(256px,calc(100vw-1.25rem))] flex-col overflow-hidden rounded-lg border border-slate-800 bg-[#0a1220]/96 shadow-xl backdrop-blur-md sm:w-[244px]">
      <div className="flex shrink-0 items-center justify-between border-b border-slate-800 px-2.5 py-2">
        <div className="flex items-center gap-1.5">
          <SlidersHorizontal size={14} className="text-cyan-400" />
          <span className="text-xs font-semibold text-slate-100">
            Lớp bản đồ
          </span>
          <span className="font-mono text-[11px] text-slate-400 tabular-nums">
            ({enabledCount}/{totalCount})
          </span>
        </div>
        <div className="flex items-center gap-1">
          <button
            type="button"
            onClick={() => onSetAllLayers(enabledCount < totalCount)}
            className="inline-flex min-h-7 items-center rounded px-1.5 py-0.5 text-[11px] font-medium text-slate-400 transition hover:bg-slate-800/80 hover:text-cyan-200 sm:min-h-0"
          >
            {enabledCount < totalCount ? 'Bật hết' : 'Ẩn hết'}
          </button>
          <button
            type="button"
            onClick={() => setCollapsed(true)}
            aria-label="Thu gọn bảng lớp"
            className="inline-flex min-h-7 min-w-7 items-center justify-center rounded p-1 text-slate-400 transition hover:bg-slate-800/80 hover:text-slate-100 sm:min-h-0 sm:min-w-0"
          >
            <CaretLeft size={14} />
          </button>
        </div>
      </div>

      {onApplyPreset && (
        <div className="grid shrink-0 grid-cols-4 gap-1 border-b border-slate-800/80 px-2.5 py-1.5 text-[11px]">
          {(
            [
              { id: 'clean', label: 'Tinh gọn', title: 'Chế độ Tinh gọn (6 lớp cốt lõi)' },
              { id: 'cyber', label: 'Mạng', title: 'Chế độ An ninh mạng (C2/APT + Tuyến tấn công + Cáp quang)' },
              { id: 'maritime', label: 'Hàng hải', title: 'Chế độ Hàng hải & Thương mại (AIS + Eo biển + Radar)' },
              { id: 'all', label: 'Đầy đủ', title: 'Bật toàn bộ lớp dữ liệu' },
            ] as const
          ).map((p) => (
            <button
              key={p.id}
              type="button"
              onClick={() => onApplyPreset(p.id)}
              title={p.title}
              className="min-h-7 rounded border border-slate-800 bg-slate-900/75 py-0.5 font-medium text-slate-300 transition hover:border-cyan-500/45 hover:bg-cyan-500/12 hover:text-cyan-200 sm:min-h-0"
            >
              {p.label}
            </button>
          ))}
        </div>
      )}

      <div className="min-h-0 flex-1 overflow-y-auto overscroll-contain p-2">
        <div className="space-y-0.5">
          {LAYER_META.map(({ id, label, dotColor, Icon }) => {
            const active = activeLayers[id];
            const count = layerCounts[id];
            return (
              <button
                key={id}
                type="button"
                onClick={() => onToggleLayer(id)}
                className={`flex min-h-8 w-full items-center justify-between rounded-md px-2 py-1 text-left text-xs transition sm:min-h-0 ${
                  active
                    ? 'bg-slate-900/85 font-medium text-slate-100'
                    : 'text-slate-400 hover:bg-slate-900/50 hover:text-slate-200'
                }`}
              >
                <span className="flex min-w-0 items-center gap-2">
                  <span
                    className={`h-2 w-2 shrink-0 rounded-full transition ${
                      active ? dotColor : 'bg-slate-700'
                    }`}
                  />
                  <Icon size={13} className={active ? 'shrink-0 text-slate-300' : 'shrink-0 text-slate-500'} />
                  <span className="truncate">{label}</span>
                </span>
                <span
                  className={`ml-1.5 rounded px-1.5 py-0.1 font-mono text-[11px] tabular-nums ${
                    active ? 'bg-[#0a1220] text-slate-200' : 'text-slate-500'
                  }`}
                >
                  {id === 'weatherRadar' ? (weatherRadar ? 'LIVE' : '-') : count}
                </span>
              </button>
            );
          })}
        </div>

        {(onToggleWindParticles || onToggleNightLights) && (
          <div className="mt-1.5 space-y-0.5 border-t border-slate-800/80 pt-1.5">
            {onToggleWindParticles && (
              <button
                type="button"
                aria-pressed={showWindParticles}
                onClick={onToggleWindParticles}
                className={`flex min-h-8 w-full items-center justify-between rounded-md px-2 py-1 text-left text-xs transition sm:min-h-0 ${
                  showWindParticles
                    ? 'bg-slate-900/85 font-medium text-slate-100'
                    : 'text-slate-400 hover:bg-slate-900/50 hover:text-slate-200'
                }`}
              >
                <span className="flex min-w-0 items-center gap-2">
                  <span
                    className={`h-2 w-2 shrink-0 rounded-full transition ${
                      showWindParticles ? 'bg-cyan-400' : 'bg-slate-700'
                    }`}
                  />
                  <Wind size={13} className={showWindParticles ? 'shrink-0 text-cyan-300' : 'shrink-0 text-slate-500'} />
                  <span className="truncate">Hạt gió Biển Đông (Live)</span>
                </span>
                <span
                  className={`ml-1.5 rounded px-1.5 py-0.1 font-mono text-[10px] ${
                    showWindParticles ? 'bg-cyan-500/20 text-cyan-200' : 'text-slate-500'
                  }`}
                >
                  {showWindParticles ? 'ON' : 'OFF'}
                </span>
              </button>
            )}
            {onToggleNightLights && (
              <button
                type="button"
                aria-pressed={showNightLights}
                onClick={onToggleNightLights}
                className={`flex min-h-8 w-full items-center justify-between rounded-md px-2 py-1 text-left text-xs transition sm:min-h-0 ${
                  showNightLights
                    ? 'bg-slate-900/85 font-medium text-slate-100'
                    : 'text-slate-400 hover:bg-slate-900/50 hover:text-slate-200'
                }`}
              >
                <span className="flex min-w-0 items-center gap-2">
                  <span
                    className={`h-2 w-2 shrink-0 rounded-full transition ${
                      showNightLights ? 'bg-amber-300' : 'bg-slate-700'
                    }`}
                  />
                  <MoonStars size={13} className={showNightLights ? 'shrink-0 text-amber-300' : 'shrink-0 text-slate-500'} />
                  <span className="truncate">Ánh sáng Đêm NASA VIIRS</span>
                </span>
                <span
                  className={`ml-1.5 rounded px-1.5 py-0.1 font-mono text-[10px] ${
                    showNightLights ? 'bg-amber-500/20 text-amber-200' : 'text-slate-500'
                  }`}
                >
                  {showNightLights ? 'GIBS' : 'OFF'}
                </span>
              </button>
            )}
          </div>
        )}

        {activeLayers.vessels &&
          (aisStreamConfigured ? (
            <div className="mt-2 flex items-center justify-between rounded-md border border-emerald-500/35 bg-emerald-950/30 px-2 py-1 font-mono text-[11px] text-emerald-300">
              <span>AISStream Biển Đông</span>
              <span className="font-semibold text-emerald-200">LIVE</span>
            </div>
          ) : (
            <div className="mt-2 rounded-md border border-slate-800 bg-slate-900/70 px-2 py-1.5 text-[11px] text-slate-300">
              Open AIS đang bật · Thêm <code className="text-cyan-300">AISSTREAM_API_KEY</code> vào{' '}
              <code className="text-cyan-300">.env</code> để mở rộng AIS Biển Đông.
            </div>
          ))}

        {activeLayers.weatherRadar && (
          <div className="mt-2 space-y-1.5 rounded-md border border-slate-800 bg-slate-900/70 px-2.5 py-2">
            <div className="flex items-center justify-between font-mono text-[11px] text-slate-400">
              <span>Độ đậm radar mưa</span>
              <span className="font-semibold text-cyan-300 tabular-nums">{Math.round(radarOpacity * 100)}%</span>
            </div>
            <input
              id="dock-radar-opacity"
              name="radarOpacity"
              type="range"
              aria-label="Độ đậm lớp radar mưa"
              min={0.15}
              max={0.9}
              step={0.05}
              value={radarOpacity}
              onChange={(e) => onChangeRadarOpacity(Number(e.target.value))}
              className="h-1 w-full cursor-pointer accent-cyan-400"
            />
            {onToggleWindy && (
              <button
                type="button"
                onClick={onToggleWindy}
                className={`mt-1 flex w-full items-center justify-center gap-1.5 rounded border py-1 text-[11px] font-semibold transition ${
                  windyOpen
                    ? 'border-cyan-500/55 bg-cyan-500/20 text-cyan-200'
                    : 'border-slate-700 bg-[#0a1220] text-slate-200 hover:border-cyan-500/45 hover:text-cyan-200'
                }`}
              >
                <Wind size={12} weight="bold" />
                <span>{windyOpen ? 'Đóng bản đồ gió Windy' : 'Bản đồ dòng gió Windy'}</span>
              </button>
            )}
          </div>
        )}

        {activeLayers.vessels && (
          <div className="mt-2 border-t border-slate-800/80 pt-2">
            <div className="text-[11px] font-medium text-slate-400">
              Phân nhóm tàu thương mại
            </div>
            <div className="mt-1 grid grid-cols-2 gap-x-2 gap-y-1">
              {VESSEL_ROLE_LEGEND.map((item) => (
                <div key={item.label} className="flex items-center gap-1.5 text-[11px] text-slate-300">
                  <span className="h-2 w-2 shrink-0 rounded-xs" style={{ backgroundColor: item.color }} />
                  <span className="truncate">{item.label}</span>
                </div>
              ))}
            </div>
          </div>
        )}
      </div>
    </div>
  );
});
