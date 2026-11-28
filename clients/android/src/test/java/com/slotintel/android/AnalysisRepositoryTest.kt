package com.slotintel.android.data

import com.slotintel.android.model.FrameRateLimiter
import com.slotintel.android.model.RecommendationStatus
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertTrue
import org.junit.Test

class AnalysisRepositoryTest {

    @Test
    fun parseAnalysisSnapshot_decodesAllFourBaccaratRecommendationStatuses() {
        RecommendationStatus.entries.forEach { expected ->
            val json = """
                {
                  "ok": true,
                  "session": {
                    "sessionId": "and-bac-1",
                    "tableId": "baccarat-c07",
                    "tableName": "Baccarat C07",
                    "totalHands": 43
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
                    "predictionId": "pred-43",
                    "status": "${expected.label}",
                    "currentBet": 2000,
                    "suggestedBet": 2000,
                    "reason": "Quản trị rủi ro Baccarat",
                    "confidence": 0.74
                  },
                  "roadmap": {
                    "bankerCount": 21,
                    "playerCount": 17,
                    "tieCount": 5,
                    "totalHands": 43,
                    "currentStreakSide": "B",
                    "currentStreakLength": 2,
                    "bigEyeBoy": ["R", "B"]
                  },
                  "nextHandForecast": {
                    "bankerProbPct": 45.86,
                    "playerProbPct": 44.62,
                    "tieProbPct": 9.52,
                    "cardCountingActive": false
                  },
                  "risk": {
                    "warning": "Drawdown 8% — không Martingale",
                    "stopLossTriggered": false
                  }
                }
            """.trimIndent()

            val snapshot = AnalysisRepository.parseAnalysisSnapshot(json)
            assertEquals(expected, snapshot.recommendation.status)
            assertEquals("Baccarat C07", snapshot.session?.tableName)
            assertEquals(43, snapshot.session?.totalHands)
            assertEquals(21, snapshot.roadmap.bankerCount)
            assertEquals(45.86, snapshot.nextHandForecast.bankerProbPct, 0.01)
            assertEquals("ĐẶT NHÀ CÁI (B)", snapshot.simpleDecision.betAction)
        }
    }

    @Test
    fun parseAnalysisSnapshot_handlesLiveServerPresenterObjectPayload() {
        val presenterJson = """
            {
              "ok": true,
              "session": { "sessionId": "and-live-1", "tableId": "baccarat-c07", "tableName": "Baccarat C07", "totalHands": 44 },
              "simpleDecision": {
                "betSide": "P",
                "betAction": "ĐẶT NHÀ CON (P)",
                "recommendedBetAmount": 1000,
                "safeBetRange": { "min": 1000, "max": 4000 },
                "evSummary": "EV: B -1.46% | P -1.24% | Tránh Hòa (-14.36%)"
              },
              "recommendation": {
                "predictionId": "pred-44",
                "status": "ĐẶT NHÀ CON (PLAYER)",
                "currentBet": 2000,
                "suggestedBet": 1000,
                "expectedRisk": { "riskLevel": "HIGH" },
                "expectedRiskSummary": "Mức HIGH • Giới hạn ≤2% vốn",
                "dataAdequacy": { "level": "MODERATE", "label": "Ổn định" },
                "confidence": 0.71,
                "timestamp": 1795765000123
              },
              "roadmap": {
                "bankerCount": 21,
                "playerCount": 18,
                "tieCount": 5,
                "totalHands": 44,
                "bigEyeBoy": ["R"],
                "smallRoad": ["B"],
                "cockroachPig": ["R"]
              },
              "riskManagement": {
                "riskLevel": "HIGH",
                "shouldStopSession": true,
                "warnings": ["Drawdown vượt ngưỡng 25%"]
              }
            }
        """.trimIndent()

        val snapshot = AnalysisRepository.parseAnalysisSnapshot(presenterJson)
        assertEquals(RecommendationStatus.BET_PLAYER, snapshot.recommendation.status)
        assertEquals("Mức HIGH • Giới hạn ≤2% vốn", snapshot.recommendation.expectedRisk)
        assertEquals("Ổn định", snapshot.recommendation.dataAdequacy)
        assertEquals(44, snapshot.roadmap.totalHands)
        assertTrue(snapshot.risk.stopLossTriggered)
        assertEquals("Drawdown vượt ngưỡng 25%", snapshot.risk.warning)
    }

    @Test
    fun frameRateLimiter_enforcesIntervalBounds() {
        var nowMs = 1_000L
        val limiter = FrameRateLimiter(targetFps = 2.0) { nowMs }

        assertTrue(limiter.shouldEmit())
        nowMs += 200L
        assertFalse(limiter.shouldEmit())
        nowMs += 350L
        assertTrue(limiter.shouldEmit())
    }
}
