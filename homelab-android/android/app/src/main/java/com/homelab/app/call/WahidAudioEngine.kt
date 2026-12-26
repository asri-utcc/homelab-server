package com.homelab.app.call

import android.annotation.SuppressLint
import android.content.Context
import android.media.AudioAttributes
import android.media.AudioDeviceInfo
import android.media.AudioFormat
import android.media.AudioFocusRequest
import android.media.AudioManager
import android.media.AudioRecord
import android.media.AudioTrack
import android.media.MediaPlayer
import android.media.MediaRecorder
import android.media.audiofx.AcousticEchoCanceler
import android.media.audiofx.NoiseSuppressor
import android.os.Build
import android.util.Base64
import android.util.Log
import com.homelab.app.HomelabApp
import com.homelab.app.core.AutoAuthClient
import com.homelab.app.core.SessionCookieStore
import com.homelab.app.core.SharedHttpClient
import kotlinx.coroutines.CancellationException
import kotlinx.coroutines.CoroutineScope
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.Job
import kotlinx.coroutines.SupervisorJob
import kotlinx.coroutines.async
import kotlinx.coroutines.channels.Channel
import kotlinx.coroutines.currentCoroutineContext
import kotlinx.coroutines.delay
import kotlinx.coroutines.isActive
import kotlinx.coroutines.launch
import kotlinx.coroutines.withContext
import okhttp3.MediaType.Companion.toMediaType
import okhttp3.Request
import okhttp3.RequestBody.Companion.toRequestBody
import okhttp3.Response
import okhttp3.WebSocket
import okhttp3.WebSocketListener
import org.json.JSONArray
import org.json.JSONObject
import java.io.ByteArrayOutputStream
import java.io.File
import java.io.FileOutputStream
import java.nio.ByteBuffer
import java.nio.ByteOrder
import java.util.Locale
import java.util.concurrent.ConcurrentLinkedQueue
import java.util.concurrent.atomic.AtomicBoolean
import java.util.concurrent.atomic.AtomicLong
import java.util.concurrent.atomic.AtomicReference
import kotlin.math.sqrt

/**
 * Dual-mode Native Voice Engine for Wahid:
 * - LITE (free/economical): AudioRecord(VOICE_COMMUNICATION) + VAD -> /api/stt/transcribe -> /api/voice/brain -> /api/tts (Vachana male voice)
 * - LIVE (Gemini Live): Ephemeral token -> OkHttp WebSocket PCM 16kHz in / PCM 24kHz out + real-time tools + barge-in
 * Supports seamless mid-call hot-switching (Lite <-> Live) triggered either by voice command or UI tap.
 */
class WahidAudioEngine(
    private val context: Context,
    private val scope: CoroutineScope,
    private val callbacks: Callbacks
) {
    interface Callbacks {
        fun onModeChanged(mode: CallMode)
        fun onStatusChanged(status: String)
        fun onTranscriptAdded(role: String, text: String)
        fun onSpeakingState(aiSpeaking: Boolean, userSpeaking: Boolean, thinking: Boolean)
        fun onCostUpdated(costThb: Double)
        fun onAudioRouteUpdated(route: AudioRouteMode, btAvailable: Boolean, btName: String)
        fun onHangupRequested(reason: String)
        fun onError(message: String)
        fun onScreenShareRequested()
        fun onOpenPageRequested(path: String)
        fun onPersonaLoaded(callerName: String, personaId: String) {}
    }

    private data class ActivePersonaVoice(
        val id: String = "wahid",
        val name: String = "วาฮิด",
        val callerName: String = "วาฮิด (Homelab)",
        val liteVoice: String = "",
        val liveVoice: String = "",
        val speed: Double = 1.0,
        val greetingCall: String = ""
    )

    private val audioManager = context.getSystemService(Context.AUDIO_SERVICE) as AudioManager
    private var focusRequest: AudioFocusRequest? = null
    // Independent scope for posting /api/voice/usage & /api/voice/brain/end on hangup
    private val cleanupPostScope = CoroutineScope(SupervisorJob() + Dispatchers.IO)

    @Volatile private var baseUrl: String = ""
    @Volatile private var currentMode: CallMode = CallMode.LITE
    @Volatile private var muted: Boolean = false
    @Volatile private var active: Boolean = false
    @Volatile private var switching: Boolean = false
    @Volatile private var aiSpeaking: Boolean = false
    @Volatile private var currentRoute: AudioRouteMode = AudioRouteMode.SPEAKER
    @Volatile private var personaVoice: ActivePersonaVoice = ActivePersonaVoice()
    @Volatile private var lastCostAlertBucket: Int = 0
    private val transcriptBufLock = Any()

    private var modeJob: Job? = null
    private var liveWebSocket: WebSocket? = null
    private var liveAudioRecord: AudioRecord? = null
    private var liveAudioTrack: AudioTrack? = null
    private var liteMediaPlayer: MediaPlayer? = null
    private var liteAudioRecord: AudioRecord? = null
    private val liveSetupReady = AtomicBoolean(false)
    private var liveModelUsed: String = "gemini-4-live"
    private var liveStartedAtMs: Long = 0L
    @Volatile private var callSessionId: String = ""
    @Volatile private var liveResumeHandle: String? = null
    private val pendingAnnouncements = ConcurrentLinkedQueue<String>()

    // Live token usage accumulators (latched per turn and summed on turnComplete, matching public/call.js)
    private val pendingTurnUsage = AtomicReference<JSONObject?>(null)
    private var liveTextIn = 0L
    private var liveAudioIn = 0L
    private var liveVideoIn = 0L
    private var liveTextOut = 0L
    private var liveAudioOut = 0L
    private var accumulatedCostThb = 0.0

    // Shared conversation history for seamless Lite <-> Live handoff
    private val historyLock = Any()
    private val history = mutableListOf<Pair<String, String>>() // ("user"|"model", text)

    fun start(
        serverBaseUrl: String,
        initialMode: CallMode,
        preferBluetooth: Boolean,
        incomingSummary: String = ""
    ) {
        baseUrl = serverBaseUrl.trimEnd('/')
        currentMode = initialMode
        active = true
        muted = false
        accumulatedCostThb = 0.0
        lastCostAlertBucket = 0
        callSessionId = "acall_${System.currentTimeMillis().toString(36)}"
        liveResumeHandle = null
        pendingAnnouncements.clear()
        synchronized(historyLock) { history.clear() }
        sweepStaleTtsCache()

        configureCommunicationAudio(preferBluetooth)
        scope.launch(Dispatchers.IO) {
            // Load active persona (e.g. Ai-Teng vs Wahid) quickly before starting audio so voice & greeting match
            fetchActivePersonaConfig()
            if (active) {
                launchMode(initialMode, incomingSummary = incomingSummary, isHotSwitch = false)
            }
        }
    }

    private fun sweepStaleTtsCache() {
        runCatching {
            val cutoff = System.currentTimeMillis() - 10 * 60 * 1000L
            context.cacheDir.listFiles()?.forEach { f ->
                if (f.name.startsWith("wahid_tts_") && f.name.endsWith(".audio") && f.lastModified() < cutoff) {
                    f.delete()
                }
            }
        }
    }

    private suspend fun fetchActivePersonaConfig() {
        runCatching {
            val cookie = SessionCookieStore.getCookieHeader(baseUrl)
            val req = Request.Builder()
                .url("$baseUrl/api/voice/config")
                .header("Accept", "application/json")
                .apply { if (cookie.isNotBlank()) header("Cookie", cookie) }
                .get()
                .build()
            SharedHttpClient.heartbeat.newCall(req).execute().use { resp ->
                if (!resp.isSuccessful) return
                val obj = JSONObject(resp.body?.string().orEmpty())
                val p = obj.optJSONObject("persona") ?: return
                val v = p.optJSONObject("voice")
                val id = p.optString("id", "wahid").trim().ifBlank { "wahid" }
                val name = p.optString("name", "วาฮิด").trim().ifBlank { "วาฮิด" }
                val caller = p.optString("callerName", name).trim().ifBlank { name }
                val liteV = v?.optString("liteVoice", "")?.trim().orEmpty()
                    .ifBlank { v?.optString("ttsVoice", "")?.trim().orEmpty() }
                val liveV = v?.optString("liveVoice", "")?.trim().orEmpty()
                val speed = v?.optDouble("speed", 1.0)?.takeIf { !it.isNaN() && it in 0.75..1.5 } ?: 1.0
                val greet = p.optString("greetingCall", "").trim()
                personaVoice = ActivePersonaVoice(
                    id = id,
                    name = name,
                    callerName = caller,
                    liteVoice = liteV,
                    liveVoice = liveV,
                    speed = speed,
                    greetingCall = greet
                )
                (context.applicationContext as? HomelabApp)?.vault?.cachedPersonaName = caller
                callbacks.onPersonaLoaded(caller, id)
            }
        }
    }

    fun setMuted(isMuted: Boolean) {
        muted = isMuted
        if (isMuted && currentMode == CallMode.LIVE) {
            runCatching {
                liveWebSocket?.send(JSONObject().put("realtimeInput", JSONObject().put("audioStreamEnd", true)).toString())
            }
        }
    }

    fun interruptSpeaking() {
        stopPlaybackOnly()
    }

    fun announceSystemMessage(text: String) {
        val clean = text.trim()
        if (clean.isBlank() || !active) return
        if (currentMode == CallMode.LIVE) {
            val ws = liveWebSocket
            if (ws != null && liveSetupReady.get()) {
                val frame = JSONObject().put(
                    "realtimeInput",
                    JSONObject().put("text", "[ระบบ] $clean — รายงานนายท่านสั้นๆ แบบพ่อบ้านชายวาฮิด")
                )
                runCatching { ws.send(frame.toString()) }
            }
        } else {
            pendingAnnouncements.offer(clean)
        }
    }

    /** Called when cross-app screen sharing starts/stops (ScreenCaptureService). Frames are pulled per mode. */
    fun onScreenShareChanged(sharing: Boolean) {
        if (!active) return
        callbacks.onTranscriptAdded(
            "sys",
            if (sharing) "📱 กำลังแชร์จอให้วาฮิดดู (ภาพไม่ถูกบันทึก)" else "📱 หยุดแชร์จอแล้ว"
        )
        if (currentMode == CallMode.LIVE) {
            val ws = liveWebSocket
            if (ws != null && liveSetupReady.get()) {
                val note = if (sharing) {
                    "[ระบบ] นายท่านเริ่มแชร์หน้าจอมือถือแล้ว ภาพหน้าจอจะส่งมาต่อเนื่อง บอกสั้นๆ ว่าเห็นจอแล้ว และถามว่าต้องการให้ช่วยตั้งค่าอะไร"
                } else {
                    "[ระบบ] นายท่านหยุดแชร์หน้าจอแล้ว ห้ามอ้างอิงภาพหน้าจอเก่าว่าเป็นสถานะปัจจุบัน"
                }
                runCatching { ws.send(JSONObject().put("realtimeInput", JSONObject().put("text", note)).toString()) }
            }
        }
    }

    fun hotSwitchMode(targetMode: CallMode, reason: String = "") {
        if (!active) return
        if (targetMode == currentMode && !switching) return
        if (switching) return
        switching = true

        scope.launch(Dispatchers.IO) {
            try {
                val fromMode = currentMode
                callbacks.onStatusChanged(
                    if (targetMode == CallMode.LIVE) "⚡ กำลังสลับเป็นโหมด Gemini Live (จ่ายตังค์)..."
                    else "💚 กำลังสลับกลับเป็นโหมดฟรี / ประหยัด..."
                )
                callbacks.onTranscriptAdded(
                    "sys",
                    if (targetMode == CallMode.LIVE) "สลับเป็นโหมด Gemini Live (ตอบไวเรียลไทม์)"
                    else "สลับกลับเป็นโหมดฟรี / ประหยัด (หยุดคิดค่า Live แล้ว)"
                )

                // Stop previous engine cleanly (and log Live usage if leaving Live)
                stopCurrentModeResources(logLiveUsage = (fromMode == CallMode.LIVE))
                currentMode = targetMode
                callbacks.onModeChanged(targetMode)

                launchMode(
                    mode = targetMode,
                    incomingSummary = reason,
                    isHotSwitch = true
                )
            } finally {
                switching = false
            }
        }
    }

    fun setAudioRoute(route: AudioRouteMode) {
        currentRoute = route
        applyAudioRoute(route)
        WahidTelecomService.requestAudioRoute(route)
    }

    fun refreshBluetoothAvailability() {
        val (avail, name) = detectBluetoothCommDevice()
        callbacks.onAudioRouteUpdated(currentRoute, avail, name)
    }

    fun stop() {
        active = false
        switching = false
        val wasLive = (currentMode == CallMode.LIVE)
        val sid = callSessionId
        val urlBase = baseUrl
        val pendingUsagePayload = releaseModeResourcesSync(logLiveUsage = wasLive)
        releaseCommunicationAudio()
        if (urlBase.isNotBlank()) {
            cleanupPostScope.launch {
                if (pendingUsagePayload != null) {
                    runCatching { postJson("$urlBase/api/voice/usage", pendingUsagePayload) }
                }
                if (sid.isNotBlank()) {
                    runCatching { postJson("$urlBase/api/voice/brain/end", JSONObject().put("callSessionId", sid)) }
                }
            }
        }
    }

    // ── Audio Routing & Focus (Bluetooth HFP Watch 6 / Headset / Speaker / Earpiece) ──

    private fun configureCommunicationAudio(preferBluetooth: Boolean) {
        runCatching {
            val attrs = AudioAttributes.Builder()
                .setUsage(AudioAttributes.USAGE_VOICE_COMMUNICATION)
                .setContentType(AudioAttributes.CONTENT_TYPE_SPEECH)
                .build()
            if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
                val req = AudioFocusRequest.Builder(AudioManager.AUDIOFOCUS_GAIN_TRANSIENT_EXCLUSIVE)
                    .setAudioAttributes(attrs)
                    .setAcceptsDelayedFocusGain(false)
                    .build()
                focusRequest = req
                audioManager.requestAudioFocus(req)
            } else {
                @Suppress("DEPRECATION")
                audioManager.requestAudioFocus(null, AudioManager.STREAM_VOICE_CALL, AudioManager.AUDIOFOCUS_GAIN_TRANSIENT)
            }
            audioManager.mode = AudioManager.MODE_IN_COMMUNICATION
        }

        val (btAvail, btName) = detectBluetoothCommDevice()
        val chosen = when {
            preferBluetooth && btAvail -> AudioRouteMode.BLUETOOTH
            else -> AudioRouteMode.SPEAKER
        }
        currentRoute = chosen
        applyAudioRoute(chosen)
        WahidTelecomService.requestAudioRoute(chosen)
        callbacks.onAudioRouteUpdated(chosen, btAvail, btName)
    }

    private fun detectBluetoothCommDevice(): Pair<Boolean, String> {
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.S) {
            val dev = runCatching {
                audioManager.availableCommunicationDevices.firstOrNull {
                    it.type == AudioDeviceInfo.TYPE_BLUETOOTH_SCO ||
                        it.type == AudioDeviceInfo.TYPE_BLE_HEADSET
                }
            }.getOrNull()
            if (dev != null) {
                return true to (dev.productName?.toString().orEmpty().ifBlank { "Bluetooth HFP" })
            }
        }
        val sco = runCatching {
            audioManager.getDevices(AudioManager.GET_DEVICES_OUTPUTS).firstOrNull {
                it.type == AudioDeviceInfo.TYPE_BLUETOOTH_SCO ||
                    it.type == AudioDeviceInfo.TYPE_BLE_HEADSET
            }
        }.getOrNull()
        return if (sco != null) {
            true to (sco.productName?.toString().orEmpty().ifBlank { "Bluetooth HFP" })
        } else {
            false to ""
        }
    }

    private fun applyAudioRoute(route: AudioRouteMode) {
        val (btAvail, btName) = detectBluetoothCommDevice()
        runCatching {
            audioManager.mode = AudioManager.MODE_IN_COMMUNICATION
            if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.S) {
                val devices = audioManager.availableCommunicationDevices
                val target = when (route) {
                    AudioRouteMode.BLUETOOTH -> devices.firstOrNull {
                        it.type == AudioDeviceInfo.TYPE_BLUETOOTH_SCO ||
                            it.type == AudioDeviceInfo.TYPE_BLE_HEADSET
                    }
                    AudioRouteMode.SPEAKER -> devices.firstOrNull {
                        it.type == AudioDeviceInfo.TYPE_BUILTIN_SPEAKER
                    }
                    AudioRouteMode.EARPIECE -> devices.firstOrNull {
                        it.type == AudioDeviceInfo.TYPE_BUILTIN_EARPIECE
                    }
                }
                if (target != null) {
                    audioManager.setCommunicationDevice(target)
                } else {
                    audioManager.clearCommunicationDevice()
                }
            } else {
                @Suppress("DEPRECATION")
                when (route) {
                    AudioRouteMode.BLUETOOTH -> {
                        audioManager.isSpeakerphoneOn = false
                        audioManager.startBluetoothSco()
                        audioManager.isBluetoothScoOn = true
                    }
                    AudioRouteMode.SPEAKER -> {
                        audioManager.isBluetoothScoOn = false
                        audioManager.stopBluetoothSco()
                        audioManager.isSpeakerphoneOn = true
                    }
                    AudioRouteMode.EARPIECE -> {
                        audioManager.isBluetoothScoOn = false
                        audioManager.stopBluetoothSco()
                        audioManager.isSpeakerphoneOn = false
                    }
                }
            }
        }
        callbacks.onAudioRouteUpdated(route, btAvail, btName)
    }

    private fun releaseCommunicationAudio() {
        runCatching {
            if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.S) {
                audioManager.clearCommunicationDevice()
            } else {
                @Suppress("DEPRECATION")
                audioManager.isBluetoothScoOn = false
                @Suppress("DEPRECATION")
                audioManager.stopBluetoothSco()
                @Suppress("DEPRECATION")
                audioManager.isSpeakerphoneOn = false
            }
            audioManager.mode = AudioManager.MODE_NORMAL
            if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
                focusRequest?.let { audioManager.abandonAudioFocusRequest(it) }
            } else {
                @Suppress("DEPRECATION")
                audioManager.abandonAudioFocus(null)
            }
            focusRequest = null
        }
    }

    private fun stopPlaybackOnly() {
        aiSpeaking = false
        runCatching {
            liteMediaPlayer?.let {
                if (it.isPlaying) it.stop()
                it.reset()
                it.release()
            }
            liteMediaPlayer = null
        }
        runCatching {
            liveAudioTrack?.pause()
            liveAudioTrack?.flush()
            liveAudioTrack?.play()
        }
        callbacks.onSpeakingState(aiSpeaking = false, userSpeaking = false, thinking = false)
    }

    private fun releaseModeResourcesSync(logLiveUsage: Boolean): JSONObject? {
        modeJob?.cancel()
        modeJob = null

        // Flush any latched in-flight turn usage before building snapshot
        pendingTurnUsage.getAndSet(null)?.let { accumulateLiveUsage(it) }

        val liveDurSec = if (liveStartedAtMs > 0L) (System.currentTimeMillis() - liveStartedAtMs) / 1000.0 else 0.0
        val shouldLog = logLiveUsage && liveDurSec > 2.0 && (liveAudioIn > 0L || liveTextIn > 0L || liveAudioOut > 0L)
        val usagePayload = if (shouldLog) {
            val usageSnap = JSONObject().apply {
                put("textIn", liveTextIn)
                put("audioIn", liveAudioIn)
                put("videoIn", liveVideoIn)
                put("textOut", liveTextOut)
                put("audioOut", liveAudioOut)
            }
            JSONObject().apply {
                put("model", liveModelUsed)
                put("seconds", liveDurSec)
                put("video", liveVideoIn > 0L)
                put("usage", usageSnap)
            }
        } else null
        liveStartedAtMs = 0L

        runCatching { liveWebSocket?.close(1000, "switch_or_hangup") }
        liveWebSocket = null
        liveSetupReady.set(false)

        runCatching {
            liveAudioRecord?.stop()
            liveAudioRecord?.release()
        }
        liveAudioRecord = null

        runCatching {
            liveAudioTrack?.stop()
            liveAudioTrack?.release()
        }
        liveAudioTrack = null

        runCatching {
            liteAudioRecord?.stop()
            liteAudioRecord?.release()
        }
        liteAudioRecord = null

        stopPlaybackOnly()
        return usagePayload
    }

    private suspend fun stopCurrentModeResources(logLiveUsage: Boolean) {
        val usagePayload = releaseModeResourcesSync(logLiveUsage = logLiveUsage)
        if (usagePayload != null && baseUrl.isNotBlank()) {
            runCatching {
                postJson("$baseUrl/api/voice/usage", usagePayload)
            }
        }
    }

    // ── Mode Dispatcher ───────────────────────────────────────────────────────

    private fun launchMode(mode: CallMode, incomingSummary: String, isHotSwitch: Boolean) {
        modeJob?.cancel()
        currentMode = mode
        callbacks.onModeChanged(mode)
        modeJob = scope.launch(Dispatchers.IO) {
            if (mode == CallMode.LITE) {
                runLiteLoop(incomingSummary = incomingSummary, isHotSwitch = isHotSwitch)
            } else {
                runLiveSession(incomingSummary = incomingSummary, isHotSwitch = isHotSwitch)
            }
        }
    }

    // ── LITE MODE (Free / Economical: AudioRecord VAD -> Whisper STT -> Flash-Lite -> Vachana TTS) ──

    @SuppressLint("MissingPermission")
    private suspend fun runLiteLoop(incomingSummary: String, isHotSwitch: Boolean) {
        callbacks.onStatusChanged("💚 โหมดฟรี · กำลังเปิดสาย...")

        // Pre-warm server Lite AI brain in parallel while greeting plays (~5s faster first reply!)
        if (callSessionId.isNotBlank() && baseUrl.isNotBlank()) {
            scope.launch(Dispatchers.IO) {
                runCatching {
                    postJson("$baseUrl/api/voice/brain/warm", JSONObject().put("callSessionId", callSessionId))
                }
            }
        }

        // 1. Fast greeting (~0.1s from per-persona local cache after first call, or speaks incoming summary)
        val pv = personaVoice
        val greetingText = when {
            isHotSwitch -> if (pv.id == "aiteng") "เออ กลับมาโหมดฟรีแล้วโว้ย ประหยัดตังค์ไว้หน่อย มีไรก็ว่ามา!" else "สลับกลับเป็นโหมดประหยัดเรียบร้อยครับ สั่งงานต่อได้เลยครับ"
            incomingSummary.isNotBlank() -> incomingSummary
            pv.greetingCall.isNotBlank() -> pv.greetingCall
            else -> "ขอรับ นายท่าน วาฮิดรับสายแล้วครับ มีเรื่องใดให้บ่าวรับใช้ขอรับ"
        }
        val useCache = !isHotSwitch && incomingSummary.isBlank()
        val greetCacheKey = if (useCache) "greet_lite_${pv.id}_v2" else null
        callbacks.onTranscriptAdded("model", greetingText)
        appendHistory("model", greetingText)
        speakLiteTts(greetingText, cacheKey = greetCacheKey)

        if (!active || currentMode != CallMode.LITE) return

        // 2. Open AudioRecord (16kHz mono PCM16, VOICE_COMMUNICATION -> works with Watch 6 Bluetooth SCO!)
        val sampleRate = 16000
        val minBuf = AudioRecord.getMinBufferSize(
            sampleRate,
            AudioFormat.CHANNEL_IN_MONO,
            AudioFormat.ENCODING_PCM_16BIT
        ).coerceAtLeast(3200)

        val recorder = runCatching {
            AudioRecord(
                MediaRecorder.AudioSource.VOICE_COMMUNICATION,
                sampleRate,
                AudioFormat.CHANNEL_IN_MONO,
                AudioFormat.ENCODING_PCM_16BIT,
                minBuf * 2
            )
        }.getOrNull()

        if (recorder == null || recorder.state != AudioRecord.STATE_INITIALIZED) {
            callbacks.onError("เปิดไมโครโฟนไม่ได้ กรุณาตรวจสอบสิทธิ์บันทึกเสียงขอรับ")
            return
        }
        liteAudioRecord = recorder
        val aec = runCatching {
            if (AcousticEchoCanceler.isAvailable()) AcousticEchoCanceler.create(recorder.audioSessionId)?.apply { enabled = true } else null
        }.getOrNull()
        val ns = runCatching {
            if (NoiseSuppressor.isAvailable()) NoiseSuppressor.create(recorder.audioSessionId)?.apply { enabled = true } else null
        }.getOrNull()

        val frameSamples = 1600 // 100ms at 16kHz
        val pcmBuf = ShortArray(frameSamples)

        try {
            recorder.startRecording()
            callbacks.onStatusChanged("🎧 โหมดฟรี · กำลังฟังนายท่าน...")

            var noiseFloor = 260.0
            var floorSamples = 0
            var badReadCount = 0

            while (currentCoroutineContext().isActive && active && currentMode == CallMode.LITE) {
                // Speak any queued background task completion announcements when idle
                val queuedAnn = pendingAnnouncements.poll()
                if (!queuedAnn.isNullOrBlank()) {
                    callbacks.onTranscriptAdded("model", queuedAnn)
                    appendHistory("model", queuedAnn)
                    speakLiteWithMicPause(recorder, pcmBuf, queuedAnn, cacheKey = null)
                    if (active && currentMode == CallMode.LITE) {
                        callbacks.onStatusChanged("🎧 โหมดฟรี · กำลังฟัง...")
                    }
                    continue
                }

                if (muted || aiSpeaking) {
                    callbacks.onSpeakingState(aiSpeaking = aiSpeaking, userSpeaking = false, thinking = false)
                    delay(120L)
                    continue
                }

                // Wait for speech onset via adaptive-noise-floor RMS VAD
                val speechBytes = ByteArrayOutputStream()
                val preRoll = ArrayDeque<ByteArray>(5)
                var inSpeech = false
                var speechMs = 0
                var silenceMs = 0
                val maxSpeechMs = 22_000
                val endSilenceMs = 900

                while (currentCoroutineContext().isActive && active && currentMode == CallMode.LITE && !muted && !aiSpeaking) {
                    if (!inSpeech && pendingAnnouncements.isNotEmpty()) break
                    val read = recorder.read(pcmBuf, 0, frameSamples)
                    if (read <= 0) {
                        badReadCount++
                        if (badReadCount >= 15) {
                            badReadCount = 0
                            runCatching {
                                recorder.stop()
                                delay(120L)
                                recorder.startRecording()
                            }
                        } else {
                            delay(40L)
                        }
                        continue
                    }
                    badReadCount = 0
                    val rms = computeRms(pcmBuf, read)
                    val rawFrame = shortsToLittleEndianBytes(pcmBuf, read)

                    if (!inSpeech) {
                        floorSamples++
                        val alpha = if (floorSamples < 12) 0.25 else 0.05
                        noiseFloor = noiseFloor * (1.0 - alpha) + rms.coerceAtMost(900.0) * alpha
                    }
                    val speechThreshold = (noiseFloor * 2.4 + 140.0).coerceIn(360.0, 1400.0)

                    if (!inSpeech) {
                        if (preRoll.size >= 4) preRoll.removeFirst()
                        preRoll.addLast(rawFrame)
                        if (rms >= speechThreshold) {
                            inSpeech = true
                            speechMs = 100
                            silenceMs = 0
                            callbacks.onSpeakingState(aiSpeaking = false, userSpeaking = true, thinking = false)
                            callbacks.onStatusChanged("🎙️ กำลังฟังคำสั่งนายท่าน...")
                            while (preRoll.isNotEmpty()) speechBytes.write(preRoll.removeFirst())
                        }
                    } else {
                        speechBytes.write(rawFrame)
                        if (rms >= speechThreshold * 0.68) {
                            speechMs += 100
                            silenceMs = 0
                        } else {
                            silenceMs += 100
                        }
                        if (silenceMs >= endSilenceMs || speechMs >= maxSpeechMs) {
                            break
                        }
                    }
                }

                callbacks.onSpeakingState(aiSpeaking = false, userSpeaking = false, thinking = false)
                if (!active || currentMode != CallMode.LITE || !inSpeech || speechMs < 350) {
                    continue
                }

                // 3. Transcribe speech via Homelab Whisper STT (/api/stt/transcribe?lang=th)
                callbacks.onSpeakingState(aiSpeaking = false, userSpeaking = false, thinking = true)
                callbacks.onStatusChanged("📝 กำลังถอดเสียงคำสั่ง...")
                val wavBytes = wrapPcmAsWav(speechBytes.toByteArray(), sampleRate = sampleRate, channels = 1, bitsPerSample = 16)
                val userText = transcribeWav(wavBytes).trim()
                if (userText.length < 2) {
                    callbacks.onSpeakingState(aiSpeaking = false, userSpeaking = false, thinking = false)
                    callbacks.onStatusChanged("🎧 โหมดฟรี · กำลังฟังนายท่าน...")
                    continue
                }

                callbacks.onTranscriptAdded("user", userText)

                // Fast local voice command check for instant hot-switch to Live
                val localSwitch = detectSwitchIntent(userText)
                if (localSwitch == CallMode.LIVE) {
                    appendHistory("user", userText)
                    val ack = "รับทราบขอรับ นายท่าน บ่าวกำลังสลับเป็นโหมด Gemini Live ให้ทันทีครับ"
                    callbacks.onTranscriptAdded("model", ack)
                    appendHistory("model", ack)
                    speakLiteWithMicPause(recorder, pcmBuf, ack, cacheKey = "wahid_switch_live_v1")
                    hotSwitchMode(CallMode.LIVE, reason = "นายท่านสั่งสลับเป็นโหมด Live กลางสาย: $userText")
                    return
                }

                // 4. Ask Wahid Brain (/api/voice/brain) — history only holds previous turns (no duplicate user turn)
                callbacks.onStatusChanged("🧠 วาฮิดกำลังคิดและตรวจสอบระบบ...")
                val brainJson = callLiteBrain(userText)
                callbacks.onSpeakingState(aiSpeaking = false, userSpeaking = false, thinking = false)
                if (!active || currentMode != CallMode.LITE) return

                if (brainJson == null) {
                    callbacks.onStatusChanged("⚠️ สมองโหมดฟรีตอบช้า ลองพูดอีกครั้งขอรับ")
                    continue
                }

                appendHistory("user", userText)

                val reply = brainJson.optString("reply").trim()
                val switchModeStr = brainJson.optString("switchMode").trim()
                val hangupRequested = brainJson.optBoolean("hangup", false)
                val hangupReason = brainJson.optString("hangupReason", "นายท่านสั่งวางสาย").trim()
                val turnCost = brainJson.optDouble("costThb", 0.0)
                if (turnCost > 0.0) {
                    accumulatedCostThb += turnCost
                    callbacks.onCostUpdated(accumulatedCostThb)
                }

                if (brainRequestedScreenShare(brainJson)) {
                    callbacks.onScreenShareRequested()
                }
                brainOpenPagePath(brainJson)?.let { callbacks.onOpenPageRequested(it) }

                if (reply.isNotBlank()) {
                    callbacks.onTranscriptAdded("model", reply)
                    appendHistory("model", reply)
                    speakLiteWithMicPause(recorder, pcmBuf, reply, cacheKey = null)
                }

                if (hangupRequested) {
                    callbacks.onTranscriptAdded("sys", "📴 กำลังวางสายตามคำสั่ง…")
                    callbacks.onHangupRequested(hangupReason.ifBlank { "นายท่านสั่งวางสาย" })
                    return
                }

                if (switchModeStr.equals("live", ignoreCase = true)) {
                    hotSwitchMode(CallMode.LIVE, reason = "สลับเป็นโหมด Live ตามคำสั่งนายท่าน")
                    return
                }

                if (active && currentMode == CallMode.LITE) {
                    callbacks.onStatusChanged("🎧 โหมดฟรี · กำลังฟังนายท่าน...")
                }
            }
        } catch (_: CancellationException) {
            // Normal cancel on hangup or hot-switch
        } catch (t: Throwable) {
            Log.e(TAG, "Lite loop error", t)
            if (active && currentMode == CallMode.LITE) {
                callbacks.onError("โหมดฟรีขัดข้อง: ${t.message}")
            }
        } finally {
            runCatching { aec?.release() }
            runCatching { ns?.release() }
            runCatching {
                recorder.stop()
                recorder.release()
            }
            if (liteAudioRecord === recorder) liteAudioRecord = null
        }
    }

    private suspend fun speakLiteWithMicPause(
        recorder: AudioRecord,
        drainBuf: ShortArray,
        text: String,
        cacheKey: String?
    ) {
        runCatching { recorder.stop() }
        try {
            speakLiteTts(text, cacheKey)
        } finally {
            if (active && currentMode == CallMode.LITE) {
                delay(140L) // Let trailing speaker/room echo decay before reopening VAD
                runCatching {
                    recorder.startRecording()
                    // Drain ~200ms of residual hardware buffer so TTS tail isn't picked up as speech
                    repeat(2) { recorder.read(drainBuf, 0, drainBuf.size) }
                }
            }
        }
    }

    private suspend fun transcribeWav(wavBytes: ByteArray, retriedAuth: Boolean = false): String {
        return runCatching {
            val url = "$baseUrl/api/stt/transcribe?lang=th"
            val cookie = SessionCookieStore.getCookieHeader(baseUrl)
            val req = Request.Builder()
                .url(url)
                .apply { if (cookie.isNotBlank()) header("Cookie", cookie) }
                .post(wavBytes.toRequestBody("audio/wav".toMediaType()))
                .build()
            SharedHttpClient.voiceHttp.newCall(req).execute().use { resp ->
                if (!retriedAuth && (resp.code == 401 || resp.code == 403 || resp.code in 300..399)) {
                    val app = context.applicationContext as? HomelabApp
                    val pw = app?.vault?.dashboardPassword.orEmpty()
                    if (pw.isNotBlank() && AutoAuthClient.ensureSession(baseUrl, pw, forceRefresh = true).authenticated) {
                        return@runCatching transcribeWav(wavBytes, retriedAuth = true)
                    }
                }
                if (!resp.isSuccessful) return@use ""
                val json = JSONObject(resp.body?.string().orEmpty())
                json.optString("text", "").trim()
            }
        }.getOrDefault("")
    }

    private suspend fun callLiteBrain(text: String): JSONObject? {
        val histArr = JSONArray()
        synchronized(historyLock) {
            history.takeLast(14).forEach { (role, msg) ->
                histArr.put(JSONObject().put("role", role).put("text", msg))
            }
        }
        val payload = JSONObject().apply {
            put("text", text)
            put("history", histArr)
            if (callSessionId.isNotBlank()) put("callSessionId", callSessionId)
            // Latest shared screen at the moment the user finished speaking (memory only, never saved)
            ScreenCaptureService.latestFrame()?.let { frame ->
                put("image", "data:image/jpeg;base64," + Base64.encodeToString(frame.jpeg, Base64.NO_WRAP))
                put("screenShare", true)
            }
        }
        for (attempt in 0..1) {
            val res = runCatching { postJson("$baseUrl/api/voice/brain", payload) }.getOrNull()
            if (res != null) return res
            if (attempt == 0 && active) delay(350L)
        }
        return null
    }

    private fun brainRequestedScreenShare(brainJson: JSONObject): Boolean {
        val tools = brainJson.optJSONArray("tools") ?: return false
        for (i in 0 until tools.length()) {
            if (tools.optJSONObject(i)?.optString("name") == "request_screen_share") return true
        }
        return false
    }

    private fun brainOpenPagePath(brainJson: JSONObject): String? {
        val tools = brainJson.optJSONArray("tools") ?: return null
        for (i in 0 until tools.length()) {
            val t = tools.optJSONObject(i) ?: continue
            if (t.optString("name") != "open_app_page") continue
            val r = t.optJSONObject("result") ?: continue
            if (r.optBoolean("ok", false)) return r.optString("path").ifBlank { null }
        }
        return null
    }

    private fun splitTtsSentences(text: String): List<String> {
        val clean = text.replace(Regex("[*_`#>|]"), "").replace(Regex("https?://\\S+"), "").trim()
        if (clean.length <= 130) return if (clean.isBlank()) emptyList() else listOf(clean)
        val raw = clean.split(Regex("(?<=[.!?。…])\\s+|\\n+")).map { it.trim() }.filter { it.isNotEmpty() }
        val out = mutableListOf<String>()
        for (p in raw) {
            if (out.isNotEmpty() && out.last().length + p.length < 115) {
                out[out.lastIndex] = out.last() + " " + p
            } else {
                out.add(p)
            }
        }
        return out
    }

    private suspend fun speakLiteTts(text: String, cacheKey: String?) {
        val clean = text.trim()
        if (clean.isBlank() || !active) return
        aiSpeaking = true
        callbacks.onSpeakingState(aiSpeaking = true, userSpeaking = false, thinking = false)
        callbacks.onStatusChanged("🗣️ วาฮิดกำลังพูด...")

        try {
            if (cacheKey != null) {
                val cached = File(context.cacheDir, "$cacheKey.audio")
                val audioFile = if (cached.exists() && cached.length() > 512L) cached else fetchTtsToFile(clean, cached)
                if (audioFile != null && audioFile.exists() && audioFile.length() > 100L && active) {
                    playAudioFileBlocking(audioFile)
                }
            } else {
                // Split into sentences and prefetch next sentence in parallel while playing current!
                val sentences = splitTtsSentences(clean)
                if (sentences.isEmpty()) return
                val tempFiles = mutableListOf<File>()
                fun newTempFile(): File = File(context.cacheDir, "wahid_tts_${System.nanoTime()}.audio").also { tempFiles.add(it) }
                try {
                    var currentJob = scope.async(Dispatchers.IO) {
                        fetchTtsToFile(sentences[0], newTempFile())
                    }
                    for (i in sentences.indices) {
                        if (!active || !aiSpeaking) {
                            currentJob.cancel()
                            break
                        }
                        val nextJob = if (i + 1 < sentences.size) {
                            scope.async(Dispatchers.IO) {
                                fetchTtsToFile(sentences[i + 1], newTempFile())
                            }
                        } else null
                        val audioFile = runCatching { currentJob.await() }.getOrNull()
                        if (audioFile != null && audioFile.exists() && audioFile.length() > 100L && active && aiSpeaking) {
                            playAudioFileBlocking(audioFile)
                        }
                        if (audioFile != null) runCatching { audioFile.delete() }
                        if (nextJob != null) currentJob = nextJob
                    }
                } finally {
                    // Always delete any leftover prefetched/interrupted TTS temp files
                    tempFiles.forEach { f -> runCatching { if (f.exists()) f.delete() } }
                }
            }
        } finally {
            aiSpeaking = false
            callbacks.onSpeakingState(aiSpeaking = false, userSpeaking = false, thinking = false)
        }
    }

    private suspend fun fetchTtsToFile(text: String, dest: File, retriedAuth: Boolean = false): File? {
        return runCatching {
            val url = "$baseUrl/api/tts"
            val cookie = SessionCookieStore.getCookieHeader(baseUrl)
            val pv = personaVoice
            val payload = JSONObject().apply {
                put("text", text)
                if (pv.liteVoice.isNotBlank()) put("voice", pv.liteVoice)
                if (pv.speed in 0.75..1.5 && pv.speed != 1.0) put("speed", pv.speed)
            }
            val req = Request.Builder()
                .url(url)
                .header("Content-Type", "application/json")
                .apply { if (cookie.isNotBlank()) header("Cookie", cookie) }
                .post(payload.toString().toRequestBody("application/json; charset=utf-8".toMediaType()))
                .build()
            SharedHttpClient.voiceHttp.newCall(req).execute().use { resp ->
                if (!retriedAuth && (resp.code == 401 || resp.code == 403 || resp.code in 300..399)) {
                    val app = context.applicationContext as? HomelabApp
                    val pw = app?.vault?.dashboardPassword.orEmpty()
                    if (pw.isNotBlank() && AutoAuthClient.ensureSession(baseUrl, pw, forceRefresh = true).authenticated) {
                        return@runCatching fetchTtsToFile(text, dest, retriedAuth = true)
                    }
                }
                if (!resp.isSuccessful) return@use null
                val bytes = resp.body?.bytes() ?: return@use null
                if (bytes.size < 100) return@use null
                FileOutputStream(dest).use { it.write(bytes) }
                dest
            }
        }.getOrNull()
    }

    private suspend fun playAudioFileBlocking(file: File) = withContext(Dispatchers.IO) {
        val done = AtomicBoolean(false)
        val mp = MediaPlayer()
        liteMediaPlayer = mp
        try {
            mp.setAudioAttributes(
                AudioAttributes.Builder()
                    .setUsage(AudioAttributes.USAGE_VOICE_COMMUNICATION)
                    .setContentType(AudioAttributes.CONTENT_TYPE_SPEECH)
                    .build()
            )
            mp.setDataSource(file.absolutePath)
            mp.setOnCompletionListener { done.set(true) }
            mp.setOnErrorListener { _, _, _ ->
                done.set(true)
                true
            }
            mp.prepare()
            mp.start()
            val deadline = System.currentTimeMillis() + (mp.duration.coerceIn(1500, 60_000) + 2500L)
            while (!done.get() && active && aiSpeaking && System.currentTimeMillis() < deadline) {
                delay(60L)
            }
        } catch (t: Throwable) {
            Log.w(TAG, "MediaPlayer error: ${t.message}")
        } finally {
            runCatching {
                if (mp.isPlaying) mp.stop()
                mp.reset()
                mp.release()
            }
            if (liteMediaPlayer === mp) liteMediaPlayer = null
        }
    }

    // ── LIVE MODE (Gemini Live Speech-to-Speech via Ephemeral Token WebSocket) ──

    @SuppressLint("MissingPermission")
    private suspend fun runLiveSession(incomingSummary: String, isHotSwitch: Boolean) {
        callbacks.onStatusChanged("⚡ กำลังขอสิทธิ์และเชื่อมต่อ Gemini Live...")
        liveSetupReady.set(false)
        pendingTurnUsage.set(null)
        liveTextIn = 0L; liveAudioIn = 0L; liveVideoIn = 0L; liveTextOut = 0L; liveAudioOut = 0L

        val handoffText = buildHandoffContext()
        val tokenBody = JSONObject().apply {
            // Let server pick the active persona's Live voice (e.g. Fenrir for Ai-Teng, Charon for Wahid)
            personaVoice.liveVoice.takeIf { it.isNotBlank() }?.let { put("voice", it) }
            liveResumeHandle?.takeIf { it.isNotBlank() }?.let { put("resumeHandle", it) }
            if (handoffText.isNotBlank()) put("handoffContext", handoffText)
            if (incomingSummary.isNotBlank()) put("callbackSummary", incomingSummary)
        }
        val tokenResp = runCatching { postJson("$baseUrl/api/voice/live-token", tokenBody) }.getOrNull()
        val wsUrl = tokenResp?.optString("wsUrl").orEmpty()
        val setupObj = tokenResp?.optJSONObject("setup")
        liveModelUsed = tokenResp?.optString("model").orEmpty().ifBlank { "gemini-4-live" }

        if (wsUrl.isBlank() || setupObj == null) {
            callbacks.onTranscriptAdded("sys", "เชื่อมต่อ Gemini Live ไม่สำเร็จ กำลังสลับกลับเป็นโหมดฟรีอัตโนมัติ")
            hotSwitchMode(CallMode.LITE, reason = "fallback")
            return
        }

        // Prepare 24kHz PCM16 AudioTrack for Gemini Live audio output
        val outSampleRate = 24000
        val outMinBuf = AudioTrack.getMinBufferSize(
            outSampleRate,
            AudioFormat.CHANNEL_OUT_MONO,
            AudioFormat.ENCODING_PCM_16BIT
        ).coerceAtLeast(4800)

        val track = AudioTrack.Builder()
            .setAudioAttributes(
                AudioAttributes.Builder()
                    .setUsage(AudioAttributes.USAGE_VOICE_COMMUNICATION)
                    .setContentType(AudioAttributes.CONTENT_TYPE_SPEECH)
                    .build()
            )
            .setAudioFormat(
                AudioFormat.Builder()
                    .setEncoding(AudioFormat.ENCODING_PCM_16BIT)
                    .setSampleRate(outSampleRate)
                    .setChannelMask(AudioFormat.CHANNEL_OUT_MONO)
                    .build()
            )
            .setBufferSizeInBytes(outMinBuf * 3)
            .setTransferMode(AudioTrack.MODE_STREAM)
            .build()
        liveAudioTrack = track
        track.play()

        val wsClosed = AtomicBoolean(false)
        val goAwayReconnect = AtomicBoolean(false)
        val switchBackRequested = AtomicBoolean(false)
        val hangupRequested = AtomicBoolean(false)
        val hangupArmedAt = AtomicLong(0L)
        val hangupTurnDoneAt = AtomicLong(0L)
        val hangupReasonRef = AtomicReference("นายท่านสั่งวางสาย")
        val inputTranscriptBuf = StringBuilder()
        val outputTranscriptBuf = StringBuilder()
        val pcmOutChannel = Channel<ByteArray>(capacity = 96)
        val playbackJob = scope.launch(Dispatchers.IO) {
            for (pcm in pcmOutChannel) {
                if (!active || currentMode != CallMode.LIVE) break
                runCatching { track.write(pcm, 0, pcm.size) }
            }
        }

        val listener = object : WebSocketListener() {
            override fun onOpen(webSocket: WebSocket, response: Response) {
                val initFrame = JSONObject().put("setup", setupObj)
                webSocket.send(initFrame.toString())
            }

            override fun onMessage(webSocket: WebSocket, text: String) {
                handleLiveServerMessage(
                    raw = text,
                    ws = webSocket,
                    track = track,
                    pcmOutChannel = pcmOutChannel,
                    inputBuf = inputTranscriptBuf,
                    outputBuf = outputTranscriptBuf,
                    isHotSwitch = isHotSwitch,
                    incomingSummary = incomingSummary,
                    switchBackRequested = switchBackRequested,
                    goAwayReconnect = goAwayReconnect,
                    hangupRequested = hangupRequested,
                    hangupArmedAt = hangupArmedAt,
                    hangupTurnDoneAt = hangupTurnDoneAt,
                    hangupReasonRef = hangupReasonRef
                )
            }

            override fun onMessage(webSocket: WebSocket, bytes: okio.ByteString) {
                onMessage(webSocket, bytes.utf8())
            }

            override fun onFailure(webSocket: WebSocket, t: Throwable, response: Response?) {
                Log.w(TAG, "Live WS failure: ${t.message}")
                wsClosed.set(true)
            }

            override fun onClosed(webSocket: WebSocket, code: Int, reason: String) {
                wsClosed.set(true)
            }
        }

        val ws = SharedHttpClient.voiceWs.newWebSocket(Request.Builder().url(wsUrl).build(), listener)
        liveWebSocket = ws
        liveStartedAtMs = System.currentTimeMillis()

        // Wait up to 8s for setupComplete
        val setupDeadline = System.currentTimeMillis() + 8000L
        while (!liveSetupReady.get() && !wsClosed.get() && active && currentMode == CallMode.LIVE && System.currentTimeMillis() < setupDeadline) {
            delay(60L)
        }
        if (!liveSetupReady.get() || wsClosed.get()) {
            pcmOutChannel.close()
            playbackJob.cancel()
            runCatching { ws.close(1000, "setup_failed") }
            if (liveWebSocket === ws) liveWebSocket = null
            runCatching { track.stop(); track.release() }
            if (liveAudioTrack === track) liveAudioTrack = null
            liveResumeHandle = null
            callbacks.onTranscriptAdded("sys", "สาย Gemini Live เชื่อมไม่ติด กำลังสลับกลับเป็นโหมดฟรี")
            if (active && currentMode == CallMode.LIVE) {
                hotSwitchMode(CallMode.LITE, reason = "live_connect_failed")
            }
            return
        }

        callbacks.onStatusChanged("⚡ Gemini Live · คุยโต้ตอบสดได้ทันที")

        // Stream shared screen frames (only when the screen changed) while this Live socket is up
        val screenJob = scope.launch(Dispatchers.IO) {
            var lastSentSeq = 0L
            while (isActive && active && currentMode == CallMode.LIVE && !wsClosed.get()) {
                val frame = ScreenCaptureService.latestFrame()
                if (frame != null && frame.seq != lastSentSeq && liveSetupReady.get()) {
                    lastSentSeq = frame.seq
                    val b64 = Base64.encodeToString(frame.jpeg, Base64.NO_WRAP)
                    val msg = JSONObject().put(
                        "realtimeInput",
                        JSONObject().put("video", JSONObject().put("data", b64).put("mimeType", "image/jpeg"))
                    )
                    runCatching { ws.send(msg.toString()) }
                }
                delay(1000L)
            }
        }

        // Open 16kHz PCM16 AudioRecord to stream microphone to Gemini Live
        val inSampleRate = 16000
        val inMinBuf = AudioRecord.getMinBufferSize(
            inSampleRate,
            AudioFormat.CHANNEL_IN_MONO,
            AudioFormat.ENCODING_PCM_16BIT
        ).coerceAtLeast(3200)

        val recorder = runCatching {
            AudioRecord(
                MediaRecorder.AudioSource.VOICE_COMMUNICATION,
                inSampleRate,
                AudioFormat.CHANNEL_IN_MONO,
                AudioFormat.ENCODING_PCM_16BIT,
                inMinBuf * 2
            )
        }.getOrNull()

        if (recorder == null || recorder.state != AudioRecord.STATE_INITIALIZED) {
            screenJob.cancel()
            pcmOutChannel.close()
            playbackJob.cancel()
            runCatching { ws.close(1000, "mic_init_failed") }
            if (liveWebSocket === ws) liveWebSocket = null
            runCatching { track.stop(); track.release() }
            if (liveAudioTrack === track) liveAudioTrack = null
            callbacks.onError("เปิดไมโครโฟนสำหรับโหมด Live ไม่ได้ขอรับ")
            return
        }
        liveAudioRecord = recorder
        val aec = runCatching {
            if (AcousticEchoCanceler.isAvailable()) AcousticEchoCanceler.create(recorder.audioSessionId)?.apply { enabled = true } else null
        }.getOrNull()
        val ns = runCatching {
            if (NoiseSuppressor.isAvailable()) NoiseSuppressor.create(recorder.audioSessionId)?.apply { enabled = true } else null
        }.getOrNull()

        val chunkSamples = 1600 // 100ms
        val pcmBuf = ShortArray(chunkSamples)
        var liveBadReads = 0

        try {
            recorder.startRecording()
            while (currentCoroutineContext().isActive && active && currentMode == CallMode.LIVE && !wsClosed.get() && !goAwayReconnect.get()) {
                if (hangupRequested.get()) {
                    val turnDone = hangupTurnDoneAt.get()
                    val armedAt = hangupArmedAt.get()
                    val nowMs = System.currentTimeMillis()
                    val readyToHangup = (turnDone > 0L && (nowMs - turnDone) >= 800L && pcmOutChannel.isEmpty)
                        || (armedAt > 0L && (nowMs - armedAt) >= 4500L)
                    if (readyToHangup) {
                        callbacks.onHangupRequested(hangupReasonRef.get())
                        return
                    }
                }
                if (switchBackRequested.get()) {
                    delay(1400L)
                    hotSwitchMode(CallMode.LITE, reason = "user_requested_lite")
                    return
                }
                val read = recorder.read(pcmBuf, 0, chunkSamples)
                if (read <= 0) {
                    liveBadReads++
                    if (liveBadReads >= 15) {
                        liveBadReads = 0
                        runCatching { recorder.stop(); delay(100L); recorder.startRecording() }
                    } else {
                        delay(30L)
                    }
                    continue
                }
                liveBadReads = 0
                if (muted) continue

                val rms = computeRms(pcmBuf, read)
                val speakingNow = rms > 700.0
                callbacks.onSpeakingState(aiSpeaking = aiSpeaking, userSpeaking = speakingNow, thinking = false)

                // Backpressure guard: drop audio frame if WS outbound buffer > 512 KB on slow network
                if (ws.queueSize() > 512 * 1024) continue

                val bytes = shortsToLittleEndianBytes(pcmBuf, read)
                val b64 = Base64.encodeToString(bytes, Base64.NO_WRAP)
                val chunkMsg = JSONObject().put(
                    "realtimeInput",
                    JSONObject().put(
                        "audio",
                        JSONObject()
                            .put("data", b64)
                            .put("mimeType", "audio/pcm;rate=16000")
                    )
                )
                ws.send(chunkMsg.toString())
            }
        } catch (_: CancellationException) {
            // Normal cancel
        } finally {
            screenJob.cancel()
            pcmOutChannel.close()
            playbackJob.cancel()
            runCatching { aec?.release() }
            runCatching { ns?.release() }
            runCatching {
                recorder.stop()
                recorder.release()
            }
            if (liveAudioRecord === recorder) liveAudioRecord = null
            runCatching { ws.close(1000, "live_session_end") }
            if (liveWebSocket === ws) liveWebSocket = null
            runCatching {
                track.stop()
                track.release()
            }
            if (liveAudioTrack === track) liveAudioTrack = null
        }

        if (active && currentMode == CallMode.LIVE && (wsClosed.get() || goAwayReconnect.get()) && !switching && !hangupRequested.get()) {
            if (goAwayReconnect.get() || liveResumeHandle != null) {
                callbacks.onTranscriptAdded("sys", "🔄 กำลังต่อสาย Gemini Live ใหม่อัตโนมัติ...")
                delay(600L)
                if (active && currentMode == CallMode.LIVE && !switching) {
                    runLiveSession(incomingSummary = incomingSummary, isHotSwitch = true)
                    return
                }
            }
            callbacks.onTranscriptAdded("sys", "สาย Gemini Live หลุดการเชื่อมต่อ กำลังสลับกลับเป็นโหมดฟรีให้ต่อเนื่อง")
            hotSwitchMode(CallMode.LITE, reason = "live_ws_closed")
        }
    }

    private fun handleLiveServerMessage(
        raw: String,
        ws: WebSocket,
        track: AudioTrack,
        pcmOutChannel: Channel<ByteArray>,
        inputBuf: StringBuilder,
        outputBuf: StringBuilder,
        isHotSwitch: Boolean,
        incomingSummary: String,
        switchBackRequested: AtomicBoolean,
        goAwayReconnect: AtomicBoolean,
        hangupRequested: AtomicBoolean,
        hangupArmedAt: AtomicLong,
        hangupTurnDoneAt: AtomicLong,
        hangupReasonRef: AtomicReference<String>
    ) {
        val msg = runCatching { JSONObject(raw) }.getOrNull() ?: return

        msg.optJSONObject("sessionResumptionUpdate")?.let { sru ->
            if (sru.optBoolean("resumable", false)) {
                val h = sru.optString("newHandle").trim()
                if (h.isNotBlank()) liveResumeHandle = h
            }
        }
        if (msg.has("goAway")) {
            goAwayReconnect.set(true)
            return
        }

        if (msg.has("setupComplete")) {
            liveSetupReady.set(true)
            val triggerPrompt = when {
                isHotSwitch -> "[ระบบ] เพิ่งสลับจากโหมดประหยัดมาเป็นโหมด Gemini Live ตามคำสั่งนายท่าน แจ้งสั้นๆ 1 ประโยคว่าพร้อมรับคำสั่งในโหมด Live แล้ว"
                incomingSummary.isNotBlank() -> "[ระบบ] นายท่านรับสายเรียกเข้าเรื่อง: $incomingSummary รายงานสั้นๆ 1-2 ประโยคแบบพ่อบ้านชายวาฮิด"
                else -> "[ระบบ] นายท่านเพิ่งโทรเข้ามาในโหมด Live ทักทายสั้นๆ 1 ประโยคแบบพ่อบ้านชายวาฮิด"
            }
            val turn = JSONObject().put(
                "clientContent",
                JSONObject()
                    .put(
                        "turns",
                        JSONArray().put(
                            JSONObject()
                                .put("role", "user")
                                .put("parts", JSONArray().put(JSONObject().put("text", triggerPrompt)))
                        )
                    )
                    .put("turnComplete", true)
            )
            ws.send(turn.toString())
            return
        }

        // Latch latest usageMetadata for this turn; accumulate once on turnComplete (matching public/call.js)
        msg.optJSONObject("usageMetadata")?.let { u ->
            pendingTurnUsage.set(u)
        }

        // Tool calls from Gemini Live
        msg.optJSONObject("toolCall")?.optJSONArray("functionCalls")?.let { calls ->
            scope.launch(Dispatchers.IO) {
                val responses = JSONArray()
                for (i in 0 until calls.length()) {
                    val fc = calls.optJSONObject(i) ?: continue
                    val callId = fc.optString("id")
                    val name = fc.optString("name")
                    val args = fc.optJSONObject("args") ?: JSONObject()

                    callbacks.onStatusChanged("🔧 วาฮิดกำลังรันเครื่องมือ: $name...")
                    if (name == "request_screen_share") {
                        callbacks.onScreenShareRequested()
                    }
                    if (name == "switch_call_mode") {
                        val target = args.optString("target_mode", "lite")
                        if (target.equals("lite", ignoreCase = true)) {
                            switchBackRequested.set(true)
                        }
                    }

                    val toolPayload = JSONObject().apply {
                        put("name", name)
                        put("args", args)
                        put("mode", "live")
                        if (callSessionId.isNotBlank()) put("callSessionId", callSessionId)
                        val spoken = synchronized(transcriptBufLock) { inputBuf.toString().trim() }
                        if (spoken.isNotBlank()) put("rawUserText", spoken)
                    }
                    val respJson = runCatching { postJson("$baseUrl/api/voice/tool", toolPayload) }.getOrNull()
                    val resultObj = respJson?.optJSONObject("result")
                        ?: JSONObject().put("ok", false).put("error", "เรียกเครื่องมือไม่สำเร็จ")
                    if (name == "open_app_page" && resultObj.optBoolean("ok", false)) {
                        resultObj.optString("path").takeIf { it.isNotBlank() }?.let { callbacks.onOpenPageRequested(it) }
                    }
                    if (name == "hangup_call" && resultObj.optBoolean("ok", false) && resultObj.optBoolean("hangup", true)) {
                        hangupReasonRef.set(resultObj.optString("reason", "นายท่านสั่งวางสาย").ifBlank { "นายท่านสั่งวางสาย" })
                        hangupArmedAt.set(System.currentTimeMillis())
                        hangupRequested.set(true)
                        callbacks.onTranscriptAdded("sys", "📴 กำลังวางสายตามคำสั่ง…")
                    }

                    responses.put(
                        JSONObject()
                            .put("id", callId)
                            .put("name", name)
                            .put("response", JSONObject().put("result", resultObj))
                    )
                }
                ws.send(JSONObject().put("toolResponse", JSONObject().put("functionResponses", responses)).toString())
                if (active && currentMode == CallMode.LIVE) {
                    callbacks.onStatusChanged("⚡ Gemini Live · คุยโต้ตอบสดได้ทันที")
                }
            }
        }

        // Server content (Audio + Transcripts + Interruption)
        msg.optJSONObject("serverContent")?.let { sc ->
            if (sc.optBoolean("interrupted", false)) {
                aiSpeaking = false
                while (pcmOutChannel.tryReceive().isSuccess) { /* drain buffered audio */ }
                runCatching {
                    track.pause()
                    track.flush()
                    track.play()
                }
                callbacks.onSpeakingState(aiSpeaking = false, userSpeaking = true, thinking = false)
            }

            sc.optJSONObject("inputTranscription")?.optString("text")?.takeIf { it.isNotBlank() }?.let { chunk ->
                val cur = synchronized(transcriptBufLock) {
                    inputBuf.append(chunk)
                    inputBuf.toString()
                }
                if (detectSwitchIntent(cur) == CallMode.LITE) {
                    switchBackRequested.set(true)
                }
            }

            sc.optJSONObject("outputTranscription")?.optString("text")?.takeIf { it.isNotBlank() }?.let { chunk ->
                synchronized(transcriptBufLock) { outputBuf.append(chunk) }
            }

            sc.optJSONObject("modelTurn")?.optJSONArray("parts")?.let { parts ->
                for (i in 0 until parts.length()) {
                    val p = parts.optJSONObject(i) ?: continue
                    val inline = p.optJSONObject("inlineData") ?: continue
                    val mime = inline.optString("mimeType")
                    val b64 = inline.optString("data")
                    if (mime.startsWith("audio/pcm") && b64.isNotBlank()) {
                        val pcm = runCatching { Base64.decode(b64, Base64.DEFAULT) }.getOrNull() ?: continue
                        aiSpeaking = true
                        callbacks.onSpeakingState(aiSpeaking = true, userSpeaking = false, thinking = false)
                        pcmOutChannel.trySend(pcm)
                    }
                }
            }

            if (sc.optBoolean("turnComplete", false)) {
                aiSpeaking = false
                callbacks.onSpeakingState(aiSpeaking = false, userSpeaking = false, thinking = false)
                val (userFull, aiFull) = synchronized(transcriptBufLock) {
                    val u = inputBuf.toString().trim()
                    val a = outputBuf.toString().trim()
                    inputBuf.setLength(0)
                    outputBuf.setLength(0)
                    u to a
                }
                if (userFull.isNotBlank()) {
                    callbacks.onTranscriptAdded("user", userFull)
                    appendHistory("user", userFull)
                }
                if (aiFull.isNotBlank()) {
                    callbacks.onTranscriptAdded("model", aiFull)
                    appendHistory("model", aiFull)
                }
                pendingTurnUsage.getAndSet(null)?.let { u ->
                    accumulateLiveUsage(u)
                }
                if (hangupRequested.get()) {
                    hangupTurnDoneAt.compareAndSet(0L, System.currentTimeMillis())
                }
            }
        }
    }

    private fun accumulateLiveUsage(meta: JSONObject) {
        val inDet = meta.optJSONArray("promptTokensDetails")
        if (inDet != null && inDet.length() > 0) {
            for (i in 0 until inDet.length()) {
                val d = inDet.optJSONObject(i) ?: continue
                val cnt = d.optLong("tokenCount", 0L)
                when (d.optString("modality")) {
                    "AUDIO" -> liveAudioIn += cnt
                    "IMAGE", "VIDEO" -> liveVideoIn += cnt
                    else -> liveTextIn += cnt
                }
            }
        } else {
            liveTextIn += meta.optLong("promptTokenCount", 0L)
        }
        val outDet = meta.optJSONArray("responseTokensDetails") ?: meta.optJSONArray("candidatesTokensDetails")
        if (outDet != null && outDet.length() > 0) {
            for (i in 0 until outDet.length()) {
                val d = outDet.optJSONObject(i) ?: continue
                val cnt = d.optLong("tokenCount", 0L)
                if (d.optString("modality") == "AUDIO") liveAudioOut += cnt else liveTextOut += cnt
            }
        } else {
            liveTextOut += meta.optLong("responseTokenCount", meta.optLong("candidatesTokenCount", 0L))
        }
        liveTextOut += meta.optLong("thoughtsTokenCount", 0L)

        // Matches voice-call-manager.js PRICES.live & USD_THB = 34
        val usd = (liveTextIn * 0.75 + liveAudioIn * 3.0 + liveVideoIn * 1.0 + liveTextOut * 4.5 + liveAudioOut * 12.0) / 1_000_000.0
        val liveThb = usd * 34.0
        val totalThb = accumulatedCostThb + liveThb
        callbacks.onCostUpdated(totalThb)

        // Enforce liveCostAlertThb budget guardrail
        val alertLimit = ((context.applicationContext as? HomelabApp)?.vault?.liveCostAlertThb ?: 15f).toDouble().coerceAtLeast(1.0)
        val bucket = (totalThb / alertLimit).toInt()
        if (bucket > lastCostAlertBucket && bucket >= 1) {
            lastCostAlertBucket = bucket
            callbacks.onTranscriptAdded(
                "sys",
                String.format(Locale.US, "💰 ค่าโทร Gemini Live แตะ ฿%.2f (เกณฑ์เตือน ฿%.0f) — พูด \"กลับไปแบบฟรี\" เพื่อหยุดคิดเงินได้", totalThb, alertLimit)
            )
        }
    }

    // ── Helpers ───────────────────────────────────────────────────────────────

    private suspend fun postJson(url: String, body: JSONObject, retriedAuth: Boolean = false): JSONObject {
        val cookie = SessionCookieStore.getCookieHeader(baseUrl)
        val req = Request.Builder()
            .url(url)
            .header("Content-Type", "application/json")
            .header("Accept", "application/json")
            .apply { if (cookie.isNotBlank()) header("Cookie", cookie) }
            .post(body.toString().toRequestBody("application/json; charset=utf-8".toMediaType()))
            .build()
        SharedHttpClient.voiceHttp.newCall(req).execute().use { resp ->
            if (!retriedAuth && (resp.code == 401 || resp.code == 403 || resp.code in 300..399)) {
                val app = context.applicationContext as? HomelabApp
                val pw = app?.vault?.dashboardPassword.orEmpty()
                if (pw.isNotBlank() && AutoAuthClient.ensureSession(baseUrl, pw, forceRefresh = true).authenticated) {
                    return postJson(url, body, retriedAuth = true)
                }
            }
            val raw = resp.body?.string().orEmpty()
            if (!resp.isSuccessful) {
                throw IllegalStateException("HTTP ${resp.code}: ${raw.take(120)}")
            }
            return JSONObject(raw)
        }
    }

    private fun appendHistory(role: String, text: String) {
        synchronized(historyLock) {
            history.add(role to text.take(800))
            while (history.size > 20) history.removeAt(0)
        }
    }

    private fun buildHandoffContext(): String {
        synchronized(historyLock) {
            if (history.isEmpty()) return ""
            return history.takeLast(10).joinToString("\n") { (role, msg) ->
                val who = if (role == "user") "นายท่าน" else "วาฮิด"
                "$who: $msg"
            }.take(2400)
        }
    }

    companion object {
        private const val TAG = "WahidAudioEngine"

        private val SWITCH_TO_LITE_REGEX = Regex(
            "(คุยแบบฟรี|กลับไปแบบฟรี|กลับไปฟรี|คุยแบบประหยัด|โหมดฟรี|โหมดประหยัด|(?:สลับ|เปลี่ยน)(?:เป็น|ไป)?\\s*(?:โหมด\\s*)?(?:ฟรี|ประหยัด|lite|ไลท์)|(?<!เ)ปิดโหมด\\s*(?:ไลฟ์|live)|เลิกโหมด\\s*(?:ไลฟ์|live)|โหมด\\s*(?:lite|ไลท์)|switch\\s+(?:to\\s+)?(?:lite|free)(?:\\s+mode)?)",
            RegexOption.IGNORE_CASE
        )
        private val SWITCH_TO_LIVE_REGEX = Regex(
            "(คุยแบบจ่ายตัง|คุยแบบแพง|โหมดจ่ายตัง|โหมดแพง|(?:สลับ|เปลี่ยน)(?:เป็น|ไป)?\\s*(?:โหมด\\s*)?(?:ไลฟ์|live)|เปิดโหมด\\s*(?:ไลฟ์|live)|เข้าโหมด\\s*(?:ไลฟ์|live)|โหมดเสียตัง|(?:คุย|ใช้)(?:แบบ|โหมด)\\s*(?:ไลฟ์|live)|(?<!ปิด)(?<!เลิก)โหมด\\s*(?:ไลฟ์|live)|ใช้\\s*gemini\\s*live|switch\\s+(?:to\\s+)?live(?:\\s+mode)?)",
            RegexOption.IGNORE_CASE
        )

        fun detectSwitchIntent(text: String): CallMode? {
            if (text.isBlank()) return null
            // Check LITE first so 'ปิดโหมด live' / 'เลิกโหมดไลฟ์' never misfires as LIVE
            if (SWITCH_TO_LITE_REGEX.containsMatchIn(text)) return CallMode.LITE
            if (SWITCH_TO_LIVE_REGEX.containsMatchIn(text)) return CallMode.LIVE
            return null
        }

        private fun computeRms(samples: ShortArray, count: Int): Double {
            if (count <= 0) return 0.0
            var sum = 0.0
            for (i in 0 until count) {
                val s = samples[i].toDouble()
                sum += s * s
            }
            return sqrt(sum / count)
        }

        private fun shortsToLittleEndianBytes(samples: ShortArray, count: Int): ByteArray {
            val out = ByteArray(count * 2)
            val bb = ByteBuffer.wrap(out).order(ByteOrder.LITTLE_ENDIAN)
            for (i in 0 until count) bb.putShort(samples[i])
            return out
        }

        private fun wrapPcmAsWav(pcmData: ByteArray, sampleRate: Int, channels: Int, bitsPerSample: Int): ByteArray {
            val byteRate = sampleRate * channels * bitsPerSample / 8
            val totalDataLen = pcmData.size + 36
            val header = ByteArray(44)
            val bb = ByteBuffer.wrap(header).order(ByteOrder.LITTLE_ENDIAN)
            bb.put("RIFF".toByteArray(Charsets.US_ASCII))
            bb.putInt(totalDataLen)
            bb.put("WAVE".toByteArray(Charsets.US_ASCII))
            bb.put("fmt ".toByteArray(Charsets.US_ASCII))
            bb.putInt(16) // PCM chunk size
            bb.putShort(1.toShort()) // AudioFormat = PCM
            bb.putShort(channels.toShort())
            bb.putInt(sampleRate)
            bb.putInt(byteRate)
            bb.putShort((channels * bitsPerSample / 8).toShort())
            bb.putShort(bitsPerSample.toShort())
            bb.put("data".toByteArray(Charsets.US_ASCII))
            bb.putInt(pcmData.size)

            val out = ByteArray(44 + pcmData.size)
            System.arraycopy(header, 0, out, 0, 44)
            System.arraycopy(pcmData, 0, out, 44, pcmData.size)
            return out
        }
    }
}
