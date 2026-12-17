import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import type { NewsItem, PolicyLegalItem } from '../shared/types';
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
  it('tách riêng cyber, ai (gồm cả github_release AI/CLI), microsoft (gồm cả github_release của Microsoft) và gom vn_tech/tech_infra/quantum + tin công nghệ sang nhóm tech', () => {
    const news: NewsItem[] = [
      {
        id: 'n-tech-1',
        title: 'Tin công nghệ mới',
        titleVi: 'Tin công nghệ mới VI',
        source: 'VnExpress',
        category: 'tech',
        publishedAt: 50,
        url: 'https://vnexpress.net/tech-1',
      },
      {
        id: 'n-tech-dup',
        title: 'Trùng URL với vn_tech',
        source: 'VnExpress',
        category: 'tech',
        publishedAt: 40,
        url: 'https://a.vn/vn1',
      },
      {
        id: 'n-world',
        title: 'Tin thế giới',
        source: 'Reuters',
        category: 'world',
        publishedAt: 60,
        url: 'https://reuters.com/w1',
      },
    ];
    const out = buildMarketingBrief(
      snap([
        tech('c1', { subCategory: 'cyber' }),
        tech('a1', { subCategory: 'ai', publishedAt: 10 }),
        tech('m1', { subCategory: 'microsoft', msPillar: 'ai_copilot', msTopic: 'product_news', publishedAt: 10 }),
        tech('vn1', { subCategory: 'vn_tech', publishedAt: 3 }),
        tech('inf1', { subCategory: 'tech_infra', publishedAt: 2 }),
        tech('q1', { subCategory: 'quantum', publishedAt: 4 }),
        tech('gh-ai', {
          subCategory: 'github_release',
          source: 'Release · Claude Code',
          url: 'https://github.com/anthropics/claude-code/releases/tag/v1.0.40',
          publishedAt: 5,
        }),
        tech('gh-ms', {
          subCategory: 'github_release',
          source: 'Release · MS Playwright',
          url: 'https://github.com/microsoft/playwright/releases/tag/v1.58.0',
          publishedAt: 5,
        }),
      ]),
      null,
      news,
    );

    expect(out.filter((i) => i.bucket === 'cyber').map((i) => i.id)).toEqual(['c1']);
    expect(out.filter((i) => i.bucket === 'ai').map((i) => i.id)).toEqual(['a1', 'gh-ai']);
    expect(out.filter((i) => i.bucket === 'microsoft').map((i) => i.id)).toEqual(['m1', 'gh-ms']);
    expect(out.find((i) => i.id === 'm1')?.summaryFacts).toEqual(['ai_copilot', 'product_news']);
    expect(out.filter((i) => i.bucket === 'tech').map((i) => i.id)).toEqual(['n-tech-1', 'q1', 'vn1', 'inf1']);
    expect(out.find((i) => i.id === 'q1')?.summaryFacts).toContain('Điện toán lượng tử');
    expect(out.find((i) => i.id === 'n-tech-1')?.title).toBe('Tin công nghệ mới VI');
  });

  it('lấy hết toàn bộ tin Pháp lý bên World Monitor (không cắt 25 tin) và giữ đủ thông tin văn bản', () => {
    const policyItems: PolicyLegalItem[] = Array.from({ length: 40 }, (_, i) => ({
      id: `p${i}`,
      title: `Nghị định ${i}`,
      docCode: `${i}/2026/NĐ-CP`,
      docType: 'nghi_dinh',
      typeBadge: 'Nghị định',
      sector: 'CNTT & Dữ liệu',
      source: 'Chính phủ',
      issuingBody: 'Chính phủ',
      effectiveDate: '01/07/2026',
      pillarResolution: '57',
      legalRelations: [{ kind: 'guides', label: 'Hướng dẫn', targetCode: 'Luật Dữ liệu' }],
      publishedAt: i + 1,
      url: `https://chinhphu.vn/p${i}`,
      highlights: ['Bảo vệ dữ liệu cốt lõi'],
    }));

    const out = buildMarketingBrief(null, {
      items: policyItems,
      activeSourceCount: 4,
      aiSummaryEnabled: false,
      updatedAt: 100,
    });

    const policyOut = out.filter((x) => x.bucket === 'policy');
    expect(policyOut).toHaveLength(40);
    expect(policyOut[0].id).toBe('p39');
    expect(policyOut[0].summaryFacts).toContain('39/2026/NĐ-CP');
    expect(policyOut[0].summaryFacts).toContain('Nghị định');
    expect(policyOut[0].summaryFacts).toContain('CNTT & Dữ liệu');
    expect(policyOut[0].summaryFacts).toContain('Hiệu lực: 01/07/2026');
    expect(policyOut[0].summaryFacts).toContain('Nghị quyết 57');
    expect(policyOut[0].summaryFacts).toContain('Hướng dẫn Luật Dữ liệu');
    expect(policyOut[0].summaryFacts).toContain('Bảo vệ dữ liệu cốt lõi');
  });

  it('bỏ tin không có địa chỉ http', () => {
    expect(
      buildMarketingBrief(snap([tech('x', { url: '' }), tech('y', { url: 'javascript:alert(1)' }), tech('z', { url: undefined })]), null),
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
    );
    expect(item.title).toBe('Lỗ hổng nghiêm trọng');
    expect(item.summaryFacts).toEqual(['critical', 'CVE-2026-1', 'CVSS 9.8', 'EPSS 91.2%', 'T1190 Exploit Public App']);
  });

  it('chưa có dữ liệu thì trả danh sách rỗng', () => {
    expect(buildMarketingBrief(null, null)).toEqual([]);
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
