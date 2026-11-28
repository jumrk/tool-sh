import XCTest
#if canImport(CoreGraphics)
import CoreGraphics
#endif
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

    func testDecodesLiveServerPresenterPayloadWithSimpleDecisionPerSymbolAndForecast() throws {
        let presenterJson = """
        {
          "ok": true,
          "session": {
            "sessionId": "srv-ios-1",
            "gameId": "PG-MahjongWays2",
            "gameName": "Đường Mạt Chược 2",
            "totalSpins": 40,
            "currentBet": 10000
          },
          "simpleDecision": {
            "betAction": "GIẢM TIỀN",
            "recommendedBetAmount": 2000,
            "safeBetRange": { "min": 1000, "max": 5000 },
            "buyBonusDecision": "GAME KHÔNG CÓ MUA HŨ",
            "maxSafeBuyPrice": 0,
            "plainReason": "Drawdown đang tăng, giảm về 2.000đ để giữ vốn."
          },
          "perSymbolStats": [
            {
              "symbol": "IMG-Vàng",
              "colorHex": "#FACC15",
              "appearances": 24,
              "appearanceRatePct": 60.0,
              "winningSpinsWithSymbol": 12,
              "winRateWhenPresentPct": 50.0,
              "avgWinWhenPresent": 14000,
              "avgNetWhenPresent": 4000
            }
          ],
          "spinHistory": [
            {
              "spinIndex": 40,
              "betAmount": 10000,
              "winAmount": 20000,
              "netAmount": 10000,
              "outcomeLabel": "ĂN",
              "scatterCount": 1,
              "symbolsSummary": "IMG-Vàng×3"
            }
          ],
          "nextSpinForecast": {
            "estimatedWinProbPct": 31.8,
            "estimatedScatterProbPct": 9.6,
            "expectedReturnRatio": 0.92,
            "calibrationBrierScore": 0.21,
            "uncertaintyNote": "RNG độc lập"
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
        XCTAssertEqual(snapshot.perSymbolStats?.first?.symbol, "IMG-Vàng")
        XCTAssertEqual(snapshot.perSymbolStats?.first?.winRateWhenPresentPct ?? 0, 50.0, accuracy: 0.01)
        XCTAssertEqual(snapshot.spinHistory?.first?.outcomeLabel, "ĂN")
        XCTAssertEqual(snapshot.nextSpinForecast?.estimatedWinProbPct ?? 0, 31.8, accuracy: 0.01)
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
        XCTAssertEqual(box.y, 300)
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

    #if canImport(CoreGraphics)
    func testOnDeviceSymbolVisionAnalyzerClassifiesSyntheticReelGridAndDetectsMotion() throws {
        let analyzer = OnDeviceSymbolVisionAnalyzer()
        let img1 = makeSyntheticReelImage(width: 500, height: 600, shiftColors: false)
        let img2 = makeSyntheticReelImage(width: 500, height: 600, shiftColors: true)

        let grid1 = analyzer.analyze(cgImage: img1, cols: 5, rows: 3)
        XCTAssertNotNil(grid1)
        XCTAssertEqual(grid1?.cells.count, 15)
        XCTAssertFalse(grid1?.hasReelMotion ?? true)
        XCTAssertTrue((grid1?.symbolCounts["IMG-Vàng"] ?? 0) >= 3)
        XCTAssertTrue((grid1?.symbolCounts["IMG-Đỏ"] ?? 0) >= 3)
        XCTAssertTrue((grid1?.symbolCounts["IMG-XanhLá"] ?? 0) >= 3)
        XCTAssertEqual(grid1?.symbolColors["IMG-Vàng"], "#FACC15")

        // Identical frame -> no reel motion
        let grid1Repeat = analyzer.analyze(cgImage: img1, cols: 5, rows: 3)
        XCTAssertFalse(grid1Repeat?.hasReelMotion ?? true)

        // Shifted frame -> reel motion detected
        let grid2 = analyzer.analyze(cgImage: img2, cols: 5, rows: 3)
        XCTAssertTrue(grid2?.hasReelMotion ?? false)
        XCTAssertGreaterThan(grid2?.motionDelta ?? 0, 0.08)
    }

    func testVisionOcrAnalyzerDownsamplesCGImageAndReturnsSummary() async throws {
        let largeImg = makeSyntheticReelImage(width: 1200, height: 800, shiftColors: false)
        let visionAnalyzer = VisionOcrAnalyzer(maxDimension: 480)
        let summary = try await visionAnalyzer.analyzeCGImage(largeImg)
        XCTAssertLessThanOrEqual(summary.width, 480)
        XCTAssertLessThanOrEqual(summary.height, 480)
        XCTAssertNotNil(summary.cgImage)
    }

    private func makeSyntheticReelImage(width: Int, height: Int, shiftColors: Bool) -> CGImage {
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

        ctx.setFillColor(CGColor(red: 0.08, green: 0.08, blue: 0.12, alpha: 1.0))
        ctx.fill(CGRect(x: 0, y: 0, width: width, height: height))

        let cropX = Double(width) * 0.08
        let cropY = Double(height) * 0.18
        let cropW = Double(width) * 0.84
        let cropH = Double(height) * 0.57
        let cellW = cropW / 5.0
        let cellH = cropH / 3.0

        let palette: [(Double, Double, Double)] = [
            (0.95, 0.82, 0.10), // IMG-Vàng
            (0.92, 0.18, 0.18), // IMG-Đỏ
            (0.15, 0.80, 0.30), // IMG-XanhLá
            (0.18, 0.48, 0.95), // IMG-XanhDương
            (0.68, 0.25, 0.90)  // IMG-Tím
        ]

        for r in 0..<3 {
            for c in 0..<5 {
                let colorIdx = (c + (shiftColors ? 2 : 0)) % palette.count
                let rgb = palette[colorIdx]
                ctx.setFillColor(CGColor(red: rgb.0, green: rgb.1, blue: rgb.2, alpha: 1.0))
                // CGContext origin is bottom-left; top-cropped CGImage maps cleanly since palette repeats across rows
                let rect = CGRect(
                    x: cropX + Double(c) * cellW + 2,
                    y: cropY + Double(r) * cellH + 2,
                    width: cellW - 4,
                    height: cellH - 4
                )
                ctx.fill(rect)
            }
        }
        return ctx.makeImage()!
    }
    #endif

    func testStandaloneOcrExtractorCovers13GamesAutoDiscoveryAndPreservesActiveGame() throws {
        XCTAssertGreaterThanOrEqual(StandaloneGameProfile.knownProfiles.count, 13)
        XCTAssertEqual(StandaloneOcrExtractor.parseFlexibleNumber("14.13") ?? 0, 14.13, accuracy: 0.001)
        XCTAssertEqual(StandaloneOcrExtractor.parseFlexibleNumber("1,000") ?? 0, 1000.0, accuracy: 0.001)
        XCTAssertEqual(StandaloneOcrExtractor.parseFlexibleNumber("1.000đ") ?? 0, 1000.0, accuracy: 0.001)
        XCTAssertEqual(StandaloneOcrExtractor.parseFlexibleNumber("10,000.50") ?? 0, 10000.50, accuracy: 0.001)
        XCTAssertEqual(StandaloneOcrExtractor.parseFlexibleNumber("10k") ?? 0, 10000.0, accuracy: 0.001)
        XCTAssertEqual(StandaloneOcrExtractor.parseFlexibleNumber("2.5K") ?? 0, 2500.0, accuracy: 0.001)

        // Auto-discover unlisted slot title from top header OCR lines (y < 25%) while ignoring browser/time/HUD strings
        let customDetected = StandaloneOcrExtractor.detectGame(
            ocrLines: [
                OcrLinePayload(text: "15:42", x: 20, y: 20, width: 80, height: 30),
                OcrLinePayload(text: "Safari", x: 120, y: 20, width: 90, height: 30),
                OcrLinePayload(text: "Dragon Legend Mega", x: 180, y: 120, width: 420, height: 50),
                OcrLinePayload(text: "Số dư: 50.000đ", x: 40, y: 1800, width: 250, height: 40)
            ],
            imageHeight: 2000
        )
        XCTAssertEqual(customDetected.gameId, "auto-dragon-legend-mega")
        XCTAssertEqual(customDetected.gameName, "Dragon Legend Mega")

        let extractor = StandaloneOcrExtractor(settleFramesRequired: 1)

        // Frame 1: Title present ("Đường Mạt Chược 2")
        let idle = extractor.process(ocrLines: [
            OcrLinePayload(text: "Đường Mạt Chược 2", x: 20, y: 80, width: 300, height: 40),
            OcrLinePayload(text: "Số dư: 100.000đ", x: 20, y: 1800, width: 250, height: 40),
            OcrLinePayload(text: "Cược: 2.000đ", x: 350, y: 1800, width: 200, height: 40)
        ])
        XCTAssertEqual(idle.game.gameId, "PG-MahjongWays2")
        XCTAssertFalse(idle.game.hasBuyFeature)
        XCTAssertNil(idle.emittedSpin)

        // Frame 2: Intermediate spinning frame OMITS title banner -> active game and balance MUST stay preserved!
        let spinning = extractor.process(ocrLines: [
            OcrLinePayload(text: "Số dư: 98.000đ", x: 20, y: 1800, width: 250, height: 40),
            OcrLinePayload(text: "Cược: 2.000đ", x: 350, y: 1800, width: 200, height: 40)
        ])
        XCTAssertEqual(spinning.game.gameId, "PG-MahjongWays2")
        XCTAssertEqual(spinning.state, .spinning)
        XCTAssertNil(spinning.emittedSpin)

        // Frame 3: Landed win + Scatter + synthetic CGImage symbols (still omitting title banner)
        #if canImport(CoreGraphics)
        let reelImg = makeSyntheticReelImage(width: 500, height: 600, shiftColors: false)
        let settled = extractor.process(
            ocrLines: [
                OcrLinePayload(text: "Số dư: 104.000đ", x: 20, y: 1800, width: 250, height: 40),
                OcrLinePayload(text: "Cược: 2.000đ", x: 350, y: 1800, width: 200, height: 40),
                OcrLinePayload(text: "Thắng: 6.000đ", x: 600, y: 1800, width: 200, height: 40),
                OcrLinePayload(text: "Scatter 1", x: 300, y: 800, width: 150, height: 40)
            ],
            cgImage: reelImg
        )
        XCTAssertGreaterThan(settled.emittedSpin?.symbolsDetected["IMG-Vàng"] ?? 0, 0)
        #else
        let settled = extractor.process(ocrLines: [
            OcrLinePayload(text: "Số dư: 104.000đ", x: 20, y: 1800, width: 250, height: 40),
            OcrLinePayload(text: "Cược: 2.000đ", x: 350, y: 1800, width: 200, height: 40),
            OcrLinePayload(text: "Thắng: 6.000đ", x: 600, y: 1800, width: 200, height: 40),
            OcrLinePayload(text: "Scatter 1", x: 300, y: 800, width: 150, height: 40)
        ])
        #endif

        XCTAssertEqual(settled.game.gameId, "PG-MahjongWays2")
        XCTAssertEqual(settled.state, .resultReady)
        XCTAssertNotNil(settled.emittedSpin)
        XCTAssertEqual(settled.emittedSpin?.betAmount ?? 0, 2000, accuracy: 0.01)
        XCTAssertEqual(settled.emittedSpin?.winAmount ?? 0, 6000, accuracy: 0.01)
        XCTAssertEqual(settled.emittedSpin?.scatterCount, 1)
        XCTAssertEqual(settled.emittedSpin?.symbolsDetected["Scatter"], 1)
        XCTAssertEqual(settled.emittedSpin?.hasBuyFeature, false)
    }

    func testLobbyPromoOcrTextStaysIdleAndDoesNotCreateFakeGame() throws {
        let extractor = StandaloneOcrExtractor(settleFramesRequired: 1)

        let promoLines1 = [
            OcrLinePayload(text: "SHBET Trang Chủ", x: 30, y: 40, width: 260, height: 40),
            OcrLinePayload(text: "Tân Thủ Khởi Động", x: 60, y: 120, width: 320, height: 48),
            OcrLinePayload(text: "TÂN THỦ KHÚI ĐỘNG", x: 60, y: 180, width: 320, height: 48),
            OcrLinePayload(text: "Lì Xì 1000 Tỷ - Hồng Bao May Mắn", x: 40, y: 240, width: 420, height: 44),
            OcrLinePayload(text: "Khuyến Mãi Hội Viên", x: 80, y: 300, width: 300, height: 40)
        ]

        #if canImport(CoreGraphics)
        let imgA = makeSyntheticReelImage(width: 500, height: 600, shiftColors: false)
        let imgB = makeSyntheticReelImage(width: 500, height: 600, shiftColors: true)
        let res1 = extractor.process(ocrLines: promoLines1, cgImage: imgA, imageWidth: 500, imageHeight: 600)
        let res2 = extractor.process(ocrLines: promoLines1, cgImage: imgB, imageWidth: 500, imageHeight: 600)
        #else
        let res1 = extractor.process(ocrLines: promoLines1, imageWidth: 500, imageHeight: 600)
        let res2 = extractor.process(ocrLines: promoLines1, imageWidth: 500, imageHeight: 600)
        #endif

        XCTAssertEqual(res1.game.gameId, "universal-slot")
        XCTAssertEqual(res1.game.gameName, "Nổ Hũ (Tự động)")
        XCTAssertEqual(res1.state, .idle)
        XCTAssertNil(res1.emittedSpin)
        XCTAssertEqual(res2.game.gameId, "universal-slot")
        XCTAssertEqual(res2.state, .idle)
        XCTAssertNil(res2.emittedSpin)
    }

    #if canImport(CoreGraphics)
    func testUniversalAnySlot10SpinEndToEndWithVisualMotionFallback() throws {
        let extractor = StandaloneOcrExtractor(settleFramesRequired: 2)
        let engine = StandaloneAnalysisEngine()

        let imgBase = makeSyntheticReelImage(width: 500, height: 600, shiftColors: false)
        let imgSpin = makeSyntheticReelImage(width: 500, height: 600, shiftColors: true)

        // Baseline still frame on an unlisted generic slot (no game title at all, only short HUD cues)
        _ = extractor.process(
            ocrLines: [
                OcrLinePayload(text: "Dư: 100k", x: 30, y: 1800, width: 200, height: 40),
                OcrLinePayload(text: "Mức cược: 2k", x: 260, y: 1800, width: 200, height: 40)
            ],
            cgImage: imgBase
        )

        var emittedCount = 0
        var lastSnapshot: AnalysisSnapshot?
        var balance = 100000.0

        for spinIdx in 1...10 {
            let isWin = (spinIdx % 3 == 0)
            let winAmount = isWin ? 6000.0 : 0.0
            let nextBalance = balance - 2000.0 + winAmount

            // 1) Visual reel motion triggers SPINNING even without explicit "Spinning" OCR text
            let spinning = extractor.process(
                ocrLines: [
                    OcrLinePayload(text: "Mức cược: 2k", x: 260, y: 1800, width: 200, height: 40)
                ],
                cgImage: imgSpin,
                timestamp: Double(1000 + spinIdx * 10)
            )
            XCTAssertEqual(spinning.state, .spinning)

            // 2) Settle frames emit SpinObservation once reels stop moving
            let settleLines = [
                OcrLinePayload(text: "Dư: \(Int(nextBalance))", x: 30, y: 1800, width: 220, height: 40),
                OcrLinePayload(text: "Mức cược: 2k", x: 260, y: 1800, width: 200, height: 40),
                OcrLinePayload(text: isWin ? "Tổng thắng: 6.000đ" : "Nổ hũ 0", x: 500, y: 1800, width: 220, height: 40)
            ]
            let settle1 = extractor.process(ocrLines: settleLines, cgImage: imgBase, timestamp: Double(1001 + spinIdx * 10))
            let settle2 = extractor.process(ocrLines: settleLines, cgImage: imgBase, timestamp: Double(1002 + spinIdx * 10))

            for candidate in [settle1, settle2] {
                if let record = candidate.emittedSpin {
                    emittedCount += 1
                    XCTAssertEqual(record.gameId, "universal-slot")
                    XCTAssertGreaterThan(record.symbolsDetected["IMG-Vàng"] ?? 0, 0)
                    lastSnapshot = engine.ingestSpin(record)
                }
            }
            balance = nextBalance
        }

        XCTAssertEqual(emittedCount, 10)
        XCTAssertEqual(lastSnapshot?.session?.resolvedSpinCount, 10)
        XCTAssertEqual(lastSnapshot?.resolvedSimpleDecision?.buyBonusDecision, "CHƯA ĐỦ DỮ LIỆU MUA HŨ")
        XCTAssertGreaterThan(lastSnapshot?.perSymbolStats?.count ?? 0, 0)
        XCTAssertEqual(lastSnapshot?.spinHistory?.count, 10)
        XCTAssertNotNil(lastSnapshot?.nextSpinForecast?.estimatedWinProbPct)
    }
    #endif

    func testStandaloneAnalysisEngineComputesPerSymbolStatsSpinHistoryAndNextSpinForecast() throws {
        let engine = StandaloneAnalysisEngine()

        let spin1 = StandaloneSpinRecord(
            gameId: "PG-FortuneTiger",
            gameName: "Fortune Tiger",
            provider: "PG Soft",
            spinIndex: 1,
            timestamp: 1000,
            betAmount: 2000,
            winAmount: 6000,
            balanceBefore: 100000,
            balanceAfter: 104000,
            scatterCount: 0,
            freeSpinCount: 0,
            buyFeatureCost: 0,
            isBuyFeature: false,
            hasBuyFeature: false,
            theoreticalRtp: 0.9681,
            symbolsDetected: ["IMG-Vàng": 4, "IMG-Đỏ": 2],
            symbolColors: ["IMG-Vàng": "#FACC15", "IMG-Đỏ": "#EF4444"]
        )
        _ = engine.ingestSpin(spin1)

        let spin2 = StandaloneSpinRecord(
            gameId: "PG-FortuneTiger",
            gameName: "Fortune Tiger",
            provider: "PG Soft",
            spinIndex: 2,
            timestamp: 1005,
            betAmount: 2000,
            winAmount: 0,
            balanceBefore: 104000,
            balanceAfter: 102000,
            scatterCount: 1,
            freeSpinCount: 0,
            buyFeatureCost: 0,
            isBuyFeature: false,
            hasBuyFeature: false,
            theoreticalRtp: 0.9681,
            symbolsDetected: ["IMG-Đỏ": 3, "Scatter": 1],
            symbolColors: ["IMG-Đỏ": "#EF4444", "Scatter": "#FACC15"]
        )
        let snap = engine.ingestSpin(spin2)

        // Verify Session header fields
        XCTAssertEqual(snap.session?.gameName, "Fortune Tiger")
        XCTAssertEqual(snap.session?.currentBankroll ?? 0, 102000, accuracy: 0.01)
        XCTAssertEqual(snap.session?.currentBet ?? 0, 2000, accuracy: 0.01)

        // Verify Per-Symbol Win Stats
        let goldStat = snap.perSymbolStats?.first(where: { $0.symbol == "IMG-Vàng" })
        let redStat = snap.perSymbolStats?.first(where: { $0.symbol == "IMG-Đỏ" })
        XCTAssertEqual(goldStat?.appearances, 4)
        XCTAssertEqual(goldStat?.winRateWhenPresentPct ?? 0, 100.0, accuracy: 0.01)
        XCTAssertEqual(goldStat?.avgWinWhenPresent ?? 0, 6000, accuracy: 0.01)
        XCTAssertEqual(goldStat?.colorHex, "#FACC15")
        XCTAssertEqual(redStat?.appearances, 5)
        XCTAssertEqual(redStat?.winRateWhenPresentPct ?? 0, 50.0, accuracy: 0.01)
        XCTAssertEqual(redStat?.avgWinWhenPresent ?? 0, 3000, accuracy: 0.01)

        // Verify Spin History (newest first)
        XCTAssertEqual(snap.spinHistory?.count, 2)
        XCTAssertEqual(snap.spinHistory?[0].spinIndex, 2)
        XCTAssertEqual(snap.spinHistory?[0].outcomeLabel, "KHÔNG ĂN")
        XCTAssertEqual(snap.spinHistory?[0].netAmount ?? 0, -2000, accuracy: 0.01)
        XCTAssertEqual(snap.spinHistory?[1].spinIndex, 1)
        XCTAssertEqual(snap.spinHistory?[1].outcomeLabel, "ĂN")
        XCTAssertEqual(snap.spinHistory?[1].netAmount ?? 0, 4000, accuracy: 0.01)

        // Verify Beta-smoothed Next-Spin Forecast: Beta(1,3) + 1 win / 2 spins -> (1+1)/(2+4) = 33.33%
        XCTAssertEqual(snap.nextSpinForecast?.estimatedWinProbPct ?? 0, 33.33, accuracy: 0.1)
        // Beta(1,11) + 1 scatter / 2 spins -> (1+1)/(2+12) = 14.29%
        XCTAssertEqual(snap.nextSpinForecast?.estimatedScatterProbPct ?? 0, 14.29, accuracy: 0.1)
        XCTAssertNotNil(snap.nextSpinForecast?.calibrationBrierScore)
        XCTAssertTrue(snap.nextSpinForecast?.uncertaintyNote?.contains("RNG độc lập") == true)
    }

    func testStandaloneAnalysisEngineEnforcesGameIsolationBuyDecisionAndStopLoss() throws {
        XCTAssertEqual(AppGroupStore.loadAnalysisMode(), .standalone)

        let engine = StandaloneAnalysisEngine()

        let mjSpin = StandaloneSpinRecord(
            gameId: "PG-MahjongWays2",
            gameName: "Đường Mạt Chược 2",
            provider: "PG Soft",
            spinIndex: 1,
            timestamp: 1000,
            betAmount: 2000,
            winAmount: 0,
            balanceBefore: 200000,
            balanceAfter: 198000,
            scatterCount: 0,
            freeSpinCount: 0,
            buyFeatureCost: 0,
            isBuyFeature: false,
            hasBuyFeature: false,
            theoreticalRtp: 0.9695
        )
        let mjSnap = engine.ingestSpin(mjSpin)
        XCTAssertEqual(mjSnap.resolvedSimpleDecision?.buyBonusDecision, "GAME KHÔNG CÓ MUA HŨ")
        XCTAssertEqual(mjSnap.resolvedSimpleDecision?.maxSafeBuyPrice, 0)

        var gatesSnap: AnalysisSnapshot?
        var bal = 200000.0
        for i in 1...30 {
            let nextBal = bal - 2000.0
            let spin = StandaloneSpinRecord(
                gameId: "PP-Gates",
                gameName: "Gates of Olympus",
                provider: "Pragmatic Play",
                spinIndex: i,
                timestamp: Double(2000 + i),
                betAmount: 2000,
                winAmount: 0,
                balanceBefore: bal,
                balanceAfter: nextBal,
                scatterCount: 0,
                freeSpinCount: 0,
                buyFeatureCost: 0,
                isBuyFeature: false,
                hasBuyFeature: true,
                theoreticalRtp: 0.9650
            )
            bal = nextBal
            gatesSnap = engine.ingestSpin(spin)
        }

        XCTAssertEqual(engine.state(for: "PG-MahjongWays2")?.spins.count, 1)
        XCTAssertEqual(engine.state(for: "PP-Gates")?.spins.count, 30)
        XCTAssertEqual(engine.state(for: "PP-Gates")?.evaluatedPredictions, 30)

        XCTAssertEqual(gatesSnap?.scatterBonus?.spinsSinceLastScatter, 30)
        XCTAssertEqual(gatesSnap?.scatterBonus?.hasStatisticalEvidence, false)
        XCTAssertTrue(gatesSnap?.scatterBonus?.resolvedVerdict.contains("không làm tăng xác suất") == true)
        XCTAssertEqual(gatesSnap?.resolvedSimpleDecision?.buyBonusDecision, "KHÔNG NÊN MUA HŨ")
        XCTAssertEqual(gatesSnap?.resolvedSimpleDecision?.betAction, "GIẢM TIỀN")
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
