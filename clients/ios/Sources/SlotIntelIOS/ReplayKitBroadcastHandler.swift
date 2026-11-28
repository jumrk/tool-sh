import Foundation
#if canImport(ReplayKit)
import ReplayKit
#endif
#if canImport(CoreMedia)
import CoreMedia
#endif

/// Deterministic frame rate limiter keeping ReplayKit Broadcast Extension CPU & memory well below Apple's 50 MB limit.
public final class BroadcastFrameRateLimiter: @unchecked Sendable {
    private let minInterval: TimeInterval
    private var lastAcceptedTimestamp: Date = .distantPast
    private let lock = NSLock()

    public init(targetFps: Double = 1.5) {
        let clamped = min(max(targetFps, 0.2), 5.0)
        self.minInterval = 1.0 / clamped
    }

    public func shouldProcessFrame(at now: Date = Date()) -> Bool {
        lock.lock()
        defer { lock.unlock() }
        if now.timeIntervalSince(lastAcceptedTimestamp) >= minInterval {
            lastAcceptedTimestamp = now
            return true
        }
        return false
    }
}

public enum BroadcastSharedConfig {
    public static let appGroupSuite = AppGroupStore.appGroupSuite

    public static func loadServerURL() -> URL {
        AppGroupStore.loadServerURL()
    }

    public static func loadSessionId() -> String? {
        AppGroupStore.loadSessionId()
    }

    public static func saveLatestSnapshot(_ snapshot: AnalysisSnapshot) {
        AppGroupStore.saveLatestSnapshot(snapshot)
    }
}

#if canImport(ReplayKit) && os(iOS)
/// Apple-sanctioned ReplayKit Broadcast Upload Extension sample handler.
/// Supports both Standalone On-Device mode (100% offline with visual symbol grid + OCR)
/// and Remote PC/Cloud Server mode (`format: "ocr"`).
open class ReplayKitBroadcastHandler: RPBroadcastSampleHandler {
    private let rateLimiter = BroadcastFrameRateLimiter(targetFps: 1.5)
    private let analyzer = VisionOcrAnalyzer(maxDimension: 960)
    private let standaloneExtractor = StandaloneOcrExtractor(settleFramesRequired: 2)
    private var standaloneEngine = StandaloneAnalysisEngine(initialStates: AppGroupStore.loadStandaloneStates())

    private var apiClient = AnalysisApiClient(baseURL: AppGroupStore.loadServerURL())
    private var activeSessionId: String? = AppGroupStore.loadSessionId()
    private var activeGameHint: String? = AppGroupStore.loadGameHint()
    private var isProcessingFrame = false

    public override init() {
        super.init()
    }

    open override func broadcastStarted(withSetupInfo setupInfo: [String: NSObject]?) {
        standaloneExtractor.reset()
        standaloneEngine = StandaloneAnalysisEngine(initialStates: AppGroupStore.loadStandaloneStates())

        if let rawUrl = setupInfo?["serverUrl"] as? String, let parsed = URL(string: rawUrl) {
            apiClient = AnalysisApiClient(baseURL: parsed)
            AppGroupStore.saveServerURL(rawUrl)
        } else {
            apiClient = AnalysisApiClient(baseURL: AppGroupStore.loadServerURL())
        }

        if let session = setupInfo?["sessionId"] as? String, !session.isEmpty {
            activeSessionId = session
            AppGroupStore.saveSessionId(session)
        } else {
            activeSessionId = AppGroupStore.loadSessionId()
        }

        activeGameHint = (setupInfo?["gameHint"] as? String) ?? AppGroupStore.loadGameHint()
        let mode = AppGroupStore.loadAnalysisMode()
        AppGroupStore.saveBroadcastStatus(
            mode == .standalone
                ? "Đang đọc OCR + Hình ảnh trên iPhone (Offline)..."
                : "Đang ghi màn hình & gửi OCR về server..."
        )
    }

    open override func broadcastPaused() {
        AppGroupStore.saveBroadcastStatus("Tạm dừng ReplayKit")
    }

    open override func broadcastResumed() {
        let mode = AppGroupStore.loadAnalysisMode()
        AppGroupStore.saveBroadcastStatus(
            mode == .standalone
                ? "Đang đọc OCR + Hình ảnh trên iPhone (Offline)..."
                : "Đang ghi màn hình & gửi OCR về server..."
        )
    }

    open override func broadcastFinished() {
        isProcessingFrame = false
        AppGroupStore.saveBroadcastStatus("Đã dừng ReplayKit")
    }

    open override func processSampleBuffer(_ sampleBuffer: CMSampleBuffer, with sampleBufferType: RPSampleBufferType) {
        guard sampleBufferType == .video else { return }
        guard !isProcessingFrame, rateLimiter.shouldProcessFrame() else { return }

        isProcessingFrame = true
        Task { [weak self] in
            guard let self else { return }
            defer { self.isProcessingFrame = false }
            do {
                guard let summary = try await self.analyzer.analyzeVideoSampleBuffer(sampleBuffer) else {
                    return
                }

                let mode = AppGroupStore.loadAnalysisMode()
                self.activeGameHint = AppGroupStore.loadGameHint()

                if mode == .standalone {
                    let persisted = AppGroupStore.loadStandaloneStates()
                    if persisted.isEmpty && !self.standaloneEngine.allStates().isEmpty {
                        self.standaloneEngine.reset()
                        self.standaloneExtractor.reset()
                    }

                    let extracted = self.standaloneExtractor.process(
                        ocrLines: summary.ocrLines,
                        cgImage: summary.cgImage,
                        imageWidth: summary.width,
                        imageHeight: summary.height,
                        windowTitle: "iOS ReplayKit Standalone",
                        gameHint: self.activeGameHint
                    )

                    if let spin = extracted.emittedSpin {
                        let snapshot = self.standaloneEngine.ingestSpin(spin)
                        AppGroupStore.saveStandaloneStates(self.standaloneEngine.allStates())
                        AppGroupStore.saveLatestSnapshot(snapshot)
                    } else if let existingState = self.standaloneEngine.state(for: extracted.game.gameId) {
                        let snapshot = self.standaloneEngine.buildSnapshot(for: existingState)
                        AppGroupStore.saveLatestSnapshot(snapshot)
                    }

                    let symCount = extracted.visualGrid?.symbolCounts.values.reduce(0, +) ?? 0
                    AppGroupStore.saveBroadcastStatus(
                        "Offline: \(extracted.game.gameName) • \(extracted.state.rawValue) (\(summary.ocrLines.count) OCR, \(symCount) ô hình)"
                    )
                    return
                }

                let req = VisionFrameRequest(
                    sessionId: self.activeSessionId,
                    platform: "ios",
                    format: "ocr",
                    width: summary.width,
                    height: summary.height,
                    frameBase64: nil,
                    ocrLines: summary.ocrLines,
                    windowTitle: "iOS ReplayKit Broadcast",
                    gameHint: self.activeGameHint
                )
                let response = try await self.apiClient.sendVisionFrame(req)
                if let newSessionId = response.sessionId, !newSessionId.isEmpty {
                    self.activeSessionId = newSessionId
                    AppGroupStore.saveSessionId(newSessionId)
                }
                if let analysis = response.analysis {
                    AppGroupStore.saveLatestSnapshot(analysis)
                }
                AppGroupStore.saveBroadcastStatus("Server: \(summary.ocrLines.count) dòng OCR • \(response.state ?? "ACTIVE")")
            } catch {
                AppGroupStore.saveBroadcastStatus("Lỗi xử lý OCR: \(error.localizedDescription)")
            }
        }
    }
}
#endif
