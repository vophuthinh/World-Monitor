import { memo } from 'react';
import {
  ArrowSquareOut,
  ArrowsClockwise,
  Globe,
  Pulse,
  Robot,
  ShieldWarning,
  WifiSlash,
} from '@phosphor-icons/react';
import type { CloudflareRadarSnapshot, CollectorId, IodaVietnamTelemetry } from '@shared/types';
import { safeHref } from '../../lib/safe-href';
import { formatRelativeTime } from './shared';

interface CloudflareRadarSectionProps {
  radar?: CloudflareRadarSnapshot;
  variant: 'intel' | 'cyber';
  hideIoda?: boolean;
  translateVi?: boolean;
  refreshingIds?: ReadonlySet<string>;
  onForceRefresh?: (collectorId: CollectorId | 'polymarket-news') => void;
}

function formatSignedPct(val?: number): string | null {
  if (typeof val !== 'number' || !Number.isFinite(val)) return null;
  return `${val > 0 ? '+' : ''}${val.toFixed(2)}%`;
}

function IodaVietnamTelemetryCard({
  ioda,
  embedded = false,
  headingId,
  isRefreshing = false,
  onForceRefresh,
}: {
  ioda: IodaVietnamTelemetry;
  embedded?: boolean;
  headingId?: string;
  isRefreshing?: boolean;
  onForceRefresh?: (collectorId: CollectorId | 'polymarket-news') => void;
}) {
  const bgpDelta = formatSignedPct(ioda.bgpDeltaPct);
  const slash24Delta = formatSignedPct(ioda.slash24DeltaPct);

  return (
    <div className={embedded ? 'mt-2.5 rounded-md border border-slate-800/90 bg-slate-900/65 p-2.5' : ''}>
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="min-w-0">
          <h3
            id={headingId}
            className={`flex flex-wrap items-center gap-1.5 font-semibold text-slate-100 ${
              embedded ? 'text-xs' : 'text-[15px]'
            }`}
          >
            <Pulse size={14} weight="duotone" aria-hidden="true" className="shrink-0 text-cyan-400" />
            <span>Tình trạng kết nối Internet Việt Nam (nguồn CAIDA IODA)</span>
            {ioda.googleTrafficAlert && (
              <span className="rounded border border-rose-500/45 bg-rose-500/15 px-1.5 py-0.5 font-mono text-xs font-semibold text-rose-200">
                Cảnh báo sụt lưu lượng Google
              </span>
            )}
            {ioda.events.length > 0 && (
              <span className="rounded border border-amber-500/45 bg-amber-500/15 px-1.5 py-0.5 font-mono text-xs font-semibold text-amber-200">
                {ioda.events.length} sự kiện 7 ngày
              </span>
            )}
            {ioda.retained && (
              <span className="rounded border border-amber-500/40 bg-amber-500/10 px-1.5 py-0.5 font-mono text-xs text-amber-300">
                dữ liệu lưu tạm
              </span>
            )}
          </h3>
        </div>

        <div className="flex shrink-0 items-center gap-1.5">
          <a
            href="https://ioda.inetintel.cc.gatech.edu/country/VN"
            target="_blank"
            rel="noopener noreferrer"
            className="inline-flex min-h-7 items-center gap-1 rounded border border-slate-800 bg-slate-900/75 px-2 py-0.5 font-mono text-xs text-slate-300 transition hover:border-cyan-500/45 hover:text-cyan-200"
          >
            <span>IODA VN</span>
            <ArrowSquareOut size={11} aria-hidden="true" />
          </a>
          {!embedded && onForceRefresh && (
            <button
              type="button"
              disabled={isRefreshing}
              onClick={() => onForceRefresh('cloudflare-radar')}
              aria-label="Làm mới số liệu CAIDA IODA Việt Nam"
              className="inline-flex min-h-7 items-center gap-1 rounded border border-slate-800 bg-slate-900/75 px-2 py-0.5 font-mono text-xs text-slate-300 transition hover:border-cyan-500/45 hover:text-cyan-200 disabled:opacity-50"
            >
              <ArrowsClockwise size={11} aria-hidden="true" className={isRefreshing ? 'animate-spin' : ''} />
              <span>Làm mới</span>
            </button>
          )}
        </div>
      </div>

      <div className="mt-2 grid grid-cols-2 gap-2 @2xl:grid-cols-4">
        <div className="rounded border border-slate-800/90 bg-[#070d18] px-2.5 py-2">
          <div className="text-[11px] text-slate-400">Định tuyến BGP VN</div>
          <div className="mt-0.5 flex flex-wrap items-baseline gap-1.5 font-mono tabular-nums">
            <span className="text-sm font-semibold text-slate-100">
              {ioda.bgpPrefixes !== undefined ? ioda.bgpPrefixes.toLocaleString('en-US') : '—'}
            </span>
            {bgpDelta && (
              <span
                className={`text-xs ${
                  (ioda.bgpDeltaPct ?? 0) <= -3
                    ? 'text-rose-300'
                    : (ioda.bgpDeltaPct ?? 0) < 0
                      ? 'text-amber-300'
                      : 'text-emerald-300'
                }`}
              >
                {bgpDelta} (4h)
              </span>
            )}
          </div>
        </div>

        <div className="rounded border border-slate-800/90 bg-[#070d18] px-2.5 py-2">
          <div className="text-[11px] text-slate-400">Mạng /24 còn phản hồi</div>
          <div className="mt-0.5 flex flex-wrap items-baseline gap-1.5 font-mono tabular-nums">
            <span className="text-sm font-semibold text-slate-100">
              {ioda.activeSlash24s !== undefined ? ioda.activeSlash24s.toLocaleString('en-US') : '—'}
            </span>
            {slash24Delta && (
              <span
                className={`text-xs ${
                  (ioda.slash24DeltaPct ?? 0) <= -3
                    ? 'text-rose-300'
                    : (ioda.slash24DeltaPct ?? 0) < 0
                      ? 'text-amber-300'
                      : 'text-emerald-300'
                }`}
              >
                {slash24Delta} (4h)
              </span>
            )}
          </div>
        </div>

        <div className="rounded border border-slate-800/90 bg-[#070d18] px-2.5 py-2">
          <div className="text-[11px] text-slate-400">Độ trễ &amp; Mất gói tin</div>
          <div className="mt-0.5 flex flex-wrap items-baseline gap-1.5 font-mono tabular-nums">
            <span className="text-sm font-semibold text-cyan-200">
              {ioda.medianLatencyMs !== undefined ? `${ioda.medianLatencyMs} ms` : '—'}
            </span>
            {ioda.p90LatencyMs !== undefined && (
              <span className="text-xs text-slate-400">P90 {ioda.p90LatencyMs} ms</span>
            )}
            {ioda.packetLossPct !== undefined && (
              <span className="text-xs text-amber-300">· Loss {ioda.packetLossPct}%</span>
            )}
          </div>
        </div>

        <div className="rounded border border-slate-800/90 bg-[#070d18] px-2.5 py-2">
          <div className="text-[11px] text-slate-400">So với dự báo (Google Search)</div>
          <div className="mt-0.5 flex flex-wrap items-baseline gap-1.5 font-mono tabular-nums">
            <span
              className={`text-sm font-semibold ${
                ioda.googleTrafficAlert ? 'text-rose-300' : 'text-emerald-300'
              }`}
            >
              {ioda.googleSearchRatioPct !== undefined ? `${ioda.googleSearchRatioPct}%` : '—'}
            </span>
            <span className="text-xs text-slate-400">
              {ioda.googleTrafficAlert ? 'dưới ngưỡng' : 'dự báo'}
            </span>
          </div>
        </div>
      </div>

      {ioda.events.length > 0 && (
        <ul className="mt-2 divide-y divide-slate-800/80 rounded border border-slate-800/80 bg-[#070d18] px-2.5 py-1">
          {ioda.events.slice(0, 3).map((ev) => (
            <li key={ev.id} className="flex flex-wrap items-center justify-between gap-2 py-1 font-mono text-xs">
              <span className="text-amber-200">
                {ev.locationName} · {ev.datasource} ({Math.max(1, Math.round(ev.durationSec / 60))}p · điểm {ev.score})
              </span>
              <span className="text-slate-400">{formatRelativeTime(ev.startTime)}</span>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}

export const CloudflareRadarSection = memo(function CloudflareRadarSection({
  radar,
  variant,
  hideIoda = false,
  translateVi = true,
  refreshingIds,
  onForceRefresh,
}: CloudflareRadarSectionProps) {
  if (!radar || (!radar.configured && !radar.iodaVn)) return null;

  const isRefreshing = Boolean(refreshingIds?.has('cloudflare-radar'));
  const vnHijacks = radar.configured ? radar.bgpHijacks.filter((h) => h.isVietnamInvolved) : [];
  const vnOrAseanOutages = radar.configured ? radar.outages.filter((o) => o.isVietnamOrAsean) : [];
  const showIoda = Boolean(radar.iodaVn && !hideIoda);

  if (variant === 'intel') {
    const topHijacks = radar.configured ? radar.bgpHijacks.slice(0, 4) : [];
    const topOutages = radar.configured ? radar.outages.slice(0, 4) : [];
    const topAnomalies = radar.configured ? radar.anomalies.slice(0, 4) : [];
    const hasCfIntel =
      radar.configured && (topHijacks.length > 0 || topOutages.length > 0 || topAnomalies.length > 0);

    if (!hasCfIntel && !showIoda) {
      return null;
    }

    if (!hasCfIntel && showIoda && radar.iodaVn) {
      return (
        <section
          className="@container rounded-lg border border-slate-800 bg-[#0a1220] p-3"
          aria-labelledby="ioda-vn-intel-heading"
        >
          <IodaVietnamTelemetryCard
            ioda={radar.iodaVn}
            headingId="ioda-vn-intel-heading"
            isRefreshing={isRefreshing}
            onForceRefresh={onForceRefresh}
          />
        </section>
      );
    }

    return (
      <section
        className="@container rounded-lg border border-slate-800 bg-[#0a1220] p-3"
        aria-labelledby="cf-radar-intel-heading"
      >
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="min-w-0">
            <h2
              id="cf-radar-intel-heading"
              className="flex flex-wrap items-center gap-1.5 text-[17px] font-semibold text-slate-100"
            >
              <WifiSlash size={14} weight="duotone" aria-hidden="true" className="shrink-0 text-amber-400" />
              <span>Hạ tầng Internet, Cáp biển &amp; Định tuyến BGP (Cloudflare Radar)</span>
              {vnHijacks.length > 0 && (
                <span className="rounded border border-rose-500/45 bg-rose-500/15 px-1.5 py-0.5 font-mono text-xs font-semibold text-rose-200">
                  {vnHijacks.length} BGP VN
                </span>
              )}
              {vnOrAseanOutages.length > 0 && (
                <span className="rounded border border-amber-500/45 bg-amber-500/15 px-1.5 py-0.5 font-mono text-xs font-semibold text-amber-200">
                  {vnOrAseanOutages.length} sự cố khu vực
                </span>
              )}
              {radar.retained && (
                <span className="rounded border border-amber-500/40 bg-amber-500/10 px-1.5 py-0.5 font-mono text-xs text-amber-300">
                  dữ liệu lưu tạm
                </span>
              )}
            </h2>
          </div>

          <div className="flex shrink-0 items-center gap-1.5">
            <a
              href="https://radar.cloudflare.com/vn"
              target="_blank"
              rel="noopener noreferrer"
              className="inline-flex min-h-7 items-center gap-1 rounded border border-slate-800 bg-slate-900/75 px-2 py-0.5 font-mono text-xs text-slate-300 transition hover:border-cyan-500/45 hover:text-cyan-200"
            >
              <span>Radar VN</span>
              <ArrowSquareOut size={11} aria-hidden="true" />
            </a>
            {onForceRefresh && (
              <button
                type="button"
                disabled={isRefreshing}
                onClick={() => onForceRefresh('cloudflare-radar')}
                aria-label="Làm mới số liệu Cloudflare Radar"
                className="inline-flex min-h-7 items-center gap-1 rounded border border-slate-800 bg-slate-900/75 px-2 py-0.5 font-mono text-xs text-slate-300 transition hover:border-cyan-500/45 hover:text-cyan-200 disabled:opacity-50"
              >
                <ArrowsClockwise size={11} aria-hidden="true" className={isRefreshing ? 'animate-spin' : ''} />
                <span>Làm mới</span>
              </button>
            )}
          </div>
        </div>

        <div className="mt-2.5 grid grid-cols-1 gap-2.5 @2xl:grid-cols-2">
          {/* BGP Hijacks & Route Leaks */}
          <div className="rounded-md border border-slate-800/90 bg-slate-900/65 p-2.5">
            <div className="flex items-center justify-between gap-2 text-xs font-semibold text-slate-200">
              <span className="inline-flex items-center gap-1.5">
                <ShieldWarning size={13} weight="fill" aria-hidden="true" className="text-rose-400" />
                <span>Chiếm quyền &amp; Rò rỉ Định tuyến BGP</span>
              </span>
              <span className="font-mono text-xs font-normal text-slate-400">
                {radar.bgpHijacks.length} chiếm đường mạng · {radar.bgpLeaks.length} rò rỉ
              </span>
            </div>

            {topHijacks.length === 0 ? (
              <p className="mt-2 text-xs text-slate-400">Không ghi nhận sự kiện chiếm quyền BGP đáng chú ý.</p>
            ) : (
              <ul className="mt-2 divide-y divide-slate-800/80">
                {topHijacks.map((hj) => (
                  <li key={hj.id} className="py-1.5 first:pt-0 last:pb-0">
                    <div className="flex flex-wrap items-center justify-between gap-1 font-mono text-xs">
                      <div className="flex flex-wrap items-center gap-1">
                        {hj.isVietnamInvolved && (
                          <span className="rounded border border-rose-500/50 bg-rose-500/20 px-1.5 py-0.2 font-bold text-rose-200">
                            VN
                          </span>
                        )}
                        {hj.rpkiInvalid && (
                          <span className="rounded border border-amber-500/45 bg-amber-500/15 px-1.5 py-0.2 text-amber-200">
                            Nguồn tuyến không hợp lệ
                          </span>
                        )}
                        <span className="text-slate-300">
                          Điểm tin cậy <strong>{hj.confidenceScore}</strong>
                        </span>
                      </div>
                      <span className="text-slate-400">
                        {hj.ongoing ? 'Đang diễn ra · ' : ''}
                        {formatRelativeTime(hj.detectedAt)}
                      </span>
                    </div>
                    <div className="mt-0.5 text-xs leading-snug text-slate-100">
                      <span className="font-mono text-amber-200">AS{hj.hijackerAsn}</span>{' '}
                      <span>({hj.hijackerOrg}{hj.hijackerCountry ? ` · ${hj.hijackerCountry}` : ''})</span>
                      {hj.victimAsns.length > 0 && (
                        <>
                          {' → '}
                          <span className="font-mono text-cyan-200">AS{hj.victimAsns[0]}</span>{' '}
                          <span>({hj.victimOrgs[0]})</span>
                        </>
                      )}
                    </div>
                    {hj.prefixes.length > 0 && (
                      <div className="mt-0.5 truncate font-mono text-xs text-slate-400">
                        Dải mạng: {hj.prefixes.join(', ')}
                      </div>
                    )}
                  </li>
                ))}
              </ul>
            )}
          </div>

          {/* Verified Internet Outages & Automated Traffic Anomalies */}
          <div className="rounded-md border border-slate-800/90 bg-slate-900/65 p-2.5">
            <div className="flex items-center justify-between gap-2 text-xs font-semibold text-slate-200">
              <span className="inline-flex items-center gap-1.5">
                <Globe size={13} weight="duotone" aria-hidden="true" className="text-cyan-400" />
                <span>Sự cố Cáp / Mất Internet &amp; Bất thường Lưu lượng</span>
              </span>
              <span className="font-mono text-xs font-normal text-slate-400">
                {radar.outages.length} sự cố · {radar.anomalies.length} sụt giảm
              </span>
            </div>

            {topOutages.length === 0 && topAnomalies.length === 0 ? (
              <p className="mt-2 text-xs text-slate-400">Chưa có sự cố mất kết nối diện rộng được xác nhận.</p>
            ) : (
              <ul className="mt-2 divide-y divide-slate-800/80">
                {topOutages.slice(0, 3).map((out) => {
                  const locText =
                    out.locations.map((l) => l.name).join(', ') ||
                    out.asns.map((a) => `AS${a.asn}`).join(', ') ||
                    'Toàn cầu';
                  const href = safeHref(out.linkedUrl);
                  const desc = translateVi ? out.descriptionVi || out.description : out.description;
                  return (
                    <li key={out.id} className="py-1.5 first:pt-0 last:pb-0">
                      <div className="flex flex-wrap items-center justify-between gap-1 font-mono text-xs">
                        <div className="flex flex-wrap items-center gap-1">
                          <span className="rounded border border-cyan-500/40 bg-cyan-500/12 px-1.5 py-0.2 font-semibold text-cyan-200">
                            {locText}
                          </span>
                          <span className="rounded border border-slate-700 bg-slate-800/80 px-1.5 py-0.2 text-slate-300">
                            {out.causeLabelVi}
                          </span>
                        </div>
                        <span className={out.ongoing ? 'font-semibold text-rose-300' : 'text-slate-400'}>
                          {out.ongoing ? 'Đang gián đoạn' : formatRelativeTime(out.startDate)}
                        </span>
                      </div>
                      <p className="mt-0.5 line-clamp-2 text-xs leading-snug text-slate-200">
                        {href ? (
                          <a href={href} target="_blank" rel="noopener noreferrer" className="hover:text-cyan-200">
                            {desc}
                          </a>
                        ) : (
                          desc
                        )}
                      </p>
                    </li>
                  );
                })}
                {topAnomalies.slice(0, 2).map((an) => (
                  <li key={an.uuid} className="py-1.5 last:pb-0">
                    <div className="flex flex-wrap items-center justify-between gap-1 font-mono text-xs">
                      <span className="text-amber-200">Sụt lưu lượng tự động: {an.targetLabel}</span>
                      <span className="text-slate-400">
                        {an.ongoing ? 'Đang theo dõi' : formatRelativeTime(an.startDate)}
                      </span>
                    </div>
                  </li>
                ))}
              </ul>
            )}
          </div>
        </div>
        {showIoda && radar.iodaVn && <IodaVietnamTelemetryCard ioda={radar.iodaVn} embedded />}
      </section>
    );
  }

  // variant === 'cyber': Vietnam DDoS L7/L3, Human vs Bot, AI Crawlers & Top DNS Domains (+ optional keyless CAIDA IODA VN)
  const vn = radar.configured ? radar.vnTelemetry : null;
  const topDomains = radar.configured ? radar.vnTopDomains : [];
  const hasCfCyber = Boolean(vn || topDomains.length > 0);
  if (!hasCfCyber && !showIoda) return null;

  if (!hasCfCyber && showIoda && radar.iodaVn) {
    return (
      <div className="@container border-b border-slate-800/80 bg-slate-900/45 px-3 py-2.5">
        <IodaVietnamTelemetryCard
          ioda={radar.iodaVn}
          isRefreshing={isRefreshing}
          onForceRefresh={onForceRefresh}
        />
      </div>
    );
  }

  return (
    <div className="@container border-b border-slate-800/80 bg-slate-900/45 px-3 py-2.5">
      <details className="group" open>
        <summary className="flex cursor-pointer list-none flex-wrap items-center justify-between gap-2 text-xs">
          <div className="flex flex-wrap items-center gap-1.5">
            <ShieldWarning size={14} weight="duotone" aria-hidden="true" className="shrink-0 text-amber-400" />
            <span className="font-semibold text-slate-100">Cloudflare Radar Việt Nam (7 ngày)</span>
            {vn && (
              <span className="rounded border border-slate-800 bg-[#0a1220] px-1.5 py-0.5 font-mono text-xs text-slate-300">
                Người thật {vn.humanPct}% · Bot {vn.botPct}%
              </span>
            )}
            {vn && (vn.l3ProtocolPct.tcp > 0 || vn.l3ProtocolPct.udp > 0) && (
              <span className="rounded border border-slate-800 bg-[#0a1220] px-1.5 py-0.5 font-mono text-xs text-slate-300">
                DDoS L3: TCP {vn.l3ProtocolPct.tcp}% · UDP {vn.l3ProtocolPct.udp}%
              </span>
            )}
            {vnHijacks.length > 0 && (
              <span className="rounded border border-rose-500/45 bg-rose-500/15 px-1.5 py-0.5 font-mono text-xs font-semibold text-rose-200">
                {vnHijacks.length} cảnh báo BGP VN
              </span>
            )}
          </div>

          <div className="flex shrink-0 items-center gap-2 font-mono text-xs text-slate-400">
            <a
              href="https://radar.cloudflare.com/security-and-attacks/vn"
              target="_blank"
              rel="noopener noreferrer"
              onClick={(e) => e.stopPropagation()}
              className="inline-flex items-center gap-0.5 text-cyan-300 hover:underline"
            >
              <span>radar.cloudflare.com/vn</span>
              <ArrowSquareOut size={11} aria-hidden="true" />
            </a>
            <span className="select-none text-slate-400 group-open:rotate-180 transition">▾</span>
          </div>
        </summary>

        <div className="mt-2.5 grid gap-2.5 @3xl:grid-cols-3">
          {/* Column 1: DDoS L7 Origins & Target Industries in Vietnam */}
          {vn && (
            <div className="rounded-md border border-slate-800 bg-[#0a1220] p-2.5">
              <div className="text-xs font-semibold text-slate-200">
                Nguồn &amp; Ngành bị tấn công DDoS L7 tại VN
              </div>
              {vn.l7AttackOrigins.length > 0 && (
                <div className="mt-1.5 space-y-1">
                  {vn.l7AttackOrigins.slice(0, 4).map((row) => (
                    <div key={row.code ?? row.label} className="flex items-center justify-between gap-2 text-xs">
                      <span className="truncate text-slate-300">
                        {row.labelVi ?? row.label} {row.code ? `(${row.code})` : ''}
                      </span>
                      <span className="shrink-0 font-mono text-rose-300 tabular-nums">{row.sharePct}%</span>
                    </div>
                  ))}
                </div>
              )}
              {vn.l7TargetIndustries.length > 0 && (
                <div className="mt-2 border-t border-slate-800/80 pt-1.5 space-y-1">
                  <div className="text-xs font-medium text-slate-400">Ngành mục tiêu hàng đầu:</div>
                  {vn.l7TargetIndustries.slice(0, 3).map((ind) => (
                    <div key={ind.label} className="flex items-center justify-between gap-2 text-xs">
                      <span className="truncate text-slate-300">{ind.labelVi ?? ind.label}</span>
                      <span className="shrink-0 font-mono text-amber-300 tabular-nums">{ind.sharePct}%</span>
                    </div>
                  ))}
                </div>
              )}
            </div>
          )}

          {/* Column 2: AI Bots & Search Crawlers in Vietnam */}
          {vn && vn.aiCrawlers.length > 0 && (
            <div className="rounded-md border border-slate-800 bg-[#0a1220] p-2.5">
              <div className="flex items-center gap-1.5 text-xs font-semibold text-slate-200">
                <Robot size={13} weight="duotone" aria-hidden="true" className="text-sky-400" />
                <span>Thị phần Bot &amp; AI Crawler quét web VN</span>
              </div>
              <div className="mt-1.5 space-y-1">
                {vn.aiCrawlers.map((bot) => {
                  const isAiAgent = /claudebot|gptbot|chatgpt|meta-external|perplexity|bytespider|google-extended/i.test(
                    bot.label,
                  );
                  return (
                    <div key={bot.label} className="flex items-center justify-between gap-2 text-xs">
                      <span className="inline-flex min-w-0 items-center gap-1.5 truncate">
                        <span className="truncate font-mono text-slate-200">{bot.label}</span>
                        {isAiAgent && (
                          <span className="shrink-0 rounded border border-sky-500/40 bg-sky-500/15 px-1 text-xs text-sky-200">
                            AI
                          </span>
                        )}
                      </span>
                      <span className="shrink-0 font-mono text-cyan-300 tabular-nums">{bot.sharePct}%</span>
                    </div>
                  );
                })}
              </div>
            </div>
          )}

          {/* Column 3: Top 10 DNS Domains in Vietnam */}
          {topDomains.length > 0 && (
            <div className="rounded-md border border-slate-800 bg-[#0a1220] p-2.5">
              <div className="text-xs font-semibold text-slate-200">
                Top tên miền truy vấn DNS tại Việt Nam
              </div>
              <div className="mt-1.5 flex flex-wrap gap-1">
                {topDomains.slice(0, 8).map((dom) => (
                  <span
                    key={dom.domain}
                    title={dom.category ? `#${dom.rank} ${dom.domain} (${dom.category})` : `#${dom.rank} ${dom.domain}`}
                    className="inline-flex items-center gap-1 rounded border border-slate-800 bg-slate-900/80 px-1.5 py-0.5 font-mono text-xs text-slate-200"
                  >
                    <span className="text-slate-400">#{dom.rank}</span>
                    <span>{dom.domain}</span>
                  </span>
                ))}
              </div>
            </div>
          )}
        </div>
        {showIoda && radar.iodaVn && <IodaVietnamTelemetryCard ioda={radar.iodaVn} embedded />}
      </details>
    </div>
  );
});
