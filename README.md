# Lumina Translate Live

Tiện ích mở rộng **Manifest V3** cho Microsoft Edge & Google Chrome giúp dịch trực tiếp trang web theo thời gian thực — **100% miễn phí**, không cần API key, không theo dõi người dùng, không nhấp nháy bố cục.

## Tính năng chính

- **Dịch trực tiếp trong DOM (`Alt+L`):** Dịch khi cuộn bằng `IntersectionObserver`, giữ nguyên định dạng in đậm/link/code (`[[i]]...[[/i]]`, bảo vệ thẻ `<code>`).
- **2 chế độ hiển thị:** **Thay thế** (gọn như Google Translate) và **Song ngữ** (xem song song bản gốc & bản dịch).
- **Bôi đen để dịch nhanh:** Quét chọn chữ ở bất kỳ trang nào (kể cả khi chưa bật `LIVE`) để hiện khung dịch gọn có nút **Đọc (TTS)** và **Sao chép**.
- **Dịch ngay trong ô nhập liệu (`Alt+T`):** Gõ tiếng Việt vào ô chat/bình luận (Zalo, Slack, Discord, GitHub...) rồi nhấn **`Alt+T`** để tự dịch sang ngôn ngữ đã chọn ngay tại chỗ.
- **Nút `LIVE` nổi kéo thả:** Mặc định ở giữa mép phải màn hình, kéo thả tự do hoặc ẩn gọn trong popup.
- **Quản lý danh sách thông minh (Options Page):**
  - **Luôn dịch (`alwaysSites`):** Tự dịch các trang đã ghim (bỏ qua cả `<html lang="vi">` để dùng tốt với app chat như Zalo).
  - **Không bao giờ dịch (`neverSites`):** Chặn tự dịch trên các trang không muốn đụng tới.
  - **Từ điển thuật ngữ riêng (`customGlossary`):** Giữ nguyên tên dự án, thương hiệu, từ chuyên ngành.
- **Chữ tiếng Việt sắc nét:** Chuẩn hóa Unicode **NFC** và áp font `Segoe UI` cho văn bản đã dịch để không bị lỗi dấu lệch trên webfont ngoại.
- **Miễn phí & riêng tư:** Lưu toàn bộ cài đặt cục bộ bằng `chrome.storage.local`, cache tối đa 8.000 câu trong RAM service worker.

## Cách cài đặt (Developer Mode)

1. Mở `edge://extensions` (Edge) hoặc `chrome://extensions` (Chrome).
2. Bật **Developer mode** (Chế độ nhà phát triển).
3. Bấm **Load unpacked** (Tải tiện ích đã giải nén) và chọn thư mục `LuminaExtension`.
4. Nhấn **F5** các tab đang mở để bắt đầu sử dụng.

## Phím tắt

- **`Alt+L`**: Bật / Tắt dịch trực tiếp trên tab hiện tại.
- **`Alt+T`**: Dịch nội dung đang gõ trong ô nhập liệu (`input` / `textarea` / `contenteditable`).
- **`Esc`**: Đóng khung bôi đen dịch nhanh.

## Giấy phép

Phát hành theo giấy phép [MIT](LICENSE).
