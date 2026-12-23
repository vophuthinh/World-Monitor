// @vitest-environment jsdom
import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import {
  buildSbvFxBandSnapshot,
  parseHnxYieldCurveHtml,
  parseSbvCentralRateRss,
} from '../server/collectors/markets/vn-bond-fx-band';
import { buildVietnamMacroHealth } from '../shared/macro/vietnam';
import { VnYieldCurveAndSbvBandSection } from '../client/src/components/right-panel/markets/VnYieldCurveAndSbvBandSection';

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
});

const SAMPLE_HNX_HTML = `
<table>
  <tr>
    <th>Kỳ hạn còn lại</th>
    <th>Spot rate liên tục (%)</th>
    <th>Par yield (%)</th>
    <th>Spot rate theo năm (%)</th>
  </tr>
  <tr><td>1 năm</td><td>3,8429</td><td>3,9177</td><td>3,9177</td></tr>
  <tr><td>2 năm</td><td>3,9205</td><td>3,9968</td><td>3,9984</td></tr>
  <tr><td>3 năm</td><td>3,9939</td><td>4,0706</td><td>4,0747</td></tr>
  <tr><td>5 năm</td><td>4,1282</td><td>4,2029</td><td>4,2146</td></tr>
  <tr><td>7 năm</td><td>4,2463</td><td>4,3158</td><td>4,3378</td></tr>
  <tr><td>10 năm</td><td>4,3939</td><td>4,4515</td><td>4,4918</td></tr>
  <tr><td>15 năm</td><td>4,5645</td><td>4,6002</td><td>4,6703</td></tr>
  <tr><td>20 năm</td><td>4,6466</td><td>4,6703</td><td>4,7562</td></tr>
</table>
`;

describe('Task 3 (Pillar 4.2): Vietnam G-Bond Yield Curve & SBV ±5% FX Band', () => {
  it('parses HNX multi-tenor yield curve HTML and computes 10Y-2Y slope and US10Y spread', () => {
    const now = Date.UTC(2026, 11, 18, 7, 0, 0);
    const curve = parseHnxYieldCurveHtml(SAMPLE_HNX_HTML, now, 4.25);
    expect(curve).not.toBeNull();
    expect(curve!.tenors).toHaveLength(8);
    expect(curve!.y2Pct).toBeCloseTo(4.0, 2);
    expect(curve!.y5Pct).toBeCloseTo(4.2, 2);
    expect(curve!.y10Pct).toBeCloseTo(4.45, 2);
    expect(curve!.y15Pct).toBeCloseTo(4.6, 2);
    expect(curve!.slope10y2yBps).toBe(45);
    expect(curve!.vn10yMinusUs10yBps).toBe(20);
    expect(curve!.curveShape).toBe('normal');
  });

  it('parses SBV daily central rate from RSS and computes statutory ±5% ceiling distance & intervention posture', () => {
    const now = Date.UTC(2026, 11, 18, 7, 0, 0);
    const rss = `
      <rss><channel>
        <item>
          <title>Sáng 18/12: NHNN niêm yết tỷ giá trung tâm ở mức 25.725 đồng - Thời Báo Ngân Hàng</title>
          <pubDate>Fri, 18 Dec 2026 01:30:00 GMT</pubDate>
        </item>
        <item>
          <title>Tỷ giá USD hôm nay 17/12: Tỷ giá trung tâm tăng nhẹ lên 25.710 đồng/USD - VOV</title>
          <pubDate>Thu, 17 Dec 2026 01:30:00 GMT</pubDate>
        </item>
      </channel></rss>
    `;

    const parsed = parseSbvCentralRateRss(rss, now);
    expect(parsed).toBeDefined();
    expect(parsed!.centralRateVnd).toBe(25725);
    expect(parsed!.asOf).toBe('18/12/2026');

    const comfortable = buildSbvFxBandSnapshot({
      centralRateVnd: parsed!.centralRateVnd,
      asOf: parsed!.asOf,
      source: 'NHNN (RSS)',
      commercialSellVnd: 26230,
      marketUsdVnd: 25980,
      now,
    });
    expect(comfortable.ceilingVnd).toBe(27011); // floor(25725 * 1.05) = 27011.25 -> 27011
    expect(comfortable.floorVnd).toBe(24439); // ceil(25725 * 0.95) = 24438.75 -> 24439
    expect(comfortable.distanceToCeilingVnd).toBe(781);
    expect(comfortable.upperBandUtilizationPct).toBeCloseTo(39.3, 1);
    expect(comfortable.posture).toBe('comfortable');

    const strained = buildSbvFxBandSnapshot({
      centralRateVnd: 25725,
      asOf: '18/12/2026',
      source: 'NHNN (RSS)',
      commercialSellVnd: 26920,
      now,
    });
    expect(strained.distanceToCeilingVnd).toBe(91);
    expect(strained.upperBandUtilizationPct).toBeGreaterThan(90);
    expect(strained.posture).toBe('intervention_zone');
  });

  it('surfaces SBV ±5% band warning flag and yield curve slope inside buildVietnamMacroHealth', () => {
    const now = Date.UTC(2026, 11, 18, 7, 0, 0);
    const curve = parseHnxYieldCurveHtml(SAMPLE_HNX_HTML, now, 4.25)!;
    const band = buildSbvFxBandSnapshot({
      centralRateVnd: 25725,
      asOf: '18/12/2026',
      source: 'NHNN (RSS)',
      commercialSellVnd: 26930,
      now,
    });

    const report = buildVietnamMacroHealth(
      undefined,
      26850,
      undefined,
      {
        quarterlyGdpPct: 7.1,
        ytdAvgCpiPct: 3.6,
        ytdCpiMonths: 11,
        vcbSellUsdVnd: 26930,
        fieldMeta: {
          quarterlyGdpPct: { source: 'NSO', period: 'Q3/2026', fetchedAt: now },
          ytdAvgCpiPct: { source: 'NSO', period: '11T/2026', fetchedAt: now },
          vcbSellUsdVnd: { source: 'Vietcombank', period: '18/12/2026', fetchedAt: now },
        },
        updatedAt: now,
      },
      4.25,
      { vnYieldCurve: curve, vnSbvFxBand: band },
      now,
    );

    expect(report).not.toBeNull();
    const monetary = report!.pillars.find((p) => p.id === 'monetary')!;
    const vn10yMetric = monetary.metrics.find((m) => m.id === 'vn-10y');
    expect(vn10yMetric).toBeDefined();
    expect(vn10yMetric!.actual).toBeCloseTo(4.45, 2);
    expect(vn10yMetric!.trendLabel).toContain('2Y');

    expect(
      report!.warningFlags.some((f) => f.text.includes('trần biên độ +5% NHNN')),
    ).toBe(true);
  });

  it('renders VnYieldCurveAndSbvBandSection SVG curve, tenor cards, and SBV band meter', async () => {
    const now = Date.UTC(2026, 11, 18, 7, 0, 0);
    const curve = parseHnxYieldCurveHtml(SAMPLE_HNX_HTML, now, 4.25)!;
    const band = buildSbvFxBandSnapshot({
      centralRateVnd: 25725,
      asOf: '18/12/2026',
      source: 'NHNN (RSS)',
      commercialSellVnd: 26930,
      now,
    });

    await act(async () => {
      root.render(<VnYieldCurveAndSbvBandSection yieldCurve={curve} sbvBand={band} />);
    });

    expect(container.textContent).toContain('LÃI SUẤT TRÁI PHIẾU CHÍNH PHỦ');
    expect(container.textContent).toContain('TRẦN TỶ GIÁ TRUNG TÂM NHNN');
    expect(container.textContent).toContain('25.725');
    expect(container.textContent).toContain('27.011');
    const svg = container.querySelector('svg[aria-label*="Đường cong lợi suất trái phiếu Chính phủ Việt Nam"]');
    expect(svg).not.toBeNull();
  });
});
