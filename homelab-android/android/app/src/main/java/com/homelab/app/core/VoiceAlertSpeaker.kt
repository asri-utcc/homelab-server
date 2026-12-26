package com.homelab.app.core

import android.content.Context
import android.media.AudioAttributes
import android.media.AudioFocusRequest
import android.media.AudioManager
import android.os.Build
import android.speech.tts.TextToSpeech
import android.speech.tts.UtteranceProgressListener
import java.util.Locale
import java.util.concurrent.atomic.AtomicInteger

/**
 * Speaks short Personal Map / Geofence / Scale alerts through the navigation-guidance audio
 * stream so it ducks music and plays over car Bluetooth. Tracks active utterance count so
 * audio focus is abandoned cleanly only after the last queued sentence finishes or errors.
 */
object VoiceAlertSpeaker {
    private var tts: TextToSpeech? = null
    @Volatile private var ready = false
    private val pending = ArrayDeque<String>()
    private val inFlight = AtomicInteger(0)
    private var focusRequest: AudioFocusRequest? = null

    private val attrs: AudioAttributes = AudioAttributes.Builder()
        .setUsage(AudioAttributes.USAGE_ASSISTANCE_NAVIGATION_GUIDANCE)
        .setContentType(AudioAttributes.CONTENT_TYPE_SPEECH)
        .build()

    @Synchronized
    fun speak(context: Context, text: String) {
        val clean = text.trim().take(400)
        if (clean.isEmpty()) return
        val engine = tts
        if (engine == null) {
            pending.addLast(clean)
            val app = context.applicationContext
            tts = TextToSpeech(app) { status ->
                synchronized(this) {
                    ready = status == TextToSpeech.SUCCESS
                    if (ready) {
                        tts?.let { t ->
                            val th = Locale("th", "TH")
                            if (t.isLanguageAvailable(th) >= TextToSpeech.LANG_AVAILABLE) t.language = th
                            t.setAudioAttributes(attrs)
                            t.setSpeechRate(1.05f)
                            t.setOnUtteranceProgressListener(object : UtteranceProgressListener() {
                                override fun onStart(utteranceId: String?) {}
                                override fun onDone(utteranceId: String?) { onUtteranceFinished(app) }
                                override fun onError(utteranceId: String?, errorCode: Int) { onUtteranceFinished(app) }
                                @Deprecated("Deprecated in Java")
                                override fun onError(utteranceId: String?) { onUtteranceFinished(app) }
                            })
                        }
                        while (pending.isNotEmpty()) say(app, pending.removeFirst())
                    } else {
                        pending.clear()
                    }
                }
            }
            return
        }
        if (!ready) { pending.addLast(clean); return }
        say(context.applicationContext, clean)
    }

    private fun onUtteranceFinished(context: Context) {
        if (inFlight.decrementAndGet() <= 0) {
            inFlight.set(0)
            abandonFocus(context)
        }
    }

    private fun say(context: Context, text: String) {
        if (inFlight.incrementAndGet() == 1) {
            requestFocus(context)
        }
        val rc = tts?.speak(text, TextToSpeech.QUEUE_ADD, null, "map-${System.nanoTime()}")
        if (rc != TextToSpeech.SUCCESS) {
            onUtteranceFinished(context)
        }
    }

    private fun requestFocus(context: Context) {
        val am = context.getSystemService(Context.AUDIO_SERVICE) as? AudioManager ?: return
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
            val req = AudioFocusRequest.Builder(AudioManager.AUDIOFOCUS_GAIN_TRANSIENT_MAY_DUCK)
                .setAudioAttributes(attrs)
                .build()
            focusRequest = req
            runCatching { am.requestAudioFocus(req) }
        }
    }

    private fun abandonFocus(context: Context) {
        val am = context.getSystemService(Context.AUDIO_SERVICE) as? AudioManager ?: return
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
            focusRequest?.let { runCatching { am.abandonAudioFocusRequest(it) } }
            focusRequest = null
        }
    }

    @Synchronized
    fun shutdown() {
        runCatching { tts?.stop(); tts?.shutdown() }
        tts = null
        ready = false
        inFlight.set(0)
        pending.clear()
    }
}
