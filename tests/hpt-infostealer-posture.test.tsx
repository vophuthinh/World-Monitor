// @vitest-environment jsdom
import { existsSync, mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { act } from 'react';
import { createRoot } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import HptCorporateTab from '../client/src/components/right-panel/HptCorporateTab';
import {
  WORLD_BANK_VN_PROCUREMENT_URL,
  fetchHptCompanyIntelligence,
} from '../server/collectors/hpt-company-intel';
import { resetCtBrandRadarCacheForTest } from '../server/collectors/hpt/ct-radar';
import {
  HPT_INFOSTEALER_INTERVAL_MS,
  refreshHptInfostealerPosture,
  resetHptInfostealerCacheForTest,
} from '../server/collectors/hpt/infostealer-posture';
import { buildHptExecutiveForecard } from '../shared/hpt-forecard';
import type { HptCompanyIntelSnapshot } from '../shared/types';

Object.assign(globalThis, { IS_REACT_ACT_ENVIRONMENT: true });

describe('HPT 12h Persisted Infostealer Posture & Longitudinal Delta in Brand & Cyber Posture', () => {
  let tempDir: string;

  beforeEach(() => {
    tempDir = mkdtempSync(join(tmpdir(), 'wm-hpt-stealer-'));
    vi.stubEnv('HPT_INFOSTEALER_CACHE_PATH', join(tempDir, 'hpt-infostealer.json'));
    resetHptInfostealerCacheForTest();
    resetCtBrandRadarCacheForTest();
  });

  afterEach(() => {
    resetHptInfostealerCacheForTest();
    vi.unstubAllEnvs();
    vi.unstubAllGlobals();
    vi.restoreAllMocks();
    rmSync(tempDir, { recursive: true, force: true });
  });

  it('persists .cache/hpt-infostealer.json atomically, throttles to 12h, computes multi-day delta on restart, and retains on 503 outage', async () => {
    const day1 = Date.parse('2026-12-22T04:00:00Z');
    let apiCalls = 0;
    let currentPayload: Record<string, unknown> = {
      total: 77,
      employees: 25,
      users: 9,
      third_parties: 43,
      data: {
        employees_urls: [
          { occurrence: 42, type: 'Employee', url: 'https://mail.hpt.vn/owa/auth/logon.aspx' },
          { occurrence: 3, type: 'Employee', url: 'https://gitlab.hpt.vn/users/sign_in' },
        ],
        clients_urls: [{ occurrence: 5, type: 'User', url: 'https://ird.hpt.vn' }],
      },
    };
    let shouldFail = false;

    vi.stubGlobal(
      'fetch',
      vi.fn(async (input: RequestInfo | URL) => {
        const u = String(input);
        if (u.includes('cavalier.hudsonrock.com/api/json/v2/osint-tools/search-by-domain?domain=hpt.vn')) {
          apiCalls += 1;
          if (shouldFail) {
            return new Response('hudsonrock down', { status: 503 });
          }
          return new Response(JSON.stringify(currentPayload), {
            status: 200,
            headers: { 'content-type': 'application/json' },
          });
        }
        return new Response('not found', { status: 404 });
      }),
    );

    expect(HPT_INFOSTEALER_INTERVAL_MS).toBe(12 * 3_600_000);

    // 1. Initial baseline poll on Day 1
    const first = await refreshHptInfostealerPosture(day1);
    expect(apiCalls).toBe(1);
    expect(existsSync(join(tempDir, 'hpt-infostealer.json'))).toBe(true);
    expect(first).toMatchObject({
      domain: 'hpt.vn',
      total: 77,
      employees: 25,
      users: 9,
      thirdParties: 43,
      deltaTotal: 0,
      deltaEmployees: 0,
    });
    expect(first?.exposedUrls[0]).toMatchObject({
      defangedUrl: 'hxxps://mail[.]hpt[.]vn/owa/auth/logon[.]aspx',
      type: 'Employee',
      occurrence: 42,
    });

    // 2. Call 3 hours later (< 12h throttle) makes 0 network calls
    const throttled = await refreshHptInfostealerPosture(day1 + 3 * 3_600_000);
    expect(apiCalls).toBe(1);
    expect(throttled?.total).toBe(77);

    // 3. Simulate server restart on Day 2 (+24h >= 12h) with +3 total (+2 employees) newly exposed
    resetHptInfostealerCacheForTest();
    currentPayload = {
      ...currentPayload,
      total: 80,
      employees: 27,
      users: 10,
      third_parties: 43,
    };
    const day2 = day1 + 24 * 3_600_000;
    const second = await refreshHptInfostealerPosture(day2);
    expect(apiCalls).toBe(2);
    expect(second).toMatchObject({
      total: 80,
      employees: 27,
      deltaTotal: 3,
      deltaEmployees: 2,
      baselineDateKey: '2026-12-22',
    });
    expect(second?.history).toHaveLength(2);

    // 4. Upstream 503 outage 13h later retains Day 2 data with retained: true
    shouldFail = true;
    const retained = await refreshHptInfostealerPosture(day2 + 13 * 3_600_000);
    expect(apiCalls).toBe(3);
    expect(retained).toMatchObject({
      total: 80,
      employees: 27,
      deltaTotal: 3,
      deltaEmployees: 2,
      retained: true,
    });
  });

  it('wires infostealerPosture into fetchHptCompanyIntelligence, elevates Brand Posture on new leaks, and renders cleanly in HptCorporateTab without extra <details> or emojis', async () => {
    const now = Date.parse('2026-12-23T06:00:00Z');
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
          return new Response(
            JSON.stringify({
              procnotices: [
                {
                  id: 'OP00991122',
                  notice_type: 'Invitation for Bids',
                  noticedate: '20-Dec-2026',
                  countryshortname: 'Viet Nam',
                  project_name: 'Vietnam Cyber Resilience',
                  bid_description: 'Enterprise Cyber Security SOC modernization',
                  procuring_agency: 'SBV',
                },
              ],
            }),
            { status: 200, headers: { 'content-type': 'application/json' } },
          );
        }
        if (u.includes('cavalier.hudsonrock.com/api/json/v2/osint-tools/search-by-domain?domain=hpt.vn')) {
          return new Response(
            JSON.stringify({
              total: 77,
              employees: 25,
              users: 9,
              third_parties: 43,
              data: {
                employees_urls: [
                  { occurrence: 42, type: 'Employee', url: 'https://mail.hpt.vn/owa/auth/logon.aspx' },
                ],
              },
            }),
            { status: 200, headers: { 'content-type': 'application/json' } },
          );
        }
        return new Response('unavailable', { status: 503 });
      }),
    );

    const snap = await fetchHptCompanyIntelligence();
    expect(snap.infostealerPosture).toMatchObject({
      domain: 'hpt.vn',
      total: 77,
      employees: 25,
      deltaTotal: 0,
    });

    // Steady baseline (deltaTotal = 0) with no fake DNS keeps brandPosture nominal while exposing infostealer summary
    const steadyForecard = buildHptExecutiveForecard({ now, hptIntel: snap });
    expect(steadyForecard.brandPosture.level).toBe('nominal');
    expect(steadyForecard.brandPosture.infostealer?.total).toBe(77);

    // Spike (+2 newly exposed employees) elevates brandPosture to watch_inactive_certs warning
    const spikedSnap: HptCompanyIntelSnapshot = {
      ...snap,
      infostealerPosture: {
        ...snap.infostealerPosture!,
        total: 79,
        employees: 27,
        deltaTotal: 2,
        deltaEmployees: 2,
        baselineDateKey: '2026-12-22',
      },
    };
    const spikedForecard = buildHptExecutiveForecard({ now, hptIntel: spikedSnap });
    expect(spikedForecard.brandPosture.level).toBe('watch_inactive_certs');
    expect(spikedForecard.brandPosture.actionableSummaryVi).toContain('+2');

    // Only employees rose while total fell: no "+-1" or "+0" in the summary
    const employeesOnly = buildHptExecutiveForecard({
      now,
      hptIntel: {
        ...spikedSnap,
        infostealerPosture: { ...spikedSnap.infostealerPosture!, deltaTotal: -1, deltaEmployees: 1 },
      },
    }).brandPosture.actionableSummaryVi;
    expect(employeesOnly).toContain('+1 tài khoản nhân viên');
    expect(employeesOnly).not.toMatch(/\+-|\+0/);

    // Render HptCorporateTab and verify Infostealer telemetry, delta badge, defanged URL, 0 emojis, and no extra <details>
    const container = document.createElement('div');
    const root = createRoot(container);
    try {
      await act(async () => {
        root.render(
          <HptCorporateTab
            hptIntel={spikedSnap}
            sentimentStats={{ pos: 1, neg: 0, neu: 0, total: 1 }}
          />,
        );
      });

      expect(container.textContent).toContain('Infostealer');
      expect(container.textContent).toContain('79');
      expect(container.textContent).toContain('27 NV');
      expect(container.textContent).toContain('+2 mới');
      expect(container.textContent).toContain('hxxps://mail[.]hpt[.]vn/owa/auth/logon[.]aspx');
      expect(/\p{Extended_Pictographic}/u.test(container.textContent ?? '')).toBe(false);

      await act(async () => {
        root.render(
          <HptCorporateTab
            hptIntel={{
              ...spikedSnap,
              infostealerPosture: { ...spikedSnap.infostealerPosture!, deltaTotal: -1, deltaEmployees: 1 },
            }}
            sentimentStats={{ pos: 1, neg: 0, neu: 0, total: 1 }}
          />,
        );
      });
      expect(container.textContent).toContain('+1 NV mới');
      expect(container.textContent).not.toContain('+-1');

      const summaries = [...container.querySelectorAll('details')].map(
        (d) => d.querySelector('summary')?.textContent,
      );
      expect(summaries).toEqual(['Nguồn tra cứu gốc']);
    } finally {
      await act(async () => root.unmount());
    }
  });
});
