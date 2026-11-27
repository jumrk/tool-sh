# Hướng dẫn cài đặt & sử dụng SlotIntel trên iPhone

> **Lưu ý quan trọng:** SlotIntel là công cụ **chỉ quan sát màn hình (Read-Only)**. Ứng dụng không tự động đặt cược, không can thiệp RNG và chỉ sử dụng API chính thống của Apple (`ReplayKit` + `Vision OCR`).

---

## Cách 1: Dùng ngay không cần cài IPA (Web Companion trên iPhone Safari)

Nếu bạn đang chơi game trên PC hoặc muốn xem bảng quyết định nhanh ngay trên iPhone mà chưa cần build app iOS:

1. Trên máy tính Windows, chạy server:
   ```powershell
   npm run start:server
   ```
   Terminal sẽ hiển thị địa chỉ mạng LAN (ví dụ `http://172.20.10.3:3456` hoặc xem qua `GET /api/network`).
2. Đảm bảo **iPhone và PC dùng chung một mạng Wi-Fi** (hoặc iPhone bật Điểm phát sóng cá nhân cho PC kết nối).
3. Mở **Safari** trên iPhone, truy cập đúng địa chỉ LAN của PC (ví dụ `http://172.20.10.3:3456`).
4. Nhấn nút **Chia sẻ (Share)** ở thanh dưới Safari → chọn **"Thêm vào Màn hình chính" (Add to Home Screen)** để dùng như một ứng dụng độc lập toàn màn hình.

---

## Cách 2: Cài App iOS + ReplayKit đọc trực tiếp màn hình iPhone

### Vì sao máy Windows không tự biên dịch trực tiếp ra file `.ipa`?
Apple bắt buộc bộ công cụ biên dịch iOS (`Xcode`, `iOS SDK`, `swiftc` cho target `arm64-apple-ios`, `codesign`) chỉ chạy trên hệ điều hành **macOS**. Do đó trên Windows, chúng ta tạo file `.ipa` sạch qua **GitHub Actions (`macos-latest`)** (hoặc mở trên máy Mac có Xcode), sau đó cài lên iPhone từ Windows bằng **Sideloadly** hoặc **AltStore**.

---

### Bước 1: Tạo file `SlotIntel-unsigned.ipa` bằng GitHub Actions (miễn phí)

1. Đẩy mã nguồn dự án này lên repository GitHub của bạn (có sẵn workflow [build-ios-ipa.yml](../../.github/workflows/build-ios-ipa.yml) và cấu hình XcodeGen [project.yml](./project.yml)).
2. Vào tab **Actions** trên GitHub → chọn workflow **Build iOS Unsigned IPA** → nhấn **Run workflow**.
3. Chờ máy ảo `macos-latest` build xong (khoảng 3–5 phút) → tải artifact **`SlotIntel-unsigned-ipa`**, giải nén để lấy file `SlotIntel-unsigned.ipa`.

*(Nếu bạn có máy Mac: vào thư mục `clients/ios`, chạy `brew install xcodegen && xcodegen generate`, mở `SlotIntelIOS.xcodeproj` bằng Xcode, chọn Team Apple ID của bạn cho cả `SlotIntelApp` và `SlotIntelBroadcastExtension`, rồi nhấn Run trực tiếp vào iPhone).*

---

### Bước 2: Cài `SlotIntel-unsigned.ipa` từ Windows sang iPhone (Sideloadly hoặc AltStore)

#### Lựa chọn A: Dùng **Sideloadly** trên Windows (nhanh nhất)
1. Tải và cài **Sideloadly** (bản Windows) + **iTunes** (bản tải từ trang Apple, không phải Microsoft Store) trên PC Windows.
2. Cắm iPhone vào PC qua cáp USB và chọn **Tin cậy (Trust)** trên iPhone.
3. Mở **Sideloadly**:
   - Kéo thả file `SlotIntel-unsigned.ipa` vào khung IPA.
   - Nhập **Apple ID** của bạn (Sideloadly sẽ tự ký lại cả app chính `SlotIntelApp` và extension `SlotIntelBroadcastExtension` bằng chứng chỉ cá nhân miễn phí 7 ngày).
   - Nhấn **Start** để cài lên iPhone.

#### Lựa chọn B: Dùng **AltStore** trên Windows
1. Cài **AltServer** trên Windows và cài **AltStore** lên iPhone theo hướng dẫn AltStore.
2. Gửi file `SlotIntel-unsigned.ipa` sang iPhone (qua iCloud Drive / AirDrop / Files).
3. Mở **AltStore** trên iPhone → tab **My Apps** → dấu **`+`** → chọn `SlotIntel-unsigned.ipa` (giữ nguyên App Extensions khi được hỏi để giữ `SlotIntelBroadcastExtension`).

#### Cấp quyền tin cậy nhà phát triển trên iPhone
Sau khi cài xong lần đầu:
1. Vào **Cài đặt (Settings) → Cài đặt chung (General) → Quản lý VPN & Thiết bị (VPN & Device Management)**.
2. Chọn Apple ID của bạn → nhấn **Tin cậy (Trust)**.
3. *(iOS 16+)* Nếu máy yêu cầu: bật **Chế độ Nhà phát triển (Developer Mode)** trong **Cài đặt → Quyền riêng tư & Bảo mật → Chế độ Nhà phát triển**.

---

### Bước 3: Sử dụng ReplayKit đọc màn hình trực tiếp trên iPhone

1. Trên PC Windows, bật server: `npm run start:server` (server mặc định lắng nghe `0.0.0.0:3456`).
2. Mở app **SlotIntel** trên iPhone:
   - Nhập địa chỉ server của PC (ví dụ `http://172.20.10.3:3456`), nhấn **Kiểm tra** để xác nhận kết nối xanh.
   - *(Khuyên dùng)* Chọn **Game gợi ý** (ví dụ `Đường Mạt Chược 2`) nếu muốn nhận diện nhanh ngay lập tức.
3. Nhấn nút tròn xanh **"1 chạm: Bắt đầu đọc màn hình iPhone"** (`RPSystemBroadcastPickerView`):
   - Chọn **`SlotIntel Broadcast`** → nhấn **Bắt đầu truyền phát (Start Broadcast)**.
4. Mở game trên iPhone và chơi bình thường:
   - Broadcast Extension tự chạy Apple `VNRecognizeTextRequest` ngay trên iPhone, gửi dữ liệu chữ nhẹ (`format: "ocr"`, không tốn bộ nhớ ảnh nặng) về PC để phân tích.
   - Mở lại app **SlotIntel** (hoặc xem qua Picture-in-Picture / Safari) để xem ngay **3 Quyết định nhanh**: **Nâng/Giảm/Giữ/Dừng**, **Quay bao nhiêu tiền/vòng**, và **Mua hay Không mua Hũ**.
