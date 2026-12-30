import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, describe, expect, it, vi } from 'vitest';
import type { MacroImpactTag, NewsItem, StoryLifecyclePhase, VnSectorId } from '../shared/types';
import {
  VN_TICKER_SECTOR_MAP,
  classifyHeadlineSignals,
  extractVnTickers,
} from '../shared/vn-ticker-tags';
import {
  clusterSameEvent,
  deduplicateNewsItems,
  mergeCorroboratedNewsItem,
} from '../server/collectors/news/dedup';
import { resetGroqUsage } from '../server/lib/groq-budget';
import {
  judgeTitles,
  parseStructuredVerdicts,
  parseVerdictIndices,
} from '../server/lib/news-relevance';
import {
  loadVerdicts,
  rememberVerdict,
  saveVerdicts,
  verdictFor,
  verdictMetaFor,
} from '../server/lib/news-verdicts';

const tempDirs: string[] = [];

afterEach(() => {
  vi.unstubAllGlobals();
  vi.unstubAllEnvs();
  resetGroqUsage();
  for (const dir of tempDirs.splice(0)) {
    rmSync(dir, { recursive: true, force: true });
  }
});

describe('Task 1A · 120+ VN Ticker/Sector Tagger & Bilingual Sentiment/Macro Lexicon', () => {
  it('maps 120+ HOSE/HNX/UPCoM tickers across all 11 canonical VN sectors', () => {
    const tickers = Object.keys(VN_TICKER_SECTOR_MAP);
    expect(tickers.length).toBeGreaterThanOrEqual(120);

    const allSectors: VnSectorId[] = [
      'banking',
      'securities',
      'real_estate',
      'industrial_parks',
      'steel_materials',
      'oil_gas',
      'power_utilities',
      'ports_logistics',
      'tech_telecom',
      'retail_consumer',
      'export_agri',
    ];
    const coveredSectors = new Set(Object.values(VN_TICKER_SECTOR_MAP));
    for (const sector of allSectors) {
      expect(coveredSectors.has(sector)).toBe(true);
    }

    const expectedPairs: Array<[string, VnSectorId]> = [
      ['FPT', 'tech_telecom'],
      ['HPT', 'tech_telecom'],
      ['CMG', 'tech_telecom'],
      ['ELC', 'tech_telecom'],
      ['VGI', 'tech_telecom'],
      ['CTR', 'tech_telecom'],
      ['FOX', 'tech_telecom'],
      ['VCB', 'banking'],
      ['BID', 'banking'],
      ['TCB', 'banking'],
      ['LPB', 'banking'],
      ['NAB', 'banking'],
      ['SSI', 'securities'],
      ['VND', 'securities'],
      ['VCI', 'securities'],
      ['HCM', 'securities'],
      ['FTS', 'securities'],
      ['VIC', 'real_estate'],
      ['KDH', 'real_estate'],
      ['DXG', 'real_estate'],
      ['CEO', 'real_estate'],
      ['HHV', 'real_estate'],
      ['BCM', 'industrial_parks'],
      ['KBC', 'industrial_parks'],
      ['IDC', 'industrial_parks'],
      ['SZC', 'industrial_parks'],
      ['GVR', 'industrial_parks'],
      ['HPG', 'steel_materials'],
      ['HSG', 'steel_materials'],
      ['NKG', 'steel_materials'],
      ['VCS', 'steel_materials'],
      ['GAS', 'oil_gas'],
      ['BSR', 'oil_gas'],
      ['PVS', 'oil_gas'],
      ['DGC', 'oil_gas'],
      ['DCM', 'oil_gas'],
      ['POW', 'power_utilities'],
      ['REE', 'power_utilities'],
      ['PC1', 'power_utilities'],
      ['BWE', 'power_utilities'],
      ['GMD', 'ports_logistics'],
      ['HAH', 'ports_logistics'],
      ['VSC', 'ports_logistics'],
      ['ACV', 'ports_logistics'],
      ['MVN', 'ports_logistics'],
      ['MWG', 'retail_consumer'],
      ['FRT', 'retail_consumer'],
      ['MCH', 'retail_consumer'],
      ['VHC', 'export_agri'],
      ['ANV', 'export_agri'],
      ['MPC', 'export_agri'],
      ['DBC', 'export_agri'],
      ['LTG', 'export_agri'],
    ];

    for (const [ticker, sector] of expectedPairs) {
      expect(VN_TICKER_SECTOR_MAP[ticker]).toBe(sector);
    }
  });

  it('extracts HPT, disambiguates multi-word brand prefixes, and avoids THPT/currency/title false positives', () => {
    expect(extractVnTickers('Công nghệ Tin học HPT mở rộng dịch vụ giám sát an ninh mạng HSOC')).toEqual(['HPT']);
    expect(extractVnTickers('Cảnh báo tên miền giả mạo hpt.vn và biến động cổ phiếu HPT (UPCoM: HPT)')).toEqual(['HPT']);
    expect(extractVnTickers('Thông báo mã HPT chốt quyền trả cổ tức')).toEqual(['HPT']);
    expect(extractVnTickers('Trường THPT chuyên Hà Nội - Amsterdam tuyển sinh lớp 10')).toEqual([]);

    expect(extractVnTickers('FPT Retail mở rộng chuỗi Long Châu, FPT Telecom chia cổ tức')).toEqual(['FRT', 'FOX']);
    expect(extractVnTickers('Masan Consumer trả cổ tức tiền mặt cao kỷ lục')).toEqual(['MCH']);
    expect(extractVnTickers('VNDirect và Vietcap dẫn đầu thị phần môi giới, cổ phiếu VND tăng trần')).toEqual([
      'VND',
      'VCI',
    ]);
    expect(extractVnTickers('Lọc hóa dầu Bình Sơn vận hành Nhà máy Dung Quất vượt 110% công suất')).toEqual(['BSR']);
    expect(extractVnTickers('Gemadept, Viconship và Hải An hưởng lợi giá cước tàu container')).toEqual([
      'GMD',
      'VSC',
      'HAH',
    ]);
    expect(extractVnTickers('Giá tính bằng đồng (VND), vị giám đốc điều hành (CEO) phát biểu tại TP.HCM')).toEqual([]);
    expect(extractVnTickers('Tập đoàn CEO phát hành thêm, cổ phiếu CEO (HNX: CEO) tăng mạnh')).toEqual(['CEO']);
  });

  it('infers canonical sectors from both matched tickers and sector-level VI/EN keywords', () => {
    const bankKw = classifyHeadlineSignals('NHNN điều hành tăng trưởng tín dụng toàn hệ thống ngân hàng');
    expect(bankKw.tickers).toEqual([]);
    expect(bankKw.sectors).toContain('banking');
    expect(bankKw.impactTags).toContain('rates');

    const portsKw = classifyHeadlineSignals('Cước tàu vận tải biển tăng vọt tại các cảng biển lớn');
    expect(portsKw.sectors).toContain('ports_logistics');
    expect(portsKw.impactTags).toContain('trade_tariff');

    const powerKw = classifyHeadlineSignals('EVN tăng huy động các nhà máy thủy điện và phát điện mùa nắng nóng');
    expect(powerKw.sectors).toContain('power_utilities');

    const steelKw = classifyHeadlineSignals('Giá thép HRC thế giới phục hồi mạnh tại châu Á');
    expect(steelKw.sectors).toContain('steel_materials');

    const tickerDriven = classifyHeadlineSignals('Becamex và Kinh Bắc đón dòng vốn mới');
    expect(tickerDriven.tickers).toEqual(['BCM', 'KBC']);
    expect(tickerDriven.sectors).toContain('industrial_parks');
  });

  it('computes bilingual sentiment in [-1, 1] with directional rate phrases and Vietnamese negation handling', () => {
    const rateCutVi = classifyHeadlineSignals('NHNN quyết định hạ lãi suất điều hành hỗ trợ doanh nghiệp');
    expect(rateCutVi.sentimentScore).toBeGreaterThanOrEqual(0.4);
    expect(rateCutVi.sentimentScore).toBeLessThanOrEqual(1);
    expect(rateCutVi.impactTags).toContain('rates');

    const rateCutEn = classifyHeadlineSignals('Federal Reserve cuts rates amid cooling inflation');
    expect(rateCutEn.sentimentScore).toBeGreaterThanOrEqual(0.4);
    expect(rateCutEn.impactTags).toContain('rates');

    // The verb may follow the words that name which rate it is.
    expect(classifyHeadlineSignals('Lãi suất trái phiếu kho bạc dài hạn tăng').sentimentScore).toBeLessThan(0);
    expect(classifyHeadlineSignals('Lãi suất huy động kỳ hạn 12 tháng giảm').sentimentScore).toBeGreaterThan(0);
    const rateHike = classifyHeadlineSignals('Ngân hàng trung ương tăng lãi suất khẩn cấp do lạm phát tăng nóng');
    expect(rateHike.sentimentScore).toBeLessThanOrEqual(-0.4);
    expect(rateHike.impactTags).toEqual(expect.arrayContaining(['rates', 'cpi_fuel']));

    const profitDrop = classifyHeadlineSignals('Doanh nghiệp bất động sản bị phạt nặng, lợi nhuận giảm sâu và nguy cơ vỡ nợ');
    expect(profitDrop.sentimentScore).toBeLessThanOrEqual(-0.6);

    const cyberAttack = classifyHeadlineSignals('Cảnh báo tấn công mạng ransomware gây rò rỉ dữ liệu nghiêm trọng');
    expect(cyberAttack.sentimentScore).toBeLessThanOrEqual(-0.5);
    expect(cyberAttack.impactTags).toContain('cyber_breach');

    // Vietnamese negation & refutation prefixes invert/neutralize the immediate sentiment token
    const negatedGain = classifyHeadlineSignals('Lợi nhuận quý này không tăng so với cùng kỳ');
    expect(negatedGain.sentimentScore).toBeLessThanOrEqual(0);

    const deniedDefault = classifyHeadlineSignals('Tập đoàn bác bỏ tin đồn vỡ nợ trái phiếu');
    expect(deniedDefault.sentimentScore).toBeGreaterThanOrEqual(0);

    const avoidedRecession = classifyHeadlineSignals('Kinh tế toàn cầu tránh được suy thoái trong năm nay');
    expect(avoidedRecession.sentimentScore).toBeGreaterThan(0);
  });
});

describe('Task 1B · Backward-Compatible Extended news-verdicts & Zero-Extra-Call Piggybacked LLM Tagging', () => {
  it('loads both legacy 3-tuple and extended 5-tuple rows from news-verdicts-v3.json and persists metadata', async () => {
    const dir = mkdtempSync(join(tmpdir(), 'verdicts-v2-test-'));
    tempDirs.push(dir);
    const now = Date.now();

    const mixedDiskRows = [
      ['news:Tin cũ 3 cột giữ lại', true, now - 60_000],
      ['news:Tin cũ 3 cột loại bỏ', false, now - 60_000],
      ['news:Tin thuế quan mới 5 cột', true, now - 30_000, -0.45, ['trade_tariff', 'fx']],
      ['tech:Lỗ hổng zero-day nghiêm trọng', true, now - 20_000, -0.85, ['cyber_breach']],
    ];
    writeFileSync(join(dir, 'news-verdicts-v3.json'), JSON.stringify(mixedDiskRows), 'utf8');

    loadVerdicts(dir);

    expect(verdictFor('news', 'Tin cũ 3 cột giữ lại', now)).toBe(true);
    expect(verdictFor('news', 'Tin cũ 3 cột loại bỏ', now)).toBe(false);
    expect(verdictMetaFor('news', 'Tin cũ 3 cột giữ lại', now)).toEqual({ keep: true });

    expect(verdictFor('news', 'Tin thuế quan mới 5 cột', now)).toBe(true);
    expect(verdictMetaFor('news', 'Tin thuế quan mới 5 cột', now)).toEqual({
      keep: true,
      sentimentScore: -0.45,
      impactTags: ['trade_tariff', 'fx'],
    });
    expect(verdictMetaFor('tech', 'Lỗ hổng zero-day nghiêm trọng', now)).toEqual({
      keep: true,
      sentimentScore: -0.85,
      impactTags: ['cyber_breach'],
    });

    // Remember a new extended verdict, save to disk, and reload into a fresh directory check
    rememberVerdict('news', 'NHNN bơm ròng thanh khoản OMO', true, now, {
      sentimentScore: 0.45,
      impactTags: ['rates'],
    });
    await saveVerdicts();

    loadVerdicts(dir);
    expect(verdictMetaFor('news', 'NHNN bơm ròng thanh khoản OMO', now)).toEqual({
      keep: true,
      sentimentScore: 0.45,
      impactTags: ['rates'],
    });
  });

  it('parses structured idx|sent|tag replies alongside legacy plain indices and NONE with 0 extra Groq calls', async () => {
    const structured = parseStructuredVerdicts('KEEP=1|+|trade_tariff, 3|--|cyber_breach, 5|++|semi_ai, 7;CHECKED=10', 10);
    expect(structured).not.toBeNull();
    expect(structured?.get(1)).toEqual({ sentimentScore: 0.45, impactTags: ['trade_tariff'] });
    expect(structured?.get(3)).toEqual({ sentimentScore: -0.85, impactTags: ['cyber_breach'] });
    expect(structured?.get(5)).toEqual({ sentimentScore: 0.85, impactTags: ['semi_ai'] });
    expect(structured?.get(7)).toEqual({});

    expect(parseVerdictIndices('KEEP=1, 4, 7;CHECKED=10', 10)).toEqual(new Set([1, 4, 7]));
    expect(parseVerdictIndices('KEEP=NONE;CHECKED=10', 10)).toEqual(new Set());
    expect(parseStructuredVerdicts('KEEP=1|+|trade_tariff;CHECKED=9', 10)).toBeNull();

    vi.stubEnv('GROQ_API_KEY', 'test-key');
    const fetchMock = vi.fn(async () =>
      new Response(
        JSON.stringify({
          choices: [{ message: { content: 'KEEP=1|+|trade_tariff, 3|--|cyber_breach, 4;CHECKED=10' } }],
        }),
        { status: 200 },
      ),
    );
    vi.stubGlobal('fetch', fetchMock);

    const callAt = Date.now() + 500_000_000;
    const titles = [
      'Việt Nam xuất siêu kỷ lục sang thị trường Mỹ trong quý mới',
      'Lễ hội ẩm thực cuối tuần thu hút du khách',
      'Ngân hàng lớn bị tấn công ransomware làm gián đoạn giao dịch',
      'Thủ tướng chủ trì họp thường kỳ Chính phủ tháng 12',
      ...Array.from({ length: 6 }, (_, i) => `Tin hội thảo địa phương số ${i}`),
    ];

    await judgeTitles('news', titles, callAt);
    expect(fetchMock).toHaveBeenCalledTimes(1);

    expect(verdictMetaFor('news', titles[0], callAt)).toEqual({
      keep: true,
      sentimentScore: 0.45,
      impactTags: ['trade_tariff'],
    });
    expect(verdictFor('news', titles[1], callAt)).toBe(false);
    expect(verdictMetaFor('news', titles[2], callAt)).toEqual({
      keep: true,
      sentimentScore: -0.85,
      impactTags: ['cyber_breach'],
    });
    expect(verdictMetaFor('news', titles[3], callAt)).toEqual({ keep: true });
  });
});

describe('Task 1C · Story Velocity (outletsPerHour), firstSeenAt & Narrative Lifecycle in dedup.ts', () => {
  const makeItem = (
    id: string,
    title: string,
    source: string,
    publishedAt: number,
    extra: Partial<NewsItem> = {},
  ): NewsItem => ({
    id,
    title,
    source,
    category: 'finance',
    publishedAt,
    url: `https://${id}.example.com/article`,
    ...extra,
  });

  it('clamps sub-15m multi-outlet bursts to 0.25h floor and classifies emerging stories', () => {
    const now = Date.parse('2026-12-17T12:00:00Z');
    const headline =
      'Ngân hàng Nhà nước chính thức hạ lãi suất điều hành thêm 50 điểm cơ bản hỗ trợ tín dụng';

    const deduped = deduplicateNewsItems(
      [
        makeItem('vne', headline, 'VnExpress', now - 8 * 60_000),
        makeItem('tt', `${headline} - Tuổi Trẻ`, 'Tuổi Trẻ', now - 5 * 60_000),
        makeItem('cf', headline, 'CafeF', now - 2 * 60_000),
      ],
      now,
    );

    expect(deduped).toHaveLength(1);
    const story = deduped[0];
    expect(story.corroborationCount).toBe(3);
    expect(story.firstSeenAt).toBe(now - 8 * 60_000);
    expect(story.lastCorroboratedAt).toBe(now - 2 * 60_000);
    // 8 minutes < 15 minutes => clamped to 0.25h => 3 / 0.25 = 12 outlets/hour
    expect(story.velocityPerHour).toBe(12);
    expect(story.lifecycle).toBe('emerging' satisfies StoryLifecyclePhase);
    expect(story.sectors).toContain('banking');
    expect(story.impactTags).toContain('rates');
    expect(story.sentimentScore).toBeGreaterThan(0);
  });

  it('classifies accelerating, peaking, resurgent, and steady story lifecycles accurately', () => {
    const now = Date.parse('2026-12-17T15:00:00Z');

    // 1. Accelerating: 4 outlets over 3 hours (age > 2h, velocity = 4 / 3 = 1.33 >= 0.8)
    const accTitle =
      'FPT và Viettel Global ký kết thỏa thuận phát triển hạ tầng trung tâm dữ liệu trí tuệ nhân tạo';
    const [accelerating] = deduplicateNewsItems(
      [
        makeItem('a1', accTitle, 'VnExpress', now - 3 * 3_600_000),
        makeItem('a2', accTitle, 'Tuổi Trẻ', now - 2 * 3_600_000),
        makeItem('a3', accTitle, 'Thanh Niên', now - 1 * 3_600_000),
        makeItem('a4', accTitle, 'CafeF', now - 20 * 60_000),
      ],
      now,
    );
    expect(accelerating.corroborationCount).toBe(4);
    expect(accelerating.velocityPerHour).toBe(1.33);
    expect(accelerating.lifecycle).toBe('accelerating');
    expect(accelerating.tickers).toEqual(expect.arrayContaining(['FPT', 'VGI']));

    // 2. Peaking: 5 outlets saturated > 4 hours ago with no fresh outlets since
    const peakTitle =
      'Hòa Phát công bố sản lượng tiêu thụ thép cuộn cán nóng HRC đạt mức cao nhất năm';
    const [peaking] = deduplicateNewsItems(
      [
        makeItem('p1', peakTitle, 'VnExpress', now - 9 * 3_600_000),
        makeItem('p2', peakTitle, 'Tuổi Trẻ', now - 8 * 3_600_000),
        makeItem('p3', peakTitle, 'Thanh Niên', now - 7 * 3_600_000),
        makeItem('p4', peakTitle, 'Dân Trí', now - 6 * 3_600_000),
        makeItem('p5', peakTitle, 'CafeF', now - 5 * 3_600_000),
      ],
      now,
    );
    expect(peaking.corroborationCount).toBe(5);
    expect(peaking.lifecycle).toBe('peaking');
    expect(peaking.tickers).toContain('HPG');
    expect(peaking.sectors).toContain('steel_materials');

    // 3. Resurgent: first seen 30h ago, fresh 3rd outlet wave 1h ago
    const resTitle =
      'Căng thẳng vận tải biển qua eo biển Hormuz buộc nhiều hãng tàu container điều chỉnh hải trình';
    const [resurgent] = deduplicateNewsItems(
      [
        makeItem('r1', resTitle, 'VnExpress', now - 30 * 3_600_000),
        makeItem('r2', resTitle, 'Tuổi Trẻ', now - 28 * 3_600_000),
        makeItem('r3', resTitle, 'VietNamNet', now - 1 * 3_600_000),
      ],
      now,
    );
    expect(resurgent.corroborationCount).toBe(3);
    expect(resurgent.firstSeenAt).toBe(now - 30 * 3_600_000);
    expect(resurgent.lastCorroboratedAt).toBe(now - 1 * 3_600_000);
    expect(resurgent.lifecycle).toBe('resurgent');

    // 4. Steady: single outlet report
    const [steady] = deduplicateNewsItems(
      [makeItem('s1', 'Gemadept chuẩn bị họp đại hội cổ đông thường niên năm tới', 'Vietstock', now - 30 * 60_000)],
      now,
    );
    expect(steady.lifecycle).toBe('steady');
    expect(steady.tickers).toContain('GMD');
  });

  it('preserves firstSeenAt across clusterSameEvent and prefers piggybacked LLM verdict metadata when present', () => {
    const now = Date.parse('2026-12-17T16:00:00Z');
    const titleA = 'Cổ phiếu HPT (UPCoM: HPT) nhận dòng tiền mới sau gói thầu bảo mật ngân hàng';
    const titleB = 'Dòng tiền chú ý cổ phiếu HPT sau khi trúng gói thầu bảo mật hệ thống ngân hàng';

    rememberVerdict('news', titleA, true, now, {
      sentimentScore: 0.85,
      impactTags: ['cyber_breach', 'policy_reg'] satisfies MacroImpactTag[],
    });

    const mergedDirect = mergeCorroboratedNewsItem(
      makeItem('m1', titleA, 'CafeF', 0),
      makeItem('m2', titleB, 'VnEconomy', now - 20 * 60_000),
      now,
    );
    // Ignores <= 0 timestamp when computing firstSeenAt
    expect(mergedDirect.firstSeenAt).toBe(now - 20 * 60_000);

    const clustered = clusterSameEvent(
      [
        makeItem('c1', titleA, 'CafeF', now - 40 * 60_000),
        makeItem('c2', titleB, 'VnEconomy', now - 10 * 60_000),
      ],
      { now },
    );

    expect(clustered).toHaveLength(1);
    expect(clustered[0].corroborationCount).toBe(2);
    expect(clustered[0].firstSeenAt).toBe(now - 40 * 60_000);
    expect(clustered[0].lastCorroboratedAt).toBe(now - 10 * 60_000);
    expect(clustered[0].lifecycle).toBe('emerging');
    expect(clustered[0].tickers).toContain('HPT');
    expect(clustered[0].sectors).toEqual(expect.arrayContaining(['tech_telecom', 'banking']));
    expect(clustered[0].impactTags).toEqual(expect.arrayContaining(['cyber_breach', 'policy_reg']));
    expect(clustered[0].sentimentScore).toBeGreaterThanOrEqual(0.7);
  });
});
