package com.homelab.app.call

import android.util.Log
import android.Manifest
import android.app.Notification
import android.app.NotificationManager
import android.app.PendingIntent
import android.app.Service
import android.content.Context
import android.content.Intent
import android.content.pm.PackageManager
import android.content.pm.ServiceInfo
import android.media.AudioAttributes
import android.media.AudioManager
import android.media.Ringtone
import android.media.RingtoneManager
import android.os.Build
import android.os.Handler
import android.os.IBinder
import android.os.Looper
import android.os.PowerManager
import android.os.VibrationEffect
import android.os.Vibrator
import android.os.VibratorManager
import android.telecom.DisconnectCause
import androidx.core.app.NotificationCompat
import androidx.core.app.Person
import androidx.core.content.ContextCompat
import com.homelab.app.HomelabApp
import com.homelab.app.MainActivity
import com.homelab.app.R
import com.homelab.app.core.AutoAuthClient
import com.homelab.app.core.NotificationHelper
import com.homelab.app.core.SessionCookieStore
import com.homelab.app.core.SharedHttpClient
import com.homelab.app.core.TunnelStatus
import kotlinx.coroutines.CoroutineScope
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.Job
import kotlinx.coroutines.SupervisorJob
import kotlinx.coroutines.cancel
import kotlinx.coroutines.delay
import kotlinx.coroutines.flow.MutableStateFlow
import kotlinx.coroutines.flow.StateFlow
import kotlinx.coroutines.flow.asStateFlow
import kotlinx.coroutines.flow.drop
import kotlinx.coroutines.isActive
import kotlinx.coroutines.launch
import okhttp3.MediaType.Companion.toMediaType
import okhttp3.Request
import okhttp3.RequestBody.Companion.toRequestBody
import org.json.JSONObject

/**
 * Foreground Service managing Native Wahid Voice Calls (outgoing via Widget/Watch 6 & incoming via SSE).
 * Keeps microphone, Bluetooth HFP (REDMI Watch 6), and Tailscale tunnel alive even when screen locks.
 */
class WahidCallService : Service() {

    private val scope = CoroutineScope(SupervisorJob() + Dispatchers.IO)
    private var engine: WahidAudioEngine? = null
    private var connectJob: Job? = null
    private var timerJob: Job? = null
    private var ringTimeoutJob: Job? = null
    private var ringtone: Ringtone? = null
    private var wakeLock: PowerManager.WakeLock? = null
    private var activeIncomingPayload: IncomingCallPayload? = null

    override fun onBind(intent: Intent?): IBinder? = null

    override fun onCreate() {
        super.onCreate()
        NotificationHelper.ensureChannels(this)
        WahidTelecomService.ensurePhoneAccountRegistered(this)
        scope.launch {
            ScreenCaptureService.sharing.drop(1).collect { sharing ->
                _state.value = _state.value.copy(screenSharing = sharing)
                engine?.onScreenShareChanged(sharing)
            }
        }
    }

    override fun onStartCommand(intent: Intent?, flags: Int, startId: Int): Int {
        val action = intent?.action.orEmpty()
        when (action) {
            ACTION_START_OUTGOING -> {
                val modeStr = intent?.getStringExtra(EXTRA_MODE)
                val fromWatch = intent?.getBooleanExtra(EXTRA_FROM_WATCH, false) ?: false
                val app = application as HomelabApp
                val mode = if (!modeStr.isNullOrBlank()) CallMode.fromString(modeStr) else CallMode.fromString(app.vault.defaultCallMode)
                handleStartOutgoing(mode = mode, fromWatch = fromWatch)
            }
            ACTION_INCOMING_CALL -> {
                val payload = IncomingCallPayload(
                    callId = intent?.getStringExtra(EXTRA_CALL_ID).orEmpty().ifBlank { "call_${System.currentTimeMillis()}" },
                    callerName = intent?.getStringExtra(EXTRA_CALLER_NAME).orEmpty().ifBlank { "วาฮิด (Homelab)" },
                    title = intent?.getStringExtra(EXTRA_TITLE).orEmpty().ifBlank { "📞 วาฮิดโทรหา" },
                    reason = intent?.getStringExtra(EXTRA_REASON).orEmpty(),
                    summary = intent?.getStringExtra(EXTRA_SUMMARY).orEmpty(),
                    urgency = intent?.getStringExtra(EXTRA_URGENCY).orEmpty().ifBlank { "important" },
                    mode = CallMode.fromString(intent?.getStringExtra(EXTRA_MODE)),
                    category = intent?.getStringExtra(EXTRA_CATEGORY).orEmpty().ifBlank { "general" },
                    taskId = intent?.getStringExtra(EXTRA_TASK_ID).orEmpty()
                )
                handleIncomingRinging(payload)
            }
            ACTION_ANSWER_INCOMING -> {
                val overrideMode = intent?.getStringExtra(EXTRA_MODE)?.takeIf { it.isNotBlank() }?.let { CallMode.fromString(it) }
                handleAnswerIncoming(overrideMode)
            }
            ACTION_SWITCH_MODE -> {
                val target = CallMode.fromString(intent?.getStringExtra(EXTRA_MODE))
                engine?.hotSwitchMode(target, reason = "สลับโหมดจากหน้าจอสายโทร")
            }
            ACTION_TOGGLE_MUTE -> {
                val nextMute = !_state.value.muted
                _state.value = _state.value.copy(muted = nextMute)
                engine?.setMuted(nextMute)
            }
            ACTION_SET_AUDIO_ROUTE -> {
                val routeName = intent?.getStringExtra(EXTRA_AUDIO_ROUTE).orEmpty()
                val route = runCatching { AudioRouteMode.valueOf(routeName) }.getOrDefault(AudioRouteMode.SPEAKER)
                engine?.setAudioRoute(route)
            }
            ACTION_INTERRUPT -> {
                engine?.interruptSpeaking()
            }
            ACTION_PROMOTE_MIC_FGS -> {
                val st = _state.value
                if (st.phase == CallPhase.ACTIVE || st.phase == CallPhase.CONNECTING) {
                    startCallForeground(
                        buildOngoingCallNotification("กำลังสนทนากับวาฮิด · ${st.mode.labelTh}"),
                        includeMic = true
                    )
                }
            }
            ACTION_END_CALL -> {
                teardownCall(endedStatus = "วางสายแล้ว")
            }
        }
        return START_NOT_STICKY
    }

    override fun onDestroy() {
        stopRinging()
        ScreenCaptureService.stop(this)
        engine?.stop()
        engine = null
        WahidTelecomService.disconnectActive(DisconnectCause.LOCAL)
        releaseWakeLock()
        scope.cancel()
        super.onDestroy()
    }

    // ── Outgoing Call (Widget / Watch 6 Dial / Control Center) ────────────────

    private fun handleStartOutgoing(mode: CallMode, fromWatch: Boolean) {
        if (_state.value.phase == CallPhase.ACTIVE || _state.value.phase == CallPhase.CONNECTING) {
            bringCallUiToFront(this)
            return
        }
        stopRinging()
        activeIncomingPayload = null

        val app = application as HomelabApp
        val callerLabel = app.vault.cachedPersonaName.ifBlank { "วาฮิด (Homelab)" }
        val callId = "out_${System.currentTimeMillis()}"
        _state.value = WahidCallUiState(
            phase = CallPhase.CONNECTING,
            callId = callId,
            direction = CallDirection.OUTGOING,
            mode = mode,
            callerName = callerLabel,
            subtitle = if (fromWatch) "⌚ โทรจาก REDMI Watch 6" else "กำลังต่อสาย...",
            statusText = "กำลังเปิดสายและเชื่อมต่อ Homelab...",
            initiatedFromWatch = fromWatch
        )

        startCallForeground(buildOngoingCallNotification("กำลังต่อสาย (${mode.labelTh})..."), includeMic = true)
        acquireWakeLock()
        WahidTelecomService.notifyOutgoingCall(this, callId, callerLabel)
        bringCallUiToFront(this)

        beginVoiceSession(mode = mode, preferBluetooth = fromWatch || app.vault.preferBluetoothAudio, incomingSummary = "")
    }

    // ── Incoming Call (Wahid calling the user like LINE/Messenger) ────────────

    private fun handleIncomingRinging(payload: IncomingCallPayload) {
        // Ignore if already in an active call
        if (_state.value.phase == CallPhase.ACTIVE || _state.value.phase == CallPhase.CONNECTING) {
            NotificationHelper.showAlertNotification(
                context = this,
                eventId = System.currentTimeMillis(),
                title = payload.title,
                body = payload.summary.ifBlank { payload.reason },
                url = if (payload.taskId.isNotBlank()) "/call?callback=${payload.taskId}" else "/call"
            )
            return
        }

        activeIncomingPayload = payload
        _state.value = WahidCallUiState(
            phase = CallPhase.RINGING_INCOMING,
            callId = payload.callId,
            direction = CallDirection.INCOMING,
            mode = payload.mode,
            callerName = payload.callerName,
            subtitle = when (payload.urgency) {
                "critical" -> "🚨 สายด่วนวิกฤตจาก Homelab"
                else -> "📞 สายเรียกเข้าจากพ่อบ้านวาฮิด"
            },
            incomingSummary = payload.summary.ifBlank { payload.reason },
            urgency = payload.urgency,
            statusText = "แตะรับสายเพื่อฟังรายงานจากวาฮิด..."
        )

        startCallForeground(buildIncomingCallNotification(payload), includeMic = false)
        acquireWakeLock()
        WahidTelecomService.notifyIncomingCall(this, payload.callId, payload.callerName)
        startRinging(bypassSilent = payload.urgency == "critical")
        bringCallUiToFront(this)

        // Auto-timeout missed incoming call after 40 seconds
        ringTimeoutJob?.cancel()
        ringTimeoutJob = scope.launch {
            delay(40_000L)
            if (_state.value.phase == CallPhase.RINGING_INCOMING) {
                val p = activeIncomingPayload
                teardownCall("สายไม่ได้รับ")
                if (p != null) {
                    NotificationHelper.showAlertNotification(
                        context = this@WahidCallService,
                        eventId = System.currentTimeMillis(),
                        title = "📞 สายที่ไม่ได้รับ · ${p.callerName}",
                        body = p.summary.ifBlank { "วาฮิดโทรหาแต่นายท่านไม่ได้รับสาย" },
                        url = if (p.taskId.isNotBlank()) "/call?callback=${p.taskId}" else "/call"
                    )
                }
            }
        }
    }

    private fun handleAnswerIncoming(overrideMode: CallMode?) {
        val payload = activeIncomingPayload
        if (_state.value.phase != CallPhase.RINGING_INCOMING) {
            if (_state.value.phase == CallPhase.IDLE) {
                handleStartOutgoing(overrideMode ?: CallMode.LITE, fromWatch = false)
            }
            return
        }
        stopRinging()
        ringTimeoutJob?.cancel()

        val chosenMode = overrideMode ?: payload?.mode ?: CallMode.LITE
        val summary = payload?.summary.orEmpty().ifBlank { payload?.reason.orEmpty() }
        _state.value = _state.value.copy(
            phase = CallPhase.CONNECTING,
            mode = chosenMode,
            statusText = "กำลังรับสาย..."
        )

        startCallForeground(buildOngoingCallNotification("กำลังสนทนากับวาฮิด (${chosenMode.labelTh})"), includeMic = true)
        WahidTelecomService.markActive()
        bringCallUiToFront(this)

        val app = application as HomelabApp
        beginVoiceSession(mode = chosenMode, preferBluetooth = app.vault.preferBluetoothAudio, incomingSummary = summary)
    }

    // ── Connect Tunnel + Auth + AudioEngine (Target ~2-3s) ────────────────────

    private fun failSession(errorMsg: String) {
        stopRinging()
        ringTimeoutJob?.cancel()
        timerJob?.cancel()
        ScreenCaptureService.stop(this)
        engine?.stop()
        engine = null
        activeIncomingPayload = null
        WahidTelecomService.disconnectActive(DisconnectCause.ERROR)
        releaseWakeLock()
        _state.value = _state.value.copy(
            phase = CallPhase.ERROR,
            errorText = errorMsg,
            isAiSpeaking = false,
            isUserSpeaking = false,
            isThinking = false
        )
        runCatching {
            val nm = getSystemService(Context.NOTIFICATION_SERVICE) as NotificationManager
            nm.cancel(NotificationHelper.CALL_NOTIF_ID)
        }
        stopForeground(STOP_FOREGROUND_REMOVE)
        stopSelf()
    }

    private fun beginVoiceSession(mode: CallMode, preferBluetooth: Boolean, incomingSummary: String) {
        connectJob?.cancel()
        connectJob = scope.launch {
            if (ContextCompat.checkSelfPermission(this@WahidCallService, Manifest.permission.RECORD_AUDIO) != PackageManager.PERMISSION_GRANTED) {
                failSession("ยังไม่ได้อนุญาตสิทธิ์ไมโครโฟน กรุณากดอนุญาตในหน้าจอสายโทรแล้วโทรใหม่อีกครั้งขอรับ")
                return@launch
            }

            val app = application as HomelabApp
            if (!app.vault.setupCompleted) {
                failSession("กรุณาตั้งค่าแอป Homelab ให้เสร็จก่อนเริ่มโทรขอรับ")
                return@launch
            }

            // Ensure embedded Tailscale (or Direct mode) is running
            if (app.tailscale.state.value.status != TunnelStatus.CONNECTED) {
                _state.value = _state.value.copy(statusText = "กำลังปลุกท่อ Tailscale เข้าบ้าน...")
            }
            val baseUrl = app.tailscale.awaitConnected(app.vault, timeoutMs = 18_000L).orEmpty()
            if (baseUrl.isBlank()) {
                val st = app.tailscale.state.value
                failSession(
                    if (st.status == TunnelStatus.ERROR || st.status == TunnelStatus.NEEDS_LOGIN) {
                        "เชื่อมต่อ Tailscale ไม่สำเร็จ: ${st.detail}"
                    } else {
                        "ท่อเชื่อมต่อ Homelab ยังไม่พร้อม (หมดเวลา) กรุณาลองใหม่อีกครั้งขอรับ"
                    }
                )
                return@launch
            }

            // Ensure dashboard session cookie is ready
            val authRes = AutoAuthClient.ensureSession(baseUrl, app.vault.dashboardPassword)
            if (!authRes.authenticated) {
                failSession("ล็อกอิน Homelab ไม่สำเร็จ: ${authRes.message}")
                return@launch
            }

            // Mark call ACTIVE and spin up audio engine immediately
            WahidTelecomService.markActive()
            _state.value = _state.value.copy(
                phase = CallPhase.ACTIVE,
                mode = mode,
                subtitle = if (mode == CallMode.LIVE) "⚡ โหมด Gemini Live" else "💚 โหมดฟรี / ประหยัด",
                statusText = "เชื่อมต่อแล้ว — วาฮิดกำลังรับสาย...",
                errorText = null
            )
            updateOngoingNotification("กำลังสนทนากับวาฮิด · ${mode.labelTh}")
            startDurationAndHeartbeatTimer(baseUrl)

            val eng = WahidAudioEngine(
                context = applicationContext,
                scope = scope,
                callbacks = object : WahidAudioEngine.Callbacks {
                    override fun onModeChanged(mode: CallMode) {
                        _state.value = _state.value.copy(
                            phase = CallPhase.ACTIVE,
                            mode = mode,
                            subtitle = if (mode == CallMode.LIVE) "⚡ โหมด Gemini Live" else "💚 โหมดฟรี / ประหยัด"
                        )
                        updateOngoingNotification("กำลังสนทนากับวาฮิด · ${mode.labelTh}")
                    }

                    override fun onStatusChanged(status: String) {
                        _state.value = _state.value.copy(statusText = status)
                    }

                    override fun onTranscriptAdded(role: String, text: String) {
                        val list = (_state.value.transcript + CallTranscriptItem(role = role, text = text)).takeLast(40)
                        _state.value = _state.value.copy(transcript = list)
                    }

                    override fun onSpeakingState(aiSpeaking: Boolean, userSpeaking: Boolean, thinking: Boolean) {
                        _state.value = _state.value.copy(
                            isAiSpeaking = aiSpeaking,
                            isUserSpeaking = userSpeaking,
                            isThinking = thinking
                        )
                    }

                    override fun onCostUpdated(costThb: Double) {
                        _state.value = _state.value.copy(estimatedCostThb = costThb)
                    }

                    override fun onAudioRouteUpdated(route: AudioRouteMode, btAvailable: Boolean, btName: String) {
                        _state.value = _state.value.copy(
                            audioRoute = route,
                            bluetoothAvailable = btAvailable,
                            bluetoothDeviceName = btName
                        )
                    }

                    override fun onHangupRequested(reason: String) {
                        scope.launch {
                            teardownCall("วางสายแล้ว · $reason")
                        }
                    }

                    override fun onError(message: String) {
                        _state.value = _state.value.copy(statusText = "⚠️ $message")
                    }

                    override fun onOpenPageRequested(path: String) {
                        // Bring the app's WebPortal to the front on the requested page; the call keeps running in this service
                        runCatching {
                            startActivity(
                                Intent(this@WahidCallService, MainActivity::class.java).apply {
                                    flags = Intent.FLAG_ACTIVITY_NEW_TASK or Intent.FLAG_ACTIVITY_SINGLE_TOP or Intent.FLAG_ACTIVITY_REORDER_TO_FRONT
                                    putExtra(NotificationHelper.EXTRA_OPEN_PATH, path)
                                }
                            )
                        }.onFailure { Log.w("WahidCall", "open page failed: ${it.message}") }
                    }

                    override fun onPersonaLoaded(callerName: String, personaId: String) {
                        if (callerName.isNotBlank()) {
                            _state.value = _state.value.copy(callerName = callerName)
                            updateOngoingNotification("กำลังคุยกับ $callerName · ${_state.value.mode.labelTh}")
                        }
                    }

                    override fun onScreenShareRequested() {
                        if (ScreenCaptureService.sharing.value) return
                        // Works when the call UI or app is in front; otherwise the "แชร์จอ" notification action is the path
                        runCatching {
                            startActivity(
                                Intent(this@WahidCallService, CallActivity::class.java).apply {
                                    flags = Intent.FLAG_ACTIVITY_NEW_TASK or Intent.FLAG_ACTIVITY_SINGLE_TOP or Intent.FLAG_ACTIVITY_REORDER_TO_FRONT
                                    putExtra(CallActivity.EXTRA_REQUEST_SCREEN_SHARE, true)
                                }
                            )
                        }
                    }
                }
            )
            engine = eng
            eng.start(
                serverBaseUrl = baseUrl,
                initialMode = mode,
                preferBluetooth = preferBluetooth,
                incomingSummary = incomingSummary
            )
        }
    }

    private fun startDurationAndHeartbeatTimer(baseUrl: String) {
        timerJob?.cancel()
        val announcedIds = mutableSetOf<String>()
        timerJob = scope.launch {
            val startedAt = System.currentTimeMillis()
            var beatTick = 0
            while (isActive && _state.value.phase == CallPhase.ACTIVE) {
                val sec = (System.currentTimeMillis() - startedAt) / 1000L
                _state.value = _state.value.copy(durationSec = sec)
                beatTick++
                if (beatTick % 4 == 1) {
                    runCatching {
                        val cookie = SessionCookieStore.getCookieHeader(baseUrl)
                        val req = Request.Builder()
                            .url("$baseUrl/api/voice/tasks?inCall=1")
                            .apply { if (cookie.isNotBlank()) header("Cookie", cookie) }
                            .get()
                            .build()
                        SharedHttpClient.heartbeat.newCall(req).execute().use { resp ->
                            if (!resp.isSuccessful) return@use
                            val raw = resp.body?.string().orEmpty()
                            val json = JSONObject(raw)
                            val arr = json.optJSONArray("tasks") ?: return@use
                            val parsed = mutableListOf<CallTaskItem>()
                            for (i in 0 until arr.length().coerceAtMost(4)) {
                                val t = arr.optJSONObject(i) ?: continue
                                val tid = t.optString("id")
                                val title = t.optString("title")
                                val status = t.optString("status")
                                val liveStep = t.optString("liveStep")
                                val elapsedSec = t.optInt("elapsedSec", 0)
                                val summary = t.optString("summary")
                                val chatUrl = t.optString("chatUrl")
                                val announced = t.optBoolean("announced", false)
                                val finishedAt = t.optLong("finishedAt", 0L)
                                if (tid.isNotBlank()) {
                                    parsed.add(
                                        CallTaskItem(
                                            id = tid,
                                            title = title,
                                            status = status,
                                            liveStep = liveStep,
                                            elapsedSec = elapsedSec,
                                            summary = summary,
                                            chatUrl = chatUrl
                                        )
                                    )
                                }
                                if (status != "running" && !announced && tid !in announcedIds && finishedAt >= startedAt - 10 * 60 * 1000L) {
                                    announcedIds.add(tid)
                                    val word = when (status) {
                                        "completed" -> "เสร็จแล้ว"
                                        "aborted" -> "ถูกยกเลิก"
                                        else -> "มีปัญหา"
                                    }
                                    val spoken = "เรียนนายท่านครับ งาน $title $word${if (summary.isNotBlank()) " สรุปคือ $summary" else ""} ครับ"
                                    val curList = (_state.value.transcript + CallTranscriptItem(role = "sys", text = "🔔 งาน $title $word")).takeLast(40)
                                    _state.value = _state.value.copy(transcript = curList)
                                    engine?.announceSystemMessage(spoken)
                                    runCatching {
                                        val ackBody = JSONObject().put("id", tid).toString()
                                            .toRequestBody("application/json; charset=utf-8".toMediaType())
                                        val ackReq = Request.Builder()
                                            .url("$baseUrl/api/voice/announced")
                                            .apply { if (cookie.isNotBlank()) header("Cookie", cookie) }
                                            .post(ackBody)
                                            .build()
                                        SharedHttpClient.heartbeat.newCall(ackReq).execute().close()
                                    }
                                }
                            }
                            _state.value = _state.value.copy(activeTasks = parsed)
                        }
                    }
                }
                delay(1000L)
            }
        }
    }

    private fun teardownCall(endedStatus: String) {
        stopRinging()
        ringTimeoutJob?.cancel()
        connectJob?.cancel()
        timerJob?.cancel()
        ScreenCaptureService.stop(this)
        engine?.stop()
        engine = null
        activeIncomingPayload = null
        WahidTelecomService.disconnectActive(DisconnectCause.LOCAL)
        releaseWakeLock()

        _state.value = _state.value.copy(
            phase = CallPhase.ENDED,
            statusText = endedStatus,
            isAiSpeaking = false,
            isUserSpeaking = false,
            isThinking = false
        )

        runCatching {
            val nm = getSystemService(Context.NOTIFICATION_SERVICE) as NotificationManager
            nm.cancel(NotificationHelper.CALL_NOTIF_ID)
        }
        stopForeground(STOP_FOREGROUND_REMOVE)
        stopSelf()

        // Reset to IDLE on main looper so onDestroy()'s scope.cancel() never leaves CallPhase stuck at ENDED
        Handler(Looper.getMainLooper()).postDelayed({
            if (_state.value.phase == CallPhase.ENDED) {
                _state.value = WahidCallUiState(phase = CallPhase.IDLE)
            }
        }, 1500L)
    }

    // ── Ringtone & Vibration for Incoming Calls ───────────────────────────────

    private fun startRinging(bypassSilent: Boolean = false) {
        stopRinging()
        val am = getSystemService(Context.AUDIO_SERVICE) as? AudioManager
        val ringerMode = am?.ringerMode ?: AudioManager.RINGER_MODE_NORMAL
        val playSound = bypassSilent || ringerMode == AudioManager.RINGER_MODE_NORMAL
        val doVibrate = bypassSilent || ringerMode != AudioManager.RINGER_MODE_SILENT

        if (playSound) {
            runCatching {
                val uri = RingtoneManager.getDefaultUri(RingtoneManager.TYPE_RINGTONE)
                    ?: RingtoneManager.getDefaultUri(RingtoneManager.TYPE_NOTIFICATION)
                ringtone = RingtoneManager.getRingtone(this, uri)?.apply {
                    if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.P) {
                        isLooping = true
                    }
                    audioAttributes = AudioAttributes.Builder()
                        .setUsage(AudioAttributes.USAGE_NOTIFICATION_RINGTONE)
                        .setContentType(AudioAttributes.CONTENT_TYPE_SONIFICATION)
                        .build()
                    play()
                }
            }
        }
        if (doVibrate) {
            runCatching {
                val pattern = longArrayOf(0, 600, 400, 600, 800)
                if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.S) {
                    val vm = getSystemService(Context.VIBRATOR_MANAGER_SERVICE) as VibratorManager
                    vm.defaultVibrator.vibrate(VibrationEffect.createWaveform(pattern, 0))
                } else {
                    @Suppress("DEPRECATION")
                    val v = getSystemService(Context.VIBRATOR_SERVICE) as Vibrator
                    if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
                        v.vibrate(VibrationEffect.createWaveform(pattern, 0))
                    } else {
                        @Suppress("DEPRECATION")
                        v.vibrate(pattern, 0)
                    }
                }
            }
        }
    }

    private fun stopRinging() {
        runCatching { ringtone?.stop() }
        ringtone = null
        runCatching {
            if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.S) {
                val vm = getSystemService(Context.VIBRATOR_MANAGER_SERVICE) as VibratorManager
                vm.defaultVibrator.cancel()
            } else {
                @Suppress("DEPRECATION")
                (getSystemService(Context.VIBRATOR_SERVICE) as Vibrator).cancel()
            }
        }
    }

    // ── Foreground Service & CallStyle Notifications ──────────────────────────

    private fun startCallForeground(notification: Notification, includeMic: Boolean) {
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.R) {
            val hasMic = ContextCompat.checkSelfPermission(this, Manifest.permission.RECORD_AUDIO) == PackageManager.PERMISSION_GRANTED
            val primaryType = if (includeMic && hasMic) {
                ServiceInfo.FOREGROUND_SERVICE_TYPE_PHONE_CALL or ServiceInfo.FOREGROUND_SERVICE_TYPE_MICROPHONE
            } else {
                ServiceInfo.FOREGROUND_SERVICE_TYPE_PHONE_CALL
            }
            runCatching {
                startForeground(NotificationHelper.CALL_NOTIF_ID, notification, primaryType)
            }.onFailure {
                // On Android 14/15 if started from background (e.g. Watch 6 dial while screen locked),
                // start with PHONE_CALL first and promote with MICROPHONE once CallActivity resumes.
                runCatching {
                    startForeground(
                        NotificationHelper.CALL_NOTIF_ID,
                        notification,
                        ServiceInfo.FOREGROUND_SERVICE_TYPE_PHONE_CALL
                    )
                }.onFailure {
                    runCatching { startForeground(NotificationHelper.CALL_NOTIF_ID, notification) }
                }
            }
        } else {
            startForeground(NotificationHelper.CALL_NOTIF_ID, notification)
        }
    }

    private fun buildServicePendingIntent(reqCode: Int, intent: Intent): PendingIntent {
        val flags = PendingIntent.FLAG_UPDATE_CURRENT or PendingIntent.FLAG_IMMUTABLE
        return if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
            PendingIntent.getForegroundService(this, reqCode, intent, flags)
        } else {
            PendingIntent.getService(this, reqCode, intent, flags)
        }
    }

    private fun updateOngoingNotification(text: String) {
        runCatching {
            val nm = getSystemService(Context.NOTIFICATION_SERVICE) as NotificationManager
            nm.notify(NotificationHelper.CALL_NOTIF_ID, buildOngoingCallNotification(text))
        }
    }

    private fun buildIncomingCallNotification(payload: IncomingCallPayload): Notification {
        val fullScreenIntent = Intent(this, CallActivity::class.java).apply {
            flags = Intent.FLAG_ACTIVITY_NEW_TASK or Intent.FLAG_ACTIVITY_SINGLE_TOP or Intent.FLAG_ACTIVITY_CLEAR_TOP
        }
        val fullScreenPi = PendingIntent.getActivity(
            this,
            5001,
            fullScreenIntent,
            PendingIntent.FLAG_UPDATE_CURRENT or PendingIntent.FLAG_IMMUTABLE
        )
        val answerIntent = Intent(this, WahidCallService::class.java).setAction(ACTION_ANSWER_INCOMING)
        val answerPi = buildServicePendingIntent(5002, answerIntent)
        val declineIntent = Intent(this, WahidCallService::class.java).setAction(ACTION_END_CALL)
        val declinePi = buildServicePendingIntent(5003, declineIntent)

        val caller = Person.Builder()
            .setName(payload.callerName)
            .setImportant(true)
            .build()

        return NotificationCompat.Builder(this, NotificationHelper.CHANNEL_INCOMING_CALL)
            .setSmallIcon(R.drawable.ic_notification)
            .setColor(0xFF22D3EE.toInt())
            .setContentTitle(payload.title)
            .setContentText(payload.summary.ifBlank { "สายเรียกเข้าจากพ่อบ้านวาฮิด" })
            .setPriority(NotificationCompat.PRIORITY_MAX)
            .setCategory(NotificationCompat.CATEGORY_CALL)
            .setVisibility(NotificationCompat.VISIBILITY_PUBLIC)
            .setOngoing(true)
            .setAutoCancel(false)
            .setFullScreenIntent(fullScreenPi, true)
            .setContentIntent(fullScreenPi)
            .setStyle(NotificationCompat.CallStyle.forIncomingCall(caller, declinePi, answerPi))
            .build()
    }

    private fun buildOngoingCallNotification(statusText: String): Notification {
        val openIntent = Intent(this, CallActivity::class.java).apply {
            flags = Intent.FLAG_ACTIVITY_NEW_TASK or Intent.FLAG_ACTIVITY_SINGLE_TOP
        }
        val openPi = PendingIntent.getActivity(
            this,
            5010,
            openIntent,
            PendingIntent.FLAG_UPDATE_CURRENT or PendingIntent.FLAG_IMMUTABLE
        )
        val hangupIntent = Intent(this, WahidCallService::class.java).setAction(ACTION_END_CALL)
        val hangupPi = buildServicePendingIntent(5011, hangupIntent)
        val shareIntent = Intent(this, CallActivity::class.java).apply {
            flags = Intent.FLAG_ACTIVITY_NEW_TASK or Intent.FLAG_ACTIVITY_SINGLE_TOP
            putExtra(CallActivity.EXTRA_REQUEST_SCREEN_SHARE, true)
        }
        val sharePi = PendingIntent.getActivity(
            this,
            5012,
            shareIntent,
            PendingIntent.FLAG_UPDATE_CURRENT or PendingIntent.FLAG_IMMUTABLE
        )
        val displayName = _state.value.callerName.ifBlank { "วาฮิด (Homelab)" }
        val caller = Person.Builder()
            .setName(displayName)
            .setImportant(true)
            .build()

        return NotificationCompat.Builder(this, NotificationHelper.CHANNEL_ONGOING_CALL)
            .setSmallIcon(R.drawable.ic_notification)
            .setColor(0xFF22D3EE.toInt())
            .setContentTitle(displayName)
            .setContentText(statusText)
            .setPriority(NotificationCompat.PRIORITY_HIGH)
            .setCategory(NotificationCompat.CATEGORY_CALL)
            .setVisibility(NotificationCompat.VISIBILITY_PUBLIC)
            .setOngoing(true)
            .setUsesChronometer(true)
            .setContentIntent(openPi)
            .addAction(0, "แชร์จอให้วาฮิดดู", sharePi)
            .setStyle(NotificationCompat.CallStyle.forOngoingCall(caller, hangupPi))
            .build()
    }

    private fun acquireWakeLock() {
        runCatching {
            if (wakeLock?.isHeld == true) return
            val pm = getSystemService(Context.POWER_SERVICE) as PowerManager
            wakeLock = pm.newWakeLock(PowerManager.PARTIAL_WAKE_LOCK, "HomelabApp:WahidCallWakeLock").apply {
                acquire(3 * 60 * 60 * 1000L) // max 3 hours safety
            }
        }
    }

    private fun releaseWakeLock() {
        runCatching {
            if (wakeLock?.isHeld == true) wakeLock?.release()
        }
        wakeLock = null
    }

    companion object {
        const val ACTION_START_OUTGOING = "com.homelab.app.call.START_OUTGOING"
        const val ACTION_INCOMING_CALL = "com.homelab.app.call.INCOMING_CALL"
        const val ACTION_ANSWER_INCOMING = "com.homelab.app.call.ANSWER_INCOMING"
        const val ACTION_SWITCH_MODE = "com.homelab.app.call.SWITCH_MODE"
        const val ACTION_TOGGLE_MUTE = "com.homelab.app.call.TOGGLE_MUTE"
        const val ACTION_SET_AUDIO_ROUTE = "com.homelab.app.call.SET_AUDIO_ROUTE"
        const val ACTION_INTERRUPT = "com.homelab.app.call.INTERRUPT"
        const val ACTION_PROMOTE_MIC_FGS = "com.homelab.app.call.PROMOTE_MIC_FGS"
        const val ACTION_END_CALL = "com.homelab.app.call.END_CALL"

        const val EXTRA_MODE = "extra_mode"
        const val EXTRA_FROM_WATCH = "extra_from_watch"
        const val EXTRA_CALL_ID = "extra_call_id"
        const val EXTRA_CALLER_NAME = "extra_caller_name"
        const val EXTRA_TITLE = "extra_title"
        const val EXTRA_REASON = "extra_reason"
        const val EXTRA_SUMMARY = "extra_summary"
        const val EXTRA_URGENCY = "extra_urgency"
        const val EXTRA_CATEGORY = "extra_category"
        const val EXTRA_TASK_ID = "extra_task_id"
        const val EXTRA_AUDIO_ROUTE = "extra_audio_route"

        private val _state = MutableStateFlow(WahidCallUiState())
        val state: StateFlow<WahidCallUiState> = _state.asStateFlow()

        fun startOutgoingCall(context: Context, mode: CallMode? = null, fromWatch: Boolean = false) {
            val intent = Intent(context, WahidCallService::class.java).apply {
                action = ACTION_START_OUTGOING
                if (mode != null) putExtra(EXTRA_MODE, mode.apiValue)
                putExtra(EXTRA_FROM_WATCH, fromWatch)
            }
            runCatching { ContextCompat.startForegroundService(context, intent) }
        }

        fun handleIncomingCall(context: Context, payload: IncomingCallPayload) {
            val intent = Intent(context, WahidCallService::class.java).apply {
                action = ACTION_INCOMING_CALL
                putExtra(EXTRA_CALL_ID, payload.callId)
                putExtra(EXTRA_CALLER_NAME, payload.callerName)
                putExtra(EXTRA_TITLE, payload.title)
                putExtra(EXTRA_REASON, payload.reason)
                putExtra(EXTRA_SUMMARY, payload.summary)
                putExtra(EXTRA_URGENCY, payload.urgency)
                putExtra(EXTRA_MODE, payload.mode.apiValue)
                putExtra(EXTRA_CATEGORY, payload.category)
                putExtra(EXTRA_TASK_ID, payload.taskId)
            }
            runCatching { ContextCompat.startForegroundService(context, intent) }
        }

        fun answerIncoming(context: Context, overrideMode: CallMode? = null) {
            val intent = Intent(context, WahidCallService::class.java).apply {
                action = ACTION_ANSWER_INCOMING
                if (overrideMode != null) putExtra(EXTRA_MODE, overrideMode.apiValue)
            }
            runCatching { ContextCompat.startForegroundService(context, intent) }
        }

        fun switchMode(context: Context, target: CallMode) {
            val intent = Intent(context, WahidCallService::class.java).apply {
                action = ACTION_SWITCH_MODE
                putExtra(EXTRA_MODE, target.apiValue)
            }
            runCatching { context.startService(intent) }
        }

        fun toggleMute(context: Context) {
            runCatching {
                context.startService(Intent(context, WahidCallService::class.java).setAction(ACTION_TOGGLE_MUTE))
            }
        }

        fun setAudioRoute(context: Context, route: AudioRouteMode) {
            val intent = Intent(context, WahidCallService::class.java).apply {
                action = ACTION_SET_AUDIO_ROUTE
                putExtra(EXTRA_AUDIO_ROUTE, route.name)
            }
            runCatching { context.startService(intent) }
        }

        fun interrupt(context: Context) {
            runCatching {
                context.startService(Intent(context, WahidCallService::class.java).setAction(ACTION_INTERRUPT))
            }
        }

        fun promoteForegroundWithMic(context: Context) {
            runCatching {
                ContextCompat.startForegroundService(
                    context,
                    Intent(context, WahidCallService::class.java).setAction(ACTION_PROMOTE_MIC_FGS)
                )
            }
        }

        fun endCall(context: Context) {
            runCatching {
                context.startService(Intent(context, WahidCallService::class.java).setAction(ACTION_END_CALL))
            }
        }

        fun bringCallUiToFront(context: Context) {
            runCatching {
                val i = Intent(context, CallActivity::class.java).apply {
                    flags = Intent.FLAG_ACTIVITY_NEW_TASK or Intent.FLAG_ACTIVITY_SINGLE_TOP or Intent.FLAG_ACTIVITY_REORDER_TO_FRONT
                }
                context.startActivity(i)
            }
        }

        fun onTelecomAudioRouteChanged(route: AudioRouteMode) {
            _state.value = _state.value.copy(audioRoute = route)
        }
    }
}
