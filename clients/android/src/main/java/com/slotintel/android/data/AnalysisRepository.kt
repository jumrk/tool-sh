package com.slotintel.android.data

import com.slotintel.android.model.AnalysisSnapshot
import com.slotintel.android.model.DetectedGameInfo
import com.slotintel.android.model.RecommendationInfo
import com.slotintel.android.model.RecommendationStatus
import com.slotintel.android.model.RiskInfo
import com.slotintel.android.model.RtpVolatilityInfo
import com.slotintel.android.model.ScatterBonusInfo
import com.slotintel.android.model.SessionInfo
import com.slotintel.android.model.VisionFrameRequest
import com.slotintel.android.model.VisionFrameResponse
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.flow.MutableStateFlow
import kotlinx.coroutines.flow.StateFlow
import kotlinx.coroutines.flow.asStateFlow
import kotlinx.coroutines.isActive
import kotlinx.coroutines.withContext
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
            val gameObj = root.optJSONObject("game")
            val game = gameObj?.let {
                DetectedGameInfo(
                    gameId = it.optStringOrNull("gameId"),
                    gameName = it.optStringOrNull("gameName"),
                    provider = it.optStringOrNull("provider"),
                    layout = it.optStringOrNull("layout"),
                    confidence = if (it.has("confidence") && !it.isNull("confidence")) it.optDouble("confidence") else null
                )
            }
            val analysisObj = root.optJSONObject("analysis")
            val analysis = analysisObj?.let { parseAnalysisSnapshot(it.toString()) }

            return VisionFrameResponse(
                ok = root.optBoolean("ok", false),
                state = root.optStringOrNull("state"),
                sessionId = root.optStringOrNull("sessionId"),
                game = game,
                analysis = analysis
            )
        }

        fun parseAnalysisSnapshot(jsonString: String): AnalysisSnapshot {
            val root = JSONObject(jsonString)
            val target = root.optJSONObject("analysis") ?: root

            val sessionObj = target.optJSONObject("session") ?: root.optJSONObject("session")
            val session = sessionObj?.let {
                val spins = when {
                    it.has("totalSpins") -> it.optInt("totalSpins", 0)
                    it.has("spinCount") -> it.optInt("spinCount", 0)
                    else -> 0
                }
                SessionInfo(
                    sessionId = it.optStringOrNull("sessionId"),
                    gameId = it.optStringOrNull("gameId"),
                    gameName = it.optStringOrNull("gameName"),
                    totalSpins = spins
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

            val scatterObj = target.optJSONObject("scatterBonus") ?: root.optJSONObject("scatterBonus")
            val scatter = scatterObj?.let {
                val count = if (it.has("scatterCount") && !it.isNull("scatterCount")) {
                    it.optInt("scatterCount", 0)
                } else {
                    it.optInt("totalScatters", 0)
                }
                val verdict = it.optStringOrNull("hypothesisVerdict")
                    ?: it.optJSONObject("hypothesisTest")?.optStringOrNull("verdict")
                    ?: it.optJSONObject("scatterReadyHypothesis")?.optStringOrNull("verdict")
                    ?: it.optStringOrNull("verdict")
                    ?: "Không có bằng chứng 'sắp nổ Scatter' — RNG độc lập."
                ScatterBonusInfo(
                    scatterCount = count,
                    spinsSinceLastScatter = it.optInt("spinsSinceLastScatter", 0),
                    scattersPerSpin = it.optDoubleOrNull("scattersPerSpin"),
                    hypothesisVerdict = verdict
                )
            } ?: ScatterBonusInfo()

            val rtpObj = target.optJSONObject("rtpVolatility") ?: root.optJSONObject("rtpVolatility")
            val rtp = rtpObj?.let {
                val obsPct = it.optDoubleOrNull("observedRtpPct")
                    ?: it.optDoubleOrNull("observedRtp")?.let { v -> if (v <= 2.0) v * 100.0 else v }
                val theoPct = it.optDoubleOrNull("theoreticalRtpPct")
                    ?: it.optDoubleOrNull("theoreticalRtp")?.let { v -> if (v <= 2.0) v * 100.0 else v }
                val adequacy = it.optStringIfPrimitive("sampleAdequacy")
                    ?: it.optJSONObject("sampleAdequacy")?.let { sa -> sa.optStringOrNull("label") ?: sa.optStringOrNull("level") }
                    ?: "Chưa đủ mẫu"
                RtpVolatilityInfo(
                    observedRtp = obsPct,
                    theoreticalRtp = theoPct,
                    sampleAdequacy = adequacy,
                    hitRate = it.optDoubleOrNull("hitRate"),
                    maxDrawdown = it.optDoubleOrNull("maxDrawdown")
                )
            } ?: RtpVolatilityInfo()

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
                recommendation = recommendation,
                scatterBonus = scatter,
                rtpVolatility = rtp,
                risk = risk
            )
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
