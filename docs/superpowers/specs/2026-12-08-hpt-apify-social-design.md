# Tích hợp Apify (Facebook & LinkedIn) vào HPT Corporate Radar — Thiết kế ngắn

## 1. Mục tiêu & Lý do (Intent & Why)
Bộ thu thập `hpt-intel` ([hpt-company-intel.ts](../../../server/collectors/hpt-company-intel.ts)) hiện đã có CafeF, Báo Mới, Reddit, Telegram, 13 luồng RSS và `SERPER_API_KEY` (Google SERP), nhưng Google lập chỉ mục bài đăng mạng xã hội rất hạn chế (slot mạng xã hội trong `.cache/serper-hpt.json` trả về `0` bài). Tích hợp **Apify Free Plan (\$5.00/tháng)** giúp tìm trực tiếp các bài viết công khai của **bên thứ ba** nhắc tới HPT trên **Facebook** và **LinkedIn**.

## 2. Phạm vi (Goals, Non-Goals, Anti-Goals)
- **Mục tiêu (Goals):**
  - Quét bài viết công khai nhắc tới HPT (`Công nghệ Tin học HPT`, `HPT Cyber Security`, `HSOC`, MST `0301447436`) trên **Facebook** và **LinkedIn**.
  - Chuẩn hóa kết quả về `HptCompanyItem`, hợp nhất vào luồng lưu giữ 30 ngày, khử trùng lặp chéo nguồn, gán sắc thái và kích hoạt cảnh báo `TelegramAlertEngine` khi có bài mới.
- **Không làm (Non-Goals):**
  - Không quét TikTok hoặc Google SERP qua Apify.
  - Không thay đổi giao diện `HptCorporateTab.tsx` hay cấu trúc `HptCompanyItem`.
- **Tuyệt đối tránh (Anti-Goals):**
  - **Không lấy lại bài do chính HPT đăng** (kể cả bài đăng trực tiếp từ trang chính thức của HPT lẫn bài do tài khoản khác share/repost lại bài gốc của HPT).
  - Không dùng Actor yêu cầu cookie đăng nhập cá nhân.
  - Không vượt hạn mức \$5.00/tháng của gói Apify Free và không làm chậm chu kỳ 5 phút hoặc nút *Làm mới* của tab HPT.

## 3. Ràng buộc (Constraints)
- **Bảo mật khóa:** `APIFY_API_TOKEN` chỉ lưu tại `.env` local (đã có trong `.gitignore`), chỉ khai báo biến rỗng `APIFY_API_TOKEN=` trong `.env.example`.
- **Ngân sách (< \$1.50/tháng trên trần \$5.00/tháng):**
  - Nhịp quét tối thiểu **12 giờ/lượt** (`APIFY_MIN_INTERVAL_MS = 12 * 3_600_000`), xoay vòng luân phiên 1 lượt Facebook + 1 lượt LinkedIn mỗi 24 giờ.
  - Giới hạn tối đa **8 bài/lượt** và gắn tham số cứng `maxTotalChargeUsd=0.04` ngay trên endpoint Apify (`run-sync-get-dataset-items`).
  - Trạng thái throttle lưu bền vững tại `.cache/apify-hpt.json` (tồn tại qua các lần restart server và bấm *Làm mới*).

## 4. Các phương án cân nhắc (Approaches)
1. **Cách 1 — Chạy ngầm không chặn luồng + cache đĩa `.cache/apify-hpt.json` (Đã chọn):**
   - Học theo mẫu [ct-radar.ts](../../../server/collectors/hpt/ct-radar.ts): hàm đọc trả ngay kết quả đã lưu trong `.cache/apify-hpt.json`; khi tới hạn 12 giờ và chưa có tiến trình chạy nền (`inFlight`), kích hoạt lượt gọi Apify ở hậu trường. Bài mới sẽ xuất hiện ở chu kỳ `hpt-intel` kế tiếp.
   - *Đánh đổi:* Trễ tối đa 1 nhịp thu thập (5 phút) ở lần quét đầu tiên, đổi lại không bao giờ làm kẹt luồng `hpt-intel` 15–45 giây khi Actor khởi động container.
2. **Cách 2 — Chờ trực tiếp (`await`) trong `fetchHptCompanyIntelligence` (Loại):**
   - Đơn giản hơn đôi chút nhưng làm treo toàn bộ bộ thu thập HPT và nút *Làm mới* 15–45 giây mỗi khi tới lượt gọi Apify.
3. **Dùng Actor cần cookie cá nhân hoặc phí khởi chạy cố định cao (Loại):**
   - `curious_coder/linkedin-post-search-scraper` bắt truyền cookie LinkedIn (rủi ro khóa tài khoản); `easyapi` thu \$0.09 mỗi lần khởi chạy (nhanh cạn gói \$5).

## 5. Quyết định thiết kế đã chốt (Locked Decisions)
- **Cặp Actor không dùng cookie:**
  - Facebook: `scraper_one~facebook-posts-search` (\$0.005/bài, khởi chạy \$0.00005).
  - LinkedIn: `harvestapi~linkedin-post-search` (\$0.002/bài, khởi chạy \$0.00005).
- **Chặn 3 lớp bài do HPT đăng:**
  1. *Lớp tác giả trực tiếp (`author`):* Loại ngay nếu tên tác giả, URL profile/company, `publicIdentifier`, `universalName` hoặc `website` khớp kênh chính thức của HPT (`HPT Vietnam Corporation`, `Công nghệ Tin học HPT`, `Life at HPT`, `HPT Cyber Security`, `HSOC`, `hpt.vn`, `hpt-vietnam-corporation`).
  2. *Lớp bài chia sẻ lại (`sharedPost` / repost):* Loại nếu bài đăng có `sharedPost` (Facebook) hoặc dữ liệu bài gốc repost (LinkedIn) mà tác giả gốc hoặc đường dẫn gốc thuộc HPT.
  3. *Lớp nội dung & hậu kiểm:* Mọi bài phải vượt qua `isHptSelfSocialPost`, `isAuthenticHptMention` và chốt chặn `isCleanExternalItem` sẵn có (loại link `hpt.vn`, hashtag nội bộ `#LifeAtHPT`, tin tuyển dụng và từ đồng âm ngoài ngành CNTT/chứng khoán).
- **Tính toàn vẹn `freshItems`:** Chỉ coi dữ liệu một slot là `freshItems` trong cửa sổ ngắn sau khi lượt chạy nền vừa thành công (không dùng dữ liệu cache cũ đã hết hạn để giữ sống collector khi mọi nguồn khác đều sập).

## 6. Phần dành cho bước lập kế hoạch & thi công (Left to Builder)
- Tách module `server/collectors/hpt/apify-social.ts`, bổ sung hàm parse `parseApifyFacebookPostsJson` & `parseApifyLinkedinPostsJson` trong `server/collectors/hpt/sources.ts`, và nối vào `server/collectors/hpt-company-intel.ts`.
- Tinh chỉnh chuỗi truy vấn (`"Công nghệ Tin học HPT"`), timeout HTTP nền (~60s cho tham số `timeout=50` của Apify) và bộ unit test `tests/hpt-apify.test.ts`.
