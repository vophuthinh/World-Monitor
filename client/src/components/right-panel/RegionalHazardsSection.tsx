import { useMemo, useState } from 'react';
import {
  ArrowsClockwise,
  ArrowSquareOut,
  FirstAidKit,
  Flame,
  Hurricane,
  Pulse,
  Warning,
} from '@phosphor-icons/react';
import type { CollectorId, GeoPointFeature, SeverityLevel } from '@shared/types';
import { safeHref } from '../../lib/safe-href';
import { TAG, formatRelativeTime } from './shared';

export type HazardFilterTab = 'all' | 'cyclone_natural' | 'earthquake' | 'who_don';

export type HazardKind = 'cyclone_natural' | 'earthquake' | 'who_don';

export interface RankedHazardItem {
  feature: GeoPointFeature;
  kind: HazardKind;
  isRegional: boolean;
  isCyclone: boolean;
  isFirms: boolean;
  priorityScore: number;
}

/** Vietnam, Biển Đông, ASEAN & East Asia primary watch box (`lat 0..30, lon 92..135`). */
export function isRegionalAsiaEastSeaHazard(lat: number, lon: number): boolean {
  return lat >= 0 && lat <= 30 && lon >= 92 && lon <= 135;
}

function classifyHazardKind(f: GeoPointFeature): HazardKind {
  if (f.meta?.eventType === 'disease_outbreak' || f.source === 'WHO DON') {
    return 'who_don';
  }
  if (f.layer === 'earthquakes') {
    return 'earthquake';
  }
  return 'cyclone_natural';
}

function isActiveCycloneFeature(f: GeoPointFeature): boolean {
  if (
    f.source === 'JMA Typhoon' ||
    f.source === 'JTWC' ||
    f.source === 'HKO' ||
    f.source === 'NOAA National Hurricane Center'
  ) {
    return true;
  }
  return f.category === 'severeStorms' && /\b(bão|typhoon|cyclone|hurricane|tropical storm)\b/i.test(`${f.title} ${f.subtitle ?? ''}`);
}

function severityBonus(sev: SeverityLevel): number {
  if (sev === 'critical') return 95;
  if (sev === 'high') return 65;
  if (sev === 'medium') return 35;
  return 10;
}

export function buildRankedHazards(
  earthquakes: readonly GeoPointFeature[] = [],
  natural: readonly GeoPointFeature[] = [],
): RankedHazardItem[] {
  const candidates: RankedHazardItem[] = [];

  for (const eq of earthquakes) {
    const isRegional = isRegionalAsiaEastSeaHazard(eq.lat, eq.lon);
    const mag = eq.magnitude ?? Number(eq.meta?.magnitude ?? 0);
    const tsunami = Boolean(eq.meta?.tsunami);
    // Filter out minor global micro-quakes: keep M4.5+ regional, M5.5+ global, or tsunami alerts
    if (!((isRegional && mag >= 4.5) || mag >= 5.5 || tsunami)) {
      continue;
    }
    const priorityScore =
      (isRegional ? 620 : 220) +
      (tsunami ? 450 : 0) +
      (mag >= 6.0 ? 180 : mag >= 5.5 ? 90 : 40) +
      severityBonus(eq.severity);

    candidates.push({
      feature: eq,
      kind: 'earthquake',
      isRegional,
      isCyclone: false,
      isFirms: false,
      priorityScore,
    });
  }

  for (const nat of natural) {
    const kind = classifyHazardKind(nat);
    const isRegional = isRegionalAsiaEastSeaHazard(nat.lat, nat.lon);
    const isCyclone = kind === 'cyclone_natural' && isActiveCycloneFeature(nat);
    const isFirms = nat.id.startsWith('firms:') || nat.source.includes('FIRMS');

    let priorityScore = severityBonus(nat.severity);
    if (isCyclone && isRegional) {
      priorityScore += 1200;
    } else if (isCyclone) {
      priorityScore += 760;
    } else if (kind === 'who_don') {
      priorityScore += isRegional ? 720 : 280;
    } else if (isFirms) {
      priorityScore += isRegional ? 440 : 120;
    } else {
      priorityScore += isRegional ? 640 : 240;
    }

    candidates.push({
      feature: nat,
      kind,
      isRegional,
      isCyclone,
      isFirms,
      priorityScore,
    });
  }

  return candidates.sort(
    (a, b) => b.priorityScore - a.priorityScore || b.feature.timestamp - a.feature.timestamp,
  );
}

function sourceShortBadge(item: RankedHazardItem): { label: string; cls: string } {
  const f = item.feature;
  if (item.kind === 'who_don') {
    return { label: 'WHO DON', cls: TAG.teal };
  }
  if (item.kind === 'earthquake') {
    const mag = f.magnitude ?? Number(f.meta?.magnitude ?? 0);
    return {
      label: mag > 0 ? `USGS M${mag.toFixed(1)}` : 'USGS',
      cls: f.severity === 'critical' ? TAG.rose : TAG.amber,
    };
  }
  if (f.source === 'JMA Typhoon') return { label: 'JMA BÃO', cls: TAG.rose };
  if (f.source === 'JTWC') return { label: 'JTWC', cls: TAG.rose };
  if (f.source === 'HKO') return { label: 'HKO BIỂN ĐÔNG', cls: TAG.rose };
  if (f.source.includes('NHC')) return { label: 'NOAA NHC', cls: TAG.orange };
  if (f.source.includes('GDACS')) return { label: 'GDACS', cls: f.severity === 'critical' ? TAG.rose : TAG.orange };
  if (item.isFirms) return { label: 'NASA FIRMS', cls: TAG.orange };
  if (f.source.includes('EONET')) return { label: 'NASA EONET', cls: TAG.sky };
  if (f.source.includes('NWS')) return { label: 'NOAA NWS', cls: TAG.amber };
  return { label: f.source.slice(0, 14), cls: TAG.cyan };
}

export interface RegionalHazardsSectionProps {
  earthquakes?: readonly GeoPointFeature[];
  natural?: readonly GeoPointFeature[];
  onForceRefresh?: (collectorId: CollectorId | 'polymarket-news') => void;
  refreshingIds?: ReadonlySet<string>;
}

export function RegionalHazardsSection({
  earthquakes = [],
  natural = [],
  onForceRefresh,
  refreshingIds,
}: RegionalHazardsSectionProps) {
  const [activeTab, setActiveTab] = useState<HazardFilterTab>('all');
  const [expanded, setExpanded] = useState(false);

  const ranked = useMemo(
    () => buildRankedHazards(earthquakes, natural),
    [earthquakes, natural],
  );

  const counts = useMemo(() => {
    let cycloneNatural = 0;
    let quakes = 0;
    let who = 0;
    let regional = 0;
    let activeCyclones = 0;
    for (const item of ranked) {
      if (item.isRegional) regional += 1;
      if (item.isCyclone) activeCyclones += 1;
      if (item.kind === 'cyclone_natural') cycloneNatural += 1;
      else if (item.kind === 'earthquake') quakes += 1;
      else who += 1;
    }
    return { cycloneNatural, quakes, who, regional, activeCyclones };
  }, [ranked]);

  const filteredItems = useMemo(() => {
    const maxFirms = activeTab === 'all' ? 3 : 6;
    let firmsIncluded = 0;
    const out: RankedHazardItem[] = [];
    for (const item of ranked) {
      if (activeTab !== 'all' && item.kind !== activeTab) continue;
      if (item.isFirms) {
        if (firmsIncluded >= maxFirms) continue;
        firmsIncluded += 1;
      }
      out.push(item);
    }
    return out;
  }, [ranked, activeTab]);

  const defaultLimit = 8;
  const visibleItems = expanded ? filteredItems.slice(0, 18) : filteredItems.slice(0, defaultLimit);
  const isRefreshing =
    Boolean(refreshingIds?.has('natural-events')) || Boolean(refreshingIds?.has('earthquakes'));

  return (
    <section className="rounded-lg border border-slate-800 bg-[#0a1220] p-3">
      <div className="flex flex-wrap items-center justify-between gap-1.5">
        <h2 className="sec-title flex items-center gap-1.5 text-[17px] font-semibold text-slate-100">
          <Hurricane size={15} className="text-amber-400" weight="fill" />
          <span>Thiên tai · Động đất · Dịch tễ Khu vực &amp; Toàn cầu</span>
        </h2>
        <div className="flex items-center gap-1">
          {counts.activeCyclones > 0 && (
            <span className="inline-flex items-center gap-1 rounded border border-rose-500/55 bg-rose-500/20 px-1.5 py-0.5 font-mono text-xs font-bold text-rose-200">
              <Warning size={11} weight="fill" />
              <span>{counts.activeCyclones} xoáy thuận nhiệt đới</span>
            </span>
          )}
          {counts.regional > 0 && (
            <span className="rounded border border-cyan-500/45 bg-cyan-500/15 px-1.5 py-0.5 font-mono text-xs font-semibold text-cyan-200">
              {counts.regional} Khu vực VN/ĐNÁ
            </span>
          )}
          {onForceRefresh && (
            <button
              type="button"
              onClick={() => {
                onForceRefresh('natural-events');
                onForceRefresh('earthquakes');
              }}
              aria-label="Làm mới cảnh báo thiên tai, động đất và dịch tễ"
              title="Làm mới JMA/JTWC/HKO, GDACS, EONET, FIRMS, USGS & WHO DON"
              className="inline-flex min-w-8 items-center justify-center rounded border border-slate-800 bg-slate-900/75 px-1.5 py-0.5 text-slate-300 sm:min-w-6 transition hover:border-cyan-500/45 hover:text-cyan-200"
            >
              <ArrowsClockwise size={11} className={isRefreshing ? 'animate-spin text-cyan-300' : ''} />
            </button>
          )}
        </div>
      </div>

      {/* Filter Tabs */}
      <div className="mt-2 flex flex-wrap gap-1 text-xs" role="group" aria-label="Bộ lọc cảnh báo thiên tai và dịch tễ">
        {(
          [
            ['all', `Tất cả (${ranked.length})`],
            ['cyclone_natural', `Bão & Thiên tai (${counts.cycloneNatural})`],
            ['earthquake', `Động đất USGS (${counts.quakes})`],
            ['who_don', `Dịch tễ WHO (${counts.who})`],
          ] as const
        ).map(([id, label]) => (
          <button
            key={id}
            type="button"
            aria-pressed={activeTab === id}
            onClick={() => {
              setActiveTab(id);
              setExpanded(false);
            }}
            className={`rounded border px-2 py-0.5 font-medium transition ${
              activeTab === id
                ? 'border-cyan-500/50 bg-cyan-500/15 font-semibold text-cyan-200'
                : 'border-slate-800 bg-slate-900/70 text-slate-400 hover:border-slate-700 hover:text-slate-200'
            }`}
          >
            {label}
          </button>
        ))}
      </div>

      {visibleItems.length === 0 ? (
        <p className="mt-2.5 rounded-md border border-slate-800/80 bg-slate-900/60 px-3 py-2.5 text-xs text-slate-400">
          Chưa ghi nhận cảnh báo thiên tai, động đất lớn (M4.5+ khu vực / M5.5+ toàn cầu) hoặc bản tin dịch tễ WHO mới trong nhóm này.
        </p>
      ) : (
        <div className="mt-2 divide-y divide-slate-800/80 rounded-md border border-slate-800/80 bg-slate-900/70">
          {visibleItems.map((item) => {
            const { feature } = item;
            const badge = sourceShortBadge(item);
            const href = safeHref(feature.url);
            const whoSummary =
              item.kind === 'who_don' && typeof feature.meta?.summary === 'string'
                ? feature.meta.summary
                : null;
            const subtext = whoSummary || feature.subtitle;

            const icon =
              item.kind === 'who_don' ? (
                <FirstAidKit size={13} weight="fill" className="mt-0.5 shrink-0 text-teal-300" />
              ) : item.kind === 'earthquake' ? (
                <Pulse size={13} weight="bold" className="mt-0.5 shrink-0 text-amber-300" />
              ) : item.isFirms ? (
                <Flame size={13} weight="fill" className="mt-0.5 shrink-0 text-orange-400" />
              ) : (
                <Hurricane size={13} weight="fill" className="mt-0.5 shrink-0 text-rose-300" />
              );

            const content = (
              <>
                <div className="flex min-w-0 flex-1 items-start gap-2">
                  {icon}
                  <div className="min-w-0 flex-1">
                    <div className="flex flex-wrap items-center gap-1">
                      <span className={`rounded px-1.5 py-0.5 font-mono text-[11px] font-bold ${badge.cls}`}>
                        {badge.label}
                      </span>
                      {item.isRegional && (
                        <span className="rounded border border-emerald-500/45 bg-emerald-500/15 px-1.5 py-0.5 font-mono text-[11px] font-bold text-emerald-200">
                          BIỂN ĐÔNG · ĐNÁ
                        </span>
                      )}
                      {feature.severity === 'critical' && (
                        <span className="rounded border border-rose-500/50 bg-rose-500/20 px-1 py-0.5 font-mono text-[11px] font-bold text-rose-200">
                          KHẨN CẤP
                        </span>
                      )}
                    </div>
                    <div className="mt-1 text-xs font-semibold leading-snug text-slate-100 group-hover:text-cyan-200">
                      {feature.title}
                    </div>
                    {subtext && (
                      <p className="mt-0.5 line-clamp-2 text-xs leading-snug text-slate-400">
                        {subtext}
                      </p>
                    )}
                  </div>
                </div>
                <div className="flex shrink-0 flex-col items-end gap-1 font-mono text-xs text-slate-500 tabular-nums">
                  <span>{formatRelativeTime(feature.timestamp)}</span>
                  {href && (
                    <ArrowSquareOut
                      size={12}
                      aria-hidden="true"
                      className="text-slate-500 transition group-hover:text-cyan-300"
                    />
                  )}
                </div>
              </>
            );

            return href ? (
              <a
                key={feature.id}
                href={href}
                target="_blank"
                rel="noopener noreferrer"
                className="group flex items-start justify-between gap-2 px-2.5 py-2 transition hover:bg-slate-800/50"
              >
                {content}
              </a>
            ) : (
              <div
                key={feature.id}
                className="flex items-start justify-between gap-2 px-2.5 py-2"
              >
                {content}
              </div>
            );
          })}
        </div>
      )}

      {filteredItems.length > defaultLimit && (
        <div className="mt-1.5 flex items-center justify-between text-xs text-slate-400">
          <button
            type="button"
            onClick={() => setExpanded((v) => !v)}
            className="font-medium text-cyan-300 hover:text-cyan-200"
          >
            {expanded
              ? 'Thu gọn danh sách'
              : `Xem thêm ${Math.min(filteredItems.length, 18) - defaultLimit} cảnh báo`}
          </button>
          <span className="font-mono tabular-nums">
            {visibleItems.length}/{filteredItems.length} sự kiện
          </span>
        </div>
      )}
    </section>
  );
}
