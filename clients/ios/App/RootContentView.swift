#if os(iOS)
import Combine
import ReplayKit
import SlotIntelIOS
import SwiftUI
import UIKit

struct BroadcastPickerRepresentable: UIViewRepresentable {
    let preferredExtension: String

    func makeUIView(context: Context) -> RPSystemBroadcastPickerView {
        let picker = RPSystemBroadcastPickerView(frame: CGRect(x: 0, y: 0, width: 56, height: 56))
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
    @State private var analysisMode: AnalysisMode = AppGroupStore.loadAnalysisMode()
    @State private var serverUrlInput: String = AppGroupStore.loadServerURLString()
    @State private var selectedGameHint: String = AppGroupStore.loadGameHint() ?? ""
    @State private var connectionStatus: String = "Chưa kiểm tra kết nối"
    @State private var isConnected: Bool = false
    @State private var broadcastStatus: String = AppGroupStore.loadBroadcastStatus()
    @State private var snapshot: AnalysisSnapshot = AppGroupStore.loadLatestSnapshot() ?? AnalysisSnapshot()
    @State private var sseTask: Task<Void, Never>?

    private let refreshTimer = Timer.publish(every: 1.0, on: .main, in: .common).autoconnect()

    var body: some View {
        NavigationView {
            ScrollView {
                VStack(alignment: .leading, spacing: 14) {
                    modeSection
                    replayKitPickerSection
                    DashboardOverlayView(
                        snapshot: snapshot,
                        isStreaming: analysisMode == .standalone || isConnected
                    )
                }
                .padding(16)
            }
            .background(Color(red: 0.04, green: 0.06, blue: 0.10).ignoresSafeArea())
            .navigationTitle("SlotIntel iPhone")
            .navigationBarTitleDisplayMode(.inline)
        }
        .onAppear {
            syncModeLifecycle()
        }
        .onDisappear {
            sseTask?.cancel()
        }
        .onReceive(refreshTimer) { _ in
            if let cached = AppGroupStore.loadLatestSnapshot() {
                snapshot = cached
            }
            broadcastStatus = AppGroupStore.loadBroadcastStatus()
        }
    }

    private var modeSection: some View {
        VStack(alignment: .leading, spacing: 10) {
            Text("CHẾ ĐỘ HOẠT ĐỘNG")
                .font(.caption.weight(.bold))
                .foregroundColor(.gray)

            Picker("Chế độ phân tích", selection: $analysisMode) {
                Text("Trên iPhone (Offline)").tag(AnalysisMode.standalone)
                Text("Qua PC / Server").tag(AnalysisMode.remoteServer)
            }
            .pickerStyle(.segmented)
            .onChange(of: analysisMode) { newMode in
                AppGroupStore.saveAnalysisMode(newMode)
                syncModeLifecycle()
            }

            if analysisMode == .standalone {
                HStack {
                    VStack(alignment: .leading, spacing: 2) {
                        Text("Chạy hoàn toàn trên iPhone (Offline)")
                            .font(.subheadline.weight(.semibold))
                            .foregroundColor(.green)
                        Text("Không cần mở PC hay kết nối mạng. ReplayKit + Vision OCR phân tích trực tiếp tại máy.")
                            .font(.caption2)
                            .foregroundColor(.white.opacity(0.75))
                    }
                    Spacer()
                    Button("Phiên mới") {
                        AppGroupStore.resetStandaloneSession()
                        snapshot = AnalysisSnapshot()
                        broadcastStatus = AppGroupStore.loadBroadcastStatus()
                    }
                    .buttonStyle(.bordered)
                    .tint(.orange)
                }
            } else {
                VStack(alignment: .leading, spacing: 8) {
                    HStack(spacing: 8) {
                        TextField("http://172.20.10.3:3456", text: $serverUrlInput)
                            .textInputAutocapitalization(.never)
                            .autocorrectionDisabled()
                            .keyboardType(.URL)
                            .padding(10)
                            .background(Color.white.opacity(0.08))
                            .foregroundColor(.white)
                            .cornerRadius(8)

                        Button("Kiểm tra") {
                            AppGroupStore.saveServerURL(serverUrlInput)
                            Task { await checkServerHealth() }
                            startLiveSync()
                        }
                        .buttonStyle(.borderedProminent)
                    }

                    HStack {
                        Circle()
                            .fill(isConnected ? Color.green : Color.orange)
                            .frame(width: 8, height: 8)
                        Text(connectionStatus)
                            .font(.caption)
                            .foregroundColor(.white.opacity(0.85))
                    }
                }
            }

            Picker("Game gợi ý", selection: $selectedGameHint) {
                Text("Tự động nhận diện").tag("")
                Text("Đường Mạt Chược 2 (PG)").tag("PG-MahjongWays2")
                Text("Gates of Olympus (PP)").tag("PP-Gates")
                Text("Super Ace (JILI)").tag("JILI-SuperAce")
            }
            .pickerStyle(.menu)
            .onChange(of: selectedGameHint) { newValue in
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
                Text("1 chạm: Bắt đầu đọc màn hình iPhone")
                    .font(.subheadline.weight(.bold))
                    .foregroundColor(.white)
                Text("Nhấn nút xanh bên trái → chọn \"SlotIntel Broadcast\" → Bắt đầu truyền phát. Khi bạn mở game trên iPhone, hệ thống tự đọc và cập nhật.")
                    .font(.caption2)
                    .foregroundColor(.white.opacity(0.75))
                Text("Trạng thái: \(broadcastStatus)")
                    .font(.caption2.weight(.semibold))
                    .foregroundColor(.cyan)
            }
        }
        .padding(12)
        .background(Color(red: 0.09, green: 0.12, blue: 0.18))
        .cornerRadius(12)
    }

    private func syncModeLifecycle() {
        if analysisMode == .standalone {
            sseTask?.cancel()
            sseTask = nil
            isConnected = true
        } else {
            startLiveSync()
        }
    }

    private func checkServerHealth() async {
        guard let base = URL(string: serverUrlInput.trimmingCharacters(in: .whitespacesAndNewlines)) else {
            connectionStatus = "URL không hợp lệ"
            isConnected = false
            return
        }
        do {
            let (_, response) = try await URLSession.shared.data(from: base.appendingPathComponent("api/health"))
            if let http = response as? HTTPURLResponse, (200..<300).contains(http.statusCode) {
                isConnected = true
                connectionStatus = "Đã kết nối \(base.absoluteString)"
            } else {
                isConnected = false
                connectionStatus = "Server phản hồi lỗi"
            }
        } catch {
            isConnected = false
            connectionStatus = "Không kết nối được Server: \(error.localizedDescription)"
        }
    }

    private func startLiveSync() {
        sseTask?.cancel()
        AppGroupStore.saveServerURL(serverUrlInput)
        let url = AppGroupStore.loadServerURL()
        sseTask = Task {
            await checkServerHealth()
            let client = AnalysisApiClient(baseURL: url)
            while !Task.isCancelled && AppGroupStore.loadAnalysisMode() == .remoteServer {
                do {
                    try await client.streamEvents(sessionId: AppGroupStore.loadSessionId()) { incoming in
                        await MainActor.run {
                            snapshot = incoming
                            isConnected = true
                            AppGroupStore.saveLatestSnapshot(incoming)
                        }
                    }
                } catch {
                    if Task.isCancelled { break }
                    await MainActor.run {
                        isConnected = false
                    }
                    try? await Task.sleep(nanoseconds: 2_000_000_000)
                }
            }
        }
    }
}
#endif
