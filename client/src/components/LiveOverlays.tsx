import type { ReactNode } from 'react';
import { useState } from 'react';
import {
  BellSlash,
  CloudLightning,
  Crosshair,
  Hurricane,
  WarningOctagon,
  Waves,
  Wind,
  X,
} from '@phosphor-icons/react';
import type { BreakingAlertItem } from '@shared/types';

interface LiveAlertStackProps {
  alerts: BreakingAlertItem[];
  onDismiss: (id: string) => void;
  onMuteAll: () => void;
  onFlyTo: (lat: number, lon: number, zoom?: number) => void;
}

function cleanOverlayText(value: string): string {
  return value.replace(/\s*[—–]\s*/g, ' - ');
}

export function LiveAlertStack({ alerts, onDismiss, onMuteAll, onFlyTo }: LiveAlertStackProps) {
  if (alerts.length === 0) return null;

  return (
    <div className="pointer-events-auto flex w-[310px] flex-col gap-2">
      {alerts.map((alert) => {
        const isCritical = alert.severity === 'critical';
        return (
          <div
            key={alert.id}
            className={`rounded-lg border border-slate-800 border-l-4 bg-[#0a1220]/96 p-3 text-slate-100 shadow-xl backdrop-blur-md transition ${
              isCritical ? 'border-l-rose-500' : 'border-l-amber-500'
            }`}
          >
            <div className="flex items-center justify-between gap-1.5">
              <span
                className={`inline-flex items-center gap-1 font-mono text-[11px] font-bold tracking-wide ${
                  isCritical ? 'text-rose-400' : 'text-amber-300'
                }`}
              >
                <WarningOctagon size={13} weight="fill" />
                {cleanOverlayText(alert.badge)}
              </span>
              <div className="flex items-center gap-1">
                <button
                  type="button"
                  onClick={onMuteAll}
                  title="Tắt thông báo nổi"
                  className="rounded p-1 text-slate-400 transition hover:bg-slate-800 hover:text-slate-100"
                >
                  <BellSlash size={12} />
                </button>
                <button
                  type="button"
                  onClick={() => onDismiss(alert.id)}
                  aria-label="Đóng cảnh báo"
                  className="rounded p-1 text-slate-400 transition hover:bg-slate-800 hover:text-slate-100"
                >
                  <X size={12} />
                </button>
              </div>
            </div>

            <div className="mt-1 text-xs font-semibold leading-snug text-slate-100">
              {cleanOverlayText(alert.title)}
            </div>
            <div className="mt-0.5 truncate text-[11px] text-slate-400">
              {cleanOverlayText(alert.subtitle)}
            </div>

            <div className="mt-2.5 flex justify-end">
              <button
                type="button"
                onClick={() => {
                  onFlyTo(alert.lat, alert.lon, 6.2);
                  onDismiss(alert.id);
                }}
                className="inline-flex items-center gap-1 rounded border border-cyan-500/45 bg-cyan-500/15 px-2.5 py-1 font-mono text-[11px] font-semibold text-cyan-200 transition hover:bg-cyan-500/25 active:scale-[0.98]"
              >
                <Crosshair size={11} />
                Bay tới tâm điểm
              </button>
            </div>
          </div>
        );
      })}
    </div>
  );
}

type WindyOverlayId = 'wind' | 'rain' | 'waves' | 'pressure';

const WINDY_OVERLAYS: ReadonlyArray<{ id: WindyOverlayId; label: string; icon: ReactNode }> = [
  { id: 'wind', label: 'Gió', icon: <Wind size={12} weight="duotone" aria-hidden="true" className="shrink-0 text-sky-300" /> },
  { id: 'rain', label: 'Mưa/Sét', icon: <CloudLightning size={12} weight="duotone" aria-hidden="true" className="shrink-0 text-amber-300" /> },
  { id: 'waves', label: 'Sóng biển', icon: <Waves size={12} weight="duotone" aria-hidden="true" className="shrink-0 text-cyan-300" /> },
  { id: 'pressure', label: 'Áp suất', icon: <Hurricane size={12} weight="duotone" aria-hidden="true" className="shrink-0 text-violet-300" /> },
];

export function WindyWeatherWindow({ open, onClose }: { open: boolean; onClose: () => void }) {
  const [overlay, setOverlay] = useState<WindyOverlayId>('wind');

  if (!open) return null;

  const windyUrl = `https://embed.windy.com/embed.html?type=map&location=coordinates&metricRain=mm&metricTemp=%C2%B0C&metricWind=km%2Fh&zoom=5&overlay=${overlay}&product=ecmwf&level=surface&lat=14.8&lon=111.5&detailLat=16.05&detailLon=108.2&marker=false&pressure=true&message=true&lang=vi`;

  return (
    <div className="pointer-events-auto w-[420px] max-w-[92vw] overflow-hidden rounded-lg border border-slate-800 bg-[#0a1220]/96 shadow-xl backdrop-blur-md sm:w-[480px]">
      <div className="border-b border-slate-800 px-2.5 py-1.5">
        <div className="flex items-center justify-between gap-2">
          <div className="flex items-center gap-1.5">
            <Wind size={14} className="text-cyan-400" weight="bold" />
            <span className="text-xs font-semibold text-slate-100">
              Windy · Dòng gió &amp; bão Biển Đông
            </span>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Đóng bản đồ gió Windy"
            className="inline-flex items-center gap-1 rounded border border-slate-800 bg-slate-900/80 px-2 py-0.5 text-[11px] font-medium text-slate-300 transition hover:border-slate-700 hover:text-slate-100"
          >
            <span>Đóng</span>
            <X size={12} weight="bold" />
          </button>
        </div>

        <div className="mt-1.5 grid grid-cols-4 gap-1">
          {WINDY_OVERLAYS.map((ov) => (
            <button
              key={ov.id}
              type="button"
              onClick={() => setOverlay(ov.id)}
              className={`inline-flex items-center justify-center gap-1 rounded py-1 text-center text-[11px] font-medium transition ${
                overlay === ov.id
                  ? 'border border-cyan-500/50 bg-cyan-500/15 text-cyan-200'
                  : 'border border-slate-800 bg-slate-900/75 text-slate-400 hover:text-slate-200'
              }`}
            >
              {ov.icon}
              <span>{ov.label}</span>
            </button>
          ))}
        </div>
      </div>

      <div className="relative h-[300px] w-full bg-[#050911] sm:h-[340px]">
        <iframe
          key={overlay}
          src={windyUrl}
          title="Windy Biển Đông & Việt Nam Streamlines"
          loading="lazy"
          referrerPolicy="no-referrer"
          className="h-full w-full border-0"
        />
      </div>
      <div className="flex items-center justify-between px-2.5 py-1 font-mono text-[11px] text-slate-400">
        <span>Mô hình ECMWF · Tâm điểm Việt Nam &amp; Biển Đông</span>
        <span>LIVE STREAMLINES</span>
      </div>
    </div>
  );
}
