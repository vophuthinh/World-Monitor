import { afterEach, describe, expect, it, vi } from 'vitest';
import {
  HPT_EXTERNAL_FEEDS,
  fetchHptCompanyIntelligence,
  parseNcaHptMentionsJson,
} from '../server/collectors/hpt-company-intel';
import { CURATED_RSS_FEEDS } from '../server/collectors/polymarket-news';
import {
  NCA_VN_EVENTS_JSON_URL,
  NCA_VN_NEWS_JSON_URL,
  TECH_CYBER_FEEDS,
  buildNcaVietnamArticleUrl,
  fetchTechCyberIntelligence,
  isTechArticle,
  normalizeNcaVietnamArticles,
  parseTechFeedXml,
} from '../server/collectors/tech-cyber-intel';
import {
  NCA_VN_POLICY_JSON_URL,
  VIETNAM_LEGAL_FEEDS,
  fetchVietnamPolicyLegal,
  parseNcaPolicyLegalJson,
  resetPolicySubSourceCacheForTest,
} from '../server/collectors/vietnam-policy-legal';

describe('NCA Vietnam (nca.org.vn) & Tạp chí An ninh mạng (tapchianninhmang.vn) Integration', () => {
  afterEach(() => {
    vi.unstubAllGlobals();
    vi.restoreAllMocks();
  });

  it('registers verified Tạp chí An ninh mạng RSS feeds across Tech/Cyber, News, Policy, and HPT catalogs', () => {
    const techUrls = TECH_CYBER_FEEDS.map((f) => f.url);
    expect(techUrls).toEqual(
      expect.arrayContaining([
        'https://tapchianninhmang.vn/rss.xml',
        'https://tapchianninhmang.vn/rss/phong-va-chong-tan-cong.xml',
        'https://tapchianninhmang.vn/rss/canh-bao-lua-dao.xml',
        'https://tapchianninhmang.vn/rss/ho-so-toi-pham-mang.xml',
        'https://tapchianninhmang.vn/rss/bao-ve-du-lieu.xml',
      ]),
    );

    const scamFeed = TECH_CYBER_FEEDS.find((f) =>
      f.url === 'https://tapchianninhmang.vn/rss/canh-bao-lua-dao.xml',
    )!;
    expect(scamFeed.subCategory).toBe('cyber');

    const parsedScam = parseTechFeedXml(
      `<?xml version="1.0" encoding="UTF-8"?>
      <rss version="2.0"><channel>
        <item>
          <title>Cú lừa 20 tỷ đồng từ ứng dụng đầu tư tài sản số giả mạo</title>
          <link>https://tapchianninhmang.vn/cu-lua-20-ty-dong-tu-ung-dung-dau-tu-gia-mao</link>
          <pubDate>Sun, 13 Dec 2026 16:05:01 +0700</pubDate>
          <description><![CDATA[Đối tượng dựng sàn giao dịch giả mạo tại Hà Nội để chiếm đoạt tài sản.]]></description>
        </item>
      </channel></rss>`,
      scamFeed,
      Date.parse('2026-12-13T15:00:00Z'),
    );
    expect(parsedScam).toHaveLength(1);
    expect(parsedScam[0]).toMatchObject({
      source: scamFeed.name,
      subCategory: 'cyber',
      title: 'Cú lừa 20 tỷ đồng từ ứng dụng đầu tư tài sản số giả mạo',
      titleVi: 'Cú lừa 20 tỷ đồng từ ứng dụng đầu tư tài sản số giả mạo',
      url: 'https://tapchianninhmang.vn/cu-lua-20-ty-dong-tu-ung-dung-dau-tu-gia-mao',
    });
    expect(isTechArticle(parsedScam[0])).toBe(true);

    expect(CURATED_RSS_FEEDS).toContainEqual({
      name: 'Tạp chí An ninh mạng',
      category: 'tech',
      url: 'https://tapchianninhmang.vn/rss.xml',
    });

    expect(VIETNAM_LEGAL_FEEDS.some((f) => f.url === 'https://tapchianninhmang.vn/rss/hanh-lang-phap-ly.xml')).toBe(
      true,
    );

    expect(HPT_EXTERNAL_FEEDS.some((f) => f.url === 'https://tapchianninhmang.vn/rss.xml')).toBe(true);
    expect(HPT_EXTERNAL_FEEDS.some((f) => f.url.includes('site:tapchianninhmang.vn'))).toBe(true);
  });

  it('maps NCA static JSON content_path values to exact working SPA detail routes and rejects unsafe slugs', () => {
    expect(NCA_VN_NEWS_JSON_URL).toBe('https://www.nca.org.vn/statics/tin-tuc/vi/index.json');
    expect(NCA_VN_EVENTS_JSON_URL).toBe('https://www.nca.org.vn/statics/hoat-dong/su-kien/vi/index.json');
    expect(NCA_VN_POLICY_JSON_URL).toBe('https://www.nca.org.vn/statics/hoat-dong/du-thao-luat/vi/index.json');

    expect(
      buildNcaVietnamArticleUrl({
        slug: 'mang-luoi-canh-bao-som-1794827982669',
        content_path: 'statics/tin-tuc/vi/mang-luoi-canh-bao-som-1794827982669/index.html',
      }),
    ).toBe('https://www.nca.org.vn/news/detail/mang-luoi-canh-bao-som-1794827982669?l=vi');

    expect(
      buildNcaVietnamArticleUrl({
        slug: 'su-kien-dien-tap-1794827982669',
        content_path: 'statics/hoat-dong/su-kien/vi/su-kien-dien-tap-1794827982669/index.html',
      }),
    ).toBe('https://www.nca.org.vn/activities/event/detail/su-kien-dien-tap-1794827982669?l=vi');

    expect(
      buildNcaVietnamArticleUrl({
        slug: 'luat-an-ninh-mang-1789375777628',
        content_path: 'statics/hoat-dong/du-thao-luat/vi/luat-an-ninh-mang-1789375777628/index.html',
      }),
    ).toBe('https://www.nca.org.vn/activities/policy-legislation/detail/luat-an-ninh-mang-1789375777628?l=vi');

    expect(
      buildNcaVietnamArticleUrl({
        slug: 'dao-tao-soc-123',
        content_path: 'statics/hoat-dong/dao-tao/vi/dao-tao-soc-123/index.html',
      }),
    ).toBe('https://www.nca.org.vn/activities/training/detail/dao-tao-soc-123?l=vi');

    expect(
      buildNcaVietnamArticleUrl({
        slug: 'hop-tac-asean-456',
        content_path: 'statics/hoat-dong/hop-tac-quoc-te/vi/hop-tac-asean-456/index.html',
      }),
    ).toBe('https://www.nca.org.vn/activities/international-cooperation/detail/hop-tac-asean-456?l=vi');

    expect(buildNcaVietnamArticleUrl({ slug: '' })).toBeUndefined();
    expect(buildNcaVietnamArticleUrl({ slug: '../evil/path' })).toBeUndefined();
    expect(buildNcaVietnamArticleUrl({ slug: 'https://evil.example' })).toBeUndefined();
  });

  it('normalizes NCA Vietnam news & event JSON payloads, deduplicates duplicate CMS uploads, and wires into fetchTechCyberIntelligence', async () => {
    const now = Date.parse('2026-12-13T15:00:00Z');
    const newsPayload = [
      {
        id: 374,
        content_path: 'statics/tin-tuc/vi/hon-10000-hoc-sinh-1796882232043/index.html',
        title: 'Hơn 10.000 học sinh tại Hà Nội được trang bị kỹ năng an toàn số',
        slug: 'hon-10000-hoc-sinh-1796882232043',
        published_time: now - 60_000,
        intro: 'Chương trình trang bị kỹ năng phòng tránh rủi ro trên không gian mạng.',
      },
      {
        id: 373,
        content_path: 'statics/tin-tuc/vi/hon-10000-hoc-sinh-1796788389586/index.html',
        title: 'Hơn 10.000 học sinh tại Hà Nội được trang bị kỹ năng an toàn số',
        slug: 'hon-10000-hoc-sinh-1796788389586',
        published_time: now - 120_000,
        intro: 'Bản đăng trùng CMS của cùng một bài viết.',
      },
    ];
    const eventsPayload = [
      {
        id: 358,
        content_path: 'statics/hoat-dong/su-kien/vi/canh-bao-ransomware-cve-2026-99999/index.html',
        title: 'NCA cảnh báo chiến dịch Ransomware khai thác CVE-2026-99999 tại Việt Nam',
        slug: 'canh-bao-ransomware-cve-2026-99999',
        published_time: now - 30_000,
        intro: 'Tội phạm mạng tấn công mã hóa dữ liệu doanh nghiệp.',
      },
    ];

    const normalized = normalizeNcaVietnamArticles(newsPayload, eventsPayload, now);
    expect(normalized).toHaveLength(2);
    expect(normalized[0]).toMatchObject({
      source: 'Hiệp hội An ninh mạng quốc gia (NCA)',
      subCategory: 'cyber',
      severity: 'critical',
      cveId: 'CVE-2026-99999',
      url: 'https://www.nca.org.vn/activities/event/detail/canh-bao-ransomware-cve-2026-99999?l=vi',
    });
    expect(normalized[1]).toMatchObject({
      title: 'Hơn 10.000 học sinh tại Hà Nội được trang bị kỹ năng an toàn số',
      titleVi: 'Hơn 10.000 học sinh tại Hà Nội được trang bị kỹ năng an toàn số',
      matchedLocation: 'Hà Nội, Việt Nam',
      url: 'https://www.nca.org.vn/news/detail/hon-10000-hoc-sinh-1796882232043?l=vi',
    });

    vi.stubGlobal(
      'fetch',
      vi.fn(async (input: RequestInfo | URL) => {
        const u = String(input);
        if (u === NCA_VN_NEWS_JSON_URL) {
          return new Response(JSON.stringify(newsPayload), { status: 200 });
        }
        if (u === NCA_VN_EVENTS_JSON_URL) {
          return new Response(JSON.stringify(eventsPayload), { status: 200 });
        }
        return new Response('unavailable', { status: 503 });
      }),
    );

    const snapshot = await fetchTechCyberIntelligence();
    expect(snapshot.items.some((i) => i.source === 'Hiệp hội An ninh mạng quốc gia (NCA)')).toBe(true);
    expect(snapshot.activeSourceCount).toBeGreaterThanOrEqual(2);
  });

  it('normalizes NCA draft legislation JSON into Vietnam Policy/Legal items and retains them across timeouts', async () => {
    resetPolicySubSourceCacheForTest();
    const now = Date.parse('2026-12-13T15:00:00Z');
    const policyPayload = [
      {
        id: 344,
        content_path: 'statics/hoat-dong/du-thao-luat/vi/luat-an-ninh-mang-2025-1789375777628/index.html',
        title: 'Luật An ninh mạng và Luật Bảo vệ dữ liệu cá nhân có hiệu lực từ ngày 01/01/2027',
        slug: 'luat-an-ninh-mang-2025-1789375777628',
        published_time: now - 3_600_000,
        intro: 'Bộ Công an và Hiệp hội An ninh mạng quốc gia phổ biến Luật An ninh mạng triển khai Nghị quyết 57-NQ/TW.',
      },
    ];

    const parsed = parseNcaPolicyLegalJson(policyPayload, now);
    expect(parsed).toHaveLength(1);
    expect(parsed[0]).toMatchObject({
      source: 'Hiệp hội An ninh mạng quốc gia (NCA)',
      docType: 'luat_qh',
      effectiveDate: '01/01/2027',
      pillarResolution: '57',
      url: 'https://www.nca.org.vn/activities/policy-legislation/detail/luat-an-ninh-mang-2025-1789375777628?l=vi',
    });

    vi.stubGlobal(
      'fetch',
      vi.fn(async (input: RequestInfo | URL) => {
        const u = String(input);
        if (u === NCA_VN_POLICY_JSON_URL) {
          return new Response(JSON.stringify(policyPayload), { status: 200 });
        }
        return new Response('unavailable', { status: 503 });
      }),
    );

    const snap = await fetchVietnamPolicyLegal();
    expect(snap.items.some((i) => i.source === 'Hiệp hội An ninh mạng quốc gia (NCA)')).toBe(true);
  });

  it('extracts authentic HPT mentions from NCA Vietnam JSON feeds while filtering non-HPT NCA posts', async () => {
    const now = Date.parse('2026-12-13T15:00:00Z');
    const ncaPayloads = [
      [
        {
          id: 501,
          content_path: 'statics/hoat-dong/su-kien/vi/dien-tap-an-ninh-mang-cung-hpt-1796000000000/index.html',
          title: 'NCA phối hợp Công nghệ Tin học HPT và trung tâm HSOC diễn tập phòng chống tấn công mạng',
          slug: 'dien-tap-an-ninh-mang-cung-hpt-1796000000000',
          published_time: now - 60_000,
          intro: 'Ông Ngô Vi Đồng cùng chuyên gia HPT Cyber Security tham gia diễn tập thực chiến.',
        },
        {
          id: 502,
          content_path: 'statics/tin-tuc/vi/tin-khong-lien-quan-1796000000001/index.html',
          title: 'Tập huấn an toàn số cho học sinh phổ thông',
          slug: 'tin-khong-lien-quan-1796000000001',
          published_time: now - 120_000,
          intro: 'Chương trình tuyên truyền kỹ năng an toàn trên không gian mạng.',
        },
      ],
    ];

    const hptItems = parseNcaHptMentionsJson(ncaPayloads, now);
    expect(hptItems).toHaveLength(1);
    expect(hptItems[0]).toMatchObject({
      source: 'Hiệp hội An ninh mạng quốc gia (NCA)',
      url: 'https://www.nca.org.vn/activities/event/detail/dien-tap-an-ninh-mang-cung-hpt-1796000000000?l=vi',
    });

    vi.stubEnv('SERPER_API_KEY', '');
    vi.stubEnv('APIFY_API_TOKEN', '');
    vi.stubEnv('SEARXNG_BASE_URL', 'off');
    vi.stubEnv('GOOGLE_CSE_API_KEY', '');
    vi.stubEnv('META_PAGE_ACCESS_TOKEN', '');
    vi.stubEnv('GROQ_API_KEY', '');
    vi.stubEnv('GEMINI_API_KEY', '');

    vi.stubGlobal(
      'fetch',
      vi.fn(async (input: RequestInfo | URL) => {
        const u = String(input);
        if (u === NCA_VN_EVENTS_JSON_URL) {
          return new Response(JSON.stringify(ncaPayloads[0]), { status: 200 });
        }
        return new Response('unavailable', { status: 503 });
      }),
    );

    const hptSnap = await fetchHptCompanyIntelligence();
    expect(hptSnap.items.some((i) => i.source === 'Hiệp hội An ninh mạng quốc gia (NCA)')).toBe(true);
    vi.unstubAllEnvs();
  });
});
