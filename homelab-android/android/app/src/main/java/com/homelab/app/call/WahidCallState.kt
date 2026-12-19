package com.homelab.app.call

enum class CallPhase {
    IDLE,
    RINGING_INCOMING,
    CONNECTING,
    ACTIVE,
    SWITCHING_MODE,
    ENDED,
    ERROR
}

enum class CallMode(val apiValue: String, val labelTh: String) {
    LITE("lite", "ฟรี / ประหยัด"),
    LIVE("live", "Gemini Live (จ่ายตังค์)");

    companion object {
        fun fromString(raw: String?): CallMode {
            return if (raw.equals("live", ignoreCase = true)) LIVE else LITE
        }
    }
}

enum class CallDirection {
    OUTGOING,
    INCOMING
}

enum class AudioRouteMode(val labelTh: String) {
    BLUETOOTH("บลูทูธ / นาฬิกา"),
    SPEAKER("ลำโพง"),
    EARPIECE("แนบหู")
}

data class CallTranscriptItem(
    val id: Long = System.nanoTime(),
    val role: String, // "user", "model", "sys"
    val text: String,
    val timestampMs: Long = System.currentTimeMillis()
)

data class CallTaskItem(
    val id: String,
    val title: String,
    val status: String,
    val liveStep: String = "",
    val elapsedSec: Int = 0,
    val summary: String = "",
    val chatUrl: String = ""
)

data class IncomingCallPayload(
    val callId: String,
    val callerName: String = "วาฮิด (Homelab)",
    val title: String = "📞 วาฮิดโทรหา",
    val reason: String = "",
    val summary: String = "",
    val urgency: String = "important",
    val mode: CallMode = CallMode.LITE,
    val category: String = "general",
    val taskId: String = ""
)

data class WahidCallUiState(
    val phase: CallPhase = CallPhase.IDLE,
    val callId: String = "",
    val direction: CallDirection = CallDirection.OUTGOING,
    val mode: CallMode = CallMode.LITE,
    val callerName: String = "วาฮิด (Homelab)",
    val subtitle: String = "พ่อบ้านอัจฉริยะส่วนตัว",
    val incomingSummary: String = "",
    val urgency: String = "important",
    val statusText: String = "",
    val errorText: String? = null,
    val muted: Boolean = false,
    val audioRoute: AudioRouteMode = AudioRouteMode.SPEAKER,
    val bluetoothAvailable: Boolean = false,
    val bluetoothDeviceName: String = "",
    val durationSec: Long = 0L,
    val estimatedCostThb: Double = 0.0,
    val isAiSpeaking: Boolean = false,
    val isUserSpeaking: Boolean = false,
    val isThinking: Boolean = false,
    val initiatedFromWatch: Boolean = false,
    val screenSharing: Boolean = false,
    val transcript: List<CallTranscriptItem> = emptyList(),
    val activeTasks: List<CallTaskItem> = emptyList()
)
