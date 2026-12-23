# Hệ thống Quản lý Lớp học thêm môn Toán (Lớp 6 - Lớp 9)

Ứng dụng web Full-stack tối giản, ưu tiên trải nghiệm di động (mobile-first), hỗ trợ giáo viên và học sinh đồng bộ dữ liệu theo thời gian thực trên cả máy tính lẫn điện thoại.

## 1. Cấu trúc thư mục dự án

```text
quan-ly-lop-toan/
├── backend/
│   ├── config/
│   │   ├── cloudinary.js         # Tích hợp lưu trữ bền vững Cloudinary (Ảnh & Word)
│   │   └── db.js                 # Kết nối MySQL / Aiven MySQL (SSL, UTC+7)
│   ├── middleware/
│   │   ├── auth.js               # Xác thực JWT, phân quyền admin / student
│   │   └── upload.js             # Kiểm tra định dạng và giới hạn dung lượng tệp
│   ├── routes/
│   │   ├── attendanceAdminRoutes.js # Lịch dạy, điểm danh ảnh, thống kê chu kỳ 12 buổi
│   │   ├── authRoutes.js            # Đăng nhập 6 số, đổi mật mã
│   │   ├── homeworkAdminRoutes.js   # Giao BTVN, lọc và chấm bài nộp
│   │   ├── materialRoutes.js        # Kho tài liệu Lớp 6-9, tải tệp giữ đúng phần mở rộng
│   │   ├── studentAdminRoutes.js    # Thêm/Sửa/Xóa học sinh, lịch học, điểm thử, reset PIN
│   │   └── studentPortalRoutes.js   # Cổng thông tin cá nhân của học sinh
│   ├── scripts/
│   │   ├── initDb.js             # Khởi tạo bảng MySQL từ schema.sql
│   │   └── seedAdmin.js          # Tạo hoặc đặt lại tài khoản Admin 6 số đầu tiên
│   ├── sql/
│   │   └── schema.sql            # Lược đồ CSDL chuẩn Aiven MySQL (có PRIMARY KEY rõ ràng)
│   ├── utils/
│   │   ├── bootstrap.js          # Tự động kiểm tra bảng & tạo Admin lần đầu khi khởi động
│   │   └── time.js               # Chuẩn hóa thời gian theo múi giờ Việt Nam (UTC+7)
│   └── server.js                 # Máy chủ Express + cấu hình CORS
├── frontend/
│   ├── css/
│   │   └── styles.css            # Giao diện Mobile-first, nút bấm tối thiểu 44px
│   ├── js/
│   │   ├── admin.js              # Nghiệp vụ trang Giáo viên
│   │   ├── common.js             # Xác thực, API client, hộp thoại, phóng to ảnh
│   │   ├── config.js             # Cấu hình địa chỉ API (Localhost / Render)
│   │   ├── imageCompressor.js    # Nén ảnh bằng HTML5 Canvas (tối đa 1280px, chất lượng 0.78)
│   │   ├── login.js              # Xử lý đăng nhập mật mã 6 chữ số
│   │   └── student.js            # Nghiệp vụ trang Học sinh
│   ├── admin.html                # Không gian quản lý của Giáo viên
│   ├── index.html                # Trang Đăng nhập
│   └── student.html              # Không gian học tập của Học sinh
├── .env.example
├── .gitignore
└── package.json
```

---

## 2. Chuẩn bị dịch vụ Cloudinary và Aiven MySQL

### 2.1. Tạo kho lưu trữ tệp trên Cloudinary
1. Đăng ký hoặc đăng nhập tại `https://cloudinary.com`.
2. Mở bảng điều khiển (Dashboard / Programmable Media) và sao chép 3 thông số:
   - `Cloud Name`
   - `API Key`
   - `API Secret`
3. Lưu ý để tải và xuất tệp Word (`.doc`, `.docx`): Vào mục **Settings -> Security** trên Cloudinary, kiểm tra mục **PDF and ZIP files delivery** (hoặc Raw files) không bị khóa chặn truy cập công khai.

### 2.2. Tạo cơ sở dữ liệu Aiven MySQL miễn phí
1. Đăng nhập tại `https://console.aiven.io`.
2. Bấm **Create service** -> Chọn **MySQL** -> Chọn gói **Free** -> Đặt tên dịch vụ và bấm khởi tạo.
3. Sau khi trạng thái chuyển sang **Running**, mở tab **Overview** để lấy các thông số kết nối:
   - `Service URI` (hoặc lấy riêng từng trường `Host`, `Port`, `User`, `Password`, `Database Name` mặc định là `defaultdb`).

---

## 3. Hướng dẫn chạy thử trên máy tính bằng VS Code

### Bước 1: Mở thư mục dự án và cài đặt thư viện
1. Mở **VS Code**, chọn **File -> Open Folder...** và trỏ tới thư mục dự án.
2. Mở Terminal trong VS Code (`Ctrl + ~`) và chạy lệnh:
   ```bash
   npm install
   ```

### Bước 2: Tạo tệp cấu hình `.env`
1. Nhân bản tệp `.env.example` thành tệp mới tên là `.env` ngay tại thư mục gốc dự án.
2. Điền thông tin MySQL (có thể dùng ngay Aiven MySQL hoặc XAMPP/MySQL trên máy cá nhan) và Cloudinary vào `.env`:
   ```env
   PORT=3000
   NODE_ENV=development
   JWT_SECRET=chuoi_bi_mat_ngau_nhien_dai_it_nhat_32_ky_tu
   JWT_EXPIRES_IN=7d
   CORS_ORIGINS=http://localhost:3000,http://localhost:5500,http://127.0.0.1:5500

   DB_HOST=mysql-xxxx.aivencloud.com
   DB_PORT=25060
   DB_USER=avnadmin
   DB_PASSWORD=mat_khau_cua_ban
   DB_NAME=defaultdb
   DB_SSL=true

   CLOUDINARY_CLOUD_NAME=ten_cloud
   CLOUDINARY_API_KEY=api_key
   CLOUDINARY_API_SECRET=api_secret
   CLOUDINARY_ROOT_FOLDER=quan_ly_lop_toan

   ADMIN_INIT_USERNAME=giaovien
   ADMIN_INIT_PIN=123456
   ```
   *(Nếu dùng MySQL cài cục bộ trên máy không bật SSL, đặt `DB_SSL=false` và `DB_PORT=3306`).*

### Bước 3: Khởi tạo bảng và tạo tài khoản Admin 6 số đầu tiên
Chạy lệnh sau trên Terminal của VS Code:
```bash
npm run seed-admin
```
- Lệnh này tự động tạo toàn bộ các bảng MySQL từ `backend/sql/schema.sql` và tạo tài khoản Admin theo `ADMIN_INIT_USERNAME` / `ADMIN_INIT_PIN` trong `.env`.
- Bạn cũng có thể truyền trực tiếp tên đăng nhập và mật mã 6 chữ số tùy ý qua dòng lệnh:
  ```bash
  node backend/scripts/seedAdmin.js thaytoan 686868
  ```

### Bước 4: Khởi chạy ứng dụng
Chạy lệnh:
```bash
npm run dev
```
- Mở trình duyệt truy cập trực tiếp tại: `http://localhost:3000`
- Hoặc nếu bạn dùng tiện ích **Live Server** trên VS Code mở tệp `frontend/index.html` ở cổng `5500` (`http://127.0.0.1:5500/frontend/index.html`), tệp `frontend/js/config.js` sẽ tự động nhận diện và kết nối sang API `http://localhost:3000/api`.
- Để kiểm tra giao diện điện thoại ngay trên máy tính: Bấm `F12` trên Chrome/Edge -> Bật chế độ mô phỏng thiết bị di động (`Ctrl + Shift + M`), chọn kích thước iPhone hoặc Android.

---

## 4. Hướng dẫn kiểm tra các luồng chức năng chính

1. **Đăng nhập Giáo viên & Đổi mật mã 6 số**:
   - Đăng nhập bằng tài khoản Admin vừa tạo (ví dụ `giaovien` / `123456`).
   - Thử nhập sai định dạng (5 số hoặc có chữ cái): hệ thống chặn ngay ở cả giao diện lẫn máy chủ theo biểu thức `/^\d{6}$/`.
2. **Thêm học sinh mới**:
   - Vào mục **Học sinh** -> Bấm **Thêm học sinh mới**.
   - Nhập họ tên, chọn khối lớp (6-9), trường, SĐT phụ huynh, SĐT học sinh, thêm các buổi học cố định trong tuần, thêm điểm kiểm tra thử và cấp tài khoản + mật mã 6 số (ví dụ `hocsinh1` / `111111`).
3. **Lịch dạy trực quan & Điểm danh bằng ảnh minh chứng**:
   - Chuyển sang mục **Lịch dạy & Điểm danh**: Kiểm tra chế độ **Xem theo Tuần** và **Xem theo Tháng** (thu nhỏ màn hình dưới 768px sẽ thấy lịch tự chuyển sang thẻ danh sách dọc theo từng ngày).
   - Bấm trực tiếp vào ca học của học sinh trên lịch -> Chọn hoặc chụp ảnh -> Ảnh được nén qua Canvas (tối đa 1280px) và tải lên Cloudinary, ghi nhận giờ Việt Nam (UTC+7).
   - Bấm lại vào ca học vừa điểm danh để phóng to ảnh, sửa giờ điểm danh bù hoặc sửa ghi chú.
4. **Chu kỳ 12 buổi & Thu học phí**:
   - Mở mục **Chu kỳ 12 buổi & Học phí**: Quan sát thanh tiến độ `1/12 buổi`. Khi học sinh đạt từ `12/12 buổi` trở lên, thẻ học sinh tự động chuyển viền đỏ nổi bật và ghim lên đầu danh sách kèm nhãn **CẦN THU HỌC PHÍ**.
   - Bấm **Xem chi tiết từng buổi** để đối chiếu ngày giờ và ảnh minh chứng.
   - Bấm **Xác nhận đã thu học phí - Bắt đầu chu kỳ mới**: Toàn bộ buổi học vừa qua được đóng gói vào lịch sử chu kỳ cũ, bộ đếm hiện tại quay về `0/12`.
5. **Giao BTVN, Học sinh nộp bài & Giáo viên chấm nhận xét**:
   - Ở tài khoản Giáo viên -> Mục **Bài tập về nhà** -> **Giao BTVN mới** (kèm hạn nộp UTC+7 và ảnh đề bài).
   - Mở tab ẩn danh (hoặc điện thoại), đăng nhập bằng tài khoản Học sinh (`hocsinh1` / `111111`):
     - Xem tiến độ buổi học, lịch học tại chỗ thầy và điểm kiểm tra thử.
     - Vào mục **Bài tập về nhà**, chụp/chọn nhiều ảnh bài làm gửi lên. Thử bổ sung thêm ảnh hoặc xóa ảnh chụp nhầm.
   - Quay lại tài khoản Giáo viên: Xem phóng to ảnh bài nộp, nhập nhận xét và bấm **Đánh dấu đã kiểm tra & Lưu nhận xét** (lúc này phía học sinh hiển thị nhận xét và khóa chỉnh sửa bài nộp).
6. **Kho tài liệu 4 khối lớp (Ảnh <= 5 MB, Word <= 15 MB)**:
   - Giáo viên vào mục **Tài liệu học tập**, chọn mục Lớp 6/7/8/9, tải thử 1 ảnh đề cương và 1 tệp `.docx` kèm ghi chú tên hiển thị.
   - Thử bật/tắt tùy chọn *Cho phép học sinh chuyển xem và tải tài liệu của cả 4 mục*.
   - Phía học sinh mở **Kho tài liệu**, bấm tải tệp về máy tính và điện thoại để kiểm tra tệp tải về giữ nguyên tên và đuôi `.docx` / `.jpg`.

---

## 5. Hướng dẫn triển khai lên Render, GitHub Pages / Vercel

### Bước 1: Đưa mã nguồn lên GitHub
Đảm bảo tệp `.gitignore` đã loại trừ `.env` và `node_modules/`, sau đó đẩy dự án lên một kho lưu trữ (Repository) trên GitHub.

### Bước 2: Triển khai Backend Node.js + Express lên Render
1. Đăng nhập `https://dashboard.render.com` -> Bấm **New +** -> Chọn **Web Service**.
2. Kết nối tới GitHub Repository của dự án.
3. Thiết lập thông số:
   - **Runtime**: `Node`
   - **Build Command**: `npm install`
   - **Start Command**: `npm start`
4. Trong phần **Environment Variables** của Render, khai báo các biến sau:
   - `NODE_ENV` = `production`
   - `JWT_SECRET` = *(chuỗi ngẫu nhiên dài ít nhất 32 ký tự)*
   - `JWT_EXPIRES_IN` = `7d`
   - `DB_HOST`, `DB_PORT`, `DB_USER`, `DB_PASSWORD`, `DB_NAME`, `DB_SSL=true` *(lấy từ Aiven MySQL)*
   - `CLOUDINARY_CLOUD_NAME`, `CLOUDINARY_API_KEY`, `CLOUDINARY_API_SECRET`, `CLOUDINARY_ROOT_FOLDER=quan_ly_lop_toan`
   - `ADMIN_INIT_USERNAME` = `giaovien` *(tài khoản Admin tự động tạo ở lần chạy đầu tiên nếu bảng users đang trống)*
   - `ADMIN_INIT_PIN` = *(mật mã 6 chữ số bí mật của bạn, ví dụ `686868`)*
   - `CORS_ORIGINS` = *(điền tên miền Vercel hoặc GitHub Pages của bạn sau Bước 3, ví dụ: `https://lop-toan.vercel.app` hoặc `https://tenban.github.io` — không có dấu `/` ở cuối)*.
5. Sau khi Render triển khai thành công, sao chép đường dẫn dịch vụ Render (ví dụ `https://quan-ly-lop-toan.onrender.com`), mở thử `https://quan-ly-lop-toan.onrender.com/api/health` để kiểm tra trạng thái kết nối và giờ Việt Nam (`Asia/Ho_Chi_Minh`).

### Bước 3: Cập nhật địa chỉ API và triển khai Frontend lên Vercel hoặc GitHub Pages
1. Mở tệp `frontend/js/config.js`, cập nhật hằng số `PRODUCTION_API_BASE_URL` thành đường dẫn Render của bạn kèm `/api`:
   ```javascript
   const PRODUCTION_API_BASE_URL = 'https://quan-ly-lop-toan.onrender.com/api';
   ```
2. Commit và đẩy thay đổi tệp `frontend/js/config.js` lên GitHub.

#### Lựa chọn A: Triển khai Frontend lên Vercel (Khuyên dùng)
1. Đăng nhập `https://vercel.com` -> **Add New... -> Project** -> Chọn GitHub Repository.
2. Tại mục **Framework Preset**, chọn `Other`.
3. Tại mục **Root Directory**, bấm **Edit** và chọn thư mục `frontend`.
4. Bấm **Deploy**. Sau khi có tên miền (ví dụ `https://lop-toan.vercel.app`), quay lại Render cập nhật biến `CORS_ORIGINS=https://lop-toan.vercel.app`.

#### Lựa chọn B: Triển khai Frontend lên GitHub Pages
1. Nếu dùng GitHub Pages, bạn có thể đẩy nội dung thư mục `frontend` ra nhánh `gh-pages` (hoặc cấu hình GitHub Actions triển khai thư mục `frontend`).
2. Lưu ý trên GitHub Pages: Tên miền gốc trong `CORS_ORIGINS` trên Render chỉ bao gồm giao thức và tên miền chính (ví dụ `https://username.github.io`, không ghi phần `/ten-repo` phía sau vì trình duyệt gửi header `Origin` chỉ gồm `https://username.github.io`).
#   q u a n - l y - l o p - t o a n  
 