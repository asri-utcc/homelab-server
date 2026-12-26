package com.homelab.wattmeter

import android.app.Notification
import android.app.NotificationChannel
import android.app.NotificationManager
import android.app.Service
import android.content.Context
import android.content.Intent
import android.content.pm.ServiceInfo
import android.os.Build
import android.os.Handler
import android.os.IBinder
import android.os.Looper
import android.os.PowerManager
import org.json.JSONArray
import org.json.JSONObject

class MeterService : Service() {
    private val h = Handler(Looper.getMainLooper())
    private var wl: PowerManager.WakeLock? = null
    private var tickN = 0

    object State {
        val lock = Any()
        @Volatile var running = false
        @Volatile var active = false
        var samples = ArrayList<Sample>()
        var start = 0L
        var plug = "none"
        var lvStart = 0
        var lvEnd = 0
        var negMa = 0
        var negMv = 0
        var screenOn = 0
    }

    private val tick = object : Runnable {
        override fun run() {
            try { step() } catch (_: Throwable) {}
            if (State.running) h.postDelayed(this, 1000)
        }
    }

    private fun step() {
        val r = Meter.read(this)
        synchronized(State.lock) {
            val plugged = r.plugged != "none"
            if (plugged && !State.active) {
                State.active = true; State.samples = ArrayList(); State.start = r.t
                State.plug = r.plugged; State.lvStart = r.level; State.negMa = 0; State.negMv = 0; State.screenOn = 0
            }
            if (plugged && State.active) {
                if (r.plugged == "AC" || State.plug == "none") State.plug = r.plugged
                State.lvEnd = r.level
                r.negMa?.let { if (it > State.negMa) State.negMa = it }
                r.negMv?.let { if (it > State.negMv) State.negMv = it }
                if (r.w != null && r.ma != null && r.mv != null) {
                    State.samples.add(Sample(r.t, r.w, r.ma, r.mv, r.screen))
                    if (r.screen) State.screenOn++
                }
            }
            if (!plugged && State.active) finishLocked()
        }
        if (++tickN % 2 == 0) notify(r)
    }

    private fun finishLocked() {
        val s = State.samples
        State.active = false
        if (s.size < 10) return
        val st = Meter.stats(s, State.start) ?: return
        val step = (s.size / 150).coerceAtLeast(1)
        val series = JSONArray()
        s.filterIndexed { i, _ -> i % step == 0 }.forEach { series.put(Math.round(it.w * 10) / 10.0) }
        val o = JSONObject()
            .put("start", State.start).put("durSec", (s.last().t - State.start) / 1000)
            .put("plug", State.plug).put("lvStart", State.lvStart).put("lvEnd", State.lvEnd)
            .put("median", r1(st.median)).put("p90", r1(st.p90)).put("peak", r1(st.peak)).put("avg", r1(st.avg))
            .put("negMa", State.negMa).put("negMv", State.negMv)
            .put("screenPct", State.screenOn * 100 / s.size).put("label", "").put("series", series)
        Store.add(this, o)
    }

    private fun r1(d: Double) = Math.round(d * 10) / 10.0

    private fun build(text: String): Notification =
        Notification.Builder(this, "wm")
            .setSmallIcon(android.R.drawable.ic_lock_idle_charging)
            .setContentTitle("Watt Meter").setContentText(text).setOnlyAlertOnce(true).setOngoing(true).build()

    private fun notify(r: Reading) {
        val t = if (r.plugged == "none") "ไม่ได้เสียบสายชาร์จ" else "⚡ %.1f W · %d%% · %s".format(r.w ?: 0.0, r.level, r.plugged)
        getSystemService(NotificationManager::class.java).notify(1, build(t))
    }

    override fun onStartCommand(intent: Intent?, flags: Int, startId: Int): Int {
        if (State.running) return START_STICKY
        val nm = getSystemService(NotificationManager::class.java)
        nm.createNotificationChannel(NotificationChannel("wm", "Watt Meter", NotificationManager.IMPORTANCE_LOW))
        val n = build("กำลังตรวจวัด…")
        if (Build.VERSION.SDK_INT >= 34) startForeground(1, n, ServiceInfo.FOREGROUND_SERVICE_TYPE_SPECIAL_USE)
        else startForeground(1, n)
        wl = (getSystemService(Context.POWER_SERVICE) as PowerManager)
            .newWakeLock(PowerManager.PARTIAL_WAKE_LOCK, "wattmeter:sample").apply { acquire(6 * 60 * 60 * 1000L) }
        State.running = true
        h.post(tick)
        return START_STICKY
    }

    override fun onDestroy() {
        State.running = false
        h.removeCallbacks(tick)
        synchronized(State.lock) { if (State.active) finishLocked() }
        wl?.takeIf { it.isHeld }?.release()
        super.onDestroy()
    }

    override fun onBind(i: Intent?): IBinder? = null
}
