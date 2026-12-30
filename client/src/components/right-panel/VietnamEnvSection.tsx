import { useMemo, useState } from 'react';
import { describeEnsemble, type EnsembleAgreement } from '../../lib/ensemble-format';
import {
  AirplaneTilt,
  ArrowsClockwise,
  ArrowSquareOut,
  CloudRain,
  CloudSun,
  Drop,
  Lightning,
  Sun,
  Warning,
  Waves,
  Wind,
} from '@phosphor-icons/react';
import { AQI_BADGE_STYLE, VN_ENV_DISPLAY_ORDER, formatRelativeTime } from './shared';
import type {
  CollectorId,
  MetarFlightCategory,
  VietnamEnvEnsemble,
  VietnamEnvLocation,
  VietnamEnvSnapshot,
  VietnamHydropowerReservoir,
} from '@shared/types';
import { safeHref } from '../../lib/safe-href';
import { WeatherConditionIcon } from '../ui/TacticalIcons';

const AGREEMENT_STYLE: Record<EnsembleAgreement, { label: string; cls: string }> = {
  high: { label: 'Đồng thuận cao', cls: 'text-emerald-300' },
  medium: { label: 'Khá phân tán', cls: 'text-amber-300' },
  low: { label: 'Mô hình bất đồng', cls: 'font-semibold text-rose-300' },
};

type WeatherRegionTab = 'featured' | 'north_central' | 'south_mekong' | 'maritime' | 'all';

const FEATURED_STATION_IDS = new Set([
  'vn-hcmc',
  'vn-hanoi',
  'vn-danang',
  'vn-cantho',
  'vn-hoang-sa',
  'vn-truong-sa',
]);

const NORTH_CENTRAL_IDS = new Set([
  'vn-hanoi',
  'vn-haiphong',
  'vn-vinh',
  'vn-hue',
  'vn-danang',
]);

const SOUTH_HIGHLANDS_MEKONG_IDS = new Set([
  'vn-nhatrang',
  'vn-pleiku',
  'vn-hcmc',
  'vn-cantho',
  'vn-camau',
]);

const STRATEGIC_DAM_RANK: ReadonlyArray<string> = [
  'sơn la',
  'hòa bình',
  'hoà bình',
  'lai châu',
  'tuyên quang',
  'thác bà',
  'bản vẽ',
  'trị an',
];

const METAR_FLIGHT_CAT_STYLE: Record<MetarFlightCategory, { label: string; cls: string }> = {
  VFR: { label: 'VFR', cls: 'border-emerald-500/45 bg-emerald-500/15 text-emerald-300' },
  MVFR: { label: 'MVFR', cls: 'border-sky-500/45 bg-sky-500/15 text-sky-200' },
  IFR: { label: 'IFR', cls: 'border-amber-500/50 bg-amber-500/20 text-amber-200' },
  LIFR: { label: 'LIFR', cls: 'border-rose-500/55 bg-rose-500/20 text-rose-200' },
  UNKNOWN: { label: 'METAR', cls: 'border-slate-700 bg-slate-800/80 text-slate-300' },
};

function strategicDamPriority(dam: VietnamHydropowerReservoir): number {
  const low = dam.name.normalize('NFC').toLowerCase();
  const idx = STRATEGIC_DAM_RANK.findIndex((target) => low.includes(target));
  return idx >= 0 ? idx : 999;
}

function EnsembleLine({ ensemble }: { ensemble: VietnamEnvEnsemble }) {
  const { summary, agreement, tooltip } = describeEnsemble(ensemble);
  const style = AGREEMENT_STYLE[agreement];
  return (
    <div
      className="mt-1.5 border-t border-slate-800/80 pt-1 text-xs leading-snug text-slate-400"
      title={tooltip}
    >
      <span>{summary}</span> · <span className={style.cls}>{style.label}</span>
    </div>
  );
}

function conditionTone(loc: VietnamEnvLocation): string {
  if (loc.stormWarning || loc.weatherCode >= 95) {
    return 'border-rose-500/45 bg-rose-500/15 text-rose-200';
  }
  if (loc.weatherCode >= 51 || (loc.precipMm ?? 0) >= 0.4) {
    return 'border-sky-500/45 bg-sky-500/15 text-sky-200';
  }
  if (loc.weatherCode === 3) {
    return 'border-indigo-500/50 bg-indigo-500/20 text-indigo-200';
  }
  return 'border-emerald-500/35 bg-emerald-500/12 text-emerald-200';
}

export function VietnamEnvSection({
  vietnamEnv,
  onForceRefresh,
  refreshingIds,
}: {
  vietnamEnv: VietnamEnvSnapshot;
  onForceRefresh?: (collectorId: CollectorId | 'polymarket-news') => void;
  refreshingIds?: ReadonlySet<string>;
}) {
  const [regionTab, setRegionTab] = useState<WeatherRegionTab>('featured');
  const [showAllReservoirs, setShowAllReservoirs] = useState(false);

  const reservoirSummary = useMemo(() => {
    const list = vietnamEnv.reservoirs ?? [];
    if (list.length === 0) return null;
    const withStorage = list.filter((d) => typeof d.usefulStoragePct === 'number');
    const avgUsefulStoragePct =
      withStorage.length > 0
        ? withStorage.reduce((sum, d) => sum + (d.usefulStoragePct ?? 0), 0) / withStorage.length
        : undefined;
    const spillingDams = list.filter((d) => d.isSpilling);

    const sorted = [...list].sort((a, b) => {
      if (a.isSpilling !== b.isSpilling) return a.isSpilling ? -1 : 1;
      if (a.isSpilling && b.isSpilling) {
        return (b.spillwayDischargeM3s ?? 0) - (a.spillwayDischargeM3s ?? 0);
      }
      const rankDiff = strategicDamPriority(a) - strategicDamPriority(b);
      if (rankDiff !== 0) return rankDiff;
      return (b.totalDischargeM3s ?? 0) - (a.totalDischargeM3s ?? 0);
    });

    const compact = sorted.filter((d) => d.isSpilling || strategicDamPriority(d) < 999);
    const compactRows = compact.length > 0 ? compact.slice(0, Math.max(8, spillingDams.length)) : sorted.slice(0, 7);

    return {
      total: list.length,
      spillingCount: spillingDams.length,
      avgUsefulStoragePct,
      sorted,
      compactRows,
    };
  }, [vietnamEnv.reservoirs]);

  const sortedLocations = useMemo(
    () =>
      vietnamEnv.locations.toSorted(
        (a, b) => (VN_ENV_DISPLAY_ORDER[a.id] ?? 99) - (VN_ENV_DISPLAY_ORDER[b.id] ?? 99),
      ),
    [vietnamEnv.locations],
  );

  const visibleLocations = useMemo(() => {
    if (sortedLocations.length <= 6 || regionTab === 'all') return sortedLocations;
    if (regionTab === 'featured') {
      const picked = sortedLocations.filter((l) => FEATURED_STATION_IDS.has(l.id));
      return picked.length > 0 ? picked : sortedLocations.slice(0, 6);
    }
    if (regionTab === 'north_central') {
      return sortedLocations.filter((l) => NORTH_CENTRAL_IDS.has(l.id));
    }
    if (regionTab === 'south_mekong') {
      return sortedLocations.filter((l) => SOUTH_HIGHLANDS_MEKONG_IDS.has(l.id));
    }
    return sortedLocations.filter((l) => l.region === 'maritime');
  }, [sortedLocations, regionTab]);

  const wetCount = useMemo(
    () => sortedLocations.filter((l) => l.weatherCode >= 51 || (l.precipMm ?? 0) >= 0.4).length,
    [sortedLocations],
  );
  const stormCount = useMemo(
    () => sortedLocations.filter((l) => l.stormWarning).length,
    [sortedLocations],
  );

  return (
    <section className="rounded-lg border border-slate-800 bg-[#0a1220] p-3">
      <div className="flex flex-wrap items-center justify-between gap-1.5">
        <h2 className="sec-title flex items-center gap-1.5 text-[17px] font-semibold text-slate-100">
          <CloudSun size={14} className="text-cyan-400" weight="fill" />
          <span>Thời tiết Việt Nam · ĐBSCL &amp; Biển Đông</span>
        </h2>
        <div className="flex items-center gap-1">
          {onForceRefresh && (
            <button
              type="button"
              onClick={() => onForceRefresh('vietnam-env')}
              aria-label="Làm mới dữ liệu khí tượng"
              title="Làm mới Khí tượng 15 trạm Việt Nam, Hoàng Sa - Trường Sa & Cảnh báo KTTV"
              className="inline-flex min-w-8 items-center justify-center rounded border border-slate-800 bg-slate-900/75 px-1.5 py-0.5 text-slate-300 sm:min-w-6 transition hover:border-cyan-500/45 hover:text-cyan-200"
            >
              <ArrowsClockwise
                size={11}
                className={refreshingIds?.has('vietnam-env') ? 'animate-spin text-cyan-300' : ''}
              />
            </button>
          )}
        </div>
      </div>

      {/* Quick Weather Summary Strip */}
      {sortedLocations.length > 0 && (
        <div className="mt-2 flex flex-wrap items-center gap-1.5 rounded-md bg-slate-900/70 px-2.5 py-1.5 font-mono text-xs">
          <span className={`inline-flex items-center gap-1 ${wetCount > 0 ? 'font-semibold text-sky-300' : 'text-emerald-300'}`}>
            {wetCount > 0 ? (
              <>
                <CloudRain size={13} weight="duotone" aria-hidden="true" className="shrink-0 text-sky-300" />
                <span>
                  {wetCount}/{sortedLocations.length} trạm đang mưa
                </span>
              </>
            ) : (
              <>
                <Sun size={13} weight="duotone" aria-hidden="true" className="shrink-0 text-amber-300" />
                <span>Chưa ghi nhận mưa tại các trạm</span>
              </>
            )}
          </span>
          {stormCount > 0 && (
            <span className="inline-flex items-center gap-1 rounded border border-rose-500/50 bg-rose-500/20 px-1.5 py-0.5 font-bold text-rose-200">
              <Warning size={12} weight="fill" aria-hidden="true" className="shrink-0 text-rose-300" />
              <span>{stormCount} điểm dông / biển động</span>
            </span>
          )}
          {vietnamEnv.maxWaveHeightM !== undefined && (
            <span className="text-slate-300 tabular-nums">
              · Sóng cao nhất <strong className="text-cyan-300">{vietnamEnv.maxWaveHeightM.toFixed(1)}m</strong>
            </span>
          )}
          {vietnamEnv.worstAqi !== undefined && vietnamEnv.worstAqiCity && (
            <span className="text-slate-400 tabular-nums">
              · AQI cao nhất: {vietnamEnv.worstAqiCity} ({vietnamEnv.worstAqi})
            </span>
          )}
        </div>
      )}

      {/* Region Filter Tabs when full 15-station network is active */}
      {sortedLocations.length > 6 && (
        <div className="mt-2 flex flex-wrap gap-1 text-xs">
          {(
            [
              ['featured', 'Trọng điểm (6)'],
              ['south_mekong', 'Nam Bộ & ĐBSCL'],
              ['north_central', 'Bắc & Trung'],
              ['maritime', 'Biển & Đảo'],
              ['all', `Tất cả (${sortedLocations.length})`],
            ] as const
          ).map(([id, label]) => (
            <button
              key={id}
              type="button"
              aria-pressed={regionTab === id}
              onClick={() => setRegionTab(id)}
              className={`rounded border px-2 py-0.5 font-medium transition ${
                regionTab === id
                  ? 'border-cyan-500/50 bg-cyan-500/15 font-semibold text-cyan-200'
                  : 'border-slate-800 bg-slate-900/70 text-slate-400 hover:border-slate-700 hover:text-slate-200'
              }`}
            >
              {label}
            </button>
          ))}
        </div>
      )}

      {/* Spacious 2-column station cards */}
      <div className="mt-2 grid grid-cols-1 gap-2 sm:grid-cols-2">
        {visibleLocations.map((loc) => {
          const isSea = loc.region === 'maritime';
          const aqiMeta = loc.aqiBand ? AQI_BADGE_STYLE[loc.aqiBand] : null;

          return (
            <div
              key={loc.id}
              className={`rounded-md border p-2.5 text-left ${
                loc.stormWarning
                  ? 'border-rose-500/50 bg-rose-950/25'
                  : 'border-slate-800/80 bg-slate-900/70'
              }`}
            >
              {/* Header: Icon + Place Name + Large Temperature */}
              <div className="flex items-start justify-between gap-2">
                <div className="min-w-0">
                  <div className="flex items-center gap-1.5">
                    <WeatherConditionIcon code={loc.weatherCode} stormWarning={loc.stormWarning} size={15} />
                    <span className="truncate text-xs font-semibold text-slate-100">{loc.name}</span>
                  </div>
                  <div className="mt-1 flex flex-wrap items-center gap-1">
                    <span className={`inline-flex items-center gap-1 rounded border px-1.5 py-1 font-mono text-xs font-semibold ${conditionTone(loc)}`}>
                      {loc.stormWarning && (
                        <Warning size={11} weight="fill" aria-hidden="true" className="shrink-0 text-rose-300" />
                      )}
                      <span>{loc.stormWarning ? `BIỂN ĐỘNG · ${loc.weatherLabel}` : loc.weatherLabel}</span>
                    </span>
                    {!isSea && loc.usAqi !== undefined && aqiMeta && (
                      <span className={`rounded border px-1.5 py-0.5 font-mono text-xs font-bold ${aqiMeta.cls}`}>
                        AQI {loc.usAqi} · {aqiMeta.label}
                      </span>
                    )}
                    {isSea && loc.waveHeightM !== undefined && (
                      <span className="rounded border border-cyan-500/40 bg-cyan-500/12 px-1.5 py-0.5 font-mono text-xs font-semibold text-cyan-200 tabular-nums">
                        Sóng {loc.waveHeightM.toFixed(1)}m
                      </span>
                    )}
                  </div>
                </div>

                <div className="shrink-0 text-right font-mono tabular-nums">
                  <div className="text-sm font-bold text-cyan-300">{loc.tempC}°C</div>
                  {loc.tempMinC !== undefined && loc.tempMaxC !== undefined && (
                    <div className="text-xs text-slate-400">
                      {loc.tempMinC}-{loc.tempMaxC}°
                    </div>
                  )}
                </div>
              </div>

              {/* Clean Metrics Block */}
              <div className="mt-2 space-y-1 rounded border border-slate-800/75 bg-[#0a1220] px-2 py-1.5 font-mono text-xs tabular-nums">
                {isSea ? (
                  <>
                    <div className="flex items-center justify-between text-sky-200">
                      <span className="inline-flex items-center gap-1">
                        <Wind size={11} /> Gió cấp {loc.beaufortScale}
                        {loc.windDirLabel ? ` (${loc.windDirLabel})` : ''}
                      </span>
                      <span>Giật {loc.windGustKmh} km/h</span>
                    </div>
                    {(loc.seaSurfaceTempC !== undefined ||
                      loc.oceanCurrentKmh !== undefined ||
                      loc.swellHeightM !== undefined) && (
                      <div className="text-xs text-slate-400">
                        {loc.seaSurfaceTempC !== undefined && `Mặt biển ${loc.seaSurfaceTempC}°C · `}
                        {loc.oceanCurrentKmh !== undefined &&
                          `Dòng chảy ${loc.oceanCurrentKmh} km/h${
                            loc.oceanCurrentDirectionDeg !== undefined ? ` (${loc.oceanCurrentDirectionDeg}°)` : ''
                          } · `}
                        {loc.swellHeightM !== undefined && `Sóng lừng ${loc.swellHeightM} m`}
                      </div>
                    )}
                  </>
                ) : (
                  <>
                    <div className="flex items-center justify-between text-slate-300">
                      <span className="inline-flex items-center gap-1">
                        <Drop size={11} className="text-sky-400" weight="fill" />
                        {(loc.precipMm ?? 0) > 0
                          ? `Mưa ${loc.precipMm} mm`
                          : loc.rainProbPct !== undefined
                            ? `Khả năng mưa ${loc.rainProbPct}%`
                            : 'Không mưa'}
                      </span>
                      <span className="text-slate-400">
                        {loc.humidityPct !== undefined ? `Ẩm ${loc.humidityPct}%` : ''}
                        {loc.uvIndex !== undefined ? ` · UV ${loc.uvIndex.toFixed(1)}` : ''}
                      </span>
                    </div>
                    <div className="flex items-center justify-between gap-2 text-slate-400">
                      <span className="inline-flex min-w-0 items-center gap-1 truncate">
                        <Wind size={11} className="shrink-0 text-cyan-400" />
                        <span className="truncate">
                          Cấp {loc.beaufortScale}
                          {loc.windDirLabel ? ` ${loc.windDirLabel}` : ''} · giật {Math.round(loc.windGustKmh)}km/h
                        </span>
                      </span>
                      {loc.pm25 !== undefined && <span className="shrink-0">PM2.5 {loc.pm25}</span>}
                    </div>
                  </>
                )}
              </div>

              {/* 6-hour forecast compact pills */}
              {loc.hourlyForecast && loc.hourlyForecast.length > 0 && (
                <div className="mt-1.5">
                  <div className="grid grid-cols-3 divide-x divide-slate-800/80 font-mono text-xs text-slate-300 tabular-nums">
                    {loc.hourlyForecast.slice(0, 3).map((hour) => (
                      <div
                        key={hour.time}
                        className={`overflow-hidden px-1 py-1 text-center leading-tight ${
                          (hour.rainMm ?? 0) > 0 ? 'bg-sky-500/10 text-sky-200' : 'text-slate-400'
                        }`}
                      >
                        <span className="block text-xs text-slate-500">{hour.time.slice(11)}{' '}</span>
                        <span className="block truncate text-xs font-semibold">
                          {hour.rainMm === null ? '-' : `${hour.rainMm}mm`}
                          <span className="sr-only">/</span>
                        </span>
                        <span className="block truncate text-xs text-slate-400">
                          {hour.windKmh === null ? '-' : `${Math.round(hour.windKmh)}km/h`}
                        </span>
                      </div>
                    ))}
                  </div>
                </div>
              )}

              {loc.ensemble && <EnsembleLine ensemble={loc.ensemble} />}
            </div>
          );
        })}
      </div>

      <p className="mt-1.5 text-xs text-slate-400">
        Open-Meteo · cập nhật {new Date(vietnamEnv.updatedAt).toLocaleString('vi-VN')} · dữ liệu mô hình tham khảo, không thay cảnh báo chính thức.
      </p>

      {/* International Airports Aviation METAR Strip */}
      {vietnamEnv.airports && vietnamEnv.airports.length > 0 && (
        <div className="mt-2 rounded-md border border-slate-800/80 bg-slate-900/70 p-2.5 text-xs text-slate-300">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <span className="inline-flex items-center gap-1.5 font-semibold text-slate-100">
              <AirplaneTilt size={13} weight="fill" className="text-sky-400" />
              <span>Khí tượng Sân bay Quốc tế VN (METAR)</span>
            </span>
            <span className="font-mono text-xs text-slate-400">
              NOAA AWC{vietnamEnv.airportsRetained ? ' · Lưu đệm' : ''}
            </span>
          </div>
          <ul className="mt-1.5 flex flex-wrap gap-1.5 font-mono text-xs">
            {vietnamEnv.airports.map((ap) => {
              const catStyle = METAR_FLIGHT_CAT_STYLE[ap.flightCategory] ?? METAR_FLIGHT_CAT_STYLE.UNKNOWN;
              const windText =
                ap.windSpeedKt !== undefined
                  ? `${ap.windDirDeg !== undefined ? `${String(ap.windDirDeg).padStart(3, '0')}°/` : ''}${ap.windSpeedKt}${ap.windGustKt ? `G${ap.windGustKt}` : ''}kt`
                  : null;
              return (
                <li
                  key={ap.icaoId}
                  title={ap.rawOb}
                  className="flex min-w-[148px] flex-1 flex-col justify-between rounded border border-slate-800/85 bg-[#0a1220] px-2 py-1.5 tabular-nums"
                >
                  <div className="flex items-center justify-between gap-1.5">
                    <span className="font-bold text-slate-100">{ap.icaoId}</span>
                    <span className={`rounded border px-1 py-0.5 text-[11px] font-bold leading-none ${catStyle.cls}`}>
                      {catStyle.label}
                    </span>
                  </div>
                  <div className="mt-0.5 truncate font-sans text-xs text-slate-400">{ap.name}</div>
                  <div className="mt-1 flex flex-wrap items-center gap-x-1.5 gap-y-0.5 text-[11px] text-slate-300">
                    {ap.tempC !== undefined && <span className="font-semibold text-cyan-300">{ap.tempC}°C</span>}
                    {windText && <span>{windText}</span>}
                    {ap.altimeterHpa !== undefined && (
                      <span className="text-slate-400">{Math.round(ap.altimeterHpa)} hPa</span>
                    )}
                  </div>
                </li>
              );
            })}
          </ul>
        </div>
      )}

      {/* EVN Hydropower Reservoirs Live Telemetry */}
      {reservoirSummary && (
        <div className="mt-2 rounded-md border border-slate-800/80 bg-slate-900/70 p-2.5 text-xs text-slate-300">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <span className="inline-flex items-center gap-1.5 font-semibold text-slate-100">
              <Lightning size={13} weight="fill" className="text-amber-400" />
              <span>Hồ chứa Thủy điện EVN</span>
              {vietnamEnv.reservoirsRetained && (
                <span className="rounded border border-amber-500/40 bg-amber-500/15 px-1 py-0.5 font-mono text-[11px] text-amber-200">
                  Lưu đệm
                </span>
              )}
            </span>
            <a
              href="https://hochuathuydien.evn.com.vn"
              target="_blank"
              rel="noreferrer"
              className="inline-flex items-center gap-0.5 font-mono text-xs text-slate-400 hover:text-cyan-300"
            >
              <span>evn.com.vn</span>
              <ArrowSquareOut size={11} aria-hidden="true" className="shrink-0" />
            </a>
          </div>

          <div className="mt-1.5 flex flex-wrap items-center gap-2 rounded border border-slate-800/80 bg-[#0a1220] px-2 py-1.5 font-mono text-xs tabular-nums">
            <span className="text-slate-200">
              <strong>{reservoirSummary.total}</strong> hồ quan trắc
            </span>
            {reservoirSummary.avgUsefulStoragePct !== undefined && (
              <span className="text-slate-300">
                · Tích nước hữu ích TB{' '}
                <strong className="text-cyan-300">{reservoirSummary.avgUsefulStoragePct.toFixed(1)}%</strong>
              </span>
            )}
            {reservoirSummary.spillingCount > 0 ? (
              <span className="inline-flex items-center gap-1 rounded border border-rose-500/50 bg-rose-500/20 px-1.5 py-0.5 font-bold text-rose-200">
                <Warning size={11} weight="fill" />
                <span>{reservoirSummary.spillingCount} hồ đang xả tràn</span>
              </span>
            ) : (
              <span className="rounded border border-emerald-500/40 bg-emerald-500/12 px-1.5 py-0.5 text-emerald-300">
                0 hồ xả tràn
              </span>
            )}
          </div>

          <div className="mt-1.5 overflow-x-auto">
            <table className="w-full border-collapse text-left font-mono text-xs tabular-nums">
              <thead>
                <tr className="border-b border-slate-800 text-[11px] text-slate-400">
                  <th className="py-1 pr-2 font-medium">Hồ / Khu vực</th>
                  <th className="px-1.5 py-1 text-right font-medium">Mực nước / Bình thường (m)</th>
                  <th className="px-1.5 py-1 text-right font-medium">Nước về (m³/s)</th>
                  <th className="py-1 pl-1.5 text-right font-medium">Nước xả / Cửa tràn</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-800/70">
                {(showAllReservoirs ? reservoirSummary.sorted : reservoirSummary.compactRows).map((dam) => {
                  const openGates = (dam.deepGatesOpen ?? 0) + (dam.surfaceGatesOpen ?? 0);
                  return (
                    <tr
                      key={dam.id}
                      className={dam.isSpilling ? 'bg-rose-950/25 text-rose-100' : 'text-slate-200'}
                    >
                      <td className="py-1.5 pr-2 font-sans">
                        <div className="flex flex-wrap items-center gap-1">
                          <span className="font-semibold">{dam.name}</span>
                          {dam.isSpilling && (
                            <span className="whitespace-nowrap rounded border border-rose-500/50 bg-rose-500/20 px-1.5 py-0.5 font-sans text-xs font-semibold leading-none text-rose-200">
                              {openGates > 0 ? `Xả ${openGates} cửa` : 'Xả tràn'}
                            </span>
                          )}
                        </div>
                        <div className="text-[11px] text-slate-400">{dam.region}</div>
                      </td>
                      <td className="px-1.5 py-1.5 text-right">
                        <div>
                          {dam.waterLevelM !== undefined ? dam.waterLevelM.toFixed(2) : '—'}
                          {dam.normalLevelM !== undefined ? `/${dam.normalLevelM}` : ''}
                        </div>
                        {dam.usefulStoragePct !== undefined && (
                          <div className="text-[11px] text-cyan-300">{dam.usefulStoragePct}%</div>
                        )}
                      </td>
                      <td className="px-1.5 py-1.5 text-right text-slate-300">
                        {dam.inflowM3s !== undefined ? Math.round(dam.inflowM3s).toLocaleString('vi-VN') : '—'}
                      </td>
                      <td className="py-1.5 pl-1.5 text-right">
                        <div>
                          {dam.totalDischargeM3s !== undefined
                            ? Math.round(dam.totalDischargeM3s).toLocaleString('vi-VN')
                            : '—'}
                        </div>
                        {(dam.spillwayDischargeM3s ?? 0) > 0 && (
                          <div className="text-[11px] font-semibold text-rose-300">
                            Qxt {Math.round(dam.spillwayDischargeM3s ?? 0).toLocaleString('vi-VN')}
                          </div>
                        )}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>

          {reservoirSummary.total > reservoirSummary.compactRows.length && (
            <div className="mt-1.5 flex items-center justify-between text-xs text-slate-400">
              <button
                type="button"
                onClick={() => setShowAllReservoirs((v) => !v)}
                className="font-medium text-cyan-300 hover:text-cyan-200"
              >
                {showAllReservoirs
                  ? 'Thu gọn bảng hồ trọng điểm'
                  : `Xem tất cả ${reservoirSummary.total} hồ thủy điện`}
              </button>
              <span className="font-mono text-xs tabular-nums">Đơn vị lưu lượng: m³/s</span>
            </div>
          )}
        </div>
      )}

      {/* Clean River Discharge Cards */}
      {vietnamEnv.riverDischarge && vietnamEnv.riverDischarge.length > 0 ? (
        <div className="mt-2 rounded-md border border-slate-800/80 bg-slate-900/70 p-2.5 text-xs text-slate-300">
          <div className="flex items-center justify-between gap-2">
            <span className="inline-flex items-center gap-1.5 text-xs font-semibold text-slate-100">
              <Waves size={13} className="text-cyan-400" />
              Lưu lượng sông mô phỏng 3 ngày (GloFAS)
            </span>
            <span className="text-xs text-slate-400">Tham khảo ô lưới đô thị</span>
          </div>
          <div className="mt-1.5 grid grid-cols-1 gap-1.5 sm:grid-cols-2">
            {vietnamEnv.riverDischarge.map((river) => (
              <div
                key={river.city}
                className="rounded border border-slate-800/80 bg-[#0a1220] px-2 py-1.5 font-mono text-xs"
              >
                <div className="font-semibold text-slate-100">{river.city}</div>
                <div className="mt-0.5 flex flex-wrap gap-x-2 gap-y-0.5 text-slate-400 tabular-nums">
                  {river.forecast.map((day) => (
                    <span key={day.date}>
                      {day.date.slice(5)}:{' '}
                      <strong className="text-slate-200">
                        {Math.round(day.dischargeM3s).toLocaleString('vi-VN')}
                      </strong>{' '}
                      m³/s
                    </span>
                  ))}
                </div>
              </div>
            ))}
          </div>
        </div>
      ) : (
        <p className="mt-1 text-xs text-slate-400">Chưa có lưu lượng mô phỏng gần Hà Nội / TP.HCM.</p>
      )}

      {vietnamEnv.alerts && vietnamEnv.alerts.length > 0 && (
        <div className="mt-2 rounded-md border border-slate-800/80 bg-slate-900/70 px-2.5 py-2">
          <div className="mb-1 flex items-center justify-between text-xs">
            <span className="inline-flex items-center gap-1.5 font-semibold text-slate-100">
              <Warning size={13} weight="duotone" aria-hidden="true" className="shrink-0 text-amber-300" />
              <span>Bản tin cảnh báo KTTV Việt Nam (NCHMF)</span>
            </span>
            <a
              href="https://nchmf.gov.vn"
              target="_blank"
              rel="noreferrer"
              className="inline-flex items-center gap-0.5 font-mono text-xs text-slate-400 hover:text-cyan-300"
            >
              <span>nchmf.gov.vn</span>
              <ArrowSquareOut size={11} aria-hidden="true" className="shrink-0" />
            </a>
          </div>
          <div className="divide-y divide-slate-800/75">
            {vietnamEnv.alerts.slice(0, 3).map((al) => (
              <a
                key={al.id}
                href={safeHref(al.url)}
                target="_blank"
                rel="noreferrer"
                className="flex items-start justify-between gap-2 py-1.5 first:pt-0.5 last:pb-0 transition hover:text-sky-200"
              >
                <div className="min-w-0 flex-1">
                  <span
                    className={`mr-1.5 inline-block rounded border px-1 py-0.5 font-mono text-xs font-bold ${
                      al.severity === 'critical'
                        ? 'border-rose-500/50 bg-rose-500/20 text-rose-200'
                        : al.severity === 'high'
                          ? 'border-amber-500/45 bg-amber-500/18 text-amber-200'
                          : 'border-sky-500/40 bg-sky-500/15 text-sky-200'
                    }`}
                  >
                    {al.badge}
                  </span>
                  <span className="text-xs leading-snug text-slate-200 hover:text-sky-200">
                    {al.title}
                  </span>
                  {al.summary && (
                    <p className="mt-1 line-clamp-3 text-xs leading-relaxed text-slate-400">{al.summary}</p>
                  )}
                </div>
                <span className="shrink-0 font-mono text-xs text-slate-500 tabular-nums">
                  {formatRelativeTime(al.publishedAt)}
                </span>
              </a>
            ))}
          </div>
        </div>
      )}
    </section>
  );
}
