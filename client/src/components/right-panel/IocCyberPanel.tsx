import { ArrowSquareOut, ShieldWarning } from '@phosphor-icons/react';
import { safeHref } from '../../lib/safe-href';
import type { GeoPointFeature, IocLookupResult } from '@shared/types';

export function IocCyberPanel({ cyberThreats, iocQuery, setIocQuery, iocLoading, iocError, iocResult, setIocResult, runIocScan, translateVi }: {
  cyberThreats: GeoPointFeature[];
  iocQuery: string;
  setIocQuery: (value: string) => void;
  iocLoading: boolean;
  iocError: string | null;
  iocResult: IocLookupResult | null;
  setIocResult: (value: IocLookupResult | null) => void;
  runIocScan: (overrideQuery?: string) => Promise<void>;
  translateVi: boolean;
}) {
  return (
    <div className="bg-slate-900/55 p-3">
      <div className="rounded-lg border border-slate-800 bg-[#0a1220] p-3">
        <div className="flex flex-wrap items-center justify-between gap-1.5">
          <div>
            <h2 className="flex items-center gap-1.5 text-xs font-semibold text-slate-100">
              <ShieldWarning size={13} className="text-cyan-400" weight="fill" />
              <span>Quét IOC / IP / CVE trực tiếp</span>
            </h2>
            <p className="mt-0.5 font-mono text-[11px] text-slate-400">Shodan · GreyNoise · NVD · EPSS</p>
          </div>
          <div className="flex items-center gap-1 font-mono text-xs">
            <button
              type="button"
              onClick={() => {
                const sampleIp = String(
                  cyberThreats.find((c) => c.category === 'c2_ioc')?.meta.ipAddress ??
                    '45.148.10.240',
                );
                void runIocScan(sampleIp);
              }}
              className="rounded border border-slate-800 bg-slate-900/80 px-2 py-0.5 text-slate-300 transition hover:border-cyan-500/45 hover:text-cyan-200"
            >
              Thử IP C2
            </button>
            <button
              type="button"
              onClick={() => void runIocScan('CVE-2024-38477')}
              className="rounded border border-slate-800 bg-slate-900/80 px-2 py-0.5 text-slate-300 transition hover:border-cyan-500/45 hover:text-cyan-200"
            >
              Thử CVE
            </button>
          </div>
        </div>

        <form
          onSubmit={(e) => {
            e.preventDefault();
            void runIocScan();
          }}
          className="mt-2 flex items-center gap-1.5"
        >
          <input
            id="ioc-live-scan-input"
            name="iocQuery"
            aria-label="Nhập địa chỉ IP hoặc mã CVE để quét trực tiếp"
            type="text"
            value={iocQuery}
            onChange={(e) => setIocQuery(e.target.value)}
            placeholder="Nhập IP (45.148.10.240) hoặc CVE-2024-38477..."
            className="min-h-9 min-w-0 flex-1 rounded-md border border-slate-800 bg-slate-900/70 px-2.5 py-1.5 font-mono text-base text-slate-100 placeholder:text-slate-500 focus:border-cyan-400 focus:outline-none sm:min-h-0 sm:text-xs"
          />
          <button
            type="submit"
            disabled={iocLoading}
            className="min-h-9 shrink-0 rounded-md border border-cyan-500/50 bg-cyan-500/18 px-3 py-1.5 text-xs font-semibold text-cyan-200 transition hover:bg-cyan-500/25 disabled:opacity-50 sm:min-h-0"
          >
            {iocLoading ? 'Đang quét...' : 'Quét Live'}
          </button>
        </form>

        {iocError && (
          <div className="mt-2 rounded-md border border-rose-500/40 bg-rose-950/40 px-2.5 py-1.5 text-xs text-rose-200">
            {iocError}
          </div>
        )}

        {iocResult && (
          <div className="mt-2 space-y-1.5 rounded-md border border-slate-800/80 bg-slate-900/70 p-2.5 font-mono text-xs">
            <div className="flex items-center justify-between gap-2">
              <span className="font-bold text-slate-100">{iocResult.query}</span>
              <div className="flex items-center gap-1.5">
                <span
                  className={`rounded px-1.5 py-0.5 text-xs font-bold uppercase ${
                    iocResult.riskLevel === 'critical'
                      ? 'border border-rose-500/50 bg-rose-500/25 text-rose-200'
                      : iocResult.riskLevel === 'high'
                        ? 'border border-amber-500/45 bg-amber-500/20 text-amber-200'
                        : 'border border-cyan-500/35 bg-cyan-500/15 text-cyan-200'
                  }`}
                >
                  {iocResult.kind === 'cve' && iocResult.cvssScore !== undefined
                    ? `CVSS ${iocResult.cvssScore} · ${iocResult.cvssSeverity}`
                    : `RISK: ${iocResult.riskLevel}`}
                </span>
                {iocResult.kind === 'cve' && iocResult.epssPercent !== undefined && (
                  <span
                    title={`Xác suất bị khai thác thực tế trong 30 ngày tới (FIRST.org EPSS)${iocResult.epssPercentile !== undefined ? ` · phân vị ${iocResult.epssPercentile}%` : ''}`}
                    className={`rounded px-1.5 py-0.5 text-xs font-bold ${
                      iocResult.epssPercent >= 25
                        ? 'border border-rose-400/55 bg-rose-500/20 text-rose-100'
                        : iocResult.epssPercent >= 5
                          ? 'border border-amber-400/50 bg-amber-500/20 text-amber-200'
                          : 'border border-emerald-500/40 bg-emerald-500/15 text-emerald-200'
                    }`}
                  >
                    EPSS {iocResult.epssPercent}%
                  </span>
                )}
                <button
                  type="button"
                  aria-label="Đóng kết quả quét"
                  onClick={() => setIocResult(null)}
                  className="text-slate-500 hover:text-slate-200"
                >
                  ×
                </button>
              </div>
            </div>

            {iocResult.kind === 'ip' ? (
              <>
                {(iocResult.country || iocResult.org) && (
                  <div className="font-sans text-xs text-slate-300">
                    {[iocResult.city, iocResult.country, iocResult.org]
                      .filter(Boolean)
                      .join(' · ')}
                  </div>
                )}
                {(iocResult.greynoiseScannerNoise !== undefined || iocResult.greynoiseRiot !== undefined) && (
                  <div className="flex flex-wrap items-center gap-1.5 text-xs">
                    <span className="text-slate-500">GreyNoise:</span>
                    {iocResult.greynoiseClassification === 'malicious' ? (
                      <span className="rounded border border-rose-500/50 bg-rose-500/20 px-1.5 py-0.5 font-bold text-rose-200">
                        MALICIOUS MASS SCANNER
                      </span>
                    ) : iocResult.greynoiseRiot ? (
                      <span className="rounded border border-emerald-500/45 bg-emerald-500/15 px-1.5 py-0.5 font-semibold text-emerald-200">
                        RIOT · HẠ TẦNG HỢP PHÁP{iocResult.greynoiseActorName ? ` (${iocResult.greynoiseActorName})` : ''}
                      </span>
                    ) : iocResult.greynoiseScannerNoise ? (
                      <span className="rounded border border-amber-500/45 bg-amber-500/18 px-1.5 py-0.5 font-semibold text-amber-200">
                        INTERNET SCANNER{iocResult.greynoiseActorName ? ` · ${iocResult.greynoiseActorName}` : ''}
                      </span>
                    ) : (
                      <span className="text-slate-400">Chưa ghi nhận quét diện rộng</span>
                    )}
                    {iocResult.greynoiseLastSeen && (
                      <span className="text-slate-400">· thấy lần cuối {iocResult.greynoiseLastSeen}</span>
                    )}
                  </div>
                )}
                <div className="text-slate-300">
                  <span className="text-slate-500">Cổng mở (Ports): </span>
                  {iocResult.ports && iocResult.ports.length > 0
                    ? iocResult.ports.join(', ')
                    : 'Không phát hiện cổng công khai'}
                </div>
                {iocResult.vulns && iocResult.vulns.length > 0 && (
                  <div className="flex flex-wrap items-center gap-1">
                    <span className="text-rose-300">Lỗ hổng ({iocResult.vulns.length}):</span>
                    {iocResult.vulns.slice(0, 6).map((v) => (
                      <button
                        key={v}
                        type="button"
                        onClick={() => void runIocScan(v)}
                        className="rounded border border-rose-500/40 bg-rose-500/15 px-1 py-0.5 text-xs text-rose-200 hover:bg-rose-500/30"
                      >
                        {v}
                      </button>
                    ))}
                  </div>
                )}
                {iocResult.cpes && iocResult.cpes.length > 0 && (
                  <div className="truncate text-xs text-slate-400">
                    CPE: {iocResult.cpes.slice(0, 3).join(' · ')}
                  </div>
                )}
              </>
            ) : (
              <>
                <div className="font-sans text-xs leading-snug text-slate-200">
                  {translateVi
                    ? iocResult.descriptionVi || iocResult.description
                    : iocResult.description}
                </div>
                {iocResult.vectorString && (
                  <div className="truncate text-xs text-slate-400">
                    {iocResult.vectorString}
                  </div>
                )}
              </>
            )}

            <div className="flex justify-end gap-3">
              {iocResult.greynoiseUrl && (
                <a
                  href={safeHref(iocResult.greynoiseUrl)}
                  target="_blank"
                  rel="noreferrer"
                  className="inline-flex items-center gap-0.5 text-xs text-cyan-300 hover:underline"
                >
                  GreyNoise <ArrowSquareOut size={10} />
                </a>
              )}
              <a
                href={safeHref(iocResult.referenceUrl)}
                target="_blank"
                rel="noreferrer"
                className="inline-flex items-center gap-0.5 text-xs text-cyan-300 hover:underline"
              >
                Mở hồ sơ gốc <ArrowSquareOut size={10} />
              </a>
            </div>
          </div>
        )}
      </div>
    </div>
  );
}
