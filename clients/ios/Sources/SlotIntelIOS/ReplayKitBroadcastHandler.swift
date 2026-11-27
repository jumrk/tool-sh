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
/// Strictly observation-only: runs Apple Vision OCR on-device inside the 50 MB extension sandbox
/// and sends compact `format: "ocr"` JSON payloads (without heavy bitmap copies) to @slot-intel/server-ui.
open class ReplayKitBroadcastHandler: RPBroadcastSampleHandler {
    private let rateLimiter = BroadcastFrameRateLimiter(targetFps: 1.5)
    private let analyzer = VisionOcrAnalyzer(maxDimension: 960)
    private var apiClient = AnalysisApiClient(baseURL: AppGroupStore.loadServerURL())
    private var activeSessionId: String? = AppGroupStore.loadSessionId()
    private var activeGameHint: String? = AppGroupStore.loadGameHint()
    private var isProcessingFrame = false

    public override init() {
        super.init()
    }

    open override func broadcastStarted(withSetupInfo setupInfo: [String: NSObject]?) {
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
        AppGroupStore.saveBroadcastStatus("Đang ghi màn hình & đọc OCR...")
    }

    open override func broadcastPaused() {
        AppGroupStore.saveBroadcastStatus("Tạm dừng ReplayKit")
    }

    open override func broadcastResumed() {
        AppGroupStore.saveBroadcastStatus("Đang ghi màn hình & đọc OCR...")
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
                AppGroupStore.saveBroadcastStatus("Đang đọc (\(summary.ocrLines.count) dòng OCR) • \(response.state ?? "ACTIVE")")
            } catch {
                AppGroupStore.saveBroadcastStatus("Lỗi kết nối server: \(error.localizedDescription)")
            }
        }
    }
}
#endif
