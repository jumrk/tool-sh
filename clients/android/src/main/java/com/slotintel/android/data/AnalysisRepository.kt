package com.slotintel.android.data

import com.slotintel.android.model.AnalysisSnapshot
import com.slotintel.android.model.DetectedTableInfo
import com.slotintel.android.model.EvComparisonInfo
import com.slotintel.android.model.NextHandForecastInfo
import com.slotintel.android.model.RecommendationInfo
import com.slotintel.android.model.RecommendationStatus
import com.slotintel.android.model.RiskInfo
import com.slotintel.android.model.RoadmapInfo
import com.slotintel.android.model.SafeBetRange
import com.slotintel.android.model.SessionInfo
import com.slotintel.android.model.SimpleDecisionInfo
import com.slotintel.android.model.VisionFrameRequest
import com.slotintel.android.model.VisionFrameResponse
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.flow.MutableStateFlow
import kotlinx.coroutines.flow.StateFlow
import kotlinx.coroutines.flow.asStateFlow
import kotlinx.coroutines.isActive
import kotlinx.coroutines.withContext
import org.json.JSONArray
import org.json.JSONObject
import java.io.BufferedReader
import java.io.InputStreamReader
import java.net.HttpURLConnection
import java.net.URL

class AnalysisRepository(
    private val baseUrl: String = "http://127.0.0.1:3456"
) {
    private val _snapshot = MutableStateFlow(AnalysisSnapshot())
    val snapshot: StateFlow<AnalysisSnapshot> = _snapshot.asStateFlow()

    private val _lastError = MutableStateFlow<String?>(null)
    val lastError: StateFlow<String?> = _lastError.asStateFlow()

    suspend fun sendVisionFrame(request: VisionFrameRequest): VisionFrameResponse? = withContext(Dispatchers.IO) {
        val url = URL("${baseUrl.trimEnd('/')}/api/vision/frame")
        val conn = (url.openConnection() as HttpURLConnection).apply {
            requestMethod = "POST"
            connectTimeout = 5000
            readTimeout = 10000
            doOutput = true
            setRequestProperty("Content-Type", "application/json; charset=utf-8")
        }

        try {
            val body = JSONObject().apply {
                if (!request.sessionId.isNullOrBlank()) put("sessionId", request.sessionId)
                put("platform", request.platform)
                put("format", request.format)
                put("width", request.width)
                put("height", request.height)
                put("frameBase64", request.frameBase64)
                if (!request.windowTitle.isNullOrBlank()) put("windowTitle", request.windowTitle)
                put("timestamp", request.timestamp)
            }.toString()

            conn.outputStream.use { os ->
                os.write(body.toByteArray(Charsets.UTF_8))
            }

            if (conn.responseCode !in 200..299) {
                _lastError.value = "HTTP ${conn.responseCode} from /api/vision/frame"
                return@withContext null
            }

            val raw = conn.inputStream.bufferedReader(Charsets.UTF_8).use { it.readText() }
            val parsed = parseVisionFrameResponse(raw)
            parsed.analysis?.let { _snapshot.value = it }
            _lastError.value = null
            parsed
        } catch (ex: Exception) {
            _lastError.value = ex.message ?: "Network error"
            null
        } finally {
            conn.disconnect()
        }
    }

    suspend fun fetchSessionAnalysis(sessionId: String): AnalysisSnapshot? = withContext(Dispatchers.IO) {
        val url = URL("${baseUrl.trimEnd('/')}/api/sessions/$sessionId/analysis")
        val conn = (url.openConnection() as HttpURLConnection).apply {
            requestMethod = "GET"
            connectTimeout = 5000
            readTimeout = 10000
        }

        try {
            if (conn.responseCode !in 200..299) {
                return@withContext null
            }
            val raw = conn.inputStream.bufferedReader(Charsets.UTF_8).use { it.readText() }
            val parsed = parseAnalysisSnapshot(raw)
            _snapshot.value = parsed
            _lastError.value = null
            parsed
        } catch (ex: Exception) {
            _lastError.value = ex.message
            null
        } finally {
            conn.disconnect()
        }
    }

    suspend fun observeSseStream(sessionId: String?) = withContext(Dispatchers.IO) {
        val query = if (sessionId.isNullOrBlank()) "" else "?sessionId=$sessionId"
        val url = URL("${baseUrl.trimEnd('/')}/api/stream$query")
        val conn = (url.openConnection() as HttpURLConnection).apply {
            requestMethod = "GET"
            connectTimeout = 5000
            readTimeout = 0
            setRequestProperty("Accept", "text/event-stream")
        }

        try {
            if (conn.responseCode !in 200..299) {
                _lastError.value = "SSE HTTP ${conn.responseCode}"
                return@withContext
            }

            BufferedReader(InputStreamReader(conn.inputStream, Charsets.UTF_8)).use { reader ->
                val dataBuffer = StringBuilder()
                while (isActive) {
                    val line = reader.readLine() ?: break
                    if (line.isEmpty()) {
                        if (dataBuffer.isNotEmpty()) {
                            val payload = dataBuffer.toString().trim()
                            dataBuffer.clear()
                            runCatching { parseAnalysisSnapshot(payload) }
                                .onSuccess { _snapshot.value = it }
                        }
                    } else if (line.startsWith("data:")) {
                        dataBuffer.append(line.removePrefix("data:").trim()).append('\n')
                    }
                }
            }
        } catch (ex: Exception) {
            _lastError.value = ex.message
        } finally {
            conn.disconnect()
        }
    }

    companion object {
        fun parseVisionFrameResponse(jsonString: String): VisionFrameResponse {
            val root = JSONObject(jsonString)
            val tableObj = root.optJSONObject("table") ?: root.optJSONObject("game")
            val table = tableObj?.let {
                DetectedTableInfo(
                    tableId = it.optStringOrNull("tableId") ?: it.optStringOrNull("gameId"),
                    tableName = it.optStringOrNull("tableName") ?: it.optStringOrNull("gameName"),
                    provider = it.optStringOrNull("provider"),
                    confidence = if (it.has("confidence") && !it.isNull("confidence")) it.optDouble("confidence") else null
                )
            }
            val analysisObj = root.optJSONObject("analysis")
            val analysis = analysisObj?.let { parseAnalysisSnapshot(it.toString()) }

            return VisionFrameResponse(
                ok = root.optBoolean("ok", false),
                state = root.optStringOrNull("state"),
                sessionId = root.optStringOrNull("sessionId"),
                table = table,
                analysis = analysis
            )
        }

        fun parseAnalysisSnapshot(jsonString: String): AnalysisSnapshot {
            val root = JSONObject(jsonString)
            val target = root.optJSONObject("analysis") ?: root

            val sessionObj = target.optJSONObject("session") ?: root.optJSONObject("session")
            val session = sessionObj?.let {
                val hands = when {
                    it.has("totalHands") -> it.optInt("totalHands", 0)
                    it.has("handCount") -> it.optInt("handCount", 0)
                    it.has("totalSpins") -> it.optInt("totalSpins", 0)
                    else -> 0
                }
                SessionInfo(
                    sessionId = it.optStringOrNull("sessionId"),
                    tableId = it.optStringOrNull("tableId") ?: it.optStringOrNull("gameId"),
                    tableName = it.optStringOrNull("tableName") ?: it.optStringOrNull("gameName"),
                    shoeId = it.optStringOrNull("shoeId"),
                    totalHands = hands,
                    currentBankroll = it.optDoubleOrNull("currentBankroll"),
                    currentBet = it.optDoubleOrNull("currentBet")
                )
            }

            val recObj = target.optJSONObject("recommendation") ?: root.optJSONObject("recommendation")
            val recommendation = recObj?.let {
                val expectedRiskText = it.optStringOrNull("expectedRiskSummary")
                    ?: it.optStringIfPrimitive("expectedRisk")
                    ?: it.optJSONObject("expectedRisk")?.optStringOrNull("riskLevel")?.let { lvl -> "Mức rủi ro: $lvl" }
                    ?: ""
                val dataAdequacyText = it.optStringIfPrimitive("dataAdequacy")
                    ?: it.optJSONObject("dataAdequacy")?.let { da -> da.optStringOrNull("label") ?: da.optStringOrNull("level") }
                    ?: "Chưa đủ mẫu"
                RecommendationInfo(
                    predictionId = it.optStringOrNull("predictionId"),
                    status = RecommendationStatus.fromLabel(it.optStringOrNull("status")),
                    currentBet = it.optDoubleOrNull("currentBet"),
                    suggestedBet = it.optDoubleOrNull("suggestedBet"),
                    reason = it.optString("reason", ""),
                    confidence = it.optDoubleOrNull("confidence"),
                    expectedRisk = expectedRiskText,
                    dataAdequacy = dataAdequacyText
                )
            } ?: RecommendationInfo()

            val simpleObj = target.optJSONObject("simpleDecision")
                ?: root.optJSONObject("simpleDecision")
                ?: recObj?.optJSONObject("simpleDecision")
            val simpleDecision = simpleObj?.let {
                val rangeObj = it.optJSONObject("safeBetRange")
                SimpleDecisionInfo(
                    betSide = it.optStringOrNull("betSide"),
                    betAction = it.optStringOrNull("betAction") ?: recommendation.status.label,
                    recommendedBetAmount = it.optDoubleOrNull("recommendedBetAmount") ?: recommendation.suggestedBet,
                    safeBetRange = rangeObj?.let { r -> SafeBetRange(r.optDoubleOrNull("min"), r.optDoubleOrNull("max")) },
                    evSummary = it.optStringOrNull("evSummary") ?: "EV: B -1.06% | P -1.24% | Tránh Hòa (-14.36%)",
                    plainReason = it.optString("plainReason", recommendation.reason)
                )
            } ?: SimpleDecisionInfo(
                betAction = recommendation.status.label,
                recommendedBetAmount = recommendation.suggestedBet,
                plainReason = recommendation.reason
            )

            val roadObj = target.optJSONObject("roadmap") ?: root.optJSONObject("roadmap")
            val roadmap = roadObj?.let {
                val streakObj = it.optJSONObject("currentStreak")
                RoadmapInfo(
                    bankerCount = it.optInt("bankerCount", 0),
                    playerCount = it.optInt("playerCount", 0),
                    tieCount = it.optInt("tieCount", 0),
                    totalHands = it.optInt("totalHands", 0),
                    currentStreakSide = it.optStringOrNull("currentStreakSide") ?: streakObj?.optStringOrNull("side"),
                    currentStreakLength = if (it.has("currentStreakLength")) it.optInt("currentStreakLength", 0) else (streakObj?.optInt("length", 0) ?: 0),
                    bigEyeBoy = it.optSequenceList("bigEyeBoy"),
                    smallRoad = it.optSequenceList("smallRoad"),
                    cockroachPig = it.optSequenceList("cockroachPig"),
                    patternNote = it.optStringOrNull("patternNote")
                        ?: "Bẻ cầu hay theo bệt chỉ mô tả quá khứ — không đảm bảo trúng ván sau."
                )
            } ?: RoadmapInfo()

            val evObj = target.optJSONObject("evComparison") ?: root.optJSONObject("evComparison")
            val evComparison = evObj?.let {
                EvComparisonInfo(
                    bankerEvPct = it.optDouble("bankerEvPct", -1.06),
                    playerEvPct = it.optDouble("playerEvPct", -1.24),
                    tieEvPct = it.optDouble("tieEvPct", -14.36),
                    tieWarning = it.optStringOrNull("tieWarning")
                        ?: "Cảnh báo: Cửa Hòa có lợi thế nhà cái -14.36% — nên tránh."
                )
            } ?: EvComparisonInfo()

            val forecastObj = target.optJSONObject("nextHandForecast") ?: root.optJSONObject("nextHandForecast")
            val forecast = forecastObj?.let {
                NextHandForecastInfo(
                    bankerProbPct = it.optDouble("bankerProbPct", 45.86),
                    playerProbPct = it.optDouble("playerProbPct", 44.62),
                    tieProbPct = it.optDouble("tieProbPct", 9.52),
                    cardCountingActive = it.optBoolean("cardCountingActive", false),
                    calibrationBrierScore = it.optDoubleOrNull("calibrationBrierScore"),
                    uncertaintyNote = it.optStringOrNull("uncertaintyNote")
                        ?: "Phân phối chuẩn 8 bộ bài. Không gấp thếp Martingale."
                )
            } ?: NextHandForecastInfo()

            val riskObj = target.optJSONObject("risk")
                ?: target.optJSONObject("riskManagement")
                ?: root.optJSONObject("risk")
                ?: root.optJSONObject("riskManagement")
            val risk = riskObj?.let {
                val firstWarning = it.optJSONArray("warnings")?.takeIf { arr -> arr.length() > 0 }?.optString(0)
                val warningText = it.optStringOrNull("warning")
                    ?: firstWarning
                    ?: recommendation.expectedRisk.ifBlank { "Theo dõi ngân sách an toàn" }
                RiskInfo(
                    warning = warningText,
                    stopLossTriggered = it.optBoolean("stopLossTriggered", false) || it.optBoolean("shouldStopSession", false),
                    drawdownPercent = it.optDoubleOrNull("drawdownPercent")
                )
            } ?: RiskInfo()

            return AnalysisSnapshot(
                session = session,
                simpleDecision = simpleDecision,
                recommendation = recommendation,
                roadmap = roadmap,
                evComparison = evComparison,
                nextHandForecast = forecast,
                risk = risk
            )
        }

        private fun JSONObject.optSequenceList(key: String): List<String> {
            optJSONArray(key)?.let { return it.toStringList() }
            return optJSONObject(key)?.optJSONArray("sequence").toStringList()
        }

        private fun JSONArray?.toStringList(): List<String> {
            if (this == null) return emptyList()
            return (0 until length()).mapNotNull { idx -> optString(idx).takeIf { it.isNotEmpty() } }
        }

        private fun JSONObject.optStringOrNull(key: String): String? =
            if (has(key) && !isNull(key)) optString(key) else null

        private fun JSONObject.optStringIfPrimitive(key: String): String? {
            if (!has(key) || isNull(key)) return null
            val raw = opt(key)
            return if (raw is String) raw else null
        }

        private fun JSONObject.optDoubleOrNull(key: String): Double? =
            if (has(key) && !isNull(key)) optDouble(key) else null
    }
}
