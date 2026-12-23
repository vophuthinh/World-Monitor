# Trạm tin

Bàn làm việc tình báo và phân tích dữ liệu thời gian thực về địa chính trị, hàng hải, an ninh mạng, chính sách pháp luật và vĩ mô tài chính, tập trung vào **Việt Nam, Biển Đông và ASEAN**.

Backend tự gọi thẳng các nguồn dữ liệu mở, không đi qua `worldmonitor.app` hay dịch vụ đám mây trung gian. **Chạy được ngay sau khi cài gói, không cần khóa API nào.** Khóa tùy chọn chỉ mở thêm tính năng.

## Mục lục

- [Điểm nổi bật](#điểm-nổi-bật)
- [Chạy thử](#chạy-thử)
- [Trong ứng dụng có gì](#trong-ứng-dụng-có-gì)
- [Dữ liệu và độ tin cậy](#dữ-liệu-và-độ-tin-cậy)
- [Kiến trúc](#kiến-trúc)
- [Cấu hình](#cấu-hình)
- [API và bảo mật](#api-và-bảo-mật)
- [Tích hợp với Văn phòng AI](#tích-hợp-với-văn-phòng-ai)
- [Phát triển](#phát-triển)
- [Xử lý sự cố](#xử-lý-sự-cố)
- [Giới hạn đã biết](#giới-hạn-đã-biết)

## Điểm nổi bật

- **6 chuyên mục chuyên sâu** trên giao diện Sáng / Tối: Tình báo tổng hợp (`Live Intel`), AI & An ninh mạng (`AI & ML`), Tin nóng đa nguồn (`Tin nóng`), Chính sách pháp luật (`Chính sách`), Thị trường & Vĩ mô (`Thị trường`), và Radar doanh nghiệp HPT (`HPT`).
- **Hệ thống Forecard (`Forecast + Scorecard`) tự kiểm chứng trên cả 6 chuyên mục:** kết hợp sổ cái chuỗi thời gian 90 ngày (`.cache/signal-ledger.json`, nén giờ sang ngày kèm Z-score trượt Welford 14 ngày), sổ cái tự chấm điểm dự báo (`.cache/forecast-ledger.json` đo `MAE` & `Brier Score` đối chiếu mô hình ngây thơ khi đến hạn), bộ gắn thẻ tín hiệu 169 mã cổ phiếu / 11 ngành & sắc thái song ngữ Việt – Anh cùng cơ chế gắn thẻ Groq piggyback không tốn thêm lượt gọi API.
- **Tìm kiếm toàn cục & hộp lệnh nhanh `⌘K` / `Ctrl+K`:** nhảy nhanh tới chuyên mục, mở biểu đồ kỹ thuật mã cổ phiếu Việt Nam, quét trực tiếp IP/CVE/tên miền/gói mã nguồn mở, hoặc xuất báo cáo tổng hợp ra Markdown (`.md`) và PDF.
- **Chịu được nguồn lỗi:** 23 bộ thu thập có cache hai tầng (RAM bất biến và ghi nguyên tử xuống đĩa), tự động giữ lại dữ liệu hợp lệ gần nhất và gắn nhãn rõ ràng khi nguồn chậm hoặc lỗi, không thay bằng số giả định.
- **Một lệnh để chạy:** `npm run dev`. Không cần cơ sở dữ liệu ngoài hay dịch vụ đám mây.

## Chạy thử

Cần Node.js 20 trở lên.

```bash
npm install
npm run dev
```

| Địa chỉ | Thành phần |
| :--- | :--- |
| `http://localhost:5174` | Giao diện web (React 19, Vite 6, Tailwind CSS v4) |
| `http://127.0.0.1:8787` | Backend API, luồng SSE/WebSocket và bộ lập lịch thu thập dữ liệu (Hono) |

Muốn mở thêm luồng tàu AIS trực tiếp, tóm tắt bằng AI hoặc cảnh báo Telegram, tạo file cấu hình từ bản mẫu rồi điền khóa cần dùng:

```bash
cp .env.example .env
```

## Trong ứng dụng có gì

Chỉ chuyên mục đầu tiên được tải ngay khi mở trang; 5 chuyên mục còn lại nạp lười khi bạn bấm vào (kèm bộ đệm giữ trạng thái 3 chuyên mục gần nhất). Giao diện hỗ trợ chuyển đổi chế độ `Danh sách` / `Thẻ`, lọc nhanh theo từ khóa và tối ưu hiển thị cho cả màn hình máy tính lẫn điện thoại.

| Chuyên mục | Nội dung chính |
| :--- | :--- |
| **Live Intel** | **Thẻ biến động từ lần mở trước (`Delta Briefing`)**; **Forecard Leo thang Hành lang & Thiên tai 72 giờ** (`72h Corridor Escalation Forecard` kèm chuỗi tác động bậc 2 tới Việt Nam); mức cảnh báo DEFCON 24 giờ; bản tin tổng hợp AI Sitrep kèm **Triển vọng & Nhân quả Đa nguồn 24h–7 ngày (`forecastOutlooks`)** và trợ lý hỏi đáp AI; **Mây chủ đề nóng (`World Attention`: tổng hợp xu hướng đang được tìm kiếm, đọc và bàn tán nhiều nhất từ Google Trends VN & Thế giới, Wikipedia tiếng Việt & tiếng Anh, nhân vật báo chí thế giới GDELT GKG, Mastodon và Bluesky)**; **Tin theo quốc gia**; trạng thái 6 hành lang chiến lược kết hợp **lưu lượng tàu qua 28 eo biển chiến lược & 10 cảng biển Việt Nam từ `IMF PortWatch`**; thời tiết biển, lưu lượng sông Hồng / Mê Kông (GloFAS), chất lượng không khí 15 trạm Việt Nam kèm **dự báo 24 giờ từ 6 mô hình**, **mực nước & lưu lượng xả 45+ hồ thủy điện `EVN`**, **khí tượng hàng không `METAR` 5 sân bay quốc tế Việt Nam** và **cảnh báo bão Tây Bắc Thái Bình Dương (`JMA` / `JTWC` / `HKO`) & dịch bệnh quốc tế `WHO DON`**; **thời tiết không gian & bão từ NOAA SWPC** (dải 8 cột `Kp`, thang bão `G0–G5` / mất sóng ngắn `R0–R5`, gió Mặt Trời L1, từ trường `IMF Bz`); **độ trễ & định tuyến BGP Việt Nam từ `CAIDA IODA v2` (không cần khóa) cùng sự cố đứt cáp / chiếm quyền BGP từ `Cloudflare Radar`**; **lịch sự kiện công nghệ (`dev.events`, `Eventbrite VN`, `Techmeme`)**; **dự báo AI/AGI đa sàn (`Polymarket`, `Kalshi` CFTC, `Manifold`, `Metaculus` & `Exponential View`)**; Top 5 Polymarket sôi động nhất; Google Trends; từ khóa đột biến và chỉ số bất ổn quốc gia (CII) |
| **AI & ML** | **Forecard Nguy cơ Khai thác CVE Doanh nghiệp Việt Nam 7 ngày & Thời tiết An ninh mạng 4 nhóm ngành** (`CISA KEV`, `EPSS %`, hạ tầng Microsoft/Fortinet/VMware/Cisco phổ biến tại VN); **Đồng thuận Dự báo AI Đa sàn (`Cross-Venue AI Consensus` gom cụm câu hỏi tương đương kèm độ lệch `Δ%`, điểm `Brier Score` từng sàn & trung vị giá token `OpenRouter`)**; **Trung tâm Hệ sinh thái Microsoft & MVP (75 nguồn: 47 chính hãng & MS Learn, 28 cộng đồng & chuyên gia chia theo 5 trụ cột: AI/Copilot, Azure/AKS, Security/Sentinel/KQL, Fabric/Power Platform/Dynamics 365, Dev/.NET/GitHub/PnP)**; **chỉ số nhiệt vốn hóa AI `AI Bubble Index` (`aistockbubbleindex.com`)**; **danh mục mô hình AI biên giới & biểu giá token (`OpenRouter`) cùng mô hình đang thịnh hành trên `Hugging Face Hub`**; **bảng đo lường `Cloudflare Radar` & `CAIDA IODA` Việt Nam**; tin công nghệ và nghiên cứu từ OpenAI, Anthropic, DeepMind, Hugging Face Daily Papers, GenK, VietnamPlus, IEEE Spectrum, Nature; cảnh báo CERT khu vực & quốc tế (`VNCERT/NCA VN`, `SingCERT`, `ACSC`, `HKCERT`, `TWCERT/CC`, `CERT-FR`, `BSI`, `CISA`, `UK NCSC`, `JPCERT/CC`), phòng lab APT/0-day/Cloud (`Kaspersky`, `ESET`, `watchTowr`, `Check Point`, `Wiz`, `Rapid7`, `Red Canary`, `Huntress`, `Mandiant`, `CrowdStrike`, `SentinelOne`, `Unit 42`, `BleepingComputer`), **hồ sơ nhóm APT/Ransomware chuẩn `MISP Galaxy`**, mã độc chuỗi cung ứng `GitHub Security Advisories`, nạn nhân `Ransomware.live` và **cảnh báo tên miền lừa đảo `.vn` (`PhishStats`)**; **trạng thái vận hành trực tiếp 11 nền tảng Cloud & AI**; GitHub Trending (`Hôm nay` / `Tuần này`); **máy quét IOC/CVE đa năng (`IP`, `CVE`, `Tên miền`, `Gói npm/PyPI/Go/Rust` qua Shodan InternetDB, GreyNoise Community/RIOT, NVD, FIRST.org EPSS %, CISA KEV, DNS, PhishStats, URLhaus, Google `OSV.dev` & `deps.dev`)**, lọc theo MITRE ATT&CK |
| **Tin nóng** | Luồng tin hợp nhất, xếp hạng **độ nóng đa nguồn** (`N nguồn` khi nhiều tòa soạn độc lập cùng đưa một sự kiện), **bộ lọc & huy hiệu vòng đời câu chuyện (`Mới nổ`, `Đang lan`, `Đạt đỉnh · Bão hòa`, `Tái bùng phát`) kèm tốc độ lan truyền `ng/giờ`, nhãn sắc thái song ngữ (`Tích cực` / `Tiêu cực`) và thẻ tác động vĩ mô** (`Thuế quan & XNK`, `Lãi suất`, `Tỷ giá`, `Xăng dầu & CPI`, `An ninh mạng`, `Bán dẫn & AI`, `Chính sách`), khử trùng lặp 3 tầng từ báo chí trong nước (VnExpress, Tuổi Trẻ, Thanh Niên, Dân Trí, Báo Chính phủ, VietnamPlus, VTV, VietNamNet, Báo Công Thương, Báo Đầu Tư, Thời báo Ngân hàng, NLĐ, Tiền Phong, SGGP), định chế quốc tế gốc (Fed, BIS, IAEA, Crisis Group, UN News, ASEAN, WHO), hàng hải Biển Đông & chiến lược (AMTI CSIS, Naval News, gCaptain, War on the Rocks), ASEAN & quốc tế (Straits Times, Taipei Times, Yonhap, Nikkei Asia, NHK World, Inquirer, Bangkok Post, Antara, BBC, Euronews, Le Monde, RTÉ), cùng **luồng trực tiếp Wikimedia SSE, Hacker News, Bluesky (tin nóng & OSINT không cần khóa từ Reuters, AP, Bloomberg, FT, Bellingcat, Simon Willison), Reddit**, động đất đáng chú ý của USGS và 8 cổng News API tùy chọn có trần ngân sách; **huy hiệu đếm luồng trực tiếp (`RSS`, `Wikimedia`, `HN`, `Bluesky`, `Reddit`)**, **thẻ 169 mã cổ phiếu Việt Nam bấm được để mở thẳng biểu đồ nến bên chuyên mục Thị trường**, lọc đa chiều và dịch tự động sang tiếng Việt |
| **Chính sách** | **Forecard Áp lực & Lộ trình Pháp lý 30–90 ngày** (chấm điểm chấn động 5 lĩnh vực từ độ trung tâm đồ thị, dự thảo mở, đếm ngược hạn góp ý / ngày hiệu lực & NQ 57/59/66/68 ánh xạ tới mã cổ phiếu chịu tác động); văn bản mới ban hành, sắp/vừa có hiệu lực và **dự thảo văn bản quy phạm pháp luật đang lấy ý kiến nhân dân trên Cổng TTĐT Chính phủ (`chinhphu.vn`, kèm hạn góp ý)** từ Cổng Thông tin Chính phủ (kèm ngày có hiệu lực, cơ quan ban hành, người ký), Công báo, Bộ Khoa học và Công nghệ, Báo Đại biểu Nhân dân (Quốc hội), Thời báo Tài chính VN (Bộ Tài chính), Báo Kiểm toán, LuatVietnam, Thời báo Ngân hàng, Báo Đấu Thầu, Báo Công Thương và nhóm Nghị quyết trụ cột 57, 59, 66, 68; khử trùng lặp theo số hiệu văn bản và độ tương đồng tiêu đề, tự bóc tách quan hệ sửa đổi, thay thế, bãi bỏ, hướng dẫn, hợp nhất văn bản khác; **chế độ Đồ thị Pháp lý tương tác trực quan**; **tra cứu trực tiếp tình trạng còn hiệu lực từ `vbpl.vn`** và mở nhanh trên TimLuat.vn; tóm tắt 3 ý bằng AI theo yêu cầu |
| **Thị trường** | Chia 5 phân khu (`Tổng quan`, `Chứng khoán VN`, `Vàng · Tỷ giá`, `Vĩ mô`, `Crypto`): **Forecard Cầu nối Vĩ mô Việt Nam 3 mô hình** (`Vietnam Macro Bridge Nowcast` kết nối độ trễ World Bank GEM với WiChart/NSO, xăng Petrolimex, USD/VND, 10 cảng PortWatch, hồ chứa EVN & tin tức cung ứng để dự báo GDP, CPI, xác suất vượt trần CPI `4.5%` kèm kiểm định `MAE`); **Forecard Alpha Tin tức × Vi cấu trúc × Phái sinh `VN30F1M` 5 phiên (`T+5`)** (phân loại 4 pha phân kỳ ngành/cổ phiếu); giá trực tiếp VN-Index, USD/VND, vàng SJC và thế giới, **giá xăng dầu bán lẻ trong nước** đặt cạnh `WTI / Brent` (**kèm tồn kho dầu thô thương mại & dự trữ chiến lược SPR hàng tuần của Mỹ từ `U.S. EIA` khi có `EIA_API_KEY`**), S&P 500 và Bitcoin; **đồ thị nến tương tác `TradingView Lightweight Charts` cho chỉ số, cổ phiếu Việt Nam (`VN30`, `HPT`, `HOSE/HNX/UPCoM`) và hợp đồng tương lai phái sinh `KRX / VN30F1M–2Q` kèm ghim sự kiện tin tức / công bố thông tin trên từng phiên nến**, `Volume Profile (VPVR)`, `Anchored VWAP`, `Bollinger Bands`, `MACD`, `MA50/MA200`, `RSI(14)`, `Drawdown %`, **4 chiến lược Backtest `T+2.5` (gồm đột biến khối lượng & xúc tác)** & Watchlist; **bản đồ nhiệt `Squarified Treemap`**; **vi cấu trúc HOSE mở rộng sang `HNX` & `UPCoM`, bảng kỳ hạn phái sinh `VN30F` (`Basis`, `OI`, khối ngoại) & bộ lọc cổ phiếu**; **Nowcast xuất nhập khẩu 10 cảng biển Việt Nam (`IMF PortWatch`)**; **9 chuỗi vĩ mô Việt Nam trực tiếp từ `WiChart`**; **vĩ mô Mỹ & 5 NHTW không cần khóa (`NY Fed`, `US Treasury`, `BIS`, lịch `FRED`)**; `QuantStats`, phái sinh Crypto & nguồn cung Stablecoin, chấm điểm sức khỏe vĩ mô Việt Nam / Mỹ và La bàn đầu tư |
| **HPT** | Theo dõi riêng Công ty Cổ phần Dịch vụ Công nghệ Tin học HPT (UPCoM: `HPT`): **Forecard Điều hành HPT 30–90 ngày** (điểm xúc tác cầu 3 trụ cột `HSOC Cyber`, `Microsoft/Cloud`, `Tích hợp Hệ thống Ngân hàng & Đấu thầu ĐTC/WB`, xung lực sắc thái – thanh khoản so với nhóm CNTT kèm bộ đệm `.cache/hpt-ai-sentiment.json`, và tư thế rủi ro giả mạo tên miền DNS sống); giá và định giá, lưu ký & chốt quyền VSDC/HNX, công bố thông tin, thông báo đấu thầu trong nước cùng **dự án & hợp đồng mua sắm CNTT Ngân hàng Thế giới tại Việt Nam (`World Bank Procurement API`)**, **radar giám sát chứng chỉ SSL `crt.sh` kết hợp luồng `CertStream` thời gian thực & kiểm tra phân giải DNS trực tiếp để phát hiện tên miền giả mạo / Punycode `hpt.vn`**, báo chí tài chính - doanh nghiệp, diễn đàn, kênh Telegram chứng khoán và mạng xã hội (SearXNG / Serper / Google CSE / Meta / Apify). Tự khử trùng lặp chéo nguồn, loại bài tự đăng của HPT và tin tuyển dụng, lọc theo danh mục & **sắc thái (`Tích cực`, `Trung lập`, `Tiêu cực`)**, hiện chấm báo khi có tin mới trong 24 giờ |

## Dữ liệu và độ tin cậy

- **23 bộ thu thập** chạy theo chu kỳ từ 45 giây đến 6 giờ (xem `server/index.ts`). Nếu một lượt quét chưa xong thì lượt sau không chạy chồng.
- **Cache hai tầng:** đọc ghi bất biến trên RAM, ghi nguyên tử tuần tự xuống `.cache/*.json`. Khi nguồn lỗi, hệ thống giữ lại bản trước đó và đánh dấu là cũ.
- **Thiếu hoặc quá cũ thì không bịa:** tính toán vĩ mô loại dữ liệu giữ lại quá 7 ngày và kỳ quan sát không rõ hoặc quá hạn. World Bank chỉ dùng năm hiện tại hoặc năm trước; chỉ tiêu tháng/quý của FRED và Việt Nam chỉ dùng kỳ hiện tại hoặc liền trước (có dung sai chuyển giao đầu tháng 1 trước ngày Cục Thống kê công bố kỳ tháng 12); chỉ tiêu ngày/tuần có ngưỡng riêng. Bảng World Bank và FRED cũng ẩn các kỳ quá hạn.
- **Dự báo và rủi ro:** dự báo Việt Nam tự kiểm tra lại kỳ và tải lại định kỳ; dữ liệu quá hạn không được hiển thị như hiện tại. Rủi ro định lượng loại chuỗi không rõ thời điểm hoặc quá 7 ngày (Bitcoin 2 ngày), còn biểu đồ lịch sử vẫn được giữ. Tỷ giá Vietcombank dùng ngày trong XML nguồn, không thay bằng ngày tải.
- **Giá và thời điểm nguồn:** tỷ giá ER-API giữ riêng thời điểm quan sát và thời điểm tải; thiếu thời điểm hoặc quá 48 giờ được đánh dấu cũ. Giá phiên Yahoo và VN-Index không rõ thời điểm hoặc quá 7 ngày được đánh dấu cũ. Thiếu giá đóng cửa phiên trước thì biến động VN-Index và VN30 hiển thị không rõ. Giá vàng Mi Hồng không rõ hoặc quá 6 giờ được đánh dấu tham khảo cũ và không tạo cảnh báo chênh lệch; Fear & Greed thiếu thời điểm hoặc quá 7 ngày không được coi là mới.
- **Vị trí AIS:** vị trí Digitraffic quá 30 phút hoặc không rõ thời điểm không được hiển thị; AISStream yêu cầu thời gian gửi hợp lệ trong 25 phút. Khi luồng AIS trực tiếp hết hạn, hệ thống tự chuyển về bản lưu tàu hợp lệ gần nhất.
- **Số liệu thời gian thực** (giá crypto Binance, nhịp khớp lệnh chứng khoán Việt Nam, xác suất Polymarket CLOB, vị trí tàu AIS, luồng tin hợp nhất) đẩy xuống trình duyệt qua SSE tại `/api/stream`.
- **Open-Meteo:** mục Live Intel có nhiệt độ mặt biển, dòng chảy, sóng lừng và dự báo mưa/gió theo giờ; lưu lượng sông là mô phỏng GloFAS trên dòng chính sông Hồng (gần Hà Nội) và hạ lưu Mê Kông / Sài Gòn (gần TP.HCM), mang tính tham khảo mô hình chứ không phải mực nước thực đo hay cảnh báo lũ chính thức. Gói miễn phí dành cho phi thương mại theo [điều khoản Open-Meteo](https://open-meteo.com/en/terms).
- **Lịch gắn nhãn "Ước tính"** không phải ngày công bố đã xác nhận. Hãy đối chiếu lịch chính thức.

## Kiến trúc

```text
server/
  app.ts          Định tuyến Hono, kiểm tra bảo mật, giới hạn tần suất, SSE
  index.ts        Đăng ký 23 collector, luồng thời gian thực, khởi động HTTP
  cache/          Bộ lập lịch và kho lưu trữ RAM bất biến + ghi nguyên tử .cache/*.json
  collectors/     Thu thập theo nguồn (markets/, hpt/, legal/, news/, tech/ là các module con)
  realtime/       SSE hub, WebSocket Binance / Polymarket / VN Live, luồng tin hợp nhất (+ Bluesky)
  lib/            AI Groq/Gemini & ngân sách, sổ cái tín hiệu 90N & tự chấm điểm dự báo (MAE/Brier), IOC/CVE, dịch, Telegram
shared/
  macro/          Chấm điểm sức khỏe vĩ mô VN/Mỹ, Nowcast cầu nối VN 3 mô hình, khẩu vị rủi ro, độ tươi dữ liệu
  registries/     Chuẩn hóa địa danh chủ quyền biển đảo & hồ sơ nhóm APT MISP Galaxy
  vn-ticker-tags.ts, vn-news-alpha-forecard.ts, intel-forecard.ts, cyber-ai-forecard.ts, policy-forecard.ts, hpt-forecard.ts
  keyword-cloud.ts, vn-legal-network.ts, domain-phishing-radar.ts, vn-stock-quant.ts
  intelligence.ts Chỉ số bất ổn quốc gia, hành lang chiến lược, tin theo quốc gia, từ khóa đột biến
client/src/
  App.tsx, components/, hooks/   Thanh điều khiển, hộp lệnh ⌘K, 6 chuyên mục phân tích & hệ thống Forecard
tests/            105 tệp Vitest: collector, mô hình vĩ mô, Forecard & sổ cái kiểm định, bảo mật, giao diện React (jsdom)
infra/            Cấu hình SearXNG cục bộ tùy chọn
```

## Cấu hình

Mọi biến đều tùy chọn. **Không đưa file `.env` lên kho mã nguồn.**

| Biến | Tác dụng |
| :--- | :--- |
| `AISSTREAM_API_KEY` | Luồng tàu AIS trực tiếp từ `aisstream.io` |
| `GROQ_API_KEY` | Bản tin AI, hỏi đáp dữ liệu, tóm tắt văn bản pháp luật |
| `GEMINI_API_KEY` | AI dự phòng khi không có Groq hoặc Groq quá tải (có trần ngân sách ngày) |
| `GITHUB_TOKEN` | Nâng hạn mức GitHub API từ 60 lên 5.000 lượt mỗi giờ (chỉ cần quyền đọc) |
| `CLOUDFLARE_API_TOKEN` | Khóa chỉ đọc `Read Cloudflare Radar data` từ Cloudflare: mở bảng sự cố đứt cáp/mất Internet, chiếm quyền BGP, bức tranh DDoS L7/L3, thị phần AI Crawler và Top tên miền DNS tại Việt Nam (phần `CAIDA IODA v2` chạy mặc định không cần khóa) |
| `APIFY_API_TOKEN` | Quét bài Facebook và LinkedIn của bên thứ ba nhắc tới HPT, tối đa một lần mỗi 12 giờ, trần 0,04 USD mỗi lần |
| `FRED_API_KEY` | Chuỗi lãi suất, lợi suất, lạm phát kỳ vọng, thanh khoản Fed & lịch công bố chính thức (khi để trống, hệ thống vẫn tự lấy các chuỗi SOFR, EFFR, RRP, lợi suất Kho bạc Mỹ, TGA & lãi suất NHTW BIS không cần khóa) |
| `EIA_API_KEY` | Tồn kho dầu thô thương mại & dự trữ chiến lược SPR hàng tuần của Mỹ từ `U.S. EIA Open Data v2` (đặt cạnh bảng xăng dầu & WTI/Brent) |
| `NVD_API_KEY` | Nâng hạn mức tra cứu lỗ hổng CVE trực tiếp trên `NIST NVD 2.0` (không có khóa vẫn tra cứu bình thường) |
| `URLHAUS_AUTH_KEY` | Bổ sung dữ liệu URL phát tán mã độc từ `abuse.ch URLhaus` vào máy quét IOC IP/tên miền |
| `METACULUS_API_TOKEN` | Bổ sung câu hỏi dự báo cộng đồng từ `Metaculus` bên cạnh Polymarket, Kalshi và Manifold không cần khóa |
| `NASA_FIRMS_API_KEY` | Điểm nóng nhiệt vệ tinh độ phân giải 375 m |
| `NEWSDATA_API_KEY`, `GNEWS_API_KEY`, `CURRENTS_API_KEY`, `GUARDIAN_API_KEY`, `NEWSAPI_API_KEY`, `WORLDNEWS_API_KEY`, `OPENWEBNINJA_API_KEY`, `RAPIDAPI_KEY` | Các cổng News API tùy chọn, tự động giới hạn nghiêm ngặt trong hạn mức gói miễn phí theo ngày/tháng |
| `TELEGRAM_BOT_TOKEN`, `TELEGRAM_CHAT_ID` | Bot chạy ngầm, báo tin mới về HPT (không có giao diện cấu hình) |
| `HEARTBEAT_URL` | Địa chỉ healthcheck chạy ngầm mỗi 5 phút (ví dụ `healthchecks.io`) |
| `SERPER_API_KEY` | Tìm kiếm Google JSON qua `serper.dev` cho tin HPT (lưu đệm đĩa, tự giới hạn tối đa 1 lượt/giờ) |
| `SEARXNG_BASE_URL` | Máy tìm kiếm SearXNG cục bộ cho tin HPT trên mạng xã hội (bật bằng `npm run searxng:up`, đặt `off` để tắt) |
| `HPT_TELEGRAM_CHANNELS` | Kênh Telegram công khai bổ sung để quét tin HPT (phân tách bằng dấu phẩy) |
| `GOOGLE_CSE_API_KEY`, `GOOGLE_CSE_CX` | Google Programmable Search gói miễn phí, tự giới hạn dưới 72 lượt/ngày |
| `META_PAGE_ID`, `META_PAGE_ACCESS_TOKEN` | Meta Graph API cho bài gắn thẻ Fanpage do bạn quản lý |
| `PORT` (mặc định `8787`), `HOST` (mặc định `127.0.0.1`) | Cổng và địa chỉ mà server lắng nghe |
| `ALLOWED_ORIGINS`, `FRAME_ANCESTORS` | Origin bổ sung được gọi API / nhúng iframe (CSP `frame-ancestors`), đồng thời `ALLOWED_ORIGINS` mở rộng danh sách `Host` hợp lệ |
| `TRUST_PROXY` | Đặt `1` khi chạy sau reverse proxy để tính giới hạn theo phần tử cuối `X-Forwarded-For` |

## API và bảo mật

Các đường dẫn dưới `/api`:

| Đường dẫn | Mục đích |
| :--- | :--- |
| `GET /bootstrap`, `GET /live-fast` | Dữ liệu khởi tạo toàn trạm và các lớp cập nhật nhanh |
| `GET /stream` | Kênh SSE đẩy dữ liệu thời gian thực |
| `GET /health` | Trạng thái và thông báo lỗi đã làm sạch của từng collector |
| `GET /vn-stock-chart`, `GET /vn-stock-intel` | Chuỗi nến OHLCV lịch sử, lịch cổ tức `GDKHQ`, giao dịch cổ đông nội bộ và tăng trưởng doanh thu / LNST 4–8 kỳ theo mã cổ phiếu Việt Nam |
| `GET /vietnam-forecast` | Dự báo thực nghiệm & Nowcast cầu nối 3 mô hình (GDP quý, CPI tháng, xuất khẩu cảng biển) kèm đối chiếu MAE |
| `GET /legal-validity` | Đối chiếu trực tiếp tình trạng hiệu lực văn bản trên `vbpl.vn` |
| `GET /marketing-brief` | Tin công nghệ, AI, an ninh mạng, chính sách đã gom nhóm cho Văn phòng AI |
| `GET /ioc-lookup` | Tra cứu trực tiếp địa chỉ IP, mã lỗ hổng CVE, tên miền hoặc gói mã nguồn mở (`npm`, `PyPI`, `Go`, `Rust`) |
| `GET /ai-sitrep`, `POST /ai-sitrep/refresh`, `POST /ai-ask`, `POST /policy-summarize`, `POST /policy-clause-impact` | Tác vụ phân tích tình hình, tóm tắt văn bản và đối chiếu điều khoản sửa đổi & checklist tuân thủ (có bộ quy tắc dự phòng khi chạy không khóa AI) |
| `POST /refresh/:collectorName` | Ép làm mới một collector |

Các chốt chặn bật sẵn trong `server/app.ts` và `server/lib/http.ts`:

- Chỉ lắng nghe `127.0.0.1` theo mặc định. Muốn mở ra ngoài phải đổi `HOST` có chủ đích.
- Kiểm tra chặt header `Host` trên mọi route để chặn DNS rebinding; chặn yêu cầu trình duyệt `Sec-Fetch-Site: cross-site` trên toàn bộ `/api/*` (bao gồm cả `GET /api/stream`) và kiểm tra `Origin` trên các yêu cầu ghi; giới hạn thân yêu cầu 16 KB; CORS chỉ nhận `localhost` và các origin khai báo trong `ALLOWED_ORIGINS`.
- Luồng tải dữ liệu ngoài đều giới hạn dung lượng đọc (10–30 MB), kiểm tra chống chuyển hướng SSRF vào dải mạng nội bộ / metadata và tự lọc bỏ khóa bí mật khỏi mọi chuỗi lỗi lưu trữ.
- Luồng SSE `/api/stream` tối đa 200 kết nối (quá thì trả 503); máy khách đọc chậm bị ngắt thay vì để bộ đệm phình mãi. Các bộ nhớ đệm trong tiến trình đều có trần.
- Chạy bằng `docker compose`: ứng dụng giới hạn 1 GB RAM (heap Node 768 MB), SearXNG 512 MB, 256 tiến trình mỗi container, log xoay vòng 10 MB × 3 file. Đặt `WM_MEM_LIMIT` để đổi giới hạn RAM của ứng dụng.
- Đường dẫn bài viết từ nguồn ngoài chỉ được dùng khi là `http:` hoặc `https:`, cả trên giao diện lẫn trong tin nhắn Telegram.

Ứng dụng **không có xác thực người dùng**. Nếu triển khai công khai, hãy đặt sau reverse proxy có xác thực.

## Tích hợp với Văn phòng AI

Tab **Radar tin tức** của ứng dụng [Văn phòng AI](../AI%20Agent/README.md) đọc `GET http://localhost:8787/api/marketing-brief`. Dự án đó chỉ cần backend:

```bash
npm run dev:server          # trong thư mục worldmonitor
# hoặc, trong thư mục Văn phòng AI nằm cạnh:
npm run dev:all
```

`bucket` trả về là một trong `cyber`, `ai`, `microsoft`, `tech`, `policy`. Dữ liệu lấy từ kho đệm của các collector, nên ngay sau khi khởi động danh sách có thể trống.

## Phát triển

```bash
npm test          # Vitest: server, shared và giao diện (jsdom)
npm run typecheck # tsc --noEmit
npm run build     # dist/client và dist/server/index.js
npm start         # bản production, web và API cùng cổng 8787
```

Đo độ phủ cho server và shared:

```bash
npx vitest run --coverage --coverage.include='server/**/*.ts' --coverage.include='shared/**/*.ts'
```

Quy ước làm việc và ghi chú bảo trì nằm trong [AGENTS.md](./AGENTS.md). Tài liệu tham chiếu nguồn dữ liệu nằm trong `docs/reference/`.

## Xử lý sự cố

| Hiện tượng | Cách xử lý |
| :--- | :--- |
| `command not found: npm` | Thêm thư mục Node vào PATH, ví dụ `/opt/homebrew/bin` |
| Cổng 8787 đã bị chiếm | Tắt tiến trình đang giữ cổng, hoặc đổi `PORT` (Văn phòng AI đang gọi cố định cổng 8787) |
| Một mục trống hoặc báo dữ liệu cũ | Mở bảng trạng thái nguồn ở góc phải trên thanh công cụ hoặc xem `http://127.0.0.1:8787/api/health` |
| Không thấy tàu AIS quanh Việt Nam | Điền `AISSTREAM_API_KEY` |
| Tin HPT trên mạng xã hội không có | Bật SearXNG bằng `npm run searxng:up` hoặc điền một trong các khóa tìm kiếm |

## Giới hạn đã biết

- **Dự báo Việt Nam mang tính thử nghiệm.** Mục Vĩ mô & Rủi ro dùng GDP thực quý đã điều chỉnh mùa vụ và CPI tháng so với cùng kỳ từ World Bank GEM, đối chiếu MAE trên giai đoạn kiểm định trước khi hiển thị kỳ kế tiếp. Đây không phải kiểm thử thời gian thực theo ngày công bố, không có khoảng tin cậy và không phải lời khuyên đầu tư.
- **Tham số hiệu chỉnh cố định.** Các mốc đối chiếu vĩ mô Việt Nam trong `shared/macro/calibration.ts` (vùng cân bằng USD/VND, mục tiêu CPI, lãi suất liên ngân hàng) cần được rà soát định kỳ khi chính sách điều hành thay đổi.
- **Nguồn không chính thức.** Yahoo Finance v8, Reddit JSON, trang cảnh báo NCHMF, bảng giá xăng dầu bán lẻ và trang HTML GitHub Trending có thể đổi cấu trúc hoặc giới hạn tần suất bất cứ lúc nào; hệ thống phản ánh ngay trên thanh trạng thái nguồn và giữ lại bản hợp lệ gần nhất trong thời hạn cho phép.
- **Dự báo đa mô hình không phải bảo đảm chính xác.** Thứ hạng sai số giữa các mô hình khí tượng thay đổi theo thời điểm, nên ứng dụng hiển thị dải dao động giữa 6 mô hình thay vì chọn cứng một mô hình.

## Giấy phép

Phát hành theo **GNU Affero General Public License v3.0** (`AGPL-3.0-only`). Xem [LICENSE](./LICENSE).
