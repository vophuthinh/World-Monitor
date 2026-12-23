// @vitest-environment jsdom
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { createApp } from '../server/app';
import { CollectorScheduler } from '../server/cache/scheduler';
import { SnapshotStore } from '../server/cache/snapshot-store';
import {
  analyzePolicyClauseImpact,
  buildDeterministicClauseImpact,
  clearClauseImpactCacheForTest,
} from '../server/collectors/legal/clause-impact';
import PolicyLegalTab from '../client/src/components/right-panel/PolicyLegalTab';
import type { PolicyLegalItem, PolicyLegalSnapshot } from '../shared/types';

let container: HTMLDivElement;
let root: Root;

beforeEach(() => {
  Object.assign(globalThis, { IS_REACT_ACT_ENVIRONMENT: true });
  clearClauseImpactCacheForTest();
  container = document.createElement('div');
  document.body.appendChild(container);
  root = createRoot(container);
});

afterEach(async () => {
  await act(async () => root.unmount());
  container.remove();
  vi.unstubAllGlobals();
});

const SAMPLE_POLICY_ITEMS: PolicyLegalItem[] = [
  {
    id: 'parent-nd53',
    title: 'Nghị định 53/2022/NĐ-CP quy định chi tiết một số điều của Luật An ninh mạng',
    docCode: '53/2022/NĐ-CP',
    docType: 'nghi_dinh',
    typeBadge: 'NGHỊ ĐỊNH',
    sector: 'An toàn thông tin & Dữ liệu',
    source: 'Hệ thống Văn bản Chính phủ',
    effectiveDate: '01/10/2022',
    effectiveStatus: 'active',
    publishedAt: Date.UTC(2022, 7, 15),
    url: 'https://vanban.chinhphu.vn/?pageid=27160&docid=206365',
    highlights: [],
  },
  {
    id: 'new-amend-nd',
    title:
      'Nghị định 168/2026/NĐ-CP sửa đổi, bổ sung Điều 26 Nghị định 53/2022/NĐ-CP về lưu trữ dữ liệu và định danh hệ thống thông tin ngân hàng',
    docCode: '168/2026/NĐ-CP',
    docType: 'nghi_dinh',
    typeBadge: 'NGHỊ ĐỊNH',
    sector: 'Chuyển đổi số & Ngân hàng',
    source: 'Hệ thống Văn bản Chính phủ',
    issuingBody: 'Chính phủ',
    issuedDate: '15/12/2026',
    effectiveDate: '01/02/2027',
    effectiveStatus: 'upcoming',
    isEffectiveWatch: true,
    pillarResolution: '57',
    legalRelations: [
      {
        kind: 'amends',
        label: 'Sửa đổi, bổ sung',
        targetCode: '53/2022/NĐ-CP',
        clauseRef: 'Điều 26',
      },
    ],
    publishedAt: Date.UTC(2026, 11, 15),
    url: 'https://vanban.chinhphu.vn/?pageid=27160&docid=999168',
    highlights: [],
  },
];

describe('Task 5 (Pillar 4.3): Legal Amendment Comparison & Compliance Checklist Assistant', () => {
  it('resolves parent documents, clause scope, affected tickers, and dated checklist deterministically when keyless', async () => {
    const now = Date.UTC(2026, 11, 18, 7, 0, 0);
    const det = buildDeterministicClauseImpact(SAMPLE_POLICY_ITEMS[1]!, SAMPLE_POLICY_ITEMS, now);

    expect(det.docCode).toBe('168/2026/NĐ-CP');
    expect(det.daysUntilEffective).toBe(45);
    expect(det.parentDocs).toHaveLength(1);
    expect(det.parentDocs[0]!.code).toBe('53/2022/NĐ-CP');
    expect(det.parentDocs[0]!.clauseRef).toBe('Điều 26');
    expect(det.parentDocs[0]!.matchedTitle).toContain('Luật An ninh mạng');

    expect(det.coreChanges.length).toBeGreaterThanOrEqual(1);
    expect(det.coreChanges[0]!.scope).toContain('53/2022/NĐ-CP');
    expect(det.coreChanges[0]!.scope).toContain('Điều 26');

    expect(det.affectedTickers).toContain('FPT');
    expect(det.affectedTickers).toContain('HPT');
    expect(det.affectedTickers).toContain('VCB');

    expect(det.complianceChecklist.length).toBeGreaterThanOrEqual(3);
    expect(det.complianceChecklist.some((c) => c.deadlineLabel.includes('01/02/2027'))).toBe(true);

    // Keyless fallback in analyzePolicyClauseImpact succeeds without throwing
    const prevGroq = process.env.GROQ_API_KEY;
    const prevGem = process.env.GEMINI_API_KEY;
    delete process.env.GROQ_API_KEY;
    delete process.env.GEMINI_API_KEY;
    try {
      const analyzed = await analyzePolicyClauseImpact(
        SAMPLE_POLICY_ITEMS[1]!,
        SAMPLE_POLICY_ITEMS,
        now,
      );
      expect(analyzed.provider).toBe('deterministic');
      expect(analyzed.complianceChecklist.length).toBeGreaterThanOrEqual(3);
    } finally {
      if (prevGroq !== undefined) process.env.GROQ_API_KEY = prevGroq;
      if (prevGem !== undefined) process.env.GEMINI_API_KEY = prevGem;
    }
  });

  it('renders 1-click amendment comparison & compliance checklist drawer in PolicyLegalTab with clickable stock chips', async () => {
    const now = Date.UTC(2026, 11, 18, 7, 0, 0);
    const det = buildDeterministicClauseImpact(SAMPLE_POLICY_ITEMS[1]!, SAMPLE_POLICY_ITEMS, now);
    const openedStocks: string[] = [];

    vi.stubGlobal(
      'fetch',
      vi.fn(async (input: RequestInfo | URL) => {
        const url = String(input);
        if (url.includes('/api/policy-clause-impact')) {
          return new Response(JSON.stringify(det), {
            status: 200,
            headers: { 'Content-Type': 'application/json' },
          });
        }
        return new Response(JSON.stringify({ matches: [] }), { status: 200 });
      }),
    );

    const snapshot: PolicyLegalSnapshot = {
      items: SAMPLE_POLICY_ITEMS,
      activeSourceCount: 6,
      aiSummaryEnabled: false,
      updatedAt: now,
    };

    await act(async () => {
      root.render(
        <PolicyLegalTab
          policyLegal={snapshot}
          onOpenStockChart={(sym) => openedStocks.push(sym)}
        />,
      );
    });

    const impactBtns = Array.from(container.querySelectorAll('button')).filter((b) =>
      b.textContent?.includes('Đối chiếu sửa đổi & Checklist'),
    );
    expect(impactBtns.length).toBeGreaterThanOrEqual(1);

    await act(async () => {
      impactBtns[0]!.click();
    });

    expect(container.textContent).toContain('ĐIỂM THAY ĐỔI CỐT LÕI');
    expect(container.textContent).toContain('CHECKLIST TUÂN THỦ');
    expect(container.textContent).toContain('Điều 26');

    const checkboxes = container.querySelectorAll<HTMLInputElement>('input[type="checkbox"]');
    expect(checkboxes.length).toBeGreaterThanOrEqual(3);
    await act(async () => {
      checkboxes[0]!.click();
    });
    expect(checkboxes[0]!.checked).toBe(true);

    const vcbChip = Array.from(container.querySelectorAll('button')).find(
      (b) => b.textContent?.trim() === 'VCB',
    );
    expect(vcbChip).toBeDefined();
    await act(async () => {
      vcbChip!.click();
    });
    expect(openedStocks).toContain('VCB');
  });

  it('validates POST /api/policy-clause-impact and GET /api/vn-stock-intel through createApp security guards', async () => {
    const dir = mkdtempSync(join(tmpdir(), 'wm-clause-route-'));
    const store = new SnapshotStore(dir);
    const scheduler = new CollectorScheduler(store);
    const prevGroq = process.env.GROQ_API_KEY;
    const prevGem = process.env.GEMINI_API_KEY;
    delete process.env.GROQ_API_KEY;
    delete process.env.GEMINI_API_KEY;
    try {
      store.set(
        'policy-legal',
        {
          items: SAMPLE_POLICY_ITEMS,
          activeSourceCount: 6,
          aiSummaryEnabled: false,
          updatedAt: Date.now(),
        } satisfies PolicyLegalSnapshot,
        3_600_000,
        SAMPLE_POLICY_ITEMS.length,
      );

      const app = createApp(scheduler);

      const badStock = await app.request('http://localhost:8787/api/vn-stock-intel?symbol=VN30F1M');
      expect(badStock.status).toBe(400);

      const missingId = await app.request('http://localhost:8787/api/policy-clause-impact', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({}),
      });
      expect(missingId.status).toBe(400);

      const notFound = await app.request('http://localhost:8787/api/policy-clause-impact', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ id: 'unknown-doc' }),
      });
      expect(notFound.status).toBe(404);

      const okRes = await app.request('http://localhost:8787/api/policy-clause-impact', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ id: 'new-amend-nd' }),
      });
      expect(okRes.status).toBe(200);
      const body = await okRes.json();
      expect(body.docCode).toBe('168/2026/NĐ-CP');
      expect(body.parentDocs[0].code).toBe('53/2022/NĐ-CP');
    } finally {
      if (prevGroq !== undefined) process.env.GROQ_API_KEY = prevGroq;
      if (prevGem !== undefined) process.env.GEMINI_API_KEY = prevGem;
      scheduler.stopAll();
      rmSync(dir, { recursive: true, force: true });
    }
  });
});
