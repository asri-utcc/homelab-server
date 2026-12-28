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
import android.os.PowerManager
import androidx.core.content.ContextCompat
import com.homelab.app.HomelabApp
import com.homelab.app.call.CallMode
import com.homelab.app.call.IncomingCallPayload
import com.homelab.app.call.WahidCallService
import com.homelab.app.context.DrivingHudOverlay
import com.homelab.app.context.GeofenceManager
import com.homelab.app.context.ScaleBleScanner
import kotlinx.coroutines.CancellationException
import kotlinx.coroutines.CoroutineScope
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.Job
import kotlinx.coroutines.SupervisorJob
import kotlinx.coroutines.cancel
import kotlinx.coroutines.delay
import kotlinx.coroutines.flow.MutableStateFlow
import kotlinx.coroutines.flow.StateFlow
import kotlinx.coroutines.flow.asStateFlow
import kotlinx.coroutines.flow.first
import kotlinx.coroutines.isActive
import kotlinx.coroutines.launch
import okhttp3.Call
import okhttp3.Request
import org.json.JSONObject
import java.io.BufferedReader
import java.io.InputStreamReader
import java.net.URLEncoder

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
    private var netWatchJob: Job? = null
    @Volatile private var activeSseCall: Call? = null
    @Volatile private var authPausedByCircuitBreaker: Boolean = false
    @Volatile private var consecutiveAuthFails: Int = 0
    @Volatile private var startedWithLocationFgs: Boolean = false

    private val sseClient = SharedHttpClient.newSseClient(SSE_HEARTBEAT_SEC * 3L + 30L)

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
        // Upgrade FGS type immediately if location permission was granted after service started
        if (!startedWithLocationFgs && TelemetryCollector.hasLocationPermission(this)) {
            startForegroundSafely(_status.value.statusLine.ifBlank { "กำลังเชื่อมต่อ Homelab..." })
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
        // Always ensure ScaleBleScanner picks up newly granted BLUETOOTH_SCAN permissions or settings edits
        if (action == ACTION_START || action == ACTION_SYNC_NOW || action == ACTION_RESET_AUTH) {
            runCatching { ScaleBleScanner.ensureRunning(this, scope, app.vault) }
        }
        when (action) {
            ACTION_SYNC_NOW -> {
                scope.launch { performFullSync(forceHealth = true, forcePhotos = false, healthDaysBack = 7L) }
            }
            ACTION_SYNC_PHOTOS -> {
                scope.launch { performFullSync(forceHealth = false, forcePhotos = true) }
            }
            ACTION_REFRESH_DRIVING_MODE -> {
                refreshDrivingModeWorker(app)
            }
            ACTION_REFRESH_SCALE_BLE -> {
                runCatching { ScaleBleScanner.ensureRunning(this, scope, app.vault, forceRestart = true) }
            }
            ACTION_BOOST_SCALE_SCAN -> {
                val secs = intent?.getIntExtra(EXTRA_BOOST_SECONDS, 60) ?: 60
                runCatching { ScaleBleScanner.boostScan(this, scope, app.vault, secs) }
            }
            ACTION_FLUSH_QUEUE -> {
                scope.launch {
                    val base = MobileSyncClient.resolveReachableBaseUrl(this@HomelabBackgroundService, app.vault)
                    if (!base.isNullOrBlank()) {
                        val flushed = OfflineQueue.flush(this@HomelabBackgroundService, base, app.vault)
                        if (flushed > 0) {
                            _status.value = _status.value.copy(lastSyncMessage = "ส่งคิวออฟไลน์แล้ว $flushed รายการ")
                        }
                    }
                }
            }
        }
        return START_STICKY
    }

    override fun onTimeout(startId: Int, fgsType: Int) {
        // Safety net if OS enforces a timeout on fallback dataSync FGS: stop cleanly without RemoteServiceException
        stopForeground(STOP_FOREGROUND_REMOVE)
        stopSelf(startId)
    }

    override fun onDestroy() {
        _status.value = BgServiceUiState(running = false, sseConnected = false, statusLine = "ปิดบริการเบื้องหลังแล้ว")
        runCatching { activeSseCall?.cancel() }
        activeSseCall = null
        sseJob?.cancel()
        syncJob?.cancel()
        geofenceJob?.cancel()
        netWatchJob?.cancel()
        ChargeDiagnostics.cancelPlugSession()
        if (powerReceiverRegistered) {
            runCatching { unregisterReceiver(powerReceiver) }
            powerReceiverRegistered = false
        }
        runCatching { DrivingModeManager.stop() }
        runCatching { ScaleBleScanner.stop() }
        runCatching { DrivingHudOverlay.detach() }
        runCatching { GeofenceManager.detach(applicationContext) }
        runCatching { VoiceAlertSpeaker.shutdown() }
        scope.cancel()
        super.onDestroy()
    }

    private fun startForegroundSafely(text: String) {
        val notif = NotificationHelper.buildServiceNotification(this, text)
        val withLocation = TelemetryCollector.hasLocationPermission(this)
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.UPSIDE_DOWN_CAKE) {
            // Android 14/15/16: SPECIAL_USE avoids the 6h/24h dataSync FGS timeout kill on Android 15+!
            val primaryType = if (withLocation) {
                ServiceInfo.FOREGROUND_SERVICE_TYPE_SPECIAL_USE or ServiceInfo.FOREGROUND_SERVICE_TYPE_LOCATION
            } else {
                ServiceInfo.FOREGROUND_SERVICE_TYPE_SPECIAL_USE
            }
            val ok = runCatching {
                startForeground(NotificationHelper.SERVICE_NOTIF_ID, notif, primaryType)
            }.isSuccess
            if (ok) {
                startedWithLocationFgs = withLocation
                return
            }
            // Fallback without location if background location FGS start is temporarily restricted
            val specialOnly = runCatching {
                startForeground(NotificationHelper.SERVICE_NOTIF_ID, notif, ServiceInfo.FOREGROUND_SERVICE_TYPE_SPECIAL_USE)
            }.isSuccess
            if (specialOnly) {
                startedWithLocationFgs = false
                return
            }
        }
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.Q) {
            val startedLoc = withLocation && runCatching {
                startForeground(
                    NotificationHelper.SERVICE_NOTIF_ID,
                    notif,
                    ServiceInfo.FOREGROUND_SERVICE_TYPE_DATA_SYNC or ServiceInfo.FOREGROUND_SERVICE_TYPE_LOCATION
                )
            }.isSuccess
            if (startedLoc) {
                startedWithLocationFgs = true
                return
            }
            startForeground(
                NotificationHelper.SERVICE_NOTIF_ID,
                notif,
                ServiceInfo.FOREGROUND_SERVICE_TYPE_DATA_SYNC
            )
            startedWithLocationFgs = false
        } else {
            startForeground(NotificationHelper.SERVICE_NOTIF_ID, notif)
            startedWithLocationFgs = withLocation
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

    private fun refreshDrivingModeWorker(app: HomelabApp) {
        val vault = app.vault
        if (vault.drivingModeEnabled && vault.telemetrySyncEnabled && DrivingModeManager.hasLocationPermission(this)) {
            runCatching {
                DrivingModeManager.start(
                    context = this,
                    scope = scope,
                    vault = vault,
                    baseUrlProvider = { app.tailscale.state.value.localProxyUrl },
                    onStatus = { line -> if (line != null) updateServiceNotification(line) else refreshStatusBanner(app) }
                )
            }
        } else {
            runCatching { DrivingModeManager.stop() }
            refreshStatusBanner(app)
        }
    }

    private fun launchWorkers() {
        val app = application as HomelabApp
        val vault = app.vault

        // Personal Map Driving Mode: high-frequency GPS while driving (speed camera / checkpoint alerts)
        refreshDrivingModeWorker(app)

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

        // React instantly to Wi-Fi <-> 5G / offline <-> online transitions:
        // cancel stalled SSE socket so it reconnects immediately, and flush offline queue on reconnect.
        netWatchJob = scope.launch {
            var lastEpoch = NetworkMonitor.state.value.epoch
            NetworkMonitor.state.collect { snap ->
                if (snap.epoch == lastEpoch) return@collect
                lastEpoch = snap.epoch
                runCatching { activeSseCall?.cancel() }
                if (snap.online) {
                    delay(1200L)
                    val base = MobileSyncClient.resolveReachableBaseUrl(this@HomelabBackgroundService, vault)
                    if (!base.isNullOrBlank()) {
                        runCatching { OfflineQueue.flush(this@HomelabBackgroundService, base, vault) }
                    }
                }
            }
        }

        geofenceJob = scope.launch {
            while (isActive) {
                if (!NetworkMonitor.state.value.online) {
                    NetworkMonitor.state.first { it.online }
                }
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

        // Worker 1: Persistent SSE Notification Listener (network-aware, zero-WebView cookie store)
        sseJob = scope.launch {
            var backoffMs = 2500L
            while (isActive) {
                if (!NetworkMonitor.state.value.online) {
                    _status.value = _status.value.copy(sseConnected = false)
                    updateServiceNotification("ออฟไลน์ · รอสัญญาณเน็ตกลับมา")
                    NetworkMonitor.state.first { it.online }
                    backoffMs = 1500L
                }

                val tsState = app.tailscale.state.value
                if (tsState.status != TunnelStatus.CONNECTED || tsState.localProxyUrl.isBlank()) {
                    _status.value = _status.value.copy(sseConnected = false)
                    updateServiceNotification("รอเชื่อมต่อ Tailscale...")
                    delay(3500L)
                    continue
                }

                val baseUrl = tsState.localProxyUrl.trimEnd('/')
                var cookie = SessionCookieStore.getCookieHeader(baseUrl)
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
                    cookie = SessionCookieStore.getCookieHeader(baseUrl)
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

                    val call = sseClient.newCall(req)
                    activeSseCall = call
                    call.execute().use { resp ->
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
                            val authRes = AutoAuthClient.ensureSession(baseUrl, app.vault.dashboardPassword, forceRefresh = true)
                            if (authRes.authenticated) {
                                consecutiveAuthFails = 0
                                authPausedByCircuitBreaker = false
                                delay(1500L)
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

                        backoffMs = 2500L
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
                } catch (ce: CancellationException) {
                    throw ce
                } catch (_: Throwable) {
                    // Reconnect on tunnel / network drop
                } finally {
                    activeSseCall = null
                }

                _status.value = _status.value.copy(sseConnected = false)
                if (NetworkMonitor.state.value.online) {
                    delay(backoffMs)
                    backoffMs = (backoffMs * 2).coerceAtMost(25000L)
                }
            }
        }

        // Worker 2: Adaptive Phone Telemetry (15m active / 30m screen-off battery) + Health Connect Sync (30m)
        // Cycle 0 always uses 2 days back so startup immediately delivers today's fresh steps + aggregates.
        syncJob = scope.launch {
            delay(5000L)
            var cycle = 0
            var lastHealthSyncAtMs = 0L
            while (isActive) {
                if (!NetworkMonitor.state.value.online) {
                    NetworkMonitor.state.first { it.online }
                    delay(2000L)
                }
                val tsState = app.tailscale.state.value
                if (tsState.status == TunnelStatus.CONNECTED && tsState.localProxyUrl.isNotBlank()) {
                    val baseUrl = tsState.localProxyUrl
                    val now = System.currentTimeMillis()
                    val needHealth = (cycle == 0) || (now - lastHealthSyncAtMs >= 30L * 60L * 1000L)
                    if (needHealth) lastHealthSyncAtMs = now
                    performFullSync(
                        forceHealth = needHealth,
                        forcePhotos = false,
                        healthDaysBack = if (cycle > 0 && cycle % 16 == 0) 7L else 2L
                    )
                    runCatching { OfflineQueue.flush(this@HomelabBackgroundService, baseUrl, vault) }
                    cycle++

                    val pm = getSystemService(Context.POWER_SERVICE) as? PowerManager
                    val screenOn = pm?.isInteractive == true
                    val charging = PhoneDataProvider.isCharging(this@HomelabBackgroundService)
                    val intervalMin = when {
                        vault.batterySaverMode && !charging -> 30L
                        !screenOn && !charging && !DrivingModeManager.uiState.active -> 30L
                        else -> 15L
                    }
                    delay(intervalMin * 60L * 1000L)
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
                // Also reset if server sequence rotated/restarted lower than stored watermark
                if (latest > 0L && (app.vault.lastNotifEventId <= 0L || latest < app.vault.lastNotifEventId)) {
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
                        } else if (action == "scale.boost") {
                            val secs = params.optInt("seconds", 60).coerceIn(10, 180)
                            ScaleBleScanner.boostScan(this@HomelabBackgroundService, scope, app.vault, secs)
                            val stJson = ScaleBleScanner.statusJson(this@HomelabBackgroundService, app.vault)
                            val permOk = stJson.optBoolean("permissionGranted", false)
                            val btOk = stJson.optBoolean("bluetoothOn", false)
                            val enabledOk = stJson.optBoolean("enabled", false)
                            val ok = enabledOk && permOk && btOk && stJson.optBoolean("scanning", false)
                            val errMsg = when {
                                !enabledOk -> "ผู้ใช้ปิดสวิตช์สแกนเครื่องชั่ง S400 ในตั้งค่าแอป"
                                !permOk -> "ยังไม่ได้รับสิทธิ์ BLUETOOTH_SCAN บนมือถือ (เปิดตั้งค่าแอป -> อนุญาต BLE)"
                                !btOk -> "บลูทูธบนมือถือปิดอยู่"
                                !ok -> "เริ่มสแกน BLE ไม่สำเร็จ (${stJson.optString("scanMode")})"
                                else -> null
                            }
                            PhoneCmdResult(
                                ok = ok,
                                data = stJson,
                                error = errMsg,
                                permissionDenied = !permOk,
                                disabledByUser = !enabledOk
                            )
                        } else if (action == "scale.status") {
                            PhoneCmdResult(
                                ok = true,
                                data = ScaleBleScanner.statusJson(this@HomelabBackgroundService, app.vault)
                            )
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
                val fallbackName = app.vault.cachedPersonaName.ifBlank { "Homelab AI" }
                val title = json.optString("title", fallbackName)
                val body = json.optString("body", "แตะเพื่อเปิดดูรายละเอียด")
                val url = json.optString("url", "/gemini")
                val tag = json.optString("tag", "")
                val extra = json.optJSONObject("extra")

                // Personal Map alerts carry a short sentence to speak aloud (navigation audio stream)
                val speakText = extra?.optString("speak").orEmpty()
                val willSpeak = speakText.isNotBlank() && app.vault.voiceAlertsEnabled
                if (willSpeak) {
                    runCatching { VoiceAlertSpeaker.speak(this, speakText) }
                }

                if (type == "incoming_call") {
                    val callId = extra?.optString("callId").orEmpty().ifBlank { "call_$id" }
                    val callerName = extra?.optString("callerName").orEmpty().ifBlank { fallbackName }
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
                    tag = tag,
                    silent = willSpeak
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
        const val ACTION_REFRESH_DRIVING_MODE = "com.homelab.app.action.REFRESH_DRIVING_MODE"
        const val ACTION_REFRESH_SCALE_BLE = "com.homelab.app.action.REFRESH_SCALE_BLE"
        const val ACTION_BOOST_SCALE_SCAN = "com.homelab.app.action.BOOST_SCALE_SCAN"
        const val EXTRA_BOOST_SECONDS = "boost_seconds"
        const val ACTION_FLUSH_QUEUE = "com.homelab.app.action.FLUSH_QUEUE"
        const val ACTION_STOP = "com.homelab.app.action.STOP_BG"

        // 120s heartbeat (well within server's 300s cap) cuts cellular radio wakeups another 25%
        private const val SSE_HEARTBEAT_SEC = 120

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

        fun refreshDrivingMode(context: Context) {
            val intent = Intent(context, HomelabBackgroundService::class.java).setAction(ACTION_REFRESH_DRIVING_MODE)
            runCatching { ContextCompat.startForegroundService(context, intent) }
        }

        fun refreshScaleBle(context: Context) {
            val intent = Intent(context, HomelabBackgroundService::class.java).setAction(ACTION_REFRESH_SCALE_BLE)
            runCatching { ContextCompat.startForegroundService(context, intent) }
        }

        fun boostScaleScan(context: Context, seconds: Int = 60) {
            val intent = Intent(context, HomelabBackgroundService::class.java)
                .setAction(ACTION_BOOST_SCALE_SCAN)
                .putExtra(EXTRA_BOOST_SECONDS, seconds.coerceIn(10, 180))
            runCatching { ContextCompat.startForegroundService(context, intent) }
        }

        fun flushOfflineQueue(context: Context) {
            val intent = Intent(context, HomelabBackgroundService::class.java).setAction(ACTION_FLUSH_QUEUE)
            runCatching { ContextCompat.startForegroundService(context, intent) }
        }

        fun stop(context: Context) {
            val intent = Intent(context, HomelabBackgroundService::class.java)
            runCatching { context.stopService(intent) }
        }
    }
}
