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

/// App Group UserDefaults store sharing mode, server URL, session ID, table-isolated Baccarat engine state,
/// and latest AnalysisSnapshot between the SlotIntel iOS app and the ReplayKit Broadcast Upload Extension.
public enum AppGroupStore {
    public static let appGroupSuite = "group.com.slotintel.shared"
    public static let defaultServerUrl = "http://172.20.10.3:3456"

    private static let analysisModeKey = "slotintel.analysisMode"
    private static let serverUrlKey = "slotintel.serverUrl"
    private static let sessionIdKey = "slotintel.sessionId"
    private static let tableHintKey = "slotintel.tableHint"
    private static let lastSnapshotKey = "slotintel.lastSnapshotJson"
    private static let lastBroadcastStatusKey = "slotintel.lastBroadcastStatus"
    private static let engineStatesKey = "slotintel.baccaratEngineStatesJson"
    private static let geminiApiKeyStorageKey = "slotintel.geminiApiKey"
    private static let geminiModelStorageKey = "slotintel.geminiModel"
    private static let geminiEnabledStorageKey = "slotintel.geminiEnabled"

    public static let defaultGeminiModel = "gemini-3.5-flash-lite"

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

    public static func loadTableHint() -> String? {
        defaults?.string(forKey: tableHintKey)
    }

    public static func saveTableHint(_ hint: String?) {
        if let hint, !hint.isEmpty {
            defaults?.set(hint, forKey: tableHintKey)
        } else {
            defaults?.removeObject(forKey: tableHintKey)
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

    public static func saveStandaloneStates(_ states: [String: StandaloneBaccaratTableState]) {
        guard let data = try? JSONEncoder().encode(states),
              let json = String(data: data, encoding: .utf8) else {
            return
        }
        defaults?.set(json, forKey: engineStatesKey)
    }

    public static func loadStandaloneStates() -> [String: StandaloneBaccaratTableState] {
        guard let json = defaults?.string(forKey: engineStatesKey),
              let data = json.data(using: .utf8),
              let decoded = try? JSONDecoder().decode([String: StandaloneBaccaratTableState].self, from: data) else {
            return [:]
        }
        return decoded
    }

    public static func resetStandaloneSession() {
        defaults?.removeObject(forKey: engineStatesKey)
        defaults?.removeObject(forKey: lastSnapshotKey)
        defaults?.removeObject(forKey: sessionIdKey)
        saveBroadcastStatus("Đã tạo phiên mới (Baccarat)")
    }

    public static func saveBroadcastStatus(_ status: String) {
        defaults?.set(status, forKey: lastBroadcastStatusKey)
    }

    public static func loadBroadcastStatus() -> String {
        defaults?.string(forKey: lastBroadcastStatusKey) ?? "Chưa bật ReplayKit"
    }

    public static func loadGeminiApiKey() -> String {
        defaults?.string(forKey: geminiApiKeyStorageKey)?
            .trimmingCharacters(in: .whitespacesAndNewlines) ?? ""
    }

    public static func saveGeminiApiKey(_ key: String) {
        let trimmed = key.trimmingCharacters(in: .whitespacesAndNewlines)
        if trimmed.isEmpty {
            defaults?.removeObject(forKey: geminiApiKeyStorageKey)
        } else {
            defaults?.set(trimmed, forKey: geminiApiKeyStorageKey)
        }
    }

    public static func clearGeminiApiKey() {
        defaults?.removeObject(forKey: geminiApiKeyStorageKey)
    }

    public static func maskedGeminiApiKey(_ rawKey: String? = nil) -> String {
        let key = (rawKey ?? loadGeminiApiKey()).trimmingCharacters(in: .whitespacesAndNewlines)
        guard !key.isEmpty else { return "" }
        if key.count <= 9 {
            return String(repeating: "*", count: max(3, key.count))
        }
        return "\(key.prefix(5))...\(key.suffix(3))"
    }

    public static func loadGeminiModel() -> String {
        let raw = defaults?.string(forKey: geminiModelStorageKey)?
            .trimmingCharacters(in: .whitespacesAndNewlines)
        if let raw, !raw.isEmpty {
            return raw
        }
        return defaultGeminiModel
    }

    public static func saveGeminiModel(_ model: String) {
        let trimmed = model.trimmingCharacters(in: .whitespacesAndNewlines)
        defaults?.set(trimmed.isEmpty ? defaultGeminiModel : trimmed, forKey: geminiModelStorageKey)
    }

    public static func loadGeminiEnabled() -> Bool {
        guard let defaults else { return true }
        if defaults.object(forKey: geminiEnabledStorageKey) == nil {
            return true
        }
        return defaults.bool(forKey: geminiEnabledStorageKey)
    }

    public static func saveGeminiEnabled(_ enabled: Bool) {
        defaults?.set(enabled, forKey: geminiEnabledStorageKey)
    }
}
