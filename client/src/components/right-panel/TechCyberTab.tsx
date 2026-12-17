import { Fragment, memo, useCallback, useDeferredValue, useEffect, useMemo, useRef, useState } from 'react';
import { createSearchMatcher } from '@shared/search';
import { matchThreatActorProfile } from '@shared/registries/misp-galaxy-profiles';
import {
  ArrowSquareOut,
  Atom,
  Brain,
  Cpu,
  Fire,
  GithubLogo,
  MagnifyingGlass,
  ShieldCheck,
  ShieldWarning,
  SquaresFour,
  Star,
  Translate,
} from '@phosphor-icons/react';
import type {
  AiBubbleSnapshot,
  CloudflareRadarSnapshot,
  CollectorId,
  ForecastVerificationSummary,
  GeoPointFeature,
  IocLookupResult,
  MicrosoftTechPillar,
  TechCyberSnapshot,
  TechSubCategory,
} from '@shared/types';
import { CyberExploitForecardSection } from './CyberExploitForecardSection';
import { IocCyberPanel } from './IocCyberPanel';
import { CloudflareRadarSection } from './CloudflareRadarSection';
import { GithubTrendingPanel } from './GithubTrendingPanel';
import { AiBubbleSection } from './AiBubbleSection';
import { AiModelsRadarPanel } from './AiModelsRadarPanel';
import {
  MicrosoftTechPanel,
  type MsOriginFilter,
  type MsPillarFilter,
  type MsTopicFilter,
} from './MicrosoftTechPanel';
import { MicrosoftLogoIcon, VietnamFlagIcon } from '../ui/TacticalIcons';
import { techBadgeStyle } from './shared';
import { DayHeading, ItemTime, dayKeyOf, sortNewestFirst, startsNewDay } from './day-groups';
import { safeHref } from '../../lib/safe-href';

export interface TechCyberJumpPayload {
  seq: number;
  query?: string;
  scanIoc?: string;
}

export interface TechCyberTabProps {
  techCyber?: TechCyberSnapshot;
  aiBubble?: AiBubbleSnapshot;
  cyberThreats: GeoPointFeature[];
  cloudflareRadar?: CloudflareRadarSnapshot;
  forecastVerification?: ForecastVerificationSummary;
  refreshingIds?: ReadonlySet<string>;
  onForceRefresh?: (collectorId: CollectorId | 'polymarket-news') => void;
  translateVi: boolean;
  onToggleTranslateVi: () => void;
  jumpPayload: TechCyberJumpPayload | null;
  onConsumeJump?: (seq: number) => void;
}

const MS_ALL_VIEW_CAP = 20;

const TechCyberTab = memo(function TechCyberTab({
  techCyber,
  aiBubble,
  cyberThreats,
  cloudflareRadar,
  forecastVerification,
  refreshingIds,
  onForceRefresh,
  translateVi,
  onToggleTranslateVi,
  jumpPayload,
  onConsumeJump,
}: TechCyberTabProps) {
  const [techFilter, setTechFilter] = useState<'all' | TechSubCategory>('all');
  const [msTopicFilter, setMsTopicFilter] = useState<MsTopicFilter>('all');
  const [msPillarFilter, setMsPillarFilter] = useState<MsPillarFilter>('all');
  const [msOriginFilter, setMsOriginFilter] = useState<MsOriginFilter>('all');
  const [ghTrendingPeriod, setGhTrendingPeriod] = useState<'daily' | 'weekly'>('daily');
  const [mitreFilter, setMitreFilter] = useState<string | null>(null);
  const [techQuery, setTechQuery] = useState('');
  const [visibleLimit, setVisibleLimit] = useState(25);

  const [iocQuery, setIocQuery] = useState('');
  const [iocLoading, setIocLoading] = useState(false);
  const [iocError, setIocError] = useState<string | null>(null);
  const [iocResult, setIocResult] = useState<IocLookupResult | null>(null);

  const iocAbortRef = useRef<AbortController | null>(null);
  const iocPanelAnchorRef = useRef<HTMLDivElement | null>(null);
  const lastJumpSeqRef = useRef<number>(0);
  const deferredTechQuery = useDeferredValue(techQuery);

  useEffect(() => {
    return () => {
      iocAbortRef.current?.abort();
    };
  }, []);

  useEffect(() => {
    setVisibleLimit(25);
  }, [techFilter, msTopicFilter, msPillarFilter, msOriginFilter, mitreFilter, deferredTechQuery]);

  const runIocScan = useCallback(
    async (overrideQuery?: string) => {
      const target = (overrideQuery ?? iocQuery).trim();
      if (!target) return;
      if (overrideQuery) setIocQuery(overrideQuery);
      iocAbortRef.current?.abort();
      const ctrl = new AbortController();
      iocAbortRef.current = ctrl;
      setIocLoading(true);
      setIocError(null);
      try {
        const resp = await fetch(`/api/ioc-lookup?q=${encodeURIComponent(target)}`, {
          signal: ctrl.signal,
        });
        const body = (await resp.json()) as IocLookupResult & { error?: string };
        if (!resp.ok || body.error) {
          throw new Error(body.error || `HTTP ${resp.status}`);
        }
        if (!ctrl.signal.aborted) {
          setIocResult(body);
        }
      } catch (err) {
        if (ctrl.signal.aborted) return;
        setIocResult(null);
        setIocError(err instanceof Error ? err.message : 'Không thể quét IOC/CVE');
      } finally {
        if (iocAbortRef.current === ctrl) {
          setIocLoading(false);
        }
      }
    },
    [iocQuery],
  );

  const handleForecardScanIoc = useCallback(
    (cveId: string) => {
      setTechFilter('cyber');
      setMsTopicFilter('all');
      setMsPillarFilter('all');
      setMsOriginFilter('all');
      void runIocScan(cveId);
      setTimeout(() => {
        iocPanelAnchorRef.current?.scrollIntoView?.({ behavior: 'smooth', block: 'nearest' });
      }, 0);
    },
    [runIocScan],
  );

  useEffect(() => {
    if (!jumpPayload || jumpPayload.seq === lastJumpSeqRef.current) return;
    lastJumpSeqRef.current = jumpPayload.seq;
    if (jumpPayload.scanIoc) {
      setTechFilter('cyber');
      setMsTopicFilter('all');
      setMsPillarFilter('all');
      setMsOriginFilter('all');
      void runIocScan(jumpPayload.scanIoc);
    } else if (jumpPayload.query !== undefined) {
      setTechFilter('all');
      setMsTopicFilter('all');
      setMsPillarFilter('all');
      setMsOriginFilter('all');
      setMitreFilter(null);
      setTechQuery(jumpPayload.query);
    }
    onConsumeJump?.(jumpPayload.seq);
  }, [jumpPayload, onConsumeJump, runIocScan]);

  const techItems = techCyber?.items ?? [];

  const techCounts = useMemo(() => {
    let ai = 0;
    let github_release = 0;
    let cyber = 0;
    let tech_infra = 0;
    let microsoft = 0;
    let msProductNews = 0;
    let msUseCases = 0;
    let msLearn = 0;
    let msOfficial = 0;
    let msCommunity = 0;
    const msPillars: Record<MicrosoftTechPillar, number> = {
      ai_copilot: 0,
      azure_cloud: 0,
      security_it: 0,
      data_bizapps: 0,
      dev_oss: 0,
    };
    let vn_tech = 0;
    let quantum = 0;
    for (const item of techItems) {
      if (item.subCategory === 'ai') ai += 1;
      else if (item.subCategory === 'github_release') github_release += 1;
      else if (item.subCategory === 'cyber') cyber += 1;
      else if (item.subCategory === 'microsoft') {
        microsoft += 1;
        if (item.msTopic === 'use_cases') msUseCases += 1;
        else if (item.msTopic === 'ms_learn') msLearn += 1;
        else msProductNews += 1;
        if (item.msOrigin === 'community') msCommunity += 1;
        else msOfficial += 1;
        if (item.msPillar) msPillars[item.msPillar] += 1;
      } else if (item.subCategory === 'vn_tech') vn_tech += 1;
      else if (item.subCategory === 'quantum') quantum += 1;
      else tech_infra += 1;
    }
    return {
      ai,
      github_release,
      cyber,
      tech_infra,
      microsoft,
      msProductNews,
      msUseCases,
      msLearn,
      msOfficial,
      msCommunity,
      msPillars,
      vn_tech,
      quantum,
    };
  }, [techItems]);

  const ghTrendingDaily = techCyber?.githubTrending?.daily ?? [];
  const ghTrendingWeekly = techCyber?.githubTrending?.weekly ?? [];
  const activeGhTrending = ghTrendingPeriod === 'daily' ? ghTrendingDaily : ghTrendingWeekly;

  const techSearchMatcher = useMemo(
    () => (deferredTechQuery.trim() ? createSearchMatcher(deferredTechQuery) : null),
    [deferredTechQuery],
  );

  const filteredGhTrending = useMemo(() => {
    if (!techSearchMatcher) return activeGhTrending;
    return activeGhTrending.filter((repo) =>
      techSearchMatcher(
        `${repo.fullName} ${repo.description} ${repo.descriptionVi ?? ''} ${repo.language ?? ''}`,
      ),
    );
  }, [activeGhTrending, techSearchMatcher]);

  const filteredFrontierModels = useMemo(() => {
    const raw = techCyber?.frontierModels ?? [];
    if (!techSearchMatcher) return raw;
    return raw.filter((m) => techSearchMatcher(`${m.id} ${m.name} ${m.provider}`));
  }, [techCyber?.frontierModels, techSearchMatcher]);

  const filteredHfTrendingModels = useMemo(() => {
    const raw = techCyber?.hfTrendingModels ?? [];
    if (!techSearchMatcher) return raw;
    return raw.filter((m) =>
      techSearchMatcher(`${m.id} ${m.pipelineTag ?? ''} ${m.libraryName ?? ''}`),
    );
  }, [techCyber?.hfTrendingModels, techSearchMatcher]);

  const filteredTech = useMemo(() => {
    // In the unfiltered "Tất cả" view Microsoft has ~4x the volume of AI, so only its newest items show; the Microsoft filter and search still reach all of them.
    const capMicrosoft = techFilter === 'all' && !mitreFilter && !techSearchMatcher;
    const msKept = new Set(
      capMicrosoft
        ? sortNewestFirst(techItems.filter((i) => i.subCategory === 'microsoft'), (x) => x.publishedAt)
            .slice(0, MS_ALL_VIEW_CAP)
            .map((i) => i.id)
        : [],
    );
    return techItems.filter((item) => {
      if (capMicrosoft && item.subCategory === 'microsoft' && !msKept.has(item.id)) return false;
      if (techFilter !== 'all' && item.subCategory !== techFilter) return false;
      if (
        techFilter === 'microsoft' &&
        msTopicFilter !== 'all' &&
        (item.msTopic ?? 'product_news') !== msTopicFilter
      ) {
        return false;
      }
      if (
        techFilter === 'microsoft' &&
        msPillarFilter !== 'all' &&
        item.msPillar !== msPillarFilter
      ) {
        return false;
      }
      if (
        techFilter === 'microsoft' &&
        msOriginFilter !== 'all' &&
        (item.msOrigin ?? 'official') !== msOriginFilter
      ) {
        return false;
      }
      if (mitreFilter && !(item.mitreTtps ?? []).some((t) => t.id === mitreFilter)) return false;
      if (
        techSearchMatcher &&
        !techSearchMatcher(
          `${item.title} ${item.titleVi ?? ''} ${item.source} ${item.cveId ?? ''} ${item.matchedLocation ?? ''}`,
        )
      ) {
        return false;
      }
      return true;
    });
  }, [techItems, techFilter, msTopicFilter, msPillarFilter, msOriginFilter, mitreFilter, techSearchMatcher]);
  const sortedTech = useMemo(() => sortNewestFirst([...filteredTech], (x) => x.publishedAt), [filteredTech]);

  return (
    <div className="min-h-0 flex-1 overflow-y-auto bg-[#0a1220]">
      <div className="space-y-2 border-b border-slate-800 bg-[#0a1220] p-3">
        <div className="flex flex-wrap items-baseline justify-between gap-2">
          <h2 className="text-[17px] font-semibold text-slate-100">Công nghệ &amp; an ninh mạng</h2>
          <span className="text-xs text-slate-400">Chọn chủ đề, tìm bản tin hoặc quét IOC</span>
        </div>
        <div className="flex flex-wrap items-center justify-between gap-1.5 rounded-md border border-slate-800/80 bg-slate-900/70 px-2.5 py-1.5">
          <div className="flex flex-wrap items-center gap-1.5 font-mono text-xs">
            {(techCyber?.infraStatus ?? []).map((st) => {
              const dotClass =
                st.level === 'operational'
                  ? 'bg-emerald-400'
                  : st.level === 'degraded'
                    ? 'bg-amber-400'
                    : 'bg-rose-500';
              const pillClass =
                st.level === 'operational'
                  ? 'border border-slate-800 bg-[#0a1220] text-slate-300 hover:text-slate-50'
                  : st.level === 'degraded'
                    ? 'border border-amber-500/50 bg-amber-500/20 text-amber-200'
                    : 'border border-rose-500/50 bg-rose-500/20 text-rose-200';
              return (
                <a
                  key={st.name}
                  href={safeHref(st.url)}
                  target="_blank"
                  rel="noreferrer"
                  title={`${st.name}: ${st.description}`}
                  className={`inline-flex items-center gap-1 rounded px-1.5 py-0.5 transition ${pillClass}`}
                >
                  <span className={`h-1.5 w-1.5 rounded-full ${dotClass}`} />
                  <span>{st.name}</span>
                  <span>· {st.level === 'operational' ? 'bình thường' : st.level === 'degraded' ? 'gián đoạn một phần' : 'gián đoạn'}</span>
                </a>
              );
            })}
            <span className="rounded border border-slate-800 bg-[#0a1220] px-1.5 py-0.5 text-slate-300">
              {techCyber ? `${techCyber.activeSourceCount} nguồn` : 'Chưa có thông tin nguồn'}
            </span>
          </div>

          <button
            type="button"
            aria-pressed={translateVi}
            onClick={onToggleTranslateVi}
            className={`inline-flex items-center gap-1 rounded border px-2 py-0.5 font-mono text-xs font-semibold transition ${
              translateVi
                ? 'border-cyan-500/50 bg-cyan-500/20 text-cyan-200 hover:bg-cyan-500/25'
                : 'border-slate-800 bg-[#0a1220] text-slate-400 hover:text-slate-200'
            }`}
          >
            <Translate size={12} weight="bold" />
            <span>{translateVi ? 'Dịch VI: BẬT' : 'Dịch VI: TẮT'}</span>
          </button>
        </div>

        <div className="flex flex-wrap gap-1">
          {(
            [
              {
                id: 'all',
                label: `Tất cả (${techItems.length})`,
                icon: <SquaresFour size={13} weight="duotone" aria-hidden="true" className="shrink-0 text-slate-300" />,
              },
              {
                id: 'ai',
                label: `AI & ML (${techCounts.ai})`,
                icon: <Brain size={13} weight="duotone" aria-hidden="true" className="shrink-0 text-sky-300" />,
              },
              {
                id: 'github_release',
                label: `GitHub (${(ghTrendingDaily.length || ghTrendingWeekly.length) + techCounts.github_release})`,
                icon: <GithubLogo size={13} weight="duotone" aria-hidden="true" className="shrink-0 text-emerald-300" />,
              },
              {
                id: 'cyber',
                label: `Cyber · NVD (${techCounts.cyber})`,
                icon: <ShieldCheck size={13} weight="duotone" aria-hidden="true" className="shrink-0 text-rose-300" />,
              },
              {
                id: 'tech_infra',
                label: `Chip · Cloud (${techCounts.tech_infra})`,
                icon: <Cpu size={13} weight="duotone" aria-hidden="true" className="shrink-0 text-cyan-300" />,
              },
              {
                id: 'quantum',
                label: `Lượng tử (${techCounts.quantum})`,
                icon: <Atom size={13} weight="duotone" aria-hidden="true" className="shrink-0 text-amber-300" />,
              },
              {
                id: 'microsoft',
                label: `Microsoft (${techCounts.microsoft})`,
                icon: <MicrosoftLogoIcon size={12} />,
              },
              {
                id: 'vn_tech',
                label: `Công nghệ VN (${techCounts.vn_tech})`,
                icon: <VietnamFlagIcon size={13} />,
              },
            ] as const
          ).map((cat) => (
            <button
              key={cat.id}
              type="button"
              aria-pressed={techFilter === cat.id}
              onClick={() => {
                setTechFilter(cat.id);
                if (cat.id !== 'microsoft') {
                  setMsTopicFilter('all');
                  setMsPillarFilter('all');
                  setMsOriginFilter('all');
                }
                // MITRE tags exist only on cyber items.
                if (cat.id !== 'cyber') setMitreFilter(null);
              }}
              className={`inline-flex min-h-9 items-center gap-1.5 rounded border px-2 py-1 text-xs font-medium transition sm:min-h-0 ${
                techFilter === cat.id
                  ? 'border-cyan-500/50 bg-cyan-500/20 font-semibold text-cyan-200'
                  : 'border-slate-800 bg-slate-900/70 text-slate-400 hover:text-slate-200'
              }`}
            >
              {cat.icon}
              <span>{cat.label}</span>
            </button>
          ))}
        </div>

        {mitreFilter && (
          <div className="flex items-center justify-between rounded-md border border-rose-500/50 bg-rose-500/20 px-2.5 py-1 font-mono text-xs text-rose-200">
            <span>
              Đang lọc theo kỹ thuật MITRE ATT&amp;CK: <strong>{mitreFilter}</strong>
            </span>
            <button
              type="button"
              onClick={() => setMitreFilter(null)}
              className="rounded border border-rose-400/40 px-1.5 py-0.5 hover:bg-rose-500/25"
            >
              Xóa lọc ×
            </button>
          </div>
        )}

        <AiBubbleSection aiBubble={aiBubble} translateVi={translateVi} />

        <div className="relative">
          <MagnifyingGlass
            size={13}
            aria-hidden="true"
            className="pointer-events-none absolute left-2.5 top-1/2 -translate-y-1/2 text-slate-500"
          />
          <input
            id="tech-cyber-search"
            name="techQuery"
            type="text"
            value={techQuery}
            onChange={(e) => setTechQuery(e.target.value)}
            placeholder="Tìm Microsoft, MS Learn, GitHub Trending, OpenAI, lỗ hổng CVE..."
            aria-label="Tìm tin AI Machine Learning An ninh mạng"
            className="min-h-9 w-full rounded-md border border-slate-800 bg-slate-900/70 py-1.5 pl-7 pr-7 text-base text-slate-100 placeholder:text-slate-500 focus:border-cyan-400 focus:outline-none sm:min-h-0 sm:text-xs"
          />
          {techQuery && (
            <button
              type="button"
              aria-label="Xóa từ khóa tìm kiếm"
              onClick={() => setTechQuery('')}
              className="absolute right-1.5 top-1/2 flex h-6 w-6 -translate-y-1/2 items-center justify-center rounded text-sm leading-none text-slate-400 transition hover:bg-slate-800 hover:text-slate-100"
            >
              ×
            </button>
          )}
        </div>
        <p className="text-xs text-slate-400" aria-live="polite">
          {filteredTech.length} tin phù hợp trong {techItems.length} tin hiện có
          {techFilter === 'github_release' ? ` · ${filteredGhTrending.length} kho GitHub phù hợp` : ''}
        </p>
      </div>

      <div className="intel-feed-list divide-y divide-slate-800/80 bg-[#0a1220]">
        {(techFilter === 'all' || techFilter === 'cyber') && (
          <CyberExploitForecardSection
            techCyber={techCyber}
            cloudflareRadar={cloudflareRadar}
            forecastVerification={forecastVerification}
            translateVi={translateVi}
            onScanIoc={handleForecardScanIoc}
          />
        )}

        {(cloudflareRadar?.configured || cloudflareRadar?.iodaVn) &&
          !mitreFilter &&
          !techQuery.trim() &&
          (techFilter === 'all' || techFilter === 'cyber') && (
            <>
              {techFilter === 'cyber' && cloudflareRadar.configured && (
                <CloudflareRadarSection
                  radar={cloudflareRadar}
                  variant="cyber"
                  hideIoda={Boolean(cloudflareRadar.iodaVn)}
                  translateVi={translateVi}
                />
              )}
              <div className="border-b border-slate-800/80 px-3 py-2.5 empty:hidden">
                <CloudflareRadarSection
                  radar={cloudflareRadar}
                  variant="intel"
                  translateVi={translateVi}
                  onForceRefresh={onForceRefresh}
                  refreshingIds={refreshingIds}
                />
              </div>
            </>
          )}

        {techFilter === 'cyber' && (
          <div ref={iocPanelAnchorRef}>
            <IocCyberPanel
              cyberThreats={cyberThreats}
              vnPhishingAlerts={techCyber?.vnPhishingAlerts}
              iocQuery={iocQuery}
              setIocQuery={setIocQuery}
              iocLoading={iocLoading}
              iocError={iocError}
              iocResult={iocResult}
              setIocResult={setIocResult}
              runIocScan={runIocScan}
              translateVi={translateVi}
            />
          </div>
        )}

        {techFilter === 'microsoft' && (
          <MicrosoftTechPanel
            msTopicFilter={msTopicFilter}
            setMsTopicFilter={setMsTopicFilter}
            msPillarFilter={msPillarFilter}
            setMsPillarFilter={setMsPillarFilter}
            msOriginFilter={msOriginFilter}
            setMsOriginFilter={setMsOriginFilter}
            counts={{
              total: techCounts.microsoft,
              product_news: techCounts.msProductNews,
              use_cases: techCounts.msUseCases,
              ms_learn: techCounts.msLearn,
              official: techCounts.msOfficial,
              community: techCounts.msCommunity,
              pillars: techCounts.msPillars,
            }}
            searchQuery={techQuery}
            onForceRefresh={onForceRefresh}
            refreshingIds={refreshingIds}
          />
        )}

        {(techFilter === 'all' || techFilter === 'ai') &&
          !mitreFilter &&
          (filteredFrontierModels.length > 0 || filteredHfTrendingModels.length > 0) && (
            <AiModelsRadarPanel
              frontierModels={filteredFrontierModels}
              hfTrendingModels={filteredHfTrendingModels}
              onForceRefresh={onForceRefresh}
              refreshingIds={refreshingIds}
            />
          )}

        {techFilter === 'all' && !mitreFilter && !techQuery.trim() && ghTrendingDaily.length > 0 && (
          <div className="@container bg-slate-900/45 px-3 py-2.5">
            <div className="mb-2 flex items-center justify-between text-xs">
              <span className="inline-flex items-center gap-1.5 font-semibold text-slate-100">
                <Fire size={13} weight="fill" className="text-amber-400" />
                GitHub Trending hôm nay
              </span>
              <button
                type="button"
                onClick={() => setTechFilter('github_release')}
                className="rounded border border-cyan-500/50 bg-cyan-500/20 px-2 py-0.5 text-xs font-semibold text-cyan-200 transition hover:bg-cyan-500/25"
              >
                Xem tất cả {ghTrendingDaily.length} repo →
              </button>
            </div>
            <div className="space-y-1.5 @4xl:grid @4xl:grid-cols-3 @4xl:gap-2 @4xl:space-y-0">
              {ghTrendingDaily.slice(0, 3).map((repo) => (
                <a
                  key={repo.id}
                  href={safeHref(repo.url)}
                  target="_blank"
                  rel="noreferrer"
                  className="flex items-center justify-between gap-2 rounded-md border border-slate-800/80 bg-[#0a1220] px-2.5 py-2 transition hover:border-cyan-500/50"
                >
                  <div className="min-w-0 flex-1">
                    <div className="flex items-center gap-1.5 font-mono text-xs">
                      <span className="shrink-0 rounded border border-slate-800 bg-slate-900/80 px-1 py-0.5 text-xs font-bold text-cyan-300">
                        #{repo.rank}
                      </span>
                      <span className="truncate font-semibold text-slate-100">{repo.fullName}</span>
                      {repo.language && (
                        <span className="inline-flex shrink-0 items-center gap-1 text-xs text-slate-400">
                          <span
                            className="h-2 w-2 rounded-full"
                            style={{ backgroundColor: repo.languageColor || '#38bdf8' }}
                          />
                          {repo.language}
                        </span>
                      )}
                    </div>
                    {repo.description && (
                      <p className="mt-0.5 line-clamp-1 text-xs text-slate-400">
                        {translateVi ? repo.descriptionVi || repo.description : repo.description}
                      </p>
                    )}
                  </div>
                  <span className="inline-flex shrink-0 items-center gap-1 rounded border border-emerald-500/50 bg-emerald-500/20 px-1.5 py-0.5 font-mono text-xs font-bold text-emerald-200 tabular-nums">
                    <Star size={11} weight="fill" aria-hidden="true" className="text-amber-300" />
                    +{repo.periodStars.toLocaleString('en-US')}
                  </span>
                </a>
              ))}
            </div>
          </div>
        )}

        {techFilter === 'github_release' && (
          <GithubTrendingPanel activeGhTrending={activeGhTrending} filteredGhTrending={filteredGhTrending} filteredTech={filteredTech} ghTrendingPeriod={ghTrendingPeriod} setGhTrendingPeriod={setGhTrendingPeriod} translateVi={translateVi} onForceRefresh={onForceRefresh} refreshingIds={refreshingIds} />
        )}

        {filteredTech.length === 0 &&
        (techFilter !== 'github_release' || filteredGhTrending.length === 0) ? (
          <div className="py-10 text-center text-[13px] text-slate-400">
            {techItems.length === 0
              ? 'Chưa có tin công nghệ và an ninh mạng.'
              : 'Không có bản tin nào khớp điều kiện lọc.'}
          </div>
        ) : (
          <>
            {sortedTech.slice(0, visibleLimit).map((item, index, shown) => {
              const dayKey = dayKeyOf(item.publishedAt);
              const isTranslated =
                Boolean(item.titleVi) && item.titleVi !== item.title && item.subCategory !== 'vn_tech';
              const headline = translateVi ? item.titleVi || item.title : item.title;
              const actorProfile =
                item.subCategory === 'cyber'
                  ? matchThreatActorProfile(`${item.title} ${item.titleVi ?? ''}`)
                  : null;

              return (
                <Fragment key={item.id}>
                {startsNewDay(shown, index, (x) => dayKeyOf(x.publishedAt)) && <DayHeading dayKey={dayKey} />}
                <article
                  className="perf-card px-3 py-2.5 transition hover:bg-slate-900/65"
                >
                  <div className="flex items-center justify-between gap-2 font-mono text-xs">
                    <div className="flex min-w-0 items-center gap-1.5">
                      <span className={`truncate rounded px-1.5 py-0.5 font-semibold ${techBadgeStyle(item)}`}>
                        {item.source}
                      </span>
                      {item.subCategory === 'microsoft' && item.msOrigin === 'community' && (
                        /\b(The Verge|Neowin|Microsoft tại Việt Nam)\b/i.test(item.source) ? (
                          <span className="shrink-0 rounded border border-sky-500/50 bg-sky-500/20 px-1.5 py-0.5 text-xs font-bold text-sky-200">
                            BÁO CHÍ · MS
                          </span>
                        ) : (
                          <span className="shrink-0 rounded border border-amber-500/50 bg-amber-500/20 px-1.5 py-0.5 text-xs font-bold text-amber-200">
                            MVP · ĐỘC LẬP
                          </span>
                        )
                      )}
                      {item.cveId && (
                        <button
                          type="button"
                          onClick={() => {
                            setTechFilter('cyber');
                            setMsTopicFilter('all');
                            setMsPillarFilter('all');
                            setMsOriginFilter('all');
                            void runIocScan(item.cveId!);
                          }}
                          title="Bấm để tra cứu điểm CVSS, xác suất khai thác EPSS & chi tiết trên NIST NVD"
                          className="inline-flex shrink-0 items-center gap-0.5 rounded border border-rose-500/50 bg-rose-500/20 px-1.5 py-0.5 text-xs font-bold text-rose-200 hover:bg-rose-500/35"
                        >
                          <ShieldWarning size={10} weight="fill" />
                          {item.cveId}
                          {item.cvssScore !== undefined ? ` · CVSS ${item.cvssScore}` : ''}
                          {item.epssPercent !== undefined ? ` · EPSS ${item.epssPercent}%` : ''}
                        </button>
                      )}
                      {actorProfile && (
                        <span
                          title={`${actorProfile.primaryName} (${actorProfile.originLabelVi}): ${actorProfile.summaryVi}`}
                          className="shrink-0 rounded border border-amber-500/50 bg-amber-500/20 px-1.5 py-0.5 text-xs font-bold text-amber-200"
                        >
                          MISP · {actorProfile.aliases[0]}
                        </span>
                      )}
                      {translateVi && isTranslated && (
                        <span className="shrink-0 rounded bg-emerald-500/20 px-1 py-0.5 text-xs text-emerald-200">
                          VI
                        </span>
                      )}
                    </div>
                    <span className="shrink-0 font-medium text-slate-300 tabular-nums">
                      {<ItemTime ts={item.publishedAt} />}
                    </span>
                  </div>

                  {item.mitreTtps && item.mitreTtps.length > 0 && (
                    <div className="mt-1 flex flex-wrap gap-1 font-mono text-xs">
                      {item.mitreTtps.map((ttp) => (
                        <button
                          key={ttp.id}
                          type="button"
                          onClick={() =>
                            setMitreFilter((prev) => (prev === ttp.id ? null : ttp.id))
                          }
                          className={`rounded border px-1.5 py-0.5 font-semibold transition ${
                            mitreFilter === ttp.id
                              ? 'border-rose-400 bg-rose-500/30 text-rose-100'
                              : 'border-rose-500/35 bg-rose-950/50 text-rose-300 hover:bg-rose-500/20'
                          }`}
                        >
                          MITRE {ttp.id} · {ttp.name}
                        </button>
                      ))}
                    </div>
                  )}

                  <a
                    href={safeHref(item.url)}
                    target="_blank"
                    rel="noreferrer"
                    className="mt-1 block text-[13px] font-medium leading-relaxed text-slate-100 hover:text-cyan-300"
                  >
                    {headline}
                  </a>

                  {translateVi && isTranslated && (
                    <p className="mt-0.5 line-clamp-1 text-xs text-slate-500" title={item.title}>
                      Gốc: {item.title}
                    </p>
                  )}

                  <div className="mt-1.5 flex items-center justify-between">
                    {item.matchedLocation ? (
                      <span className="font-mono text-xs text-slate-400">{item.matchedLocation}</span>
                    ) : (
                      <span />
                    )}
                    <a
                      href={safeHref(item.url)}
                      target="_blank"
                      rel="noreferrer"
                      className="inline-flex items-center gap-0.5 text-xs text-slate-400 hover:text-slate-200"
                    >
                      Mở nguồn <ArrowSquareOut size={11} />
                    </a>
                  </div>
                </article>
                </Fragment>
              );
            })}
            {filteredTech.length > visibleLimit && (
              <div className="p-3 text-center">
                <button
                  type="button"
                  onClick={() => setVisibleLimit((v) => v + 40)}
                  className="rounded border border-slate-800 bg-slate-900/80 px-3 py-1.5 font-mono text-xs text-slate-300 transition hover:border-cyan-500/50 hover:text-cyan-200"
                >
                  Xem thêm ({filteredTech.length - visibleLimit} tin còn lại)
                </button>
              </div>
            )}
          </>
        )}
      </div>
    </div>
  );
});

export default TechCyberTab;
