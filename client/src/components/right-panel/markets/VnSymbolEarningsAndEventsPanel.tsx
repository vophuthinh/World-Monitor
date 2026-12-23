import { memo, useEffect, useState } from 'react';
import { CalendarCheck, ChartBar, Coins, UserSwitch } from '@phosphor-icons/react';
import { isMeetingDateOnly } from '@shared/corporate-events';
import type { VnSymbolCorporateIntel } from '@shared/types';

const clientSymbolIntelCache = new Map<string, { at: number; data: VnSymbolCorporateIntel }>();
const CLIENT_CACHE_TTL_MS = 10 * 60_000;

function isEligibleVnStockSymbol(raw: string): boolean {
  const s = raw.trim().toUpperCase();
  if (!/^[A-Z][A-Z0-9]{2,4}$/.test(s)) return false;
  if (/^VN30F/.test(s) || s === 'BTC' || s === 'ETH' || s === 'SOL' || s === 'GOLD' || s === 'PAXG') {
    return false;
  }
  return true;
}

function formatBillionCompact(val?: number): string {
  if (val === undefined || !Number.isFinite(val)) return '—';
  if (Math.abs(val) >= 1000) return `${(val / 1000).toFixed(1)}k`;
  if (Math.abs(val) >= 100) return val.toFixed(0);
  return val.toFixed(1);
}

function formatIsoShort(iso?: string): string {
  if (!iso) return '—';
  const parts = iso.slice(0, 10).split('-');
  return parts.length === 3 ? `${parts[2]}/${parts[1]}/${parts[0]}` : iso;
}

export interface VnSymbolEarningsAndEventsPanelProps {
  symbol: string;
}

export const VnSymbolEarningsAndEventsPanel = memo(function VnSymbolEarningsAndEventsPanel({
  symbol,
}: VnSymbolEarningsAndEventsPanelProps) {
  const upper = symbol.trim().toUpperCase();
  const eligible = isEligibleVnStockSymbol(upper);
  const [intel, setIntel] = useState<VnSymbolCorporateIntel | null>(() => {
    const c = clientSymbolIntelCache.get(upper);
    return c && Date.now() - c.at <= CLIENT_CACHE_TTL_MS ? c.data : null;
  });
  const [loading, setLoading] = useState(false);
  const [failed, setFailed] = useState(false);

  useEffect(() => {
    setFailed(false);
    if (!eligible) {
      setIntel(null);
      setLoading(false);
      return;
    }
    const cached = clientSymbolIntelCache.get(upper);
    if (cached && Date.now() - cached.at <= CLIENT_CACHE_TTL_MS) {
      setIntel(cached.data);
      setLoading(false);
      return;
    }

    const ctrl = new AbortController();
    setLoading(true);
    fetch(`/api/vn-stock-intel?symbol=${encodeURIComponent(upper)}`, { signal: ctrl.signal })
      .then(async (r) => {
        if (!r.ok) return null;
        return (await r.json()) as VnSymbolCorporateIntel;
      })
      .then((payload) => {
        if (ctrl.signal.aborted) return;
        if (
          payload &&
          payload.symbol === upper &&
          Array.isArray(payload.financials) &&
          Array.isArray(payload.events) &&
          Array.isArray(payload.insiderDeals)
        ) {
          if (!payload.incomplete) clientSymbolIntelCache.set(upper, { at: Date.now(), data: payload });
          setIntel(payload);
        } else {
          setIntel(null);
          setFailed(true);
        }
      })
      .catch(() => {
        if (ctrl.signal.aborted) return;
        setIntel(null);
        setFailed(true);
      })
      .finally(() => {
        if (!ctrl.signal.aborted) setLoading(false);
      });

    return () => ctrl.abort();
  }, [upper, eligible]);

  if (!eligible) return null;
  if (loading && !intel) {
    return (
      <div className="mt-2 rounded-md border border-slate-800 bg-slate-900/50 px-2.5 py-2 font-mono text-xs text-slate-400">
        Đang tải BCTC, lịch cổ tức GDKHQ &amp; giao dịch nội bộ của {upper}...
      </div>
    );
  }
  const incompleteNotice = (
    <div className="mt-2 rounded-md border border-amber-500/40 bg-amber-950/20 px-2.5 py-2 font-mono text-xs text-amber-200">
      Chưa tải được đầy đủ dữ liệu của {upper} từ VNDirect. Thử lại sau.
    </div>
  );
  if (failed || (intel?.incomplete && intel.financials.length + intel.events.length + intel.insiderDeals.length === 0)) {
    return incompleteNotice;
  }
  if (
    !intel ||
    (intel.financials.length === 0 && intel.events.length === 0 && intel.insiderDeals.length === 0)
  ) {
    return null;
  }

  const bars = intel.financials;
  const maxRev = Math.max(1, ...bars.map((b) => Math.abs(b.revenueBillionVnd ?? 0)));
  const maxNpat = Math.max(1, ...bars.map((b) => Math.abs(b.netProfitBillionVnd ?? 0)));

  return (
    <div className="mt-2.5 space-y-2.5 rounded-md border border-slate-800 bg-slate-900/65 p-2.5 font-mono text-xs">
      {intel.incomplete && incompleteNotice}
      {/* 1. 4-8 Period Revenue & NPAT Growth Bars */}
      {bars.length > 0 && (
        <div>
          <div className="flex flex-wrap items-center justify-between gap-1.5">
            <span className="inline-flex items-center gap-1 font-bold text-slate-100">
              <ChartBar size={13} weight="duotone" className="text-cyan-400" aria-hidden="true" />
              <span>
                TĂNG TRƯỞNG DOANH THU &amp; LNST {upper} (
                {intel.financialMode === 'quarterly' ? `${bars.length} QUÝ GẦN NHẤT` : 'SỐ LIỆU NĂM & KH ĐHĐCĐ'}
                , TỶ ₫)
              </span>
            </span>
            <span className="text-[11px] text-slate-400">
              <span className="text-cyan-300">■ Doanh thu/TOI</span> ·{' '}
              <span className="text-emerald-300">■ LNST</span>
            </span>
          </div>

          <div
            className="mt-2 grid gap-1.5"
            style={{ gridTemplateColumns: `repeat(${Math.min(8, Math.max(2, bars.length))}, minmax(0, 1fr))` }}
          >
            {bars.map((b) => {
              const revH =
                b.revenueBillionVnd !== undefined
                  ? Math.max(8, Math.round((Math.abs(b.revenueBillionVnd) / maxRev) * 44))
                  : 0;
              const npatH =
                b.netProfitBillionVnd !== undefined
                  ? Math.max(6, Math.round((Math.abs(b.netProfitBillionVnd) / maxNpat) * 44))
                  : 0;
              const npatNeg = (b.netProfitBillionVnd ?? 0) < 0;

              return (
                <div
                  key={`${b.reportKind}:${b.fiscalDate}`}
                  className={`flex flex-col justify-between rounded border px-1.5 py-1 text-center tabular-nums ${
                    b.reportKind === 'plan'
                      ? 'border-amber-500/40 bg-amber-950/20'
                      : 'border-slate-800 bg-[#0a1220]'
                  }`}
                >
                  <div className="flex h-12 items-end justify-center gap-1">
                    {revH > 0 && (
                      <div
                        style={{ height: `${revH}px` }}
                        title={`Doanh thu ${b.periodLabel}: ${b.revenueBillionVnd?.toLocaleString('vi-VN')} tỷ ₫`}
                        className={`w-2.5 rounded-t ${
                          b.reportKind === 'plan' ? 'bg-cyan-400/55' : 'bg-cyan-400/85'
                        }`}
                      />
                    )}
                    {npatH > 0 && (
                      <div
                        style={{ height: `${npatH}px` }}
                        title={`LNST ${b.periodLabel}: ${b.netProfitBillionVnd?.toLocaleString('vi-VN')} tỷ ₫`}
                        className={`w-2.5 rounded-t ${
                          npatNeg
                            ? 'bg-rose-400/85'
                            : b.reportKind === 'plan'
                              ? 'bg-amber-400/75'
                              : 'bg-emerald-400/85'
                        }`}
                      />
                    )}
                  </div>

                  <div className="mt-1 space-y-0.5 text-[10px]">
                    <div className="font-bold text-slate-200">{b.periodLabel}</div>
                    <div className="text-cyan-300" title="Doanh thu thuần / TOI (tỷ đồng)">
                      {formatBillionCompact(b.revenueBillionVnd)}
                    </div>
                    <div
                      className={npatNeg ? 'text-rose-300' : 'text-emerald-300'}
                      title="Lợi nhuận sau thuế (tỷ đồng)"
                    >
                      {formatBillionCompact(b.netProfitBillionVnd)}
                    </div>
                    {b.planRevenueBillionVnd && b.revenueBillionVnd !== undefined ? (
                      <div
                        className="text-[11px] text-amber-300"
                        title={`Kế hoạch: doanh thu ${b.planRevenueBillionVnd.toLocaleString('vi-VN')} tỷ ₫`}
                      >
                        đạt {((b.revenueBillionVnd / b.planRevenueBillionVnd) * 100).toFixed(0)}% KH DT
                      </div>
                    ) : null}
                    {b.sourceUrl && (
                      <a className="block text-[11px] text-cyan-300 underline" href={b.sourceUrl} target="_blank" rel="noreferrer">
                        BCTC kiểm toán
                      </a>
                    )}
                    {b.netProfitYoyPct !== undefined ? (
                      <div
                        className={`text-[11px] font-semibold ${
                          b.netProfitYoyPct >= 0 ? 'text-emerald-400' : 'text-rose-400'
                        }`}
                      >
                        {b.netProfitYoyPct >= 0 ? '+' : ''}
                        {b.netProfitYoyPct.toFixed(0)}% lãi YoY
                      </div>
                    ) : b.reportKind === 'plan' ? (
                      <div className="text-[11px] text-amber-300">Kế hoạch</div>
                    ) : null}
                  </div>
                </div>
              );
            })}
          </div>
        </div>
      )}

      {upper === 'HPT' && intel.financialMode === 'annual_and_plan' && (
        <p className="text-[11px] text-slate-400">Năm tài chính HPT tính từ 01/04 đến 31/03 năm sau.</p>
      )}

      {/* 2. Dividends / GDKHQ & Insider Filings */}
      {(intel.events.length > 0 || intel.insiderDeals.length > 0) && (
        <div
          className={`grid grid-cols-1 gap-2 border-t border-slate-800/80 pt-2 ${
            intel.events.length > 0 && intel.insiderDeals.length > 0 ? 'md:grid-cols-2' : ''
          }`}
        >
          {intel.events.length > 0 && (
            <div className="space-y-1">
              <div className="flex items-center gap-1 text-[11px] font-bold text-amber-300">
                <Coins size={12} aria-hidden="true" />
                <span>Lịch Cổ tức GDKHQ &amp; Sự kiện {upper}</span>
              </div>
              <ul className={`grid gap-1 text-[11px] ${intel.insiderDeals.length === 0 ? 'md:grid-cols-2' : ''}`}>
                {intel.events.slice(0, 4).map((ev) => (
                  <li key={ev.id} className="rounded border border-slate-800/90 bg-[#0a1220] px-2 py-1">
                    <div className="flex flex-wrap items-center justify-between gap-1">
                      <span className="inline-flex items-center gap-1 font-semibold text-slate-200">
                        <CalendarCheck size={11} className="text-amber-400" aria-hidden="true" />
                        <span>
                          {isMeetingDateOnly(ev) ? 'Ngày họp' : 'GDKHQ'}: {formatIsoShort(ev.exRightDate)}
                          {ev.kind === 'agm' && !isMeetingDateOnly(ev) && ev.executionDate
                            ? ` · Họp: ${formatIsoShort(ev.executionDate)}`
                            : ''}
                        </span>
                      </span>
                      {ev.cashVndPerShare !== undefined && (
                        <span className="rounded bg-amber-500/20 px-1 text-amber-200">
                          {ev.cashVndPerShare.toLocaleString('vi-VN')} đ/cp
                        </span>
                      )}
                      {ev.ratioLabel && (
                        <span className="rounded bg-cyan-500/20 px-1 text-cyan-200">
                          {ev.ratioLabel}
                        </span>
                      )}
                    </div>
                    <div className="mt-0.5 line-clamp-2 font-sans text-slate-300">{ev.note}</div>
                  </li>
                ))}
              </ul>
            </div>
          )}

          {intel.insiderDeals.length > 0 && (
            <div className="space-y-1">
              <div className="flex items-center gap-1 text-[11px] font-bold text-cyan-300">
                <UserSwitch size={12} aria-hidden="true" />
                <span>Giao dịch Nội bộ &amp; Cổ đông lớn {upper}</span>
              </div>
              <ul className="space-y-1 text-[11px]">
                {intel.insiderDeals.slice(0, 4).map((deal) => (
                  <li key={deal.id} className="rounded border border-slate-800/90 bg-[#0a1220] px-2 py-1">
                    <div className="flex items-center justify-between gap-1">
                      <span
                        className={`font-bold ${
                          deal.action === 'buy'
                            ? 'text-emerald-300'
                            : deal.action === 'sell'
                              ? 'text-rose-300'
                              : 'text-slate-300'
                        }`}
                      >
                        {deal.action === 'buy'
                          ? deal.status === 'completed'
                            ? 'ĐÃ MUA'
                            : 'ĐĂNG KÝ MUA'
                          : deal.action === 'sell'
                            ? deal.status === 'completed'
                              ? 'ĐÃ BÁN'
                              : 'ĐĂNG KÝ BÁN'
                            : 'CBTT NỘI BỘ'}
                        {deal.volumeShares !== undefined
                          ? ` · ${deal.volumeShares.toLocaleString('vi-VN')} CP`
                          : ''}
                      </span>
                      <span className="text-slate-400">{formatIsoShort(deal.date)}</span>
                    </div>
                    <div className="mt-0.5 line-clamp-2 font-sans text-slate-300">
                      {deal.actorSummary}
                    </div>
                  </li>
                ))}
              </ul>
            </div>
          )}
        </div>
      )}
    </div>
  );
});
