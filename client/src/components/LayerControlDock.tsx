import { memo, useEffect, useState } from 'react';
import {
  AirplaneTilt,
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
  Planet,
  Fire,
  Pause,
  Play,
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
  aisStreamConfigured?: boolean;
  collapseSignal?: number;
  onMobileExpand?: () => void;
}

const LAYER_META: ReadonlyArray<{
  id: MapLayerId;
  label: string;
  dotColor: string;
  Icon: typeof AirplaneTilt;
}> = [
  { id: 'military', label: 'Máy bay Quân sự', dotColor: 'bg-cyan-400', Icon: AirplaneTilt },
  { id: 'vessels', label: 'Tàu biển AIS Live', dotColor: 'bg-emerald-400', Icon: Boat },
  { id: 'cyberThreats', label: 'Đe dọa Mạng C2/APT', dotColor: 'bg-fuchsia-400', Icon: ShieldWarning },
  { id: 'cyberArcs', label: 'Tuyến Tấn công Mạng', dotColor: 'bg-pink-400', Icon: ShareNetwork },
  { id: 'gpsOutages', label: 'Nhiễu GPS & Sự cố BGP', dotColor: 'bg-amber-300', Icon: Broadcast },
  { id: 'earthquakes', label: 'Động đất USGS', dotColor: 'bg-rose-500', Icon: Pulse },
  { id: 'natural', label: 'Thiên tai & Điểm nhiệt', dotColor: 'bg-amber-400', Icon: Fire },
  { id: 'geopolitics', label: 'Điểm nóng GDELT', dotColor: 'bg-orange-500', Icon: Target },
  { id: 'militaryBases', label: 'Căn cứ QS & Vũ trụ', dotColor: 'bg-indigo-400', Icon: RocketLaunch },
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

const MILITARY_ROLE_LEGEND = [
  { label: 'Bomber', color: '#f43f5e' },
  { label: 'VIP / Cmd', color: '#facc15' },
  { label: 'AWACS', color: '#22d3ee' },
  { label: 'Recon/UAV', color: '#fb923c' },
  { label: 'Fighter', color: '#38bdf8' },
  { label: 'Vessel AIS', color: '#34d399' },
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
  radarFrames = [],
  radarFrameIndex = 0,
  radarPlaying = false,
  onToggleRadarPlay,
  onChangeRadarFrame,
  windyOpen = false,
  onToggleWindy,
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
          className="inline-flex min-h-10 items-center gap-1.5 rounded-md border border-slate-700/80 bg-[#090f1a]/95 px-3 py-1.5 text-xs font-semibold text-slate-200 shadow-xl backdrop-blur-md transition hover:border-cyan-500/40 hover:text-cyan-200"
        >
          <SlidersHorizontal size={15} className="text-cyan-400" />
          <span>
            Lớp bản đồ ({enabledCount}/{totalCount})
          </span>
          <CaretRight size={13} />
        </button>
      </div>
    );
  }

  return (
    <div className="perf-isolated-overlay pointer-events-auto min-h-0 w-[min(268px,calc(100vw-1.25rem))] overflow-y-auto overscroll-contain rounded-md border border-slate-800/95 bg-[#090f1a]/95 p-2.5 shadow-2xl backdrop-blur-md sm:w-[252px]">
      <div className="sticky -top-2.5 z-10 -mx-2.5 -mt-2.5 flex items-center justify-between border-b border-slate-800/90 bg-[#090f1a] px-2.5 pb-1.5 pt-2">
        <div className="flex items-center gap-1.5">
          <SlidersHorizontal size={14} className="text-cyan-400" />
          <span className="font-mono text-[11px] font-semibold tracking-wider text-slate-200">
            TACTICAL LAYERS
          </span>
        </div>
        <div className="flex items-center gap-1">
          <button
            type="button"
            onClick={() => onSetAllLayers(enabledCount < totalCount)}
            className="inline-flex min-h-9 items-center rounded px-2 py-0.5 font-mono text-[11px] text-slate-400 transition hover:bg-slate-800 hover:text-cyan-300 sm:min-h-0 sm:px-1.5"
          >
            {enabledCount < totalCount ? 'Tất cả' : 'Ẩn hết'}
          </button>
          <button
            type="button"
            onClick={() => setCollapsed(true)}
            aria-label="Thu gọn bảng lớp"
            className="inline-flex min-h-9 min-w-9 items-center justify-center rounded p-1 text-slate-400 transition hover:bg-slate-800 hover:text-slate-100 sm:min-h-0 sm:min-w-0"
          >
            <CaretLeft size={15} />
          </button>
        </div>
      </div>

      {onApplyPreset && (
        <div className="mt-2 grid grid-cols-4 gap-1 whitespace-nowrap border-b border-slate-800/80 pb-2 font-mono text-[11px] tracking-tight">
          <button
            type="button"
            onClick={() => onApplyPreset('clean')}
            title="Chế độ Tinh gọn (6 lớp cốt lõi — nhẹ & dễ quan sát)"
            className="min-h-9 rounded border border-emerald-500/40 bg-emerald-500/12 py-1 font-semibold text-emerald-200 transition hover:bg-emerald-500/25 sm:min-h-0"
          >
            Tinh gọn
          </button>
          <button
            type="button"
            onClick={() => onApplyPreset('cyber')}
            title="Chế độ An ninh mạng (C2/APT + Tuyến Tấn công + Cáp quang + AI DC)"
            className="min-h-9 rounded border border-fuchsia-500/40 bg-fuchsia-500/12 py-1 font-semibold text-fuchsia-200 transition hover:bg-fuchsia-500/25 sm:min-h-0"
          >
            Mạng
          </button>
          <button
            type="button"
            onClick={() => onApplyPreset('military')}
            title="Chế độ Quân sự & Biển (Máy bay + Tàu AIS + Căn cứ + Hạt nhân)"
            className="min-h-9 rounded border border-cyan-500/40 bg-cyan-500/12 py-1 font-semibold text-cyan-200 transition hover:bg-cyan-500/25 sm:min-h-0"
          >
            Quân sự
          </button>
          <button
            type="button"
            onClick={() => onApplyPreset('all')}
            title="Bật toàn bộ 14 lớp dữ liệu"
            className="min-h-9 rounded border border-slate-700 bg-slate-900 py-1 font-semibold text-slate-300 transition hover:border-slate-500 hover:text-slate-50 sm:min-h-0"
          >
            Tất cả
          </button>
        </div>
      )}

      <div className="mt-1.5 space-y-0.5">
        {LAYER_META.map(({ id, label, dotColor, Icon }) => {
          const active = activeLayers[id];
          const count = layerCounts[id];
          return (
            <button
              key={id}
              type="button"
              onClick={() => onToggleLayer(id)}
              className={`flex min-h-9 w-full items-center justify-between rounded px-2 py-1.5 text-left text-xs transition sm:min-h-0 ${
                active
                  ? 'bg-slate-800/75 text-slate-100'
                  : 'text-slate-400 hover:bg-slate-900/70 hover:text-slate-300'
              }`}
            >
              <span className="flex min-w-0 items-center gap-2">
                <span
                  className={`h-2 w-2 shrink-0 rounded-full transition ${
                    active ? dotColor : 'bg-slate-700'
                  }`}
                />
                <Icon size={14} className={active ? 'shrink-0 text-slate-300' : 'shrink-0 text-slate-500'} />
                <span className="truncate">{label}</span>
              </span>
              <span
                className={`ml-1.5 rounded px-1.5 py-0.2 font-mono text-[11px] tabular-nums ${
                  active ? 'bg-slate-900/90 text-slate-300' : 'text-slate-500'
                }`}
              >
                {id === 'weatherRadar' ? (weatherRadar ? 'LIVE' : '—') : count}
              </span>
            </button>
          );
        })}
      </div>

      {activeLayers.vessels &&
        (aisStreamConfigured ? (
          <div className="mt-1.5 flex items-center justify-between rounded border border-emerald-500/35 bg-emerald-950/35 px-2 py-1 font-mono text-[11px] text-emerald-300">
            <span>AISStream Biển Đông / Malacca</span>
            <span className="font-semibold text-emerald-200">LIVE WS</span>
          </div>
        ) : (
          <div className="mt-1.5 rounded border border-emerald-500/25 bg-emerald-950/30 px-2 py-1 font-mono text-[11px] text-emerald-300">
            Open AIS đang bật · Thêm <code className="text-emerald-200">AISSTREAM_API_KEY</code> vào{' '}
            <code className="text-emerald-200">.env</code> để mở thêm AIS Biển Đông/Hormuz.
          </div>
        ))}

      {activeLayers.weatherRadar && (
        <div className="mt-2 space-y-2 rounded border border-slate-800/80 bg-[#0d1524] px-2.5 py-2">
          <div>
            <div className="flex items-center justify-between font-mono text-[11px] text-slate-400">
              <span>ĐỘ ĐẬM RADAR MƯA</span>
              <span className="text-cyan-300 tabular-nums">{Math.round(radarOpacity * 100)}%</span>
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
              className="mt-1 h-1 w-full cursor-pointer accent-cyan-400"
            />
            <div className="mt-1.5 flex items-center justify-between gap-1 text-[10px] text-slate-400">
              <span className="inline-flex items-center gap-1">
                <span className="h-2 w-2 rounded-xs bg-sky-400" /> Nhỏ
              </span>
              <span className="inline-flex items-center gap-1">
                <span className="h-2 w-2 rounded-xs bg-yellow-400" /> Vừa
              </span>
              <span className="inline-flex items-center gap-1">
                <span className="h-2 w-2 rounded-xs bg-orange-500" /> To
              </span>
              <span className="inline-flex items-center gap-1">
                <span className="h-2 w-2 rounded-xs bg-red-500" /> Dông
              </span>
            </div>
          </div>

          {radarFrames.length > 1 && onChangeRadarFrame && onToggleRadarPlay && (
            <div className="border-t border-slate-800/80 pt-1.5">
              <div className="flex items-center justify-between gap-1 font-mono text-[11px]">
                <button
                  type="button"
                  onClick={onToggleRadarPlay}
                  className={`inline-flex items-center gap-1 rounded border px-1.5 py-0.5 font-semibold transition ${
                    radarPlaying
                      ? 'border-cyan-400/60 bg-cyan-500/25 text-cyan-100'
                      : 'border-slate-700 bg-slate-900 text-slate-200 hover:border-cyan-500/45'
                  }`}
                >
                  {radarPlaying ? <Pause size={10} weight="fill" /> : <Play size={10} weight="fill" />}
                  <span>{radarPlaying ? 'Tạm dừng' : 'Phát động'}</span>
                </button>
                <span className="text-slate-300 tabular-nums">
                  {weatherRadar
                    ? new Date(weatherRadar.frameTime * 1000).toLocaleTimeString('vi-VN', {
                        hour: '2-digit',
                        minute: '2-digit',
                      })
                    : ''}
                  {radarFrames[radarFrameIndex]?.isForecast ? (
                    <span className="ml-1 rounded bg-amber-500/20 px-1 py-0.1 text-[11px] font-bold text-amber-300">
                      DỰ BÁO
                    </span>
                  ) : null}
                </span>
              </div>
              <input
                id="dock-radar-frame"
                name="dockRadarFrame"
                type="range"
                aria-label="Chọn mốc thời gian radar mưa"
                min={0}
                max={Math.max(0, radarFrames.length - 1)}
                step={1}
                value={Math.min(radarFrameIndex, Math.max(0, radarFrames.length - 1))}
                onChange={(e) => onChangeRadarFrame(Number(e.target.value))}
                className="mt-1 h-1 w-full cursor-pointer accent-sky-400"
              />
            </div>
          )}

          {onToggleWindy && (
            <button
              type="button"
              onClick={onToggleWindy}
              className={`flex w-full items-center justify-center gap-1.5 rounded border py-1 font-mono text-[11px] font-semibold transition ${
                windyOpen
                  ? 'border-sky-400/65 bg-sky-500/25 text-sky-100'
                  : 'border-sky-500/35 bg-sky-500/12 text-sky-200 hover:bg-sky-500/22'
              }`}
            >
              <Wind size={12} weight="bold" />
              <span>{windyOpen ? 'Đóng Bản đồ Gió Windy' : 'Bản đồ Dòng Gió & Sóng Windy'}</span>
            </button>
          )}
        </div>
      )}

      {activeLayers.military && (
        <div className="mt-2 border-t border-slate-800/90 pt-2">
          <div className="font-mono text-[11px] uppercase tracking-wider text-slate-500">
            PHÂN NHÓM QUÂN SỰ &amp; HÀNG HẢI
          </div>
          <div className="mt-1 grid grid-cols-2 gap-x-2 gap-y-1">
            {MILITARY_ROLE_LEGEND.map((item) => (
              <div key={item.label} className="flex items-center gap-1.5 text-[11px] text-slate-300">
                <span className="h-2 w-2 rounded-sm" style={{ backgroundColor: item.color }} />
                <span className="truncate">{item.label}</span>
              </div>
            ))}
          </div>
        </div>
      )}
    </div>
  );
});
