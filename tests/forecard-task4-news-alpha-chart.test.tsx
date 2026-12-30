// @vitest-environment jsdom
import React, { act } from 'react';
import { createRoot } from 'react-dom/client';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { RightIntelPanel } from '../client/src/components/RightIntelPanel';
import MarketsMacroTab from '../client/src/components/right-panel/MarketsMacroTab';
import { InteractiveChartSection } from '../client/src/components/right-panel/markets/InteractiveChartSection';
import { VnNewsAlphaForecardSection } from '../client/src/components/right-panel/markets/VnNewsAlphaForecardSection';
import type {
  ForecastVerificationSummary,
  HptCompanyIntelSnapshot,
  HptCompanyItem,
  MarketChartSeries,
  MarketOhlcBar,
  MarketSnapshot,
  NewsItem,
  VnBacktestPreset,
  WorkstationSignalSnapshot,
} from '../shared/types';
import {
  buildVnNewsAlphaForecard,
  matchSymbolChartEvents,
} from '../shared/vn-news-alpha-forecard';
import {
  VN_MIN_SETTLEMENT_SESSIONS,
  VN_ROUNDTRIP_COST_PCT,
  runVnT25SignalBacktest,
} from '../shared/vn-stock-quant';

Object.assign(globalThis, { IS_REACT_ACT_ENVIRONMENT: true });

function makeOhlcBars(count: number, basePrice = 24): MarketOhlcBar[] {
  const startMs = Date.parse('2026-09-11T00:00:00Z');
  const bars: MarketOhlcBar[] = [];
  let cursorMs = startMs;
  let price = basePrice;
  while (bars.length < count) {
    const day = new Date(cursorMs).getUTCDay();
    if (day !== 0 && day !== 6) {
      const dateStr = new Date(cursorMs).toISOString().slice(0, 10);
      const drift = (bars.length % 5 === 0 ? -0.18 : 0.12);
      const open = Number(price.toFixed(2));
      const close = Number((price + drift).toFixed(2));
      const high = Number((Math.max(open, close) + 0.25).toFixed(2));
      const low = Number((Math.min(open, close) - 0.2).toFixed(2));
      bars.push({
        time: dateStr,
        open,
        high,
        low,
        close,
        volume: 120_000 + (bars.length % 4) * 8_000,
      });
      price = close;
    }
    cursorMs += 86_400_000;
  }
  return bars;
}

function makeEquityMarkets(now: number, overrides: Partial<MarketSnapshot> = {}): MarketSnapshot {
  const vniBars = makeOhlcBars(70, 1280);
  const fptBars = makeOhlcBars(70, 138);
  const hptBars = makeOhlcBars(70, 18.5);
  return {
    quotes: [
      {
        symbol: 'VN-Index',
        name: 'VN-Index',
        group: 'index',
        price: 1312.5,
        changePercent24h: 0.85,
        observedAt: now,
        updatedAt: now,
        source: 'SSI iBoard',
      },
      {
        symbol: 'USD/VND',
        name: 'USD/VND',
        group: 'fx',
        price: 26_160,
        changePercent24h: 0.05,
        observedAt: now,
        updatedAt: now,
        source: 'Vietcombank',
      },
    ],
    crypto: [],
    fearGreed: null,
    macro: [],
    vn30: [
      {
        symbol: 'FPT',
        name: 'FPT Corp',
        sector: 'Công nghệ',
        priceThousandVnd: 145.2,
        changePercent: 2.4,
        volume: 4_800_000,
        sparkline: [140, 142, 145.2],
        updatedAt: now,
      },
      {
        symbol: 'VCB',
        name: 'Vietcombank',
        sector: 'Ngân hàng',
        priceThousandVnd: 93.5,
        changePercent: 0.9,
        volume: 2_100_000,
        sparkline: [92, 92.8, 93.5],
        updatedAt: now,
      },
      {
        symbol: 'VIC',
        name: 'Vingroup',
        sector: 'Bất động sản',
        priceThousandVnd: 42.1,
        changePercent: -0.8,
        volume: 3_500_000,
        sparkline: [43, 42.5, 42.1],
        updatedAt: now,
      },
    ],
    chartSeries: [
      {
        symbol: 'VN-Index',
        name: 'VN-Index',
        unit: 'pts',
        bars: vniBars,
        updatedAt: now,
      },
      {
        symbol: 'FPT',
        name: 'CTCP FPT',
        unit: 'nghìn ₫',
        bars: fptBars,
        updatedAt: now,
      },
      {
        symbol: 'HPT',
        name: 'CTCP Dịch vụ Công nghệ Tin học HPT',
        unit: 'nghìn ₫',
        bars: hptBars,
        updatedAt: now,
      },
    ],
    hoseMicrostructure: {
      indexValue: 1312.5,
      changePercent: 0.85,
      advances: 268,
      declines: 142,
      unchanged: 58,
      ceiling: 11,
      floor: 2,
      matchedValueBillionVnd: 21_400,
      putThroughValueBillionVnd: 2_100,
      totalValueBillionVnd: 23_500,
      foreignBuyBillionVnd: 2_450,
      foreignSellBillionVnd: 1_980,
      foreignNetBillionVnd: 470,
      activeBuyPct: 56.4,
      topForeignNetBuy: [],
      topForeignNetSell: [],
      sectorFlows: [
        {
          id: 'tech_telecom',
          name: 'Công nghệ · Viễn thông',
          tradedValueBillionVnd: 2_450,
          foreignNetBillionVnd: 185,
          changePercentWeighted: 2.15,
          advances: 10,
          declines: 2,
          stockCount: 13,
          netPressurePct: 1.4,
        },
        {
          id: 'steel_materials',
          name: 'Thép · VLXD',
          tradedValueBillionVnd: 2_120,
          foreignNetBillionVnd: 92,
          changePercentWeighted: 0.75,
          advances: 8,
          declines: 4,
          stockCount: 14,
          netPressurePct: 0.8,
        },
        {
          id: 'real_estate',
          name: 'Bất động sản',
          tradedValueBillionVnd: 3_800,
          foreignNetBillionVnd: -165,
          changePercentWeighted: -0.9,
          advances: 7,
          declines: 19,
          stockCount: 28,
          netPressurePct: -1.1,
        },
        {
          id: 'ports_logistics',
          name: 'Cảng biển & Logistics',
          tradedValueBillionVnd: 1_260,
          foreignNetBillionVnd: 68,
          changePercentWeighted: 1.65,
          advances: 9,
          declines: 1,
          stockCount: 11,
          netPressurePct: 1.5,
        },
      ],
      screenerStocks: [
        {
          symbol: 'FPT',
          name: 'CTCP FPT',
          exchange: 'HOSE',
          sector: 'Công nghệ · Viễn thông',
          priceThousandVnd: 145.2,
          changePercent: 2.4,
          tradedValueBillionVnd: 1_240,
          foreignNetBillionVnd: 148,
          activeBuyPct: 61,
          flowScore: 71,
        },
        {
          symbol: 'HPT',
          name: 'CTCP Dịch vụ Công nghệ Tin học HPT',
          exchange: 'UPCOM',
          sector: 'Công nghệ · Viễn thông',
          priceThousandVnd: 19.4,
          changePercent: 3.2,
          tradedValueBillionVnd: 12.5,
          foreignNetBillionVnd: 1.8,
          activeBuyPct: 58,
          flowScore: 63,
        },
        {
          symbol: 'HPG',
          name: 'Tập đoàn Hòa Phát',
          exchange: 'HOSE',
          sector: 'Thép · VLXD & Đầu tư công',
          priceThousandVnd: 27.8,
          changePercent: 0.9,
          tradedValueBillionVnd: 980,
          foreignNetBillionVnd: 64,
          activeBuyPct: 55,
          flowScore: 59,
        },
        {
          symbol: 'NVL',
          name: 'CTCP Tập đoàn Đầu tư Địa ốc No Va',
          exchange: 'HOSE',
          sector: 'Bất động sản & KCN',
          priceThousandVnd: 11.4,
          changePercent: -1.7,
          tradedValueBillionVnd: 460,
          foreignNetBillionVnd: -68,
          activeBuyPct: 41,
          flowScore: 28,
        },
        {
          symbol: 'GMD',
          name: 'CTCP Gemadept',
          exchange: 'HOSE',
          sector: 'Hóa chất · Phân bón & Cảng biển',
          priceThousandVnd: 68.5,
          changePercent: 1.9,
          tradedValueBillionVnd: 320,
          foreignNetBillionVnd: 42,
          activeBuyPct: 62,
          flowScore: 72,
        },
      ],
      derivatives: {
        vn30Spot: 1384.2,
        vn30ChangePct: 0.95,
        contracts: [
          {
            alias: 'VN30F1M',
            contractCode: '41I1GC000',
            underlyingSymbol: 'VN30',
            lastTradingDate: '2026-12-18',
            daysToExpiry: 2,
            matchedPrice: 1389.6,
            changePct: 1.12,
            basisPts: 5.4,
            basisPct: 0.39,
            openInterest: 46_200,
            foreignNetContracts: 1_840,
          },
        ],
      },
      extraExchanges: [
        {
          exchange: 'HNX',
          indexValue: 238.4,
          changePct: 0.6,
          totalValueBillionVnd: 1_450,
          foreignNetBillionVnd: 32.5,
        },
        {
          exchange: 'UPCOM',
          indexValue: 98.7,
          changePct: 0.4,
          totalValueBillionVnd: 780,
          foreignNetBillionVnd: 14.2,
        },
      ],
      updatedAt: now,
      source: 'HOSE · SSI iBoard',
    },
    updatedAt: now,
    ...overrides,
  };
}

describe('Task 4: 5-Session News x Microstructure x VN30F1M Alpha Forecard, Chart Event Pins & Catalyst T+2.5 Backtest', () => {
  afterEach(() => {
    vi.restoreAllMocks();
    vi.unstubAllGlobals();
  });

  it('classifies all 4 News x Order-Flow regimes across sectors & stocks and computes 5-session marketOutlook with VN30F1M basis & rollover alerts', () => {
    const now = Date.parse('2026-12-17T07:00:00Z');
    const news: NewsItem[] = [
      // 1. Confirmed Catalyst: Tech (FPT) positive sentiment + institutional buying
      {
        id: 'n-fpt-1',
        title: 'FPT ký hợp đồng trung tâm dữ liệu AI lớn, lợi nhuận tăng trưởng mạnh',
        source: 'VnExpress',
        category: 'finance',
        publishedAt: now - 2 * 3_600_000,
        url: 'https://vnexpress.net/fpt-ai-contract-1',
        corroborationCount: 5,
        tickers: ['FPT'],
        sectors: ['tech_telecom'],
        sentimentScore: 0.72,
        lifecycle: 'emerging',
      },
      {
        id: 'n-fpt-2',
        title: 'Khối ngoại gom mạnh cổ phiếu công nghệ FPT trước kỳ công bố kết quả quý 4',
        source: 'CafeF',
        category: 'finance',
        publishedAt: now - 4 * 3_600_000,
        url: 'https://cafef.vn/fpt-foreign-buy-2',
        corroborationCount: 3,
        tickers: ['FPT'],
        sectors: ['tech_telecom'],
        sentimentScore: 0.58,
        lifecycle: 'accelerating',
      },
      // 2. Contrarian Absorption: Steel (HPG) negative tariff/price news YET foreign +64 tỷ & activeBuy 55%
      {
        id: 'n-hpg-1',
        title: 'Giá thép HRC giảm sâu, Hòa Phát đối mặt áp lực điều tra phòng vệ thương mại',
        source: 'Vietstock',
        category: 'finance',
        publishedAt: now - 3 * 3_600_000,
        url: 'https://vietstock.vn/hpg-tariff-headwind',
        corroborationCount: 4,
        tickers: ['HPG'],
        sectors: ['steel_materials'],
        sentimentScore: -0.62,
      },
      // 3. News Exhaustion: Real Estate (NVL) hyped positive headlines + peaking buzz YET activeBuy 41% & foreign -68 tỷ
      {
        id: 'n-nvl-1',
        title: 'Novaland công bố tiến độ tháo gỡ pháp lý, cổ phiếu bất động sản dậy sóng kỳ vọng',
        source: 'Đầu Tư',
        category: 'finance',
        publishedAt: now - 1 * 3_600_000,
        url: 'https://baodautu.vn/nvl-hype-1',
        corroborationCount: 6,
        tickers: ['NVL'],
        sectors: ['real_estate'],
        sentimentScore: 0.54,
        lifecycle: 'peaking',
      },
      {
        id: 'n-nvl-2',
        title: 'Nhiều dự án bất động sản của Novaland được cấp phép mở bán trở lại',
        source: 'VnEconomy',
        category: 'finance',
        publishedAt: now - 5 * 3_600_000,
        url: 'https://vneconomy.vn/nvl-hype-2',
        corroborationCount: 3,
        tickers: ['NVL'],
        sectors: ['real_estate'],
        sentimentScore: 0.45,
      },
      {
        id: 'n-nvl-3',
        title: 'Cổ phiếu Novaland tăng nóng trên các diễn đàn chứng khoán',
        source: 'Người Đồng Hành',
        category: 'finance',
        publishedAt: now - 7 * 3_600_000,
        url: 'https://ndh.vn/nvl-hype-3',
        corroborationCount: 2,
        tickers: ['NVL'],
        sectors: ['real_estate'],
        sentimentScore: 0.38,
      },
      // 4. Stealth Squeeze: Ports (GMD) has 0 news mentions while activeBuy=62%, foreignNet=+42 tỷ, flowScore=72
    ];

    const hptItems: HptCompanyItem[] = [
      {
        id: 'hpt-tender-1',
        title: 'HPT trúng gói thầu tích hợp an toàn thông tin HSOC cho ngân hàng thương mại',
        category: 'bidding_project',
        badge: 'Trúng thầu',
        source: 'Báo Đấu Thầu',
        publishedAt: now - 5 * 3_600_000,
        url: 'https://baodauthau.vn/hpt-hsoc-win',
        sentiment: 'positive',
      },
    ];

    const signalIntel: WorkstationSignalSnapshot = {
      updatedAt: now,
      bucketCount: 48,
      sectorPulses: [
        {
          sector: 'tech_telecom',
          mentionCount24h: 3,
          mentionZScore: 1.75,
          netSentiment: 0.65,
          topTickers: ['FPT', 'HPT'],
          emergingStories: 1,
        },
        {
          sector: 'steel_materials',
          mentionCount24h: 2,
          mentionZScore: 0.9,
          netSentiment: -0.58,
          topTickers: ['HPG'],
          emergingStories: 0,
        },
        {
          sector: 'real_estate',
          mentionCount24h: 4,
          mentionZScore: 2.1,
          netSentiment: 0.46,
          topTickers: ['NVL', 'VIC'],
          emergingStories: 0,
        },
        {
          sector: 'ports_logistics',
          mentionCount24h: 0,
          mentionZScore: -0.6,
          netSentiment: 0,
          topTickers: [],
          emergingStories: 0,
        },
      ],
      impactTagZScores: {},
      predictionShifts: [],
      delta24h: {
        spillingDamCount: 0,
        newlySpillingDams: [],
        activeKevCount: 1,
        emergingStoryCount: 2,
      },
    };

    const verification: ForecastVerificationSummary = {
      updatedAt: now,
      totalRecorded: 18,
      totalEvaluated: 14,
      byDomain: {
        vn_market_5d: {
          domain: 'vn_market_5d',
          kind: 'continuous',
          evaluatedCount: 14,
          pendingCount: 4,
          modelMae: 9.4,
          baselineMae: 12.1,
          hitRatePct: 64.3,
          beatsBaseline: true,
        },
      },
    };

    const forecard = buildVnNewsAlphaForecard({
      now,
      news,
      hptItems,
      signalIntel,
      markets: makeEquityMarkets(now),
      verification,
    });

    // 1. 5-Session Market Outlook
    expect(forecard.marketOutlook.horizonLabel).toBe('5 phiên (T+5)');
    expect(forecard.marketOutlook.pressureScore).toBeGreaterThan(56);
    expect(forecard.marketOutlook.pressureScore).toBeLessThanOrEqual(100);
    expect(forecard.marketOutlook.stance).toBe('bullish_confirmed');
    expect(forecard.marketOutlook.stanceLabel).toBeTruthy();
    expect(forecard.marketOutlook.derivativesNote).toContain('VN30F1M');
    expect(forecard.marketOutlook.derivativesNote).toContain('cao hơn VN30 5.40');
    expect(forecard.marketOutlook.derivativesNote).toMatch(/đáo hạn/i);
    expect(forecard.marketOutlook.verification).toMatchObject({
      modelMae: 9.4,
      baselineMae: 12.1,
      hitRatePct: 64.3,
      beatsBaseline: true,
    });

    // 2. Sector Divergence Matrix covers all 4 regimes
    const techSector = forecard.sectorCards.find((c) => c.sector === 'tech_telecom');
    const steelSector = forecard.sectorCards.find((c) => c.sector === 'steel_materials');
    const reSector = forecard.sectorCards.find((c) => c.sector === 'real_estate');
    const portSector = forecard.sectorCards.find((c) => c.sector === 'ports_logistics');

    expect(techSector?.regime).toBe('confirmed_catalyst');
    expect(techSector?.regimeLabel).toBe('TIN TÍCH CỰC · DÒNG TIỀN ỦNG HỘ');
    expect(techSector?.evidence.length).toBeLessThanOrEqual(2);
    expect(techSector?.evidence[0]?.url).toContain('https://');

    expect(steelSector?.regime).toBe('contrarian_absorption');
    expect(steelSector?.regimeLabel).toBe('TIN TIÊU CỰC · GIÁ VÀ DÒNG TIỀN VẪN VỮNG');

    expect(reSector?.regime).toBe('news_exhaustion');
    expect(reSector?.regimeLabel).toBe('COI CHỪNG TĂNG GIẢ');

    expect(portSector?.regime).toBe('stealth_squeeze');
    expect(portSector?.regimeLabel).toBe('TIỀN VÀO MẠNH · CHƯA CÓ NHIỀU TIN');

    // 3. Stock Signals cover all 4 regimes (including HPT positive tender catalyst) & cap at <= 8 tickers
    expect(forecard.stockSignals.length).toBeGreaterThanOrEqual(4);
    expect(forecard.stockSignals.length).toBeLessThanOrEqual(8);

    const fptSig = forecard.stockSignals.find((s) => s.symbol === 'FPT');
    const hptSig = forecard.stockSignals.find((s) => s.symbol === 'HPT');
    const hpgSig = forecard.stockSignals.find((s) => s.symbol === 'HPG');
    const nvlSig = forecard.stockSignals.find((s) => s.symbol === 'NVL');
    const gmdSig = forecard.stockSignals.find((s) => s.symbol === 'GMD');

    expect(fptSig?.regime).toBe('confirmed_catalyst');
    expect(hptSig?.regime).toBe('confirmed_catalyst');
    expect(hptSig?.evidence[0]?.url).toBe('https://baodauthau.vn/hpt-hsoc-win');
    expect(hpgSig?.regime).toBe('contrarian_absorption');
    expect(nvlSig?.regime).toBe('news_exhaustion');
    expect(gmdSig?.regime).toBe('stealth_squeeze');

    // 4. VN30F1M deep negative basis (<= -6 pts) flags VN30 large-cap buzz as news_exhaustion & empty input stays neutral 50
    const deepDiscountMarkets = makeEquityMarkets(now, {
      hoseMicrostructure: {
        ...makeEquityMarkets(now).hoseMicrostructure!,
        activeBuyPct: 44.5,
        foreignNetBillionVnd: -340,
        screenerStocks: [
          {
            symbol: 'VIC',
            name: 'Tập đoàn Vingroup',
            exchange: 'HOSE',
            sector: 'Bất động sản & KCN',
            priceThousandVnd: 42.1,
            changePercent: 0.2,
            tradedValueBillionVnd: 610,
            foreignNetBillionVnd: 2,
            activeBuyPct: 50,
          },
        ],
        derivatives: {
          vn30Spot: 1384.2,
          contracts: [
            {
              alias: 'VN30F1M',
              contractCode: '41I1GC000',
              underlyingSymbol: 'VN30',
              lastTradingDate: '2027-01-15',
              daysToExpiry: 19,
              matchedPrice: 1375.0,
              basisPts: -9.2,
              basisPct: -0.66,
              foreignNetContracts: -2_100,
            },
          ],
        },
      },
    });
    const vicBuzzNews: NewsItem[] = [
      {
        id: 'vic-1',
        title: 'Vingroup công bố kế hoạch mở rộng khu đô thị mới, cổ phiếu thu hút chú ý lớn',
        source: 'CafeF',
        category: 'finance',
        publishedAt: now - 2 * 3_600_000,
        url: 'https://cafef.vn/vic-1',
        corroborationCount: 6,
        tickers: ['VIC'],
        sectors: ['real_estate'],
        sentimentScore: 0.52,
        lifecycle: 'peaking',
      },
    ];
    const trapForecard = buildVnNewsAlphaForecard({
      now,
      news: vicBuzzNews,
      markets: deepDiscountMarkets,
    });
    expect(trapForecard.marketOutlook.stance).toBe('exhaustion_trap');
    expect(trapForecard.stockSignals.find((s) => s.symbol === 'VIC')?.regime).toBe('news_exhaustion');

    const emptyForecard = buildVnNewsAlphaForecard({});
    expect(emptyForecard.marketOutlook.pressureScore).toBe(50);
    expect(emptyForecard.marketOutlook.stance).toBe('neutral');
    expect(emptyForecard.marketOutlook.verification).toBeUndefined();
    expect(emptyForecard.sectorCards).toEqual([]);
    expect(emptyForecard.stockSignals).toEqual([]);
  });

  it('snaps weekend and after-close news & HPT corporate filings to UTC+7 candlestick barDates within <= 3 days and groups per candle', () => {
    // Trading bars: Thu 2026-12-10, Fri 2026-12-11, Mon 2026-12-14, Tue 2026-12-15
    const barDates = ['2026-12-10', '2026-12-11', '2026-12-14', '2026-12-15'];

    const news: NewsItem[] = [
      // Exact trading day in UTC+7: 2026-12-10 18:30 UTC == 2026-12-11 01:30 ICT -> snaps to 2026-12-11!
      {
        id: 'hpt-press-fri',
        title: 'Công ty HPT mở rộng trung tâm giám sát an toàn thông tin tại TP.HCM',
        source: 'ICTNews',
        category: 'tech',
        publishedAt: Date.parse('2026-12-10T18:30:00Z'),
        url: 'https://ictnews.vietnamnet.vn/hpt-soc-friday',
        corroborationCount: 3,
      },
      // Saturday 2026-12-12 09:00 ICT -> snaps FORWARD +2 days to Monday 2026-12-14
      {
        id: 'hpt-press-sat',
        title: 'Dịch vụ Công nghệ Tin học HPT hợp tác triển khai giải pháp đám mây AI',
        source: 'VnEconomy',
        category: 'tech',
        publishedAt: Date.parse('2026-12-12T02:00:00Z'),
        url: 'https://vneconomy.vn/hpt-cloud-sat',
        corroborationCount: 2,
      },
      // After last bar: Wednesday 2026-12-16 10:00 ICT -> snaps BACKWARD -1 day to Tuesday 2026-12-15
      {
        id: 'hpt-press-wed',
        title: 'Cổ phiếu HPT ghi nhận thanh khoản tích cực trên sàn UPCoM',
        source: 'Vietstock',
        category: 'finance',
        publishedAt: Date.parse('2026-12-16T03:00:00Z'),
        url: 'https://vietstock.vn/hpt-upcom-wed',
        corroborationCount: 4,
      },
      // Outside <= 3 calendar days (2026-12-01 -> 9 days before first bar) -> MUST be excluded
      {
        id: 'hpt-old',
        title: 'Công ty HPT tổ chức hội thảo chuyển đổi số thường niên',
        source: 'CafeF',
        category: 'tech',
        publishedAt: Date.parse('2026-12-01T04:00:00Z'),
        url: 'https://cafef.vn/hpt-old',
        corroborationCount: 5,
      },
      // Unrelated ticker (FPT only) -> MUST NOT leak into HPT pins
      {
        id: 'fpt-only',
        title: 'FPT khai trương văn phòng mới tại Nhật Bản',
        source: 'VnExpress',
        category: 'tech',
        publishedAt: Date.parse('2026-12-14T04:00:00Z'),
        url: 'https://vnexpress.net/fpt-japan',
        corroborationCount: 6,
      },
    ];

    const hptItems: HptCompanyItem[] = [
      // Sunday 2026-12-13 15:00 ICT exchange filing -> also snaps FORWARD to Monday 2026-12-14, winning lead over Saturday press!
      {
        id: 'hpt-filing-sun',
        title: 'HPT: Nghị quyết HĐQT thông qua tạm ứng cổ tức bằng tiền mặt',
        category: 'exchange_filing',
        badge: 'CBTT HNX',
        source: 'HNX',
        publishedAt: Date.parse('2026-12-13T08:00:00Z'),
        url: 'https://hnx.vn/hpt-dividend-filing',
        sentiment: 'positive',
      },
      // press_social category is excluded from filing/bidding/partner pins per spec
      {
        id: 'hpt-forum-noise',
        title: 'Bàn luận diễn đàn F319 về mã HPT',
        category: 'press_social',
        badge: 'Diễn đàn',
        source: 'F319',
        publishedAt: Date.parse('2026-12-10T04:00:00Z'),
        url: 'https://f319.com/hpt',
        sentiment: 'neutral',
      },
    ];

    const pins = matchSymbolChartEvents('HPT', barDates, news, hptItems);
    expect(pins.map((p) => p.barDate)).toEqual(['2026-12-11', '2026-12-14', '2026-12-15']);

    // Monday 2026-12-14 grouped both Saturday press + Sunday HNX exchange_filing (eventCount=2, filing leads)
    const monPin = pins.find((p) => p.barDate === '2026-12-14');
    expect(monPin).toBeDefined();
    expect(monPin?.eventCount).toBe(2);
    expect(monPin?.kind).toBe('filing');
    expect(monPin?.leadUrl).toBe('https://hnx.vn/hpt-dividend-filing');

    // Non-HPT symbol ignores hptItems and matches only FPT articles
    const fptPins = matchSymbolChartEvents('FPT', barDates, news, hptItems);
    expect(fptPins).toHaveLength(1);
    expect(fptPins[0]?.barDate).toBe('2026-12-14');
    expect(fptPins[0]?.leadUrl).toBe('https://vnexpress.net/fpt-japan');
  });

  it('evaluates the 4th T+2.5 preset volume_catalyst_surge with 20d volume surge + bullish expansion + RSI<=76 and enforces T+2.5 settlement lock', () => {
    const presetName: VnBacktestPreset = 'volume_catalyst_surge';
    const bars = makeOhlcBars(32, 20);

    // Flatten prior 21 bars around 20.0 with steady 100k volume so RSI(14) stays moderate (~52)
    for (let i = 0; i <= 21; i += 1) {
      const base = 20 + (i % 2 === 0 ? 0.1 : -0.08);
      bars[i] = {
        time: bars[i]!.time,
        open: Number(base.toFixed(2)),
        high: Number((base + 0.18).toFixed(2)),
        low: Number((base - 0.15).toFixed(2)),
        close: Number((base + 0.04).toFixed(2)),
        volume: 100_000 + (i % 3) * 2_000,
      };
    }

    // Signal candle at index 22: Volume 320,000 (> 1.8x avgVol20 & Z >= 1.5), bullish expansion close > open & close > prevClose, RSI <= 76
    bars[22] = {
      time: bars[22]!.time,
      open: 20.1,
      high: 20.95,
      low: 20.05,
      close: 20.85,
      volume: 320_000,
    };

    // Entry T+0 at index 23 open = 21.00 (TP +8% = 22.68, SL -5% = 19.95)
    bars[23] = {
      time: bars[23]!.time,
      open: 21.0,
      high: 21.6,
      low: 20.8,
      close: 21.4,
      volume: 180_000,
    };
    // T+1 at index 24: spikes above +8% TP intraday (23.20) -> CANNOT sell yet due to Vietnam T+2.5 lock!
    bars[24] = {
      time: bars[24]!.time,
      open: 21.5,
      high: 23.2,
      low: 21.3,
      close: 22.1,
      volume: 170_000,
    };
    // T+2 afternoon at index 25 (3rd session, firstSellableIdx = 23 + 3 - 1 = 25): hits TP 22.68 cleanly
    bars[25] = {
      time: bars[25]!.time,
      open: 22.2,
      high: 23.0,
      low: 22.0,
      close: 22.9,
      volume: 165_000,
    };

    const summary = runVnT25SignalBacktest(bars, presetName, { tpPct: 8, slPct: 5, maxHold: 10 });
    expect(summary.preset).toBe('volume_catalyst_surge');
    expect(summary.tradesCount).toBe(1);
    const trade = summary.trades[0]!;
    expect(trade.entryTime).toBe(bars[23]!.time);
    expect(trade.exitTime).toBe(bars[25]!.time);
    expect(trade.heldSessions).toBeGreaterThanOrEqual(VN_MIN_SETTLEMENT_SESSIONS);
    expect(trade.outcome).toBe('tp');
    expect(trade.netReturnPct).toBeCloseTo(trade.grossReturnPct - VN_ROUNDTRIP_COST_PCT, 2);

    // Overbought blow-off guard: when 14 straight runaway up-bars push RSI(14) > 76, volume_catalyst_surge does NOT chase
    const overboughtBars = makeOhlcBars(32, 20);
    for (let i = 0; i < overboughtBars.length; i += 1) {
      const p = 20 + i * 0.9;
      overboughtBars[i] = {
        time: overboughtBars[i]!.time,
        open: Number(p.toFixed(2)),
        high: Number((p + 0.8).toFixed(2)),
        low: Number((p - 0.05).toFixed(2)),
        close: Number((p + 0.75).toFixed(2)),
        volume: i === 22 ? 450_000 : 100_000,
      };
    }
    const overboughtSummary = runVnT25SignalBacktest(overboughtBars, 'volume_catalyst_surge');
    expect(overboughtSummary.tradesCount).toBe(0);
  });

  it('renders VnNewsAlphaForecardSection (overview compact & vn_stocks full), loads HPT candlestick pins from news + hptIntel, and switches to Xúc tác Vol + Giá backtest', async () => {
    const now = Date.parse('2026-12-17T07:00:00Z');
    const nowSpy = vi.spyOn(Date, 'now').mockReturnValue(now);
    const markets = makeEquityMarkets(now);
    const lastHptBarDate = markets.chartSeries!.find((s) => s.symbol === 'HPT')!.bars.at(-2)!.time;
    const pinTimestamp = Date.parse(`${lastHptBarDate}T03:00:00Z`);

    const news: NewsItem[] = [
      {
        id: 'ui-fpt-1',
        title: 'FPT trúng hợp đồng chuyển đổi số lớn tại Nhật Bản, lợi nhuận tăng mạnh',
        source: 'VnExpress',
        category: 'finance',
        publishedAt: now - 2 * 3_600_000,
        url: 'https://vnexpress.net/fpt-japan-deal',
        corroborationCount: 5,
        tickers: ['FPT'],
        sectors: ['tech_telecom'],
        sentimentScore: 0.75,
      },
      {
        id: 'ui-hpt-press',
        title: 'Công ty HPT đẩy mạnh dịch vụ giám sát an toàn thông tin HSOC 24/7',
        source: 'VietNamNet',
        category: 'tech',
        publishedAt: pinTimestamp,
        url: 'https://vietnamnet.vn/hpt-hsoc-247',
        corroborationCount: 3,
        tickers: ['HPT'],
        sectors: ['tech_telecom'],
        sentimentScore: 0.55,
      },
    ];

    const hptIntel: HptCompanyIntelSnapshot = {
      stock: null,
      items: [
        {
          id: 'ui-hpt-filing',
          title: 'HPT: Công bố nghị quyết trúng gói thầu hạ tầng CNTT ngân hàng',
          category: 'exchange_filing',
          badge: 'CBTT HNX',
          source: 'HNX',
          publishedAt: pinTimestamp + 3_600_000,
          url: 'https://hnx.vn/hpt-filing-bank',
          sentiment: 'positive',
        },
      ],
      sourceCount: 4,
      aiSentimentEnabled: false,
      updatedAt: now,
    };

    // Preload lazy chunks so Suspense resolves deterministically inside jsdom
    await import('../client/src/components/right-panel/MarketsMacroTab');
    await import('../client/src/components/right-panel/markets/InteractiveChartSection');

    const container = document.createElement('div');
    document.body.appendChild(container);
    const root = createRoot(container);

    try {
      await act(async () => {
        root.render(
          <RightIntelPanel
            markets={markets}
            predictions={[]}
            news={news}
            hptIntel={hptIntel}
            vessels={[]}
            geopolitics={[]}
            cyberThreats={[]}
            priceFlashes={{}}
            streamConnected={true}
            initialTab="markets"
          />,
        );
      });

      // Verify user's tab 2 label 'Công nghệ' is preserved in RightIntelPanel
      expect(container.textContent).toContain('Công nghệ');

      // 1. Overview workspace shows compact VnNewsAlphaForecardSection summary
      const compactCard = container.querySelector(
        '[aria-label="Tóm tắt dự báo xung lực tin tức và dòng tiền 5 phiên"]',
      );
      expect(compactCard).not.toBeNull();
      expect(compactCard?.textContent).toContain('5 phiên tới');

      // Click jump button on compact Forecard -> switches MarketsMacroTab to 'vn_stocks' workspace
      const openFullBtn = container.querySelector(
        '[data-testid="forecard-jump-vn-stocks"]',
      ) as HTMLButtonElement | null;
      expect(openFullBtn).not.toBeNull();
      await act(async () => {
        openFullBtn!.click();
      });

      // 2. Full Forecard rendered in vn_stocks workspace with regime badge, VN30F1M basis & clickable evidence
      expect(container.textContent).toContain('TIN TÍCH CỰC · DÒNG TIỀN ỦNG HỘ');
      expect(container.textContent).toContain('VN30F1M');
      const evidenceLink = [...container.querySelectorAll('a')].find(
        (a) => a.getAttribute('href') === 'https://vnexpress.net/fpt-japan-deal',
      );
      expect(evidenceLink).toBeDefined();

      // 3. Click HPT ticker chip inside VnNewsAlphaForecardSection -> loads HPT candlestick chart & renders event pins timeline bar
      const hptSignalBtn = container.querySelector(
        'button[data-alpha-ticker="HPT"]',
      ) as HTMLButtonElement | null;
      expect(hptSignalBtn).not.toBeNull();
      await act(async () => {
        hptSignalBtn!.click();
      });

      expect(container.textContent).toContain('Ghim Sự kiện & Báo chí trên Nến');
      expect(container.textContent).toContain(lastHptBarDate);
      const filingPinLink = [...container.querySelectorAll('a')].find(
        (a) => a.getAttribute('href') === 'https://hnx.vn/hpt-filing-bank',
      );
      expect(filingPinLink).toBeDefined();

      // 4. Click 4th T+2.5 Backtest Preset button 'Khối lượng + giá tăng mạnh' -> activates volume_catalyst_surge
      const catalystPresetBtn = [...container.querySelectorAll('button')].find((b) =>
        b.textContent?.includes('Khối lượng + giá tăng mạnh'),
      );
      expect(catalystPresetBtn).toBeDefined();
      await act(async () => {
        catalystPresetBtn!.click();
      });
      expect(catalystPresetBtn?.getAttribute('aria-pressed')).toBe('true');

      // Standalone component smoke check for direct imports
      expect(VnNewsAlphaForecardSection).toBeDefined();
      expect(InteractiveChartSection).toBeDefined();
      expect(MarketsMacroTab).toBeDefined();
      const seriesCheck: MarketChartSeries[] = markets.chartSeries!;
      expect(seriesCheck.length).toBeGreaterThan(0);
    } finally {
      nowSpy.mockRestore();
      await act(async () => {
        root.unmount();
      });
      container.remove();
    }
  });

  it('enforces <= 8 stockSignals cap, <= 10 ascending chart event pins cap, absorption/defensive stances, and flat-volume 1.8x avgVol20 catalyst fallback', () => {
    const now = Date.parse('2026-12-17T07:00:00Z');

    // 1. Contrarian absorption market stance: pessimistic headlines absorbed by strong active buy & foreign net buy
    const absorptionForecard = buildVnNewsAlphaForecard({
      now,
      news: [
        {
          id: 'neg-mkt-1',
          title: 'Áp lực tỷ giá và thuế quan đè nặng tâm lý thị trường chứng khoán',
          source: 'CafeF',
          category: 'finance',
          publishedAt: now - 3_600_000,
          url: 'https://cafef.vn/neg-1',
          corroborationCount: 4,
          sentimentScore: -0.65,
        },
      ],
      markets: makeEquityMarkets(now, {
        hoseMicrostructure: {
          ...makeEquityMarkets(now).hoseMicrostructure!,
          activeBuyPct: 55.2,
          foreignNetBillionVnd: 310,
          screenerStocks: [
            'VCB', 'BID', 'CTG', 'TCB', 'MBB', 'ACB', 'STB', 'HDB', 'VPB', 'VIB',
          ].map((sym, idx) => ({
            symbol: sym,
            name: sym,
            exchange: 'HOSE' as const,
            sector: 'Ngân hàng',
            priceThousandVnd: 30 + idx,
            changePercent: 1.5,
            tradedValueBillionVnd: 500 - idx * 20,
            foreignNetBillionVnd: 45 - idx,
            activeBuyPct: 62,
            flowScore: 70,
          })),
        },
      }),
    });
    expect(absorptionForecard.marketOutlook.stance).toBe('absorption_accumulate');
    expect(absorptionForecard.stockSignals.length).toBe(8);

    // 2. Defensive distribution market stance: bad news + heavy selling & deep negative basis
    const defensiveForecard = buildVnNewsAlphaForecard({
      now,
      news: [
        {
          id: 'def-mkt-1',
          title: 'Khối ngoại bán tháo diện rộng, lợi nhuận nhiều nhóm ngành sụt giảm',
          source: 'Vietstock',
          category: 'finance',
          publishedAt: now - 3_600_000,
          url: 'https://vietstock.vn/def-1',
          corroborationCount: 5,
          sentimentScore: -0.75,
        },
      ],
      markets: makeEquityMarkets(now, {
        hoseMicrostructure: {
          ...makeEquityMarkets(now).hoseMicrostructure!,
          activeBuyPct: 38.5,
          foreignNetBillionVnd: -780,
          derivatives: {
            vn30Spot: 1300,
            contracts: [
              {
                alias: 'VN30F1M',
                contractCode: '41I1GC000',
                underlyingSymbol: 'VN30',
                lastTradingDate: '2027-01-15',
                daysToExpiry: 18,
                basisPts: -12.5,
                basisPct: -0.96,
                foreignNetContracts: -3_200,
              },
            ],
          },
        },
      }),
    });
    expect(defensiveForecard.marketOutlook.stance).toBe('defensive_distribution');
    expect(defensiveForecard.marketOutlook.pressureScore).toBeLessThanOrEqual(42);

    // 3. matchSymbolChartEvents caps at <= 10 most recent pinned dates in strictly ascending chronological order
    const bars15 = makeOhlcBars(15, 30);
    const manyNews: NewsItem[] = bars15.map((b, idx) => ({
      id: `fpt-pin-${idx}`,
      title: `FPT công bố sự kiện chuyển đổi số phiên ${b.time}`,
      source: 'VnExpress',
      category: 'tech',
      publishedAt: Date.parse(`${b.time}T03:00:00Z`),
      url: `https://vnexpress.net/fpt-${idx}`,
      tickers: ['FPT'],
    }));
    const cappedPins = matchSymbolChartEvents('FPT', bars15.map((b) => b.time), manyNews);
    expect(cappedPins).toHaveLength(10);
    expect(cappedPins[0]?.barDate).toBe(bars15[5]!.time);
    expect(cappedPins[9]?.barDate).toBe(bars15[14]!.time);
    for (let i = 1; i < cappedPins.length; i += 1) {
      expect(cappedPins[i]!.barDate > cappedPins[i - 1]!.barDate).toBe(true);
    }

    // 4. Flat-volume (std === 0 -> zScore === 0) fallback via volume >= 1.8 * avgVol20
    const flatVolBars = makeOhlcBars(28, 25);
    for (let i = 0; i <= 20; i += 1) {
      const base = 25 + (i % 2 === 0 ? 0.1 : -0.1);
      flatVolBars[i] = {
        time: flatVolBars[i]!.time,
        open: base,
        high: base + 0.15,
        low: base - 0.15,
        close: base + 0.02,
        volume: 100_000, // constant volume -> std = 0
      };
    }
    flatVolBars[21] = {
      time: flatVolBars[21]!.time,
      open: 25.0,
      high: 25.9,
      low: 24.95,
      close: 25.8,
      volume: 190_000, // 1.9x avgVol20 >= 1.8x
    };
    const flatBt = runVnT25SignalBacktest(flatVolBars, 'volume_catalyst_surge');
    expect(flatBt.tradesCount).toBe(1);
  });
});
