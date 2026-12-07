import type { ReactNode } from 'react';
import {
  ArrowsClockwise,
  ArrowSquareOut,
  Brain,
  Buildings,
  ChartBar,
  Cloud,
  Code,
  GraduationCap,
  RocketLaunch,
  SealCheck,
  ShieldCheck,
  SquaresFour,
  UsersThree,
} from '@phosphor-icons/react';
import type {
  CollectorId,
  MicrosoftSourceOrigin,
  MicrosoftTechPillar,
  MicrosoftTechTopic,
} from '@shared/types';
import { safeHref } from '../../lib/safe-href';
import { MicrosoftLogoIcon } from '../ui/TacticalIcons';

export type MsTopicFilter = 'all' | MicrosoftTechTopic;
export type MsPillarFilter = 'all' | MicrosoftTechPillar;
export type MsOriginFilter = 'all' | MicrosoftSourceOrigin;

export interface MicrosoftTechPanelProps {
  msTopicFilter: MsTopicFilter;
  setMsTopicFilter: (filter: MsTopicFilter) => void;
  msPillarFilter: MsPillarFilter;
  setMsPillarFilter: (filter: MsPillarFilter) => void;
  msOriginFilter: MsOriginFilter;
  setMsOriginFilter: (filter: MsOriginFilter) => void;
  counts: {
    total: number;
    product_news: number;
    use_cases: number;
    ms_learn: number;
    official: number;
    community: number;
    pillars: Record<MicrosoftTechPillar, number>;
  };
  searchQuery: string;
  onForceRefresh?: (collectorId: CollectorId | 'polymarket-news') => void;
  refreshingIds?: ReadonlySet<string>;
}

export function MicrosoftTechPanel({
  msTopicFilter,
  setMsTopicFilter,
  msPillarFilter,
  setMsPillarFilter,
  msOriginFilter,
  setMsOriginFilter,
  counts,
  searchQuery,
  onForceRefresh,
  refreshingIds,
}: MicrosoftTechPanelProps) {
  const trimmedQuery = searchQuery.trim();
  const learnHref = trimmedQuery
    ? `https://learn.microsoft.com/en-us/search/?terms=${encodeURIComponent(trimmedQuery)}`
    : 'https://learn.microsoft.com/en-us/';

  const originTabs: ReadonlyArray<{ id: MsOriginFilter; label: string; icon?: ReactNode }> = [
    {
      id: 'all',
      label: 'Mọi nguồn',
    },
    {
      id: 'official',
      label: `Chính hãng MS (${counts.official})`,
      icon: <SealCheck size={12} weight="duotone" aria-hidden="true" className="shrink-0 text-sky-300" />,
    },
    {
      id: 'community',
      label: `Chuyên gia & MVP (${counts.community})`,
      icon: <UsersThree size={12} weight="duotone" aria-hidden="true" className="shrink-0 text-amber-300" />,
    },
  ];

  const subTabs: ReadonlyArray<{ id: MsTopicFilter; label: string; icon: ReactNode }> = [
    {
      id: 'all',
      label: `Tất cả (${counts.total})`,
      icon: <SquaresFour size={13} weight="duotone" aria-hidden="true" className="shrink-0 text-slate-300" />,
    },
    {
      id: 'product_news',
      label: `Công nghệ mới (${counts.product_news})`,
      icon: <RocketLaunch size={13} weight="duotone" aria-hidden="true" className="shrink-0 text-sky-300" />,
    },
    {
      id: 'use_cases',
      label: `Use Case & Kiến trúc (${counts.use_cases})`,
      icon: <Buildings size={13} weight="duotone" aria-hidden="true" className="shrink-0 text-amber-300" />,
    },
    {
      id: 'ms_learn',
      label: `MS Learn (${counts.ms_learn})`,
      icon: <GraduationCap size={13} weight="duotone" aria-hidden="true" className="shrink-0 text-indigo-300" />,
    },
  ];

  const pillarTabs: ReadonlyArray<{ id: MsPillarFilter; label: string; icon?: ReactNode }> = [
    {
      id: 'all',
      label: 'Mọi mảng',
    },
    {
      id: 'ai_copilot',
      label: `AI & Copilot (${counts.pillars.ai_copilot})`,
      icon: <Brain size={12} weight="duotone" aria-hidden="true" className="shrink-0 text-violet-300" />,
    },
    {
      id: 'azure_cloud',
      label: `Azure & Kiến trúc (${counts.pillars.azure_cloud})`,
      icon: <Cloud size={12} weight="duotone" aria-hidden="true" className="shrink-0 text-cyan-300" />,
    },
    {
      id: 'security_it',
      label: `Security & IT (${counts.pillars.security_it})`,
      icon: <ShieldCheck size={12} weight="duotone" aria-hidden="true" className="shrink-0 text-rose-300" />,
    },
    {
      id: 'data_bizapps',
      label: `Fabric · Power · M365 (${counts.pillars.data_bizapps})`,
      icon: <ChartBar size={12} weight="duotone" aria-hidden="true" className="shrink-0 text-amber-300" />,
    },
    {
      id: 'dev_oss',
      label: `Dev · .NET · OSS (${counts.pillars.dev_oss})`,
      icon: <Code size={12} weight="duotone" aria-hidden="true" className="shrink-0 text-emerald-300" />,
    },
  ];

  return (
    <div className="bg-slate-900/55 px-3 py-2.5">
      <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
        <div className="flex items-center gap-1.5">
          <MicrosoftLogoIcon size={13} />
          <span className="font-semibold text-slate-100">Hệ sinh thái Microsoft &amp; MVP</span>
        </div>
        <div className="flex items-center gap-1.5">
          {onForceRefresh && (
            <button
              type="button"
              onClick={() => onForceRefresh('tech-cyber')}
              disabled={refreshingIds?.has('tech-cyber')}
              aria-label="Làm mới nguồn Microsoft & MS Learn"
              title="Làm mới nguồn Microsoft & MS Learn"
              className="inline-flex min-h-9 min-w-9 items-center justify-center rounded border border-slate-800 bg-[#0a1220] px-2 py-0.5 text-slate-300 transition hover:border-cyan-500/45 hover:text-cyan-200 disabled:opacity-60 sm:min-h-0 sm:min-w-0"
            >
              <ArrowsClockwise
                size={11}
                aria-hidden="true"
                className={refreshingIds?.has('tech-cyber') ? 'animate-spin text-cyan-300' : ''}
              />
            </button>
          )}
          <a
            href={safeHref(learnHref)}
            target="_blank"
            rel="noreferrer"
            title={
              trimmedQuery
                ? `Tìm "${trimmedQuery}" trực tiếp trên Microsoft Learn`
                : 'Mở cổng tài liệu chính thức Microsoft Learn'
            }
            className="inline-flex min-h-9 items-center gap-1 rounded border border-cyan-500/45 bg-cyan-500/15 px-2 py-0.5 text-xs font-semibold text-cyan-200 transition hover:bg-cyan-500/25 sm:min-h-0"
          >
            <span>
              {trimmedQuery
                ? `Tra cứu MS Learn: "${Array.from(trimmedQuery).slice(0, 18).join('')}${Array.from(trimmedQuery).length > 18 ? '...' : ''}"`
                : 'Tra cứu MS Learn'}
            </span>
            <ArrowSquareOut size={11} aria-hidden="true" />
          </a>
        </div>
      </div>

      <div className="mt-2 flex flex-wrap gap-1">
        {originTabs.map((origin) => (
          <button
            key={origin.id}
            type="button"
            aria-pressed={msOriginFilter === origin.id}
            onClick={() => setMsOriginFilter(origin.id)}
            className={`inline-flex min-h-8 items-center gap-1 rounded border px-2 py-0.5 text-[11px] font-medium transition sm:min-h-0 ${
              msOriginFilter === origin.id
                ? 'border-cyan-500/50 bg-cyan-500/15 font-semibold text-cyan-200'
                : 'border-slate-800 bg-[#0a1220] text-slate-400 hover:text-slate-200'
            }`}
          >
            {origin.icon}
            <span>{origin.label}</span>
          </button>
        ))}
      </div>

      <div className="mt-1.5 flex flex-wrap gap-1 border-t border-slate-800/70 pt-1.5">
        {subTabs.map((tab) => (
          <button
            key={tab.id}
            type="button"
            aria-pressed={msTopicFilter === tab.id}
            onClick={() => setMsTopicFilter(tab.id)}
            className={`inline-flex min-h-9 items-center gap-1.5 rounded border px-2 py-1 text-xs font-medium transition sm:min-h-0 ${
              msTopicFilter === tab.id
                ? 'border-cyan-500/50 bg-cyan-500/15 font-semibold text-cyan-200'
                : 'border-slate-800 bg-[#0a1220] text-slate-400 hover:text-slate-200'
            }`}
          >
            {tab.icon}
            <span>{tab.label}</span>
          </button>
        ))}
      </div>

      <div className="mt-1.5 flex flex-wrap gap-1 border-t border-slate-800/70 pt-1.5">
        {pillarTabs.map((pillar) => (
          <button
            key={pillar.id}
            type="button"
            aria-pressed={msPillarFilter === pillar.id}
            onClick={() => setMsPillarFilter(pillar.id)}
            className={`inline-flex min-h-8 items-center gap-1 rounded border px-2 py-0.5 text-[11px] font-medium transition sm:min-h-0 ${
              msPillarFilter === pillar.id
                ? 'border-cyan-500/50 bg-cyan-500/15 font-semibold text-cyan-200'
                : 'border-slate-800 bg-[#0a1220] text-slate-400 hover:text-slate-200'
            }`}
          >
            {pillar.icon}
            <span>{pillar.label}</span>
          </button>
        ))}
      </div>
    </div>
  );
}
