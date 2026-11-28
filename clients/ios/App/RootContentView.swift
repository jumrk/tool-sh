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
                    Label("Web Game + AI", systemImage: "safari")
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
            .navigationTitle("Phân tích AI")
            .navigationBarTitleDisplayMode(.inline)
        }
    }

    private var settingsTab: some View {
        NavigationView {
            ScrollView {
                VStack(alignment: .leading, spacing: 14) {
                    modeSection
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
                     ? "Hỗ trợ cả Web Game trong app & ReplayKit toàn màn hình."
                     : "Đang chạy bản Sideloadly (đọc trực tiếp từ tab Web Game + AI).")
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
                        Text("Không cần mở PC hay kết nối mạng. Apple Vision OCR & Symbol Vision phân tích trực tiếp tại máy.")
                            .font(.caption2)
                            .foregroundColor(.white.opacity(0.75))
                    }
                    Spacer()
                    Button("Phiên mới") {
                        sharedState.resetSession()
                    }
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

            Picker("Game gợi ý", selection: $sharedState.selectedGameHint) {
                Text("Tự động nhận diện (13+ game)").tag("")
                Text("Đường Mạt Chược 2 (PG)").tag("PG-MahjongWays2")
                Text("Đường Mạt Chược 1 (PG)").tag("PG-MahjongWays1")
                Text("Gates of Olympus (PP)").tag("PP-Gates")
                Text("Sweet Bonanza (PP)").tag("PP-SweetBonanza")
                Text("Super Ace (JILI)").tag("JILI-SuperAce")
                Text("Fortune Tiger (PG)").tag("PG-FortuneTiger")
                Text("Kho Báu Aztec (PG)").tag("PG-TreasuresOfAztec")
            }
            .pickerStyle(.menu)
            .onChange(of: sharedState.selectedGameHint) { newValue in
                AppGroupStore.saveGameHint(newValue.isEmpty ? nil : newValue)
            }
        }
        .padding(12)
        .background(Color(red: 0.09, green: 0.12, blue: 0.18))
        .cornerRadius(12)
    }

    private var replayKitPickerSection: some View {
        HStack(spacing: 12) {
            BroadcastPickerRepresentable(preferredExtension: "com.slotintel.ios.broadcast")
                .frame(width: 52, height: 52)
                .background(Color.blue)
                .clipShape(Circle())

            VStack(alignment: .leading, spacing: 3) {
                Text("ReplayKit: Đọc màn hình ngoài app")
                    .font(.subheadline.weight(.bold))
                    .foregroundColor(.white)
                Text("Nhấn nút xanh → chọn \"SlotIntel Broadcast\" → Bắt đầu truyền phát. Khi mở Safari hoặc app khác, hệ thống tự đọc OCR.")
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
            Text("Bản SlotIntel-unsigned.ipa được đóng gói không kèm appex để cài mượt qua Sideloadly. Hãy chơi trực tiếp tại tab \"Web Game + AI\" — ứng dụng tự chụp khung hình & phân tích OCR + hình ảnh ngay bên trong app.")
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
