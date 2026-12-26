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
import kotlinx.coroutines.launch
import java.util.Locale

object ScaleBleScanner {

    private val FE95_UUID: ParcelUuid = ParcelUuid.fromString("0000fe95-0000-1000-8000-00805f9b34fb")
    private val HEX_CHARS = "0123456789abcdef".toCharArray()
    private const val DEDUPE_WINDOW_MS = 30_000L
    private const val HEARTBEAT_WINDOW_MS = 10 * 60_000L
    private const val SPEAK_COOLDOWN_MS = 5 * 60_000L

    private val dedupeLock = Any()
    private var lastHex: String = ""
    private var lastSeenElapsedMs: Long = 0L
    private var lastHeartbeatElapsedMs: Long = 0L
    private var lastSpokenWeight: Double? = null
    private var lastSpokenElapsedMs: Long = 0L

    @Volatile
    private var activeScanner: BluetoothLeScanner? = null

    @Volatile
    private var activeCallback: ScanCallback? = null

    private var savedCtx: Context? = null
    private var savedScope: CoroutineScope? = null
    private var savedVault: SecureVault? = null
    private var btStateReceiverRegistered = false

    private val btStateReceiver = object : BroadcastReceiver() {
        override fun onReceive(context: Context, intent: Intent?) {
            if (intent?.action != BluetoothAdapter.ACTION_STATE_CHANGED) return
            val st = intent.getIntExtra(BluetoothAdapter.EXTRA_STATE, BluetoothAdapter.ERROR)
            if (st == BluetoothAdapter.STATE_ON) {
                val c = savedCtx; val sc = savedScope; val v = savedVault
                if (c != null && sc != null && v != null && v.scaleBleEnabled) {
                    startScanInternal(c, sc, v)
                }
            } else if (st == BluetoothAdapter.STATE_OFF || st == BluetoothAdapter.STATE_TURNING_OFF) {
                stopScanOnly()
            }
        }
    }

    @SuppressLint("MissingPermission")
    @Synchronized
    fun start(ctx: Context, scope: CoroutineScope, vault: SecureVault) {
        stop()
        if (!vault.scaleBleEnabled) return

        val appCtx = ctx.applicationContext
        savedCtx = appCtx
        savedScope = scope
        savedVault = vault

        if (!btStateReceiverRegistered) {
            runCatching {
                ContextCompat.registerReceiver(
                    appCtx,
                    btStateReceiver,
                    IntentFilter(BluetoothAdapter.ACTION_STATE_CHANGED),
                    ContextCompat.RECEIVER_NOT_EXPORTED
                )
                btStateReceiverRegistered = true
            }
        }

        startScanInternal(appCtx, scope, vault)
    }

    @SuppressLint("MissingPermission")
    @Synchronized
    private fun startScanInternal(appCtx: Context, scope: CoroutineScope, vault: SecureVault) {
        stopScanOnly()
        if (!vault.scaleBleEnabled) return
        if (!hasBleScanPermission(appCtx)) return

        val mac = vault.scaleBleMac.trim().uppercase(Locale.US)
        if (!BluetoothAdapter.checkBluetoothAddress(mac)) return

        val btManager = appCtx.getSystemService(Context.BLUETOOTH_SERVICE) as? BluetoothManager ?: return
        val adapter = btManager.adapter ?: return
        val isEnabled = try {
            adapter.isEnabled
        } catch (_: SecurityException) {
            false
        }
        if (!isEnabled) return

        val scanner = try {
            adapter.bluetoothLeScanner
        } catch (_: SecurityException) {
            null
        } ?: return

        val callback = object : ScanCallback() {
            override fun onScanResult(callbackType: Int, result: ScanResult?) {
                val res = result ?: return
                val rawData = try {
                    res.scanRecord?.getServiceData(FE95_UUID)
                } catch (_: SecurityException) {
                    null
                } ?: return
                if (rawData.isEmpty()) return

                val rssi = res.rssi
                if (rssi <= -120) return

                val hex = rawData.toLowerHex()
                // MiBeacon frame control bit 0x40 (byte 0) indicates encrypted/plain object payload present
                val hasObjects = rawData.isNotEmpty() && (rawData[0].toInt() and 0x40) != 0
                val now = SystemClock.elapsedRealtime()
                synchronized(dedupeLock) {
                    if (hasObjects) {
                        if (hex == lastHex && (now - lastSeenElapsedMs) < DEDUPE_WINDOW_MS) {
                            return
                        }
                        lastHex = hex
                        lastSeenElapsedMs = now
                    } else {
                        if (lastHeartbeatElapsedMs > 0L && (now - lastHeartbeatElapsedMs) < HEARTBEAT_WINDOW_MS) {
                            return
                        }
                        lastHeartbeatElapsedMs = now
                    }
                }

                val deviceMac = try {
                    res.device?.address?.uppercase(Locale.US)
                } catch (_: SecurityException) {
                    null
                }?.takeIf { it.isNotBlank() } ?: mac

                scope.launch {
                    val baseUrl = MobileSyncClient.resolveReachableBaseUrl(appCtx, vault)
                    val response = MobileSyncClient.postScaleBle(appCtx, baseUrl, vault, deviceMac, hex, rssi)
                    val savedCount = response?.optInt("saved", 0) ?: 0
                    val weight = if (savedCount > 0) extractWeight(response) else null
                    if (weight != null && vault.voiceAlertsEnabled && shouldSpeakWeight(weight)) {
                        val w = formatWeight(weight)
                        runCatching {
                            VoiceAlertSpeaker.speak(appCtx, "น้ำหนัก ${w} กิโลกรัมครับ")
                        }
                    }
                }
            }
        }

        val filters = listOf(
            ScanFilter.Builder()
                .setDeviceAddress(mac)
                .build()
        )
        val settings = ScanSettings.Builder()
            // Battery: this scan runs 24/7. LOW_POWER (0.5 s window every 5 s) relies on the scale advertising repeatedly after a weigh-in
            .setScanMode(ScanSettings.SCAN_MODE_LOW_POWER)
            .build()

        try {
            scanner.startScan(filters, settings, callback)
            activeScanner = scanner
            activeCallback = callback
        } catch (_: SecurityException) {
            activeScanner = null
            activeCallback = null
        } catch (_: IllegalStateException) {
            activeScanner = null
            activeCallback = null
        }
    }

    @SuppressLint("MissingPermission")
    @Synchronized
    private fun stopScanOnly() {
        val scanner = activeScanner
        val callback = activeCallback
        activeScanner = null
        activeCallback = null
        synchronized(dedupeLock) {
            lastHex = ""
            lastSeenElapsedMs = 0L
            lastHeartbeatElapsedMs = 0L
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
        stopScanOnly()
        if (btStateReceiverRegistered) {
            savedCtx?.let { runCatching { it.unregisterReceiver(btStateReceiver) } }
            btStateReceiverRegistered = false
        }
        savedCtx = null
        savedScope = null
        savedVault = null
    }

    private fun hasBleScanPermission(ctx: Context): Boolean {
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

    private fun extractWeight(resp: org.json.JSONObject?): Double? {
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
