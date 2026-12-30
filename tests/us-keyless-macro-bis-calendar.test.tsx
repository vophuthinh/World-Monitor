// @vitest-environment jsdom
import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { MacroHealthSection } from '../client/src/components/right-panel/MacroHealthSection';
import { CatalystCalendarSection } from '../client/src/components/right-panel/markets/CatalystCalendarSection';
import { fetchMarketsAndCrypto } from '../server/collectors/markets-crypto';
import {
  fetchFredMacroMetrics,
  fetchFredReleaseDates,
  normalizeFredReleaseDates,
} from '../server/collectors/markets/fred';
import {
  fetchBisCentralBankPolicyRates,
  fetchKeylessUsMacroFallback,
  normalizeBisCentralBankPolicyRates,
  normalizeNyFedReferenceRates,
  normalizeNyFedReverseRepo,
  normalizeUsTreasuryTga,
  parseTreasuryYieldCurveXml,
  normalizeUsTreasuryYieldCurve,
} from '../server/collectors/markets/us-keyless-macro';
import {
  buildMarketCatalystCalendar,
  buildUpcomingCatalysts,
} from '../shared/catalysts-and-chokepoints';
import {
  evaluateInvestmentCompass,
  evaluateMacroHealth,
} from '../shared/macro-health';
import { isUsableFredObservation } from '../shared/macro/observation-freshness';
import type { MarketSnapshot } from '../shared/types';

const FIXED_NOW = Date.parse('2026-12-17T08:00:00Z');

const SAMPLE_TREASURY_XML_DEC = `<?xml version="1.0" encoding="utf-8"?>
<feed xmlns="http://www.w3.org/2005/Atom" xmlns:m="http://schemas.microsoft.com/ado/2007/08/dataservices/metadata" xmlns:d="http://schemas.microsoft.com/ado/2007/08/dataservices">
  <entry>
    <content type="application/xml">
      <m:properties>
        <d:NEW_DATE m:type="Edm.DateTime">2026-12-10T00:00:00</d:NEW_DATE>
        <d:BC_3MONTH m:type="Edm.Double">4.35</d:BC_3MONTH>
        <d:BC_2YEAR m:type="Edm.Double">4.65</d:BC_2YEAR>
        <d:BC_10YEAR m:type="Edm.Double">4.80</d:BC_10YEAR>
      </m:properties>
    </content>
  </entry>
  <entry>
    <content type="application/xml">
      <m:properties>
        <d:NEW_DATE m:type="Edm.DateTime">2026-12-11T00:00:00</d:NEW_DATE>
        <d:BC_3MONTH m:type="Edm.Double">4.36</d:BC_3MONTH>
        <d:BC_2YEAR m:type="Edm.Double">4.67</d:BC_2YEAR>
        <d:BC_10YEAR m:type="Edm.Double">4.82</d:BC_10YEAR>
      </m:properties>
    </content>
  </entry>
  <entry>
    <content type="application/xml">
      <m:properties>
        <d:NEW_DATE m:type="Edm.DateTime">2026-12-14T00:00:00</d:NEW_DATE>
        <d:BC_3MONTH m:type="Edm.Double">4.37</d:BC_3MONTH>
        <d:BC_2YEAR m:type="Edm.Double">4.69</d:BC_2YEAR>
        <d:BC_10YEAR m:type="Edm.Double">4.85</d:BC_10YEAR>
      </m:properties>
    </content>
  </entry>
  <entry>
    <content type="application/xml">
      <m:properties>
        <d:NEW_DATE m:type="Edm.DateTime">2026-12-15T00:00:00</d:NEW_DATE>
        <d:BC_3MONTH m:type="Edm.Double">4.38</d:BC_3MONTH>
        <d:BC_2YEAR m:type="Edm.Double">4.70</d:BC_2YEAR>
        <d:BC_10YEAR m:type="Edm.Double">4.88</d:BC_10YEAR>
      </m:properties>
    </content>
  </entry>
  <entry>
    <content type="application/xml">
      <m:properties>
        <d:NEW_DATE m:type="Edm.DateTime">2026-12-16T00:00:00</d:NEW_DATE>
        <d:BC_3MONTH m:type="Edm.Double">4.39</d:BC_3MONTH>
        <d:BC_2YEAR m:type="Edm.Double">4.71</d:BC_2YEAR>
        <d:BC_10YEAR m:type="Edm.Double">4.90</d:BC_10YEAR>
      </m:properties>
    </content>
  </entry>
</feed>`;

const SAMPLE_BIS_SDMX = {
  data: {
    structure: {
      dimensions: {
        series: [
          { id: 'FREQ', values: [{ id: 'D', name: 'Daily' }] },
          {
            id: 'REF_AREA',
            values: [
              { id: 'CN', name: 'China' },
              { id: 'GB', name: 'United Kingdom' },
              { id: 'JP', name: 'Japan' },
              { id: 'US', name: 'United States' },
              { id: 'XM', name: 'Euro area' },
            ],
          },
        ],
        observation: [
          {
            id: 'TIME_PERIOD',
            values: [{ id: '2026-12-14' }, { id: '2026-12-15' }],
          },
        ],
      },
    },
    dataSets: [
      {
        series: {
          '0:0': { observations: { '0': [3.1, 0], '1': [3.1, 0] } },
          '0:1': { observations: { '0': [4.75, 0], '1': [4.5, 0] } },
          '0:2': { observations: { '0': [0.25, 0], '1': [0.5, 0] } },
          '0:3': { observations: { '0': [4.13, 0], '1': [4.13, 0] } },
          '0:4': { observations: { '0': [3.0, 0], '1': [2.75, 0] } },
        },
      },
    ],
  },
};

afterEach(() => {
  vi.unstubAllEnvs();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

describe('Slice 5: Keyless US Federal Macro & Liquidity Fallback + BIS Rates + FRED Release Calendar', () => {
  it('normalizes NY Fed Reference Rates (EFFR -> FEDFUNDS and SOFR) with usable freshness', () => {
    const metrics = normalizeNyFedReferenceRates(
      {
        refRates: [
          {
            effectiveDate: '2026-12-15',
            type: 'EFFR',
            percentRate: 4.14,
            targetRateFrom: 4.0,
            targetRateTo: 4.25,
            volumeInBillions: 87,
          },
          {
            effectiveDate: '2026-12-15',
            type: 'SOFR',
            percentRate: 4.2,
            volumeInBillions: 3336,
          },
        ],
      },
      FIXED_NOW,
    );

    const fedfunds = metrics.find((m) => m.id === 'FEDFUNDS');
    const sofr = metrics.find((m) => m.id === 'SOFR');

    expect(fedfunds).toMatchObject({
      id: 'FEDFUNDS',
      label: 'Fed Funds Rate',
      subtitle: 'Lãi suất Điều hành Fed',
      value: 4.14,
      unit: '%',
      date: '2026-12-15',
      pillar: 'monetary',
      benchmarkValue: 3.25,
      source: 'NY Fed',
      retained: false,
    });
    expect(sofr).toMatchObject({
      id: 'SOFR',
      label: 'SOFR Overnight',
      subtitle: 'Lãi suất Repo Có đảm bảo NY Fed',
      value: 4.2,
      unit: '%',
      date: '2026-12-15',
      pillar: 'monetary',
      source: 'NY Fed',
      retained: false,
    });
    expect(isUsableFredObservation(fedfunds!, FIXED_NOW)).toBe(true);
    expect(isUsableFredObservation(sofr!, FIXED_NOW)).toBe(true);
  });

  it('normalizes NY Fed Overnight Reverse Repo converting raw USD to Billions USD (B$)', () => {
    const metric = normalizeNyFedReverseRepo(
      {
        repo: {
          operations: [
            {
              operationId: 'RP 121626 3',
              operationDate: '2026-12-16',
              operationType: 'Reverse Repo',
              totalAmtAccepted: 9_871_000_000,
            },
            {
              operationId: 'RP 121526 3',
              operationDate: '2026-12-15',
              operationType: 'Reverse Repo',
              totalAmtAccepted: 332_000_000,
            },
          ],
        },
      },
      FIXED_NOW,
    );

    expect(metric).toMatchObject({
      id: 'RRPONTSYD',
      unit: 'B$',
      value: 9.87,
      change: 9.54,
      date: '2026-12-16',
      source: 'NY Fed',
      sparkline: [0.33, 9.87],
      retained: false,
    });
    expect(isUsableFredObservation(metric!, FIXED_NOW)).toBe(true);
  });

  it('normalizes US Treasury Fiscal Data TGA in Millions USD (M$) preferring Closing Balance and deduplicating dates', () => {
    const metric = normalizeUsTreasuryTga(
      {
        data: [
          {
            record_date: '2026-12-15',
            account_type: 'Treasury General Account (TGA) Opening Balance',
            close_today_bal: 'null',
            open_today_bal: '830000',
          },
          {
            record_date: '2026-12-15',
            account_type: 'Treasury General Account (TGA) Closing Balance',
            close_today_bal: 'null',
            open_today_bal: '847773',
          },
          {
            record_date: '2026-12-14',
            account_type: 'Treasury General Account (TGA) Opening Balance',
            close_today_bal: 'null',
            open_today_bal: '830000',
          },
          {
            record_date: '2026-12-14',
            account_type: 'Federal Reserve Account',
            close_today_bal: '999999',
            open_today_bal: '999999',
          },
        ],
      },
      FIXED_NOW,
    );

    expect(metric).toMatchObject({
      id: 'WTREGEN',
      unit: 'M$',
      value: 847773,
      change: 17773,
      date: '2026-12-15',
      source: 'US Treasury',
      sparkline: [830000, 847773],
      retained: false,
    });
    expect(isUsableFredObservation(metric!, FIXED_NOW)).toBe(true);
  });

  it('parses US Treasury Par Yield Curve XML into DGS10, DGS2, T10Y2Y, GS10, TB3MS, T10Y3M and unlocks NY Fed Probit in keyless mode', () => {
    const entries = parseTreasuryYieldCurveXml(SAMPLE_TREASURY_XML_DEC, FIXED_NOW);
    expect(entries).toHaveLength(5);

    const metrics = normalizeUsTreasuryYieldCurve(entries, FIXED_NOW);
    const byId = new Map(metrics.map((m) => [m.id, m]));

    expect(byId.get('DGS10')).toMatchObject({
      value: 4.9,
      change: 0.02,
      date: '2026-12-16',
      source: 'US Treasury',
      sparkline: [4.8, 4.82, 4.85, 4.88, 4.9],
    });
    expect(byId.get('DGS2')).toMatchObject({
      value: 4.71,
      change: 0.01,
      date: '2026-12-16',
      source: 'US Treasury',
    });
    expect(byId.get('T10Y2Y')).toMatchObject({
      value: 0.19,
      date: '2026-12-16',
      source: 'US Treasury',
    });
    expect(byId.get('T10Y2Y')?.alertBadge).toBeUndefined();

    expect(byId.get('GS10')).toMatchObject({
      value: 4.85,
      date: '2026-12-01',
      source: 'US Treasury',
    });
    expect(byId.get('TB3MS')).toMatchObject({
      value: 4.37,
      date: '2026-12-01',
      source: 'US Treasury',
    });
    expect(byId.get('T10Y3M')).toMatchObject({
      value: 0.48,
      frequency: 'monthly',
      date: '2026-12-01',
      source: 'US Treasury',
    });

    // Inverted curve emits alertBadge: 'ĐƯỜNG CONG LỢI SUẤT ĐẢO NGƯỢC'
    const invertedXml = `<?xml version="1.0" encoding="utf-8"?>
      <feed xmlns:m="http://schemas.microsoft.com/ado/2007/08/dataservices/metadata" xmlns:d="http://schemas.microsoft.com/ado/2007/08/dataservices">
        <entry><content><m:properties>
          <d:NEW_DATE>2026-12-16T00:00:00</d:NEW_DATE>
          <d:BC_3MONTH>5.10</d:BC_3MONTH>
          <d:BC_2YEAR>4.95</d:BC_2YEAR>
          <d:BC_10YEAR>4.60</d:BC_10YEAR>
        </m:properties></content></entry>
      </feed>`;
    const invMetrics = normalizeUsTreasuryYieldCurve(
      parseTreasuryYieldCurveXml(invertedXml, FIXED_NOW),
      FIXED_NOW,
    );
    expect(invMetrics.find((m) => m.id === 'T10Y2Y')?.alertBadge).toBe('ĐƯỜNG CONG LỢI SUẤT ĐẢO NGƯỢC');
    expect(invMetrics.find((m) => m.id === 'T10Y3M')?.alertBadge).toBe('ĐƯỜNG CONG LỢI SUẤT ĐẢO NGƯỢC');

    // Unlocks NY Fed 12M Probit Recession Probability in BOTH US Macro Health & Investment Compass in keyless mode
    const keylessSnapshot: MarketSnapshot = {
      quotes: [],
      crypto: [],
      fearGreed: null,
      macro: [],
      fred: [
        ...normalizeNyFedReferenceRates(
          { refRates: [{ effectiveDate: '2026-12-15', type: 'EFFR', percentRate: 4.14 }] },
          FIXED_NOW,
        ),
        ...metrics,
      ],
      updatedAt: FIXED_NOW,
    };
    const health = evaluateMacroHealth(keylessSnapshot, [], FIXED_NOW);
    expect(health.us).not.toBeNull();
    expect(health.us?.recessionProb12m).toBeDefined();
    expect(health.us?.recessionProb12m).toBeGreaterThan(0);

    const compass = evaluateInvestmentCompass(keylessSnapshot, [], FIXED_NOW, health);
    expect(compass).not.toBeNull();
    expect(compass?.recessionProb12m).toBe(health.us?.recessionProb12m);
    expect(compass?.signals.some((s) => s.id === 'nyfed-prob')).toBe(true);
  });

  it('fetches previous month Treasury XML early in the month and wires keyless fallback + partial FRED backfill', async () => {
    const earlyDecNow = Date.parse('2026-12-02T12:00:00Z');
    const requestedUrls: string[] = [];

    vi.stubEnv('FRED_API_KEY', '');
    vi.stubGlobal(
      'fetch',
      vi.fn(async (url: string | URL | Request) => {
        const u = String(url);
        requestedUrls.push(u);
        if (u.includes('markets.newyorkfed.org/api/rates/all/latest.json')) {
          return new Response(
            JSON.stringify({
              refRates: [
                { effectiveDate: '2026-12-01', type: 'EFFR', percentRate: 4.14 },
                { effectiveDate: '2026-12-01', type: 'SOFR', percentRate: 4.2 },
              ],
            }),
          );
        }
        if (u.includes('reverserepo/propositions/search.json')) {
          return new Response(
            JSON.stringify({
              repo: {
                operations: [
                  { operationDate: '2026-12-01', operationType: 'Reverse Repo', totalAmtAccepted: 5_000_000_000 },
                ],
              },
            }),
          );
        }
        if (u.includes('operating_cash_balance')) {
          return new Response(
            JSON.stringify({
              data: [
                {
                  record_date: '2026-12-01',
                  account_type: 'Treasury General Account (TGA) Opening Balance',
                  close_today_bal: 'null',
                  open_today_bal: '812000',
                },
              ],
            }),
          );
        }
        if (u.includes('field_tdr_date_value_month=202612')) {
          return new Response(`<?xml version="1.0" encoding="utf-8"?>
            <feed xmlns:m="http://schemas.microsoft.com/ado/2007/08/dataservices/metadata" xmlns:d="http://schemas.microsoft.com/ado/2007/08/dataservices">
              <entry><content><m:properties>
                <d:NEW_DATE>2026-12-01T00:00:00</d:NEW_DATE>
                <d:BC_3MONTH>4.40</d:BC_3MONTH>
                <d:BC_2YEAR>4.70</d:BC_2YEAR>
                <d:BC_10YEAR>4.88</d:BC_10YEAR>
              </m:properties></content></entry>
            </feed>`);
        }
        if (u.includes('field_tdr_date_value_month=202611')) {
          return new Response(`<?xml version="1.0" encoding="utf-8"?>
            <feed xmlns:m="http://schemas.microsoft.com/ado/2007/08/dataservices/metadata" xmlns:d="http://schemas.microsoft.com/ado/2007/08/dataservices">
              <entry><content><m:properties>
                <d:NEW_DATE>2026-11-30T00:00:00</d:NEW_DATE>
                <d:BC_3MONTH>4.38</d:BC_3MONTH>
                <d:BC_2YEAR>4.68</d:BC_2YEAR>
                <d:BC_10YEAR>4.84</d:BC_10YEAR>
              </m:properties></content></entry>
            </feed>`);
        }
        return new Response('unavailable', { status: 404 });
      }),
    );

    const keylessMetrics = await fetchFredMacroMetrics(earlyDecNow);
    expect(requestedUrls.some((u) => u.includes('field_tdr_date_value_month=202612'))).toBe(true);
    expect(requestedUrls.some((u) => u.includes('field_tdr_date_value_month=202611'))).toBe(true);
    expect(keylessMetrics.map((m) => m.id)).toEqual(
      expect.arrayContaining([
        'FEDFUNDS',
        'SOFR',
        'RRPONTSYD',
        'WTREGEN',
        'DGS10',
        'DGS2',
        'T10Y2Y',
        'GS10',
        'TB3MS',
        'T10Y3M',
      ]),
    );
    expect(keylessMetrics.find((m) => m.id === 'DGS10')?.sparkline).toEqual([4.84, 4.88]);

    // Partial FRED backfill when FRED_API_KEY is set and FRED fails on WTREGEN while succeeding on FEDFUNDS
    vi.stubEnv('FRED_API_KEY', 'test-fred-key');
    vi.stubGlobal(
      'fetch',
      vi.fn(async (url: string | URL | Request) => {
        const u = String(url);
        if (u.includes('api.stlouisfed.org/fred/series/observations') && u.includes('series_id=FEDFUNDS')) {
          return new Response(
            JSON.stringify({ observations: [{ date: '2026-11-01', value: '4.12' }] }),
          );
        }
        if (u.includes('operating_cash_balance')) {
          return new Response(
            JSON.stringify({
              data: [
                {
                  record_date: '2026-12-01',
                  account_type: 'Treasury General Account (TGA) Opening Balance',
                  close_today_bal: 'null',
                  open_today_bal: '812000',
                },
              ],
            }),
          );
        }
        return new Response('unavailable', { status: 404 });
      }),
    );

    const backfilled = await fetchFredMacroMetrics(earlyDecNow);
    expect(backfilled.find((m) => m.id === 'FEDFUNDS')).toMatchObject({
      value: 4.12,
      source: 'FRED',
    });
    expect(backfilled.find((m) => m.id === 'WTREGEN')).toMatchObject({
      value: 812000,
      source: 'US Treasury',
    });

    // Returns [] cleanly on 404 with zero retries
    let calls404 = 0;
    vi.stubGlobal(
      'fetch',
      vi.fn(async () => {
        calls404 += 1;
        return new Response('not found', { status: 404 });
      }),
    );
    expect(await fetchKeylessUsMacroFallback(earlyDecNow)).toEqual([]);
    expect(calls404).toBe(4);
  });

  it('parses BIS SDMX global central bank policy rates, retains across partial refreshes, and renders comparison bar in MacroHealthSection', async () => {
    const rates = normalizeBisCentralBankPolicyRates(SAMPLE_BIS_SDMX, FIXED_NOW);
    expect(rates.map((r) => r.code)).toEqual(['US', 'XM', 'CN', 'JP', 'GB']);
    expect(rates.find((r) => r.code === 'US')).toMatchObject({
      bank: 'Fed',
      ratePct: 4.13,
      changeBps: 0,
      date: '2026-12-15',
      source: 'BIS',
    });
    expect(rates.find((r) => r.code === 'XM')).toMatchObject({
      bank: 'ECB',
      ratePct: 2.75,
      changeBps: -25,
    });
    expect(rates.find((r) => r.code === 'JP')).toMatchObject({
      bank: 'BoJ',
      ratePct: 0.5,
      changeBps: 25,
    });

    // Retention across partial refresh in fetchMarketsAndCrypto
    vi.stubEnv('FRED_API_KEY', '');
    vi.stubGlobal(
      'fetch',
      vi.fn(async (url: string | URL | Request) => {
        const u = String(url);
        if (u.includes('api.coingecko.com')) {
          return new Response(
            JSON.stringify([{ id: 'bitcoin', symbol: 'btc', current_price: 100_000 }]),
          );
        }
        return new Response('unavailable', { status: 404 });
      }),
    );

    const previous: MarketSnapshot = {
      quotes: [],
      crypto: [],
      fearGreed: null,
      macro: [],
      centralBankRates: rates,
      updatedAt: FIXED_NOW - 3_600_000,
    };
    // Retention lasts 7 days, so pin the clock next to the fixture dates.
    const clock = vi.spyOn(Date, 'now').mockReturnValue(FIXED_NOW);
    const refreshed = await fetchMarketsAndCrypto(previous);
    clock.mockRestore();
    expect(refreshed.centralBankRates).toHaveLength(5);
    expect(refreshed.centralBankRates?.every((r) => r.retained === true)).toBe(true);

    // 404 on fetchBisCentralBankPolicyRates returns [] with zero retries
    expect(await fetchBisCentralBankPolicyRates(FIXED_NOW)).toEqual([]);

    // UI render in MacroHealthSection comparing Fed, ECB, PBoC, BoJ, BoE alongside Vietnam SBV/Interbank
    const html = renderToStaticMarkup(
      createElement(MacroHealthSection, {
        activeMacroReport: {
          id: 'VN',
          title: 'Việt Nam',
          subtitle: 'Vĩ mô VN',
          compositeScore: 68,
          regimeLabel: 'HẠ CÁNH MỀM',
          regimeSummary: 'Ổn định',
          pillars: [],
          warningFlags: [],
        },
        macroHealth: { vn: null, us: null },
        setMacroRegion: vi.fn(),
        centralBankRates: rates,
        vnMacroPulse: {
          sbvPolicyRatePct: 4.5,
          interbankRatePct: 5.12,
          updatedAt: FIXED_NOW,
        },
      }),
    );

    expect(html).toContain('Lãi suất Điều hành NHTW Lớn');
    expect(html).toContain('Fed');
    expect(html).toContain('ECB');
    expect(html).toContain('PBoC');
    expect(html).toContain('BoJ');
    expect(html).toContain('BoE');
    expect(html).toContain('NHNN');
    expect(html).toContain('4.50%');
    expect(html).toContain('5.12%');
    expect(html).not.toMatch(/🇻🇳|🇺🇸|🇪🇺|🇨🇳|🇯🇵|🇬🇧/);
  });

  it('fetches and normalizes official FRED release calendar dates and renders Lịch FRED/BLS without Ước tính badge', async () => {
    const releasePayload = {
      release_dates: [
        { release_id: 10, release_name: 'Consumer Price Index', date: '2027-01-13' },
        { release_id: 10, release_name: 'Consumer Price Index', date: '2026-12-18' },
        { release_id: 54, release_name: 'Personal Income and Outlays', date: '2026-12-20' },
        { release_id: 50, release_name: 'Employment Situation', date: '2027-01-08' },
        { release_id: 53, release_name: 'Gross Domestic Product', date: '2026-12-23' },
        { release_id: 999, release_name: 'Other Release', date: '2026-12-19' },
      ],
    };

    const confirmed = normalizeFredReleaseDates(releasePayload, '2026-12-17');
    expect(confirmed).toEqual({
      'us-cpi': '2026-12-18',
      'us-pce': '2026-12-20',
      'us-nfp': '2027-01-08',
      'us-gdp': '2026-12-23',
    });

    vi.stubEnv('FRED_API_KEY', 'test-fred-key');
    vi.stubGlobal(
      'fetch',
      vi.fn(async (url: string | URL | Request) => {
        if (String(url).includes('/fred/releases/dates')) {
          return new Response(JSON.stringify(releasePayload));
        }
        return new Response('not found', { status: 404 });
      }),
    );
    expect(await fetchFredReleaseDates(FIXED_NOW)).toEqual(confirmed);

    const events = buildUpcomingCatalysts(FIXED_NOW, undefined, confirmed);
    const cpiEv = events.find((e) => e.id === 'us-cpi');
    const pceEv = events.find((e) => e.id === 'us-pce');
    const gdpEv = events.find((e) => e.id === 'us-gdp');
    const nfpEv = events.find((e) => e.id === 'us-nfp');

    expect(cpiEv).toMatchObject({ dateIso: '2026-12-18', estimated: false });
    expect(pceEv).toMatchObject({ dateIso: '2026-12-20', estimated: false });
    expect(gdpEv).toMatchObject({ dateIso: '2026-12-23', estimated: false });
    expect(nfpEv).toMatchObject({ dateIso: '2027-01-08', estimated: false });

    const html = renderToStaticMarkup(
      createElement(CatalystCalendarSection, {
        catalystCalendar: buildMarketCatalystCalendar(FIXED_NOW, undefined, confirmed),
      }),
    );
    expect(html).toContain('Lịch FRED/BLS');
    expect(html).toContain('18/12 · Lịch FRED/BLS');
    expect(html).toContain('20/12 · Lịch FRED/BLS');
    expect(html).toContain('23/12 · Lịch FRED/BLS');
    expect(html).toContain('08/01 · Lịch FRED/BLS');
    expect(html).not.toContain('20/12 · Ước tính');
    expect(html).not.toContain('23/12 · Ước tính');
    expect(html).not.toContain('08/01 · Ước tính');
    const doc = new DOMParser().parseFromString(html, 'text/html');
    const rows = [...doc.querySelectorAll('.space-y-1\\.5 > div')];
    const cpiRow = rows.find((el) => el.textContent?.includes('Công bố Lạm phát CPI Mỹ (BLS)'));
    expect(cpiRow?.textContent).toContain('18/12 · Lịch FRED/BLS');
    expect(cpiRow?.textContent).not.toContain('Ước tính');
  });
});
