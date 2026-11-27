package com.slotintel.android.data

import com.slotintel.android.model.FrameRateLimiter
import com.slotintel.android.model.RecommendationStatus
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertTrue
import org.junit.Test

class AnalysisRepositoryTest {

    @Test
    fun parseAnalysisSnapshot_decodesAllFiveVietnameseStatuses() {
        RecommendationStatus.entries.forEach { expected ->
            val json = """
                {
                  "ok": true,
                  "session": {
                    "sessionId": "and-sess-1",
                    "gameId": "PG-Mahjong",
                    "gameName": "Mahjong Ways 2",
                    "totalSpins": 55
                  },
                  "recommendation": {
                    "predictionId": "pred-55",
                    "status": "${expected.label}",
                    "currentBet": 5000,
                    "suggestedBet": 2500,
                    "reason": "Quản trị rủi ro",
                    "confidence": 0.74
                  },
                  "scatterBonus": {
                    "scatterCount": 6,
                    "spinsSinceLastScatter": 16,
                    "hypothesisVerdict": "RNG độc lập — chưa có bằng chứng sắp nổ"
                  },
                  "rtpVolatility": {
                    "observedRtp": 91.8,
                    "theoreticalRtp": 96.95,
                    "sampleAdequacy": "Trung bình"
                  },
                  "risk": {
                    "warning": "Drawdown 15%",
                    "stopLossTriggered": false
                  }
                }
            """.trimIndent()

            val snapshot = AnalysisRepository.parseAnalysisSnapshot(json)
            assertEquals(expected, snapshot.recommendation.status)
            assertEquals("Mahjong Ways 2", snapshot.session?.gameName)
            assertEquals(55, snapshot.session?.totalSpins)
            assertEquals(16, snapshot.scatterBonus.spinsSinceLastScatter)
            assertEquals(91.8, snapshot.rtpVolatility.observedRtp ?: 0.0, 0.001)
        }
    }

    @Test
    fun parseAnalysisSnapshot_handlesLiveServerPresenterObjectPayload() {
        val presenterJson = """
            {
              "ok": true,
              "session": { "sessionId": "and-live-1", "gameId": "PG-Mahjong", "gameName": "Mahjong Ways 2", "totalSpins": 40 },
              "recommendation": {
                "predictionId": "pred-40",
                "status": "GIẢM CƯỢC",
                "currentBet": 10000,
                "suggestedBet": 5000,
                "expectedRisk": { "riskLevel": "HIGH", "riskOfRuin": 0.35 },
                "expectedRiskSummary": "Mức HIGH • Nguy cơ cháy vốn: 35.0%",
                "dataAdequacy": { "level": "MODERATE", "label": "Trung bình" },
                "confidence": 0.71,
                "timestamp": 1795765000123
              },
              "scatterBonus": {
                "totalScatters": 5,
                "spinsSinceLastScatter": 17,
                "windowedFrequency": { "last20": { "count": 2, "rate": 0.1 } },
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
        """.trimIndent()

        val snapshot = AnalysisRepository.parseAnalysisSnapshot(presenterJson)
        assertEquals(RecommendationStatus.REDUCE_BET, snapshot.recommendation.status)
        assertEquals("Mức HIGH • Nguy cơ cháy vốn: 35.0%", snapshot.recommendation.expectedRisk)
        assertEquals("Trung bình", snapshot.recommendation.dataAdequacy)
        assertEquals(5, snapshot.scatterBonus.scatterCount)
        assertEquals("KHÔNG CÓ BẰNG CHỨNG", snapshot.scatterBonus.hypothesisVerdict)
        assertEquals(88.0, snapshot.rtpVolatility.observedRtp ?: 0.0, 0.001)
        assertEquals("Trung bình", snapshot.rtpVolatility.sampleAdequacy)
        assertTrue(snapshot.risk.stopLossTriggered)
        assertEquals("Drawdown vượt ngưỡng 25%", snapshot.risk.warning)
    }

    @Test
    fun frameRateLimiter_enforcesIntervalBounds() {
        var nowMs = 1_000L
        val limiter = FrameRateLimiter(targetFps = 2.0) { nowMs } // 500ms interval

        assertTrue(limiter.shouldEmit())
        nowMs += 200L
        assertFalse(limiter.shouldEmit())
        nowMs += 350L
        assertTrue(limiter.shouldEmit())
    }
}
