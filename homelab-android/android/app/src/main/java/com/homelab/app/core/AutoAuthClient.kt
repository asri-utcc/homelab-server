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
    val message: String
)

object AutoAuthClient {

    private val client: OkHttpClient = OkHttpClient.Builder()
        .connectTimeout(12, TimeUnit.SECONDS)
        .readTimeout(15, TimeUnit.SECONDS)
        .followRedirects(false)
        .build()

    suspend fun ensureSession(baseUrl: String, savedPassword: String): AutoAuthResult =
        withContext(Dispatchers.IO) {
            val cleanBase = baseUrl.trimEnd('/')
            val cookieManager = CookieManager.getInstance()
            val existingCookie = cookieManager.getCookie(cleanBase).orEmpty()

            // 1. Check if WebView already has a valid lab_session cookie
            if (existingCookie.contains("lab_session=")) {
                try {
                    val req = Request.Builder()
                        .url("$cleanBase/api/session")
                        .header("Accept", "application/json")
                        .header("Cookie", existingCookie)
                        .get()
                        .build()
                    client.newCall(req).execute().use { resp ->
                        if (resp.isSuccessful) {
                            val body = resp.body?.string().orEmpty()
                            val json = runCatching { JSONObject(body) }.getOrNull()
                            if (json?.optBoolean("authenticated", false) == true) {
                                resp.headers("Set-Cookie").forEach { setCookie ->
                                    cookieManager.setCookie(cleanBase, setCookie)
                                }
                                cookieManager.flush()
                                return@withContext AutoAuthResult(true, "Session พร้อมใช้งานแล้ว")
                            }
                        }
                    }
                } catch (_: Throwable) {
                    // Proceed to auto-login attempt
                }
            }

            // 2. If no password saved in vault, let WebView show /login normally
            if (savedPassword.isBlank()) {
                return@withContext AutoAuthResult(false, "ยังไม่ได้บันทึกรหัสผ่านไว้ใน Vault")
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
                        return@withContext AutoAuthResult(true, "ล็อกอินอัตโนมัติสำเร็จ")
                    }
                    val errText = resp.body?.string().orEmpty().take(120)
                    return@withContext AutoAuthResult(
                        false,
                        "รหัสผ่าน Dashboard ไม่ถูกต้อง (${resp.code}) $errText"
                    )
                }
            } catch (t: Throwable) {
                return@withContext AutoAuthResult(
                    false,
                    "เชื่อมต่อ /api/login ไม่สำเร็จ: ${t.message ?: "network error"}"
                )
            }
        }
}
