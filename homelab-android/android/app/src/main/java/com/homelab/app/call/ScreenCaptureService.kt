package com.homelab.app.call

import android.app.Activity
import android.app.Notification
import android.app.PendingIntent
import android.app.Service
import android.content.Context
import android.content.Intent
import android.content.pm.ServiceInfo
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
import android.util.Log
import android.view.WindowManager
import androidx.core.app.NotificationCompat
import androidx.core.content.ContextCompat
import com.homelab.app.R
import com.homelab.app.core.NotificationHelper
import kotlinx.coroutines.flow.MutableStateFlow
import kotlinx.coroutines.flow.StateFlow
import kotlinx.coroutines.flow.asStateFlow
import java.io.ByteArrayOutputStream
import java.util.concurrent.atomic.AtomicReference
import kotlin.math.abs
import kotlin.math.max
import kotlin.math.roundToInt

/**
 * Cross-app screen sharing for Wahid calls (MediaProjection -> VirtualDisplay -> ImageReader).
 * Grabs at most 1 frame/sec, downsizes to <=768px wide JPEG (q55, same as public/call.js sendLiveFrame)
 * and publishes it in memory only (never written to disk). A new frame sequence is only issued when
 * the screen visibly changed, so Live mode does not burn video tokens on a static screen.
 */
class ScreenCaptureService : Service() {

    private var projection: MediaProjection? = null
    private var virtualDisplay: VirtualDisplay? = null
    private var imageReader: ImageReader? = null
    private var captureThread: HandlerThread? = null
    private var captureHandler: Handler? = null
    private var lastGrabAtMs = 0L
    private var lastSignature: IntArray? = null
    // Trailing-edge frame: newest image seen inside the throttle window, flushed when it ends so the
    // settled screen after a tap/transition animation is always captured (VirtualDisplay goes quiet then).
    private var pendingImage: Image? = null
    private var pendingRunnable: Runnable? = null

    override fun onBind(intent: Intent?): IBinder? = null

    override fun onStartCommand(intent: Intent?, flags: Int, startId: Int): Int {
        when (intent?.action) {
            ACTION_START -> {
                val resultCode = intent.getIntExtra(EXTRA_RESULT_CODE, Activity.RESULT_CANCELED)
                val data: Intent? = if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.TIRAMISU) {
                    intent.getParcelableExtra(EXTRA_RESULT_DATA, Intent::class.java)
                } else {
                    @Suppress("DEPRECATION")
                    intent.getParcelableExtra(EXTRA_RESULT_DATA)
                }
                // Android 14+: the mediaProjection FGS must be running before getMediaProjection()
                if (!enterForeground() || resultCode != Activity.RESULT_OK || data == null) {
                    stopSharing()
                    return START_NOT_STICKY
                }
                startProjection(resultCode, data)
            }
            ACTION_STOP -> stopSharing()
        }
        return START_NOT_STICKY
    }

    override fun onDestroy() {
        releaseProjection()
        super.onDestroy()
    }

    private fun enterForeground(): Boolean {
        val notif = buildNotification()
        return runCatching {
            if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.Q) {
                startForeground(SCREEN_NOTIF_ID, notif, ServiceInfo.FOREGROUND_SERVICE_TYPE_MEDIA_PROJECTION)
            } else {
                startForeground(SCREEN_NOTIF_ID, notif)
            }
        }.onFailure { Log.e(TAG, "startForeground(mediaProjection) failed", it) }.isSuccess
    }

    private fun startProjection(resultCode: Int, data: Intent) {
        releaseProjection()
        val mpm = getSystemService(Context.MEDIA_PROJECTION_SERVICE) as MediaProjectionManager
        val mp = runCatching { mpm.getMediaProjection(resultCode, data) }
            .onFailure { Log.e(TAG, "getMediaProjection failed", it) }
            .getOrNull()
        if (mp == null) {
            stopSharing()
            return
        }
        projection = mp

        val thread = HandlerThread("WahidScreenCapture").apply { start() }
        captureThread = thread
        val handler = Handler(thread.looper)
        captureHandler = handler

        // Required on Android 14+ before createVirtualDisplay(); fires when user stops via system chip
        mp.registerCallback(object : MediaProjection.Callback() {
            override fun onStop() {
                stopSharing()
            }
        }, handler)

        val (fullW, fullH, dpi) = screenMetrics()
        val scale = if (fullW > MAX_WIDTH) MAX_WIDTH.toFloat() / fullW else 1f
        val capW = (fullW * scale).roundToInt().coerceAtLeast(2) and 0x7FFFFFFE
        val capH = (fullH * scale).roundToInt().coerceAtLeast(2) and 0x7FFFFFFE

        val reader = ImageReader.newInstance(capW, capH, PixelFormat.RGBA_8888, 3)
        imageReader = reader
        reader.setOnImageAvailableListener({ r -> onImageAvailable(r) }, handler)

        virtualDisplay = runCatching {
            mp.createVirtualDisplay(
                "WahidScreenShare",
                capW,
                capH,
                dpi,
                DisplayManager.VIRTUAL_DISPLAY_FLAG_AUTO_MIRROR,
                reader.surface,
                null,
                handler
            )
        }.onFailure { Log.e(TAG, "createVirtualDisplay failed", it) }.getOrNull()

        if (virtualDisplay == null) {
            stopSharing()
            return
        }
        lastGrabAtMs = 0L
        lastSignature = null
        _sharing.value = true
    }

    @Synchronized
    private fun onImageAvailable(reader: ImageReader) {
        val image = runCatching { reader.acquireLatestImage() }.getOrNull() ?: return
        val now = System.currentTimeMillis()
        val elapsed = now - lastGrabAtMs
        if (elapsed < FRAME_INTERVAL_MS) {
            pendingImage?.close()
            pendingImage = image
            val handler = captureHandler
            if (pendingRunnable == null && handler != null) {
                val r = Runnable { flushPending() }
                pendingRunnable = r
                handler.postDelayed(r, FRAME_INTERVAL_MS - elapsed)
            }
            return
        }
        clearPending()
        processImage(image, now)
    }

    @Synchronized
    private fun flushPending() {
        pendingRunnable = null
        val image = pendingImage ?: return
        pendingImage = null
        processImage(image, System.currentTimeMillis())
    }

    private fun clearPending() {
        pendingRunnable?.let { captureHandler?.removeCallbacks(it) }
        pendingRunnable = null
        runCatching { pendingImage?.close() }
        pendingImage = null
    }

    /** Signature check + JPEG encode + publish; always closes [image]. Caller holds the lock. */
    private fun processImage(image: Image, now: Long) {
        try {
            lastGrabAtMs = now

            val plane = image.planes[0]
            val pixelStride = plane.pixelStride
            val rowStride = plane.rowStride
            val rowPadding = rowStride - pixelStride * image.width
            val padded = Bitmap.createBitmap(
                image.width + rowPadding / pixelStride,
                image.height,
                Bitmap.Config.ARGB_8888
            )
            padded.copyPixelsFromBuffer(plane.buffer)
            val bmp = Bitmap.createBitmap(padded, 0, 0, image.width, image.height)
            if (bmp !== padded) padded.recycle()

            val sig = signatureOf(bmp)
            val prev = lastSignature
            if (prev != null && !hasChanged(prev, sig)) {
                bmp.recycle()
                return
            }
            lastSignature = sig

            val out = ByteArrayOutputStream()
            bmp.compress(Bitmap.CompressFormat.JPEG, JPEG_QUALITY, out)
            bmp.recycle()
            latest.set(Frame(seq = nextSeq(), jpeg = out.toByteArray(), capturedAtMs = now))
        } catch (t: Throwable) {
            Log.w(TAG, "frame grab failed: ${t.message}")
        } finally {
            image.close()
        }
    }

    private fun screenMetrics(): Triple<Int, Int, Int> {
        val dpi = resources.displayMetrics.densityDpi
        return if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.R) {
            val wm = getSystemService(WindowManager::class.java)
            val b = wm.maximumWindowMetrics.bounds
            Triple(b.width(), b.height(), dpi)
        } else {
            val dm = resources.displayMetrics
            Triple(dm.widthPixels, dm.heightPixels, dpi)
        }
    }

    private fun stopSharing() {
        releaseProjection()
        runCatching { stopForeground(STOP_FOREGROUND_REMOVE) }
        stopSelf()
    }

    @Synchronized
    private fun releaseProjection() {
        val wasSharing = _sharing.value
        _sharing.value = false
        latest.set(null)
        clearPending()
        runCatching { virtualDisplay?.release() }
        virtualDisplay = null
        runCatching { imageReader?.close() }
        imageReader = null
        val mp = projection
        projection = null
        runCatching { mp?.stop() }
        captureThread?.quitSafely()
        captureThread = null
        captureHandler = null
        if (wasSharing) Log.i(TAG, "screen share stopped")
    }

    private fun buildNotification(): Notification {
        val openIntent = Intent(this, CallActivity::class.java).apply {
            flags = Intent.FLAG_ACTIVITY_NEW_TASK or Intent.FLAG_ACTIVITY_SINGLE_TOP
        }
        val openPi = PendingIntent.getActivity(
            this, 5020, openIntent,
            PendingIntent.FLAG_UPDATE_CURRENT or PendingIntent.FLAG_IMMUTABLE
        )
        val stopPi = PendingIntent.getService(
            this, 5021,
            Intent(this, ScreenCaptureService::class.java).setAction(ACTION_STOP),
            PendingIntent.FLAG_UPDATE_CURRENT or PendingIntent.FLAG_IMMUTABLE
        )
        return NotificationCompat.Builder(this, NotificationHelper.CHANNEL_ONGOING_CALL)
            .setSmallIcon(R.drawable.ic_notification)
            .setColor(0xFF22D3EE.toInt())
            .setContentTitle("วาฮิดกำลังดูหน้าจอของนายท่าน")
            .setContentText("ภาพไม่ถูกบันทึก · หยุดแชร์ก่อนเปิดหน้ารหัสผ่าน / OTP / ธนาคาร")
            .setPriority(NotificationCompat.PRIORITY_HIGH)
            .setOngoing(true)
            .setContentIntent(openPi)
            .addAction(0, "หยุดแชร์จอ", stopPi)
            .build()
    }

    data class Frame(val seq: Long, val jpeg: ByteArray, val capturedAtMs: Long)

    companion object {
        private const val TAG = "WahidScreenShare"
        private const val ACTION_START = "com.homelab.app.call.SCREEN_SHARE_START"
        private const val ACTION_STOP = "com.homelab.app.call.SCREEN_SHARE_STOP"
        private const val EXTRA_RESULT_CODE = "extra_result_code"
        private const val EXTRA_RESULT_DATA = "extra_result_data"
        private const val SCREEN_NOTIF_ID = 1060
        private const val MAX_WIDTH = 768
        private const val JPEG_QUALITY = 55
        private const val FRAME_INTERVAL_MS = 1000L
        private const val SIG_GRID = 16
        // Mean absolute luma diff (0..255) on a 16x16 grid that counts as "screen changed"
        private const val CHANGE_THRESHOLD = 2.0

        private val _sharing = MutableStateFlow(false)
        val sharing: StateFlow<Boolean> = _sharing.asStateFlow()

        private val latest = AtomicReference<Frame?>(null)
        private var seqCounter = 0L

        @Synchronized private fun nextSeq(): Long = ++seqCounter

        /** Latest changed frame, or null when not sharing. */
        fun latestFrame(): Frame? = if (_sharing.value) latest.get() else null

        fun start(context: Context, resultCode: Int, data: Intent) {
            val intent = Intent(context, ScreenCaptureService::class.java).apply {
                action = ACTION_START
                putExtra(EXTRA_RESULT_CODE, resultCode)
                putExtra(EXTRA_RESULT_DATA, data)
            }
            runCatching { ContextCompat.startForegroundService(context, intent) }
                .onFailure { Log.e(TAG, "start screen share failed", it) }
        }

        fun stop(context: Context) {
            // stopService works from background too; onDestroy() releases the projection
            runCatching { context.stopService(Intent(context, ScreenCaptureService::class.java)) }
        }

        private fun signatureOf(bmp: Bitmap): IntArray {
            val small = Bitmap.createScaledBitmap(bmp, SIG_GRID, SIG_GRID, true)
            val px = IntArray(SIG_GRID * SIG_GRID)
            small.getPixels(px, 0, SIG_GRID, 0, 0, SIG_GRID, SIG_GRID)
            if (small !== bmp) small.recycle()
            for (i in px.indices) {
                val c = px[i]
                px[i] = (((c shr 16) and 0xFF) * 299 + ((c shr 8) and 0xFF) * 587 + (c and 0xFF) * 114) / 1000
            }
            return px
        }

        private fun hasChanged(a: IntArray, b: IntArray): Boolean {
            var sum = 0L
            var maxCell = 0
            for (i in a.indices) {
                val d = abs(a[i] - b[i])
                sum += d
                maxCell = max(maxCell, d)
            }
            // Small UI changes (a toggle flipping) move one cell a lot but barely the mean
            return sum.toDouble() / a.size >= CHANGE_THRESHOLD || maxCell >= 24
        }
    }
}
