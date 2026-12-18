package com.homelab.app.core

import android.content.Context
import android.webkit.CookieManager
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.withContext
import okhttp3.MediaType.Companion.toMediaType
import okhttp3.OkHttpClient
import okhttp3.Request
import okhttp3.RequestBody.Companion.toRequestBody
import org.json.JSONObject
import java.util.concurrent.TimeUnit

data class SyncOutcome(
    val ok: Boolean,
    val count: Int = 0,
    val message: String = ""
)

object MobileSyncClient {

    private val JSON_MEDIA = "application/json; charset=utf-8".toMediaType()

    private val client = OkHttpClient.Builder()
        .followRedirects(false)
        .followSslRedirects(false)
        .connectTimeout(12, TimeUnit.SECONDS)
        .readTimeout(25, TimeUnit.SECONDS)
        .writeTimeout(25, TimeUnit.SECONDS)
        .build()

    private data class HttpResult(
        val code: Int,
        val contentType: String,
        val body: String
    ) {
        fun isValidJsonSuccess(): Boolean =
            code in 200..299 && contentType.contains("application/json", ignoreCase = true)

        fun needsReauth(): Boolean =
            code == 401 ||
                code == 403 ||
                code in 300..399 ||
                (code in 200..299 && !contentType.contains("application/json", ignoreCase = true))
    }

    private suspend fun postJsonAuthorized(
        baseUrl: String,
        path: String,
        bodyJson: String,
        vault: SecureVault
    ): Pair<Boolean, String> = withContext(Dispatchers.IO) {
        val cleanBase = baseUrl.trimEnd('/')
        val fullUrl = "$cleanBase$path"
        val cm = CookieManager.getInstance()

        fun executeOnce(): HttpResult {
            val cookie = cm.getCookie(cleanBase).orEmpty()
            val req = Request.Builder()
                .url(fullUrl)
                .post(bodyJson.toRequestBody(JSON_MEDIA))
                .header("Accept", "application/json")
                .apply { if (cookie.isNotBlank()) header("Cookie", cookie) }
                .build()
            client.newCall(req).execute().use { resp ->
                return HttpResult(
                    code = resp.code,
                    contentType = resp.header("Content-Type").orEmpty(),
                    body = resp.body?.string().orEmpty()
                )
            }
        }

        try {
            var res = executeOnce()
            if (res.needsReauth()) {
                val auth = AutoAuthClient.ensureSession(cleanBase, vault.dashboardPassword)
                if (auth.authenticated) {
                    res = executeOnce()
                }
            }
            if (res.isValidJsonSuccess()) {
                true to res.body
            } else {
                false to "HTTP ${res.code} (${res.contentType.ifBlank { "no-json" }})"
            }
        } catch (t: Throwable) {
            false to (t.message ?: "network error")
        }
    }

    suspend fun syncTelemetry(context: Context, baseUrl: String, vault: SecureVault): SyncOutcome {
        val payload = TelemetryCollector.collect(context, vault)
        val (ok, res) = postJsonAuthorized(baseUrl, "/api/mobile/telemetry", payload.toString(), vault)
        if (ok) {
            vault.lastTelemetrySyncAt = System.currentTimeMillis()
        }
        return SyncOutcome(ok = ok, count = if (ok) 1 else 0, message = if (ok) "Telemetry synced" else res)
    }

    suspend fun syncHealth(context: Context, baseUrl: String, vault: SecureVault, daysBack: Long = 7): SyncOutcome {
        val avail = HealthConnectManager.getAvailability(context)
        if (avail != HealthConnectAvailability.AVAILABLE) {
            return SyncOutcome(ok = false, count = 0, message = "Health Connect unavailable")
        }
        val samples = HealthConnectManager.collectRecentSamples(context, daysBack)
        if (samples.length() == 0) {
            return SyncOutcome(ok = true, count = 0, message = "No Health Connect records yet")
        }
        val body = JSONObject().put("samples", samples).toString()
        val (ok, res) = postJsonAuthorized(baseUrl, "/api/mobile/health/sync", body, vault)
        if (ok) {
            vault.lastHealthSyncAt = System.currentTimeMillis()
        }
        return SyncOutcome(
            ok = ok,
            count = samples.length(),
            message = if (ok) "Synced ${samples.length()} health samples" else res
        )
    }
}
