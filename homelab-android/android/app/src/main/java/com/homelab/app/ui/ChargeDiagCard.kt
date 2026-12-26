package com.homelab.app.ui

import androidx.compose.foundation.border
import androidx.compose.foundation.layout.*
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.material3.*
import androidx.compose.runtime.*
import androidx.compose.ui.Modifier
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import androidx.lifecycle.Lifecycle
import androidx.lifecycle.compose.LocalLifecycleOwner
import androidx.lifecycle.repeatOnLifecycle
import com.homelab.app.core.ChargeDiagnostics
import com.homelab.app.core.HomelabBackgroundService
import kotlinx.coroutines.delay
import kotlinx.coroutines.launch

/** Live charger readout: real watts into the battery vs what the charger negotiated (lifecycle-aware). */
@Composable
fun ChargeDiagCard() {
    val context = LocalContext.current
    val lifecycleOwner = LocalLifecycleOwner.current
    val scope = rememberCoroutineScope()
    var snap by remember { mutableStateOf(ChargeDiagnostics.snapshot(context)) }
    var peakW by remember { mutableStateOf(0.0) }
    var running by remember { mutableStateOf(false) }
    var result by remember { mutableStateOf(ChargeDiagnostics.lastSessionJson()?.optString("verdict").orEmpty()) }

    LaunchedEffect(lifecycleOwner) {
        lifecycleOwner.lifecycle.repeatOnLifecycle(Lifecycle.State.STARTED) {
            while (true) {
                val s = ChargeDiagnostics.snapshot(context)
                snap = s
                if (s.plugged == "none") peakW = 0.0 else s.watts?.let { if (it > peakW) peakW = it }
                delay(1500L)
            }
        }
    }

    Surface(
        color = LabColors.Surface,
        shape = RoundedCornerShape(16.dp),
        modifier = Modifier
            .fillMaxWidth()
            .border(1.dp, LabColors.Amber.copy(alpha = 0.35f), RoundedCornerShape(16.dp))
    ) {
        Column(modifier = Modifier.padding(14.dp), verticalArrangement = Arrangement.spacedBy(6.dp)) {
            Text("🔌 ตรวจการชาร์จสด", color = LabColors.Amber, fontWeight = FontWeight.Bold, fontSize = 14.sp)
            val w = snap.watts?.let { String.format("%.1f W", it) } ?: "-"
            Text(w, color = LabColors.TextPrimary, fontWeight = FontWeight.Bold, fontSize = 26.sp)
            Text(
                "สูงสุดรอบนี้ ${String.format("%.1f", peakW)} W · ${snap.currentMa ?: "-"} mA · ${snap.voltageMv ?: "-"} mV · ${snap.tempC ?: "-"}°C",
                color = LabColors.TextSecondary,
                fontSize = 11.5.sp
            )
            val negotiated = if (snap.maxChargerMa != null && snap.maxChargerMv != null) {
                String.format("%.1f V × %.2f A", snap.maxChargerMv!! / 1000.0, snap.maxChargerMa!! / 1000.0)
            } else "ระบบไม่บอก"
            Text(
                "เสียบ: ${snap.plugged} · สถานะ: ${snap.status} · แบต ${snap.levelPct ?: "-"}% · หัวชาร์จเจรจาได้: $negotiated",
                color = LabColors.TextSecondary,
                fontSize = 11.sp
            )
            Text(
                "ทดสอบ: ปิดจอ/วางเครื่องนิ่งๆ แบตต่ำกว่า 50% → ดูค่า W · กลับหัวปลั๊ก USB-C แล้วดูใหม่ · สลับสาย/หัวทีละอย่าง",
                color = LabColors.TextSecondary,
                fontSize = 10.5.sp
            )
            if (result.isNotBlank()) {
                Text("ผลล่าสุด: $result", color = LabColors.Cyan, fontSize = 11.5.sp)
            }
            Button(
                enabled = !running,
                onClick = {
                    running = true
                    result = "กำลังวัด 60 วินาที... วางเครื่องไว้เฉยๆ"
                    scope.launch {
                        val res = ChargeDiagnostics.sample(context, 30, 2000L)
                        res.put("trigger", "manual")
                        ChargeDiagnostics.storeSession(res)
                        result = res.optString("verdict")
                        running = false
                        HomelabBackgroundService.triggerSyncNow(context)
                    }
                }
            ) {
                Text(if (running) "กำลังวัด..." else "วัด 60 วิ แล้วส่งผลเข้า Homelab", fontSize = 11.5.sp)
            }
        }
    }
}
