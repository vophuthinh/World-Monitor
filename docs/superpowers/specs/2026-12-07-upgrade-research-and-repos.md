# Nghiên cứu Nâng cấp World Monitor & Danh mục Open-Source Repo Đề xuất (12/2026)

Tài liệu này đối chiếu kiến trúc thực tế hiện tại của dự án (`Hono` + `React 19` + `MapLibre GL v5` + `TradingView Lightweight Charts v5` + `vnstock-js v2`, giấy phép `AGPL-3.0`, ưu tiên tuyệt đối nguồn dữ liệu **miễn phí / không cần khóa API / một lệnh `npm run dev`**) với các kho mã nguồn mở chất lượng cao trên GitHub để lập lộ trình nâng cấp tiếp theo.

---

## 1. Tổng quan Khoảng trống & Cơ hội Nâng cấp từ Codebase Hiện tại

Qua rà soát mã nguồn hiện hữu:
1. **Lớp gió/sóng trên bản đồ (`client/src/components/LiveOverlays.tsx`):** Hiện dùng `<iframe src="https://embed.windy.com/...">` tách rời ở cửa sổ nổi, chưa hòa làm một với tàu AIS, đường đi bão JTWC và 15 trạm khí tượng Hoàng Sa / Trường Sa trên mặt cầu `WorldMap.tsx`.
2. **Cáp quang biển & Sự cố BGP (`shared/registries/strategic-sites.ts`, `server/collectors/vietnam-env-outages.ts`):** Mới dùng đường gấp khúc tĩnh rút gọn và quét chu kỳ 6 phút; chưa có luồng BGP rút tuyến thời gian thực (`WebSocket`) cho các nhà mạng Việt Nam (`VNPT`, `Viettel`, `FPT`, `CMC`, `MobiFone`).
3. **Đồ thị Pháp luật Việt Nam (`server/collectors/legal/vn-legal-graph.ts`, `PolicyLegalTab.tsx`):** Backend đã bóc tách sẵn cấu trúc đồ thị `legalRelations` (`sửa đổi, bổ sung`, `thay thế`, `bãi bỏ`, `hướng dẫn thi hành`), nhưng UI mới hiển thị dạng thẻ danh sách phẳng, chưa có chế độ sơ đồ mạng lưới tương tác.
4. **Biểu đồ Nến & Toàn cảnh Sàn HOSE (`InteractiveChartSection.tsx`, `MarketsMacroTab.tsx`):** Đã cài `lightweight-charts@^5.3.0` nhưng chưa khai thác API `ISeriesPrimitive` (vẽ `Volume Profile`, `Anchored VWAP`, đánh dấu ngày công bố thông tin lên nến) và chưa có `Sector Treemap Heatmap` hay độ lệch `Basis Phái sinh VN30F1M`.
5. **Bảo vệ Thương hiệu HPT & Hồ sơ APT (`HptCorporateTab.tsx`, `TechCyberTab.tsx`):** Chưa có kênh giám sát chứng chỉ SSL mới cấp (`Certificate Transparency`) để bắt sớm tên miền giả mạo `hpt.vn` / ngân hàng VN, và chưa gắn hồ sơ chi tiết nhóm APT (`OceanLotus/APT32`, `Mustang Panda`, `Lazarus`) vào hộp thanh tra bản đồ (`FeatureInspector.tsx`).
6. **Hàng không Mở ADS-B & Bản đồ Nền Tự chủ (`LayerControlDock.tsx`, `WorldMap.tsx`):** `README.md` có đề cập hàng không quân sự (`adsb.lol`), nhưng `LayerControlDock.tsx` hiện thiếu lớp bay trực tiếp vùng FIR Hà Nội / TP.HCM để tự động suy ra vùng nhiễu GPS (`NIC <= 4`) từ transponder máy bay thật.

---

## 2. Danh mục 11 GitHub Repositories Đáng Tích hợp Nhất

### Nhóm A: Bản đồ Địa không gian WebGL2, Khí tượng Hải dương & Hàng không Mở

#### 1. `sakitam-fdd/wind-layer` (`@sakitam-gis/maplibre-wind`) & `geoql/maplibre-gl-wind`
- **GitHub:** https://github.com/sakitam-fdd/wind-layer · https://github.com/geoql/maplibre-gl-wind
- **Giấy phép:** MIT (tương thích hoàn toàn `AGPL-3.0`).
- **Ứng dụng vào World Monitor:**
  - Thay thế (hoặc bổ sung bên cạnh) khung `iframe` Windy trong `LiveOverlays.tsx` bằng **lớp hạt chuyển động GPU (WebGL Particle Streamlines)** vẽ trực tiếp gió tầng thấp `10m` và dòng hải lưu Biển Đông ngay trên mặt cầu 2D/3D của `WorldMap.tsx`.
  - Nguồn dữ liệu đầu vào lấy từ lưới điểm Open-Meteo (`wind_speed_10m`, `wind_direction_10m`, `ocean_current_velocity`) không cần API key, nội suy IDW/bilinear ngay tại backend và lưu cache `.cache/wind-field.json` mỗi 30-60 phút.

#### 2. `visgl/deck.gl` (`@deck.gl/mapbox` + `@deck.gl-community/geo-layers`)
- **GitHub:** https://github.com/visgl/deck.gl · https://github.com/visgl/deck.gl-community
- **Giấy phép:** MIT.
- **Ứng dụng vào World Monitor:**
  - `MapboxOverlay` với `interleaved: true` tích hợp trực tiếp vào ngữ cảnh WebGL2 của `MapLibre GL v5`, cho phép dựng các lớp hiệu năng cực cao mà GeoJSON thuần khó làm mượt:
    - `TripsLayer`: Vết hành trình chuyển động mượt của tàu hàng/tàu dầu qua Eo biển Malacca & Biển Đông trong thanh tua 24 giờ.
    - `ArcLayer` / `GreatCircleLayer`: Cung tấn công mạng C2/APT 3D phát sáng có hướng bay.
    - `HexagonLayer` / `HeatmapLayer` 3D: Mật độ điểm nóng nhiệt vệ tinh NASA FIRMS & cụm xung đột GDELT.

#### 3. `nasa-gibs/gibs-web-examples` (NASA GIBS WMTS / XYZ Keyless Imagery)
- **GitHub:** https://github.com/nasa-gibs/gibs-web-examples
- **Giấy phép:** Apache-2.0 (Dữ liệu ảnh vệ tinh NASA Earthdata công cộng, **100% không cần khóa API**).
- **Ứng dụng vào World Monitor:**
  - Nạp trực tiếp các lớp ảnh vệ tinh chuyên dụng qua chuẩn tile XYZ/WMTS vào `weather-and-sovereignty-layers.ts` (tương tự Himawari-9 hiện có):
    - `VIIRS_SNPP_DayNightBand_AtSensor_M15`: Ảnh ánh sáng ban đêm độ nhạy cao, giúp quan sát rõ cụm tàu đánh cá chiếu đèn đêm và giàn khoan trên Biển Đông.
    - `GHRSST_L4_MUR_Sea_Surface_Temperature`: Bản đồ nhiệt độ mặt biển toàn cầu và vùng biển Việt Nam.

#### 4. `adsblol/api` (Open Unfiltered ADS-B Flight & GPS Jamming Telemetry)
- **GitHub:** https://github.com/adsblol/api
- **Giấy phép:** Mã nguồn mở / Dữ liệu mở ODbL 1.0 (**không cần khóa API**, hỗ trợ endpoint `/v2/mil` và `/v2/point/{lat}/{lon}/{radius}`).
- **Ứng dụng vào World Monitor:**
  - Bổ sung collector `aviation-adsb` quét máy bay quân sự/trinh sát toàn cầu (`/v2/mil`) cộng với vùng trời FIR Hà Nội & FIR Hồ Chí Minh (`/v2/point/14.5/111.5/250`).
  - Tự động trích xuất chỉ số độ chính xác định vị `nic` (`Navigation Integrity Category <= 4`) và `nac_p` trực tiếp từ gói tin ADS-B để vẽ **bản đồ nhiệt nhiễu/giả mạo GPS thời gian thực** chính xác theo từng ô lưới lục giác.

#### 5. `protomaps/PMTiles`
- **GitHub:** https://github.com/protomaps/PMTiles
- **Giấy phép:** BSD-3-Clause.
- **Ứng dụng vào World Monitor:**
  - Lưu trữ bản đồ nền vector Đông Nam Á, độ sâu đáy biển Biển Đông (GEBCO bathymetry contours) và địa danh chủ quyền Hoàng Sa, Trường Sa tiếng Việt chuẩn trong **1 tệp `.pmtiles` cục bộ**, xóa bỏ rủi ro phụ thuộc vào tile server bên ngoài hoặc bản đồ bên thứ ba gắn nhãn sai chủ quyền.

---

### Nhóm B: Hạ tầng Cáp Quang Biển, Định tuyến BGP & An ninh Mạng Chủ động

#### 6. `RIPE-NCC/ris-live` + `JesseCallahanBryant/undersea-cables` (TeleGeography GeoJSON) + `CAIDA/ioda-api`
- **GitHub:** https://github.com/RIPE-NCC · https://github.com/JesseCallahanBryant/undersea-cables · https://github.com/CAIDA
- **Nguồn trực tiếp:** `wss://ris-live.ripe.net/v1/ws/` & `https://api.ioda.inetintel.cc.gatech.edu/v2/` (hoàn toàn miễn phí, không cần khóa API).
- **Ứng dụng vào World Monitor:**
  - Nâng cấp dữ liệu hình học thật của các tuyến cáp cập bờ Việt Nam (`AAG`, `APG`, `IA`, `AAE-1`, `ADC`, `SJC2`) cùng tọa độ trạm cập bờ (`Vũng Tàu`, `Đà Nẵng`, `Quy Nhơn`).
  - Mở kết nối WebSocket nhẹ trong `server/realtime/` theo dõi biến động BGP (`withdrawals` / đổi hướng `AS_PATH` quốc tế) của các ASN trọng yếu Việt Nam (`AS45899` VNPT, `AS7552` Viettel, `AS18403` FPT, `AS45903` CMC, `AS131429` MobiFone).
  - Tự động kích hoạt cảnh báo chéo khi tuyến cáp quang biển có tàu AIS lảng vảng tốc độ thấp + bất thường lưu lượng IODA/BGP.

#### 7. `CaliDog/certstream-server` & `x0rz/phishing_catcher` (Certificate Transparency Radar)
- **GitHub:** https://github.com/CaliDog/certstream-server · https://github.com/x0rz/phishing_catcher
- **Giấy phép:** MIT / GPLv3 (tương thích `AGPL-3.0`).
- **Ứng dụng vào World Monitor:**
  - Xây dựng bộ quét tên miền giả mạo mới cấp chứng chỉ TLS (kết hợp luồng CT Logs / truy vấn `crt.sh` định kỳ nhẹ RAM) dùng thang điểm Levenshtein + homoglyph của `phishing_catcher`.
  - Phục vụ trực tiếp **2 tab chiến lược**:
    1. **Tab `HPT`:** Cảnh báo sớm qua giao diện & Telegram nếu xuất hiện domain lừa đảo nhái thương hiệu `hpt.vn`, `hptvietnam`, `hptcyber`...
    2. **Tab `AI & ML` (`techCyber`):** Theo dõi chiến dịch phishing nhắm vào ngân hàng, công ty chứng khoán Việt Nam (`vietcombank`, `bidv`, `techcombank`, `ssi`, `vndirect`, `dnse`) và tên miền giả `.gov.vn`.

#### 8. `MISP/misp-galaxy`
- **GitHub:** https://github.com/MISP/misp-galaxy
- **Giấy phép:** CC0-1.0 (Public Domain).
- **Ứng dụng vào World Monitor:**
  - Trích lọc bộ từ điển chuẩn hóa `threat-actor.json` và `ransomware.json` cho ~40 nhóm APT & Ransomware trọng điểm tại Châu Á - Thái Bình Dương (`APT32`, `Mustang Panda`, `Volt Typhoon`, `Salt Typhoon`, `Lazarus`, `LockBit`, `Qilin`).
  - Khi người dùng bấm vào một điểm APT trên bản đồ hoặc đọc tin CERT/Ransomware.live, `FeatureInspector` hiển thị thẻ hồ sơ đầy đủ: bí danh từ các hãng (CrowdStrike/Mandiant/Microsoft), mục tiêu ngành nghề và danh sách kỹ thuật MITRE ATT&CK đặc trưng.

---

### Nhóm C: Đồ thị Tri thức Pháp luật & Trạm Phân tích Định lượng Chứng khoán VN

#### 9. `xyflow/xyflow` (`@xyflow/react`) hoặc `jacomyal/sigma.js` + `graphology`
- **GitHub:** https://github.com/xyflow/xyflow · https://github.com/jacomyal/sigma.js
- **Giấy phép:** MIT.
- **Ứng dụng vào World Monitor:**
  - Thêm nút chuyển đổi **`Danh sách` / `Đồ thị Pháp lý`** ngay trong `PolicyLegalTab.tsx` sử dụng trực tiếp mảng `legalRelations` đã có sẵn từ `server/collectors/legal/vn-legal-graph.ts`.
  - Hiển thị sơ đồ nút liên kết trực quan: văn bản trung tâm -> văn bản bị sửa đổi/bãi bỏ (cạnh đỏ đứt nét), văn bản hướng dẫn thi hành (cạnh xanh lục), kèm màu trạng thái hiệu lực (`Đang hiệu lực`, `Sắp có hiệu lực`, `Hết hiệu lực một phần`) và bấm vào nút để gọi AI tóm tắt 3 ý cốt lõi.

#### 10. `tradingview/lightweight-charts` Official v5 Plugin Primitives (`plugin-examples`)
- **GitHub:** https://github.com/tradingview/lightweight-charts/tree/master/plugin-examples
- **Giấy phép:** Apache-2.0 (**0 KB thư viện ngoài** vì dự án đã cài sẵn `lightweight-charts@^5.3.0`).
- **Ứng dụng vào World Monitor:**
  - Cấy trực tiếp 3 `ISeriesPrimitive` bằng TypeScript thuần vào `InteractiveChartSection.tsx`:
    1. **Volume Profile (VPVR):** Cột phân bổ khối lượng theo mức giá nằm dọc bên phải biểu đồ nến, tự tô nổi mức giá giao dịch dày nhất (`POC` - Point of Control) và vùng giá trị `70% Value Area`.
    2. **Anchored VWAP:** Đường giá trung bình gia quyền khối lượng neo từ đáy/đỉnh chu kỳ gần nhất.
    3. **Corporate Event Pins:** Ghim trực tiếp dấu mốc công bố thông tin CafeF / chốt quyền cổ tức (đặc biệt hữu ích cho mã `HPT` và rổ `VN30`) ngay trên cây nến ngày tương ứng.

#### 11. `ErTasselli/OpenTerminal` & `thinh-vu/vnstock` (Sector Heatmap & VN30F1M Derivatives Basis)
- **GitHub:** https://github.com/ErTasselli/OpenTerminal · https://github.com/thinh-vu/vnstock
- **Giấy phép:** MIT / Open Source.
- **Ứng dụng vào World Monitor:**
  - Bổ sung **Bản đồ Nhiệt Sàn HOSE / VN30 (`SVG Squarified Treemap`)** không cần cài thư viện nặng: diện tích ô tỷ lệ với giá trị giao dịch (tỷ đồng) hoặc vốn hóa, màu sắc thể hiện biên độ `%` hoặc cường độ mua/bán ròng khối ngoại, bấm vào ô mở thẳng đồ thị nến mã đó.
  - Bổ sung chỉ báo **Độ lệch Basis Phái sinh `VN30F1M - VN30`** và khối lượng hợp đồng mở (`OI`) từ nguồn công khai DNSE/SSI để nâng tầm La bàn Đầu tư (`InvestmentCompassSection.tsx`).

---

## 3. Đề xuất Thứ tự Ưu tiên Triển khai (Tác động cao nhất / Chi phí gọn nhất)

| Hạng | Gói nâng cấp | Độ phức tạp | Lý do nên làm ngay |
| :--- | :--- | :--- | :--- |
| **Top 1** | **TradingView v5 Primitives (`Volume Profile` + `Anchored VWAP` + `Event Pins`) & `HOSE Sector Treemap Heatmap`** | Thấp - Trung bình (`0` thư viện nặng mới) | Tận dụng ngay `lightweight-charts v5.3` và dữ liệu `vnMicrostructure` + `HPT` đã có sẵn; nâng trải nghiệm tab `Thị trường` & `HPT` lên chuẩn terminal chuyên nghiệp. |
| **Top 2** | **Đồ thị Tương tác Văn bản Pháp luật VN (`@xyflow/react` trên `vn-legal-graph.ts`)** | Trung bình | Dữ liệu quan hệ `sửa đổi / thay thế / bãi bỏ / hướng dẫn` đã được backend bóc tách sẵn, chỉ cần dựng lớp hiển thị đồ thị tương tác là tạo ra tính năng độc bản cho tab `Chính sách`. |
| **Top 3** | **Lớp Gió / Hải lưu GPU trực tiếp trên MapLibre + Hàng không Mở `adsb.lol` (kèm bản đồ nhiệt nhiễu GPS `NIC <= 4`) + Ảnh đêm `NASA GIBS VIIRS`** | Trung bình | Xóa bỏ cảm giác tách rời của `iframe` Windy, khôi phục lớp bay Biển Đông / FIR Việt Nam và quan sát được cả ánh đèn tàu đêm trên Biển Đông mà không tốn bất kỳ khóa API nào. |
| **Top 4** | **Giám sát Cáp quang Biển TeleGeography + BGP `RIPE RIS Live` WebSocket & Radar Phishing `CertStream` cho HPT** | Trung bình - Cao | Kết nối trực tiếp sự cố vật lý trên Biển Đông với lưu lượng mạng của `VNPT/Viettel/FPT` và bảo vệ chủ động thương hiệu `hpt.vn`. |
