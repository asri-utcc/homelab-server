package com.homelab.app.call

import android.Manifest
import android.content.Context
import android.content.Intent
import android.media.projection.MediaProjectionManager
import android.widget.Toast
import android.content.pm.PackageManager
import android.os.Build
import android.os.Bundle
import android.view.WindowManager
import androidx.activity.ComponentActivity
import androidx.activity.compose.setContent
import androidx.activity.enableEdgeToEdge
import androidx.activity.result.contract.ActivityResultContracts
import androidx.compose.animation.core.RepeatMode
import androidx.compose.animation.core.animateFloat
import androidx.compose.animation.core.infiniteRepeatable
import androidx.compose.animation.core.rememberInfiniteTransition
import androidx.compose.animation.core.tween
import androidx.compose.foundation.background
import androidx.compose.foundation.border
import androidx.compose.foundation.clickable
import androidx.compose.foundation.layout.*
import androidx.compose.foundation.lazy.LazyColumn
import androidx.compose.foundation.lazy.items
import androidx.compose.foundation.lazy.rememberLazyListState
import androidx.compose.foundation.shape.CircleShape
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.rounded.*
import androidx.compose.material3.*
import androidx.compose.runtime.*
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.draw.scale
import androidx.compose.ui.graphics.Brush
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.style.TextAlign
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import androidx.core.content.ContextCompat
import com.homelab.app.ui.HomelabTheme
import com.homelab.app.ui.LabColors
import java.util.Locale

/**
 * Full-screen LINE/Messenger-style Call Activity for Wahid Voice Calls.
 * Works over Lock Screen (showWhenLocked + turnScreenOn) for instant incoming & widget calls.
 */
class CallActivity : ComponentActivity() {

    private val micPermissionLauncher = registerForActivityResult(
        ActivityResultContracts.RequestMultiplePermissions()
    ) { grants ->
        val micOk = grants[Manifest.permission.RECORD_AUDIO] == true ||
            ContextCompat.checkSelfPermission(this, Manifest.permission.RECORD_AUDIO) == PackageManager.PERMISSION_GRANTED
        if (micOk) {
            val st = WahidCallService.state.value
            if (st.phase == CallPhase.ERROR) {
                WahidCallService.startOutgoingCall(this, st.mode, fromWatch = st.initiatedFromWatch)
            }
        }
    }

    private val screenCaptureLauncher = registerForActivityResult(
        ActivityResultContracts.StartActivityForResult()
    ) { result ->
        val data = result.data
        if (result.resultCode == RESULT_OK && data != null) {
            ScreenCaptureService.start(this, result.resultCode, data)
            Toast.makeText(this, "เริ่มแชร์จอแล้ว · เปิดแอปที่ต้องการให้วาฮิดดูได้เลยครับ", Toast.LENGTH_LONG).show()
            // Step aside so the master can open Settings (or any app) while the call keeps running
            finish()
        } else {
            Toast.makeText(this, "ยกเลิกการแชร์จอ", Toast.LENGTH_SHORT).show()
        }
    }

    override fun onCreate(savedInstanceState: Bundle?) {
        super.onCreate(savedInstanceState)
        enableEdgeToEdge()

        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O_MR1) {
            setShowWhenLocked(true)
            setTurnScreenOn(true)
        } else {
            @Suppress("DEPRECATION")
            window.addFlags(
                WindowManager.LayoutParams.FLAG_SHOW_WHEN_LOCKED or
                    WindowManager.LayoutParams.FLAG_TURN_SCREEN_ON
            )
        }
        window.addFlags(WindowManager.LayoutParams.FLAG_KEEP_SCREEN_ON)

        ensureMicPermission()
        handleLaunchCallIntent(intent)

        setContent {
            HomelabTheme {
                val state by WahidCallService.state.collectAsState()

                LaunchedEffect(state.phase) {
                    if (state.phase == CallPhase.ENDED || state.phase == CallPhase.IDLE) {
                        kotlinx.coroutines.delay(900L)
                        if (WahidCallService.state.value.phase == CallPhase.ENDED ||
                            WahidCallService.state.value.phase == CallPhase.IDLE
                        ) {
                            finish()
                        }
                    }
                }

                WahidCallScreen(
                    state = state,
                    onAnswerLite = { WahidCallService.answerIncoming(this, CallMode.LITE) },
                    onAnswerLive = { WahidCallService.answerIncoming(this, CallMode.LIVE) },
                    onSwitchMode = { target -> WahidCallService.switchMode(this, target) },
                    onToggleMute = { WahidCallService.toggleMute(this) },
                    onCycleAudioRoute = {
                        val next = when (state.audioRoute) {
                            AudioRouteMode.BLUETOOTH -> AudioRouteMode.SPEAKER
                            AudioRouteMode.SPEAKER -> if (state.bluetoothAvailable) AudioRouteMode.BLUETOOTH else AudioRouteMode.EARPIECE
                            AudioRouteMode.EARPIECE -> if (state.bluetoothAvailable) AudioRouteMode.BLUETOOTH else AudioRouteMode.SPEAKER
                        }
                        WahidCallService.setAudioRoute(this, next)
                    },
                    onInterrupt = { WahidCallService.interrupt(this) },
                    onToggleScreenShare = {
                        if (state.screenSharing) ScreenCaptureService.stop(this) else requestScreenShare()
                    },
                    onRetry = {
                        ensureMicPermission()
                        WahidCallService.startOutgoingCall(this, state.mode, fromWatch = state.initiatedFromWatch)
                    },
                    onHangup = {
                        WahidCallService.endCall(this)
                        finish()
                    },
                    onMinimize = { finish() }
                )
            }
        }
    }

    override fun onNewIntent(intent: Intent) {
        super.onNewIntent(intent)
        setIntent(intent)
        handleLaunchCallIntent(intent)
    }

    override fun onResume() {
        super.onResume()
        val phase = WahidCallService.state.value.phase
        if (phase == CallPhase.ACTIVE || phase == CallPhase.CONNECTING) {
            WahidCallService.promoteForegroundWithMic(this)
        }
    }

    private fun handleLaunchCallIntent(intent: Intent?) {
        if (intent?.getBooleanExtra(EXTRA_REQUEST_SCREEN_SHARE, false) == true) {
            intent.removeExtra(EXTRA_REQUEST_SCREEN_SHARE)
            requestScreenShare()
        }
        val launchMode = intent?.getStringExtra(EXTRA_LAUNCH_CALL_MODE)?.trim().orEmpty()
        if (launchMode.isNotBlank()) {
            val fromWatch = intent?.getBooleanExtra(WahidCallService.EXTRA_FROM_WATCH, false) ?: false
            intent?.removeExtra(EXTRA_LAUNCH_CALL_MODE)
            WahidCallService.startOutgoingCall(
                context = this,
                mode = CallMode.fromString(launchMode),
                fromWatch = fromWatch
            )
        }
    }

    private fun requestScreenShare() {
        val st = WahidCallService.state.value
        if (st.screenSharing) return
        if (st.phase != CallPhase.ACTIVE) {
            Toast.makeText(this, "แชร์จอได้ระหว่างสายเท่านั้นครับ", Toast.LENGTH_SHORT).show()
            return
        }
        val mpm = getSystemService(Context.MEDIA_PROJECTION_SERVICE) as MediaProjectionManager
        runCatching { screenCaptureLauncher.launch(mpm.createScreenCaptureIntent()) }
            .onFailure { Toast.makeText(this, "เปิดหน้าขอแชร์จอไม่ได้: ${it.message}", Toast.LENGTH_LONG).show() }
    }

    private fun ensureMicPermission() {
        val needed = mutableListOf<String>()
        if (ContextCompat.checkSelfPermission(this, Manifest.permission.RECORD_AUDIO) != PackageManager.PERMISSION_GRANTED) {
            needed.add(Manifest.permission.RECORD_AUDIO)
        }
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.S &&
            ContextCompat.checkSelfPermission(this, Manifest.permission.BLUETOOTH_CONNECT) != PackageManager.PERMISSION_GRANTED
        ) {
            needed.add(Manifest.permission.BLUETOOTH_CONNECT)
        }
        if (needed.isNotEmpty()) {
            micPermissionLauncher.launch(needed.toTypedArray())
        }
    }

    companion object {
        const val EXTRA_LAUNCH_CALL_MODE = "extra_launch_call_mode"
        const val EXTRA_REQUEST_SCREEN_SHARE = "extra_request_screen_share"
    }
}

@Composable
private fun WahidCallScreen(
    state: WahidCallUiState,
    onAnswerLite: () -> Unit,
    onAnswerLive: () -> Unit,
    onSwitchMode: (CallMode) -> Unit,
    onToggleMute: () -> Unit,
    onCycleAudioRoute: () -> Unit,
    onInterrupt: () -> Unit,
    onToggleScreenShare: () -> Unit,
    onRetry: () -> Unit,
    onHangup: () -> Unit,
    onMinimize: () -> Unit
) {
    val infinite = rememberInfiniteTransition(label = "call_pulse")
    val pulseScale by infinite.animateFloat(
        initialValue = 1.0f,
        targetValue = if (state.isAiSpeaking || state.isUserSpeaking || state.phase == CallPhase.RINGING_INCOMING) 1.16f else 1.04f,
        animationSpec = infiniteRepeatable(tween(850), RepeatMode.Reverse),
        label = "scale"
    )
    val listState = rememberLazyListState()
    LaunchedEffect(state.transcript.size) {
        if (state.transcript.isNotEmpty()) {
            runCatching { listState.animateScrollToItem(state.transcript.lastIndex) }
        }
    }

    val accent = when {
        state.phase == CallPhase.ERROR -> LabColors.Rose
        state.urgency == "critical" && state.phase == CallPhase.RINGING_INCOMING -> LabColors.Rose
        state.mode == CallMode.LIVE -> LabColors.Amber
        else -> LabColors.Emerald
    }

    Box(
        modifier = Modifier
            .fillMaxSize()
            .background(
                Brush.verticalGradient(
                    listOf(Color(0xFF06101F), Color(0xFF0B1325), Color(0xFF050814))
                )
            )
            .statusBarsPadding()
            .navigationBarsPadding()
            .padding(horizontal = 20.dp, vertical = 14.dp)
    ) {
        Column(
            modifier = Modifier.fillMaxSize(),
            horizontalAlignment = Alignment.CenterHorizontally
        ) {
            // Top bar: minimize & live timer/cost
            Row(
                modifier = Modifier.fillMaxWidth(),
                verticalAlignment = Alignment.CenterVertically,
                horizontalArrangement = Arrangement.SpaceBetween
            ) {
                if (state.phase == CallPhase.ACTIVE) {
                    IconButton(onClick = onMinimize) {
                        Icon(Icons.Rounded.KeyboardArrowDown, contentDescription = "ย่อหน้าจอ", tint = LabColors.TextSecondary)
                    }
                } else {
                    Spacer(Modifier.size(48.dp))
                }

                Column(horizontalAlignment = Alignment.CenterHorizontally) {
                    Text(
                        text = if (state.phase == CallPhase.ACTIVE) formatDuration(state.durationSec) else state.subtitle,
                        color = accent,
                        fontSize = 13.sp,
                        fontWeight = FontWeight.SemiBold
                    )
                    if (state.estimatedCostThb > 0.0001) {
                        Text(
                            text = String.format(Locale.US, "ค่าใช้จ่ายรอบนี้ ~฿%.2f", state.estimatedCostThb),
                            color = LabColors.Amber,
                            fontSize = 11.sp
                        )
                    }
                }

                // Audio route indicator pill
                Surface(
                    color = LabColors.SurfaceElevated,
                    shape = RoundedCornerShape(14.dp),
                    modifier = Modifier.border(1.dp, LabColors.Border, RoundedCornerShape(14.dp))
                ) {
                    Row(
                        verticalAlignment = Alignment.CenterVertically,
                        horizontalArrangement = Arrangement.spacedBy(4.dp),
                        modifier = Modifier.padding(horizontal = 8.dp, vertical = 4.dp)
                    ) {
                        Icon(
                            imageVector = when (state.audioRoute) {
                                AudioRouteMode.BLUETOOTH -> Icons.Rounded.BluetoothAudio
                                AudioRouteMode.EARPIECE -> Icons.Rounded.Hearing
                                AudioRouteMode.SPEAKER -> Icons.Rounded.VolumeUp
                            },
                            contentDescription = null,
                            tint = if (state.audioRoute == AudioRouteMode.BLUETOOTH) LabColors.Cyan else LabColors.TextSecondary,
                            modifier = Modifier.size(14.dp)
                        )
                        Text(
                            text = if (state.audioRoute == AudioRouteMode.BLUETOOTH && state.bluetoothDeviceName.isNotBlank()) {
                                state.bluetoothDeviceName.take(10)
                            } else {
                                state.audioRoute.labelTh
                            },
                            color = LabColors.TextSecondary,
                            fontSize = 10.sp
                        )
                    }
                }
            }

            Spacer(Modifier.height(14.dp))

            // Mode Hot-Switch Segmented Pill (Works live mid-call!)
            if (state.phase == CallPhase.ACTIVE || state.phase == CallPhase.CONNECTING || state.phase == CallPhase.SWITCHING_MODE) {
                Surface(
                    color = LabColors.Surface,
                    shape = RoundedCornerShape(24.dp),
                    modifier = Modifier.border(1.dp, LabColors.Border, RoundedCornerShape(24.dp))
                ) {
                    Row(modifier = Modifier.padding(4.dp), horizontalArrangement = Arrangement.spacedBy(6.dp)) {
                        ModeChip(
                            label = "💚 ฟรี / ประหยัด",
                            selected = state.mode == CallMode.LITE,
                            activeColor = LabColors.Emerald,
                            onClick = { onSwitchMode(CallMode.LITE) }
                        )
                        ModeChip(
                            label = "⚡ Gemini Live",
                            selected = state.mode == CallMode.LIVE,
                            activeColor = LabColors.Amber,
                            onClick = { onSwitchMode(CallMode.LIVE) }
                        )
                    }
                }
                Text(
                    text = "สั่งด้วยเสียงกลางสายได้เลย: \"คุยแบบจ่ายตังค์\" หรือ \"กลับไปแบบฟรี\"",
                    color = LabColors.TextSecondary,
                    fontSize = 10.5.sp,
                    modifier = Modifier.padding(top = 6.dp)
                )
            }

            Spacer(Modifier.height(22.dp))

            // Pulsing Wahid Butler Avatar Orb (Tap to barge-in / interrupt AI speaking)
            Box(
                contentAlignment = Alignment.Center,
                modifier = Modifier
                    .size(136.dp)
                    .clickable(enabled = state.phase == CallPhase.ACTIVE) { onInterrupt() }
            ) {
                Box(
                    modifier = Modifier
                        .size(132.dp)
                        .scale(pulseScale)
                        .clip(CircleShape)
                        .background(accent.copy(alpha = 0.16f))
                        .border(1.5.dp, accent.copy(alpha = 0.55f), CircleShape)
                )
                Box(
                    contentAlignment = Alignment.Center,
                    modifier = Modifier
                        .size(96.dp)
                        .clip(CircleShape)
                        .background(LabColors.SurfaceElevated)
                        .border(2.dp, accent, CircleShape)
                ) {
                    Icon(
                        imageVector = when {
                            state.isAiSpeaking -> Icons.Rounded.GraphicEq
                            state.isUserSpeaking -> Icons.Rounded.Mic
                            state.isThinking -> Icons.Rounded.AutoAwesome
                            state.phase == CallPhase.RINGING_INCOMING -> Icons.Rounded.RingVolume
                            else -> Icons.Rounded.SupportAgent
                        },
                        contentDescription = null,
                        tint = accent,
                        modifier = Modifier.size(44.dp)
                    )
                }
            }

            Spacer(Modifier.height(14.dp))

            Text(
                text = state.callerName,
                color = LabColors.TextPrimary,
                fontSize = 23.sp,
                fontWeight = FontWeight.Bold
            )

            Spacer(Modifier.height(4.dp))

            Text(
                text = state.errorText ?: state.statusText.ifBlank { state.subtitle },
                color = if (state.errorText != null) LabColors.Rose else LabColors.TextSecondary,
                fontSize = 13.sp,
                textAlign = TextAlign.Center,
                modifier = Modifier.padding(horizontal = 12.dp)
            )

            // Incoming call reason summary box
            if (state.phase == CallPhase.RINGING_INCOMING && state.incomingSummary.isNotBlank()) {
                Spacer(Modifier.height(16.dp))
                Surface(
                    color = LabColors.Surface,
                    shape = RoundedCornerShape(16.dp),
                    modifier = Modifier
                        .fillMaxWidth()
                        .border(1.dp, accent.copy(alpha = 0.5f), RoundedCornerShape(16.dp))
                ) {
                    Text(
                        text = state.incomingSummary,
                        color = LabColors.TextPrimary,
                        fontSize = 14.sp,
                        textAlign = TextAlign.Center,
                        modifier = Modifier.padding(16.dp)
                    )
                }
            }

            // Live background task status strip (real-time AI chat execution visibility)
            val liveTasks = state.activeTasks.filter { it.status == "running" || it.elapsedSec < 300 }.take(2)
            if (state.phase != CallPhase.RINGING_INCOMING && liveTasks.isNotEmpty()) {
                Spacer(Modifier.height(10.dp))
                Column(
                    verticalArrangement = Arrangement.spacedBy(6.dp),
                    modifier = Modifier.fillMaxWidth()
                ) {
                    liveTasks.forEach { task ->
                        val isRunning = task.status == "running"
                        val borderCol = if (isRunning) LabColors.Amber.copy(alpha = 0.65f) else LabColors.Emerald.copy(alpha = 0.55f)
                        Surface(
                            color = LabColors.SurfaceElevated.copy(alpha = 0.9f),
                            shape = RoundedCornerShape(12.dp),
                            modifier = Modifier
                                .fillMaxWidth()
                                .border(1.dp, borderCol, RoundedCornerShape(12.dp))
                        ) {
                            Row(
                                verticalAlignment = Alignment.CenterVertically,
                                horizontalArrangement = Arrangement.spacedBy(8.dp),
                                modifier = Modifier.padding(horizontal = 12.dp, vertical = 8.dp)
                            ) {
                                Text(
                                    text = if (isRunning) "⚙️" else if (task.status == "completed") "✅" else "⚠️",
                                    fontSize = 14.sp
                                )
                                Column(modifier = Modifier.weight(1f)) {
                                    Text(
                                        text = task.title,
                                        color = LabColors.TextPrimary,
                                        fontSize = 12.sp,
                                        fontWeight = FontWeight.SemiBold,
                                        maxLines = 1,
                                        overflow = TextOverflow.Ellipsis
                                    )
                                    val sub = if (isRunning) {
                                        (task.liveStep.ifBlank { "กำลังดำเนินการในห้องแชท AI..." }) + " (${task.elapsedSec}s)"
                                    } else {
                                        task.summary.ifBlank { task.liveStep.ifBlank { task.status } }
                                    }
                                    Text(
                                        text = sub,
                                        color = LabColors.TextSecondary,
                                        fontSize = 11.sp,
                                        maxLines = 1,
                                        overflow = TextOverflow.Ellipsis
                                    )
                                }
                            }
                        }
                    }
                }
            }

            // Live conversation transcript
            if (state.phase != CallPhase.RINGING_INCOMING) {
                Spacer(Modifier.height(16.dp))
                Surface(
                    color = LabColors.Surface.copy(alpha = 0.72f),
                    shape = RoundedCornerShape(16.dp),
                    modifier = Modifier
                        .fillMaxWidth()
                        .weight(1f)
                        .border(1.dp, LabColors.Border, RoundedCornerShape(16.dp))
                ) {
                    if (state.transcript.isEmpty()) {
                        Box(Modifier.fillMaxSize(), contentAlignment = Alignment.Center) {
                            Text(
                                text = "บทสนทนาระหว่างนายท่านกับวาฮิดจะแสดงแบบสดที่นี่ขอรับ",
                                color = LabColors.TextSecondary,
                                fontSize = 12.sp,
                                textAlign = TextAlign.Center,
                                modifier = Modifier.padding(16.dp)
                            )
                        }
                    } else {
                        LazyColumn(
                            state = listState,
                            contentPadding = PaddingValues(12.dp),
                            verticalArrangement = Arrangement.spacedBy(8.dp),
                            modifier = Modifier.fillMaxSize()
                        ) {
                            items(state.transcript, key = { it.id }) { item ->
                                val isUser = item.role == "user"
                                val isSys = item.role == "sys"
                                Row(
                                    modifier = Modifier.fillMaxWidth(),
                                    horizontalArrangement = when {
                                        isSys -> Arrangement.Center
                                        isUser -> Arrangement.End
                                        else -> Arrangement.Start
                                    }
                                ) {
                                    Surface(
                                        color = when {
                                            isSys -> LabColors.SurfaceElevated
                                            isUser -> LabColors.Cyan.copy(alpha = 0.2f)
                                            else -> LabColors.SurfaceElevated
                                        },
                                        shape = RoundedCornerShape(14.dp),
                                        modifier = Modifier.widthIn(max = 280.dp)
                                    ) {
                                        Text(
                                            text = item.text,
                                            color = if (isSys) LabColors.Amber else LabColors.TextPrimary,
                                            fontSize = if (isSys) 11.sp else 13.sp,
                                            modifier = Modifier.padding(horizontal = 12.dp, vertical = 8.dp)
                                        )
                                    }
                                }
                            }
                        }
                    }
                }
            } else {
                Spacer(Modifier.weight(1f))
            }

            Spacer(Modifier.height(20.dp))

            // Bottom Action Controls
            when (state.phase) {
                CallPhase.RINGING_INCOMING -> {
                    Column(
                        horizontalAlignment = Alignment.CenterHorizontally,
                        verticalArrangement = Arrangement.spacedBy(12.dp),
                        modifier = Modifier.fillMaxWidth()
                    ) {
                        Row(
                            modifier = Modifier.fillMaxWidth(),
                            horizontalArrangement = Arrangement.SpaceEvenly,
                            verticalAlignment = Alignment.CenterVertically
                        ) {
                            CallRoundButton(
                                icon = Icons.Rounded.CallEnd,
                                label = "ปฏิเสธ",
                                bgColor = LabColors.Rose,
                                iconTint = Color.White,
                                sizeDp = 68,
                                onClick = onHangup
                            )
                            CallRoundButton(
                                icon = Icons.Rounded.Call,
                                label = "รับสาย (ฟรี)",
                                bgColor = LabColors.Emerald,
                                iconTint = Color(0xFF03150E),
                                sizeDp = 74,
                                onClick = onAnswerLite
                            )
                            CallRoundButton(
                                icon = Icons.Rounded.Bolt,
                                label = "รับสาย Live",
                                bgColor = LabColors.Amber,
                                iconTint = Color(0xFF1A1202),
                                sizeDp = 62,
                                onClick = onAnswerLive
                            )
                        }
                    }
                }

                CallPhase.ERROR -> {
                    Row(
                        modifier = Modifier.fillMaxWidth(),
                        horizontalArrangement = Arrangement.spacedBy(12.dp)
                    ) {
                        OutlinedButton(
                            onClick = onHangup,
                            shape = RoundedCornerShape(16.dp),
                            modifier = Modifier
                                .weight(1f)
                                .height(52.dp)
                        ) {
                            Text("ปิด")
                        }
                        Button(
                            onClick = onRetry,
                            colors = ButtonDefaults.buttonColors(containerColor = LabColors.Cyan, contentColor = LabColors.Background),
                            shape = RoundedCornerShape(16.dp),
                            modifier = Modifier
                                .weight(1f)
                                .height(52.dp)
                        ) {
                            Icon(Icons.Rounded.Refresh, contentDescription = null)
                            Spacer(Modifier.width(6.dp))
                            Text("ลองโทรใหม่", fontWeight = FontWeight.Bold)
                        }
                    }
                }

                else -> {
                    if (state.screenSharing) {
                        Text(
                            text = if (state.mode == CallMode.LITE) {
                                "📱 วาฮิดเห็นจอทุกครั้งที่นายท่านพูดจบ · ต้องการให้ดูต่อเนื่อง สลับเป็น Live ได้"
                            } else {
                                "📱 วาฮิดกำลังดูจอแบบต่อเนื่อง (ส่งเฉพาะตอนจอเปลี่ยน)"
                            },
                            color = LabColors.Cyan,
                            fontSize = 12.sp,
                            textAlign = TextAlign.Center,
                            modifier = Modifier.fillMaxWidth().padding(bottom = 10.dp)
                        )
                    }
                    Row(
                        modifier = Modifier.fillMaxWidth(),
                        horizontalArrangement = Arrangement.SpaceEvenly,
                        verticalAlignment = Alignment.CenterVertically
                    ) {
                        CallRoundButton(
                            icon = if (state.screenSharing) Icons.Rounded.StopScreenShare else Icons.Rounded.ScreenShare,
                            label = if (state.screenSharing) "หยุดแชร์" else "แชร์จอ",
                            bgColor = if (state.screenSharing) LabColors.Cyan.copy(alpha = 0.22f) else LabColors.SurfaceElevated,
                            iconTint = if (state.screenSharing) LabColors.Cyan else LabColors.TextPrimary,
                            sizeDp = 58,
                            onClick = onToggleScreenShare
                        )
                        CallRoundButton(
                            icon = if (state.muted) Icons.Rounded.MicOff else Icons.Rounded.Mic,
                            label = if (state.muted) "เปิดไมค์" else "ปิดไมค์",
                            bgColor = if (state.muted) LabColors.Rose.copy(alpha = 0.25f) else LabColors.SurfaceElevated,
                            iconTint = if (state.muted) LabColors.Rose else LabColors.TextPrimary,
                            sizeDp = 58,
                            onClick = onToggleMute
                        )
                        CallRoundButton(
                            icon = when (state.audioRoute) {
                                AudioRouteMode.BLUETOOTH -> Icons.Rounded.BluetoothAudio
                                AudioRouteMode.EARPIECE -> Icons.Rounded.Hearing
                                AudioRouteMode.SPEAKER -> Icons.Rounded.VolumeUp
                            },
                            label = state.audioRoute.labelTh,
                            bgColor = if (state.audioRoute == AudioRouteMode.BLUETOOTH) LabColors.Cyan.copy(alpha = 0.22f) else LabColors.SurfaceElevated,
                            iconTint = if (state.audioRoute == AudioRouteMode.BLUETOOTH) LabColors.Cyan else LabColors.TextPrimary,
                            sizeDp = 58,
                            onClick = onCycleAudioRoute
                        )
                        CallRoundButton(
                            icon = Icons.Rounded.CallEnd,
                            label = "วางสาย",
                            bgColor = LabColors.Rose,
                            iconTint = Color.White,
                            sizeDp = 68,
                            onClick = onHangup
                        )
                    }
                }
            }

            Spacer(Modifier.height(8.dp))
        }
    }
}

@Composable
private fun ModeChip(
    label: String,
    selected: Boolean,
    activeColor: Color,
    onClick: () -> Unit
) {
    Surface(
        color = if (selected) activeColor else Color.Transparent,
        shape = RoundedCornerShape(20.dp),
        modifier = Modifier
            .clip(RoundedCornerShape(20.dp))
            .clickable(onClick = onClick)
    ) {
        Text(
            text = label,
            color = if (selected) Color(0xFF06101B) else LabColors.TextSecondary,
            fontSize = 12.sp,
            fontWeight = if (selected) FontWeight.Bold else FontWeight.Medium,
            modifier = Modifier.padding(horizontal = 14.dp, vertical = 7.dp)
        )
    }
}

@Composable
private fun CallRoundButton(
    icon: androidx.compose.ui.graphics.vector.ImageVector,
    label: String,
    bgColor: Color,
    iconTint: Color,
    sizeDp: Int,
    onClick: () -> Unit
) {
    Column(horizontalAlignment = Alignment.CenterHorizontally, verticalArrangement = Arrangement.spacedBy(6.dp)) {
        Box(
            contentAlignment = Alignment.Center,
            modifier = Modifier
                .size(sizeDp.dp)
                .clip(CircleShape)
                .background(bgColor)
                .clickable(onClick = onClick)
        ) {
            Icon(icon, contentDescription = label, tint = iconTint, modifier = Modifier.size((sizeDp * 0.44f).dp))
        }
        Text(text = label, color = LabColors.TextSecondary, fontSize = 11.sp)
    }
}

private fun formatDuration(totalSec: Long): String {
    val m = totalSec / 60L
    val s = totalSec % 60L
    return String.format(Locale.US, "%02d:%02d", m, s)
}
