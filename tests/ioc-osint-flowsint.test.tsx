// @vitest-environment jsdom
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { act } from 'react';
import { createRoot } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { IocCyberPanel } from '../client/src/components/right-panel/IocCyberPanel';
import { createApp } from '../server/app';
import { CollectorScheduler } from '../server/cache/scheduler';
import { SnapshotStore } from '../server/cache/snapshot-store';
import {
  extractRegistrableDomain,
  extractSubdomainsFromCtPayload,
  lookupLiveIocOrCve,
  normalizeHudsonRockDomainPayload,
  parseRdapDomainPayload,
  resetIocLookupCacheForTest,
} from '../server/lib/ioc-scanner';
import { resetHostGuard } from '../server/lib/http';
import { RealtimeHub } from '../server/realtime/hub';
import type { IocLookupResult } from '../shared/types';

describe('Flowsint-derived Keyless OSINT Enrichers (HudsonRock Infostealer, RDAP Age, crt.sh Subdomain Pivot)', () => {
  beforeEach(() => {
    Object.assign(globalThis, { IS_REACT_ACT_ENVIRONMENT: true });
    resetIocLookupCacheForTest();
  });

  afterEach(() => {
    vi.unstubAllEnvs();
    vi.unstubAllGlobals();
    vi.restoreAllMocks();
  });

  it('extracts registrable root domains across gTLDs, multi-level .vn zones, and international ccTLDs', () => {
    expect(extractRegistrableDomain('mail.cloudflare.com')).toBe('cloudflare.com');
    expect(extractRegistrableDomain('cloudflare.com')).toBe('cloudflare.com');
    expect(extractRegistrableDomain('tuvan.acman.vn')).toBe('acman.vn');
    expect(extractRegistrableDomain('owa.mail.hpt.com.vn')).toBe('hpt.com.vn');
    expect(extractRegistrableDomain('portal.sbv.gov.vn')).toBe('sbv.gov.vn');
    expect(extractRegistrableDomain('app.startup.io.vn')).toBe('startup.io.vn');
    expect(extractRegistrableDomain('login.bank.co.uk')).toBe('bank.co.uk');
  });

  it('parses IANA RDAP domain registration/age/registrar/DNSSEC and crt.sh subdomains + TLS first-seen fallback', () => {
    const now = Date.parse('2026-12-23T00:00:00Z');
    const rdap = parseRdapDomainPayload(
      {
        ldhName: 'NEW-PHISH-PORTAL.COM',
        events: [
          { eventAction: 'registration', eventDate: '2026-12-10T08:00:00Z' },
          { eventAction: 'expiration', eventDate: '2027-12-10T08:00:00Z' },
        ],
        entities: [
          {
            roles: ['registrar'],
            vcardArray: [
              'vcard',
              [
                ['version', {}, 'text', '4.0'],
                ['fn', {}, 'text', 'NameCheap, Inc.'],
              ],
            ],
          },
        ],
        secureDNS: { delegationSigned: false },
      },
      now,
    );

    expect(rdap).toEqual({
      registeredAt: '2026-12-10',
      expiresAt: '2027-12-10',
      domainAgeDays: 12,
      newlyRegistered: true,
      registrar: 'NameCheap, Inc.',
      dnssecSigned: false,
    });

    const ctSummary = extractSubdomainsFromCtPayload(
      [
        {
          name_value: '*.acman.vn\ntuvan.acman.vn\nvpn.acman.vn\nmail.acman.vn\nunrelated.other.vn',
          not_before: '2024-03-15T00:00:00',
        },
        {
          common_name: 'erp.acman.vn',
          entry_timestamp: '2023-06-01T12:00:00.000',
        },
      ],
      'acman.vn',
      'tuvan.acman.vn',
      now,
    );

    expect(ctSummary.subdomainCount).toBe(3);
    expect(ctSummary.subdomains).toEqual(expect.arrayContaining(['mail.acman.vn', 'vpn.acman.vn', 'erp.acman.vn']));
    expect(ctSummary.subdomains).not.toContain('tuvan.acman.vn');
    expect(ctSummary.tlsFirstSeenAt).toBe('2023-06-01');
    expect(ctSummary.tlsFirstSeenDays).toBeGreaterThan(1200);
  });

  it('enriches domain lookups with HudsonRock Infostealer stats, RDAP newly-registered risk, and crt.sh subdomains (with .vn TLS fallback)', async () => {
    const now = Date.parse('2026-12-23T00:00:00Z');
    vi.spyOn(Date, 'now').mockReturnValue(now);

    const requestedUrls: string[] = [];
    vi.stubGlobal(
      'fetch',
      vi.fn(async (input: RequestInfo | URL) => {
        const u = String(input);
        requestedUrls.push(u);
        if (u.includes('phishstats.info:2096')) {
          return new Response(JSON.stringify([]), {
            status: 200,
            headers: { 'content-type': 'application/json' },
          });
        }
        if (u.includes('internetdb.shodan.io/')) {
          return new Response('not indexed', { status: 404 });
        }
        if (u === 'https://rdap.org/domain/corp-login.io') {
          return new Response(
            JSON.stringify({
              events: [
                { eventAction: 'registration', eventDate: '2026-12-18T00:00:00Z' },
                { eventAction: 'expiration', eventDate: '2027-12-18T00:00:00Z' },
              ],
              entities: [
                {
                  roles: ['registrar'],
                  vcardArray: ['vcard', [['fn', {}, 'text', 'Porkbun LLC']]],
                },
              ],
              secureDNS: { delegationSigned: true },
            }),
            { status: 200, headers: { 'content-type': 'application/json' } },
          );
        }
        if (u.includes('crt.sh/?q=%25.corp-login.io&output=json')) {
          return new Response(
            JSON.stringify([
              { name_value: 'sso.corp-login.io\nvpn.corp-login.io\nauth.corp-login.io', not_before: '2026-12-18T01:00:00' },
            ]),
            { status: 200, headers: { 'content-type': 'application/json' } },
          );
        }
        if (u.includes('cavalier.hudsonrock.com/api/json/v2/osint-tools/search-by-domain?domain=corp-login.io')) {
          return new Response(
            JSON.stringify({
              total: 14,
              employees: 6,
              users: 5,
              third_parties: 3,
              data: {
                employees_urls: [
                  { occurrence: 9, type: 'Employee', url: 'https://sso.corp-login.io/auth/login' },
                ],
                clients_urls: [
                  { occurrence: 5, type: 'User', url: 'https://portal.corp-login.io/signin' },
                ],
              },
            }),
            { status: 200, headers: { 'content-type': 'application/json' } },
          );
        }
        // .vn test case: RDAP returns 404, crt.sh provides TLS first seen
        if (u === 'https://rdap.org/domain/viet-corp.vn') {
          return new Response('no rdap for vn', { status: 404 });
        }
        if (u.includes('crt.sh/?q=%25.viet-corp.vn&output=json')) {
          return new Response(
            JSON.stringify([
              { name_value: 'mail.viet-corp.vn\nerp.viet-corp.vn', entry_timestamp: '2021-05-10T00:00:00Z' },
            ]),
            { status: 200, headers: { 'content-type': 'application/json' } },
          );
        }
        return new Response('not found', { status: 404 });
      }),
    );

    const res = await lookupLiveIocOrCve('https://auth.corp-login.io/login', {
      resolve4: async () => ['104.21.10.55'],
    });

    expect(requestedUrls).toContain('https://rdap.org/domain/corp-login.io');
    expect(res).toMatchObject({
      kind: 'domain',
      query: 'auth.corp-login.io',
      rootDomain: 'corp-login.io',
      riskLevel: 'critical',
      domainRegisteredAt: '2026-12-18',
      domainExpiresAt: '2027-12-18',
      domainAgeDays: 5,
      newlyRegistered: true,
      registrar: 'Porkbun LLC',
      dnssecSigned: true,
      subdomainCount: 2,
      subdomains: ['sso.corp-login.io', 'vpn.corp-login.io'],
      infostealerTotal: 14,
      infostealerEmployees: 6,
      infostealerUsers: 5,
      infostealerThirdParties: 3,
    });
    expect(res.infostealerUrls?.[0]).toMatchObject({
      defangedUrl: 'hxxps://sso[.]corp-login[.]io/auth/login',
      type: 'Employee',
      occurrence: 9,
    });

    const vnRes = await lookupLiveIocOrCve('viet-corp.vn', {
      resolve4: async () => ['103.28.36.20'],
    });
    expect(vnRes.domainRegisteredAt).toBeUndefined();
    expect(vnRes.tlsFirstSeenAt).toBe('2021-05-10');
    expect(vnRes.subdomains).toEqual(['erp.viet-corp.vn', 'mail.viet-corp.vn']);
  });

  it('supports Email & @Username Infostealer lookups, enriches IP lookups with stealer devices, and strips any unmasked login strings', async () => {
    await expect(lookupLiveIocOrCve('test@example.com')).rejects.toThrow(/tên miền dự trữ|không hợp lệ/i);
    await expect(lookupLiveIocOrCve('admin@localhost')).rejects.toThrow();

    vi.stubGlobal(
      'fetch',
      vi.fn(async (input: RequestInfo | URL) => {
        const u = String(input);
        if (u.includes('search-by-email?email=secops%40fintech-vn.com')) {
          return new Response(
            JSON.stringify({
              total_corporate_services: 2,
              total_user_services: 18,
              stealers: [
                {
                  computer_name: 'LAPTOP-VN09 (Minh)',
                  operating_system: 'Windows 11 Pro 23H2',
                  stealer_family: 'LummaC2',
                  date_compromised: '2026-11-15T10:20:00.000Z',
                  ip: '113.161.***.***',
                  total_corporate_services: 2,
                  total_user_services: 18,
                  top_logins: ['s*****@fintech-vn.com', 'RAW_UNMASKED_SECRET_MUST_DROP'],
                },
              ],
            }),
            { status: 200, headers: { 'content-type': 'application/json' } },
          );
        }
        if (u.includes('search-by-username?username=nguyen_soc')) {
          return new Response(
            JSON.stringify({
              total_corporate_services: 0,
              total_user_services: 0,
              stealers: [],
            }),
            { status: 200, headers: { 'content-type': 'application/json' } },
          );
        }
        if (u.includes('internetdb.shodan.io/45.148.10.240')) {
          return new Response(
            JSON.stringify({ ip: '45.148.10.240', ports: [443], vulns: [], cpes: [], hostnames: [], tags: [] }),
            { status: 200, headers: { 'content-type': 'application/json' } },
          );
        }
        if (u.includes('ipwho.is/45.148.10.240')) {
          return new Response(
            JSON.stringify({ success: true, country: 'Vietnam', city: 'Ho Chi Minh City', org: 'VNPT' }),
            { status: 200, headers: { 'content-type': 'application/json' } },
          );
        }
        if (u.includes('search-by-ip?ip=45.148.10.240')) {
          return new Response(
            JSON.stringify({
              stealers: [
                {
                  computer_name: 'PC-KT02',
                  operating_system: 'Windows 10 Pro',
                  stealer_family: 'RedLine',
                  date_compromised: '2026-10-04T04:00:00.000Z',
                  total_corporate_services: 1,
                  total_user_services: 12,
                },
              ],
            }),
            { status: 200, headers: { 'content-type': 'application/json' } },
          );
        }
        return new Response('not found', { status: 404 });
      }),
    );

    const emailRes = await lookupLiveIocOrCve('secops@fintech-vn.com');
    expect(emailRes).toMatchObject({
      kind: 'email',
      query: 'secops@fintech-vn.com',
      emailDomain: 'fintech-vn.com',
      riskLevel: 'critical',
      infostealerRecordCount: 1,
      corporateServicesCompromised: 2,
      userServicesCompromised: 18,
    });
    expect(emailRes.infostealerDevices?.[0]).toMatchObject({
      computerName: 'LAPTOP-VN09 (Minh)',
      operatingSystem: 'Windows 11 Pro 23H2',
      stealerFamily: 'LummaC2',
      dateCompromised: '2026-11-15',
      maskedLogins: ['s*****@fintech-vn.com'],
    });
    expect(emailRes.infostealerDevices?.[0].maskedLogins).not.toContain('RAW_UNMASKED_SECRET_MUST_DROP');

    const userRes = await lookupLiveIocOrCve('@nguyen_soc');
    expect(userRes).toMatchObject({
      kind: 'username',
      query: '@nguyen_soc',
      riskLevel: 'low',
      infostealerRecordCount: 0,
    });

    const ipRes = await lookupLiveIocOrCve('45.148.10.240');
    expect(ipRes).toMatchObject({
      kind: 'ip',
      riskLevel: 'critical',
      infostealerRecordCount: 1,
    });
    expect(ipRes.infostealerDevices?.[0].stealerFamily).toBe('RedLine');

    // Verify /api/ioc-lookup serves email OSINT directly
    const dir = mkdtempSync(join(tmpdir(), 'wm-flowsint-ioc-'));
    try {
      const store = new SnapshotStore(dir);
      const app = createApp(new CollectorScheduler(store), new RealtimeHub());
      const resp = await app.request('http://localhost:8787/api/ioc-lookup?q=secops%40fintech-vn.com');
      expect(resp.status).toBe(200);
      const body = (await resp.json()) as IocLookupResult;
      expect(body.kind).toBe('email');
      expect(body.infostealerRecordCount).toBe(1);
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });

  it('renders Domain RDAP/Subdomain/Infostealer pivots and Email Infostealer device cards in IocCyberPanel', async () => {
    const container = document.createElement('div');
    const root = createRoot(container);
    const runIocScan = vi.fn(async () => {});

    const domainOsintResult: IocLookupResult = {
      kind: 'domain',
      query: 'auth.corp-login.io',
      rootDomain: 'corp-login.io',
      riskLevel: 'critical',
      resolvedIps: ['104.21.10.55'],
      domainRegisteredAt: '2026-12-18',
      domainAgeDays: 5,
      newlyRegistered: true,
      registrar: 'Porkbun LLC',
      subdomainCount: 2,
      subdomains: ['sso.corp-login.io', 'vpn.corp-login.io'],
      infostealerTotal: 14,
      infostealerEmployees: 6,
      infostealerUsers: 5,
      infostealerThirdParties: 3,
      infostealerUrls: [
        {
          url: 'https://sso.corp-login.io/auth/login',
          defangedUrl: 'hxxps://sso[.]corp-login[.]io/auth/login',
          type: 'Employee',
          occurrence: 9,
        },
      ],
      phishStatsCount: 0,
      referenceUrl: 'https://urlscan.io/domain/auth.corp-login.io',
    };

    const emailOsintResult: IocLookupResult = {
      kind: 'email',
      query: 'secops@fintech-vn.com',
      emailDomain: 'fintech-vn.com',
      riskLevel: 'critical',
      infostealerRecordCount: 1,
      corporateServicesCompromised: 2,
      userServicesCompromised: 18,
      infostealerDevices: [
        {
          computerName: 'LAPTOP-VN09 (Minh)',
          operatingSystem: 'Windows 11 Pro 23H2',
          stealerFamily: 'LummaC2',
          dateCompromised: '2026-11-15',
          corporateServices: 2,
          userServices: 18,
          maskedLogins: ['s*****@fintech-vn.com'],
        },
      ],
      referenceUrl: 'https://www.hudsonrock.com/free-tools',
    };

    try {
      await act(async () =>
        root.render(
          <IocCyberPanel
            cyberThreats={[]}
            iocQuery="auth.corp-login.io"
            setIocQuery={() => {}}
            iocLoading={false}
            iocError={null}
            iocResult={domainOsintResult}
            setIocResult={() => {}}
            runIocScan={runIocScan}
            translateVi={true}
          />,
        ),
      );

      expect(container.textContent).toContain('Porkbun LLC');
      expect(container.textContent).toContain('5 ngày');
      expect(container.textContent).toContain('Infostealer');
      expect(container.textContent).toContain('6 nhân viên');
      expect(container.textContent).toContain('hxxps://sso[.]corp-login[.]io/auth/login');

      const vpnChip = [...container.querySelectorAll('button')].find(
        (b) => b.textContent?.trim() === 'vpn.corp-login.io',
      );
      expect(vpnChip).toBeDefined();
      await act(async () => vpnChip!.click());
      expect(runIocScan).toHaveBeenCalledWith('vpn.corp-login.io');

      await act(async () =>
        root.render(
          <IocCyberPanel
            cyberThreats={[]}
            iocQuery="secops@fintech-vn.com"
            setIocQuery={() => {}}
            iocLoading={false}
            iocError={null}
            iocResult={emailOsintResult}
            setIocResult={() => {}}
            runIocScan={runIocScan}
            translateVi={true}
          />,
        ),
      );

      expect(container.textContent).toContain('LummaC2');
      expect(container.textContent).toContain('LAPTOP-VN09 (Minh)');
      expect(container.textContent).toContain('Windows 11 Pro 23H2');

      const domainPivotBtn = [...container.querySelectorAll('button')].find((b) =>
        b.textContent?.includes('fintech-vn.com'),
      );
      expect(domainPivotBtn).toBeDefined();
      await act(async () => domainPivotBtn!.click());
      expect(runIocScan).toHaveBeenCalledWith('fintech-vn.com');
    } finally {
      await act(async () => root.unmount());
    }
  });

  it('falls back to CertSpotter + HackerTarget when crt.sh times out, scans >400 CT rows for earliest TLS date, and reuses root-domain OSINT cache across sibling subdomains', async () => {
    const now = Date.parse('2026-12-23T00:00:00Z');
    vi.spyOn(Date, 'now').mockReturnValue(now);

    // 450 rows where row #449 holds the true 2019 certificate
    const manyCtRows = Array.from({ length: 450 }, (_, idx) => ({
      name_value: `node-${idx}.large.vn`,
      not_before: idx === 449 ? '2019-02-14T00:00:00' : '2026-11-01T00:00:00',
    }));
    const largeCt = extractSubdomainsFromCtPayload(manyCtRows, 'large.vn', 'large.vn', now);
    expect(largeCt.tlsFirstSeenAt).toBe('2019-02-14');

    let rdapCalls = 0;
    let hrDomainCalls = 0;
    vi.stubGlobal(
      'fetch',
      vi.fn(async (input: RequestInfo | URL) => {
        const u = String(input);
        if (u.includes('crt.sh/')) {
          // Simulate crt.sh PostgreSQL 504 gateway timeout
          return new Response('gateway timeout', { status: 504 });
        }
        if (u.includes('api.certspotter.com/v1/issuances?domain=hpt.vn')) {
          return new Response(
            JSON.stringify([
              {
                dns_names: ['*.hpt.vn', 'hpt.vn', 'sso.hpt.vn'],
                not_before: '2021-04-02T09:00:00Z',
              },
            ]),
            { status: 200, headers: { 'content-type': 'application/json' } },
          );
        }
        if (u.includes('api.hackertarget.com/hostsearch/?q=hpt.vn')) {
          return new Response(
            'hpt.vn,172.67.172.89\nhsecp.hpt.vn,185.158.133.1\nmail.hpt.vn,115.165.164.10\n',
            { status: 200, headers: { 'content-type': 'text/plain' } },
          );
        }
        if (u === 'https://rdap.org/domain/hpt.vn') {
          rdapCalls += 1;
          return new Response('no rdap for vn', { status: 404 });
        }
        if (u.includes('search-by-domain?domain=hpt.vn')) {
          hrDomainCalls += 1;
          return new Response(
            JSON.stringify({ total: 3, employees: 1, users: 1, third_parties: 1, data: {} }),
            { status: 200, headers: { 'content-type': 'application/json' } },
          );
        }
        if (u.includes('phishstats.info:2096')) {
          return new Response(JSON.stringify([]), {
            status: 200,
            headers: { 'content-type': 'application/json' },
          });
        }
        return new Response('not found', { status: 404 });
      }),
    );

    const first = await lookupLiveIocOrCve('hsecp.hpt.vn', {
      resolve4: async () => ['185.158.133.1'],
    });
    expect(first.tlsFirstSeenAt).toBe('2021-04-02');
    expect(first.subdomains).toEqual(['mail.hpt.vn', 'sso.hpt.vn']);

    // Sibling subdomain pivot must reuse root-domain OSINT cache for hpt.vn without re-hitting RDAP/HudsonRock
    const second = await lookupLiveIocOrCve('sso.hpt.vn', {
      resolve4: async () => ['185.158.133.2'],
    });
    expect(second.subdomains).toEqual(['mail.hpt.vn', 'hsecp.hpt.vn']);
    expect(rdapCalls).toBe(1);
    expect(hrDomainCalls).toBe(1);
  });

  it('refangs defanged SOC IOCs (hxxps, [.], [@], mailto:), normalizes bare Unicode IDNs, separates 400 vs 503 errors, and prevents domain outage cache poisoning', async () => {
    let mode: 'outage' | 'normal' = 'outage';
    vi.stubGlobal(
      'fetch',
      vi.fn(async (input: RequestInfo | URL) => {
        const u = String(input);
        if (mode === 'outage') {
          return new Response('upstream unavailable', { status: 503 });
        }
        if (u.includes('search-by-email?email=bad%40disposable-check.org')) {
          return new Response('Cannot complete search for a reserved domain.', { status: 400 });
        }
        if (u.includes('search-by-email?email=alert%40bank-vn.com')) {
          return new Response(
            JSON.stringify({ total_corporate_services: 0, total_user_services: 0, stealers: [] }),
            { status: 200, headers: { 'content-type': 'application/json' } },
          );
        }
        if (u.includes('ipwho.is/45.148.10.240')) {
          return new Response(
            JSON.stringify({ success: true, country: 'Netherlands', org: 'ExampleISP' }),
            { status: 200, headers: { 'content-type': 'application/json' } },
          );
        }
        if (u.includes('phishstats.info:2096')) {
          return new Response(JSON.stringify([]), {
            status: 200,
            headers: { 'content-type': 'application/json' },
          });
        }
        return new Response('not found', { status: 404 });
      }),
    );

    // 1. Total domain outage (no DNS + all HTTP 503) must throw 503 and NOT poison cache
    await expect(
      lookupLiveIocOrCve('outage-check.vn', { resolve4: async () => [] }),
    ).rejects.toMatchObject({ status: 503 });

    // Once network recovers, scanning the same domain succeeds cleanly
    mode = 'normal';
    const recovered = await lookupLiveIocOrCve('outage-check.vn', {
      resolve4: async () => ['103.28.36.99'],
    });
    expect(recovered.kind).toBe('domain');
    expect(recovered.riskLevel).toBe('low');

    // 2. HudsonRock HTTP 400 must surface as 400 client error (not status: 503)
    let caughtErr: unknown;
    try {
      await lookupLiveIocOrCve('bad@disposable-check.org');
    } catch (err) {
      caughtErr = err;
    }
    expect(caughtErr).toBeInstanceOf(Error);
    expect((caughtErr as { status?: number }).status).not.toBe(503);

    // 3. Defanged IP, defanged mailto email, defanged URL, and bare Unicode IDN domain
    const refangedIp = await lookupLiveIocOrCve('45[.]148[.]10[.]240');
    expect(refangedIp.kind).toBe('ip');
    expect(refangedIp.query).toBe('45.148.10.240');

    const refangedEmail = await lookupLiveIocOrCve('mailto:alert[@]bank-vn[.]com');
    expect(refangedEmail.kind).toBe('email');
    expect(refangedEmail.query).toBe('alert@bank-vn.com');

    const refangedDomain = await lookupLiveIocOrCve('hxxps://portal[.]bank-vn[.]com/login', {
      resolve4: async () => ['103.28.36.100'],
    });
    expect(refangedDomain.kind).toBe('domain');
    expect(refangedDomain.query).toBe('portal.bank-vn.com');

    const idnDomain = await lookupLiveIocOrCve('vỉetcombank.vn', {
      resolve4: async () => ['103.28.36.101'],
    });
    expect(idnDomain.kind).toBe('domain');
    expect(idnDomain.query).toBe('xn--vetcombank-yv3e.vn');
  });

  it('renders .vn TLS age days, subdomain overflow counter, and medium risk badge styling in IocCyberPanel', async () => {
    const container = document.createElement('div');
    const root = createRoot(container);
    const vnResult: IocLookupResult = {
      kind: 'domain',
      query: 'hpt.vn',
      rootDomain: 'hpt.vn',
      riskLevel: 'medium',
      resolvedIps: ['172.67.172.89'],
      tlsFirstSeenAt: '2021-04-02',
      tlsFirstSeenDays: 2091,
      subdomainCount: 15,
      subdomains: [
        's1.hpt.vn',
        's2.hpt.vn',
        's3.hpt.vn',
        's4.hpt.vn',
        's5.hpt.vn',
        's6.hpt.vn',
        's7.hpt.vn',
        's8.hpt.vn',
        's9.hpt.vn',
      ],
      infostealerTotal: 2,
      infostealerEmployees: 0,
      infostealerUsers: 1,
      infostealerThirdParties: 1,
      referenceUrl: 'https://urlscan.io/domain/hpt.vn',
    };

    try {
      await act(async () =>
        root.render(
          <IocCyberPanel
            cyberThreats={[]}
            iocQuery="hpt.vn"
            setIocQuery={() => {}}
            iocLoading={false}
            iocError={null}
            iocResult={vnResult}
            setIocResult={() => {}}
            runIocScan={async () => {}}
            translateVi={true}
          />,
        ),
      );
      expect(container.textContent).toContain('TLS đầu tiên:');
      expect(container.textContent).toContain('2091 ngày');
      expect(container.textContent).toContain('+7');
    } finally {
      await act(async () => root.unmount());
    }
  });
});

describe('IOC lookup: no false clean verdicts', () => {
  beforeEach(() => resetIocLookupCacheForTest());
  afterEach(() => vi.unstubAllGlobals());

  it('returns 503 for an IP when every source is down and HudsonRock only answers with an empty list', async () => {
    vi.stubGlobal('fetch', async (u: unknown) =>
      String(u).includes('search-by-ip')
        ? new Response('{"stealers":[]}')
        : new Response('down', { status: 500 }),
    );
    await expect(lookupLiveIocOrCve('45.148.10.240')).rejects.toMatchObject({ status: 503 });
  });

  it.each(['secops@company.vn', '@secops'])('returns 503, not "clean", for a payload without stealers (%s)', async (q) => {
    vi.stubGlobal('fetch', async () => new Response('{"error":"rate limited"}'));
    await expect(lookupLiveIocOrCve(q)).rejects.toMatchObject({ status: 503 });
  });

  it('treats a scheme-less URL containing @ as a domain and never sends it to the email lookup', async () => {
    const urls: string[] = [];
    vi.stubGlobal('fetch', async (u: unknown) => {
      urls.push(String(u));
      return new Response('{}');
    });
    const result = await lookupLiveIocOrCve('evil.vn/login?u=a@company.vn', { resolve4: async () => [] });
    expect(result).toMatchObject({ kind: 'domain', query: 'evil.vn' });
    expect(urls.filter((u) => u.includes('search-by-email'))).toEqual([]);
  });
});

describe('IOC lookup: sensitive data and partial outages', () => {
  beforeEach(() => {
    resetIocLookupCacheForTest();
    resetHostGuard();
  });
  afterEach(() => {
    vi.unstubAllGlobals();
    vi.unstubAllEnvs();
  });

  it('keeps neither a pause entry nor a cached response keyed by an email lookup URL', async () => {
    let calls = 0;
    vi.stubGlobal('fetch', async () => {
      calls += 1;
      return new Response('no', { status: 403 });
    });
    await expect(lookupLiveIocOrCve('secops@company.vn')).rejects.toThrow();
    await expect(lookupLiveIocOrCve('secops@company.vn')).rejects.toThrow();
    expect(calls).toBe(2); // a URL-keyed 403 pause would swallow the second request
  });

  it('strips query strings from exposed URLs and re-masks logins on the server', async () => {
    const domain = normalizeHudsonRockDomainPayload({
      total: 1,
      data: {
        employees_urls: [
          { url: 'https://sso.hpt.vn/reset?token=SECRET#frag', occurrence: 2 },
          { url: 'https://u:p@vpn.hpt.vn/', occurrence: 1 },
        ],
      },
    });
    expect(domain!.urls[0]!.url).toBe('https://sso.hpt.vn/reset');
    expect(JSON.stringify(domain)).not.toMatch(/SECRET|frag|u:p/);
    expect(domain!.urls).toHaveLength(1);

    vi.stubGlobal('fetch', async () =>
      new Response(JSON.stringify({ stealers: [{ top_logins: ['nguyenvana*@company.vn', 'longusername*'] }] })),
    );
    const res = await lookupLiveIocOrCve('secops@company.vn');
    expect(res.infostealerDevices![0]!.maskedLogins).toEqual(['n*****@company.vn', 'l*****']);
  });

  it('flags unanswered threat sources on a domain verdict and does not cache it', async () => {
    vi.stubEnv('URLHAUS_AUTH_KEY', '');
    let calls = 0;
    vi.stubGlobal('fetch', async (u: unknown) => {
      calls += 1;
      return /phishstats|hudsonrock/.test(String(u))
        ? new Response('down', { status: 500 })
        : new Response('{}');
    });
    const opts = { resolve4: async () => [] };
    const first = await lookupLiveIocOrCve('partial-outage.vn', opts);
    expect(first.unavailableSources).toEqual(['PhishStats', 'HudsonRock']);
    const before = calls;
    await lookupLiveIocOrCve('partial-outage.vn', opts);
    expect(calls).toBeGreaterThan(before);
  });
});

describe('IOC lookup: IP verdict when HudsonRock does not answer', () => {
  beforeEach(() => {
    resetIocLookupCacheForTest();
    resetHostGuard();
  });
  afterEach(() => vi.unstubAllGlobals());

  it.each([
    ['upstream error', () => new Response('down', { status: 500 })],
    ['payload without stealers', () => new Response('{"error":"rate limited"}')],
  ])('flags HudsonRock as unavailable and does not cache (%s)', async (_label, hudsonRock) => {
    let calls = 0;
    vi.stubGlobal('fetch', async (u: unknown) => {
      calls += 1;
      return String(u).includes('search-by-ip') ? hudsonRock() : new Response('{}');
    });
    const first = await lookupLiveIocOrCve('45.148.10.240');
    expect(first.unavailableSources).toEqual(['HudsonRock']);
    const before = calls;
    await lookupLiveIocOrCve('45.148.10.240');
    expect(calls).toBeGreaterThan(before);
  });
});

describe('IOC lookup: IP verdict when Shodan or GreyNoise is down', () => {
  beforeEach(() => {
    resetIocLookupCacheForTest();
    resetHostGuard();
  });
  afterEach(() => vi.unstubAllGlobals());

  const stubIpSources = (down: string, status: number) => {
    const counter = { calls: 0 };
    vi.stubGlobal('fetch', async (u: unknown) => {
      counter.calls += 1;
      const url = String(u);
      if (down && url.includes(down)) return new Response('{}', { status });
      return new Response(url.includes('search-by-ip') ? '{"stealers":[]}' : '{}');
    });
    return counter;
  };

  it.each([
    ['internetdb.shodan.io', 'Shodan'],
    ['greynoise.io', 'GreyNoise'],
  ])('flags an outage of %s and does not cache', async (host, label) => {
    const counter = stubIpSources(host, 500);
    const first = await lookupLiveIocOrCve('45.148.10.240');
    expect(first.unavailableSources).toEqual([label]);
    const before = counter.calls;
    await lookupLiveIocOrCve('45.148.10.240');
    expect(counter.calls).toBeGreaterThan(before);
  });

  it('treats a GreyNoise 404 (IP never seen) as an answer and caches', async () => {
    const counter = stubIpSources('greynoise.io', 404);
    const first = await lookupLiveIocOrCve('45.148.10.240');
    expect(first.unavailableSources).toBeUndefined();
    const before = counter.calls;
    await lookupLiveIocOrCve('45.148.10.240');
    expect(counter.calls).toBe(before);
  });
});
