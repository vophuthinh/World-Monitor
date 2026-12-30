import { mkdtempSync, mkdirSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { describe, expect, it, vi } from 'vitest';
import {
  parseApifyFacebookPostsJson,
  parseApifyLinkedinPostsJson,
} from '../server/collectors/hpt/sources';
import { HPT_FALSE_POSITIVE_NOISE_RE } from '../server/collectors/hpt/config';
import {
  APIFY_FRESH_WINDOW_MS,
  APIFY_MIN_INTERVAL_MS,
} from '../server/collectors/hpt/apify-social';

// The collector refreshes the CT radar in the background; keep crt.sh off the network in these tests.

const NOW = Date.parse('2026-12-08T12:00:00Z');

describe('Apify HPT social parsers', () => {
  it('keeps authentic third-party Facebook & LinkedIn mentions of HPT', () => {
    const fb = parseApifyFacebookPostsJson(
      [
        {
          url: 'https://www.facebook.com/UIT.Fanpage/posts/1515918327240833',
          postId: '1515918327240833',
          timestamp: NOW - 3_600_000,
          postText:
            'Trường ĐH Công nghệ Thông tin ĐHQG-HCM ký kết hợp tác chiến lược cùng Công ty Cổ phần Dịch vụ Công nghệ Tin học HPT về an toàn thông tin.',
          author: {
            id: '100064555',
            name: 'Trường Đại học Công nghệ Thông tin - ĐHQG TP.HCM',
            profileUrl: 'https://www.facebook.com/UIT.Fanpage',
          },
          isReshare: false,
          sharedPost: null,
        },
      ],
      NOW,
    );
    expect(fb).toHaveLength(1);
    expect(fb[0]).toMatchObject({
      id: 'hpt-apify-fb:1515918327240833',
      badge: 'FACEBOOK · CÔNG KHAI',
      source: 'Facebook · Trường Đại học Công nghệ Thông tin - ĐHQG TP.HCM',
      publishedAt: NOW - 3_600_000,
      url: 'https://www.facebook.com/UIT.Fanpage/posts/1515918327240833',
    });

    const li = parseApifyLinkedinPostsJson(
      [
        {
          id: '7330988768578920448',
          linkedinUrl:
            'https://www.linkedin.com/posts/vnisa-official_cybersecurity-activity-7330988768578920448-AbCd',
          content:
            'Chúc mừng Công nghệ Tin học HPT và trung tâm HSOC đạt giải thưởng Chìa khóa vàng An toàn thông tin Việt Nam.',
          author: {
            universalName: 'vnisa-official',
            publicIdentifier: 'vnisa-official',
            type: 'company',
            name: 'Hiệp hội An toàn thông tin Việt Nam (VNISA)',
            linkedinUrl: 'https://www.linkedin.com/company/vnisa-official',
            website: 'https://vnisa.org.vn',
          },
          postedAt: { timestamp: NOW - 7_200_000, date: '2026-12-08T10:00:00Z' },
        },
      ],
      NOW,
    );
    expect(li).toHaveLength(1);
    expect(li[0]).toMatchObject({
      id: 'hpt-apify-li:7330988768578920448',
      badge: 'LINKEDIN · MẠNG XÃ HỘI',
      source: 'LinkedIn · Hiệp hội An toàn thông tin Việt Nam (VNISA)',
      publishedAt: NOW - 7_200_000,
    });
  });

  it('blocks HPT self-authored posts (even with numeric/activity URLs) and third-party reshares of HPT posts', () => {
    const fb = parseApifyFacebookPostsJson(
      [
        {
          url: 'https://www.facebook.com/1000648123456/posts/pfbid02xyz987',
          postId: 'pfbid02xyz987',
          timestamp: NOW - 1_000_000,
          postText: 'Công nghệ Tin học HPT tiên phong giải pháp bảo mật đám mây Microsoft cho doanh nghiệp.',
          author: {
            id: '1000648123456',
            name: 'HPT Vietnam Corporation',
            profileUrl: 'https://www.facebook.com/profile.php?id=1000648123456',
          },
        },
        {
          url: 'https://www.facebook.com/nguyen.van.a/posts/99887766',
          postId: '99887766',
          timestamp: NOW - 1_000_000,
          postText: 'Bài viết rất hay từ Công nghệ Tin học HPT!',
          author: { id: '999', name: 'Nguyễn Văn A', profileUrl: 'https://www.facebook.com/nguyen.van.a' },
          isReshare: true,
          sharedPost: {
            url: 'https://www.facebook.com/1000648123456/posts/112233',
            postText: 'HPT tổng kết sự kiện công nghệ thường niên.',
            author: { name: 'Công nghệ Tin học HPT', profileUrl: 'https://www.facebook.com/HPTVietnamCorp' },
          },
        },
      ],
      NOW,
    );
    expect(fb).toEqual([]);

    const li = parseApifyLinkedinPostsJson(
      [
        {
          id: '7001',
          linkedinUrl: 'https://www.linkedin.com/posts/activity-7001-xxxx',
          content: 'HPT Cyber Security ra mắt dịch vụ giám sát HSOC thế hệ mới tại Việt Nam.',
          author: {
            universalName: 'hpt-vietnam-corporation',
            name: 'HPT Vietnam Corporation',
            linkedinUrl: 'https://www.linkedin.com/company/1234567',
            website: 'https://hpt.vn',
          },
          postedAt: { timestamp: NOW - 1_000_000 },
        },
        {
          id: '7002',
          linkedinUrl: 'https://www.linkedin.com/posts/partner-person_activity-7002-yyyy',
          content: 'Chia sẻ lại thông tin sự kiện của Công nghệ Tin học HPT.',
          author: { publicIdentifier: 'partner-person', name: 'Trần B' },
          resharedPost: {
            linkedinUrl: 'https://www.linkedin.com/posts/hpt-vietnam-corporation_activity-6999',
            author: { name: 'Life at HPT' },
          },
          postedAt: { timestamp: NOW - 1_000_000 },
        },
      ],
      NOW,
    );
    expect(li).toEqual([]);
  });

  it('handles malformed payloads, recruitment noise, and undated posts safely', () => {
    expect(parseApifyFacebookPostsJson({ error: 'invalid' }, NOW)).toEqual([]);
    expect(parseApifyLinkedinPostsJson(null, NOW)).toEqual([]);

    const undated = parseApifyFacebookPostsJson(
      [
        {
          url: 'https://www.facebook.com/baodautu/posts/556677',
          postId: '556677',
          postText: 'Liên danh Viettel và Công nghệ Tin học HPT trúng gói thầu hạ tầng CNTT 119 tỷ đồng.',
          author: { name: 'Báo Đầu Tư' },
        },
        {
          url: 'https://www.facebook.com/itjobs.vn/posts/1122',
          postId: '1122',
          timestamp: NOW - 60_000,
          postText: 'Tuyển dụng kỹ sư SOC làm việc tại Công nghệ Tin học HPT, lương hấp dẫn, gửi CV ngay.',
          author: { name: 'IT Jobs Vietnam' },
        },
        {
          url: 'https://www.facebook.com/groups/282549014150765/permalink/1068522745553384/',
          postId: '1068522745553384',
          timestamp: NOW - 60_000,
          postText:
            'Em K69 KT Sinh Học học các môn: 5. Tin học đại cương 6. Hoá phân tích (Học lại). HPT em học nhiều lần nhưng vẫn ko qua bài cuối kì ạ.',
          author: { name: 'CheerfulPoodle7240' },
        },
      ],
      NOW,
    );
    expect(undated).toHaveLength(1);
    expect(undated[0].dateLabel).toBe('Không rõ ngày');
    expect(undated[0].publishedAt).toBe(NOW - 30 * 86_400_000);
  });
});

describe('Apify non-blocking disk-throttled HPT social fetcher', () => {
  it('skips Apify completely when APIFY_API_TOKEN is empty', async () => {
    vi.stubEnv('APIFY_API_TOKEN', '');
    const fetchSpy = vi.fn();
    vi.stubGlobal('fetch', fetchSpy);
    try {
      const mod = await import('../server/collectors/hpt/apify-social');
      mod.resetApifySocialCacheForTest();
      expect(mod.getOptionalApifySocialMentions(NOW)).toEqual({ items: [], freshItems: [] });
      expect(fetchSpy).not.toHaveBeenCalled();
    } finally {
      vi.unstubAllEnvs();
      vi.unstubAllGlobals();
    }
  });

  it('runs non-blockingly with Bearer header, maxTotalChargeUsd=0.04, 12h slot rotation, and single-flight concurrency guard', async () => {
    const dir = mkdtempSync(join(tmpdir(), 'wm-apify-'));
    vi.useFakeTimers();
    vi.setSystemTime(new Date('2026-12-08T12:00:00Z'));
    vi.stubEnv('APIFY_API_TOKEN', 'test-apify-secret');

    const seenCalls: Array<{ url: string; auth: string | undefined; body: string }> = [];
    let releaseFirstFetch!: () => void;
    const firstFetchGate = new Promise<void>((resolve) => {
      releaseFirstFetch = resolve;
    });

    vi.stubGlobal(
      'fetch',
      vi.fn(async (url: string | URL | Request, init?: RequestInit) => {
        const address = String(url);
        const headers = (init?.headers ?? {}) as Record<string, string>;
        const body = typeof init?.body === 'string' ? init.body : '';
        seenCalls.push({ url: address, auth: headers.Authorization, body });

        if (seenCalls.length === 1) {
          await firstFetchGate;
          return new Response(
            JSON.stringify([
              {
                url: 'https://www.facebook.com/UIT.Fanpage/posts/1515918327240833',
                postId: '1515918327240833',
                timestamp: Date.now() - 60_000,
                postText:
                  'Trường ĐH CNTT ký kết hợp tác an toàn thông tin cùng Công nghệ Tin học HPT.',
                author: { name: 'UIT Fanpage', profileUrl: 'https://www.facebook.com/UIT.Fanpage' },
              },
            ]),
            { status: 200, headers: { 'Content-Type': 'application/json' } },
          );
        }

        return new Response(
          JSON.stringify([
            {
              id: '7330988768578920448',
              linkedinUrl:
                'https://www.linkedin.com/posts/vnisa-official_cybersecurity-activity-7330988768578920448-AbCd',
              content:
                'Hiệp hội VNISA vinh danh Công nghệ Tin học HPT và trung tâm HSOC tại lễ trao giải.',
              author: {
                universalName: 'vnisa-official',
                name: 'VNISA',
                linkedinUrl: 'https://www.linkedin.com/company/vnisa-official',
              },
              postedAt: { timestamp: Date.now() - 120_000 },
            },
          ]),
          { status: 200, headers: { 'Content-Type': 'application/json' } },
        );
      }),
    );

    const load = async () => {
      vi.resetModules();
      const cwd = vi.spyOn(process, 'cwd').mockReturnValue(dir);
      return { mod: await import('../server/collectors/hpt/apify-social'), cwd };
    };

    try {
      const first = await load();
      // Non-blocking first read returns empty immediately while background fetch starts
      const initial = first.mod.getOptionalApifySocialMentions(Date.now());
      expect(initial).toEqual({ items: [], freshItems: [] });
      expect(seenCalls).toHaveLength(1);
      expect(seenCalls[0].url).toContain('scraper_one~facebook-posts-search/run-sync-get-dataset-items');
      expect(seenCalls[0].url).toContain('maxTotalChargeUsd=0.04');
      expect(seenCalls[0].url).not.toContain('test-apify-secret');
      expect(seenCalls[0].auth).toBe('Bearer test-apify-secret');
      expect(JSON.parse(seenCalls[0].body)).toMatchObject({
        query: 'Tin học HPT',
        resultsCount: 8,
        startDate: '2026-11-08',
      });
      expect(JSON.parse(seenCalls[0].body)).not.toHaveProperty('searchType', 'latest');

      // Concurrent tick while first run is still in-flight must NOT spawn a second HTTP request
      expect(first.mod.getOptionalApifySocialMentions(Date.now() + 10_000)).toEqual({
        items: [],
        freshItems: [],
      });
      expect(seenCalls).toHaveLength(1);

      // Release background fetch and let microtasks flush
      releaseFirstFetch();
      await vi.advanceTimersByTimeAsync(50);
      first.cwd.mockRestore();

      // Next 5-minute tick (even across module reload!) reads disk cache without calling Apify
      vi.setSystemTime(Date.now() + 5 * 60_000);
      const reloaded = await load();
      const after5m = reloaded.mod.getOptionalApifySocialMentions(Date.now());
      expect(seenCalls).toHaveLength(1);
      expect(after5m.items).toHaveLength(1);
      expect(after5m.freshItems).toHaveLength(1);
      expect(after5m.items[0].id).toBe('hpt-apify-fb:1515918327240833');

      // Advance full 12h interval -> rotates to Slot 1 (LinkedIn)
      vi.setSystemTime(Date.now() + APIFY_MIN_INTERVAL_MS);
      const triggerLi = reloaded.mod.getOptionalApifySocialMentions(Date.now());
      expect(triggerLi.items).toHaveLength(1); // still returns cached FB immediately
      await vi.advanceTimersByTimeAsync(50);
      expect(seenCalls).toHaveLength(2);
      expect(seenCalls[1].url).toContain('harvestapi~linkedin-post-search/run-sync-get-dataset-items');
      expect(seenCalls[1].url).not.toContain('test-apify-secret');
      expect(JSON.parse(seenCalls[1].body)).toMatchObject({
        searchQueries: ['"Công nghệ Tin học HPT"', '"HPT Cyber Security"'],
        maxPosts: 4,
        postedLimit: 'month',
        sortBy: 'date',
      });

      const bothSlots = reloaded.mod.getOptionalApifySocialMentions(Date.now() + 60_000);
      expect(bothSlots.items).toHaveLength(2);
      reloaded.cwd.mockRestore();
    } finally {
      vi.useRealTimers();
      vi.unstubAllEnvs();
      vi.unstubAllGlobals();
      vi.restoreAllMocks();
      rmSync(dir, { recursive: true, force: true });
    }
  });

  it('persists throttle across failures and does not mask a total HPT collector outage once fresh window expires', async () => {
    const dir = mkdtempSync(join(tmpdir(), 'wm-apify-outage-'));
    vi.useFakeTimers();
    vi.setSystemTime(new Date('2026-12-08T12:00:00Z'));
    vi.stubEnv('APIFY_API_TOKEN', 'test-apify-secret');
    vi.stubEnv('SERPER_API_KEY', '');
    vi.stubEnv('GOOGLE_CSE_API_KEY', '');
    vi.stubEnv('GOOGLE_CSE_CX', '');
    vi.stubEnv('META_PAGE_ID', '');
    vi.stubEnv('META_PAGE_ACCESS_TOKEN', '');
    vi.stubEnv('SEARXNG_BASE_URL', 'off');
    vi.stubEnv('GROQ_API_KEY', '');
    vi.stubEnv('GEMINI_API_KEY', '');

    let apifyCalls = 0;
    let outage = false;
    vi.stubGlobal(
      'fetch',
      vi.fn(async (url: string | URL | Request) => {
        const address = String(url);
        if (address.includes('api.apify.com')) {
          apifyCalls += 1;
          if (outage) return new Response('quota exceeded', { status: 402 });
          return new Response(
            JSON.stringify([
              {
                url: 'https://www.facebook.com/UIT.Fanpage/posts/1515918327240833',
                postId: '1515918327240833',
                timestamp: Date.now() - 60_000,
                postText: 'Trường ĐH CNTT ký kết hợp tác cùng Công nghệ Tin học HPT.',
                author: { name: 'UIT Fanpage' },
              },
            ]),
            { status: 200 },
          );
        }
        if (address.includes('dchart-api.vndirect.com.vn')) {
          return new Response(JSON.stringify({ c: [] }), { status: 200 });
        }
        return new Response('unavailable', { status: 503 });
      }),
    );
    vi.spyOn(console, 'warn').mockImplementation(() => {});

    vi.resetModules();
    const cwd = vi.spyOn(process, 'cwd').mockReturnValue(dir);
    try {
      const apifyMod = await import('../server/collectors/hpt/apify-social');
      const collector = await import('../server/collectors/hpt-company-intel');

      // Seed slot 0 directly via refreshApifySocialMentions
      await apifyMod.refreshApifySocialMentions(Date.now());
      expect(apifyCalls).toBe(1);

      // Within APIFY_FRESH_WINDOW_MS (5m later), HPT collector succeeds from fresh Apify social mention alone
      vi.setSystemTime(Date.now() + 5 * 60_000);
      const snap = await collector.fetchHptCompanyIntelligence();
      expect(snap.items).toHaveLength(1);
      expect(apifyCalls).toBe(1);

      // Move past 12h + APIFY_FRESH_WINDOW_MS into a total outage (Apify returns 402, all other sources 503)
      outage = true;
      vi.setSystemTime(Date.now() + APIFY_MIN_INTERVAL_MS + APIFY_FRESH_WINDOW_MS + 60_000);
      await apifyMod.refreshApifySocialMentions(Date.now());
      expect(apifyCalls).toBe(2);

      // Reloading 5m after the 402 error must stay throttled (0 extra Apify calls) and report outage
      vi.setSystemTime(Date.now() + 5 * 60_000);
      await expect(collector.fetchHptCompanyIntelligence(snap)).rejects.toThrow('sources failed');
      expect(apifyCalls).toBe(2);
    } finally {
      cwd.mockRestore();
      vi.useRealTimers();
      vi.unstubAllEnvs();
      vi.unstubAllGlobals();
      vi.restoreAllMocks();
      rmSync(dir, { recursive: true, force: true });
    }
  });

  it('blocks flat snake_case attached_post reshares, external_url hpt.vn cards, bare HSOC author, and pageName self-posts', () => {
    const fb = parseApifyFacebookPostsJson(
      [
        {
          url: 'https://www.facebook.com/user.one/posts/101',
          post_id: '101',
          timestamp: NOW - 60_000,
          message: 'Chia sẻ góc nhìn chuyển đổi số cùng Công nghệ Tin học HPT.',
          author: { name: 'Nguyễn Minh', url: 'https://www.facebook.com/user.one' },
          attached_post: {
            url: 'https://www.facebook.com/10006481234/posts/pfbid0xyz',
            author_name: 'HPT Vietnam Corporation',
            author_url: 'https://www.facebook.com/HPTVietnamCorp',
            text: 'Thông cáo chính thức từ HPT.',
          },
        },
        {
          url: 'https://www.facebook.com/user.two/posts/102',
          post_id: '102',
          timestamp: NOW - 60_000,
          message: 'Bài phân tích an toàn thông tin của Công nghệ Tin học HPT.',
          author: { name: 'Trần Hải', url: 'https://www.facebook.com/user.two' },
          external_url: 'https://hpt.vn/tin-tuc/bao-mat-2026',
        },
        {
          url: 'https://www.facebook.com/1000999888/posts/103',
          postId: '103',
          timestamp: NOW - 60_000,
          postText: 'Trung tâm giám sát an toàn thông tin HSOC của Công nghệ Tin học HPT cảnh báo lỗ hổng mới.',
          pageName: 'HSOC',
        },
      ],
      NOW,
    );
    expect(fb).toEqual([]);
  });

  it('retains undated background Apify posts across 5m collector ticks while rejecting >30d dated posts from masking outages', async () => {
    const dir = mkdtempSync(join(tmpdir(), 'wm-apify-retention-'));
    vi.useFakeTimers();
    vi.setSystemTime(new Date('2026-12-08T12:00:00Z'));
    vi.stubEnv('APIFY_API_TOKEN', 'test-apify-secret');
    vi.stubEnv('SERPER_API_KEY', '');
    vi.stubEnv('GOOGLE_CSE_API_KEY', '');
    vi.stubEnv('GOOGLE_CSE_CX', '');
    vi.stubEnv('META_PAGE_ID', '');
    vi.stubEnv('META_PAGE_ACCESS_TOKEN', '');
    vi.stubEnv('SEARXNG_BASE_URL', 'off');
    vi.stubEnv('GROQ_API_KEY', '');
    vi.stubEnv('GEMINI_API_KEY', '');

    let phase: 'undated' | 'stale45d' = 'undated';
    vi.stubGlobal(
      'fetch',
      vi.fn(async (url: string | URL | Request) => {
        const address = String(url);
        if (address.includes('api.apify.com')) {
          if (phase === 'undated') {
            return new Response(
              JSON.stringify([
                {
                  url: 'https://www.facebook.com/baodautu/posts/556677',
                  postId: '556677',
                  postText: 'Liên danh Viettel và Công nghệ Tin học HPT trúng gói thầu CNTT 119 tỷ đồng.',
                  author: { name: 'Báo Đầu Tư' },
                },
              ]),
              { status: 200 },
            );
          }
          return new Response(
            JSON.stringify([
              {
                id: 'old-li-1',
                linkedinUrl: 'https://www.linkedin.com/posts/vnisa-official_activity-999',
                content: 'Hiệp hội VNISA vinh danh Công nghệ Tin học HPT tại sự kiện thường niên.',
                author: { name: 'VNISA', universalName: 'vnisa-official' },
                postedAt: { timestamp: Date.now() - 45 * 86_400_000 },
              },
            ]),
            { status: 200 },
          );
        }
        if (address.includes('dchart-api.vndirect.com.vn')) {
          return new Response(JSON.stringify({ c: [] }), { status: 200 });
        }
        return new Response('unavailable', { status: 503 });
      }),
    );
    vi.spyOn(console, 'warn').mockImplementation(() => {});

    vi.resetModules();
    const cwd = vi.spyOn(process, 'cwd').mockReturnValue(dir);
    try {
      const apifyMod = await import('../server/collectors/hpt/apify-social');
      const collector = await import('../server/collectors/hpt-company-intel');

      // T0: background scrape saves an undated valid post
      await apifyMod.refreshApifySocialMentions(Date.now());
      // T0 + 5m: collector tick must still retain the undated post rather than dropping it at 30d + 5m
      vi.setSystemTime(Date.now() + 5 * 60_000);
      const snap = await collector.fetchHptCompanyIntelligence();
      expect(snap.items).toHaveLength(1);
      expect(snap.items[0].id).toBe('hpt-apify-fb:556677');
      expect(snap.items[0].dateLabel).toBe('Không rõ ngày');

      // T0 + 12h + 20m: Slot 0 fresh window expired; Slot 1 returns ONLY a 45-day-old dated post during total outage
      phase = 'stale45d';
      vi.setSystemTime(Date.now() + APIFY_MIN_INTERVAL_MS + 20 * 60_000);
      await apifyMod.refreshApifySocialMentions(Date.now());
      vi.setSystemTime(Date.now() + 60_000);
      await expect(collector.fetchHptCompanyIntelligence(snap)).rejects.toThrow('sources failed');
    } finally {
      cwd.mockRestore();
      vi.useRealTimers();
      vi.unstubAllEnvs();
      vi.unstubAllGlobals();
      vi.restoreAllMocks();
      rmSync(dir, { recursive: true, force: true });
    }
  });

  it('recovers from negative corrupted nextSlot and preserves cached slot items on non-array HTTP 200 payloads', async () => {
    const dir = mkdtempSync(join(tmpdir(), 'wm-apify-corrupt-'));
    mkdirSync(join(dir, '.cache'), { recursive: true });
    writeFileSync(
      join(dir, '.cache', 'apify-hpt.json'),
      JSON.stringify({
        lastAttemptAt: 1_000,
        nextSlot: -3.7,
        slots: {
          '0': [
            {
              id: 'hpt-apify-fb:keep1',
              title: 'Báo Đầu Tư đưa tin Công nghệ Tin học HPT trúng thầu.',
              category: 'bidding_project',
              badge: 'ĐẤU THẦU · DỰ ÁN',
              source: 'Facebook · Báo Đầu Tư',
              publishedAt: NOW - 3_600_000,
              url: 'https://www.facebook.com/baodautu/posts/keep1',
              sentiment: 'positive',
            },
          ],
        },
        slotFetchedAt: { '0': NOW - 3_600_000 },
      }),
      'utf8',
    );

    vi.stubEnv('APIFY_API_TOKEN', 'test-apify-secret');
    vi.stubGlobal(
      'fetch',
      vi.fn(async () => new Response(JSON.stringify({ error: 'temporary gateway wrapper' }), { status: 200 })),
    );
    vi.spyOn(console, 'warn').mockImplementation(() => {});

    vi.resetModules();
    const cwd = vi.spyOn(process, 'cwd').mockReturnValue(dir);
    try {
      const apifyMod = await import('../server/collectors/hpt/apify-social');
      const res = await apifyMod.refreshApifySocialMentions(NOW);
      expect(res.items).toHaveLength(1);
      expect(res.items[0].id).toBe('hpt-apify-fb:keep1');
    } finally {
      cwd.mockRestore();
      vi.unstubAllEnvs();
      vi.unstubAllGlobals();
      vi.restoreAllMocks();
      rmSync(dir, { recursive: true, force: true });
    }
  });
});

describe('HPT namesake noise', () => {
  it('rejects the unrelated "HPT AI Global" team', () => {
    expect(HPT_FALSE_POSITIVE_NOISE_RE.test('Cảm ơn các anh chị đã đồng hành cùng Team HPT AI Global')).toBe(true);
    expect(HPT_FALSE_POSITIVE_NOISE_RE.test('HPT triển khai giải pháp AI cho ngân hàng')).toBe(false);
  });
});
