package com.homelab.wattmeter

import android.content.Context
import android.content.Intent
import android.content.IntentFilter
import android.os.BatteryManager
import android.os.PowerManager
import kotlin.math.abs

data class Sample(val t: Long, val w: Double, val ma: Int, val mv: Int, val screen: Boolean)

data class Reading(
    val t: Long, val level: Int, val plugged: String, val status: String,
    val w: Double?, val ma: Int?, val mv: Int?, val tempC: Double?,
    val negMa: Int?, val negMv: Int?, val screen: Boolean,
)

data class Stats(val median: Double, val p90: Double, val peak: Double, val avg: Double, val n: Int)

object Meter {
    /** CURRENT_NOW is µA on most phones, mA on some. Positive = into battery while charging. */
    private fun normMa(raw: Int, charging: Boolean): Int? {
        if (raw == Int.MIN_VALUE || raw == 0) return null
        val ma = if (abs(raw) > 30_000) raw / 1000 else raw
        return if (charging && ma < 0) -ma else ma
    }

    fun read(ctx0: Context): Reading {
        val ctx = ctx0.applicationContext
        val bm = ctx.getSystemService(Context.BATTERY_SERVICE) as BatteryManager
        val pm = ctx.getSystemService(Context.POWER_SERVICE) as PowerManager
        val i: Intent? = ctx.registerReceiver(null, IntentFilter(Intent.ACTION_BATTERY_CHANGED))
        val lv = i?.getIntExtra(BatteryManager.EXTRA_LEVEL, -1) ?: -1
        val sc = (i?.getIntExtra(BatteryManager.EXTRA_SCALE, 100) ?: 100).coerceAtLeast(1)
        val st = i?.getIntExtra(BatteryManager.EXTRA_STATUS, -1) ?: -1
        val charging = st == BatteryManager.BATTERY_STATUS_CHARGING
        val plugged = when (i?.getIntExtra(BatteryManager.EXTRA_PLUGGED, 0) ?: 0) {
            BatteryManager.BATTERY_PLUGGED_AC -> "AC"
            BatteryManager.BATTERY_PLUGGED_USB -> "USB"
            BatteryManager.BATTERY_PLUGGED_WIRELESS -> "Wireless"
            0 -> "none"
            else -> "Dock"
        }
        val status = when (st) {
            BatteryManager.BATTERY_STATUS_CHARGING -> "charging"
            BatteryManager.BATTERY_STATUS_DISCHARGING -> "discharging"
            BatteryManager.BATTERY_STATUS_FULL -> "full"
            BatteryManager.BATTERY_STATUS_NOT_CHARGING -> "not charging"
            else -> "unknown"
        }
        val mv = i?.getIntExtra(BatteryManager.EXTRA_VOLTAGE, -1)?.takeIf { it > 0 }
        val temp = i?.getIntExtra(BatteryManager.EXTRA_TEMPERATURE, Int.MIN_VALUE)
            ?.takeIf { it != Int.MIN_VALUE }?.let { it / 10.0 }
        val ma = normMa(bm.getIntProperty(BatteryManager.BATTERY_PROPERTY_CURRENT_NOW), charging)
        val w = if (ma != null && mv != null) ma * mv / 1_000_000.0 else null
        fun hid(k: String) = i?.getIntExtra(k, -1)?.takeIf { it > 0 }?.let { if (it > 30_000) it / 1000 else it }
        return Reading(
            System.currentTimeMillis(), if (lv >= 0) lv * 100 / sc else -1, plugged, status,
            w, ma, mv, temp, hid("max_charging_current"), hid("max_charging_voltage"), pm.isInteractive,
        )
    }

    fun stats(samples: List<Sample>, startMs: Long): Stats? {
        if (samples.isEmpty()) return null
        val warm = samples.filter { it.t - startMs >= 20_000 }
        val use = if (warm.size >= 5) warm else samples
        val ws = use.map { it.w }.sorted()
        val n = ws.size
        return Stats(ws[n / 2], ws[((n * 0.9).toInt()).coerceAtMost(n - 1)], ws[n - 1], ws.average(), n)
    }

    /** Verdict is based on the steady-state median, never on a single peak sample. */
    fun verdict(median: Double): Pair<String, Int> = when {
        median < 3 -> "แทบไม่เข้า / ไฟไม่พอ" to 0xFFFF5252.toInt()
        median < 8 -> "ช้ามาก (5V พื้นฐาน)" to 0xFFFF7043.toInt()
        median < 15 -> "ปกติระดับ 9V / 18W" to 0xFFFFCA28.toInt()
        median < 30 -> "เร็ว (PD / QC)" to 0xFF9CCC65.toInt()
        median < 60 -> "เร็วมาก" to 0xFF66BB6A.toInt()
        else -> "HyperCharge ระดับสูง" to 0xFF26C6DA.toInt()
    }
}
