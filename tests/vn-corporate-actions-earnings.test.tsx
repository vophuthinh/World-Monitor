// @vitest-environment jsdom
import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  isValidVnEquitySymbol,
  normalizeVndCorporateEvents,
  normalizeVndFinancialStatements,
  normalizeVndInsiderNews,
} from '../server/collectors/markets/vn-corporate-intel';
import { VnCorporateCalendarSection } from '../client/src/components/right-panel/markets/VnCorporateCalendarSection';
import { VnSymbolEarningsAndEventsPanel } from '../client/src/components/right-panel/markets/VnSymbolEarningsAndEventsPanel';

let container: HTMLDivElement;
let root: Root;

beforeEach(() => {
  Object.assign(globalThis, { IS_REACT_ACT_ENVIRONMENT: true });
  container = document.createElement('div');
  document.body.appendChild(container);
  root = createRoot(container);
});

afterEach(async () => {
  await act(async () => root.unmount());
  container.remove();
  vi.unstubAllGlobals();
});

describe('Task 4 (Pillar 4.1): VN Corporate Actions (GDKHQ), Insider Deals & 4–8Q Earnings', () => {
  it('validates VN equity symbols and excludes indices, crypto, and VN30F futures', () => {
    expect(isValidVnEquitySymbol('FPT')).toBe(true);
    expect(isValidVnEquitySymbol('HPT')).toBe(true);
    expect(isValidVnEquitySymbol('VCB')).toBe(true);
    expect(isValidVnEquitySymbol('VN30F1M')).toBe(false);
    expect(isValidVnEquitySymbol('VN-Index')).toBe(false);
    expect(isValidVnEquitySymbol('BTC')).toBe(false);
  });

  it('normalizes VNDirect corporate events (cash/stock dividends & AGM) and insider buy/sell filings', () => {
    const now = Date.UTC(2026, 11, 18, 3, 0, 0); // 2026-12-18 ICT
    const events = normalizeVndCorporateEvents(
      [
        {
          id: 'ev-1',
          code: 'FPT',
          type: 'DIVIDEND',
          typeDesc: 'Trả cổ tức bằng tiền',
          note: 'Trả cổ tức đợt 2 năm 2026 bằng tiền, 1,000 đồng/CP',
          dividend: 1000,
          effectiveDate: '2026-12-25',
          disclosureDate: '2026-12-15',
        },
        {
          id: 'ev-2',
          code: 'HPT',
          type: 'STOCKDIV',
          typeDesc: 'Trả cổ tức bằng cổ phiếu',
          note: 'Trả cổ tức năm 2025 bằng cổ phiếu, tỷ lệ 100:15',
          ratio: '100:15',
          effectiveDate: '2026-10-21',
          disclosureDate: '2026-10-10',
        },
        {
          id: 'ev-untracked',
          code: 'ZZZ',
          type: 'DIVIDEND',
          note: 'Untracked ticker',
          effectiveDate: '2026-12-22',
        },
      ],
      now,
      new Set(['FPT', 'HPT']),
    );

    expect(events).toHaveLength(2);
    expect(events[0]!.symbol).toBe('FPT');
    expect(events[0]!.kind).toBe('cash_dividend');
    expect(events[0]!.cashVndPerShare).toBe(1000);
    expect(events[0]!.isUpcoming).toBe(true);

    expect(events[1]!.symbol).toBe('HPT');
    expect(events[1]!.kind).toBe('stock_dividend');
    expect(events[1]!.ratioLabel).toBe('100:15');
    expect(events[1]!.isUpcoming).toBe(false);

    const insiders = normalizeVndInsiderNews(
      [
        {
          newsId: 'n1',
          tagCodes: 'FPT',
          newsType: 'investor_trans_register',
          newsDate: '2026-12-17',
          newsTitle: 'FPT: Nguyễn Văn A - Phó TGĐ - đăng ký mua 250.000 CP',
          newsUrl: 'https://www.vndirect.com.vn/n1',
        },
        {
          newsId: 'n2',
          tagCodes: 'VCB,OTHER',
          newsType: 'investor_trans_result',
          newsDate: '2026-12-16',
          newsTitle: 'VCB: Quỹ ngoại đã bán 1.200.000 cổ phiếu',
        },
      ],
      new Set(['FPT', 'VCB', 'HPT']),
    );

    expect(insiders).toHaveLength(2);
    expect(insiders[0]!.symbol).toBe('FPT');
    expect(insiders[0]!.action).toBe('buy');
    expect(insiders[0]!.status).toBe('registered');
    expect(insiders[0]!.volumeShares).toBe(250_000);

    expect(insiders[1]!.symbol).toBe('VCB');
    expect(insiders[1]!.action).toBe('sell');
    expect(insiders[1]!.status).toBe('completed');
    expect(insiders[1]!.volumeShares).toBe(1_200_000);
  });

  it('computes 4–8 quarter Revenue/NPAT YoY growth for Corporates & Banks and annual/plan fallback for HPT', () => {
    const qBars = normalizeVndFinancialStatements(
      [
        { fiscalDate: '2025-09-30', reportType: 'QUARTER', itemCode: 21001, numericValue: 11_500_000_000_000 },
        { fiscalDate: '2025-09-30', reportType: 'QUARTER', itemCode: 23003, numericValue: 2_200_000_000_000 },
        { fiscalDate: '2026-06-30', reportType: 'QUARTER', itemCode: 21001, numericValue: 13_100_000_000_000 },
        { fiscalDate: '2026-06-30', reportType: 'QUARTER', itemCode: 23003, numericValue: 2_550_000_000_000 },
        { fiscalDate: '2026-09-30', reportType: 'QUARTER', itemCode: 21001, numericValue: 13_800_000_000_000 },
        { fiscalDate: '2026-09-30', reportType: 'QUARTER', itemCode: 23003, numericValue: 2_750_000_000_000 },
      ],
      'quarter',
    );

    expect(qBars).toHaveLength(3);
    const q3_26 = qBars[qBars.length - 1]!;
    expect(q3_26.periodLabel).toBe('Q3/26');
    expect(q3_26.revenueBillionVnd).toBeCloseTo(13800, 1);
    expect(q3_26.netProfitBillionVnd).toBeCloseTo(2750, 1);
    expect(q3_26.revenueYoyPct).toBeCloseTo(20.0, 1);
    expect(q3_26.netProfitYoyPct).toBeCloseTo(25.0, 1);

    // Bank TOI (88888) + NPAT (23003)
    const bankBars = normalizeVndFinancialStatements(
      [
        { fiscalDate: '2026-09-30', reportType: 'QUARTER', itemCode: 88888, numericValue: 17_400_000_000_000 },
        { fiscalDate: '2026-09-30', reportType: 'QUARTER', itemCode: 23003, numericValue: 9_040_000_000_000 },
      ],
      'quarter',
    );
    expect(bankBars[0]!.revenueBillionVnd).toBeCloseTo(17400, 1);
    expect(bankBars[0]!.netProfitBillionVnd).toBeCloseTo(9040, 1);

    // HPT Annual + AGM Estimation fallback
    const hptBars = normalizeVndFinancialStatements(
      [
        { fiscalDate: '2022-12-31', reportType: 'ANNUAL', itemCode: 21001, numericValue: 1_050_000_000_000 },
        { fiscalDate: '2022-12-31', reportType: 'ANNUAL', itemCode: 23003, numericValue: 28_000_000_000 },
        { fiscalDate: '2023-12-31', reportType: 'ANNUAL', itemCode: 21001, numericValue: 1_156_000_000_000 },
        { fiscalDate: '2023-12-31', reportType: 'ANNUAL', itemCode: 23003, numericValue: 33_400_000_000 },
        { fiscalDate: '2026-12-31', reportType: 'ESTIMATION', itemCode: 21001, numericValue: 2_000_000_000_000 },
        { fiscalDate: '2026-12-31', reportType: 'ESTIMATION', itemCode: 23000, numericValue: 32_000_000_000 },
      ],
      'annual_and_plan',
    );
    expect(hptBars).toHaveLength(3);
    expect(hptBars[1]!.periodLabel).toBe('2023');
    expect(hptBars[1]!.reportKind).toBe('annual');
    expect(hptBars[1]!.revenueYoyPct).toBeCloseTo(10.1, 1);
    expect(hptBars[2]!.periodLabel).toBe('KH 2026');
    expect(hptBars[2]!.reportKind).toBe('plan');
  });

  it('renders VnCorporateCalendarSection and VnSymbolEarningsAndEventsPanel with clickable chips and bars', async () => {
    const picked: string[] = [];
    vi.stubGlobal(
      'fetch',
      vi.fn(async () =>
        new Response(
          JSON.stringify({
            symbol: 'HPT',
            financialMode: 'annual_and_plan',
            updatedAt: Date.now(),
            financials: [
              {
                periodLabel: '2023',
                fiscalDate: '2023-12-31',
                reportKind: 'annual',
                revenueBillionVnd: 1156.6,
                netProfitBillionVnd: 33.4,
                revenueYoyPct: 10.1,
                netProfitYoyPct: 19.3,
              },
              {
                periodLabel: 'KH 2026',
                fiscalDate: '2026-12-31',
                reportKind: 'plan',
                revenueBillionVnd: 2000,
                netProfitBillionVnd: 32,
              },
            ],
            events: [
              {
                id: 'e1',
                symbol: 'HPT',
                kind: 'stock_dividend',
                typeLabel: 'Trả cổ tức CP',
                note: 'Trả cổ tức bằng cổ phiếu tỷ lệ 100:15',
                exRightDate: '2026-10-21',
                ratioLabel: '100:15',
                isUpcoming: false,
              },
            ],
            insiderDeals: [
              {
                id: 'i1',
                symbol: 'HPT',
                date: '2026-12-10',
                action: 'buy',
                status: 'registered',
                actorSummary: 'Thành viên HĐQT đăng ký mua',
                title: 'HPT: Thành viên HĐQT đăng ký mua 100.000 CP',
                volumeShares: 100_000,
              },
            ],
          }),
          { status: 200, headers: { 'Content-Type': 'application/json' } },
        ),
      ),
    );

    await act(async () => {
      root.render(
        <div>
          <VnCorporateCalendarSection
            calendar={{
              updatedAt: Date.now(),
              upcomingEvents: [
                {
                  id: 'c1',
                  symbol: 'FPT',
                  kind: 'cash_dividend',
                  typeLabel: 'Cổ tức tiền mặt',
                  note: 'Tạm ứng cổ tức đợt 2/2026 bằng tiền 1.000 đ/CP',
                  exRightDate: '2026-12-25',
                  cashVndPerShare: 1000,
                  isUpcoming: true,
                },
              ],
              recentEvents: [],
              insiderDeals: [
                {
                  id: 'in1',
                  symbol: 'VCB',
                  date: '2026-12-17',
                  action: 'buy',
                  status: 'registered',
                  actorSummary: 'Phó TGĐ đăng ký mua',
                  title: 'VCB: Phó TGĐ đăng ký mua 50.000 CP',
                  volumeShares: 50_000,
                },
              ],
            }}
            onPickSymbol={(s) => picked.push(s)}
          />
          <VnSymbolEarningsAndEventsPanel symbol="HPT" />
        </div>,
      );
    });

    expect(container.textContent).toContain('LỊCH CHỐT QUYỀN CỔ TỨC (GDKHQ)');
    expect(container.textContent).toContain('1.000 đ/cp');
    expect(container.textContent).toContain('KH 2026');
    expect(container.textContent).toContain('100:15');

    const fptBtn = Array.from(container.querySelectorAll('button')).find(
      (b) => b.textContent?.trim() === 'FPT',
    );
    expect(fptBtn).toBeDefined();
    await act(async () => {
      fptBtn!.click();
    });
    expect(picked).toEqual(['FPT']);
  });
});

describe('annual plan with no published figures', () => {
  it('drops the 0/0 ESTIMATION year instead of charting a target of zero', () => {
    const bars = normalizeVndFinancialStatements(
      [
        { fiscalDate: '2024-12-31', reportType: 'ESTIMATION', itemCode: 21001, numericValue: 0 },
        { fiscalDate: '2024-12-31', reportType: 'ESTIMATION', itemCode: 23003, numericValue: 0 },
        { fiscalDate: '2025-12-31', reportType: 'ESTIMATION', itemCode: 21001, numericValue: 1_400_000_000_000 },
      ],
      'annual_and_plan',
    );
    expect(bars.map((b) => b.periodLabel)).toEqual(['KH 2025']);
  });
});
