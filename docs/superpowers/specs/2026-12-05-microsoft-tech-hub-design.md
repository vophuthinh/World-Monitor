# Thiết kế ngắn: Chuyên mục Microsoft & Microsoft Learn trong Tab Công nghệ (`TechCyberTab`)

**Ngày:** 2026-12-05
**Quy mô:** Thay đổi nhỏ gọn (Small Change) trên luồng `tech-cyber` hiện có.

## 1. Mục đích & Lý do (Intent & Why)
- Bổ sung một mục riêng `🪟 Microsoft` ngay trong tab **AI / Cyber (`TechCyberTab`)** để người dùng theo dõi tập trung các công nghệ/sản phẩm mới của Microsoft, các ca triển khai thực tế (use case / kiến trúc mẫu) và tài liệu cập nhật từ **Microsoft Learn** mà không làm loãng các mục khác hay kéo theo dữ liệu cổ phiếu `MSFT`.

## 2. Mục tiêu, Ngoài phạm vi & Điều cần tránh (Goals, Non-Goals, Anti-Goals)
- **Mục tiêu:** Gom ~18 nguồn chính thức đã xác thực `HTTP 200` không cần API key, chia thành 3 nhánh con (`Công nghệ mới`, `Use Case & Kiến trúc`, `Microsoft Learn`), hỗ trợ dịch tiếng Việt tự động (`Dịch VI`), lối tắt mở/tra cứu nhanh trên `learn.microsoft.com`, và hiển thị đèn trạng thái hạ tầng `Azure` cạnh OpenAI/Anthropic/GitHub/Cloudflare.
- **Ngoài phạm vi (Non-goals):** Không theo dõi giá cổ phiếu `MSFT`, không tạo thêm collector thứ 23 chạy nền riêng.
- **Điều cần tránh (Anti-goals):** Không để các bản tin release nhỏ hàng ngày (`Azure Updates`, `M365 Roadmap`) đẩy trôi hết bài **Use Case** và **MS Learn**; không lấy nhầm các trang mục lục gốc tĩnh của `learn.microsoft.com` (ví dụ `/en-us/dotnet/`) làm tin mới; không ăn lẹm vào hạn mức hiển thị của các mục AI/Cyber hiện tại.

## 3. Ràng buộc kỹ thuật (Constraints)
- Tuân thủ kiến trúc 100% keyless upstream APIs; giữ nguyên chu kỳ quét của collector `tech-cyber` để tránh `HTTP 429`.
- API `learn.microsoft.com/api/search/rss` mặc định xếp theo độ liên quan thay vì thời gian: parser phải đọc toàn bộ tập kết quả trả về (không cắt 8 mục đầu trước khi lọc), loại bỏ các URL trang chủ/mục lục gốc (`<= 3` phân đoạn path) rồi sắp xếp giảm dần theo `pubDate` mới nhất.
- Luồng `M365 Roadmap` (~3 MB XML) phải tiếp tục đi qua `truncateLargeRssOrAtomXml` để chỉ cắt phần đầu XML trước khi parse, bảo vệ RAM server.

## 4. Các phương án đã cân nhắc & Lựa chọn (Approaches)
1. **Phương án 1 — Sub-category `'microsoft'` tích hợp trong `tech-cyber` kèm bộ lọc con 3 nhánh (Đã chọn):** Thêm `subCategory: 'microsoft'` + trường phân nhánh `msTopic?: 'product_news' | 'use_cases' | 'ms_learn'`, gắn panel lọc con ở đầu mục `🪟 Microsoft` và nâng trần tổng bài `mergeBalancedTechItems` từ `260` lên `330`. Cân bằng tốt nhất giữa độ gọn hạ tầng và khả năng đọc tách bạch 3 nhóm nội dung.
2. **Phương án 2 — Nút lọc phẳng `🪟 Microsoft`:** Đơn giản hơn nhưng tin cập nhật lặt vặt hàng ngày sẽ lấn át bài Use Case & MS Learn.
3. **Phương án 3 — Collector thứ 23 (`microsoft-intel`) độc lập:** Quá nặng so với nhu cầu đọc tin tổng hợp & use case.

## 5. Chi tiết thiết kế đã chốt & Phần dành cho bước triển khai (How & Builder Calls)
- **Chốt theo yêu cầu người dùng:** Đặt trong tab Công nghệ (`TechCyberTab`), không có mã cổ phiếu `MSFT`, có mục riêng cho Microsoft bao gồm cập nhật công nghệ mới, use case và nguồn từ Microsoft Learn theo **Phương án 1**.
- **Quyết định kỹ thuật khi triển khai (Builder calls):**
  - Mở rộng `TechSubCategory` trong `shared/types.ts` thêm `'microsoft'` và thêm `msTopic?: 'product_news' | 'use_cases' | 'ms_learn'` vào `TechCyberItem` & `TechFeedDefinition`.
  - Khai báo 3 nhóm nguồn trong `server/collectors/tech/feeds.ts`:
    - `product_news`: `Microsoft Official Blog`, `Azure Blog`, `Azure Updates`, `Microsoft Foundry`, `Semantic Kernel`, `M365 Blog`, `M365 & Copilot Dev`, `M365 Roadmap`, `Microsoft Research`, `Microsoft DevBlogs`, `VS Code Blog`, `Microsoft Security Blog`, cùng GitHub Releases của `AutoGen` / `MarkItDown`.
    - `use_cases`: `Microsoft Source · AI`, `Microsoft Customer Stories` (`site:microsoft.com/en/customers`), `Azure Architecture Center` (`site:learn.microsoft.com/en-us/azure/architecture`).
    - `ms_learn`: `MS Learn · What's New (Copilot/Foundry/Azure)`, `MS Learn · Cloud Adoption & Well-Architected` (`learn.microsoft.com/api/search/rss`), và `MS Learn · Tài liệu mới cập nhật`.
  - Thêm kiểm tra trạng thái `Azure` (`https://azure.status.microsoft/en-us/status/feed/`, 0 `<item>` = `operational`) vào dải đèn trạng thái đầu tab.
  - Tạo component gọn `MicrosoftTechPanel.tsx` hiển thị khi chọn `🪟 Microsoft`: gồm 4 nút lọc con (`Tất cả`, `🚀 Công nghệ mới`, `🏢 Use Case & Kiến trúc`, `📘 MS Learn`), nút làm mới và nút tra cứu nhanh sang `learn.microsoft.com/en-us/search/?terms=...` dựa trên từ khóa đang gõ.
