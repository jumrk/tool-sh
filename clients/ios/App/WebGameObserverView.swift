#if os(iOS)
import Combine
import SlotIntelIOS
import SwiftUI
import UIKit
import WebKit

/// Shared state across the 3 main tabs so Web Game + AI, Phân tích AI, and Cài đặt stay synchronized.
@MainActor
final class SharedObserverState: ObservableObject {
    @Published var analysisMode: AnalysisMode = AppGroupStore.loadAnalysisMode()
    @Published var serverUrlInput: String = AppGroupStore.loadServerURLString()
    @Published var selectedGameHint: String = AppGroupStore.loadGameHint() ?? ""
    @Published var connectionStatus: String = "Chưa kiểm tra kết nối"
    @Published var isConnected: Bool = false
    @Published var broadcastStatus: String = AppGroupStore.loadBroadcastStatus()
    @Published var snapshot: AnalysisSnapshot = AppGroupStore.loadLatestSnapshot() ?? AnalysisSnapshot()

    let extractor = StandaloneOcrExtractor(settleFramesRequired: 2)
    var engine = StandaloneAnalysisEngine(initialStates: AppGroupStore.loadStandaloneStates())

    func resetSession() {
        AppGroupStore.resetStandaloneSession()
        extractor.reset()
        engine.reset()
        snapshot = AnalysisSnapshot()
        broadcastStatus = AppGroupStore.loadBroadcastStatus()
    }

    func reloadFromStore() {
        if let cached = AppGroupStore.loadLatestSnapshot() {
            snapshot = cached
        }
        broadcastStatus = AppGroupStore.loadBroadcastStatus()
    }
}

/// Strictly read-only WKWebView observer: captures periodic UI snapshots of the game viewport,
/// runs VisionOcrAnalyzer + OnDeviceSymbolVisionAnalyzer + StandaloneOcrExtractor + StandaloneAnalysisEngine
/// directly inside the main app (works with Sideloadly even without ReplayKit .appex!).
/// NEVER injects JavaScript and NEVER automates clicks or bets.
@MainActor
final class WebGameObserverModel: NSObject, ObservableObject, WKNavigationDelegate {
    @Published var urlInput: String = "https://1shh2.org/"
    @Published var currentUrl: String = "https://1shh2.org/"
    @Published var pageTitle: String = ""
    @Published var canGoBack: Bool = false
    @Published var canGoForward: Bool = false
    @Published var isLoading: Bool = false
    @Published var isObserving: Bool = true
    @Published var liveStatusText: String = "Sẵn sàng quan sát Web Game"
    @Published var showDetailSheet: Bool = false

    fileprivate weak var webView: WKWebView?
    private let analyzer = VisionOcrAnalyzer(maxDimension: 960)
    private var isCapturingFrame = false
    private var remoteSessionId: String? = AppGroupStore.loadSessionId()

    func attach(webView: WKWebView) {
        self.webView = webView
        webView.navigationDelegate = self
        loadUrl(urlInput)
    }

    func loadUrl(_ raw: String) {
        let trimmed = raw.trimmingCharacters(in: .whitespacesAndNewlines)
        guard !trimmed.isEmpty else { return }
        let normalized = (trimmed.hasPrefix("http://") || trimmed.hasPrefix("https://"))
            ? trimmed
            : "https://\(trimmed)"
        urlInput = normalized
        guard let url = URL(string: normalized) else {
            liveStatusText = "URL không hợp lệ"
            return
        }
        webView?.load(URLRequest(url: url))
    }

    func goBack() { webView?.goBack() }
    func goForward() { webView?.goForward() }
    func reload() { webView?.reload() }

    func webView(_ webView: WKWebView, didStartProvisionalNavigation navigation: WKNavigation!) {
        syncNavigationState(webView, loading: true)
    }

    func webView(_ webView: WKWebView, didFinish navigation: WKNavigation!) {
        syncNavigationState(webView, loading: false)
    }

    func webView(_ webView: WKWebView, didFail navigation: WKNavigation!, withError error: Error) {
        syncNavigationState(webView, loading: false)
        liveStatusText = "Lỗi tải trang: \(error.localizedDescription)"
    }

    private func syncNavigationState(_ webView: WKWebView, loading: Bool) {
        isLoading = loading
        canGoBack = webView.canGoBack
        canGoForward = webView.canGoForward
        pageTitle = webView.title ?? ""
        if let abs = webView.url?.absoluteString {
            currentUrl = abs
            urlInput = abs
        }
    }

    func captureAndAnalyzeTick(sharedState: SharedObserverState) {
        guard isObserving, !isCapturingFrame, let webView else { return }
        guard webView.bounds.width > 40, webView.bounds.height > 40 else { return }

        isCapturingFrame = true
        let config = WKSnapshotConfiguration()
        config.snapshotWidth = 720
        config.afterScreenUpdates = false

        webView.takeSnapshot(with: config) { [weak self] image, error in
            guard let self else { return }
            if let error {
                Task { @MainActor in
                    self.isCapturingFrame = false
                    self.liveStatusText = "Snapshot chờ: \(error.localizedDescription)"
                }
                return
            }

            guard let cgImage = image?.cgImage else {
                Task { @MainActor in
                    self.isCapturingFrame = false
                }
                return
            }

            let titleSnapshot = webView.title
            let gameHint = sharedState.selectedGameHint.isEmpty ? nil : sharedState.selectedGameHint
            let mode = sharedState.analysisMode
            let serverUrl = AppGroupStore.loadServerURL()

            Task {
                defer {
                    Task { @MainActor in
                        self.isCapturingFrame = false
                    }
                }

                do {
                    let summary = try await self.analyzer.analyzeCGImage(cgImage)

                    if mode == .remoteServer {
                        let client = AnalysisApiClient(baseURL: serverUrl)
                        let req = VisionFrameRequest(
                            sessionId: self.remoteSessionId,
                            platform: "ios",
                            format: "ocr",
                            width: summary.width,
                            height: summary.height,
                            frameBase64: nil,
                            ocrLines: summary.ocrLines,
                            windowTitle: titleSnapshot ?? "iOS In-App WebGame",
                            gameHint: gameHint
                        )
                        let response = try await client.sendVisionFrame(req)
                        await MainActor.run {
                            if let sid = response.sessionId, !sid.isEmpty {
                                self.remoteSessionId = sid
                                AppGroupStore.saveSessionId(sid)
                            }
                            if let analysis = response.analysis {
                                sharedState.snapshot = analysis
                                AppGroupStore.saveLatestSnapshot(analysis)
                            }
                            sharedState.isConnected = true
                            self.liveStatusText = "Server • \(response.game?.gameName ?? "Đang đọc") • \(summary.ocrLines.count) OCR"
                        }
                        return
                    }

                    // Standalone Offline Mode (100% on-device)
                    await MainActor.run {
                        let extracted = sharedState.extractor.process(
                            ocrLines: summary.ocrLines,
                            cgImage: summary.cgImage,
                            imageWidth: summary.width,
                            imageHeight: summary.height,
                            windowTitle: titleSnapshot,
                            gameHint: gameHint
                        )

                        if let spin = extracted.emittedSpin {
                            let updated = sharedState.engine.ingestSpin(spin)
                            sharedState.snapshot = updated
                            AppGroupStore.saveStandaloneStates(sharedState.engine.allStates())
                            AppGroupStore.saveLatestSnapshot(updated)
                        } else if let existing = sharedState.engine.state(for: extracted.game.gameId) {
                            let updated = sharedState.engine.buildSnapshot(for: existing)
                            sharedState.snapshot = updated
                            AppGroupStore.saveLatestSnapshot(updated)
                        }

                        let symTotal = extracted.visualGrid?.symbolCounts.values.reduce(0, +) ?? 0
                        self.liveStatusText = "\(extracted.game.gameName) • \(extracted.state.rawValue) (\(summary.ocrLines.count) OCR, \(symTotal) ô)"
                    }
                } catch {
                    await MainActor.run {
                        self.liveStatusText = "OCR đang chờ khung hình: \(error.localizedDescription)"
                    }
                }
            }
        }
    }
}

private struct WebViewContainer: UIViewRepresentable {
    @ObservedObject var model: WebGameObserverModel

    func makeUIView(context: Context) -> WKWebView {
        let config = WKWebViewConfiguration()
        config.allowsInlineMediaPlayback = true
        let webView = WKWebView(frame: .zero, configuration: config)
        webView.allowsBackForwardNavigationGestures = true
        model.attach(webView: webView)
        return webView
    }

    func updateUIView(_ uiView: WKWebView, context: Context) {}
}

struct WebGameObserverView: View {
    @ObservedObject var sharedState: SharedObserverState
    @StateObject private var webModel = WebGameObserverModel()

    private let captureTimer = Timer.publish(every: 0.9, on: .main, in: .common).autoconnect()

    var body: some View {
        VStack(spacing: 0) {
            urlBar
            liveAiHudStrip
            WebViewContainer(model: webModel)
                .ignoresSafeArea(.keyboard, edges: .bottom)
        }
        .background(Color(red: 0.04, green: 0.06, blue: 0.10))
        .onReceive(captureTimer) { _ in
            webModel.captureAndAnalyzeTick(sharedState: sharedState)
        }
        .sheet(isPresented: $webModel.showDetailSheet) {
            NavigationView {
                ScrollView {
                    DashboardOverlayView(
                        snapshot: sharedState.snapshot,
                        isStreaming: webModel.isObserving
                    )
                    .padding(14)
                }
                .background(Color(red: 0.04, green: 0.06, blue: 0.10).ignoresSafeArea())
                .navigationTitle("Phân tích chi tiết AI")
                .navigationBarTitleDisplayMode(.inline)
                .toolbar {
                    ToolbarItem(placement: .navigationBarTrailing) {
                        Button("Đóng") { webModel.showDetailSheet = false }
                    }
                }
            }
        }
    }

    private var urlBar: some View {
        HStack(spacing: 6) {
            Button(action: { webModel.goBack() }) {
                Image(systemName: "chevron.left")
            }
            .disabled(!webModel.canGoBack)

            Button(action: { webModel.goForward() }) {
                Image(systemName: "chevron.right")
            }
            .disabled(!webModel.canGoForward)

            TextField("https://1shh2.org/", text: $webModel.urlInput)
                .textInputAutocapitalization(.never)
                .autocorrectionDisabled()
                .keyboardType(.URL)
                .submitLabel(.go)
                .onSubmit { webModel.loadUrl(webModel.urlInput) }
                .padding(.horizontal, 8)
                .padding(.vertical, 6)
                .background(Color.white.opacity(0.08))
                .foregroundColor(.white)
                .font(.caption)
                .cornerRadius(8)

            Button("Đi") { webModel.loadUrl(webModel.urlInput) }
                .font(.caption.weight(.bold))
                .buttonStyle(.borderedProminent)

            Button(action: { webModel.reload() }) {
                Image(systemName: webModel.isLoading ? "xmark" : "arrow.clockwise")
            }
        }
        .padding(.horizontal, 10)
        .padding(.vertical, 8)
        .background(Color(red: 0.08, green: 0.10, blue: 0.16))
        .foregroundColor(.white)
    }

    private var liveAiHudStrip: some View {
        let snap = sharedState.snapshot
        let simple = snap.resolvedSimpleDecision
        let rec = snap.recommendation
        let action = simple?.betAction ?? (rec?.parsedStatus.rawValue ?? RecommendationStatus.keep.rawValue)
        let betAmount = simple?.recommendedBetAmount ?? rec?.suggestedBet ?? rec?.currentBet
        let buyDecision = simple?.buyBonusDecision ?? "CHƯA ĐỦ DỮ LIỆU MUA HŨ"
        let spins = snap.session?.resolvedSpinCount ?? 0
        let gameName = snap.session?.gameName ?? (webModel.pageTitle.isEmpty ? "Chưa nhận diện" : webModel.pageTitle)

        return VStack(alignment: .leading, spacing: 5) {
            HStack(spacing: 8) {
                Text(gameName)
                    .font(.caption.weight(.bold))
                    .foregroundColor(.white)
                    .lineLimit(1)
                Text("• \(spins)v")
                    .font(.caption2.weight(.semibold))
                    .foregroundColor(.cyan)
                Text("• Dư: \(StateFormatter.formatCurrency(snap.session?.currentBankroll))")
                    .font(.caption2.weight(.semibold))
                    .foregroundColor(.mint)
                Text("• Cược: \(StateFormatter.formatCurrency(snap.session?.currentBet ?? rec?.currentBet))")
                    .font(.caption2)
                    .foregroundColor(.white.opacity(0.8))
                Spacer()
                Button(action: { webModel.isObserving.toggle() }) {
                    Image(systemName: webModel.isObserving ? "eye.fill" : "eye.slash")
                        .foregroundColor(webModel.isObserving ? .green : .orange)
                }
                Button("Chi tiết") {
                    webModel.showDetailSheet = true
                }
                .font(.caption2.weight(.bold))
                .padding(.horizontal, 8)
                .padding(.vertical, 4)
                .background(Color.blue.opacity(0.7))
                .foregroundColor(.white)
                .cornerRadius(6)
            }

            HStack(spacing: 6) {
                Text(action)
                    .font(.caption.weight(.bold))
                    .foregroundColor(.white)
                    .padding(.horizontal, 8)
                    .padding(.vertical, 4)
                    .background(actionBadgeColor(action))
                    .cornerRadius(6)

                Text("Quay: \(StateFormatter.formatCurrency(betAmount))")
                    .font(.caption.weight(.bold))
                    .foregroundColor(.green)
                    .padding(.horizontal, 7)
                    .padding(.vertical, 4)
                    .background(Color.white.opacity(0.08))
                    .cornerRadius(6)

                Text(buyDecision)
                    .font(.caption2.weight(.bold))
                    .foregroundColor(buyDecision == "KHÔNG NÊN MUA HŨ" ? .red : .purple)
                    .lineLimit(1)
                    .padding(.horizontal, 7)
                    .padding(.vertical, 4)
                    .background(Color.white.opacity(0.08))
                    .cornerRadius(6)
            }

            Text(simple?.plainReason ?? webModel.liveStatusText)
                .font(.caption2)
                .foregroundColor(.white.opacity(0.75))
                .lineLimit(1)
        }
        .padding(.horizontal, 10)
        .padding(.vertical, 7)
        .background(Color(red: 0.06, green: 0.09, blue: 0.14))
        .overlay(
            Rectangle()
                .frame(height: 1)
                .foregroundColor(Color.white.opacity(0.12)),
            alignment: .bottom
        )
    }

    private func actionBadgeColor(_ action: String) -> Color {
        switch action {
        case "NÂNG TIỀN": return .green
        case "GIẢM TIỀN": return .orange
        case "DỪNG CHƠI": return .red
        default: return .blue
        }
    }
}
#endif
