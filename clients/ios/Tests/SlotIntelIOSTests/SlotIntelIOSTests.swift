import XCTest
@testable import SlotIntelIOS

final class SlotIntelIOSTests: XCTestCase {
    func testDecodesAllFiveVietnameseDecisionStatuses() throws {
        for status in RecommendationStatus.allCases {
            let json = """
            {
              "ok": true,
              "session": {
                "sessionId": "ios-sess-1",
                "gameId": "PP-Gates",
                "gameName": "Gates of Olympus",
                "totalSpins": 60
              },
              "recommendation": {
                "predictionId": "pred-60",
                "status": "\(status.rawValue)",
                "currentBet": 5000,
                "suggestedBet": 2500,
                "reason": "Kiểm soát phương sai",
                "confidence": 0.68,
                "dataAdequacy": "Trung bình (60 vòng)"
              },
              "scatterBonus": {
                "scatterCount": 7,
                "spinsSinceLastScatter": 12,
                "hypothesisVerdict": "Không có bằng chứng sắp nổ Scatter"
              },
              "rtpVolatility": {
                "observedRtp": 94.15,
                "theoreticalRtp": 96.50,
                "sampleAdequacy": "Chưa hội tụ"
              },
              "risk": {
                "warning": "Drawdown 14%",
                "stopLossTriggered": false
              }
            }
            """.data(using: .utf8)!

            let decoded = try JSONDecoder().decode(SessionAnalysisResponse.self, from: json)
            let snapshot = decoded.resolvedSnapshot()
            XCTAssertEqual(snapshot.recommendation?.parsedStatus, status)
            XCTAssertEqual(snapshot.session?.resolvedSpinCount, 60)
            XCTAssertEqual(snapshot.scatterBonus?.spinsSinceLastScatter, 12)
            XCTAssertEqual(StateFormatter.formatConfidence(snapshot.recommendation?.confidence), "68%")
            XCTAssertEqual(StateFormatter.formatPercentage(snapshot.rtpVolatility?.resolvedObservedRtpPercent), "94.15%")
        }
    }

    func testDecodesLiveServerPresenterPayloadWithSimpleDecisionAndNestedObjects() throws {
        let presenterJson = """
        {
          "ok": true,
          "session": {
            "sessionId": "srv-ios-1",
            "gameId": "PG-MahjongWays2",
            "gameName": "Đường Mạt Chược 2",
            "totalSpins": 40
          },
          "simpleDecision": {
            "betAction": "GIẢM TIỀN",
            "recommendedBetAmount": 2000,
            "safeBetRange": { "min": 1000, "max": 5000 },
            "buyBonusDecision": "GAME KHÔNG CÓ MUA HŨ",
            "maxSafeBuyPrice": 0,
            "plainReason": "Drawdown đang tăng, giảm về 2.000đ để giữ vốn."
          },
          "recommendation": {
            "predictionId": "pred-live-40",
            "status": "GIẢM CƯỢC",
            "currentBet": 10000,
            "suggestedBet": 2000,
            "statisticalBasis": { "spinCount": 40, "observedRtp": 0.88 },
            "statisticalBasisSummary": "Mẫu: 40 vòng",
            "expectedRisk": { "riskLevel": "HIGH", "riskOfRuin": 0.35 },
            "expectedRiskSummary": "Mức HIGH • Nguy cơ cháy vốn: 35.0%",
            "dataAdequacy": { "level": "MODERATE", "label": "Trung bình" },
            "confidence": 0.71,
            "timestamp": 1795765000123
          },
          "scatterBonus": {
            "totalScatters": 5,
            "spinsSinceLastScatter": 17,
            "windowedFrequency": {
              "last20": { "count": 2, "rate": 0.1 },
              "last50": { "count": 5, "rate": 0.125 }
            },
            "hypothesisTest": { "verdict": "KHÔNG CÓ BẰNG CHỨNG", "pValue": 0.52 }
          },
          "rtpVolatility": {
            "observedRtp": 0.88,
            "observedRtpPct": 88.0,
            "theoreticalRtp": 0.9695,
            "theoreticalRtpPct": 96.95,
            "sampleAdequacy": { "level": "MODERATE", "label": "Trung bình" }
          },
          "riskManagement": {
            "riskLevel": "HIGH",
            "shouldStopSession": true,
            "warnings": ["Drawdown vượt ngưỡng 25%"]
          }
        }
        """.data(using: .utf8)!

        let decoded = try JSONDecoder().decode(SessionAnalysisResponse.self, from: presenterJson)
        let snapshot = decoded.resolvedSnapshot()
        XCTAssertEqual(snapshot.resolvedSimpleDecision?.betAction, "GIẢM TIỀN")
        XCTAssertEqual(snapshot.resolvedSimpleDecision?.recommendedBetAmount, 2000)
        XCTAssertEqual(snapshot.resolvedSimpleDecision?.safeBetRange?.min, 1000)
        XCTAssertEqual(snapshot.resolvedSimpleDecision?.safeBetRange?.max, 5000)
        XCTAssertEqual(snapshot.resolvedSimpleDecision?.buyBonusDecision, "GAME KHÔNG CÓ MUA HŨ")
        XCTAssertEqual(snapshot.recommendation?.parsedStatus, .reduceBet)
        XCTAssertEqual(snapshot.recommendation?.expectedRisk, "Mức HIGH • Nguy cơ cháy vốn: 35.0%")
        XCTAssertEqual(snapshot.recommendation?.dataAdequacy, "Trung bình")
        XCTAssertNotNil(snapshot.recommendation?.timestamp)
        XCTAssertEqual(snapshot.scatterBonus?.resolvedScatterCount, 5)
        XCTAssertEqual(snapshot.scatterBonus?.resolvedVerdict, "KHÔNG CÓ BẰNG CHỨNG")
        XCTAssertEqual(snapshot.rtpVolatility?.resolvedObservedRtpPercent, 88.0)
        XCTAssertEqual(snapshot.resolvedRisk?.isStopTriggered, true)
        XCTAssertEqual(snapshot.resolvedRisk?.resolvedWarning, "Drawdown vượt ngưỡng 25%")
    }

    func testEncodesOcrFormatVisionFrameRequestAndBoundingBoxConversion() throws {
        let box = VisionOcrAnalyzer.convertBoundingBox(
            normalizedX: 0.1,
            normalizedY: 0.8,
            normalizedWidth: 0.2,
            normalizedHeight: 0.05,
            imageWidth: 1000,
            imageHeight: 2000
        )
        XCTAssertEqual(box.x, 100)
        XCTAssertEqual(box.y, 300) // (1.0 - (0.8 + 0.05)) * 2000 = 300
        XCTAssertEqual(box.width, 200)
        XCTAssertEqual(box.height, 100)

        let req = VisionFrameRequest(
            sessionId: "ios-ocr-1",
            platform: "ios",
            format: "ocr",
            width: 1000,
            height: 2000,
            ocrLines: [
                OcrLinePayload(text: "Số dư 100,000", x: box.x, y: box.y, width: box.width, height: box.height),
                OcrLinePayload(text: "Cược 2,000", x: 100, y: 1850, width: 180, height: 50)
            ],
            windowTitle: "iOS ReplayKit Broadcast",
            gameHint: "PG-MahjongWays2"
        )

        let encoded = try JSONEncoder().encode(req)
        let jsonObject = try JSONSerialization.jsonObject(with: encoded) as? [String: Any]
        XCTAssertEqual(jsonObject?["platform"] as? String, "ios")
        XCTAssertEqual(jsonObject?["format"] as? String, "ocr")
        XCTAssertNil(jsonObject?["frameBase64"])
        XCTAssertEqual(jsonObject?["gameHint"] as? String, "PG-MahjongWays2")
        let lines = jsonObject?["ocrLines"] as? [[String: Any]]
        XCTAssertEqual(lines?.count, 2)
        XCTAssertEqual(lines?.first?["text"] as? String, "Số dư 100,000")
    }

    func testDecodesSsePayloadAndEnforcesRateLimiter() throws {
        let ssePayload = """
        {
          "ok": true,
          "state": "RESULT_READY",
          "sessionId": "ios-sess-2",
          "analysis": {
            "session": { "sessionId": "ios-sess-2", "gameName": "Mahjong Ways 2", "spinCount": 25 },
            "simpleDecision": {
              "betAction": "DỪNG CHƠI",
              "recommendedBetAmount": 0,
              "buyBonusDecision": "GAME KHÔNG CÓ MUA HŨ",
              "plainReason": "Chạm ngưỡng dừng lỗ phiên."
            },
            "recommendation": { "status": "DỪNG PHIÊN", "confidence": 0.88 },
            "scatterBonus": { "scatterCount": 2, "spinsSinceLastScatter": 21 }
          }
        }
        """
        let snapshot = AnalysisApiClient.decodeSnapshotFromSseData(ssePayload)
        XCTAssertNotNil(snapshot)
        XCTAssertEqual(snapshot?.resolvedSimpleDecision?.betAction, "DỪNG CHƠI")
        XCTAssertEqual(snapshot?.recommendation?.parsedStatus, .stopSession)
        XCTAssertEqual(snapshot?.session?.resolvedSpinCount, 25)

        let limiter = BroadcastFrameRateLimiter(targetFps: 2.0)
        let t0 = Date(timeIntervalSince1970: 1000)
        XCTAssertTrue(limiter.shouldProcessFrame(at: t0))
        XCTAssertFalse(limiter.shouldProcessFrame(at: t0.addingTimeInterval(0.25)))
        XCTAssertTrue(limiter.shouldProcessFrame(at: t0.addingTimeInterval(0.55)))
    }
}
