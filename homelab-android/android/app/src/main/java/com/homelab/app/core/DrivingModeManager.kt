package com.homelab.app.core

import android.annotation.SuppressLint
import android.bluetooth.BluetoothDevice
import android.content.BroadcastReceiver
import android.content.Context
import android.content.Intent
import android.content.IntentFilter
import android.location.Location
import android.location.LocationListener
import android.location.LocationManager
import android.os.BatteryManager
import android.os.Build
import android.os.Bundle
import android.os.Looper
import android.provider.Settings
import androidx.core.content.ContextCompat
import kotlinx.coroutines.CoroutineScope
import kotlinx.coroutines.Job
import kotlinx.coroutines.delay
import kotlinx.coroutines.flow.MutableStateFlow
import kotlinx.coroutines.flow.StateFlow
import kotlinx.coroutines.flow.asStateFlow
import kotlinx.coroutines.isActive
import kotlinx.coroutines.launch
import kotlinx.coroutines.sync.Mutex
import kotlinx.coroutines.sync.withLock
import org.json.JSONArray
import org.json.JSONObject

/**
 * Personal Map "Driving Mode".
 *
 * Normal state: cheap detection only — passive location updates (free, piggy-backs on other
 * apps), a fused probe every ~2.5 min, car-Bluetooth connect events and the server's hint.
 * Driving state: GPS every 2 s, batched to POST /api/mobile/location every few seconds so the
 * server can warn about speed cameras / checkpoints ~2 km ahead in time.
 */
object DrivingModeManager {

    data class DrivingUiState(
        val active: Boolean = false,
        val reason: String = "",
        val sent: Int = 0,
        val lastSpeedKmh: Int? = null,
        val lastError: String = ""
    )

    private data class Fix(
        val ts: Long,
        val lat: Double,
        val lng: Double,
        val acc: Float?,
        val speed: Float?,
        val bearing: Float?,
        val alt: Double?,
        val provider: String
    )

    private const val GPS_INTERVAL_MS = 2000L
    private const val PROBE_INTERVAL_MS = 150_000L
    private const val PROBE_STILL_MS = 300_000L      // after 2 probes in the same spot
    private const val PROBE_ON_WIFI_MS = 600_000L    // on Wi-Fi you're almost always parked; still catches car hotspots
    private const val STILL_RADIUS_M = 150f
    private const val MAX_BUFFER = 400

    private val _uiState = MutableStateFlow(DrivingUiState())
    val uiStateFlow: StateFlow<DrivingUiState> = _uiState.asStateFlow()
    val uiState: DrivingUiState
        get() = _uiState.value

    private var appCtx: Context? = null
    private var vault: SecureVault? = null
    private var scope: CoroutineScope? = null
    private var baseUrlProvider: () -> String = { "" }
    private var onStatus: (String?) -> Unit = {}

    private var probeJob: Job? = null
    private var senderJob: Job? = null
    private val sendMutex = Mutex()
    private val buffer = ArrayDeque<Fix>()

    @Volatile private var active = false
    @Volatile private var serverActive = false
    @Volatile private var carBtConnected = false
    @Volatile private var intervalSec = 4
    @Volatile private var speedThresholdKmh = 20f
    @Volatile private var exitMin = 5
    @Volatile private var lastMoveAt = 0L
    private var lastProbe: Location? = null
    private var lastActiveFix: Location? = null
    @Volatile private var stillProbes = 0

    private val gpsListener = object : LocationListener {
        override fun onLocationChanged(location: Location) = onLocation(location, true)
        @Deprecated("Deprecated in Java")
        override fun onStatusChanged(provider: String?, status: Int, extras: Bundle?) {}
        override fun onProviderEnabled(provider: String) {}
        override fun onProviderDisabled(provider: String) {}
    }
    private val passiveListener = object : LocationListener {
        override fun onLocationChanged(location: Location) = onLocation(location, false)
        @Deprecated("Deprecated in Java")
        override fun onStatusChanged(provider: String?, status: Int, extras: Bundle?) {}
        override fun onProviderEnabled(provider: String) {}
        override fun onProviderDisabled(provider: String) {}
    }

    private val btReceiver = object : BroadcastReceiver() {
        @SuppressLint("MissingPermission")
        override fun onReceive(context: Context, intent: Intent) {
            val device: BluetoothDevice? = if (Build.VERSION.SDK_INT >= 33) {
                intent.getParcelableExtra(BluetoothDevice.EXTRA_DEVICE, BluetoothDevice::class.java)
            } else {
                @Suppress("DEPRECATION")
                intent.getParcelableExtra(BluetoothDevice.EXTRA_DEVICE)
            }
            val name = runCatching { device?.name }.getOrNull().orEmpty()
            if (!isCarName(name)) return
            when (intent.action) {
                BluetoothDevice.ACTION_ACL_CONNECTED -> {
                    carBtConnected = true
                    lastMoveAt = System.currentTimeMillis()
                    enter("car_bluetooth")
                }
                BluetoothDevice.ACTION_ACL_DISCONNECTED -> {
                    carBtConnected = false
                    // keep driving mode until movement stops (exit timer handles it)
                }
            }
        }
    }

    private fun isCarName(name: String): Boolean {
        if (name.isBlank()) return false
        val list = vault?.carBluetoothNames.orEmpty()
        return list.any { name.contains(it, ignoreCase = true) }
    }

    fun hasLocationPermission(ctx: Context) = TelemetryCollector.hasLocationPermission(ctx)

    @SuppressLint("MissingPermission")
    @Synchronized
    fun start(
        context: Context,
        scope: CoroutineScope,
        vault: SecureVault,
        baseUrlProvider: () -> String,
        onStatus: (String?) -> Unit
    ) {
        if (appCtx != null) return
        val ctx = context.applicationContext
        if (!vault.drivingModeEnabled || !vault.telemetrySyncEnabled || !hasLocationPermission(ctx)) return
        appCtx = ctx
        this.vault = vault
        this.scope = scope
        this.baseUrlProvider = baseUrlProvider
        this.onStatus = onStatus

        val lm = ctx.getSystemService(Context.LOCATION_SERVICE) as? LocationManager
        runCatching {
            lm?.requestLocationUpdates(LocationManager.PASSIVE_PROVIDER, 5000L, 0f, passiveListener, Looper.getMainLooper())
        }
        runCatching {
            val filter = IntentFilter().apply {
                addAction(BluetoothDevice.ACTION_ACL_CONNECTED)
                addAction(BluetoothDevice.ACTION_ACL_DISCONNECTED)
            }
            ContextCompat.registerReceiver(ctx, btReceiver, filter, ContextCompat.RECEIVER_NOT_EXPORTED)
        }
        probeJob = scope.launch {
            delay(20_000L)
            while (isActive) {
                if (vault.drivingModeEnabled == false || !vault.telemetrySyncEnabled) {
                    stop()
                    break
                }
                if (!active) runCatching { probe() }
                checkExit()
                delay(if (active) 30_000L else nextProbeDelayMs(ctx))
            }
        }
    }

    @Synchronized
    fun stop() {
        val ctx = appCtx ?: return
        if (active) {
            active = false
            val lmActive = ctx.getSystemService(Context.LOCATION_SERVICE) as? LocationManager
            runCatching { lmActive?.removeUpdates(gpsListener) }
            senderJob?.cancel()
            senderJob = null
            _uiState.value = _uiState.value.copy(active = false, reason = "")
            onStatus(null)
        }
        probeJob?.cancel()
        probeJob = null
        lastActiveFix = null
        val lm = ctx.getSystemService(Context.LOCATION_SERVICE) as? LocationManager
        runCatching { lm?.removeUpdates(passiveListener) }
        runCatching { ctx.unregisterReceiver(btReceiver) }
        val remaining: List<Fix> = synchronized(buffer) {
            if (buffer.isEmpty()) emptyList()
            else buffer.toList().also { buffer.clear() }
        }
        if (remaining.isNotEmpty() && vault?.offlineQueueEnabled != false) {
            OfflineQueue.enqueue(ctx, "/api/mobile/location", buildBatchBody(remaining))
        }
        appCtx = null
    }

    /** Hint returned by /api/mobile/telemetry and /api/mobile/location (`driving` object). */
    fun onServerHint(json: JSONObject?) {
        if (json == null) return
        serverActive = json.optBoolean("active", false)
        json.optInt("intervalSec", 0).takeIf { it in 2..30 }?.let { intervalSec = it }
        json.optDouble("speedKmh", Double.NaN).takeIf { !it.isNaN() && it in 5.0..80.0 }?.let { speedThresholdKmh = it.toFloat() }
        json.optInt("exitMin", 0).takeIf { it in 1..30 }?.let { exitMin = it }
        json.optJSONArray("carBluetooth")?.let { arr ->
            val names = (0 until arr.length()).map { arr.optString(it).trim() }.filter { it.isNotEmpty() }
            if (names != vault?.carBluetoothNames) vault?.carBluetoothNames = names
        }
        if (serverActive && !active && appCtx != null) {
            lastMoveAt = System.currentTimeMillis()
            enter("server")
        }
    }

    /** Battery: back off while parked; car Bluetooth, passive fixes and the server hint still enter instantly. */
    private fun nextProbeDelayMs(ctx: Context): Long = when {
        carBtConnected -> PROBE_INTERVAL_MS
        PhoneDataProvider.isOnWifi(ctx) -> PROBE_ON_WIFI_MS
        stillProbes >= 2 -> PROBE_STILL_MS
        else -> PROBE_INTERVAL_MS
    }

    private suspend fun probe() {
        val ctx = appCtx ?: return
        val maxCacheAge = if (NetworkMonitor.state.value.isWifi) 60_000L else 15_000L
        val loc = TelemetryCollector.getBestLocation(ctx, allowCachedMaxAgeMs = maxCacheAge) ?: return
        val prev = lastProbe
        lastProbe = loc
        stillProbes = if (prev != null && prev.distanceTo(loc) < STILL_RADIUS_M) stillProbes + 1 else 0
        var kmh: Float? = if (loc.hasSpeed()) loc.speed * 3.6f else null
        if ((kmh == null || kmh < speedThresholdKmh) && prev != null) {
            val dt = (loc.time - prev.time) / 1000f
            if (dt in 20f..600f && loc.accuracy < 80 && prev.accuracy < 80) {
                val derived = prev.distanceTo(loc) / dt * 3.6f
                if (derived > (kmh ?: 0f)) kmh = derived
            }
        }
        if (kmh != null && kmh >= speedThresholdKmh) {
            lastMoveAt = System.currentTimeMillis()
            enter("speed")
            onLocation(loc, false)
        }
    }

    private fun onLocation(loc: Location, fromGps: Boolean) {
        var kmh = if (loc.hasSpeed()) loc.speed * 3.6f else null
        if (kmh == null && active) {
            val prevFix = lastActiveFix
            if (prevFix != null) {
                val dt = (loc.time - prevFix.time) / 1000f
                if (dt in 1f..30f && loc.accuracy < 40 && prevFix.accuracy < 40) {
                    kmh = prevFix.distanceTo(loc) / dt * 3.6f
                }
            }
        }
        if (kmh != null && kmh >= speedThresholdKmh && loc.accuracy < 60) {
            lastMoveAt = System.currentTimeMillis()
            if (!active) enter("speed")
        }
        if (!active) return
        if (!fromGps && loc.provider == LocationManager.GPS_PROVIDER) return // already delivered by our own listener
        if (loc.hasAccuracy() && loc.accuracy > 50f) return // cell/Wi-Fi fixes would fake speed & heading
        lastActiveFix = loc
        var dropped: List<Fix> = emptyList()
        synchronized(buffer) {
            buffer.addLast(
                Fix(
                    ts = loc.time.takeIf { it > 0 } ?: System.currentTimeMillis(),
                    lat = loc.latitude,
                    lng = loc.longitude,
                    acc = if (loc.hasAccuracy()) loc.accuracy else null,
                    speed = if (loc.hasSpeed()) loc.speed else null,
                    bearing = if (loc.hasBearing()) loc.bearing else null,
                    alt = if (loc.hasAltitude()) loc.altitude else null,
                    provider = loc.provider.orEmpty()
                )
            )
            if (buffer.size > MAX_BUFFER) {
                val overflow = ArrayList<Fix>(buffer.size - MAX_BUFFER)
                while (buffer.size > MAX_BUFFER) {
                    overflow.add(buffer.removeFirst())
                }
                dropped = overflow
            }
        }
        if (dropped.isNotEmpty() && vault?.offlineQueueEnabled != false) {
            appCtx?.let { ctx ->
                OfflineQueue.enqueue(ctx, "/api/mobile/location", buildBatchBody(dropped))
            }
        }
        _uiState.value = _uiState.value.copy(lastSpeedKmh = kmh?.toInt())
    }

    @SuppressLint("MissingPermission")
    @Synchronized
    private fun enter(reason: String) {
        val ctx = appCtx ?: return
        if (active) return
        val lm = ctx.getSystemService(Context.LOCATION_SERVICE) as? LocationManager ?: return
        val provider = if (lm.isProviderEnabled(LocationManager.GPS_PROVIDER)) LocationManager.GPS_PROVIDER else LocationManager.FUSED_PROVIDER.takeIf {
            Build.VERSION.SDK_INT >= Build.VERSION_CODES.S && lm.isProviderEnabled(it)
        } ?: return
        val ok = runCatching {
            lm.requestLocationUpdates(provider, GPS_INTERVAL_MS, 0f, gpsListener, Looper.getMainLooper())
        }.isSuccess
        if (!ok) return
        active = true
        lastActiveFix = null
        if (lastMoveAt == 0L) lastMoveAt = System.currentTimeMillis()
        _uiState.value = _uiState.value.copy(active = true, reason = reason, lastError = "")
        onStatus("🚗 โหมดขับรถ: ส่งพิกัดทุก ${intervalSec} วิ · เตือนกล้อง/ด่านล่วงหน้า")
        senderJob?.cancel()
        senderJob = scope?.launch {
            while (isActive && active) {
                delay(intervalSec * 1000L)
                flush()
                checkExit()
            }
        }
    }

    @Synchronized
    private fun exit() {
        val ctx = appCtx ?: return
        if (!active) return
        active = false
        lastActiveFix = null
        val lm = ctx.getSystemService(Context.LOCATION_SERVICE) as? LocationManager
        runCatching { lm?.removeUpdates(gpsListener) }
        senderJob?.cancel()
        senderJob = null
        scope?.launch { flush() }
        _uiState.value = _uiState.value.copy(active = false, reason = "")
        onStatus(null)
    }

    private fun checkExit() {
        if (!active) return
        val idleMs = System.currentTimeMillis() - lastMoveAt
        if (!carBtConnected && !serverActive && idleMs > exitMin * 60_000L) exit()
        // Server stays "active" for a few minutes after the last fast fix; never let a stale hint pin GPS on forever
        if (idleMs > (exitMin + 10) * 60_000L && !carBtConnected) exit()
    }

    private fun buildBatchBody(batch: List<Fix>): String {
        val ctx = appCtx
        val v = vault
        return JSONObject().apply {
            put(
                "deviceId",
                runCatching {
                    ctx?.let { Settings.Secure.getString(it.contentResolver, Settings.Secure.ANDROID_ID) }
                }.getOrNull().orEmpty().ifBlank { "android-primary" }
            )
            ctx?.let { batteryPct(it) }?.let { put("batteryPct", it) }
            if (carBtConnected && v != null) put("connectedBluetooth", JSONArray(v.carBluetoothNames))
            put("fixes", JSONArray().apply {
                batch.forEach { f ->
                    put(JSONObject().apply {
                        put("ts", f.ts)
                        put("lat", f.lat)
                        put("lng", f.lng)
                        f.acc?.let { put("accuracyM", it.toDouble()) }
                        f.speed?.let { put("speedMps", it.toDouble()) }
                        f.bearing?.let { put("bearing", it.toDouble()) }
                        f.alt?.let { put("altitudeM", it) }
                        put("provider", f.provider)
                    })
                }
            })
        }.toString()
    }

    private suspend fun flush() {
        val ctx = appCtx ?: return
        val v = vault ?: return
        val base = baseUrlProvider().trimEnd('/')
        if (base.isBlank()) return
        sendMutex.withLock {
            val batch: List<Fix> = synchronized(buffer) {
                val n = minOf(buffer.size, 60)
                List(n) { buffer.removeFirst() }
            }
            if (batch.isEmpty()) return
            val bodyJson = buildBatchBody(batch)
            val (ok, res) = MobileSyncClient.postLocationBatch(base, bodyJson, v)
            if (ok) {
                _uiState.value = _uiState.value.copy(sent = _uiState.value.sent + batch.size, lastError = "")
                runCatching { onServerHint(JSONObject(res).optJSONObject("driving")) }
                OfflineQueue.flush(ctx, base, v)
            } else {
                if (v.offlineQueueEnabled) {
                    OfflineQueue.enqueue(ctx, "/api/mobile/location", bodyJson)
                }
                _uiState.value = _uiState.value.copy(lastError = res.take(80))
            }
        }
    }

    private fun batteryPct(ctx: Context): Int? = runCatching {
        val bm = ctx.getSystemService(Context.BATTERY_SERVICE) as BatteryManager
        bm.getIntProperty(BatteryManager.BATTERY_PROPERTY_CAPACITY).takeIf { it in 0..100 }
    }.getOrNull()
}
