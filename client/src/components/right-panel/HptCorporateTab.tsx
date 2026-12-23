import { Fragment, memo, useDeferredValue, useEffect, useMemo, useState } from 'react';
import { createSearchMatcher } from '@shared/search';
import { DayHeading, ItemTime, dayKeyOf, sortNewestFirst, startsNewDay } from './day-groups';
import {
  ArrowsClockwise,
  ArrowSquareOut,
  Buildings,
  ChartLineUp,
  FilePdf,
  Globe,
  Handshake,
  MagnifyingGlass,
  Scroll,
  ShieldCheck,
  ShieldWarning,
  Sparkle,
  SquaresFour,
} from '@phosphor-icons/react';
import type {
  CloudflareRadarSnapshot,
  CollectorId,
  HptCompanyIntelSnapshot,
  HptItemCategory,
  HptSentiment,
  MarketSnapshot,
  PolicyLegalSnapshot,
  TechCyberSnapshot,
} from '@shared/types';
import { HptExecutiveForecardSection } from './HptExecutiveForecardSection';
import { VnSymbolEarningsAndEventsPanel } from './markets/VnSymbolEarningsAndEventsPanel';
import { MiniSparkline, renderInlineMarkdown } from './shared';
import { safeHref } from '../../lib/safe-href';

const viDate = (iso: string) => iso.split('-').reverse().join('/');

/** The collector stamps undated items with the time it fetched them, so their timestamp must not be trusted. */
const UNDATED = 'Không rõ ngày';
const dayKeyOfItem = (item: { publishedAt: number; dateLabel?: string }) =>
  item.dateLabel === UNDATED ? '' : dayKeyOf(item.publishedAt);

export interface HptCorporateTabProps {
  hptIntel?: HptCompanyIntelSnapshot;
  policyLegal?: PolicyLegalSnapshot;
  techCyber?: TechCyberSnapshot;
  cloudflareRadar?: CloudflareRadarSnapshot;
  markets?: MarketSnapshot;
  sourceStale?: boolean;
  sentimentStats: { pos: number; neg: number; neu: number; total: number };
  refreshingIds?: ReadonlySet<string>;
  onForceRefresh?: (collectorId: CollectorId | 'polymarket-news') => void;
  onOpenStockChart?: (symbol: string) => void;
}

const HptCorporateTab = memo(function HptCorporateTab({
  hptIntel,
  policyLegal,
  techCyber,
  cloudflareRadar,
  markets,
  sourceStale,
  sentimentStats,
  refreshingIds,
  onForceRefresh,
  onOpenStockChart,
}: HptCorporateTabProps) {
  const [hptFilter, setHptFilter] = useState<'all' | 'filings' | HptItemCategory>('all');
  // Sentiment is its own filter, so it combines with the category (e.g. negative filings only).
  const [sentimentFilter, setSentimentFilter] = useState<HptSentiment | null>(null);
  const [hptQuery, setHptQuery] = useState('');
  const [visibleLimit, setVisibleLimit] = useState(25);
  const [showAllVerifiedDomains, setShowAllVerifiedDomains] = useState(false);
  const [showAllLookalikes, setShowAllLookalikes] = useState(false);
  const [showAllOpenTenders, setShowAllOpenTenders] = useState(false);

  const deferredHptQuery = useDeferredValue(hptQuery);

  const hptCategoryCounts = useMemo(() => {
    const list = hptIntel?.items ?? [];
    let filings = 0;
    let bidding_project = 0;
    let it_press_partner = 0;
    let press_social = 0;
    for (const item of list) {
      if (item.category === 'exchange_filing') filings += 1;
      else if (item.category === 'bidding_project') bidding_project += 1;
      else if (item.category === 'it_press_partner') it_press_partner += 1;
      else if (item.category === 'press_social') press_social += 1;
    }
    return { total: list.length, filings, bidding_project, it_press_partner, press_social };
  }, [hptIntel?.items]);

  useEffect(() => {
    setVisibleLimit(25);
  }, [hptFilter, sentimentFilter, deferredHptQuery]);

  const filteredHptItems = useMemo(() => {
    const list = hptIntel?.items ?? [];
    const matcher = deferredHptQuery.trim() ? createSearchMatcher(deferredHptQuery) : null;
    const filtered = list.filter((item) => {
      if (hptFilter === 'filings' && item.category !== 'exchange_filing') return false;
      if (sentimentFilter && item.sentiment !== sentimentFilter) return false;
      if (
        hptFilter !== 'all' &&
        hptFilter !== 'filings' &&
        item.category !== hptFilter
      ) {
        return false;
      }
      if (
        matcher &&
        !matcher(`${item.title} ${item.tbmtCode ?? ''} ${item.aiSummary ?? ''} ${item.source} ${item.badge}`)
      ) {
        return false;
      }
      return true;
    });
    return sortNewestFirst(filtered, (i) => (i.dateLabel === UNDATED ? 0 : i.publishedAt));
  }, [hptIntel?.items, hptFilter, sentimentFilter, deferredHptQuery]);

  return (
    <div className="min-h-0 flex-1 overflow-y-auto bg-[#0a1220]">
      <div className="space-y-2 border-b border-slate-800 bg-[#0a1220] p-3">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex min-w-0 items-center gap-1.5">
            <span className="rounded border border-cyan-500/45 bg-cyan-500/15 px-1.5 py-0.5 font-mono text-xs font-bold text-cyan-200">
              HPT · UPCoM
            </span>
            <h2 className="truncate text-[17px] font-semibold text-slate-100">
              Tin về HPT
            </h2>
            <span className="hidden font-mono text-xs text-slate-500 sm:inline">
              MST 0301447426
            </span>
          </div>

          <div className="flex shrink-0 items-center gap-1">
            {onOpenStockChart && (
              <button
                type="button"
                onClick={() => onOpenStockChart('HPT')}
                title="Mở biểu đồ nến lịch sử, MA50/MA200 & RSI(14) của cổ phiếu HPT"
                className="inline-flex items-center gap-1 rounded border border-cyan-500/45 bg-cyan-500/15 px-2 py-0.5 text-xs font-semibold text-cyan-200 transition hover:bg-cyan-500/25"
              >
                <ChartLineUp size={11} weight="bold" />
                Nến HPT
              </button>
            )}
            {onForceRefresh && (
              <button
                type="button"
                onClick={() => onForceRefresh('hpt-intel')}
                title="Quét mới Đấu thầu, CBTT HNX/UBCKNN, Simplize, Báo chí & Diễn đàn về HPT"
                className="inline-flex items-center gap-1 rounded border border-slate-800 bg-slate-900/75 px-2 py-0.5 text-xs font-medium text-slate-300 transition hover:border-cyan-500/45 hover:text-cyan-200"
              >
                <ArrowsClockwise
                  size={10}
                  className={refreshingIds?.has('hpt-intel') ? 'animate-spin text-cyan-300' : ''}
                />
                <span>Làm mới</span>
              </button>
            )}
          </div>
        </div>

        <div className="space-y-1.5 rounded-md border border-slate-800/80 bg-slate-900/70 px-2.5 py-2 font-mono">
          {(sourceStale || hptIntel?.stockRetained || hptIntel?.itemsRetained) && (
            <div className="flex items-center gap-1.5 text-xs text-amber-300" role="status">
              <ArrowsClockwise size={12} aria-hidden="true" className="shrink-0" />
              <span>
                {sourceStale ? 'Nguồn HPT lỗi; dữ liệu có thể đã cũ' : `Giữ lại dữ liệu cũ: ${[
                  hptIntel?.stockRetained && 'giá HPT',
                  hptIntel?.itemsRetained && 'tin HPT',
                ].filter(Boolean).join(', ')}`}
              </span>
            </div>
          )}
          <div className="flex flex-wrap items-center justify-between gap-2">
            {hptIntel?.stock ? (
              <div className="flex items-center gap-2.5">
                <div>
                  <div className="flex items-baseline gap-1.5 tabular-nums">
                    <span className="text-sm font-bold text-slate-100">
                      {(hptIntel.stock.priceThousandVnd * 1000).toLocaleString('en-US')}₫
                    </span>
                    {hptIntel.stock.priceKind === 'reference' && <span className="text-amber-300">Giá tham chiếu</span>}
                    <span
                      className={`text-xs font-semibold ${
                        (hptIntel.stock.changePercent ?? 0) >= 0 ? 'text-emerald-400' : 'text-rose-400'
                      }`}
                    >
                      {hptIntel.stock.changePercent === undefined ? '—' : `${hptIntel.stock.changePercent >= 0 ? '+' : ''}${hptIntel.stock.changePercent.toFixed(2)}%`}
                    </span>
                  </div>
                  <div className="text-xs text-slate-400 tabular-nums">
                    KL: {hptIntel.stock.volume === undefined ? '—' : `${hptIntel.stock.volume.toLocaleString('en-US')} cp`}
                    {hptIntel.stock.fundamentals?.ceilingThousandVnd
                      ? ` · Trần ${hptIntel.stock.fundamentals.ceilingThousandVnd} / Sàn ${hptIntel.stock.fundamentals.floorThousandVnd}`
                      : ' · Sàn HNX/UPCoM'}
                  </div>
                </div>
                <MiniSparkline
                  values={hptIntel.stock.sparkline}
                  positive={(hptIntel.stock.changePercent ?? 0) >= 0}
                />
              </div>
            ) : (
              <span className="text-xs text-slate-400">Mã HPT (UPCoM)</span>
            )}

            <div className="text-right text-xs">
              <div className="inline-flex items-center justify-end gap-1 font-semibold text-cyan-300">
                {hptIntel?.aiSentimentEnabled ? (
                  <>
                    <Sparkle size={12} weight="fill" aria-hidden="true" className="shrink-0 text-cyan-400" />
                    <span>AI phân tích tín hiệu</span>
                  </>
                ) : (
                  'Tổng hợp đa nguồn'
                )}
              </div>
              <div className="mt-0.5 text-slate-400 tabular-nums">
                Tích cực {sentimentStats.pos} · Trung lập {sentimentStats.neu} · Tiêu cực {sentimentStats.neg}
              </div>
            </div>
          </div>

          {hptIntel?.stock?.fundamentals && (
            <details className="border-t border-slate-800/85 pt-1.5 text-xs">
              <summary className="cursor-pointer font-semibold text-slate-300">Định giá &amp; nguồn số liệu</summary>
              <div className="mt-1.5 grid grid-cols-2 gap-2 text-xs tabular-nums">
                <div>
                  <span className="text-slate-500">P/E </span>
                  <strong className="text-cyan-300">
                    {hptIntel.stock.fundamentals.peRatio === undefined ? '—' : `${hptIntel.stock.fundamentals.peRatio.toFixed(2)}x`}
                  </strong>
                </div>
                <div>
                  <span className="text-slate-500">P/B </span>
                  <strong className="text-emerald-300">
                    {hptIntel.stock.fundamentals.pbRatio === undefined ? '—' : `${hptIntel.stock.fundamentals.pbRatio.toFixed(2)}x`}
                  </strong>
                </div>
                <div>
                  <span className="text-slate-500">Vốn hóa </span>
                  <strong className="text-slate-200">
                    {hptIntel.stock.fundamentals.marketCapBillionVnd
                      ? `${hptIntel.stock.fundamentals.marketCapBillionVnd} tỷ`
                      : '—'}
                  </strong>
                </div>
                <div>
                  <span className="text-slate-500">YTD </span>
                  <strong
                    className={
                      hptIntel.stock.fundamentals.ytdChangePct === undefined
                        ? 'text-slate-400'
                        : hptIntel.stock.fundamentals.ytdChangePct >= 0
                        ? 'text-emerald-300'
                        : 'text-rose-300'
                    }
                  >
                    {hptIntel.stock.fundamentals.ytdChangePct === undefined
                      ? '—'
                      : `${hptIntel.stock.fundamentals.ytdChangePct >= 0 ? '+' : ''}${hptIntel.stock.fundamentals.ytdChangePct}%`}
                  </strong>
                </div>
              </div>

              <div className="mt-1.5">
                <p className="text-xs text-slate-400">
                  P/B, vốn hóa: VNDirect{hptIntel.stock.fundamentals.valuationAsOf ? ` ngày ${viDate(hptIntel.stock.fundamentals.valuationAsOf)}` : ' (chưa lấy được)'}. YTD: Simplize.
                </p>
                {hptIntel.stock.fundamentals.peRatio === undefined && (
                  <p className="text-xs text-amber-200">
                    P/E: chưa có số cập nhật{hptIntel.stock.fundamentals.peAsOf ? ` (VNDirect tính lần cuối ${viDate(hptIntel.stock.fundamentals.peAsOf)})` : ''}.
                  </p>
                )}
              </div>
            </details>
          )}

          <VnSymbolEarningsAndEventsPanel symbol="HPT" />

          {hptIntel?.brandRadar &&
            (hptIntel.brandRadar.verifiedAssets.length > 0 ||
              hptIntel.brandRadar.suspiciousLookalikes.length > 0 ||
              hptIntel.brandRadar.partial ||
              hptIntel.brandRadar.retained) && (
              <details className="border-t border-slate-800/85 pt-1.5 text-xs">
                <summary className="flex cursor-pointer items-center justify-between gap-2 font-semibold text-slate-300">
                  <span className="inline-flex items-center gap-1">
                    {hptIntel.brandRadar.suspiciousLookalikes.length > 0 ? (
                      <ShieldWarning size={13} weight="fill" className="text-amber-300" />
                    ) : (
                      <ShieldCheck size={13} weight="duotone" className="text-emerald-300" />
                    )}
                    <span>
                      Bảo vệ thương hiệu &amp; SSL CT Logs (hpt.vn)
                      {hptIntel.brandRadar.retained && <span className="text-amber-300"> · dữ liệu lưu từ lần quét trước</span>}
                      {!hptIntel.brandRadar.retained && hptIntel.brandRadar.partial && <span className="text-amber-300"> · quét {hptIntel.brandRadar.queriesOk != null ? `${hptIntel.brandRadar.queriesOk}/${hptIntel.brandRadar.queriesTotal}` : 'chưa đủ'}</span>}
                    </span>
                  </span>
                  <span
                    className={`shrink-0 whitespace-nowrap rounded border px-1.5 py-0.5 text-xs tabular-nums ${
                      hptIntel.brandRadar.suspiciousLookalikes.length > 0
                        ? 'border-amber-400/50 bg-amber-500/15 text-amber-200'
                        : 'border-emerald-500/40 bg-emerald-500/12 text-emerald-300'
                    }`}
                  >
                    {hptIntel.brandRadar.suspiciousLookalikes.length > 0
                      ? `${hptIntel.brandRadar.suspiciousLookalikes.length} nghi vấn`
                      : `${hptIntel.brandRadar.verifiedAssets.length} miền hợp lệ`}
                  </span>
                </summary>

                <div className="mt-1.5 space-y-2 text-xs">
                  {hptIntel.brandRadar.suspiciousLookalikes.length > 0 ? (
                    <div className="space-y-1 rounded border border-amber-500/40 bg-amber-950/30 p-2">
                      <div className="font-semibold text-amber-200">
                        Cảnh báo tên miền giống hpt.vn trên sổ cái Certificate Transparency:
                      </div>
                      {(showAllLookalikes
                        ? hptIntel.brandRadar.suspiciousLookalikes
                        : hptIntel.brandRadar.suspiciousLookalikes.slice(0, 5)
                      ).map((entry) => (
                        <div key={entry.domain} className="flex flex-wrap items-center justify-between gap-1 text-slate-200">
                          <div className="flex flex-wrap items-center gap-1.5">
                            <span className="font-semibold text-amber-300">{entry.domain}</span>
                            {entry.dnsActive !== undefined && (
                              <span
                                className={`rounded border px-1.5 py-0.5 text-[11px] font-semibold ${
                                  entry.dnsActive
                                    ? 'border-rose-500/55 bg-rose-500/20 text-rose-200'
                                    : 'border-slate-700 bg-slate-800/80 text-slate-400'
                                }`}
                              >
                                {entry.dnsActive
                                  ? `DNS Hoạt động${entry.resolvedIp ? ` · ${entry.resolvedIp}` : ''}`
                                  : 'Chưa trỏ IP'}
                              </span>
                            )}
                          </div>
                          <span className="text-xs text-amber-200/90">
                            Rủi ro {entry.riskScore}/100 · {entry.reasons[0]}
                          </span>
                        </div>
                      ))}
                      {hptIntel.brandRadar.suspiciousLookalikes.length > 5 && (
                        <button
                          type="button"
                          aria-expanded={showAllLookalikes}
                          onClick={() => setShowAllLookalikes((v) => !v)}
                          className="mt-1 rounded border border-amber-400/45 bg-amber-500/15 px-2 py-0.5 text-xs font-semibold text-amber-200 transition hover:bg-amber-500/25"
                        >
                          {showAllLookalikes
                            ? 'Thu gọn'
                            : `+${hptIntel.brandRadar.suspiciousLookalikes.length - 5} miền khác`}
                        </button>
                      )}
                    </div>
                  ) : hptIntel.brandRadar.partial ? (
                    <p className="text-amber-300">
                      {hptIntel.brandRadar.primaryOk === false
                        ? `Chưa đủ dữ liệu để kết luận: truy vấn chính hpt.vn trên crt.sh lỗi (${hptIntel.brandRadar.scannedCertCount} bản ghi CT đã đọc). Sẽ thử lại sau 30 phút.`
                        : `Đã đọc ${hptIntel.brandRadar.scannedCertCount} bản ghi CT${hptIntel.brandRadar.queriesOk != null ? ` từ ${hptIntel.brandRadar.queriesOk}/${hptIntel.brandRadar.queriesTotal} truy vấn crt.sh` : ''}, chưa thấy tên giả mạo. Các truy vấn tìm tên giống hpt.vn còn lại đang lỗi, sẽ thử lại sau 30 phút.`}
                    </p>
                  ) : (
                    <p className="text-emerald-300">
                      Không phát hiện chứng chỉ TLS giả mạo thương hiệu hpt.vn trong đợt quét ({hptIntel.brandRadar.scannedCertCount} bản ghi CT).
                    </p>
                  )}

                  {hptIntel.brandRadar.verifiedAssets.length > 0 && (
                    <div>
                      <div className="text-slate-400">
                        Bề mặt subdomain chính thức đã cấp chứng chỉ ({hptIntel.brandRadar.verifiedAssets.length}):
                      </div>
                      <div className="mt-1 flex flex-wrap items-center gap-1">
                        {(showAllVerifiedDomains
                          ? hptIntel.brandRadar.verifiedAssets
                          : hptIntel.brandRadar.verifiedAssets.slice(0, 10)
                        ).map((asset) => (
                          <span
                            key={asset.domain}
                            title={asset.issuer ? `CA: ${asset.issuer}${asset.loggedAt ? ` · ${asset.loggedAt}` : ''}` : asset.domain}
                            className="rounded border border-slate-700/80 bg-slate-800/75 px-1.5 py-0.5 text-xs text-cyan-200"
                          >
                            {asset.domain}
                          </span>
                        ))}
                        {hptIntel.brandRadar.verifiedAssets.length > 10 && (
                          <button
                            type="button"
                            aria-expanded={showAllVerifiedDomains}
                            onClick={() => setShowAllVerifiedDomains((v) => !v)}
                            className="rounded border border-cyan-500/45 bg-cyan-500/15 px-1.5 py-0.5 text-xs font-semibold text-cyan-200 transition hover:bg-cyan-500/25"
                          >
                            {showAllVerifiedDomains
                              ? 'Thu gọn'
                              : `+${hptIntel.brandRadar.verifiedAssets.length - 10} miền khác`}
                          </button>
                        )}
                      </div>
                    </div>
                  )}
                </div>
              </details>
            )}

          {hptIntel?.publicProcurement &&
            (Boolean(hptIntel.publicProcurement.muasamcongStats) ||
              hptIntel.publicProcurement.openIctTenders.length > 0) && (
              <details className="border-t border-slate-800/85 pt-1.5 text-xs">
                <summary className="flex cursor-pointer items-center justify-between gap-2 font-semibold text-slate-300">
                  <span className="inline-flex items-center gap-1">
                    <Buildings size={13} weight="duotone" aria-hidden="true" className="shrink-0 text-cyan-300" />
                    <span>
                      Radar Đấu thầu Quốc gia (MuaSắmCông)
                      {hptIntel.publicProcurement.retained && (
                        <span className="text-amber-300"> · dữ liệu lưu từ chu kỳ trước</span>
                      )}
                    </span>
                  </span>
                  <span className="shrink-0 whitespace-nowrap rounded border border-cyan-500/40 bg-cyan-500/12 px-1.5 py-0.5 text-xs text-cyan-200 tabular-nums">
                    {hptIntel.publicProcurement.openIctTenders.length > 0
                      ? `${hptIntel.publicProcurement.openIctTenders.length} gói CNTT mở`
                      : 'Thị trường thầu'}
                  </span>
                </summary>

                <div className="mt-1.5 space-y-2 text-xs">
                  {hptIntel.publicProcurement.muasamcongStats && (
                    <div className="flex flex-wrap items-center justify-between gap-1.5 rounded border border-emerald-500/25 bg-emerald-950/20 px-2 py-1.5 text-[11px] text-slate-300 tabular-nums">
                      <span>
                        <strong className="text-emerald-300">EGP Bộ Tài chính (lũy kế):</strong>{' '}
                        {hptIntel.publicProcurement.muasamcongStats.totalBid !== undefined
                          ? `${hptIntel.publicProcurement.muasamcongStats.totalBid.toLocaleString('en-US')} gói thầu`
                          : '—'}
                        {hptIntel.publicProcurement.muasamcongStats.totalValueBidDisplay
                          ? ` · ${hptIntel.publicProcurement.muasamcongStats.totalValueBidDisplay}`
                          : ''}
                        {hptIntel.publicProcurement.muasamcongStats.onSchedulePct !== undefined
                          ? ` · Đúng tiến độ ${hptIntel.publicProcurement.muasamcongStats.onSchedulePct}%`
                          : ''}
                      </span>
                      {hptIntel.publicProcurement.muasamcongStats.totalViolateContractor !== undefined && (
                        <span className="text-amber-200">
                          Vi phạm: {hptIntel.publicProcurement.muasamcongStats.totalViolateContractor.toLocaleString('en-US')} NT
                        </span>
                      )}
                    </div>
                  )}

                  <div className="flex flex-wrap items-center justify-between gap-1.5 text-[11px] text-slate-400">
                    <span className="flex flex-wrap items-center gap-1">
                      <span>
                        Nguồn: Hệ thống mạng đấu thầu quốc gia (Bộ Tài chính)
                      </span>
                    </span>
                    <div className="flex flex-wrap items-center gap-1.5">
                      <a
                        href={safeHref(hptIntel.publicProcurement.muasamcongPortalUrl)}
                        target="_blank"
                        rel="noreferrer"
                        className="inline-flex items-center gap-0.5 rounded border border-emerald-500/40 bg-emerald-500/12 px-1.5 py-0.5 font-semibold text-emerald-200 transition hover:bg-emerald-500/25"
                      >
                        <span>Cổng MuaSắmCông</span>
                        <ArrowSquareOut size={10} aria-hidden="true" />
                      </a>
                    </div>
                  </div>

                  {hptIntel.publicProcurement.openIctTenders.length > 0 && (
                    <div className="space-y-1.5">
                      <div className="font-semibold text-slate-300">
                        Gói thầu CNTT &amp; An toàn thông tin đang mời thầu:
                      </div>
                      <div className="divide-y divide-slate-800/80 rounded border border-slate-800 bg-[#0a1220]">
                        {(showAllOpenTenders
                          ? hptIntel.publicProcurement.openIctTenders
                          : hptIntel.publicProcurement.openIctTenders.slice(0, 5)
                        ).map((tender) => (
                          <div key={tender.tbmtCode} className="space-y-1 px-2.5 py-2">
                            <div className="flex flex-wrap items-center justify-between gap-1 text-[11px] tabular-nums">
                              <div className="flex flex-wrap items-center gap-1">
                                <span className="rounded border border-slate-700 bg-slate-800/90 px-1 py-0.5 font-semibold text-cyan-200">
                                  {tender.tbmtCode}
                                </span>
                                {tender.fitScore !== undefined && tender.fitScore >= 35 && (
                                  <span
                                    title={tender.fitReasons?.join(' · ')}
                                    className={`rounded border px-1 py-0.5 font-semibold ${
                                      tender.fitScore >= 60
                                        ? 'border-emerald-500/50 bg-emerald-500/15 text-emerald-200'
                                        : 'border-cyan-500/40 bg-cyan-500/12 text-cyan-200'
                                    }`}
                                  >
                                    {tender.fitScore >= 60 ? 'Phù hợp cao' : 'Phù hợp'} · {tender.fitScore}
                                  </span>
                                )}
                                {tender.countdownLabel && (
                                  <span className="rounded border border-amber-500/40 bg-amber-500/15 px-1 py-0.5 text-amber-200">
                                    {tender.countdownLabel}
                                  </span>
                                )}
                                {tender.bidFieldLabel && (
                                  <span className="text-slate-400">{tender.bidFieldLabel}</span>
                                )}
                              </div>
                              {tender.priceDisplay && (
                                <span className="font-bold text-emerald-300">{tender.priceDisplay}</span>
                              )}
                            </div>

                            <a
                              href={safeHref(tender.muasamcongUrl)}
                              target="_blank"
                              rel="noreferrer"
                              className="block font-sans text-xs font-semibold leading-snug text-slate-100 hover:text-cyan-300"
                            >
                              {tender.title}
                            </a>
                            {tender.fitReasons && tender.fitReasons.length > 0 && (
                              <div className="text-[11px] text-slate-400">{tender.fitReasons.join(' · ')}</div>
                            )}

                            <div className="flex flex-wrap items-center justify-between gap-1.5 text-[11px] text-slate-400">
                              <span className="truncate">
                                {[tender.procuringEntity, tender.location, tender.closingTimeLabel && `Đóng ${tender.closingTimeLabel}`]
                                  .filter(Boolean)
                                  .join(' · ')}
                              </span>
                            </div>
                          </div>
                        ))}
                      </div>
                      {hptIntel.publicProcurement.openIctTenders.length > 5 && (
                        <button
                          type="button"
                          aria-expanded={showAllOpenTenders}
                          onClick={() => setShowAllOpenTenders((v) => !v)}
                          className="rounded border border-cyan-500/45 bg-cyan-500/15 px-2 py-0.5 text-xs font-semibold text-cyan-200 transition hover:bg-cyan-500/25"
                        >
                          {showAllOpenTenders
                            ? 'Thu gọn gói CNTT'
                            : `+${hptIntel.publicProcurement.openIctTenders.length - 5} gói CNTT khác`}
                        </button>
                      )}
                    </div>
                  )}
                </div>
              </details>
            )}

          <details className="border-t border-slate-800/80 pt-1.5 text-xs">
            <summary className="cursor-pointer font-semibold text-slate-300">Nguồn tra cứu gốc</summary>
            <div className="mt-1.5 flex flex-wrap items-center gap-1">
              {[
                { label: 'MuaSắmCông (Bộ Tài chính)', href: 'https://muasamcong.mof.gov.vn/' },
                { label: 'Simplize HPT', href: 'https://simplize.vn/co-phieu/HPT' },
                { label: 'Thuế GDT', href: 'https://tracuunnt.gdt.gov.vn/' },
                { label: 'ĐKKD', href: 'https://dangkykinhdoanh.gov.vn/' },
                { label: 'Bản án Tòa án', href: 'https://congbobanan.toaan.gov.vn/' },
                { label: 'SHTT WIPO', href: 'http://wipopublish.ipvietnam.gov.vn/' },
              ].map((ext) => (
                <a
                  key={ext.label}
                  href={safeHref(ext.href)}
                  target="_blank"
                  rel="noreferrer"
                  className="inline-flex items-center gap-0.5 rounded border border-slate-800 bg-[#0a1220] px-1.5 py-0.5 text-slate-300 transition hover:border-cyan-500/45 hover:text-cyan-200"
                >
                  <span>{ext.label}</span>
                  <ArrowSquareOut size={10} aria-hidden="true" className="shrink-0" />
                </a>
              ))}
            </div>
          </details>
        </div>

        <div className="flex flex-wrap gap-1">
          {(
            [
              {
                id: 'all',
                label: `Tất cả (${hptCategoryCounts.total})`,
                icon: <SquaresFour size={13} weight="duotone" aria-hidden="true" className="shrink-0 text-slate-300" />,
              },
              {
                id: 'filings',
                label: `CBTT & Cổ đông (${hptCategoryCounts.filings})`,
                icon: <Scroll size={13} weight="duotone" aria-hidden="true" className="shrink-0 text-emerald-300" />,
              },
              {
                id: 'bidding_project',
                label: `Đấu thầu & Dự án (${hptCategoryCounts.bidding_project})`,
                icon: <Buildings size={13} weight="duotone" aria-hidden="true" className="shrink-0 text-sky-300" />,
              },
              {
                id: 'it_press_partner',
                label: `Báo CNTT · Đối tác (${hptCategoryCounts.it_press_partner})`,
                icon: <Handshake size={13} weight="duotone" aria-hidden="true" className="shrink-0 text-cyan-300" />,
              },
              {
                id: 'press_social',
                label: `Báo Mới · Reddit · YT · Diễn đàn (${hptCategoryCounts.press_social})`,
                icon: <Globe size={13} weight="duotone" aria-hidden="true" className="shrink-0 text-indigo-300" />,
              },
            ] as const
          ).map((tab) => (
            <button
              key={tab.id}
              type="button"
              aria-pressed={hptFilter === tab.id}
              onClick={() => setHptFilter(tab.id)}
              className={`inline-flex items-center gap-1.5 rounded border px-2 py-1 text-xs font-medium transition ${
                hptFilter === tab.id
                  ? 'border-cyan-500/50 bg-cyan-500/15 font-semibold text-cyan-200'
                  : 'border-slate-800 bg-slate-900/70 text-slate-400 hover:text-slate-200'
              }`}
            >
              {tab.icon}
              <span>{tab.label}</span>
            </button>
          ))}
        </div>

        <div role="group" aria-label="Lọc theo sắc thái" className="flex flex-wrap items-center gap-1">
          <span className="mr-1 text-xs text-slate-400">Sắc thái</span>
          {(
            [
              { id: null, label: 'Tất cả', count: hptIntel?.items.length ?? 0, on: 'border-cyan-500/50 bg-cyan-500/15 text-cyan-200' },
              { id: 'positive', label: 'Tích cực', count: sentimentStats.pos, on: 'border-emerald-500/50 bg-emerald-500/18 text-emerald-200' },
              { id: 'neutral', label: 'Trung lập', count: sentimentStats.neu, on: 'border-sky-500/50 bg-sky-500/18 text-sky-200' },
              { id: 'negative', label: 'Tiêu cực', count: sentimentStats.neg, on: 'border-rose-500/50 bg-rose-500/18 text-rose-200' },
            ] as const
          ).map((opt) => {
            const active = sentimentFilter === opt.id;
            const empty = opt.id !== null && opt.count === 0;
            return (
              <button
                key={opt.label}
                type="button"
                aria-pressed={active}
                disabled={empty}
                onClick={() => setSentimentFilter(opt.id)}
                className={`inline-flex items-center gap-1.5 rounded border px-2 py-1 text-xs font-medium transition disabled:cursor-not-allowed disabled:opacity-40 ${
                  active ? `${opt.on} font-semibold` : 'border-slate-800 bg-slate-900/70 text-slate-400 hover:text-slate-200'
                }`}
              >
                {opt.label}
                <span className="tabular-nums opacity-80">{opt.count}</span>
              </button>
            );
          })}
        </div>

        <div className="relative">
          <MagnifyingGlass
            size={13}
            aria-hidden="true"
            className="pointer-events-none absolute left-2.5 top-1/2 -translate-y-1/2 text-slate-500"
          />
          <input
            id="hpt-corporate-search"
            name="hptQuery"
            type="text"
            value={hptQuery}
            onChange={(e) => setHptQuery(e.target.value)}
            placeholder="Tìm nhanh cổ tức, đấu thầu, đối tác Microsoft, HSOC, Reddit..."
            aria-label="Tìm tin tức về HPT"
            className="min-h-9 w-full rounded-md border border-slate-800 bg-slate-900/70 py-1.5 pl-7 pr-7 text-base text-slate-100 placeholder:text-slate-500 focus:border-cyan-400 focus:outline-none sm:min-h-0 sm:text-xs"
          />
          {hptQuery && (
            <button
              type="button"
              aria-label="Xóa từ khóa tìm kiếm"
              onClick={() => setHptQuery('')}
              className="absolute right-1.5 top-1/2 flex h-6 w-6 -translate-y-1/2 items-center justify-center rounded text-sm leading-none text-slate-400 transition hover:bg-slate-800 hover:text-slate-100"
            >
              ×
            </button>
          )}
        </div>
        <p className="text-xs text-slate-400" aria-live="polite">
          {filteredHptItems.length} bài phù hợp trong {hptIntel?.items.length ?? 0} bài hiện có
        </p>
      </div>

      <HptExecutiveForecardSection
        hptIntel={hptIntel}
        policyLegal={policyLegal}
        techCyber={techCyber}
        cloudflareRadar={cloudflareRadar}
        markets={markets}
        onOpenStockChart={onOpenStockChart}
      />

      <div className="intel-feed-list divide-y divide-slate-800/80 bg-[#0a1220]">
        {filteredHptItems.length === 0 ? (
          <div className="py-10 text-center text-[13px] text-slate-400">
            {!hptIntel || hptIntel.items.length === 0
              ? 'Chưa có thông tin về HPT.'
              : 'Không có bài viết nào khớp điều kiện lọc.'}
          </div>
        ) : (
          <>
            {filteredHptItems.slice(0, visibleLimit).map((item, index, shown) => {
              const dayKey = dayKeyOfItem(item);
              const newDay = startsNewDay(shown, index, dayKeyOfItem);
              const sentBadge: Record<HptSentiment, { text: string; cls: string }> = {
                positive: {
                  text: 'TÍCH CỰC',
                  cls: 'border-emerald-500/45 bg-emerald-500/15 text-emerald-300',
                },
                neutral: {
                  text: 'TRUNG LẬP',
                  cls: 'border-sky-500/45 bg-sky-500/18 text-sky-200',
                },
                negative: {
                  text: 'TIÊU CỰC',
                  cls: 'border-rose-500/45 bg-rose-500/15 text-rose-300',
                },
              };
              const sb = sentBadge[item.sentiment];
              return (
                <Fragment key={item.id}>
                {newDay && <DayHeading dayKey={dayKey} />}
                <article
                  className="perf-card px-3 py-2.5 transition hover:bg-slate-900/65"
                >
                  <div className="flex flex-wrap items-center justify-between gap-1 font-mono text-xs">
                    <div className="flex flex-wrap items-center gap-1">
                      <span
                        className={`rounded border px-1.5 py-0.5 font-bold ${
                          item.category === 'exchange_filing'
                            ? 'border-amber-400/50 bg-amber-500/18 text-amber-200'
                            : item.category === 'bidding_project'
                              ? 'border-emerald-400/50 bg-emerald-500/18 text-emerald-200'
                              : item.category === 'it_press_partner'
                                ? 'border-teal-500/45 bg-teal-500/15 text-teal-200'
                                : 'border-indigo-400/45 bg-indigo-500/18 text-indigo-200'
                        }`}
                      >
                        {item.badge}
                      </span>
                      <span className={`rounded border px-1 py-0.5 font-semibold ${sb.cls}`}>
                        {sb.text}
                      </span>
                    </div>
                    <span className="font-medium text-slate-300 tabular-nums">
                      {item.dateLabel === UNDATED
                        ? <span className="item-rel !ml-0">chưa rõ ngày</span>
                        : item.dateLabel
                          ? <span className="item-rel !ml-0">chỉ có ngày</span>
                          : <ItemTime ts={item.publishedAt} />}
                    </span>
                  </div>

                  <a
                    href={safeHref(item.url)}
                    target="_blank"
                    rel="noreferrer"
                    title={item.title}
                    className="mt-1.5 line-clamp-3 break-words text-[13px] font-semibold leading-relaxed text-slate-100 hover:text-cyan-300"
                  >
                    {item.title}
                  </a>

                  {item.aiSummary && (
                    <p className="mt-1.5 flex items-start gap-1.5 rounded-md border border-slate-800/80 bg-slate-900/70 px-2.5 py-1.5 text-xs leading-snug text-slate-200">
                      <Sparkle size={13} weight="fill" aria-hidden="true" className="mt-0.5 shrink-0 text-cyan-400" />
                      <span>{renderInlineMarkdown(item.aiSummary)}</span>
                    </p>
                  )}

                  <div className="mt-2 flex items-center justify-between gap-2 font-mono text-xs">
                    <span className="truncate text-slate-400">{item.source}</span>
                    <div className="flex shrink-0 items-center gap-1.5">
                      {item.muasamcongUrl && (
                        <a
                          href={safeHref(item.muasamcongUrl)}
                          target="_blank"
                          rel="noreferrer"
                          className="inline-flex items-center gap-0.5 rounded border border-emerald-500/45 bg-emerald-600/15 px-1.5 py-0.5 font-semibold text-emerald-200 hover:bg-emerald-600/30"
                        >
                          <span>MuaSắmCông gốc</span>
                          <ArrowSquareOut size={10} aria-hidden="true" />
                        </a>
                      )}
                      {item.pdfUrl && (
                        <a
                          href={safeHref(item.pdfUrl)}
                          target="_blank"
                          rel="noreferrer"
                          className="inline-flex items-center gap-0.5 rounded border border-rose-500/45 bg-rose-600/20 px-1.5 py-0.5 font-semibold text-rose-200 hover:bg-rose-600/35"
                        >
                          <FilePdf size={11} weight="fill" />
                          PDF gốc
                        </a>
                      )}
                      <a
                        href={safeHref(item.url)}
                        target="_blank"
                        rel="noreferrer"
                        className="inline-flex items-center gap-0.5 text-slate-400 hover:text-cyan-200"
                      >
                        Chi tiết <ArrowSquareOut size={10} />
                      </a>
                    </div>
                  </div>
                </article>
                </Fragment>
              );
            })}
            {filteredHptItems.length > visibleLimit && (
              <div className="p-3 text-center">
                <button
                  type="button"
                  onClick={() => setVisibleLimit((v) => v + 40)}
                  className="rounded border border-slate-800 bg-slate-900/80 px-3 py-1.5 font-mono text-xs text-slate-300 transition hover:border-cyan-500/50 hover:text-cyan-200"
                >
                  Xem thêm ({filteredHptItems.length - visibleLimit} bài còn lại)
                </button>
              </div>
            )}
          </>
        )}
      </div>
    </div>
  );
});

export default HptCorporateTab;
