package com.homelab.app.core

import android.webkit.CookieManager
import java.util.concurrent.ConcurrentHashMap

/**
 * Lightweight session cookie store so background services & native voice calls NEVER have to
 * initialize Android's WebView CookieManager (which loads ~80-120 MB of Chromium native libs)
 * on cold boot or while running headless in the background.
 *
 * When WebPortalScreen actually mounts a WebView, [markWebViewReady] syncs cookies both ways.
 */
object SessionCookieStore {

    private val hostCookies = ConcurrentHashMap<String, String>()

    @Volatile
    private var vaultRef: SecureVault? = null

    @Volatile
    private var webViewReady: Boolean = false

    fun init(vault: SecureVault) {
        vaultRef = vault
        val saved = vault.cachedSessionCookie
        if (saved.isNotBlank()) {
            hostCookies[GLOBAL_KEY] = saved
        }
    }

    fun getCookieHeader(baseUrl: String): String {
        val key = normalizeOrigin(baseUrl)
        val cached = hostCookies[key]?.takeIf { it.isNotBlank() }
            ?: hostCookies[GLOBAL_KEY]?.takeIf { it.isNotBlank() }
        if (cached != null) return cached

        // Only touch WebView's CookieManager if WebView is already initialized in this process
        if (webViewReady) {
            val fromWeb = runCatching { CookieManager.getInstance().getCookie(baseUrl).orEmpty() }.getOrDefault("")
            if (fromWeb.isNotBlank()) {
                hostCookies[key] = fromWeb
                hostCookies[GLOBAL_KEY] = fromWeb
                vaultRef?.cachedSessionCookie = fromWeb
                return fromWeb
            }
        }
        return ""
    }

    fun storeSetCookies(baseUrl: String, setCookieHeaders: List<String>) {
        if (setCookieHeaders.isEmpty()) return
        val key = normalizeOrigin(baseUrl)
        val existingMap = parseCookieHeader(getCookieHeader(baseUrl)).toMutableMap()
        for (raw in setCookieHeaders) {
            val pair = raw.substringBefore(';').trim()
            val eq = pair.indexOf('=')
            if (eq > 0) {
                val name = pair.substring(0, eq).trim()
                val value = pair.substring(eq + 1).trim()
                if (name.isNotBlank()) {
                    existingMap[name] = value
                }
            }
        }
        val merged = existingMap.entries.joinToString("; ") { "${it.key}=${it.value}" }
        if (merged.isNotBlank()) {
            hostCookies[key] = merged
            hostCookies[GLOBAL_KEY] = merged
            vaultRef?.cachedSessionCookie = merged
        }
        if (webViewReady) {
            runCatching {
                val cm = CookieManager.getInstance()
                setCookieHeaders.forEach { cm.setCookie(baseUrl, it) }
                cm.flush()
            }
        }
    }

    /** Called by WebPortalScreen right after WebView is created. */
    fun syncToWebView(baseUrl: String) {
        webViewReady = true
        runCatching {
            val cm = CookieManager.getInstance()
            val existingWeb = cm.getCookie(baseUrl).orEmpty()
            val stored = hostCookies[normalizeOrigin(baseUrl)] ?: hostCookies[GLOBAL_KEY]
            if (!stored.isNullOrBlank()) {
                parseCookieHeader(stored).forEach { (k, v) ->
                    cm.setCookie(baseUrl, "$k=$v; Path=/")
                }
                cm.flush()
            } else if (existingWeb.isNotBlank()) {
                hostCookies[normalizeOrigin(baseUrl)] = existingWeb
                hostCookies[GLOBAL_KEY] = existingWeb
                vaultRef?.cachedSessionCookie = existingWeb
            }
        }
    }

    /** Called by WebPortalScreen onPageFinished to capture manual web logins into native store. */
    fun captureFromWebView(baseUrl: String) {
        if (!webViewReady) return
        runCatching {
            val cm = CookieManager.getInstance()
            cm.flush()
            val raw = cm.getCookie(baseUrl).orEmpty()
            if (raw.isNotBlank()) {
                val key = normalizeOrigin(baseUrl)
                if (hostCookies[key] != raw) {
                    hostCookies[key] = raw
                    hostCookies[GLOBAL_KEY] = raw
                    vaultRef?.cachedSessionCookie = raw
                }
            }
        }
    }

    fun clear() {
        hostCookies.clear()
        vaultRef?.cachedSessionCookie = ""
    }

    private fun normalizeOrigin(url: String): String {
        return url.trim().trimEnd('/').lowercase()
    }

    private fun parseCookieHeader(header: String): Map<String, String> {
        if (header.isBlank()) return emptyMap()
        val out = linkedMapOf<String, String>()
        header.split(';').forEach { part ->
            val trimmed = part.trim()
            val eq = trimmed.indexOf('=')
            if (eq > 0) {
                val k = trimmed.substring(0, eq).trim()
                val v = trimmed.substring(eq + 1).trim()
                if (k.isNotBlank()) out[k] = v
            }
        }
        return out
    }

    private const val GLOBAL_KEY = "__homelab_session__"
}
