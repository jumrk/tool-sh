#if os(iOS)
import Combine
import SlotIntelIOS
import SwiftUI
import UIKit
import WebKit

/// Shared state across the 3 main tabs so Web Bàn Baccarat + AI, Phân tích AI, and Cài đặt stay synchronized.
@MainActor
final class SharedObserverState: ObservableObject {
    @Published var analysisMode: AnalysisMode = AppGroupStore.loadAnalysisMode()
    @Published var serverUrlInput: String = AppGroupStore.loadServerURLString()
    @Published var selectedTableHint: String = AppGroupStore.loadTableHint() ?? ""
    @Published var connectionStatus: String = "Chưa kiểm tra kết nối"
    @Published var isConnected: Bool = false
    @Published var broadcastStatus: String = AppGroupStore.loadBroadcastStatus()
    @Published var snapshot: AnalysisSnapshot = AppGroupStore.loadLatestSnapshot() ?? AnalysisSnapshot()
    @Published var isFullGameMode: Bool = false
    @Published var geminiApiKeyInput: String = AppGroupStore.loadGeminiApiKey()
    @Published var geminiModel: String = AppGroupStore.loadGeminiModel()
    @Published var geminiEnabled: Bool = AppGroupStore.loadGeminiEnabled()
    @Published var geminiTestStatus: String = ""
    @Published var isTestingGemini: Bool = false

    let extractor = StandaloneBaccaratExtractor()
    var engine = StandaloneBaccaratEngine(initialStates: AppGroupStore.loadStandaloneStates())
    let geminiClient = GeminiAdvisorClient()
    private var lastGeminiSignature: String = ""

    func resetSession() {
        AppGroupStore.resetStandaloneSession()
        extractor.reset()
        engine.reset()
        lastGeminiSignature = ""
        snapshot = AnalysisSnapshot()
        broadcastStatus = AppGroupStore.loadBroadcastStatus()
    }

    func reloadFromStore() {
        if let cached = AppGroupStore.loadLatestSnapshot() {
            snapshot = cached
        }
        broadcastStatus = AppGroupStore.loadBroadcastStatus()
    }

    func triggerGeminiIfNeeded(force: Bool = false) {
        guard analysisMode == .standalone else { return }
        let apiKey = AppGroupStore.loadGeminiApiKey()
        guard geminiEnabled, apiKey.count > 8 else { return }

        let handsCount = snapshot.session?.resolvedHandCount ?? snapshot.roadmap?.totalHands ?? 0
        guard handsCount > 0 || !(snapshot.roadmap?.beadPlate.isEmpty ?? true) else { return }

        let shoe = snapshot.session?.shoeId ?? "shoe"
        let tail = snapshot.roadmap?.beadPlate.suffix(12).joined() ?? ""
        let sig = "\(shoe)|\(handsCount)|\(tail)|\(geminiModel)"
        guard force || sig != lastGeminiSignature else { return }

        lastGeminiSignature = sig
        let snapToAnalyze = snapshot
        let model = geminiModel

        let pendingAdvisor = GeminiAdvisorPayload(
            enabled: true,
            status: "pending",
            model: model,
            suggestedSide: snapToAnalyze.geminiAdvisor?.suggestedSide,
            confidence: snapToAnalyze.geminiAdvisor?.confidence,
            patternRead: snapToAnalyze.geminiAdvisor?.patternRead,
            vietnameseReason: "Gemini đang đọc bảng cầu...",
            guarantee: false
        )
        snapshot = snapToAnalyze.withGeminiMerged(geminiAdvisor: pendingAdvisor)

        Task {
            let enhanced = await geminiClient.enhance(
                snapshot: snapToAnalyze,
                apiKey: apiKey,
                preferredModel: model
            )
            await MainActor.run {
                if self.lastGeminiSignature == sig {
                    self.snapshot = enhanced
                    AppGroupStore.saveLatestSnapshot(enhanced)
                }
            }
        }
    }
}

/// Strictly read-only WKWebView observer for Baccarat tables (default https://sssh96.com/):
/// - Conforms to WKNavigationDelegate + WKUIDelegate (`target="_blank"`, `window.open`, JS dialogs).
/// - Forces Mobile Safari User-Agent + mobile viewport + GeometryReader full-screen bounds.
/// - Captures periodic snapshots without injecting JavaScript or automating bets.
@MainActor
final class WebGameObserverModel: NSObject, ObservableObject, WKNavigationDelegate, WKUIDelegate {
    @Published var urlInput: String = "https://sssh96.com/"
    @Published var currentUrl: String = "https://sssh96.com/"
    @Published var pageTitle: String = ""
    @Published var canGoBack: Bool = false
    @Published var canGoForward: Bool = false
    @Published var isLoading: Bool = false
    @Published var isObserving: Bool = true
    @Published var liveStatusText: String = "Sẵn sàng quan sát bàn Baccarat"
    @Published var showDetailSheet: Bool = false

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
            let tableHint = sharedState.selectedTableHint.isEmpty ? nil : sharedState.selectedTableHint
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
                            windowTitle: titleSnapshot ?? "iOS In-App Baccarat",
                            tableHint: tableHint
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
                            self.liveStatusText = "Server • \(response.table?.tableName ?? "Baccarat") • \(summary.ocrLines.count) OCR"
                        }
                        return
                    }

                    await MainActor.run {
                        let extracted = sharedState.extractor.process(
                            ocrLines: summary.ocrLines,
                            cgImage: summary.cgImage,
                            windowTitle: titleSnapshot,
                            tableHint: tableHint
                        )

                        for hand in extracted.emittedHands {
                            let updated = sharedState.engine.ingestHand(hand)
                            sharedState.snapshot = updated
                            AppGroupStore.saveStandaloneStates(sharedState.engine.allStates())
                            AppGroupStore.saveLatestSnapshot(updated)
                        }
                        if extracted.emittedHands.isEmpty,
                           let existing = sharedState.engine.state(for: extracted.table.tableId) {
                            let updated = sharedState.engine.buildSnapshot(for: existing)
                            sharedState.snapshot = updated
                            AppGroupStore.saveLatestSnapshot(updated)
                        }
                        sharedState.triggerGeminiIfNeeded()

                        let roadTotal = extracted.visualRoadmap?.detectedTotalFromGrid ?? 0
                        self.liveStatusText = "\(extracted.table.tableName) • \(extracted.state.rawValue) (\(summary.ocrLines.count) OCR, \(roadTotal) cầu)"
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
                        .id("persistent-baccarat-webview")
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
        .alert("Thông báo từ bàn Baccarat", isPresented: Binding(
            get: { webModel.jsAlertMessage != nil },
            set: { if !$0 { webModel.dismissJsAlert() } }
        )) {
            Button("OK") { webModel.dismissJsAlert() }
        } message: {
            Text(webModel.jsAlertMessage ?? "")
        }
        .alert("Xác nhận từ bàn Baccarat", isPresented: Binding(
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
                .navigationTitle("Phân tích chi tiết Baccarat AI")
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

            TextField("https://sssh96.com/", text: $webModel.urlInput)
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
        let action = simple?.betAction ?? "ĐẶT NHÀ CÁI (B)"
        let betAmount = simple?.recommendedBetAmount ?? rec?.suggestedBet ?? rec?.currentBet
        let evSummary = simple?.evSummary ?? "EV B 1.06% | P 1.24% | Tránh Hòa"
        let hands = snap.session?.resolvedHandCount ?? 0
        let tableName = snap.session?.resolvedTableName ?? (webModel.pageTitle.isEmpty ? "Baccarat (Tự động)" : webModel.pageTitle)
        let isErrorStatus = webModel.liveStatusText.hasPrefix("Lỗi") || webModel.liveStatusText.hasPrefix("Không mở")

        return VStack(alignment: .leading, spacing: 5) {
            HStack(spacing: 6) {
                Text(tableName)
                    .font(.caption.weight(.bold))
                    .foregroundColor(.white)
                    .lineLimit(1)
                    .minimumScaleFactor(0.8)
                Text("• \(hands) ván")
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

                Text("Cược: \(StateFormatter.formatCurrency(betAmount))")
                    .font(.caption2.weight(.bold))
                    .foregroundColor(.green)
                    .lineLimit(1)
                    .fixedSize(horizontal: true, vertical: false)
                    .padding(.horizontal, 7)
                    .padding(.vertical, 4)
                    .background(Color.white.opacity(0.08))
                    .cornerRadius(6)

                Text(geminiChipText)
                    .font(.caption2.weight(.bold))
                    .foregroundColor(.white)
                    .lineLimit(1)
                    .fixedSize(horizontal: true, vertical: false)
                    .padding(.horizontal, 7)
                    .padding(.vertical, 4)
                    .background(geminiChipColor)
                    .cornerRadius(6)

                Text(evSummary)
                    .font(.caption2.weight(.bold))
                    .foregroundColor(.orange)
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
        let action = simple?.betAction ?? "ĐẶT NHÀ CÁI (B)"
        let betAmount = simple?.recommendedBetAmount ?? rec?.suggestedBet ?? rec?.currentBet
        let evShort = "EV B 1.06% | P 1.24% | Tránh Hòa"

        let maxX = max(4, containerSize.width - 300)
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

                Text("Cược \(StateFormatter.formatCurrency(betAmount))")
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

            HStack(spacing: 6) {
                Text(geminiChipText)
                    .font(.caption2.weight(.bold))
                    .foregroundColor(.white)
                    .lineLimit(1)
                    .fixedSize(horizontal: true, vertical: false)
                    .padding(.horizontal, 6)
                    .padding(.vertical, 2)
                    .background(geminiChipColor)
                    .cornerRadius(4)

                Text(evShort)
                    .font(.caption2.weight(.semibold))
                    .foregroundColor(.orange)
                    .lineLimit(1)
                    .minimumScaleFactor(0.8)
            }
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

    private var geminiChipText: String {
        if let g = sharedState.snapshot.geminiAdvisor, g.enabled {
            if g.status == "pending" {
                return "Gemini: Đọc..."
            }
            if let side = g.suggestedSide, !side.isEmpty {
                return "Gemini: \(side) \(StateFormatter.formatConfidence(g.confidence))"
            }
            return "Gemini: Sẵn sàng"
        }
        if !sharedState.geminiEnabled {
            return "Gemini: Tắt"
        }
        if AppGroupStore.loadGeminiApiKey().count <= 8 {
            return "Gemini: Chưa key"
        }
        return "Gemini: Chờ cầu"
    }

    private var geminiChipColor: Color {
        if let g = sharedState.snapshot.geminiAdvisor, g.enabled {
            if g.status == "error" { return Color.orange.opacity(0.75) }
            if g.suggestedSide == "P" { return Color.blue.opacity(0.75) }
            if g.suggestedSide == "B" { return Color.purple.opacity(0.8) }
        }
        return Color.white.opacity(0.14)
    }

    private func actionBadgeColor(_ action: String) -> Color {
        let upper = action.uppercased()
        if upper.contains("DỪNG") { return .red }
        if upper.contains("NHÀ CÁI") || upper.contains("(B)") { return Color(red: 0.78, green: 0.18, blue: 0.22) }
        if upper.contains("NHÀ CON") || upper.contains("(P)") { return Color(red: 0.14, green: 0.42, blue: 0.85) }
        return .orange
    }
}
#endif
