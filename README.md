# Dashboard Báo Cáo Nhập Xuất & Tồn Kho Thép (HTML / CSS / JS)

Phiên bản web độc lập được chuyển đổi từ Google Apps Script sang **HTML / CSS / JS thuần** để chạy cực mượt (không còn độ trễ iframe của Google Apps Script).

## Điểm tối ưu tốc độ so với bản Apps Script cũ
- **Mở lên là chạy ngay (< 100ms):** Dùng bộ nhớ đệm **IndexedDB** (`Stale-While-Revalidate`) + dữ liệu Snapshot thật đã xuất sẵn từ Google Sheet, đồng bộ ngầm với Google Sheet khi có mạng.
- **Lọc & tìm kiếm 60fps:** Gắn `debounce` cho toàn bộ ô tìm kiếm và **không còn hủy/khởi tạo lại Select2** mỗi lần gõ phím.
- **Phân trang mượt mà (200 dòng/lượt):** Bảng Nhật Ký (`4.881` dòng), Modal Tồn Kho và Modal Giao Dịch không còn đơ trình duyệt khi render hàng nghìn dòng một lúc, trong khi **Xuất Excel / PDF** vẫn xuất đầy đủ 100% dữ liệu đang lọc.
- **Tách module gọn gàng:** `index.html`, `css/styles.css`, `js/config.js`, `js/utils.js`, `js/api.js`, `js/charts.js`, `js/tables.js`, `js/panels.js`, `js/reports.js`, `js/app.js`.

## Cách chạy ngay trên máy
- Chỉ cần **nhấp đúp mở file `index.html`** bằng Chrome / Edge là chạy ngay với toàn bộ dữ liệu thật mới nhất đã xuất từ Google Sheet (không cần cài server).

## Cách kết nối đồng bộ trực tiếp (Live Read/Write) với Google Sheet
1. Mở dự án Apps Script của bạn, thay nội dung file `Code.gs` bằng file [`api-backend/Code.gs`](api-backend/Code.gs).
2. Bấm **Triển khai (Deploy) → Triển khai mới (New deployment) → Ứng dụng web (Web app)**:
   - Thực thi dưới tên: **Tôi (Me)**
   - Quyền truy cập: **Bất kỳ ai (Anyone)**
3. Copy đường link Web App (`https://script.google.com/macros/s/.../exec`).
4. Mở `index.html` → bấm nút **Dữ liệu Snapshot** ở góc dưới bên trái Sidebar → dán link vào ô **Apps Script Web App URL** → bấm **Lưu & Đồng Bộ Ngay** (hoặc dán thẳng vào `DEFAULT_API_URL` trong `js/config.js` nếu muốn triển khai lên GitHub Pages / Vercel / Cloudflare Pages cho cả team dùng chung).
