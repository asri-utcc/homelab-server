package com.homelab.app.core

import android.Manifest
import android.annotation.SuppressLint
import android.app.ActivityManager
import android.content.Context
import android.content.Intent
import android.content.IntentFilter
import android.content.pm.PackageManager
import android.location.Location
import android.location.LocationManager
import android.net.ConnectivityManager
import android.net.NetworkCapabilities
import android.net.wifi.WifiManager
import android.os.BatteryManager
import android.os.Build
import android.os.CancellationSignal
import android.os.Environment
import android.os.PowerManager
import android.os.StatFs
import android.os.SystemClock
import android.provider.Settings
import androidx.core.content.ContextCompat
import com.homelab.app.BuildConfig
import com.homelab.app.context.ScaleBleScanner
import kotlinx.coroutines.suspendCancellableCoroutine
import kotlinx.coroutines.withTimeoutOrNull
import org.json.JSONArray
import org.json.JSONObject
import kotlin.coroutines.resume
import kotlin.math.roundToInt

object TelemetryCollector {

    fun hasLocationPermission(context: Context): Boolean {
        return ContextCompat.checkSelfPermission(context, Manifest.permission.ACCESS_FINE_LOCATION) == PackageManager.PERMISSION_GRANTED ||
            ContextCompat.checkSelfPermission(context, Manifest.permission.ACCESS_COARSE_LOCATION) == PackageManager.PERMISSION_GRANTED
    }

    @SuppressLint("MissingPermission", "HardwareIds")
    suspend fun collect(context: Context, vault: SecureVault): JSONObject {
        val ctx = context.applicationContext
        val obj = JSONObject()

        val androidId = runCatching {
            Settings.Secure.getString(ctx.contentResolver, Settings.Secure.ANDROID_ID)
        }.getOrNull().orEmpty().ifBlank { "android-primary" }

        obj.put("ts", System.currentTimeMillis())
        obj.put("deviceId", androidId)
        obj.put("deviceName", "${Build.MANUFACTURER} ${Build.MODEL}".trim())
        obj.put("manufacturer", Build.MANUFACTURER.orEmpty())
        obj.put("androidVersion", "Android ${Build.VERSION.RELEASE} (API ${Build.VERSION.SDK_INT})")
        obj.put("appVersion", BuildConfig.VERSION_NAME)

        // Battery info
        runCatching {
            val batIntent = ctx.registerReceiver(null, IntentFilter(Intent.ACTION_BATTERY_CHANGED))
            if (batIntent != null) {
                val level = batIntent.getIntExtra(BatteryManager.EXTRA_LEVEL, -1)
                val scale = batIntent.getIntExtra(BatteryManager.EXTRA_SCALE, 100).coerceAtLeast(1)
                if (level >= 0) {
                    obj.put("batteryPct", ((level * 100f) / scale).roundToInt())
                }
                val status = batIntent.getIntExtra(BatteryManager.EXTRA_STATUS, -1)
                val charging = status == BatteryManager.BATTERY_STATUS_CHARGING ||
                    status == BatteryManager.BATTERY_STATUS_FULL
                obj.put("isCharging", charging)
                val plugged = batIntent.getIntExtra(BatteryManager.EXTRA_PLUGGED, 0)
                val chargeType = when (plugged) {
                    BatteryManager.BATTERY_PLUGGED_AC -> "AC"
                    BatteryManager.BATTERY_PLUGGED_USB -> "USB"
                    BatteryManager.BATTERY_PLUGGED_WIRELESS -> "Wireless"
                    else -> if (charging) "Charging" else "Battery"
                }
                obj.put("chargeType", chargeType)
                val tempTenth = batIntent.getIntExtra(BatteryManager.EXTRA_TEMPERATURE, Int.MIN_VALUE)
                if (tempTenth != Int.MIN_VALUE) {
                    obj.put("batteryTempC", tempTenth / 10.0)
                }
                val voltage = batIntent.getIntExtra(BatteryManager.EXTRA_VOLTAGE, -1)
                if (voltage > 0) {
                    obj.put("batteryVoltageMv", voltage)
                }
            }
        }

        // Network & Wi-Fi info
        runCatching {
            val cm = ctx.getSystemService(Context.CONNECTIVITY_SERVICE) as? ConnectivityManager
            val active = cm?.activeNetwork
            val caps = if (active != null) cm.getNetworkCapabilities(active) else null
            val netType = when {
                caps == null -> "Offline"
                caps.hasTransport(NetworkCapabilities.TRANSPORT_WIFI) -> "Wi-Fi"
                caps.hasTransport(NetworkCapabilities.TRANSPORT_CELLULAR) -> "Mobile"
                caps.hasTransport(NetworkCapabilities.TRANSPORT_ETHERNET) -> "Ethernet"
                caps.hasTransport(NetworkCapabilities.TRANSPORT_VPN) -> "VPN"
                else -> "Other"
            }
            obj.put("networkType", netType)

            if (netType == "Wi-Fi") {
                val wm = ctx.getSystemService(Context.WIFI_SERVICE) as? WifiManager
                @Suppress("DEPRECATION")
                val info = wm?.connectionInfo
                if (info != null) {
                    val rawSsid = info.ssid.orEmpty().trim('"')
                    if (rawSsid.isNotBlank() && rawSsid != "<unknown ssid>") {
                        obj.put("wifiSsid", rawSsid)
                    }
                    if (info.rssi in -120..-1) {
                        obj.put("wifiRssi", info.rssi)
                    }
                }
            }
        }

        // RAM info
        runCatching {
            val am = ctx.getSystemService(Context.ACTIVITY_SERVICE) as? ActivityManager
            if (am != null) {
                val mi = ActivityManager.MemoryInfo()
                am.getMemoryInfo(mi)
                val totalMb = (mi.totalMem / (1024 * 1024)).toInt()
                val availMb = (mi.availMem / (1024 * 1024)).toInt()
                obj.put("ramTotalMb", totalMb)
                obj.put("ramUsedMb", (totalMb - availMb).coerceAtLeast(0))
            }
        }

        // Storage info
        runCatching {
            val stat = StatFs(Environment.getDataDirectory().path)
            val totalGb = (stat.totalBytes / (1024.0 * 1024.0 * 1024.0))
            val freeGb = (stat.availableBytes / (1024.0 * 1024.0 * 1024.0))
            obj.put("storageTotalGb", (totalGb * 10).roundToInt() / 10.0)
            obj.put("storageFreeGb", (freeGb * 10).roundToInt() / 10.0)
        }

        // Screen & Uptime
        runCatching {
            val pm = ctx.getSystemService(Context.POWER_SERVICE) as? PowerManager
            if (pm != null) obj.put("screenOn", pm.isInteractive)
            obj.put("uptimeSec", SystemClock.elapsedRealtime() / 1000L)
        }

        // GPS Location (reuse fresh fix < 90s to avoid waking GPS radio needlessly during routine telemetry)
        if (hasLocationPermission(ctx)) {
            val loc = getBestLocation(ctx, allowCachedMaxAgeMs = 90_000L)
            if (loc != null) {
                obj.put("lat", loc.latitude)
                obj.put("lng", loc.longitude)
                obj.put("accuracyM", loc.accuracy.toDouble())
                if (loc.hasAltitude()) obj.put("altitudeM", loc.altitude)
                if (loc.hasSpeed()) obj.put("speedMps", loc.speed.toDouble())
                if (loc.hasBearing()) obj.put("bearing", loc.bearing.toDouble())
                obj.put("locationProvider", loc.provider.orEmpty())
            }
        }

        // Connected Bluetooth devices (including REDMI Watch 6 & future rings)
        val btGranted = BluetoothTrustManager.hasConnectPermission(ctx)
        obj.put("btPermissionGranted", btGranted)
        val btArr = JSONArray()
        if (btGranted) {
            val trustedAddrs = vault.trustedBtDevices.map { it.address.uppercase() }.toSet()
            val trustedNames = vault.trustedBtDevices.map { it.name.lowercase() }.toSet()
            val devices = BluetoothTrustManager.listDevices(ctx)
            for (d in devices) {
                if (!d.connected && !d.isWearable && !d.isRedmiWatch6) continue
                val isTrusted = (d.address.uppercase() in trustedAddrs) || (d.name.lowercase() in trustedNames)
                btArr.put(JSONObject().apply {
                    put("name", d.name)
                    put("address", d.address)
                    put("connected", d.connected)
                    put("bonded", d.bonded)
                    put("wearable", d.isWearable)
                    put("trusted", isTrusted)
                })
            }
        }
        obj.put("connectedBluetooth", btArr)

        // Charging diagnostics (real watts, charger-negotiated limits, plug flapping, OS build)
        runCatching {
            val extra = JSONObject()
            val snap = ChargeDiagnostics.snapshot(ctx).json
            snap.remove("ts")
            extra.put("charge", snap)
            extra.put("plug", ChargeDiagnostics.plugStats())
            extra.put("os", ChargeDiagnostics.osInfo())
            extra.put("scaleBle", ScaleBleScanner.statusJson(ctx, vault))
            ChargeDiagnostics.takeUnsentSession()?.let { extra.put("chargeSession", it) }
            obj.put("extra", extra)
        }

        return obj
    }

    @SuppressLint("MissingPermission")
    suspend fun getBestLocation(ctx: Context, allowCachedMaxAgeMs: Long = 0L): Location? {
        val lm = ctx.getSystemService(Context.LOCATION_SERVICE) as? LocationManager ?: return null

        // Collect best lastKnownLocation first; reuse immediately if fresh enough (saves GPS wakeups!)
        val providers = runCatching { lm.getProviders(true) }.getOrNull().orEmpty()
        var bestCached: Location? = null
        for (p in providers) {
            val loc = runCatching { lm.getLastKnownLocation(p) }.getOrNull() ?: continue
            if (bestCached == null || loc.time > bestCached.time) {
                bestCached = loc
            }
        }
        if (allowCachedMaxAgeMs > 0L && bestCached != null) {
            val ageMs = System.currentTimeMillis() - bestCached.time
            if (ageMs in 0..allowCachedMaxAgeMs && (!bestCached.hasAccuracy() || bestCached.accuracy <= 100f)) {
                return bestCached
            }
        }

        // Try fresh location on API 30+ with a real CancellationSignal so timeout powers GPS off immediately
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.R) {
            val provider = when {
                Build.VERSION.SDK_INT >= Build.VERSION_CODES.S &&
                    lm.isProviderEnabled(LocationManager.FUSED_PROVIDER) -> LocationManager.FUSED_PROVIDER
                lm.isProviderEnabled(LocationManager.GPS_PROVIDER) -> LocationManager.GPS_PROVIDER
                lm.isProviderEnabled(LocationManager.NETWORK_PROVIDER) -> LocationManager.NETWORK_PROVIDER
                else -> null
            }
            if (provider != null) {
                val fresh = withTimeoutOrNull(4500L) {
                    suspendCancellableCoroutine<Location?> { cont ->
                        val cancelSig = CancellationSignal()
                        cont.invokeOnCancellation { runCatching { cancelSig.cancel() } }
                        runCatching {
                            lm.getCurrentLocation(provider, cancelSig, ctx.mainExecutor) { loc ->
                                if (cont.isActive) cont.resume(loc)
                            }
                        }.onFailure {
                            if (cont.isActive) cont.resume(null)
                        }
                    }
                }
                if (fresh != null) return fresh
            }
        }

        return bestCached
    }
}
