package com.homelab.app.core

import android.webkit.CookieManager
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.withContext
import okhttp3.FormBody
import okhttp3.OkHttpClient
import okhttp3.Request
import org.json.JSONObject
import java.util.concurrent.TimeUnit

data class AutoAuthResult(
    val authenticated: Boolean,
    val serverReachable: Boolean,
    val message: String
)

object AutoAuthClient {

    private val client: OkHttpClient = OkHttpClient.Builder()
        .connectTimeout(10, TimeUnit.SECONDS)
        .readTimeout(12, TimeUnit.SECONDS)
        .followRedirects(false)
        .build()

    suspend fun ensureSession(baseUrl: String, savedPassword: String): AutoAuthResult =
        withContext(Dispatchers.IO) {
            val cleanBase = baseUrl.trimEnd('/')
            val cookieManager = CookieManager.getInstance()
            val existingCookie = cookieManager.getCookie(cleanBase).orEmpty()

            // 1. Check /api/session first to verify server reachability & existing session
            try {
                val reqBuilder = Request.Builder()
                    .url("$cleanBase/api/session")
                    .header("Accept", "application/json")
                if (existingCookie.isNotBlank()) {
                    reqBuilder.header("Cookie", existingCookie)
                }
                client.newCall(reqBuilder.get().build()).execute().use { resp ->
                    val body = resp.body?.string().orEmpty()
                    if (resp.code == 502) {
                        val err = runCatching { JSONObject(body).optString("error") }.getOrNull()
                            ?.takeIf { it.isNotBlank() } ?: "Homelab gateway unreachable (502)"
                        return@withContext AutoAuthResult(false, false, err)
                    }
                    if (resp.isSuccessful) {
                        val json = runCatching { JSONObject(body) }.getOrNull()
                        if (json?.optBoolean("authenticated", false) == true) {
                            resp.headers("Set-Cookie").forEach { setCookie ->
                                cookieManager.setCookie(cleanBase, setCookie)
                            }
                            cookieManager.flush()
                            return@withContext AutoAuthResult(true, true, "Session พร้อมใช้งานแล้ว")
                        }
                    }
                }
            } catch (t: Throwable) {
                return@withContext AutoAuthResult(
                    authenticated = false,
                    serverReachable = false,
                    message = formatNetworkError(cleanBase, t)
                )
            }

            // 2. Server is reachable; if no password saved in vault, let WebView show /login normally
            if (savedPassword.isBlank()) {
                return@withContext AutoAuthResult(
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

                client.newCall(loginReq).execute().use { resp ->
                    val setCookies = resp.headers("Set-Cookie")
                    if (resp.isSuccessful && setCookies.isNotEmpty()) {
                        setCookies.forEach { cookie ->
                            cookieManager.setCookie(cleanBase, cookie)
                        }
                        cookieManager.flush()
                        return@withContext AutoAuthResult(true, true, "ล็อกอินอัตโนมัติสำเร็จ")
                    }
                    if (resp.code == 502) {
                        val body = resp.body?.string().orEmpty()
                        val err = runCatching { JSONObject(body).optString("error") }.getOrNull()
                            ?.takeIf { it.isNotBlank() } ?: "Homelab tunnel error (502)"
                        return@withContext AutoAuthResult(false, false, err)
                    }
                    val errText = resp.body?.string().orEmpty().take(120)
                    return@withContext AutoAuthResult(
                        authenticated = false,
                        serverReachable = true,
                        message = "รหัสผ่าน Dashboard ไม่ถูกต้อง (${resp.code}) $errText"
                    )
                }
            } catch (t: Throwable) {
                return@withContext AutoAuthResult(
                    authenticated = false,
                    serverReachable = false,
                    message = formatNetworkError(cleanBase, t)
                )
            }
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
