import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { MacroHealthSection } from '../client/src/components/right-panel/MacroHealthSection';
import { mergeVietnamMacroPulse } from '../server/collectors/markets-crypto';
import { fetchVietnamOfficialMacro, parseWichart } from '../server/collectors/markets/vn-official-macro';
import {
  fetchVietnamAndGlobalMacroPulse,
  parseVietnamOfficialYtdContext,
} from '../server/collectors/markets/vn-valuation-macro';
import { evaluateInvestmentCompass, evaluateMacroHealth } from '../shared/macro-health';
import { usableMacroInputs } from '../shared/macro/inputs';
import type { MarketSnapshot } from '../shared/types';

const chartJson = (...entries: Array<[string, [number, number][]]>) =>
  JSON.stringify({
    chart: {
      series: entries.map(([name, data]) => ({ name, data })),
    },
  });

/** Midnight Vietnam time (00:00 ICT = previous day 17:00 UTC) for YYYY-MM-DD. */
const vnMidnightMs = (isoDate: string) => Date.parse(`${isoDate}T00:00:00+07:00`);

afterEach(() => {
  vi.unstubAllGlobals();
});

describe('Expanded WiChart Vietnam live macro series (P0-1)', () => {
  const now = Date.parse('2026-12-15T05:00:00Z'); // 12:00 ICT on 15/12/2026

  it('parses all 8 WiChart series with unit normalization and full fieldMeta provenance', () => {
    const pulse = parseWichart(
      chartJson(
        ['LS qua đêm liên ngân hàng', [[vnMidnightMs('2026-12-12'), 3.3]]],
        ['LS liên ngân hàng kỳ hạn 1 tuần', [[vnMidnightMs('2026-12-12'), 4.1]]],
      ),
      now,
      {
        pmiJson: chartJson(['PMI', [[vnMidnightMs('2026-11-01'), 52.1], [vnMidnightMs('2026-10-01'), 52.3]]]),
        iipJson: chartJson(['Sản xuất công nghiệp', [[vnMidnightMs('2026-11-01'), 0.19], [vnMidnightMs('2026-10-01'), 0.15]]]),
        fdiJson: chartJson(
          ['FDI thực hiện', [[vnMidnightMs('2026-11-01'), 2720]]],
          ['FDI đăng ký', [[vnMidnightMs('2026-11-01'), 3257.57]]],
        ),
        lshdJson: chartJson(
          ['NHTM lớn kỳ hạn 6-9 tháng', [[vnMidnightMs('2026-12-10'), 4.99]]],
          ['NHTM lớn kỳ hạn 13 tháng', [[vnMidnightMs('2026-12-10'), 5.64]]],
        ),
        tdJson: chartJson(['Tăng trưởng', [[vnMidnightMs('2026-10-01'), 0.17]]]),
        gdpJson: chartJson(['Tăng trưởng GDP', [[vnMidnightMs('2026-09-01'), 0.09], [vnMidnightMs('2026-06-01'), 0.08]]]),
        kqtJson: chartJson(['Khách quốc tế', [[vnMidnightMs('2026-11-01'), 2019.44]]]),
      },
    );

    expect(pulse).toMatchObject({
      interbankRatePct: 3.3,
      interbankTermRatePct: 4.1,
      manufacturingPmi: 52.1,
      manufacturingPmiPrev: 52.3,
      iipYoyPct: 19,
      disbursedFdiBillionUsd: 2.72,
      registeredFdiBillionUsd: 3.26,
      depositRate12mPct: 5.64,
      systemDepositGrowthPct: 17,
      quarterlyGdpPct: 9,
      quarterlyGdpPrevPct: 8,
      internationalVisitorsThousand: 2019.44,
    });

    const expectedPeriods: Record<string, string> = {
      interbankRatePct: '12/12/2026',
      interbankTermRatePct: '12/12/2026',
      manufacturingPmi: 'T11/2026',
      iipYoyPct: 'T11/2026',
      disbursedFdiBillionUsd: 'T11/2026',
      registeredFdiBillionUsd: 'T11/2026',
      depositRate12mPct: '10/12/2026',
      systemDepositGrowthPct: 'T10/2026',
      quarterlyGdpPct: 'Q3/2026',
      internationalVisitorsThousand: 'T11/2026',
    };
    for (const [key, period] of Object.entries(expectedPeriods)) {
      expect(pulse.fieldMeta?.[key as keyof typeof pulse.fieldMeta], key).toEqual({
        source: 'WiChart',
        period,
        fetchedAt: now,
        retained: false,
      });
    }
  });

  it('falls back to 6-9 tháng deposit rate when 13 tháng is absent and rejects out-of-range values without defaults', () => {
    const pulse = parseWichart(
      chartJson(['LS qua đêm liên ngân hàng', [[vnMidnightMs('2026-12-12'), -1]]]),
      now,
      {
        pmiJson: chartJson(['PMI', [[vnMidnightMs('2026-11-01'), 95]]]),
        iipJson: chartJson(['Sản xuất công nghiệp', [[vnMidnightMs('2026-11-01'), 0.85]]]), // 85% > 60%
        fdiJson: chartJson(
          ['FDI thực hiện', [[vnMidnightMs('2026-11-01'), 20]]], // 0.02B$ < 0.1B$
          ['FDI đăng ký', [[vnMidnightMs('2026-11-01'), 250_000]]], // 250B$ > 100B$
        ),
        lshdJson: chartJson(['Lãi suất kỳ hạn 6-9 tháng', [[vnMidnightMs('2026-12-10'), 4.99]]]),
        tdJson: chartJson(['Tăng trưởng', [[vnMidnightMs('2026-10-01'), 0.6]]]), // 60% > 45%
        kqtJson: chartJson(['Khách quốc tế', [[vnMidnightMs('2026-11-01'), 2]]]), // < 10k
      },
    );

    expect(pulse.depositRate12mPct).toBe(4.99);
    expect(pulse.interbankRatePct).toBeUndefined();
    expect(pulse.manufacturingPmi).toBeUndefined();
    expect(pulse.iipYoyPct).toBeUndefined();
    expect(pulse.disbursedFdiBillionUsd).toBeUndefined();
    expect(pulse.registeredFdiBillionUsd).toBeUndefined();
    expect(pulse.systemDepositGrowthPct).toBeUndefined();
    expect(pulse.internationalVisitorsThousand).toBeUndefined();
  });

  it('enforces per-series freshness windows (14d, 30d, 75d, 100d, 135d) in fetchVietnamOfficialMacro', async () => {
    // On 15/12/2026:
    // - 2026-09-25 is 81 days old (> 75d for PMI/IIP/FDI/KQT, but <= 100d for TD, and <= 135d for GDP!)
    // - 2026-11-20 is 25 days old (> 14d for 1W interbank, <= 30d for LSHD)
    const payloads: Record<string, string> = {
      lslnh: chartJson(
        ['LS qua đêm liên ngân hàng', [[vnMidnightMs('2026-12-12'), 3.4]]],
        ['LS liên ngân hàng kỳ hạn 1 tuần', [[vnMidnightMs('2026-11-20'), 4.2]]], // 25d > 14d -> stale
      ),
      cpi: chartJson(['CPI', [[vnMidnightMs('2026-11-01'), 4.2]]]), // year-to-date average: must not become monthly CPI
      pmi: chartJson(['PMI', [[vnMidnightMs('2026-09-20'), 51.5]]]), // 86d > 75d -> stale
      iip: chartJson(['Sản xuất công nghiệp', [[vnMidnightMs('2026-11-01'), -0.045]]]), // -4.5%, 44d <= 75d -> fresh
      fdi: chartJson(['FDI thực hiện', [[vnMidnightMs('2026-09-15'), 2100]]]), // 91d > 75d -> stale
      lshd: chartJson(['13 tháng', [[vnMidnightMs('2026-11-20'), 5.55]]]), // 25d <= 30d -> fresh
      td: chartJson(['Tăng trưởng', [[vnMidnightMs('2026-09-20'), 0.142]]]), // 86d <= 100d -> fresh!
      gdp: chartJson(['Tăng trưởng GDP', [[vnMidnightMs('2026-09-01'), 0.08]]]), // 105d <= 135d -> fresh!
      kqt: chartJson(['Khách quốc tế', [[vnMidnightMs('2026-11-01'), 1950]]]), // 44d <= 75d -> fresh
    };

    vi.stubGlobal(
      'fetch',
      vi.fn(async (url: string | URL) => {
        const key = new URL(String(url)).searchParams.get('name') ?? '';
        return new Response(payloads[key] ?? '{}');
      }),
    );

    const pulse = await fetchVietnamOfficialMacro(now);
    expect(pulse.interbankRatePct).toBe(3.4);
    expect(pulse.interbankTermRatePct).toBeUndefined();
    expect(pulse.fieldMeta?.interbankTermRatePct).toBeUndefined();
    expect(pulse.monthlyCpiPct).toBeUndefined();
    expect(pulse.manufacturingPmi).toBeUndefined();
    expect(pulse.iipYoyPct).toBe(-4.5);
    expect(pulse.disbursedFdiBillionUsd).toBeUndefined();
    expect(pulse.depositRate12mPct).toBe(5.55);
    expect(pulse.systemDepositGrowthPct).toBe(14.2);
    expect(pulse.quarterlyGdpPct).toBe(8);
    expect(pulse.internationalVisitorsThousand).toBe(1950);
  });
});

describe('Source precedence: NSO exact IIP & TE/NSO exact GDP vs WiChart structured fallbacks', () => {
  const now = Date.parse('2026-12-15T05:00:00Z');

  it('extracts exact YoY IIP decimal from NSO WordPress posts while ignoring MoM percentage', () => {
    const nsoPostsJson = JSON.stringify([
      {
        date: '2026-12-06T09:00:00',
        title: { rendered: 'Báo cáo tình hình kinh tế - xã hội tháng 11 và 11 tháng năm 2026' },
        content: {
          rendered:
            '<p>Chỉ số sản xuất toàn ngành công nghiệp (IIP) tháng 11/2026 ước tính tăng 2,3% so với tháng trước và tăng 8,94% so với cùng kỳ năm trước. Bình quân 11 tháng năm 2026, CPI tăng 3,68% so với cùng kỳ.</p>',
        },
      },
    ]);

    const ctx = parseVietnamOfficialYtdContext({ nsoPostsJson, now });
    expect(ctx.iipYoyPct).toBe(8.94);
    expect(ctx.fieldMeta?.iipYoyPct).toEqual({
      source: 'Cục Thống kê (NSO)',
      period: 'T11/2026',
      fetchedAt: now,
      retained: false,
    });
  });

  it('reads word months and never takes a province figure for the national IIP', () => {
    const post = (date: string, rendered: string) => ({ date, title: { rendered: 'Kinh tế - xã hội' }, content: { rendered } });
    const province = post(
      '2026-12-03T09:00:33',
      '<p>Chỉ số sản xuất công nghiệp mười một tháng năm 2026 so với cùng kỳ năm trước tăng ở 33 địa phương, riêng tỉnh Sơn La giảm 7,5%. Số lao động tăng 0,7%.</p>',
    );
    const national = post(
      '2026-12-14T14:46:37',
      '<p>Chỉ số sản xuất công nghiệp (IIP) tháng Mười Một ước tăng 18,6% so với cùng kỳ năm trước, tính chung 11 tháng năm 2026 ước tăng 13,0%.</p>',
    );
    expect(parseVietnamOfficialYtdContext({ nsoPostsJson: JSON.stringify([province]), now }).iipYoyPct).toBeUndefined();
    const ctx = parseVietnamOfficialYtdContext({ nsoPostsJson: JSON.stringify([national, province]), now });
    expect(ctx.iipYoyPct).toBe(18.6);
    expect(ctx.fieldMeta?.iipYoyPct?.period).toBe('T11/2026');
  });

  it('reads monthly year-on-year CPI apart from the year-to-date average, and dates a January post to December', () => {
    const post = (date: string, month: string, mom: string, yoy: string, avg: string) => ({
      date,
      title: { rendered: 'Kinh tế - xã hội' },
      content: {
        rendered: `<p>Chỉ số giá tiêu dùng (CPI) tháng ${month} ${mom} so với tháng trước; tăng 2,94% so với tháng 12 và tăng ${yoy}% so với cùng kỳ năm trước. Bình quân 11 tháng năm 2026, CPI tăng ${avg}% so với cùng kỳ năm trước.</p>`,
      },
    });
    const posts = [post('2026-12-03T09:00:33', 'Mười Một', 'giảm 1,41%', '3,14', '4,44'), post('2026-11-03T09:00:31', 'Mười', 'tăng 0,20%', '5,09', '4,57')];
    const ctx = parseVietnamOfficialYtdContext({ nsoPostsJson: JSON.stringify(posts), now });
    expect(ctx).toMatchObject({ monthlyCpiPct: 3.14, monthlyCpiPrevPct: 5.09, ytdAvgCpiPct: 4.44 });
    expect(ctx.fieldMeta?.monthlyCpiPct?.period).toBe('T11/2026');

    const january = parseVietnamOfficialYtdContext({
      nsoPostsJson: JSON.stringify([post('2027-01-06T09:00:00', 'Mười Hai', 'tăng 0,10%', '3,30', '4,30')]),
      now: Date.parse('2027-01-10T05:00:00Z'),
    });
    expect(january.monthlyCpiPct).toBe(3.3);
    expect(january.fieldMeta?.monthlyCpiPct?.period).toBe('T12/2026');
  });

  it('prefers NSO exact IIP and fresh TE/NSO GDP decimal over coarse WiChart ratios, but uses WiChart when TE/NSO are missing', async () => {
    let teHasGdp = true;
    let nsoHasIip = true;

    vi.stubGlobal(
      'fetch',
      vi.fn(async (url: string | URL) => {
        const target = String(url);
        if (target.includes('api.wichart.vn')) {
          const key = new URL(target).searchParams.get('name');
          if (key === 'lslnh') {
            return new Response(
              chartJson(
                ['LS qua đêm liên ngân hàng', [[vnMidnightMs('2026-12-12'), 3.3]]],
                ['LS liên ngân hàng kỳ hạn 1 tuần', [[vnMidnightMs('2026-12-12'), 4.1]]],
              ),
            );
          }
          if (key === 'pmi') return new Response(chartJson(['PMI', [[vnMidnightMs('2026-11-01'), 52.1]]]));
          if (key === 'iip') return new Response(chartJson(['Sản xuất công nghiệp', [[vnMidnightMs('2026-11-01'), 0.09]]]));
          if (key === 'gdp') return new Response(chartJson(['Tăng trưởng GDP', [[vnMidnightMs('2026-09-01'), 0.08]]]));
          return new Response('{}');
        }
        if (target.includes('tradingeconomics.com/vietnam/indicators')) {
          return new Response(`<table>
            <tr><td><a href='/vietnam/manufacturing-pmi'>Manufacturing PMI</a></td><td>50.4</td><td>50.1</td><td>Oct/26</td></tr>
            <tr><td><a href='/vietnam/interbank-rate'>Interbank Rate</a></td><td>7.66</td><td>7.04</td><td>Nov/26</td></tr>
            ${teHasGdp ? "<tr><td><a href='/vietnam/gdp-growth-annual'>GDP Annual Growth Rate</a></td><td>7.54</td><td>6.93</td><td>Q3/2026</td></tr>" : ''}
          </table>`);
        }
        if (target.includes('nso.gov.vn')) {
          return new Response(
            JSON.stringify(
              nsoHasIip
                ? [
                    {
                      date: '2026-12-06T09:00:00',
                      title: { rendered: 'KT-XH T11/2026' },
                      content: {
                        rendered:
                          'Chỉ số sản xuất toàn ngành công nghiệp (IIP) tháng 11 năm 2026 ước tăng 8,94% so với cùng kỳ năm trước.',
                      },
                    },
                  ]
                : [],
            ),
          );
        }
        return new Response('unavailable', { status: 404 });
      }),
    );

    const first = await fetchVietnamAndGlobalMacroPulse(now);
    // WiChart PMI & 1W interbank win over TE
    expect(first?.manufacturingPmi).toBe(52.1);
    expect(first?.fieldMeta?.manufacturingPmi?.source).toBe('WiChart');
    expect(first?.interbankTermRatePct).toBe(4.1);
    expect(first?.fieldMeta?.interbankTermRatePct?.source).toBe('WiChart');
    // NSO exact IIP (8.94%) wins over WiChart rounded (9%)
    expect(first?.iipYoyPct).toBe(8.94);
    expect(first?.fieldMeta?.iipYoyPct?.source).toBe('Cục Thống kê (NSO)');
    // Fresh TE/NSO exact GDP (7.54%) wins over WiChart coarse 2-decimal GDP (8%)
    expect(first?.quarterlyGdpPct).toBe(7.54);
    expect(first?.quarterlyGdpPrevPct).toBe(6.93);
    expect(first?.fieldMeta?.quarterlyGdpPct?.source).toBe('NSO / TE');

    // When TE GDP and NSO IIP are unavailable, WiChart seamlessly provides both fallbacks
    teHasGdp = false;
    nsoHasIip = false;
    const second = await fetchVietnamAndGlobalMacroPulse(now);
    expect(second?.iipYoyPct).toBe(9);
    expect(second?.fieldMeta?.iipYoyPct?.source).toBe('WiChart');
    expect(second?.quarterlyGdpPct).toBe(8);
    expect(second?.fieldMeta?.quarterlyGdpPct?.source).toBe('WiChart');
    expect(second?.fieldMeta?.quarterlyGdpPct?.period).toBe('Q3/2026');
  });
});

describe('Macro retention, Vietnam pillars, Compass domestic liquidity, and UI rendering', () => {
  const now = Date.parse('2026-12-15T05:00:00Z');

  it('retains new pulse fields on outage, prunes stale periods, and wires metrics into Vietnam pillars, Compass, and MacroHealthSection UI', () => {
    const freshPulse = mergeVietnamMacroPulse(
      {
        quarterlyGdpPct: 7.54,
        manufacturingPmi: 52.1,
        iipYoyPct: 19,
        disbursedFdiBillionUsd: 2.72,
        registeredFdiBillionUsd: 3.26,
        depositRate12mPct: 5.64,
        systemDepositGrowthPct: 17,
        internationalVisitorsThousand: 2019.44,
        interbankRatePct: 3.3,
        interbankTermRatePct: 4.1,
        ytdAvgCpiPct: 3.68,
        ytdCpiMonths: 11,
        fieldMeta: {
          quarterlyGdpPct: { source: 'NSO / TE', period: 'Q3/2026', fetchedAt: now, retained: false },
          manufacturingPmi: { source: 'WiChart', period: 'T11/2026', fetchedAt: now, retained: false },
          iipYoyPct: { source: 'WiChart', period: 'T11/2026', fetchedAt: now, retained: false },
          disbursedFdiBillionUsd: { source: 'WiChart', period: 'T11/2026', fetchedAt: now, retained: false },
          registeredFdiBillionUsd: { source: 'WiChart', period: 'T11/2026', fetchedAt: now, retained: false },
          depositRate12mPct: { source: 'WiChart', period: '10/12/2026', fetchedAt: now, retained: false },
          systemDepositGrowthPct: { source: 'WiChart', period: 'T10/2026', fetchedAt: now, retained: false },
          internationalVisitorsThousand: { source: 'WiChart', period: 'T11/2026', fetchedAt: now, retained: false },
          interbankRatePct: { source: 'WiChart', period: '12/12/2026', fetchedAt: now, retained: false },
          interbankTermRatePct: { source: 'WiChart', period: '12/12/2026', fetchedAt: now, retained: false },
          ytdAvgCpiPct: { source: 'Cục Thống kê (NSO)', period: '11T/2026', fetchedAt: now, retained: false },
        },
      },
      undefined,
      now,
    );
    expect(freshPulse?.iipYoyPct).toBe(19);

    // Retention on partial outage
    const retainedPulse = mergeVietnamMacroPulse(undefined, freshPulse, now + 60_000);
    expect(retainedPulse?.disbursedFdiBillionUsd).toBe(2.72);
    expect(retainedPulse?.fieldMeta?.disbursedFdiBillionUsd?.retained).toBe(true);
    expect(retainedPulse?.depositRate12mPct).toBe(5.64);
    expect(retainedPulse?.systemDepositGrowthPct).toBe(17);
    expect(retainedPulse?.internationalVisitorsThousand).toBe(2019.44);

    // Expired after >7d retention
    const snapshotExpired: MarketSnapshot = {
      quotes: [],
      crypto: [],
      fearGreed: null,
      macro: [],
      vnMacroPulse: retainedPulse,
      updatedAt: now + 8 * 86_400_000,
    };
    const usableExpired = usableMacroInputs(snapshotExpired, now + 8 * 86_400_000);
    expect(usableExpired.vnMacroPulse?.iipYoyPct).toBeUndefined();
    expect(usableExpired.vnMacroPulse?.disbursedFdiBillionUsd).toBeUndefined();
    expect(usableExpired.vnMacroPulse?.depositRate12mPct).toBeUndefined();

    // Fresh evaluation in Vietnam Macro Health
    const snapshot: MarketSnapshot = {
      quotes: [
        {
          symbol: 'VN-Index',
          name: 'VN-Index',
          group: 'index',
          price: 1680,
          ma200: 1600,
          peRatio: 11.8,
          changePercent24h: 0.4,
          observedAt: now - 3_600_000,
          updatedAt: now,
          source: 'HOSE / VNDirect Feed',
        },
      ],
      crypto: [],
      fearGreed: null,
      macro: [],
      vnMacroPulse: freshPulse,
      updatedAt: now,
    };

    const health = evaluateMacroHealth(snapshot, [], now);
    expect(health.vn).not.toBeNull();
    const allMetrics = health.vn!.pillars.flatMap((p) => p.metrics);
    const byId = new Map(allMetrics.map((m) => [m.id, m]));

    expect(byId.get('vn-iip')).toMatchObject({
      actual: 19,
      unit: '%',
      periodLabel: 'T11/2026',
      sourceLabel: 'WiChart',
    });
    expect(byId.get('vn-fdi-monthly')).toMatchObject({
      actual: 2.72,
      unit: 'B$',
      periodLabel: 'T11/2026',
      sourceLabel: 'WiChart',
    });
    expect(byId.get('vn-fdi-monthly')?.trendLabel).toContain('3.26');
    expect(byId.get('vn-deposit-rate')).toMatchObject({
      actual: 5.64,
      unit: '%',
      periodLabel: '10/12/2026',
      sourceLabel: 'WiChart',
    });
    expect(byId.get('vn-deposit-growth')).toMatchObject({
      actual: 17,
      unit: '%',
      periodLabel: 'T10/2026',
      sourceLabel: 'WiChart',
    });

    // Compass includes bounded VN domestic liquidity sub-signal when fresh
    const compass = evaluateInvestmentCompass(snapshot, [], now, health);
    expect(compass).not.toBeNull();
    const vnLiqSig = compass!.signals.find((s) => s.id === 'vn-domestic-liquidity');
    expect(vnLiqSig).toBeDefined();
    expect(vnLiqSig?.category).toBe('liquidity');
    expect(compass!.factorPillars?.find((p) => p.id === 'liquidity')?.hasData).toBe(true);

    // MacroHealthSection renders concise Vietnamese labels, periods, and WiChart source attribution
    const html = renderToStaticMarkup(
      createElement(MacroHealthSection, {
        activeMacroReport: health.vn!,
        macroHealth: health,
        setMacroRegion: () => {},
      }),
    );
    expect(html).toContain('WiChart');
    expect(html).toContain('IIP');
    expect(html).toContain('FDI');
    expect(html).toContain('T11/2026');
    expect(html).toContain('10/12/2026');
  });
});
