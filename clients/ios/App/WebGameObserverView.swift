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
    @Published var isFullGameMode: Bool = false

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

/// Strictly read-only WKWebView observer:
/// - Conforms to WKNavigationDelegate + WKUIDelegate so `target="_blank"`, `window.open(...)`,
///   and JS alert/confirm dialogs work reliably in slot lobbies like 1shh2.org.
/// - Forces mobile viewport (`preferredContentMode = .mobile`) and captures periodic snapshots
///   without injecting JavaScript or automating any clicks/bets.
@MainActor
final class WebGameObserverModel: NSObject, ObservableObject, WKNavigationDelegate, WKUIDelegate {
    @Published var urlInput: String = "https://1shh2.org/"
    @Published var currentUrl: String = "https://1shh2.org/"
    @Published var pageTitle: String = ""
    @Published var canGoBack: Bool = false
    @Published var canGoForward: Bool = false
    @Published var isLoading: Bool = false
    @Published var isObserving: Bool = true
    @Published var liveStatusText: String = "Sẵn sàng quan sát Web Game"
    @Published var showDetailSheet: Bool = false

    // JavaScript alert/confirm bridge state so site prompts never stall taps
    @Published var jsAlertMessage: String?
    @Published var jsConfirmMessage: String?
    private var jsAlertCompletion: (() -> Void)?
    private var jsConfirmCompletion: ((Bool) -> Void)?

    fileprivate weak var webView: WKWebView?
    private var hasLoadedInitialUrl = false
    private let analyzer = VisionOcrAnalyzer(maxDimension: 960)
    private var isCapturingFrame = false
    private var remoteSessionId: String? = AppGroupStore.loadSessionId()

    func attach(webView: WKWebView) {
        let isSameInstance = (self.webView === webView)
        self.webView = webView
        webView.navigationDelegate = self
        webView.uiDelegate = self
        webView.scrollView.contentInsetAdjustmentBehavior = .automatic
        if !isSameInstance && !hasLoadedInitialUrl {
            hasLoadedInitialUrl = true
            loadUrl(urlInput)
        }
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

    func dismissJsAlert() {
        let completion = jsAlertCompletion
        jsAlertCompletion = nil
        jsAlertMessage = nil
        completion?()
    }

    func resolveJsConfirm(_ accepted: Bool) {
        let completion = jsConfirmCompletion
        jsConfirmCompletion = nil
        jsConfirmMessage = nil
        completion?(accepted)
    }

    // MARK: - WKNavigationDelegate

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

    func webView(_ webView: WKWebView, didFailProvisionalNavigation navigation: WKNavigation!, withError error: Error) {
        syncNavigationState(webView, loading: false)
        liveStatusText = "Không mở được trang: \(error.localizedDescription)"
    }

    // MARK: - WKUIDelegate (handles target="_blank" / window.open game launches & JS dialogs)

    func webView(
        _ webView: WKWebView,
        createWebViewWith configuration: WKWebViewConfiguration,
        for navigationAction: WKNavigationAction,
        windowFeatures: WKWindowFeatures
    ) -> WKWebView? {
        if navigationAction.targetFrame == nil || navigationAction.targetFrame?.isMainFrame == false {
            webView.load(navigationAction.request)
        }
        return nil
    }

    func webView(
        _ webView: WKWebView,
        runJavaScriptAlertPanelWithMessage message: String,
        initiatedByFrame frame: WKFrameInfo,
        completionHandler: @escaping () -> Void
    ) {
        jsAlertCompletion?()
        jsAlertCompletion = completionHandler
        jsAlertMessage = message
    }

    func webView(
        _ webView: WKWebView,
        runJavaScriptConfirmPanelWithMessage message: String,
        initiatedByFrame frame: WKFrameInfo,
        completionHandler: @escaping (Bool) -> Void
    ) {
        jsConfirmCompletion?(false)
        jsConfirmCompletion = completionHandler
        jsConfirmMessage = message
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
        config.preferences.javaScriptCanOpenWindowsAutomatically = true
        config.allowsInlineMediaPlayback = true
        config.mediaTypesRequiringUserActionForPlayback = []
        config.defaultWebpagePreferences.preferredContentMode = .mobile

        let webView = WKWebView(frame: .zero, configuration: config)
        webView.customUserAgent = "Mozilla/5.0 (iPhone; CPU iPhone OS 17_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/17.0 Mobile/15E148 Safari/604.1"
        webView.allowsBackForwardNavigationGestures = true
        webView.scrollView.contentInsetAdjustmentBehavior = .automatic
        model.attach(webView: webView)
        return webView
    }

    func updateUIView(_ uiView: WKWebView, context: Context) {
        // Keep delegates wired without reloading when parent SwiftUI state toggles full-game mode.
        uiView.navigationDelegate = model
        uiView.uiDelegate = model
    }
}

struct WebGameObserverView: View {
    @ObservedObject var sharedState: SharedObserverState
    @StateObject private var webModel = WebGameObserverModel()

    @State private var pillOffset: CGSize = CGSize(width: 12, height: 12)
    @GestureState private var dragTranslation: CGSize = .zero

    private let captureTimer = Timer.publish(every: 0.9, on: .main, in: .common).autoconnect()

    var body: some View {
        GeometryReader { geo in
            ZStack(alignment: .topLeading) {
                VStack(spacing: 0) {
                    if !sharedState.isFullGameMode {
                        urlBar
                        liveAiHudStrip
                    }
                    WebViewContainer(model: webModel)
                        .id("persistent-slot-webview")
                        .frame(maxWidth: .infinity, maxHeight: .infinity)
                        .ignoresSafeArea(.keyboard, edges: .bottom)
                        .ignoresSafeArea(.container, edges: sharedState.isFullGameMode ? .bottom : [])
                }

                if sharedState.isFullGameMode {
                    floatingMiniAiPill(containerSize: geo.size)
                }
            }
            .frame(maxWidth: .infinity, maxHeight: .infinity)
            .ignoresSafeArea(.container, edges: sharedState.isFullGameMode ? .bottom : [])
        }
        .background(Color(red: 0.04, green: 0.06, blue: 0.10))
        .onReceive(captureTimer) { _ in
            webModel.captureAndAnalyzeTick(sharedState: sharedState)
        }
        .alert("Thông báo từ trang game", isPresented: Binding(
            get: { webModel.jsAlertMessage != nil },
            set: { if !$0 { webModel.dismissJsAlert() } }
        )) {
            Button("OK") { webModel.dismissJsAlert() }
        } message: {
            Text(webModel.jsAlertMessage ?? "")
        }
        .alert("Xác nhận từ trang game", isPresented: Binding(
            get: { webModel.jsConfirmMessage != nil },
            set: { if !$0 { webModel.resolveJsConfirm(false) } }
        )) {
            Button("Đồng ý") { webModel.resolveJsConfirm(true) }
            Button("Hủy", role: .cancel) { webModel.resolveJsConfirm(false) }
        } message: {
            Text(webModel.jsConfirmMessage ?? "")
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
            Image("SlotIntelLogo")
                .resizable()
                .scaledToFit()
                .frame(width: 22, height: 22)
                .clipShape(RoundedRectangle(cornerRadius: 6))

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
                .padding(.vertical, 5)
                .background(Color.white.opacity(0.08))
                .foregroundColor(.white)
                .font(.caption)
                .cornerRadius(8)

            Button("Đi") { webModel.loadUrl(webModel.urlInput) }
                .font(.caption.weight(.bold))
                .lineLimit(1)
                .fixedSize(horizontal: true, vertical: false)
                .buttonStyle(.borderedProminent)

            Button(action: { webModel.reload() }) {
                Image(systemName: webModel.isLoading ? "xmark" : "arrow.clockwise")
            }
        }
        .padding(.horizontal, 10)
        .padding(.vertical, 6)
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
        let isErrorStatus = webModel.liveStatusText.hasPrefix("Lỗi") || webModel.liveStatusText.hasPrefix("Không mở")

        return VStack(alignment: .leading, spacing: 5) {
            HStack(spacing: 6) {
                Text(gameName)
                    .font(.caption.weight(.bold))
                    .foregroundColor(.white)
                    .lineLimit(1)
                    .minimumScaleFactor(0.8)
                Text("• \(spins)v")
                    .font(.caption2.weight(.semibold))
                    .foregroundColor(.cyan)
                    .lineLimit(1)
                    .fixedSize(horizontal: true, vertical: false)
                Text("• Dư: \(StateFormatter.formatCurrency(snap.session?.currentBankroll))")
                    .font(.caption2.weight(.semibold))
                    .foregroundColor(.mint)
                    .lineLimit(1)
                    .fixedSize(horizontal: true, vertical: false)
                Spacer(minLength: 4)
                Button(action: { webModel.isObserving.toggle() }) {
                    Image(systemName: webModel.isObserving ? "eye.fill" : "eye.slash")
                        .foregroundColor(webModel.isObserving ? .green : .orange)
                }
                .fixedSize(horizontal: true, vertical: false)

                Button("Thu nhỏ") {
                    withAnimation(.easeInOut(duration: 0.2)) {
                        sharedState.isFullGameMode = true
                    }
                }
                .font(.caption2.weight(.bold))
                .lineLimit(1)
                .fixedSize(horizontal: true, vertical: false)
                .padding(.horizontal, 8)
                .padding(.vertical, 4)
                .background(Color.white.opacity(0.14))
                .foregroundColor(.white)
                .cornerRadius(6)

                Button("Chi tiết") {
                    webModel.showDetailSheet = true
                }
                .font(.caption2.weight(.bold))
                .lineLimit(1)
                .fixedSize(horizontal: true, vertical: false)
                .padding(.horizontal, 8)
                .padding(.vertical, 4)
                .background(Color.blue.opacity(0.75))
                .foregroundColor(.white)
                .cornerRadius(6)
            }

            HStack(spacing: 6) {
                Text(action)
                    .font(.caption2.weight(.bold))
                    .foregroundColor(.white)
                    .lineLimit(1)
                    .fixedSize(horizontal: true, vertical: false)
                    .padding(.horizontal, 8)
                    .padding(.vertical, 4)
                    .background(actionBadgeColor(action))
                    .cornerRadius(6)

                Text("Quay: \(StateFormatter.formatCurrency(betAmount))")
                    .font(.caption2.weight(.bold))
                    .foregroundColor(.green)
                    .lineLimit(1)
                    .fixedSize(horizontal: true, vertical: false)
                    .padding(.horizontal, 7)
                    .padding(.vertical, 4)
                    .background(Color.white.opacity(0.08))
                    .cornerRadius(6)

                Text("Mua Hũ: \(buyDecision)")
                    .font(.caption2.weight(.bold))
                    .foregroundColor(buyDecision == "KHÔNG NÊN MUA HŨ" ? .red : .purple)
                    .lineLimit(1)
                    .minimumScaleFactor(0.75)
                    .padding(.horizontal, 7)
                    .padding(.vertical, 4)
                    .background(Color.white.opacity(0.08))
                    .cornerRadius(6)
            }

            if isErrorStatus {
                Text(webModel.liveStatusText)
                    .font(.caption2)
                    .foregroundColor(.orange)
                    .lineLimit(1)
            }
        }
        .padding(.horizontal, 10)
        .padding(.vertical, 6)
        .background(Color(red: 0.06, green: 0.09, blue: 0.14))
        .overlay(
            Rectangle()
                .frame(height: 1)
                .foregroundColor(Color.white.opacity(0.12)),
            alignment: .bottom
        )
    }

    private func floatingMiniAiPill(containerSize: CGSize) -> some View {
        let snap = sharedState.snapshot
        let simple = snap.resolvedSimpleDecision
        let rec = snap.recommendation
        let action = simple?.betAction ?? (rec?.parsedStatus.rawValue ?? RecommendationStatus.keep.rawValue)
        let betAmount = simple?.recommendedBetAmount ?? rec?.suggestedBet ?? rec?.currentBet
        let buyDecision = simple?.buyBonusDecision ?? "CHƯA ĐỦ DỮ LIỆU MUA HŨ"

        let maxX = max(4, containerSize.width - 290)
        let maxY = max(4, containerSize.height - 76)
        let clampedX = min(max(4, pillOffset.width + dragTranslation.width), maxX)
        let clampedY = min(max(4, pillOffset.height + dragTranslation.height), maxY)

        return VStack(alignment: .leading, spacing: 4) {
            HStack(spacing: 6) {
                Image("SlotIntelLogo")
                    .resizable()
                    .scaledToFit()
                    .frame(width: 22, height: 22)
                    .clipShape(RoundedRectangle(cornerRadius: 5))

                Text(action)
                    .font(.caption2.weight(.bold))
                    .foregroundColor(.white)
                    .lineLimit(1)
                    .fixedSize(horizontal: true, vertical: false)
                    .padding(.horizontal, 6)
                    .padding(.vertical, 3)
                    .background(actionBadgeColor(action))
                    .cornerRadius(5)

                Text("Quay \(StateFormatter.formatCurrency(betAmount))")
                    .font(.caption2.weight(.bold))
                    .foregroundColor(.green)
                    .lineLimit(1)
                    .fixedSize(horizontal: true, vertical: false)

                Button("Phóng lớn") {
                    withAnimation(.easeInOut(duration: 0.2)) {
                        sharedState.isFullGameMode = false
                    }
                }
                .font(.caption2.weight(.bold))
                .lineLimit(1)
                .fixedSize(horizontal: true, vertical: false)
                .padding(.horizontal, 6)
                .padding(.vertical, 3)
                .background(Color.white.opacity(0.16))
                .foregroundColor(.white)
                .cornerRadius(5)

                Button("Chi tiết") {
                    webModel.showDetailSheet = true
                }
                .font(.caption2.weight(.bold))
                .lineLimit(1)
                .fixedSize(horizontal: true, vertical: false)
                .padding(.horizontal, 6)
                .padding(.vertical, 3)
                .background(Color.blue.opacity(0.8))
                .foregroundColor(.white)
                .cornerRadius(5)
            }

            Text("Hũ: \(buyDecision)")
                .font(.caption2.weight(.semibold))
                .foregroundColor(buyDecision == "KHÔNG NÊN MUA HŨ" ? .red : .cyan)
                .lineLimit(1)
                .minimumScaleFactor(0.8)
        }
        .padding(.horizontal, 10)
        .padding(.vertical, 7)
        .background(Color(red: 0.06, green: 0.09, blue: 0.14).opacity(0.92))
        .cornerRadius(12)
        .overlay(
            RoundedRectangle(cornerRadius: 12)
                .stroke(Color.white.opacity(0.22), lineWidth: 1)
        )
        .shadow(color: .black.opacity(0.45), radius: 6, x: 0, y: 3)
        .offset(x: clampedX, y: clampedY)
        .gesture(
            DragGesture(minimumDistance: 6)
                .updating($dragTranslation) { value, state, _ in
                    state = value.translation
                }
                .onEnded { value in
                    pillOffset.width = min(max(4, pillOffset.width + value.translation.width), maxX)
                    pillOffset.height = min(max(4, pillOffset.height + value.translation.height), maxY)
                }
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
