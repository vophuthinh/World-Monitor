# Nghiên cứu Chuyên sâu: Biến Kho Tin tức & 23 Collector của `Trạm tin` thành Hệ thống Dự báo Định lượng ("Forecard" Architecture)

Báo cáo này giải phẫu chi tiết cơ chế chấm điểm, phân loại chế độ (`regime`) và dự báo kiểm định chéo đang vận hành trong chuyên mục **`Thị trường`**, chỉ ra **3 nút thắt cấu trúc** khiến kho ~300 nguồn báo chí/OSINT/an ninh mạng/pháp luật/doanh nghiệp hiện tại mới dừng ở mức *"đọc tin tức thời"*, và thiết kế kiến trúc **7 Hệ thống Forecard (`Forecast + Scorecard`)** tận dụng 100% dữ liệu sẵn có trong máy trạm (`\$0` chi phí API mới, chạy thuần TypeScript với một lệnh `npm run dev`).

---

## 1. Giải phẫu: Vì sao Mục `Thị trường` Hiện Tại Tạo Ra Giá trị Cao (và Giới hạn Còn Lại)

Qua kiểm toán mã nguồn [MarketsMacroTab.tsx](file:///Users/vophuthinh/Code/worldmonitor/client/src/components/right-panel/MarketsMacroTab.tsx), dữ liệu thô ở mục `Thị trường` không dừng ở bảng giá mà đi qua **5 tầng chắt lọc định lượng**:

| Tầng phân tích | Mã nguồn hiện có | Cơ chế toán học & kiểm định chất lượng |
| :--- | :--- | :--- |
| **1. Lọc độ tươi & chống bịa số (`Hygiene Gate`)** | [inputs.ts](file:///Users/vophuthinh/Code/worldmonitor/shared/macro/inputs.ts#L169-L254), [observation-freshness.ts](file:///Users/vophuthinh/Code/worldmonitor/shared/macro/observation-freshness.ts#L106-L159) | Tự loại bỏ dữ liệu `retained > 7 ngày` hoặc kỳ công bố quá hạn; thiếu dữ liệu thì thu co trọng số về tiên nghiệm trung tính `NEUTRAL_SCORE = 52` (`shrunkPillarScore`), tuyệt đối không điền số giả định. |
| **2. Chấm điểm liên tục & Z-Score (`Scorecard & Quadrant`)** | [core.ts](file:///Users/vophuthinh/Code/worldmonitor/shared/macro/core.ts#L72-L129), [vietnam.ts](file:///Users/vophuthinh/Code/worldmonitor/shared/macro/vietnam.ts#L640-L765), [us.ts](file:///Users/vophuthinh/Code/worldmonitor/shared/macro/us.ts#L148-L226) | Chuẩn hóa mọi chỉ báo khác đơn vị về thang `[8..96]` bằng hàm trơn $52 + 44\tanh(\pm 0,85 \frac{x - c}{s})$; tính `growthZ` × `inflationZ` để định vị 4 góc phần tư (`Goldilocks`, `Reflation`, `Stagflation`, `Deflation`) và xác suất suy thoái 12 tháng theo mô hình Probit NY Fed $\Phi(-0,5333 - 0,6330 \times \text{Spread})$. |
| **3. Hợp nhất đa nhân tố (`Decision Compass`)** | [compass-signals.ts](file:///Users/vophuthinh/Code/worldmonitor/shared/macro/compass-signals.ts#L32-L854), [compass.ts](file:///Users/vophuthinh/Code/worldmonitor/shared/macro/compass.ts#L70-L208) | Gom 18 tín hiệu từ 5 trụ cột (Thanh khoản 25%, Tín dụng 20%, Định giá ERP 20%, Xu hướng/Độ rộng 20%, Tỷ giá/Biến động 15%) kèm trần chặn `MA200` để phân loại trạng thái (`risk_on`, `selective_growth`, `cautious`, `defensive_recession`). |
| **4. Dự báo có cổng kiểm định sai số (`Holdout MAE & Walk-Forward Backtest`)** | [vietnam-forecast.ts](file:///Users/vophuthinh/Code/worldmonitor/shared/macro/vietnam-forecast.ts#L37-L96), [vn-stock-quant.ts](file:///Users/vophuthinh/Code/worldmonitor/shared/vn-stock-quant.ts#L194-L361), [forecast-ensemble.ts](file:///Users/vophuthinh/Code/worldmonitor/server/collectors/forecast-ensemble.ts#L68-L78) | Chia cửa sổ chọn mô hình $[N-2E, N-E)$ và cửa sổ kiểm định ngoài mẫu $[N-E, N)$; **ẩn dự báo** nếu sai số `modelMae > baselineMae` (`underperformed = true`). Backtest cổ phiếu khóa cứng chu kỳ thanh toán `T+2.5` và phí khứ hồi `0,35%`. |
| **5. Sổ cái lịch sử theo ngày (`Longitudinal Ledger`)** | [regime-ledger.ts](file:///Users/vophuthinh/Code/worldmonitor/server/lib/regime-ledger.ts#L21-L118) | Ghi nguyên tử điểm số hàng ngày vào `.cache/regime-history.json` (tối đa 90 ngày) để vẽ đường xu hướng điểm vĩ mô & khẩu vị rủi ro. |

> [!IMPORTANT]
> **Phát hiện quan trọng ngay trong chính mục `Thị trường`:**
> Ngay cả bộ dự báo hiện tại ở [vietnam-forecast.ts](file:///Users/vophuthinh/Code/worldmonitor/shared/macro/vietnam-forecast.ts#L60-L83) mới chỉ là phép ngoại suy đơn biến (`last` so với trung bình 4 kỳ `mean4`) trên dữ liệu World Bank GEM thường trễ 1–2 kỳ — **chưa hề sử dụng** lưu lượng xuất nhập khẩu ngày của 10 cảng VN (`IMF PortWatch`), giá xăng `Petrolimex`, tỷ giá `USD/VND`, mức tích nước 45 hồ thủy điện `EVN`, `Basis phái sinh VN30F1M`, hay **xung lượng tin tức báo chí** mà chính `Trạm tin` đang thu thập mỗi vài phút! Đồng thời, dòng cảnh báo tại [InvestmentCompassSection.tsx](file:///Users/vophuthinh/Code/worldmonitor/client/src/components/right-panel/InvestmentCompassSection.tsx#L89) xác nhận `La bàn đầu tư` hiện mới là **nhiệt kế đo trạng thái hiện tại (coincident thermometer)** chứ chưa phải mô hình dự báo hướng tới tương lai.

---

## 2. Ba Nút Thắt Khiến Kho Tin Tức Quý Giá Đang Bị Lãng Phí 85% Tiềm Năng

Kiểm toán toàn bộ luồng tin tức, chính sách, an ninh mạng và doanh nghiệp cho thấy ứng dụng đang ở trạng thái **"Giàu luồng tin đầu vào, nghèo trí nhớ chuỗi thời gian và kết nối nhân quả"**:

### 2.1. Nút thắt 1 — "Ghi đè một khung hình" (`Single-Frame Overwrite` làm mất toàn bộ chuỗi thời gian)
- [snapshot-store.ts](file:///Users/vophuthinh/Code/worldmonitor/server/cache/snapshot-store.ts#L384-L401) ghi đè thẳng `.cache/<collectorId>.json` ở mỗi chu kỳ quét.
- Luồng tin tức ([polymarket-news.ts](file:///Users/vophuthinh/Code/worldmonitor/server/collectors/polymarket-news.ts#L538-L583) và [news-stream.ts](file:///Users/vophuthinh/Code/worldmonitor/server/realtime/news-stream.ts#L642-L676)) chỉ giữ `140–240` bài mới nhất (tương đương **6–18 giờ**; riêng Wikimedia SSE, Hacker News, Bluesky, Reddit nằm hoàn toàn trên RAM, tắt máy là mất). Dù giao diện [NewsFirehoseTab.tsx](file:///Users/vophuthinh/Code/worldmonitor/client/src/components/right-panel/NewsFirehoseTab.tsx#L319) có nút lọc `"7 ngày qua"`, dữ liệu nền 7–30 ngày thực tế đã bị đẩy khỏi bộ nhớ.
- Sàn dự báo ([polymarket-news.ts](file:///Users/vophuthinh/Code/worldmonitor/server/collectors/polymarket-news.ts#L255) và [ai-forecasts.ts](file:///Users/vophuthinh/Code/worldmonitor/server/collectors/ai-forecasts.ts#L82)) ghi đè xác suất hiện tại mà không lưu lịch sử `(timestamp, prob)`, đồng thời **xóa ngay hợp đồng vừa ngã ngũ (`prob <= 0.02 || prob >= 0.98`, `isResolved`)** — khiến hệ thống không biết hợp đồng nào vừa nhảy `+18%` trong 2 giờ qua và không thể chấm điểm độ chính xác **Brier Score**.
- Mục `Delta Briefing` (*"Thẻ biến động từ lần mở trước"* nêu trong `README.md`) thực tế **chưa tồn tại** trong mã nguồn `client/src/`.

### 2.2. Nút thắt 2 — "Trích xuất rồi bỏ rơi tín hiệu" (`Extract-and-Discard Waste`)
1. **Lãng phí lượt gọi LLM lọc tin ([news-relevance.ts](file:///Users/vophuthinh/Code/worldmonitor/server/lib/news-relevance.ts#L49-L81)):** Cứ mỗi 15 phút, hệ thống gửi lô 40 tiêu đề báo sang `openai/gpt-oss-20b` nhưng **chỉ hỏi đúng 1 bit `KEEP` (giữ/bỏ)**, bỏ phí cơ hội lấy luôn **sắc thái (`-2..+2`)**, **nhóm tác động vĩ mô/ngành (`lãi suất`, `tỷ giá`, `dầu/CPI`, `thuế quan/XNK`, `bán dẫn/AI`, `tấn công mạng`, `ngân hàng`, `BĐS`)** và **mức độ chấn động** với **0 lượt gọi API tăng thêm**.
2. **Gắn mã chứng khoán chỉ chạy ở trình duyệt ([vn-ticker-tags.ts](file:///Users/vophuthinh/Code/worldmonitor/shared/vn-ticker-tags.ts#L1-L25)):** Hàm `extractVnTickers` mới nhận diện 37 thương hiệu (thiếu cả `HPT` và phần lớn cổ phiếu midcap HOSE/HNX/UPCoM), chỉ gọi lúc render ở `NewsFirehoseTab.tsx` để vẽ nút bấm, **không hề chạy trên backend** để đối chiếu với khối lượng đột biến hay lực mua chủ động trên sàn.
3. **Đếm số báo nhưng bỏ quên gia tốc lan truyền ([dedup.ts](file:///Users/vophuthinh/Code/worldmonitor/server/collectors/news/dedup.ts#L306-L341)):** `corroborationCount = 6` nguồn trong **25 phút** là một cú sốc tin tức đang nổ, còn `6` nguồn rải rác trong **32 giờ** là chuyện cũ đã phản ánh xong vào giá — hiện tại cả hai đều chỉ lưu con số `6`, không lưu `firstSeenAt` hay vận tốc `outletsPerHour`.
4. **Cắt cụt khả năng suy luận của `AI Sitrep` ([groq-intel.ts](file:///Users/vophuthinh/Code/worldmonitor/server/lib/groq-intel.ts#L212-L455)):** Ngữ cảnh nạp cho LLM chưa có `IMF PortWatch`, `Hồ chứa EVN / METAR`, `Bão Tây TBD`, `World Attention`, `AI Forecasts`, `AI Bubble`; thậm chí sau khi LLM trả lời xong, code tại dòng `727–740` lại **ghi đè cứng 3/6 mục bằng chuỗi ghép giá tĩnh**, làm mất hoàn toàn khả năng phân tích chuỗi nhân quả bậc 2.

### 2.3. Nút thắt 3 — "Ốc đảo chuyên mục" (`Siloed Collectors`)
Các collector hiện chạy song song như 23 đường ống độc lập: tin dự thảo Nghị định siết/mở tín dụng ở tab `Chính sách` không chảy sang điểm ngành Ngân hàng/BĐS ở tab `Thị trường`; lỗ hổng `CISA KEV` + `EPSS > 80%` trên hệ sinh thái Microsoft ở tab `AI & ML` không kích hoạt dự báo nhu cầu dịch vụ bảo mật `HSOC` ở tab `HPT`; cảnh báo xả lũ hồ `EVN` và nghẽn cảng `Cái Mép / Malacca` ở tab `Live Intel` không chảy vào dự báo `CPI / Xuất khẩu` ở tab `Thị trường`.

---

## 3. Giải phẫu Chuẩn Một Thẻ "FORECARD" (`Forecast + Scorecard`) Cho Toàn Trạm

Để nâng cấp đồng bộ các chuyên mục lên đẳng cấp phân tích định lượng như (và vượt hơn) mục `Thị trường`, mỗi chuyên mục cần một thẻ đầu bảng gọi là **Forecard** với **5 thành phần bắt buộc**:

```text
┌──────────────────────────────────────────────────────────────────────────────┐
│ [FORECARD · DỰ BÁO ÁP LỰC CPI & XUẤT KHẨU VN]        Kiểm định 24 kỳ: MAE   │
│ Kỳ mục tiêu: T01/2027 (Còn 19 ngày công bố)          0,18% (tốt hơn cơ sở)  │
├──────────────────────────────────┬───────────────────────────────────────────┤
│ CPI YoY Dự báo:  4,62%  [▲ +0,18]│ Xuất khẩu 30N Nowcast: +11,4% [▲ Tăng tốc]│
│ Dải 3 mô hình:  [4,48% .. 4,79%] │ Cảng Cái Mép + Hải Phòng + Sài Gòn: +9,2% │
│ Xác suất vượt trần 4,5%:   68%   │ Chế độ: MỞ RỘNG XUẤT KHẨU · ÁP LỰC CHI PHÍ│
├──────────────────────────────────┴───────────────────────────────────────────┤
│ Động lực nhân quả từ luồng tin & cảm biến vật lý (7 ngày qua):               │
│  • [+] Giá xăng RON95-III (+420đ) & Brent ($84,6)            -> +0,11 đ% CPI │
│  • [+] Tỷ giá VCB (26.310đ) & Tin thuế quan/vận tải biển (+2,4σ) -> +0,07 đ% │
│  • [+] Lưu lượng tàu cont Cái Mép (PortWatch +14,2% vs nền 30N) -> +1,8 đ% XK│
│ Bằng chứng tin gốc: [🔥 7 nguồn] Điều hành giá xăng dầu... · [🔥 4 nguồn]... │
└──────────────────────────────────────────────────────────────────────────────┘
```

1. **Đại lượng & Khung thời gian kiểm chứng được (`Target + Horizon`)**: Dự báo rõ `24h`, `72h`, `5 phiên (T+5)` hoặc `Kỳ công bố tháng/quý kế tiếp`, kèm **dải bất định `[Min..Max]` / xác suất `%`**.
2. **Đóng góp nhân quả đa nguồn (`Driver Attribution`)**: Tách bạch phần trăm đóng góp từ **cảm biến cứng** (giá, lưu lượng tàu, mực nước hồ, EPSS, Basis phái sinh) và **xung lượng báo chí** (tốc độ nguồn độc lập, sắc thái).
3. **Ngưỡng cảnh báo chuyển chế độ (`Trigger & Watch Thresholds`)**: Chỉ rõ mốc số học nào sẽ làm đổi trạng thái.
4. **Cổng tự chấm điểm hậu kiểm (`Self-Verifying Accuracy Gate`)**: Lưu mọi dự báo vào sổ cái; khi đến hạn, tự tính **MAE** (cho số liên tục) hoặc **Brier Score** $\frac{1}{N}\sum (p_i - o_i)^2$ (cho xác suất `0..1`) đối chiếu với mô hình ngây thơ (`Naive Persistence`). Mô hình nào thua baseline tự động gắn cờ cảnh báo hoặc hạ trọng số.
5. **Liên kết bằng chứng báo chí gốc (`Grounded Evidence`)**: Mọi yếu tố tin tức đóng góp vào dự báo đều bấm mở thẳng cụm bài báo đã khử trùng lặp.

---

## 4. Thiết kế Chi tiết: Nền móng Sổ cái & 7 Hệ thống Forecard Tận dụng Dữ liệu Sẵn Có

```mermaid
flowchart TD
  subgraph L0["Tầng 0: Nền móng Chắt lọc Tín hiệu & Sổ cái Chuỗi Thời gian (.cache/)"]
    NR["Lô 40 tiêu đề Groq gpt-oss-20b sẵn có\n(Nâng từ 1-bit KEEP -> Sắc thái + Tag Vĩ mô/Ngành\n+ Fallback từ điển song ngữ Keyless)"]
    VEL["Bộ đo Vận tốc & Gia tốc Sự kiện\n(firstSeenAt, outlets/hour, Welford 14d Z-score,\n120+ mã CK VN & 11 nhóm ngành trên Server)"]
    SL["SignalHistoryLedger (.cache/signal-ledger.json)\nChuỗi thời gian 90 ngày theo giờ/ngày (~2 MB)"]
    FL["ForecastVerificationLedger (.cache/forecast-ledger.json)\nLưu dự báo T+k & tự chấm MAE / Brier Score hậu kiểm"]
  end

  NR --> VEL --> SL
  SL --> F1["Forecard 1 (Thị trường)\nBridge Nowcast GDP/CPI/XNK\n& Áp lực Ngành/Cổ phiếu 5 Phiên"]
  SL --> F2["Forecard 2 (Live Intel)\nXác suất Leo thang Điểm nóng 72h\n& Thẻ Delta Briefing Thật"]
  SL --> F3["Forecard 3 (AI & ML / Cyber)\nNguy cơ Khai thác CVE tại VN 7 Ngày\n& Đồng thuận/Chênh giá Dự báo AI"]
  SL --> F4["Forecard 4 (Chính sách)\nĐộ rung Pháp lý 30-90 Ngày theo Ngành\n& Đường ống Dự thảo -> Thi hành"]
  SL --> F5["Forecard 5 (HPT Corporate)\nDự báo Nhu cầu Thầu CNTT/HSOC\n& Xung lượng Truyền thông / Phishing"]
  SL --> F6["Forecard 6 (Tin nóng & Toàn Trạm)\nVòng đời Sự kiện (Mới nổ -> Đạt đỉnh)\n+ AI Sitrep v3 Nhân quả + Cảnh báo Gộp"]

  F1 --> FL
  F2 --> FL
  F3 --> FL
```

### Tầng 0 (Hạ tầng Cốt lõi): Sổ cái Chuỗi Thời gian & Khai phá Tín hiệu Báo chí (`0` Lượt Gọi API Mới)
1. **Nâng cấp "Đi nhờ" Lượt lọc Tin Groq (`Piggybacked Structured Tagging` trong [news-relevance.ts](file:///Users/vophuthinh/Code/worldmonitor/server/lib/news-relevance.ts)):**
   - Thay vì yêu cầu `openai/gpt-oss-20b` chỉ trả danh sách số thứ tự `KEEP`, đổi định dạng đầu ra siêu gọn (vẫn tốn ~80–120 output tokens cho cả 40 bài):
     `12|+|trade|vn` (giữ bài 12, sắc thái tích cực `+1`, chủ đề thương mại/XNK, phạm vi VN), `15|--|cyber|global` (tiêu cực mạnh `-2`, an ninh mạng).
   - **Chế độ không khóa API (`Keyless Deterministic Fallback`)**: Bộ từ điển trọng số song ngữ Việt–Anh (tương tự bộ phân loại sắc thái đang chạy hiệu quả ở [hpt/config.ts](file:///Users/vophuthinh/Code/worldmonitor/server/collectors/hpt/config.ts#L298-L411)) đảm bảo hệ thống chạy 100% tất định ngay cả khi không có `GROQ_API_KEY`.
2. **Đưa Bộ Nhận diện 120+ Mã Cổ phiếu & 11 Ngành lên Backend + Đo Vận tốc Cụm Tin (`Story Acceleration`):**
   - Mở rộng [vn-ticker-tags.ts](file:///Users/vophuthinh/Code/worldmonitor/shared/vn-ticker-tags.ts) lên ~120 doanh nghiệp niêm yết chủ chốt trên cả 3 sàn `HOSE/HNX/UPCoM` (thêm `HPT`, nhóm Ngân hàng, Chứng khoán `SSI/VND/HCM/VCI/SHS/MBS`, Cảng biển `GMD/HAH/VSC`, Điện `POW/REE/PC1/NT2/HDG`, Khu công nghiệp `KBC/IDC/BCM/SZC`, Bán lẻ/Công nghệ `FPT/CMG/ELC/FRT/DGW`, Dầu khí `GAS/PVS/PVD/BSR/PLX`...).
   - Lưu `firstSeenAt` cho từng cụm sự kiện trong `dedup.ts` để tính **tốc độ lan truyền** $v = \frac{\Delta \text{Outlets}}{\Delta t \text{ (giờ)}}$ và **điểm đột biến Welford Z-score** so với nền 14 ngày của chính chủ đề/ngành đó.
3. **Hai Sổ cái Đĩa Nhẹ (`.cache/signal-ledger.json` & `.cache/forecast-ledger.json`):**
   - **`SignalHistoryLedger`**: Cứ mỗi 1 giờ (gộp theo ngày sau 7 ngày, giữ tối đa 90 ngày, dung lượng `< 2,5 MB`), ghi lại vector chỉ số nén: vận tốc tin & sắc thái theo 11 ngành VN, 6 hành lang chiến lược, điểm CII 17 quốc gia, xác suất các hợp đồng Polymarket/Kalshi trọng tâm, số CVE đang bị khai thác, số hồ EVN xả lũ, sản lượng cảng PortWatch và Basis `VN30F1M`.
   - **`ForecastVerificationLedger`**: Mỗi khi một Forecard phát ra dự báo cho thời điểm $t + H$, sổ cái ghi lại `{ id, domain, target, issuedAt, horizonAt, predicted, naiveBaseline }`. Khi $t_{\text{now}} \ge \text{horizonAt}$, hệ thống tự đối chiếu với số thực tế để cập nhật **Rolling MAE / Brier Score / Hit Rate** hiển thị ngay trên góc phải của mỗi Forecard!

---

### Hệ thống Forecard 1 (Chuyên mục `Thị trường`): Bridge Nowcast Vĩ mô Đa biến & Forecard Xung lực Ngành/Cổ phiếu 5 Phiên

1. **Nâng cấp `VietnamForecastSection` thành Mô hình Bắc cầu Đa nguồn (`Multi-Sensor Macro Bridge Ensemble`)**:
   - Kết hợp **3 mô hình độc lập** (hiển thị giá trị trung bình tổ hợp + dải phân tán `[Min..Max]` giống [forecast-ensemble.ts](file:///Users/vophuthinh/Code/worldmonitor/server/collectors/forecast-ensemble.ts)):
     - **Mô hình 1 (Chuỗi thời gian nội sinh):** Ghép nối chuỗi World Bank GEM với số tháng/quý mới nhất từ `WiChart` & `NSO` (khắc phục hoàn toàn lỗi ẩn dự báo `stale = true` khi World Bank cập nhật chậm!).
     - **Mô hình 2 (Bridge Nowcast từ Cảm biến Vật lý & Tin tức):**
       - *Dự báo CPI tháng kế tiếp:* $\widehat{\text{CPI}}_{t+1} = \text{CPI}_t + \beta_1 \Delta \text{Xăng RON95/DO} + \beta_2 \Delta \text{USD/VND} + \beta_3 \text{Chỉ số Sốc Nguồn cung Báo chí (bão lũ, giá điện, thực phẩm)}$.
       - *Nowcast GDP quý & Xuất khẩu tháng:* Kết hợp `tradeDeltaPct` 10 cảng biển Việt Nam (`IMF PortWatch`), `PMI` & `IIP` & `FDI thực hiện` (`WiChart`), và tỷ lệ tích nước hữu ích 45 hồ thủy điện `EVN` (chỉ báo sớm năng lực cấp điện công nghiệp miền Bắc).
     - **Mô hình 3 (Kỳ vọng Thị trường Tài chính):** Độ dốc lãi suất liên ngân hàng `ON / 1W`, lãi suất huy động `12–13T`, lợi suất `VN10Y` và xác suất Fed/Thuế quan trên `Polymarket + Kalshi`.
2. **Forecard Áp lực Thị trường & Xoay tua Ngành 5 Phiên (`News Sentiment × Microstructure × VN30F1M Basis`)**:
   - Kết hợp **Z-score tin tức & sắc thái 24h–72h của từng ngành/mã** với **vi cấu trúc khớp lệnh thật** (`activeBuyPct`, `foreignNetBillionVnd`, `volumeZ` trên HOSE/HNX/UPCoM) và **độ lệch `Basis VN30F1M` + Khối ngoại phái sinh**:
     - Phát hiện tự động 4 pha hành vi: **`Tin tốt + Tiền lớn xác nhận`** (Thuận xu hướng) · **`Tin xấu dồn dập + Khối ngoại/Chủ động hấp thụ`** (Tích lũy ngược dòng) · **`Tin tốt tràn ngập mặt báo + Basis chiết khấu / Kéo xả`** (Cảnh báo bẫy hưng phấn `News Exhaustion`) · **`Im lặng tin tức + Nén biến động Bollinger Squeeze`** (Chuẩn bị bùng nổ).
   - **Ghim Sự kiện Báo chí & Công bố Thông tin lên Đồ thị Nến (`News & Filing Pins` trên `InteractiveChartSection`)** + mở rộng bộ **Backtest `T+2.5`** sẵn có để kiểm định trực tiếp chiến lược theo sự kiện (*"Mua khi cụm tin ngành >= 3 nguồn tích cực kèm Volume Z > 1,5σ -> tỷ lệ thắng thực tế sau phí 0,35% là bao nhiêu?"*).

---

### Hệ thống Forecard 2 (Chuyên mục `Live Intel`): Forecard Leo thang Điểm nóng 72 Giờ & Thẻ `Delta Briefing` Thực

1. **Forecard Xác suất Gián đoạn Hành lang Chiến lược & Thiên tai 72 Giờ (`72h Escalation & Disruption Forecard`)**:
   - Cho 6 mặt trận trọng yếu (**Biển Đông**, **Eo biển Malacca**, **Eo biển Đài Loan**, **Eo biển Hormuz**, **Biển Đỏ / Suez**, **Châu thổ Mê Kông / Sông Hồng**):
   - Hợp nhất: Gia tốc tin đa nguồn (`outlets/hour` Z-score) + Đột biến sửa bài Wikipedia thời gian thực (`WikimediaBurstDetector`) + Độ rơi điểm hòa bình `GDELT Goldstein` + Sụt giảm tàu qua eo biển `IMF PortWatch` + Biến động xác suất 6h/24h trên `Polymarket/Kalshi` + Bão Tây TBD (`JMA/JTWC`), cửa xả lũ `EVN (Qxt > 0)`, điều kiện bay `METAR (IFR/LIFR)` và sự cố mạng `CAIDA IODA / GPS NIC<=4`.
   - Đầu ra: **Xác suất leo thang/gián đoạn 72h (`0–100%`)**, kịch bản 3 nhánh, và **Chuỗi tác động bậc 2 tới Việt Nam** (cảng biển nào, tuyến cáp quang nào, mặt hàng xuất nhập khẩu hay nhóm cổ phiếu nào chịu ảnh hưởng trực tiếp).
2. **Hiện thực hóa Thẻ `Delta Briefing` ("Biến động Định lượng Từ Lần Mở Trước")**:
   - Đối chiếu trạng thái hiện tại với mốc `6h / 24h` trong `SignalHistoryLedger` (và mốc thời gian mở trang cuối cùng của người dùng lưu nhẹ trong `localStorage`) để tóm tắt đúng 4–5 thay đổi đảo chiều quan trọng nhất (ví dụ: *"La bàn rủi ro giảm 61 -> 53 (sang Thận trọng); Hợp đồng Kalshi Fed giữ lãi suất tăng +14%; 2 hồ thủy điện miền Trung vừa mở cửa xả tràn; 1 cụm tin thuế quan mới nổ trên 8 tòa soạn"*).

---

### Hệ thống Forecard 3 (Chuyên mục `AI & ML` / `techCyber`): Forecard Nguy cơ Khai thác CVE tại Việt Nam 7 Ngày & Chênh lệch Dự báo AI Đa Sàn

1. **Forecard Dự báo Chiến dịch Tấn công & Lỗ hổng Sắp Bị Khai thác tại Việt Nam (`7-Day VN Cyber Threat Forecard`)**:
   - Không chỉ liệt kê CVE rời rạc, hệ thống tính **Điểm Gia tốc Khai thác Thực chiến (`Exploit Imminence Score`)** từ:
     - Xác suất `EPSS %` + tốc độ tăng `ΔEPSS` trong 7 ngày qua;
     - Tốc độ đồng thuận cảnh báo khẩn từ nhiều CERT quốc gia độc lập (`VNCERT/NCA`, `SingCERT`, `JPCERT`, `HKCERT`, `CISA`, `MSRC` cùng cảnh báo 1 mã CVE/sản phẩm trong 24–48h);
     - Cờ khai thác thực tế `CISA KEV` & nạn nhân mới ở Châu Á trên `Ransomware.live`;
     - Hệ số phổ biến hạ tầng tại doanh nghiệp/ngân hàng Việt Nam (`Microsoft Exchange / SharePoint / Entra / Windows Server`, `Fortinet`, `Palo Alto`, `VMware`, `Cisco`, `npm/PyPI` phổ biến);
     - Cường độ URL lừa đảo `.vn` trên `PhishStats` + ngành bị DDoS L7 tại VN trên `Cloudflare Radar` + nhóm APT `MISP Galaxy` nhắm mục tiêu Đông Nam Á (`APT32`, `Mustang Panda`, `Volt Typhoon`, `Lazarus`).
   - Đầu ra: **Top 5 Lỗ hổng Cần Vá Khẩn Trong 7 Ngày Tới** + **Dự báo Thời tiết An ninh mạng cho 4 Ngành Trọng yếu VN** (`Ngân hàng · Tài chính`, `Viễn thông · Cloud`, `Chính phủ · Dịch vụ công`, `Cảng biển · Năng lượng`).
2. **Forecard Đồng thuận & Chênh lệch Xác suất AI Đa Sàn (`Cross-Venue AI Forecast Consensus & Price Deflation`)**:
   - Tự động gom nhóm các câu hỏi dự báo tương đồng giữa **4 sàn (`Polymarket`, `Kalshi CFTC`, `Manifold`, `Metaculus`)** để tính **Xác suất Đồng thuận Gia quyền Thanh khoản**, phát hiện **độ lệch định giá chéo (`Spread > 12%` giữa tiền thật CFTC Mỹ và cộng đồng Superforecasters)**, chấm **Brier Score thực nghiệm** theo từng sàn khi câu hỏi đóng lại, và theo dõi **đường cong giảm giá suy luận `$/1M token`** trên `OpenRouter` đặt cạnh chỉ số `AI Bubble Index`.

---

### Hệ thống Forecard 4 (Chuyên mục `Chính sách`): Forecard Chấn động Pháp lý 30–90 Ngày & Đường ống Lập pháp

- Tận dụng trực tiếp **Đồ thị Tri thức Pháp luật (`buildVietnamLegalGraph` — bậc vào/ra `inDegree`/`outDegree` của các văn bản trung tâm)**, hạn góp ý **Dự thảo VBQPPL (`chinhphu.vn/du-thao-vbqppl`)**, mốc **`effectiveDate` sắp có hiệu lực trong 15/30/60/90 ngày**, và 10 quy tắc phân ngành `SECTOR_RULES`:
  1. **Thẻ Điểm Áp lực & Xúc tác Chính sách 30–90 Ngày theo Ngành**: Đo xem ngành nào (`Ngân hàng`, `Đất đai · BĐS`, `Thuế · Hải quan`, `Dữ liệu · ATTT · AI (NQ 57)`, `Năng lượng · Đầu tư công`) đang đón làn sóng siết quy định tuân thủ hay mở cơ chế ưu đãi mới, tự động liên kết sang **nhóm cổ phiếu chịu tác động trên tab `Thị trường`** và **nhu cầu giải pháp tuân thủ trên tab `HPT`**.
  2. **Radar Vòng đời Chính sách (`Dự thảo lấy ý kiến -> Luật/Nghị quyết -> Nghị định -> Thông tư hướng dẫn`)**: Cảnh báo sớm ngay từ khi một chính sách công nghệ/thuế/tài chính mới bước vào giai đoạn lấy ý kiến dự thảo 10–30 ngày trước khi ban hành chính thức.

---

### Hệ thống Forecard 5 (Chuyên mục `HPT`): Forecard Cơ hội Đấu thầu CNTT/HSOC, Sức khỏe Truyền thông & Rủi ro Giả mạo

- Kết nối chéo dữ liệu từ **cả 4 chuyên mục khác (`Chính sách`, `AI & ML`, `Thị trường`, `Tin nóng`)** về phục vụ riêng cho `HPT` (`UPCoM: HPT`):
  1. **Forecard Dự báo Nhu cầu & Cơ hội Đấu thầu 30–90 Ngày (`HPT Demand & Pipeline Forecard`)**:
     - Khi tab `Chính sách` xuất hiện dự thảo/thông tư bắt buộc về bảo mật dữ liệu, xác thực sinh trắc học, chuẩn đám mây/SOC cho ngân hàng & cơ quan nhà nước (`NQ 57`, `NHNN`, `Bộ Công an`, `Bộ KH&CN`), **cộng với** tab `AI & ML` ghi nhận làn sóng lỗ hổng Microsoft/Fortinet/VMware hoặc chiến dịch ransomware/phishing `.vn`, **cộng với** luồng thông báo mời thầu CNTT từ `World Bank Procurement VN` & `Báo Đấu Thầu` -> hệ thống chấm điểm **Chỉ số Xúc tác Cầu Dịch vụ HPT** theo 3 mảng chủ lực: **An toàn thông tin (`HSOC`)**, **Hạ tầng & Bản quyền Phần mềm (`Microsoft / Cloud`)**, và **Tích hợp Hệ thống Ngân hàng / Chính phủ điện tử**.
  2. **Forecard Tương quan Truyền thông – Thanh khoản Cổ phiếu `HPT`**: Lưu chuỗi 90 ngày sắc thái tin độc lập (`Tích cực / Trung lập / Tiêu cực` đã kiểm chứng AI, đồng thời sửa luôn lỗi nhỏ ở `hpt-company-intel.ts:526` chưa giữ cờ `aiVerified` qua lần khởi động lại) đặt cạnh thanh khoản, biến động giá `HPT` và định giá nhóm ngành CNTT (`FPT`, `CMG`, `ELC`).
  3. **Chỉ báo Nguy cơ Giả mạo Thương hiệu Thực chiến**: Chấm mức độ nguy hiểm theo thời gian thực khi tên miền giống `hpt.vn` trên `crt.sh` / `CertStream` chuyển trạng thái từ *"chưa trỏ IP"* sang **`DNS Hoạt động` (`A` + `MX` record sống)** để đẩy cảnh báo Telegram ưu tiên cao.

---

### Hệ thống Forecard 6 (Chuyên mục `Tin nóng` & Toàn Trạm): Dự báo Vòng đời Sự kiện (`Story Lifecycle`), `AI Sitrep v3` & Cảnh báo Tổ hợp

1. **Phân loại & Dự báo Pha Vòng đời Bản tin trên `Tin nóng` (`Narrative Lifecycle Curve`)**:
   - Dựa trên đường cong tốc độ tòa soạn độc lập $\frac{d(\text{Outlets})}{dt}$, mỗi cụm sự kiện đa nguồn được gắn nhãn động lượng dự báo:
     - **`⚡ MỚI NỔ` (`Emerging Surge`)**: $\ge 3$ tòa soạn độc lập trong $< 90$ phút, gia tốc dương mạnh -> **xác suất cao tiếp tục leo thang thành tâm điểm 12–24h tới**.
     - **`📈 ĐANG LAN RỘNG` (`Accelerating`)**: Tốc độ nguồn mới vẫn cao hơn trung bình 6h.
     - **`🏔️ ĐẠT ĐỈNH / ĐÃ PHẢN ÁNH` (`Peaking / Priced-In`)**: Tổng số báo rất lớn ($\ge 8$ nguồn) nhưng tốc độ nguồn mới trong 3h gần nhất giảm mạnh -> tín hiệu cảnh báo nhà phân tích/nhà đầu tư không chạy theo tin trễ.
     - **`🔄 TÁI BÙNG PHÁT` (`2nd-Wave Escalation`)**: Chủ đề đã nguội $> 36$h bất ngờ bùng lại tốc độ cao do có phản ứng trả đũa hoặc văn bản chính thức mới.
2. **Nâng cấp `AI Sitrep v3` sang Bản tin Dự báo Nhân quả (`Causal Forecast Briefing`)**:
   - Bỏ cơ chế ghi đè cứng 3/6 gạch đầu dòng bằng danh sách giá tĩnh ở [groq-intel.ts](file:///Users/vophuthinh/Code/worldmonitor/server/lib/groq-intel.ts#L727-L740).
   - Nạp toàn bộ **kết quả số học từ các Forecard & biến động `Delta 24h`** của cả 23 collector vào ngữ cảnh, yêu cầu Groq/Gemini đóng vai chuyên gia phân tích trưởng: chỉ ra **2–3 mối liên kết chéo bất thường giữa các miền dữ liệu**, **dự báo kịch bản 24h–7d tiếp theo** và **mốc kiểm chứng cụ thể** (khi không có khóa AI, bản fallback tất định hiển thị trực tiếp tóm tắt từ 6 Forecard định lượng!).
3. **Mở khóa `TelegramAlertEngine` cho Cảnh báo Tổ hợp Độ nhiễu Thấp (`Compound Cross-Domain Alerts`)**:
   - Mở rộng [telegram-alerter.ts](file:///Users/vophuthinh/Code/worldmonitor/server/lib/telegram-alerter.ts#L212) (hiện đang chặn cứng chỉ cho `hpt-intel`) sang các **tổ hợp tín hiệu chéo đã xác thực** (ví dụ: *Cụm tin khẩn `⚡ MỚI NỔ >= 5 nguồn` + xác suất Polymarket/Kalshi dịch chuyển `>= 12%`*, *Hồ thủy điện lớn EVN mở cửa xả tràn*, *CVE hệ thống lõi đạt `EPSS >= 70%` + vào `CISA KEV`*).

---

## 5. So sánh 3 Phương án Kiến trúc Kỹ thuật & Đánh đổi

| Tiêu chí | Phương án A: Thuần Thống kê & Luật Tất định (`Pure Deterministic Quant`) | Phương án B (Khuyên dùng): Tổ hợp Định lượng + "Đi nhờ" Lô Lọc Tin Groq Sẵn Có (`Hybrid Quant + Zero-Extra-Call LLM`) | Phương án C: Vector Embeddings & Đồ thị Thời gian Nặng (`Local ONNX / Vector DB`) |
| :--- | :--- | :--- | :--- |
| **Cách trích xuất tín hiệu tin tức** | Thuần từ điển trọng số song ngữ Việt–Anh, regex thực thể, IDF clustering, tốc độ nguồn `outlets/hour` và Welford Z-score. | Nền tảng toán học **giống hệt Phương án A (chạy 100% không cần khóa)**, nhưng khi có `GROQ_API_KEY`, tận dụng luôn lượt gọi lô 40 tiêu đề sẵn có mỗi 15p để lấy sắc thái & tag ngành chính xác cấp ngữ nghĩa. | Chạy mô hình embedding đa ngữ cục bộ hoặc gọi Embedding API lưu vào SQLite/Vector store để gom cụm ngữ nghĩa sâu. |
| **Chi phí API & Độ trễ** | `\$0` · `< 3ms` CPU · `0` lượt gọi mạng thêm. | `\$0` · **0 lượt gọi Groq tăng thêm** so với hiện tại (~50 token output tăng thêm/15 phút) · fallback `< 3ms` khi không có khóa. | Tăng `200–500 MB` RAM cho model ONNX hoặc phụ thuộc khóa API ngoài, làm nặng container `1 GB` RAM trong `docker-compose`. |
| **Khả năng hậu kiểm (`MAE / Brier Score`)** | 100% tất định, kiểm thử đơn vị Vitest tuyệt đối chính xác. | **100% phần công thức dự báo & hậu kiểm là toán học tất định**; LLM chỉ làm giàu nhãn đầu vào và viết bản tin tổng hợp `Sitrep v3`. | Khó lý giải nguyên nhân sai số khi vector trôi (`embedding drift`). |
| **Độ phù hợp triết lý `Trạm tin`** | Rất cao (nhưng sắc thái câu báo chí tiếng Việt có mệnh đề phủ định kép đôi khi kém tinh tế hơn LLM). | **Tối ưu tuyệt đối**: Giữ trọn cam kết *"một lệnh `npm run dev` không cần khóa API"*, siêu nhẹ RAM, vừa khai thác tối đa trí tuệ của Groq/Gemini khi có khóa. | Vi phạm nguyên tắc gọn nhẹ (`heap Node 768 MB`) của dự án. |

> [!TIP]
> **Khuyến nghị kiến trúc:** Chọn **Phương án B (`Hybrid Quant + Piggybacked LLM`)** — mọi công thức dự báo, Z-score, Bridge Nowcast, Brier Score và Sổ cái chuỗi thời gian đều viết bằng **TypeScript thuần tất định trong `shared/` và `server/lib/`** (kiểm thử Vitest 100%, chạy hoàn hảo không cần khóa API), đồng thời tận dụng miễn phí lượt chấm lô 40 tiêu đề sẵn có của `news-relevance.ts` để nâng độ sắc bén ngữ nghĩa khi có `GROQ_API_KEY`.

---

## 6. Lộ trình Triển khai Đề xuất (4 Giai đoạn Độc lập, Kiểm định Từng Bước)

| Giai đoạn | Hạng mục xây dựng | Tác động trực tiếp lên `Trạm tin` |
| :---: | :--- | :--- |
| **Giai đoạn 1 — Nền móng Trí nhớ & Tín hiệu (`Tầng 0`)** | 1. Mở rộng `vn-ticker-tags.ts` (120+ mã 3 sàn & 11 ngành, thêm `HPT`) chạy ngay trên Server.<br>2. Đo vận tốc `firstSeenAt` / `outletsPerHour` trong `dedup.ts` + nâng cấp lô 40 bài `news-relevance.ts` lấy sắc thái & tag ngành (kèm bộ phân loại từ điển song ngữ keyless).<br>3. Xây `SignalHistoryLedger` (`.cache/signal-ledger.json`, 90 ngày) & `ForecastVerificationLedger` (`.cache/forecast-ledger.json`, tự chấm MAE & Brier Score). | Lần đầu tiên toàn bộ 6 chuyên mục có **chuỗi thời gian 90 ngày** và **hệ thống tự chấm điểm độ chính xác dự báo** mà không cần cài thêm cơ sở dữ liệu ngoài. |
| **Giai đoạn 2 — Nâng cấp Forecard `Thị trường` (`Bridge Nowcast & News-Alpha`)** | 1. Nâng cấp `VietnamForecastSection` lên tổ hợp **3 mô hình (`Ensemble Mean + [Min..Max]`)** kết hợp `PortWatch 10 cảng`, `WiChart/NSO`, `Giá xăng Petrolimex`, `USD/VND`, `Hồ chứa EVN` và `Chỉ số sốc nguồn cung báo chí`.<br>2. Thêm **Forecard Xung lực Ngành/Cổ phiếu 5 Phiên** (`Tin tức × Vi cấu trúc × Basis VN30F1M`), **ghim sự kiện báo chí lên nến `InteractiveChartSection`** và mở rộng **Backtest `T+2.5` theo sự kiện tin tức**. | Xóa bỏ tình trạng dự báo VN bị ẩn do World Bank trễ kỳ; nối trực tiếp luồng tin tức báo chí và cảm biến vật lý vào quyết định giao dịch & phân bổ ngành. |
| **Giai đoạn 3 — Forecard `Live Intel`, `AI & ML` (`Cyber`), `Chính sách` & `HPT`** | 1. **`Live Intel`:** Thẻ `Delta Briefing` thật + **Forecard Xác suất Gián đoạn Hành lang & Thiên tai 72h**.<br>2. **`AI & ML`:** **Forecard Nguy cơ Khai thác CVE tại VN 7 Ngày** + **Forecard Đồng thuận & Brier Score 4 Sàn Dự báo AI**.<br>3. **`Chính sách` & `HPT`:** **Forecard Chấn động Pháp lý 30–90 Ngày theo Ngành** nối thẳng sang cổ phiếu & **Forecard Cơ hội Đấu thầu CNTT/HSOC cho HPT** (sửa luôn lỗi giữ cờ `aiVerified`). | Biến 4 chuyên mục đang thuần danh sách đọc tin thành các bàn phân tích dự báo có điểm số, xác suất, chuỗi tác động bậc 2 và liên kết chéo sang nhau. |
| **Giai đoạn 4 — Vòng đời Bản tin `Tin nóng`, `AI Sitrep v3` & Cảnh báo Tổ hợp** | 1. Gắn huy hiệu vòng đời dự báo (`⚡ Mới nổ` / `📈 Đang lan` / `🏔️ Đạt đỉnh · Đã phản ánh` / `🔄 Tái bùng phát`) trên `NewsFirehoseTab`.<br>2. Nâng cấp `AI Sitrep v3` sang phân tích nhân quả & kịch bản 24h–7d từ toàn bộ 23 collector (bỏ ghi đè chuỗi tĩnh).<br>3. Mở rộng `TelegramAlertEngine` cho các cảnh báo tổ hợp đa nguồn độ nhiễu thấp. | Hoàn thiện vòng khép kín: **Thu thập -> Đo gia tốc -> Dự báo (Forecard) -> Thẩm định chéo AI -> Cảnh báo chủ động -> Tự chấm điểm hậu kiểm**. |
