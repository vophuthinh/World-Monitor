# Apify Facebook & LinkedIn HPT Mentions Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Add non-blocking, disk-throttled Apify scraping for third-party public Facebook and LinkedIn posts mentioning HPT into World Monitor's `hpt-intel` collector while strictly blocking HPT's own posts/reshares and staying under \$1.50/month on the \$5.00 Free plan.

**Architecture:** `server/collectors/hpt/sources.ts` parses raw dataset JSON from `scraper_one~facebook-posts-search` and `harvestapi~linkedin-post-search` with a 3-layer block against HPT-authored and HPT-reshared posts. `server/collectors/hpt/apify-social.ts` follows the non-blocking background-refresh pattern in `ct-radar.ts`, persisting a 12-hour round-robin schedule in `.cache/apify-hpt.json` and feeding `{ items, freshItems }` into `fetchHptCompanyIntelligence`.

**Tech Stack:** TypeScript, Node.js (`node:fs`), Vitest (`vi.useFakeTimers`, `vi.stubGlobal`).

**Spec:** `docs/superpowers/specs/2026-12-08-hpt-apify-social-design.md`

## Global Constraints

- `APIFY_API_TOKEN` lives only in local `.env` (gitignored); `.env.example` holds only `APIFY_API_TOKEN=`.
- Never pass `APIFY_API_TOKEN` in URL query parameters; always send `Authorization: Bearer <token>` so HTTP error logs cannot leak the secret.
- Only two keyless/cookie-free Actors are called: `scraper_one~facebook-posts-search` (slot `0`) and `harvestapi~linkedin-post-search` (slot `1`).
- Minimum interval between runs: `APIFY_MIN_INTERVAL_MS = 12 * 3_600_000` (12h per slot = 1 Facebook + 1 LinkedIn run per 24h), `maxResults = 8` per run, and `maxTotalChargeUsd=0.04` on the Apify endpoint URL.
- Never retain posts authored by HPT or reshares/reposts whose original post was authored by HPT.

## Review Focus

1. **Opaque numeric/activity post URLs authored by HPT or third-party reshares of HPT posts:** A Facebook post at `https://www.facebook.com/10006481234/posts/pfbid0xyz` with `author.name = "HPT Vietnam Corporation"`, or a user reshare where `sharedPost.author.profileUrl = "https://www.facebook.com/HPTVietnamCorp"` (or LinkedIn `resharedPost.author.universalName = "hpt-vietnam-corporation"`), must be rejected (`[]`).
2. **Secret isolation & retry throttling on HTTP failure:** When Apify returns `402`/`503` or times out, the request URL must contain no token, `lastAttemptAt` must already be persisted in `.cache/apify-hpt.json`, and subsequent 5-minute ticks / module reloads within 12 hours must not re-call Apify.
3. **Concurrent collector ticks while a 15–45s Apify run is in flight:** Calling `getOptionalApifySocialMentions` repeatedly before the background `fetch` resolves must spawn only 1 HTTP call (`inFlight` guard).
4. **Expired cache during total upstream outage:** Cached Apify items older than `APIFY_FRESH_WINDOW_MS` (`15 * 60_000`) must return `freshItems: []` so `fetchHptCompanyIntelligence` still throws `'sources failed'` when all live sources are down.
5. **Malformed or undated dataset items:** Non-array responses (`{ error: 'quota' }`), items missing text/URL, or posts without a valid timestamp must never throw; undated valid posts fall back to `publishedAt = fallbackNow - 30 * 86_400_000` and `dateLabel = 'Không rõ ngày'` instead of faking a breaking timestamp.

---

### Task 1: 3-Layer Filtered Apify Facebook & LinkedIn Parsers

**Files:**
- Modify: `server/collectors/hpt/sources.ts`
- Test: `tests/hpt-apify.test.ts`

**Interfaces:**
- Consumes: `isAuthenticHptMention`, `isHptSelfSocialPost`, `classifyHptExternalItem`, `HPT_SELF_SOCIAL_URL_RE` from `server/collectors/hpt/config.ts`; `HptCompanyItem` from `@shared/types`.
- Produces (exported from `server/collectors/hpt/sources.ts`):
  - `parseApifyFacebookPostsJson(payload: unknown, fallbackNow?: number): HptCompanyItem[]`
  - `parseApifyLinkedinPostsJson(payload: unknown, fallbackNow?: number): HptCompanyItem[]`

- [ ] **Step 1: Write the failing parser tests in `tests/hpt-apify.test.ts`**

```ts
import { describe, expect, it } from 'vitest';
import {
  parseApifyFacebookPostsJson,
  parseApifyLinkedinPostsJson,
} from '../server/collectors/hpt/sources';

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
          linkedinUrl: 'https://www.linkedin.com/posts/vnisa-official_cybersecurity-activity-7330988768578920448-AbCd',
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
      ],
      NOW,
    );
    expect(undated).toHaveLength(1);
    expect(undated[0].dateLabel).toBe('Không rõ ngày');
    expect(undated[0].publishedAt).toBe(NOW - 30 * 86_400_000);
  });
});
```

- [ ] **Step 2: Run test to verify it fails**

Run: `npx vitest run tests/hpt-apify.test.ts` (in `/Users/vophuthinh/Code/worldmonitor`)
Expected: FAIL with `parseApifyFacebookPostsJson is not a function` / export missing.

- [ ] **Step 3: Implement `parseApifyFacebookPostsJson` and `parseApifyLinkedinPostsJson` in `server/collectors/hpt/sources.ts`**

Add internal helper `isApifyOfficialHptActor(actor: unknown)` and `isApifyHptReshare(entry: Record<string, unknown>)` checking:
- URL fields (`profileUrl`, `linkedinUrl`, `url`, `website`) against `hpt.vn` and `HPT_SELF_SOCIAL_URL_RE`.
- Handle fields (`publicIdentifier`, `universalName`) against `/^(?:hpt(?:[-_.]?(?:vietnam(?:[-_.]?corp(?:oration)?)?|vn|corp|cyber(?:[-_.]?security)?|careers?|group))?|life[-_.]?at[-_.]?hpt|tuyen[-_.]?dung[-_.]?hpt|hsoc(?:[-_.]?vietnam)?)$/i`.
- Name field (`name`) against `/^(?:hpt|hpt\s+corp(?:oration)?)$/i` or `/\b(?:hpt\s+vietnam(?:\s+corporation)?|công\s+ty\s+(?:cổ\s+phần\s+|cp\s+)?(?:dịch\s+vụ\s+)?công\s+nghệ\s+tin\s+học\s+hpt|công\s+nghệ\s+tin\s+học\s+hpt|life\s+at\s+hpt|hpt\s+cyber\s*security|hsoc\s+vietnam|tuyển\s+dụng\s+hpt)\b/i`.
- Reshare wrappers (`sharedPost`, `resharedPost`, `repostedPost`, `originalPost`) for official actor, official URL, or `isHptSelfSocialPost`.
- Normalize timestamps (supporting ms numbers, second numbers `* 1000`, or ISO strings within `(946_684_800_000, fallbackNow + 86_400_000]`; otherwise `{ publishedAt: fallbackNow - 30 * 86_400_000, dateLabel: 'Không rõ ngày' }`).
- Truncate `title` at 150 chars (`...` at 147) while passing full decoded text as `snippet` into `isHptSelfSocialPost`, `isAuthenticHptMention`, and `classifyHptExternalItem`.

- [ ] **Step 4: Run test to verify it passes**

Run: `npx vitest run tests/hpt-apify.test.ts`
Expected: PASS (3/3 tests passing).

- [ ] **Step 5: Commit**

```bash
git -C /Users/vophuthinh/Code/worldmonitor add server/collectors/hpt/sources.ts tests/hpt-apify.test.ts
git -C /Users/vophuthinh/Code/worldmonitor commit -m "feat(hpt): add 3-layer filtered Apify Facebook and LinkedIn parsers"
```

---

### Task 2: Non-Blocking Disk-Throttled Apify Fetcher & Collector Integration

**Files:**
- Create: `server/collectors/hpt/apify-social.ts`
- Modify: `server/collectors/hpt-company-intel.ts`
- Modify: `.env.example`
- Modify: `AGENTS.md`
- Test: `tests/hpt-apify.test.ts`

**Interfaces:**
- Consumes: `parseApifyFacebookPostsJson`, `parseApifyLinkedinPostsJson` from `server/collectors/hpt/sources.ts`; `fetchJsonWithTimeout`, `DEFAULT_BROWSER_UA` from `server/lib/http.ts`.
- Produces (exported from `server/collectors/hpt/apify-social.ts`):
  - `APIFY_MIN_INTERVAL_MS = 12 * 3_600_000`
  - `APIFY_FRESH_WINDOW_MS = 15 * 60_000`
  - `refreshApifySocialMentions(now?: number): Promise<{ items: HptCompanyItem[]; freshItems: HptCompanyItem[] }>`
  - `getOptionalApifySocialMentions(now?: number): { items: HptCompanyItem[]; freshItems: HptCompanyItem[] }`
  - `resetApifySocialCacheForTest(): void`

- [ ] **Step 1: Append failing throttle, header-security, concurrency, and outage tests to `tests/hpt-apify.test.ts`**

Add tests covering:
1. `getOptionalApifySocialMentions` returns `{ items: [], freshItems: [] }` immediately when `APIFY_API_TOKEN` is unset without calling `fetch`.
2. When `APIFY_API_TOKEN` is set, calling `getOptionalApifySocialMentions(now)` returns immediately without blocking, sends `Authorization: Bearer test-apify-secret` (and `String(url)` does **not** contain `test-apify-secret`, while containing `maxTotalChargeUsd=0.04`), alternates Slot `0` (`scraper_one~facebook-posts-search`) and Slot `1` (`harvestapi~linkedin-post-search`) across 12-hour intervals, and prevents duplicate calls across concurrent ticks and `vi.resetModules()` reloads.
3. On HTTP `503` / `402` failure, `lastAttemptAt` is persisted to `.cache/apify-hpt.json` so reloads 5 minutes later make `0` additional Apify calls, and once cached items are older than `15 * 60_000` (`APIFY_FRESH_WINDOW_MS`), `fetchHptCompanyIntelligence(previous)` throws `'sources failed'` when all live upstream sources are down.

- [ ] **Step 2: Run test to verify it fails**

Run: `npx vitest run tests/hpt-apify.test.ts`
Expected: FAIL with `Cannot find module '../server/collectors/hpt/apify-social'`.

- [ ] **Step 3: Implement `server/collectors/hpt/apify-social.ts` and wire into `server/collectors/hpt-company-intel.ts`, `.env.example`, and `AGENTS.md`**

In `server/collectors/hpt/apify-social.ts`:
- Resolve cache path dynamically via `resolve(process.cwd(), '.cache', 'apify-hpt.json')` so `process.cwd()` spies in tests isolate temp directories cleanly.
- Define 2 rotating slots:
  - Slot `0`: actor `scraper_one~facebook-posts-search`, body `{ query: '"Công nghệ Tin học HPT"', resultsCount: 8, searchType: 'latest' }`, parser `parseApifyFacebookPostsJson`.
  - Slot `1`: actor `harvestapi~linkedin-post-search`, body `{ searchQueries: ['"Công nghệ Tin học HPT"'], maxPosts: 8, postedLimit: 'month', sortBy: 'date' }`, parser `parseApifyLinkedinPostsJson`.
- Call `https://api.apify.com/v2/acts/${slotConfig.actorId}/run-sync-get-dataset-items?timeout=50&maxTotalChargeUsd=0.04&format=json&clean=true` via `fetchJsonWithTimeout` (`method: 'POST'`, `timeoutMs: 60_000`, `retries: 0`, `headers: { Authorization: \`Bearer \${token}\`, 'Content-Type': 'application/json' }`).
- Persist `lastAttemptAt = now` to `.cache/apify-hpt.json` *before* starting the network request and guard with `inFlightPromise` so concurrent ticks never double-fire; advance `nextSlot = (slot + 1) % 2` in `finally` (or on completion) and re-filter cached slots through `!isHptSelfSocialPost` when reading from disk.
- Compute `freshItems` as slots where `now - slotFetchedAt[slot] <= APIFY_FRESH_WINDOW_MS`.

In `server/collectors/hpt-company-intel.ts`:
- Call `const apifySocial = getOptionalApifySocialMentions(now);` alongside the existing optional sources; push `apifySocial.items` into `rawCollected`, and when `apifySocial.freshItems.length > 0`, increment `sourceCount += 1` and push `apifySocial.freshItems` into `freshCollected`.

In `.env.example` and `AGENTS.md`:
- Add `# APIFY_API_TOKEN=` under section `# 7. Optional Free HPT Social Listening Extensions` in `.env.example` and list `APIFY_API_TOKEN` in `AGENTS.md` line 37.

- [ ] **Step 4: Run tests and typecheck to verify everything passes**

Run: `npx vitest run tests/hpt-apify.test.ts tests/hpt-serper-throttle.test.ts tests/hpt-and-econ-rss.test.ts && npm run typecheck`
Expected: PASS (all tests green, `tsc --noEmit` exit `0`).

- [ ] **Step 5: Commit**

```bash
git -C /Users/vophuthinh/Code/worldmonitor add server/collectors/hpt/apify-social.ts server/collectors/hpt-company-intel.ts .env.example AGENTS.md tests/hpt-apify.test.ts
git -C /Users/vophuthinh/Code/worldmonitor commit -m "feat(hpt): integrate non-blocking throttled Apify FB & LinkedIn collector"
```
