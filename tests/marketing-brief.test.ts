import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { createApp } from '../server/app';
import { CollectorScheduler } from '../server/cache/scheduler';
import { SnapshotStore } from '../server/cache/snapshot-store';
import { buildMarketingBrief } from '../server/lib/marketing-brief';

const tech = (id: string, extra: object = {}) => ({
  id,
  title: id,
  source: 's',
  subCategory: 'cyber',
  publishedAt: 1,
  url: 'https://a.vn/' + id,
  ...extra,
});
const snap = (items: object[]) => ({ items, infraStatus: [], activeSourceCount: 1, updatedAt: 1 }) as never;

describe('buildMarketingBrief', () => {
  it('mỗi nhóm lấy tối đa 25 tin mới nhất', () => {
    const out = buildMarketingBrief(snap(Array.from({ length: 30 }, (_, i) => tech(`c${i}`, { publishedAt: i }))), null, null);
    expect(out).toHaveLength(25);
    expect(out[0].id).toBe('c29');
  });

  it('gom microsoft và ai, bỏ nhóm khác', () => {
    const out = buildMarketingBrief(
      snap([tech('m', { subCategory: 'microsoft' }), tech('a', { subCategory: 'ai' }), tech('g', { subCategory: 'github_release' })]),
      null,
      null,
    );
    expect(out.map((i) => i.bucket)).toEqual(['microsoft', 'microsoft']);
  });

  it('bỏ tin không có địa chỉ http', () => {
    expect(
      buildMarketingBrief(snap([tech('x', { url: '' }), tech('y', { url: 'javascript:alert(1)' }), tech('z', { url: undefined })]), null, null),
    ).toEqual([]);
  });

  it('ghi số liệu CVE, EPSS, MITRE và ưu tiên titleVi vào summaryFacts', () => {
    const [item] = buildMarketingBrief(
      snap([
        tech('c', {
          titleVi: 'Lỗ hổng nghiêm trọng',
          severity: 'critical',
          cveId: 'CVE-2026-1',
          cvssScore: 9.8,
          epssPercent: 91.2,
          mitreTtps: [{ id: 'T1190', name: 'Exploit Public App' }],
        }),
      ]),
      null,
      null,
    );
    expect(item.title).toBe('Lỗ hổng nghiêm trọng');
    expect(item.summaryFacts).toEqual(['critical', 'CVE-2026-1', 'CVSS 9.8', 'EPSS 91.2%', 'T1190 Exploit Public App']);
  });

  it('ánh xạ đầy đủ nhóm microsoft, policy và hpt', () => {
    const out = buildMarketingBrief(
      snap([tech('m1', { subCategory: 'microsoft', msPillar: 'ai_copilot', msTopic: 'product_news' })]),
      {
        items: [
          {
            id: 'p1',
            title: 'Nghị định dữ liệu',
            docCode: '13/2026/NĐ-CP',
            docType: 'nghi_dinh',
            typeBadge: 'NĐ',
            sector: 'CNTT',
            source: 'Chính phủ',
            issuingBody: 'Chính phủ',
            effectiveDate: '2026-07-01',
            pillarResolution: '57',
            publishedAt: 10,
            url: 'https://chinhphu.vn/p1',
            highlights: ['Bảo vệ dữ liệu cốt lõi'],
          },
        ],
        activeSourceCount: 1,
        aiSummaryEnabled: false,
        updatedAt: 10,
      },
      {
        stock: null,
        items: [
          {
            id: 'h1',
            title: 'HPT triển khai HSOC',
            category: 'it_press_partner',
            badge: 'Báo CNTT',
            source: 'ICTNews',
            publishedAt: 20,
            url: 'https://ictnews.vn/h1',
            sentiment: 'positive',
            aiSummary: 'Mở rộng giám sát ATTT 24/7',
          },
        ],
        sourceCount: 1,
        aiSentimentEnabled: true,
        updatedAt: 20,
      },
    );
    expect(out.find((x) => x.id === 'm1')?.summaryFacts).toEqual(['ai_copilot', 'product_news']);
    expect(out.find((x) => x.id === 'p1')?.summaryFacts).toEqual([
      '13/2026/NĐ-CP',
      'Chính phủ',
      'Hiệu lực: 2026-07-01',
      'Nghị quyết 57',
      'Bảo vệ dữ liệu cốt lõi',
    ]);
    expect(out.find((x) => x.id === 'h1')?.summaryFacts).toEqual(['Báo CNTT', 'Mở rộng giám sát ATTT 24/7']);
  });

  it('chưa có dữ liệu thì trả danh sách rỗng', () => {
    expect(buildMarketingBrief(null, null, null)).toEqual([]);
  });

  it('GET /api/marketing-brief trên store rỗng trả 200 và { items: [] }', async () => {
    const cacheDir = await mkdtemp(join(tmpdir(), 'wm-brief-test-'));
    const store = new SnapshotStore(cacheDir);
    const scheduler = new CollectorScheduler(store);
    try {
      const app = createApp(scheduler);
      const res = await app.request('http://localhost:8787/api/marketing-brief');
      expect(res.status).toBe(200);
      expect(await res.json()).toEqual({ items: [] });
    } finally {
      scheduler.stopAll();
      await rm(cacheDir, { recursive: true, force: true });
    }
  });
});
