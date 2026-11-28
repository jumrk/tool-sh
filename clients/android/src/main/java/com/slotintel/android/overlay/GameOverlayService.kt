package com.slotintel.android.overlay

import android.app.Service
import android.content.Intent
import android.graphics.Color
import android.graphics.PixelFormat
import android.graphics.drawable.GradientDrawable
import android.os.Build
import android.os.IBinder
import android.view.Gravity
import android.view.WindowManager
import android.widget.LinearLayout
import android.widget.TextView
import com.slotintel.android.data.AnalysisRepository
import com.slotintel.android.model.AnalysisSnapshot
import com.slotintel.android.model.RecommendationStatus
import kotlinx.coroutines.CoroutineScope
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.SupervisorJob
import kotlinx.coroutines.cancel
import kotlinx.coroutines.flow.collectLatest
import kotlinx.coroutines.launch

/**
 * Read-only floating Baccarat AI telemetry card using TYPE_APPLICATION_OVERLAY.
 * Configured with FLAG_NOT_FOCUSABLE | FLAG_NOT_TOUCHABLE so touches pass directly to the table.
 */
class GameOverlayService : Service() {

    companion object {
        const val EXTRA_SERVER_URL = "extra_server_url"
        const val EXTRA_SESSION_ID = "extra_session_id"
    }

    private val scope = CoroutineScope(SupervisorJob() + Dispatchers.Main.immediate)
    private var windowManager: WindowManager? = null
    private var overlayRoot: LinearLayout? = null

    private lateinit var tableTitleView: TextView
    private lateinit var statusBadgeView: TextView
    private lateinit var evView: TextView
    private lateinit var roadmapView: TextView
    private lateinit var forecastView: TextView
    private lateinit var riskView: TextView

    override fun onBind(intent: Intent?): IBinder? = null

    override fun onCreate() {
        super.onCreate()
        windowManager = getSystemService(WINDOW_SERVICE) as WindowManager
        createOverlayView()
    }

    override fun onStartCommand(intent: Intent?, flags: Int, startId: Int): Int {
        val serverUrl = intent?.getStringExtra(EXTRA_SERVER_URL) ?: "http://127.0.0.1:3456"
        val sessionId = intent?.getStringExtra(EXTRA_SESSION_ID)
        val repository = AnalysisRepository(serverUrl)

        scope.launch {
            launch { repository.observeSseStream(sessionId) }
            repository.snapshot.collectLatest { snap -> renderSnapshot(snap) }
        }
        return START_STICKY
    }

    private fun createOverlayView() {
        val container = LinearLayout(this).apply {
            orientation = LinearLayout.VERTICAL
            setPadding(24, 18, 24, 18)
            background = GradientDrawable().apply {
                setColor(Color.argb(225, 18, 22, 31))
                cornerRadius = 20f
                setStroke(2, Color.argb(180, 71, 85, 105))
            }
        }

        val header = TextView(this).apply {
            text = "SLOT INTEL • BACCARAT AI (READ-ONLY)"
            textSize = 10f
            setTextColor(Color.LTGRAY)
        }
        tableTitleView = TextView(this).apply {
            text = "Bàn Baccarat • 0 ván"
            textSize = 13f
            setTextColor(Color.WHITE)
        }
        statusBadgeView = TextView(this).apply {
            text = "ĐẶT NHÀ CÁI (B)"
            textSize = 14f
            gravity = Gravity.CENTER
            setPadding(12, 8, 12, 8)
            setTextColor(Color.WHITE)
            setBackgroundColor(Color.rgb(199, 46, 56))
        }
        evView = TextView(this).apply {
            text = "EV: B -1.06% | P -1.24% | Tránh Hòa (-14.36%)"
            textSize = 10.5f
            setTextColor(Color.rgb(251, 146, 60))
        }
        roadmapView = TextView(this).apply {
            text = "Bảng cầu: B 0 / P 0 / T 0"
            textSize = 11f
            setTextColor(Color.YELLOW)
        }
        forecastView = TextView(this).apply {
            text = "8 bộ bài: B 45.86% | P 44.62% | T 9.52%"
            textSize = 11f
            setTextColor(Color.CYAN)
        }
        riskView = TextView(this).apply {
            text = "Quản trị vốn: An toàn • Không Martingale"
            textSize = 10.5f
            setTextColor(Color.rgb(253, 186, 116))
        }

        container.addView(header)
        container.addView(tableTitleView)
        container.addView(statusBadgeView)
        container.addView(evView)
        container.addView(roadmapView)
        container.addView(forecastView)
        container.addView(riskView)

        val overlayType = if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
            WindowManager.LayoutParams.TYPE_APPLICATION_OVERLAY
        } else {
            @Suppress("DEPRECATION")
            WindowManager.LayoutParams.TYPE_PHONE
        }

        val params = WindowManager.LayoutParams(
            WindowManager.LayoutParams.WRAP_CONTENT,
            WindowManager.LayoutParams.WRAP_CONTENT,
            overlayType,
            WindowManager.LayoutParams.FLAG_NOT_FOCUSABLE or WindowManager.LayoutParams.FLAG_NOT_TOUCHABLE,
            PixelFormat.TRANSLUCENT
        ).apply {
            gravity = Gravity.TOP or Gravity.START
            x = 24
            y = 100
        }

        overlayRoot = container
        windowManager?.addView(container, params)
    }

    private fun renderSnapshot(snapshot: AnalysisSnapshot) {
        val tableName = snapshot.session?.tableName ?: "Chưa nhận diện bàn"
        val hands = snapshot.session?.totalHands ?: 0
        tableTitleView.text = "$tableName • $hands ván"

        val action = snapshot.simpleDecision.betAction
        val betAmt = snapshot.simpleDecision.recommendedBetAmount?.toInt() ?: 0
        statusBadgeView.text = if (betAmt > 0) "$action • ${betAmt}đ" else action
        statusBadgeView.setBackgroundColor(statusColor(snapshot.recommendation.status, action))

        evView.text = snapshot.simpleDecision.evSummary
        val r = snapshot.roadmap
        val streak = r.currentStreakSide?.let { " • Bệt ${it}x${r.currentStreakLength}" } ?: ""
        roadmapView.text = "Bảng cầu: B ${r.bankerCount} / P ${r.playerCount} / T ${r.tieCount}$streak"

        val f = snapshot.nextHandForecast
        forecastView.text = String.format("Xác suất: B %.2f%% | P %.2f%% | T %.2f%%", f.bankerProbPct, f.playerProbPct, f.tieProbPct)
        riskView.text = "Vốn: ${snapshot.risk.warning}"
    }

    private fun statusColor(status: RecommendationStatus, action: String): Int {
        val upper = action.uppercase()
        return when {
            upper.contains("DỪNG") || status == RecommendationStatus.STOP_SESSION -> Color.rgb(220, 38, 38)
            upper.contains("NHÀ CÁI") || upper.contains("(B)") || status == RecommendationStatus.BET_BANKER -> Color.rgb(199, 46, 56)
            upper.contains("NHÀ CON") || upper.contains("(P)") || status == RecommendationStatus.BET_PLAYER -> Color.rgb(37, 99, 235)
            else -> Color.rgb(217, 119, 6)
        }
    }

    override fun onDestroy() {
        overlayRoot?.let { windowManager?.removeView(it) }
        overlayRoot = null
        scope.cancel()
        super.onDestroy()
    }
}
