# Hướng dẫn cài đặt & sử dụng SlotIntel Baccarat AI trên iPhone

> **Lưu ý quan trọng:** SlotIntel là công cụ **chỉ quan sát màn hình (Read-Only)**. Ứng dụng không tự động đặt cược, không gấp thếp Martingale, không đảm bảo thắng chắc chắn và chỉ sử dụng API chính thống của Apple (`WKWebView.takeSnapshot` / `ReplayKit` + `Vision OCR`).

---

## Phân biệt 2 file `.ipa` được build sẵn trên Codemagic / GitHub Actions

1. **`SlotIntel-unsigned.ipa` (Khuyên dùng cho Sideloadly trên Windows):**
   - Đã loại bỏ thư mục `PlugIns/` (`.appex`) để tránh lỗi `IXErrorDomain Code=17` khi cài bằng **Sideloadly** trên iOS 17/18/27.
   - Tích hợp sẵn tab **"Bàn Baccarat + AI"** (`WKWebView` Mobile Safari + live HUD strip) để bạn mở sảnh Baccarat (mặc định `https://sssh96.com/`) ngay trong app và AI tự đọc bảng cầu Bead Plate + OCR hoàn toàn offline trên iPhone, không cần PC!
2. **`SlotIntel-with-ReplayKit-unsigned.ipa` (Dành cho AltStore hoặc Xcode trên Mac):**
   - Bao gồm đầy đủ `SlotIntelBroadcastExtension.appex` để quay toàn màn hình khi chơi ở Safari hoặc app ngoài.

---

## Hai chế độ chạy trên iPhone

1. **Chế độ Độc lập trên iPhone (Mặc định — KHÔNG cần bật PC):**
   - Đọc chữ màn hình (`VNRecognizeTextRequest`), quét bảng cầu Bead Plate (`OnDeviceBaccaratVisionAnalyzer`), tách ván `B`/`P`/`T` (`StandaloneBaccaratExtractor`), tính Big Road + 3 Đường Phụ (`Big Eye Boy`, `Small Road`, `Cockroach Pig`), xác suất 8 bộ bài & quản trị vốn (`StandaloneBaccaratEngine`) chạy **100% offline ngay trên iPhone**.
2. **Chế độ Kết nối PC / Cloud Server (Tùy chọn nâng cao):**
   - Đồng bộ dữ liệu SQLite và xem biểu đồ đầy đủ trên màn hình lớn PC (`http://<PC-IP>:3456`) hoặc Cloud Server.

---

## Cách 1: Cài `SlotIntel-unsigned.ipa` bằng Sideloadly trên Windows

1. Build và tải artifact **`SlotIntel-unsigned.ipa`** từ Codemagic ([codemagic.yaml](../../codemagic.yaml)) hoặc GitHub Actions ([build-ios-ipa.yml](../../.github/workflows/build-ios-ipa.yml)).
2. Kéo thả **`SlotIntel-unsigned.ipa`** vào **Sideloadly**, nhập Apple ID → nhấn **Start**.
3. Trên iPhone: **Cài đặt → Cài đặt chung → Quản lý VPN & Thiết bị** → **Tin cậy (Trust)** Apple ID (và bật **Developer Mode** nếu được yêu cầu).
4. Mở app **SlotIntel** → mặc định mở sẵn tab **"Bàn Baccarat + AI"** (`https://sssh96.com/`):
   - Nhấn **Thu nhỏ** để chơi toàn màn hình với thanh **Mini AI Pill** kéo thả tự do (`Đặt Nhà Cái (B) / Nhà Con (P) / Đứng ngoài`, `Cược đề xuất`, `EV B 1.06% | P 1.24% | Tránh Hòa`).
   - Nhấn **Chi tiết** hoặc mở tab **"Phân tích AI"** để xem **Bảng Cầu + 3 Đường Phụ**, **Xác suất 8 bộ bài**, và **Lịch sử từng ván**.
