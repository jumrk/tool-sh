package com.slotintel.android.capture

import android.app.Activity
import android.app.Notification
import android.app.NotificationChannel
import android.app.NotificationManager
import android.app.Service
import android.content.Context
import android.content.Intent
import android.graphics.Bitmap
import android.graphics.PixelFormat
import android.hardware.display.DisplayManager
import android.hardware.display.VirtualDisplay
import android.media.Image
import android.media.ImageReader
import android.media.projection.MediaProjection
import android.media.projection.MediaProjectionManager
import android.os.Build
import android.os.Handler
import android.os.HandlerThread
import android.os.IBinder
import android.util.Base64
import com.slotintel.android.data.AnalysisRepository
import com.slotintel.android.model.FrameRateLimiter
import com.slotintel.android.model.VisionFrameRequest
import kotlinx.coroutines.CoroutineScope
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.SupervisorJob
import kotlinx.coroutines.cancel
import kotlinx.coroutines.launch
import java.io.ByteArrayOutputStream
import java.time.Instant

/**
 * Foreground MediaProjection screen observation service.
 * Strictly read-only: requires explicit OS user consent via MediaProjectionManager
 * and NEVER registers AccessibilityService or touch-injection APIs.
 */
class MediaProjectionCaptureService : Service() {

    companion object {
        const val ACTION_START = "com.slotintel.android.action.START_CAPTURE"
        const val ACTION_STOP = "com.slotintel.android.action.STOP_CAPTURE"
        const val EXTRA_RESULT_CODE = "extra_result_code"
        const val EXTRA_RESULT_DATA = "extra_result_data"
        const val EXTRA_SERVER_URL = "extra_server_url"
        const val EXTRA_SESSION_ID = "extra_session_id"
        private const val CHANNEL_ID = "slotintel_projection_channel"
        private const val NOTIFICATION_ID = 4101
    }

    private val serviceScope = CoroutineScope(SupervisorJob() + Dispatchers.IO)
    private val rateLimiter = FrameRateLimiter(targetFps = 1.5)

    private var mediaProjection: MediaProjection? = null
    private var virtualDisplay: VirtualDisplay? = null
    private var imageReader: ImageReader? = null
    private var captureThread: HandlerThread? = null
    private var repository: AnalysisRepository? = null
    private var activeSessionId: String? = null

    override fun onBind(intent: Intent?): IBinder? = null

    override fun onStartCommand(intent: Intent?, flags: Int, startId: Int): Int {
        if (intent?.action == ACTION_STOP) {
            stopSelf()
            return START_NOT_STICKY
        }

        ensureNotificationChannel()
        startForeground(NOTIFICATION_ID, buildNotification())

        val resultCode = intent?.getIntExtra(EXTRA_RESULT_CODE, Activity.RESULT_CANCELED) ?: Activity.RESULT_CANCELED
        @Suppress("DEPRECATION")
        val resultData = intent?.getParcelableExtra<Intent>(EXTRA_RESULT_DATA)
        val serverUrl = intent?.getStringExtra(EXTRA_SERVER_URL) ?: "http://127.0.0.1:3456"
        activeSessionId = intent?.getStringExtra(EXTRA_SESSION_ID)

        if (resultCode != Activity.RESULT_OK || resultData == null) {
            stopSelf()
            return START_NOT_STICKY
        }

        repository = AnalysisRepository(serverUrl)
        startProjection(resultCode, resultData)
        return START_STICKY
    }

    private fun startProjection(resultCode: Int, data: Intent) {
        val manager = getSystemService(Context.MEDIA_PROJECTION_SERVICE) as MediaProjectionManager
        mediaProjection = manager.getMediaProjection(resultCode, data)

        val metrics = resources.displayMetrics
        val width = (metrics.widthPixels / 2).coerceAtLeast(540)
        val height = (metrics.heightPixels / 2).coerceAtLeast(360)
        val density = metrics.densityDpi

        captureThread = HandlerThread("SlotIntelCapture").apply { start() }
        val handler = Handler(captureThread!!.looper)

        imageReader = ImageReader.newInstance(width, height, PixelFormat.RGBA_8888, 2).apply {
            setOnImageAvailableListener({ reader ->
                val image = reader.acquireLatestImage() ?: return@setOnImageAvailableListener
                try {
                    if (rateLimiter.shouldEmit()) {
                        val pngBytes = encodeImageToPng(image, width, height)
                        if (pngBytes.isNotEmpty()) {
                            val req = VisionFrameRequest(
                                sessionId = activeSessionId,
                                platform = "android",
                                format = "png",
                                width = width,
                                height = height,
                                frameBase64 = Base64.encodeToString(pngBytes, Base64.NO_WRAP),
                                windowTitle = "Android MediaProjection",
                                timestamp = Instant.now().toString()
                            )
                            serviceScope.launch {
                                val resp = repository?.sendVisionFrame(req)
                                if (!resp?.sessionId.isNullOrBlank()) {
                                    activeSessionId = resp?.sessionId
                                }
                            }
                        }
                    }
                } finally {
                    image.close()
                }
            }, handler)
        }

        virtualDisplay = mediaProjection?.createVirtualDisplay(
            "SlotIntelObserverDisplay",
            width,
            height,
            density,
            DisplayManager.VIRTUAL_DISPLAY_FLAG_AUTO_MIRROR,
            imageReader?.surface,
            null,
            handler
        )
    }

    private fun encodeImageToPng(image: Image, width: Int, height: Int): ByteArray {
        val plane = image.planes.firstOrNull() ?: return ByteArray(0)
        val buffer = plane.buffer
        val pixelStride = plane.pixelStride
        val rowStride = plane.rowStride
        val rowPadding = rowStride - pixelStride * width
        val paddedWidth = width + rowPadding / pixelStride

        val bitmap = Bitmap.createBitmap(paddedWidth, height, Bitmap.Config.ARGB_8888)
        bitmap.copyPixelsFromBuffer(buffer)
        val cropped = Bitmap.createBitmap(bitmap, 0, 0, width, height)
        bitmap.recycle()

        val out = ByteArrayOutputStream()
        cropped.compress(Bitmap.CompressFormat.PNG, 90, out)
        cropped.recycle()
        return out.toByteArray()
    }

    private fun ensureNotificationChannel() {
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
            val channel = NotificationChannel(
                CHANNEL_ID,
                "SlotIntel Screen Observation",
                NotificationManager.IMPORTANCE_LOW
            )
            val nm = getSystemService(NotificationManager::class.java)
            nm.createNotificationChannel(channel)
        }
    }

    private fun buildNotification(): Notification {
        val builder = if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
            Notification.Builder(this, CHANNEL_ID)
        } else {
            @Suppress("DEPRECATION")
            Notification.Builder(this)
        }
        return builder
            .setContentTitle("SlotIntel đang quan sát màn hình")
            .setContentText("Chế độ chỉ đọc • Không tự động đặt cược")
            .setSmallIcon(android.R.drawable.ic_menu_view)
            .build()
    }

    override fun onDestroy() {
        virtualDisplay?.release()
        imageReader?.close()
        mediaProjection?.stop()
        captureThread?.quitSafely()
        serviceScope.cancel()
        super.onDestroy()
    }
}
