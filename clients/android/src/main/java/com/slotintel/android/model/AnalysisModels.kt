package com.slotintel.android.model

enum class RecommendationStatus(val label: String) {
    BET_BANKER("ĐẶT NHÀ CÁI (BANKER)"),
    BET_PLAYER("ĐẶT NHÀ CON (PLAYER)"),
    PAUSE_OBSERVE("TẠM DỪNG / QUAN SÁT"),
    STOP_SESSION("DỪNG PHIÊN");

    companion object {
        fun fromLabel(raw: String?): RecommendationStatus {
            if (raw.isNullOrBlank()) return PAUSE_OBSERVE
            entries.firstOrNull { it.label == raw }?.let { return it }
            val upper = raw.uppercase()
            return when {
                upper.contains("DỪNG") -> STOP_SESSION
                upper.contains("NHÀ CÁI") || upper.contains("BANKER") -> BET_BANKER
                upper.contains("NHÀ CON") || upper.contains("PLAYER") -> BET_PLAYER
                else -> PAUSE_OBSERVE
            }
        }
    }
}

data class VisionFrameRequest(
    val sessionId: String? = null,
    val platform: String = "android",
    val format: String = "png",
    val width: Int,
    val height: Int,
    val frameBase64: String,
    val windowTitle: String? = "Android MediaProjection",
    val timestamp: String
)

data class DetectedTableInfo(
    val tableId: String? = null,
    val tableName: String? = null,
    val provider: String? = null,
    val confidence: Double? = null
)

data class SessionInfo(
    val sessionId: String? = null,
    val tableId: String? = null,
    val tableName: String? = null,
    val shoeId: String? = null,
    val totalHands: Int = 0,
    val currentBankroll: Double? = null,
    val currentBet: Double? = null
)

data class SafeBetRange(
    val min: Double? = null,
    val max: Double? = null
)

data class SimpleDecisionInfo(
    val betSide: String? = null,
    val betAction: String = "ĐẶT NHÀ CÁI (B)",
    val recommendedBetAmount: Double? = null,
    val safeBetRange: SafeBetRange? = null,
    val evSummary: String = "EV: B -1.06% | P -1.24% | Tránh Hòa (-14.36%)",
    val plainReason: String = ""
)

data class RecommendationInfo(
    val predictionId: String? = null,
    val status: RecommendationStatus = RecommendationStatus.PAUSE_OBSERVE,
    val currentBet: Double? = null,
    val suggestedBet: Double? = null,
    val reason: String = "",
    val confidence: Double? = null,
    val expectedRisk: String = "",
    val dataAdequacy: String = "Chưa đủ mẫu"
)

data class RoadmapInfo(
    val bankerCount: Int = 0,
    val playerCount: Int = 0,
    val tieCount: Int = 0,
    val totalHands: Int = 0,
    val currentStreakSide: String? = null,
    val currentStreakLength: Int = 0,
    val bigEyeBoy: List<String> = emptyList(),
    val smallRoad: List<String> = emptyList(),
    val cockroachPig: List<String> = emptyList(),
    val patternNote: String = "Bẻ cầu hay theo bệt chỉ mô tả quá khứ — không đảm bảo trúng ván sau."
)

data class EvComparisonInfo(
    val bankerEvPct: Double = -1.06,
    val playerEvPct: Double = -1.24,
    val tieEvPct: Double = -14.36,
    val tieWarning: String = "Cảnh báo: Cửa Hòa có lợi thế nhà cái -14.36% — nên tránh."
)

data class NextHandForecastInfo(
    val bankerProbPct: Double = 45.86,
    val playerProbPct: Double = 44.62,
    val tieProbPct: Double = 9.52,
    val cardCountingActive: Boolean = false,
    val calibrationBrierScore: Double? = null,
    val uncertaintyNote: String = "Phân phối chuẩn 8 bộ bài. Không gấp thếp Martingale."
)

data class RiskInfo(
    val warning: String = "Theo dõi ngân sách an toàn (≤2% vốn/ván)",
    val stopLossTriggered: Boolean = false,
    val drawdownPercent: Double? = null
)

data class AnalysisSnapshot(
    val session: SessionInfo? = null,
    val simpleDecision: SimpleDecisionInfo = SimpleDecisionInfo(),
    val recommendation: RecommendationInfo = RecommendationInfo(),
    val roadmap: RoadmapInfo = RoadmapInfo(),
    val evComparison: EvComparisonInfo = EvComparisonInfo(),
    val nextHandForecast: NextHandForecastInfo = NextHandForecastInfo(),
    val risk: RiskInfo = RiskInfo()
)

data class VisionFrameResponse(
    val ok: Boolean,
    val state: String? = null,
    val sessionId: String? = null,
    val table: DetectedTableInfo? = null,
    val analysis: AnalysisSnapshot? = null
)

/**
 * Pure deterministic frame rate limiter for MediaProjection ImageReader callbacks.
 */
class FrameRateLimiter(
    targetFps: Double = 1.5,
    private val clockMs: () -> Long = { System.currentTimeMillis() }
) {
    private val clampedFps = targetFps.coerceIn(0.2, 5.0)
    private val minIntervalMs = (1000.0 / clampedFps).toLong()
    private var lastEmitMs: Long = Long.MIN_VALUE

    @Synchronized
    fun shouldEmit(): Boolean {
        val now = clockMs()
        if (lastEmitMs == Long.MIN_VALUE || (now - lastEmitMs) >= minIntervalMs) {
            lastEmitMs = now
            return true
        }
        return false
    }

    @Synchronized
    fun reset() {
        lastEmitMs = Long.MIN_VALUE
    }
}
