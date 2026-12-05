import { useMemo } from 'react';
import { Compass, Crosshair, Eraser, Play, Pause, Ruler, Timer, X } from '@phosphor-icons/react';
import {
  STRATEGIC_RANGE_ANCHORS,
  type GeodesicWaypoint,
  type StrategicRangeAnchor,
  measureGeodesicPath,
} from '@shared/geodesic';

interface TacticalRulerHudProps {
  open: boolean;
  waypoints: readonly GeodesicWaypoint[];
  rangeAnchor: StrategicRangeAnchor | null;
  onAddPresetWaypoint: (wp: GeodesicWaypoint) => void;
  onUndoWaypoint: () => void;
  onClearWaypoints: () => void;
  onSelectRangeAnchor: (anchor: StrategicRangeAnchor | null) => void;
  onClose: () => void;
}

export function TacticalRulerHud({
  open,
  waypoints,
  rangeAnchor,
  onAddPresetWaypoint,
  onUndoWaypoint,
  onClearWaypoints,
  onSelectRangeAnchor,
  onClose,
}: TacticalRulerHudProps) {
  const measurement = useMemo(() => measureGeodesicPath(waypoints), [waypoints]);

  if (!open) return null;

  return (
    <aside
      aria-label="Thước đo Hải lý, Phương vị, ETA & Vòng bán kính EEZ"
      className="perf-isolated-overlay pointer-events-auto max-h-[46dvh] w-full overflow-y-auto overscroll-contain rounded-md border border-cyan-500/45 bg-[#090f1a]/96 p-3 shadow-2xl backdrop-blur-md sm:max-h-none sm:w-[356px] sm:max-w-[calc(100vw-24px)]"
    >
      <div className="flex items-center justify-between gap-2 border-b border-slate-800/90 pb-2">
        <div className="flex items-center gap-1.5">
          <Ruler size={14} weight="bold" className="text-cyan-400" />
          <span className="font-mono text-[11px] font-bold tracking-wider text-cyan-200">
            THƯỚC ĐO HẢI LÝ · ETA &amp; VÒNG EEZ
          </span>
        </div>
        <div className="flex items-center gap-1">
          {waypoints.length > 0 && (
            <>
              <button
                type="button"
                onClick={onUndoWaypoint}
                className="min-h-9 rounded border border-slate-700 bg-slate-900 px-2 py-0.5 font-mono text-[10px] text-slate-300 hover:border-cyan-500/45 hover:text-cyan-200 sm:min-h-0 sm:px-1.5"
              >
                Lùi 1
              </button>
              <button
                type="button"
                onClick={onClearWaypoints}
                title="Xóa các điểm đo"
                className="inline-flex min-h-9 items-center gap-0.5 rounded border border-slate-700 bg-slate-900 px-2 py-0.5 font-mono text-[10px] text-slate-300 hover:border-rose-500/45 hover:text-rose-200 sm:min-h-0 sm:px-1.5"
              >
                <Eraser size={11} />
                Xóa
              </button>
            </>
          )}
          <button
            type="button"
            onClick={onClose}
            aria-label="Đóng thước đo hải lý"
            className="inline-flex min-h-9 min-w-9 items-center justify-center rounded p-1 text-slate-400 hover:bg-slate-800 hover:text-slate-100 sm:min-h-0 sm:min-w-0"
          >
            <X size={16} />
          </button>
        </div>
      </div>

      {/* Quick Strategic Waypoints */}
      <div className="mt-2">
        <div className="font-mono text-[10px] text-slate-400">
          Bấm trực tiếp 2+ điểm (hoặc tàu/máy bay) trên bản đồ, hoặc chọn nhanh mốc:
        </div>
        <div className="mt-1 flex flex-wrap gap-1">
          {STRATEGIC_RANGE_ANCHORS.map((anc) => (
            <button
              key={anc.id}
              type="button"
              onClick={() => onAddPresetWaypoint({ lat: anc.lat, lon: anc.lon, label: anc.name })}
              className="min-h-8 rounded border border-slate-700/90 bg-slate-900/90 px-2 py-1 font-mono text-[10px] text-slate-200 transition hover:border-cyan-400/60 hover:text-cyan-200 sm:min-h-0 sm:px-1.5 sm:py-0.5"
            >
              + {anc.name}
            </button>
          ))}
        </div>
      </div>

      {/* Distance, Bearing & ETA Results */}
      {waypoints.length >= 2 ? (
        <div className="mt-2.5 space-y-2">
          <div className="grid grid-cols-2 gap-1.5 rounded border border-cyan-500/30 bg-[#0d1524] p-2 font-mono tabular-nums">
            <div>
              <div className="text-[10px] text-slate-400">TỔNG KHOẢNG CÁCH</div>
              <div className="mt-0.5 text-sm font-bold text-cyan-300">
                {measurement.totalNm.toLocaleString('en-US')} nm
              </div>
              <div className="text-[11px] text-slate-300">
                {measurement.totalKm.toLocaleString('en-US')} km ({waypoints.length} mốc)
              </div>
            </div>
            <div>
              <div className="flex items-center gap-1 text-[10px] text-slate-400">
                <Compass size={11} className="text-amber-400" />
                PHƯƠNG VỊ CHẶNG CUỐI
              </div>
              <div className="mt-0.5 text-sm font-bold text-amber-300">
                {measurement.lastBearingDeg}° ({measurement.lastCompassVi})
              </div>
              <div className="truncate text-[11px] text-slate-400">
                {waypoints.at(-2)?.label ?? 'Điểm trước'} → {waypoints.at(-1)?.label ?? 'Điểm đích'}
              </div>
            </div>
          </div>

          <div className="rounded border border-slate-800/90 bg-slate-950/60 px-2.5 py-1.5">
            <div className="mb-1 flex items-center gap-1 font-mono text-[10px] text-slate-400">
              <Timer size={11} className="text-sky-400" />
              THỜI GIAN TIẾP CẬN DỰ KIẾN (ETA)
            </div>
            <div className="space-y-1 font-mono text-[11px] tabular-nums">
              {measurement.etas.map((row) => (
                <div key={row.id} className="flex items-center justify-between gap-2">
                  <span className={row.id === 'live-target' ? 'font-semibold text-emerald-300' : 'text-slate-300'}>
                    {row.label} <span className="text-slate-500">({row.speedLabel})</span>
                  </span>
                  <span className="font-semibold text-cyan-200">{row.formatted}</span>
                </div>
              ))}
            </div>
          </div>
        </div>
      ) : (
        <div className="mt-2 rounded border border-slate-800/80 bg-[#0d1524] px-2.5 py-2 text-xs text-slate-300">
          {waypoints.length === 0
            ? 'Chưa có mốc đo. Bấm điểm đầu tiên trên bản đồ hoặc chọn mốc ở trên.'
            : `Đã ghim mốc 1 (${waypoints[0].label ?? `${Math.abs(waypoints[0].lat).toFixed(2)}°${waypoints[0].lat >= 0 ? 'N' : 'S'}, ${Math.abs(waypoints[0].lon).toFixed(2)}°${waypoints[0].lon >= 0 ? 'E' : 'W'}`}). Hãy bấm điểm thứ 2 trên bản đồ.`}
        </div>
      )}

      {/* 12 nm Territorial Sea & 200 nm EEZ Range Rings Selector */}
      <div className="mt-2.5 border-t border-slate-800/90 pt-2">
        <div className="flex items-center justify-between font-mono text-[10px] text-slate-400">
          <span className="inline-flex items-center gap-1">
            <Crosshair size={11} className="text-amber-400" />
            VÒNG BÁN KÍNH 12 NM &amp; 200 NM EEZ
          </span>
          {rangeAnchor && (
            <button
              type="button"
              onClick={() => onSelectRangeAnchor(null)}
              className="text-rose-300 hover:underline"
            >
              Tắt vòng
            </button>
          )}
        </div>
        <div className="mt-1 flex flex-wrap gap-1">
          {STRATEGIC_RANGE_ANCHORS.map((anc) => {
            const active = rangeAnchor?.id === anc.id;
            return (
              <button
                key={anc.id}
                type="button"
                aria-pressed={active}
                onClick={() => onSelectRangeAnchor(active ? null : anc)}
                className={`min-h-8 rounded border px-2 py-1 font-mono text-[10px] transition sm:min-h-0 sm:px-1.5 sm:py-0.5 ${
                  active
                    ? 'border-amber-400/65 bg-amber-500/20 font-semibold text-amber-100'
                    : 'border-slate-800 bg-slate-900/80 text-slate-400 hover:text-slate-200'
                }`}
              >
                {anc.name}
              </button>
            );
          })}
          {waypoints.length > 0 && (
            <button
              type="button"
              onClick={() =>
                onSelectRangeAnchor(
                  rangeAnchor?.id === 'ruler-origin'
                    ? null
                    : {
                        id: 'ruler-origin',
                        name: waypoints[0].label ?? 'Mốc đo #1',
                        lat: waypoints[0].lat,
                        lon: waypoints[0].lon,
                      },
                )
              }
              className={`rounded border px-1.5 py-0.5 font-mono text-[10px] transition ${
                rangeAnchor?.id === 'ruler-origin'
                  ? 'border-amber-400/65 bg-amber-500/20 font-semibold text-amber-100'
                  : 'border-slate-800 bg-slate-900/80 text-slate-400 hover:text-slate-200'
              }`}
            >
              Quanh Mốc #1
            </button>
          )}
        </div>
      </div>
    </aside>
  );
}

interface TimelineReplayBarProps {
  open: boolean;
  offsetHours: number; // -24 to 0 (0 = live now)
  playing: boolean;
  visibleEventCount: number;
  onChangeOffsetHours: (val: number) => void;
  onTogglePlay: () => void;
  onClose: () => void;
}

export function TimelineReplayBar({
  open,
  offsetHours,
  playing,
  visibleEventCount,
  onChangeOffsetHours,
  onTogglePlay,
  onClose,
}: TimelineReplayBarProps) {
  if (!open) return null;

  const targetMs = Date.now() + offsetHours * 3_600_000;
  const vnTime = new Date(targetMs).toLocaleString('vi-VN', {
    timeZone: 'Asia/Ho_Chi_Minh',
    hour: '2-digit',
    minute: '2-digit',
    day: '2-digit',
    month: '2-digit',
  });

  return (
    <div
      role="region"
      aria-label="Thanh tua ngược diễn biến 24 giờ trên bản đồ"
      className="perf-isolated-overlay pointer-events-auto w-full max-w-[540px] rounded-md border border-amber-500/45 bg-[#090f1a]/95 px-3 py-2 shadow-2xl backdrop-blur-md"
    >
      <div className="flex flex-wrap items-center justify-between gap-1.5">
        <div className="flex flex-wrap items-center gap-1.5 font-mono text-[11px]">
          <button
            type="button"
            onClick={onTogglePlay}
            className={`inline-flex min-h-9 items-center gap-1 rounded border px-2.5 py-1 font-semibold transition sm:min-h-0 sm:px-2 sm:py-0.5 ${
              playing
                ? 'border-amber-400/65 bg-amber-500/25 text-amber-100'
                : 'border-slate-700 bg-slate-900 text-slate-200 hover:border-amber-400/50'
            }`}
          >
            {playing ? <Pause size={10} weight="fill" /> : <Play size={10} weight="fill" />}
            <span>{playing ? 'Tạm dừng' : 'Phát lại 24h'}</span>
          </button>
          <span className="rounded border border-amber-500/35 bg-amber-500/12 px-1.5 py-0.5 font-bold text-amber-200 tabular-nums">
            {offsetHours === 0 ? 'TRỰC TIẾP' : `Mốc ${offsetHours}h (${vnTime})`}
          </span>
        </div>

        <div className="flex items-center gap-1.5 font-mono text-[11px]">
          <span className="text-slate-300 tabular-nums">{visibleEventCount} sự kiện hiển thị</span>
          {offsetHours !== 0 && (
            <button
              type="button"
              onClick={() => onChangeOffsetHours(0)}
              className="min-h-9 rounded border border-cyan-500/40 bg-cyan-500/15 px-2 py-0.5 text-[10px] font-semibold text-cyan-200 hover:bg-cyan-500/25 sm:min-h-0 sm:px-1.5"
            >
              Về Live
            </button>
          )}
          <button
            type="button"
            onClick={onClose}
            aria-label="Đóng thanh phát lại 24h"
            className="inline-flex min-h-9 min-w-9 items-center justify-center rounded p-1 text-slate-400 hover:bg-slate-800 hover:text-slate-100 sm:min-h-0 sm:min-w-0 sm:p-0.5"
          >
            <X size={16} />
          </button>
        </div>
      </div>

      <div className="mt-1.5 flex items-center gap-2 font-mono text-[10px] text-slate-400">
        <span>-24h</span>
        <input
          id="replay-offset-hours"
          name="replayOffsetHours"
          type="range"
          aria-label="Kéo mốc thời gian phát lại trong 24 giờ qua"
          min={-24}
          max={0}
          step={0.5}
          value={offsetHours}
          onChange={(e) => onChangeOffsetHours(Number(e.target.value))}
          className="h-1 flex-1 cursor-pointer accent-amber-400"
        />
        <span className="text-emerald-300">Live</span>
      </div>
    </div>
  );
}
