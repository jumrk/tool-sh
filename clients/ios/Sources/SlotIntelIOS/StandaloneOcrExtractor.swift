import Foundation
#if canImport(CoreGraphics)
import CoreGraphics
#endif

public struct StandaloneGameProfile: Codable, Sendable, Equatable {
    public let gameId: String
    public let gameName: String
    public let provider: String
    public let theoreticalRtp: Double?
    public let hasBuyFeature: Bool
    public let defaultScatterProb: Double
    public let gridCols: Int
    public let gridRows: Int
    public let aliases: [String]

    public init(
        gameId: String,
        gameName: String,
        provider: String,
        theoreticalRtp: Double?,
        hasBuyFeature: Bool,
        defaultScatterProb: Double = 0.08,
        gridCols: Int = 5,
        gridRows: Int = 4,
        aliases: [String] = []
    ) {
        self.gameId = gameId
        self.gameName = gameName
        self.provider = provider
        self.theoreticalRtp = theoreticalRtp
        self.hasBuyFeature = hasBuyFeature
        self.defaultScatterProb = defaultScatterProb
        self.gridCols = gridCols
        self.gridRows = gridRows
        self.aliases = aliases
    }

    public static let knownProfiles: [StandaloneGameProfile] = [
        StandaloneGameProfile(
            gameId: "PG-MahjongWays2",
            gameName: "Đường Mạt Chược 2",
            provider: "PG Soft",
            theoreticalRtp: 0.9695,
            hasBuyFeature: false,
            defaultScatterProb: 0.085,
            gridCols: 5,
            gridRows: 4,
            aliases: ["mahjong ways 2", "duong mat chuoc 2", "mat chuoc 2"]
        ),
        StandaloneGameProfile(
            gameId: "PG-MahjongWays1",
            gameName: "Đường Mạt Chược 1",
            provider: "PG Soft",
            theoreticalRtp: 0.9692,
            hasBuyFeature: false,
            defaultScatterProb: 0.082,
            gridCols: 5,
            gridRows: 4,
            aliases: ["mahjong ways 1", "mahjong ways", "duong mat chuoc", "mat chuoc"]
        ),
        StandaloneGameProfile(
            gameId: "PP-Gates",
            gameName: "Gates of Olympus",
            provider: "Pragmatic Play",
            theoreticalRtp: 0.9650,
            hasBuyFeature: true,
            defaultScatterProb: 0.080,
            gridCols: 6,
            gridRows: 5,
            aliases: ["gates of olympus", "olympus", "gates"]
        ),
        StandaloneGameProfile(
            gameId: "PP-SweetBonanza",
            gameName: "Sweet Bonanza",
            provider: "Pragmatic Play",
            theoreticalRtp: 0.9648,
            hasBuyFeature: true,
            defaultScatterProb: 0.082,
            gridCols: 6,
            gridRows: 5,
            aliases: ["sweet bonanza", "bonanza"]
        ),
        StandaloneGameProfile(
            gameId: "PP-StarlightPrincess",
            gameName: "Starlight Princess",
            provider: "Pragmatic Play",
            theoreticalRtp: 0.9650,
            hasBuyFeature: true,
            defaultScatterProb: 0.080,
            gridCols: 6,
            gridRows: 5,
            aliases: ["starlight princess", "starlight"]
        ),
        StandaloneGameProfile(
            gameId: "JILI-SuperAce",
            gameName: "Super Ace",
            provider: "JILI",
            theoreticalRtp: 0.9700,
            hasBuyFeature: false,
            defaultScatterProb: 0.075,
            gridCols: 5,
            gridRows: 4,
            aliases: ["super ace"]
        ),
        StandaloneGameProfile(
            gameId: "PG-FortuneTiger",
            gameName: "Fortune Tiger",
            provider: "PG Soft",
            theoreticalRtp: 0.9681,
            hasBuyFeature: false,
            defaultScatterProb: 0.050,
            gridCols: 3,
            gridRows: 3,
            aliases: ["fortune tiger", "ho may man"]
        ),
        StandaloneGameProfile(
            gameId: "PG-FortuneOx",
            gameName: "Fortune Ox",
            provider: "PG Soft",
            theoreticalRtp: 0.9675,
            hasBuyFeature: false,
            defaultScatterProb: 0.055,
            gridCols: 3,
            gridRows: 3,
            aliases: ["fortune ox", "trau may man"]
        ),
        StandaloneGameProfile(
            gameId: "PG-FortuneRabbit",
            gameName: "Fortune Rabbit",
            provider: "PG Soft",
            theoreticalRtp: 0.9675,
            hasBuyFeature: false,
            defaultScatterProb: 0.055,
            gridCols: 3,
            gridRows: 3,
            aliases: ["fortune rabbit", "tho may man"]
        ),
        StandaloneGameProfile(
            gameId: "PG-WildBandito",
            gameName: "Wild Bandito",
            provider: "PG Soft",
            theoreticalRtp: 0.9673,
            hasBuyFeature: false,
            defaultScatterProb: 0.080,
            gridCols: 5,
            gridRows: 4,
            aliases: ["wild bandito", "bandito"]
        ),
        StandaloneGameProfile(
            gameId: "PG-TreasuresOfAztec",
            gameName: "Kho Báu Aztec",
            provider: "PG Soft",
            theoreticalRtp: 0.9671,
            hasBuyFeature: true,
            defaultScatterProb: 0.085,
            gridCols: 6,
            gridRows: 5,
            aliases: ["treasures of aztec", "kho bau aztec", "aztec"]
        ),
        StandaloneGameProfile(
            gameId: "PP-SugarRush",
            gameName: "Sugar Rush",
            provider: "Pragmatic Play",
            theoreticalRtp: 0.9650,
            hasBuyFeature: true,
            defaultScatterProb: 0.078,
            gridCols: 7,
            gridRows: 7,
            aliases: ["sugar rush"]
        ),
        StandaloneGameProfile(
            gameId: "JILI-BoxingKing",
            gameName: "Boxing King",
            provider: "JILI",
            theoreticalRtp: 0.9680,
            hasBuyFeature: false,
            defaultScatterProb: 0.078,
            gridCols: 5,
            gridRows: 4,
            aliases: ["boxing king"]
        )
    ]

    public static let universal = StandaloneGameProfile(
        gameId: "universal-slot",
        gameName: "Nổ Hũ (Tự động)",
        provider: "Universal",
        theoreticalRtp: nil,
        hasBuyFeature: true,
        defaultScatterProb: 0.08,
        gridCols: 5,
        gridRows: 3
    )

    public static let unknown = universal
}

public struct ExtractedHudFields: Sendable, Equatable {
    public let balance: Double?
    public let betAmount: Double?
    public let winAmount: Double?
    public let buyFeatureCost: Double?
    public let freeSpinCount: Int
    public let scatterCount: Int
    public let wildCount: Int
    public let bonusCount: Int
    public let hasSpinCue: Bool

    public init(
        balance: Double? = nil,
        betAmount: Double? = nil,
        winAmount: Double? = nil,
        buyFeatureCost: Double? = nil,
        freeSpinCount: Int = 0,
        scatterCount: Int = 0,
        wildCount: Int = 0,
        bonusCount: Int = 0,
        hasSpinCue: Bool = false
    ) {
        self.balance = balance
        self.betAmount = betAmount
        self.winAmount = winAmount
        self.buyFeatureCost = buyFeatureCost
        self.freeSpinCount = freeSpinCount
        self.scatterCount = scatterCount
        self.wildCount = wildCount
        self.bonusCount = bonusCount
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
    public let symbolsDetected: [String: Int]
    public let symbolColors: [String: String]

    public init(
        gameId: String,
        gameName: String,
        provider: String,
        spinIndex: Int,
        timestamp: TimeInterval,
        betAmount: Double,
        winAmount: Double,
        balanceBefore: Double,
        balanceAfter: Double,
        scatterCount: Int,
        freeSpinCount: Int,
        buyFeatureCost: Double,
        isBuyFeature: Bool,
        hasBuyFeature: Bool,
        theoreticalRtp: Double?,
        symbolsDetected: [String: Int] = [:],
        symbolColors: [String: String] = [:]
    ) {
        self.gameId = gameId
        self.gameName = gameName
        self.provider = provider
        self.spinIndex = spinIndex
        self.timestamp = timestamp
        self.betAmount = betAmount
        self.winAmount = winAmount
        self.balanceBefore = balanceBefore
        self.balanceAfter = balanceAfter
        self.scatterCount = scatterCount
        self.freeSpinCount = freeSpinCount
        self.buyFeatureCost = buyFeatureCost
        self.isBuyFeature = isBuyFeature
        self.hasBuyFeature = hasBuyFeature
        self.theoreticalRtp = theoreticalRtp
        self.symbolsDetected = symbolsDetected
        self.symbolColors = symbolColors
    }
}

public struct StandaloneExtractionResult: Sendable {
    public let state: StandaloneSpinState
    public let game: StandaloneGameProfile
    public let hud: ExtractedHudFields
    public let visualGrid: VisualGridAnalysis?
    public let emittedSpin: StandaloneSpinRecord?
}

/// Pure Swift on-device HUD + visual symbol extractor and spin lifecycle FSM for iOS ReplayKit frames.
/// Supports 13+ built-in slot games plus automatic header title discovery, preserves active game across
/// frames that omit the title banner, and combines CoreGraphics reel grid symbols with OCR labels.
public final class StandaloneOcrExtractor: @unchecked Sendable {
    private enum HudFieldKind {
        case balance, bet, win, buy, freeSpin, scatter, wild, bonus
    }

    private static let ignoredHeaderKeywords: [String] = [
        "chrome", "edge", "safari", "firefox", "navigation", "http", "https", "www.",
        "so du", "balance", "cash", "credit", "cuoc", "bet", "stake", "thang", "win",
        "mua", "buy", "free spin", "mien phi", "scatter", "wild", "auto", "turbo", "spin",
        "lte", "5g", "4g", "wifi", "wi-fi", "good luck", "chuc may man", "slotintel", "iphone",
        "tan thu", "khoi dong", "khui dong", "li xi", "tri an", "hoi vien", "hoan tra",
        "khuyen mai", "khuyen ma", "hong bao", "may man", "merry", "christmas",
        "trang chu", "tai khoan", "cskh", "shbet", "dang nhap", "dang ky",
        "nap tien", "rut tien", "diem danh", "gio vang", "su kien", "ho tro", "1000 ty"
    ]

    private let symbolAnalyzer = OnDeviceSymbolVisionAnalyzer()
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
    private var pendingSymbols: [String: Int] = [:]
    private var pendingSymbolColors: [String: String] = [:]
    private var activeGame: StandaloneGameProfile?

    private let settleFramesRequired: Int

    public init(settleFramesRequired: Int = 2) {
        self.settleFramesRequired = max(1, settleFramesRequired)
    }

    public func reset() {
        symbolAnalyzer.reset()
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
        pendingSymbols = [:]
        pendingSymbolColors = [:]
        activeGame = nil
    }

    public static func detectGame(
        ocrLines: [OcrLinePayload],
        windowTitle: String? = nil,
        gameHint: String? = nil,
        imageHeight: Int = 2000
    ) -> StandaloneGameProfile {
        if let hint = gameHint?.trimmingCharacters(in: .whitespacesAndNewlines), !hint.isEmpty {
            if let exact = StandaloneGameProfile.knownProfiles.first(where: {
                $0.gameId.caseInsensitiveCompare(hint) == .orderedSame ||
                $0.gameName.localizedCaseInsensitiveContains(hint) ||
                $0.aliases.contains(where: { hint.localizedCaseInsensitiveContains($0) })
            }) {
                return exact
            }
        }

        let corpus = ([windowTitle ?? ""] + ocrLines.map(\.text))
            .joined(separator: " ")
            .folding(options: [.diacriticInsensitive, .caseInsensitive], locale: Locale(identifier: "vi_VN"))

        for profile in StandaloneGameProfile.knownProfiles {
            if profile.aliases.contains(where: { corpus.contains($0) }) {
                return profile
            }
        }

        // Auto-discover new/unlisted slot title from top header OCR lines ONLY when slot HUD (balance/bet) is present.
        let hud = extractFields(from: ocrLines)
        if !isPromoLobbyScreen(ocrLines: ocrLines, hud: hud),
           (hud.balance != nil || hud.betAmount != nil),
           let discoveredTitle = discoverHeaderGameTitle(ocrLines: ocrLines, imageHeight: imageHeight) {
            let slug = slugifyTitle(discoveredTitle)
            return StandaloneGameProfile(
                gameId: "auto-\(slug)",
                gameName: discoveredTitle,
                provider: "Auto-Detected",
                theoreticalRtp: nil,
                hasBuyFeature: true,
                defaultScatterProb: 0.08,
                gridCols: 5,
                gridRows: 3
            )
        }

        return StandaloneGameProfile.universal
    }

    private static let promoLobbyKeywords: [String] = [
        "tan thu", "khoi dong", "khui dong", "li xi", "tri an", "hoi vien", "hoan tra",
        "khuyen mai", "khuyen ma", "hong bao", "shbet", "trang chu", "cskh",
        "tai khoan", "dang nhap", "dang ky", "nap tien", "rut tien", "1000 ty"
    ]

    private static func isPromoLobbyScreen(ocrLines: [OcrLinePayload], hud: ExtractedHudFields) -> Bool {
        if hud.balance != nil || hud.betAmount != nil || hud.winAmount != nil || hud.hasSpinCue || hud.scatterCount > 0 {
            return false
        }
        let corpus = ocrLines
            .map(\.text)
            .joined(separator: " ")
            .folding(options: [.diacriticInsensitive, .caseInsensitive], locale: Locale(identifier: "vi_VN"))
        return promoLobbyKeywords.contains(where: { corpus.contains($0) })
    }

    private static func discoverHeaderGameTitle(ocrLines: [OcrLinePayload], imageHeight: Int) -> String? {
        let topThreshold = max(120, Int(Double(max(imageHeight, 400)) * 0.25))
        let topCandidates = ocrLines
            .filter { $0.y <= topThreshold }
            .sorted { $0.y < $1.y }

        for line in topCandidates {
            let trimmed = line.text.trimmingCharacters(in: .whitespacesAndNewlines)
            guard trimmed.count >= 4 && trimmed.count <= 48 else { continue }
            let letterCount = trimmed.filter(\.isLetter).count
            guard letterCount >= 4 else { continue }
            // Ignore clock strings like "15:42" or pure currency numbers
            if trimmed.range(of: #"^\d{1,2}:\d{2}"#, options: .regularExpression) != nil { continue }

            let folded = trimmed
                .folding(options: [.diacriticInsensitive, .caseInsensitive], locale: Locale(identifier: "vi_VN"))
            if ignoredHeaderKeywords.contains(where: { folded.contains($0) }) {
                continue
            }
            return trimmed
        }
        return nil
    }

    private static func slugifyTitle(_ title: String) -> String {
        let folded = title
            .folding(options: [.diacriticInsensitive, .caseInsensitive], locale: Locale(identifier: "vi_VN"))
            .lowercased()
        let allowed = CharacterSet.alphanumerics
        let parts = folded.components(separatedBy: allowed.inverted).filter { !$0.isEmpty }
        let joined = parts.prefix(4).joined(separator: "-")
        return joined.isEmpty ? "custom-slot" : joined
    }

    public static func extractFields(from ocrLines: [OcrLinePayload]) -> ExtractedHudFields {
        var balance: Double?
        var betAmount: Double?
        var winAmount: Double?
        var buyCost: Double?
        var freeSpins = 0
        var scatterCount = 0
        var wildCount = 0
        var bonusCount = 0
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
            if folded.contains("wild") {
                if let inlineCount = extractIntegerAfterKeyword(in: folded, keyword: "wild") {
                    wildCount = max(wildCount, min(12, inlineCount))
                } else {
                    wildCount = max(wildCount, 1)
                }
            }
            if folded.contains("bonus") && !folded.contains("buy") && !folded.contains("mua") {
                bonusCount = max(bonusCount, 1)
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
            case .wild:
                if let val = candidateValue, val >= 0 { wildCount = max(wildCount, min(12, Int(val))) }
            case .bonus:
                if let val = candidateValue, val >= 0 { bonusCount = max(bonusCount, min(12, Int(val))) }
            }
        }

        return ExtractedHudFields(
            balance: balance,
            betAmount: betAmount,
            winAmount: winAmount,
            buyFeatureCost: buyCost,
            freeSpinCount: freeSpins,
            scatterCount: scatterCount,
            wildCount: wildCount,
            bonusCount: bonusCount,
            hasSpinCue: hasSpinCue
        )
    }

    #if canImport(CoreGraphics)
    public func process(
        ocrLines: [OcrLinePayload],
        cgImage: CGImage? = nil,
        imageWidth: Int = 1080,
        imageHeight: Int = 2000,
        windowTitle: String? = nil,
        gameHint: String? = nil,
        timestamp: TimeInterval = Date().timeIntervalSince1970
    ) -> StandaloneExtractionResult {
        let resolvedHeight = cgImage?.height ?? imageHeight
        let detected = Self.detectGame(
            ocrLines: ocrLines,
            windowTitle: windowTitle,
            gameHint: gameHint,
            imageHeight: resolvedHeight
        )

        let game = resolveActiveGame(detected: detected)
        let visualGrid = cgImage.flatMap {
            symbolAnalyzer.analyze(
                cgImage: $0,
                cols: min(max(game.gridCols, 3), 7),
                rows: min(max(game.gridRows, 3), 5)
            )
        }
        return runExtractionStep(
            game: game,
            ocrLines: ocrLines,
            visualGrid: visualGrid,
            timestamp: timestamp
        )
    }
    #else
    public func process(
        ocrLines: [OcrLinePayload],
        imageWidth: Int = 1080,
        imageHeight: Int = 2000,
        windowTitle: String? = nil,
        gameHint: String? = nil,
        timestamp: TimeInterval = Date().timeIntervalSince1970
    ) -> StandaloneExtractionResult {
        let detected = Self.detectGame(
            ocrLines: ocrLines,
            windowTitle: windowTitle,
            gameHint: gameHint,
            imageHeight: imageHeight
        )
        let game = resolveActiveGame(detected: detected)
        return runExtractionStep(
            game: game,
            ocrLines: ocrLines,
            visualGrid: nil,
            timestamp: timestamp
        )
    }
    #endif

    private func resolveActiveGame(detected: StandaloneGameProfile) -> StandaloneGameProfile {
        if detected.gameId == StandaloneGameProfile.universal.gameId {
            // Preserve the active recognized game when intermediate spin frames omit the title banner.
            return activeGame ?? detected
        }

        if let current = activeGame, current.gameId != detected.gameId {
            let upgradingFromUniversal = (current.gameId == StandaloneGameProfile.universal.gameId)
            let upgradingAutoToKnown = current.gameId.hasPrefix("auto-") && !detected.gameId.hasPrefix("auto-")
            if !upgradingFromUniversal && !upgradingAutoToKnown {
                reset()
            }
        }
        activeGame = detected
        return detected
    }

    private func runExtractionStep(
        game: StandaloneGameProfile,
        ocrLines: [OcrLinePayload],
        visualGrid: VisualGridAnalysis?,
        timestamp: TimeInterval
    ) -> StandaloneExtractionResult {
        let hud = Self.extractFields(from: ocrLines)
        if let bet = hud.betAmount, bet > 0 {
            lastKnownBet = bet
        }

        let effectiveBet = hud.betAmount ?? lastKnownBet ?? 1000
        if lastKnownBalance == nil, let bal = hud.balance {
            lastKnownBalance = bal
        }

        let frameSymbols = mergeSymbols(hud: hud, visualGrid: visualGrid)
        let isPromoLobby = Self.isPromoLobbyScreen(ocrLines: ocrLines, hud: hud) && lastKnownBalance == nil
        let isMotionActive = !isPromoLobby && (hud.hasSpinCue || (visualGrid?.hasReelMotion == true))

        var emitted: StandaloneSpinRecord?

        switch state {
        case .idle, .resultReady:
            if isMotionActive {
                state = .spinning
                settleCounter = 0
                pendingBalanceBefore = lastKnownBalance ?? hud.balance ?? (effectiveBet * 100)
                pendingBet = effectiveBet
                pendingPeakWin = hud.winAmount ?? 0
                pendingPeakScatter = hud.scatterCount
                pendingFreeSpins = hud.freeSpinCount
                pendingBuyCost = hud.buyFeatureCost ?? 0
                pendingSymbols = frameSymbols.counts
                pendingSymbolColors = frameSymbols.colors
            } else if let prevBal = lastKnownBalance, let curBal = hud.balance, abs(curBal - prevBal) > 0.0001 {
                let delta = curBal - prevBal
                if delta < 0 && abs(abs(delta) - effectiveBet) <= max(1.0, effectiveBet * 0.15) {
                    state = .spinning
                    settleCounter = 0
                    pendingBalanceBefore = prevBal
                    pendingBet = abs(delta)
                    pendingPeakWin = hud.winAmount ?? 0
                    pendingPeakScatter = hud.scatterCount
                    pendingFreeSpins = hud.freeSpinCount
                    pendingBuyCost = hud.buyFeatureCost ?? 0
                    pendingSymbols = frameSymbols.counts
                    pendingSymbolColors = frameSymbols.colors
                } else {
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
                        symbols: frameSymbols.counts,
                        colors: frameSymbols.colors,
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
            if !frameSymbols.counts.isEmpty {
                pendingSymbols = frameSymbols.counts
                for (k, v) in frameSymbols.colors {
                    pendingSymbolColors[k] = v
                }
            }

            let curBal = hud.balance ?? lastKnownBalance ?? (pendingBalanceBefore ?? 0)
            let beforeBal = pendingBalanceBefore ?? curBal
            let hasVisualSettled = (visualGrid != nil && visualGrid?.hasReelMotion == false && !hud.hasSpinCue)
            let hasSettledSignal = !isMotionActive && (
                (hud.balance != nil && abs(curBal - beforeBal) > 0.0001) ||
                (hud.winAmount != nil) ||
                hasVisualSettled
            )

            if hasSettledSignal || (hud.balance != nil && abs(curBal - beforeBal) > 0.0001 && !hud.hasSpinCue) {
                state = .settling
                settleCounter += 1
                let balanceChanged = (hud.balance != nil && abs(curBal - beforeBal) > 0.0001)
                if settleCounter >= settleFramesRequired || balanceChanged {
                    let bet = pendingBet ?? effectiveBet
                    let resolvedWin: Double
                    let resolvedBalanceAfter: Double
                    if hud.balance != nil {
                        let deltaWin = max(0, curBal - (beforeBal - bet))
                        resolvedWin = max(pendingPeakWin, deltaWin)
                        resolvedBalanceAfter = curBal
                    } else {
                        resolvedWin = pendingPeakWin
                        resolvedBalanceAfter = max(0, beforeBal - bet + resolvedWin)
                    }
                    let finalSymbols = pendingSymbols.isEmpty ? frameSymbols.counts : pendingSymbols
                    let finalColors = pendingSymbolColors.isEmpty ? frameSymbols.colors : pendingSymbolColors
                    emitted = buildSpinRecord(
                        game: game,
                        bet: bet,
                        win: resolvedWin,
                        balanceBefore: beforeBal,
                        balanceAfter: resolvedBalanceAfter,
                        scatterCount: pendingPeakScatter,
                        freeSpinCount: pendingFreeSpins,
                        buyCost: pendingBuyCost,
                        symbols: finalSymbols,
                        colors: finalColors,
                        timestamp: timestamp
                    )
                    lastKnownBalance = resolvedBalanceAfter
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
            visualGrid: visualGrid,
            emittedSpin: emitted
        )
    }

    private func mergeSymbols(hud: ExtractedHudFields, visualGrid: VisualGridAnalysis?) -> (counts: [String: Int], colors: [String: String]) {
        var counts = visualGrid?.symbolCounts ?? [:]
        var colors = visualGrid?.symbolColors ?? [:]

        if hud.scatterCount > 0 {
            counts["Scatter"] = hud.scatterCount
            colors["Scatter"] = "#FACC15"
        }
        if hud.wildCount > 0 {
            counts["Wild"] = hud.wildCount
            colors["Wild"] = "#F97316"
        }
        if hud.bonusCount > 0 {
            counts["Bonus"] = hud.bonusCount
            colors["Bonus"] = "#A855F7"
        }
        if hud.freeSpinCount > 0 {
            counts["FreeSpin"] = hud.freeSpinCount
            colors["FreeSpin"] = "#22D3EE"
        }

        return (counts, colors)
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
        symbols: [String: Int],
        colors: [String: String],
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
            theoreticalRtp: game.theoreticalRtp,
            symbolsDetected: symbols,
            symbolColors: colors
        )
    }

    private static func classifyField(_ folded: String) -> HudFieldKind? {
        if folded.contains("so du") || folded.contains("balance") || folded.contains("cash") || folded.contains("credit") ||
           folded.range(of: #"\b(du|von)\b"#, options: .regularExpression) != nil {
            return .balance
        }
        if folded.contains("muc cuoc") || folded.contains("tong cuoc") || folded.contains("cuoc") || folded.contains("bet") || folded.contains("stake") {
            return .bet
        }
        if folded.contains("tong thang") || folded.contains("thang") || folded.contains("win") || folded.contains("trung") ||
           folded.contains("no hu") || folded.contains("jackpot") {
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
        if folded.contains("wild") {
            return .wild
        }
        if folded.contains("bonus") {
            return .bonus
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
        let allowed = CharacterSet(charactersIn: "0123456789.,kK")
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

    /// Parses mixed Vietnamese/English number formatting and shorthand multipliers:
    /// "14.13" -> 14.13, "1,000" -> 1000, "1.000đ" -> 1000, "10k" -> 10000, "2.5k" -> 2500.
    public static func parseFlexibleNumber(_ raw: String) -> Double? {
        let trimmedLower = raw
            .trimmingCharacters(in: .whitespacesAndNewlines)
            .replacingOccurrences(of: "đ", with: "", options: .caseInsensitive)
            .replacingOccurrences(of: "vnd", with: "", options: .caseInsensitive)
            .lowercased()

        let hasKSuffix = trimmedLower.hasSuffix("k")
        let stripped = trimmedLower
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
