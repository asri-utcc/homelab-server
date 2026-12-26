package com.homelab.app.core

import android.content.Context
import android.media.AudioManager
import android.os.Handler
import android.os.Looper
import android.webkit.WebView
import java.lang.ref.WeakReference

/**
 * Battery: the portal WebView kept running dashboard JS (polling, SSE, WebSockets, 3D pages)
 * for as long as the background service kept the process alive. Pause it a minute after the
 * app leaves the screen, unless a call or audio is playing; resume instantly on return.
 */
object WebViewPowerGate {

    private const val PAUSE_GRACE_MS = 60_000L
    private const val BUSY_RECHECK_MS = 60_000L

    private val handler = Handler(Looper.getMainLooper())
    private var webViewRef: WeakReference<WebView>? = null
    private var appContext: Context? = null
    private var paused = false
    private var hidden = false

    private val pauseRunnable = object : Runnable {
        override fun run() {
            if (!hidden || paused) return
            val wv = webViewRef?.get() ?: return
            if (isAudioBusy()) {
                handler.postDelayed(this, BUSY_RECHECK_MS)
                return
            }
            runCatching {
                wv.onPause()
                wv.pauseTimers()
            }
            paused = true
        }
    }

    fun attach(webView: WebView) {
        webViewRef = WeakReference(webView)
        appContext = webView.context.applicationContext
        if (hidden) schedulePause()
    }

    fun detach(webView: WebView) {
        if (webViewRef?.get() === webView) {
            handler.removeCallbacks(pauseRunnable)
            if (paused) runCatching { webView.resumeTimers() } // timers are process-wide
            paused = false
            webViewRef = null
        }
    }

    fun onAppHidden() {
        hidden = true
        schedulePause()
    }

    fun onAppVisible() {
        hidden = false
        handler.removeCallbacks(pauseRunnable)
        if (!paused) return
        webViewRef?.get()?.let { wv ->
            runCatching {
                wv.resumeTimers()
                wv.onResume()
            }
        }
        paused = false
    }

    private fun schedulePause() {
        handler.removeCallbacks(pauseRunnable)
        handler.postDelayed(pauseRunnable, PAUSE_GRACE_MS)
    }

    private fun isAudioBusy(): Boolean {
        val am = appContext?.getSystemService(Context.AUDIO_SERVICE) as? AudioManager ?: return false
        return am.mode == AudioManager.MODE_IN_COMMUNICATION || am.mode == AudioManager.MODE_IN_CALL || am.isMusicActive
    }
}
