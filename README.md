# Lumina Translate Live 2.2.0

Tiện ích Manifest V3 cho Chrome và Edge. Mở `chrome://extensions` hoặc `edge://extensions`, bật chế độ nhà phát triển và chọn **Tải tiện ích đã giải nén** → thư mục **LuminaExtension** có manifest.json. Nếu đã dùng bản cũ trong cùng thư mục, chỉ cần bấm **Tải lại** trên thẻ Lumina rồi làm mới các tab. Dùng cùng thư mục giúp giữ cài đặt của bản đã tải.

## Dịch ngay trong tab PDF

1. Mở PDF bằng Chrome hoặc Edge như bình thường. Lumina hiển thị ngay trong tab đó và giữ địa chỉ gốc. Không cần chọn lại tệp. Khi cập nhật, trình duyệt có thể yêu cầu xác nhận thêm quyền đọc PDF qua HTTP, HTTPS hoặc URL tệp.
2. Để mở PDF trên máy, vào `chrome://extensions` hoặc `edge://extensions` → Lumina → **Chi tiết** và bật **Cho phép truy cập vào URL tệp**. Mở lại PDF sau khi đổi quyền.
3. Bôi đen chữ để dịch nhanh ngay khi LIVE đang tắt. Nhấn **Esc** để đóng. Tính năng này dùng chung tùy chọn bôi đen và danh sách chặn tự dịch của Lumina.
4. Bấm **Alt+L** hoặc **LIVE** để dịch các trang đang xem và trang gần đó. Bấm lần nữa để khôi phục bản gốc. Có thể chọn **Thay thế**, **Song ngữ** hoặc **Bản dịch**. Thay thế phủ bản dịch lên vùng chữ phù hợp. Với trang scan hoặc vùng chữ khó đặt vừa, hãy xem phần dịch dưới trang gốc hoặc chuyển sang song ngữ. Tệp gốc không bị sửa.
5. Chọn **Online** và ngôn ngữ đích hoặc **Offline · Anh → Việt**. Cài đặt chỉ dịch trên máy sẽ khóa lựa chọn PDF ở offline. Lumina chỉ đọc tài liệu khi mở, chưa tự gửi chữ đi dịch.
6. Nếu tài liệu là ảnh, chọn OCR Anh hoặc Việt đúng với ngôn ngữ bản scan rồi bật LIVE. Trang scan không có lớp chữ cần nhận dạng trước khi chọn chữ. Có thể bôi đen phần “Xem chữ nhận dạng được”. Với trang có cả ảnh và lớp chữ, chuyển sang song ngữ rồi chọn **Dùng OCR cho trang này**.
7. **Xuất bản dịch** → **Chuẩn bị bản in** sẽ dịch cả các trang chưa xem và mở tab xem trước. Bấm **In / Lưu PDF** rồi chọn **Lưu dưới dạng PDF**. Bản xuất chứa chữ dịch theo trang nguồn, không tái tạo toàn bộ hình ảnh hay bố cục gốc.
8. **Trình đọc gốc** trả lại giao diện của trình duyệt ngay trong tab đó. Nhấn Alt+L để mở lại Lumina. Muốn tắt việc tự mở, bỏ chọn **Tự mở Lumina trong tab PDF** trong cài đặt.

Lumina nhận diện tài liệu PDF mở ở cấp tab, không tự thay PDF nhúng, blob, trình xem riêng của website hay liên kết chỉ tải xuống. Nếu liên kết dùng một lần hoặc yêu cầu cookie đăng nhập, Lumina có thể không tải lại được. Hãy dùng trình đọc gốc hoặc mở bản đã tải xuống. Cần mật khẩu hợp lệ để mở tài liệu có mật khẩu.

Khi mở PDF, Lumina đọc tệp và nhận dạng chữ trên máy. Ở chế độ online, dịch trang, dịch vùng chọn và xuất bản dịch sẽ gửi văn bản cần dịch tới Google và có thể tới MyMemory nếu đã cho phép. Với tài liệu riêng tư, bật offline trước khi bôi đen hoặc bật LIVE. Ảnh scan kém rõ, công thức, tài liệu nhiều cột và bảng phức tạp có thể bị trích sai thứ tự. Luôn đối chiếu bản gốc.

## Cách dùng

- Nhấn **Alt+L**, bấm nút LIVE nổi hoặc bật dịch trong popup. Bấm lại để dừng và khôi phục phần văn bản Lumina đã thay. Có thể kéo hoặc ẩn nút nổi.
- Chọn **Thay thế** để dịch tại chỗ. Rê chuột lên phần văn bản đã dịch để xem bản gốc. Có thể tắt tính năng này trong cài đặt.
- Chọn **Song ngữ** để bổ sung bản dịch dưới đoạn gốc. Chế độ này ưu tiên đoạn văn, tiêu đề, ô bảng và danh sách, bỏ qua thanh điều hướng.
- Bật **Ngôn ngữ riêng cho trang này** rồi chọn ngôn ngữ. Tắt tùy chọn để trở về ngôn ngữ chung. Quy tắc được lưu theo tên máy chủ, ví dụ www.example.com và example.com là hai mục khác nhau.
- Nhấp chuột phải lên văn bản rồi chọn **Lumina • Dịch đoạn này**. Có thể chọn trước một phần đoạn văn. Tối đa 1.800 ký tự.
- Bôi đen để dịch nhanh, nghe phát âm hoặc sao chép. **Esc** đóng khung. Tính năng này chạy độc lập với LIVE.
- **Alt+T** dịch nội dung ô đang nhập sang ngôn ngữ trong cài đặt (tối đa 1.500 ký tự). Giữ con trỏ trong ô đến khi nhận kết quả. Nếu sửa nội dung khi đang chờ, Lumina bỏ kết quả cũ. **Ctrl+Z** áp dụng khi trình soạn thảo hỗ trợ hoàn tác gốc.
- Với YouTube, bật phụ đề gốc của trình phát và tùy chọn dịch phụ đề trong popup. Lumina dùng dòng chữ từ phụ đề, không nhận dạng âm thanh.
- Trang cài đặt hỗ trợ thuật ngữ riêng, trang luôn tự dịch và trang chặn tự dịch. Danh sách chặn ngăn dịch tự động, dịch khi bôi đen và phụ đề tự động. Vẫn có thể chủ động dùng menu chuột phải, Alt+T hoặc LIVE.

## Dịch online và dữ liệu

Mặc định dùng Google. Khi Google không phản hồi, Lumina thử lại một lần và có thể gửi văn bản qua tham số URL đến MyMemory nếu đã cho phép. Tắt MyMemory trong cài đặt nếu cần. Khi tính năng dịch được kích hoạt, văn bản có thể bao gồm tin nhắn hoặc nội dung đang soạn. Cân nhắc trước khi dịch dữ liệu riêng tư. Tính năng Đọc sử dụng giọng của trình duyệt hoặc hệ điều hành.

Cài đặt lưu trong chrome.storage.local. Bộ nhớ đệm của dịch vụ nền giữ tối đa 8.000 kết quả trong 30 phút, có thể mất sớm khi trình duyệt dừng dịch vụ. Lỗi không được lưu làm bản dịch. Khi mất mạng, mở lại popup để thử dịch lại hoặc chờ sự kiện kết nối lại.

## Chỉ dịch trên máy · Anh → Việt

1. Đặt **LuminaOffline.py** và **Start-Lumina-Offline.cmd** cạnh hai thư mục **LuminaTranslate** và **lumina_models** trong bộ Lumina trên Windows. Cần môi trường Python của LuminaTranslate trong .venv và mô hình en_vi đã cài. Kho mã nguồn này không kèm các thư mục này.
2. Chạy **Start-Lumina-Offline.cmd** và giữ cửa sổ mở khi dùng. Cầu nối chỉ nghe trên 127.0.0.1:18761. Bấm Ctrl+C để dừng.
3. Chọn đích **Tiếng Việt**, mở cài đặt và bật **Chỉ dịch trên máy**. Tất cả yêu cầu dịch mới chỉ dùng máy cục bộ, kể cả khi cầu nối không hoạt động. Để dịch Alt+T trong chế độ này, cũng đặt ngôn ngữ ô nhập thành Tiếng Việt.
4. Chế độ này dành cho trang tiếng Anh. Bộ lọc thận trọng bỏ qua văn bản có chữ ngoài ASCII, kể cả tên riêng có dấu. Câu ngôn ngữ khác chỉ gồm chữ Latin không dấu vẫn có thể bị nhận nhầm. Tắt chế độ này khi cần dịch đa ngôn ngữ.

## Giới hạn

Một số trang hệ thống, trình soạn thảo đặc biệt, nội dung trong canvas, ảnh và Shadow DOM đóng có thể không dịch được. Thứ tự từ quanh đường dẫn và định dạng có thể khác khi phải dịch từng phần. Mạng hoặc máy chủ chậm có thể khiến một số phụ đề ngắn bị bỏ qua.

Mã Lumina dùng giấy phép [MIT](LICENSE). Các thành phần bên thứ ba được liệt kê trong [THIRD_PARTY.md](LuminaExtension/THIRD_PARTY.md).
