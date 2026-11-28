import Foundation

public struct BaccaratPreOutcomePrediction: Codable, Sendable, Equatable {
    public let predictionId: String
    public let targetHandIndex: Int
    public let predictedBankerProb: Double
    public let predictedPlayerProb: Double
    public let predictedTieProb: Double
}

public struct StandaloneBaccaratTableState: Codable, Sendable, Equatable {
    public let tableId: String
    public var tableName: String
    public var shoeId: String
    public var isCommissionFree: Bool
    public var hands: [StandaloneBaccaratHand]
    public var initialBankroll: Double?
    public var peakBankroll: Double
    public var currentBankroll: Double
    public var maxDrawdownPct: Double
    public var pendingPrediction: BaccaratPreOutcomePrediction?
    public var evaluatedPredictions: Int
    public var cumulativeBrierScore: Double
    public var remainingShoeCounts: [Int] // rank 1..10 (10 includes 10/J/Q/K = 128 cards in 8 decks)
    public var cardCountingActive: Bool

    public init(
        tableId: String,
        tableName: String,
        shoeId: String,
        isCommissionFree: Bool = false
    ) {
        self.tableId = tableId
        self.tableName = tableName
        self.shoeId = shoeId
        self.isCommissionFree = isCommissionFree
        self.hands = []
        self.initialBankroll = nil
        self.peakBankroll = 0
        self.currentBankroll = 0
        self.maxDrawdownPct = 0
        self.pendingPrediction = nil
        self.evaluatedPredictions = 0
        self.cumulativeBrierScore = 0
        self.remainingShoeCounts = Self.initial8DeckCounts()
        self.cardCountingActive = false
    }

    public static func initial8DeckCounts() -> [Int] {
        // Indices 0..9 correspond to card values 0..9 in Baccarat:
        // Index 0 = 10/J/Q/K (128 cards in 8 decks), Indices 1..9 = Ace..9 (32 cards each)
        var counts = [Int](repeating: 32, count: 10)
        counts[0] = 128
        return counts
    }
}

/// Pure Swift on-device 8-deck Baccarat intelligence engine.
/// Computes exact 8-deck probabilities, optional EOR card-removal adjustments,
/// Bead Plate + Big Road + 3 Derived Roads (Big Eye Boy, Small Road, Cockroach Pig),
/// pre-outcome Brier calibration, EV comparison, and anti-Martingale bankroll sizing.
public final class StandaloneBaccaratEngine: @unchecked Sendable {
    public static let baseBankerProb = 0.458597
    public static let basePlayerProb = 0.446247
    public static let baseTieProb = 0.095156

    private var statesByTable: [String: StandaloneBaccaratTableState] = [:]

    public init(initialStates: [String: StandaloneBaccaratTableState] = [:]) {
        self.statesByTable = initialStates
    }

    public func state(for tableId: String) -> StandaloneBaccaratTableState? {
        statesByTable[tableId]
    }

    public func allStates() -> [String: StandaloneBaccaratTableState] {
        statesByTable
    }

    public func reset(tableId: String? = nil) {
        if let tableId {
            statesByTable.removeValue(forKey: tableId)
        } else {
            statesByTable.removeAll()
        }
    }

    @discardableResult
    public func ingestHand(_ hand: StandaloneBaccaratHand) -> AnalysisSnapshot {
        var state = statesByTable[hand.tableId] ?? StandaloneBaccaratTableState(
            tableId: hand.tableId,
            tableName: hand.tableName,
            shoeId: hand.shoeId,
            isCommissionFree: hand.isCommissionFree
        )

        if state.shoeId != hand.shoeId {
            state.shoeId = hand.shoeId
            state.remainingShoeCounts = StandaloneBaccaratTableState.initial8DeckCounts()
            state.cardCountingActive = false
        }

        // Pre-outcome prediction invariant: reconcile prior prediction BEFORE recording outcome
        let (priorB, priorP, priorT) = computeNextProbabilities(state: state)
        let prediction = state.pendingPrediction ?? BaccaratPreOutcomePrediction(
            predictionId: "ios-bac-\(hand.tableId)-\(hand.handIndex)",
            targetHandIndex: hand.handIndex,
            predictedBankerProb: priorB,
            predictedPlayerProb: priorP,
            predictedTieProb: priorT
        )

        let yB = hand.outcome == .banker ? 1.0 : 0.0
        let yP = hand.outcome == .player ? 1.0 : 0.0
        let yT = hand.outcome == .tie ? 1.0 : 0.0
        let brier = (pow(prediction.predictedBankerProb - yB, 2) +
                     pow(prediction.predictedPlayerProb - yP, 2) +
                     pow(prediction.predictedTieProb - yT, 2)) / 3.0
        state.cumulativeBrierScore += brier
        state.evaluatedPredictions += 1

        if state.initialBankroll == nil, max(hand.balanceBefore, hand.balanceAfter) > 0 {
            state.initialBankroll = max(hand.balanceBefore, hand.balanceAfter)
            state.peakBankroll = state.initialBankroll ?? hand.balanceAfter
        }

        state.hands.append(hand)
        if hand.balanceAfter > 0 {
            state.currentBankroll = hand.balanceAfter
            state.peakBankroll = max(state.peakBankroll, hand.balanceAfter)
            if state.peakBankroll > 0 {
                let dd = max(0, (state.peakBankroll - hand.balanceAfter) / state.peakBankroll)
                state.maxDrawdownPct = max(state.maxDrawdownPct, dd)
            }
        }

        if !hand.cardsObserved.isEmpty {
            state.cardCountingActive = true
            for rank in hand.cardsObserved {
                let bucket = (rank >= 10 || rank == 0) ? 0 : min(9, max(1, rank))
                if state.remainingShoeCounts[bucket] > 0 {
                    state.remainingShoeCounts[bucket] -= 1
                }
            }
        }

        let (nextB, nextP, nextT) = computeNextProbabilities(state: state)
        state.pendingPrediction = BaccaratPreOutcomePrediction(
            predictionId: "ios-bac-\(hand.tableId)-\(hand.handIndex + 1)",
            targetHandIndex: hand.handIndex + 1,
            predictedBankerProb: nextB,
            predictedPlayerProb: nextP,
            predictedTieProb: nextT
        )

        statesByTable[hand.tableId] = state
        return buildSnapshot(for: state)
    }

    public func buildSnapshot(for state: StandaloneBaccaratTableState) -> AnalysisSnapshot {
        let n = state.hands.count
        let (pB, pP, pT) = computeNextProbabilities(state: state)
        let roadmap = buildRoadmap(hands: state.hands)

        let bankerEvPct = state.isCommissionFree ? -1.46 : -1.06
        let playerEvPct = -1.24
        let tieEvPct = -14.36
        let evComparison = EvComparisonPayload(
            bankerEvPct: bankerEvPct,
            playerEvPct: playerEvPct,
            tieEvPct: tieEvPct,
            tieWarning: "Cửa Hòa (Tie) có lợi thế nhà cái -14.36% — tuyệt đối tránh đặt."
        )

        let bankroll = state.currentBankroll > 0 ? state.currentBankroll : 100_000
        let lastBet = state.hands.last(where: { $0.betAmount > 0 })?.betAmount ?? roundPracticalBet(bankroll * 0.01)
        let (minSafe, maxSafe) = computeSafeBetRange(bankroll: bankroll, drawdown: state.maxDrawdownPct, reference: lastBet)
        let drawdownPct = state.maxDrawdownPct * 100.0

        let stopTriggered = (state.currentBankroll <= 0 && state.initialBankroll != nil) || state.maxDrawdownPct >= 0.30
        let highVariance = state.maxDrawdownPct >= 0.15

        let status: RecommendationStatus
        let betSide: String?
        let betAction: String
        let suggestedBet: Double
        let plainReason: String

        if stopTriggered {
            status = .stopSession
            betSide = nil
            betAction = "DỪNG PHIÊN"
            suggestedBet = 0
            plainReason = "Drawdown đạt \(String(format: "%.1f%%", drawdownPct)) — chạm ngưỡng dừng lỗ để bảo toàn vốn."
        } else if highVariance && lastBet > maxSafe {
            status = .pauseObserve
            betSide = nil
            betAction = "ĐỨNG NGOÀI"
            suggestedBet = minSafe
            plainReason = "Biến động đang cao (drawdown \(String(format: "%.1f%%", drawdownPct))) — đứng ngoài quan sát hoặc giảm về \(StateFormatter.formatCurrency(minSafe))."
        } else if state.isCommissionFree && playerEvPct >= bankerEvPct && pP >= pB - 0.005 {
            status = .betPlayer
            betSide = "P"
            betAction = "ĐẶT NHÀ CON (P)"
            suggestedBet = min(maxSafe, max(minSafe, roundPracticalBet(lastBet)))
            plainReason = "Bàn không hoa hồng (Super 6): Nhà Con EV -1.24% tốt hơn Nhà Cái -1.46%. Cược đều tay, không gấp thếp."
        } else {
            status = .betBanker
            betSide = "B"
            betAction = "ĐẶT NHÀ CÁI (B)"
            suggestedBet = min(maxSafe, max(minSafe, roundPracticalBet(lastBet)))
            plainReason = "Nhà Cái (B) có lợi thế nhà cái thấp nhất (1.06%) và xác suất 8 bộ bài ~\(String(format: "%.2f%%", pB * 100)). Không gấp thếp."
        }

        let brier = state.evaluatedPredictions > 0
            ? state.cumulativeBrierScore / Double(state.evaluatedPredictions)
            : 0.22
        let confidence = n < 10 ? 0.40 : (n < 30 ? 0.62 : 0.74)

        let evSummary = "EV: B \(String(format: "%.2f%%", bankerEvPct)) | P \(String(format: "%.2f%%", playerEvPct)) | Tránh Hòa (\(String(format: "%.2f%%", tieEvPct)))"

        let simpleDecision = SimpleDecisionPayload(
            betSide: betSide,
            betAction: betAction,
            recommendedBetAmount: suggestedBet,
            safeBetRange: SafeBetRange(min: minSafe, max: maxSafe),
            evSummary: evSummary,
            plainReason: plainReason
        )

        let recommendation = RecommendationPayload(
            predictionId: state.pendingPrediction?.predictionId,
            status: status.rawValue,
            currentBet: lastBet,
            suggestedBet: suggestedBet,
            reason: plainReason,
            statisticalBasis: "Mẫu \(n) ván • B \(roadmap.bankerCount) / P \(roadmap.playerCount) / T \(roadmap.tieCount) • Brier \(String(format: "%.3f", brier))",
            confidence: confidence,
            expectedRisk: "Drawdown \(String(format: "%.1f%%", drawdownPct)) • Giới hạn ≤2% vốn/ván",
            indeterminableFactors: [
                "Bài chưa lật trong hộp 8 bộ là ẩn số nếu không đếm từng lá",
                "Bảng cầu (Big Road / 3 đường phụ) chỉ mô tả quá khứ, không đảm bảo thắng ván kế"
            ],
            dataAdequacy: n < 15 ? "Ít mẫu (\(n) ván)" : "Ổn định (\(n) ván)",
            simpleDecision: simpleDecision
        )

        let nextForecast = NextHandForecastPayload(
            bankerProbPct: pB * 100.0,
            playerProbPct: pP * 100.0,
            tieProbPct: pT * 100.0,
            mostLikelySide: pB >= pP ? "B" : "P",
            cardCountingActive: state.cardCountingActive,
            calibrationBrierScore: brier,
            forecastSummary: "B \(String(format: "%.2f%%", pB * 100)) • P \(String(format: "%.2f%%", pP * 100)) • T \(String(format: "%.2f%%", pT * 100))",
            uncertaintyNote: state.cardCountingActive
                ? "Đã hiệu chỉnh theo Effect-of-Removal (EOR) các lá bài quan sát được; vẫn có phương sai ngắn hạn."
                : "Chưa thấy từng lá bài (chỉ đọc B/P/T) — dùng phân phối chuẩn 8 bộ bài. Không gấp thếp."
        )

        let history = buildHandHistory(hands: state.hands)
        let riskWarning = stopTriggered
            ? "Đã chạm ngưỡng dừng lỗ (Drawdown \(String(format: "%.1f%%", drawdownPct))) — nên dừng phiên."
            : (highVariance ? "Drawdown \(String(format: "%.1f%%", drawdownPct)) — giữ cược nhỏ, tuyệt đối không Martingale." : "Ngân sách an toàn • Cược đề xuất ≤ 2% vốn.")

        return AnalysisSnapshot(
            session: SessionInfo(
                sessionId: "ios-baccarat-\(state.tableId)",
                tableId: state.tableId,
                tableName: state.tableName,
                shoeId: state.shoeId,
                totalHands: n,
                handCount: n,
                currentBankroll: state.currentBankroll,
                initialBankroll: state.initialBankroll,
                currentBet: lastBet
            ),
            recommendation: recommendation,
            simpleDecision: simpleDecision,
            roadmap: roadmap,
            evComparison: evComparison,
            nextHandForecast: nextForecast,
            handHistory: history,
            risk: RiskMetrics(
                warning: riskWarning,
                warnings: [riskWarning],
                level: stopTriggered ? "CRITICAL" : (highVariance ? "HIGH" : "LOW"),
                riskLevel: stopTriggered ? "CRITICAL" : (highVariance ? "HIGH" : "LOW"),
                stopLossTriggered: stopTriggered,
                shouldStopSession: stopTriggered,
                drawdownPercent: drawdownPct,
                remainingBankroll: state.currentBankroll
            )
        )
    }

    private func computeNextProbabilities(state: StandaloneBaccaratTableState) -> (Double, Double, Double) {
        guard state.cardCountingActive else {
            return (Self.baseBankerProb, Self.basePlayerProb, Self.baseTieProb)
        }
        let totalRemaining = max(1, state.remainingShoeCounts.reduce(0, +))
        let removedTotal = 416 - totalRemaining
        guard removedTotal > 0 else {
            return (Self.baseBankerProb, Self.basePlayerProb, Self.baseTieProb)
        }

        // Standard Baccarat EOR sensitivity weights for Banker vs Player:
        // Low cards (1..4) slightly favor Player when removed (favor Banker remaining);
        // 5,6,7,8 removal favors Banker slightly; 9/0 minor shift.
        let eorBankerWeights = [0.00018, -0.00044, -0.00052, -0.00068, 0.00120, 0.00085, 0.00045, 0.00035, -0.00050, -0.00025]
        var deltaB = 0.0
        for rank in 0...9 {
            let initial = rank == 0 ? 128 : 32
            let removed = max(0, initial - state.remainingShoeCounts[rank])
            deltaB += Double(removed) * eorBankerWeights[rank] * (416.0 / Double(totalRemaining))
        }

        let pT = Self.baseTieProb
        let pB = min(0.52, max(0.40, Self.baseBankerProb + deltaB))
        let pP = max(0.38, 1.0 - pT - pB)
        return (pB, pP, pT)
    }

    public func buildRoadmap(hands: [StandaloneBaccaratHand]) -> RoadmapSummaryPayload {
        var bCount = 0
        var pCount = 0
        var tCount = 0
        var bead: [String] = []
        var bigRoadCols: [[String]] = []
        var nonTieHistory: [BaccaratOutcome] = []

        for hand in hands {
            bead.append(hand.outcome.rawValue)
            switch hand.outcome {
            case .banker:
                bCount += 1
                nonTieHistory.append(.banker)
                if let lastCol = bigRoadCols.last, lastCol.first?.hasPrefix("B") == true {
                    bigRoadCols[bigRoadCols.count - 1].append("B")
                } else {
                    bigRoadCols.append(["B"])
                }
            case .player:
                pCount += 1
                nonTieHistory.append(.player)
                if let lastCol = bigRoadCols.last, lastCol.first?.hasPrefix("P") == true {
                    bigRoadCols[bigRoadCols.count - 1].append("P")
                } else {
                    bigRoadCols.append(["P"])
                }
            case .tie:
                tCount += 1
                if !bigRoadCols.isEmpty {
                    let lastRowIdx = bigRoadCols[bigRoadCols.count - 1].count - 1
                    bigRoadCols[bigRoadCols.count - 1][lastRowIdx] += "/"
                }
            }
        }

        let colLengths = bigRoadCols.map(\.count)
        let bigEyeBoy = computeDerivedRoad(colLengths: colLengths, offset: 1)
        let smallRoad = computeDerivedRoad(colLengths: colLengths, offset: 2)
        let cockroach = computeDerivedRoad(colLengths: colLengths, offset: 3)

        let streakSide = bigRoadCols.last?.first.map { $0.hasPrefix("B") ? "B" : "P" }
        let streakLen = bigRoadCols.last?.count ?? 0

        var chopTransitions = 0
        if nonTieHistory.count >= 2 {
            for i in 1..<nonTieHistory.count where nonTieHistory[i] != nonTieHistory[i - 1] {
                chopTransitions += 1
            }
        }
        let chopRatePct = nonTieHistory.count >= 2
            ? (Double(chopTransitions) / Double(nonTieHistory.count - 1)) * 100.0
            : nil

        return RoadmapSummaryPayload(
            bankerCount: bCount,
            playerCount: pCount,
            tieCount: tCount,
            totalHands: hands.count,
            beadPlate: Array(bead.suffix(48)),
            bigRoadColumns: Array(bigRoadCols.suffix(16)),
            bigEyeBoy: Array(bigEyeBoy.suffix(16)),
            smallRoad: Array(smallRoad.suffix(16)),
            cockroachPig: Array(cockroach.suffix(16)),
            currentStreakSide: streakSide,
            currentStreakLength: streakLen,
            chopRatePct: chopRatePct,
            patternNote: "Bẻ cầu hay theo bệt chỉ mô tả quá khứ — không đảm bảo trúng ván sau."
        )
    }

    private func computeDerivedRoad(colLengths: [Int], offset: Int) -> [String] {
        // Authentic Baccarat derived road comparison across Big Road columns:
        // offset 1 = Big Eye Boy, offset 2 = Small Road, offset 3 = Cockroach Pig.
        guard colLengths.count > offset else { return [] }
        var result: [String] = []
        for col in offset..<colLengths.count {
            let depth = colLengths[col]
            for row in 0..<depth {
                if col == offset && row == 0 { continue }
                if row == 0 {
                    // New column start: compare previous column vs (col - 1 - offset)
                    let prevLen = colLengths[col - 1]
                    let refIdx = col - 1 - offset
                    if refIdx >= 0 {
                        result.append(prevLen == colLengths[refIdx] ? "R" : "B")
                    }
                } else {
                    // Continuing column: compare whether (col - offset) has entries at row & row-1
                    let compLen = colLengths[col - offset]
                    let hasCurr = row < compLen
                    let hasPrev = (row - 1) < compLen
                    result.append(hasCurr == hasPrev ? "R" : "B")
                }
            }
        }
        return result
    }

    private func buildHandHistory(hands: [StandaloneBaccaratHand]) -> [HandOutcomeItem] {
        hands.suffix(20).reversed().map { hand in
            let net = hand.winAmount - hand.betAmount
            let label: String
            if hand.betAmount <= 0 {
                label = "QUAN SÁT"
            } else if hand.outcome == .tie && hand.betSide != .tie {
                label = "HÒA"
            } else if net > 0 {
                label = "THẮNG"
            } else if abs(net) < 0.001 {
                label = "HÒA"
            } else {
                label = "THUA"
            }

            return HandOutcomeItem(
                handIndex: hand.handIndex,
                outcome: hand.outcome.rawValue,
                betSide: hand.betSide?.rawValue,
                betAmount: hand.betAmount,
                winAmount: hand.winAmount,
                netAmount: net,
                outcomeLabel: label,
                timestamp: hand.timestamp
            )
        }
    }

    private func computeSafeBetRange(bankroll: Double, drawdown: Double, reference: Double) -> (Double, Double) {
        guard bankroll > 0 else { return (0, 0) }
        let factor = drawdown >= 0.15 ? 0.5 : (drawdown >= 0.08 ? 0.75 : 1.0)
        let minRaw = max(reference < 50 ? 1 : 500, bankroll * 0.005 * factor)
        let maxRaw = max(minRaw, bankroll * 0.02 * factor)
        let minR = roundPracticalBet(minRaw, reference: reference)
        let maxR = max(minR, roundPracticalBet(maxRaw, reference: reference))
        return (minR, maxR)
    }

    public func roundPracticalBet(_ value: Double, reference: Double = 1000) -> Double {
        if value <= 0 { return 0 }
        if reference < 100 && value < 100 {
            let steps = [1.0, 2.0, 5.0, 10.0, 20.0, 50.0, 100.0]
            return steps.min(by: { abs($0 - value) < abs($1 - value) }) ?? round(value)
        }
        let steps = [500.0, 1000.0, 2000.0, 5000.0, 10000.0, 20000.0, 50000.0, 100000.0, 200000.0, 500000.0]
        return steps.min(by: { abs($0 - value) < abs($1 - value) }) ?? (round(value / 1000.0) * 1000.0)
    }
}
