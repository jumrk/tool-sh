import Foundation

public struct StandalonePreOutcomePrediction: Codable, Sendable, Equatable {
    public let predictionId: String
    public let targetSpinIndex: Int
    public let predictedWinProb: Double
    public let predictedScatterProb: Double
}

public struct StandaloneSymbolAccumulator: Codable, Sendable, Equatable {
    public var appearances: Int = 0
    public var spinsPresent: Int = 0
    public var winningSpinsWithSymbol: Int = 0
    public var totalWinWhenPresent: Double = 0
    public var totalNetWhenPresent: Double = 0
    public var colorHex: String?
}

public struct StandaloneGameState: Codable, Sendable, Equatable {
    public let gameId: String
    public var gameName: String
    public var provider: String
    public var theoreticalRtp: Double?
    public var hasBuyFeature: Bool
    public var spins: [StandaloneSpinRecord]
    public var initialBankroll: Double?
    public var peakBankroll: Double
    public var currentBankroll: Double
    public var maxDrawdownPct: Double
    public var scatterCount: Int
    public var spinsSinceLastScatter: Int
    public var buyCount: Int
    public var buyTotalCost: Double
    public var buyTotalPayout: Double
    public var pendingPrediction: StandalonePreOutcomePrediction?
    public var evaluatedPredictions: Int
    public var cumulativeBrierWin: Double
    public var cumulativeBrierScatter: Double
    public var symbolStats: [String: StandaloneSymbolAccumulator] = [:]

    public init(
        gameId: String,
        gameName: String,
        provider: String,
        theoreticalRtp: Double?,
        hasBuyFeature: Bool
    ) {
        self.gameId = gameId
        self.gameName = gameName
        self.provider = provider
        self.theoreticalRtp = theoreticalRtp
        self.hasBuyFeature = hasBuyFeature
        self.spins = []
        self.initialBankroll = nil
        self.peakBankroll = 0
        self.currentBankroll = 0
        self.maxDrawdownPct = 0
        self.scatterCount = 0
        self.spinsSinceLastScatter = 0
        self.buyCount = 0
        self.buyTotalCost = 0
        self.buyTotalPayout = 0
        self.pendingPrediction = nil
        self.evaluatedPredictions = 0
        self.cumulativeBrierWin = 0
        self.cumulativeBrierScatter = 0
        self.symbolStats = [:]
    }
}

/// Pure Swift on-device analytical engine providing game-isolated statistics,
/// per-symbol win rates, per-spin outcome history, Beta-smoothed next-spin forecast,
/// Gambler's Fallacy hypothesis rejection, pre-outcome calibration, and 3-card SimpleDecision output.
public final class StandaloneAnalysisEngine: @unchecked Sendable {
    private var statesByGame: [String: StandaloneGameState] = [:]

    public init(initialStates: [String: StandaloneGameState] = [:]) {
        self.statesByGame = initialStates
    }

    public func state(for gameId: String) -> StandaloneGameState? {
        statesByGame[gameId]
    }

    public func allStates() -> [String: StandaloneGameState] {
        statesByGame
    }

    public func reset(gameId: String? = nil) {
        if let gameId {
            statesByGame.removeValue(forKey: gameId)
        } else {
            statesByGame.removeAll()
        }
    }

    @discardableResult
    public func ingestSpin(_ spin: StandaloneSpinRecord) -> AnalysisSnapshot {
        var state = statesByGame[spin.gameId] ?? StandaloneGameState(
            gameId: spin.gameId,
            gameName: spin.gameName,
            provider: spin.provider,
            theoreticalRtp: spin.theoreticalRtp,
            hasBuyFeature: spin.hasBuyFeature
        )

        // Pre-outcome prediction invariant: reconcile prior prediction BEFORE recording outcome
        let priorWinProb = betaSmoothedWinProb(spins: state.spins)
        let priorScatterProb = betaSmoothedScatterProb(spins: state.spins)

        let prediction = state.pendingPrediction ?? StandalonePreOutcomePrediction(
            predictionId: "ios-pred-\(spin.gameId)-\(spin.spinIndex)",
            targetSpinIndex: spin.spinIndex,
            predictedWinProb: priorWinProb,
            predictedScatterProb: priorScatterProb
        )

        let actualWinHit = spin.winAmount > 0 ? 1.0 : 0.0
        let actualScatterHit = spin.scatterCount > 0 ? 1.0 : 0.0
        state.cumulativeBrierWin += pow(prediction.predictedWinProb - actualWinHit, 2)
        state.cumulativeBrierScatter += pow(prediction.predictedScatterProb - actualScatterHit, 2)
        state.evaluatedPredictions += 1

        if state.initialBankroll == nil {
            state.initialBankroll = max(spin.balanceBefore, spin.balanceAfter)
            state.peakBankroll = state.initialBankroll ?? spin.balanceAfter
        }

        state.spins.append(spin)
        state.currentBankroll = spin.balanceAfter
        state.peakBankroll = max(state.peakBankroll, spin.balanceAfter)
        if state.peakBankroll > 0 {
            let dd = max(0, (state.peakBankroll - spin.balanceAfter) / state.peakBankroll)
            state.maxDrawdownPct = max(state.maxDrawdownPct, dd)
        }

        if spin.scatterCount > 0 {
            state.scatterCount += spin.scatterCount
            state.spinsSinceLastScatter = 0
        } else {
            state.spinsSinceLastScatter += 1
        }

        if spin.isBuyFeature && spin.buyFeatureCost > 0 {
            state.buyCount += 1
            state.buyTotalCost += spin.buyFeatureCost
            state.buyTotalPayout += spin.winAmount
        }

        // Accumulate per-symbol appearances & win attribution
        let netAmount = spin.winAmount - spin.betAmount
        let isWinningSpin = spin.winAmount > 0
        var resolvedSymbols = spin.symbolsDetected
        if spin.scatterCount > 0 && resolvedSymbols["Scatter"] == nil {
            resolvedSymbols["Scatter"] = spin.scatterCount
        }
        for (sym, count) in resolvedSymbols where count > 0 {
            var acc = state.symbolStats[sym] ?? StandaloneSymbolAccumulator()
            acc.appearances += count
            acc.spinsPresent += 1
            if isWinningSpin {
                acc.winningSpinsWithSymbol += 1
            }
            acc.totalWinWhenPresent += spin.winAmount
            acc.totalNetWhenPresent += netAmount
            if let hex = spin.symbolColors[sym] {
                acc.colorHex = hex
            }
            state.symbolStats[sym] = acc
        }

        // Queue next pre-outcome prediction before returning.
        state.pendingPrediction = StandalonePreOutcomePrediction(
            predictionId: "ios-pred-\(spin.gameId)-\(spin.spinIndex + 1)",
            targetSpinIndex: spin.spinIndex + 1,
            predictedWinProb: betaSmoothedWinProb(spins: state.spins),
            predictedScatterProb: betaSmoothedScatterProb(spins: state.spins)
        )

        statesByGame[spin.gameId] = state
        return buildSnapshot(for: state)
    }

    public func buildSnapshot(for state: StandaloneGameState) -> AnalysisSnapshot {
        let n = state.spins.count
        let totalBet = state.spins.reduce(0.0) { $0 + $1.betAmount }
        let totalWin = state.spins.reduce(0.0) { $0 + $1.winAmount }
        let observedRtpRatio = totalBet > 0 ? totalWin / totalBet : 0
        let hitCount = state.spins.filter { $0.winAmount > 0 }.count
        let hitRate = n > 0 ? Double(hitCount) / Double(n) : 0
        let currentBet = state.spins.last?.betAmount ?? 1000
        let bankroll = max(0, state.currentBankroll)

        let (minSafe, maxSafe) = computeSafeBetRange(bankroll: bankroll, drawdown: state.maxDrawdownPct, referenceBet: currentBet)
        let drawdownPct = state.maxDrawdownPct * 100.0

        let scatterHypothesis = evaluateScatterHypothesis(spins: state.spins, drought: state.spinsSinceLastScatter)

        let maxSafeBuyPrice = state.hasBuyFeature ? roundPracticalAmount(bankroll * 0.08, reference: currentBet) : 0
        let buyBonusDecision: String
        if !state.hasBuyFeature {
            buyBonusDecision = "GAME KHÔNG CÓ MUA HŨ"
        } else if state.maxDrawdownPct >= 0.25 || bankroll < max(currentBet * 50, 1) {
            buyBonusDecision = "KHÔNG NÊN MUA HŨ"
        } else if state.buyCount < 5 {
            buyBonusDecision = "CHƯA ĐỦ DỮ LIỆU MUA HŨ"
        } else {
            let buyRoi = state.buyTotalCost > 0 ? (state.buyTotalPayout - state.buyTotalCost) / state.buyTotalCost : -1.0
            buyBonusDecision = buyRoi > 0.05 && state.maxDrawdownPct < 0.15
                ? "CÓ THỂ CÂN NHẮC MUA HŨ"
                : "KHÔNG NÊN MUA HŨ"
        }

        let status: RecommendationStatus
        let betAction: String
        let suggestedBet: Double
        let plainReason: String

        let stopTriggered = bankroll <= 0 || state.maxDrawdownPct >= 0.40
        let highDrawdown = state.maxDrawdownPct >= 0.20 || (bankroll > 0 && currentBet > bankroll * 0.025)

        if stopTriggered {
            status = .stopSession
            betAction = "DỪNG CHƠI"
            suggestedBet = 0
            plainReason = "Drawdown đạt \(String(format: "%.1f%%", drawdownPct)) — chạm ngưỡng dừng lỗ để bảo toàn vốn."
        } else if highDrawdown {
            status = .reduceBet
            betAction = "GIẢM TIỀN"
            suggestedBet = min(minSafe, roundPracticalAmount(currentBet * 0.5, reference: currentBet))
            plainReason = "Biến động đang cao (drawdown \(String(format: "%.1f%%", drawdownPct))), giảm cược về mức an toàn."
        } else if state.hasBuyFeature && buyBonusDecision == "KHÔNG NÊN MUA HŨ" && state.buyCount >= 3 {
            status = .doNotBuyBonus
            betAction = "GIỮ NGUYÊN"
            suggestedBet = min(maxSafe, max(minSafe, roundPracticalAmount(currentBet, reference: currentBet)))
            plainReason = "ROI mua Bonus chưa dương — giữ cược cơ bản, không mua Hũ."
        } else if n >= 20,
                  let theo = state.theoreticalRtp,
                  observedRtpRatio > theo + 0.03,
                  state.maxDrawdownPct < 0.08,
                  bankroll >= currentBet * 80 {
            status = .considerIncrease
            betAction = "NÂNG TIỀN"
            suggestedBet = maxSafe
            plainReason = "Vốn an toàn & RTP quan sát đang tốt (\(String(format: "%.1f%%", observedRtpRatio * 100))), có thể nâng nhẹ trong giới hạn."
        } else {
            status = .keep
            betAction = "GIỮ NGUYÊN"
            let target = bankroll > 0 ? min(maxSafe, max(minSafe, currentBet)) : currentBet
            suggestedBet = roundPracticalAmount(target, reference: currentBet)
            plainReason = n < 20
                ? "Chưa đủ mẫu (\(n)/20 vòng) — giữ cược ổn định để thu thập dữ liệu."
                : "Biến động trong ngưỡng bình thường — giữ nguyên mức cược hiện tại."
        }

        let adequacyLabel: String
        let confidence: Double
        if n < 15 {
            adequacyLabel = "Rất thấp (\(n) vòng)"
            confidence = 0.25
        } else if n < 40 {
            adequacyLabel = "Trung bình (\(n) vòng)"
            confidence = 0.55
        } else {
            adequacyLabel = "Tốt (\(n) vòng)"
            confidence = 0.78
        }

        let brierWin = state.evaluatedPredictions > 0
            ? state.cumulativeBrierWin / Double(state.evaluatedPredictions)
            : 0.0

        let simpleDecision = SimpleDecisionPayload(
            betAction: betAction,
            recommendedBetAmount: suggestedBet,
            safeBetRange: SafeBetRange(min: minSafe, max: maxSafe),
            buyBonusDecision: buyBonusDecision,
            maxSafeBuyPrice: maxSafeBuyPrice,
            plainReason: plainReason
        )

        let recommendation = RecommendationPayload(
            predictionId: state.pendingPrediction?.predictionId,
            status: status.rawValue,
            currentBet: currentBet,
            suggestedBet: suggestedBet,
            reason: plainReason,
            statisticalBasis: "Mẫu \(n) vòng • Hit \(String(format: "%.1f%%", hitRate * 100)) • Brier \(String(format: "%.3f", brierWin))",
            confidence: confidence,
            expectedRisk: "Drawdown \(String(format: "%.1f%%", drawdownPct)) • Vốn \(StateFormatter.formatCurrency(bankroll))",
            indeterminableFactors: [
                "RNG độc lập từng vòng quay",
                "Kết quả quá khứ không làm tăng xác suất vòng kế tiếp"
            ],
            dataAdequacy: adequacyLabel,
            simpleDecision: simpleDecision
        )

        let scatterMetrics = ScatterBonusMetrics(
            scatterCount: state.scatterCount,
            totalScatters: state.scatterCount,
            spinsSinceLastScatter: state.spinsSinceLastScatter,
            scattersPerSpin: n > 0 ? Double(state.scatterCount) / Double(n) : 0,
            hypothesisVerdict: scatterHypothesis.verdict,
            pValue: scatterHypothesis.pValue,
            hasStatisticalEvidence: scatterHypothesis.significant
        )

        let rtpMetrics = RtpVolatilityMetrics(
            observedRtp: observedRtpRatio,
            observedRtpPct: observedRtpRatio * 100.0,
            theoreticalRtp: state.theoreticalRtp,
            theoreticalRtpPct: state.theoreticalRtp.map { $0 * 100.0 },
            sampleAdequacy: adequacyLabel,
            hitRate: hitRate,
            maxDrawdown: drawdownPct
        )

        let perSymbolStats = buildPerSymbolStats(state: state)
        let spinHistory = buildSpinHistory(spins: state.spins)
        let nextSpinForecast = buildNextSpinForecast(state: state, observedRtpRatio: observedRtpRatio, brierWin: brierWin)

        let riskWarning = stopTriggered
            ? "Đã kích hoạt cảnh báo dừng phiên (Drawdown \(String(format: "%.1f%%", drawdownPct)))"
            : (highDrawdown ? "Drawdown \(String(format: "%.1f%%", drawdownPct)) — ưu tiên giảm cược giữ vốn" : "Ngân sách trong vùng kiểm soát")

        return AnalysisSnapshot(
            session: SessionInfo(
                sessionId: "ios-standalone-\(state.gameId)",
                gameId: state.gameId,
                gameName: state.gameName,
                totalSpins: n,
                spinCount: n,
                currentBankroll: bankroll,
                initialBankroll: state.initialBankroll,
                currentBet: currentBet
            ),
            recommendation: recommendation,
            simpleDecision: simpleDecision,
            scatterBonus: scatterMetrics,
            rtpVolatility: rtpMetrics,
            risk: RiskMetrics(
                warning: riskWarning,
                warnings: [riskWarning],
                level: stopTriggered ? "CRITICAL" : (highDrawdown ? "HIGH" : "LOW"),
                riskLevel: stopTriggered ? "CRITICAL" : (highDrawdown ? "HIGH" : "LOW"),
                stopLossTriggered: stopTriggered,
                shouldStopSession: stopTriggered,
                drawdownPercent: drawdownPct,
                remainingBankroll: bankroll
            ),
            perSymbolStats: perSymbolStats,
            spinHistory: spinHistory,
            nextSpinForecast: nextSpinForecast
        )
    }

    private func betaSmoothedWinProb(spins: [StandaloneSpinRecord]) -> Double {
        let hits = Double(spins.filter { $0.winAmount > 0 }.count)
        let total = Double(spins.count)
        return (hits + 1.0) / (total + 4.0) // Beta(1, 3) prior (~25% baseline hit rate)
    }

    private func betaSmoothedScatterProb(spins: [StandaloneSpinRecord]) -> Double {
        let hits = Double(spins.filter { $0.scatterCount > 0 }.count)
        let total = Double(spins.count)
        return (hits + 1.0) / (total + 12.0) // Beta(1, 11) prior (~8.3% baseline Scatter spin rate)
    }

    private func buildPerSymbolStats(state: StandaloneGameState) -> [SymbolWinStatPayload] {
        let totalSpins = max(1, state.spins.count)
        return state.symbolStats.map { (symbol, acc) in
            let present = max(1, acc.spinsPresent)
            let appearanceRatePct = (Double(acc.spinsPresent) / Double(totalSpins)) * 100.0
            let winRateWhenPresentPct = (Double(acc.winningSpinsWithSymbol) / Double(present)) * 100.0
            let avgWinWhenPresent = acc.totalWinWhenPresent / Double(present)
            let avgNetWhenPresent = acc.totalNetWhenPresent / Double(present)

            return SymbolWinStatPayload(
                symbol: symbol,
                colorHex: acc.colorHex,
                appearances: acc.appearances,
                appearanceRatePct: appearanceRatePct,
                winningSpinsWithSymbol: acc.winningSpinsWithSymbol,
                winRateWhenPresentPct: winRateWhenPresentPct,
                avgWinWhenPresent: avgWinWhenPresent,
                avgNetWhenPresent: avgNetWhenPresent
            )
        }
        .sorted {
            if $0.winRateWhenPresentPct != $1.winRateWhenPresentPct {
                return $0.winRateWhenPresentPct > $1.winRateWhenPresentPct
            }
            return $0.appearances > $1.appearances
        }
    }

    private func buildSpinHistory(spins: [StandaloneSpinRecord]) -> [SpinOutcomeItem] {
        spins.suffix(20).reversed().map { spin in
            let net = spin.winAmount - spin.betAmount
            let label: String
            if spin.winAmount <= 0 {
                label = "KHÔNG ĂN"
            } else if abs(net) < 0.001 {
                label = "HÒA"
            } else if net > 0 {
                label = "ĂN"
            } else {
                label = "ĂN NHẸ"
            }

            let topSymbols = spin.symbolsDetected
                .sorted { $0.value > $1.value }
                .prefix(3)
                .map { "\($0.key)×\($0.value)" }
                .joined(separator: ", ")

            return SpinOutcomeItem(
                spinIndex: spin.spinIndex,
                betAmount: spin.betAmount,
                winAmount: spin.winAmount,
                netAmount: net,
                outcomeLabel: label,
                scatterCount: spin.scatterCount,
                symbolsSummary: topSymbols.isEmpty ? nil : topSymbols,
                timestamp: spin.timestamp
            )
        }
    }

    private func buildNextSpinForecast(
        state: StandaloneGameState,
        observedRtpRatio: Double,
        brierWin: Double
    ) -> NextSpinForecastPayload {
        let winProbPct = betaSmoothedWinProb(spins: state.spins) * 100.0
        let scatterProbPct = betaSmoothedScatterProb(spins: state.spins) * 100.0
        let priorRtp = state.theoreticalRtp ?? 0.96
        let n = Double(state.spins.count)
        let smoothedRtp = ((observedRtpRatio * n) + (priorRtp * 10.0)) / (n + 10.0)

        return NextSpinForecastPayload(
            estimatedWinProbPct: winProbPct,
            estimatedScatterProbPct: scatterProbPct,
            expectedReturnRatio: smoothedRtp,
            expectedPayoutMultiplier: smoothedRtp,
            calibrationBrierScore: brierWin,
            forecastSummary: "Ước lượng thực nghiệm lượt kế: ~\(String(format: "%.1f%%", winProbPct)) có trả thưởng • ~\(String(format: "%.1f%%", scatterProbPct)) có Scatter.",
            uncertaintyNote: "Chỉ là ước lượng thống kê Beta-smoothed trên mẫu quan sát (\(state.spins.count) vòng). RNG độc lập tuyệt đối giữa các vòng."
        )
    }

    private func computeSafeBetRange(bankroll: Double, drawdown: Double, referenceBet: Double) -> (Double, Double) {
        guard bankroll > 0 else { return (0, 0) }
        let factor = drawdown >= 0.20 ? 0.5 : (drawdown >= 0.10 ? 0.75 : 1.0)
        let rawMin = max(referenceBet < 50 ? 0.2 : 500, bankroll * 0.005 * factor)
        let rawMax = max(rawMin, bankroll * 0.015 * factor)
        let minRounded = roundPracticalAmount(rawMin, reference: referenceBet)
        let maxRounded = max(minRounded, roundPracticalAmount(rawMax, reference: referenceBet))
        return (minRounded, maxRounded)
    }

    public func roundPracticalAmount(_ value: Double, reference: Double) -> Double {
        if value <= 0 { return 0 }
        if reference < 50 && value < 50 {
            let steps = [0.2, 0.4, 0.6, 0.8, 1.0, 2.0, 5.0, 10.0, 20.0, 50.0]
            return steps.min(by: { abs($0 - value) < abs($1 - value) }) ?? (round(value * 10) / 10)
        }
        let denominations = [500.0, 1000.0, 2000.0, 5000.0, 10000.0, 20000.0, 50000.0, 100000.0, 200000.0, 500000.0]
        return denominations.min(by: { abs($0 - value) < abs($1 - value) }) ?? (round(value / 1000.0) * 1000.0)
    }

    private func evaluateScatterHypothesis(
        spins: [StandaloneSpinRecord],
        drought: Int
    ) -> (verdict: String, pValue: Double, significant: Bool) {
        let n = spins.count
        guard n >= 25 else {
            return (
                "Chưa đủ mẫu (\(n)/25 vòng) — RNG độc lập, không có cơ sở nói 'sắp nổ Scatter'.",
                1.0,
                false
            )
        }

        let recentWindow = spins.suffix(15)
        let recentHits = Double(recentWindow.filter { $0.scatterCount > 0 }.count)
        let baselineHitProb = max(0.02, min(0.4, Double(spins.filter { $0.scatterCount > 0 }.count) / Double(n)))
        let w = Double(recentWindow.count)
        let expected = w * baselineHitProb
        let variance = max(1e-6, w * baselineHitProb * (1.0 - baselineHitProb))
        let z = abs(recentHits - expected) / sqrt(variance)
        let pVal = max(0.0001, min(1.0, erfc(z / sqrt(2.0))))
        let significant = pVal < 0.01

        let verdict = significant
            ? "Có dao động cụm ngắn hạn (p=\(String(format: "%.3f", pVal))), nhưng RNG vẫn độc lập."
            : "Chuỗi \(drought) vòng chưa thấy Scatter không làm tăng xác suất vòng sau (p=\(String(format: "%.2f", pVal))) — không có bằng chứng 'sắp nổ Scatter'."
        return (verdict, pVal, significant)
    }
}
