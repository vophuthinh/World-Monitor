import type { VnPhishingAlertItem } from '@shared/types';

/** Links stay defanged plain text so nobody opens a phishing page by clicking. */
export function VnPhishingFeed({ alerts }: { alerts?: VnPhishingAlertItem[] }) {
  if (!alerts || alerts.length === 0) return null;
  return (
    <div className="m-3 rounded-md border border-amber-500/35 bg-amber-950/20 p-2 font-mono text-xs">
            <div className="flex items-center justify-between gap-2">
              <span className="font-semibold text-amber-200">
                Cảnh báo URL Phishing .vn Mới (PhishStats)
              </span>
              <span className="rounded border border-amber-500/40 bg-amber-500/15 px-1.5 py-0.5 text-[11px] text-amber-200">
                {alerts.length} mẫu
              </span>
            </div>
            <div className="mt-1.5 max-h-48 space-y-1 overflow-y-auto">
              {alerts.map((alert) => (
                <div
                  key={alert.id}
                  className="flex flex-wrap items-center justify-between gap-1.5 rounded border border-slate-800/80 bg-[#0a1220]/85 px-2 py-1 text-[11px]"
                >
                  <div className="min-w-0 flex-1 truncate">
                    <span className="font-semibold text-amber-300">{alert.hostname}</span>
                    <span className="ml-1.5 text-slate-400">{alert.defangedUrl}</span>
                  </div>
                  <div className="flex shrink-0 items-center gap-1.5">
                    {alert.ip && (
                      <span className="text-slate-300">{alert.ip}</span>
                    )}
                    {alert.score !== undefined && (
                      <span className="rounded border border-rose-500/45 bg-rose-500/18 px-1 py-0.5 font-semibold text-rose-200">
                        {alert.score}
                      </span>
                    )}
                  </div>
                </div>
              ))}
            </div>
          </div>
  );
}
