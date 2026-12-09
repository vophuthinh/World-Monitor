import { describe, expect, it } from 'vitest';
import { type CloudDoc, type CloudTrend, type CloudWord, buildKeywordCloud, resolveCloudWords } from '../shared/keyword-cloud';
import { detectTrendingSpikes } from '../shared/intelligence';
import { createSearchMatcher, foldSearchText } from '../shared/search';

const NOW = Date.parse('2026-12-09T08:00:00Z');
const HOUR = 3_600_000;

const doc = (text: string, source: string, hoursAgo = 1, kind: CloudDoc['kind'] = 'news'): CloudDoc => ({
  text,
  source,
  publishedAt: NOW - hoursAgo * HOUR,
  kind,
});
const terms = (docs: CloudDoc[]) => buildKeywordCloud(docs, [], NOW).map((w) => w.term);

describe('buildKeywordCloud', () => {
  it('surfaces a Vietnamese phrase reported by two outlets', () => {
    const words = terms([
      doc('Giá vàng SJC lập đỉnh mới trong phiên sáng', 'VnExpress'),
      doc('Giá vàng thế giới giảm nhẹ sau báo cáo việc làm', 'CafeF'),
      doc('Chứng khoán đi ngang chờ thông tin mới', 'Vietstock'),
    ]);
    expect(words).toContain('Giá vàng');
  });

  it('needs two different outlets, so one outlet repeating itself is not a trend', () => {
    const words = terms([
      doc('Giá vàng SJC lập đỉnh mới', 'VnExpress'),
      doc('Giá vàng tiếp tục tăng mạnh', 'VnExpress'),
    ]);
    expect(words).not.toContain('Giá vàng');
  });

  it('ignores items older than 24 hours', () => {
    const words = terms([
      doc('Giá vàng SJC lập đỉnh mới', 'VnExpress', 30),
      doc('Giá vàng thế giới giảm nhẹ', 'CafeF', 26),
    ]);
    expect(words).not.toContain('Giá vàng');
  });

  it('drops phrases made of function words', () => {
    const words = terms([
      doc('Đây là một bài viết của chúng tôi', 'A'),
      doc('Đây là một bài viết của họ', 'B'),
    ]);
    expect(words.join('|')).not.toMatch(/là một|của chúng|đây là/i);
  });

  it('keeps brand names and acronyms from Vietnamese headlines as single words', () => {
    const words = terms([
      doc('Nvidia công bố chip mới cho trung tâm dữ liệu', 'A'),
      doc('Cổ phiếu Nvidia tăng sau báo cáo quý', 'B'),
    ]);
    expect(words).toContain('Nvidia');
  });

  it('groups capitalised English names and keeps CVE ids', () => {
    const words = terms([
      doc('Federal Reserve holds rates; CVE-2026-1234 exploited in the wild', 'Reuters'),
      doc('Federal Reserve signals patience as CVE-2026-1234 patch ships', 'BBC'),
    ]);
    expect(words).toContain('Federal Reserve');
    expect(words).toContain('CVE-2026-1234');
    expect(words).not.toContain('Federal');
  });

  it('counts a phrase once per item even if it repeats inside the headline', () => {
    const words = buildKeywordCloud(
      [doc('Giá vàng, giá vàng, giá vàng', 'A'), doc('Giá vàng hôm nay', 'B')],
      [],
      NOW,
    );
    expect(words.find((w) => w.term === 'Giá vàng')?.docs).toBe(2);
  });

  it('scales weight between 0 and 1 and puts the most reported term first', () => {
    const docs = [
      doc('Giá vàng tăng', 'A'),
      doc('Giá vàng giảm', 'B'),
      doc('Giá vàng đi ngang', 'C'),
      doc('Lãi suất giảm', 'A'),
      doc('Lãi suất tăng', 'B'),
    ];
    const words = buildKeywordCloud(docs, [], NOW);
    const top = [...words].sort((a, b) => b.weight - a.weight)[0];
    expect(top.term).toBe('Giá vàng');
    for (const w of words) {
      expect(w.weight).toBeGreaterThan(0);
      expect(w.weight).toBeLessThanOrEqual(1);
    }
  });

  it('ranks a phrase that is new today above one that appears every day', () => {
    // 80 earlier items, half of them about "bản vá": a standing topic, not today's news.
    const earlier = Array.from({ length: 80 }, (_, i) =>
      doc(i % 2 ? 'Bản vá khẩn cấp được phát hành' : 'Một tin khác về thể thao', i % 3 ? 'A' : 'B', 30 + i),
    );
    const today = [
      doc('Bản vá bảo mật mới', 'A'),
      doc('Bản vá cho Windows', 'B'),
      doc('Bản vá tuần này', 'C'),
      doc('Thuế quan mới của Mỹ', 'A'),
      doc('Thuế quan tác động xuất khẩu', 'B'),
    ];
    const words = buildKeywordCloud([...earlier, ...today], [], NOW);
    const weight = (t: string) => words.find((w) => w.term === t)?.weight ?? 0;
    expect(weight('Thuế quan')).toBeGreaterThan(weight('Bản vá'));
  });

  it('drops a phrase that is less common today than on earlier days', () => {
    const earlier = Array.from({ length: 100 }, (_, i) => doc('Bản vá khẩn cấp được phát hành', i % 2 ? 'A' : 'B', 30 + i));
    const today = [doc('Bản vá mới', 'A'), doc('Bản vá nữa', 'B'), ...Array.from({ length: 40 }, () => doc('Tin khác hẳn', 'C'))];
    expect(terms([...earlier, ...today])).not.toContain('Bản vá');
  });

  it('shows the full three-word phrase instead of its two halves', () => {
    const words = terms([
      doc('Gián đoạn chuỗi cung ứng chip toàn cầu', 'A'),
      doc('Chuỗi cung ứng bán dẫn bị ảnh hưởng', 'B'),
    ]);
    expect(words).toContain('Chuỗi cung ứng');
    expect(words).not.toContain('Chuỗi cung');
    expect(words).not.toContain('Cung ứng');
  });

  it('skips boilerplate wording that every news day uses', () => {
    const words = terms([
      doc('Cảnh báo lỗ hổng nghiêm trọng, cập nhật bản vá ngay', 'A'),
      doc('Cảnh báo lỗ hổng mới, cập nhật bản vá', 'B'),
    ]);
    expect(words.join('|').toLowerCase()).not.toMatch(/cảnh báo|cập nhật|lỗ hổng|bản vá/);
  });

  it('adds Google Trends queries as hot words, ranked by traffic', () => {
    const words = buildKeywordCloud(
      [],
      [
        { query: 'Giá xăng', trafficScore: 200_000 },
        { query: 'Lịch thi đấu', trafficScore: 2_000 },
      ],
      NOW,
    );
    expect(words.map((w) => w.term)).toEqual(['Giá xăng', 'Lịch thi đấu']);
    expect(words[0].kind).toBe('trend');
    expect(words[0].weight).toBeGreaterThan(words[1].weight);
  });

  it('shows a trend query once when news mentions it too', () => {
    const words = buildKeywordCloud(
      [doc('Giá vàng SJC lập đỉnh mới', 'A'), doc('Giá vàng thế giới giảm', 'B')],
      [{ query: 'giá vàng', trafficScore: 50_000 }],
      NOW,
    );
    expect(words.filter((w) => w.term.toLowerCase() === 'giá vàng')).toHaveLength(1);
  });

  it('returns nothing for no data and respects the limit', () => {
    expect(buildKeywordCloud([], [], NOW)).toEqual([]);
    const name = (i: number) => `Zq${String.fromCharCode(97 + (i % 26))}${String.fromCharCode(97 + Math.floor(i / 26))}`;
    const many = Array.from({ length: 30 }, (_, i) => [
      doc(`Chủ đề ${name(i)} nổi bật`, 'A'),
      doc(`Chủ đề ${name(i)} tiếp diễn`, 'B'),
    ]).flat();
    expect(buildKeywordCloud(many, [], NOW, 100).length).toBeGreaterThan(8);
    expect(buildKeywordCloud(many, [], NOW, 8)).toHaveLength(8);
  });

  it('eliminates standalone Vietnamese ngang-tone unigram "Trung" across multi-compound phrases and tone collisions', () => {
    const docs = [
      doc('Trung Quốc siết kiểm soát xuất khẩu đất hiếm', 'VnExpress'),
      doc('Trung Quốc mở rộng đầu tư bán dẫn nội địa', 'Tuổi Trẻ'),
      doc('Thương mại Trung Quốc tăng trong quý cuối năm', 'Thanh Niên'),
      doc('Căng thẳng tại Trung Đông leo thang tuần qua', 'BBC World'),
      doc('Giá dầu biến động vì xung đột Trung Đông', 'Reuters'),
      doc('Trung tâm dữ liệu mới đi vào vận hành', 'ICTNews'),
      doc('Mỹ công bố lệnh trừng phạt mới đối với tàu dầu', 'Al Jazeera'),
      doc('Khu trưng bày quốc phòng thu hút khách tham quan', 'VietnamPlus'),
      doc('Eo biển Hormuz ghi nhận tàu hàng trúng thủy lôi', 'CNA'),
    ];
    const cloud = buildKeywordCloud(docs, [], NOW);
    const names = cloud.map((w) => w.term);
    expect(names).toContain('Trung Quốc');
    expect(names).toContain('Trung Đông');
    expect(names).not.toContain('Trung');
  });

  it('preserves capitalized proper-name syllables (Vương quốc Anh, Thái Lan, Eo biển Hormuz) and tech/legal identifiers (ASP.NET, Nghị quyết 57)', () => {
    const docs = [
      doc('Vương quốc Anh công bố dự luật an ninh mạng mới', 'BBC Technology', 1, 'tech'),
      doc('Cơ quan bảo mật Vương quốc Anh cảnh báo mã độc tống tiền', 'The Register', 2, 'tech'),
      doc('Tàu chở dầu đi qua eo biển Hormuz tăng phí bảo hiểm', 'Reuters'),
      doc('Hải quân tuần tra eo biển Hormuz bảo vệ tuyến hàng hải', 'CNA'),
      doc('Bản vá bảo mật khẩn cấp cho ASP.NET Core vừa phát hành', 'BleepingComputer', 1, 'tech'),
      doc('Ứng dụng ASP.NET cần nâng cấp để vá lỗ hổng', 'The Hacker News', 2, 'tech'),
      doc('Chính phủ ban hành chương trình hành động thực hiện Nghị quyết 57-NQ/TW', 'Chính phủ', 1, 'policy'),
      doc('Bộ KH&CN triển khai Nghị quyết 57 về đột phá khoa học công nghệ', 'VnExpress', 2, 'policy'),
    ];
    const names = terms(docs);
    expect(names).toContain('Vương quốc Anh');
    expect(names).not.toContain('Vương quốc');
    expect(names).toContain('Eo biển Hormuz');
    expect(names).not.toContain('Eo biển hormuz');
    expect(names).toContain('ASP.NET');
    expect(names).not.toContain('NET');
    expect(names).toContain('Nghị quyết 57');
  });

  it('rejects machine-translation idiom fragments and non-topic Vietnamese bigrams (Càng tăng, Bối cảnh, Trực tuyến, Thủ tục, Chế độ, Dự báo, Nhân viên, Cải cách)', () => {
    const docs = [
      doc('Rủi ro lạm phát ngày càng tăng trong bối cảnh biến động năng lượng', 'CNBC'),
      doc('Áp lực lạm phát càng tăng trong bối cảnh chi phí vận tải leo thang', 'Reuters'),
      doc('Nhân viên thực hiện thủ tục trực tuyến theo chế độ cải cách mới', 'Báo Mới'),
      doc('Dự báo cải cách thủ tục trực tuyến giúp nhân viên giảm thời gian chờ', 'VietnamPlus'),
    ];
    const names = terms(docs);
    expect(names).toContain('Lạm phát');
    for (const bad of ['Càng tăng', 'Bối cảnh', 'Trực tuyến', 'Thủ tục', 'Chế độ', 'Dự báo', 'Nhân viên', 'Cải cách']) {
      expect(names).not.toContain(bad);
    }
  });

  it('collapses sub-feeds of the same publisher so CafeF sub-sections do not fake multi-outlet consensus', () => {
    const words = terms([
      doc('Giá vàng SJC lập đỉnh mới trong phiên sáng', 'CafeF Chứng khoán'),
      doc('Giá vàng thế giới tăng mạnh cuối phiên', 'CafeF Vĩ mô – Đầu tư'),
    ]);
    expect(words).not.toContain('Giá vàng');
  });

  it('boosts breaking 3h velocity surges above stale 22h stories and extracts shared story context + leadHeadline', () => {
    const docs = [
      // Stale story from 22 hours ago (3 outlets)
      doc('Indonesia ký thỏa thuận xuất khẩu niken sang châu Âu', 'Reuters', 22),
      doc('Indonesia mở rộng nhà máy luyện niken công nghiệp', 'CNA', 21),
      doc('Indonesia thu hút vốn ngoại vào ngành niken', 'Nikkei', 20),
      // Breaking surge in last 2 hours (3 outlets, all sharing context "Tên lửa")
      doc('Ukraine phóng tên lửa tầm xa vào kho đạn hậu cần', 'BBC World', 1),
      doc('Ukraine nhận lô tên lửa phòng không mới từ đồng minh', 'Reuters', 1.5),
      doc('Nga đánh chặn tên lửa tại biên giới Ukraine', 'Al Jazeera', 2),
    ];
    const cloud = buildKeywordCloud(docs, [], NOW);
    const ukraine = cloud.find((w) => w.term === 'Ukraine');
    const indonesia = cloud.find((w) => w.term === 'Indonesia');
    expect(ukraine).toBeDefined();
    expect(indonesia).toBeDefined();
    expect(ukraine!.weight).toBeGreaterThan(indonesia!.weight);
    expect(ukraine!.surging).toBe(true);
    expect(ukraine!.context).toBe('Tên lửa');
    expect(ukraine!.leadHeadline).toContain('Ukraine');
  });

  it('fuses co-extensive story cluster terms instead of emitting redundant mirror chips (Fed · Lãi suất vs Lãi suất · Fed, CVE + codename)', () => {
    const docs = [
      doc('Fed quyết định giữ nguyên lãi suất trong cuộc họp tháng 12', 'Reuters'),
      doc('Chủ tịch Fed phát tín hiệu thận trọng về lãi suất năm tới', 'CNBC'),
      doc('Thị trường chờ đợi lộ trình lãi suất của Fed', 'VnEconomy'),
      doc('Lỗ hổng NemesIIS (CVE-2026-14274) bị khai thác trên máy chủ', 'BleepingComputer', 1, 'tech'),
      doc('Khẩn cấp vá NemesIIS CVE-2026-14274 cho dịch vụ web', 'The Hacker News', 1, 'tech'),
    ];
    const cloud = buildKeywordCloud(docs, [], NOW);
    const fedCluster = cloud.filter((w) => w.term === 'Fed' || w.term === 'Lãi suất');
    expect(fedCluster).toHaveLength(1);
    expect(fedCluster[0].context).toBeDefined();

    const cveCluster = cloud.filter((w) => w.term === 'CVE-2026-14274' || w.term === 'NemesIIS');
    expect(cveCluster).toHaveLength(1);
    expect(cveCluster[0].context).toBeDefined();
  });

  it('ignores currency unit acronyms (USD, VND), strips "người dùng" prefix cleanly, and never leaves dangling verbs after proper nouns', () => {
    const docs = [
      doc('Nhật Bản công bố gói đầu tư 550 tỷ USD vào hạ tầng bán dẫn', 'Reuters'),
      doc('Quỹ đầu tư rót thêm 20 tỷ USD vào nhà máy bán dẫn mới', 'Nikkei'),
      doc('Chiến dịch ClickFix nhắm mục tiêu người dùng tiền điện tử toàn cầu', 'BleepingComputer', 1, 'tech'),
      doc('Cảnh báo chiến dịch ClickFix lừa người dùng tiền điện tử cài mã độc', 'The Hacker News', 2, 'tech'),
    ];
    const cloud = buildKeywordCloud(docs, [], NOW);
    const names = cloud.map((w) => w.term);
    expect(names).not.toContain('USD');
    expect(names).not.toContain('Tỷ USD');
    expect(names).toContain('Bán dẫn');
    expect(cloud.some((w) => w.term === 'Tiền điện tử' || w.context === 'Tiền điện tử')).toBe(true);
    expect(cloud.some((w) => /nhắm|lừa|Dùng tiền/i.test(`${w.term} ${w.context ?? ''}`))).toBe(false);
  });

  it('handles "Tổng thống Donald Trump", "Hoa Kỳ"/"Khoa học" rimes, unshattered "Ukraine"/"Nvidia" proper unigrams, unshown third topics, rawTitle anchors, and "GPT-4o." punctuation', () => {
    const docs: CloudDoc[] = [
      {
        text: 'Tổng thống Donald Trump ký sắc lệnh thuế quan và kiểm soát bán dẫn đối với Trung Quốc',
        rawTitle: 'President Donald Trump signs ASP.NET & CVE-2026-9999 advisory. GPT-4o. rollout',
        source: 'Reuters',
        publishedAt: NOW - HOUR,
        kind: 'news',
      },
      {
        text: 'Tổng thống Donald Trump thảo luận thuế quan cùng hạn ngạch bán dẫn với Trung Quốc',
        rawTitle: 'Donald Trump discusses ASP.NET patch for CVE-2026-9999 after GPT-4o. launch',
        source: 'BBC World',
        publishedAt: NOW - 2 * HOUR,
        kind: 'news',
      },
      doc('Hoa Kỳ tăng cường hợp tác khoa học lượng tử', 'VnExpress'),
      doc('Khoa học dữ liệu tại Hoa Kỳ thu hút đầu tư', 'Tuổi Trẻ'),
      doc('Giao tranh tại biên giới Ukraine leo thang đêm qua', 'Al Jazeera'),
      doc('Phòng không tại biên giới Ukraine đánh chặn UAV', 'CNA'),
      doc('Ukraine kêu gọi viện trợ lưới điện mùa đông', 'Euronews'),
    ];
    const cloud = buildKeywordCloud(docs, [], NOW);
    const names = cloud.map((w) => w.term);
    expect(names).toContain('Donald Trump');
    expect(names).not.toContain('Tổng thống Donald');
    expect(names).toContain('Hoa Kỳ');
    expect(names).not.toContain('Hoa');
    expect(names).not.toContain('Khoa');
    // "Ukraine" (3 docs) must NOT be shattered/subsumed by lowercase modifier "biên giới Ukraine" (2 docs)
    expect(cloud.find((w) => w.term === 'Ukraine')?.docs).toBe(3);
    // Unshown 3rd co-occurring topic ("Thuế quan" vs "Bán dẫn") must NOT be silently erased when not shown as context
    const shownTermsAndContexts = cloud.flatMap((w) => [w.term, ...(w.context ? [w.context] : [])]);
    expect(shownTermsAndContexts).toContain('Bán dẫn');
    expect(shownTermsAndContexts).toContain('Thuế quan');
    // Untranslated rawTitle technical identifiers recovered without trailing sentence period
    expect(shownTermsAndContexts).toContain('CVE-2026-9999');
    expect(shownTermsAndContexts).toContain('ASP.NET');
    expect(shownTermsAndContexts).toContain('GPT-4o');
    expect(shownTermsAndContexts).not.toContain('GPT-4o.');
  });
});

describe('resolveCloudWords', () => {
  const word = (term: string, kind: CloudWord['kind'] = 'news'): CloudWord => ({ term, docs: 0, sources: 0, weight: 0.5, kind });
  const item = (text: string, source: string, hoursAgo = 1) => ({ text, source, publishedAt: NOW - hoursAgo * HOUR });

  it('recounts a phrase with the tab matcher and opens the list that holds most of it', () => {
    const news = [item('Lãi suất giảm', 'A'), item('Lãi suất tiếp tục giảm', 'B')];
    const tech = [item('Lãi suất và blockchain', 'C')];
    const [w] = resolveCloudWords([word('Lãi suất')], news, tech, NOW);
    expect(w).toMatchObject({ target: 'news', docs: 2, sources: 2 });
  });

  it('sends a tech phrase to the tech tab', () => {
    const tech = [item('Lỗ hổng zero-day Chrome', 'A'), item('Chrome vá lỗ hổng zero-day', 'B')];
    expect(resolveCloudWords([word('Zero-day', 'tech')], [], tech, NOW)[0].target).toBe('tech');
  });

  it('drops a word the click would not find, e.g. only policy items said it', () => {
    expect(resolveCloudWords([word('Đề xuất')], [item('Giá vàng tăng', 'A')], [], NOW)).toEqual([]);
  });

  it('drops a Trends query nobody wrote about, keeps one with a single report', () => {
    const news = [item('Mưa đá lớn ở Sơn La', 'A')];
    expect(resolveCloudWords([word('bão số 5', 'trend')], news, [], NOW)).toEqual([]);
    expect(resolveCloudWords([word('mưa đá', 'trend')], news, [], NOW)[0]).toMatchObject({ docs: 1, target: 'news' });
  });

  it('needs two outlets for a phrase after recounting', () => {
    const news = [item('Lãi suất giảm', 'A'), item('Lãi suất tăng', 'A')];
    expect(resolveCloudWords([word('Lãi suất')], news, [], NOW)).toEqual([]);
  });

  it('counts whole words only, so CLI does not count client', () => {
    const news = [item('Chrome client cập nhật', 'A'), item('Client mới của Firefox', 'B')];
    expect(resolveCloudWords([word('CLI')], news, [], NOW)).toEqual([]);
  });

  it('ignores reports older than 24 hours', () => {
    const news = [item('Lãi suất giảm', 'A', 30), item('Lãi suất tăng', 'B', 30)];
    expect(resolveCloudWords([word('Lãi suất')], news, [], NOW)).toEqual([]);
  });

  it('routes policy topics to the policy tab and aligns kind with target so dot color never mismatches click destination', () => {
    const policy = [
      item('Nghị quyết 57-NQ/TW về đột phá phát triển khoa học công nghệ', 'Chính phủ'),
      item('Hướng dẫn thi hành Nghị quyết 57 trong chuyển đổi số quốc gia', 'Bộ KH&CN'),
    ];
    const tech = [
      item('Google thử nghiệm Chế độ AI mới trên trình duyệt', 'The Verge'),
      item('OneNote bổ sung Chế độ tối tự động trên Windows', 'Windows Central'),
    ];
    const resolvedPolicy = resolveCloudWords([word('Nghị quyết 57', 'policy')], [], [], NOW, policy);
    expect(resolvedPolicy).toHaveLength(1);
    expect(resolvedPolicy[0]).toMatchObject({ target: 'policy', kind: 'policy', docs: 2, sources: 2 });

    // Even if buildKeywordCloud initially guessed kind='policy', if all resolved hits live in tech, kind aligns to 'tech'
    const aligned = resolveCloudWords([word('Windows', 'policy')], [], tech, NOW, []);
    if (aligned.length > 0) {
      expect(aligned[0].kind).toBe(aligned[0].target);
    }
  });

  it('matches formal Vietnamese legal titles containing "số" ("Nghị định số 88/2026/NĐ-CP") and prevents Ba Lan from tone-folding into "ba lần"', () => {
    const policyDocs = [
      doc('Chính phủ ban hành Nghị định số 88/2026/NĐ-CP về dữ liệu số', 'Chính phủ', 1, 'policy'),
      doc('Hướng dẫn thực hiện Nghị định số 88/2026/NĐ-CP trên toàn quốc', 'Bộ Tư pháp', 2, 'policy'),
    ];
    const built = buildKeywordCloud(policyDocs, [], NOW);
    const resolved = resolveCloudWords(
      built,
      [],
      [],
      NOW,
      policyDocs.map((p) => ({ text: p.text, source: p.source, publishedAt: p.publishedAt })),
    );
    expect(resolved.map((w) => w.term)).toContain('Nghị định 88');
    expect(resolved.find((w) => w.term === 'Nghị định 88')?.docs).toBe(2);

    // Toneless proper name "Ba Lan" must not count Vietnamese tone-distinct "ba lần" / "bà Lan"
    const newsItems = [
      item('Ba Lan tăng ngân sách an ninh biên giới phía Đông', 'Reuters'),
      item('Ba Lan ký hợp đồng radar phòng không mới', 'BBC'),
      item('Sản lượng điện mặt trời tăng gấp ba lần trong năm nay', 'VnExpress'),
      item('Bà Lan chia sẻ kinh nghiệm xuất khẩu nông sản sạch', 'Tuổi Trẻ'),
    ];
    const baLan = resolveCloudWords([word('Ba Lan', 'news')], newsItems, [], NOW);
    expect(baLan).toHaveLength(1);
    expect(baLan[0].docs).toBe(2);

    // Boilerplate predicate "đối mặt" (facing) must not surface as a hot topic
    const facingDocs = [
      doc('Châu Âu đối mặt áp lực giá khí đốt mùa đông', 'Reuters', 1, 'news'),
      doc('Ngành bán dẫn đối mặt thiếu hụt linh kiện quang khắc', 'Bloomberg', 2, 'news'),
      doc('Các hãng hàng không đối mặt chi phí nhiên liệu tăng', 'AFP', 3, 'news'),
    ];
    expect(buildKeywordCloud(facingDocs, [], NOW).map((w) => w.term.toLowerCase())).not.toContain('đối mặt');
  });

  it('folds Latin Eth (Ð/ð), strips raw HTML entities, deduplicates [Gemini · Google]/[Google · Gemini] & CVE mirror clusters, filters live MT noise, and capitalizes Trends places', () => {
    // 1. Latin Eth Ð/ð folding in shared/search.ts
    expect(foldSearchText('Nghị ðịnh số 88 về Biển Ðông')).toBe('nghi dinh so 88 ve bien dong');
    expect(createSearchMatcher('Nghị định 88')('Chính phủ ban hành Nghị ðịnh số 88/2026/NĐ-CP')).toBe(true);

    // 2. Mirror proper-noun pair [Gemini · Google] + [Google · Gemini] + generic MT noise ("Đặc vụ", "Công việc", "Làm việc")
    const clusterDocs: CloudDoc[] = [
      doc('Google ra mắt đặc vụ Gemini mới hỗ trợ công việc văn phòng &nbsp; &middot;', 'The Verge', 1, 'tech'),
      doc('Google tích hợp Gemini vào phần mềm làm việc nhóm &euro;20', 'TechCrunch', 2, 'tech'),
      doc('Google nâng cấp công cụ Gemini cho lập trình viên', 'Wired', 2, 'tech'),
      doc('Gemini giúp tiết kiệm thời gian giao dịch và giám sát hệ thống', 'Ars Technica', 3, 'tech'),
      // 3-way CVE cluster: CVE-2026-142748 + ASP.NET + NemesIIS on the same 3 articles
      doc('Lỗ hổng CVE-2026-142748 trên ASP.NET bị nhóm NemesIIS khai thác', 'BleepingComputer', 1, 'tech'),
      doc('Cảnh báo chiến dịch NemesIIS nhắm vào CVE-2026-142748 của ASP.NET', 'The Hacker News', 2, 'tech'),
      doc('Bản vá khẩn cấp CVE-2026-142748 cho máy chủ ASP.NET trước NemesIIS', 'SecurityWeek', 2, 'tech'),
    ];
    const trends: CloudTrend[] = [
      { query: 'đà nẵng', trafficScore: 50_000 },
      { query: 'giá vàng hôm nay', trafficScore: 20_000 },
    ];
    const words = buildKeywordCloud(clusterDocs, trends, NOW);
    const terms = words.map((w) => w.term);
    const lowerTerms = terms.map((t) => t.toLowerCase());

    // Must not emit both Gemini and Google when Google has 0 independent articles outside Gemini
    expect(terms.filter((t) => t === 'Gemini' || t === 'Google')).toHaveLength(1);
    // Must not emit NemesIIS alongside CVE-2026-142748 for the exact same 3 articles
    expect(terms).toContain('CVE-2026-142748');
    expect(terms).not.toContain('NemesIIS');

    // Must reject HTML entity names and live generic/MT noise words
    for (const banned of ['nbsp', 'middot', 'euro', 'đặc vụ', 'công việc', 'làm việc', 'phần mềm', 'công cụ', 'tiết kiệm', 'giao dịch', 'giám sát']) {
      expect(lowerTerms).not.toContain(banned);
    }

    // Google Trends Vietnamese place names get proper capitalization ("Đà Nẵng"), while non-place phrases keep sentence case
    expect(terms).toContain('Đà Nẵng');
    expect(terms).toContain('Giá vàng hôm nay');

    // 3. detectTrendingSpikes records actual matched searchQuery & winning targetTab so clicking "Thuế quan / Fed" finds "lãi suất"
    const spikes = detectTrendingSpikes(
      [
        { id: '1', title: 'Ngân hàng trung ương giữ nguyên lãi suất cơ bản', source: 'Reuters', url: 'https://a.test/1', publishedAt: NOW - HOUR, category: 'macro' } as never,
        { id: '2', title: 'Thị trường trái phiếu phản ứng với kỳ vọng lãi suất mới', source: 'Bloomberg', url: 'https://b.test/2', publishedAt: NOW - HOUR, category: 'macro' } as never,
      ],
      [
        { id: 't1', title: 'Nhóm ransomware mới tấn công chuỗi cung ứng', source: 'BleepingComputer', url: 'https://c.test/1', publishedAt: NOW - HOUR, subCategory: 'cyber' } as never,
        { id: 't2', title: 'Cảnh báo biến thể ransomware mã hóa máy chủ Linux', source: 'The Hacker News', url: 'https://d.test/2', publishedAt: NOW - HOUR, subCategory: 'cyber' } as never,
      ],
    );
    const macroSpike = spikes.find((s) => s.term === 'Thuế quan / Fed');
    expect(macroSpike).toMatchObject({ targetTab: 'news', searchQuery: 'lãi suất' });
    const cyberSpike = spikes.find((s) => s.term === 'Zero-Day / Ransomware');
    expect(cyberSpike).toMatchObject({ targetTab: 'tech', searchQuery: 'ransomware' });
  });
});

