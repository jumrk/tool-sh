import XCTest
#if canImport(CoreGraphics)
import CoreGraphics
#endif
@testable import SlotIntelIOS

final class SlotIntelIOSTests: XCTestCase {
    func testDecodesAllFourBaccaratRecommendationStatuses() throws {
        for status in RecommendationStatus.allCases {
            let json = """
            {
              "ok": true,
              "session": {
                "sessionId": "ios-bac-1",
                "tableId": "baccarat-c07",
                "tableName": "Baccarat C07",
                "shoeId": "shoe-27401",
                "totalHands": 44,
                "currentBankroll": 400100,
                "currentBet": 2000
              },
              "simpleDecision": {
                "betSide": "B",
                "betAction": "ĐẶT NHÀ CÁI (B)",
                "recommendedBetAmount": 2000,
                "safeBetRange": { "min": 1000, "max": 8000 },
                "evSummary": "EV: B -1.06% | P -1.24% | Tránh Hòa (-14.36%)",
                "plainReason": "Ưu tiên Nhà Cái (1.06% House Edge)."
              },
              "recommendation": {
                "predictionId": "pred-44",
                "status": "\(status.rawValue)",
                "currentBet": 2000,
                "suggestedBet": 2000,
                "reason": "Quản trị rủi ro Baccarat",
                "confidence": 0.72,
                "dataAdequacy": "Ổn định (44 ván)"
              },
              "roadmap": {
                "bankerCount": 21,
                "playerCount": 18,
                "tieCount": 5,
                "totalHands": 44,
                "beadPlate": ["B", "P", "B"],
                "bigRoadColumns": [["B"], ["P"], ["B"]],
                "bigEyeBoy": ["R"],
                "smallRoad": ["B"],
                "cockroachPig": ["R"],
                "currentStreakSide": "B",
                "currentStreakLength": 1
              },
              "evComparison": {
                "bankerEvPct": -1.06,
                "playerEvPct": -1.24,
                "tieEvPct": -14.36
              },
              "nextHandForecast": {
                "bankerProbPct": 45.86,
                "playerProbPct": 44.62,
                "tieProbPct": 9.52,
                "cardCountingActive": false,
                "calibrationBrierScore": 0.218
              },
              "risk": {
                "warning": "Ngân sách an toàn",
                "stopLossTriggered": false
              }
            }
            """.data(using: .utf8)!

            let decoded = try JSONDecoder().decode(SessionAnalysisResponse.self, from: json)
            let snapshot = decoded.resolvedSnapshot()
            XCTAssertEqual(snapshot.recommendation?.parsedStatus, status)
            XCTAssertEqual(snapshot.session?.resolvedHandCount, 44)
            XCTAssertEqual(snapshot.roadmap?.bankerCount, 21)
            XCTAssertEqual(snapshot.nextHandForecast?.bankerProbPct ?? 0, 45.86, accuracy: 0.01)
            XCTAssertEqual(snapshot.evComparison?.tieEvPct ?? 0, -14.36, accuracy: 0.01)
        }
    }

    #if canImport(CoreGraphics)
    func testOnDeviceBaccaratVisionAnalyzerScansBeadPlateAndDetectsNewHand() throws {
        let analyzer = OnDeviceBaccaratVisionAnalyzer()
        let img1 = makeSyntheticBeadPlateImage(width: 800, height: 600, outcomes: [.banker, .player, .banker, .tie])
        let img2 = makeSyntheticBeadPlateImage(width: 800, height: 600, outcomes: [.banker, .player, .banker, .tie, .player])

        let road1 = analyzer.analyze(cgImage: img1, cols: 8, rows: 6)
        XCTAssertNotNil(road1)
        XCTAssertEqual(road1?.bankerCount, 2)
        XCTAssertEqual(road1?.playerCount, 1)
        XCTAssertEqual(road1?.tieCount, 1)
        XCTAssertEqual(road1?.detectedTotalFromGrid, 4)
        XCTAssertFalse(road1?.hasRoadmapChanged ?? true)

        let road2 = analyzer.analyze(cgImage: img2, cols: 8, rows: 6)
        XCTAssertTrue(road2?.hasRoadmapChanged ?? false)
        XCTAssertEqual(road2?.detectedTotalFromGrid, 5)
        XCTAssertEqual(road2?.playerCount, 2)
        XCTAssertEqual(road2?.recentSequence.last, .player)
    }

    private func makeSyntheticBeadPlateImage(width: Int, height: Int, outcomes: [BaccaratOutcome]) -> CGImage {
        let colorSpace = CGColorSpaceCreateDeviceRGB()
        let bitmapInfo = CGImageAlphaInfo.premultipliedLast.rawValue | CGBitmapInfo.byteOrder32Big.rawValue
        let ctx = CGContext(
            data: nil,
            width: width,
            height: height,
            bitsPerComponent: 8,
            bytesPerRow: width * 4,
            space: colorSpace,
            bitmapInfo: bitmapInfo
        )!

        ctx.setFillColor(CGColor(red: 0.08, green: 0.09, blue: 0.12, alpha: 1.0))
        ctx.fill(CGRect(x: 0, y: 0, width: width, height: height))

        // CGContext origin is bottom-left; CGImage.cropping uses top-left origin.
        // Top-left y = 65%..95% corresponds to CGContext y = 5%..35% of height.
        let cropX = Double(width) * 0.02
        let cropW = Double(width) * 0.44
        let cropBottomY = Double(height) * 0.05
        let cropH = Double(height) * 0.30
        let cellW = cropW / 8.0
        let cellH = cropH / 6.0

        for (idx, outcome) in outcomes.enumerated() {
            let col = idx / 6
            let topRow = idx % 6
            // Convert topRow (0 = top of bead plate) to CGContext bottom-up row
            let cgRow = 5 - topRow

            let rgb: (Double, Double, Double) = switch outcome {
            case .banker: (0.92, 0.16, 0.18)
            case .player: (0.16, 0.44, 0.94)
            case .tie: (0.14, 0.80, 0.32)
            }
            ctx.setFillColor(CGColor(red: rgb.0, green: rgb.1, blue: rgb.2, alpha: 1.0))
            let rect = CGRect(
                x: cropX + Double(col) * cellW + 2,
                y: cropBottomY + Double(cgRow) * cellH + 2,
                width: cellW - 4,
                height: cellH - 4
            )
            ctx.fill(rect)
        }
        return ctx.makeImage()!
    }
    #endif

    func testStandaloneBaccaratExtractorRejectsPromoAndEmitsNewHandsFromCountersAndRoadmap() throws {
        XCTAssertEqual(StandaloneBaccaratExtractor.parseFlexibleNumber("400.1K") ?? 0, 400100.0, accuracy: 0.1)
        XCTAssertEqual(StandaloneBaccaratExtractor.parseFlexibleNumber("10k") ?? 0, 10000.0, accuracy: 0.1)
        XCTAssertEqual(StandaloneBaccaratExtractor.parseFlexibleNumber("14.13") ?? 0, 14.13, accuracy: 0.001)

        let extractor = StandaloneBaccaratExtractor()

        // 1) SHBET promo lobby text must stay IDLE and emit nothing
        let promoRes = extractor.process(ocrLines: [
            OcrLinePayload(text: "SHBET Trang Chủ", x: 20, y: 30, width: 250, height: 40),
            OcrLinePayload(text: "Tân Thủ Khởi Động - Lì Xì 1000 Tỷ", x: 30, y: 120, width: 380, height: 45)
        ])
        XCTAssertEqual(promoRes.state, .idle)
        XCTAssertEqual(promoRes.table.tableId, "universal-baccarat")
        XCTAssertTrue(promoRes.emittedHands.isEmpty)

        // 2) Live Baccarat C07 frame with B 21 / P 17 / T 5 / Total 43 / 400.1K
        let frame1 = extractor.process(ocrLines: [
            OcrLinePayload(text: "Baccarat C07", x: 20, y: 40, width: 220, height: 36),
            OcrLinePayload(text: "27401 / 43", x: 260, y: 40, width: 140, height: 36),
            OcrLinePayload(text: "Số dư: 400.1K", x: 20, y: 1600, width: 220, height: 36),
            OcrLinePayload(text: "Cược: 10k", x: 260, y: 1600, width: 180, height: 36),
            OcrLinePayload(text: "B 21", x: 40, y: 1800, width: 80, height: 36),
            OcrLinePayload(text: "P 17", x: 140, y: 1800, width: 80, height: 36),
            OcrLinePayload(text: "T 5", x: 240, y: 1800, width: 80, height: 36),
            OcrLinePayload(text: "Total 43", x: 340, y: 1800, width: 120, height: 36)
        ])
        XCTAssertEqual(frame1.table.tableName, "Baccarat C07")
        XCTAssertTrue(frame1.emittedHands.isEmpty)

        // 3) Hand 44 settles as Player (P 18, Total 44, balance drops 10k)
        let frame2 = extractor.process(ocrLines: [
            OcrLinePayload(text: "Baccarat C07", x: 20, y: 40, width: 220, height: 36),
            OcrLinePayload(text: "27401 / 44", x: 260, y: 40, width: 140, height: 36),
            OcrLinePayload(text: "Số dư: 390.1K", x: 20, y: 1600, width: 220, height: 36),
            OcrLinePayload(text: "Cược: 10k", x: 260, y: 1600, width: 180, height: 36),
            OcrLinePayload(text: "B 21", x: 40, y: 1800, width: 80, height: 36),
            OcrLinePayload(text: "P 18", x: 140, y: 1800, width: 80, height: 36),
            OcrLinePayload(text: "T 5", x: 240, y: 1800, width: 80, height: 36),
            OcrLinePayload(text: "Total 44", x: 340, y: 1800, width: 120, height: 36)
        ])
        XCTAssertEqual(frame2.state, .settled)
        XCTAssertEqual(frame2.emittedHands.count, 1)
        XCTAssertEqual(frame2.emittedHands.first?.outcome, .player)
        XCTAssertEqual(frame2.emittedHands.first?.shoeId, "shoe-27401")
        XCTAssertEqual(frame2.emittedHands.first?.betAmount ?? 0, 10000, accuracy: 0.1)
    }

    func testStandaloneBaccaratEngine8DeckEorDerivedRoadsAndAntiTieEv() throws {
        XCTAssertEqual(AppGroupStore.loadAnalysisMode(), .standalone)

        let engine = StandaloneBaccaratEngine()
        let sequence: [BaccaratOutcome] = [.banker, .banker, .player, .banker, .tie, .player, .player, .banker, .banker, .banker]
        var balance = 200000.0
        var lastSnap: AnalysisSnapshot?

        for (idx, out) in sequence.enumerated() {
            let win = (out == .banker) ? 1950.0 : (out == .tie ? 1000.0 : 0.0)
            let nextBal = balance - 1000.0 + win
            let hand = StandaloneBaccaratHand(
                tableId: "baccarat-c07",
                tableName: "Baccarat C07",
                shoeId: "shoe-27401",
                handIndex: idx + 1,
                timestamp: Double(1000 + idx),
                outcome: out,
                betSide: .banker,
                betAmount: 1000.0,
                winAmount: win,
                balanceBefore: balance,
                balanceAfter: nextBal,
                isCommissionFree: false,
                cardsObserved: [4, 4, 9, 10, 5, 1], // low-card heavy removal shifts EOR slightly
                source: "ios-ocr"
            )
            balance = nextBal
            lastSnap = engine.ingestHand(hand)
        }

        XCTAssertEqual(engine.state(for: "baccarat-c07")?.evaluatedPredictions, 10)
        XCTAssertEqual(lastSnap?.roadmap?.bankerCount, 6)
        XCTAssertEqual(lastSnap?.roadmap?.playerCount, 3)
        XCTAssertEqual(lastSnap?.roadmap?.tieCount, 1)
        XCTAssertEqual(lastSnap?.roadmap?.currentStreakSide, "B")
        XCTAssertEqual(lastSnap?.roadmap?.currentStreakLength, 3)
        XCTAssertFalse(lastSnap?.roadmap?.bigEyeBoy.isEmpty ?? true)
        XCTAssertEqual(lastSnap?.nextHandForecast?.cardCountingActive, true)
        XCTAssertEqual(lastSnap?.evComparison?.tieEvPct ?? 0, -14.36, accuracy: 0.01)
        XCTAssertEqual(lastSnap?.resolvedSimpleDecision?.betSide, "B")
        XCTAssertEqual(lastSnap?.handHistory?.count, 10)
    }

    func testGeminiAdvisorParsingArrayUnwrapTieRejectionAndStopLossProtection() throws {
        let fencedArrayJson = """
        ```json
        [
          {
            "suggestedSide": "TIE",
            "confidence": 0.99,
            "patternRead": "Cầu đang bệt",
            "vietnameseReason": "Hòa xuất hiện nhiều nhưng không nên cược Hòa.",
            "followStreak": true
          }
        ]
        ```
        """
        let parsed = try GeminiAdvisorClient.parseGeminiJson(fencedArrayJson)
        XCTAssertEqual(parsed.suggestedSide, "B") // Strictly rejects Tie ("B" or "P" only)
        XCTAssertEqual(parsed.confidence, 0.85, accuracy: 0.001)
        XCTAssertEqual(parsed.patternRead, "Cầu đang bệt")
        XCTAssertTrue(parsed.followStreak)

        // Stop-loss protection: DỪNG PHIÊN cannot be overridden by Gemini
        let stopSnapshot = AnalysisSnapshot(
            recommendation: RecommendationPayload(
                status: RecommendationStatus.stopSession.rawValue,
                simpleDecision: SimpleDecisionPayload(betSide: nil, betAction: "DỪNG PHIÊN")
            ),
            evComparison: EvComparisonPayload(bankerEvPct: -1.46, playerEvPct: -1.24, tieEvPct: -14.36)
        )
        let playerAdvice = GeminiParsedAdvice(
            suggestedSide: "P",
            confidence: 0.82,
            patternRead: "Bệt P",
            vietnameseReason: "Nghiêng Nhà Con"
        )
        let protectedSnap = GeminiAdvisorClient.applyAdvice(to: stopSnapshot, advice: playerAdvice, model: "gemini-3.5-flash-lite")
        XCTAssertEqual(protectedSnap.recommendation?.status, RecommendationStatus.stopSession.rawValue)
        XCTAssertEqual(protectedSnap.resolvedSimpleDecision?.betAction, "DỪNG PHIÊN")
        XCTAssertEqual(protectedSnap.geminiAdvisor?.guarantee, false)

        // Modest tilt when evGap <= 0.25 and confidence >= 0.58
        let closeEvSnap = AnalysisSnapshot(
            recommendation: RecommendationPayload(
                status: RecommendationStatus.betBanker.rawValue,
                simpleDecision: SimpleDecisionPayload(betSide: "B", betAction: "ĐẶT NHÀ CÁI (B)")
            ),
            evComparison: EvComparisonPayload(bankerEvPct: -1.46, playerEvPct: -1.24, tieEvPct: -14.36)
        )
        let tilted = GeminiAdvisorClient.applyAdvice(to: closeEvSnap, advice: playerAdvice, model: "gemini-3.5-flash-lite")
        XCTAssertEqual(tilted.geminiAdvisor?.applied, "gemini-tilt")
        XCTAssertEqual(tilted.resolvedSimpleDecision?.betSide, "P")
        XCTAssertEqual(tilted.recommendation?.status, RecommendationStatus.betPlayer.rawValue)

        // Large EV gap keeps primary EV side
        let wideEvSnap = AnalysisSnapshot(
            recommendation: RecommendationPayload(
                status: RecommendationStatus.betBanker.rawValue,
                simpleDecision: SimpleDecisionPayload(betSide: "B", betAction: "ĐẶT NHÀ CÁI (B)")
            ),
            evComparison: EvComparisonPayload(bankerEvPct: -1.06, playerEvPct: -2.50, tieEvPct: -14.36)
        )
        let keptEv = GeminiAdvisorClient.applyAdvice(to: wideEvSnap, advice: playerAdvice, model: "gemini-3.5-flash-lite")
        XCTAssertEqual(keptEv.geminiAdvisor?.applied, "ev-keeps-primary")
        XCTAssertEqual(keptEv.resolvedSimpleDecision?.betSide, "B")
    }

    func testGeminiAdvisorClientFallbackAndSessionDecoding() async throws {
        XCTAssertEqual(AppGroupStore.maskedGeminiApiKey("SYNTHETIC_KEY_VALUE_12345"), "SYNTH...345")

        let json = """
        {
          "ok": true,
          "session": { "sessionId": "gem-1", "tableName": "Baccarat C07", "totalHands": 12 },
          "recommendation": { "status": "ĐẶT NHÀ CÁI (BANKER)", "confidence": 0.7 },
          "geminiAdvisor": {
            "enabled": true,
            "status": "ready",
            "model": "gemini-3.5-flash-lite",
            "suggestedSide": "B",
            "confidence": 0.66,
            "patternRead": "Cầu Bệt B×3",
            "vietnameseReason": "Ưu tiên Nhà Cái theo EV và nhịp cầu.",
            "followStreak": true,
            "caution": "Không đảm bảo trúng.",
            "applied": "gemini-agrees",
            "guarantee": false
          }
        }
        """.data(using: .utf8)!

        let decoded = try JSONDecoder().decode(SessionAnalysisResponse.self, from: json)
        let snap = decoded.resolvedSnapshot()
        XCTAssertEqual(snap.geminiAdvisor?.model, "gemini-3.5-flash-lite")
        XCTAssertEqual(snap.geminiAdvisor?.suggestedSide, "B")
        XCTAssertEqual(snap.geminiAdvisor?.guarantee, false)

        let client = GeminiAdvisorClient { request in
            let urlStr = request.url?.absoluteString ?? ""
            if urlStr.contains("retired-model") {
                let errData = #"{"error":{"message":"Model not found"}}"#.data(using: .utf8)!
                let resp = HTTPURLResponse(url: request.url!, statusCode: 404, httpVersion: nil, headerFields: nil)!
                return (errData, resp)
            }
            let okBody = #"{"candidates":[{"content":{"parts":[{"text":"[{\"suggestedSide\":\"P\",\"confidence\":0.62,\"patternRead\":\"Chop 1-1\",\"vietnameseReason\":\"Cầu đang nhảy 1-1\",\"followStreak\":false}]"}]}}]}"#.data(using: .utf8)!
            let resp = HTTPURLResponse(url: request.url!, statusCode: 200, httpVersion: nil, headerFields: nil)!
            return (okBody, resp)
        }

        let baseSnap = AnalysisSnapshot(
            session: SessionInfo(sessionId: "gem-2", tableName: "Baccarat C07", shoeId: "shoe-1", totalHands: 18),
            recommendation: RecommendationPayload(
                status: RecommendationStatus.betBanker.rawValue,
                simpleDecision: SimpleDecisionPayload(betSide: "B", betAction: "ĐẶT NHÀ CÁI (B)")
            ),
            roadmap: RoadmapSummaryPayload(bankerCount: 9, playerCount: 8, tieCount: 1, totalHands: 18, beadPlate: ["B", "P"]),
            evComparison: EvComparisonPayload(bankerEvPct: -1.46, playerEvPct: -1.24, tieEvPct: -14.36)
        )

        let enhanced = await client.enhance(snapshot: baseSnap, apiKey: "TEST_SYNTHETIC_KEY_12345", preferredModel: "retired-model")
        XCTAssertEqual(enhanced.geminiAdvisor?.status, "ready")
        XCTAssertEqual(enhanced.geminiAdvisor?.model, "gemini-3.5-flash-lite")
        XCTAssertEqual(enhanced.geminiAdvisor?.suggestedSide, "P")
        XCTAssertEqual(enhanced.geminiAdvisor?.guarantee, false)
    }
}
