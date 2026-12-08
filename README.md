# World Monitor

Bảng theo dõi thời gian thực về địa chính trị, hàng hải, hàng không quân sự, an ninh mạng, chính sách pháp luật và vĩ mô tài chính, tập trung vào **Việt Nam, Biển Đông và ASEAN**.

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

- **Bản đồ 2D/3D** với 17 lớp dữ liệu bật/tắt độc lập: máy bay quân sự, tàu AIS, động đất, thiên tai, xung đột, radar mưa, cáp quang biển và nhiều lớp nữa.
- **6 chuyên mục** ở khung bên phải: tình báo tổng hợp, AI và an ninh mạng, tin nóng, chính sách pháp luật, thị trường và vĩ mô, theo dõi riêng cổ phiếu HPT.
- **Chịu được nguồn lỗi:** mỗi nguồn có cache hai tầng (RAM và đĩa), nên trang mở lên luôn có dữ liệu. Dữ liệu cũ hoặc thiếu bị gắn nhãn hoặc loại khỏi điểm số, không bị thay bằng số giả định.
- **Một lệnh để chạy:** `npm run dev`. Không cần Docker, cơ sở dữ liệu hay dịch vụ đám mây.

## Chạy thử

Cần Node.js 20 trở lên.

```bash
npm install
npm run dev
```

| Địa chỉ | Thành phần |
| :--- | :--- |
| `http://localhost:5174` | Giao diện web (React 19, Vite 6, Tailwind CSS v4, MapLibre GL v5) |
| `http://127.0.0.1:8787` | Backend API và bộ lập lịch thu thập dữ liệu (Hono) |

Muốn mở thêm luồng tàu AIS trực tiếp, tóm tắt bằng AI hoặc cảnh báo Telegram, tạo file cấu hình từ bản mẫu rồi điền khóa cần dùng:

```bash
cp .env.example .env
```

## Trong ứng dụng có gì

### Bản đồ

Chuyển trực tiếp giữa Mercator 2D và địa cầu 3D. Có sẵn các góc nhìn `Global`, `VN · Biển Đông`, `Trung Đông`, `Châu Âu`, `Đông Á`, `Châu Mỹ`; nút `GLIDE` nội suy vị trí tàu và máy bay theo hướng đang đi; **thước đo hải lý (`nm`/`km`), phương vị, thời gian tiếp cận (`ETA`) & vòng bán kính `12 nm` / `200 nm EEZ`**; **thanh tua ngược diễn biến 24 giờ**; **hộp lệnh nhanh `⌘K` / `Ctrl+K`** (lưu góc nhìn qua URL, xuất báo cáo tổng hợp `.md` / PDF); cùng lớp gió và sóng Windy và khung xem truyền hình trực tiếp. Mốc chủ quyền Hoàng Sa, Trường Sa luôn hiện trên bản đồ.

| Nhóm | Lớp dữ liệu | Nguồn |
| :--- | :--- | :--- |
| Quân sự, hàng hải và vũ trụ | Máy bay quân sự, tàu AIS, **quỹ đạo vệ tinh thời gian thực SGP4** (`VNREDSat-1`, `VINASAT-1/2`, `ISS`, `Tiangong`, `Sentinel-1A/2A`, `Landsat 9`, `NOAA-20`, `Himawari-9`) | `adsb.fi` / `adsb.lol` (tự chuyển dự phòng), `AISStream` khi có khóa, CelesTrak NORAD GP + `satellite.js` |
| An ninh mạng | Máy chủ C2/APT, host xâm nhập đa blacklist, tuyến tấn công, nhiễu GPS và sự cố BGP | Feodo Tracker, C2IntelFeeds, SANS ISC DShield, Stamparm IPSUM, Proofpoint Emerging Threats, FireHOL, Blocklist.de, chỉ số NIC hàng không, RIPE |
| Thời tiết và thiên nhiên | Động đất, thiên tai và điểm nóng nhiệt, **hạt gió Biển Đông trực tiếp trên bản đồ**, **ảnh vệ tinh ánh sáng đêm NASA GIBS VIIRS**, **radar mưa 512px kèm thang chú giải cường độ & 15 trạm khí tượng trực tiếp trên bản đồ** (bấm điểm bất kỳ để đo mưa/gió 6 giờ tới), **bão và áp thấp nhiệt đới đang hoạt động** (đường đi, vùng dự báo), **ảnh vệ tinh hồng ngoại Himawari-9** (tắt mặc định) | USGS, NASA EONET, NASA GIBS, GDACS, NOAA NHC, NASA FIRMS, RainViewer, Open-Meteo, dữ liệu bão JTWC qua GDACS, Himawari-9 của JMA |
| Địa chính trị | Điểm nóng xung đột | GDELT |
| Dữ liệu tĩnh | Căn cứ quân sự và bãi phóng, trung tâm dữ liệu AI và đất hiếm, eo biển chiến lược, cơ sở hạt nhân, sàn chứng khoán và ngân hàng trung ương, cáp quang biển | Bộ dữ liệu trong `shared/registries/` |

### Khung bên phải

Chỉ tab đầu được tải khi mở trang; 5 tab còn lại nạp khi bạn bấm vào. Các tab cuộn thống nhất; bộ lọc và số kết quả nằm trước danh sách, còn Live Intel có lối tắt tới các mục chính.

| Tab | Nội dung chính |
| :--- | :--- |
| **Live Intel** | **Thẻ biến động từ lần mở trước (`Delta Briefing`)**; mức cảnh báo chung; bản tin và trợ lý AI; trạng thái các khu vực nóng & **tương quan cảnh báo chéo không gian** (cáp quang biển VN × động đất/tàu rà chậm, bão × luồng hàng hải, nhiễu GPS × máy bay quân sự); thời tiết biển và chất lượng không khí 15 trạm Việt Nam kèm **dự báo 24 giờ từ 6 mô hình**, **thời tiết không gian & bão từ NOAA SWPC** (chỉ số `Kp`, thang bão `G0–G5` / mất sóng ngắn `R0–R5`, gió Mặt Trời L1, từ trường `IMF Bz`), 5 hợp đồng Polymarket biến động mạnh nhất, Google Trends, từ khóa theo dõi, chỉ số bất ổn quốc gia |
| **AI & ML** | **Trung tâm Hệ sinh thái Microsoft & MVP (75 nguồn: 47 chính hãng & MS Learn, 28 cộng đồng & chuyên gia chia theo 5 trụ cột: AI/Copilot, Azure/AKS, Security/Sentinel/KQL, Fabric/Power Platform/Dynamics 365, Dev/.NET/GitHub/PnP)**; tin công nghệ và nghiên cứu từ OpenAI, Anthropic, DeepMind, Hugging Face Daily Papers, GenK, VietnamPlus, IEEE Spectrum, Nature; cảnh báo CERT khu vực & quốc tế (`Cục ATTT · VNCERT/NCA VN`, `SingCERT`, `ACSC`, `HKCERT`, `TWCERT/CC`, `CERT-FR`, `BSI`, `CISA`, `UK NCSC`, `JPCERT/CC`), phòng lab APT/0-day/Cloud (`Kaspersky Securelist`, `ESET`, `watchTowr`, `Check Point`, `Wiz`, `Rapid7`, `Red Canary`, `Huntress`, `Mandiant`, `CrowdStrike`, `SentinelOne`, `Unit 42`, `BleepingComputer`), **hồ sơ định danh nhóm APT/Ransomware chuẩn `MISP Galaxy`**, mã độc chuỗi cung ứng mã nguồn mở `GitHub Security Advisories` (`npm`/`PyPI`/`Go`/`Rust`) & nạn nhân `Ransomware.live`; trạng thái AI và Cloud, GitHub Trending, tra cứu IP hoặc CVE kèm **EPSS %** và phân loại scanner **GreyNoise Community / RIOT** (Shodan InternetDB, GreyNoise, NVD, FIRST.org EPSS), lọc theo MITRE ATT&CK |
| **Tin nóng** | Luồng tin gộp, đếm **độ nóng đa nguồn** (`🔥 N nguồn` khi nhiều tòa soạn độc lập cùng đưa một sự kiện) và khử trùng lặp (theo URL gốc, tiêu đề rút gọn và độ tương đồng nội dung) từ báo chí trong nước (VnExpress, Tuổi Trẻ, Thanh Niên, Dân Trí, Báo Chính phủ, VietnamPlus, VTV, VietNamNet, Báo Công Thương, Báo Đầu Tư, Thời báo Ngân hàng, NLĐ, Tiền Phong, SGGP), định chế quốc tế gốc (Fed, BIS, IAEA, Crisis Group, UN News, ASEAN, WHO), hàng hải Biển Đông & chiến lược (AMTI CSIS, Naval News, gCaptain, War on the Rocks), ASEAN & Đông Á (Straits Times, Taipei Times, Yonhap, Nikkei Asia, NHK World, Inquirer, Bangkok Post, Antara, BBC, Euronews, Le Monde, RTÉ), cùng Wikimedia, GDELT, Hacker News, Reddit và động đất đáng chú ý của USGS xảy ra trong 24 giờ trước lúc thu thập; tìm kiếm và lọc theo nhóm, nguồn, thời gian, địa điểm được nhận diện hoặc loại luồng; dịch tự động tiêu đề sang tiếng Việt; bấm tin để bản đồ bay tới tọa độ sự kiện. Tin mới hoặc động đất đáng chú ý không mặc nhiên là cảnh báo khẩn cấp; tham khảo cơ quan chức năng địa phương. |
| **Chính sách** | Văn bản mới ban hành và sắp/vừa có hiệu lực từ Cổng Thông tin Chính phủ (kèm ngày có hiệu lực, cơ quan ban hành, người ký từ trang chi tiết chính thức), Công báo, Bộ Khoa học và Công nghệ, Báo Đại biểu Nhân dân (Quốc hội), Thời báo Tài chính VN (Bộ Tài chính), Báo Kiểm toán, LuatVietnam, Thời báo Ngân hàng, Báo Đấu Thầu, Báo Công Thương và nhóm Nghị quyết 57, 59, 66, 68; khử trùng lặp theo số hiệu văn bản và độ tương đồng tiêu đề, tự bóc tách quan hệ sửa đổi, thay thế, bãi bỏ, hướng dẫn văn bản khác, **chế độ Đồ thị Pháp lý tương tác trực quan** và mở nhanh đối chiếu hiệu lực trên TimLuat.vn / vbpl.vn; tóm tắt 3 ý bằng AI khi bạn yêu cầu |
| **Thị trường** | Toàn cảnh giá VN-Index, USD/VND, vàng SJC và thế giới, **giá xăng dầu bán lẻ trong nước** (`RON 95-V/III`, `E5 RON 92`, `DO` Vùng 1 & Vùng 2 đặt cạnh `WTI / Brent`), S&P 500 và Bitcoin; **đồ thị nến tương tác `TradingView Lightweight Charts` cho cả chỉ số lẫn từng mã cổ phiếu Việt Nam (`VN30`, `HPT`, `HOSE/HNX/UPCoM`)** kèm **`Volume Profile (VPVR · POC & Value Area 70%)`, `Anchored VWAP`**, `MA50/MA200`, `RSI(14)`, khối lượng, `Drawdown %` & **Watchlist cá nhân**; **bản đồ nhiệt `Squarified Treemap` rổ VN30 & ngành HOSE**; **vi cấu trúc & bộ lọc cổ phiếu HOSE**; **quản trị rủi ro định lượng `QuantStats`**; **đòn bẩy phái sinh & dòng vốn Stablecoin**; cùng phân tích sức khỏe vĩ mô, khẩu vị rủi ro và lịch sự kiện |
| **HPT** | Theo dõi riêng Công ty Cổ phần Dịch vụ Công nghệ Tin học HPT (UPCoM: `HPT`): giá và định giá, lưu ký & chốt quyền VSDC/HNX, công bố thông tin, thông báo đấu thầu, **radar giám sát chứng chỉ SSL & phát hiện tên miền giả mạo `hpt.vn` trên sổ cái `Certificate Transparency` (`crt.sh`)**, báo chí tài chính - doanh nghiệp (CafeF, Vietstock, Báo Đầu Tư, Công Thương, Thời báo Ngân hàng, Diễn đàn Doanh nghiệp), diễn đàn, kênh Telegram chứng khoán và mạng xã hội. Tự khử trùng lặp chéo nguồn, loại tin từ chính HPT và tin tuyển dụng, phân loại sắc thái, hiện chấm báo khi có tin mới trong 24 giờ |

## Dữ liệu và độ tin cậy

- **22 bộ thu thập** chạy theo chu kỳ từ 30 giây đến 6 giờ (xem `server/index.ts`). Nếu một lượt quét chưa xong thì lượt sau không chạy chồng.
- **Cache hai tầng:** đọc ghi trên RAM, ghi nguyên tử xuống `.cache/*.json`. Khi nguồn lỗi, hệ thống giữ lại bản trước đó và đánh dấu là cũ.
- **Thiếu hoặc quá cũ thì không bịa:** tính toán vĩ mô loại dữ liệu giữ lại quá 7 ngày và kỳ quan sát không rõ hoặc quá hạn. World Bank chỉ dùng năm hiện tại hoặc năm trước; chỉ tiêu tháng/quý của FRED và Việt Nam chỉ dùng kỳ hiện tại hoặc liền trước; chỉ tiêu ngày/tuần có ngưỡng riêng. Bảng World Bank và FRED cũng ẩn các kỳ quá hạn. Đây là bộ lọc thận trọng, không xác nhận dữ liệu đã là bản mới nhất do nguồn công bố.
- **Dự báo và rủi ro:** dự báo Việt Nam tự kiểm tra lại kỳ và tải lại định kỳ; dữ liệu quá hạn không được hiển thị như hiện tại. Rủi ro định lượng loại chuỗi không rõ thời điểm hoặc quá 7 ngày (Bitcoin 2 ngày), còn biểu đồ lịch sử vẫn được giữ. Tỷ giá Vietcombank dùng ngày trong XML nguồn, không thay bằng ngày tải.
- **Giá và thời điểm nguồn:** tỷ giá ER-API giữ riêng thời điểm quan sát và thời điểm tải; thiếu thời điểm hoặc quá 48 giờ được đánh dấu cũ. Giá phiên Yahoo và VN-Index không rõ thời điểm hoặc quá 7 ngày được đánh dấu cũ. Thiếu giá đóng cửa phiên trước thì biến động VN-Index và VN30 hiển thị không rõ. Giá vàng Mi Hồng không rõ hoặc quá 6 giờ được đánh dấu tham khảo cũ và không tạo cảnh báo chênh lệch; Fear & Greed thiếu thời điểm hoặc quá 7 ngày không được coi là mới.
- **Vị trí AIS:** vị trí Digitraffic quá 30 phút hoặc không rõ thời điểm không được hiển thị; AISStream yêu cầu thời gian gửi hợp lệ trong 25 phút. Thời gian gửi không đảm bảo là thời gian đo vị trí. Tin AIS tĩnh không làm mới vị trí; nội suy tàu chỉ dùng hướng chuyển động và tốc độ khả dụng. Nguồn Digitraffic lỗi được phản ánh trong trạng thái collector, kể cả khi còn dữ liệu lưu tạm.
- **MapLibre:** `npm audit` có thể vẫn báo GHSA-jrc7-96c5-q579 cho v5.24.1 dù [ghi chú phát hành v5.24.1](https://github.com/maplibre/maplibre-gl-js/releases/tag/v5.24.1) xác nhận đã đưa bản sửa #8189 vào v5. Kiểm thử attribution bao gồm trường hợp các thuộc tính nguy hiểm liền nhau; cảnh báo phụ thuộc vẫn cần được theo dõi.
- **Số liệu thời gian thực** (giá crypto Binance, xác suất Polymarket, vị trí tàu, luồng tin) đẩy xuống trình duyệt qua SSE tại `/api/stream`.
- **Tra cứu quốc gia:** đặt `RESTCOUNTRIES_API_KEY` trong `.env` sau khi thu hồi khóa đã lộ. Tra cứu qua server, cache 24 giờ, giới hạn 30 lượt upstream / 24 giờ cho mỗi tiến trình (khởi động lại sẽ đặt lại giới hạn; quota gói miễn phí dùng chung toàn tài khoản). Không đưa khóa vào trình duyệt.
- **Open-Meteo:** mục Live Intel có nhiệt độ mặt biển, dòng chảy, sóng lừng và dự báo mưa/gió theo giờ; lưu lượng sông là mô phỏng GloFAS tại ô lưới gần trung tâm Hà Nội và TP.HCM, chưa xác minh sông, không phải mực nước hay cảnh báo lũ. Dữ liệu là mô hình tham khảo, không dùng dẫn đường. Gói miễn phí chỉ dành cho phi thương mại và cần ghi nguồn theo [điều khoản Open-Meteo](https://open-meteo.com/en/terms).
- **Lịch gắn nhãn "Ước tính"** không phải ngày công bố đã xác nhận. Hãy đối chiếu lịch chính thức.

## Kiến trúc

```text
server/
  app.ts          Định tuyến Hono, kiểm tra bảo mật, giới hạn tần suất, SSE
  index.ts        Đăng ký 22 collector, luồng thời gian thực, khởi động HTTP
  cache/          Bộ lập lịch và kho lưu trữ RAM + .cache/*.json
  collectors/     Thu thập theo nguồn (markets/, hpt/, legal/ là các module con)
  realtime/       SSE hub, WebSocket Binance và Polymarket, luồng tin hợp nhất
  lib/            AI Groq/Gemini, tra cứu IOC/CVE, sổ cái pha vĩ mô, dịch, Telegram
shared/
  macro/          Chấm điểm sức khỏe vĩ mô VN/Mỹ, khẩu vị rủi ro, phân bổ, kiểm tra độ tươi
  registries/     Dữ liệu tọa độ tĩnh
  intelligence.ts Chỉ số bất ổn quốc gia, trạng thái khu vực, từ khóa đột biến
  dead-reckoning.ts  Nội suy vị trí cho mục tiêu có hướng đi xác định
client/src/
  App.tsx, components/, hooks/   Bản đồ, thanh điều khiển, 6 tab bên phải
tests/            Vitest: collector, mô hình vĩ mô, giao diện React (jsdom), xử lý lỗi
infra/            Cấu hình SearXNG tùy chọn
```

## Cấu hình

Mọi biến đều tùy chọn. **Không đưa file `.env` lên kho mã nguồn.**

| Biến | Tác dụng |
| :--- | :--- |
| `AISSTREAM_API_KEY` | Luồng tàu AIS trực tiếp từ `aisstream.io` |
| `GROQ_API_KEY` | Bản tin AI, hỏi đáp dữ liệu, tóm tắt văn bản pháp luật |
| `GEMINI_API_KEY` | AI dự phòng khi không có Groq hoặc Groq quá tải |
| `GITHUB_TOKEN` | Nâng hạn mức GitHub API từ 60 lên 5.000 lượt mỗi giờ (chỉ cần quyền đọc) |
| `RESTCOUNTRIES_API_KEY` | Tra cứu thông tin quốc gia, chỉ dùng phía server |
| `APIFY_API_TOKEN` | Quét bài Facebook và LinkedIn của bên thứ ba nhắc tới HPT, tối đa một lần mỗi 12 giờ, trần 0,04 USD mỗi lần |
| `FRED_API_KEY` | Chuỗi lãi suất, lợi suất, lạm phát kỳ vọng, thanh khoản Fed |
| `NASA_FIRMS_API_KEY` | Điểm nóng nhiệt vệ tinh độ phân giải 375 m |
| `TELEGRAM_BOT_TOKEN`, `TELEGRAM_CHAT_ID` | Bot chạy ngầm, báo tin mới về HPT (không có giao diện cấu hình) |
| `SERPER_API_KEY` | Tìm kiếm Google JSON qua `serper.dev` cho tin HPT (lưu đệm đĩa, tự giới hạn tối đa 1 lượt/giờ) |
| `SEARXNG_BASE_URL` | Máy tìm kiếm SearXNG cục bộ cho tin HPT trên mạng xã hội (bật bằng `npm run searxng:up`, đặt `off` để tắt) |
| `HPT_TELEGRAM_CHANNELS` | Kênh Telegram công khai bổ sung để quét tin HPT (phân tách bằng dấu phẩy) |
| `GOOGLE_CSE_API_KEY`, `GOOGLE_CSE_CX` | Google Programmable Search gói miễn phí, tự giới hạn dưới 72 lượt/ngày |
| `META_PAGE_ID`, `META_PAGE_ACCESS_TOKEN` | Meta Graph API cho bài gắn thẻ Fanpage do bạn quản lý |
| `PORT` (mặc định `8787`), `HOST` (mặc định `127.0.0.1`) | Cổng và địa chỉ mà server lắng nghe |
| `ALLOWED_ORIGINS` | Origin bổ sung được gọi API, đồng thời mở rộng danh sách `Host` hợp lệ |
| `TRUST_PROXY` | Đặt `1` khi chạy sau reverse proxy để tính giới hạn theo `X-Forwarded-For` |

Tab HPT cảnh báo khi giá hoặc tin được giữ lại từ lần trước; nếu toàn bộ nguồn mất kết nối, trạng thái nguồn chuyển sang lỗi thay vì làm mới thời gian dữ liệu cũ. Serper chờ ít nhất một giờ giữa các lần thử, kể cả khi kết quả rỗng hoặc yêu cầu lỗi; nếu không ghi được cache, giới hạn qua lần khởi động lại không được bảo đảm. Cảnh báo Telegram chưa gửi do lỗi cấu hình sẽ được thử lại trong cửa sổ tin mới 72 giờ.

Giá tham chiếu HPT được ghi rõ và không giả định biến động hoặc khối lượng giao dịch. SearXNG và Google CSE cũng giới hạn tần suất khi truy vấn lỗi hoặc trả rỗng; giới hạn này chỉ tồn tại trong phiên chạy.

Giá PAXG/USDT từ Binance là công cụ riêng, không thay thế giá vàng kỳ hạn COMEX. Giá, tiền số và vàng Việt Nam được giữ lại tối đa 6 giờ khi nguồn tương ứng lỗi và hiển thị nhãn dữ liệu cũ; Fear & Greed giữ tối đa 7 ngày khi các nguồn khác vẫn cập nhật. Nếu mọi nguồn thị trường và vĩ mô đều lỗi, collector không gia hạn snapshot cũ và toàn bộ snapshot hết hạn sau tối đa 6 giờ. Kết nối SSE không bảo đảm nguồn giá đang hoạt động.

Giá Yahoo, tỷ giá ER-API và phiên VN-Index/VN30 hiển thị thời điểm quan sát do nguồn cung cấp (hoặc “không rõ”), tách biệt với thời điểm tải; giá thiếu thời điểm hoặc quá 7 ngày không dùng để chấm điểm vĩ mô. Khi nguồn chỉ trả một phần, các mã còn thiếu được giữ lại tối đa 6 giờ và đánh dấu cũ. Chênh lệch vàng dùng đầu vào cũ hơn 6 giờ hoặc không rõ thời điểm chỉ mang tính tham khảo và không dùng cho cảnh báo La bàn. Vốn hóa, khối lượng và biến động tiền số không có dữ liệu được hiển thị là không rõ; vốn hóa và khối lượng quá 6 giờ bị ẩn độc lập với giá Binance realtime.

## API và bảo mật

Các đường dẫn dưới `/api`:

| Đường dẫn | Mục đích |
| :--- | :--- |
| `GET /bootstrap`, `GET /live-fast` | Dữ liệu khởi tạo và các lớp cập nhật nhanh |
| `GET /stream` | Kênh SSE đẩy dữ liệu thời gian thực |
| `GET /health` | Trạng thái và lỗi của từng collector |
| `GET /marketing-brief` | Tin đã gom nhóm cho ứng dụng Văn phòng AI |
| `GET /ioc-lookup` | Tra cứu IP hoặc CVE |
| `GET /ai-sitrep`, `POST /ai-sitrep/refresh`, `POST /ai-ask`, `POST /policy-summarize` | Tác vụ dùng AI |
| `POST /refresh/:collectorName` | Ép làm mới một collector |

Các chốt chặn bật sẵn trong `server/app.ts`:

- Chỉ lắng nghe `127.0.0.1` theo mặc định. Muốn mở ra ngoài phải đổi `HOST` có chủ đích.
- Kiểm tra header `Host` để chặn DNS rebinding; kiểm tra `Origin` và `Sec-Fetch-Site` trên các yêu cầu ghi để chặn CSRF; giới hạn thân yêu cầu 16 KB; CORS chỉ nhận `localhost` và các origin khai báo trong `ALLOWED_ORIGINS`.
- Luồng SSE `/api/stream` tối đa 200 kết nối (quá thì trả 503); máy khách đọc chậm bị ngắt thay vì để bộ đệm phình mãi. Các bộ nhớ đệm trong tiến trình đều có trần.
- Chạy bằng `docker compose`: ứng dụng giới hạn 1 GB RAM (heap Node 768 MB), SearXNG 512 MB, 256 tiến trình mỗi container, log xoay vòng 10 MB × 3 file. Đặt `WM_MEM_LIMIT` để đổi giới hạn RAM của ứng dụng.
- Endpoint AI và làm mới collector đều có giới hạn tần suất. Tóm tắt chính sách chỉ nhận `id`, tiêu đề được đọc từ dữ liệu trên server.
- Đường dẫn bài viết từ nguồn ngoài chỉ được dùng khi là `http:` hoặc `https:`, cả trên giao diện lẫn trong tin nhắn Telegram.

Ứng dụng **không có xác thực người dùng**. Nếu triển khai công khai, hãy đặt sau reverse proxy có xác thực.

## Tích hợp với Văn phòng AI

Tab **Radar tin tức** của ứng dụng [Văn phòng AI](../AI%20Agent/README.md) đọc `GET http://localhost:8787/api/marketing-brief`. Dự án đó chỉ cần backend:

```bash
npm run dev:server          # trong thư mục worldmonitor
# hoặc, trong thư mục Văn phòng AI nằm cạnh:
npm run dev:all
```

Kết quả trả về:

```json
{
  "items": [
    {
      "id": "...",
      "bucket": "cyber",
      "title": "...",
      "source": "...",
      "publishedAt": 1796700000000,
      "url": "https://...",
      "summaryFacts": ["..."]
    }
  ]
}
```

`bucket` là một trong `cyber`, `ai`, `microsoft`, `tech`, `policy`. Dữ liệu lấy từ kho đệm của các collector, nên ngay sau khi khởi động danh sách có thể trống.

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

Quy ước làm việc và nợ kỹ thuật hiện tại nằm trong [AGENTS.md](./AGENTS.md). Tài liệu tham chiếu nguồn dữ liệu nằm trong `docs/reference/`.

## Xử lý sự cố

| Hiện tượng | Cách xử lý |
| :--- | :--- |
| `command not found: npm` | Thêm thư mục Node vào PATH, ví dụ `/opt/homebrew/bin` |
| Cổng 8787 đã bị chiếm | Tắt tiến trình đang giữ cổng, hoặc đổi `PORT` (Văn phòng AI đang gọi cố định cổng 8787) |
| Một mục trống hoặc báo dữ liệu cũ | Xem lỗi từng nguồn tại `http://127.0.0.1:8787/api/health` |
| Không thấy tàu AIS quanh Việt Nam | Điền `AISSTREAM_API_KEY` |
| Tin HPT trên mạng xã hội không có | Bật SearXNG bằng `npm run searxng:up` hoặc điền một trong các khóa tìm kiếm |

## Giới hạn đã biết

- **Dự báo Việt Nam mang tính thử nghiệm.** Mục Vĩ mô & Rủi ro dùng GDP thực quý đã điều chỉnh mùa vụ và CPI tháng so với cùng kỳ từ World Bank GEM. Mô hình chọn giữa giá trị kỳ trước và trung bình 4 kỳ bằng một giai đoạn lịch sử, sau đó đối chiếu MAE trên 12 quý hoặc 24 tháng tiếp theo. Chỉ hiển thị dự báo kỳ kế tiếp nếu dữ liệu chưa quá kỳ hiện tại và mô hình không kém chuẩn kỳ trước. Kiểm thử dùng chuỗi đã điều chỉnh, không có phiên bản tại ngày công bố; không phải kiểm thử thời gian thực, không có khoảng tin cậy, và không phải lời khuyên đầu tư. Nguồn có thể trễ nhiều kỳ. Các bảng sức khỏe vĩ mô khác vẫn là tín hiệu từ số liệu đã công bố, không phải dự báo. Web không hiển thị tỷ trọng danh mục: kiểm định 11/2026 trên dữ liệu 2019–2026 (thiếu số vĩ mô Việt Nam, Polymarket, độ rộng VN30; chênh lệch HY chỉ có từ 11/2023) cho thấy tỷ trọng cổ phiếu theo điểm tổng hợp có Sharpe thấp hơn giữ cố định cùng mức trung bình trên cả VN-Index và S&P 500, và điểm tương quan âm với lợi nhuận 3–6 tháng sau đó.
- **Tham số hiệu chỉnh cố định.** Một số mốc đối chiếu của Việt Nam (vùng cân bằng USD/VND, CPI, lãi suất liên ngân hàng) là hằng số trong mã và trôi dần theo thời gian. Cần rà soát định kỳ, có nguồn và có kiểm thử.
- **Nguồn không chính thức.** Yahoo Finance v8, RSSHub, Reddit JSON, trang cảnh báo NCHMF có thể đổi cấu trúc hoặc chặn truy cập bất cứ lúc nào. Xem trạng thái từng nguồn trên thanh công cụ hoặc tại `/api/health`.
- **Dữ liệu bão lấy từ GDACS, chưa trực tiếp từ JMA/JTWC.** GDACS đăng lại cảnh báo JTWC (đường đi, vùng dự báo) và cấu trúc đã được kiểm chứng bằng cả bão đang hoạt động lẫn bão đã qua. Bản tin trực tiếp của JMA (`targetTc.json`) và JTWC chưa được dùng vì chưa có bão để xác minh cấu trúc dữ liệu.
- **Dự báo đa mô hình không phải bảo đảm chính xác.** Khi kiểm tra với quan trắc của Singapore, thứ hạng các mô hình thay đổi theo thời điểm; vì vậy ứng dụng hiển thị khoảng dao động giữa mô hình thay vì chọn một mô hình.
- **Kiểm thử giao diện còn hạn chế.** Có test tương tác React trong jsdom, nhưng chưa thay được kiểm thử trên trình duyệt thật, công nghệ trợ năng và độ tương phản.

## Giấy phép

Phát hành theo **GNU Affero General Public License v3.0** (`AGPL-3.0-only`). Xem [LICENSE](./LICENSE).
