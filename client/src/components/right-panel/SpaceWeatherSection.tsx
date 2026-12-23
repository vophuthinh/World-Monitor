import { ArrowsClockwise, Broadcast, Sun } from '@phosphor-icons/react';
import type { CollectorId, SpaceWeatherSnapshot } from '@shared/types';
import { formatRelativeTime } from './shared';

interface SpaceWeatherSectionProps {
  spaceWeather: SpaceWeatherSnapshot;
  gpsOutagesCount: number;
  onForceRefresh?: (collectorId: CollectorId | 'polymarket-news') => void;
  refreshingIds?: ReadonlySet<string>;
}

function getKpBarColorClass(kp: number): string {
  if (kp >= 7) return 'bg-rose-400';
  if (kp >= 5) return 'bg-orange-400';
  if (kp >= 4) return 'bg-amber-400';
  return 'bg-emerald-400/85';
}

function formatKpSlotTime(timeTag: string): string {
  // e.g. '2026-12-05T03:00:00' -> '03:00Z'
  const match = /(\d{2}:\d{2})/.exec(timeTag);
  return match ? `${match[1]}Z` : timeTag.slice(-5);
}

export function SpaceWeatherSection({
  spaceWeather,
  gpsOutagesCount,
  onForceRefresh,
  refreshingIds,
}: SpaceWeatherSectionProps) {
  const {
    kpCurrent,
    kpMax24h,
    kpHistory24h,
    gScale,
    rScale,
    sScale,
    forecastGScale24h,
    forecastRMinorProbPct,
    solarWindSpeedKms,
    imfBtNt,
    imfBzNt,
    solarFluxF107,
    observedAt,
  } = spaceWeather;

  const isStormActive =
    gScale >= 1 ||
    rScale >= 1 ||
    sScale >= 1 ||
    kpCurrent >= 5 ||
    (imfBzNt !== undefined && imfBzNt <= -6);

  const isUnsettled =
    !isStormActive &&
    (kpCurrent >= 4 || (forecastGScale24h ?? 0) >= 1 || (imfBzNt !== undefined && imfBzNt <= -4));

  const statusBadge = isStormActive
    ? {
        label: `Cảnh báo bão từ G${gScale} · R${rScale}`,
        cls: 'border-rose-500/50 bg-rose-500/20 text-rose-200',
      }
    : isUnsettled
      ? {
          label: `Biến động địa từ · G${gScale} R${rScale}`,
          cls: 'border-amber-500/45 bg-amber-500/18 text-amber-200',
        }
      : {
          label: `Ổn định · G${gScale} R${rScale} S${sScale}`,
          cls: 'border-emerald-500/40 bg-emerald-500/15 text-emerald-200',
        };

  return (
    <section className="rounded-lg border border-slate-800 bg-[#0a1220] p-3">
      <div className="flex flex-wrap items-center justify-between gap-1.5">
        <h2 className="sec-title flex items-center gap-1.5 text-[17px] font-semibold text-slate-100">
          <Sun size={13} className="text-amber-400" weight="fill" />
          <span>THỜI TIẾT KHÔNG GIAN &amp; BÃO TỪ (NOAA SWPC)</span>
        </h2>
        <div className="flex items-center gap-1.5">
          <span
            className={`rounded border px-1.5 py-0.5 text-xs font-semibold leading-5 tabular-nums ${statusBadge.cls}`}
          >
            {statusBadge.label}
          </span>
          {onForceRefresh && (
            <button
              type="button"
              onClick={() => onForceRefresh('space-weather')}
              title="Làm mới chỉ số bão từ Kp, thang G/R/S và gió Mặt Trời từ NOAA SWPC"
              className="inline-flex min-w-8 items-center justify-center rounded border border-slate-800 bg-slate-900/75 px-1.5 py-0.5 text-slate-300 sm:min-w-6 transition hover:border-cyan-500/45 hover:text-cyan-200"
            >
              <ArrowsClockwise
                size={10}
                className={refreshingIds?.has('space-weather') ? 'animate-spin text-cyan-300' : ''}
              />
            </button>
          )}
        </div>
      </div>

      {/* 4 Telemetry Tiles (2x2 inside right panel so tiles never cramp) */}
      <div className="mt-2 grid grid-cols-2 gap-2">
        <div className="rounded-md border border-slate-800/80 bg-slate-900/70 px-2.5 py-2">
          <div className="text-xs text-slate-400">Chỉ số Kp</div>
          <div
            className={`mt-0.5 font-mono text-sm font-bold tabular-nums ${
              kpCurrent >= 5
                ? 'text-rose-300'
                : kpCurrent >= 4
                  ? 'text-amber-300'
                  : 'text-emerald-300'
            }`}
          >
            {kpCurrent.toFixed(1)}
          </div>
          <div className="font-mono text-xs text-slate-400 tabular-nums">
            Đỉnh 24h: {kpMax24h.toFixed(1)}
          </div>
        </div>

        <div className="rounded-md border border-slate-800/80 bg-slate-900/70 px-2.5 py-2">
          <div className="text-xs text-slate-400">Thang bão hiện tại</div>
          <div className="mt-0.5 font-mono text-sm font-bold text-slate-100 tabular-nums">
            G{gScale} · R{rScale} · S{sScale}
          </div>
          <div className="font-mono text-xs text-slate-400 tabular-nums">
            24h tới: G{forecastGScale24h ?? 0}
            {forecastRMinorProbPct !== undefined ? ` · R1+ ${forecastRMinorProbPct}%` : ''}
          </div>
        </div>

        <div className="rounded-md border border-slate-800/80 bg-slate-900/70 px-2.5 py-2">
          <div className="text-xs text-slate-400">Gió Mặt Trời (L1)</div>
          <div
            className={`mt-0.5 font-mono text-sm font-bold tabular-nums ${
              (solarWindSpeedKms ?? 0) >= 600 ? 'text-amber-300' : 'text-cyan-300'
            }`}
          >
            {solarWindSpeedKms !== undefined ? `${solarWindSpeedKms} km/s` : '-'}
          </div>
          <div className="font-mono text-xs text-slate-400 tabular-nums">
            F10.7: {solarFluxF107 !== undefined ? `${solarFluxF107} sfu` : '-'}
          </div>
        </div>

        <div className="rounded-md border border-slate-800/80 bg-slate-900/70 px-2.5 py-2">
          <div className="text-xs text-slate-400">Từ trường IMF Bz</div>
          <div
            className={`mt-0.5 font-mono text-sm font-bold tabular-nums ${
              imfBzNt !== undefined && imfBzNt <= -6
                ? 'text-rose-300'
                : imfBzNt !== undefined && imfBzNt <= -4
                  ? 'text-amber-300'
                  : 'text-slate-100'
            }`}
          >
            {imfBzNt !== undefined ? `${imfBzNt > 0 ? '+' : ''}${imfBzNt} nT` : '-'}
          </div>
          <div className="font-mono text-xs text-slate-400 tabular-nums">
            Bt: {imfBtNt !== undefined ? `${imfBtNt} nT` : '-'}
          </div>
        </div>
      </div>

      {/* 8-bar 24h Planetary Kp Strip */}
      {kpHistory24h.length > 0 && (
        <div className="mt-2 rounded-md border border-slate-800/80 bg-slate-900/70 px-2.5 py-2">
          <div className="mb-1 flex items-center justify-between font-mono text-xs text-slate-400">
            <span>Diễn biến Kp 24 giờ qua (chu kỳ 3h/cột · ngưỡng bão từ Kp ≥ 5)</span>
            <span className="tabular-nums">Quan sát {formatRelativeTime(observedAt)}</span>
          </div>
          <div className="grid h-9 grid-cols-8 items-end gap-1 pt-1">
            {kpHistory24h.map((bar) => {
              const heightPct = Math.max(12, Math.min(100, Math.round((bar.kp / 9) * 100)));
              const slotLabel = formatKpSlotTime(bar.timeTag);
              return (
                <div
                  key={bar.timeTag}
                  title={`${bar.timeTag} UTC · Kp ${bar.kp.toFixed(1)}`}
                  className="flex h-full flex-col items-center justify-end gap-0.5"
                >
                  <div
                    className={`w-full rounded-t-xs transition-all ${getKpBarColorClass(bar.kp)}`}
                    style={{ height: `${heightPct}%` }}
                  />
                  <span className="font-mono text-xs leading-none text-slate-500 tabular-nums">
                    {slotLabel.slice(0, 2)}h
                  </span>
                </div>
              );
            })}
          </div>
        </div>
      )}

      {/* Cross-Correlation Diagnostic: Ionosphere (EIA Biển Đông) vs Local GPS/RF Jamming */}
      <div
        className={`mt-2 flex items-start gap-1.5 rounded-md border px-2.5 py-2 text-xs leading-snug ${
          isStormActive
            ? 'border-rose-500/40 bg-rose-950/30 text-rose-200'
            : gpsOutagesCount > 0
              ? 'border-cyan-500/35 bg-cyan-950/20 text-slate-200'
              : 'border-slate-800/80 bg-slate-900/70 text-slate-300'
        }`}
      >
        <Broadcast
          size={13}
          weight="bold"
          className={`mt-0.5 shrink-0 ${
            isStormActive
              ? 'text-rose-300'
              : gpsOutagesCount > 0
                ? 'text-cyan-300'
                : 'text-emerald-300'
          }`}
        />
        <p className="text-pretty">
          {isStormActive ? (
            <>
              <strong>Cảnh báo tầng điện ly dị thường xích đạo (Biển Đông):</strong> hoạt động bão từ{' '}
              <span className="font-mono font-semibold">
                G{gScale} · Kp {kpCurrent.toFixed(1)}
              </span>{' '}
              có thể gây nhấp nháy tín hiệu GPS/GNSS hàng hải - hàng không, suy hao sóng ngắn HF và tăng lực cản khí quyển lên vệ tinh quỹ đạo thấp (<code className="text-xs">VNREDSat-1</code>, <code className="text-xs">ISS</code>).
            </>
          ) : gpsOutagesCount > 0 ? (
            <>
              <strong>Đối chiếu nhiễu GPS / vô tuyến:</strong> Mặt Trời &amp; từ quyển đang yên tĩnh (
              <span className="font-mono">
                G{gScale} · R{rScale} · Kp {kpCurrent.toFixed(1)}
              </span>
              ), nên <strong>{gpsOutagesCount} điểm nhiễu GPS/BGP ghi nhận</strong> mang tính cục bộ (gây nhiễu vô tuyến điện tử hoặc sự cố định tuyến mặt đất), không do bão từ tự nhiên.
            </>
          ) : (
            <>
              <strong>Tầng điện ly Biển Đông &amp; quỹ đạo LEO:</strong> điều kiện truyền sóng ngắn HF hàng hải và định vị vệ tinh GPS/GNSS bình thường; chưa ghi nhận bão từ hay bùng phát tia X gây mất sóng.
            </>
          )}
        </p>
      </div>
    </section>
  );
}
