# Hướng dẫn cài đặt & sử dụng SlotIntel trên iPhone

> **Lưu ý quan trọng:** SlotIntel là công cụ **chỉ quan sát màn hình (Read-Only)**. Ứng dụng không tự động đặt cược, không can thiệp RNG và chỉ sử dụng API chính thống của Apple (`ReplayKit` + `Vision OCR`).

---

## Hai chế độ chạy trên iPhone

1. **Chế độ Độc lập trên iPhone (Mặc định — KHÔNG cần bật PC):**
   - Toàn bộ quá trình đọc chữ màn hình (`VNRecognizeTextRequest`), tách vòng quay (`StandaloneOcrExtractor`), kiểm định Scatter, quản trị rủi ro và tính 3 quyết định nhanh (`StandaloneAnalysisEngine`) chạy **100% offline ngay bên trong iPhone**.
   - Bạn có thể mang iPhone đi bất cứ đâu, tắt PC ở nhà mà ứng dụng vẫn đọc màn hình game và đưa ra khuyến nghị theo thời gian thực.
2. **Chế độ Kết nối PC / Cloud Server (Tùy chọn nâng cao):**
   - Dùng khi bạn muốn đồng bộ dữ liệu SQLite, xem biểu đồ đầy đủ trên màn hình lớn PC (`http://<PC-IP>:3456`), hoặc kết nối tới một Cloud Server triển khai sẵn.

---

## Cách 1: Cài App iOS Độc lập (Offline + ReplayKit đọc trực tiếp màn hình iPhone)

### Vì sao máy Windows không tự biên dịch trực tiếp ra file `.ipa`?
Apple bắt buộc bộ công cụ biên dịch iOS (`Xcode`, `iOS SDK`, `swiftc` cho target `arm64-apple-ios`, `codesign`) chỉ chạy trên hệ điều hành **macOS**. Do đó bạn tạo file `.ipa` sạch qua **Codemagic** hoặc **GitHub Actions (`macos-latest`)**, sau đó cài lên iPhone từ Windows bằng **Sideloadly** hoặc **AltStore**.

### Bước 1: Tạo file `SlotIntel-unsigned.ipa` trên macOS Cloud (GitHub Actions / Codemagic)

1. Đẩy mã nguồn dự án này lên repository GitHub của bạn (đã có sẵn [build-ios-ipa.yml](../../.github/workflows/build-ios-ipa.yml) và [project.yml](./project.yml)).
2. Vào tab **Actions** trên GitHub → chọn **Build iOS Unsigned IPA** → nhấn **Run workflow** (hoặc dùng **Codemagic** chạy `xcodegen generate` trong `clients/ios` rồi `xcodebuild`).
3. Tải artifact **`SlotIntel-unsigned-ipa`**, giải nén để lấy file `SlotIntel-unsigned.ipa`.

### Bước 2: Cài `SlotIntel-unsigned.ipa` từ Windows sang iPhone (Sideloadly / AltStore)

- **Dùng Sideloadly (khuyên dùng trên Windows):**
  1. Cài **Sideloadly** và **iTunes** (bản tải trực tiếp từ Apple, không dùng bản Microsoft Store).
  2. Cắm iPhone vào PC qua cáp USB và chọn **Tin cậy (Trust)**.
  3. Kéo thả `SlotIntel-unsigned.ipa` vào Sideloadly, nhập Apple ID → nhấn **Start** (Sideloadly tự ký lại cả `SlotIntelApp` và `SlotIntelBroadcastExtension`).
- **Dùng AltStore:** mở AltStore trên iPhone → tab **My Apps** → **`+`** → chọn `SlotIntel-unsigned.ipa` (giữ nguyên App Extensions khi được hỏi).
- **Cấp quyền tin cậy lần đầu trên iPhone:**
  - **Cài đặt → Cài đặt chung → Quản lý VPN & Thiết bị** → chọn Apple ID → **Tin cậy (Trust)**.
  - *(iOS 16+)* Bật **Chế độ Nhà phát triển (Developer Mode)** trong **Cài đặt → Quyền riêng tư & Bảo mật**.

### Bước 3: Chơi không cần PC (Offline Standalone Mode)

1. Mở app **SlotIntel** trên iPhone — mặc định đang chọn **"Tự chạy trên iPhone (Không cần PC)"**.
2. *(Khuyên dùng)* Chọn **Game gợi ý** (ví dụ `Đường Mạt Chược 2`) hoặc để `Tự động nhận diện`.
3. Nhấn nút tròn xanh **"1 chạm: Bắt đầu đọc màn hình iPhone"** → chọn **`SlotIntel Broadcast`** → **Bắt đầu truyền phát**.
4. Mở game trên iPhone và chơi bình thường:
   - ReplayKit + Vision OCR đọc số dư/cược/thắng ngay trên iPhone (không cần mạng tới PC) và cập nhật **3 Quyết định nhanh** (`Nâng/Giảm/Giữ/Dừng`, `Quay bao nhiêu tiền/vòng`, `Mua hay Không mua Hũ`) liên tục.
   - Khi muốn bắt đầu phiên mới, mở app SlotIntel và nhấn nút **Phiên mới**.

---

## Cách 2: Kết nối Cloud Server (Render / Railway / Fly.io) hoặc PC LAN

Nếu muốn lưu lịch sử dài hạn lên máy chủ riêng để mở ở mọi nơi:

### Tùy chọn A: Chạy trên PC cùng Wi-Fi
1. Trên PC Windows, chạy `npm run start:server` (lắng nghe `0.0.0.0:3456`).
2. Trên iPhone Safari (dùng ngay không cần IPA): mở `http://<PC-IP>:3456` → **Chia sẻ → Thêm vào Màn hình chính**.
3. Hoặc trong app iOS SlotIntel: chuyển sang **"Kết nối PC / Cloud Server"** và nhập `http://<PC-IP>:3456`.

### Tùy chọn B: Triển khai lên Cloud Server (Render / Railway / Fly.io)
1. Deploy repository (Node.js 22+) với lệnh start:
   ```bash
   HOST=0.0.0.0 PORT=${PORT:-3456} SLOT_INTEL_AUTO_WATCH=0 node packages/server-ui/src/server.js
   ```
2. Sau khi Render/Railway/Fly.io cấp URL HTTPS công khai (ví dụ `https://slot-intel.onrender.com`), bạn có thể:
   - Mở trực tiếp URL đó trên iPhone Safari (**Thêm vào Màn hình chính**), hoặc
   - Chọn **"Kết nối PC / Cloud Server"** trong app iOS SlotIntel và nhập URL Cloud Server để gửi OCR qua mạng di động/4G/5G mọi lúc.
