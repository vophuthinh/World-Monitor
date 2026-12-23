import { ArrowSquareOut, ShieldWarning } from '@phosphor-icons/react';
import { safeHref } from '../../lib/safe-href';
import type {
  GeoPointFeature,
  IocInfostealerDevice,
  IocLookupResult,
  VnPhishingAlertItem,
} from '@shared/types';

function InfostealerDeviceCards({ devices }: { devices: IocInfostealerDevice[] }) {
  return (
    <div className="space-y-1 pt-0.5">
      {devices.slice(0, 5).map((dev, idx) => (
        <div
          key={`${dev.computerName ?? 'dev'}-${dev.dateCompromised ?? idx}-${idx}`}
          className="space-y-0.5 rounded border border-rose-500/35 bg-rose-950/25 px-2 py-1 text-[11px]"
        >
          <div className="flex flex-wrap items-center justify-between gap-1.5">
            <span className="font-semibold text-rose-200">
              {dev.stealerFamily ? `[${dev.stealerFamily}] ` : '[Infostealer] '}
              <span className="text-slate-100">{dev.computerName ?? 'Thiết bị không rõ tên'}</span>
            </span>
            {dev.dateCompromised && (
              <span className="text-rose-300/90">Nhiễm: {dev.dateCompromised}</span>
            )}
          </div>
          <div className="flex flex-wrap items-center gap-x-2 gap-y-0.5 text-slate-300">
            {dev.operatingSystem && <span>{dev.operatingSystem}</span>}
            {dev.ip && <span className="text-slate-400">IP: {dev.ip}</span>}
            {(dev.corporateServices ?? 0) > 0 && (
              <span className="text-rose-300">
                {dev.corporateServices} tài khoản DN
              </span>
            )}
            {(dev.userServices ?? 0) > 0 && (
              <span className="text-amber-200">
                {dev.userServices} tài khoản dịch vụ
              </span>
            )}
          </div>
          {dev.maskedLogins && dev.maskedLogins.length > 0 && (
            <div className="truncate text-slate-400">
              Tài khoản (đã che): {dev.maskedLogins.join(' · ')}
            </div>
          )}
        </div>
      ))}
    </div>
  );
}

export function IocCyberPanel({
  cyberThreats,
  vnPhishingAlerts,
  iocQuery,
  setIocQuery,
  iocLoading,
  iocError,
  iocResult,
  setIocResult,
  runIocScan,
  translateVi,
}: {
  cyberThreats: GeoPointFeature[];
  vnPhishingAlerts?: VnPhishingAlertItem[];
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
    <div className="space-y-2 bg-slate-900/55 p-3">
      <div className="rounded-lg border border-slate-800 bg-[#0a1220] p-3">
        <div className="flex flex-wrap items-center justify-between gap-1.5">
          <div>
            <h2 className="flex items-center gap-1.5 text-[17px] font-semibold text-slate-100">
              <ShieldWarning size={13} className="text-cyan-400" weight="fill" />
              <span>Quét IOC / IP / CVE / Tên miền / Gói OSS · Email</span>
            </h2>
            <p className="mt-0.5 font-mono text-xs text-slate-400">
              Shodan · GreyNoise · NVD · CISA KEV · EPSS · PhishStats · RDAP · Infostealer · OSV.dev
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-1 font-mono text-xs">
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
            <button
              type="button"
              onClick={() => void runIocScan('hpt.vn')}
              className="rounded border border-slate-800 bg-slate-900/80 px-2 py-0.5 text-slate-300 transition hover:border-cyan-500/45 hover:text-cyan-200"
            >
              Thử Domain OSINT
            </button>
            <button
              type="button"
              onClick={() => void runIocScan('npm:lodash')}
              className="rounded border border-slate-800 bg-slate-900/80 px-2 py-0.5 text-slate-300 transition hover:border-cyan-500/45 hover:text-cyan-200"
            >
              Thử Gói OSS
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
            aria-label="Nhập địa chỉ IP, mã CVE, tên miền, email, @username hoặc gói OSS để quét trực tiếp"
            type="text"
            value={iocQuery}
            onChange={(e) => setIocQuery(e.target.value)}
            placeholder="IP (45.148.10.240), CVE-2024-38477, domain.vn, email@corp.vn, @username, npm:lodash..."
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
            <div className="flex flex-wrap items-center justify-between gap-2">
              <span className="font-bold text-slate-100">{iocResult.query}</span>
              <div className="flex flex-wrap items-center gap-1.5">
                <span
                  className={`rounded px-1.5 py-0.5 text-xs font-bold uppercase ${
                    iocResult.riskLevel === 'critical'
                      ? 'border border-rose-500/50 bg-rose-500/25 text-rose-200'
                      : iocResult.riskLevel === 'high'
                        ? 'border border-amber-500/45 bg-amber-500/20 text-amber-200'
                        : iocResult.riskLevel === 'medium'
                          ? 'border border-yellow-500/45 bg-yellow-500/18 text-yellow-200'
                          : 'border border-cyan-500/35 bg-cyan-500/15 text-cyan-200'
                  }`}
                >
                  {iocResult.kind === 'cve' && iocResult.cvssScore !== undefined
                    ? `CVSS ${iocResult.cvssScore} · ${iocResult.cvssSeverity}`
                    : iocResult.riskLevel === 'low' && iocResult.unavailableSources
                      ? 'CHƯA ĐỦ DỮ LIỆU'
                      : `RISK: ${iocResult.riskLevel}`}
                </span>
                {iocResult.unavailableSources && (
                  <span className="text-xs text-amber-300">
                    Chưa kiểm tra được: {iocResult.unavailableSources.join(', ')}
                  </span>
                )}
                {iocResult.kind === 'cve' && iocResult.inCisaKev && (
                  <span
                    title={`Lỗ hổng đang bị khai thác thực tế theo CISA KEV${iocResult.kevDateAdded ? ` · ngày thêm ${iocResult.kevDateAdded}` : ''}`}
                    className="rounded border border-rose-400/60 bg-rose-600/30 px-1.5 py-0.5 text-xs font-bold text-rose-100"
                  >
                    CISA KEV{iocResult.kevRansomwareUse === 'Known' ? ' · RANSOMWARE' : ''}
                  </span>
                )}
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

            {iocResult.kind === 'ip' && (
              <>
                {(iocResult.country || iocResult.org) && (
                  <div className="font-sans text-xs text-slate-300">
                    {[iocResult.city, iocResult.country, iocResult.org]
                      .filter(Boolean)
                      .join(' · ')}
                  </div>
                )}
                {(iocResult.greynoiseScannerNoise !== undefined ||
                  iocResult.greynoiseRiot !== undefined) && (
                  <div className="flex flex-wrap items-center gap-1.5 text-xs">
                    <span className="text-slate-500">GreyNoise:</span>
                    {iocResult.greynoiseClassification === 'malicious' ? (
                      <span className="rounded border border-rose-500/50 bg-rose-500/20 px-1.5 py-0.5 font-bold text-rose-200">
                        MALICIOUS MASS SCANNER
                      </span>
                    ) : iocResult.greynoiseRiot ? (
                      <span className="rounded border border-emerald-500/45 bg-emerald-500/15 px-1.5 py-0.5 font-semibold text-emerald-200">
                        RIOT · HẠ TẦNG HỢP PHÁP
                        {iocResult.greynoiseActorName ? ` (${iocResult.greynoiseActorName})` : ''}
                      </span>
                    ) : iocResult.greynoiseScannerNoise ? (
                      <span className="rounded border border-amber-500/45 bg-amber-500/18 px-1.5 py-0.5 font-semibold text-amber-200">
                        INTERNET SCANNER
                        {iocResult.greynoiseActorName ? ` · ${iocResult.greynoiseActorName}` : ''}
                      </span>
                    ) : (
                      <span className="text-slate-400">Chưa ghi nhận quét diện rộng</span>
                    )}
                    {iocResult.greynoiseLastSeen && (
                      <span className="text-slate-400">
                        · thấy lần cuối {iocResult.greynoiseLastSeen}
                      </span>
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
                {(iocResult.infostealerRecordCount ?? 0) > 0 && (
                  <div className="space-y-1 pt-0.5">
                    <div className="flex flex-wrap items-center gap-1.5 text-xs">
                      <span className="text-slate-500">Infostealer:</span>
                      <span className="rounded border border-rose-500/50 bg-rose-500/20 px-1.5 py-0.5 font-bold text-rose-200">
                        {iocResult.infostealerRecordCount} máy nhiễm trên IP này
                      </span>
                    </div>
                    {iocResult.infostealerDevices && (
                      <InfostealerDeviceCards devices={iocResult.infostealerDevices} />
                    )}
                  </div>
                )}
              </>
            )}

            {iocResult.kind === 'cve' && (
              <>
                <div className="font-sans text-xs leading-snug text-slate-200">
                  {translateVi
                    ? iocResult.descriptionVi || iocResult.description
                    : iocResult.description}
                </div>
                {iocResult.vectorString && (
                  <div className="truncate text-xs text-slate-400">{iocResult.vectorString}</div>
                )}
              </>
            )}

            {iocResult.kind === 'domain' && (
              <>
                <div className="flex flex-wrap items-center gap-1.5 text-slate-300">
                  <span className="text-slate-500">DNS IPv4:</span>
                  {iocResult.resolvedIps && iocResult.resolvedIps.length > 0 ? (
                    iocResult.resolvedIps.slice(0, 4).map((ip) => (
                      <button
                        key={ip}
                        type="button"
                        onClick={() => void runIocScan(ip)}
                        className="rounded border border-slate-700 bg-slate-800/80 px-1.5 py-0.5 text-cyan-200 hover:border-cyan-500/45"
                      >
                        {ip}
                      </button>
                    ))
                  ) : (
                    <span className="text-slate-400">Chưa phân giải được IP công cộng</span>
                  )}
                  {iocResult.rootDomain && iocResult.rootDomain !== iocResult.query && (
                    <button
                      type="button"
                      onClick={() => void runIocScan(iocResult.rootDomain)}
                      className="rounded border border-cyan-500/35 bg-cyan-500/10 px-1.5 py-0.5 text-[11px] text-cyan-200 hover:border-cyan-400"
                    >
                      Domain gốc: {iocResult.rootDomain}
                    </button>
                  )}
                </div>

                {(iocResult.domainRegisteredAt ||
                  iocResult.registrar ||
                  iocResult.tlsFirstSeenAt) && (
                  <div className="flex flex-wrap items-center gap-1.5 text-xs text-slate-300">
                    <span className="text-slate-500">
                      {iocResult.domainRegisteredAt ? 'RDAP:' : 'TLS đầu tiên:'}
                    </span>
                    {iocResult.domainRegisteredAt && (
                      <span>Đăng ký {iocResult.domainRegisteredAt}</span>
                    )}
                    {!iocResult.domainRegisteredAt && iocResult.tlsFirstSeenAt && (
                      <span>{iocResult.tlsFirstSeenAt}</span>
                    )}
                    {(iocResult.domainAgeDays ?? iocResult.tlsFirstSeenDays) !== undefined && (
                      <span
                        className={`rounded px-1.5 py-0.5 text-[11px] font-semibold ${
                          iocResult.newlyRegistered ||
                          (iocResult.domainAgeDays === undefined &&
                            (iocResult.tlsFirstSeenDays ?? 999) <= 30)
                            ? 'border border-rose-500/50 bg-rose-500/20 font-bold text-rose-200'
                            : (iocResult.domainAgeDays ?? iocResult.tlsFirstSeenDays ?? 999) <= 90
                              ? 'border border-amber-500/45 bg-amber-500/18 text-amber-200'
                              : 'border border-slate-700 bg-slate-800/80 text-slate-300'
                        }`}
                      >
                        {iocResult.newlyRegistered
                          ? `MỚI TẠO · ${iocResult.domainAgeDays} ngày`
                          : `${iocResult.domainAgeDays ?? iocResult.tlsFirstSeenDays} ngày`}
                      </span>
                    )}
                    {iocResult.registrar && (
                      <span className="text-slate-300">· {iocResult.registrar}</span>
                    )}
                    {iocResult.dnssecSigned && (
                      <span className="rounded border border-emerald-500/40 bg-emerald-500/15 px-1 py-0.5 text-[10px] text-emerald-200">
                        DNSSEC
                      </span>
                    )}
                  </div>
                )}

                <div className="flex flex-wrap items-center gap-2 text-xs">
                  <span className="text-slate-500">PhishStats:</span>
                  {(iocResult.phishStatsCount ?? 0) > 0 ? (
                    <span className="rounded border border-rose-500/50 bg-rose-500/20 px-1.5 py-0.5 font-bold text-rose-200">
                      {iocResult.phishStatsCount} cảnh báo Phishing
                    </span>
                  ) : (
                    <span className="text-emerald-300">0 ghi nhận</span>
                  )}
                  {iocResult.urlhausUrlCount !== undefined && iocResult.urlhausUrlCount > 0 && (
                    <span className="rounded border border-rose-500/50 bg-rose-500/20 px-1.5 py-0.5 font-bold text-rose-200">
                      URLhaus: {iocResult.urlhausUrlCount} URL mã độc
                    </span>
                  )}
                </div>

                {iocResult.infostealerTotal !== undefined && (
                  <div className="space-y-1 text-xs">
                    <div className="flex flex-wrap items-center gap-1.5">
                      <span className="text-slate-500">Infostealer:</span>
                      {iocResult.infostealerTotal > 0 ? (
                        <>
                          <span className="rounded border border-rose-500/50 bg-rose-500/20 px-1.5 py-0.5 font-bold text-rose-200">
                            {iocResult.infostealerTotal} máy lộ lọt
                          </span>
                          <span className="text-slate-300">
                            ({iocResult.infostealerEmployees ?? 0} nhân viên ·{' '}
                            {iocResult.infostealerUsers ?? 0} người dùng ·{' '}
                            {iocResult.infostealerThirdParties ?? 0} bên thứ 3)
                          </span>
                        </>
                      ) : (
                        <span className="text-emerald-300">0 ghi nhận lộ lọt</span>
                      )}
                    </div>
                    {iocResult.infostealerUrls && iocResult.infostealerUrls.length > 0 && (
                      <div className="space-y-0.5 rounded border border-amber-500/30 bg-amber-950/20 p-1.5 text-[11px] text-amber-100">
                        {iocResult.infostealerUrls.slice(0, 4).map((hit, idx) => (
                          <div key={idx} className="truncate">
                            <span className="text-amber-300">
                              [{hit.type === 'Employee' ? 'NV' : 'User'} ×{hit.occurrence}]
                            </span>{' '}
                            {hit.defangedUrl}
                          </div>
                        ))}
                      </div>
                    )}
                  </div>
                )}

                {iocResult.phishStatsMatches && iocResult.phishStatsMatches.length > 0 && (
                  <div className="space-y-1 rounded border border-rose-500/35 bg-rose-950/25 p-1.5 text-[11px] text-rose-100">
                    {iocResult.phishStatsMatches.slice(0, 3).map((m, idx) => (
                      <div key={idx} className="truncate">
                        {m.score !== undefined ? `[Điểm ${m.score}] ` : ''}
                        {m.defangedUrl}
                      </div>
                    ))}
                  </div>
                )}

                {iocResult.subdomains && iocResult.subdomains.length > 0 && (
                  <div className="flex flex-wrap items-center gap-1 pt-0.5 text-xs">
                    <span className="text-slate-500">
                      Subdomains ({iocResult.subdomainCount ?? iocResult.subdomains.length}):
                    </span>
                    {iocResult.subdomains.slice(0, 8).map((sub) => (
                      <button
                        key={sub}
                        type="button"
                        onClick={() => void runIocScan(sub)}
                        className="rounded border border-slate-700 bg-slate-800/80 px-1.5 py-0.5 text-[11px] text-cyan-200 hover:border-cyan-500/45"
                      >
                        {sub}
                      </button>
                    ))}
                    {(iocResult.subdomainCount ?? iocResult.subdomains.length) > 8 && (
                      <span className="text-[11px] text-slate-400">
                        +{(iocResult.subdomainCount ?? iocResult.subdomains.length) - 8} khác
                      </span>
                    )}
                  </div>
                )}

                {iocResult.ports && iocResult.ports.length > 0 && (
                  <div className="text-slate-300">
                    <span className="text-slate-500">Shodan Ports: </span>
                    {iocResult.ports.join(', ')}
                  </div>
                )}

                {iocResult.vulns && iocResult.vulns.length > 0 && (
                  <div className="flex flex-wrap items-center gap-1">
                    <span className="text-rose-300">CVE máy chủ ({iocResult.vulns.length}):</span>
                    {iocResult.vulns.slice(0, 5).map((v) => (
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
              </>
            )}

            {(iocResult.kind === 'email' || iocResult.kind === 'username') && (
              <>
                <div className="flex flex-wrap items-center gap-1.5 text-xs">
                  <span className="text-slate-500">Infostealer OSINT:</span>
                  {(iocResult.infostealerRecordCount ?? 0) > 0 ? (
                    <>
                      <span className="rounded border border-rose-500/50 bg-rose-500/20 px-1.5 py-0.5 font-bold text-rose-200">
                        {iocResult.infostealerRecordCount} thiết bị nhiễm mã độc đánh cắp mật khẩu
                      </span>
                      {((iocResult.corporateServicesCompromised ?? 0) > 0 ||
                        (iocResult.userServicesCompromised ?? 0) > 0) && (
                        <span className="text-slate-300">
                          ({iocResult.corporateServicesCompromised ?? 0} tài khoản DN ·{' '}
                          {iocResult.userServicesCompromised ?? 0} tài khoản cá nhân)
                        </span>
                      )}
                    </>
                  ) : (
                    <span className="text-emerald-300">
                      Chưa ghi nhận lộ lọt trên cơ sở dữ liệu Infostealer
                    </span>
                  )}
                  {iocResult.emailDomain && (
                    <button
                      type="button"
                      onClick={() => void runIocScan(iocResult.emailDomain)}
                      className="rounded border border-cyan-500/40 bg-cyan-500/15 px-1.5 py-0.5 text-[11px] text-cyan-200 hover:bg-cyan-500/25"
                    >
                      Pivot tên miền: {iocResult.emailDomain}
                    </button>
                  )}
                </div>
                {iocResult.infostealerDevices && iocResult.infostealerDevices.length > 0 && (
                  <InfostealerDeviceCards devices={iocResult.infostealerDevices} />
                )}
              </>
            )}

            {iocResult.kind === 'package' && (
              <>
                <div className="flex flex-wrap items-center gap-2 text-slate-300">
                  <span>
                    <span className="text-slate-500">Hệ sinh thái: </span>
                    {iocResult.packageEcosystem}
                  </span>
                  {iocResult.latestVersion && (
                    <span>
                      <span className="text-slate-500">Bản mới nhất (deps.dev): </span>
                      <strong className="text-cyan-200">{iocResult.latestVersion}</strong>
                    </span>
                  )}
                  <span>
                    <span className="text-slate-500">OSV.dev: </span>
                    <strong
                      className={
                        (iocResult.vulnCount ?? 0) > 0 ? 'text-amber-300' : 'text-emerald-300'
                      }
                    >
                      {iocResult.vulnCount ?? 0} lỗ hổng đã công bố
                    </strong>
                  </span>
                </div>

                {iocResult.packageAdvisories && iocResult.packageAdvisories.length > 0 && (
                  <div className="space-y-1 pt-0.5">
                    {iocResult.packageAdvisories.slice(0, 5).map((adv) => (
                      <div
                        key={adv.id}
                        className="flex flex-wrap items-center justify-between gap-1.5 rounded border border-slate-800 bg-[#0a1220] px-2 py-1 text-[11px]"
                      >
                        <div className="min-w-0 flex-1 truncate text-slate-200">
                          <strong className="text-amber-200">{adv.id}</strong>
                          {adv.severity ? ` [${adv.severity}]` : ''} · {adv.summary}
                        </div>
                        {adv.cveId && (
                          <button
                            type="button"
                            onClick={() => void runIocScan(adv.cveId)}
                            className="shrink-0 rounded border border-rose-500/40 bg-rose-500/15 px-1 py-0.5 text-[11px] text-rose-200 hover:bg-rose-500/30"
                          >
                            {adv.cveId}
                          </button>
                        )}
                      </div>
                    ))}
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

        {vnPhishingAlerts && vnPhishingAlerts.length > 0 && (
          <div className="mt-2.5 rounded-md border border-amber-500/35 bg-amber-950/20 p-2 font-mono text-xs">
            <div className="flex items-center justify-between gap-2">
              <span className="font-semibold text-amber-200">
                Cảnh báo URL Phishing .vn Mới (PhishStats)
              </span>
              <span className="rounded border border-amber-500/40 bg-amber-500/15 px-1.5 py-0.5 text-[11px] text-amber-200">
                {vnPhishingAlerts.length} mẫu
              </span>
            </div>
            <div className="mt-1.5 space-y-1">
              {vnPhishingAlerts.slice(0, 5).map((alert) => (
                <div
                  key={alert.id}
                  className="flex flex-wrap items-center justify-between gap-1.5 rounded border border-slate-800/80 bg-[#0a1220]/85 px-2 py-1 text-[11px]"
                >
                  <div className="min-w-0 flex-1 truncate">
                    <button
                      type="button"
                      title={`Quét tên miền ${alert.hostname} (đã vô hiệu hóa liên kết trực tiếp để tránh mở trang lừa đảo)`}
                      onClick={() => void runIocScan(alert.hostname)}
                      className="font-semibold text-amber-300 hover:text-cyan-200 hover:underline"
                    >
                      {alert.hostname}
                    </button>
                    <span className="ml-1.5 text-slate-400">{alert.defangedUrl}</span>
                  </div>
                  <div className="flex shrink-0 items-center gap-1.5">
                    {alert.ip && (
                      <button
                        type="button"
                        onClick={() => void runIocScan(alert.ip)}
                        className="rounded border border-slate-700 bg-slate-800/80 px-1 py-0.5 text-cyan-200 hover:border-cyan-500/45"
                      >
                        {alert.ip}
                      </button>
                    )}
                    {alert.score !== undefined && (
                      <span className="rounded border border-rose-500/45 bg-rose-500/18 px-1 py-0.5 font-semibold text-rose-200">
                        {alert.score}
                      </span>
                    )}
                  </div>
                </div>
              ))}
            </div>
          </div>
        )}
      </div>
    </div>
  );
}
