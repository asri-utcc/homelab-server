package com.homelab.wattmeter

import android.content.Context
import android.graphics.Canvas
import android.graphics.Color
import android.graphics.Paint
import android.graphics.Path
import android.view.View
import kotlin.math.ceil
import kotlin.math.max

class GraphView(c: Context) : View(c) {
    var data: List<Double> = emptyList()
    var median: Double? = null
    private val grid = Paint().apply { color = 0x33FFFFFF; strokeWidth = 1f }
    private val line = Paint(Paint.ANTI_ALIAS_FLAG).apply {
        color = 0xFFFFC400.toInt(); strokeWidth = 4f; style = Paint.Style.STROKE
    }
    private val med = Paint().apply { color = 0xFF26C6DA.toInt(); strokeWidth = 2f }
    private val txt = Paint(Paint.ANTI_ALIAS_FLAG).apply { color = Color.LTGRAY; textSize = 26f }

    override fun onDraw(cv: Canvas) {
        val w = width.toFloat(); val h = height.toFloat(); val left = 70f; val pad = 10f
        val top = ceil(max(10.0, (data.maxOrNull() ?: 0.0) * 1.1) / 10) * 10
        fun y(v: Double) = (h - pad - (v / top * (h - 2 * pad))).toFloat()
        for (k in 0..2) {
            val v = top * k / 2
            cv.drawLine(left, y(v), w, y(v), grid)
            cv.drawText("%.0fW".format(v), 4f, y(v) + 9f, txt)
        }
        median?.let { cv.drawLine(left, y(it), w, y(it), med) }
        if (data.size < 2) return
        val p = Path()
        data.forEachIndexed { i, v ->
            val x = left + (w - left) * i / (data.size - 1)
            if (i == 0) p.moveTo(x, y(v)) else p.lineTo(x, y(v))
        }
        cv.drawPath(p, line)
    }
}
