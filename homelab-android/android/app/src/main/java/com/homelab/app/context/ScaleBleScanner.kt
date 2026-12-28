package com.homelab.app.context

import android.Manifest
import android.annotation.SuppressLint
import android.bluetooth.BluetoothAdapter
import android.bluetooth.BluetoothManager
import android.bluetooth.le.BluetoothLeScanner
import android.bluetooth.le.ScanCallback
import android.bluetooth.le.ScanFilter
import android.bluetooth.le.ScanResult
import android.bluetooth.le.ScanSettings
import android.content.BroadcastReceiver
import android.content.Context
import android.content.Intent
import android.content.IntentFilter
import android.content.pm.PackageManager
import android.os.Build
import android.os.ParcelUuid
import android.os.SystemClock
import androidx.core.content.ContextCompat
import com.homelab.app.core.MobileSyncClient
import com.homelab.app.core.SecureVault
import com.homelab.app.core.VoiceAlertSpeaker
import kotlinx.coroutines.CoroutineScope
import kotlinx.coroutines.Job
import kotlinx.coroutines.delay
import kotlinx.coroutines.flow.MutableStateFlow
import kotlinx.coroutines.flow.StateFlow
import kotlinx.coroutines.flow.asStateFlow
import kotlinx.coroutines.isActive
import kotlinx.coroutines.launch
import org.json.JSONObject
import java.util.Locale

data class ScaleBleStatus(
    val enabled: Boolean = true,
    val permissionGranted: Boolean = false,
    val bluetoothOn: Boolean = false,
    val scanning: Boolean = false,
    val scanMode: String = "stopped",
    val targetMac: String = "",
    val lastScanStartedAt: Long = 0L,
    val lastScanFailedCode: Int = 0,
    val lastSeenAt: Long = 0L,
    val lastRssi: Int? = null,
    val idlePacketsSeen: Int = 0,
    val dataPacketsSeen: Int = 0,
    val lastUploadAt: Long = 0L,
    val lastUploadOk: Boolean? = null,
    val lastUploadError: String = "",
    val boostUntilAt: Long = 0L,
    val refreshCount: Int = 0
)

object ScaleBleScanner {

    private val FE95_UUID: ParcelUuid = ParcelUuid.fromString("0000fe95-0000-1000-8000-00805f9b34fb")
    private val HEX_CHARS = "0123456789abcdef".toCharArray()
    private val S400_DEVICE_IDS = setOf(0x3BD5, 0x48CF, 0x4FC2)

    private const val DATA_DEDUPE_WINDOW_MS = 5_000L
    private const val HEARTBEAT_WINDOW_MS = 10 * 60_000L
    private const val SPEAK_COOLDOWN_MS = 5 * 60_000L
    // Restart BLE scan every 12 min to stay well below Android's 30-min opportunistic downgrade timeout
    // and way below Android's 5-starts-per-30s scan throttle limit.
    private const val REFRESH_INTERVAL_MS = 12 * 60_000L
    private const val MIN_SCREEN_ON_REFRESH_AGE_MS = 3 * 60_000L
    private const val MIN_RESTART_COOLDOWN_MS = 15_000L

    private val dedupeLock = Any()
    private var lastDataHex: String = ""
    private var lastDataElapsedMs: Long = 0L
    private var lastHeartbeatElapsedMs: Long = 0L
    private var lastHeartbeatHex: String = ""
    private var lastSpokenWeight: Double? = null
    private var lastSpokenElapsedMs: Long = 0L
    private var lastStartElapsedMs: Long = 0L

    @Volatile
    private var activeScanner: BluetoothLeScanner? = null

    @Volatile
    private var activeCallback: ScanCallback? = null

    @Volatile
    private var activeMac: String = ""

    @Volatile
    private var boostActiveUntilElapsedMs: Long = 0L

    private var savedCtx: Context? = null
    private var savedScope: CoroutineScope? = null
    private var savedVault: SecureVault? = null
    private var receiversRegistered = false
    private var refreshJob: Job? = null
    private var boostJob: Job? = null

    private val _status = MutableStateFlow(ScaleBleStatus())
    val statusFlow: StateFlow<ScaleBleStatus> = _status.asStateFlow()

    private val systemReceiver = object : BroadcastReceiver() {
        override fun onReceive(context: Context, intent: Intent?) {
            val action = intent?.action ?: return
            val c = savedCtx ?: return
            val sc = savedScope ?: return
            val v = savedVault ?: return
            if (action == BluetoothAdapter.ACTION_STATE_CHANGED) {
                val st = intent.getIntExtra(BluetoothAdapter.EXTRA_STATE, BluetoothAdapter.ERROR)
                if (st == BluetoothAdapter.STATE_ON && v.scaleBleEnabled) {
                    startScanInternal(c, sc, v, forceLowLatency = isBoostActive())
                } else if (st == BluetoothAdapter.STATE_OFF || st == BluetoothAdapter.STATE_TURNING_OFF) {
                    stopScanOnly()
                    updateStatus(c, v, scanning = false, modeLabel = "bt_off")
                }
            } else if (action == Intent.ACTION_SCREEN_ON && v.scaleBleEnabled) {
                val now = SystemClock.elapsedRealtime()
                val needsRestart = activeCallback == null ||
                    (now - lastStartElapsedMs) >= MIN_SCREEN_ON_REFRESH_AGE_MS
                if (needsRestart && (now - lastStartElapsedMs) >= MIN_RESTART_COOLDOWN_MS) {
                    startScanInternal(c, sc, v, forceLowLatency = isBoostActive())
                }
            }
        }
    }

    private fun isBoostActive(): Boolean =
        boostActiveUntilElapsedMs > SystemClock.elapsedRealtime()

    @SuppressLint("MissingPermission")
    @Synchronized
    fun start(ctx: Context, scope: CoroutineScope, vault: SecureVault) {
        stop()
        val appCtx = ctx.applicationContext
        savedCtx = appCtx
        savedScope = scope
        savedVault = vault

        if (!vault.scaleBleEnabled) {
            updateStatus(appCtx, vault, scanning = false, modeLabel = "disabled")
            return
        }

        registerReceivers(appCtx)
        startScanInternal(appCtx, scope, vault, forceLowLatency = isBoostActive())
        startRefreshWatchdog(appCtx, scope, vault)
    }

    /** Safe to call repeatedly on onStartCommand / permission grants / settings updates. */
    @Synchronized
    fun ensureRunning(ctx: Context, scope: CoroutineScope, vault: SecureVault, forceRestart: Boolean = false) {
        val appCtx = ctx.applicationContext
        savedCtx = appCtx
        savedScope = scope
        savedVault = vault

        if (!vault.scaleBleEnabled) {
            stop()
            updateStatus(appCtx, vault, scanning = false, modeLabel = "disabled")
            return
        }

        registerReceivers(appCtx)
        val wantMac = vault.scaleBleMac.trim().uppercase(Locale.US)
        val alreadyRunning = activeCallback != null && activeScanner != null && activeMac == wantMac
        if (forceRestart || !alreadyRunning) {
            startScanInternal(appCtx, scope, vault, forceLowLatency = isBoostActive())
        } else {
            updateStatus(appCtx, vault, scanning = true, modeLabel = currentModeLabel(vault, isBoostActive()))
        }
        if (refreshJob?.isActive != true) {
            startRefreshWatchdog(appCtx, scope, vault)
        }
    }

    /** Temporarily switches to SCAN_MODE_LOW_LATENCY (100% duty cycle) for a weigh-in. */
    @Synchronized
    fun boostScan(ctx: Context, scope: CoroutineScope, vault: SecureVault, seconds: Int = 60): ScaleBleStatus {
        val appCtx = ctx.applicationContext
        savedCtx = appCtx
        savedScope = scope
        savedVault = vault
        val durSec = seconds.coerceIn(10, 180)
        if (!vault.scaleBleEnabled) {
            updateStatus(appCtx, vault, scanning = false, modeLabel = "disabled")
            return _status.value
        }

        registerReceivers(appCtx)
        boostActiveUntilElapsedMs = SystemClock.elapsedRealtime() + durSec * 1000L
        val boostUntilWall = System.currentTimeMillis() + durSec * 1000L
        _status.value = _status.value.copy(boostUntilAt = boostUntilWall)

        startScanInternal(appCtx, scope, vault, forceLowLatency = true)
        if (refreshJob?.isActive != true) {
            startRefreshWatchdog(appCtx, scope, vault)
        }

        boostJob?.cancel()
        boostJob = scope.launch {
            delay(durSec * 1000L)
            boostActiveUntilElapsedMs = 0L
            _status.value = _status.value.copy(boostUntilAt = 0L)
            val c = savedCtx; val sc = savedScope; val v = savedVault
            if (c != null && sc != null && v != null && v.scaleBleEnabled) {
                startScanInternal(c, sc, v, forceLowLatency = false)
            }
        }
        return _status.value
    }

    private fun registerReceivers(appCtx: Context) {
        if (receiversRegistered) return
        runCatching {
            val filter = IntentFilter().apply {
                addAction(BluetoothAdapter.ACTION_STATE_CHANGED)
                addAction(Intent.ACTION_SCREEN_ON)
            }
            ContextCompat.registerReceiver(
                appCtx,
                systemReceiver,
                filter,
                ContextCompat.RECEIVER_NOT_EXPORTED
            )
            receiversRegistered = true
        }
    }

    private fun startRefreshWatchdog(appCtx: Context, scope: CoroutineScope, vault: SecureVault) {
        refreshJob?.cancel()
        refreshJob = scope.launch {
            while (isActive) {
                delay(REFRESH_INTERVAL_MS)
                val c = savedCtx ?: appCtx
                val v = savedVault ?: vault
                if (!v.scaleBleEnabled) continue
                if (!hasBleScanPermission(c)) {
                    updateStatus(c, v, scanning = false, modeLabel = "no_permission")
                    continue
                }
                startScanInternal(c, scope, v, forceLowLatency = isBoostActive())
            }
        }
    }

    private fun currentModeLabel(vault: SecureVault, forceLowLatency: Boolean): String = when {
        forceLowLatency -> "low_latency"
        vault.batterySaverMode -> "low_power"
        else -> "balanced"
    }

    @SuppressLint("MissingPermission")
    @Synchronized
    private fun startScanInternal(
        appCtx: Context,
        scope: CoroutineScope,
        vault: SecureVault,
        forceLowLatency: Boolean
    ) {
        stopScanOnly()
        if (!vault.scaleBleEnabled) {
            updateStatus(appCtx, vault, scanning = false, modeLabel = "disabled")
            return
        }
        if (!hasBleScanPermission(appCtx)) {
            updateStatus(appCtx, vault, scanning = false, modeLabel = "no_permission")
            return
        }

        val mac = vault.scaleBleMac.trim().uppercase(Locale.US)
        if (!BluetoothAdapter.checkBluetoothAddress(mac)) {
            updateStatus(appCtx, vault, scanning = false, modeLabel = "bad_mac")
            return
        }

        val btManager = appCtx.getSystemService(Context.BLUETOOTH_SERVICE) as? BluetoothManager
        val adapter = btManager?.adapter
        val isEnabled = try {
            adapter?.isEnabled == true
        } catch (_: SecurityException) {
            false
        }
        if (!isEnabled || adapter == null) {
            updateStatus(appCtx, vault, scanning = false, modeLabel = "bt_off")
            return
        }

        val scanner = try {
            adapter.bluetoothLeScanner
        } catch (_: SecurityException) {
            null
        }
        if (scanner == null) {
            updateStatus(appCtx, vault, scanning = false, modeLabel = "no_scanner")
            return
        }

        val callback = object : ScanCallback() {
            override fun onScanResult(callbackType: Int, result: ScanResult?) {
                if (result != null) handleScanResult(appCtx, scope, vault, mac, result)
            }

            override fun onBatchScanResults(results: MutableList<ScanResult>?) {
                results?.forEach { handleScanResult(appCtx, scope, vault, mac, it) }
            }

            override fun onScanFailed(errorCode: Int) {
                activeScanner = null
                activeCallback = null
                _status.value = _status.value.copy(
                    scanning = false,
                    scanMode = "failed_$errorCode",
                    lastScanFailedCode = errorCode
                )
                scope.launch {
                    delay(15_000L)
                    val c = savedCtx; val sc = savedScope; val v = savedVault
                    if (c != null && sc != null && v != null && v.scaleBleEnabled && activeCallback == null) {
                        startScanInternal(c, sc, v, forceLowLatency = isBoostActive())
                    }
                }
            }
        }

        // Dual hardware ScanFilter (OR semantics): matches by MAC AND by any Xiaomi MiBeacon 0xFE95 service data
        // (1-byte wildcard mask 0x00 is universally safe on Qualcomm APCF hardware filters) so screen-off hardware
        // offload works on Android 13-16 regardless of Public vs Random address type.
        val filters = listOf(
            ScanFilter.Builder()
                .setDeviceAddress(mac)
                .build(),
            ScanFilter.Builder()
                .setServiceData(FE95_UUID, byteArrayOf(0), byteArrayOf(0))
                .build()
        )
        val scanModeInt = when {
            forceLowLatency -> ScanSettings.SCAN_MODE_LOW_LATENCY
            vault.batterySaverMode -> ScanSettings.SCAN_MODE_LOW_POWER
            else -> ScanSettings.SCAN_MODE_BALANCED
        }
        val settingsBuilder = ScanSettings.Builder()
            .setScanMode(scanModeInt)
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.M) {
            settingsBuilder
                .setCallbackType(ScanSettings.CALLBACK_TYPE_ALL_MATCHES)
                .setMatchMode(ScanSettings.MATCH_MODE_AGGRESSIVE)
                .setNumOfMatches(ScanSettings.MATCH_NUM_MAX_ADVERTISEMENT)
        }
        val settings = settingsBuilder.build()

        try {
            scanner.startScan(filters, settings, callback)
            activeScanner = scanner
            activeCallback = callback
            activeMac = mac
            lastStartElapsedMs = SystemClock.elapsedRealtime()
            val prev = _status.value
            _status.value = prev.copy(
                enabled = true,
                permissionGranted = true,
                bluetoothOn = true,
                scanning = true,
                scanMode = currentModeLabel(vault, forceLowLatency),
                targetMac = mac,
                lastScanStartedAt = System.currentTimeMillis(),
                lastScanFailedCode = 0,
                refreshCount = prev.refreshCount + 1
            )
        } catch (_: SecurityException) {
            activeScanner = null
            activeCallback = null
            updateStatus(appCtx, vault, scanning = false, modeLabel = "security_err")
        } catch (_: IllegalStateException) {
            activeScanner = null
            activeCallback = null
            updateStatus(appCtx, vault, scanning = false, modeLabel = "illegal_state")
        }
    }

    @SuppressLint("MissingPermission")
    private fun handleScanResult(
        appCtx: Context,
        scope: CoroutineScope,
        vault: SecureVault,
        targetMac: String,
        res: ScanResult
    ) {
        val rawData = try {
            res.scanRecord?.getServiceData(FE95_UUID)
        } catch (_: SecurityException) {
            null
        } ?: return
        if (rawData.size < 5) return

        val rssi = res.rssi
        if (rssi <= -120) return

        val deviceMac = try {
            res.device?.address?.uppercase(Locale.US)
        } catch (_: SecurityException) {
            null
        }.orEmpty()

        val macMatch = deviceMac == targetMac
        val pidMatch = isS400MiBeacon(rawData)
        if (!macMatch && !pidMatch) return
        // If matched via FE95 filter only, verify embedded MAC (when present) or device address
        if (!macMatch && deviceMac.isNotBlank() && !matchesEmbeddedMac(rawData, targetMac)) {
            return
        }

        val hex = rawData.toLowerHex()
        // MiBeacon frame control bit 0x40 (byte 0) indicates encrypted/plain object payload present
        val hasObjects = (rawData[0].toInt() and 0x40) != 0
        val nowElapsed = SystemClock.elapsedRealtime()
        val nowWall = System.currentTimeMillis()

        val cur = _status.value
        _status.value = cur.copy(
            lastSeenAt = nowWall,
            lastRssi = rssi,
            idlePacketsSeen = cur.idlePacketsSeen + if (hasObjects) 0 else 1,
            dataPacketsSeen = cur.dataPacketsSeen + if (hasObjects) 1 else 0
        )

        synchronized(dedupeLock) {
            if (hasObjects) {
                if (hex == lastDataHex && (nowElapsed - lastDataElapsedMs) < DATA_DEDUPE_WINDOW_MS) {
                    return
                }
                lastDataHex = hex
                lastDataElapsedMs = nowElapsed
            } else {
                // Always forward idle beacons immediately if the counter byte changed (proves a weigh-in occurred),
                // otherwise throttle identical idle heartbeats to once per 10 min.
                val sameIdle = hex == lastHeartbeatHex
                if (sameIdle && lastHeartbeatElapsedMs > 0L && (nowElapsed - lastHeartbeatElapsedMs) < HEARTBEAT_WINDOW_MS) {
                    return
                }
                lastHeartbeatHex = hex
                lastHeartbeatElapsedMs = nowElapsed
            }
        }

        val forwardMac = if (macMatch) deviceMac else targetMac
        scope.launch {
            val baseUrl = MobileSyncClient.resolveReachableBaseUrl(appCtx, vault)
            val response = MobileSyncClient.postScaleBle(appCtx, baseUrl, vault, forwardMac, hex, rssi)
            val ok = response?.optBoolean("ok", false) == true
            val err = if (ok) "" else (response?.optString("error").orEmpty().ifBlank { if (baseUrl == null) "queued_offline" else "upload_failed" })
            _status.value = _status.value.copy(
                lastUploadAt = System.currentTimeMillis(),
                lastUploadOk = ok,
                lastUploadError = err
            )
            val savedCount = response?.optInt("saved", 0) ?: 0
            val weight = if (savedCount > 0) extractWeight(response) else null
            if (weight != null && vault.voiceAlertsEnabled && shouldSpeakWeight(weight)) {
                val w = formatWeight(weight)
                runCatching {
                    VoiceAlertSpeaker.speak(appCtx, "บันทึกน้ำหนัก ${w} กิโลกรัมแล้ว")
                }
            }
        }
    }

    private fun isS400MiBeacon(raw: ByteArray): Boolean {
        if (raw.size < 4) return false
        val pid = (raw[2].toInt() and 0xFF) or ((raw[3].toInt() and 0xFF) shl 8)
        return pid in S400_DEVICE_IDS
    }

    private fun matchesEmbeddedMac(raw: ByteArray, targetMac: String): Boolean {
        // Bit 0x10 in frctrl (byte 0) means 6-byte reversed MAC sits at offset 5..10
        if (raw.size < 11 || (raw[0].toInt() and 0x10) == 0) return false
        val bytes = targetMac.split(':').mapNotNull { it.toIntOrNull(16)?.toByte() }
        if (bytes.size != 6) return false
        for (i in 0 until 6) {
            if (raw[5 + i] != bytes[5 - i]) return false
        }
        return true
    }

    private fun updateStatus(ctx: Context, vault: SecureVault, scanning: Boolean, modeLabel: String) {
        val btManager = ctx.getSystemService(Context.BLUETOOTH_SERVICE) as? BluetoothManager
        val btOn = runCatching { btManager?.adapter?.isEnabled == true }.getOrDefault(false)
        _status.value = _status.value.copy(
            enabled = vault.scaleBleEnabled,
            permissionGranted = hasBleScanPermission(ctx),
            bluetoothOn = btOn,
            scanning = scanning,
            scanMode = modeLabel,
            targetMac = vault.scaleBleMac.trim().uppercase(Locale.US)
        )
    }

    fun statusJson(ctx: Context, vault: SecureVault): JSONObject {
        val btManager = ctx.getSystemService(Context.BLUETOOTH_SERVICE) as? BluetoothManager
        val btOn = runCatching { btManager?.adapter?.isEnabled == true }.getOrDefault(false)
        val perm = hasBleScanPermission(ctx)
        val st = _status.value.copy(
            enabled = vault.scaleBleEnabled,
            permissionGranted = perm,
            bluetoothOn = btOn,
            targetMac = vault.scaleBleMac.trim().uppercase(Locale.US)
        )
        return JSONObject().apply {
            put("enabled", st.enabled)
            put("permissionGranted", st.permissionGranted)
            put("bluetoothOn", st.bluetoothOn)
            put("scanning", st.scanning)
            put("scanMode", st.scanMode)
            put("targetMac", st.targetMac)
            put("lastScanStartedAt", st.lastScanStartedAt)
            put("lastScanFailedCode", st.lastScanFailedCode)
            put("lastSeenAt", st.lastSeenAt)
            if (st.lastRssi != null) put("lastRssi", st.lastRssi)
            put("idlePacketsSeen", st.idlePacketsSeen)
            put("dataPacketsSeen", st.dataPacketsSeen)
            put("lastUploadAt", st.lastUploadAt)
            if (st.lastUploadOk != null) put("lastUploadOk", st.lastUploadOk)
            put("lastUploadError", st.lastUploadError)
            put("boostUntilAt", st.boostUntilAt)
            put("refreshCount", st.refreshCount)
        }
    }

    @SuppressLint("MissingPermission")
    @Synchronized
    private fun stopScanOnly() {
        val scanner = activeScanner
        val callback = activeCallback
        activeScanner = null
        activeCallback = null
        activeMac = ""
        synchronized(dedupeLock) {
            lastDataHex = ""
            lastDataElapsedMs = 0L
        }
        if (scanner != null && callback != null) {
            try {
                scanner.stopScan(callback)
            } catch (_: SecurityException) {
            } catch (_: IllegalStateException) {
            }
        }
    }

    @SuppressLint("MissingPermission")
    @Synchronized
    fun stop() {
        refreshJob?.cancel()
        refreshJob = null
        boostJob?.cancel()
        boostJob = null
        boostActiveUntilElapsedMs = 0L
        stopScanOnly()
        if (receiversRegistered) {
            savedCtx?.let { runCatching { it.unregisterReceiver(systemReceiver) } }
            receiversRegistered = false
        }
        _status.value = _status.value.copy(scanning = false, scanMode = "stopped", boostUntilAt = 0L)
        savedCtx = null
        savedScope = null
        savedVault = null
    }

    fun hasBleScanPermission(ctx: Context): Boolean {
        return if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.S) {
            ContextCompat.checkSelfPermission(ctx, Manifest.permission.BLUETOOTH_SCAN) ==
                PackageManager.PERMISSION_GRANTED
        } else {
            ContextCompat.checkSelfPermission(ctx, Manifest.permission.ACCESS_FINE_LOCATION) ==
                PackageManager.PERMISSION_GRANTED
        }
    }

    private fun shouldSpeakWeight(weight: Double): Boolean {
        val now = SystemClock.elapsedRealtime()
        synchronized(dedupeLock) {
            val prev = lastSpokenWeight
            if (prev != null && kotlin.math.abs(prev - weight) < 0.05 && (now - lastSpokenElapsedMs) < SPEAK_COOLDOWN_MS) {
                return false
            }
            lastSpokenWeight = weight
            lastSpokenElapsedMs = now
            return true
        }
    }

    private fun extractWeight(resp: JSONObject?): Double? {
        if (resp == null) return null
        if (!resp.isNull("weight")) {
            val direct = resp.optDouble("weight", Double.NaN)
            if (!direct.isNaN() && direct > 0.0) return direct
        }
        val dataObj = resp.optJSONObject("data")
        if (dataObj != null && !dataObj.isNull("weight")) {
            val nested = dataObj.optDouble("weight", Double.NaN)
            if (!nested.isNaN() && nested > 0.0) return nested
        }
        return null
    }

    private fun formatWeight(weight: Double): String {
        return if (weight % 1.0 == 0.0) {
            weight.toInt().toString()
        } else {
            String.format(Locale.US, "%.2f", weight).trimEnd('0').trimEnd('.')
        }
    }

    private fun ByteArray.toLowerHex(): String {
        val out = CharArray(size * 2)
        for (i in indices) {
            val v = this[i].toInt() and 0xFF
            out[i * 2] = HEX_CHARS[v ushr 4]
            out[i * 2 + 1] = HEX_CHARS[v and 0x0F]
        }
        return String(out)
    }
}
