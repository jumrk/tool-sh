import Foundation
#if canImport(CoreGraphics)
import CoreGraphics
#endif

public struct StandaloneBaccaratTableProfile: Codable, Sendable, Equatable {
    public let tableId: String
    public let tableName: String
    public let provider: String
    public let isCommissionFree: Bool

    public init(
        tableId: String,
        tableName: String,
        provider: String,
        isCommissionFree: Bool = false
    ) {
        self.tableId = tableId
        self.tableName = tableName
        self.provider = provider
        self.isCommissionFree = isCommissionFree
    }

    public static let universal = StandaloneBaccaratTableProfile(
        tableId: "universal-baccarat",
        tableName: "Baccarat (Tự động)",
        provider: "Universal",
        isCommissionFree: false
    )
}

public struct ExtractedBaccaratHud: Sendable, Equatable {
    public let tableName: String?
    public let shoeHandLabel: String?
    public let bankerCount: Int?
    public let playerCount: Int?
    public let tieCount: Int?
    public let totalHands: Int?
    public let balance: Double?
    public let betAmount: Double?
    public let winAmount: Double?
    public let isCommissionFree: Bool
    public let observedCardRanks: [Int]
    public let hasBaccaratCue: Bool

    public init(
        tableName: String? = nil,
        shoeHandLabel: String? = nil,
        bankerCount: Int? = nil,
        playerCount: Int? = nil,
        tieCount: Int? = nil,
        totalHands: Int? = nil,
        balance: Double? = nil,
        betAmount: Double? = nil,
        winAmount: Double? = nil,
        isCommissionFree: Bool = false,
        observedCardRanks: [Int] = [],
        hasBaccaratCue: Bool = false
    ) {
        self.tableName = tableName
        self.shoeHandLabel = shoeHandLabel
        self.bankerCount = bankerCount
        self.playerCount = playerCount
        self.tieCount = tieCount
        self.totalHands = totalHands
        self.balance = balance
        self.betAmount = betAmount
        self.winAmount = winAmount
        self.isCommissionFree = isCommissionFree
        self.observedCardRanks = observedCardRanks
        self.hasBaccaratCue = hasBaccaratCue
    }
}

public enum BaccaratTableState: String, Codable, Sendable {
    case idle = "IDLE"
    case betting = "BETTING"
    case dealing = "DEALING"
    case settled = "SETTLED"
}

public struct StandaloneBaccaratHand: Codable, Sendable, Equatable {
    public let tableId: String
    public let tableName: String
    public let shoeId: String
    public let handIndex: Int
    public let timestamp: TimeInterval
    public let outcome: BaccaratOutcome
    public let betSide: BaccaratOutcome?
    public let betAmount: Double
    public let winAmount: Double
    public let balanceBefore: Double
    public let balanceAfter: Double
    public let isCommissionFree: Bool
    public let cardsObserved: [Int]
    public let source: String

    public init(
        tableId: String,
        tableName: String,
        shoeId: String,
        handIndex: Int,
        timestamp: TimeInterval,
        outcome: BaccaratOutcome,
        betSide: BaccaratOutcome? = nil,
        betAmount: Double = 0,
        winAmount: Double = 0,
        balanceBefore: Double = 0,
        balanceAfter: Double = 0,
        isCommissionFree: Bool = false,
        cardsObserved: [Int] = [],
        source: String = "ios-ocr"
    ) {
        self.tableId = tableId
        self.tableName = tableName
        self.shoeId = shoeId
        self.handIndex = handIndex
        self.timestamp = timestamp
        self.outcome = outcome
        self.betSide = betSide
        self.betAmount = betAmount
        self.winAmount = winAmount
        self.balanceBefore = balanceBefore
        self.balanceAfter = balanceAfter
        self.isCommissionFree = isCommissionFree
        self.cardsObserved = cardsObserved
        self.source = source
    }
}

public struct BaccaratExtractionResult: Sendable {
    public let state: BaccaratTableState
    public let table: StandaloneBaccaratTableProfile
    public let hud: ExtractedBaccaratHud
    public let visualRoadmap: VisualRoadmapAnalysis?
    public let emittedHands: [StandaloneBaccaratHand]
}

/// Pure Swift on-device Baccarat table HUD & roadmap extractor for iOS ReplayKit and WKWebView snapshots.
/// Works universally across any Baccarat table (`Baccarat C07`, Sexy, Evolution, WM, DG, SA)
/// while filtering out portal/promo banners (`Tân Thủ`, `Lì Xì`, `Khuyến Mãi`, `SHBET`, etc.).
public final class StandaloneBaccaratExtractor: @unchecked Sendable {
    private static let promoLobbyKeywords: [String] = [
        "tan thu", "khoi dong", "khui dong", "li xi", "tri an", "hoi vien", "hoan tra",
        "khuyen mai", "khuyen ma", "hong bao", "shbet", "sssh", "trang chu", "cskh",
        "tai khoan", "dang nhap", "dang ky", "nap tien", "rut tien", "1000 ty"
    ]

    private let roadmapAnalyzer = OnDeviceBaccaratVisionAnalyzer()
    private var activeTable: StandaloneBaccaratTableProfile = .universal
    private var activeShoeId: String = "shoe-1"
    private var lastTotalHands: Int?
    private var lastBankerCount: Int?
    private var lastPlayerCount: Int?
    private var lastTieCount: Int?
    private var lastVisualTotal: Int = 0
    private var lastKnownBalance: Double?
    private var lastKnownBet: Double?
    private var currentState: BaccaratTableState = .idle
    private var handCounter: Int = 0

    public init() {}

    public func reset() {
        roadmapAnalyzer.reset()
        activeTable = .universal
        activeShoeId = "shoe-1"
        lastTotalHands = nil
        lastBankerCount = nil
        lastPlayerCount = nil
        lastTieCount = nil
        lastVisualTotal = 0
        lastKnownBalance = nil
        lastKnownBet = nil
        currentState = .idle
        handCounter = 0
    }

    public static func detectTable(
        ocrLines: [OcrLinePayload],
        windowTitle: String? = nil,
        tableHint: String? = nil
    ) -> StandaloneBaccaratTableProfile {
        if let hint = tableHint?.trimmingCharacters(in: .whitespacesAndNewlines), !hint.isEmpty {
            let slug = slugify(hint)
            return StandaloneBaccaratTableProfile(
                tableId: "baccarat-\(slug)",
                tableName: hint,
                provider: providerFromText(hint),
                isCommissionFree: hint.lowercased().contains("super 6") || hint.lowercased().contains("no comm")
            )
        }

        let allTexts = ([windowTitle ?? ""] + ocrLines.map(\.text))
        for raw in allTexts {
            let trimmed = raw.trimmingCharacters(in: .whitespacesAndNewlines)
            guard !trimmed.isEmpty else { continue }
            let folded = fold(trimmed)
            if promoLobbyKeywords.contains(where: { folded.contains($0) }) { continue }

            if folded.contains("baccarat") || folded.contains("baccara") {
                let slug = slugify(trimmed)
                return StandaloneBaccaratTableProfile(
                    tableId: slug.isEmpty ? "universal-baccarat" : "baccarat-\(slug)",
                    tableName: trimmed,
                    provider: providerFromText(trimmed),
                    isCommissionFree: folded.contains("super 6") || folded.contains("no comm")
                )
            }
        }

        return .universal
    }

    public static func extractHud(from ocrLines: [OcrLinePayload]) -> ExtractedBaccaratHud {
        var tableName: String?
        var shoeHandLabel: String?
        var bankerCount: Int?
        var playerCount: Int?
        var tieCount: Int?
        var totalHands: Int?
        var balance: Double?
        var betAmount: Double?
        var winAmount: Double?
        var isCommissionFree = false
        var hasBaccaratCue = false

        for (idx, line) in ocrLines.enumerated() {
            let raw = line.text.trimmingCharacters(in: .whitespacesAndNewlines)
            guard !raw.isEmpty else { continue }
            let folded = fold(raw)

            if folded.contains("baccarat") || folded.contains("nha cai") || folded.contains("nha con") ||
               folded.contains("banker") || folded.contains("player") {
                hasBaccaratCue = true
            }
            if folded.contains("baccarat") && tableName == nil {
                tableName = raw
            }
            if folded.contains("super 6") || folded.contains("no comm") || folded.contains("khong hoa hong") {
                isCommissionFree = true
            }
            if shoeHandLabel == nil, raw.range(of: #"\d{3,6}\s*/\s*\d{1,3}"#, options: .regularExpression) != nil {
                shoeHandLabel = raw
                hasBaccaratCue = true
            }

            // Counter parsing: "B 21", "B: 21", "P 17", "T 5", "Total 43"
            if let b = extractCounter(folded: folded, labels: ["b", "banker", "nha cai", "cai"]) {
                bankerCount = b
                hasBaccaratCue = true
            }
            if let p = extractCounter(folded: folded, labels: ["p", "player", "nha con", "con"]) {
                playerCount = p
                hasBaccaratCue = true
            }
            if let t = extractCounter(folded: folded, labels: ["t", "tie", "hoa"]) {
                tieCount = t
                hasBaccaratCue = true
            }
            if let tot = extractCounter(folded: folded, labels: ["total", "tong van", "van"]) {
                totalHands = tot
                hasBaccaratCue = true
            }

            // Currency fields
            if folded.contains("so du") || folded.contains("balance") || folded.contains("cash") ||
               folded.contains("credit") || folded.range(of: #"\b(du|von)\b"#, options: .regularExpression) != nil {
                if let val = parseInlineNumber(raw) ?? findAdjacentNumber(for: line, index: idx, in: ocrLines) {
                    balance = val
                }
            } else if folded.contains("cuoc") || folded.contains("bet") || folded.contains("stake") {
                if let val = parseInlineNumber(raw) ?? findAdjacentNumber(for: line, index: idx, in: ocrLines), val > 0 {
                    betAmount = val
                }
            } else if folded.contains("thang") || folded.contains("win") || folded.contains("trung") {
                if let val = parseInlineNumber(raw) ?? findAdjacentNumber(for: line, index: idx, in: ocrLines) {
                    winAmount = max(winAmount ?? 0, val)
                }
            }
        }

        if totalHands == nil, let b = bankerCount, let p = playerCount, let t = tieCount {
            totalHands = b + p + t
        }

        return ExtractedBaccaratHud(
            tableName: tableName,
            shoeHandLabel: shoeHandLabel,
            bankerCount: bankerCount,
            playerCount: playerCount,
            tieCount: tieCount,
            totalHands: totalHands,
            balance: balance,
            betAmount: betAmount,
            winAmount: winAmount,
            isCommissionFree: isCommissionFree,
            observedCardRanks: [],
            hasBaccaratCue: hasBaccaratCue
        )
    }

    #if canImport(CoreGraphics)
    public func process(
        ocrLines: [OcrLinePayload],
        cgImage: CGImage? = nil,
        windowTitle: String? = nil,
        tableHint: String? = nil,
        timestamp: TimeInterval = Date().timeIntervalSince1970
    ) -> BaccaratExtractionResult {
        let visual = cgImage.flatMap { roadmapAnalyzer.analyze(cgImage: $0) }
        return processInternal(
            ocrLines: ocrLines,
            visual: visual,
            windowTitle: windowTitle,
            tableHint: tableHint,
            timestamp: timestamp
        )
    }
    #else
    public func process(
        ocrLines: [OcrLinePayload],
        windowTitle: String? = nil,
        tableHint: String? = nil,
        timestamp: TimeInterval = Date().timeIntervalSince1970
    ) -> BaccaratExtractionResult {
        processInternal(
            ocrLines: ocrLines,
            visual: nil,
            windowTitle: windowTitle,
            tableHint: tableHint,
            timestamp: timestamp
        )
    }
    #endif

    private func processInternal(
        ocrLines: [OcrLinePayload],
        visual: VisualRoadmapAnalysis?,
        windowTitle: String?,
        tableHint: String?,
        timestamp: TimeInterval
    ) -> BaccaratExtractionResult {
        let hud = Self.extractHud(from: ocrLines)
        if isPromoLobby(ocrLines: ocrLines, hud: hud, visual: visual) && lastKnownBalance == nil && lastTotalHands == nil {
            currentState = .idle
            return BaccaratExtractionResult(
                state: .idle,
                table: .universal,
                hud: hud,
                visualRoadmap: visual,
                emittedHands: []
            )
        }

        let detected = Self.detectTable(ocrLines: ocrLines, windowTitle: windowTitle, tableHint: tableHint)
        if detected.tableId != StandaloneBaccaratTableProfile.universal.tableId {
            activeTable = detected
        }

        if let shoeLabel = hud.shoeHandLabel {
            let shoePrefix = shoeLabel.split(separator: "/").first?.trimmingCharacters(in: .whitespaces)
            if let shoePrefix, !shoePrefix.isEmpty {
                activeShoeId = "shoe-\(shoePrefix)"
            }
        }

        if let bet = hud.betAmount, bet > 0 {
            lastKnownBet = bet
        }
        let prevBalance = lastKnownBalance
        if lastKnownBalance == nil, let bal = hud.balance {
            lastKnownBalance = bal
        }

        var emitted: [StandaloneBaccaratHand] = []
        let bNow = hud.bankerCount
        let pNow = hud.playerCount
        let tNow = hud.tieCount
        let totalNow = hud.totalHands ?? ((bNow != nil && pNow != nil && tNow != nil) ? (bNow! + pNow! + tNow!) : nil)

        // 1) Detect hand outcome from B/P/T counter increments
        if let totalNow {
            if let prevTotal = lastTotalHands {
                if totalNow > prevTotal {
                    var outcome: BaccaratOutcome = .banker
                    if let bNow, let prevB = lastBankerCount, bNow > prevB {
                        outcome = .banker
                    } else if let pNow, let prevP = lastPlayerCount, pNow > prevP {
                        outcome = .player
                    } else if let tNow, let prevT = lastTieCount, tNow > prevT {
                        outcome = .tie
                    } else if let lastVis = visual?.recentSequence.last {
                        outcome = lastVis
                    }

                    let hand = makeHandRecord(
                        outcome: outcome,
                        prevBalance: prevBalance,
                        curBalance: hud.balance,
                        bet: hud.betAmount ?? lastKnownBet ?? 0,
                        win: hud.winAmount ?? 0,
                        isCommissionFree: hud.isCommissionFree || activeTable.isCommissionFree,
                        source: "ios-ocr",
                        timestamp: timestamp
                    )
                    emitted.append(hand)
                    currentState = .settled
                } else if totalNow < prevTotal {
                    // New shoe started on table
                    handCounter = 0
                }
            }
            lastTotalHands = totalNow
            lastBankerCount = bNow ?? lastBankerCount
            lastPlayerCount = pNow ?? lastPlayerCount
            lastTieCount = tNow ?? lastTieCount
        } else if let visual, visual.detectedTotalFromGrid > 0 {
            // 2) Fallback: detect newly landed cell from visual Bead Plate roadmap
            if lastVisualTotal == 0 && visual.recentSequence.count > 0 {
                lastVisualTotal = visual.detectedTotalFromGrid
            } else if visual.hasRoadmapChanged && visual.detectedTotalFromGrid > lastVisualTotal,
                      let lastOutcome = visual.recentSequence.last {
                let hand = makeHandRecord(
                    outcome: lastOutcome,
                    prevBalance: prevBalance,
                    curBalance: hud.balance,
                    bet: hud.betAmount ?? lastKnownBet ?? 0,
                    win: hud.winAmount ?? 0,
                    isCommissionFree: hud.isCommissionFree || activeTable.isCommissionFree,
                    source: "roadmap-cv",
                    timestamp: timestamp
                )
                emitted.append(hand)
                lastVisualTotal = visual.detectedTotalFromGrid
                currentState = .settled
            }
        }

        if let bal = hud.balance {
            lastKnownBalance = bal
        }
        if emitted.isEmpty && (hud.hasBaccaratCue || (visual?.detectedTotalFromGrid ?? 0) > 0) {
            currentState = .betting
        }

        return BaccaratExtractionResult(
            state: currentState,
            table: activeTable,
            hud: hud,
            visualRoadmap: visual,
            emittedHands: emitted
        )
    }

    private func makeHandRecord(
        outcome: BaccaratOutcome,
        prevBalance: Double?,
        curBalance: Double?,
        bet: Double,
        win: Double,
        isCommissionFree: Bool,
        source: String,
        timestamp: TimeInterval
    ) -> StandaloneBaccaratHand {
        handCounter += 1
        let beforeBal = prevBalance ?? curBalance ?? 0
        let afterBal = curBalance ?? beforeBal
        let delta = afterBal - beforeBal
        let resolvedWin = win > 0 ? win : max(0, delta + bet)
        let betSide: BaccaratOutcome? = (bet > 0 && abs(delta) > 0.001)
            ? (delta > 0 ? outcome : (outcome == .banker ? .player : .banker))
            : nil

        return StandaloneBaccaratHand(
            tableId: activeTable.tableId,
            tableName: activeTable.tableName,
            shoeId: activeShoeId,
            handIndex: handCounter,
            timestamp: timestamp,
            outcome: outcome,
            betSide: betSide,
            betAmount: bet,
            winAmount: resolvedWin,
            balanceBefore: beforeBal,
            balanceAfter: afterBal,
            isCommissionFree: isCommissionFree,
            cardsObserved: [],
            source: source
        )
    }

    private func isPromoLobby(
        ocrLines: [OcrLinePayload],
        hud: ExtractedBaccaratHud,
        visual: VisualRoadmapAnalysis?
    ) -> Bool {
        if hud.hasBaccaratCue || hud.balance != nil || hud.betAmount != nil || (visual?.detectedTotalFromGrid ?? 0) >= 3 {
            return false
        }
        let corpus = Self.fold(ocrLines.map(\.text).joined(separator: " "))
        return Self.promoLobbyKeywords.contains(where: { corpus.contains($0) })
    }

    private static func providerFromText(_ text: String) -> String {
        let lower = text.lowercased()
        if lower.contains("sexy") { return "AE Sexy" }
        if lower.contains("evo") { return "Evolution" }
        if lower.contains("wm") { return "WM Casino" }
        if lower.contains("dg") { return "Dream Gaming" }
        if lower.contains("sa") { return "SA Gaming" }
        return "Live Casino"
    }

    private static func fold(_ text: String) -> String {
        text.folding(options: [.diacriticInsensitive, .caseInsensitive], locale: Locale(identifier: "vi_VN"))
    }

    private static func slugify(_ text: String) -> String {
        let folded = fold(text).lowercased()
        let parts = folded.components(separatedBy: CharacterSet.alphanumerics.inverted).filter { !$0.isEmpty }
        return parts.prefix(4).joined(separator: "-")
    }

    private static func extractCounter(folded: String, labels: [String]) -> Int? {
        for label in labels {
            let escaped = NSRegularExpression.escapedPattern(for: label)
            let pattern = #"(?:^|\s)"# + escaped + #"(?:\s*[:=\-]|\s)+(\d{1,3})(?=$|\s)"#
            if let regex = try? NSRegularExpression(pattern: pattern, options: .caseInsensitive),
               let match = regex.firstMatch(in: folded, range: NSRange(folded.startIndex..., in: folded)),
               let numRange = Range(match.range(at: 1), in: folded) {
                return Int(folded[numRange])
            }
        }
        return nil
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
        let allowed = CharacterSet(charactersIn: "0123456789.,kK")
        let tokens = cleaned
            .components(separatedBy: allowed.inverted)
            .filter { $0.contains(where: \.isNumber) }
        for token in tokens.reversed() {
            if let parsed = parseFlexibleNumber(token) {
                return parsed
            }
        }
        return nil
    }

    /// Parses mixed Vietnamese/English numbers and 'k' shorthand ("400.1K" -> 400100, "10k" -> 10000, "14.13" -> 14.13).
    public static func parseFlexibleNumber(_ raw: String) -> Double? {
        let trimmedLower = raw
            .trimmingCharacters(in: .whitespacesAndNewlines)
            .replacingOccurrences(of: "đ", with: "", options: .caseInsensitive)
            .replacingOccurrences(of: "vnd", with: "", options: .caseInsensitive)
            .lowercased()

        let hasKSuffix = trimmedLower.hasSuffix("k")
        let stripped = trimmedLower.filter { $0.isNumber || $0 == "." || $0 == "," }
        guard !stripped.isEmpty, stripped.contains(where: \.isNumber) else { return nil }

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
            if parts.count == 2, parts[1].count == 3, !hasKSuffix, let prefixInt = Int(parts[0]), prefixInt >= 1 {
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

        guard let baseVal = Double(normalized) else { return nil }
        return hasKSuffix ? baseVal * 1000.0 : baseVal
    }
}
