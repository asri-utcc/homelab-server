package com.homelab.gamezone

import android.annotation.SuppressLint
import android.app.Activity
import android.content.ActivityNotFoundException
import android.content.Intent
import android.net.Uri
import android.os.Build
import android.os.Bundle
import android.view.View
import android.view.ViewGroup
import android.view.WindowInsets
import android.view.WindowInsetsController
import android.view.WindowManager
import android.webkit.JavascriptInterface
import android.webkit.RenderProcessGoneDetail
import android.webkit.WebChromeClient
import android.webkit.WebResourceRequest
import android.webkit.WebResourceResponse
import android.webkit.WebView
import android.webkit.WebViewClient
import android.widget.FrameLayout
import java.io.ByteArrayInputStream
import java.io.IOException

/**
 * Game Zone — the /games hub of lab-dashboard packaged as an offline app.
 * Every page is served from assets/www on a fixed https origin, so the absolute
 * "/games/..." URLs in the pages work unchanged and localStorage (scores, saves) persists.
 */
class MainActivity : Activity() {
    companion object {
        // Reserved WebView host: requests to it never reach the network
        const val HOST = "appassets.androidplatform.net"
        const val HOME = "https://$HOST/games"
        // Server-hosted games (multiplayer / cloud saves) open in the browser instead
        const val ONLINE_BASE = "https://homelab.tail285279.ts.net"
        val ONLINE_PREFIXES = listOf("/war", "/rpg")
        const val BG = 0xFF06061A.toInt()

        // Hide the hub's "⌂ back to dashboard" button — there is no dashboard inside the app
        const val HEAD_INJECT = "<style>.gz-appbar a.hub-only[href=\"/\"]{display:none!important}</style>"

        // Snooker runs inside the hub page; Android back should close it like the ← button does
        const val BACK_JS = "(function(){var b=document.getElementById('btn-back-hub');" +
            "if(b&&!b.classList.contains('hidden')){b.click();return true}return false})()"

        val MIME = mapOf(
            "html" to "text/html", "js" to "text/javascript", "css" to "text/css",
            "json" to "application/json", "svg" to "image/svg+xml", "png" to "image/png",
            "jpg" to "image/jpeg", "jpeg" to "image/jpeg", "webp" to "image/webp", "gif" to "image/gif",
            "ico" to "image/x-icon", "mp3" to "audio/mpeg", "ogg" to "audio/ogg", "wav" to "audio/wav",
            "woff2" to "font/woff2", "woff" to "font/woff", "ttf" to "font/ttf"
        )
    }

    private lateinit var web: WebView

    @SuppressLint("SetJavaScriptEnabled")
    override fun onCreate(b: Bundle?) {
        super.onCreate(b)
        web = WebView(this).apply {
            setBackgroundColor(BG)
            isVerticalScrollBarEnabled = false
            overScrollMode = View.OVER_SCROLL_NEVER
            settings.javaScriptEnabled = true
            settings.domStorageEnabled = true
            settings.mediaPlaybackRequiresUserGesture = false
            settings.allowFileAccess = false
            settings.allowContentAccess = false
            // Big system font sizes break the fixed game boards
            settings.textZoom = 100
            // "HomelabAndroid" makes android-game-shell.js enable its in-app tweaks
            settings.userAgentString = "${settings.userAgentString} HomelabAndroid/GameZone-${BuildConfig.VERSION_NAME}"
            webViewClient = Client()
            webChromeClient = WebChromeClient()
            addJavascriptInterface(Bridge(), "HomelabAndroid")
        }
        val root = FrameLayout(this).apply {
            setBackgroundColor(BG)
            addView(web, FrameLayout.LayoutParams(ViewGroup.LayoutParams.MATCH_PARENT, ViewGroup.LayoutParams.MATCH_PARENT))
        }
        if (Build.VERSION.SDK_INT >= 30) {
            // Draw edge-to-edge (forced on Android 15 anyway) and keep the page clear of the notch/bars ourselves
            window.setDecorFitsSystemWindows(false)
            window.attributes.layoutInDisplayCutoutMode = WindowManager.LayoutParams.LAYOUT_IN_DISPLAY_CUTOUT_MODE_SHORT_EDGES
            root.setOnApplyWindowInsetsListener { v, insets ->
                val i = insets.getInsets(WindowInsets.Type.systemBars() or WindowInsets.Type.displayCutout() or WindowInsets.Type.ime())
                v.setPadding(i.left, i.top, i.right, i.bottom)
                insets
            }
        }
        setContentView(root)
        immersive()
        if (b == null || web.restoreState(b) == null) web.loadUrl(HOME)
    }

    private fun immersive() {
        if (Build.VERSION.SDK_INT >= 30) {
            window.insetsController?.let {
                it.hide(WindowInsets.Type.systemBars())
                it.systemBarsBehavior = WindowInsetsController.BEHAVIOR_SHOW_TRANSIENT_BARS_BY_SWIPE
            }
        } else {
            @Suppress("DEPRECATION")
            window.decorView.systemUiVisibility = View.SYSTEM_UI_FLAG_IMMERSIVE_STICKY or
                View.SYSTEM_UI_FLAG_FULLSCREEN or View.SYSTEM_UI_FLAG_HIDE_NAVIGATION
        }
    }

    override fun onWindowFocusChanged(hasFocus: Boolean) {
        super.onWindowFocusChanged(hasFocus)
        if (hasFocus) immersive()
    }

    private fun isHub(u: Uri?) = u?.host == HOST && u.path in setOf(null, "", "/", "/games", "/games/", "/games.html")

    @Deprecated("Still delivered without android:enableOnBackInvokedCallback")
    override fun onBackPressed() {
        web.evaluateJavascript(BACK_JS) { handled ->
            if (handled == "true") return@evaluateJavascript
            // Game page → hub (history is cleared on every hub load); hub → leave the app
            if (isHub(web.url?.let(Uri::parse))) finish() else web.loadUrl(HOME)
        }
    }

    override fun onPause() {
        web.onPause()
        super.onPause()
    }

    override fun onResume() {
        super.onResume()
        web.onResume()
    }

    override fun onSaveInstanceState(out: Bundle) {
        super.onSaveInstanceState(out)
        web.saveState(out)
    }

    override fun onDestroy() {
        (web.parent as? ViewGroup)?.removeView(web)
        web.destroy()
        super.onDestroy()
    }

    private fun openExternal(u: Uri) {
        try {
            startActivity(Intent(Intent.ACTION_VIEW, u))
        } catch (_: ActivityNotFoundException) {
        }
    }

    private fun serve(rawPath: String): WebResourceResponse {
        val path = if (isHub(Uri.parse("https://$HOST$rawPath"))) "/games.html" else rawPath
        val mime = MIME[path.substringAfterLast('.', "").lowercase()] ?: "application/octet-stream"
        val text = mime.startsWith("text/") || mime == "application/json"
        return try {
            if (path.contains("..")) throw IOException(path)
            val name = "www$path"
            if (mime == "text/html") {
                val html = assets.open(name).bufferedReader().use { it.readText() }
                    .replaceFirst("</head>", "$HEAD_INJECT</head>")
                WebResourceResponse(mime, "utf-8", ByteArrayInputStream(html.toByteArray()))
            } else {
                WebResourceResponse(mime, if (text) "utf-8" else null, assets.open(name))
            }
        } catch (_: IOException) {
            WebResourceResponse("text/plain", "utf-8", 404, "Not Found", emptyMap(), ByteArrayInputStream(ByteArray(0)))
        }
    }

    private inner class Client : WebViewClient() {
        override fun shouldInterceptRequest(view: WebView, req: WebResourceRequest): WebResourceResponse? {
            val u = req.url
            return if (u.host == HOST) serve(u.path ?: "/") else null
        }

        override fun shouldOverrideUrlLoading(view: WebView, req: WebResourceRequest): Boolean {
            val u = req.url
            if (u.host != HOST) {
                openExternal(u)
                return true
            }
            val p = u.path ?: "/"
            if (ONLINE_PREFIXES.any { p == it || p.startsWith("$it/") }) {
                openExternal(Uri.parse(ONLINE_BASE + p))
                return true
            }
            return false
        }

        override fun onPageFinished(view: WebView, url: String?) {
            if (isHub(url?.let(Uri::parse))) view.clearHistory()
        }

        override fun onRenderProcessGone(view: WebView, detail: RenderProcessGoneDetail): Boolean {
            recreate()
            return true
        }
    }

    private inner class Bridge {
        @JavascriptInterface
        fun setKeepScreenOn(on: Boolean) = runOnUiThread {
            if (on) window.addFlags(WindowManager.LayoutParams.FLAG_KEEP_SCREEN_ON)
            else window.clearFlags(WindowManager.LayoutParams.FLAG_KEEP_SCREEN_ON)
        }

        @JavascriptInterface
        fun getAppVersion(): String = BuildConfig.VERSION_NAME
    }
}
