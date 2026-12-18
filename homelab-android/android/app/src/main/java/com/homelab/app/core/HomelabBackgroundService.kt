package com.homelab.app.core

import android.app.NotificationManager
import android.app.Service
import android.content.Context
import android.content.Intent
import android.content.pm.ServiceInfo
import android.os.Build
import android.os.IBinder
import android.webkit.CookieManager
import androidx.core.content.ContextCompat
import com.homelab.app.HomelabApp
import kotlinx.coroutines.CoroutineScope
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.Job
import kotlinx.coroutines.SupervisorJob
import kotlinx.coroutines.cancel
import kotlinx.coroutines.delay
import kotlinx.coroutines.flow.MutableStateFlow
import kotlinx.coroutines.flow.StateFlow
import kotlinx.coroutines.flow.asStateFlow
import kotlinx.coroutines.isActive
import kotlinx.coroutines.launch
import okhttp3.OkHttpClient
import okhttp3.Request
import org.json.JSONObject
import java.io.BufferedReader
import java.io.InputStreamReader
import java.net.URLEncoder
import java.util.concurrent.TimeUnit

data class BgServiceUiState(
    val running: Boolean = false,
    val sseConnected: Boolean = false,
    val statusLine: String = "กำลังเริ่มต้นบริการเบื้องหลัง...",
    val lastSyncMessage: String = ""
)

class HomelabBackgroundService : Service() {

    private val scope = CoroutineScope(SupervisorJob() + Dispatchers.IO)
    private var sseJob: Job? = null
    private var syncJob: Job? = null

    private val sseClient = OkHttpClient.Builder()
        .followRedirects(false)
        .followSslRedirects(false)
        .connectTimeout(15, TimeUnit.SECONDS)
        .readTimeout(0, TimeUnit.SECONDS) // Infinite read timeout for SSE stream
        .retryOnConnectionFailure(true)
        .build()

    override fun onBind(intent: Intent?): IBinder? = null

    override fun onCreate() {
        super.onCreate()
        NotificationHelper.ensureChannels(this)
        startForegroundSafely("กำลังเชื่อมต่อ Homelab...")
        _status.value = _status.value.copy(running = true)
        launchWorkers()
    }

    override fun onStartCommand(intent: Intent?, flags: Int, startId: Int): Int {
        val action = intent?.action.orEmpty()
        if (action == ACTION_STOP) {
            stopSelf()
            return START_NOT_STICKY
        }
        val app = application as HomelabApp
        if (app.vault.setupCompleted) {
            app.tailscale.start(app.vault)
        }
        if (action == ACTION_SYNC_NOW) {
            scope.launch { performFullSync(forceHealth = true) }
        }
        return START_STICKY
    }

    override fun onDestroy() {
        _status.value = BgServiceUiState(running = false, sseConnected = false, statusLine = "ปิดบริการเบื้องหลังแล้ว")
        sseJob?.cancel()
        syncJob?.cancel()
        scope.cancel()
        super.onDestroy()
    }

    private fun startForegroundSafely(text: String) {
        val notif = NotificationHelper.buildServiceNotification(this, text)
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.Q) {
            startForeground(
                NotificationHelper.SERVICE_NOTIF_ID,
                notif,
                ServiceInfo.FOREGROUND_SERVICE_TYPE_DATA_SYNC
            )
        } else {
            startForeground(NotificationHelper.SERVICE_NOTIF_ID, notif)
        }
    }

    private fun updateServiceNotification(text: String) {
        _status.value = _status.value.copy(statusLine = text)
        runCatching {
            val nm = getSystemService(Context.NOTIFICATION_SERVICE) as NotificationManager
            nm.notify(
                NotificationHelper.SERVICE_NOTIF_ID,
                NotificationHelper.buildServiceNotification(this, text)
            )
        }
    }

    private fun launchWorkers() {
        val app = application as HomelabApp

        // Worker 1: Persistent SSE Notification Listener
        sseJob = scope.launch {
            var backoffMs = 3000L
            while (isActive) {
                val tsState = app.tailscale.state.value
                if (tsState.status != TunnelStatus.CONNECTED || tsState.localProxyUrl.isBlank()) {
                    _status.value = _status.value.copy(sseConnected = false)
                    updateServiceNotification("รอเชื่อมต่อ Tailscale...")
                    delay(4000L)
                    continue
                }

                val baseUrl = tsState.localProxyUrl.trimEnd('/')
                val cm = CookieManager.getInstance()
                var cookie = cm.getCookie(baseUrl).orEmpty()
                if (cookie.isBlank()) {
                    AutoAuthClient.ensureSession(baseUrl, app.vault.dashboardPassword)
                    cookie = cm.getCookie(baseUrl).orEmpty()
                }

                val sinceId = app.vault.lastNotifEventId
                val encodedDevice = URLEncoder.encode(app.vault.deviceHostname, "UTF-8")
                val streamUrl = "$baseUrl/api/mobile/notifications/stream?since=$sinceId&device=$encodedDevice"

                try {
                    val req = Request.Builder()
                        .url(streamUrl)
                        .header("Accept", "text/event-stream")
                        .header("Cache-Control", "no-cache")
                        .apply {
                            if (cookie.isNotBlank()) header("Cookie", cookie)
                            if (sinceId > 0L) header("Last-Event-ID", sinceId.toString())
                        }
                        .build()

                    sseClient.newCall(req).execute().use { resp ->
                        val contentType = resp.header("Content-Type").orEmpty()
                        val isAuthRedirectOrDenied = resp.code == 401 ||
                            resp.code == 403 ||
                            resp.code in 300..399 ||
                            (resp.isSuccessful && !contentType.contains("text/event-stream", ignoreCase = true))
                        if (isAuthRedirectOrDenied) {
                            _status.value = _status.value.copy(sseConnected = false)
                            AutoAuthClient.ensureSession(baseUrl, app.vault.dashboardPassword)
                            delay(3000L)
                            return@use
                        }
                        if (!resp.isSuccessful) {
                            _status.value = _status.value.copy(sseConnected = false)
                            delay(backoffMs)
                            backoffMs = (backoffMs * 2).coerceAtMost(30000L)
                            return@use
                        }

                        backoffMs = 3000L
                        _status.value = _status.value.copy(sseConnected = true)
                        refreshStatusBanner(app)

                        val body = resp.body ?: return@use
                        val reader = BufferedReader(InputStreamReader(body.byteStream(), Charsets.UTF_8))
                        var eventName = "message"
                        var eventId = 0L
                        val dataBuf = StringBuilder()

                        while (isActive) {
                            val line = reader.readLine() ?: break
                            when {
                                line.startsWith(":") -> {
                                    // Heartbeat ping comment
                                }
                                line.startsWith("event:") -> {
                                    eventName = line.removePrefix("event:").trim()
                                }
                                line.startsWith("id:") -> {
                                    eventId = line.removePrefix("id:").trim().toLongOrNull() ?: eventId
                                }
                                line.startsWith("data:") -> {
                                    if (dataBuf.isNotEmpty()) dataBuf.append('\n')
                                    dataBuf.append(line.removePrefix("data:").trim())
                                }
                                line.isEmpty() -> {
                                    if (dataBuf.isNotEmpty()) {
                                        handleSseFrame(app, eventName, eventId, dataBuf.toString())
                                    }
                                    eventName = "message"
                                    eventId = 0L
                                    dataBuf.setLength(0)
                                }
                            }
                        }
                    }
                } catch (_: Throwable) {
                    // Reconnect on tunnel / network drop
                }

                _status.value = _status.value.copy(sseConnected = false)
                delay(backoffMs)
                backoffMs = (backoffMs * 2).coerceAtMost(25000L)
            }
        }

        // Worker 2: Periodic Phone Telemetry (15m) + Health Connect Sync (30m)
        syncJob = scope.launch {
            delay(5000L)
            var cycle = 0
            while (isActive) {
                val tsState = app.tailscale.state.value
                if (tsState.status == TunnelStatus.CONNECTED && tsState.localProxyUrl.isNotBlank()) {
                    performFullSync(forceHealth = (cycle % 2 == 0))
                    cycle++
                    delay(15 * 60 * 1000L) // Every 15 minutes
                } else {
                    delay(20_000L)
                }
            }
        }
    }

    private fun handleSseFrame(app: HomelabApp, eventName: String, frameId: Long, rawData: String) {
        val json = runCatching { JSONObject(rawData) }.getOrNull() ?: return
        when (eventName) {
            "hello" -> {
                val latest = json.optLong("latestId", 0L)
                if (app.vault.lastNotifEventId <= 0L && latest > 0L) {
                    app.vault.lastNotifEventId = latest
                }
            }
            "notification" -> {
                val id = json.optLong("id", frameId)
                if (id > 0L && id <= app.vault.lastNotifEventId) return
                if (id > 0L) app.vault.lastNotifEventId = id

                val title = json.optString("title", "วาฮิด Homelab")
                val body = json.optString("body", "แตะเพื่อเปิดดูรายละเอียด")
                val url = json.optString("url", "/gemini")
                val tag = json.optString("tag", "")
                NotificationHelper.showAlertNotification(
                    context = this,
                    eventId = if (id > 0L) id else System.currentTimeMillis(),
                    title = title,
                    body = body,
                    url = url,
                    tag = tag
                )
            }
        }
    }

    private suspend fun performFullSync(forceHealth: Boolean) {
        val app = application as HomelabApp
        val tsState = app.tailscale.state.value
        if (tsState.status != TunnelStatus.CONNECTED || tsState.localProxyUrl.isBlank()) return
        val baseUrl = tsState.localProxyUrl

        val bits = mutableListOf<String>()
        if (app.vault.telemetrySyncEnabled) {
            val tRes = MobileSyncClient.syncTelemetry(this, baseUrl, app.vault)
            bits.add(if (tRes.ok) "Telemetry OK" else "Telemetry err")
        }
        if (forceHealth && app.vault.healthSyncEnabled) {
            val hRes = MobileSyncClient.syncHealth(this, baseUrl, app.vault, daysBack = 7)
            if (hRes.ok) bits.add("Health ${hRes.count} recs")
        }
        if (bits.isNotEmpty()) {
            _status.value = _status.value.copy(lastSyncMessage = bits.joinToString(" · "))
        }
        refreshStatusBanner(app)
    }

    private fun refreshStatusBanner(app: HomelabApp) {
        val watch = BluetoothTrustManager.findActiveTrustedDevice(this, app.vault)
        val sseTag = if (_status.value.sseConnected) "แจ้งเตือนพร้อมทำงาน" else "กำลังเชื่อมแจ้งเตือน"
        val watchTag = if (watch != null) " · ⌚ ${watch.name}" else ""
        updateServiceNotification("Tailscale Online · $sseTag$watchTag")
    }

    companion object {
        const val ACTION_START = "com.homelab.app.action.START_BG"
        const val ACTION_SYNC_NOW = "com.homelab.app.action.SYNC_NOW"
        const val ACTION_STOP = "com.homelab.app.action.STOP_BG"

        private val _status = MutableStateFlow(BgServiceUiState())
        val status: StateFlow<BgServiceUiState> = _status.asStateFlow()

        fun start(context: Context) {
            val intent = Intent(context, HomelabBackgroundService::class.java).setAction(ACTION_START)
            runCatching { ContextCompat.startForegroundService(context, intent) }
        }

        fun triggerSyncNow(context: Context) {
            val intent = Intent(context, HomelabBackgroundService::class.java).setAction(ACTION_SYNC_NOW)
            runCatching { ContextCompat.startForegroundService(context, intent) }
        }

        fun stop(context: Context) {
            val intent = Intent(context, HomelabBackgroundService::class.java)
            runCatching { context.stopService(intent) }
        }
    }
}
