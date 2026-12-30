import { describe, expect, it } from 'vitest';
import { buildTimLuatLookupUrl } from '../client/src/components/right-panel/PolicyLegalTab';
import { areSameNewsStory, deduplicateNewsItems } from '../server/collectors/polymarket-news';
import {
  classifyVietnameseLegalDoc,
  computeLegalEffectiveStatus,
  deduplicatePolicyLegalItems,
  extractVietnameseEffectiveDate,
  extractVietnameseLegalRelations,
  normalizeVietnameseLegalText,
  parseCongBaoOrLegalRss,
  parseMstVanBanHtml,
  parseVanBanChinhPhuDetailHtml,
  parseVanBanChinhPhuHtml,
} from '../server/collectors/vietnam-policy-legal';
import { parseFeedDate } from '../server/lib/feed-date';
import {
  normalizeRedditPosts,
} from '../server/realtime/news-stream';

describe('Vietnam Policy & Legal Radar + Open OSINT (SNAPI, Reddit JSON, Google News RSS)', () => {
  it('classifies Vietnamese legal document codes (NĐ-CP, NQ-TW, NQ-CP, QH15, QĐ-TTg) via Regex accurately', () => {
    const nd = classifyVietnameseLegalDoc(
      'Nghị định số 415/2026/NĐ-CP quy định xử phạt vi phạm hành chính trong lĩnh vực khoa học và công nghệ',
    );
    expect(nd.docCode).toBe('415/2026/NĐ-CP');
    expect(nd.docType).toBe('nghi_dinh');
    expect(nd.typeBadge).toBe('NGHỊ ĐỊNH');
    expect(nd.sector).toContain('Khoa học');

    const nq57 = classifyVietnameseLegalDoc(
      'Triển khai Nghị quyết số 57-NQ/TW về đột phá phát triển khoa học, công nghệ, đổi mới sáng tạo và chuyển đổi số quốc gia',
    );
    expect(nq57.docCode).toBe('57-NQ/TW');
    expect(nq57.docType).toBe('nq_tw_cp');
    expect(nq57.typeBadge).toBe('NGHỊ QUYẾT TW');

    const nq59 = classifyVietnameseLegalDoc(
      'Quán triệt Nghị quyết 59 của Bộ Chính trị về hội nhập quốc tế trong tình hình mới',
    );
    expect(nq59.docCode).toBe('59-NQ/TW');
    expect(nq59.docType).toBe('nq_tw_cp');
    expect(nq59.typeBadge).toBe('NGHỊ QUYẾT TW');
    expect(nq59.sector).toContain('Hội nhập');

    const nq66Tw = classifyVietnameseLegalDoc(
      'Triển khai Nghị quyết 66 về đổi mới công tác xây dựng và thi hành pháp luật',
    );
    expect(nq66Tw.docCode).toBe('66-NQ/TW');
    expect(nq66Tw.typeBadge).toBe('NGHỊ QUYẾT TW');

    const nq68 = classifyVietnameseLegalDoc(
      'Nghị quyết 68 tạo đột phá phát triển kinh tế tư nhân trở thành động lực quan trọng nhất',
    );
    expect(nq68.docCode).toBe('68-NQ/TW');
    expect(nq68.typeBadge).toBe('NGHỊ QUYẾT TW');
    expect(nq68.sector).toContain('Kinh tế tư nhân');

    const nqCp = classifyVietnameseLegalDoc('Nghị quyết 66/NQ-CP chương trình cắt giảm thủ tục hành chính');
    expect(nqCp.docCode).toBe('66/NQ-CP');
    expect(nqCp.docType).toBe('nq_tw_cp');

    const luat = classifyVietnameseLegalDoc('Luật số 136/2024/QH15 sửa đổi Luật Đất đai');
    expect(luat.docCode).toBe('136/2024/QH15');
    expect(luat.docType).toBe('luat_qh');
  });

  it('parses Bộ Khoa học và Công nghệ (mst.gov.vn/van-ban-phap-luat.htm) HTML table rows cleanly', () => {
    const mstHtml = `
      <table class="table">
        <tr class="row">
          <td class="sh">68/2026/TT-BKHCN</td>
          <td class="cq">Bộ Khoa học và Công nghệ</td>
          <td class="ht">Thông tư</td>
          <td class="lv">Công nghệ chiến lược</td>
          <td class="nd">
            <p>Thông tư quy định tiêu chí lựa chọn phòng thí nghiệm trọng điểm quốc gia tập trung cho công nghệ chiến lược</p>
            <a href="/van-ban-phap-luat/25581.htm" class="view-more">Xem chi tiết</a>
          </td>
          <td class="nbh">12/11/2026</td>
        </tr>
      </table>
    `;
    const docs = parseMstVanBanHtml(mstHtml);
    expect(docs).toHaveLength(1);
    expect(docs[0].docCode).toBe('68/2026/TT-BKHCN');
    expect(docs[0].docType).toBe('quyet_dinh_tt');
    expect(docs[0].typeBadge).toBe('THÔNG TƯ');
    expect(docs[0].source).toContain('Bộ Khoa học & Công nghệ');
    expect(docs[0].issuedDate).toBe('12/11/2026');
    expect(docs[0].url).toBe('https://mst.gov.vn/van-ban-phap-luat/25581.htm');
    expect(docs[0].isMost).toBe(true);
  });

  it('parses vanban.chinhphu.vn HTML table rows including official code, summary, and signed PDF URL', () => {
    const sampleHtml = `
      <table class="table search-result">
        <tr><th>Số ký hiệu</th><th>Ngày ban hành</th><th>Trích yếu</th></tr>
        <tr>
          <td>
            <a href='/?pageid=27160&docid=220325&classid=1'>
              <span class="code">416/2026/NĐ-CP</span>
              <span class="issue-v2">19/11/2026</span>
            </a>
          </td>
          <td><span class="issued-date">19/11/2026</span></td>
          <td>
            <a href='/?pageid=27160&docid=220325&classid=1'>
              <span class="substract">Quy định về chính sách tín dụng ưu đãi phát triển kinh tế</span>
            </a>
            <div class="bl-doc-files">
              <div class="bl-doc-file">
                <a href="https://datafiles.chinhphu.vn/cpp/files/vbpq/2026/11/416_2026_ndcp_19112026-signed.signed.pdf" target="_blank" download>Tài liệu đính kèm</a>
              </div>
            </div>
          </td>
        </tr>
      </table>
    `;

    const docs = parseVanBanChinhPhuHtml(sampleHtml);
    expect(docs).toHaveLength(1);
    expect(docs[0].docCode).toBe('416/2026/NĐ-CP');
    expect(docs[0].docType).toBe('nghi_dinh');
    expect(docs[0].issuedDate).toBe('19/11/2026');
    expect(docs[0].pdfUrl).toBe(
      'https://datafiles.chinhphu.vn/cpp/files/vbpq/2026/11/416_2026_ndcp_19112026-signed.signed.pdf',
    );
    expect(docs[0].highlights.length).toBeGreaterThanOrEqual(2);
  });

  it('handles empty <title></title> in Công báo điện tử Chính phủ RSS by reading <description> CDATA', () => {
    const congBaoXml = `<?xml version="1.0" encoding="UTF-8"?>
      <rss version="2.0">
        <channel>
          <item>
            <title></title>
            <description><![CDATA[Nghị định số 388/2026/NĐ-CP ngày 10/11/2026 của Chính phủ quy định chi tiết Luật Dữ liệu]]></description>
            <pubDate>Thu, 12 Nov 2026 00:00:00 GMT</pubDate>
            <link>https://congbao.chinhphu.vn/noi-dung-van-ban-so-388-2026-nd-cp-45678</link>
          </item>
        </channel>
      </rss>`;

    const items = parseCongBaoOrLegalRss(congBaoXml, 'Công báo Chính phủ');
    expect(items).toHaveLength(1);
    expect(items[0].docCode).toBe('388/2026/NĐ-CP');
    expect(items[0].title).toContain('Luật Dữ liệu');
  });

  it('normalizes Cyrillic homoglyph docCodes, extracts effective dates ("có hiệu lực từ..."), and builds exact TimLuat.vn lookup links', () => {
    // Real quirk seen on vanban.chinhphu.vn: Cyrillic Р (\u0420) in "432/2026/NĐ-CР"
    const homoglyphDoc = classifyVietnameseLegalDoc(
      '432/2026/NĐ-C\u0420 — Sửa đổi quy định nghiệp vụ Ngân hàng Nhà nước',
      '432/2026/NĐ-C\u0420',
    );
    expect(homoglyphDoc.docCode).toBe('432/2026/NĐ-CP');
    expect(homoglyphDoc.docType).toBe('nghi_dinh');

    const exactEff = extractVietnameseEffectiveDate(
      'Quốc hội thông qua Bộ luật Hình sự (sửa đổi), có hiệu lực từ ngày 01/3/2027',
    );
    expect(exactEff.effectiveDate).toBe('01/03/2027');
    expect(exactEff.isEffectiveWatch).toBe(true);

    const monthEff = extractVietnameseEffectiveDate(
      '8 chính sách mới có hiệu lực từ tháng 12/2026 doanh nghiệp cần lưu ý',
    );
    expect(monthEff.effectiveDate).toBe('Tháng 12/2026');
    expect(monthEff.isEffectiveWatch).toBe(true);

    const rssEff = parseCongBaoOrLegalRss(
      `<?xml version="1.0" encoding="UTF-8"?>
      <rss version="2.0"><channel><item>
        <title>Nghị định 71/2026/NĐ-CP về đấu thầu qua mạng có hiệu lực từ ngày 15/01/2027 - Báo Chính phủ</title>
        <description>Quy định mới áp dụng cho nhà thầu CNTT</description>
        <pubDate>Fri, 04 Dec 2026 02:00:00 GMT</pubDate>
        <link>https://baochinhphu.vn/nghi-dinh-71-2026-nd-cp.htm</link>
      </item></channel></rss>`,
      'Hiệu lực thi hành · Thuế · Đấu thầu · Dữ liệu & ATTT',
    );
    expect(rssEff).toHaveLength(1);
    expect(rssEff[0].docCode).toBe('71/2026/NĐ-CP');
    expect(rssEff[0].effectiveDate).toBe('15/01/2027');
    expect(rssEff[0].isEffectiveWatch).toBe(true);
    expect(rssEff[0].highlights[0]).toContain('Hiệu lực: 15/01/2027');

    expect(buildTimLuatLookupUrl('71/2026/NĐ-CP', 'Nghị định đấu thầu')).toBe(
      'https://timluat.vn/tim-kiem?q=71%2F2026%2FN%C4%90-CP',
    );
    expect(buildTimLuatLookupUrl(undefined, 'Chính sách thuế mới năm 2027')).toBe(
      'https://timluat.vn/tim-kiem?q=Ch%C3%ADnh%20s%C3%A1ch%20thu%E1%BA%BF%20m%E1%BB%9Bi%20n%C4%83m%202027',
    );
  });

  it('extracts vnlawkg legal relations (amends, repeals, replaces, guides + Điều 12a) and parses vanban.chinhphu.vn detail metadata', () => {
    // 1. Latin Eth Ð (\u00D0) + soft hyphen normalization (from handonn2000/vnlawkg)
    expect(normalizeVietnameseLegalText('Nghị định 40/2012/N\u00D0-CP\u00ad sửa đổi')).toBe(
      'Nghị định 40/2012/NĐ-CP sửa đổi',
    );

    // 2. Compound amendment + repeal relation extraction without capturing selfDocCode
    const compoundRels = extractVietnameseLegalRelations(
      'Nghị định số 432/2026/NĐ-CP ngày 28/11/2026 của Chính phủ sửa đổi, bổ sung Điều 12a của Nghị định số 40/2012/NĐ-CP và bãi bỏ một phần Thông tư số 05/2020/TT-NHNN',
      '432/2026/NĐ-CP',
    );
    expect(compoundRels).toEqual([
      {
        kind: 'amends',
        label: 'Sửa đổi',
        targetCode: '40/2012/NĐ-CP',
        clauseRef: 'Điều 12a',
      },
      {
        kind: 'repeals',
        label: 'Bãi bỏ',
        targetCode: '05/2020/TT-NHNN',
      },
    ]);

    // 3. Guiding named law ("quy định chi tiết ... Luật Dữ liệu") + bare "thay thế" / "bãi bỏ" + parenthetical "(sửa đổi)" guard
    const guidingRels = extractVietnameseLegalRelations(
      'Nghị định số 388/2026/NĐ-CP quy định chi tiết điểm a khoản 2 Điều 15 của Luật Dữ liệu năm 2024',
      '388/2026/NĐ-CP',
    );
    expect(guidingRels).toEqual([
      {
        kind: 'guides',
        label: 'Hướng dẫn',
        targetCode: 'Luật Dữ liệu',
        clauseRef: 'điểm a khoản 2 Điều 15',
      },
    ]);

    const replaceAndRepeal = extractVietnameseLegalRelations(
      'Thông tư 15/2026/TT-BKHCN thay thế Thông tư 08/2019/TT-BKHCN và bãi bỏ Thông tư 02/2017/TT-BKHCN',
      '15/2026/TT-BKHCN',
    );
    expect(replaceAndRepeal).toEqual([
      { kind: 'replaces', label: 'Thay thế', targetCode: '08/2019/TT-BKHCN' },
      { kind: 'repeals', label: 'Bãi bỏ', targetCode: '02/2017/TT-BKHCN' },
    ]);

    expect(
      extractVietnameseLegalRelations(
        'Quốc hội thông qua Bộ luật Hình sự (sửa đổi), có hiệu lực từ ngày 01/3/2027',
      ),
    ).toEqual([]);

    // 4. Direct vanban.chinhphu.vn detail record metadata & effectiveStatus (inspired by pipeworx-io/mcp-vietnam-law)
    const detailHtml = `
      <div id="ctrl_190596_91_Content" class="Content">
        <table style="width: 100%">
          <tr><td class="col1">Số ký hiệu</td><td> 74/2026/TT-BKHCN</td></tr>
          <tr><td class="col1">Ngày ban hành</td><td> 02-12-2026</td></tr>
          <tr id="ctrl_190596_91_tr_ngaycohieuluc"><td class="col1">Ngày có hiệu lực</td><td> 01-02-2027</td></tr>
          <tr><td class="col1">Loại văn bản</td><td> Thông tư</td></tr>
          <tr><td class="col1">Cơ quan ban hành</td><td> Bộ Khoa học và Công nghệ</td></tr>
          <tr><td class="col1">Người ký</td><td> Vũ Hải Quân</td></tr>
          <tr><td class="col1">Trích yếu</td><td> Quy định về thời giờ làm việc của nhân viên bức xạ</td></tr>
          <tr class="doc-list"><td class="col1">Tài liệu đính kèm</td><td>
            <a href="https://datafiles.chinhphu.vn/cpp/files/vbpq/2026/12/74-bkhcn.signed.pdf">74-bkhcn.signed.pdf</a>
          </td></tr>
        </table>
      </div>
    `;
    const meta = parseVanBanChinhPhuDetailHtml(detailHtml);
    expect(meta).toEqual({
      docCode: '74/2026/TT-BKHCN',
      issuedDate: '02/12/2026',
      effectiveDate: '01/02/2027',
      issuingBody: 'Bộ Khoa học và Công nghệ',
      signer: 'Vũ Hải Quân',
      abstractText: 'Quy định về thời giờ làm việc của nhân viên bức xạ',
      pdfUrl: 'https://datafiles.chinhphu.vn/cpp/files/vbpq/2026/12/74-bkhcn.signed.pdf',
    });

    const refNow = Date.UTC(2026, 11, 5, 0, 0, 0); // 2026-12-05
    expect(computeLegalEffectiveStatus('01/02/2027', refNow)).toEqual({
      effectiveStatus: 'upcoming',
      isEffectiveWatch: true,
    });
    expect(computeLegalEffectiveStatus('25/11/2026', refNow)).toEqual({
      effectiveStatus: 'recent_active',
      isEffectiveWatch: true,
    });
    expect(computeLegalEffectiveStatus('01/01/2025', refNow)).toEqual({
      effectiveStatus: 'active',
      isEffectiveWatch: false,
    });
  });

  it('normalizes Reddit / ArcticShift OSINT JSON posts', () => {
    const reddit = normalizeRedditPosts(
      [
        {
          id: 'abc99',
          subreddit: 'worldnews',
          title: 'Naval coalition escorts commercial tankers through Red Sea corridor',
          url: 'https://reuters.com/world/red-sea-escort',
          permalink: '/r/worldnews/comments/abc99/naval_coalition/',
          created_utc: 1_700_000_000,
          score: 120,
        },
      ],
      'worldnews',
    );
    expect(reddit).toHaveLength(1);
    expect(reddit[0].streamSource).toBe('reddit');
    expect(reddit[0].matchedLocation).toContain('Biển Đỏ');
  });

  it('parses Vietnamese localized pubDate (LuatVietnam), filters provincial QĐ-UBND noise, and deduplicates across News & Policy feeds', () => {
    const lvTs = parseFeedDate('Sáu, 04 Thg12 2026 10:23:41GMT');
    // The feed writes Vietnam time under a "GMT" label.
    expect(lvTs).toBe(Date.parse('2026-12-04T10:23:41+07:00'));

    const lvItems = parseCongBaoOrLegalRss(
      `<?xml version="1.0" encoding="UTF-8"?><rss version="2.0"><channel>
        <item>
          <title>Quyết định 5315/QĐ-UBND của Ủy ban nhân dân tỉnh An Giang về thủ tục hành chính</title>
          <link>https://luatvietnam.vn/giao-duc/quyet-dinh-5315-qd-ubnd.html</link>
          <pubDate>Sáu, 04 Thg12 2026 10:23:41GMT</pubDate>
        </item>
        <item>
          <title>Văn bản hợp nhất 119/2026/VBHN-TT-BNNMT hợp nhất Thông tư quản lý cơ sở dữ liệu quốc gia</title>
          <link>https://luatvietnam.vn/nong-nghiep/van-ban-hop-nhat-119.html</link>
          <pubDate>Sáu, 04 Thg12 2026 10:20:00GMT</pubDate>
        </item>
      </channel></rss>`,
      'LuatVietnam (Văn bản mới)',
    );
    expect(lvItems).toHaveLength(1);
    expect(lvItems[0].docCode).toBe('119/2026/VBHN-TT-BNNMT');

    // Same docCode across Công báo, LuatVietnam, and Cổng Văn bản Chính phủ collapses to 1 official entry
    const dedupedPolicy = deduplicatePolicyLegalItems([
      {
        id: 'legal:LuatVietnam:1',
        title: 'Nghị định 432/2026/NĐ-CP sửa đổi Nghị định 40/2012/NĐ-CP',
        docCode: '432/2026/NĐ-CP',
        docType: 'nghi_dinh',
        typeBadge: 'NGHỊ ĐỊNH',
        sector: 'Tài chính',
        source: 'LuatVietnam (Văn bản mới)',
        legalRelations: [{ kind: 'amends', label: 'Sửa đổi', targetCode: '40/2012/NĐ-CP' }],
        publishedAt: 1_000,
        url: 'https://luatvietnam.vn/tai-chinh/nghi-dinh-432-2026-nd-cp.html',
        highlights: ['A'],
      },
      {
        id: 'vbcp:432/2026/NĐ-CP',
        title: 'Sửa đổi, bổ sung một số điều của Nghị định số 40/2012/NĐ-CP',
        docCode: '432/2026/NĐ-CP',
        docType: 'nghi_dinh',
        typeBadge: 'NGHỊ ĐỊNH',
        sector: 'Tài chính',
        source: 'Hệ thống Văn bản Chính phủ',
        pdfUrl: 'https://datafiles.chinhphu.vn/432.signed.pdf',
        effectiveDate: '15/01/2027',
        publishedAt: 1_000,
        url: 'https://vanban.chinhphu.vn/?pageid=27160&docid=220400&classid=1',
        highlights: ['B'],
      },
    ]);
    expect(dedupedPolicy).toHaveLength(1);
    expect(dedupedPolicy[0].source).toBe('Hệ thống Văn bản Chính phủ');
    expect(dedupedPolicy[0].pdfUrl).toContain('432.signed.pdf');
    expect(dedupedPolicy[0].legalRelations?.[0]?.targetCode).toBe('40/2012/NĐ-CP');

    // News deduplication collapses wrapped Google News redirect + direct publisher link with same headline
    const dedupedNews = deduplicateNewsItems([
      {
        id: 'gnews:1',
        title: 'Xuất khẩu điện tử Việt Nam vượt mốc kỷ lục mới trong quý cuối năm',
        source: 'Google News · Biển Đông',
        category: 'vietnam',
        publishedAt: 2_000,
        url: 'https://news.google.com/rss/articles/CBMiX2h0dHBzOi8vY29uZ3RodW9uZy52bg',
      },
      {
        id: 'direct:1',
        title: 'Xuất khẩu điện tử Việt Nam vượt mốc kỷ lục mới trong quý cuối năm - Báo Công Thương',
        source: 'Báo Công Thương',
        category: 'finance',
        publishedAt: 1_900,
        url: 'https://congthuong.vn/xuat-khau-dien-tu-viet-nam-vuot-moc-ky-luc.html?utm_source=rss',
      },
    ]);
    expect(dedupedNews).toHaveLength(1);
    expect(dedupedNews[0].url).toContain('congthuong.vn');

    // Near-duplicate detection: catches Google News "..." truncated titles & syndicated rewrites,
    // while NEVER merging distinct numbered resolutions (NQ 57 vs NQ 68)
    const t0 = Date.parse('2026-12-05T01:00:00Z');
    expect(
      areSameNewsStory(
        'Thủ tướng chỉ đạo đẩy nhanh tiến độ giải ngân vốn đầu tư công các dự án trọng điểm...',
        t0,
        'Thủ tướng chỉ đạo đẩy nhanh tiến độ giải ngân vốn đầu tư công các dự án trọng điểm quốc gia',
        t0 + 600_000,
      ),
    ).toBe(true);

    expect(
      areSameNewsStory(
        'Triển khai chương trình hành động thực hiện Nghị quyết 57 của Bộ Chính trị',
        t0,
        'Triển khai chương trình hành động thực hiện Nghị quyết 68 của Bộ Chính trị',
        t0 + 60_000,
      ),
    ).toBe(false);
  });
});

describe('Công báo gazette issue', () => {
  it('splits an issue listing into one item per document and keeps amendment history together', () => {
    const items = parseCongBaoOrLegalRss(
      `<rss><channel><item><title></title><description><![CDATA[Nghị định số 441/2026/NĐ-CP Sửa đổi Nghị định số 320/2025/NĐ-CP được sửa đổi bởi Nghị định số 12/2026/NĐ-CP; Nghị định số 13/2026/NĐ-CP ngày 1 tháng 1; Nghị định số 443/2026/NĐ-CP Sửa đổi Nghị định số 105/2020/NĐ-CP]]></description><link>https://congbao.chinhphu.vn/so-667.htm</link></item></channel></rss>`,
      'Công báo Chính phủ (Số mới đăng)',
    );
    expect(items.map((i) => i.docCode)).toEqual(['441/2026/NĐ-CP', '443/2026/NĐ-CP']);
    expect(deduplicatePolicyLegalItems(items)).toHaveLength(2);
    expect(items[0]!.legalRelations?.map((r) => r.targetCode)).not.toContain('105/2020/NĐ-CP');
  });
});

describe('Công báo split documents', () => {
  it('keeps a document without a code after dedupe', async () => {
    const { deduplicatePolicyLegalItems } = await import('../server/collectors/legal/ai-summary');
    const desc = 'Nghị định số 105/2026/NĐ-CP Quy định về cụm công nghiệp; Lệnh số 05/2026/L-CTN Công bố Luật Đất đai';
    const xml = `<rss><channel><item><title></title><link>https://congbao.chinhphu.vn/so-1</link><description>${desc}</description></item></channel></rss>`;
    expect(deduplicatePolicyLegalItems(parseCongBaoOrLegalRss(xml, 'Công báo Chính phủ'))).toHaveLength(2);
  });
});
