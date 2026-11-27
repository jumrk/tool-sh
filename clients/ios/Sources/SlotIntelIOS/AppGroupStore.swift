import Foundation

public enum AnalysisMode: String, CaseIterable, Codable, Sendable {
    case standalone = "standalone"
    case remoteServer = "remoteServer"

    public var displayTitle: String {
        switch self {
        case .standalone:
            return "Tự chạy trên iPhone (Không cần PC)"
        case .remoteServer:
            return "Kết nối PC / Cloud Server"
        }
    }
}

/// App Group UserDefaults store sharing mode, server URL, session ID, game-isolated engine state,
/// and latest AnalysisSnapshot between the SlotIntel iOS app and the ReplayKit Broadcast Upload Extension.
public enum AppGroupStore {
    public static let appGroupSuite = "group.com.slotintel.shared"
    public static let defaultServerUrl = "http://172.20.10.3:3456"

    private static let analysisModeKey = "slotintel.analysisMode"
    private static let serverUrlKey = "slotintel.serverUrl"
    private static let sessionIdKey = "slotintel.sessionId"
    private static let gameHintKey = "slotintel.gameHint"
    private static let lastSnapshotKey = "slotintel.lastSnapshotJson"
    private static let lastBroadcastStatusKey = "slotintel.lastBroadcastStatus"
    private static let engineStatesKey = "slotintel.standaloneEngineStatesJson"

    private static var defaults: UserDefaults? {
        UserDefaults(suiteName: appGroupSuite)
    }

    public static func loadAnalysisMode() -> AnalysisMode {
        guard let raw = defaults?.string(forKey: analysisModeKey),
              let parsed = AnalysisMode(rawValue: raw) else {
            return .standalone
        }
        return parsed
    }

    public static func saveAnalysisMode(_ mode: AnalysisMode) {
        defaults?.set(mode.rawValue, forKey: analysisModeKey)
    }

    public static func loadServerURLString() -> String {
        let raw = defaults?.string(forKey: serverUrlKey)?.trimmingCharacters(in: .whitespacesAndNewlines)
        if let raw, !raw.isEmpty {
            return raw
        }
        return defaultServerUrl
    }

    public static func loadServerURL() -> URL {
        URL(string: loadServerURLString()) ?? URL(string: defaultServerUrl)!
    }

    public static func saveServerURL(_ rawUrl: String) {
        let trimmed = rawUrl.trimmingCharacters(in: .whitespacesAndNewlines)
        guard !trimmed.isEmpty else { return }
        defaults?.set(trimmed, forKey: serverUrlKey)
    }

    public static func loadSessionId() -> String? {
        defaults?.string(forKey: sessionIdKey)
    }

    public static func saveSessionId(_ sessionId: String?) {
        if let sessionId, !sessionId.isEmpty {
            defaults?.set(sessionId, forKey: sessionIdKey)
        } else {
            defaults?.removeObject(forKey: sessionIdKey)
        }
    }

    public static func loadGameHint() -> String? {
        defaults?.string(forKey: gameHintKey)
    }

    public static func saveGameHint(_ gameHint: String?) {
        if let gameHint, !gameHint.isEmpty {
            defaults?.set(gameHint, forKey: gameHintKey)
        } else {
            defaults?.removeObject(forKey: gameHintKey)
        }
    }

    public static func saveLatestSnapshot(_ snapshot: AnalysisSnapshot) {
        guard let data = try? JSONEncoder().encode(snapshot),
              let json = String(data: data, encoding: .utf8) else {
            return
        }
        defaults?.set(json, forKey: lastSnapshotKey)
    }

    public static func loadLatestSnapshot() -> AnalysisSnapshot? {
        guard let json = defaults?.string(forKey: lastSnapshotKey),
              let data = json.data(using: .utf8) else {
            return nil
        }
        return try? JSONDecoder().decode(AnalysisSnapshot.self, from: data)
    }

    public static func saveStandaloneStates(_ states: [String: StandaloneGameState]) {
        guard let data = try? JSONEncoder().encode(states),
              let json = String(data: data, encoding: .utf8) else {
            return
        }
        defaults?.set(json, forKey: engineStatesKey)
    }

    public static func loadStandaloneStates() -> [String: StandaloneGameState] {
        guard let json = defaults?.string(forKey: engineStatesKey),
              let data = json.data(using: .utf8),
              let decoded = try? JSONDecoder().decode([String: StandaloneGameState].self, from: data) else {
            return [:]
        }
        return decoded
    }

    public static func resetStandaloneSession() {
        defaults?.removeObject(forKey: engineStatesKey)
        defaults?.removeObject(forKey: lastSnapshotKey)
        defaults?.removeObject(forKey: sessionIdKey)
        saveBroadcastStatus("Đã tạo phiên mới (Độc lập)")
    }

    public static func saveBroadcastStatus(_ status: String) {
        defaults?.set(status, forKey: lastBroadcastStatusKey)
    }

    public static func loadBroadcastStatus() -> String {
        defaults?.string(forKey: lastBroadcastStatusKey) ?? "Chưa bật ReplayKit"
    }
}
