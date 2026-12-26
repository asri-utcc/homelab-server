package com.homelab.app.core

import android.app.NotificationManager
import android.app.Service
import android.content.BroadcastReceiver
import android.content.Context
import android.content.Intent
import android.content.IntentFilter
import android.content.pm.ServiceInfo
import android.os.Build
import android.os.IBinder
import android.webkit.CookieManager
import androidx.core.content.ContextCompat
import com.homelab.app.HomelabApp
import com.homelab.app.call.CallMode
import com.homelab.app.call.IncomingCallPayload
import com.homelab.app.call.WahidCallService
import com.homelab.app.context.DrivingHudOverlay
import com.homelab.app.context.GeofenceManager
import com.homelab.app.context.ScaleBleScanner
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
    private var geofenceJob: Job? = null
    @Volatile private var authPausedByCircuitBreaker: Boolean = false
    @Volatile private var consecutiveAuthFails: Int = 0

    private val sseClient = OkHttpClient.Builder()
        .followRedirects(false)
        .followSslRedirects(false)
        .connectTimeout(15, TimeUnit.SECONDS)
        // Server pings every SSE_HEARTBEAT_SEC; three missed pings = dead stream → reconnect
        .readTimeout(SSE_HEARTBEAT_SEC * 3L + 30L, TimeUnit.SECONDS)
        .retryOnConnectionFailure(true)
        .build()

    private var powerReceiverRegistered = false
    private val powerReceiver = object : BroadcastReceiver() {
        override fun onReceive(context: Context, intent: Intent) {
            when (intent.action) {
                Intent.ACTION_POWER_CONNECTED -> {
                    ChargeDiagnostics.recordPlugEvent(true)
                    ChargeDiagnostics.startPlugSession(this@HomelabBackgroundService, scope) {
                        scope.launch { uploadChargeSession() }
                    }
                }
                // Keep any running session: an unplug mid-sample is itself evidence (loose port/cable)
                Intent.ACTION_POWER_DISCONNECTED -> ChargeDiagnostics.recordPlugEvent(false)
            }
        }
    }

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
        // Reset auth circuit breaker whenever user explicitly starts/syncs/updates settings
        if (action == ACTION_START || action == ACTION_SYNC_NOW || action == ACTION_RESET_AUTH) {
            consecutiveAuthFails = 0
            authPausedByCircuitBreaker = false
        }
        val app = application as HomelabApp
        if (app.vault.setupCompleted) {
            app.tailscale.start(app.vault)
        }
        if (action == ACTION_SYNC_NOW) {
            scope.launch { performFullSync(forceHealth = true, forcePhotos = false, healthDaysBack = 7L) }
        }
        if (action == ACTION_SYNC_PHOTOS) {
            scope.launch { performFullSync(forceHealth = false, forcePhotos = true) }
        }
        return START_STICKY
    }

    override fun onTimeout(startId: Int, fgsType: Int) {
        // Android 15 (targetSdk 35) dataSync FGS 6-hour quota safety: stop gracefully instead of RemoteServiceException
        stopForeground(STOP_FOREGROUND_REMOVE)
        stopSelf(startId)
    }

    override fun onDestroy() {
        _status.value = BgServiceUiState(running = false, sseConnected = false, statusLine = "ปิดบริการเบื้องหลังแล้ว")
        sseJob?.cancel()
        syncJob?.cancel()
        geofenceJob?.cancel()
        ChargeDiagnostics.cancelPlugSession()
        if (powerReceiverRegistered) {
            runCatching { unregisterReceiver(powerReceiver) }
            powerReceiverRegistered = false
        }
        runCatching { DrivingModeManager.stop() }
        runCatching { ScaleBleScanner.stop() }
        runCatching { DrivingHudOverlay.detach() }
        runCatching { GeofenceManager.clear(applicationContext) }
        runCatching { VoiceAlertSpeaker.shutdown() }
        scope.cancel()
        super.onDestroy()
    }

    private fun startForegroundSafely(text: String) {
        val notif = NotificationHelper.buildServiceNotification(this, text)
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.Q) {
            // Add the "location" FGS type when permitted so Driving Mode keeps GPS while the app is in background
            val withLocation = TelemetryCollector.hasLocationPermission(this)
            val started = withLocation && runCatching {
                startForeground(
                    NotificationHelper.SERVICE_NOTIF_ID,
                    notif,
                    ServiceInfo.FOREGROUND_SERVICE_TYPE_DATA_SYNC or ServiceInfo.FOREGROUND_SERVICE_TYPE_LOCATION
                )
            }.isSuccess
            if (!started) {
                startForeground(
                    NotificationHelper.SERVICE_NOTIF_ID,
                    notif,
                    ServiceInfo.FOREGROUND_SERVICE_TYPE_DATA_SYNC
                )
            }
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
        val vault = app.vault

        // Personal Map Driving Mode: high-frequency GPS while driving (speed camera / checkpoint alerts)
        runCatching {
            DrivingModeManager.start(
                context = this,
                scope = scope,
                vault = vault,
                baseUrlProvider = { app.tailscale.state.value.localProxyUrl },
                onStatus = { line -> if (line != null) updateServiceNotification(line) else refreshStatusBanner(app) }
            )
        }

        runCatching { ScaleBleScanner.start(this, scope, vault) }
        if (!powerReceiverRegistered) {
            runCatching {
                val filter = IntentFilter().apply {
                    addAction(Intent.ACTION_POWER_CONNECTED)
                    addAction(Intent.ACTION_POWER_DISCONNECTED)
                }
                ContextCompat.registerReceiver(this, powerReceiver, filter, ContextCompat.RECEIVER_NOT_EXPORTED)
                powerReceiverRegistered = true
            }
        }
        runCatching { DrivingHudOverlay.attach(this, scope, vault) }
        geofenceJob = scope.launch {
            while (isActive) {
                val tsState = app.tailscale.state.value
                if (!vault.directMode && (tsState.status != TunnelStatus.CONNECTED || tsState.localProxyUrl.isBlank())) {
                    delay(10_000L)
                    continue
                }
                runCatching { GeofenceManager.refresh(this@HomelabBackgroundService, vault) }
                val hours = vault.geofenceRefreshHours.coerceAtLeast(1).toLong()
                delay(hours * 60L * 60L * 1000L)
            }
        }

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
                    if (authPausedByCircuitBreaker) {
                        updateServiceNotification("หยุดล็อกอินอัตโนมัติชั่วคราว (รหัสผ่านไม่ตรง — กดตั้งค่า)")
                        delay(30_000L)
                        continue
                    }
                    if (app.vault.dashboardPassword.isBlank()) {
                        updateServiceNotification("รอการล็อกอิน Dashboard ในหน้าแอป...")
                        delay(10_000L)
                        continue
                    }
                    val authRes = AutoAuthClient.ensureSession(baseUrl, app.vault.dashboardPassword)
                    if (!authRes.authenticated) {
                        handleBackgroundAuthFailure(authRes.message)
                        delay(computeAuthBackoffMs())
                        continue
                    } else {
                        consecutiveAuthFails = 0
                        authPausedByCircuitBreaker = false
                    }
                    cookie = cm.getCookie(baseUrl).orEmpty()
                }

                val sinceId = app.vault.lastNotifEventId
                val encodedDevice = URLEncoder.encode(app.vault.deviceHostname, "UTF-8")
                val streamUrl = "$baseUrl/api/mobile/notifications/stream?since=$sinceId&device=$encodedDevice&hb=$SSE_HEARTBEAT_SEC"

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
                            if (authPausedByCircuitBreaker) {
                                delay(30_000L)
                                return@use
                            }
                            val authRes = AutoAuthClient.ensureSession(baseUrl, app.vault.dashboardPassword)
                            if (authRes.authenticated) {
                                consecutiveAuthFails = 0
                                authPausedByCircuitBreaker = false
                                delay(2000L)
                            } else {
                                handleBackgroundAuthFailure(authRes.message)
                                delay(computeAuthBackoffMs())
                            }
                            return@use
                        }
                        if (!resp.isSuccessful) {
                            _status.value = _status.value.copy(sseConnected = false)
                            delay(backoffMs)
                            backoffMs = (backoffMs * 2).coerceAtMost(30000L)
                            return@use
                        }

                        backoffMs = 3000L
                        consecutiveAuthFails = 0
                        authPausedByCircuitBreaker = false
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

        // Worker 2: Periodic Phone Telemetry (15m) + Health Connect Sync (30m, 2 days back; 7 days every 6h)
        // Cycle 0 always uses 2 days back so startup immediately delivers today's fresh steps + aggregates.
        syncJob = scope.launch {
            delay(5000L)
            var cycle = 0
            while (isActive) {
                val tsState = app.tailscale.state.value
                if (tsState.status == TunnelStatus.CONNECTED && tsState.localProxyUrl.isNotBlank()) {
                    val baseUrl = tsState.localProxyUrl
                    performFullSync(
                        forceHealth = (cycle % 2 == 0),
                        forcePhotos = false,
                        healthDaysBack = if (cycle > 0 && cycle % 24 == 0) 7L else 2L
                    )
                    runCatching { OfflineQueue.flush(this@HomelabBackgroundService, baseUrl, vault) }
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
            "phone_cmd" -> {
                val cmdId = json.optString("cmdId", "").trim()
                val action = json.optString("action", "").trim()
                val params = json.optJSONObject("params") ?: JSONObject()
                if (cmdId.isNotBlank() && action.isNotBlank()) {
                    scope.launch {
                        val baseUrl = app.tailscale.state.value.localProxyUrl.trimEnd('/')
                        if (baseUrl.isBlank()) return@launch
                        val res = if (action == "health.sync") {
                            if (!app.vault.healthSyncEnabled) {
                                PhoneCmdResult(
                                    ok = false,
                                    error = "ผู้ใช้ปิดสวิตช์ซิงก์ข้อมูลสุขภาพไว้ในหน้าตั้งค่าแอป",
                                    disabledByUser = true
                                )
                            } else {
                                val daysBack = params.optInt("daysBack", 2).coerceIn(1, 14).toLong()
                                val hRes = MobileSyncClient.syncHealth(
                                    this@HomelabBackgroundService,
                                    baseUrl,
                                    app.vault,
                                    daysBack = daysBack
                                )
                                val granted = HealthConnectManager.getGrantedPermissions(this@HomelabBackgroundService)
                                val bgGranted = HealthConnectManager.PERMISSION_READ_HEALTH_DATA_IN_BACKGROUND in granted
                                PhoneCmdResult(
                                    ok = hRes.ok,
                                    data = JSONObject().apply {
                                        put("count", hRes.count)
                                        put("daysBack", daysBack)
                                        put("message", hRes.message)
                                        put("grantedPermissions", granted.size)
                                        put("backgroundReadGranted", bgGranted)
                                        put("appVersion", com.homelab.app.BuildConfig.VERSION_NAME)
                                    },
                                    error = if (hRes.ok) null else hRes.message
                                )
                            }
                        } else {
                            PhoneDataProvider.handleCommand(this@HomelabBackgroundService, app.vault, action, params)
                        }
                        MobileSyncClient.replyBridgeCommand(baseUrl, cmdId, res, app.vault)
                    }
                }
            }
            "notification" -> {
                val id = json.optLong("id", frameId)
                if (id > 0L && id <= app.vault.lastNotifEventId) return
                if (id > 0L) app.vault.lastNotifEventId = id

                val type = json.optString("type", "general")
                val title = json.optString("title", "วาฮิด Homelab")
                val body = json.optString("body", "แตะเพื่อเปิดดูรายละเอียด")
                val url = json.optString("url", "/gemini")
                val tag = json.optString("tag", "")
                val extra = json.optJSONObject("extra")

                // Personal Map alerts carry a short sentence to speak aloud (navigation audio stream)
                val speakText = extra?.optString("speak").orEmpty()
                if (speakText.isNotBlank() && app.vault.voiceAlertsEnabled) {
                    runCatching { VoiceAlertSpeaker.speak(this, speakText) }
                }

                if (type == "incoming_call") {
                    val callId = extra?.optString("callId").orEmpty().ifBlank { "call_$id" }
                    val callerName = extra?.optString("callerName").orEmpty().ifBlank { "วาฮิด (Homelab)" }
                    val reason = extra?.optString("reason").orEmpty()
                    val summary = extra?.optString("summary").orEmpty().ifBlank { body }
                    val urgency = extra?.optString("urgency").orEmpty().ifBlank { "important" }
                    val mode = CallMode.fromString(extra?.optString("mode"))
                    val category = extra?.optString("category").orEmpty().ifBlank { "general" }
                    val taskId = extra?.optString("taskId").orEmpty()
                    WahidCallService.handleIncomingCall(
                        context = this,
                        payload = IncomingCallPayload(
                            callId = callId,
                            callerName = callerName,
                            title = title,
                            reason = reason,
                            summary = summary,
                            urgency = urgency,
                            mode = mode,
                            category = category,
                            taskId = taskId
                        )
                    )
                    return
                }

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

    private fun handleBackgroundAuthFailure(reason: String) {
        consecutiveAuthFails++
        val hitRateLimit = reason.contains("429")
        if (consecutiveAuthFails >= 3 || hitRateLimit) {
            authPausedByCircuitBreaker = true
            updateServiceNotification("⚠️ หยุดล็อกอินอัตโนมัติ (รหัสผ่านไม่ตรงหรือติดจำกัด)")
            NotificationHelper.showAlertNotification(
                context = this,
                eventId = 99001L,
                title = "⚠️ Homelab: กรุณาตรวจสอบรหัสผ่าน Dashboard",
                body = "หยุดล็อกอินอัตโนมัติชั่วคราวเพื่อป้องกัน IP ถูกบล็อก ($reason) — เปิดแอปเพื่อตรวจสอบรหัสผ่าน",
                url = "/",
                tag = "homelab-auth-paused"
            )
        } else {
            updateServiceNotification("ล็อกอินเบื้องหลังไม่สำเร็จ ($consecutiveAuthFails/3) กำลังรอ...")
        }
    }

    private fun computeAuthBackoffMs(): Long {
        return when (consecutiveAuthFails) {
            1 -> 6_000L
            2 -> 18_000L
            else -> 60_000L
        }
    }

    private suspend fun uploadChargeSession() {
        val app = application as HomelabApp
        val tsState = app.tailscale.state.value
        if (!app.vault.telemetrySyncEnabled) return
        if (tsState.status != TunnelStatus.CONNECTED || tsState.localProxyUrl.isBlank()) return
        // The session rides along in telemetry `extra.chargeSession`
        MobileSyncClient.syncTelemetry(this, tsState.localProxyUrl, app.vault)
    }

    private suspend fun performFullSync(forceHealth: Boolean, forcePhotos: Boolean = false, healthDaysBack: Long = 7L) {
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
            val hRes = MobileSyncClient.syncHealth(this, baseUrl, app.vault, daysBack = healthDaysBack)
            if (hRes.ok) bits.add("Health ${hRes.count} recs")
        }
        val shouldSyncPhotos = forcePhotos || (
            app.vault.phoneBridgeEnabled &&
                app.vault.allowPhotosAccess &&
                app.vault.photoAutoIndexEnabled &&
                PhoneDataProvider.hasPhotosPermission(this) &&
                // Hourly while charging, every 6 h on battery
                (System.currentTimeMillis() - app.vault.lastPhotoIndexSyncAt >
                    (if (PhoneDataProvider.isCharging(this)) 1L else 6L) * 60 * 60 * 1000L)
            )
        if (shouldSyncPhotos) {
            val includeThumbs = forcePhotos || PhoneDataProvider.isWifiAndCharging(this)
            val pRes = MobileSyncClient.syncPhotoIndex(this, baseUrl, app.vault, includeThumbnails = includeThumbs)
            if (pRes.ok && pRes.count > 0) bits.add("Photos ${pRes.count}")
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
        const val ACTION_SYNC_PHOTOS = "com.homelab.app.action.SYNC_PHOTOS"
        const val ACTION_RESET_AUTH = "com.homelab.app.action.RESET_AUTH"
        const val ACTION_STOP = "com.homelab.app.action.STOP_BG"

        // Was a fixed 20 s server ping; every ping wakes the radio + CPU through the tunnel
        private const val SSE_HEARTBEAT_SEC = 90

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

        fun triggerPhotoIndexSync(context: Context) {
            val intent = Intent(context, HomelabBackgroundService::class.java).setAction(ACTION_SYNC_PHOTOS)
            runCatching { ContextCompat.startForegroundService(context, intent) }
        }

        fun stop(context: Context) {
            val intent = Intent(context, HomelabBackgroundService::class.java)
            runCatching { context.stopService(intent) }
        }
    }
}
