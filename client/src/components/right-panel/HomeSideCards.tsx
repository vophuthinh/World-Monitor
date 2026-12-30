import type { PolicyLegalSnapshot, VietnamEnvSnapshot } from '@shared/types';
import { parsePolicyEffectiveDateMs } from '@shared/policy-forecard';
import { AQI_BADGE_STYLE, VN_ENV_DISPLAY_ORDER } from './shared';
import { WeatherConditionIcon } from '../ui/TacticalIcons';

const DAY_MS = 86_400_000;
const CITY_IDS = ['vn-hcmc', 'vn-hanoi', 'vn-danang'];

export function UpcomingLegalCard({ policy, onPick }: { policy?: PolicyLegalSnapshot; onPick?: (query: string) => void }) {
  const now = Date.now();
  const rows = (policy?.items ?? [])
    .map((item) => ({ item, effMs: parsePolicyEffectiveDateMs(item.effectiveDate) }))
    .filter((r): r is { item: PolicyLegalSnapshot['items'][number]; effMs: number } =>
      r.effMs !== null && r.effMs > now && !!r.item.docCode && (!r.item.effectiveStatus || r.item.effectiveStatus === 'upcoming'))
    .sort((a, b) => a.effMs - b.effMs)
    .slice(0, 5);

  return (
    <section aria-label="Văn bản sắp có hiệu lực" className="rounded-lg border border-slate-800 bg-[#0a1220] p-3">
      <h2 className="sec-title flex items-center gap-1.5 text-[15px] font-bold text-slate-100">Văn bản sắp có hiệu lực</h2>
      {rows.length === 0 ? (
        <p className="mt-2 text-xs text-slate-400">{policy ? 'Chưa có văn bản nào sắp có hiệu lực.' : 'Đang tải văn bản…'}</p>
      ) : (
        <ul className="mt-2 divide-y divide-slate-800">
          {rows.map(({ item, effMs }) => (
            <li key={item.id}>
              <button
                type="button"
                onClick={() => onPick?.(item.docCode || item.title)}
                className="flex w-full items-start gap-3 py-2 text-left"
              >
                <span className="w-16 shrink-0 rounded-md border border-cyan-500/45 bg-cyan-500/15 py-1 text-center text-xs font-semibold tabular-nums text-cyan-200">
                  {Math.ceil((effMs - now) / DAY_MS)} ngày
                </span>
                <span className="min-w-0 flex-1">
                  <span className="line-clamp-2 text-[13px] font-semibold leading-snug text-slate-100">{item.title}</span>
                  <span className="mt-0.5 block text-xs text-slate-400">
                    {[item.docCode, `Hiệu lực ${item.effectiveDate}`].filter(Boolean).join(' · ')}
                  </span>
                </span>
              </button>
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}

export function CityWeatherCard({ env }: { env?: VietnamEnvSnapshot }) {
  const cities = (env?.locations ?? [])
    .filter((l) => CITY_IDS.includes(l.id))
    .sort((a, b) => VN_ENV_DISPLAY_ORDER[a.id]! - VN_ENV_DISPLAY_ORDER[b.id]!);

  return (
    <section aria-label="Thời tiết và không khí" className="rounded-lg border border-slate-800 bg-[#0a1220] p-3">
      <h2 className="sec-title flex items-center gap-1.5 text-[15px] font-bold text-slate-100">Thời tiết &amp; không khí</h2>
      {cities.length === 0 ? (
        <p className="mt-2 text-xs text-slate-400">Đang tải thời tiết…</p>
      ) : (
        <ul className="mt-2 divide-y divide-slate-800">
          {cities.map((c) => {
            const aqi = c.aqiBand ? AQI_BADGE_STYLE[c.aqiBand] : null;
            return (
              <li key={c.id} className="flex items-center gap-3 py-2">
                <WeatherConditionIcon code={c.weatherCode} stormWarning={c.stormWarning} size={22} />
                <div className="min-w-0 flex-1">
                  <div className="text-[13px] font-semibold text-slate-100">{c.name}</div>
                  <div className="text-xs text-slate-400">
                    {[c.weatherLabel, c.rainProbPct !== undefined ? `Mưa ${Math.round(c.rainProbPct)}%` : null]
                      .filter(Boolean)
                      .join(' · ')}
                  </div>
                </div>
                <span className="text-lg font-semibold tabular-nums text-slate-100">{Math.round(c.tempC)}°</span>
                {aqi && c.usAqi !== undefined && (
                  <span className={`w-24 shrink-0 rounded-md border py-1 text-center text-xs font-semibold tabular-nums ${aqi.cls}`}>
                    AQI {c.usAqi} · {aqi.label}
                  </span>
                )}
              </li>
            );
          })}
        </ul>
      )}
    </section>
  );
}
