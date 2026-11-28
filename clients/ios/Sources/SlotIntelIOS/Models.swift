import Foundation

public enum RecommendationStatus: String, CaseIterable, Codable, Sendable {
    case keep = "GIỮ NGUYÊN"
    case reduceBet = "GIẢM CƯỢC"
    case considerIncrease = "CÂN NHẮC TĂNG"
    case doNotBuyBonus = "KHÔNG NÊN MUA BONUS"
    case stopSession = "DỪNG PHIÊN"

    public var shortDescription: String {
        switch self {
        case .keep:
            return "Duy trì mức cược cơ bản, tiếp tục thu thập mẫu."
        case .reduceBet:
            return "Giảm cược để bảo toàn vốn trước biến động."
        case .considerIncrease:
            return "Ngân sách & giới hạn rủi ro cho phép cân nhắc tăng nhẹ."
        case .doNotBuyBonus:
            return "Không nên mua Bonus khi ROI/vốn chưa an toàn."
        case .stopSession:
            return "Chạm ngưỡng dừng lỗ/rủi ro — nên dừng phiên ngay."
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
    public let betAction: String?
    public let recommendedBetAmount: Double?
    public let safeBetRange: SafeBetRange?
    public let buyBonusDecision: String?
    public let maxSafeBuyPrice: Double?
    public let plainReason: String?

    public init(
        betAction: String? = nil,
        recommendedBetAmount: Double? = nil,
        safeBetRange: SafeBetRange? = nil,
        buyBonusDecision: String? = nil,
        maxSafeBuyPrice: Double? = nil,
        plainReason: String? = nil
    ) {
        self.betAction = betAction
        self.recommendedBetAmount = recommendedBetAmount
        self.safeBetRange = safeBetRange
        self.buyBonusDecision = buyBonusDecision
        self.maxSafeBuyPrice = maxSafeBuyPrice
        self.plainReason = plainReason
    }
}

public struct SymbolWinStatPayload: Codable, Sendable, Equatable {
    public let symbol: String
    public let colorHex: String?
    public let appearances: Int
    public let appearanceRatePct: Double
    public let winningSpinsWithSymbol: Int
    public let winRateWhenPresentPct: Double
    public let avgWinWhenPresent: Double
    public let avgNetWhenPresent: Double

    public init(
        symbol: String,
        colorHex: String? = nil,
        appearances: Int,
        appearanceRatePct: Double,
        winningSpinsWithSymbol: Int,
        winRateWhenPresentPct: Double,
        avgWinWhenPresent: Double,
        avgNetWhenPresent: Double
    ) {
        self.symbol = symbol
        self.colorHex = colorHex
        self.appearances = appearances
        self.appearanceRatePct = appearanceRatePct
        self.winningSpinsWithSymbol = winningSpinsWithSymbol
        self.winRateWhenPresentPct = winRateWhenPresentPct
        self.avgWinWhenPresent = avgWinWhenPresent
        self.avgNetWhenPresent = avgNetWhenPresent
    }
}

public struct SpinOutcomeItem: Codable, Sendable, Equatable {
    public let spinIndex: Int
    public let betAmount: Double
    public let winAmount: Double
    public let netAmount: Double
    public let outcomeLabel: String
    public let scatterCount: Int
    public let symbolsSummary: String?
    public let timestamp: TimeInterval?

    public init(
        spinIndex: Int,
        betAmount: Double,
        winAmount: Double,
        netAmount: Double,
        outcomeLabel: String,
        scatterCount: Int = 0,
        symbolsSummary: String? = nil,
        timestamp: TimeInterval? = nil
    ) {
        self.spinIndex = spinIndex
        self.betAmount = betAmount
        self.winAmount = winAmount
        self.netAmount = netAmount
        self.outcomeLabel = outcomeLabel
        self.scatterCount = scatterCount
        self.symbolsSummary = symbolsSummary
        self.timestamp = timestamp
    }
}

public struct NextSpinForecastPayload: Codable, Sendable, Equatable {
    public let estimatedWinProbPct: Double
    public let estimatedScatterProbPct: Double
    public let expectedReturnRatio: Double?
    public let expectedPayoutMultiplier: Double?
    public let calibrationBrierScore: Double?
    public let forecastSummary: String?
    public let uncertaintyNote: String?

    public init(
        estimatedWinProbPct: Double,
        estimatedScatterProbPct: Double,
        expectedReturnRatio: Double? = nil,
        expectedPayoutMultiplier: Double? = nil,
        calibrationBrierScore: Double? = nil,
        forecastSummary: String? = nil,
        uncertaintyNote: String? = nil
    ) {
        self.estimatedWinProbPct = estimatedWinProbPct
        self.estimatedScatterProbPct = estimatedScatterProbPct
        self.expectedReturnRatio = expectedReturnRatio
        self.expectedPayoutMultiplier = expectedPayoutMultiplier
        self.calibrationBrierScore = calibrationBrierScore
        self.forecastSummary = forecastSummary
        self.uncertaintyNote = uncertaintyNote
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
    public let gameHint: String?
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
        gameHint: String? = nil,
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
        self.gameHint = gameHint
        self.timestamp = timestamp
    }
}

public struct DetectedGameInfo: Codable, Sendable, Equatable {
    public let gameId: String?
    public let gameName: String?
    public let provider: String?
    public let layout: String?
    public let confidence: Double?
}

public struct SessionInfo: Codable, Sendable, Equatable {
    public let sessionId: String?
    public let gameId: String?
    public let gameName: String?
    public let totalSpins: Int?
    public let spinCount: Int?
    public let currentBankroll: Double?
    public let initialBankroll: Double?
    public let currentBet: Double?

    public init(
        sessionId: String? = nil,
        gameId: String? = nil,
        gameName: String? = nil,
        totalSpins: Int? = nil,
        spinCount: Int? = nil,
        currentBankroll: Double? = nil,
        initialBankroll: Double? = nil,
        currentBet: Double? = nil
    ) {
        self.sessionId = sessionId
        self.gameId = gameId
        self.gameName = gameName
        self.totalSpins = totalSpins
        self.spinCount = spinCount
        self.currentBankroll = currentBankroll
        self.initialBankroll = initialBankroll
        self.currentBet = currentBet
    }

    public var resolvedSpinCount: Int {
        totalSpins ?? spinCount ?? 0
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
        status: String = RecommendationStatus.keep.rawValue,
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
        self.status = try c.decodeIfPresent(String.self, forKey: .status) ?? RecommendationStatus.keep.rawValue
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
        RecommendationStatus(rawValue: status) ?? .keep
    }
}

public struct ScatterHypothesisInfo: Codable, Sendable, Equatable {
    public let verdict: String?
    public let conclusion: String?
    public let pValue: Double?
    public let statisticallySignificant: Bool?
}

public struct ScatterBonusMetrics: Codable, Sendable, Equatable {
    public let scatterCount: Int?
    public let totalScatters: Int?
    public let spinsSinceLastScatter: Int?
    public let scattersPerSpin: Double?
    public let historicalFrequency: Double?
    public let windowedFrequencySummary: String?
    public let freeSpinTriggers: Int?
    public let hypothesisVerdict: String?
    public let verdict: String?
    public let hypothesisTest: ScatterHypothesisInfo?
    public let scatterReadyHypothesis: ScatterHypothesisInfo?
    public let pValue: Double?
    public let hasStatisticalEvidence: Bool?

    enum CodingKeys: String, CodingKey {
        case scatterCount, totalScatters, spinsSinceLastScatter, scattersPerSpin
        case historicalFrequency, windowedFrequency, freeSpinTriggers
        case hypothesisVerdict, verdict, hypothesisTest, scatterReadyHypothesis
        case pValue, hasStatisticalEvidence
    }

    public init(
        scatterCount: Int? = nil,
        totalScatters: Int? = nil,
        spinsSinceLastScatter: Int? = nil,
        scattersPerSpin: Double? = nil,
        historicalFrequency: Double? = nil,
        windowedFrequencySummary: String? = nil,
        freeSpinTriggers: Int? = nil,
        hypothesisVerdict: String? = nil,
        verdict: String? = nil,
        hypothesisTest: ScatterHypothesisInfo? = nil,
        scatterReadyHypothesis: ScatterHypothesisInfo? = nil,
        pValue: Double? = nil,
        hasStatisticalEvidence: Bool? = nil
    ) {
        self.scatterCount = scatterCount
        self.totalScatters = totalScatters
        self.spinsSinceLastScatter = spinsSinceLastScatter
        self.scattersPerSpin = scattersPerSpin
        self.historicalFrequency = historicalFrequency
        self.windowedFrequencySummary = windowedFrequencySummary
        self.freeSpinTriggers = freeSpinTriggers
        self.hypothesisVerdict = hypothesisVerdict
        self.verdict = verdict
        self.hypothesisTest = hypothesisTest
        self.scatterReadyHypothesis = scatterReadyHypothesis
        self.pValue = pValue
        self.hasStatisticalEvidence = hasStatisticalEvidence
    }

    public init(from decoder: Decoder) throws {
        let c = try decoder.container(keyedBy: CodingKeys.self)
        self.scatterCount = try c.decodeIfPresent(Int.self, forKey: .scatterCount)
        self.totalScatters = try c.decodeIfPresent(Int.self, forKey: .totalScatters)
        self.spinsSinceLastScatter = try c.decodeIfPresent(Int.self, forKey: .spinsSinceLastScatter)
        self.scattersPerSpin = try c.decodeIfPresent(Double.self, forKey: .scattersPerSpin)
        self.historicalFrequency = try c.decodeIfPresent(Double.self, forKey: .historicalFrequency)
        let wf = try c.decodeIfPresent(FlexibleJSONValue.self, forKey: .windowedFrequency)
        self.windowedFrequencySummary = wf?.asString
        self.freeSpinTriggers = try c.decodeIfPresent(Int.self, forKey: .freeSpinTriggers)
        self.hypothesisVerdict = try c.decodeIfPresent(String.self, forKey: .hypothesisVerdict)
        self.verdict = try c.decodeIfPresent(String.self, forKey: .verdict)
        self.hypothesisTest = try c.decodeIfPresent(ScatterHypothesisInfo.self, forKey: .hypothesisTest)
        self.scatterReadyHypothesis = try c.decodeIfPresent(ScatterHypothesisInfo.self, forKey: .scatterReadyHypothesis)
        self.pValue = try c.decodeIfPresent(Double.self, forKey: .pValue)
        self.hasStatisticalEvidence = try c.decodeIfPresent(Bool.self, forKey: .hasStatisticalEvidence)
    }

    public func encode(to encoder: Encoder) throws {
        var c = encoder.container(keyedBy: CodingKeys.self)
        try c.encodeIfPresent(scatterCount, forKey: .scatterCount)
        try c.encodeIfPresent(totalScatters, forKey: .totalScatters)
        try c.encodeIfPresent(spinsSinceLastScatter, forKey: .spinsSinceLastScatter)
        try c.encodeIfPresent(scattersPerSpin, forKey: .scattersPerSpin)
        try c.encodeIfPresent(historicalFrequency, forKey: .historicalFrequency)
        try c.encodeIfPresent(freeSpinTriggers, forKey: .freeSpinTriggers)
        try c.encodeIfPresent(hypothesisVerdict, forKey: .hypothesisVerdict)
        try c.encodeIfPresent(verdict, forKey: .verdict)
        try c.encodeIfPresent(hypothesisTest, forKey: .hypothesisTest)
        try c.encodeIfPresent(scatterReadyHypothesis, forKey: .scatterReadyHypothesis)
        try c.encodeIfPresent(pValue, forKey: .pValue)
        try c.encodeIfPresent(hasStatisticalEvidence, forKey: .hasStatisticalEvidence)
    }

    public var resolvedScatterCount: Int {
        scatterCount ?? totalScatters ?? 0
    }

    public var resolvedVerdict: String {
        if let v = hypothesisVerdict, !v.isEmpty { return v }
        if let v = hypothesisTest?.verdict, !v.isEmpty { return v }
        if let v = scatterReadyHypothesis?.verdict, !v.isEmpty { return v }
        if let v = verdict, !v.isEmpty { return v }
        return "Không có bằng chứng 'sắp nổ Scatter' — RNG độc lập giữa các vòng."
    }
}

public struct RtpVolatilityMetrics: Codable, Sendable, Equatable {
    public let observedRtp: Double?
    public let observedRtpPct: Double?
    public let theoreticalRtp: Double?
    public let theoreticalRtpPct: Double?
    public let standardError: Double?
    public let sampleAdequacy: String?
    public let hitRate: Double?
    public let maxDrawdown: Double?
    public let riskOfRuin: Double?

    enum CodingKeys: String, CodingKey {
        case observedRtp, observedRtpPct, theoreticalRtp, theoreticalRtpPct
        case standardError, sampleAdequacy, hitRate, maxDrawdown, riskOfRuin
    }

    public init(
        observedRtp: Double? = nil,
        observedRtpPct: Double? = nil,
        theoreticalRtp: Double? = nil,
        theoreticalRtpPct: Double? = nil,
        standardError: Double? = nil,
        sampleAdequacy: String? = nil,
        hitRate: Double? = nil,
        maxDrawdown: Double? = nil,
        riskOfRuin: Double? = nil
    ) {
        self.observedRtp = observedRtp
        self.observedRtpPct = observedRtpPct
        self.theoreticalRtp = theoreticalRtp
        self.theoreticalRtpPct = theoreticalRtpPct
        self.standardError = standardError
        self.sampleAdequacy = sampleAdequacy
        self.hitRate = hitRate
        self.maxDrawdown = maxDrawdown
        self.riskOfRuin = riskOfRuin
    }

    public init(from decoder: Decoder) throws {
        let c = try decoder.container(keyedBy: CodingKeys.self)
        self.observedRtp = try c.decodeIfPresent(Double.self, forKey: .observedRtp)
        self.observedRtpPct = try c.decodeIfPresent(Double.self, forKey: .observedRtpPct)
        self.theoreticalRtp = try c.decodeIfPresent(Double.self, forKey: .theoreticalRtp)
        self.theoreticalRtpPct = try c.decodeIfPresent(Double.self, forKey: .theoreticalRtpPct)
        self.standardError = try c.decodeIfPresent(Double.self, forKey: .standardError)
        let adequacyFlex = try c.decodeIfPresent(FlexibleJSONValue.self, forKey: .sampleAdequacy)
        self.sampleAdequacy = adequacyFlex?.asString
        self.hitRate = try c.decodeIfPresent(Double.self, forKey: .hitRate)
        self.maxDrawdown = try c.decodeIfPresent(Double.self, forKey: .maxDrawdown)
        self.riskOfRuin = try c.decodeIfPresent(Double.self, forKey: .riskOfRuin)
    }

    public var resolvedObservedRtpPercent: Double? {
        if let pct = observedRtpPct { return pct }
        if let raw = observedRtp { return raw <= 2.0 ? raw * 100.0 : raw }
        return nil
    }

    public var resolvedTheoreticalRtpPercent: Double? {
        if let pct = theoreticalRtpPct { return pct }
        if let raw = theoreticalRtp { return raw <= 2.0 ? raw * 100.0 : raw }
        return nil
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

public struct AnalysisSnapshot: Codable, Sendable, Equatable {
    public let session: SessionInfo?
    public let recommendation: RecommendationPayload?
    public let simpleDecision: SimpleDecisionPayload?
    public let scatterBonus: ScatterBonusMetrics?
    public let rtpVolatility: RtpVolatilityMetrics?
    public let risk: RiskMetrics?
    public let riskManagement: RiskMetrics?
    public let perSymbolStats: [SymbolWinStatPayload]?
    public let spinHistory: [SpinOutcomeItem]?
    public let nextSpinForecast: NextSpinForecastPayload?

    public init(
        session: SessionInfo? = nil,
        recommendation: RecommendationPayload? = nil,
        simpleDecision: SimpleDecisionPayload? = nil,
        scatterBonus: ScatterBonusMetrics? = nil,
        rtpVolatility: RtpVolatilityMetrics? = nil,
        risk: RiskMetrics? = nil,
        riskManagement: RiskMetrics? = nil,
        perSymbolStats: [SymbolWinStatPayload]? = nil,
        spinHistory: [SpinOutcomeItem]? = nil,
        nextSpinForecast: NextSpinForecastPayload? = nil
    ) {
        self.session = session
        self.recommendation = recommendation
        self.simpleDecision = simpleDecision ?? recommendation?.simpleDecision
        self.scatterBonus = scatterBonus
        self.rtpVolatility = rtpVolatility
        self.risk = risk ?? riskManagement
        self.riskManagement = riskManagement
        self.perSymbolStats = perSymbolStats
        self.spinHistory = spinHistory
        self.nextSpinForecast = nextSpinForecast
    }

    public var resolvedRisk: RiskMetrics? {
        risk ?? riskManagement
    }

    public var resolvedSimpleDecision: SimpleDecisionPayload? {
        simpleDecision ?? recommendation?.simpleDecision
    }
}

public struct VisionFrameResponse: Codable, Sendable {
    public let ok: Bool
    public let state: String?
    public let sessionId: String?
    public let game: DetectedGameInfo?
    public let analysis: AnalysisSnapshot?
}

public struct SessionAnalysisResponse: Codable, Sendable {
    public let ok: Bool
    public let session: SessionInfo?
    public let recommendation: RecommendationPayload?
    public let simpleDecision: SimpleDecisionPayload?
    public let scatterBonus: ScatterBonusMetrics?
    public let rtpVolatility: RtpVolatilityMetrics?
    public let risk: RiskMetrics?
    public let riskManagement: RiskMetrics?
    public let perSymbolStats: [SymbolWinStatPayload]?
    public let spinHistory: [SpinOutcomeItem]?
    public let nextSpinForecast: NextSpinForecastPayload?
    public let analysis: AnalysisSnapshot?

    public func resolvedSnapshot() -> AnalysisSnapshot {
        if let analysis {
            return AnalysisSnapshot(
                session: analysis.session ?? session,
                recommendation: analysis.recommendation ?? recommendation,
                simpleDecision: analysis.resolvedSimpleDecision ?? simpleDecision ?? recommendation?.simpleDecision,
                scatterBonus: analysis.scatterBonus ?? scatterBonus,
                rtpVolatility: analysis.rtpVolatility ?? rtpVolatility,
                risk: analysis.resolvedRisk ?? risk ?? riskManagement,
                perSymbolStats: analysis.perSymbolStats ?? perSymbolStats,
                spinHistory: analysis.spinHistory ?? spinHistory,
                nextSpinForecast: analysis.nextSpinForecast ?? nextSpinForecast
            )
        }
        return AnalysisSnapshot(
            session: session,
            recommendation: recommendation,
            simpleDecision: simpleDecision ?? recommendation?.simpleDecision,
            scatterBonus: scatterBonus,
            rtpVolatility: rtpVolatility,
            risk: risk ?? riskManagement,
            perSymbolStats: perSymbolStats,
            spinHistory: spinHistory,
            nextSpinForecast: nextSpinForecast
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
