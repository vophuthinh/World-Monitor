// @vitest-environment jsdom
import { act } from 'react';
import { createRoot } from 'react-dom/client';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { CommandPaletteModal } from '../client/src/components/CommandPaletteModal';
import { computeRsi14 } from '../client/src/components/right-panel/markets/InteractiveChartSection';
import { buildExecutiveBriefingMarkdown } from '../client/src/lib/briefing-export';
import { parseUrlViewHash, serializeUrlViewHash } from '../client/src/lib/url-state';
import { createApp } from '../server/app';
import { CollectorScheduler } from '../server/cache/scheduler';
import { SnapshotStore } from '../server/cache/snapshot-store';
import { isValidVnStockSymbol, normalizeDnseStockOhlc } from '../server/collectors/markets/vn-stock-chart';
import { buildGeodesicCircleRing, measureGeodesicPath } from '../shared/geodesic';
import type { MarketOhlcBar } from '../shared/types';

Object.assign(globalThis, { IS_REACT_ACT_ENVIRONMENT: true });

describe('Tactical, Market & Workflow Upgrades (#1, #4, #5, #6)', () => {
  afterEach(() => {
    vi.restoreAllMocks();
    vi.unstubAllGlobals();
  });

  it('#1 computes geodesic distance (nm/km), bearing, target-speed ETA & 200nm EEZ ring between Đà Nẵng and QĐ. Hoàng Sa', () => {
    const res = measureGeodesicPath([
      { lat: 16.0544, lon: 108.2022, label: 'Đà Nẵng', speedKt: 20 },
      { lat: 16.53, lon: 111.62, label: 'QĐ. Hoàng Sa' },
    ]);

    expect(res.totalNm).toBeGreaterThan(190);
    expect(res.totalNm).toBeLessThan(215);
    expect(res.totalKm).toBeGreaterThan(350);
    expect(res.lastCompassVi).toBe('Đ');
    expect(res.etas[0]).toMatchObject({
      id: 'live-target',
      speedLabel: '20 kn',
    });

    const eezRing = buildGeodesicCircleRing(16.53, 111.62, 200, 48);
    expect(eezRing).toHaveLength(49);
    expect(eezRing[0]).toEqual(eezRing[48]);

    // Antimeridian crossing (179.2°E + 200nm) must unwrap smoothly without ±360° jumps
    const datelineRing = buildGeodesicCircleRing(15, 179.2, 200, 48);
    for (let i = 1; i < datelineRing.length; i += 1) {
      expect(Math.abs(datelineRing[i][0] - datelineRing[i - 1][0])).toBeLessThan(30);
    }
  });

  it('#5 normalizes DNSE VN stock OHLCV bars (FPT/HPT), validates GET /api/vn-stock-chart, and computes Wilder RSI(14)', async () => {
    expect(isValidVnStockSymbol('fpt')).toBe(true);
    expect(isValidVnStockSymbol('HPT')).toBe(true);
    expect(isValidVnStockSymbol('BAD_SYMBOL!')).toBe(false);

    const series = normalizeDnseStockOhlc('HPT', {
      t: [1_764_000_000, 1_764_086_400, 1_764_172_800],
      o: [21.0, 21.5, 21.8],
      h: [21.6, 22.1, 22.4],
      l: [20.8, 21.2, 21.6],
      c: [21.5, 21.9, 22.2],
      v: [12000, 18500, 9400],
    });
    expect(series.symbol).toBe('HPT');
    expect(series.unit).toBe('nghìn ₫');
    expect(series.bars).toHaveLength(3);
    expect(series.bars.at(-1)?.close).toBe(22.2);

    const uptrendBars: MarketOhlcBar[] = Array.from({ length: 20 }, (_, i) => ({
      time: `2026-11-${String(i + 1).padStart(2, '0')}`,
      open: 40 + i * 0.8,
      high: 41 + i * 0.8,
      low: 39.8 + i * 0.8,
      close: 40.5 + i * 0.8,
    }));
    const rsi = computeRsi14(uptrendBars);
    expect(rsi).not.toBeNull();
    expect(rsi!).toBeGreaterThan(80);

    const app = createApp(new CollectorScheduler(new SnapshotStore('/tmp/wm-vn-stock-test')));
    expect((await app.request('/api/vn-stock-chart?symbol=!!')).status).toBe(400);
  });

  it('#6 covers URL deep-link, Briefing Export & CommandPaletteModal', async () => {
    // URL deep-link roundtrip
    const hash = serializeUrlViewHash({ tab: 'markets' });
    expect(parseUrlViewHash(hash)).toEqual({ tab: 'markets' });
    expect(serializeUrlViewHash({ tab: 'intel' })).toBe('');
    expect(parseUrlViewHash('#lat=10&lon=105&tab=bogus')).toEqual({});

    const inspectStockSpy = vi.fn();
    const scanIocSpy = vi.fn();
    const container = document.createElement('div');
    document.body.appendChild(container);
    const root = createRoot(container);

    try {
      await act(async () => {
        root.render(
          <div>
            <CommandPaletteModal
              open={true}
              onClose={vi.fn()}
              onSelectTab={vi.fn()}
              onCopyViewLink={vi.fn()}
              onExportMarkdown={vi.fn()}
              onPrintBriefing={vi.fn()}
              onScanIoc={scanIocSpy}
              onInspectVnStock={inspectStockSpy}
            />
          </div>,
        );
      });

      // Type "HPT" in CommandPaletteModal and press Enter -> dispatches onInspectVnStock('HPT')
      const cmdInput = container.querySelector('input[placeholder*="Gõ lệnh"]') as HTMLInputElement;
      const setter = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')!.set!;
      await act(async () => {
        setter.call(cmdInput, 'hpt');
        cmdInput.dispatchEvent(new Event('input', { bubbles: true }));
      });
      await act(async () => {
        cmdInput.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true }));
      });
      expect(inspectStockSpy).toHaveBeenCalledWith('HPT');

      const md = buildExecutiveBriefingMarkdown(null);
      expect(md).toContain('# BÁO CÁO TỔNG HỢP WORLD MONITOR');
      expect(md).toContain('## 2. Thị trường Tài chính');
    } finally {
      await act(async () => root.unmount());
      container.remove();
    }
  });
});
