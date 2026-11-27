package com.slotintel.android.model

enum class RecommendationStatus(val label: String) {
    KEEP("GIỮ NGUYÊN"),
    REDUCE_BET("GIẢM CƯỢC"),
    CONSIDER_INCREASE("CÂN NHẮC TĂNG"),
    DO_NOT_BUY_BONUS("KHÔNG NÊN MUA BONUS"),
    STOP_SESSION("DỪNG PHIÊN");

    companion object {
        fun fromLabel(raw: String?): RecommendationStatus =
            entries.firstOrNull { it.label == raw } ?: KEEP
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

data class DetectedGameInfo(
    val gameId: String? = null,
    val gameName: String? = null,
    val provider: String? = null,
    val layout: String? = null,
    val confidence: Double? = null
)

data class SessionInfo(
    val sessionId: String? = null,
    val gameId: String? = null,
    val gameName: String? = null,
    val totalSpins: Int = 0
)

data class RecommendationInfo(
    val predictionId: String? = null,
    val status: RecommendationStatus = RecommendationStatus.KEEP,
    val currentBet: Double? = null,
    val suggestedBet: Double? = null,
    val reason: String = "",
    val confidence: Double? = null,
    val expectedRisk: String = "",
    val dataAdequacy: String = "Chưa đủ mẫu"
)

data class ScatterBonusInfo(
    val scatterCount: Int = 0,
    val spinsSinceLastScatter: Int = 0,
    val scattersPerSpin: Double? = null,
    val hypothesisVerdict: String = "Không có bằng chứng 'sắp nổ Scatter' — RNG độc lập."
)

data class RtpVolatilityInfo(
    val observedRtp: Double? = null,
    val theoreticalRtp: Double? = null,
    val sampleAdequacy: String = "Chưa đủ mẫu",
    val hitRate: Double? = null,
    val maxDrawdown: Double? = null
)

data class RiskInfo(
    val warning: String = "Theo dõi ngân sách an toàn",
    val stopLossTriggered: Boolean = false,
    val drawdownPercent: Double? = null
)

data class AnalysisSnapshot(
    val session: SessionInfo? = null,
    val recommendation: RecommendationInfo = RecommendationInfo(),
    val scatterBonus: ScatterBonusInfo = ScatterBonusInfo(),
    val rtpVolatility: RtpVolatilityInfo = RtpVolatilityInfo(),
    val risk: RiskInfo = RiskInfo()
)

data class VisionFrameResponse(
    val ok: Boolean,
    val state: String? = null,
    val sessionId: String? = null,
    val game: DetectedGameInfo? = null,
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
