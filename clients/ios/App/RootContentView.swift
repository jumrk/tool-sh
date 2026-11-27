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
    @State private var serverUrlInput: String = AppGroupStore.loadServerURLString()
    @State private var selectedGameHint: String = AppGroupStore.loadGameHint() ?? ""
    @State private var connectionStatus: String = "Chưa kiểm tra kết nối"
    @State private var isConnected: Bool = false
    @State private var broadcastStatus: String = AppGroupStore.loadBroadcastStatus()
    @State private var snapshot: AnalysisSnapshot = AppGroupStore.loadLatestSnapshot() ?? AnalysisSnapshot()
    @State private var sseTask: Task<Void, Never>?

    private let refreshTimer = Timer.publish(every: 1.5, on: .main, in: .common).autoconnect()

    var body: some View {
        NavigationView {
            ScrollView {
                VStack(alignment: .leading, spacing: 14) {
                    connectionSection
                    replayKitPickerSection
                    DashboardOverlayView(snapshot: snapshot, isStreaming: isConnected)
                }
                .padding(16)
            }
            .background(Color(red: 0.04, green: 0.06, blue: 0.10).ignoresSafeArea())
            .navigationTitle("SlotIntel iPhone")
            .navigationBarTitleDisplayMode(.inline)
        }
        .onAppear {
            startLiveSync()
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

    private var connectionSection: some View {
        VStack(alignment: .leading, spacing: 8) {
            Text("Kết nối AI Server (PC / LAN)")
                .font(.caption.weight(.bold))
                .foregroundColor(.gray)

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

            HStack {
                Circle()
                    .fill(isConnected ? Color.green : Color.orange)
                    .frame(width: 8, height: 8)
                Text(connectionStatus)
                    .font(.caption)
                    .foregroundColor(.white.opacity(0.85))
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
                Text("Nhấn nút xanh bên trái → chọn \"SlotIntel Broadcast\" → Bắt đầu truyền phát. Khi mở game, ReplayKit tự gửi chữ OCR về PC.")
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
            connectionStatus = "Không kết nối được PC: \(error.localizedDescription)"
        }
    }

    private func startLiveSync() {
        sseTask?.cancel()
        AppGroupStore.saveServerURL(serverUrlInput)
        let url = AppGroupStore.loadServerURL()
        sseTask = Task {
            await checkServerHealth()
            let client = AnalysisApiClient(baseURL: url)
            while !Task.isCancelled {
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
