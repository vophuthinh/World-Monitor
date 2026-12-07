import { useState } from 'react';
import {
  ArrowsClockwise,
  CaretDown,
  CaretUp,
  CloudRain,
  Crosshair,
  Drop,
  MapPin,
  Pause,
  Play,
  Waves,
  Wind,
  X,
} from '@phosphor-icons/react';
import type { SpotWeatherResult, WeatherRadarFrame, WeatherRadarSnapshot } from '@shared/types';
import { WeatherConditionIcon } from './ui/TacticalIcons';

export const RADAR_INTENSITY_LEGEND = [
  { label: 'Mưa nhỏ', rate: '<2.5 mm/h', color: '#38bdf8' },
  { label: 'Mưa vừa', rate: '2.5-10 mm/h', color: '#eab308' },
  { label: 'Mưa to', rate: '10-35 mm/h', color: '#f97316' },
  { label: 'Mưa rất to · Dông', rate: '>35 mm/h', color: '#ef4444' },
] as const;

interface WeatherMapHudProps {
  weatherRadar: WeatherRadarSnapshot | null;
  radarFrames: WeatherRadarFrame[];
  radarFrameIndex: number;
  radarPlaying: boolean;
  onToggleRadarPlay: () => void;
  onChangeRadarFrame: (idx: number) => void;
  showWeatherStations: boolean;
  onToggleWeatherStations: () => void;
  spotProbeEnabled: boolean;
  onToggleSpotProbe: () => void;
}

export function WeatherMapHud({
  weatherRadar,
  radarFrames,
  radarFrameIndex,
  radarPlaying,
  onToggleRadarPlay,
  onChangeRadarFrame,
  showWeatherStations,
  onToggleWeatherStations,
  spotProbeEnabled,
  onToggleSpotProbe,
}: WeatherMapHudProps) {
  // Start compact on mobile (< 1024px) so the radar HUD never eats 210px of vertical map space or blocks MapLibre zoom controls
  const [compact, setCompact] = useState(
    () =>
      typeof window !== 'undefined' && typeof window.matchMedia === 'function'
        ? !window.matchMedia('(min-width: 1024px)').matches
        : false,
  );
  const currentFrame = radarFrames[radarFrameIndex];
  const frameTimeLabel = weatherRadar
    ? new Date(weatherRadar.frameTime * 1000).toLocaleTimeString('vi-VN', {
        hour: '2-digit',
        minute: '2-digit',
      })
    : null;

  if (compact) {
    return (
      <div className="pointer-events-auto">
        <button
          type="button"
          onClick={() => setCompact(false)}
          className="inline-flex min-h-10 items-center gap-1.5 rounded-lg border border-slate-800 bg-[#0a1220]/95 px-3 py-1.5 text-xs font-semibold text-slate-200 shadow-lg backdrop-blur-md transition hover:border-cyan-500/45 hover:text-cyan-200 sm:min-h-9"
        >
          <CloudRain size={15} weight="fill" className="text-cyan-400" />
          <span>Thang mưa Radar{frameTimeLabel ? ` · ${frameTimeLabel}` : ''}</span>
          {currentFrame?.masked && <span className="hidden text-amber-300 sm:inline">· Đang che vùng radar lỗi</span>}
          <CaretUp size={13} />
        </button>
      </div>
    );
  }

  return (
    <div
      role="region"
      aria-label="Chú giải và điều khiển Radar thời tiết"
      className="perf-isolated-overlay pointer-events-auto relative w-full max-w-[560px] rounded-lg border border-slate-800 bg-[#0a1220]/96 px-3 py-2 shadow-xl backdrop-blur-md sm:w-[min(560px,calc(100vw-24px))]"
    >
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-center gap-1.5">
          <CloudRain size={14} weight="fill" className="text-cyan-400" />
          <span className="text-xs font-semibold text-slate-100">
            Cường độ mưa Radar
          </span>
          {frameTimeLabel && (
            <span className="rounded border border-slate-800 bg-slate-900/80 px-1.5 py-0.5 font-mono text-[11px] text-cyan-300 tabular-nums">
              {currentFrame?.isForecast ? `Dự báo ${frameTimeLabel}` : `Quét ${frameTimeLabel}`}
            </span>
          )}
        </div>

        <div className="flex flex-wrap items-center gap-1">
          {radarFrames.length > 1 && (
            <button
              type="button"
              onClick={onToggleRadarPlay}
              className={`inline-flex min-h-9 items-center gap-1 rounded border px-2 py-0.5 text-[11px] font-medium transition sm:min-h-0 sm:px-1.5 ${
                radarPlaying
                  ? 'border-cyan-500/50 bg-cyan-500/15 text-cyan-200'
                  : 'border-slate-800 bg-slate-900/75 text-slate-300 hover:border-cyan-500/45 hover:text-cyan-200'
              }`}
            >
              {radarPlaying ? <Pause size={10} weight="fill" /> : <Play size={10} weight="fill" />}
              <span>{radarPlaying ? 'Dừng' : 'Chạy mưa'}</span>
            </button>
          )}
          <button
            type="button"
            onClick={onToggleWeatherStations}
            aria-pressed={showWeatherStations}
            title="Hiện/ẩn nhãn nhiệt độ, mưa & sóng biển của 15 trạm trực tiếp trên bản đồ"
            className={`inline-flex min-h-9 items-center gap-1 rounded border px-2 py-0.5 text-[11px] font-medium transition sm:min-h-0 sm:px-1.5 ${
              showWeatherStations
                ? 'border-cyan-500/50 bg-cyan-500/15 text-cyan-200'
                : 'border-slate-800 bg-slate-900/75 text-slate-400 hover:text-slate-200'
            }`}
          >
            <MapPin size={11} weight="fill" />
            <span>15 trạm</span>
          </button>
          <button
            type="button"
            onClick={onToggleSpotProbe}
            aria-pressed={spotProbeEnabled}
            title="Khi bật: bấm vào bất kỳ điểm trống nào trên bản đồ để đo mưa, nhiệt độ và gió 6 giờ tới"
            className={`inline-flex min-h-9 items-center gap-1 rounded border px-2 py-0.5 text-[11px] font-medium transition sm:min-h-0 sm:px-1.5 ${
              spotProbeEnabled
                ? 'border-cyan-500/50 bg-cyan-500/15 text-cyan-200'
                : 'border-slate-800 bg-slate-900/75 text-slate-400 hover:text-slate-200'
            }`}
          >
            <Crosshair size={11} weight="bold" />
            <span>Bấm đo điểm</span>
          </button>
          <button
            type="button"
            onClick={() => setCompact(true)}
            aria-label="Thu gọn chú giải thời tiết"
            className="absolute right-1 top-1 inline-flex min-h-9 min-w-9 items-center justify-center rounded p-1 text-slate-400 transition hover:bg-slate-800 hover:text-slate-100 sm:static sm:min-h-0 sm:min-w-0"
          >
            <CaretDown size={14} />
          </button>
        </div>
      </div>

      {currentFrame?.masked && (
        <p role="status" className="mt-1 font-mono text-[11px] text-amber-300">
          Đang che vùng radar lỗi
        </p>
      )}

      {/* Clear 4-tier Rain Intensity Color Bar */}
      <div className="mt-1.5 grid grid-cols-2 gap-1.5 sm:grid-cols-4">
        {RADAR_INTENSITY_LEGEND.map((band) => (
          <div
            key={band.label}
            className="flex items-center gap-1.5 rounded-md border border-slate-800/80 bg-slate-900/70 px-2 py-1"
          >
            <span
              className="h-2.5 w-2.5 shrink-0 rounded-sm"
              style={{ backgroundColor: band.color }}
            />
            <div className="min-w-0 leading-tight">
              <div className="truncate text-[11px] font-semibold text-slate-100">{band.label}</div>
              <div className="font-mono text-[10px] text-slate-400 tabular-nums">{band.rate}</div>
            </div>
          </div>
        ))}
      </div>

      {radarFrames.length > 1 && (
        <div className="mt-1.5 flex items-center gap-2">
          <span className="shrink-0 font-mono text-[10px] text-slate-400">Quá khứ</span>
          <input
            id="hud-radar-frame"
            name="hudRadarFrame"
            type="range"
            aria-label="Thanh thời gian khung hình radar mưa"
            min={0}
            max={Math.max(0, radarFrames.length - 1)}
            step={1}
            value={Math.min(radarFrameIndex, Math.max(0, radarFrames.length - 1))}
            onChange={(e) => onChangeRadarFrame(Number(e.target.value))}
            className="h-1 flex-1 cursor-pointer accent-cyan-400"
          />
          <span className="shrink-0 font-mono text-[10px] text-amber-300">Dự báo</span>
        </div>
      )}

      {spotProbeEnabled && (
        <p className="mt-1 text-[11px] text-slate-400">
          Mẹo: Bấm vào bất kỳ vùng mây mưa hay xã/huyện nào trên bản đồ để xem lượng mưa, nhiệt độ và dự báo 6 giờ tới tại đúng điểm đó.
        </p>
      )}
    </div>
  );
}

interface SpotWeatherCardProps {
  coords: { lat: number; lon: number };
  data: SpotWeatherResult | null;
  loading: boolean;
  error: string | null;
  onRetry: () => void;
  onClose: () => void;
}

export function SpotWeatherCard({
  coords,
  data,
  loading,
  error,
  onRetry,
  onClose,
}: SpotWeatherCardProps) {
  const maxHourlyRain = Math.max(
    2,
    ...(data?.hourly.map((h) => h.rainMm ?? 0) ?? [2]),
  );

  return (
    <aside
      aria-label="Chi tiết thời tiết tại điểm chọn"
      className="perf-isolated-overlay pointer-events-auto max-h-[calc(100dvh-11.5rem)] w-full overflow-y-auto overscroll-contain rounded-lg border border-slate-800 bg-[#0a1220]/96 p-3 shadow-xl backdrop-blur-md sm:max-h-none sm:w-[348px] sm:max-w-[calc(100vw-24px)]"
    >
      <div className="flex items-start justify-between gap-2 border-b border-slate-800/90 pb-2">
        <div className="min-w-0">
          <div className="flex items-center gap-1.5">
            <span className="inline-flex items-center gap-1 rounded border border-cyan-500/40 bg-cyan-500/15 px-1.5 py-0.5 font-mono text-[11px] font-semibold text-cyan-200">
              <Crosshair size={11} weight="bold" />
              Đo thời tiết điểm chọn
            </span>
            {data?.stormWarning && (
              <span className="rounded border border-rose-500/50 bg-rose-500/20 px-1.5 py-0.5 font-mono text-[11px] font-bold text-rose-200">
                CẢNH BÁO DÔNG/GIÓ
              </span>
            )}
          </div>
          <h3 className="mt-1 truncate text-sm font-semibold text-slate-100">
            {data?.placeHint ?? 'Tọa độ trên bản đồ'}
          </h3>
          <div className="font-mono text-[11px] text-slate-400 tabular-nums">
            {Math.abs(coords.lat).toFixed(4)}°{coords.lat >= 0 ? 'N' : 'S'} ·{' '}
            {Math.abs(coords.lon).toFixed(4)}°{coords.lon >= 0 ? 'E' : 'W'}
          </div>
        </div>
        <button
          type="button"
          onClick={onClose}
          aria-label="Đóng thẻ đo thời tiết điểm"
          className="inline-flex min-h-9 min-w-9 shrink-0 items-center justify-center rounded p-1 text-slate-400 transition hover:bg-slate-800 hover:text-slate-100 sm:min-h-0 sm:min-w-0"
        >
          <X size={16} />
        </button>
      </div>

      {loading && (
        <div className="mt-2.5 space-y-2" aria-busy="true">
          <div className="flex items-center gap-2 text-xs text-sky-200">
            <ArrowsClockwise size={14} className="animate-spin text-sky-400" />
            <span>Đang đo dữ liệu khí tượng tại tọa độ này...</span>
          </div>
          <div className="h-14 animate-pulse rounded bg-slate-800/70" />
          <div className="h-16 animate-pulse rounded bg-slate-800/70" />
        </div>
      )}

      {!loading && error && (
        <div className="mt-2.5 rounded border border-rose-500/40 bg-rose-950/50 p-2.5 text-xs text-rose-200">
          <p>{error}</p>
          <button
            type="button"
            onClick={onRetry}
            className="mt-2 inline-flex items-center gap-1 rounded border border-rose-400/40 bg-rose-500/20 px-2 py-0.5 font-mono text-[11px] font-semibold hover:bg-rose-500/30"
          >
            <ArrowsClockwise size={12} />
            Thử lại
          </button>
        </div>
      )}

      {!loading && !error && data && (
        <div className="mt-2.5 space-y-2.5">
          {/* Hero current condition */}
          <div className="flex items-center justify-between rounded-md border border-slate-800/80 bg-slate-900/70 px-2.5 py-2">
            <div className="flex items-center gap-2">
              <WeatherConditionIcon
                code={data.weatherCode}
                stormWarning={data.stormWarning}
                size={24}
              />
              <div>
                <div className="font-mono text-lg font-bold leading-tight text-cyan-300 tabular-nums">
                  {data.tempC}°C
                </div>
                <div className="text-xs font-medium text-slate-200">{data.weatherLabel}</div>
              </div>
            </div>
            <div className="text-right font-mono text-[11px] text-slate-400 tabular-nums">
              {data.feelsLikeC !== undefined && <div>Cảm giác {data.feelsLikeC}°C</div>}
              {data.humidityPct !== undefined && <div>Độ ẩm {data.humidityPct}%</div>}
            </div>
          </div>

          {/* Clear 2-card metrics */}
          <div className="grid grid-cols-2 gap-1.5 text-xs">
            <div className="rounded-md border border-slate-800/80 bg-slate-900/70 px-2 py-1.5">
              <div className="flex items-center gap-1 font-mono text-[10px] text-slate-400">
                <Drop size={11} className="text-sky-400" weight="fill" />
                Lượng mưa
              </div>
              <div className="mt-0.5 font-mono font-semibold text-slate-100 tabular-nums">
                {data.precipMm} mm/h
                {data.rainProbPct !== undefined ? ` · XS ${data.rainProbPct}%` : ''}
              </div>
            </div>

            <div className="rounded-md border border-slate-800/80 bg-slate-900/70 px-2 py-1.5">
              <div className="flex items-center gap-1 font-mono text-[10px] text-slate-400">
                <Wind size={11} className="text-cyan-400" weight="bold" />
                Gió &amp; giật
              </div>
              <div className="mt-0.5 font-mono font-semibold text-slate-100 tabular-nums">
                Cấp {data.beaufortScale}
                {data.windDirLabel ? ` ${data.windDirLabel}` : ''} ({data.windKmh}-{data.windGustKmh} km/h)
              </div>
            </div>
          </div>

          {data.waveHeightM !== undefined && (
            <div className="flex items-center justify-between rounded-md border border-sky-500/30 bg-sky-950/30 px-2.5 py-1.5 font-mono text-xs text-sky-200 tabular-nums">
              <span className="inline-flex items-center gap-1">
                <Waves size={13} className="text-sky-400" />
                Sóng cao {data.waveHeightM.toFixed(2)} m
                {data.wavePeriodS ? ` (${data.wavePeriodS}s)` : ''}
              </span>
              {data.seaSurfaceTempC !== undefined && <span>Biển {data.seaSurfaceTempC}°C</span>}
            </div>
          )}

          {/* 6-hour visual rain & temp timeline */}
          {data.hourly.length > 0 && (
            <div>
              <div className="mb-1 flex items-center justify-between font-mono text-[10px] text-slate-400">
                <span>Diễn biến 6 giờ tới tại điểm này</span>
                <span>Mưa (mm) · Nhiệt độ</span>
              </div>
              <div className="grid grid-cols-6 gap-1 rounded-md border border-slate-800/80 bg-slate-900/70 p-1.5 text-center font-mono">
                {data.hourly.map((h) => {
                  const rain = h.rainMm ?? 0;
                  const barPct = rain > 0 ? Math.max(16, Math.round((rain / maxHourlyRain) * 100)) : 0;
                  return (
                    <div key={h.time} className="flex flex-col items-center">
                      <span className="text-[10px] text-slate-400 tabular-nums">
                        {h.time.slice(11, 13)}h
                      </span>
                      <span className="mt-0.5 text-[11px] font-semibold text-slate-100 tabular-nums">
                        {h.tempC !== null ? `${Math.round(h.tempC)}°` : '-'}
                      </span>
                      <div className="my-1 flex h-6 w-full items-end justify-center rounded bg-[#0a1220] px-1">
                        {barPct > 0 ? (
                          <div
                            className={`w-full rounded-t ${
                              rain >= 8 ? 'bg-amber-400' : 'bg-sky-400'
                            }`}
                            style={{ height: `${barPct}%` }}
                          />
                        ) : (
                          <div className="h-[2px] w-2 bg-slate-700" />
                        )}
                      </div>
                      <span
                        className={`text-[10px] tabular-nums ${
                          rain > 0 ? 'font-semibold text-sky-300' : 'text-slate-500'
                        }`}
                      >
                        {rain > 0 ? `${rain}` : '0'}
                      </span>
                    </div>
                  );
                })}
              </div>
            </div>
          )}
        </div>
      )}
    </aside>
  );
}
