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
 * Read-only floating telemetry card using TYPE_APPLICATION_OVERLAY.
 * Configured with FLAG_NOT_FOCUSABLE | FLAG_NOT_TOUCHABLE so touches pass directly to the game.
 */
class GameOverlayService : Service() {

    companion object {
        const val EXTRA_SERVER_URL = "extra_server_url"
        const val EXTRA_SESSION_ID = "extra_session_id"
    }

    private val scope = CoroutineScope(SupervisorJob() + Dispatchers.Main.immediate)
    private var windowManager: WindowManager? = null
    private var overlayRoot: LinearLayout? = null

    private lateinit var gameTitleView: TextView
    private lateinit var statusBadgeView: TextView
    private lateinit var scatterView: TextView
    private lateinit var rtpView: TextView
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
            text = "SLOT INTEL • READ-ONLY"
            textSize = 10f
            setTextColor(Color.LTGRAY)
        }
        gameTitleView = TextView(this).apply {
            text = "Chưa nhận diện trò chơi"
            textSize = 13f
            setTextColor(Color.WHITE)
        }
        statusBadgeView = TextView(this).apply {
            text = RecommendationStatus.KEEP.label
            textSize = 14f
            gravity = Gravity.CENTER
            setPadding(12, 8, 12, 8)
            setTextColor(Color.WHITE)
            setBackgroundColor(Color.rgb(37, 99, 235))
        }
        scatterView = TextView(this).apply {
            text = "Scatter: 0 | Chuỗi chưa thấy: 0 vòng"
            textSize = 11f
            setTextColor(Color.YELLOW)
        }
        rtpView = TextView(this).apply {
            text = "RTP: -- | Mẫu: Chưa đủ"
            textSize = 11f
            setTextColor(Color.CYAN)
        }
        riskView = TextView(this).apply {
            text = "Rủi ro: Theo dõi ngân sách • RNG độc lập"
            textSize = 10.5f
            setTextColor(Color.rgb(253, 186, 116))
        }

        container.addView(header)
        container.addView(gameTitleView)
        container.addView(statusBadgeView)
        container.addView(scatterView)
        container.addView(rtpView)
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
        val gameName = snapshot.session?.gameName ?: "Chưa nhận diện"
        val spins = snapshot.session?.totalSpins ?: 0
        gameTitleView.text = "$gameName • $spins vòng"

        val status = snapshot.recommendation.status
        statusBadgeView.text = status.label
        statusBadgeView.setBackgroundColor(statusColor(status))

        scatterView.text = "Scatter: ${snapshot.scatterBonus.scatterCount} | Chưa thấy: ${snapshot.scatterBonus.spinsSinceLastScatter} vòng"
        val obsRtp = snapshot.rtpVolatility.observedRtp?.let { String.format("%.2f%%", it) } ?: "--"
        val theoRtp = snapshot.rtpVolatility.theoreticalRtp?.let { String.format("%.2f%%", it) } ?: "--"
        rtpView.text = "RTP: $obsRtp / $theoRtp • ${snapshot.rtpVolatility.sampleAdequacy}"
        riskView.text = "Rủi ro: ${snapshot.risk.warning}"
    }

    private fun statusColor(status: RecommendationStatus): Int = when (status) {
        RecommendationStatus.KEEP -> Color.rgb(37, 99, 235)
        RecommendationStatus.REDUCE_BET -> Color.rgb(217, 119, 6)
        RecommendationStatus.CONSIDER_INCREASE -> Color.rgb(22, 163, 74)
        RecommendationStatus.DO_NOT_BUY_BONUS -> Color.rgb(147, 51, 234)
        RecommendationStatus.STOP_SESSION -> Color.rgb(220, 38, 38)
    }

    override fun onDestroy() {
        overlayRoot?.let { windowManager?.removeView(it) }
        overlayRoot = null
        scope.cancel()
        super.onDestroy()
    }
}
