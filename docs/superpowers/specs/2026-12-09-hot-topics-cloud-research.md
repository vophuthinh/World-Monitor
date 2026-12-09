# Nghiên cứu Nâng cấp "Chủ đề nóng hôm nay" (`KeywordCloudSection` & `shared/keyword-cloud.ts`)

**Ngày nghiên cứu:** 09/12/2026  
**Đối tượng khảo sát:** `client/src/components/right-panel/KeywordCloudSection.tsx`, `client/src/components/right-panel/LiveIntelTab.tsx`, `shared/keyword-cloud.ts`, `shared/search.ts`, `server/collectors/news/dedup.ts`, `shared/intelligence.ts`, cùng dữ liệu thực tế trong `.cache/{rss-news,tech-cyber,policy-legal,google-trends}.json`.

---

## 1. Giải phẫu Nguyên nhân Gốc rễ từ Ảnh chụp Giao diện Thực tế

Đối chiếu trực tiếp mã nguồn với dữ liệu đang chạy trên cổng `127.0.0.1:8787` giải thích chính xác 100% các bất thường trên giao diện (`Trung 13` đứng cạnh `Trung Quốc 6`, `Vương quốc` bị cụt chữ `Anh`, các từ chung chung `Càng tăng`, `Trực tuyến`, `Thủ tục`, `Chế độ`, `Dự báo`, `Nhân viên` lọt lên top):

### 1.1. Hiện tượng `Trung 13` đứng cạnh `Trung Quốc 6` (Lỗi kép 3 tầng)
1. **Tầng 1 — Nhầm âm tiết thanh ngang tiếng Việt là danh từ riêng tiếng Anh (`shared/keyword-cloud.ts:194, 222-227`):**
   - Nhánh bắt tên thương hiệu nước ngoài (`Nvidia`, `Claude`, `Windows`) dùng `isAsciiLetters(raw)` (`/^[A-Za-z]+(?:-[A-Za-z]+)*$/`) kết hợp `isUpper(raw[0])`.
   - Mọi âm tiết tiếng Việt **không mang dấu phụ và thanh ngang** (`Trung`, `Quang`, `Thanh`, `Binh`, `Ninh`, `Long`, `Son`, `Chau`, `Dong`, `Anh`, `Nam`) đều thỏa `isAsciiLetters === true`. Khi đứng đầu cụm (`Trung Quốc`, `Trung Đông`, `Trung tâm...`), `"Trung"` bị trích xuất thành một từ đơn độc lập `{ key: 'trung', form: 'Trung' }`.
2. **Tầng 2 — Bộ lọc gộp cụm con chỉ so với *từng* cụm cha đơn lẻ (`shared/keyword-cloud.ts:318-323`):**
   - Điều kiện loại từ con hiện tại là: tồn tại **một** cụm dài hơn `u` sao cho `u.docs >= t.docs * 0.8`.
   - Trong dữ liệu thực tế, `"trung"` xuất hiện trong **10** bài (`7` bài `"Trung Quốc"` + `2` bài `"Trung Đông"` + `1` bài `"Trung tâm sự kiện Azure"`). Vì `7 < 10 * 0.8` (`7 < 8.0`), không có cụm đơn lẻ nào đạt ngưỡng 80%, nên cả `"Trung"` lẫn `"Trung Quốc"` đều sống sót. (Lỗi tương tự làm cả `"Tên lửa"` lẫn `"Tên lửa đạn đạo"` cùng xuất hiện).
3. **Tầng 3 — Bước đếm lại xóa sạch dấu tiếng Việt (`shared/keyword-cloud.ts:371`, `shared/search.ts:5-34`):**
   - `resolveCloudWords` đếm lại số bài khớp với `"Trung"` bằng `createSearchMatcher("Trung", { wholeWord: true })`.
   - `createSearchMatcher` gọi `foldSearchText()` xóa toàn bộ dấu thanh và dấu mũ tiếng Việt (`ư/ơ/ô` -> `u/o`, bỏ 5 dấu thanh) và không phân biệt hoa/thường.
   - Kết quả: `"Trung"` đếm gộp luôn **`"trừng"`** (*"trừng phạt mới của Mỹ"* — Al Jazeera), **`"trưng"`** (*"khu trưng bày ngoài trời"* × 2 — VietnamPlus, VnExpress), **`"trúng"`** (*"Eo biển Hormuz bị trúng mìn hải quân"*), và `"trung"` viết thường (*"trung tâm dữ liệu"*), thổi phồng số đếm từ `10` lên **`13`** (vượt cả `"Trung Quốc 6"`).

### 1.2. Hiện tượng `Vương quốc` bị cắt cụt mất chữ `Anh` (`shared/keyword-cloud.ts:52, 217, 232`)
- Danh sách từ dừng `VI_STOP` (`line 52-53`) chứa `'anh'` (đại từ nhân xưng) cùng hơn 25 âm tiết tên riêng phổ biến không dấu (`nam`, `lan`, `minh`, `thanh`, `gia`, `dai`, `hoang`, `tran`, `nguyen`, `duc`, `hai`, `hung`, `quang`, `phong`...).
- Hàm `isStop` kiểm tra `VI_STOP.has(t.toLowerCase())` không phân biệt chữ hoa đầu từ. Khi quét đến `"Vương quốc Anh"`, vòng lặp n-gram tạo ra `"Vương quốc"` (`n = 2`), nhưng đến `n = 3` gặp `'Anh'` -> `words.some(isStop) === true` -> `break` cắt đứt cụm ngay trước chữ `Anh`.
- **Tác dụng phụ dây chuyền:** Cùng cơ chế này đang làm gãy `"Thái Lan"`, `"Phần Lan"`, `"Hà Lan"`, `"Ba Lan"` (do `'lan'`), `"TP. Hồ Chí Minh"` -> `"Hồ Chí"` (do `'minh'`), `"Đông Nam Á"` / `"Nam Phi"` (do `'nam'`), `"Gia Lai"` (do `'gia'`), `"Thanh Hóa"` (do `'thanh'`), và tách `".NET"` / `"ASP.NET"` thành `"NET"` (do cắt mệnh đề tại dấu chấm `.` ở `line 215`). Đồng thời `line 236` (`capitalize(key)`) biến `"eo biển Hormuz"` thành `"Eo biển hormuz"` (mất chữ hoa của `Hormuz`).

### 1.3. Vì sao các từ chung chung (`Càng tăng`, `Bối cảnh`, `Trực tuyến`, `Thủ tục`, `Chế độ`, `Dự báo`, `Nhân viên`, `Cải cách`) lọt lên bảng?
1. **Nhận không chọn lọc mọi cặp 2–4 âm tiết tiếng Việt có dấu (`shared/keyword-cloud.ts:236`):**
   - Trong khi tiếng Anh bắt buộc viết hoa chữ cái đầu tất cả các từ (`allNamed`: `"Federal Reserve"`), nhánh tiếng Việt `else if (isVi && VI_TONE_RE.test(key))` chấp nhận **mọi** chuỗi 2–4 âm tiết liên tiếp không nằm trong `VI_STOP`, bất kể đó là động từ (`dự báo`, `cải cách`), tính từ (`trực tuyến`), hay danh từ chung (`thủ tục`, `nhân viên`, `chế độ`). Cách chặn bằng danh sách đen `STOP_PHRASES` (122 cụm tại `lines 68-191`) luôn chạy sau thực tế vì vốn từ báo chí là vô hạn.
2. **Mảnh vỡ từ văn phong dịch máy Google GTX (`LiveIntelTab.tsx:240-241` + `server/lib/translator.ts`):**
   - `LiveIntelTab.tsx` truyền `n.titleVi || n.title` vào `buildKeywordCloud`, bỏ qua tiêu đề tiếng Anh gốc `n.title` của ~70–85% nguồn báo quốc tế.
   - Google GTX thường dịch `"growing ..."` thành `"... ngày càng tăng"` và `"amid ..."` thành `"... trong bối cảnh ..."`. Khi `VI_STOP` cắt mất chữ `'ngày'` và `'trong'`, phần đuôi còn lại trở thành cụm 2 âm tiết hợp lệ **`"Càng tăng"`** và **`"Bối cảnh"`** xuất hiện trên hàng loạt hãng thông tấn khác nhau.
3. **Lệch pha hoàn toàn ở mẫu số tần suất nền 14 ngày (`hasBaseline` — `shared/keyword-cloud.ts:294-296`):**
   - Kiểm tra thực tế `.cache` và RAM:
     - `news` (`rss-news` + `news-stream`): `140` bài `< 24h`, **`0` bài** trong khoảng `24h..14d` (do bộ thu thập tin tức chỉ giữ tối đa 140–200 bài mới nhất trong ngày).
     - `tech-cyber`: `137` bài `< 24h`, **`189` bài** trong `24h..14d`.
     - `policy-legal`: `47` bài `< 24h`, **`112` bài** trong `24h..14d`.
   - Tổng `baselineDocs = 301 >= MIN_BASELINE_DOCS (50)` nên `hasBaseline = true`. Nhưng vì tập nền **không có một bài báo thời sự (`news`) nào**, mọi cụm từ thời sự thông thường không xuất hiện trong tài liệu Microsoft Learn hay Nghị định pháp luật đều có `baseline = 0` -> nhận hệ số nhân kịch trần `MAX_LIFT = 3x`! Ngược lại, từ khóa công nghệ và chính sách bị phạt nặng vì tự so với chính lịch sử của chúng.

### 1.4. Lỗi điều hướng chéo tab khi bấm chip `Chính sách` (`Chế độ`) và ẩn số đếm
- **Nhảy sai tab (`LiveIntelTab.tsx:242, 253, 256-262`, `shared/keyword-cloud.ts:32-34, 360-383`):** `buildKeywordCloud` nạp cả `policyItems` nên gán `"Chế độ"` nhãn màu cam `kind: 'policy'` (4 thông tư chế độ quân nhân/giáo viên). Nhưng `resolveCloudWords` chỉ đối chiếu trên `news` và `tech` (`target: 'news' | 'tech'`, bỏ qua `policyItems`). Các chủ đề chính sách thật sự bị loại sạch (`found.length < 2`), riêng `"Chế độ"` vô tình sống sót nhờ trùng chữ với 2 bài công nghệ (*"Chế độ AI"*, *"Chế độ tối"*), giữ chấm màu cam `Chính sách` nhưng khi bấm lại nhảy sang tab **`AI & ML`**!
- **Mâu thuẫn chú thích số bài (`KeywordCloudSection.tsx:53, 71`):** Dòng chú thích ghi `Số = bài viết`, nhưng code chỉ render `{tier < 2 && <span>{w.docs}</span>}` (ẩn số đếm của toàn bộ 14 chip từ hạng 11–24, khiến người dùng thấy `Hàn Quốc`, `Vũ khí` không có số).

---

## 2. Cơ sở Lý thuyết & Hạ tầng Sẵn có trong World Monitor

### 2.1. Các thuật toán chuẩn trong Khai phá Chủ đề Báo chí Đa nguồn
1. **`C-Value / NC-Value` (Frantzi, Ananiadou & Mima, *International Journal on Digital Libraries*, 2000):**
   - Giải bài toán *nested terms* (từ con nằm trong cụm từ dài) bằng cách trừ đi **tổng** số lần xuất hiện trong tất cả các cụm cha $T_a$:
     $$\text{C-Value}(a) = \log_2(|a| + c) \cdot \left( f(a) - \frac{1}{|T_a|} \sum_{b \in T_a} f(b) \right)$$
   - Nếu áp dụng tần suất độc lập $f_{\text{indep}}(a) = f(a) - \sum_{b \supset a} f_{\text{excl}}(b)$, `"Trung"` (`10 - (7 + 2 + 1) = 0`) tự động triệt tiêu mà không cần hạ ngưỡng heuristic 80%.
2. **Kiểm định Tỷ số Hợp lý Logarit `Dunning G²` (Ted Dunning, *Computational Linguistics*, 1993) & `Kleinberg Burst`:**
   - Đo độ bùng phát thực sự của một cụm từ ở cửa sổ ngắn (ví dụ **6 giờ gần nhất** so với **18–72 giờ trước đó trong cùng miền dữ liệu**), ổn định với cỡ mẫu nhỏ hơn nhiều so với phép chia tỷ lệ thô `liftOf`.
3. **Phân cụm Sự kiện & Tốc độ Thực thể (`Story Clustering & Entity Velocity` — kiến trúc Google News / Techmeme):**
   - Thay vì đếm rời từng mảnh n-gram (*word cloud*), các bàn tin tình báo hiện đại nhóm các bài viết cùng nói về một sự kiện, tính **tốc độ lan truyền theo số tòa soạn gốc độc lập** ($\text{Outlets} \times \text{Recency Velocity}$), và gắn nhãn bằng `[Thực thể trung tâm] · [Khía cạnh sự kiện]`.
4. **Lưu ý thực nghiệm về `Intl.Segmenter('vi')` trên V8/Node.js v26:**
   - Đã kiểm chứng trực tiếp bằng `node -e`: ICU của V8 hiện tách tiếng Việt theo **từng âm tiết rời** (`["Vương", "quốc", "Anh"]`), không gộp từ ghép như `VnCoreNLP`/`RDRSegmenter` (vốn cần JVM/Python). Do đó với kiến trúc TypeScript gọn nhẹ một lệnh `npm run dev`, hướng kết hợp **Kênh thực thể tiếng Anh gốc + Từ điển thực thể/từ ghép chuẩn hóa + Quy tắc viết hoa có ngữ cảnh tiếng Việt** vượt trội cả về tốc độ (`< 2ms`), độ chính xác lẫn `0 KB` phụ thuộc ngoài.

### 2.2. Tài nguyên có sẵn trong `worldmonitor` chưa được `keyword-cloud.ts` tận dụng
- `clusterSameEvent` & `extractOutletRootName` (`server/collectors/news/dedup.ts:222, 399`): Đã có sẵn bộ gom cụm sự kiện theo trọng số IDF + kiểm tra xung đột số hiệu + chuẩn hóa tên gốc tòa soạn (`CafeF *` -> `CafeF`).
- Hệ thống từ điển thực thể song ngữ phong phú: `GEO_GAZETTEER` (`server/collectors/news/feeds.ts:10` — 35 điểm nóng địa chính trị), `COUNTRY_RISK_SEEDS` & `WATCHED_SPIKE_ENTITIES` (`shared/intelligence.ts:169, 493`), `MISP_GALAXY_PROFILES` (`shared/registries/misp-galaxy-profiles.ts` — ~40 nhóm APT/Ransomware), `MITRE_TECHNIQUE_RULES`, và mã văn bản pháp luật `docCode` / `pillarResolution` (`server/collectors/vietnam-policy-legal.ts`).
- Cặp dữ liệu song ngữ `{ title, titleVi }` trên mọi `NewsItem` và `TechCyberItem`: `title` giữ nguyên cấu trúc danh từ riêng tiếng Anh sạch trước khi qua dịch máy GTX.
- Trên cùng tab `LiveIntelTab.tsx` hiện đang có cả `KeywordCloudSection` (mục `0a`, dòng 354) và `TrendingSpikesSection` (mục `5`, dòng 426) cùng đếm từ khóa/CVE nổi bật nhưng dùng hai thuật toán rời nhau.

---

## 3. Ba Phương án Triển khai Tốt hơn & So sánh Đánh đổi

### Phương án A — Nâng cấp Thuật toán `Entity & C-Value Keyphrase v2` (Giữ giao diện chip gọn, sửa triệt để chất lượng từ khóa)
- **Cơ chế:**
  1. **Trích xuất song ngữ hai kênh (Dual-Title Entity Extraction):** Với bài có `title` tiếng Anh gốc + `titleVi`, ưu tiên bắt thực thể viết hoa/chuyên ngành từ `title` gốc và ánh xạ sang tên tiếng Việt chuẩn (`China` -> `Trung Quốc`, `UK` -> `Vương quốc Anh`, `Strait of Hormuz` -> `Eo biển Hormuz`, giữ nguyên `Nvidia`, `OpenAI`, `ASP.NET`, `CVE-...`), loại bỏ hoàn toàn rác văn phong dịch máy (`Càng tăng`, `Bối cảnh`).
  2. **Siết điều kiện cụm tiếng Việt:** Chỉ nhận (a) Thực thể viết hoa đúng quy tắc (không cho `VI_STOP` cắt chữ `'Anh'`, `'Lan'`, `'Nam'`, `'Minh'` khi viết hoa!), (b) Thuật ngữ/danh từ chủ đề nằm trong cấu trúc danh ngữ hợp lệ (loại động từ/tính từ/danh từ trỗng như `trực tuyến`, `dự báo`, `thủ tục`, `chế độ`, `nhân viên`), và chặn toàn bộ âm tiết thanh ngang tiếng Việt (`Trung`, `Thanh`, `Quang`...) khỏi nhánh unigram ASCII.
  3. **Khử từ con bằng tổng tần suất độc lập `C-Value`:** Loại mọi từ đơn/cụm ngắn có $f_{\text{indep}} = f(t) - \sum_{u \supset t} f(u) < 2$, xóa sạch cặp trùng `Trung 13` / `Trung Quốc 6` và `Tên lửa` / `Tên lửa đạn đạo`.
  4. **Khớp chính xác dấu tiếng Việt khi recount + Chuẩn hóa gốc tòa soạn (`extractOutletRootName`) + Tách baseline theo từng miền (`news` / `tech` / `policy`).**
  5. **Đích bấm đủ 3 tab (`news` | `tech` | `policy`) + Hiện số đếm trên mọi chip.**
- **Ưu điểm:** `0ms` độ trễ mạng, `$0` chi phí, chạy thuần TypeScript trong `shared/`, test đơn vị 100% tất định, sửa dứt điểm mọi lỗi trên ảnh chụp.
- **Hạn chế:** Mỗi chip vẫn là một thực thể/chủ đề đơn lẻ (`Ukraine 7`, `Eo biển Hormuz 5`) chứ chưa ghép sẵn ngữ cảnh sự kiện (*chuyện gì đang xảy ra với Ukraine*).

### Phương án B — `Story-Cluster & Velocity Topics` (Kiểu Google News / Techmeme — Gom theo Sự kiện nóng + Tốc độ bùng phát)
- **Cơ chế:**
  1. Đưa các bài báo 24h của từng miền (`news`, `tech`, `policy`) qua bộ phân cụm sự kiện IDF (`clusterSameEvent` từ `dedup.ts` hoặc bộ gom nhẹ dùng chung trong `shared/`).
  2. Mỗi cụm sự kiện có từ `>= 2` tòa soạn gốc độc lập được tự động sinh **nhãn chủ đề có ngữ cảnh** dạng `[Thực thể chính] · [Từ khóa sự kiện IDF cao nhất]` (ví dụ: `Ukraine · Tên lửa tầm xa`, `Eo biển Hormuz · Trúng mìn`, `Trung Quốc · Thuế quan chip`, `Nghị định 409 · Sĩ quan dự bị`, hoặc `CVE-2026-xxxx` cho lỗ hổng).
  3. Xếp hạng theo **Điểm Động lượng (Velocity Score)**: kết hợp số tòa soạn gốc + hệ số bùng phát trong **3–6 giờ gần nhất** (gắn nhãn `🔥` hoặc mũi tên tăng tốc cho chủ đề vừa nổ).
  4. Rê chuột (hover) hiện tooltip tiêu đề bài báo tiêu biểu của cụm; bấm vào mở thẳng danh sách các bài của đúng sự kiện đó trên tab tương ứng (`Tin tức`, `AI & ML`, hoặc `Chính sách`), đồng thời có thể hợp nhất luôn `TrendingSpikesSection` đang bị trùng vai trò ở dưới `LiveIntelTab`.
- **Ưu điểm:** Giá trị thông tin cao gấp nhiều lần word cloud truyền thống — nhìn lướt 3 giây hiểu ngay **sự kiện nào** đang nóng chứ không phải đoán từ các từ đơn rời rạc; `$0` chi phí API.
- **Hạn chế:** Thuật toán ghép nhãn `[Thực thể] · [Sự kiện]` cần viết khéo (và fallback về tên thực thể đơn của Phương án A khi các bài cùng nhắc một thực thể như `Nvidia` ở nhiều tin nhỏ khác nhau).

### Phương án C — Phân cụm Sự kiện Backend + Đặt nhãn bằng Groq LPU (`openai/gpt-oss-20b`)
- **Cơ chế:** Định kỳ 15–30 phút tại server, gom top 10–15 cụm bài đa nguồn và nhờ LLM đặt nhãn 3–6 từ tiếng Việt tự nhiên như biên tập viên, lưu `.cache/hot-topics.json`, fallback về Phương án A+B khi không có `GROQ_API_KEY`.
- **Ưu điểm:** Nhãn đọc mượt tự nhiên nhất.
- **Hạn chế:** Chia sẻ hạn mức Groq Free với `AI Sitrep` và bộ lọc tin `news-relevance`; phụ thuộc chu kỳ 15–30 phút thay vì cập nhật tức thì trên client; khi click phải truyền danh sách ID bài hoặc từ khóa neo riêng vì nhãn do AI viết lại có thể không khớp nguyên văn chuỗi tìm kiếm.

---

## 4. Khuyến nghị Triển khai (Sweet Spot)

| Hạng | Phương án đề xuất | Độ phức tạp | Lý do khuyến nghị |
| :--- | :--- | :---: | :--- |
| **Khuyên dùng số 1** | **Kết hợp Phương án A + B (Hybrid Entity-Cluster Pulse thuần TypeScript)** | Trung bình (~1–2 module trong `shared/` + cập nhật `KeywordCloudSection` & jump `PolicyLegalTab`) | Giữ nguyên triết lý **miễn phí 100%, không cần API key, tức thì `< 3ms`**: dùng bộ trích xuất thực thể song ngữ & `C-Value` của **Phương án A** để tuyệt đối sạch rác từ vựng, sau đó nếu các bài cùng hội tụ vào một sự kiện thì hiển thị nhãn sự kiện + huy hiệu tốc độ bùng phát của **Phương án B** (còn nếu nhiều tin rời cùng nhắc `Nvidia` thì hiển thị chip thực thể `Nvidia`). Sửa luôn lỗi click chip `Chính sách` và hiển thị đầy đủ số nguồn/bài. |
| **Lựa chọn gọn nhanh** | **Phương án A độc lập (`Entity & C-Value Keyphrase v2`)** | Thấp – Trung bình | Phù hợp nếu muốn giữ nguyên 100% kiểu dáng các chip từ khóa ngắn như hiện tại nhưng loại bỏ hoàn toàn lỗi `Trung 13` / `Trung Quốc 6`, `Vương quốc`, `Càng tăng`, `Trực tuyến`, `Chế độ` nhảy sai tab. |
| **Tùy chọn mở rộng sau** | **Phương án C (Bổ sung lớp làm mượt nhãn bằng Groq LPU)** | Trung bình | Chỉ nên gắn thêm sau khi nền tảng tất định A+B đã chạy chuẩn làm lớp dữ liệu gốc và fallback. |
