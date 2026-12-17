// @vitest-environment jsdom
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { act } from 'react';
import { createRoot } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import HptCorporateTab from '../client/src/components/right-panel/HptCorporateTab';
import { IocCyberPanel } from '../client/src/components/right-panel/IocCyberPanel';
import PolicyLegalTab from '../client/src/components/right-panel/PolicyLegalTab';
import { createApp } from '../server/app';
import { CollectorScheduler } from '../server/cache/scheduler';
import { SnapshotStore } from '../server/cache/snapshot-store';
import { RealtimeHub } from '../server/realtime/hub';
import {
  WORLD_BANK_VN_PROCUREMENT_URL,
  fetchHptCompanyIntelligence,
  normalizeWorldBankVnIctTenders,
  parseBaoMoiHptSearchHtml,
} from '../server/collectors/hpt-company-intel';
import {
  enrichLookalikeDomainsWithDns,
  extractCertStreamCandidateRows,
  fetchHptCtBrandRadar,
  resetCtBrandRadarCacheForTest,
  sampleCertStreamCertificates,
} from '../server/collectors/hpt/ct-radar';
import {
  ARXIV_CRYPTO_SEC_URL,
  PHISHSTATS_VN_URL,
  fetchTechCyberIntelligence,
  normalizePhishStatsVnAlerts,
} from '../server/collectors/tech-cyber-intel';
import {
  CHINHPHU_DRAFTS_URL,
  fetchVietnamPolicyLegal,
  parseChinhPhuDraftsHtml,
  resetPolicySubSourceCacheForTest,
} from '../server/collectors/vietnam-policy-legal';
import {
  lookupLiveIocOrCve,
  resetIocLookupCacheForTest,
  setCisaKevCatalogCache,
} from '../server/lib/ioc-scanner';
import { scoreBrandDomainCandidate } from '../shared/domain-phishing-radar';
import type { HptCompanyIntelSnapshot, IocLookupResult, PolicyLegalSnapshot } from '../shared/types';

describe('Slice 8 (P2-8): VN Draft Laws, WB VN ICT Tenders + BaoMoi + CertStream/DNS, PhishStats .vn + Multi-Type IOC', () => {
  beforeEach(() => {
    Object.assign(globalThis, { IS_REACT_ACT_ENVIRONMENT: true });
    resetPolicySubSourceCacheForTest();
    resetCtBrandRadarCacheForTest();
    resetIocLookupCacheForTest();
  });

  afterEach(() => {
    vi.unstubAllEnvs();
    vi.unstubAllGlobals();
    vi.restoreAllMocks();
  });

  describe('A. Vietnam Government Draft Legislation (chinhphu.vn/du-thao-vbqppl)', () => {
    it('parses chinhphu.vn draft table rows, deduplicates relative links, skips utility anchors, and computes open/expired comment deadlines', () => {
      const now = Date.parse('2026-12-17T09:00:00Z');
      const html = `
        <table class="table">
          <tr>
            <td>
              <a href="/du-thao-vbqppl">Danh sách dự thảo</a>
              <a href="du-thao-vbqppl/du-thao-thong-tu-quy-dinh-an-toan-he-thong-thong-tin-7974">
                Dự thảo Thông tư quy định an toàn hệ thống thông tin cấp độ 4 và dữ liệu số
              </a>
              <div>Ngày bắt đầu: 15/12/2026</div>
              <div>Ngày kết thúc: 25/12/2026</div>
              <a href="du-thao-vbqppl/du-thao-thong-tu-quy-dinh-an-toan-he-thong-thong-tin-7974">Xem toàn văn</a>
              <a href="du-thao-vbqppl/gop-y-7974">Xem các góp ý</a>
              <a href="du-thao-vbqppl/gui-gop-y-7974">Gửi góp ý</a>
            </td>
          </tr>
          <tr>
            <td>
              <a href="/du-thao-vbqppl/du-thao-thong-tu-quy-dinh-an-toan-he-thong-thong-tin-7974">
                Dự thảo Thông tư quy định an toàn hệ thống thông tin cấp độ 4 và dữ liệu số
              </a>
              <div>Ngày bắt đầu: 15/12/2026</div>
              <div>Ngày kết thúc: 25/12/2026</div>
            </td>
          </tr>
          <tr>
            <td>
              <a href="du-thao-vbqppl/du-thao-nghi-dinh-ve-dinh-danh-dien-tu-7910">
                Dự thảo Nghị định sửa đổi quy định về định danh và xác thực điện tử
              </a>
              <span>Ngày bắt đầu: 01/12/2026 - Ngày kết thúc: 10/12/2026</span>
            </td>
          </tr>
        </table>
      `;

      const items = parseChinhPhuDraftsHtml(html, now);
      expect(items).toHaveLength(2);

      expect(items[0]).toMatchObject({
        docType: 'du_thao',
        typeBadge: 'DỰ THẢO',
        source: 'Cổng Dự thảo Chính phủ',
        url: 'https://chinhphu.vn/du-thao-vbqppl/du-thao-thong-tu-quy-dinh-an-toan-he-thong-thong-tin-7974',
        commentDeadlineLabel: '25/12/2026',
        summary: 'Đang lấy ý kiến nhân dân đến 25/12/2026',
      });
      expect(items[0].commentDeadline).toBeGreaterThan(now);

      expect(items[1]).toMatchObject({
        docType: 'du_thao',
        source: 'Cổng Dự thảo Chính phủ',
        url: 'https://chinhphu.vn/du-thao-vbqppl/du-thao-nghi-dinh-ve-dinh-danh-dien-tu-7910',
        commentDeadlineLabel: '10/12/2026',
        summary: 'Đã hết hạn góp ý 10/12/2026',
      });
      expect(items[1].commentDeadline).toBeLessThan(now);
    });

    it('fetches chinhphu.vn/du-thao-vbqppl in fetchVietnamPolicyLegal and filters du_thao in PolicyLegalTab', async () => {
      vi.stubGlobal(
        'fetch',
        vi.fn(async (input: RequestInfo | URL) => {
          const u = String(input);
          if (u === CHINHPHU_DRAFTS_URL) {
            return new Response(
              `<table><tr><td>
                <a href="du-thao-vbqppl/du-thao-luat-cong-nghiep-cong-nghe-so-7999">Dự thảo Luật Công nghiệp công nghệ số và bán dẫn</a>
                <span>Ngày bắt đầu: 16/12/2026</span>
                <span>Ngày kết thúc: 30/12/2026</span>
              </td></tr></table>`,
              { status: 200 },
            );
          }
          return new Response('unavailable', { status: 503 });
        }),
      );

      const snap = await fetchVietnamPolicyLegal();
      expect(snap.items).toHaveLength(1);
      expect(snap.items[0].docType).toBe('du_thao');

      const mixedSnapshot: PolicyLegalSnapshot = {
        items: [
          snap.items[0],
          {
            id: 'nd-1',
            title: 'Nghị định 100/2026/NĐ-CP về thương mại điện tử',
            docCode: '100/2026/NĐ-CP',
            docType: 'nghi_dinh',
            typeBadge: 'NGHỊ ĐỊNH',
            sector: 'Kinh tế',
            source: 'Hệ thống Văn bản Chính phủ',
            publishedAt: Date.now(),
            url: 'https://vanban.chinhphu.vn/100',
            highlights: [],
          },
        ],
        activeSourceCount: 2,
        aiSummaryEnabled: false,
        updatedAt: Date.now(),
      };

      const container = document.createElement('div');
      const root = createRoot(container);
      try {
        await act(async () => root.render(<PolicyLegalTab policyLegal={mixedSnapshot} />));
        const draftBtn = [...container.querySelectorAll('button')].find((b) =>
          b.textContent?.includes('Dự thảo'),
        );
        expect(draftBtn).toBeDefined();
        await act(async () => draftBtn!.click());
        expect(draftBtn!.getAttribute('aria-pressed')).toBe('true');
        expect(container.textContent).toContain('Dự thảo Luật Công nghiệp công nghệ số và bán dẫn');
        expect(container.textContent).toContain('DỰ THẢO');
        expect(container.textContent).not.toContain('Nghị định 100/2026/NĐ-CP');
      } finally {
        await act(async () => root.unmount());
      }
    });
  });

  describe('B. HPT World Bank Vietnam ICT Procurement, BaoMoi Undated Fix & CertStream DNS Radar', () => {
    it('normalizes World Bank Vietnam ICT procurement notices and wires into fetchHptCompanyIntelligence', async () => {
      const now = Date.parse('2026-12-17T09:00:00Z');
      const payload = {
        procnotices: [
          {
            id: 'OP00487225',
            notice_type: 'Contract Award',
            noticedate: '15-Dec-2026',
            submission_deadline_date: null,
            countryshortname: 'Viet Nam',
            project_name: 'Vietnam Digital Government Modernization',
            bid_description:
              'Design, development and installation of an Integrated Core Banking & Cyber Security SIEM system.',
            procuring_agency: 'State Bank of Vietnam',
            url: null,
          },
          {
            id: 'OP00487226',
            notice_type: 'Invitation for Bids',
            noticedate: '16-Dec-2026',
            countryshortname: 'Viet Nam',
            project_name: 'Mekong Highway Civil Works',
            bid_description: 'Construction of rural asphalt bridge and drainage canal.',
            procuring_agency: 'Ministry of Transport',
            url: null,
          },
          {
            id: 'OP00487227',
            notice_type: 'Invitation for Bids',
            noticedate: '16-Dec-2026',
            countryshortname: 'Kenya',
            project_name: 'Nairobi Cloud Infrastructure',
            bid_description: 'Cloud data center & cybersecurity software.',
            procuring_agency: 'ICT Authority',
            url: null,
          },
        ],
      };

      const tenders = normalizeWorldBankVnIctTenders(payload, now);
      expect(tenders).toHaveLength(1);
      expect(tenders[0]).toMatchObject({
        category: 'bidding_project',
        source: 'World Bank Procurement VN',
        url: 'https://projects.worldbank.org/en/projects-operations/procurement-detail/OP00487225',
      });
      expect(tenders[0].publishedAt).toBe(Date.parse('15-Dec-2026'));

      vi.spyOn(Date, 'now').mockReturnValue(now);
      vi.stubEnv('SEARXNG_BASE_URL', 'off');
      vi.stubEnv('SERPER_API_KEY', '');
      vi.stubEnv('APIFY_API_TOKEN', '');
      vi.stubEnv('GROQ_API_KEY', '');
      vi.stubEnv('GEMINI_API_KEY', '');
      vi.stubGlobal(
        'fetch',
        vi.fn(async (input: RequestInfo | URL) => {
          const u = String(input);
          if (u === WORLD_BANK_VN_PROCUREMENT_URL) {
            return new Response(JSON.stringify(payload), {
              status: 200,
              headers: { 'content-type': 'application/json' },
            });
          }
          return new Response('unavailable', { status: 503 });
        }),
      );
      const hptSnap = await fetchHptCompanyIntelligence();
      expect(hptSnap.items.some((i) => i.source === 'World Bank Procurement VN')).toBe(true);
    });

    it('extracts <time datetime> in parseBaoMoiHptSearchHtml and marks undated cards as Không rõ ngày without fabricating <72h timestamps', () => {
      const now = Date.parse('2026-12-17T09:00:00Z');
      const html = `
        <div class="bm-card">
          <a href="/cong-nghe-tin-hoc-hpt-trung-thau-soc-c56300001.epi" title="Công nghệ Tin học HPT trúng thầu vận hành trung tâm SOC ngân hàng">HPT</a>
          <time class="time" datetime="2026-12-16T04:30:00.000Z">1 ngày</time>
        </div>
        <div class="bm-card">
          <a href="/cong-nghe-tin-hoc-hpt-chia-co-tuc-c56300002.epi" title="Công nghệ Tin học HPT chốt trả cổ tức bằng tiền">HPT 2</a>
        </div>
      `;

      const items = parseBaoMoiHptSearchHtml(html, now);
      expect(items).toHaveLength(2);
      expect(items[0].publishedAt).toBe(Date.parse('2026-12-16T04:30:00.000Z'));
      expect(items[0].dateLabel).toBeUndefined();

      expect(items[1].dateLabel).toBe('Không rõ ngày');
      expect(now - items[1].publishedAt).toBeGreaterThan(72 * 3_600_000);
    });

    it('catches 1-char .vn typosquats (htp.vn, hp1.vn) & Punycode via CertStream sampler, enriches DNS A/MX, and renders DNS badge in HptCorporateTab', async () => {
      expect(scoreBrandDomainCandidate('htp.vn', 'hpt.vn')?.kind).toBe('suspicious_lookalike');
      expect(scoreBrandDomainCandidate('hp1.vn', 'hpt.vn')?.kind).toBe('suspicious_lookalike');
      expect(scoreBrandDomainCandidate('xn--ht-xka.vn', 'hpt.vn')?.kind).toBe('suspicious_lookalike');
      expect(scoreBrandDomainCandidate('fpt.vn', 'hpt.vn')).toBeNull();

      const extracted = extractCertStreamCandidateRows({
        message_type: 'certificate_update',
        data: {
          leaf_cert: {
            all_domains: ['htp.vn', 'unrelated-example.org', 'xn--ht-xka.vn'],
            issuer: { CN: "Let's Encrypt R11" },
          },
          seen: 1797498000,
        },
      });
      expect(extracted.length).toBeGreaterThanOrEqual(1);

      const sampled = await sampleCertStreamCertificates({
        durationMs: 40,
        createWebSocket: () => {
          const handlers: Record<string, Array<(ev?: any) => void>> = {};
          const sock = {
            addEventListener(type: string, cb: (ev?: any) => void) {
              (handlers[type] ??= []).push(cb);
              if (type === 'message') {
                queueMicrotask(() => {
                  cb({
                    data: JSON.stringify({
                      message_type: 'certificate_update',
                      data: {
                        leaf_cert: {
                          all_domains: ['hp1.vn', 'htp.vn', 'google.com'],
                          issuer: { O: 'ZeroSSL' },
                        },
                        seen: 1797498000,
                      },
                    }),
                  });
                });
              }
            },
            close() {
              for (const cb of handlers.close ?? []) cb();
            },
          };
          return sock;
        },
      });
      expect(sampled.some((r) => r.name_value?.includes('hp1.vn'))).toBe(true);

      const enrichedLookalikes = await enrichLookalikeDomainsWithDns(
        [
          {
            domain: 'htp.vn',
            kind: 'suspicious_lookalike',
            riskScore: 48,
            reasons: ['Tên miền .vn sai khác 1 ký tự'],
          },
          {
            domain: 'hp1.vn',
            kind: 'suspicious_lookalike',
            riskScore: 48,
            reasons: ['Tên miền .vn sai khác 1 ký tự'],
          },
        ],
        {
          resolver: {
            resolve4: async (host: string) => (host === 'htp.vn' ? ['103.28.36.15'] : []),
            resolveMx: async () => [],
          },
        },
      );
      expect(enrichedLookalikes[0]).toMatchObject({
        domain: 'htp.vn',
        dnsActive: true,
        resolvedIp: '103.28.36.15',
      });
      expect(enrichedLookalikes[1]).toMatchObject({
        domain: 'hp1.vn',
        dnsActive: false,
      });

      vi.stubGlobal(
        'fetch',
        vi.fn(async () =>
          new Response(JSON.stringify([{ name_value: 'hsoc.hpt.vn' }]), { status: 200 }),
        ),
      );
      const radar = await fetchHptCtBrandRadar(1_797_500_000_000, undefined, {
        createWebSocket: () => ({
          addEventListener(type: string, cb: (ev?: any) => void) {
            if (type === 'message') {
              queueMicrotask(() =>
                cb({
                  data: JSON.stringify({
                    message_type: 'certificate_update',
                    data: { leaf_cert: { all_domains: ['htp.vn'] } },
                  }),
                }),
              );
            }
          },
          close() {},
        }),
        sampleDurationMs: 25,
        dnsResolver: {
          resolve4: async (host: string) => (host === 'htp.vn' ? ['103.28.36.15'] : []),
          resolveMx: async () => [],
        },
      });
      expect(radar?.suspiciousLookalikes.find((d) => d.domain === 'htp.vn')).toMatchObject({
        dnsActive: true,
        resolvedIp: '103.28.36.15',
      });

      const snapshot: HptCompanyIntelSnapshot = {
        stock: null,
        items: [],
        sourceCount: 1,
        aiSentimentEnabled: false,
        brandRadar: {
          verifiedAssets: [],
          suspiciousLookalikes: enrichedLookalikes,
          scannedCertCount: 10,
          updatedAt: Date.now(),
        },
        updatedAt: Date.now(),
      };
      const container = document.createElement('div');
      const root = createRoot(container);
      try {
        await act(async () =>
          root.render(
            <HptCorporateTab
              hptIntel={snapshot}
              sentimentStats={{ pos: 0, neg: 0, neu: 0, total: 0 }}
            />,
          ),
        );
        expect(container.textContent).toContain('DNS Hoạt động');
        expect(container.textContent).toContain('103.28.36.15');
        expect(container.textContent).toContain('Chưa trỏ IP');
      } finally {
        await act(async () => root.unmount());
      }
    });
  });

  describe('C. PhishStats .vn, arXiv cs.CR, and Multi-Type /api/ioc-lookup (CVE KEV, Domain/URL, OSV.dev/deps.dev Packages)', () => {
    it('normalizes PhishStats .vn alerts with defanged URLs, fetches arXiv cs.CR, and retains vnPhishingAlerts on outage', async () => {
      const now = Date.parse('2026-12-17T09:00:00Z');
      const phishPayload = [
        {
          id: 11937642,
          url: 'https://tuvan.acman.vn/arubait/login.php',
          ip: '45.252.248.28',
          countrycode: 'VN',
          isp: 'Viettel Group',
          score: 6.5,
          date: '2026-12-17T05:10:00.000Z',
          title: 'Cổng đăng nhập giả mạo',
        },
      ];

      const alerts = normalizePhishStatsVnAlerts(phishPayload, now);
      expect(alerts).toHaveLength(1);
      expect(alerts[0]).toMatchObject({
        hostname: 'tuvan.acman.vn',
        ip: '45.252.248.28',
        score: 6.5,
        countryCode: 'VN',
      });
      expect(alerts[0].defangedUrl).toContain('hxxps://');
      expect(alerts[0].defangedUrl).not.toContain('https://');

      const arxivXml = `<?xml version="1.0" encoding="UTF-8"?>
        <feed xmlns="http://www.w3.org/2005/Atom">
          <entry>
            <id>http://arxiv.org/abs/2612.09999v1</id>
            <published>2026-12-16T18:00:00Z</published>
            <title>Post-Quantum Lattice Signatures Against Fault Injection</title>
            <summary>Cryptographic analysis of lattice fault attacks.</summary>
            <link href="http://arxiv.org/abs/2612.09999v1" rel="alternate" type="text/html"/>
          </entry>
        </feed>`;

      let phishFail = false;
      vi.stubGlobal(
        'fetch',
        vi.fn(async (input: RequestInfo | URL) => {
          const u = String(input);
          if (u === PHISHSTATS_VN_URL) {
            return phishFail
              ? new Response('down', { status: 503 })
              : new Response(JSON.stringify(phishPayload), {
                  status: 200,
                  headers: { 'content-type': 'application/json' },
                });
          }
          if (u === ARXIV_CRYPTO_SEC_URL) {
            return new Response(arxivXml, {
              status: 200,
              headers: { 'content-type': 'application/atom+xml' },
            });
          }
          return new Response('unavailable', { status: 503 });
        }),
      );

      const snap1 = await fetchTechCyberIntelligence();
      expect(snap1.vnPhishingAlerts).toHaveLength(1);
      expect(
        snap1.items.some(
          (i) => i.source === 'arXiv · Crypto & Security' && i.subCategory === 'cyber',
        ),
      ).toBe(true);

      phishFail = true;
      const snap2 = await fetchTechCyberIntelligence(snap1);
      expect(snap2.vnPhishingAlerts).toHaveLength(1);
      expect(snap2.vnPhishingAlerts?.[0].hostname).toBe('tuvan.acman.vn');
    });

    it('passes NVD apiKey header, cross-checks CISA KEV on CVE lookups, and scans Domains/URLs and OSV.dev/deps.dev packages', async () => {
      vi.stubEnv('NVD_API_KEY', 'nvd-secret-key-123');
      vi.stubEnv('URLHAUS_AUTH_KEY', 'urlhaus-secret-456');

      setCisaKevCatalogCache({
        vulnerabilities: [
          {
            cveID: 'CVE-2024-38477',
            dateAdded: '2024-08-12',
            knownRansomwareCampaignUse: 'Known',
          },
        ],
      });

      let capturedNvdApiKey = '';
      let capturedUrlhausKey = '';
      vi.stubGlobal(
        'fetch',
        vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
          const u = String(input);
          const headers = new Headers(init?.headers);
          if (u.includes('services.nvd.nist.gov')) {
            capturedNvdApiKey = headers.get('apiKey') ?? '';
            return new Response(
              JSON.stringify({
                vulnerabilities: [
                  {
                    cve: {
                      id: 'CVE-2024-38477',
                      published: '2024-07-01T00:00:00.000',
                      descriptions: [{ lang: 'en', value: 'Apache HTTP Server SSRF vulnerability' }],
                      metrics: {
                        cvssMetricV31: [
                          {
                            cvssData: {
                              baseScore: 9.8,
                              baseSeverity: 'CRITICAL',
                              vectorString: 'CVSS:3.1/AV:N/AC:L/PR:N/UI:N/S:U/C:H/I:H/A:H',
                            },
                          },
                        ],
                      },
                    },
                  },
                ],
              }),
              { status: 200, headers: { 'content-type': 'application/json' } },
            );
          }
          if (u.includes('api.first.org/data/v1/epss')) {
            return new Response(
              JSON.stringify({
                data: [{ cve: 'CVE-2024-38477', epss: '0.8421', percentile: '0.991' }],
              }),
              { status: 200, headers: { 'content-type': 'application/json' } },
            );
          }
          if (u.includes('phishstats.info:2096')) {
            return new Response(
              JSON.stringify([
                {
                  id: 11937642,
                  url: 'https://tuvan.acman.vn/arubait/login.php',
                  ip: '45.252.248.28',
                  score: 7.2,
                  date: '2026-12-17T05:10:00.000Z',
                },
              ]),
              { status: 200, headers: { 'content-type': 'application/json' } },
            );
          }
          if (u.includes('urlhaus-api.abuse.ch/v1/host')) {
            capturedUrlhausKey = headers.get('Auth-Key') ?? '';
            return new Response(
              JSON.stringify({ query_status: 'ok', url_count: '2' }),
              { status: 200, headers: { 'content-type': 'application/json' } },
            );
          }
          if (u.includes('internetdb.shodan.io/45.252.248.28')) {
            return new Response(
              JSON.stringify({
                ip: '45.252.248.28',
                ports: [80, 443],
                vulns: ['CVE-2023-44487'],
                cpes: [],
                hostnames: ['tuvan.acman.vn'],
                tags: ['phishing'],
              }),
              { status: 200, headers: { 'content-type': 'application/json' } },
            );
          }
          if (u === 'https://api.osv.dev/v1/query') {
            return new Response(
              JSON.stringify({
                vulns: [
                  {
                    id: 'GHSA-jf85-cpcp-j695',
                    aliases: ['CVE-2021-23337'],
                    summary: 'Command Injection in lodash template',
                    database_specific: { severity: 'HIGH' },
                  },
                ],
              }),
              { status: 200, headers: { 'content-type': 'application/json' } },
            );
          }
          if (u.includes('api.deps.dev/v3/systems/NPM/packages/lodash')) {
            return new Response(
              JSON.stringify({
                versions: [
                  { versionKey: { version: '4.17.20' }, isDefault: false },
                  { versionKey: { version: '4.17.21' }, isDefault: true },
                ],
              }),
              { status: 200, headers: { 'content-type': 'application/json' } },
            );
          }
          return new Response('not found', { status: 404 });
        }),
      );

      // 1. CVE lookup with NVD apiKey + CISA KEV
      const cveRes = await lookupLiveIocOrCve('CVE-2024-38477');
      expect(capturedNvdApiKey).toBe('nvd-secret-key-123');
      expect(cveRes).toMatchObject({
        kind: 'cve',
        query: 'CVE-2024-38477',
        inCisaKev: true,
        kevDateAdded: '2024-08-12',
        kevRansomwareUse: 'Known',
      });

      // 2. Domain / URL lookup
      const domainRes = await lookupLiveIocOrCve('https://tuvan.acman.vn/arubait/login.php', {
        resolve4: async () => ['45.252.248.28'],
      });
      expect(capturedUrlhausKey).toBe('urlhaus-secret-456');
      expect(domainRes).toMatchObject({
        kind: 'domain',
        query: 'tuvan.acman.vn',
        riskLevel: 'critical',
        resolvedIps: ['45.252.248.28'],
        ports: [80, 443],
        phishStatsCount: 1,
        urlhausUrlCount: 2,
      });

      // 3. OSS Package lookup (OSV.dev + deps.dev)
      const pkgRes = await lookupLiveIocOrCve('npm:lodash');
      expect(pkgRes).toMatchObject({
        kind: 'package',
        query: 'npm:lodash',
        packageEcosystem: 'npm',
        packageName: 'lodash',
        latestVersion: '4.17.21',
        vulnCount: 1,
      });
      expect(pkgRes.packageAdvisories?.[0]).toMatchObject({
        id: 'GHSA-jf85-cpcp-j695',
        severity: 'HIGH',
      });
    });

    it('renders CISA KEV badge, Domain/Package IOC results, and PhishStats .vn feed in IocCyberPanel', async () => {
      const container = document.createElement('div');
      const root = createRoot(container);
      const runIocScan = vi.fn(async () => {});

      const cveKevResult: IocLookupResult = {
        kind: 'cve',
        query: 'CVE-2024-38477',
        riskLevel: 'critical',
        cvssScore: 9.8,
        cvssSeverity: 'CRITICAL',
        inCisaKev: true,
        kevDateAdded: '2024-08-12',
        kevRansomwareUse: 'Known',
        description: 'Apache SSRF flaw',
        referenceUrl: 'https://nvd.nist.gov/vuln/detail/CVE-2024-38477',
      };

      const pkgResult: IocLookupResult = {
        kind: 'package',
        query: 'npm:lodash',
        riskLevel: 'high',
        packageEcosystem: 'npm',
        packageName: 'lodash',
        latestVersion: '4.17.21',
        vulnCount: 1,
        packageAdvisories: [
          { id: 'GHSA-jf85-cpcp-j695', summary: 'Command Injection in lodash', severity: 'HIGH' },
        ],
        referenceUrl: 'https://osv.dev/list?ecosystem=npm&q=lodash',
      };

      try {
        await act(async () =>
          root.render(
            <IocCyberPanel
              cyberThreats={[]}
              vnPhishingAlerts={[
                {
                  id: 'ps-1',
                  hostname: 'tuvan.acman.vn',
                  defangedUrl: 'hxxps://tuvan.acman[.]vn/arubait/login.php',
                  ip: '45.252.248.28',
                  score: 6.5,
                  detectedAt: Date.now(),
                },
              ]}
              iocQuery=""
              setIocQuery={() => {}}
              iocLoading={false}
              iocError={null}
              iocResult={cveKevResult}
              setIocResult={() => {}}
              runIocScan={runIocScan}
              translateVi={false}
            />,
          ),
        );
        expect(container.textContent).toContain('CISA KEV');
        expect(container.textContent).toContain('PhishStats');
        expect(container.textContent).toContain('tuvan.acman.vn');
        expect(container.textContent).toContain('45.252.248.28');

        await act(async () =>
          root.render(
            <IocCyberPanel
              cyberThreats={[]}
              iocQuery="npm:lodash"
              setIocQuery={() => {}}
              iocLoading={false}
              iocError={null}
              iocResult={pkgResult}
              setIocResult={() => {}}
              runIocScan={runIocScan}
              translateVi={false}
            />,
          ),
        );
        expect(container.textContent).toContain('4.17.21');
        expect(container.textContent).toContain('GHSA-jf85-cpcp-j695');
      } finally {
        await act(async () => root.unmount());
      }
    });

    it('supports pypi/cargo/go ecosystems, public IPv6, rejects private IPv4/IPv6, serves /api/ioc-lookup, and renders domain results', async () => {
      await expect(lookupLiveIocOrCve('127.0.0.1')).rejects.toThrow(/IPv4 công cộng/);
      await expect(lookupLiveIocOrCve('::1')).rejects.toThrow(/IPv6 công cộng/);

      const osvSystemsSeen: string[] = [];
      const depsSystemsSeen: string[] = [];
      vi.stubGlobal(
        'fetch',
        vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
          const u = String(input);
          if (u === 'https://api.osv.dev/v1/query') {
            const body = JSON.parse(String(init?.body ?? '{}')) as {
              package?: { ecosystem?: string };
            };
            if (body.package?.ecosystem) osvSystemsSeen.push(body.package.ecosystem);
            return new Response(JSON.stringify({}), {
              status: 200,
              headers: { 'content-type': 'application/json' },
            });
          }
          const depsMatch = /api\.deps\.dev\/v3\/systems\/([^/]+)\/packages\//.exec(u);
          if (depsMatch) {
            depsSystemsSeen.push(depsMatch[1]);
            return new Response(
              JSON.stringify({
                versions: [{ versionKey: { version: '2.32.3' }, isDefault: true }],
              }),
              { status: 200, headers: { 'content-type': 'application/json' } },
            );
          }
          if (u.includes('ipwho.is/')) {
            return new Response(
              JSON.stringify({ success: true, country: 'United States', org: 'Cloudflare' }),
              { status: 200, headers: { 'content-type': 'application/json' } },
            );
          }
          return new Response('not found', { status: 404 });
        }),
      );

      const pypiRes = await lookupLiveIocOrCve('pypi:requests');
      expect(pypiRes).toMatchObject({
        kind: 'package',
        packageEcosystem: 'PyPI',
        vulnCount: 0,
        riskLevel: 'low',
        latestVersion: '2.32.3',
      });
      await lookupLiveIocOrCve('cargo:hyper');
      await lookupLiveIocOrCve('go:golang.org/x/net');
      expect(osvSystemsSeen).toEqual(['PyPI', 'crates.io', 'Go']);
      expect(depsSystemsSeen).toEqual(['PYPI', 'CARGO', 'GO']);

      const ipv6Res = await lookupLiveIocOrCve('2606:4700:4700::1111');
      expect(ipv6Res).toMatchObject({
        kind: 'ip',
        query: '2606:4700:4700::1111',
        country: 'United States',
        org: 'Cloudflare',
      });

      const dir = mkdtempSync(join(tmpdir(), 'wm-slice8-api-'));
      try {
        const store = new SnapshotStore(dir);
        const scheduler = new CollectorScheduler(store);
        const hub = new RealtimeHub();
        const app = createApp(scheduler, hub);
        const resp = await app.request('http://localhost:8787/api/ioc-lookup?q=pypi%3Arequests');
        expect(resp.status).toBe(200);
        const json = (await resp.json()) as IocLookupResult;
        expect(json.kind).toBe('package');
        expect(json.packageName).toBe('requests');
      } finally {
        rmSync(dir, { recursive: true, force: true });
      }

      const container = document.createElement('div');
      const root = createRoot(container);
      const runIocScan = vi.fn(async () => {});
      const domainResult: IocLookupResult = {
        kind: 'domain',
        query: 'tuvan.acman.vn',
        riskLevel: 'critical',
        resolvedIps: ['45.252.248.28'],
        ports: [80, 443],
        phishStatsCount: 1,
        phishStatsMatches: [
          {
            url: 'https://tuvan.acman.vn/login.php',
            defangedUrl: 'hxxps://tuvan[.]acman[.]vn/login[.]php',
            score: 7.2,
          },
        ],
        urlhausUrlCount: 2,
        referenceUrl: 'https://urlscan.io/domain/tuvan.acman.vn',
      };
      try {
        await act(async () =>
          root.render(
            <IocCyberPanel
              cyberThreats={[]}
              iocQuery="tuvan.acman.vn"
              setIocQuery={() => {}}
              iocLoading={false}
              iocError={null}
              iocResult={domainResult}
              setIocResult={() => {}}
              runIocScan={runIocScan}
              translateVi={false}
            />,
          ),
        );
        expect(container.textContent).toContain('DNS IPv4:');
        expect(container.textContent).toContain('1 cảnh báo Phishing');
        expect(container.textContent).toContain('URLhaus: 2 URL mã độc');
      } finally {
        await act(async () => root.unmount());
      }
    });
  });
});
