import { BellSlash, WarningOctagon, X } from '@phosphor-icons/react';
import type { BreakingAlertItem } from '@shared/types';

interface LiveAlertStackProps {
  alerts: BreakingAlertItem[];
  onDismiss: (id: string) => void;
  onMuteAll: () => void;
}

function cleanOverlayText(value: string): string {
  return value.replace(/\s*[—–]\s*/g, ' - ');
}

export function LiveAlertStack({ alerts, onDismiss, onMuteAll }: LiveAlertStackProps) {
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
                className={`inline-flex items-center gap-1 font-mono text-xs font-bold tracking-wide ${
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
                  className="min-w-6 rounded p-1 text-slate-400 transition hover:bg-slate-800 hover:text-slate-100"
                >
                  <BellSlash size={12} />
                </button>
                <button
                  type="button"
                  onClick={() => onDismiss(alert.id)}
                  aria-label="Đóng cảnh báo"
                  className="min-w-6 rounded p-1 text-slate-400 transition hover:bg-slate-800 hover:text-slate-100"
                >
                  <X size={12} />
                </button>
              </div>
            </div>

            <div className="mt-1 text-xs font-semibold leading-snug text-slate-100">
              {cleanOverlayText(alert.title)}
            </div>
            <div className="mt-0.5 truncate text-xs text-slate-400">
              {cleanOverlayText(alert.subtitle)}
            </div>
          </div>
        );
      })}
    </div>
  );
}
