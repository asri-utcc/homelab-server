package com.homelab.app.core

import android.content.Context
import com.homelab.app.HomelabApp
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.withContext
import okhttp3.MediaType.Companion.toMediaType
import okhttp3.Request
import okhttp3.RequestBody.Companion.toRequestBody
import org.json.JSONArray
import org.json.JSONObject

data class SyncOutcome(
    val ok: Boolean,
    val count: Int = 0,
    val message: String = ""
)

object MobileSyncClient {

    private val JSON_MEDIA = "application/json; charset=utf-8".toMediaType()

    /**
     * Returns a reachable HTTP base URL for native clients, or null if the embedded Tailscale
     * tunnel is not yet connected (so callers queue offline immediately instead of burning a
     * 15-second DNS/TCP timeout against an unreachable .ts.net host).
     */
    fun resolveReachableBaseUrl(context: Context, vault: SecureVault): String? {
        if (!NetworkMonitor.state.value.online) return null
        if (vault.directMode) {
            return vault.targetUrl.trim().trimEnd('/').ifBlank { null }
        }
        val tsState = (context.applicationContext as? HomelabApp)?.tailscale?.state?.value
        if (tsState?.status == TunnelStatus.CONNECTED && tsState.localProxyUrl.isNotBlank()) {
            return tsState.localProxyUrl.trimEnd('/')
        }
        return null
    }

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
        if (cleanBase.isBlank()) return@withContext false to "offline"
        val fullUrl = "$cleanBase$path"

        fun executeOnce(): HttpResult {
            val cookie = SessionCookieStore.getCookieHeader(cleanBase)
            val req = Request.Builder()
                .url(fullUrl)
                .post(bodyJson.toRequestBody(JSON_MEDIA))
                .header("Accept", "application/json")
                .apply { if (cookie.isNotBlank()) header("Cookie", cookie) }
                .build()
            SharedHttpClient.sync.newCall(req).execute().use { resp ->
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
                val auth = AutoAuthClient.ensureSession(cleanBase, vault.dashboardPassword, forceRefresh = true)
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

    suspend fun postQueued(
        baseUrl: String,
        path: String,
        bodyJson: String,
        vault: SecureVault
    ): Pair<Boolean, String> = postJsonAuthorized(baseUrl, path, bodyJson, vault)

    suspend fun postOrQueue(
        context: Context,
        baseUrl: String?,
        path: String,
        bodyJson: String,
        vault: SecureVault
    ): Pair<Boolean, String> {
        val cleanBase = baseUrl?.trim()?.trimEnd('/').orEmpty()
        if (cleanBase.isBlank() || !NetworkMonitor.state.value.online) {
            if (vault.offlineQueueEnabled) {
                OfflineQueue.enqueue(context, path, bodyJson)
            }
            return false to "offline (queued)"
        }
        val res = postJsonAuthorized(cleanBase, path, bodyJson, vault)
        if (!res.first && vault.offlineQueueEnabled) {
            OfflineQueue.enqueue(context, path, bodyJson)
        }
        return res
    }

    suspend fun fetchGeofencePlaces(
        baseUrl: String,
        vault: SecureVault
    ): JSONArray? {
        val (ok, res) = postJsonAuthorized(baseUrl, "/api/mobile/geofence/places", "{}", vault)
        if (!ok) return null
        return runCatching { JSONObject(res).optJSONArray("places") }.getOrNull()
    }

    suspend fun postGeofenceEvent(
        context: Context,
        baseUrl: String?,
        vault: SecureVault,
        body: JSONObject
    ): JSONObject? {
        val (ok, res) = postOrQueue(context, baseUrl, "/api/mobile/geofence/event", body.toString(), vault)
        if (!ok) return null
        return runCatching { JSONObject(res) }.getOrNull()
    }

    suspend fun postPhoneNotifications(
        context: Context,
        baseUrl: String?,
        vault: SecureVault,
        items: JSONArray
    ): Boolean {
        val body = JSONObject().put("items", items).toString()
        val (ok, _) = postOrQueue(context, baseUrl, "/api/mobile/phone-notifications", body, vault)
        return ok
    }

    suspend fun postScaleBle(
        context: Context,
        baseUrl: String?,
        vault: SecureVault,
        mac: String,
        serviceDataHex: String,
        rssi: Int
    ): JSONObject? {
        val body = JSONObject().apply {
            put("mac", mac)
            put("serviceData", JSONObject().put("fe95", serviceDataHex))
            put("rssi", rssi)
            put("ts", System.currentTimeMillis())
            put("source", "android")
        }.toString()
        val (ok, res) = postOrQueue(context, baseUrl, "/api/mobile/scale-ble", body, vault)
        if (!ok) return null
        return runCatching { JSONObject(res) }.getOrNull()
    }

    suspend fun uploadShare(
        baseUrl: String,
        vault: SecureVault,
        text: String,
        images: List<Triple<String, String, String>>
    ): String? {
        val imagesArray = JSONArray().apply {
            images.forEach { (name, mime, b64) ->
                put(
                    JSONObject().apply {
                        put("name", name)
                        put("mime", mime)
                        put("b64", b64)
                    }
                )
            }
        }
        val body = JSONObject().apply {
            put("text", text)
            put("images", imagesArray)
        }.toString()
        val (ok, res) = postJsonAuthorized(baseUrl, "/api/mobile/share", body, vault)
        if (!ok) return null
        return runCatching {
            JSONObject(res).optString("id").takeIf { it.isNotBlank() }
        }.getOrNull()
    }

    suspend fun syncTelemetry(context: Context, baseUrl: String, vault: SecureVault): SyncOutcome {
        val payload = TelemetryCollector.collect(context, vault)
        val (ok, res) = postOrQueue(context, baseUrl, "/api/mobile/telemetry", payload.toString(), vault)
        if (ok) {
            vault.lastTelemetrySyncAt = System.currentTimeMillis()
            runCatching { DrivingModeManager.onServerHint(JSONObject(res).optJSONObject("driving")) }
            OfflineQueue.flush(context, baseUrl, vault)
        }
        return SyncOutcome(ok = ok, count = if (ok) 1 else 0, message = if (ok) "Telemetry synced" else res)
    }

    /** Driving Mode fast path: batch of GPS fixes → server alert engine. Returns (ok, body|error). */
    suspend fun postLocationBatch(baseUrl: String, bodyJson: String, vault: SecureVault): Pair<Boolean, String> =
        postJsonAuthorized(baseUrl, "/api/mobile/location", bodyJson, vault)

    suspend fun syncHealth(context: Context, baseUrl: String, vault: SecureVault, daysBack: Long = 2): SyncOutcome {
        val avail = HealthConnectManager.getAvailability(context)
        if (avail != HealthConnectAvailability.AVAILABLE) {
            return SyncOutcome(ok = false, count = 0, message = "Health Connect unavailable")
        }
        val samples = HealthConnectManager.collectRecentSamples(context, daysBack)
        val total = samples.length()
        if (total == 0) {
            return SyncOutcome(ok = true, count = 0, message = "No Health Connect records yet")
        }
        // Upload in bounded chunks (1,500 per POST). Daily aggregates & newest samples are at index 0
        // so today's totals land on the server on the very first chunk.
        val chunkSize = 1500
        var sentCount = 0
        var lastError = ""
        var offset = 0
        while (offset < total) {
            val end = minOf(offset + chunkSize, total)
            val chunk = JSONArray()
            for (i in offset until end) {
                chunk.put(samples.get(i))
            }
            val body = JSONObject().put("samples", chunk).toString()
            val (ok, res) = postJsonAuthorized(baseUrl, "/api/mobile/health/sync", body, vault)
            if (!ok) {
                lastError = res
                break
            }
            sentCount += (end - offset)
            offset = end
        }
        val allOk = sentCount == total
        if (sentCount > 0) {
            vault.lastHealthSyncAt = System.currentTimeMillis()
        }
        return SyncOutcome(
            ok = allOk,
            count = sentCount,
            message = if (allOk) "Synced $sentCount health samples" else "Synced $sentCount/$total ($lastError)"
        )
    }

    suspend fun replyBridgeCommand(
        baseUrl: String,
        cmdId: String,
        result: PhoneCmdResult,
        vault: SecureVault
    ): Boolean {
        val body = JSONObject().apply {
            put("cmdId", cmdId)
            put("ok", result.ok)
            if (result.data != null) put("data", result.data)
            if (!result.error.isNullOrBlank()) put("error", result.error)
            if (result.permissionDenied) put("permissionDenied", true)
            if (result.disabledByUser) put("disabledByUser", true)
        }
        val (ok, _) = postJsonAuthorized(baseUrl, "/api/mobile/bridge/reply", body.toString(), vault)
        return ok
    }

    suspend fun syncPhotoIndex(
        context: Context,
        baseUrl: String,
        vault: SecureVault,
        includeThumbnails: Boolean = true,
        pendingIds: List<String> = emptyList()
    ): SyncOutcome {
        if (!vault.phoneBridgeEnabled || !vault.allowPhotosAccess || !PhoneDataProvider.hasPhotosPermission(context)) {
            return SyncOutcome(ok = true, count = 0, message = "Photos permission off")
        }
        val payload = PhoneDataProvider.collectPhotoIndexBatch(
            context = context,
            vault = vault,
            pendingIds = pendingIds,
            maxMeta = 120,
            maxThumbs = if (includeThumbnails) 4 else 0
        )
        val photosCount = payload.optJSONArray("photos")?.length() ?: 0
        if (photosCount == 0) {
            return SyncOutcome(ok = true, count = 0, message = "No photos to index")
        }
        val (ok, res) = postJsonAuthorized(baseUrl, "/api/mobile/photos/sync", payload.toString(), vault)
        if (ok) {
            vault.lastPhotoIndexSyncAt = System.currentTimeMillis()
            val parsed = runCatching { JSONObject(res) }.getOrNull()
            val pendingArr = parsed?.optJSONArray("pendingMediaIds")
            // If thumbnails were requested and server reports more pending photos, push 1 follow-up mini batch
            if (includeThumbnails && pendingArr != null && pendingArr.length() > 0 && pendingIds.isEmpty()) {
                val nextIds = buildList {
                    for (i in 0 until pendingArr.length()) {
                        val s = pendingArr.optString(i).trim()
                        if (s.isNotBlank()) add(s)
                    }
                }
                if (nextIds.isNotEmpty()) {
                    val payload2 = PhoneDataProvider.collectPhotoIndexBatch(
                        context = context,
                        vault = vault,
                        pendingIds = nextIds,
                        maxMeta = 10,
                        maxThumbs = 3
                    )
                    if ((payload2.optJSONArray("thumbnails")?.length() ?: 0) > 0) {
                        postJsonAuthorized(baseUrl, "/api/mobile/photos/sync", payload2.toString(), vault)
                    }
                }
            }
        }
        return SyncOutcome(
            ok = ok,
            count = photosCount,
            message = if (ok) "Indexed $photosCount photos" else res
        )
    }
}
