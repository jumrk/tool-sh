import Foundation

public struct StandaloneGameProfile: Codable, Sendable, Equatable {
    public let gameId: String
    public let gameName: String
    public let provider: String
    public let theoreticalRtp: Double?
    public let hasBuyFeature: Bool
    public let defaultScatterProb: Double

    public init(
        gameId: String,
        gameName: String,
        provider: String,
        theoreticalRtp: Double?,
        hasBuyFeature: Bool,
        defaultScatterProb: Double = 0.08
    ) {
        self.gameId = gameId
        self.gameName = gameName
        self.provider = provider
        self.theoreticalRtp = theoreticalRtp
        self.hasBuyFeature = hasBuyFeature
        self.defaultScatterProb = defaultScatterProb
    }

    public static let knownProfiles: [StandaloneGameProfile] = [
        StandaloneGameProfile(
            gameId: "PG-MahjongWays2",
            gameName: "Đường Mạt Chược 2",
            provider: "PG Soft",
            theoreticalRtp: 0.9692,
            hasBuyFeature: false,
            defaultScatterProb: 0.085
        ),
        StandaloneGameProfile(
            gameId: "PP-Gates",
            gameName: "Gates of Olympus",
            provider: "Pragmatic Play",
            theoreticalRtp: 0.9650,
            hasBuyFeature: true,
            defaultScatterProb: 0.080
        ),
        StandaloneGameProfile(
            gameId: "JILI-SuperAce",
            gameName: "Super Ace",
            provider: "JILI",
            theoreticalRtp: 0.9700,
            hasBuyFeature: false,
            defaultScatterProb: 0.075
        )
    ]

    public static let unknown = StandaloneGameProfile(
        gameId: "unknown-slot",
        gameName: "Slot Chưa Nhận Diện",
        provider: "Unknown",
        theoreticalRtp: nil,
        hasBuyFeature: true,
        defaultScatterProb: 0.08
    )
}

public struct ExtractedHudFields: Sendable, Equatable {
    public let balance: Double?
    public let betAmount: Double?
    public let winAmount: Double?
    public let buyFeatureCost: Double?
    public let freeSpinCount: Int
    public let scatterCount: Int
    public let hasSpinCue: Bool

    public init(
        balance: Double? = nil,
        betAmount: Double? = nil,
        winAmount: Double? = nil,
        buyFeatureCost: Double? = nil,
        freeSpinCount: Int = 0,
        scatterCount: Int = 0,
        hasSpinCue: Bool = false
    ) {
        self.balance = balance
        self.betAmount = betAmount
        self.winAmount = winAmount
        self.buyFeatureCost = buyFeatureCost
        self.freeSpinCount = freeSpinCount
        self.scatterCount = scatterCount
        self.hasSpinCue = hasSpinCue
    }
}

public enum StandaloneSpinState: String, Codable, Sendable {
    case idle = "IDLE"
    case spinning = "SPINNING"
    case settling = "SETTLING"
    case resultReady = "RESULT_READY"
}

public struct StandaloneSpinRecord: Codable, Sendable, Equatable {
    public let gameId: String
    public let gameName: String
    public let provider: String
    public let spinIndex: Int
    public let timestamp: TimeInterval
    public let betAmount: Double
    public let winAmount: Double
    public let balanceBefore: Double
    public let balanceAfter: Double
    public let scatterCount: Int
    public let freeSpinCount: Int
    public let buyFeatureCost: Double
    public let isBuyFeature: Bool
    public let hasBuyFeature: Bool
    public let theoreticalRtp: Double?
}

public struct StandaloneExtractionResult: Sendable {
    public let state: StandaloneSpinState
    public let game: StandaloneGameProfile
    public let hud: ExtractedHudFields
    public let emittedSpin: StandaloneSpinRecord?
}

/// Pure Swift on-device HUD extractor and spin lifecycle FSM for iOS ReplayKit frames.
/// Converts VNRecognizeTextRequest OCR lines into balanced spin observations without server access.
public final class StandaloneOcrExtractor: @unchecked Sendable {
    private enum HudFieldKind {
        case balance, bet, win, buy, freeSpin, scatter
    }

    private var state: StandaloneSpinState = .idle
    private var spinCounter: Int = 0
    private var settleCounter: Int = 0
    private var lastKnownBalance: Double?
    private var lastKnownBet: Double?
    private var pendingBalanceBefore: Double?
    private var pendingBet: Double?
    private var pendingPeakWin: Double = 0
    private var pendingPeakScatter: Int = 0
    private var pendingFreeSpins: Int = 0
    private var pendingBuyCost: Double = 0
    private var activeGameId: String?

    private let settleFramesRequired: Int

    public init(settleFramesRequired: Int = 2) {
        self.settleFramesRequired = max(1, settleFramesRequired)
    }

    public func reset() {
        state = .idle
        spinCounter = 0
        settleCounter = 0
        lastKnownBalance = nil
        lastKnownBet = nil
        pendingBalanceBefore = nil
        pendingBet = nil
        pendingPeakWin = 0
        pendingPeakScatter = 0
        pendingFreeSpins = 0
        pendingBuyCost = 0
        activeGameId = nil
    }

    public static func detectGame(
        ocrLines: [OcrLinePayload],
        windowTitle: String? = nil,
        gameHint: String? = nil
    ) -> StandaloneGameProfile {
        if let hint = gameHint?.trimmingCharacters(in: .whitespacesAndNewlines), !hint.isEmpty {
            if let exact = StandaloneGameProfile.knownProfiles.first(where: {
                $0.gameId.caseInsensitiveCompare(hint) == .orderedSame ||
                $0.gameName.localizedCaseInsensitiveContains(hint)
            }) {
                return exact
            }
        }

        let corpus = ([windowTitle ?? ""] + ocrLines.map(\.text))
            .joined(separator: " ")
            .folding(options: [.diacriticInsensitive, .caseInsensitive], locale: Locale(identifier: "vi_VN"))

        if corpus.contains("mahjong") || corpus.contains("duong mat chuoc") || corpus.contains("mat chuoc") {
            return StandaloneGameProfile.knownProfiles[0]
        }
        if corpus.contains("gates") || corpus.contains("olympus") {
            return StandaloneGameProfile.knownProfiles[1]
        }
        if corpus.contains("super ace") || corpus.contains("jili") {
            return StandaloneGameProfile.knownProfiles[2]
        }
        return StandaloneGameProfile.unknown
    }

    public static func extractFields(from ocrLines: [OcrLinePayload]) -> ExtractedHudFields {
        var balance: Double?
        var betAmount: Double?
        var winAmount: Double?
        var buyCost: Double?
        var freeSpins = 0
        var scatterCount = 0
        var hasSpinCue = false

        for (idx, line) in ocrLines.enumerated() {
            let folded = line.text
                .folding(options: [.diacriticInsensitive, .caseInsensitive], locale: Locale(identifier: "vi_VN"))
                .trimmingCharacters(in: .whitespacesAndNewlines)

            if folded.contains("spinning") || folded.contains("dang quay") || folded.contains("good luck") || folded.contains("chuc may man") {
                hasSpinCue = true
            }

            if folded.contains("scatter") {
                if let inlineCount = extractIntegerAfterKeyword(in: folded, keyword: "scatter") {
                    scatterCount = max(scatterCount, min(12, inlineCount))
                } else {
                    scatterCount = max(scatterCount, 1)
                }
            }

            guard let kind = classifyField(folded) else { continue }
            let candidateValue = parseInlineNumber(line.text) ?? findAdjacentNumber(for: line, index: idx, in: ocrLines)

            switch kind {
            case .balance:
                if let val = candidateValue, val >= 0 { balance = val }
            case .bet:
                if let val = candidateValue, val > 0 { betAmount = val }
            case .win:
                if let val = candidateValue, val >= 0 { winAmount = max(winAmount ?? 0, val) }
            case .buy:
                if let val = candidateValue, val > 0 { buyCost = val }
            case .freeSpin:
                if let val = candidateValue, val >= 0 { freeSpins = max(freeSpins, Int(val)) }
            case .scatter:
                if let val = candidateValue, val >= 0 { scatterCount = max(scatterCount, min(12, Int(val))) }
            }
        }

        return ExtractedHudFields(
            balance: balance,
            betAmount: betAmount,
            winAmount: winAmount,
            buyFeatureCost: buyCost,
            freeSpinCount: freeSpins,
            scatterCount: scatterCount,
            hasSpinCue: hasSpinCue
        )
    }

    public func process(
        ocrLines: [OcrLinePayload],
        windowTitle: String? = nil,
        gameHint: String? = nil,
        timestamp: TimeInterval = Date().timeIntervalSince1970
    ) -> StandaloneExtractionResult {
        let game = Self.detectGame(ocrLines: ocrLines, windowTitle: windowTitle, gameHint: gameHint)
        if activeGameId != nil && activeGameId != game.gameId {
            // Game switched — reset FSM state cleanly without leaking prior game's balances.
            reset()
        }
        activeGameId = game.gameId

        let hud = Self.extractFields(from: ocrLines)
        if let bet = hud.betAmount, bet > 0 {
            lastKnownBet = bet
        }

        let effectiveBet = hud.betAmount ?? lastKnownBet ?? 1000
        if lastKnownBalance == nil, let bal = hud.balance {
            lastKnownBalance = bal
        }

        var emitted: StandaloneSpinRecord?

        switch state {
        case .idle, .resultReady:
            if hud.hasSpinCue {
                state = .spinning
                settleCounter = 0
                pendingBalanceBefore = lastKnownBalance ?? hud.balance ?? (effectiveBet * 100)
                pendingBet = effectiveBet
                pendingPeakWin = hud.winAmount ?? 0
                pendingPeakScatter = hud.scatterCount
                pendingFreeSpins = hud.freeSpinCount
                pendingBuyCost = hud.buyFeatureCost ?? 0
            } else if let prevBal = lastKnownBalance, let curBal = hud.balance, abs(curBal - prevBal) > 0.0001 {
                let delta = curBal - prevBal
                if delta < 0 && abs(abs(delta) - effectiveBet) <= max(1.0, effectiveBet * 0.15) {
                    // Bet was just deducted at spin start.
                    state = .spinning
                    settleCounter = 0
                    pendingBalanceBefore = prevBal
                    pendingBet = abs(delta)
                    pendingPeakWin = hud.winAmount ?? 0
                    pendingPeakScatter = hud.scatterCount
                    pendingFreeSpins = hud.freeSpinCount
                    pendingBuyCost = hud.buyFeatureCost ?? 0
                } else {
                    // Direct single-frame balance delta settlement observed.
                    let resolvedWin = hud.winAmount ?? max(0, delta + effectiveBet)
                    emitted = buildSpinRecord(
                        game: game,
                        bet: effectiveBet,
                        win: resolvedWin,
                        balanceBefore: prevBal,
                        balanceAfter: curBal,
                        scatterCount: hud.scatterCount,
                        freeSpinCount: hud.freeSpinCount,
                        buyCost: hud.buyFeatureCost ?? 0,
                        timestamp: timestamp
                    )
                    state = .resultReady
                }
            }
        case .spinning, .settling:
            pendingPeakWin = max(pendingPeakWin, hud.winAmount ?? 0)
            pendingPeakScatter = max(pendingPeakScatter, hud.scatterCount)
            pendingFreeSpins = max(pendingFreeSpins, hud.freeSpinCount)
            if let buy = hud.buyFeatureCost, buy > 0 {
                pendingBuyCost = buy
            }

            let curBal = hud.balance ?? lastKnownBalance ?? (pendingBalanceBefore ?? 0)
            let beforeBal = pendingBalanceBefore ?? curBal
            let hasSettledSignal = !hud.hasSpinCue && (
                (hud.balance != nil && abs(curBal - beforeBal) > 0.0001) ||
                (hud.winAmount != nil)
            )

            if hasSettledSignal {
                state = .settling
                settleCounter += 1
                if settleCounter >= settleFramesRequired || (hud.balance != nil && abs(curBal - beforeBal) > 0.0001) {
                    let bet = pendingBet ?? effectiveBet
                    let deltaWin = max(0, curBal - (beforeBal - bet))
                    let resolvedWin = max(pendingPeakWin, hud.balance != nil ? deltaWin : pendingPeakWin)
                    emitted = buildSpinRecord(
                        game: game,
                        bet: bet,
                        win: resolvedWin,
                        balanceBefore: beforeBal,
                        balanceAfter: curBal,
                        scatterCount: pendingPeakScatter,
                        freeSpinCount: pendingFreeSpins,
                        buyCost: pendingBuyCost,
                        timestamp: timestamp
                    )
                    state = .resultReady
                    settleCounter = 0
                }
            } else {
                settleCounter = 0
            }
        }

        if let bal = hud.balance {
            lastKnownBalance = bal
        }

        return StandaloneExtractionResult(
            state: state,
            game: game,
            hud: hud,
            emittedSpin: emitted
        )
    }

    private func buildSpinRecord(
        game: StandaloneGameProfile,
        bet: Double,
        win: Double,
        balanceBefore: Double,
        balanceAfter: Double,
        scatterCount: Int,
        freeSpinCount: Int,
        buyCost: Double,
        timestamp: TimeInterval
    ) -> StandaloneSpinRecord {
        spinCounter += 1
        return StandaloneSpinRecord(
            gameId: game.gameId,
            gameName: game.gameName,
            provider: game.provider,
            spinIndex: spinCounter,
            timestamp: timestamp,
            betAmount: bet,
            winAmount: win,
            balanceBefore: balanceBefore,
            balanceAfter: balanceAfter,
            scatterCount: scatterCount,
            freeSpinCount: freeSpinCount,
            buyFeatureCost: buyCost,
            isBuyFeature: buyCost > 0,
            hasBuyFeature: game.hasBuyFeature,
            theoreticalRtp: game.theoreticalRtp
        )
    }

    private static func classifyField(_ folded: String) -> HudFieldKind? {
        if folded.contains("so du") || folded.contains("balance") || folded.contains("cash") || folded.contains("credit") {
            return .balance
        }
        if folded.contains("cuoc") || folded.contains("bet") || folded.contains("stake") {
            return .bet
        }
        if folded.contains("thang") || folded.contains("win") || folded.contains("trung") {
            return .win
        }
        if folded.contains("mua") || folded.contains("buy") {
            return .buy
        }
        if folded.contains("free spin") || folded.contains("mien phi") {
            return .freeSpin
        }
        if folded.contains("scatter") {
            return .scatter
        }
        return nil
    }

    private static func extractIntegerAfterKeyword(in text: String, keyword: String) -> Int? {
        guard let range = text.range(of: keyword) else { return nil }
        let suffix = String(text[range.upperBound...])
        let digits = suffix.components(separatedBy: CharacterSet.decimalDigits.inverted).first(where: { !$0.isEmpty })
        return digits.flatMap(Int.init)
    }

    private static func findAdjacentNumber(for labelLine: OcrLinePayload, index: Int, in allLines: [OcrLinePayload]) -> Double? {
        let labelMidY = labelLine.y + labelLine.height / 2
        let labelRight = labelLine.x + labelLine.width
        var best: (dist: Int, value: Double)?

        for (otherIdx, candidate) in allLines.enumerated() where otherIdx != index {
            guard let val = parseFlexibleNumber(candidate.text) else { continue }
            let candMidY = candidate.y + candidate.height / 2
            let dy = abs(candMidY - labelMidY)
            let dx = candidate.x - labelRight

            let sameRowToRight = dy <= max(24, labelLine.height) && dx >= -10 && dx <= 360
            let directlyBelow = (candidate.y >= labelLine.y) &&
                (candidate.y - (labelLine.y + labelLine.height) <= 75) &&
                abs(candidate.x - labelLine.x) <= max(140, labelLine.width)

            if sameRowToRight || directlyBelow {
                let score = dy * 2 + max(0, dx)
                if best == nil || score < best!.dist {
                    best = (score, val)
                }
            }
        }
        return best?.value
    }

    private static func parseInlineNumber(_ raw: String) -> Double? {
        let cleaned = raw
            .replacingOccurrences(of: "đ", with: "", options: .caseInsensitive)
            .replacingOccurrences(of: "vnd", with: "", options: .caseInsensitive)
        let allowed = CharacterSet(charactersIn: "0123456789.,")
        let tokens = cleaned
            .components(separatedBy: allowed.inverted)
            .filter { token in token.contains(where: \.isNumber) }
        for token in tokens.reversed() {
            if let parsed = parseFlexibleNumber(token) {
                return parsed
            }
        }
        return nil
    }

    /// Parses mixed Vietnamese/English number formatting:
    /// "14.13" -> 14.13, "1,000" -> 1000, "1.000đ" -> 1000, "10,000.50" -> 10000.50, "1.250.000" -> 1250000.
    public static func parseFlexibleNumber(_ raw: String) -> Double? {
        let stripped = raw
            .trimmingCharacters(in: .whitespacesAndNewlines)
            .replacingOccurrences(of: "đ", with: "", options: .caseInsensitive)
            .replacingOccurrences(of: "vnd", with: "", options: .caseInsensitive)
            .filter { $0.isNumber || $0 == "." || $0 == "," }

        guard !stripped.isEmpty, stripped.contains(where: \.isNumber) else {
            return nil
        }

        let dotCount = stripped.filter { $0 == "." }.count
        let commaCount = stripped.filter { $0 == "," }.count

        var normalized = stripped
        if dotCount > 0 && commaCount > 0 {
            if let lastDot = stripped.lastIndex(of: "."), let lastComma = stripped.lastIndex(of: ",") {
                if lastDot > lastComma {
                    normalized = stripped.replacingOccurrences(of: ",", with: "")
                } else {
                    normalized = stripped.replacingOccurrences(of: ".", with: "").replacingOccurrences(of: ",", with: ".")
                }
            }
        } else if dotCount > 1 {
            normalized = stripped.replacingOccurrences(of: ".", with: "")
        } else if commaCount > 1 {
            normalized = stripped.replacingOccurrences(of: ",", with: "")
        } else if dotCount == 1 {
            let parts = stripped.split(separator: ".", omittingEmptySubsequences: false)
            if parts.count == 2, parts[1].count == 3, let prefixInt = Int(parts[0]), prefixInt >= 1 {
                // e.g. "1.000" or "250.000" -> Vietnamese thousands separator
                normalized = stripped.replacingOccurrences(of: ".", with: "")
            }
        } else if commaCount == 1 {
            let parts = stripped.split(separator: ",", omittingEmptySubsequences: false)
            if parts.count == 2, parts[1].count == 3 {
                normalized = stripped.replacingOccurrences(of: ",", with: "")
            } else {
                normalized = stripped.replacingOccurrences(of: ",", with: ".")
            }
        }

        return Double(normalized)
    }
}
