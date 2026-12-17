# Nghiên cứu Mở rộng Nguồn Dữ liệu cho Trạm tin (`World Monitor` · 12/2026)

Báo cáo này tổng hợp kết quả kiểm toán toàn bộ **22 collector** và **5 luồng thời gian thực** trong [index.ts](file:///Users/vophuthinh/Code/worldmonitor/server/index.ts#L140-L350), đối chiếu với kho **551 nguồn dữ liệu tham chiếu** tại `docs/reference/worldmonitor-apis/`, đồng thời **kiểm thử mạng trực tiếp (`HTTP 200`) vào ngày 17/12/2026** để đảm bảo mọi nguồn đề xuất đều tuân thủ triết lý cốt lõi của dự án:
- **Gọi trực tiếp upstream, chạy ngay bằng `npm run dev` không cần khóa API** (khóa miễn phí chỉ đóng vai trò mở rộng tùy chọn).
- **Tương thích giấy phép `AGPL-3.0`** và phù hợp kiến trúc **6 chuyên mục dạng bảng (`panel-only`, không dùng bản đồ)**.

> [!IMPORTANT]
> Qua đối chiếu mã nguồn và `.cache/host-pauses.json`, hệ thống hiện có **4 điểm mù dữ liệu lớn nhất khi chạy chế độ không khóa API (`keyless`)**:
> 1. **5 hành lang hàng hải chiến lược (Biển Đông, Malacca, Đài Loan, Hormuz, Biển Đỏ) luôn hiển thị `0 tàu`** nếu thiếu `AISSTREAM_API_KEY`, vì [maritime-vessels.ts](file:///Users/vophuthinh/Code/worldmonitor/server/collectors/maritime-vessels.ts#L5-L18) chỉ fallback về `meri.digitraffic.fi` (vùng biển Baltic/Bắc Âu).
> 2. **Toàn bộ Vĩ mô Mỹ trống rỗng (`[]`)** nếu thiếu `FRED_API_KEY` trong [fred.ts](file:///Users/vophuthinh/Code/worldmonitor/server/collectors/markets/fred.ts#L379-L380), và **6 chỉ số Vĩ mô Việt Nam** đang phụ thuộc đơn điểm vào HTML scraper của `tradingeconomics.com` trong [vn-valuation-macro.ts](file:///Users/vophuthinh/Code/worldmonitor/server/collectors/markets/vn-valuation-macro.ts#L129-L212).
> 3. **Hạ tầng Internet / BGP ở [cloudflare-radar.ts](file:///Users/vophuthinh/Code/worldmonitor/server/collectors/cloudflare-radar.ts#L512-L523) trả rỗng hoàn toàn** khi không có `CLOUDFLARE_API_TOKEN`.
> 4. **Collector [natural-events.ts](file:///Users/vophuthinh/Code/worldmonitor/server/collectors/natural-events.ts#L11-L14) chỉ quét bão Đại Tây Dương / Đông Thái Bình Dương (`nhc.noaa.gov`)** — bỏ sót nguồn bão Tây Bắc Thái Bình Dương & Biển Đông, đồng thời dữ liệu `earthquakes` và `natural-events` đang chạy ngầm nhưng chưa có thẻ hiển thị trên [LiveIntelTab.tsx](file:///Users/vophuthinh/Code/worldmonitor/client/src/components/right-panel/LiveIntelTab.tsx#L50-L73).

---

## Bản đồ Kiến trúc Dữ liệu Đề xuất Bổ sung theo 6 Chuyên mục

```mermaid
flowchart LR
  subgraph S["Nguồn Mở Mới (Đã kiểm chứng HTTP 200 · Keyless)"]
    PW["IMF PortWatch ArcGIS REST\n(28 Eo biển + 10 Cảng VN)"]
    EVN["Hồ chứa Thủy điện EVN\n+ Khí tượng Sân bay METAR"]
    TY["Bão Tây TBD (JMA + JTWC)\n+ Y tế dịch tễ WHO DON"]
    IO["CAIDA IODA Outages v2\n+ FIR Việt Nam ADS-B"]
    WC["WiChart Vĩ mô VN Mở rộng\n(GDP, IIP, PMI, FDI, LSHĐ)"]
    FU["Phái sinh KRX/VN30 SSI+DNSE\n+ Sàn HNX / UPCoM"]
    US["NY Fed (SOFR/RRP) + US Treasury\n(TGA + Yield Curve) + BIS SDMX"]
    AI["OpenRouter Models + HF Hub\n+ Kalshi + Metaculus + Groq Status"]
    CY["PhishStats .vn + OSV.dev\n+ deps.dev + CertStream WS"]
    PL["Dự thảo VBQPPL Chính phủ\n+ Đấu thầu WB VN + Bluesky API"]
  end

  PW --> T1["1. Live Intel"]
  PW --> T5["5. Thị trường & Vĩ mô"]
  EVN --> T1
  TY --> T1
  IO --> T1
  WC --> T5
  FU --> T5
  US --> T5
  AI --> T2["2. AI & ML / Cyber"]
  AI --> T1
  CY --> T2
  CY --> T6["6. HPT Corporate"]
  PL --> T4["4. Chính sách VN"]
  PL --> T6
  PL --> T3["3. Tin nóng"]
```

---

## 1. Chuyên mục `Live Intel` — Hàng hải Biển Đông, Thủy văn Thực đo, Bão Tây TBD & Hạ tầng

### 1.1. IMF PortWatch ArcGIS FeatureServer (Lưu lượng 28 Eo biển & 10 Cảng biển Việt Nam)
- **Khoảng trống hiện tại:** Khi không cấu hình `AISSTREAM_API_KEY`, [maritime-vessels.ts](file:///Users/vophuthinh/Code/worldmonitor/server/collectors/maritime-vessels.ts#L196-L215) chỉ có dữ liệu tàu vùng Baltic; đồng thời công thức `disruptionScore` trong [catalysts-and-chokepoints.ts](file:///Users/vophuthinh/Code/worldmonitor/shared/catalysts-and-chokepoints.ts#L383-L390) đang cộng điểm rủi ro khi *nhiều tàu hơn* thay vì phát hiện sụt giảm lưu lượng khi phong tỏa/né tuyến.
- **Endpoint chính thức (Keyless JSON, đã test `HTTP 200`):**
  - Danh mục & lưu lượng ngày qua 28 eo biển (`chokepoint5` **Malacca**, `chokepoint11` **Đài Loan**, `chokepoint14` **Luzon**, `chokepoint25` **Balabac**, `chokepoint27` **Mindoro**, `chokepoint6` **Hormuz**, `chokepoint4` **Bab el-Mandeb**, `chokepoint1` **Suez**, `chokepoint7` **Mũi Hảo Vọng**):
    `https://services9.arcgis.com/weJ1QsnbMYJlCHdG/ArcGIS/rest/services/Daily_Chokepoints_Data/FeatureServer/0/query`
  - Lưu lượng tàu cập cảng & sản lượng xuất/nhập khẩu hàng ngày (tấn) của **10 cảng biển Việt Nam** (`port903` **Cái Mép**, `port1291` **Sài Gòn**, `port434` **Hải Phòng**, `port213` **Dung Quất**, `port269` **Đà Nẵng**, `port1078` **Quy Nhơn**, `port473` **Hòn Gai**, `port819` **Nghệ Tĩnh**, `port1375` **Vũng Tàu**, `port983` **Cần Thơ**):
    `https://services9.arcgis.com/weJ1QsnbMYJlCHdG/ArcGIS/rest/services/Daily_Ports_Data/FeatureServer/0/query`
  - Cảnh báo gián đoạn chuỗi cung ứng toàn cầu:
    `https://services9.arcgis.com/weJ1QsnbMYJlCHdG/ArcGIS/rest/services/portwatch_disruptions_database/FeatureServer/0/query`
- **Lưu ý kỹ thuật khi gọi:** Luôn lọc theo trường có chỉ mục `where=portid IN (...) AND year=2026 AND month>=11` (trả về `< 400ms`), tránh `orderByFields=date DESC` không kèm `portid`/`year` gây full-scan timeout.
- **Giá trị mang lại:** Cung cấp số chuyến tàu container/tàu dầu (`n_container`, `n_tanker`, trọng tải `capacity` DWT) và biến động `%` so với trung bình 30 ngày cho mọi hành lang Biển Đông mà **không cần `AISSTREAM_API_KEY`**, đồng thời tạo chỉ báo **Nowcast Xuất Nhập Khẩu Hàng Hải Việt Nam** cho tab `Thị trường`.

### 1.2. Mực nước Thực đo & Xả lũ 45+ Hồ chứa Thủy điện EVN
- **Khoảng trống hiện tại:** [README.md](file:///Users/vophuthinh/Code/worldmonitor/README.md#L70) ghi rõ giới hạn hiện hữu: lưu lượng sông Open-Meteo GloFAS chỉ là mô phỏng mô hình tại 2 điểm lưới (Hà Nội & tọa độ đô thị TP.HCM, thiếu ĐBSCL/Cần Thơ), không phải mực nước thực đo hay lệnh mở cửa xả lũ.
- **Endpoint chính thức (Keyless HTML bảng chuẩn 51 dòng, đồng bộ mỗi 15 phút, đã test `HTTP 200`):**
  `https://hochuathuydien.evn.com.vn/PageHoChuaThuyDienEmbedEVN.aspx`
- **Trường dữ liệu thực tế:** Tên hồ (Hòa Bình, Sơn La, Lai Châu, Tuyên Quang, Thác Bà, Bản Vẽ, Trị An, Đa Nhim, Sê San, Ba Hạ...), thời điểm đồng bộ, mực nước thượng lưu `Htl` (m), mực nước dâng bình thường `Hdbt`, mực nước chết `Hc`, lưu lượng nước về hồ `Qve` ($\text{m}^3/\text{s}$), tổng lượng xả `ΣQx`, **xả qua đập tràn `Qxt`** và xả qua nhà máy `Qxm`.
- **Giá trị mang lại:** Cảnh báo tức thì khi các hồ thượng nguồn sông Hồng / miền Trung / Đồng Nai mở cửa xả tràn (`Qxt > 0`), đồng thời tính **tỷ lệ tích nước hữu ích toàn hệ thống** $(H_{tl} - H_c)/(H_{dbt} - H_c)$ làm chỉ báo sớm an ninh điện năng mùa khô cho nhóm cổ phiếu điện/công nghiệp.

### 1.3. Bão Tây Bắc Thái Bình Dương / Biển Đông (JMA + JTWC + HKO) & Khí tượng Hàng không METAR Sân bay VN
- **Khoảng trống hiện tại:** [natural-events.ts](file:///Users/vophuthinh/Code/worldmonitor/server/collectors/natural-events.ts#L11-L14) đang đọc `nhc.noaa.gov` (chỉ có bão Mỹ/Đại Tây Dương) và không có dữ liệu thời tiết hàng không sân bay Việt Nam.
- **Endpoint chính thức (Keyless, đã test `HTTP 200`):**
  - **Cơ quan Khí tượng Nhật Bản (JMA JSON):** `https://www.jma.go.jp/bosai/typhoon/data/targetTc.json` (tâm bão, áp suất hPa, sức gió cực đại vùng Tây Bắc TBD & Biển Đông).
  - **Trung tâm Cảnh báo Bão Liên hợp Hải quân Mỹ (JTWC RSS):** `https://www.metoc.navy.mil/jtwc/rss/jtwc.rss`.
  - **Đài Thiên văn Hồng Kông (HKO Open Data JSON):** `https://data.weather.gov.hk/weatherAPI/opendata/weather.php?dataType=fnd&lang=en`.
  - **NOAA Aviation Weather Center METAR/TAF JSON (5 sân bay quốc tế VN):**
    `https://aviationweather.gov/api/data/metar?ids=VVNB,VVTS,VVDN,VVCR,VVPQ&format=json`
    Trả về phân loại điều kiện bay thực tế (`VFR` / `MVFR` / `IFR` / `LIFR`), trần mây, tầm nhìn, gió giật và khí áp tại **Nội Bài (`VVNB`), Tân Sơn Nhất (`VVTS`), Đà Nẵng (`VVDN`), Cam Ranh (`VVCR`), Phú Quốc (`VVPQ`)**.

### 1.4. Giám sát Sự cố Internet CAIDA IODA v2 (Keyless Fallback cho Cloudflare Radar) & Sửa lỗi Nhiễu GPS FIR Việt Nam
- **Khoảng trống hiện tại:** Khi không có `CLOUDFLARE_API_TOKEN`, [cloudflare-radar.ts](file:///Users/vophuthinh/Code/worldmonitor/server/collectors/cloudflare-radar.ts#L512-L523) không có dữ liệu; trong khi [vietnam-env-outages.ts](file:///Users/vophuthinh/Code/worldmonitor/server/collectors/vietnam-env-outages.ts#L673-L704) luôn phát 1 bản tin heartbeat `bgp:VN` (`NOMINAL`) làm [SpaceWeatherSection.tsx](file:///Users/vophuthinh/Code/worldmonitor/client/src/components/right-panel/SpaceWeatherSection.tsx#L227-L234) báo nhầm *"1 điểm nhiễu GPS/BGP"* liên tục.
- **Endpoint chính thức (Keyless JSON, đã test `HTTP 200`):**
  - **Georgia Tech CAIDA IODA v2:** `https://api.ioda.inetintel.cc.gatech.edu/v2/signals/raw/country/VN?from=...&until=...` (và theo từng ASN: `AS45899` VNPT, `AS7552` Viettel, `AS18403` FPT, `AS131429` MobiFone) — đo đồng thời 3 tín hiệu độc lập: định tuyến BGP, Active Probing (Merit/Ping) và kính viễn vọng mạng Darknet.
  - **Mở rộng probe ADS-B vùng FIR Hà Nội & FIR TP.HCM:** Bổ sung tọa độ `16.0, 108.0` (Đà Nẵng / Trung Bộ) và nâng ngưỡng cảnh báo nhiễu GPS từ `jammed >= 1` máy bay lên tỷ lệ phần trăm máy bay bị `NIC <= 4` để loại bỏ nhiễu giả từ transponder đơn lẻ.
  - **Cảnh báo dịch bệnh WHO Disease Outbreak News (Keyless OData JSON, đã test `HTTP 200`):** `https://www.who.int/api/news/diseaseoutbreaknews?sf_provider=dynamicProvider372&sf_culture=en&$top=10&$orderby=PublicationDateAndTime%20desc` — giám sát an ninh sinh học / dịch tễ khu vực ASEAN.

---

## 2. Chuyên mục `Thị trường & Vĩ mô` — Phái sinh KRX/VN30, Mở rộng Vĩ mô VN & Vĩ mô Mỹ Keyless

### 2.1. Phái sinh Chứng khoán Việt Nam (`VN30F1M` / `VN30F2M` KRX) & Toàn cảnh Sàn HNX / UPCoM
- **Khoảng trống hiện tại:** Crypto đã có đầy đủ Funding Rate, Mark-Index Basis và Open Interest, nhưng Chứng khoán Việt Nam hoàn toàn thiếu **Basis phái sinh (`VN30F1M - VN30`)**, **Khối lượng mở (`OI`)** và **Khối ngoại Long/Short phái sinh**. Ngoài ra [vn-microstructure.ts](file:///Users/vophuthinh/Code/worldmonitor/server/collectors/markets/vn-microstructure.ts#L21-L25) mới chỉ quét sàn HOSE (bỏ sót `HPT`, `ACV`, `BSR`, `MCH`, `PVS`, `IDC` trên HNX/UPCoM) và đọc hệ số tài chính từ file GitHub tĩnh `ttqteo/vnstock-js`.
- **Endpoint chính thức (Keyless JSON, đã test `HTTP 200`):**
  - **Bảng giá & OI Phái sinh trực tiếp SSI iBoard:** `https://iboard-query.ssi.com.vn/stock/exchange/fu?hasHistory=false`
    *(Lưu ý quan trọng từ kiểm thử thực tế ngày 17/12/2026: Hệ thống KRX dùng mã chuẩn ISIN/mới `41I1GC000`, `41I1H1000`, `41I1H3000`, `41I1H6000` với `underlyingSymbol: "VN30"`, trả về đầy đủ `matchedPrice`, `openInterest` = `22.154` HĐ, `buyForeignQtty`, `sellForeignQtty`, `lastTradingDate`)*.
  - **Chuỗi nến OHLCV lịch sử `VN30F1M` từ DNSE Entrade:** `https://services.entrade.com.vn/chart-api/v2/ohlcs/derivative?from=...&to=...&resolution=1D&symbol=VN30F1M` (mở khóa biểu đồ nến & VPVR cho hợp đồng tương lai chỉ số VN30 sau khi nới regex mã 7 ký tự ở [vn-stock-chart.ts](file:///Users/vophuthinh/Code/worldmonitor/server/collectors/markets/vn-stock-chart.ts#L118)).
  - **Độ rộng & Thanh khoản sàn HNX + UPCoM:** `https://iboard-query.ssi.com.vn/stock/exchange/hnx` và `/upcom`.

### 2.2. Khai thác Trọn vẹn 7 Chuỗi Vĩ mô Việt Nam Cấu trúc JSON trên WiChart
- **Khoảng trống hiện tại:** [vn-official-macro.ts](file:///Users/vophuthinh/Code/worldmonitor/server/collectors/markets/vn-official-macro.ts#L75) đã kết nối `https://api.wichart.vn/vietnambiz/vi-mo?name=` nhưng **chỉ lấy đúng 2 chuỗi `lslnh` và `cpi`**, để mặc `PMI`, `GDP` cho bộ cào HTML mỏng manh trên `tradingeconomics.com`, và thiếu hẳn `IIP`, `FDI thực hiện`, `Lãi suất huy động NHTM` trong mô hình chấm điểm vĩ mô `shared/macro/vietnam.ts`.
- **Các chuỗi JSON đã kiểm chứng `HTTP 200` trên cùng host `api.wichart.vn` (`0` phụ thuộc mới):**

| Tham số `name=` | Chuỗi dữ liệu trả về | Giá trị mẫu kiểm thử (17/12/2026) | Vai trò nâng cấp trong `shared/macro/vietnam.ts` |
| :--- | :--- | :--- | :--- |
| `pmi` | `PMI` sản xuất Việt Nam | `52,1` | Thay thế HTML scraper `tradingeconomics.com` dễ gãy |
| `gdp` | `Tăng trưởng GDP`, GDP hiện hành & so sánh | Chuỗi quý chuẩn hóa | Dự phòng chính thức cho GDP quý của Cục Thống kê |
| `iip` | `Sản xuất công nghiệp` (IIP tháng) | Chuỗi tháng mới nhất | Bổ sung trụ cột Tăng trưởng sản xuất công nghiệp tháng |
| `fdi` | `FDI thực hiện`, `FDI đăng ký`, `% tăng trưởng` | `\$3.260M` | Thay thế dữ liệu FDI năm trễ 1–2 năm của World Bank |
| `lshd` | Lãi suất huy động `1-3T`, `6-9T`, `13T` NHTM lớn (`MBB, ACB, TCB, VPB`) | `4,14%` (ngày 17/12/2026) | Đo mặt bằng chi phí vốn thực tế của nền kinh tế & định giá ERP chứng khoán VN |
| `td` | `Tổng tiền gửi` & `% Tăng trưởng` | `20,77 triệu tỷ VND` | Bổ sung biến thanh khoản nội địa VN vào `InvestmentCompass` |
| `kqt` | `Khách quốc tế` đến Việt Nam & `% Tăng trưởng` | Chuỗi tháng | Chỉ báo tiêu dùng dịch vụ & nguồn thu ngoại tệ |

> [!TIP]
> Có thể kết hợp thêm bảng lãi suất liên ngân hàng trực tiếp từ cổng Ngân hàng Nhà nước (`https://www.sbv.gov.vn/webcenter/portal/vi/menu/rm/ls/lsttlnh`, đã test `HTTP 200`) làm nguồn đối chiếu chéo (`cross-check`) cho kỳ hạn Qua đêm, 1 Tuần, 1 Tháng khi WiChart bảo trì.

### 2.3. Bộ Ba API Vĩ mô & Thanh khoản Mỹ + BIS Chính chủ (100% Keyless — Hoạt động Không cần `FRED_API_KEY`)
- **Khoảng trống hiện tại:** Khi người dùng mới tải repo chạy `npm run dev` mà chưa đăng ký `FRED_API_KEY`, toàn bộ bảng FRED và Trụ cột Thanh khoản (`WALCL - TGA - RRP`) mất dữ liệu gốc.
- **3 nguồn dữ liệu Liên bang Mỹ & BIS không cần khóa API (đã test `HTTP 200`):**
  1. **Federal Reserve Bank of New York Markets API:**
     - Lãi suất qua đêm `SOFR`, `EFFR`, `OBFR`: `https://markets.newyorkfed.org/api/rates/all/latest.json`
     - Quy mô hút tiền Reverse Repo hàng ngày (`ON RRP`): `https://markets.newyorkfed.org/api/rp/reverserepo/propositions/search.json?startDate=...`
  2. **U.S. Treasury Fiscal Data & Daily Par Yield Curve:**
     - Số dư tài khoản Kho bạc Mỹ tại Fed (`TGA` — `\$847.773M` ngày 15/12/2026): `https://api.fiscaldata.treasury.gov/services/api/fiscal_service/v1/accounting/dts/operating_cash_balance?sort=-record_date&page[size]=5`
     - Đường cong lợi suất Trái phiếu Kho bạc Mỹ `1M`, `3M`, `2Y`, `5Y`, `10Y`, `30Y`: `https://home.treasury.gov/resource-center/data-chart-center/interest-rates/pages/xml?data=daily_treasury_yield_curve&field_tdr_date_value_month=202612`
  3. **Ngân hàng Thanh toán Quốc tế (BIS SDMX REST API v2):**
     - Lãi suất điều hành các NHTW lớn (`WS_CBPOL`) và Tỷ giá hiệu lực thực đa phương (`WS_EER`): `https://stats.bis.org/api/v2/data/dataflow/BIS/WS_CBPOL/1.0/D.US+VN+CN+XM?lastNObservations=2&format=sdmx-json`

---

## 3. Chuyên mục `AI & ML` (`techCyber`) — Danh mục Frontier Models, Dự báo Đa sàn & An ninh Chuỗi cung ứng

### 3.1. Danh mục Mô hình AI, Giá Token & Xu hướng Open-Weight (OpenRouter + HuggingFace Hub)
- **Khoảng trống hiện tại:** Tab `AI & ML` đã có tin tức, HF Daily Papers, `ai-bubble` và `ai-forecasts`, nhưng chưa có bảng theo dõi định lượng **các mô hình LLM mới ra mắt, kích thước ngữ cảnh (`context_length`) và biến động giá suy luận (`$/1M input/output tokens`)**.
- **Endpoint chính thức (Keyless JSON, đã test `HTTP 200`):**
  - **OpenRouter Models Catalog API:** `https://openrouter.ai/api/v1/models` — trả về tức thì danh sách toàn bộ model thương mại & mã nguồn mở mới nhất (kèm timestamp phát hành `created`, `context_length`, `pricing.prompt`/`completion`, `is_open_weight`).
  - **HuggingFace Hub Trending Models API:** `https://huggingface.co/api/models?sort=trendingScore&limit=15` — bắt sóng sớm các bản phát hành open-weight đang bùng nổ lượt tải (ví dụ `DeepSeek`, `Qwen`, `Llama`, `Mistral`) trước khi lên báo chí.

### 3.2. Mở rộng Dự báo AI & Vĩ mô Đa sàn: Kalshi (CFTC Mỹ) + Metaculus (Superforecasters)
- **Khoảng trống hiện tại:** [ai-forecasts.ts](file:///Users/vophuthinh/Code/worldmonitor/server/collectors/ai-forecasts.ts#L7-L11) mới đối chiếu Polymarket và Manifold Markets (tiền ảo play-money).
- **Endpoint chính thức (Keyless JSON, đã test `HTTP 200`):**
  - **Kalshi Regulated Exchange API:** `https://api.elections.kalshi.com/trade-api/v2/events?limit=30&status=open&with_nested_markets=true` — sàn dự báo bằng USD được CFTC Mỹ cấp phép, cực mạnh cho xác suất Fed cắt giảm lãi suất, CPI Mỹ, thuế quan và mốc phát triển AI.
  - **Metaculus Forecasting API:** `https://www.metaculus.com/api/posts/?limit=20&statuses=open&order_by=-forecasters_count` — cộng đồng dự báo định lượng dài hạn chuẩn xác nhất về AGI, bán dẫn, an toàn sinh học và xung đột địa chính trị.

### 3.3. Mở rộng Bảng Trạng thái Hạ tầng (`Status Matrix`) từ 5 lên 12+ Nhà cung cấp Cốt lõi
- **Khoảng trống hiện tại:** [feeds.ts](file:///Users/vophuthinh/Code/worldmonitor/server/collectors/tech/feeds.ts#L908-L930) mới kiểm tra 5 dịch vụ (`Azure`, `OpenAI`, `Anthropic`, `GitHub`, `Cloudflare`) — thiếu ngay cả **`Groq`** (hạ tầng chạy `AI Sitrep` của chính ứng dụng!), AWS, Google Cloud, kho gói `npm`/`PyPI` và Vercel.
- **Endpoint chuẩn Statuspage JSON (Keyless, toàn bộ đã test `HTTP 200`):**
  - **GroqCloud:** `https://groqstatus.com/api/v2/summary.json`
  - **Google Cloud:** `https://status.cloud.google.com/incidents.json`
  - **AWS Health:** `https://status.aws.amazon.com/data.json` *(lưu ý giải mã `utf-16le`)*
  - **npm Registry:** `https://status.npmjs.org/api/v2/summary.json`
  - **PyPI / Python Infra:** `https://status.python.org/api/v2/summary.json`
  - **Vercel:** `https://www.vercel-status.com/api/v2/summary.json`

### 3.4. Radar Lừa đảo Tên miền `.vn` (PhishStats) & Quét Lỗ hổng Gói Mở (Google OSV.dev + deps.dev)
- **Khoảng trống hiện tại:** [ioc-scanner.ts](file:///Users/vophuthinh/Code/worldmonitor/server/lib/ioc-scanner.ts#L223-L346) chỉ nhận địa chỉ IPv4 và mã `CVE-*` (từ chối tên miền, URL lừa đảo, gói `npm`/`PyPI` và chưa đối chiếu chéo danh sách CISA KEV đã tải sẵn trong RAM).
- **Endpoint chính thức (Keyless JSON, đã test `HTTP 200`):**
  - **PhishStats `.vn` Live Stream:** `https://phishstats.info:2096/api/phishing?_where=(url,like,~.vn~)&_sort=-id&_size=25` — danh sách URL phishing đang hoạt động nhắm vào tên miền `.vn` hoặc đặt máy chủ tại Việt Nam (kèm IP, ASN, điểm rủi ro).
  - **Google OSV.dev & Open Source Insights (`deps.dev`):** `https://api.osv.dev/v1/query` và `https://api.deps.dev/v3/systems/{npm|pypi|cargo|go}/packages/{pkg}` — mở rộng hộp lệnh `⌘K` / `IOC Lookup` để kiểm tra tức thì lỗ hổng chuỗi cung ứng của bất kỳ thư viện mã nguồn mở nào, cộng thêm feed nghiên cứu mật mã/bảo mật `export.arxiv.org` (`cat:cs.CR`).

---

## 4. Chuyên mục `Chính sách`, `HPT` & `Tin nóng` — Dự thảo Luật, Đấu thầu & Mạng xã hội Mở

### 4.1. Cổng Lấy ý kiến Dự thảo VBQPPL Chính phủ (`chinhphu.vn/du-thao-vbqppl`)
- **Khoảng trống hiện tại:** [vietnam-policy-legal.ts](file:///Users/vophuthinh/Code/worldmonitor/server/collectors/vietnam-policy-legal.ts) mới tập trung vào văn bản *đã ban hành* (`vanban.chinhphu.vn`, `congbao`), chỉ có 1 nguồn dự thảo nhỏ của NCA. Việc bắt được **dự thảo Luật / Nghị định / Thông tư đang lấy ý kiến nhân dân** giúp cảnh báo chính sách sớm trước 3–12 tháng.
- **Endpoint chính thức (Keyless SSR HTML sạch, đã test `HTTP 200` với 51 mục dự thảo):**
  `https://chinhphu.vn/du-thao-vbqppl` — trích xuất trực tiếp tiêu đề dự thảo, cơ quan chủ trì soạn thảo, hạn cuối góp ý và đường dẫn tệp toàn văn dự thảo (bổ sung nhãn `Dự thảo · Đang lấy ý kiến` vào `LegalDocType`).

### 4.2. Thông báo Đấu thầu & Trao thầu Dự án CNTT tại Việt Nam từ World Bank Procurement API + CertStream cho `HPT`
- **Khoảng trống hiện tại:**
  1. Tab `HPT` ([hpt/config.ts](file:///Users/vophuthinh/Code/worldmonitor/server/collectors/hpt/config.ts#L36-L40)) hiện chỉ tìm tin đấu thầu gián tiếp qua Google News (`site:baodauthau.vn`), bỏ lọt các gói thầu CNTT/chuyển đổi số/an toàn thông tin vốn ODA & ngân sách chưa lên mặt báo.
  2. Bộ lọc chống giả mạo thương hiệu trong [domain-phishing-radar.ts](file:///Users/vophuthinh/Code/worldmonitor/shared/domain-phishing-radar.ts#L109-L216) đã viết sẵn thuật toán giải mã Punycode (`xn--`) và khoảng cách Levenshtein 1 ký tự (`htp.vn`, `hp1.vn`), nhưng [ct-radar.ts](file:///Users/vophuthinh/Code/worldmonitor/server/collectors/hpt/ct-radar.ts#L8-L17) chỉ truy vấn `crt.sh` theo 5 chuỗi con cố định `%hpt...%` nên **không bao giờ nạp được tên miền Punycode hay sai 1 ký tự vào bộ lọc**.
- **Nguồn bổ sung đã kiểm chứng `HTTP 200`:**
  - **World Bank Official Procurement Notices API (Keyless JSON):**
    `https://search.worldbank.org/api/v2/procnotices?format=json&countrycode_exact=VN&rows=25` — trả về trực tiếp các thông báo mời thầu (`Invitation for Bids`) và kết quả trao thầu (`Contract Award`, ví dụ mới nhất ngày `15-Dec-2026`) tại Việt Nam trong mảng CNTT, hạ tầng số, ngân hàng & khu vực công.
  - **Luồng Certificate Transparency Thời gian thực (`wss://certstream.calidog.io` + kiểm tra DNS `A`/`MX` bằng `node:dns/promises`):** Đưa toàn bộ tên miền `.vn` mới cấp chứng chỉ SSL qua bộ lọc `domain-phishing-radar.ts` có sẵn để phát hiện cả domain giả mạo `hpt.vn` lẫn ngân hàng/chứng khoán Việt Nam, đồng thời phân biệt rõ tên miền đang trỏ IP thật với chứng chỉ cũ đã hết hạn.

### 4.3. Thay thế Luồng Reddit Bị Chặn `HTTP 403` bằng Bluesky Public AppView API
- **Thực trạng từ `.cache/host-pauses.json`:** Toàn bộ các endpoint JSON không khóa của Reddit (`r/worldnews`, `r/geopolitics`, `reddit.com/search.json?...HPT`) cùng `theguardian.com/world/rss`, `huntress.com/blog/rss.xml` và `bleepingcomputer.com/feed/` đang bị máy chủ đích trả `HTTP 403`.
- **Nguồn thay thế / bổ sung (Keyless XRPC JSON, đã test `HTTP 200`):**
  - **Bluesky Public API:** `https://public.api.bsky.app/xrpc/app.bsky.unspecced.getTrendingTopics` và `app.bsky.feed.searchPosts` — hoàn toàn mở, không chặn IP, nơi cộng đồng nghiên cứu AI quốc tế và giới phân tích OSINT đăng tin thời gian thực; có thể ghép vào cả `world-attention.ts` (cạnh Mastodon/Wikipedia) lẫn `news-stream.ts`.

---

## 5. Danh sách Endpoint Đã Ngưng Hoạt động / Lỗi Giao thức (Không Nên Tích hợp)

> [!WARNING]
> Trong quá trình kiểm chứng trực tiếp ngày 17/12/2026 từ môi trường máy trạm, các endpoint dưới đây (dù vẫn còn xuất hiện trong nhiều tài liệu tham khảo OSINT cũ) đã trả lỗi cứng — **cần tránh đưa vào collector để không gây treo hoặc nhiễu cảnh báo `/api/health`**:

| Nguồn / Endpoint đã thử | Kết quả thực tế (17/12/2026) | Giải pháp thay thế tốt hơn |
| :--- | :--- | :--- |
| `urlhaus.abuse.ch/downloads/json_recent/` | `HTTP 410 Gone` (abuse.ch đã đóng feed không khóa, bắt buộc `URLHAUS_AUTH_KEY`) | Dùng `phishstats.info` (Keyless `200`) + tùy chọn `URLHAUS_AUTH_KEY` nếu người dùng cấu hình `.env` |
| `api.ossinsight.io/v1/trends/repos/` | `HTTP 410 Gone` | Giữ `github.com/trending` + kết hợp GitHub Search REST API (`created:>YYYY-MM-DD sort:stars`) với `GITHUB_TOKEN` sẵn có |
| `api.reliefweb.int/v1/disasters` | `HTTP 410 Gone` (bắt buộc đăng ký trước `appname` được duyệt) | Dùng GDACS + JMA/JTWC + WHO DON JSON |
| `finfo-api.vndirect.com.vn/v4/...` & `dnse-market-data/derivatives` | Connection Timeout / `HTTP 404` | Dùng `api-finfo.vndirect.com.vn` (đang chạy tốt trong codebase), `iboard-query.ssi.com.vn/stock/exchange/fu` và `services.entrade.com.vn/chart-api/v2/ohlcs/derivative` |
| `vbma.org.vn/vi/market-data/yield-curve` | Lỗi `TLSV1_ALERT_PROTOCOL_VERSION` với OpenSSL hiện đại | Dùng `worldgovernmentbonds.com/country/vietnam/` (`HTTP 200`) hoặc cổng đường cong lợi suất `hnx.vn` (`HTTP 200`) |
| `msi.nga.mil/api/publications/broadcast-warn` & `hormuz.data-tracking.net` | `HTTP 503` / `HTTP 404` | Dùng **IMF PortWatch Disruptions & Chokepoints API** (`HTTP 200` ổn định trên hạ tầng ArcGIS của IMF) |
| `vibonline.com.vn/du_thao` & `nldc.evn.vn` | `HTTP 404` (NLDC đã tách thành NSMO `nsmo.vn`) | Dùng `chinhphu.vn/du-thao-vbqppl` (`HTTP 200`) và `hochuathuydien.evn.com.vn` (`HTTP 200`) |

---

## 6. Bảng Xếp hạng Ưu tiên Triển khai (Tác động Tình báo Cao nhất / Chi phí Tối thiểu)

| Mức ưu tiên | Gói dữ liệu đề xuất | Chuyên mục thụ hưởng | Cần API Key? | Độ phức tạp | Lý do nên làm trước |
| :---: | :--- | :--- | :---: | :---: | :--- |
| **P0 — Làm ngay** | **1. Mở rộng 7 chuỗi JSON WiChart** (`pmi`, `gdp`, `iip`, `fdi`, `lshd`, `td`, `kqt`) + đối chiếu lãi suất `sbv.gov.vn` | `Thị trường & Vĩ mô` | Không | Thấp | Tận dụng ngay parser [vn-official-macro.ts](file:///Users/vophuthinh/Code/worldmonitor/server/collectors/markets/vn-official-macro.ts) sẵn có; xóa sự phụ thuộc đơn điểm vào HTML `tradingeconomics.com` và lấp đầy 5 chỉ số vĩ mô VN đang thiếu. |
| **P0 — Làm ngay** | **2. Phái sinh KRX/VN30 (`iboard-query.ssi.com.vn/stock/exchange/fu` + nến DNSE)** & mở rộng độ rộng sang **HNX + UPCoM** | `Thị trường & Vĩ mô`, `HPT` | Không | Thấp – TB | Bổ sung Basis `VN30F1M - VN30`, `Open Interest` và khối ngoại Long/Short phái sinh vào La bàn Đầu tư; đưa `HPT` và cổ phiếu lớn HNX/UPCoM vào bộ lọc thị trường. |
| **P0 — Làm ngay** | **3. IMF PortWatch ArcGIS API** (Lưu lượng tàu & trọng tải qua 28 eo biển Biển Đông/Malacca/Hormuz + 10 cảng biển Việt Nam) | `Live Intel`, `Thị trường & Vĩ mô` | Không | Trung bình | Xóa bỏ hoàn toàn điểm mù `0 tàu` trên 5 hành lang chiến lược khi không có `AISSTREAM_API_KEY`, sửa công thức `disruptionScore` bị ngược dấu và có thêm Nowcast XNK cảng biển VN hàng ngày. |
| **P1 — Cốt lõi** | **4. Hồ chứa Thủy điện EVN thực đo (15 phút/lần) + Bão Tây TBD (`JMA` + `JTWC`) + Sân bay VN (`METAR`)** + hiển thị thẻ Thiên tai/Động đất trên `Live Intel` | `Live Intel` | Không | Trung bình | Giải quyết trực tiếp giới hạn GloFAS nêu trong `README.md`, khắc phục lỗi chỉ quét bão Đại Tây Dương và tận dụng dữ liệu `earthquakes`/`natural-events` đang bị ẩn trên giao diện. |
| **P1 — Cốt lõi** | **5. Vĩ mô & Thanh khoản Mỹ Keyless (`NY Fed SOFR/RRP` + `US Treasury TGA & Yield Curve` + `BIS SDMX`)** | `Thị trường & Vĩ mô` | Không | Trung bình | Đảm bảo người dùng chạy `npm run dev` không có `FRED_API_KEY` vẫn có đầy đủ dữ liệu thanh khoản ròng Fed, lợi suất TPCP Mỹ `10Y-2Y`/`10Y-3M` và lãi suất điều hành toàn cầu. |
| **P1 — Cốt lõi** | **6. CAIDA IODA v2 Internet Outages VN + Mở rộng Trạng thái Hạ tầng (`Groq`, `GCP`, `AWS`, `npm`, `PyPI`, `Vercel`)** & sửa lỗi báo giả `bgp:VN` | `Live Intel`, `AI & ML` | Không | Thấp – TB | Có ngay bức tranh sự cố mạng Việt Nam/ASEAN khi thiếu `CLOUDFLARE_API_TOKEN`, theo dõi được sức khỏe của chính `GroqCloud` và dứt điểm cảnh báo nhiễu GPS/BGP giả. |
| **P2 — Chiều sâu** | **7. OpenRouter Frontier Models + HF Trending Models + Kalshi & Metaculus Forecasts** | `AI & ML`, `Live Intel` | Không | Trung bình | Bổ sung bảng giá token/context window trực tiếp của các LLM mới nhất và đối chiếu xác suất dự báo giữa sàn tiền thật CFTC Mỹ (Kalshi), Polymarket và Superforecasters (Metaculus). |
| **P2 — Chiều sâu** | **8. Dự thảo VBQPPL Chính phủ (`chinhphu.vn/du-thao-vbqppl`) + Đấu thầu WB VN + PhishStats `.vn` / OSV.dev / CertStream** | `Chính sách`, `HPT`, `AI & ML` | Không | Trung bình | Cảnh báo sớm chính sách từ giai đoạn lấy ý kiến dự thảo, mở rộng nguồn thầu CNTT cho HPT, nâng cấp `IOC Lookup` lên quét domain/package và kích hoạt đầy đủ bộ lọc Punycode sẵn có. |
| **P3 — Tùy chọn** | **9. Bluesky Public API (thay Reddit 403) + Khóa mở rộng tùy chọn (`NVD_API_KEY`, `URLHAUS_AUTH_KEY`, `EIA_API_KEY`)** | `Tin nóng`, `AI & ML`, `Thị trường` | Không / Tùy chọn | Thấp | Bù đắp luồng thảo luận thời gian thực khi Reddit chặn `403`, nâng gấp 10 lần hạn mức NVD CVE và mở thêm tồn kho dầu thô tuần của EIA Mỹ. |
