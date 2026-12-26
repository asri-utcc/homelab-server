package com.homelab.app.core

import android.annotation.SuppressLint
import android.content.Context
import android.content.Intent
import android.content.IntentFilter
import android.os.BatteryManager
import android.os.Build
import android.os.PowerManager
import android.os.SystemClock
import kotlinx.coroutines.CoroutineScope
import kotlinx.coroutines.Job
import kotlinx.coroutines.delay
import kotlinx.coroutines.isActive
import kotlinx.coroutines.launch
import org.json.JSONArray
import org.json.JSONObject
import java.io.File
import kotlin.math.abs
import kotlin.math.roundToInt

/**
 * Charging diagnostics: real watts into the battery (CURRENT_NOW × voltage), what the charger
 * negotiated (hidden max_charging_current/voltage extras), plug flapping (loose port/cable) and
 * best-effort sysfs reads. Used to tell charger vs cable vs phone port vs software apart.
 */
object ChargeDiagnostics {

    data class Snapshot(
        val ts: Long,
        val levelPct: Int?,
        val status: String,
        val plugged: String,
        val currentMa: Int?,
        val voltageMv: Int?,
        val watts: Double?,
        val maxChargerMa: Int?,
        val maxChargerMv: Int?,
        val tempC: Double?,
        val screenOn: Boolean,
        val json: JSONObject
    )

    private const val SESSION_WARMUP_MS = 20_000L
    private const val SESSION_SAMPLES = 30
    private const val SESSION_INTERVAL_MS = 2_000L
    private const val PLUG_EVENT_KEEP_MS = 24 * 60 * 60 * 1000L

    private val plugEvents = ArrayDeque<Pair<Long, Boolean>>() // (ts, connected)
    private var sessionJob: Job? = null
    @Volatile private var lastSession: JSONObject? = null

    @Volatile private var lastSessionSent = true

    /** Latest plug-in session summary (kept until the next one replaces it). */
    fun lastSessionJson(): JSONObject? = lastSession

    /** The newest session if it has not been uploaded yet; marks it as sent. */
    @Synchronized
    fun takeUnsentSession(): JSONObject? {
        if (lastSessionSent) return null
        lastSessionSent = true
        return lastSession
    }

    @SuppressLint("PrivateApi")
    private fun sysProp(key: String): String = runCatching {
        val c = Class.forName("android.os.SystemProperties")
        c.getMethod("get", String::class.java).invoke(null, key) as? String
    }.getOrNull().orEmpty()

    fun osInfo(): JSONObject = JSONObject().apply {
        put("display", Build.DISPLAY.orEmpty())
        put("incremental", Build.VERSION.INCREMENTAL.orEmpty())
        put("securityPatch", Build.VERSION.SECURITY_PATCH.orEmpty())
        put("model", Build.MODEL.orEmpty())
        put("device", Build.DEVICE.orEmpty())
        sysProp("ro.mi.os.version.name").takeIf { it.isNotBlank() }?.let { put("hyperOs", it) }
        sysProp("ro.mi.os.version.incremental").takeIf { it.isNotBlank() }?.let { put("hyperOsBuild", it) }
        sysProp("ro.miui.ui.version.name").takeIf { it.isNotBlank() }?.let { put("miui", it) }
    }

    /** CURRENT_NOW is µA on most phones but mA on some; positive = into battery after normalising. */
    private fun normaliseCurrentMa(raw: Int, charging: Boolean): Int? {
        if (raw == Int.MIN_VALUE || raw == 0) return null
        val ma = if (abs(raw) > 30_000) raw / 1000 else raw
        // Some kernels report charging current as negative; flip so "into battery" is positive while charging.
        return if (charging && ma < 0) -ma else ma
    }

    fun snapshot(context: Context): Snapshot {
        val ctx = context.applicationContext
        val bm = ctx.getSystemService(Context.BATTERY_SERVICE) as? BatteryManager
        val i: Intent? = ctx.registerReceiver(null, IntentFilter(Intent.ACTION_BATTERY_CHANGED))
        val o = JSONObject()

        val level = i?.getIntExtra(BatteryManager.EXTRA_LEVEL, -1) ?: -1
        val scale = (i?.getIntExtra(BatteryManager.EXTRA_SCALE, 100) ?: 100).coerceAtLeast(1)
        val levelPct = if (level >= 0) ((level * 100f) / scale).roundToInt() else null
        val statusInt = i?.getIntExtra(BatteryManager.EXTRA_STATUS, -1) ?: -1
        val status = when (statusInt) {
            BatteryManager.BATTERY_STATUS_CHARGING -> "charging"
            BatteryManager.BATTERY_STATUS_DISCHARGING -> "discharging"
            BatteryManager.BATTERY_STATUS_FULL -> "full"
            BatteryManager.BATTERY_STATUS_NOT_CHARGING -> "not_charging"
            else -> "unknown"
        }
        val plugged = when (i?.getIntExtra(BatteryManager.EXTRA_PLUGGED, 0) ?: 0) {
            BatteryManager.BATTERY_PLUGGED_AC -> "AC"
            BatteryManager.BATTERY_PLUGGED_USB -> "USB"
            BatteryManager.BATTERY_PLUGGED_WIRELESS -> "Wireless"
            8 -> "Dock"
            else -> "none"
        }
        val health = when (i?.getIntExtra(BatteryManager.EXTRA_HEALTH, -1) ?: -1) {
            BatteryManager.BATTERY_HEALTH_GOOD -> "good"
            BatteryManager.BATTERY_HEALTH_OVERHEAT -> "overheat"
            BatteryManager.BATTERY_HEALTH_DEAD -> "dead"
            BatteryManager.BATTERY_HEALTH_OVER_VOLTAGE -> "over_voltage"
            BatteryManager.BATTERY_HEALTH_UNSPECIFIED_FAILURE -> "failure"
            BatteryManager.BATTERY_HEALTH_COLD -> "cold"
            else -> "unknown"
        }
        val charging = statusInt == BatteryManager.BATTERY_STATUS_CHARGING
        val voltageMv = i?.getIntExtra(BatteryManager.EXTRA_VOLTAGE, -1)?.takeIf { it > 0 }
        val tempC = i?.getIntExtra(BatteryManager.EXTRA_TEMPERATURE, Int.MIN_VALUE)
            ?.takeIf { it != Int.MIN_VALUE }?.let { it / 10.0 }

        val currentMa = bm?.getIntProperty(BatteryManager.BATTERY_PROPERTY_CURRENT_NOW)?.let { normaliseCurrentMa(it, charging) }
        val currentAvgMa = bm?.getIntProperty(BatteryManager.BATTERY_PROPERTY_CURRENT_AVERAGE)?.let { normaliseCurrentMa(it, charging) }
        val watts = if (currentMa != null && voltageMv != null) (currentMa * voltageMv) / 1_000_000.0 else null

        // Hidden extras on ACTION_BATTERY_CHANGED: what the charger/cable negotiated (µA / µV)
        val maxChargerUa = i?.getIntExtra("max_charging_current", -1)?.takeIf { it > 0 }
        val maxChargerUv = i?.getIntExtra("max_charging_voltage", -1)?.takeIf { it > 0 }
        val maxChargerMa = maxChargerUa?.let { if (it > 30_000) it / 1000 else it }
        val maxChargerMv = maxChargerUv?.let { if (it > 30_000) it / 1000 else it }

        o.put("ts", System.currentTimeMillis())
        levelPct?.let { o.put("levelPct", it) }
        o.put("status", status)
        o.put("plugged", plugged)
        o.put("health", health)
        currentMa?.let { o.put("currentMa", it) }
        currentAvgMa?.let { o.put("currentAvgMa", it) }
        voltageMv?.let { o.put("voltageMv", it) }
        watts?.let { o.put("watts", (it * 10).roundToInt() / 10.0) }
        maxChargerMa?.let { o.put("maxChargerMa", it) }
        maxChargerMv?.let { o.put("maxChargerMv", it) }
        if (maxChargerMa != null && maxChargerMv != null) {
            o.put("maxChargerW", ((maxChargerMa.toLong() * maxChargerMv) / 100_000L) / 10.0)
        }
        tempC?.let { o.put("tempC", it) }
        i?.getStringExtra(BatteryManager.EXTRA_TECHNOLOGY)?.let { o.put("technology", it) }
        i?.getIntExtra("invalid_charger", 0)?.takeIf { it != 0 }?.let { o.put("invalidCharger", it) }
        if (Build.VERSION.SDK_INT >= 34) {
            i?.getIntExtra(BatteryManager.EXTRA_CYCLE_COUNT, -1)?.takeIf { it >= 0 }?.let { o.put("cycleCount", it) }
            i?.getIntExtra(BatteryManager.EXTRA_CHARGING_STATUS, -1)?.takeIf { it >= 0 }?.let {
                o.put("chargingPolicy", when (it) {
                    1 -> "normal"
                    2 -> "too_cold"
                    3 -> "too_hot"
                    4 -> "long_life"
                    5 -> "adaptive"
                    else -> "code_$it"
                })
            }
        }
        bm?.getIntProperty(BatteryManager.BATTERY_PROPERTY_CHARGE_COUNTER)?.takeIf { it > 0 }?.let { o.put("chargeCounterUah", it) }
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.P) {
            bm?.computeChargeTimeRemaining()?.takeIf { it > 0 }?.let { o.put("chargeTimeRemainingSec", it / 1000) }
        }
        val pm = ctx.getSystemService(Context.POWER_SERVICE) as? PowerManager
        val screenOn = pm?.isInteractive == true
        o.put("screenOn", screenOn)
        pm?.let {
            o.put("powerSave", it.isPowerSaveMode)
            if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.Q) o.put("thermalStatus", it.currentThermalStatus)
        }

        return Snapshot(
            ts = System.currentTimeMillis(),
            levelPct = levelPct,
            status = status,
            plugged = plugged,
            currentMa = currentMa,
            voltageMv = voltageMv,
            watts = watts,
            maxChargerMa = maxChargerMa,
            maxChargerMv = maxChargerMv,
            tempC = tempC,
            screenOn = screenOn,
            json = o
        )
    }

    /** Best effort: most sysfs nodes are SELinux-blocked for apps, so this records what is readable. */
    fun readSysfs(): JSONObject {
        val out = JSONObject()
        val wanted = setOf(
            "type", "real_type", "usb_type", "quick_charge_type", "pd_authentication", "pd_active",
            "power_max", "apdo_max", "input_current_limit", "input_current_now", "input_voltage_now",
            "voltage_now", "current_now", "current_max", "voltage_max", "constant_charge_current",
            "typec_mode", "typec_cc_orientation", "cc_orientation", "online", "present", "charge_type",
            "health", "cycle_count", "charge_full", "charge_full_design", "soh", "input_suspend",
            "authentic", "verify_process", "fastchg_mode", "smart_batt", "night_charging"
        )
        val root = File("/sys/class/power_supply")
        val dirs = runCatching { root.listFiles()?.toList() }.getOrNull()
        if (dirs == null) {
            out.put("_readable", false)
            return out
        }
        out.put("_supplies", JSONArray(dirs.map { it.name }))
        var readCount = 0
        for (d in dirs) {
            val vals = JSONObject()
            for (name in wanted) {
                val f = File(d, name)
                val v = runCatching { f.readText().trim() }.getOrNull() ?: continue
                if (v.length in 1..64) {
                    vals.put(name, v)
                    readCount++
                }
            }
            if (vals.length() > 0) out.put(d.name, vals)
        }
        out.put("_readable", readCount > 0)
        return out
    }

    @Synchronized
    fun recordPlugEvent(connected: Boolean) {
        val now = System.currentTimeMillis()
        plugEvents.addLast(now to connected)
        while (plugEvents.isNotEmpty() && now - plugEvents.first().first > PLUG_EVENT_KEEP_MS) plugEvents.removeFirst()
    }

    /** Disconnect→reconnect within 10 s with no user action is the classic loose port/cable sign. */
    @Synchronized
    fun plugStats(): JSONObject {
        val now = System.currentTimeMillis()
        val list = plugEvents.toList()
        var quickReconnects = 0
        for (k in 1 until list.size) {
            val (t0, c0) = list[k - 1]
            val (t1, c1) = list[k]
            if (!c0 && c1 && t1 - t0 < 10_000L) quickReconnects++
        }
        val lastHour = list.count { now - it.first < 60 * 60 * 1000L }
        return JSONObject().apply {
            put("events24h", list.size)
            put("eventsLastHour", lastHour)
            put("quickReconnects24h", quickReconnects)
        }
    }

    /** Samples for [samples]×[intervalMs] and summarises watts / current / negotiated limits. */
    suspend fun sample(context: Context, samples: Int, intervalMs: Long): JSONObject {
        val list = mutableListOf<Snapshot>()
        val t0 = SystemClock.elapsedRealtime()
        repeat(samples.coerceIn(1, 120)) { idx ->
            list.add(snapshot(context))
            if (idx < samples - 1) delay(intervalMs)
        }
        return summarise(list, SystemClock.elapsedRealtime() - t0)
    }

    private fun median(xs: List<Double>): Double? {
        if (xs.isEmpty()) return null
        val s = xs.sorted()
        return if (s.size % 2 == 1) s[s.size / 2] else (s[s.size / 2 - 1] + s[s.size / 2]) / 2.0
    }

    private fun r1(x: Double?) = x?.let { (it * 10).roundToInt() / 10.0 }

    fun summarise(list: List<Snapshot>, elapsedMs: Long): JSONObject {
        val out = JSONObject()
        if (list.isEmpty()) return out
        val chargingSamples = list.filter { it.plugged != "none" }
        val w = chargingSamples.mapNotNull { it.watts }.filter { it > 0 }
        val ma = chargingSamples.mapNotNull { it.currentMa?.toDouble() }.filter { it > 0 }
        val maxW = list.mapNotNull { s ->
            if (s.maxChargerMa != null && s.maxChargerMv != null) s.maxChargerMa.toDouble() * s.maxChargerMv / 1_000_000.0 else null
        }
        val first = list.first()
        val last = list.last()
        out.put("startedAt", first.ts)
        out.put("durationSec", elapsedMs / 1000)
        out.put("samples", list.size)
        out.put("plugged", chargingSamples.lastOrNull()?.plugged ?: "none")
        out.put("unpluggedSamples", list.size - chargingSamples.size)
        out.put("screenOnSamples", list.count { it.screenOn })
        first.levelPct?.let { out.put("levelStart", it) }
        last.levelPct?.let { out.put("levelEnd", it) }
        r1(w.maxOrNull())?.let { out.put("peakW", it) }
        r1(median(w))?.let { out.put("medianW", it) }
        ma.maxOrNull()?.let { out.put("peakMa", it.toInt()) }
        median(ma)?.let { out.put("medianMa", it.toInt()) }
        r1(maxW.maxOrNull())?.let { out.put("chargerMaxW", it) }
        last.maxChargerMa?.let { out.put("chargerMaxMa", it) }
        last.maxChargerMv?.let { out.put("chargerMaxMv", it) }
        list.mapNotNull { it.tempC }.maxOrNull()?.let { out.put("maxTempC", it) }
        last.json.optString("chargingPolicy").takeIf { it.isNotBlank() }?.let { out.put("chargingPolicy", it) }
        last.json.optInt("thermalStatus", -1).takeIf { it >= 0 }?.let { out.put("thermalStatus", it) }
        if (last.json.has("invalidCharger")) out.put("invalidCharger", last.json.optInt("invalidCharger"))
        out.put("verdict", verdict(out))
        // Compact trace for charts: [sec, W, mA, mV, %]
        val trace = JSONArray()
        list.forEach { s ->
            trace.put(JSONArray().apply {
                put((s.ts - first.ts) / 1000)
                put(r1(s.watts) ?: JSONObject.NULL)
                put(s.currentMa ?: JSONObject.NULL)
                put(s.voltageMv ?: JSONObject.NULL)
                put(s.levelPct ?: JSONObject.NULL)
            })
        }
        out.put("trace", trace)
        return out
    }

    /** Short Thai verdict for the session (the server/AI can still look at raw numbers). */
    private fun verdict(s: JSONObject): String {
        val peak = s.optDouble("peakW", Double.NaN)
        val maxTemp = s.optDouble("maxTempC", Double.NaN)
        val level = s.optInt("levelStart", -1)
        val unplugged = s.optInt("unpluggedSamples", 0)
        val screenOn = s.optInt("screenOnSamples", 0)
        return when {
            s.optString("plugged") == "none" -> "ไม่ได้เสียบสายระหว่างวัด"
            unplugged > 0 -> "สายหลุด/ไฟตัดระหว่างวัด $unplugged ครั้ง — สงสัยพอร์ตหรือสายหลวม"
            s.has("invalidCharger") -> "ระบบแจ้งว่าหัวชาร์จไม่ถูกต้อง (invalid_charger)"
            !maxTemp.isNaN() && maxTemp >= 44.0 -> "ร้อน ${maxTemp}°C — ระบบลดกำลังชาร์จเพราะความร้อน"
            level >= 80 -> "แบตเกิน 80% แล้ว ชาร์จช้าลงเป็นปกติ วัดใหม่ตอนแบตต่ำกว่า 50%"
            peak.isNaN() -> "อ่านกระแสไม่ได้"
            peak >= 70 -> "ได้ไฟระดับ HyperCharge (${peak}W) — หัว/สาย/พอร์ตปกติ"
            peak >= 35 -> "ได้ ${peak}W — สูงกว่าชาร์จเร็วทั่วไป แต่ยังไม่เต็ม 120W"
            peak >= 15 -> "ได้แค่ ${peak}W = ตกไปโหมดชาร์จด่วนทั่วไป (PD/QC) ไม่ได้ HyperCharge" +
                if (screenOn > 0) " (จอติดระหว่างวัด)" else ""
            else -> "ได้แค่ ${peak}W = ชาร์จช้ามาก"
        }
    }

    /**
     * Called on ACTION_POWER_CONNECTED: wait for the fast-charge handshake to settle, then sample
     * ~60 s and hand the summary to [onDone] (usually: push a telemetry sync right away).
     */
    fun startPlugSession(context: Context, scope: CoroutineScope, onDone: (JSONObject) -> Unit) {
        val ctx = context.applicationContext
        sessionJob?.cancel()
        sessionJob = scope.launch {
            delay(SESSION_WARMUP_MS)
            if (!isActive) return@launch
            if (snapshot(ctx).plugged == "none") return@launch
            val res = sample(ctx, SESSION_SAMPLES, SESSION_INTERVAL_MS)
            res.put("trigger", "plug_in")
            storeSession(res)
            onDone(res)
        }
    }

    /** Keep [res] as the latest session so the next telemetry upload carries it. */
    @Synchronized
    fun storeSession(res: JSONObject) {
        res.put("plug", plugStats())
        lastSession = res
        lastSessionSent = false
    }

    fun cancelPlugSession() {
        sessionJob?.cancel()
        sessionJob = null
    }
}
