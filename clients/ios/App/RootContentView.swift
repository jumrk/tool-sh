#if os(iOS)
import Combine
import ReplayKit
import SlotIntelIOS
import SwiftUI
import UIKit

struct BroadcastPickerRepresentable: UIViewRepresentable {
    let preferredExtension: String

    func makeUIView(context: Context) -> RPSystemBroadcastPickerView {
        let picker = RPSystemBroadcastPickerView(frame: CGRect(x: 0, y: 0, width: 52, height: 52))
        picker.preferredExtension = preferredExtension
        picker.showsMicrophoneButton = false
        for subview in picker.subviews {
            if let button = subview as? UIButton {
                button.tintColor = .white
            }
        }
        return picker
    }

    func updateUIView(_ uiView: RPSystemBroadcastPickerView, context: Context) {
        uiView.preferredExtension = preferredExtension
    }
}

struct RootContentView: View {
    @StateObject private var sharedState = SharedObserverState()
    @State private var sseTask: Task<Void, Never>?

    private let refreshTimer = Timer.publish(every: 1.0, on: .main, in: .common).autoconnect()

    private var hasReplayKitExtension: Bool {
        guard let plugInsURL = Bundle.main.builtInPlugInsURL else { return false }
        let extURL = plugInsURL.appendingPathComponent("SlotIntelBroadcastExtension.appex")
        return FileManager.default.fileExists(atPath: extURL.path)
    }

    var body: some View {
        TabView {
            WebGameObserverView(sharedState: sharedState)
                .toolbar(sharedState.isFullGameMode ? .hidden : .visible, for: .tabBar)
                .tabItem {
                    Label("Bàn Baccarat + AI", systemImage: "safari")
                }

            analysisTab
                .toolbar(.visible, for: .tabBar)
                .tabItem {
                    Label("Phân tích AI", systemImage: "chart.bar.xaxis")
                }

            settingsTab
                .toolbar(.visible, for: .tabBar)
                .tabItem {
                    Label("Cài đặt", systemImage: "gearshape")
                }
        }
        .preferredColorScheme(.dark)
        .onAppear {
            syncModeLifecycle()
        }
        .onDisappear {
            sseTask?.cancel()
        }
        .onReceive(refreshTimer) { _ in
            if hasReplayKitExtension {
                sharedState.reloadFromStore()
            }
        }
    }

    private var analysisTab: some View {
        NavigationView {
            ScrollView {
                VStack(alignment: .leading, spacing: 14) {
                    quickStatusBanner
                    if hasReplayKitExtension {
                        replayKitPickerSection
                    }
                    DashboardOverlayView(
                        snapshot: sharedState.snapshot,
                        isStreaming: sharedState.analysisMode == .standalone || sharedState.isConnected
                    )
                }
                .padding(16)
            }
            .background(Color(red: 0.04, green: 0.06, blue: 0.10).ignoresSafeArea())
            .navigationTitle("Phân tích Baccarat AI")
            .navigationBarTitleDisplayMode(.inline)
        }
    }

    private var settingsTab: some View {
        NavigationView {
            ScrollView {
                VStack(alignment: .leading, spacing: 14) {
                    modeSection
                    geminiSettingsSection
                    if hasReplayKitExtension {
                        replayKitPickerSection
                    } else {
                        sideloadlyInfoCard
                    }
                }
                .padding(16)
            }
            .background(Color(red: 0.04, green: 0.06, blue: 0.10).ignoresSafeArea())
            .navigationTitle("Cài đặt")
            .navigationBarTitleDisplayMode(.inline)
        }
    }

    private var quickStatusBanner: some View {
        HStack(spacing: 10) {
            Image("SlotIntelLogo")
                .resizable()
                .scaledToFit()
                .frame(width: 34, height: 34)
                .clipShape(RoundedRectangle(cornerRadius: 8))

            VStack(alignment: .leading, spacing: 2) {
                Text(sharedState.analysisMode.displayTitle)
                    .font(.caption.weight(.bold))
                    .foregroundColor(.green)
                    .lineLimit(1)
                    .minimumScaleFactor(0.8)
                Text(hasReplayKitExtension
                     ? "Hỗ trợ cả Bàn Baccarat trong app & ReplayKit toàn màn hình."
                     : "Đang chạy bản Sideloadly (đọc trực tiếp từ tab Bàn Baccarat + AI).")
                    .font(.caption2)
                    .foregroundColor(.white.opacity(0.72))
            }
            Spacer(minLength: 6)
            Button("Phiên mới") {
                sharedState.resetSession()
            }
            .lineLimit(1)
            .fixedSize(horizontal: true, vertical: false)
            .buttonStyle(.bordered)
            .tint(.orange)
        }
        .padding(12)
        .background(Color(red: 0.09, green: 0.12, blue: 0.18))
        .cornerRadius(12)
    }

    private var modeSection: some View {
        VStack(alignment: .leading, spacing: 10) {
            Text("CHẾ ĐỘ HOẠT ĐỘNG")
                .font(.caption.weight(.bold))
                .foregroundColor(.gray)

            Picker("Chế độ phân tích", selection: $sharedState.analysisMode) {
                ForEach(AnalysisMode.allCases, id: \.self) { mode in
                    Text(mode.displayTitle).tag(mode)
                }
            }
            .pickerStyle(.segmented)
            .onChange(of: sharedState.analysisMode) { newMode in
                AppGroupStore.saveAnalysisMode(newMode)
                syncModeLifecycle()
            }

            if sharedState.analysisMode == .standalone {
                HStack {
                    VStack(alignment: .leading, spacing: 2) {
                        Text("Chạy hoàn toàn trên iPhone (Offline)")
                            .font(.subheadline.weight(.semibold))
                            .foregroundColor(.green)
                        Text("Không cần mở PC. Đọc bảng cầu Bead Plate + OCR và tính xác suất 8 bộ bài trực tiếp tại máy.")
                            .font(.caption2)
                            .foregroundColor(.white.opacity(0.75))
                    }
                    Spacer()
                    Button("Phiên mới") {
                        sharedState.resetSession()
                    }
                    .lineLimit(1)
                    .fixedSize(horizontal: true, vertical: false)
                    .buttonStyle(.bordered)
                    .tint(.orange)
                }
            } else {
                VStack(alignment: .leading, spacing: 8) {
                    HStack(spacing: 8) {
                        TextField("http://172.20.10.3:3456", text: $sharedState.serverUrlInput)
                            .textInputAutocapitalization(.never)
                            .autocorrectionDisabled()
                            .keyboardType(.URL)
                            .padding(10)
                            .background(Color.white.opacity(0.08))
                            .foregroundColor(.white)
                            .cornerRadius(8)

                        Button("Kiểm tra") {
                            AppGroupStore.saveServerURL(sharedState.serverUrlInput)
                            Task { await checkServerHealth() }
                            startLiveSync()
                        }
                        .lineLimit(1)
                        .fixedSize(horizontal: true, vertical: false)
                        .buttonStyle(.borderedProminent)
                    }

                    HStack {
                        Circle()
                            .fill(sharedState.isConnected ? Color.green : Color.orange)
                            .frame(width: 8, height: 8)
                        Text(sharedState.connectionStatus)
                            .font(.caption)
                            .foregroundColor(.white.opacity(0.85))
                    }
                }
            }

            Picker("Loại bàn Baccarat", selection: $sharedState.selectedTableHint) {
                Text("Tự động mọi bàn Baccarat").tag("")
                Text("Baccarat C07 (Chuẩn 5%)").tag("Baccarat C07")
                Text("Speed Baccarat").tag("Speed Baccarat")
                Text("Baccarat Không Hoa Hồng (Super 6)").tag("Baccarat Super 6 No Commission")
                Text("AE Sexy Baccarat").tag("Sexy Baccarat")
                Text("Evolution Baccarat").tag("Evolution Baccarat")
            }
            .pickerStyle(.menu)
            .onChange(of: sharedState.selectedTableHint) { newValue in
                AppGroupStore.saveTableHint(newValue.isEmpty ? nil : newValue)
            }
        }
        .padding(12)
        .background(Color(red: 0.09, green: 0.12, blue: 0.18))
        .cornerRadius(12)
    }

    private var geminiSettingsSection: some View {
        let masked = AppGroupStore.maskedGeminiApiKey()
        return VStack(alignment: .leading, spacing: 10) {
            Text("TRỢ LÝ AI GEMINI (iPHONE)")
                .font(.caption.weight(.bold))
                .foregroundColor(.purple)

            Toggle("Bật Cố vấn AI Gemini", isOn: $sharedState.geminiEnabled)
                .font(.subheadline.weight(.semibold))
                .foregroundColor(.white)
                .onChange(of: sharedState.geminiEnabled) { enabled in
                    AppGroupStore.saveGeminiEnabled(enabled)
                    Task { await sharedState.geminiClient.clearCache() }
                    if enabled {
                        sharedState.triggerGeminiIfNeeded(force: true)
                    }
                }

            if !masked.isEmpty {
                Text("Key đã lưu trên máy: \(masked) (không bao giờ lưu lên Git)")
                    .font(.caption2)
                    .foregroundColor(.mint)
            } else {
                Text("Chưa có API Key. Lấy key từ Google AI Studio và dán bên dưới.")
                    .font(.caption2)
                    .foregroundColor(.white.opacity(0.7))
            }

            SecureField("Dán GEMINI_API_KEY của bạn", text: $sharedState.geminiApiKeyInput)
                .textInputAutocapitalization(.never)
                .autocorrectionDisabled()
                .padding(10)
                .background(Color.white.opacity(0.08))
                .foregroundColor(.white)
                .cornerRadius(8)

            HStack {
                Text("Model:")
                    .font(.caption.weight(.semibold))
                    .foregroundColor(.white.opacity(0.8))
                Spacer()
                Picker("Model Gemini", selection: $sharedState.geminiModel) {
                    Text("gemini-3.5-flash-lite (Khuyên dùng)").tag("gemini-3.5-flash-lite")
                    Text("gemini-flash-lite-latest").tag("gemini-flash-lite-latest")
                    Text("gemini-3.6-flash").tag("gemini-3.6-flash")
                    Text("gemini-3-flash-preview").tag("gemini-3-flash-preview")
                }
                .pickerStyle(.menu)
                .onChange(of: sharedState.geminiModel) { newModel in
                    AppGroupStore.saveGeminiModel(newModel)
                    Task { await sharedState.geminiClient.clearCache() }
                    sharedState.triggerGeminiIfNeeded(force: true)
                }
            }

            HStack(spacing: 8) {
                Button(sharedState.isTestingGemini ? "Đang kiểm tra..." : "Lưu & Kiểm tra Gemini") {
                    saveAndTestGemini()
                }
                .disabled(sharedState.isTestingGemini)
                .lineLimit(1)
                .fixedSize(horizontal: true, vertical: false)
                .buttonStyle(.borderedProminent)
                .tint(.purple)

                Button("Xóa Key") {
                    AppGroupStore.clearGeminiApiKey()
                    sharedState.geminiApiKeyInput = ""
                    sharedState.geminiTestStatus = "Đã xóa API Key khỏi iPhone."
                    Task { await sharedState.geminiClient.clearCache() }
                }
                .lineLimit(1)
                .fixedSize(horizontal: true, vertical: false)
                .buttonStyle(.bordered)
                .tint(.red)
            }

            if !sharedState.geminiTestStatus.isEmpty {
                Text(sharedState.geminiTestStatus)
                    .font(.caption2)
                    .foregroundColor(sharedState.geminiTestStatus.hasPrefix("✅") ? .green : .orange)
                    .fixedSize(horizontal: false, vertical: true)
            }
        }
        .padding(12)
        .background(Color(red: 0.09, green: 0.12, blue: 0.18))
        .cornerRadius(12)
    }

    private func saveAndTestGemini() {
        AppGroupStore.saveGeminiApiKey(sharedState.geminiApiKeyInput)
        AppGroupStore.saveGeminiModel(sharedState.geminiModel)
        AppGroupStore.saveGeminiEnabled(sharedState.geminiEnabled)
        sharedState.isTestingGemini = true
        sharedState.geminiTestStatus = "Đang gọi Gemini (\(sharedState.geminiModel))..."

        let key = AppGroupStore.loadGeminiApiKey()
        let model = sharedState.geminiModel
        Task {
            await sharedState.geminiClient.clearCache()
            let res = await sharedState.geminiClient.testConnection(apiKey: key, model: model)
            await MainActor.run {
                sharedState.isTestingGemini = false
                if res.ok {
                    sharedState.geminiTestStatus = "✅ \(res.model) • \(res.latencyMs)ms — Kết nối thành công!"
                    sharedState.triggerGeminiIfNeeded(force: true)
                } else {
                    sharedState.geminiTestStatus = "❌ \(res.error ?? "Không kết nối được Gemini")"
                }
            }
        }
    }

    private var replayKitPickerSection: some View {
        HStack(spacing: 12) {
            BroadcastPickerRepresentable(preferredExtension: "com.slotintel.ios.broadcast")
                .frame(width: 52, height: 52)
                .background(Color.blue)
                .clipShape(Circle())

            VStack(alignment: .leading, spacing: 3) {
                Text("ReplayKit: Đọc bàn ngoài app")
                    .font(.subheadline.weight(.bold))
                    .foregroundColor(.white)
                Text("Nhấn nút xanh → chọn \"SlotIntel Broadcast\" → Bắt đầu truyền phát. Khi mở Safari hoặc app khác, hệ thống tự đọc bảng cầu.")
                    .font(.caption2)
                    .foregroundColor(.white.opacity(0.75))
                Text("Trạng thái: \(sharedState.broadcastStatus)")
                    .font(.caption2.weight(.semibold))
                    .foregroundColor(.cyan)
            }
        }
        .padding(12)
        .background(Color(red: 0.09, green: 0.12, blue: 0.18))
        .cornerRadius(12)
    }

    private var sideloadlyInfoCard: some View {
        VStack(alignment: .leading, spacing: 6) {
            Text("Chế độ Sideloadly (Không cần ReplayKit Extension)")
                .font(.subheadline.weight(.bold))
                .foregroundColor(.cyan)
            Text("Bản SlotIntel-unsigned.ipa được đóng gói không kèm appex để cài mượt qua Sideloadly. Hãy mở sảnh Baccarat ngay tại tab \"Bàn Baccarat + AI\" — ứng dụng tự đọc Bead Plate & OCR trực tiếp bên trong app.")
                .font(.caption)
                .foregroundColor(.white.opacity(0.8))
        }
        .padding(12)
        .background(Color(red: 0.09, green: 0.12, blue: 0.18))
        .cornerRadius(12)
    }

    private func syncModeLifecycle() {
        if sharedState.analysisMode == .standalone {
            sseTask?.cancel()
            sseTask = nil
            sharedState.isConnected = true
        } else {
            startLiveSync()
        }
    }

    private func checkServerHealth() async {
        guard let base = URL(string: sharedState.serverUrlInput.trimmingCharacters(in: .whitespacesAndNewlines)) else {
            sharedState.connectionStatus = "URL không hợp lệ"
            sharedState.isConnected = false
            return
        }
        do {
            let (_, response) = try await URLSession.shared.data(from: base.appendingPathComponent("api/health"))
            if let http = response as? HTTPURLResponse, (200..<300).contains(http.statusCode) {
                sharedState.isConnected = true
                sharedState.connectionStatus = "Đã kết nối \(base.absoluteString)"
            } else {
                sharedState.isConnected = false
                sharedState.connectionStatus = "Server phản hồi lỗi"
            }
        } catch {
            sharedState.isConnected = false
            sharedState.connectionStatus = "Không kết nối được Server: \(error.localizedDescription)"
        }
    }

    private func startLiveSync() {
        sseTask?.cancel()
        AppGroupStore.saveServerURL(sharedState.serverUrlInput)
        let url = AppGroupStore.loadServerURL()
        sseTask = Task {
            await checkServerHealth()
            let client = AnalysisApiClient(baseURL: url)
            while !Task.isCancelled && sharedState.analysisMode == .remoteServer {
                do {
                    try await client.streamEvents(sessionId: AppGroupStore.loadSessionId()) { incoming in
                        await MainActor.run {
                            sharedState.snapshot = incoming
                            sharedState.isConnected = true
                            AppGroupStore.saveLatestSnapshot(incoming)
                        }
                    }
                } catch {
                    if Task.isCancelled { break }
                    await MainActor.run {
                        sharedState.isConnected = false
                    }
                    try? await Task.sleep(nanoseconds: 2_000_000_000)
                }
            }
        }
    }
}
#endif
