import { memo } from 'react';
import {
  ArrowSquareOut,
  ArrowsClockwise,
  Globe,
  Robot,
  ShieldWarning,
  WifiSlash,
} from '@phosphor-icons/react';
import type { CloudflareRadarSnapshot, CollectorId } from '@shared/types';
import { safeHref } from '../../lib/safe-href';
import { formatRelativeTime } from './shared';

interface CloudflareRadarSectionProps {
  radar?: CloudflareRadarSnapshot;
  variant: 'intel' | 'cyber';
  translateVi?: boolean;
  refreshingIds?: ReadonlySet<string>;
  onForceRefresh?: (collectorId: CollectorId | 'polymarket-news') => void;
}

export const CloudflareRadarSection = memo(function CloudflareRadarSection({
  radar,
  variant,
  translateVi = true,
  refreshingIds,
  onForceRefresh,
}: CloudflareRadarSectionProps) {
  if (!radar || !radar.configured) return null;

  const isRefreshing = Boolean(refreshingIds?.has('cloudflare-radar'));
  const vnHijacks = radar.bgpHijacks.filter((h) => h.isVietnamInvolved);
  const vnOrAseanOutages = radar.outages.filter((o) => o.isVietnamOrAsean);

  if (variant === 'intel') {
    const topHijacks = radar.bgpHijacks.slice(0, 4);
    const topOutages = radar.outages.slice(0, 4);
    const topAnomalies = radar.anomalies.slice(0, 4);
    if (topHijacks.length === 0 && topOutages.length === 0 && topAnomalies.length === 0) {
      return null;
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
              className="flex flex-wrap items-center gap-1.5 text-[13px] font-semibold text-slate-100"
            >
              <WifiSlash size={14} weight="duotone" aria-hidden="true" className="shrink-0 text-amber-400" />
              <span>Hạ tầng Internet, Cáp biển &amp; Định tuyến BGP (Cloudflare Radar)</span>
              {vnHijacks.length > 0 && (
                <span className="rounded border border-rose-500/45 bg-rose-500/15 px-1.5 py-0.5 font-mono text-[11px] font-semibold text-rose-200">
                  {vnHijacks.length} BGP VN
                </span>
              )}
              {vnOrAseanOutages.length > 0 && (
                <span className="rounded border border-amber-500/45 bg-amber-500/15 px-1.5 py-0.5 font-mono text-[11px] font-semibold text-amber-200">
                  {vnOrAseanOutages.length} sự cố khu vực
                </span>
              )}
              {radar.retained && (
                <span className="rounded border border-amber-500/40 bg-amber-500/10 px-1.5 py-0.5 font-mono text-[11px] text-amber-300">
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
              className="inline-flex min-h-7 items-center gap-1 rounded border border-slate-800 bg-slate-900/75 px-2 py-0.5 font-mono text-[11px] text-slate-300 transition hover:border-cyan-500/45 hover:text-cyan-200"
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
                className="inline-flex min-h-7 items-center gap-1 rounded border border-slate-800 bg-slate-900/75 px-2 py-0.5 font-mono text-[11px] text-slate-300 transition hover:border-cyan-500/45 hover:text-cyan-200 disabled:opacity-50"
              >
                <ArrowsClockwise size={11} aria-hidden="true" className={isRefreshing ? 'animate-spin' : ''} />
                <span>Làm mới</span>
              </button>
            )}
          </div>
        </div>

        <div className="mt-2.5 grid gap-2.5 @2xl:grid-cols-2">
          {/* BGP Hijacks & Route Leaks */}
          <div className="rounded-md border border-slate-800/90 bg-slate-900/65 p-2.5">
            <div className="flex items-center justify-between gap-2 text-xs font-semibold text-slate-200">
              <span className="inline-flex items-center gap-1.5">
                <ShieldWarning size={13} weight="fill" aria-hidden="true" className="text-rose-400" />
                <span>Chiếm quyền &amp; Rò rỉ Định tuyến BGP</span>
              </span>
              <span className="font-mono text-[11px] font-normal text-slate-400">
                {radar.bgpHijacks.length} hijack · {radar.bgpLeaks.length} rò rỉ
              </span>
            </div>

            {topHijacks.length === 0 ? (
              <p className="mt-2 text-xs text-slate-400">Không ghi nhận sự kiện chiếm quyền BGP đáng chú ý.</p>
            ) : (
              <ul className="mt-2 divide-y divide-slate-800/80">
                {topHijacks.map((hj) => (
                  <li key={hj.id} className="py-1.5 first:pt-0 last:pb-0">
                    <div className="flex flex-wrap items-center justify-between gap-1 font-mono text-[11px]">
                      <div className="flex flex-wrap items-center gap-1">
                        {hj.isVietnamInvolved && (
                          <span className="rounded border border-rose-500/50 bg-rose-500/20 px-1.5 py-0.2 font-bold text-rose-200">
                            VN
                          </span>
                        )}
                        {hj.rpkiInvalid && (
                          <span className="rounded border border-amber-500/45 bg-amber-500/15 px-1.5 py-0.2 text-amber-200">
                            RPKI sai lệch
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
                      <div className="mt-0.5 truncate font-mono text-[11px] text-slate-400">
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
              <span className="font-mono text-[11px] font-normal text-slate-400">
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
                      <div className="flex flex-wrap items-center justify-between gap-1 font-mono text-[11px]">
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
                    <div className="flex flex-wrap items-center justify-between gap-1 font-mono text-[11px]">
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
      </section>
    );
  }

  // variant === 'cyber': Vietnam DDoS L7/L3, Human vs Bot, AI Crawlers & Top DNS Domains
  const vn = radar.vnTelemetry;
  if (!vn && radar.vnTopDomains.length === 0) return null;

  return (
    <div className="@container border-b border-slate-800/80 bg-slate-900/45 px-3 py-2.5">
      <details className="group" open>
        <summary className="flex cursor-pointer list-none flex-wrap items-center justify-between gap-2 text-xs">
          <div className="flex flex-wrap items-center gap-1.5">
            <ShieldWarning size={14} weight="duotone" aria-hidden="true" className="shrink-0 text-amber-400" />
            <span className="font-semibold text-slate-100">Cloudflare Radar Việt Nam (7 ngày)</span>
            {vn && (
              <span className="rounded border border-slate-800 bg-[#0a1220] px-1.5 py-0.5 font-mono text-[11px] text-slate-300">
                Người thật {vn.humanPct}% · Bot {vn.botPct}%
              </span>
            )}
            {vn && (vn.l3ProtocolPct.tcp > 0 || vn.l3ProtocolPct.udp > 0) && (
              <span className="rounded border border-slate-800 bg-[#0a1220] px-1.5 py-0.5 font-mono text-[11px] text-slate-300">
                DDoS L3: TCP {vn.l3ProtocolPct.tcp}% · UDP {vn.l3ProtocolPct.udp}%
              </span>
            )}
            {vnHijacks.length > 0 && (
              <span className="rounded border border-rose-500/45 bg-rose-500/15 px-1.5 py-0.5 font-mono text-[11px] font-semibold text-rose-200">
                {vnHijacks.length} cảnh báo BGP VN
              </span>
            )}
          </div>

          <div className="flex shrink-0 items-center gap-2 font-mono text-[11px] text-slate-400">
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
              <div className="text-[11px] font-semibold text-slate-200">
                Nguồn &amp; Ngành bị tấn công DDoS L7 tại VN
              </div>
              {vn.l7AttackOrigins.length > 0 && (
                <div className="mt-1.5 space-y-1">
                  {vn.l7AttackOrigins.slice(0, 4).map((row) => (
                    <div key={row.code ?? row.label} className="flex items-center justify-between gap-2 text-[11px]">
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
                  <div className="text-[11px] font-medium text-slate-400">Ngành mục tiêu hàng đầu:</div>
                  {vn.l7TargetIndustries.slice(0, 3).map((ind) => (
                    <div key={ind.label} className="flex items-center justify-between gap-2 text-[11px]">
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
              <div className="flex items-center gap-1.5 text-[11px] font-semibold text-slate-200">
                <Robot size={13} weight="duotone" aria-hidden="true" className="text-violet-400" />
                <span>Thị phần Bot &amp; AI Crawler quét web VN</span>
              </div>
              <div className="mt-1.5 space-y-1">
                {vn.aiCrawlers.map((bot) => {
                  const isAiAgent = /claudebot|gptbot|chatgpt|meta-external|perplexity|bytespider|google-extended/i.test(
                    bot.label,
                  );
                  return (
                    <div key={bot.label} className="flex items-center justify-between gap-2 text-[11px]">
                      <span className="inline-flex min-w-0 items-center gap-1.5 truncate">
                        <span className="truncate font-mono text-slate-200">{bot.label}</span>
                        {isAiAgent && (
                          <span className="shrink-0 rounded border border-violet-500/40 bg-violet-500/15 px-1 text-[11px] text-violet-200">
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
          {radar.vnTopDomains.length > 0 && (
            <div className="rounded-md border border-slate-800 bg-[#0a1220] p-2.5">
              <div className="text-[11px] font-semibold text-slate-200">
                Top tên miền truy vấn DNS tại Việt Nam
              </div>
              <div className="mt-1.5 flex flex-wrap gap-1">
                {radar.vnTopDomains.slice(0, 8).map((dom) => (
                  <span
                    key={dom.domain}
                    title={dom.category ? `#${dom.rank} ${dom.domain} (${dom.category})` : `#${dom.rank} ${dom.domain}`}
                    className="inline-flex items-center gap-1 rounded border border-slate-800 bg-slate-900/80 px-1.5 py-0.5 font-mono text-[11px] text-slate-200"
                  >
                    <span className="text-slate-400">#{dom.rank}</span>
                    <span>{dom.domain}</span>
                  </span>
                ))}
              </div>
            </div>
          )}
        </div>
      </details>
    </div>
  );
});
