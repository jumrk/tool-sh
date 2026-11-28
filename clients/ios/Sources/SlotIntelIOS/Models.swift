import Foundation

public enum RecommendationStatus: String, CaseIterable, Codable, Sendable {
    case betBanker = "ĐẶT NHÀ CÁI (BANKER)"
    case betPlayer = "ĐẶT NHÀ CON (PLAYER)"
    case pauseObserve = "TẠM DỪNG / QUAN SÁT"
    case stopSession = "DỪNG PHIÊN"

    public static func parse(_ raw: String?) -> RecommendationStatus {
        guard let raw else { return .pauseObserve }
        if let exact = RecommendationStatus(rawValue: raw) { return exact }
        let upper = raw.uppercased()
        if upper.contains("DỪNG PHIÊN") || upper.contains("DỪNG CHƠI") { return .stopSession }
        if upper.contains("NHÀ CÁI") || upper.contains("BANKER") { return .betBanker }
        if upper.contains("NHÀ CON") || upper.contains("PLAYER") { return .betPlayer }
        return .pauseObserve
    }

    public var shortDescription: String {
        switch self {
        case .betBanker:
            return "Ưu tiên Nhà Cái (House Edge thấp nhất 1.06%)."
        case .betPlayer:
            return "Ưu tiên Nhà Con (House Edge 1.24%, không hoa hồng)."
        case .pauseObserve:
            return "Đứng ngoài quan sát thêm để kiểm soát biến động vốn."
        case .stopSession:
            return "Chạm ngưỡng dừng lỗ/mục tiêu — nên dừng phiên ngay."
        }
    }
}

public struct SafeBetRange: Codable, Sendable, Equatable {
    public let min: Double?
    public let max: Double?

    public init(min: Double? = nil, max: Double? = nil) {
        self.min = min
        self.max = max
    }
}

public struct SimpleDecisionPayload: Codable, Sendable, Equatable {
    public let betSide: String?
    public let betAction: String?
    public let recommendedBetAmount: Double?
    public let safeBetRange: SafeBetRange?
    public let evSummary: String?
    public let plainReason: String?

    public init(
        betSide: String? = nil,
        betAction: String? = nil,
        recommendedBetAmount: Double? = nil,
        safeBetRange: SafeBetRange? = nil,
        evSummary: String? = nil,
        plainReason: String? = nil
    ) {
        self.betSide = betSide
        self.betAction = betAction
        self.recommendedBetAmount = recommendedBetAmount
        self.safeBetRange = safeBetRange
        self.evSummary = evSummary
        self.plainReason = plainReason
    }
}

private struct SequenceRoadContainer: Decodable {
    let sequence: [String]?
}

private struct StreakPairContainer: Decodable {
    let side: String?
    let length: Int?
}

public struct RoadmapSummaryPayload: Codable, Sendable, Equatable {
    public let bankerCount: Int
    public let playerCount: Int
    public let tieCount: Int
    public let totalHands: Int
    public let beadPlate: [String]
    public let bigRoadColumns: [[String]]
    public let bigEyeBoy: [String]
    public let smallRoad: [String]
    public let cockroachPig: [String]
    public let currentStreakSide: String?
    public let currentStreakLength: Int
    public let chopRatePct: Double?
    public let patternNote: String?

    enum CodingKeys: String, CodingKey {
        case bankerCount, playerCount, tieCount, totalHands
        case beadPlate, bigRoadColumns, bigEyeBoy, smallRoad, cockroachPig
        case currentStreakSide, currentStreakLength, currentStreak, chopRatePct, patternNote
    }

    public init(
        bankerCount: Int = 0,
        playerCount: Int = 0,
        tieCount: Int = 0,
        totalHands: Int = 0,
        beadPlate: [String] = [],
        bigRoadColumns: [[String]] = [],
        bigEyeBoy: [String] = [],
        smallRoad: [String] = [],
        cockroachPig: [String] = [],
        currentStreakSide: String? = nil,
        currentStreakLength: Int = 0,
        chopRatePct: Double? = nil,
        patternNote: String? = nil
    ) {
        self.bankerCount = bankerCount
        self.playerCount = playerCount
        self.tieCount = tieCount
        self.totalHands = totalHands
        self.beadPlate = beadPlate
        self.bigRoadColumns = bigRoadColumns
        self.bigEyeBoy = bigEyeBoy
        self.smallRoad = smallRoad
        self.cockroachPig = cockroachPig
        self.currentStreakSide = currentStreakSide
        self.currentStreakLength = currentStreakLength
        self.chopRatePct = chopRatePct
        self.patternNote = patternNote
    }

    public init(from decoder: Decoder) throws {
        let c = try decoder.container(keyedBy: CodingKeys.self)
        self.bankerCount = try c.decodeIfPresent(Int.self, forKey: .bankerCount) ?? 0
        self.playerCount = try c.decodeIfPresent(Int.self, forKey: .playerCount) ?? 0
        self.tieCount = try c.decodeIfPresent(Int.self, forKey: .tieCount) ?? 0
        self.totalHands = try c.decodeIfPresent(Int.self, forKey: .totalHands) ?? 0

        self.beadPlate = Self.decodeSequence(from: c, key: .beadPlate)
        self.bigRoadColumns = (try? c.decodeIfPresent([[String]].self, forKey: .bigRoadColumns)) ?? []
        self.bigEyeBoy = Self.decodeSequence(from: c, key: .bigEyeBoy)
        self.smallRoad = Self.decodeSequence(from: c, key: .smallRoad)
        self.cockroachPig = Self.decodeSequence(from: c, key: .cockroachPig)

        let streakObj = try? c.decodeIfPresent(StreakPairContainer.self, forKey: .currentStreak)
        self.currentStreakSide = (try? c.decodeIfPresent(String.self, forKey: .currentStreakSide)) ?? streakObj?.side
        self.currentStreakLength = (try? c.decodeIfPresent(Int.self, forKey: .currentStreakLength)) ?? streakObj?.length ?? 0
        self.chopRatePct = try? c.decodeIfPresent(Double.self, forKey: .chopRatePct)
        self.patternNote = try? c.decodeIfPresent(String.self, forKey: .patternNote)
    }

    public func encode(to encoder: Encoder) throws {
        var c = encoder.container(keyedBy: CodingKeys.self)
        try c.encode(bankerCount, forKey: .bankerCount)
        try c.encode(playerCount, forKey: .playerCount)
        try c.encode(tieCount, forKey: .tieCount)
        try c.encode(totalHands, forKey: .totalHands)
        try c.encode(beadPlate, forKey: .beadPlate)
        try c.encode(bigRoadColumns, forKey: .bigRoadColumns)
        try c.encode(bigEyeBoy, forKey: .bigEyeBoy)
        try c.encode(smallRoad, forKey: .smallRoad)
        try c.encode(cockroachPig, forKey: .cockroachPig)
        try c.encodeIfPresent(currentStreakSide, forKey: .currentStreakSide)
        try c.encode(currentStreakLength, forKey: .currentStreakLength)
        try c.encodeIfPresent(chopRatePct, forKey: .chopRatePct)
        try c.encodeIfPresent(patternNote, forKey: .patternNote)
    }

    private static func decodeSequence(from c: KeyedDecodingContainer<CodingKeys>, key: CodingKeys) -> [String] {
        if let arr = try? c.decodeIfPresent([String].self, forKey: key) {
            return arr
        }
        if let obj = try? c.decodeIfPresent(SequenceRoadContainer.self, forKey: key), let seq = obj.sequence {
            return seq
        }
        return []
    }
}

public struct EvComparisonPayload: Codable, Sendable, Equatable {
    public let bankerEvPct: Double
    public let playerEvPct: Double
    public let tieEvPct: Double
    public let tieWarning: String?

    public init(
        bankerEvPct: Double = -1.06,
        playerEvPct: Double = -1.24,
        tieEvPct: Double = -14.36,
        tieWarning: String? = "Cảnh báo: Cửa Hòa (Tie) có lợi thế nhà cái -14.36% — nên tránh."
    ) {
        self.bankerEvPct = bankerEvPct
        self.playerEvPct = playerEvPct
        self.tieEvPct = tieEvPct
        self.tieWarning = tieWarning
    }
}

public struct NextHandForecastPayload: Codable, Sendable, Equatable {
    public let bankerProbPct: Double
    public let playerProbPct: Double
    public let tieProbPct: Double
    public let mostLikelySide: String?
    public let cardCountingActive: Bool
    public let calibrationBrierScore: Double?
    public let forecastSummary: String?
    public let uncertaintyNote: String?

    public init(
        bankerProbPct: Double = 45.86,
        playerProbPct: Double = 44.62,
        tieProbPct: Double = 9.52,
        mostLikelySide: String? = "B",
        cardCountingActive: Bool = false,
        calibrationBrierScore: Double? = nil,
        forecastSummary: String? = nil,
        uncertaintyNote: String? = nil
    ) {
        self.bankerProbPct = bankerProbPct
        self.playerProbPct = playerProbPct
        self.tieProbPct = tieProbPct
        self.mostLikelySide = mostLikelySide
        self.cardCountingActive = cardCountingActive
        self.calibrationBrierScore = calibrationBrierScore
        self.forecastSummary = forecastSummary
        self.uncertaintyNote = uncertaintyNote
    }
}

public struct HandOutcomeItem: Codable, Sendable, Equatable {
    public let handIndex: Int
    public let outcome: String
    public let betSide: String?
    public let betAmount: Double
    public let winAmount: Double
    public let netAmount: Double
    public let outcomeLabel: String
    public let timestamp: TimeInterval?

    public init(
        handIndex: Int,
        outcome: String,
        betSide: String? = nil,
        betAmount: Double = 0,
        winAmount: Double = 0,
        netAmount: Double = 0,
        outcomeLabel: String = "QUAN SÁT",
        timestamp: TimeInterval? = nil
    ) {
        self.handIndex = handIndex
        self.outcome = outcome
        self.betSide = betSide
        self.betAmount = betAmount
        self.winAmount = winAmount
        self.netAmount = netAmount
        self.outcomeLabel = outcomeLabel
        self.timestamp = timestamp
    }
}

public struct OcrLinePayload: Codable, Sendable, Equatable {
    public let text: String
    public let x: Int
    public let y: Int
    public let width: Int
    public let height: Int

    public init(text: String, x: Int, y: Int, width: Int, height: Int) {
        self.text = text
        self.x = x
        self.y = y
        self.width = width
        self.height = height
    }
}

/// Decodes heterogeneous JSON values (string, number, or nested object) without failing Swift Codable decoding.
private enum FlexibleJSONValue: Decodable {
    case string(String)
    case number(Double)
    case object([String: FlexibleJSONValue])
    case array([FlexibleJSONValue])
    case bool(Bool)
    case null

    init(from decoder: Decoder) throws {
        let container = try decoder.singleValueContainer()
        if container.decodeNil() {
            self = .null
        } else if let str = try? container.decode(String.self) {
            self = .string(str)
        } else if let num = try? container.decode(Double.self) {
            self = .number(num)
        } else if let boolVal = try? container.decode(Bool.self) {
            self = .bool(boolVal)
        } else if let obj = try? container.decode([String: FlexibleJSONValue].self) {
            self = .object(obj)
        } else if let arr = try? container.decode([FlexibleJSONValue].self) {
            self = .array(arr)
        } else {
            self = .null
        }
    }

    var asString: String? {
        switch self {
        case .string(let s): return s
        case .number(let n): return String(n)
        case .object(let obj):
            if case .string(let label) = obj["label"] { return label }
            if case .string(let level) = obj["level"] { return level }
            if case .string(let riskLevel) = obj["riskLevel"] { return "Mức \(riskLevel)" }
            return nil
        default: return nil
        }
    }

    var asIsoTimestamp: String? {
        switch self {
        case .string(let s): return s
        case .number(let ms):
            let date = Date(timeIntervalSince1970: ms / 1000.0)
            return ISO8601DateFormatter().string(from: date)
        default: return nil
        }
    }
}

public struct VisionFrameRequest: Codable, Sendable {
    public let sessionId: String?
    public let platform: String
    public let format: String
    public let width: Int
    public let height: Int
    public let frameBase64: String?
    public let ocrLines: [OcrLinePayload]?
    public let windowTitle: String?
    public let tableHint: String?
    public let timestamp: String

    public init(
        sessionId: String?,
        platform: String = "ios",
        format: String = "ocr",
        width: Int,
        height: Int,
        frameBase64: String? = nil,
        ocrLines: [OcrLinePayload]? = nil,
        windowTitle: String? = "iOS ReplayKit Broadcast",
        tableHint: String? = nil,
        timestamp: String = ISO8601DateFormatter().string(from: Date())
    ) {
        self.sessionId = sessionId
        self.platform = platform
        self.format = format
        self.width = width
        self.height = height
        self.frameBase64 = frameBase64
        self.ocrLines = ocrLines
        self.windowTitle = windowTitle
        self.tableHint = tableHint
        self.timestamp = timestamp
    }
}

public struct DetectedTableInfo: Codable, Sendable, Equatable {
    public let tableId: String?
    public let tableName: String?
    public let provider: String?
    public let shoeId: String?
    public let confidence: Double?
}

public struct SessionInfo: Codable, Sendable, Equatable {
    public let sessionId: String?
    public let tableId: String?
    public let tableName: String?
    public let shoeId: String?
    public let gameId: String?
    public let gameName: String?
    public let totalHands: Int?
    public let handCount: Int?
    public let totalSpins: Int?
    public let currentBankroll: Double?
    public let initialBankroll: Double?
    public let currentBet: Double?

    public init(
        sessionId: String? = nil,
        tableId: String? = nil,
        tableName: String? = nil,
        shoeId: String? = nil,
        gameId: String? = nil,
        gameName: String? = nil,
        totalHands: Int? = nil,
        handCount: Int? = nil,
        totalSpins: Int? = nil,
        currentBankroll: Double? = nil,
        initialBankroll: Double? = nil,
        currentBet: Double? = nil
    ) {
        self.sessionId = sessionId
        self.tableId = tableId
        self.tableName = tableName
        self.shoeId = shoeId
        self.gameId = gameId
        self.gameName = gameName
        self.totalHands = totalHands
        self.handCount = handCount
        self.totalSpins = totalSpins
        self.currentBankroll = currentBankroll
        self.initialBankroll = initialBankroll
        self.currentBet = currentBet
    }

    public var resolvedTableName: String? {
        tableName ?? gameName
    }

    public var resolvedHandCount: Int {
        totalHands ?? handCount ?? totalSpins ?? 0
    }
}

public struct RecommendationPayload: Codable, Sendable, Equatable {
    public let predictionId: String?
    public let status: String
    public let currentBet: Double?
    public let suggestedBet: Double?
    public let reason: String?
    public let statisticalBasis: String?
    public let confidence: Double?
    public let expectedRisk: String?
    public let indeterminableFactors: [String]?
    public let dataAdequacy: String?
    public let simpleDecision: SimpleDecisionPayload?
    public let timestamp: String?

    enum CodingKeys: String, CodingKey {
        case predictionId, status, currentBet, suggestedBet, reason
        case statisticalBasis, statisticalBasisSummary
        case confidence
        case expectedRisk, expectedRiskSummary
        case indeterminableFactors, dataAdequacy, simpleDecision, timestamp
    }

    public init(
        predictionId: String? = nil,
        status: String = RecommendationStatus.pauseObserve.rawValue,
        currentBet: Double? = nil,
        suggestedBet: Double? = nil,
        reason: String? = nil,
        statisticalBasis: String? = nil,
        confidence: Double? = nil,
        expectedRisk: String? = nil,
        indeterminableFactors: [String]? = nil,
        dataAdequacy: String? = nil,
        simpleDecision: SimpleDecisionPayload? = nil,
        timestamp: String? = nil
    ) {
        self.predictionId = predictionId
        self.status = status
        self.currentBet = currentBet
        self.suggestedBet = suggestedBet
        self.reason = reason
        self.statisticalBasis = statisticalBasis
        self.confidence = confidence
        self.expectedRisk = expectedRisk
        self.indeterminableFactors = indeterminableFactors
        self.dataAdequacy = dataAdequacy
        self.simpleDecision = simpleDecision
        self.timestamp = timestamp
    }

    public init(from decoder: Decoder) throws {
        let c = try decoder.container(keyedBy: CodingKeys.self)
        self.predictionId = try c.decodeIfPresent(String.self, forKey: .predictionId)
        self.status = try c.decodeIfPresent(String.self, forKey: .status) ?? RecommendationStatus.pauseObserve.rawValue
        self.currentBet = try c.decodeIfPresent(Double.self, forKey: .currentBet)
        self.suggestedBet = try c.decodeIfPresent(Double.self, forKey: .suggestedBet)
        self.reason = try c.decodeIfPresent(String.self, forKey: .reason)
        self.confidence = try c.decodeIfPresent(Double.self, forKey: .confidence)
        self.indeterminableFactors = try c.decodeIfPresent([String].self, forKey: .indeterminableFactors)
        self.simpleDecision = try c.decodeIfPresent(SimpleDecisionPayload.self, forKey: .simpleDecision)

        let basisSummary = try c.decodeIfPresent(String.self, forKey: .statisticalBasisSummary)
        let basisFlex = try c.decodeIfPresent(FlexibleJSONValue.self, forKey: .statisticalBasis)
        self.statisticalBasis = basisSummary ?? basisFlex?.asString

        let riskSummary = try c.decodeIfPresent(String.self, forKey: .expectedRiskSummary)
        let riskFlex = try c.decodeIfPresent(FlexibleJSONValue.self, forKey: .expectedRisk)
        self.expectedRisk = riskSummary ?? riskFlex?.asString

        let adequacyFlex = try c.decodeIfPresent(FlexibleJSONValue.self, forKey: .dataAdequacy)
        self.dataAdequacy = adequacyFlex?.asString

        let tsFlex = try c.decodeIfPresent(FlexibleJSONValue.self, forKey: .timestamp)
        self.timestamp = tsFlex?.asIsoTimestamp
    }

    public func encode(to encoder: Encoder) throws {
        var c = encoder.container(keyedBy: CodingKeys.self)
        try c.encodeIfPresent(predictionId, forKey: .predictionId)
        try c.encode(status, forKey: .status)
        try c.encodeIfPresent(currentBet, forKey: .currentBet)
        try c.encodeIfPresent(suggestedBet, forKey: .suggestedBet)
        try c.encodeIfPresent(reason, forKey: .reason)
        try c.encodeIfPresent(statisticalBasis, forKey: .statisticalBasisSummary)
        try c.encodeIfPresent(confidence, forKey: .confidence)
        try c.encodeIfPresent(expectedRisk, forKey: .expectedRiskSummary)
        try c.encodeIfPresent(indeterminableFactors, forKey: .indeterminableFactors)
        try c.encodeIfPresent(dataAdequacy, forKey: .dataAdequacy)
        try c.encodeIfPresent(simpleDecision, forKey: .simpleDecision)
        try c.encodeIfPresent(timestamp, forKey: .timestamp)
    }

    public var parsedStatus: RecommendationStatus {
        RecommendationStatus.parse(status)
    }
}

public struct RiskMetrics: Codable, Sendable, Equatable {
    public let warning: String?
    public let warnings: [String]?
    public let level: String?
    public let riskLevel: String?
    public let stopLossTriggered: Bool?
    public let shouldStopSession: Bool?
    public let drawdownPercent: Double?
    public let remainingBankroll: Double?

    public init(
        warning: String? = nil,
        warnings: [String]? = nil,
        level: String? = nil,
        riskLevel: String? = nil,
        stopLossTriggered: Bool? = nil,
        shouldStopSession: Bool? = nil,
        drawdownPercent: Double? = nil,
        remainingBankroll: Double? = nil
    ) {
        self.warning = warning
        self.warnings = warnings
        self.level = level
        self.riskLevel = riskLevel
        self.stopLossTriggered = stopLossTriggered
        self.shouldStopSession = shouldStopSession
        self.drawdownPercent = drawdownPercent
        self.remainingBankroll = remainingBankroll
    }

    public var resolvedWarning: String? {
        if let warning, !warning.isEmpty { return warning }
        return warnings?.first
    }

    public var isStopTriggered: Bool {
        stopLossTriggered == true || shouldStopSession == true
    }
}

public struct GeminiAdvisorPayload: Codable, Sendable, Equatable {
    public let enabled: Bool
    public let status: String?
    public let model: String?
    public let suggestedSide: String?
    public let confidence: Double?
    public let patternRead: String?
    public let vietnameseReason: String?
    public let followStreak: Bool?
    public let caution: String?
    public let applied: String?
    public let guarantee: Bool?

    public init(
        enabled: Bool = false,
        status: String? = nil,
        model: String? = nil,
        suggestedSide: String? = nil,
        confidence: Double? = nil,
        patternRead: String? = nil,
        vietnameseReason: String? = nil,
        followStreak: Bool? = nil,
        caution: String? = nil,
        applied: String? = nil,
        guarantee: Bool? = false
    ) {
        self.enabled = enabled
        self.status = status
        self.model = model
        self.suggestedSide = suggestedSide
        self.confidence = confidence
        self.patternRead = patternRead
        self.vietnameseReason = vietnameseReason
        self.followStreak = followStreak
        self.caution = caution
        self.applied = applied
        self.guarantee = guarantee
    }
}

public struct AnalysisSnapshot: Codable, Sendable, Equatable {
    public let session: SessionInfo?
    public let recommendation: RecommendationPayload?
    public let simpleDecision: SimpleDecisionPayload?
    public let roadmap: RoadmapSummaryPayload?
    public let evComparison: EvComparisonPayload?
    public let nextHandForecast: NextHandForecastPayload?
    public let handHistory: [HandOutcomeItem]?
    public let risk: RiskMetrics?
    public let riskManagement: RiskMetrics?
    public let geminiAdvisor: GeminiAdvisorPayload?

    public init(
        session: SessionInfo? = nil,
        recommendation: RecommendationPayload? = nil,
        simpleDecision: SimpleDecisionPayload? = nil,
        roadmap: RoadmapSummaryPayload? = nil,
        evComparison: EvComparisonPayload? = nil,
        nextHandForecast: NextHandForecastPayload? = nil,
        handHistory: [HandOutcomeItem]? = nil,
        risk: RiskMetrics? = nil,
        riskManagement: RiskMetrics? = nil,
        geminiAdvisor: GeminiAdvisorPayload? = nil
    ) {
        self.session = session
        self.recommendation = recommendation
        self.simpleDecision = simpleDecision ?? recommendation?.simpleDecision
        self.roadmap = roadmap
        self.evComparison = evComparison
        self.nextHandForecast = nextHandForecast
        self.handHistory = handHistory
        self.risk = risk ?? riskManagement
        self.riskManagement = riskManagement
        self.geminiAdvisor = geminiAdvisor
    }

    public var resolvedRisk: RiskMetrics? {
        risk ?? riskManagement
    }

    public var resolvedSimpleDecision: SimpleDecisionPayload? {
        simpleDecision ?? recommendation?.simpleDecision
    }

    public func withGeminiMerged(
        geminiAdvisor: GeminiAdvisorPayload,
        simpleDecision: SimpleDecisionPayload? = nil,
        recommendation: RecommendationPayload? = nil
    ) -> AnalysisSnapshot {
        AnalysisSnapshot(
            session: session,
            recommendation: recommendation ?? self.recommendation,
            simpleDecision: simpleDecision ?? self.simpleDecision,
            roadmap: roadmap,
            evComparison: evComparison,
            nextHandForecast: nextHandForecast,
            handHistory: handHistory,
            risk: risk,
            riskManagement: riskManagement,
            geminiAdvisor: geminiAdvisor
        )
    }
}

public struct VisionFrameResponse: Codable, Sendable {
    public let ok: Bool
    public let state: String?
    public let sessionId: String?
    public let table: DetectedTableInfo?
    public let analysis: AnalysisSnapshot?
}

public struct SessionAnalysisResponse: Codable, Sendable {
    public let ok: Bool
    public let session: SessionInfo?
    public let recommendation: RecommendationPayload?
    public let simpleDecision: SimpleDecisionPayload?
    public let roadmap: RoadmapSummaryPayload?
    public let evComparison: EvComparisonPayload?
    public let nextHandForecast: NextHandForecastPayload?
    public let handHistory: [HandOutcomeItem]?
    public let risk: RiskMetrics?
    public let riskManagement: RiskMetrics?
    public let geminiAdvisor: GeminiAdvisorPayload?
    public let analysis: AnalysisSnapshot?

    public func resolvedSnapshot() -> AnalysisSnapshot {
        if let analysis {
            return AnalysisSnapshot(
                session: analysis.session ?? session,
                recommendation: analysis.recommendation ?? recommendation,
                simpleDecision: analysis.resolvedSimpleDecision ?? simpleDecision ?? recommendation?.simpleDecision,
                roadmap: analysis.roadmap ?? roadmap,
                evComparison: analysis.evComparison ?? evComparison,
                nextHandForecast: analysis.nextHandForecast ?? nextHandForecast,
                handHistory: analysis.handHistory ?? handHistory,
                risk: analysis.resolvedRisk ?? risk ?? riskManagement,
                geminiAdvisor: analysis.geminiAdvisor ?? geminiAdvisor
            )
        }
        return AnalysisSnapshot(
            session: session,
            recommendation: recommendation,
            simpleDecision: simpleDecision ?? recommendation?.simpleDecision,
            roadmap: roadmap,
            evComparison: evComparison,
            nextHandForecast: nextHandForecast,
            handHistory: handHistory,
            risk: risk ?? riskManagement,
            geminiAdvisor: geminiAdvisor
        )
    }
}

public enum StateFormatter {
    public static func formatPercentage(_ value: Double?) -> String {
        guard let value else { return "--" }
        return String(format: "%.2f%%", value)
    }

    public static func formatConfidence(_ value: Double?) -> String {
        guard let value else { return "--" }
        let pct = value <= 1.0 ? value * 100.0 : value
        return String(format: "%.0f%%", pct)
    }

    public static func formatCurrency(_ value: Double?) -> String {
        guard let value else { return "--" }
        let formatter = NumberFormatter()
        formatter.numberStyle = .decimal
        formatter.maximumFractionDigits = 2
        return formatter.string(from: NSNumber(value: value)) ?? "\(value)"
    }
}
