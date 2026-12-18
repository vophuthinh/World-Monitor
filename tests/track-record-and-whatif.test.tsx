// @vitest-environment jsdom
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { ForecastVerificationLedger } from '../server/lib/forecast-ledger';
import { ForecastTrackRecordSection } from '../client/src/components/right-panel/ForecastTrackRecordSection';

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

describe('Task 1: ForecastVerificationLedger Track-Record & Calibration UI', () => {
  it('computes 5 calibration probability bins, recentEvaluated, and upcomingPending in getSummary()', () => {
    const dir = mkdtempSync(join(tmpdir(), 'wm-track-record-'));
    try {
      const ledger = new ForecastVerificationLedger(dir);
      const t0 = Date.UTC(2026, 11, 1, 0, 0, 0);

      ledger.recordForecast({
        domain: 'corridor_72h',
        targetKey: 'hormuz:2026-12-01',
        label: 'Gián đoạn hormuz 72h (2026-12-01)',
        kind: 'probability',
        issuedAt: t0,
        horizonAt: t0 + 72 * 3_600_000,
        predicted: 0.15,
        naiveBaseline: 0.2,
      });
      ledger.settleRecord('corridor_72h', 'hormuz:2026-12-01', 0, t0 + 80 * 3_600_000);

      ledger.recordForecast({
        domain: 'prediction_manifold',
        targetKey: 'manifold:agi-2027',
        label: 'OpenAI frontier benchmark pass before Q1',
        kind: 'probability',
        issuedAt: t0 + 3_600_000,
        horizonAt: t0 + 120 * 3_600_000,
        predicted: 0.75,
        naiveBaseline: 0.5,
      });
      ledger.settleRecord('prediction_manifold', 'manifold:agi-2027', 1, t0 + 130 * 3_600_000);

      ledger.recordForecast({
        domain: 'cyber_7d',
        targetKey: 'CVE-2026-9999',
        label: 'CVE-2026-9999 vào CISA KEV trong 7 ngày',
        kind: 'probability',
        issuedAt: t0 + 2 * 3_600_000,
        horizonAt: t0 + 7 * 86_400_000,
        predicted: 0.65,
        naiveBaseline: 0.1,
      });
      ledger.settleRecord('cyber_7d', 'CVE-2026-9999', 0, t0 + 8 * 86_400_000);

      ledger.recordForecast({
        domain: 'vn_market_5d',
        targetKey: 'VN-Index',
        label: 'VN-Index 5-Day Momentum vs Persistence',
        kind: 'continuous',
        issuedAt: t0,
        horizonAt: t0 + 5 * 86_400_000,
        predicted: 1280,
        naiveBaseline: 1265,
      });
      ledger.resolveByTarget('vn_market_5d', 'VN-Index', 1282, t0 + 6 * 86_400_000);

      ledger.recordForecast({
        domain: 'corridor_72h',
        targetKey: 'east-sea:2026-12-18',
        label: 'Gián đoạn east-sea 72h (2026-12-18)',
        kind: 'probability',
        issuedAt: t0 + 15 * 86_400_000,
        horizonAt: t0 + 18 * 86_400_000,
        predicted: 0.28,
        naiveBaseline: 0.2,
      });

      const summary = ledger.getSummary(t0 + 16 * 86_400_000);
      expect(summary.totalRecorded).toBe(5);
      expect(summary.totalEvaluated).toBe(4);
      expect(summary.calibrationBins).toHaveLength(5);

      const bin0_20 = summary.calibrationBins!.find((b) => b.minPct === 0)!;
      expect(bin0_20.count).toBe(1);
      expect(bin0_20.avgPredictedPct).toBeCloseTo(15, 1);
      expect(bin0_20.actualHitRatePct).toBeCloseTo(0, 1);

      const bin60_80 = summary.calibrationBins!.find((b) => b.minPct === 60)!;
      expect(bin60_80.count).toBe(2);
      expect(bin60_80.avgPredictedPct).toBeCloseTo(70, 1);
      expect(bin60_80.actualHitRatePct).toBeCloseTo(50, 1);

      expect(summary.recentEvaluated).toHaveLength(4);
      expect(summary.recentEvaluated![0]!.domain).toBe('cyber_7d');
      expect(summary.recentEvaluated![0]!.beatBaseline).toBe(false);

      const vniAudit = summary.recentEvaluated!.find((r) => r.domain === 'vn_market_5d')!;
      expect(vniAudit.modelError).toBeCloseTo(2, 2);
      expect(vniAudit.baselineError).toBeCloseTo(17, 2);
      expect(vniAudit.beatBaseline).toBe(true);

      expect(summary.upcomingPending).toHaveLength(1);
      expect(summary.upcomingPending![0]!.targetKey).toBe('east-sea:2026-12-18');
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });

  it('renders ForecastTrackRecordSection calibration SVG, domain leaderboard, and resolved/pending switcher', async () => {
    const dir = mkdtempSync(join(tmpdir(), 'wm-track-ui-'));
    try {
      const ledger = new ForecastVerificationLedger(dir);
      const t0 = Date.UTC(2026, 11, 10, 0, 0, 0);
      ledger.recordForecast({
        domain: 'corridor_72h',
        targetKey: 'hormuz:2026-12-10',
        label: 'Gián đoạn hormuz 72h (2026-12-10)',
        kind: 'probability',
        issuedAt: t0,
        horizonAt: t0 + 72 * 3_600_000,
        predicted: 0.22,
        naiveBaseline: 0.2,
      });
      ledger.settleRecord('corridor_72h', 'hormuz:2026-12-10', 0, t0 + 80 * 3_600_000);

      ledger.recordForecast({
        domain: 'cyber_7d',
        targetKey: 'CVE-2026-1111',
        label: 'CVE-2026-1111 vào CISA KEV trong 7 ngày',
        kind: 'probability',
        issuedAt: t0 + 86_400_000,
        horizonAt: t0 + 8 * 86_400_000,
        predicted: 0.42,
        naiveBaseline: 0.1,
      });

      const summary = ledger.getSummary(t0 + 4 * 86_400_000);
      await act(async () => {
        root.render(<ForecastTrackRecordSection verification={summary} />);
      });

      expect(container.textContent).toContain('BẢNG ĐIỂM HẬU KIỂM DỰ BÁO');
      const svg = container.querySelector('svg[aria-label*="Đường cong hiệu chuẩn xác suất"]');
      expect(svg).not.toBeNull();
      expect(container.textContent).toContain('Gián đoạn hormuz 72h (2026-12-10)');

      const pendingBtn = Array.from(container.querySelectorAll('button')).find((b) =>
        b.textContent?.includes('Chờ đối soát'),
      );
      expect(pendingBtn).toBeDefined();
      await act(async () => {
        pendingBtn!.click();
      });
      expect(container.textContent).toContain('CVE-2026-1111 vào CISA KEV trong 7 ngày');
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });
});
