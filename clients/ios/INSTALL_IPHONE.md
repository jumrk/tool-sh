# Hướng dẫn cài đặt & sử dụng SlotIntel trên iPhone

> **Lưu ý quan trọng:** SlotIntel là công cụ **chỉ quan sát màn hình (Read-Only)**. Ứng dụng không tự động đặt cược, không can thiệp RNG và chỉ sử dụng API chính thống của Apple (`WKWebView.takeSnapshot` / `ReplayKit` + `Vision OCR`).

---

## Phân biệt 2 file `.ipa` được build sẵn trên Codemagic / GitHub Actions

1. **`SlotIntel-unsigned.ipa` (Khuyên dùng cho Sideloadly trên Windows):**
   - Đã loại bỏ thư mục `PlugIns/` (`.appex`) để tránh lỗi `IXErrorDomain Code=17 ("extensionDictionary must be set in placeholder attributes")` khi cài bằng **Sideloadly** trên iOS 17/18/27.
   - Tích hợp sẵn tab **"Web Game + AI"** (`WKWebView` + live HUD strip) để bạn mở web game ngay trong app và AI tự đọc OCR + hình ảnh hoàn toàn offline trên iPhone, không cần `.appex` và không cần bật PC!
2. **`SlotIntel-with-ReplayKit-unsigned.ipa` (Dành cho AltStore hoặc Xcode trên Mac):**
   - Bao gồm đầy đủ `SlotIntelBroadcastExtension.appex` để quay toàn màn hình khi chơi ở Safari hoặc app ngoài.

---

## Hai chế độ chạy trên iPhone

1. **Chế độ Độc lập trên iPhone (Mặc định — KHÔNG cần bật PC):**
   - Toàn bộ quá trình đọc chữ màn hình (`VNRecognizeTextRequest`), nhận diện hình ảnh ô quay (`OnDeviceSymbolVisionAnalyzer`), tách vòng quay (`StandaloneOcrExtractor`), tính tỉ lệ ăn từng hình & dự đoán lượt kế (`StandaloneAnalysisEngine`) chạy **100% offline ngay bên trong iPhone**.
2. **Chế độ Kết nối PC / Cloud Server (Tùy chọn nâng cao):**
   - Dùng khi bạn muốn đồng bộ dữ liệu SQLite, xem biểu đồ đầy đủ trên màn hình lớn PC (`http://<PC-IP>:3456`), hoặc kết nối tới một Cloud Server triển khai sẵn.

---

## Cách 1: Cài `SlotIntel-unsigned.ipa` từ Windows sang iPhone bằng Sideloadly (Nhanh & Mượt nhất)

### Bước 1: Lấy file `.ipa` từ Codemagic hoặc GitHub Actions
- Đẩy mã nguồn lên GitHub và chạy workflow **Codemagic** ([codemagic.yaml](../../codemagic.yaml)) hoặc **GitHub Actions** ([build-ios-ipa.yml](../../.github/workflows/build-ios-ipa.yml)).
- Tải file **`SlotIntel-unsigned.ipa`** (dùng cho Sideloadly) hoặc **`SlotIntel-with-ReplayKit-unsigned.ipa`** (dùng cho AltStore/Xcode).

### Bước 2: Cài lên iPhone bằng Sideloadly
1. Cài **Sideloadly** và **iTunes** (bản tải trực tiếp từ Apple, không dùng bản Microsoft Store) trên PC Windows.
2. Cắm iPhone vào PC qua cáp USB và chọn **Tin cậy (Trust)**.
3. Kéo thả **`SlotIntel-unsigned.ipa`** vào Sideloadly, nhập Apple ID → nhấn **Start**.
4. Cấp quyền lần đầu trên iPhone:
   - **Cài đặt → Cài đặt chung → Quản lý VPN & Thiết bị** → chọn Apple ID → **Tin cậy (Trust)**.
   - *(iOS 16+)* Bật **Chế độ Nhà phát triển (Developer Mode)** trong **Cài đặt → Quyền riêng tư & Bảo mật**.

### Bước 3: Sử dụng ngay trên iPhone (Không cần PC)
1. Mở app **SlotIntel** → mặc định mở sẵn tab **"Web Game + AI"**.
2. Nhập địa chỉ trang web game (mặc định `https://1shh2.org/`), nhấn **Đi** và chơi bình thường.
3. Thanh **Live AI HUD** phía trên trang web tự động đọc khung hình mỗi `0.9s`, hiển thị ngay:
   - **Game tự nhận diện • Số vòng • Số dư • Cược**
   - **Nâng / Giảm / Giữ / Dừng • Quay bao nhiêu tiền/vòng • Mua hay Không mua Hũ**
4. Nhấn nút **Chi tiết** (hoặc chuyển sang tab **"Phân tích AI"**) để xem **Dự đoán lượt tiếp theo**, **Tỉ lệ ăn của từng hình ảnh**, và **Lịch sử từng vòng quay**.

---

## Cách 2: Cài bản ReplayKit (`SlotIntel-with-ReplayKit-unsigned.ipa`) bằng AltStore hoặc Xcode
1. Cài **AltServer** trên Windows và **AltStore** trên iPhone (hoặc mở `SlotIntelIOS.xcodeproj` trên máy Mac).
2. Cài `SlotIntel-with-ReplayKit-unsigned.ipa` (giữ nguyên App Extensions khi được hỏi).
3. Vào tab **Phân tích AI** hoặc **Cài đặt** → nhấn nút tròn xanh **"ReplayKit: Đọc màn hình ngoài app"** → chọn `SlotIntel Broadcast` → **Bắt đầu truyền phát**, rồi mở Safari hoặc app game ngoài để đọc toàn màn hình.

---

## Cách 3: Kết nối Cloud Server (Render / Railway / Fly.io) hoặc PC LAN

1. **Chạy trên PC cùng Wi-Fi:** `npm run start:server` (lắng nghe `0.0.0.0:3456`), mở Safari iPhone vào `http://<PC-IP>:3456` → **Chia sẻ → Thêm vào Màn hình chính**.
2. **Hoặc triển khai lên Cloud Server (Render / Railway / Fly.io):**
   ```bash
   HOST=0.0.0.0 PORT=${PORT:-3456} SLOT_INTEL_AUTO_WATCH=0 node packages/server-ui/src/server.js
   ```
   Sau đó vào tab **Cài đặt** trong app iOS SlotIntel → chọn **"Kết nối PC / Cloud Server"** và nhập URL server của bạn.
