package com.homelab.app.core

import android.os.SystemClock
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.sync.Mutex
import kotlinx.coroutines.sync.withLock
import kotlinx.coroutines.withContext
import okhttp3.FormBody
import okhttp3.Request
import org.json.JSONObject

data class AutoAuthResult(
    val authenticated: Boolean,
    val serverReachable: Boolean,
    val message: String
)

object AutoAuthClient {

    private val authMutex = Mutex()
    @Volatile private var lastAuthBase: String = ""
    @Volatile private var lastAuthElapsedMs: Long = 0L
    private const val RECENT_AUTH_CACHE_MS = 3_000L

    fun invalidateAuthCache() {
        lastAuthElapsedMs = 0L
        lastAuthBase = ""
    }

    /** Singleflight session check + auto-login so MainActivity and BackgroundService never race into 429. */
    suspend fun ensureSession(
        baseUrl: String,
        savedPassword: String,
        forceRefresh: Boolean = false
    ): AutoAuthResult = withContext(Dispatchers.IO) {
        val cleanBase = baseUrl.trimEnd('/')
        authMutex.withLock {
            val now = SystemClock.elapsedRealtime()
            if (!forceRefresh &&
                lastAuthBase == cleanBase &&
                (now - lastAuthElapsedMs) in 0..RECENT_AUTH_CACHE_MS &&
                SessionCookieStore.getCookieHeader(cleanBase).isNotBlank()
            ) {
                return@withLock AutoAuthResult(true, true, "Session พร้อมใช้งานแล้ว")
            }

            val existingCookie = SessionCookieStore.getCookieHeader(cleanBase)

            // 1. Check /api/session first to verify server reachability & existing session
            try {
                val reqBuilder = Request.Builder()
                    .url("$cleanBase/api/session")
                    .header("Accept", "application/json")
                if (existingCookie.isNotBlank()) {
                    reqBuilder.header("Cookie", existingCookie)
                }
                SharedHttpClient.auth.newCall(reqBuilder.get().build()).execute().use { resp ->
                    val body = resp.body?.string().orEmpty()
                    if (resp.code == 502) {
                        val err = runCatching { JSONObject(body).optString("error") }.getOrNull()
                            ?.takeIf { it.isNotBlank() } ?: "Homelab gateway unreachable (502)"
                        return@withLock AutoAuthResult(false, false, err)
                    }
                    if (resp.isSuccessful) {
                        val json = runCatching { JSONObject(body) }.getOrNull()
                        if (json?.optBoolean("authenticated", false) == true) {
                            SessionCookieStore.storeSetCookies(cleanBase, resp.headers("Set-Cookie"))
                            lastAuthBase = cleanBase
                            lastAuthElapsedMs = SystemClock.elapsedRealtime()
                            return@withLock AutoAuthResult(true, true, "Session พร้อมใช้งานแล้ว")
                        }
                    }
                }
            } catch (t: Throwable) {
                return@withLock AutoAuthResult(
                    authenticated = false,
                    serverReachable = false,
                    message = formatNetworkError(cleanBase, t)
                )
            }

            // 2. Server is reachable; if no password saved in vault, let WebView show /login normally
            if (savedPassword.isBlank()) {
                return@withLock AutoAuthResult(
                    authenticated = false,
                    serverReachable = true,
                    message = "เชื่อมต่อได้แล้ว — กรุณากรอกรหัสผ่านในหน้าเว็บ"
                )
            }

            // 3. Auto-login via POST /api/login with remember=1
            try {
                val form = FormBody.Builder()
                    .add("password", savedPassword)
                    .add("remember", "1")
                    .add("rd", "/")
                    .build()

                val loginReq = Request.Builder()
                    .url("$cleanBase/api/login")
                    .header("Accept", "application/json")
                    .header("X-Requested-With", "fetch")
                    .post(form)
                    .build()

                SharedHttpClient.auth.newCall(loginReq).execute().use { resp ->
                    val setCookies = resp.headers("Set-Cookie")
                    if (resp.isSuccessful && setCookies.isNotEmpty()) {
                        SessionCookieStore.storeSetCookies(cleanBase, setCookies)
                        lastAuthBase = cleanBase
                        lastAuthElapsedMs = SystemClock.elapsedRealtime()
                        return@withLock AutoAuthResult(true, true, "ล็อกอินอัตโนมัติสำเร็จ")
                    }
                    if (resp.code == 502) {
                        val body = resp.body?.string().orEmpty()
                        val err = runCatching { JSONObject(body).optString("error") }.getOrNull()
                            ?.takeIf { it.isNotBlank() } ?: "Homelab tunnel error (502)"
                        return@withLock AutoAuthResult(false, false, err)
                    }
                    val errText = resp.body?.string().orEmpty().take(120)
                    return@withLock AutoAuthResult(
                        authenticated = false,
                        serverReachable = true,
                        message = "รหัสผ่าน Dashboard ไม่ถูกต้อง (${resp.code}) $errText"
                    )
                }
            } catch (t: Throwable) {
                return@withLock AutoAuthResult(
                    authenticated = false,
                    serverReachable = false,
                    message = formatNetworkError(cleanBase, t)
                )
            }
        }
    }

    /** Quick RTT latency probe (ms) to /api/session for diagnostics UI; returns null on failure. */
    suspend fun measureLatencyMs(baseUrl: String): Long? = withContext(Dispatchers.IO) {
        val cleanBase = baseUrl.trimEnd('/')
        if (cleanBase.isBlank()) return@withContext null
        val t0 = SystemClock.elapsedRealtime()
        runCatching {
            val req = Request.Builder()
                .url("$cleanBase/api/session")
                .header("Accept", "application/json")
                .get()
                .build()
            SharedHttpClient.heartbeat.newCall(req).execute().use { resp ->
                if (resp.code in 200..499) SystemClock.elapsedRealtime() - t0 else null
            }
        }.getOrNull()
    }

    private fun formatNetworkError(baseUrl: String, t: Throwable): String {
        val raw = t.message ?: t.javaClass.simpleName
        return if (baseUrl.startsWith("https://") && baseUrl.contains(".ts.net") && raw.contains("closed", ignoreCase = true)) {
            "เชื่อมต่อตรงไม่สำเร็จ ($raw) — โดเมน .ts.net ต้องเข้าผ่านท่อ Tailscale หรือใช้ http://192.168.1.123 เมื่ออยู่ Wi-Fi บ้าน"
        } else {
            "เชื่อมต่อ Homelab ไม่สำเร็จ: $raw"
        }
    }
}
