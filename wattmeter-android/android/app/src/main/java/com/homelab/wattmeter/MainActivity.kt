package com.homelab.wattmeter

import android.app.Activity
import android.app.AlertDialog
import android.content.Intent
import android.graphics.Color
import android.graphics.Typeface
import android.os.Build
import android.os.Bundle
import android.os.Handler
import android.os.Looper
import android.view.Gravity
import android.view.ViewGroup
import android.view.WindowManager
import android.widget.Button
import android.widget.EditText
import android.widget.LinearLayout
import android.widget.ScrollView
import android.widget.TextView
import org.json.JSONObject
import java.text.SimpleDateFormat
import java.util.Date
import java.util.Locale

class MainActivity : Activity() {
    private val h = Handler(Looper.getMainLooper())
    private lateinit var big: TextView
    private lateinit var verdict: TextView
    private lateinit var info: TextView
    private lateinit var graph: GraphView
    private lateinit var title: TextView
    private lateinit var list: LinearLayout
    private lateinit var toggle: Button
    private var viewing: JSONObject? = null
    private var tick = 0
    private var shownKey = ""

    private fun dp(v: Int) = (v * resources.displayMetrics.density).toInt()
    private fun tv(size: Float, color: Int = Color.WHITE, bold: Boolean = false) = TextView(this).apply {
        textSize = size; setTextColor(color); if (bold) setTypeface(null, Typeface.BOLD)
    }

    override fun onCreate(b: Bundle?) {
        super.onCreate(b)
        if (Build.VERSION.SDK_INT >= 33) requestPermissions(arrayOf("android.permission.POST_NOTIFICATIONS"), 1)
        val root = LinearLayout(this).apply {
            orientation = LinearLayout.VERTICAL; setPadding(dp(16), dp(40), dp(16), dp(24))
            setBackgroundColor(0xFF101820.toInt())
        }
        big = tv(64f, 0xFFFFC400.toInt(), true).apply { gravity = Gravity.CENTER }
        verdict = tv(18f, bold = true).apply { gravity = Gravity.CENTER }
        info = tv(14f, Color.LTGRAY).apply { gravity = Gravity.CENTER; setPadding(0, dp(8), 0, dp(8)) }
        title = tv(13f, Color.GRAY)
        graph = GraphView(this).apply {
            layoutParams = LinearLayout.LayoutParams(ViewGroup.LayoutParams.MATCH_PARENT, dp(200))
            setOnClickListener { viewing = null }
        }
        val row = LinearLayout(this).apply { gravity = Gravity.CENTER }
        toggle = Button(this).apply { setOnClickListener { toggleService() } }
        val keep = Button(this).apply {
            text = "จอติดตลอด: ปิด"
            setOnClickListener {
                val on = (window.attributes.flags and WindowManager.LayoutParams.FLAG_KEEP_SCREEN_ON) == 0
                if (on) window.addFlags(WindowManager.LayoutParams.FLAG_KEEP_SCREEN_ON)
                else window.clearFlags(WindowManager.LayoutParams.FLAG_KEEP_SCREEN_ON)
                text = "จอติดตลอด: " + if (on) "เปิด" else "ปิด"
            }
        }
        val share = Button(this).apply { text = "แชร์ผล"; setOnClickListener { shareAll() } }
        row.addView(toggle); row.addView(keep); row.addView(share)
        list = LinearLayout(this).apply { orientation = LinearLayout.VERTICAL }
        val hint = tv(12f, Color.GRAY).apply {
            text = "แตะแถว = ดูกราฟ · กดค้าง = ตั้งชื่อ/ลบ · แตะกราฟ = กลับไปดูสด\nวัดตอนปิดจอจะแม่นกว่า (จอติดกินไฟ ทำให้ตัวเลขลด)"
        }
        listOf(big, verdict, info, title, graph, row, tv(16f, Color.WHITE, true).apply { text = "ประวัติการชาร์จ"; setPadding(0, dp(16), 0, dp(4)) }, hint, list)
            .forEach { root.addView(it) }
        setContentView(ScrollView(this).apply { addView(root) })
        startMeter()
    }

    private fun startMeter() = startForegroundService(Intent(this, MeterService::class.java))
    private fun toggleService() {
        if (MeterService.State.running) stopService(Intent(this, MeterService::class.java)) else startMeter()
    }

    override fun onResume() { super.onResume(); h.post(loop) }
    override fun onPause() { super.onPause(); h.removeCallbacks(loop) }

    private val loop = object : Runnable {
        override fun run() { refresh(); h.postDelayed(this, 1000) }
    }

    private fun refresh() {
        val r = Meter.read(this)
        val S = MeterService.State
        toggle.text = if (S.running) "หยุดตรวจ" else "เริ่มตรวจ"
        val live: List<Sample>; val start: Long
        synchronized(S.lock) { live = ArrayList(S.samples); start = S.start }
        if (r.plugged == "none") {
            big.text = "-- W"; verdict.text = "ยังไม่ได้เสียบสายชาร์จ"; verdict.setTextColor(Color.GRAY)
        } else {
            big.text = "%.1f W".format(r.w ?: 0.0)
            val st = Meter.stats(live, start)
            if (st != null && live.size >= 5) {
                val (txt, col) = Meter.verdict(st.median)
                verdict.text = "$txt  (มัธยฐาน %.1f W)".format(st.median); verdict.setTextColor(col)
            } else { verdict.text = "กำลังวัด… รอให้นิ่งประมาณ 20-30 วิ"; verdict.setTextColor(Color.LTGRAY) }
        }
        val neg = if (r.negMa != null && r.negMv != null)
            "เจรจากับหัว: %.1fV / %.1fA ≈ %.0fW".format(r.negMv / 1000.0, r.negMa / 1000.0, r.negMv * r.negMa / 1e6)
        else "เจรจากับหัว: อ่านไม่ได้"
        info.text = "แบต ${r.level}% · ${r.status} · ${r.plugged} · ${r.tempC ?: "-"}°C\n" +
            "${r.mv ?: "-"} mV · ${r.ma ?: "-"} mA · จอ ${if (r.screen) "ติด" else "ดับ"}\n$neg"
        val v = viewing
        val key: String
        if (v != null) {
            key = "v" + v.optLong("start")
            title.text = "ย้อนหลัง " + label(v)
            val a = v.getJSONArray("series")
            graph.data = List(a.length()) { a.getDouble(it) }; graph.median = v.optDouble("median")
        } else {
            key = "live"
            title.text = "สด (วัตต์ที่เข้าแบต ย้อนหลัง ${live.size} วิ)"
            graph.data = live.takeLast(180).map { it.w }; graph.median = Meter.stats(live, start)?.median
        }
        graph.invalidate()
        if (++tick % 3 == 0 || key != shownKey) { buildList(); shownKey = key }
    }

    private fun fmt(ms: Long) = SimpleDateFormat("d MMM HH:mm", Locale("th")).format(Date(ms))
    private fun label(o: JSONObject) = fmt(o.getLong("start")) + (o.optString("label").takeIf { it.isNotBlank() }?.let { " · $it" } ?: "")

    private fun buildList() {
        list.removeAllViews()
        val all = Store.load(this)
        all.reversed().forEach { o ->
            val med = o.optDouble("median")
            val t = tv(13f, Meter.verdict(med).second).apply {
                setPadding(0, dp(8), 0, dp(8))
                text = "${label(o)}\nมัธยฐาน ${"%.1f".format(med)} W · พีค ${"%.1f".format(o.optDouble("peak"))} · ${o.optString("plug")} · ${o.optInt("lvStart")}→${o.optInt("lvEnd")}% · ${o.optLong("durSec")} วิ · จอติด ${o.optInt("screenPct")}%\nหัวเจรจา: ${o.optInt("negMv") / 1000.0}V/${o.optInt("negMa") / 1000.0}A"
                setOnClickListener { viewing = o }
                setOnLongClickListener { editDialog(o); true }
            }
            list.addView(t)
        }
    }

    private fun editDialog(o: JSONObject) {
        val et = EditText(this).apply { setText(o.optString("label")); hint = "เช่น หัวเดิม + สาย Xiaomi" }
        AlertDialog.Builder(this).setTitle("ตั้งชื่อชุดชาร์จ").setView(et)
            .setPositiveButton("บันทึก") { _, _ -> upd(o) { it.put("label", et.text.toString()) } }
            .setNeutralButton("ลบ") { _, _ -> upd(o, true) { } }
            .setNegativeButton("ยกเลิก", null).show()
    }

    private fun upd(o: JSONObject, del: Boolean = false, f: (JSONObject) -> Unit) {
        val l = Store.load(this)
        val i = l.indexOfFirst { it.optLong("start") == o.optLong("start") }
        if (i >= 0) { if (del) { l.removeAt(i); if (viewing?.optLong("start") == o.optLong("start")) viewing = null } else f(l[i]); Store.save(this, l) }
        buildList()
    }

    private fun shareAll() {
        val sb = StringBuilder("Watt Meter\n")
        Store.load(this).forEach {
            sb.append("${label(it)} | med ${it.optDouble("median")}W peak ${it.optDouble("peak")}W ${it.optString("plug")} " +
                "${it.optInt("lvStart")}->${it.optInt("lvEnd")}% neg ${it.optInt("negMv") / 1000.0}V/${it.optInt("negMa") / 1000.0}A screen ${it.optInt("screenPct")}%\n")
        }
        startActivity(Intent.createChooser(Intent(Intent.ACTION_SEND).setType("text/plain").putExtra(Intent.EXTRA_TEXT, sb.toString()), "แชร์ผล"))
    }
}
