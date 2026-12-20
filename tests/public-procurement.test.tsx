// @vitest-environment jsdom
import { act } from 'react';
import { createRoot } from 'react-dom/client';
import { afterEach, describe, expect, it, vi } from 'vitest';
import HptCorporateTab from '../client/src/components/right-panel/HptCorporateTab';
import { HPT_TAX_CODE, isAuthenticHptMention } from '../server/collectors/hpt/config';
import { aiHptCache, maybeEnrichHptWithGroqSentiment, resetHptAiCacheForTest } from '../server/collectors/hpt/ai';
import {
  MUASAMCONG_AGGREGATIONS_URL,
  MUASAMCONG_MAX_PAGE_SIZE,
  MUASAMCONG_PORTAL_URL,
  MUASAMCONG_SMART_SEARCH_URL,
  buildMuasamcongDetailUrlFromRecord,
  buildMuasamcongNoticeUrl,
  buildHptWinProfile,
  isAuthoritativeProcurementItem,
  buildMuasamcongSmartSearchBody,
  fetchPublicProcurementIntel,
  normalizeMuasamcongHptSmartSearchJson,
  normalizeMuasamcongOpenIctSmartSearchJson,
  parseMuasamcongAggregationsJson,
  resetPublicProcurementCacheForTest,
  scoreHptTenderFit,
} from '../server/collectors/hpt/public-procurement';
import { buildHptExecutiveForecard } from '../shared/hpt-forecard';
import type { HptCompanyIntelSnapshot } from '../shared/types';

const NOW = Date.parse('2026-12-20T18:30:00+07:00');

const WINS_JSON = {
  page: {
    content: [
      {
        id: 'DC2600175100',
        notifyId: 'DC2600175100',
        inputResultId: 'a37d1971-eee1-4180-a379-45edbab1e97d',
        bidName: ['Tư vấn kiểm thử phần mềm'],
        investField: ['TV'],
        bidForm: 'CDTRG',
        isInternet: 0,
        notifyNo: 'DC2600175100',
        planNo: 'PL2600346315',
        publicDate: '2026-12-19T11:15:40',
        decisionDate: '2026-12-18T23:59:59',
        investorName: 'Trung tâm Chuyển đổi số Thành phố Hồ Chí Minh',
        stepCode: 'notify-contractor-step-4-kqlcnt',
        type: 'es-notify-contractor',
        statusForNotify: 'CNTTT',
        winningCode: ['vn0301447426'],
        contractorName: ['CÔNG TY CỔ PHẦN DỊCH VỤ CÔNG NGHỆ TIN HỌC HPT'],
        bidWinningPrice: [760_000_000],
        bidPrice: [765_000_000],
        caseKHKQ: 1,
      },
      {
        id: 'DC2600203404',
        notifyId: 'DC2600203404',
        bidName: ['Gói thầu số 05: Đào tạo năng lực số, đánh giá an toàn thông tin'],
        notifyNo: 'DC2600203404',
        decisionDate: '2026-12-15T13:59:29',
        type: 'es-notify-contractor',
        statusForNotify: 'CNTTT',
        winningCode: ['vn0301447426'],
        bidWinningPrice: [438_598_800],
        caseKHKQ: 1,
      },
    ],
  },
};

const OPEN_JSON = {
  page: {
    content: [
      {
        id: 'uuid-rar-win-office',
        notifyId: 'uuid-rar-win-office',
        notifyNo: 'IB2600641518',
        bidName: ['Mua sắm bản quyền vĩnh viễn hệ điều hành Windows và bộ phần mềm văn phòng Office'],
        investorName: 'TRUNG TÂM NGHIÊN CỨU, ỨNG DỤNG DỮ LIỆU DÂN CƯ VÀ CĂN CƯỚC CÔNG DÂN',
        locations: [{ provName: 'Thành phố Hà Nội' }],
        investField: ['HH'],
        bidForm: 'CHCT',
        isInternet: 1,
        publicDate: '2026-12-20T09:00:00',
        bidCloseDate: '2026-12-25T08:00:00',
        bidPrice: [415_600_000],
        type: 'es-notify-contractor',
        stepCode: 'notify-contractor-step-1-tbmt',
      },
    ],
  },
};

const AGG_JSON = {
  responseCode: '200',
  body: {
    totalBidPlan: 440592,
    totalValueBidPlan: 3125019013403709,
    totalBid: 686115,
    totalValueBid: 2732519290867357,
    totalViolateContractor: 477,
    totalOnScheduleBid: 472705,
    totalOffScheduleBid: 213410,
  },
};

function mockMuasamcongFetch(onCall?: (url: string) => void) {
  return vi.fn(async (input: string | URL | Request, init?: RequestInit) => {
    const url = String(input);
    onCall?.(url);
    const json = (body: unknown) =>
      new Response(JSON.stringify(body), { status: 200, headers: { 'Content-Type': 'application/json' } });
    if (url.includes('/statistic/bid-monitoring/aggregations')) return json(AGG_JSON);
    if (url.includes('/services/smart/search')) {
      return String(init?.body ?? '').includes('vn0301447426') ? json(WINS_JSON) : json(OPEN_JSON);
    }
    return new Response('not found', { status: 404 });
  });
}

describe('Vietnam Public Procurement (muasamcong.mof.gov.vn direct) Intelligence', () => {
  it('uses HPT official tax code 0301447426 and builds valid muasamcong.mof.gov.vn notice deep links', () => {
    expect(HPT_TAX_CODE).toBe('0301447426');
    expect(MUASAMCONG_PORTAL_URL).toBe('https://muasamcong.mof.gov.vn/');

    expect(
      isAuthenticHptMention(
        'Thông báo kết quả lựa chọn nhà thầu của MST 0301447426 gói hạ tầng lưu trữ',
        '',
        'https://muasamcong.mof.gov.vn/web/guest',
      ),
    ).toBe(true);

    const deepUrl = buildMuasamcongNoticeUrl('IB2600616668-00');
    expect(deepUrl).toBe(
      'https://muasamcong.mof.gov.vn/web/guest/contractor-selection?p_p_id=egpportalcontractorselectionv2_WAR_egpportalcontractorselectionv2&p_p_lifecycle=0&p_p_state=normal&p_p_mode=view&_egpportalcontractorselectionv2_WAR_egpportalcontractorselectionv2_render=detail-v2&type=es-notify-contractor&id=IB2600616668&notifyId=IB2600616668&notifyNo=IB2600616668',
    );
    expect(buildMuasamcongNoticeUrl('javascript:alert(1)')).toBeUndefined();
    expect(buildMuasamcongNoticeUrl('')).toBeUndefined();
  });

  it('preserves authoritative MuaSắmCông tender items across Groq AI filtering', async () => {
    resetHptAiCacheForTest();
    const items = normalizeMuasamcongHptSmartSearchJson(WINS_JSON, NOW);
    expect(items).toHaveLength(2);
    aiHptCache.set(items[1]!.id, {
      isHpt: false,
      sentiment: 'negative',
      summary: 'Không nhắc tên HPT trong tiêu đề',
    });
    const enriched = await maybeEnrichHptWithGroqSentiment(items);
    expect(enriched.items).toHaveLength(2);
    expect(enriched.items[1]?.sentiment).toBe('positive');
    resetHptAiCacheForTest();
  });

  it('surfaces Public Procurement Radar, official MST 0301447426, and MuaSắmCông deep links in HptCorporateTab & Forecard', async () => {
    Object.assign(globalThis, { IS_REACT_ACT_ENVIRONMENT: true });
    const items = normalizeMuasamcongHptSmartSearchJson(WINS_JSON, NOW);
    const openIctTenders = normalizeMuasamcongOpenIctSmartSearchJson(OPEN_JSON, NOW);

    const hptIntel: HptCompanyIntelSnapshot = {
      stock: {
        symbol: 'HPT',
        exchange: 'UPCoM · HNX',
        companyName: 'CTCP Dịch vụ Công nghệ Tin học HPT',
        priceThousandVnd: 18.5,
        changePercent: 1.2,
        sparkline: [18.1, 18.5],
        fundamentals: { taxCode: '0301447426', marketCapBillionVnd: 320.4 },
        hqLat: 10.8411,
        hqLon: 106.8099,
        updatedAt: NOW,
      },
      items,
      sourceCount: 3,
      aiSentimentEnabled: false,
      publicProcurement: {
        muasamcongStats: {
          totalBid: 686_115,
          totalValueBidDisplay: '2.732,52 nghìn tỷ ₫',
          onSchedulePct: 68.9,
          totalViolateContractor: 477,
        },
        openIctTenders,
        muasamcongPortalUrl: MUASAMCONG_PORTAL_URL,
        updatedAt: NOW,
      },
      updatedAt: NOW,
    };

    const forecard = buildHptExecutiveForecard({ now: NOW, hptIntel });
    const siPillar = forecard.demandPillars.find((p) => p.id === 'gov_banking_si');
    expect(siPillar?.score).toBeGreaterThan(0);
    expect(siPillar?.driversVi.join(' ')).toContain('MuaSắmCông');

    const container = document.createElement('div');
    const root = createRoot(container);
    try {
      await act(async () => {
        root.render(
          <HptCorporateTab hptIntel={hptIntel} sentimentStats={{ pos: 1, neu: 1, neg: 0, total: 2 }} />,
        );
      });

      expect(container.textContent).toContain('MST 0301447426');
      expect(container.textContent).toContain('686,115 gói thầu');
      expect(container.textContent).not.toContain('DauThau');
      expect(container.textContent).toContain('Mua sắm bản quyền vĩnh viễn hệ điều hành Windows');
      const titleLink = [...container.querySelectorAll('a')].find((a) =>
        /Mua sắm bản quyền vĩnh viễn/.test(a.textContent ?? ''),
      );
      expect(titleLink?.getAttribute('href')).toContain('muasamcong.mof.gov.vn');
      const mscLinks = [...container.querySelectorAll('a')].filter((a) =>
        /MuaSắmCông gốc/i.test(a.textContent ?? ''),
      );
      expect(mscLinks.length).toBeGreaterThanOrEqual(1);
    } finally {
      await act(async () => root.unmount());
    }
  });

  afterEach(() => {
    resetPublicProcurementCacheForTest();
    vi.useRealTimers();
    vi.unstubAllEnvs();
    vi.unstubAllGlobals();
  });

  it('throttles fetchPublicProcurementIntel across 30m window and marks retained on outage', async () => {
    let calls = 0;
    let shouldFail = false;
    vi.stubGlobal(
      'fetch',
      vi.fn(async (input: string | URL | Request, init?: RequestInit) => {
        if (shouldFail) {
          calls += 1;
          return new Response('upstream unavailable', { status: 503 });
        }
        return mockMuasamcongFetch(() => {
          calls += 1;
        })(input, init);
      }),
    );

    const t0 = NOW;
    const first = await fetchPublicProcurementIntel(t0);
    expect(calls).toBe(5);
    expect(first.freshSourceHit).toBe(true);
    expect(first.hptItems).toHaveLength(2);
    expect(first.summary?.openIctTenders[0]?.tbmtCode).toBe('IB2600641518');
    expect(first.summary?.muasamcongStats?.totalBid).toBe(686115);

    const callsAfterFirst = calls;
    const second = await fetchPublicProcurementIntel(t0 + 5 * 60_000, first.summary);
    expect(calls).toBe(callsAfterFirst);
    expect(second.freshSourceHit).toBe(false);
    expect(second.hptItems).toHaveLength(2);

    shouldFail = true;
    const third = await fetchPublicProcurementIntel(t0 + 31 * 60_000, second.summary);
    expect(calls).toBeGreaterThan(callsAfterFirst);
    expect(third.freshSourceHit).toBe(false);
    expect(third.freshHptItems).toHaveLength(0);
    expect(third.summary?.retained).toBe(true);
    expect(third.summary?.openIctTenders[0]?.tbmtCode).toBe('IB2600641518');
  });

  it('retries after 5m (not 30m) following a total outage', async () => {
    let calls = 0;
    vi.stubGlobal('fetch', vi.fn(async () => { calls += 1; return new Response('down', { status: 503 }); }));
    const t0 = Date.parse('2026-12-20T18:30:00+07:00');
    await fetchPublicProcurementIntel(t0);
    const afterFirst = calls;
    await fetchPublicProcurementIntel(t0 + 2 * 60_000);
    expect(calls).toBe(afterFirst);
    await fetchPublicProcurementIntel(t0 + 6 * 60_000);
    expect(calls).toBeGreaterThan(afterFirst);
  });

  it('returns the cache after the soft deadline while a slow refresh is still running', async () => {
    vi.useFakeTimers();
    try {
      vi.stubGlobal('fetch', vi.fn(() => new Promise<Response>(() => {})));
      const pending = fetchPublicProcurementIntel(Date.parse('2026-12-20T18:30:00+07:00'));
      await vi.advanceTimersByTimeAsync(12_001);
      const out = await pending;
      expect(out.freshSourceHit).toBe(false);
      expect(out.freshHptItems).toHaveLength(0);
    } finally {
      vi.useRealTimers();
    }
  });

  it('enforces pageSize <= 10 on muasamcong.mof.gov.vn smart/search and builds exact UUID detail URLs for online IB... tenders', () => {
    expect(MUASAMCONG_SMART_SEARCH_URL).toBe(
      'https://muasamcong.mof.gov.vn/o/egp-portal-ebidding/services/smart/search',
    );
    expect(MUASAMCONG_AGGREGATIONS_URL).toBe(
      'https://muasamcong.mof.gov.vn/o/egp-portal-home/services/statistic/bid-monitoring/aggregations',
    );
    expect(MUASAMCONG_MAX_PAGE_SIZE).toBe(10);

    // Must clamp pageSize > 10 down to 10 so MOF EGP never rejects with HTTP 400 "PageSize unsatisfactory!!!"
    const rawBody = buildMuasamcongSmartSearchBody({
      pageSize: 50,
      sortBy: 'publicDate',
      keyWord: 'an toàn thông tin',
      matchFields: ['notifyNo', 'bidName'],
      filters: [{ fieldName: 'type', searchType: 'in', fieldValues: ['es-notify-contractor'] }],
    });
    const parsedBody = JSON.parse(rawBody) as Array<{ pageSize: number; query: Array<{ keyWord: string }> }>;
    expect(Array.isArray(parsedBody)).toBe(true);
    expect(parsedBody[0]?.pageSize).toBe(10);
    expect(parsedBody[0]?.query[0]?.keyWord).toBe('an toàn thông tin');

    const uuidUrl = buildMuasamcongDetailUrlFromRecord({
      id: 'efc8a7c5-bc35-40aa-b81a-6545f30dfac2',
      notifyId: 'efc8a7c5-bc35-40aa-b81a-6545f30dfac2',
      bidOpenId: '4b02bc45-2252-4158-9ad9-18470669adb1',
      notifyNo: 'IB2600616668',
      planNo: 'PL2600417741',
      stepCode: 'notify-contractor-step-2-kqmt',
      type: 'es-notify-contractor',
      processApply: 'LDT',
      bidMode: '1_MTHS',
      isInternet: 1,
      bidForm: 'DTRR',
    });
    expect(uuidUrl).toContain('https://muasamcong.mof.gov.vn/web/guest/contractor-selection?render=detail-v2');
    expect(uuidUrl).toContain('id=efc8a7c5-bc35-40aa-b81a-6545f30dfac2');
    expect(uuidUrl).toContain('bidOpenId=4b02bc45-2252-4158-9ad9-18470669adb1');
    expect(uuidUrl).toContain('notifyNo=IB2600616668');
    expect(uuidUrl).toContain('isInternet=1');
  });

  it('normalizes direct muasamcong.mof.gov.vn HPT wins, open ICT tenders, and national EGP aggregations JSON', () => {
    const now = Date.parse('2026-12-20T12:00:00Z');
    const agg = parseMuasamcongAggregationsJson({
      responseCode: '200',
      body: {
        totalBidPlan: 440592,
        totalValueBidPlan: 3125019013403709,
        totalBid: 686115,
        totalValueBid: 2732519290867357,
        totalInvestor: 91334,
        totalSystemUser: 120625,
        totalViolateContractor: 477,
        totalUnreliableContractor: 182,
        totalOnScheduleBid: 472705,
        totalOffScheduleBid: 213410,
      },
    });
    expect(agg).not.toBeNull();
    expect(agg?.totalBid).toBe(686115);
    expect(agg?.totalBidPlan).toBe(440592);
    expect(agg?.totalViolateContractor).toBe(477);
    expect(agg?.onSchedulePct).toBeCloseTo(68.9, 1);

    const hptWins = normalizeMuasamcongHptSmartSearchJson(
      {
        page: {
          content: [
            {
              id: 'DC2600175100',
              notifyId: 'DC2600175100',
              inputResultId: 'a37d1971-eee1-4180-a379-45edbab1e97d',
              bidName: ['Tư vấn kiểm thử phần mềm'],
              investField: ['TV'],
              bidForm: 'CDTRG',
              bidMode: '1_MTHS',
              isInternet: 0,
              notifyNo: 'DC2600175100',
              planNo: 'PL2600346315',
              processApply: 'LDT',
              publicDate: '2026-12-19T11:15:40',
              decisionDate: '2026-12-18T23:59:59',
              investorName: 'Trung tâm Chuyển đổi số Thành phố Hồ Chí Minh',
              stepCode: 'notify-contractor-step-4-kqlcnt',
              type: 'es-notify-contractor',
              statusForNotify: 'CNTTT',
              winningCode: ['vn0301447426'],
              contractorName: ['CÔNG TY CỔ PHẦN DỊCH VỤ CÔNG NGHỆ TIN HỌC HPT'],
              bidWinningPrice: [760_000_000],
              bidPrice: [765_000_000],
              caseKHKQ: 1,
            },
          ],
        },
      },
      now,
    );
    expect(hptWins).toHaveLength(1);
    expect(hptWins[0]?.tbmtCode).toBe('DC2600175100');
    expect(hptWins[0]?.sentiment).toBe('positive');
    expect(hptWins[0]?.badge).toBe('TRÚNG THẦU · MUASAMCÔNG');
    expect(hptWins[0]?.source).toBe('MuaSắmCông (Bộ Tài chính)');
    expect(hptWins[0]?.muasamcongUrl).toContain('inputResultId=a37d1971-eee1-4180-a379-45edbab1e97d');

    const openMsc = normalizeMuasamcongOpenIctSmartSearchJson(
      {
        page: {
          content: [
            {
              id: 'uuid-rar-win-office',
              notifyId: 'uuid-rar-win-office',
              notifyNo: 'IB2600641518',
              bidName: ['Mua sắm bản quyền vĩnh viễn hệ điều hành Windows và bộ phần mềm văn phòng Office'],
              investorName: 'TRUNG TÂM NGHIÊN CỨU, ỨNG DỤNG DỮ LIỆU DÂN CƯ VÀ CĂN CƯỚC CÔNG DÂN',
              locations: [{ provName: 'Thành phố Hà Nội' }],
              investField: ['HH'],
              bidForm: 'CHCT',
              bidMode: '1_MTHS',
              processApply: 'LDT',
              isInternet: 1,
              publicDate: '2026-12-20T09:00:00',
              bidCloseDate: '2026-12-25T08:00:00',
              bidPrice: [415_600_000],
              type: 'es-notify-contractor',
              stepCode: 'notify-contractor-step-1-tbmt',
            },
          ],
        },
      },
      now,
    );
    expect(openMsc).toHaveLength(1);
    expect(openMsc[0]?.tbmtCode).toBe('IB2600641518');
    expect(openMsc[0]?.muasamcongUrl).toContain('id=uuid-rar-win-office');
    expect(openMsc[0]?.priceDisplay).toBe('415,6 triệu ₫');

  });

  it('builds exact UUID muasamcongUrl for wins and open tenders end-to-end from the MOF JSON', async () => {
    vi.stubGlobal('fetch', mockMuasamcongFetch());
    const outcome = await fetchPublicProcurementIntel(NOW);
    expect(outcome.freshSourceHit).toBe(true);
    expect(outcome.hptItems[0]?.muasamcongUrl).toContain('inputResultId=a37d1971-eee1-4180-a379-45edbab1e97d');
    expect(outcome.summary?.openIctTenders[0]?.muasamcongUrl).toContain('id=uuid-rar-win-office');
  });

  it('trusts procurement items by origin (id + muasamcong host), not by the source label alone', () => {
    const [real] = normalizeMuasamcongHptSmartSearchJson(WINS_JSON, NOW);
    expect(isAuthoritativeProcurementItem(real!)).toBe(true);
    expect(isAuthoritativeProcurementItem({ ...real!, id: 'rss:abc' })).toBe(false);
    expect(isAuthoritativeProcurementItem({ ...real!, muasamcongUrl: 'https://evil.example/x' })).toBe(false);
    expect(isAuthoritativeProcurementItem({ ...real!, muasamcongUrl: undefined })).toBe(false);
  });

  it('scores open tenders against the packages HPT already won and ranks the best fit first', () => {
    const profile = buildHptWinProfile(WINS_JSON.page.content)!;
    expect(profile.sampleSize).toBe(2);

    const good = scoreHptTenderFit(
      {
        notifyNo: 'IB2600000010',
        bidName: ['Tư vấn kiểm thử phần mềm cho hệ thống một cửa'],
        investorName: 'Trung tâm Chuyển đổi số Thành phố Hồ Chí Minh',
        bidPrice: [700_000_000],
      },
      profile,
      NOW + 10 * 86_400_000,
      NOW,
    );
    expect(good.score).toBeGreaterThanOrEqual(60);
    expect(good.reasons.join(' ')).toContain('kiểm thử');

    const poor = scoreHptTenderFit(
      { notifyNo: 'IB2600000011', bidName: ['Xây dựng đường giao thông nông thôn'], investorName: 'UBND xã A', bidPrice: [90_000_000_000] },
      profile,
      NOW + 10 * 86_400_000,
      NOW,
    );
    expect(poor.score).toBeLessThan(35);

    const closing = scoreHptTenderFit({ notifyNo: 'IB2600000012', bidName: ['Tư vấn kiểm thử phần mềm'] }, profile, NOW + 86_400_000, NOW);
    expect(closing.reasons).toContain('Sắp đóng thầu');

    const open = normalizeMuasamcongOpenIctSmartSearchJson(
      {
        page: {
          content: [
            { id: 'a', notifyNo: 'IB2600000011', bidName: ['Xây dựng đường giao thông'], bidCloseDate: '2026-12-30T09:00:00' },
            { id: 'b', notifyNo: 'IB2600000010', bidName: ['Tư vấn kiểm thử phần mềm'], bidCloseDate: '2026-12-30T09:00:00' },
          ],
        },
      },
      NOW,
      profile,
    );
    expect(open.find((t) => t.tbmtCode === 'IB2600000010')?.fitScore).toBeGreaterThan(
      open.find((t) => t.tbmtCode === 'IB2600000011')?.fitScore ?? 0,
    );
  });

  it('drops open tenders without a close date or already closed', () => {
    const row = (notifyNo: string, bidCloseDate?: string) => ({
      id: notifyNo,
      notifyNo,
      bidName: ['Mua phần mềm'],
      ...(bidCloseDate ? { bidCloseDate } : {}),
    });
    const out = normalizeMuasamcongOpenIctSmartSearchJson(
      {
        page: {
          content: [
            row('IB2600000001'),
            row('IB2600000002', '2026-12-01T09:00:00'),
            row('IB2600000003', '2026-12-30T09:00:00'),
          ],
        },
      },
      NOW,
    );
    expect(out.map((t) => t.tbmtCode)).toEqual(['IB2600000003']);
  });
});
