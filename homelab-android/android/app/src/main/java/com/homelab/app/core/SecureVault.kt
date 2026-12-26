package com.homelab.app.core

import android.content.Context
import android.content.SharedPreferences
import android.os.Build
import androidx.security.crypto.EncryptedSharedPreferences
import androidx.security.crypto.MasterKey
import org.json.JSONArray
import org.json.JSONObject

data class TrustedBtDevice(
    val name: String,
    val address: String
)

class SecureVault(context: Context) {

    private val prefs: SharedPreferences = createSecurePrefs(context.applicationContext)

    private fun createSecurePrefs(ctx: Context): SharedPreferences {
        return try {
            val masterKey = MasterKey.Builder(ctx)
                .setKeyScheme(MasterKey.KeyScheme.AES256_GCM)
                .build()
            EncryptedSharedPreferences.create(
                ctx,
                PREFS_NAME,
                masterKey,
                EncryptedSharedPreferences.PrefKeyEncryptionScheme.AES256_SIV,
                EncryptedSharedPreferences.PrefValueEncryptionScheme.AES256_GCM
            )
        } catch (_: Throwable) {
            ctx.getSharedPreferences("${PREFS_NAME}_fallback", Context.MODE_PRIVATE)
        }
    }

    var targetUrl: String
        get() = prefs.getString(KEY_TARGET_URL, DEFAULT_TARGET_URL)?.trim().orEmpty()
            .ifBlank { DEFAULT_TARGET_URL }
        set(value) = prefs.edit().putString(KEY_TARGET_URL, value.trim().trimEnd('/')).apply()

    var deviceHostname: String
        get() = prefs.getString(KEY_HOSTNAME, defaultHostname())?.trim().orEmpty()
            .ifBlank { defaultHostname() }
        set(value) = prefs.edit().putString(KEY_HOSTNAME, sanitizeHostname(value)).apply()

    var tailscaleAuthKey: String
        get() = prefs.getString(KEY_TS_AUTH_KEY, "").orEmpty()
        set(value) = prefs.edit().putString(KEY_TS_AUTH_KEY, value.trim()).apply()

    var dashboardPassword: String
        get() = prefs.getString(KEY_DASH_PASSWORD, "").orEmpty()
        set(value) = prefs.edit().putString(KEY_DASH_PASSWORD, value).apply()

    var biometricEnabled: Boolean
        get() = prefs.getBoolean(KEY_BIOMETRIC_ENABLED, true)
        set(value) = prefs.edit().putBoolean(KEY_BIOMETRIC_ENABLED, value).apply()

    var bluetoothTrustEnabled: Boolean
        get() = prefs.getBoolean(KEY_BT_TRUST_ENABLED, true)
        set(value) = prefs.edit().putBoolean(KEY_BT_TRUST_ENABLED, value).apply()

    var trustedBtDevices: List<TrustedBtDevice>
        get() {
            val raw = prefs.getString(KEY_TRUSTED_BT_JSON, "[]").orEmpty()
            return try {
                val arr = JSONArray(raw)
                buildList {
                    for (i in 0 until arr.length()) {
                        val obj = arr.optJSONObject(i) ?: continue
                        val addr = obj.optString("address").trim()
                        val name = obj.optString("name").trim()
                        if (addr.isNotBlank() || name.isNotBlank()) {
                            add(TrustedBtDevice(name = name.ifBlank { addr }, address = addr))
                        }
                    }
                }
            } catch (_: Throwable) {
                emptyList()
            }
        }
        set(value) {
            val arr = JSONArray()
            value.distinctBy { it.address.uppercase().ifBlank { it.name.lowercase() } }.forEach { dev ->
                arr.put(JSONObject().apply {
                    put("name", dev.name)
                    put("address", dev.address)
                })
            }
            prefs.edit().putString(KEY_TRUSTED_BT_JSON, arr.toString()).apply()
        }

    var backgroundServiceEnabled: Boolean
        get() = prefs.getBoolean(KEY_BG_SERVICE_ENABLED, true)
        set(value) = prefs.edit().putBoolean(KEY_BG_SERVICE_ENABLED, value).apply()

    var telemetrySyncEnabled: Boolean
        get() = prefs.getBoolean(KEY_TELEMETRY_ENABLED, true)
        set(value) = prefs.edit().putBoolean(KEY_TELEMETRY_ENABLED, value).apply()

    // Personal Map: Driving Mode (high-frequency GPS while driving) + spoken map alerts
    var drivingModeEnabled: Boolean
        get() = prefs.getBoolean(KEY_DRIVING_MODE_ENABLED, true)
        set(value) = prefs.edit().putBoolean(KEY_DRIVING_MODE_ENABLED, value).apply()

    var voiceAlertsEnabled: Boolean
        get() = prefs.getBoolean(KEY_VOICE_ALERTS_ENABLED, true)
        set(value) = prefs.edit().putBoolean(KEY_VOICE_ALERTS_ENABLED, value).apply()

    var carBluetoothNames: List<String>
        get() = prefs.getString(KEY_CAR_BT_NAMES, "").orEmpty().split('\n').map { it.trim() }.filter { it.isNotEmpty() }
        set(value) = prefs.edit().putString(KEY_CAR_BT_NAMES, value.joinToString("\n")).apply()

    var healthSyncEnabled: Boolean
        get() = prefs.getBoolean(KEY_HEALTH_ENABLED, true)
        set(value) = prefs.edit().putBoolean(KEY_HEALTH_ENABLED, value).apply()

    var lastNotifEventId: Long
        get() = prefs.getLong(KEY_LAST_NOTIF_ID, 0L)
        set(value) = prefs.edit().putLong(KEY_LAST_NOTIF_ID, value).apply()

    var lastTelemetrySyncAt: Long
        get() = prefs.getLong(KEY_LAST_TELEMETRY_AT, 0L)
        set(value) = prefs.edit().putLong(KEY_LAST_TELEMETRY_AT, value).apply()

    var lastHealthSyncAt: Long
        get() = prefs.getLong(KEY_LAST_HEALTH_AT, 0L)
        set(value) = prefs.edit().putLong(KEY_LAST_HEALTH_AT, value).apply()

    var startPath: String
        get() = prefs.getString(KEY_START_PATH, "/").orEmpty().ifBlank { "/" }
        set(value) = prefs.edit().putString(KEY_START_PATH, if (value.startsWith("/")) value else "/$value").apply()

    var setupCompleted: Boolean
        get() = prefs.getBoolean(KEY_SETUP_DONE, false)
        set(value) = prefs.edit().putBoolean(KEY_SETUP_DONE, value).apply()

    var directMode: Boolean
        get() = prefs.getBoolean(KEY_DIRECT_MODE, false)
        set(value) = prefs.edit().putBoolean(KEY_DIRECT_MODE, value).apply()

    // Native Wahid Call & REDMI Watch 6 Dial Intercept settings (v1.2.0)
    var defaultCallMode: String
        get() = prefs.getString(KEY_CALL_DEFAULT_MODE, "lite").orEmpty().let {
            if (it == "live") "live" else "lite"
        }
        set(value) = prefs.edit().putString(KEY_CALL_DEFAULT_MODE, if (value == "live") "live" else "lite").apply()

    var watchDialEnabled: Boolean
        get() = prefs.getBoolean(KEY_WATCH_DIAL_ENABLED, true)
        set(value) = prefs.edit().putBoolean(KEY_WATCH_DIAL_ENABLED, value).apply()

    var watchDialNumberLite: String
        get() = prefs.getString(KEY_WATCH_DIAL_LITE, DEFAULT_WATCH_DIAL_LITE)?.trim().orEmpty()
            .ifBlank { DEFAULT_WATCH_DIAL_LITE }
        set(value) = prefs.edit().putString(KEY_WATCH_DIAL_LITE, normalizeDialDigits(value).ifBlank { DEFAULT_WATCH_DIAL_LITE }).apply()

    var watchDialNumberLive: String
        get() = prefs.getString(KEY_WATCH_DIAL_LIVE, DEFAULT_WATCH_DIAL_LIVE)?.trim().orEmpty()
            .ifBlank { DEFAULT_WATCH_DIAL_LIVE }
        set(value) = prefs.edit().putString(KEY_WATCH_DIAL_LIVE, normalizeDialDigits(value).ifBlank { DEFAULT_WATCH_DIAL_LIVE }).apply()

    var preferBluetoothAudio: Boolean
        get() = prefs.getBoolean(KEY_PREFER_BT_AUDIO, true)
        set(value) = prefs.edit().putBoolean(KEY_PREFER_BT_AUDIO, value).apply()

    var liveCostAlertThb: Float
        get() = prefs.getFloat(KEY_LIVE_COST_ALERT_THB, 15f)
        set(value) = prefs.edit().putFloat(KEY_LIVE_COST_ALERT_THB, value.coerceIn(1f, 500f)).apply()

    // Personal Phone Knowledge Bridge & Photo Memory Privacy Controls (v1.3.0)
    var phoneBridgeEnabled: Boolean
        get() = prefs.getBoolean(KEY_PHONE_BRIDGE_ENABLED, true)
        set(value) = prefs.edit().putBoolean(KEY_PHONE_BRIDGE_ENABLED, value).apply()

    var allowPhotosAccess: Boolean
        get() = prefs.getBoolean(KEY_ALLOW_PHOTOS, true)
        set(value) = prefs.edit().putBoolean(KEY_ALLOW_PHOTOS, value).apply()

    var allowFilesAccess: Boolean
        get() = prefs.getBoolean(KEY_ALLOW_FILES, true)
        set(value) = prefs.edit().putBoolean(KEY_ALLOW_FILES, value).apply()

    var allowSmsAccess: Boolean
        get() = prefs.getBoolean(KEY_ALLOW_SMS, true)
        set(value) = prefs.edit().putBoolean(KEY_ALLOW_SMS, value).apply()

    var allowContactsAccess: Boolean
        get() = prefs.getBoolean(KEY_ALLOW_CONTACTS, true)
        set(value) = prefs.edit().putBoolean(KEY_ALLOW_CONTACTS, value).apply()

    var allowCallLogAccess: Boolean
        get() = prefs.getBoolean(KEY_ALLOW_CALL_LOG, true)
        set(value) = prefs.edit().putBoolean(KEY_ALLOW_CALL_LOG, value).apply()

    var allowCalendarAccess: Boolean
        get() = prefs.getBoolean(KEY_ALLOW_CALENDAR, true)
        set(value) = prefs.edit().putBoolean(KEY_ALLOW_CALENDAR, value).apply()

    var photoAutoIndexEnabled: Boolean
        get() = prefs.getBoolean(KEY_PHOTO_AUTO_INDEX, true)
        set(value) = prefs.edit().putBoolean(KEY_PHOTO_AUTO_INDEX, value).apply()

    var photoExcludedBuckets: Set<String>
        get() {
            val raw = prefs.getString(KEY_PHOTO_EXCLUDED_BUCKETS, "[]").orEmpty()
            return try {
                val arr = JSONArray(raw)
                buildSet {
                    for (i in 0 until arr.length()) {
                        val s = arr.optString(i).trim()
                        if (s.isNotBlank()) add(s)
                    }
                }
            } catch (_: Throwable) {
                emptySet()
            }
        }
        set(value) {
            val arr = JSONArray()
            value.map { it.trim() }.filter { it.isNotBlank() }.distinct().sorted().forEach { arr.put(it) }
            prefs.edit().putString(KEY_PHOTO_EXCLUDED_BUCKETS, arr.toString()).apply()
        }

    var lastPhotoIndexSyncAt: Long
        get() = prefs.getLong(KEY_LAST_PHOTO_INDEX_AT, 0L)
        set(value) = prefs.edit().putLong(KEY_LAST_PHOTO_INDEX_AT, value).apply()

    // In-memory cache for hot flags read by high-frequency callbacks / overlays so we don't hit
    // EncryptedSharedPreferences AES-GCM decryption repeatedly.
    @Volatile private var cacheOfflineQueueEnabled: Boolean? = null
    @Volatile private var cacheOfflineQueueMaxItems: Int? = null
    @Volatile private var cacheDrivingHudEnabled: Boolean? = null
    @Volatile private var cacheDrivingHudAutoShow: Boolean? = null
    @Volatile private var cacheDrivingHudOpacity: Float? = null
    @Volatile private var cacheNotifMirrorEnabled: Boolean? = null

    var cachedSessionCookie: String
        get() = prefs.getString(KEY_CACHED_SESSION_COOKIE, "").orEmpty()
        set(value) = prefs.edit().putString(KEY_CACHED_SESSION_COOKIE, value).apply()

    var cachedPersonaName: String
        get() = prefs.getString(KEY_CACHED_PERSONA_NAME, "").orEmpty()
        set(value) = prefs.edit().putString(KEY_CACHED_PERSONA_NAME, value.trim()).apply()

    var drivingHudX: Int
        get() = prefs.getInt(KEY_DRIVING_HUD_X, Int.MIN_VALUE)
        set(value) = prefs.edit().putInt(KEY_DRIVING_HUD_X, value).apply()

    var drivingHudY: Int
        get() = prefs.getInt(KEY_DRIVING_HUD_Y, Int.MIN_VALUE)
        set(value) = prefs.edit().putInt(KEY_DRIVING_HUD_Y, value).apply()

    var batterySaverMode: Boolean
        get() = prefs.getBoolean(KEY_BATTERY_SAVER_MODE, false)
        set(value) = prefs.edit().putBoolean(KEY_BATTERY_SAVER_MODE, value).apply()

    // v1.9.0 Context, Offline Queue, Share/Tile, HUD, Geofence, Scale BLE & Notification Mirror
    var offlineQueueEnabled: Boolean
        get() = cacheOfflineQueueEnabled ?: prefs.getBoolean(KEY_OFFLINE_QUEUE_ENABLED, true).also { cacheOfflineQueueEnabled = it }
        set(value) {
            cacheOfflineQueueEnabled = value
            prefs.edit().putBoolean(KEY_OFFLINE_QUEUE_ENABLED, value).apply()
        }

    var offlineQueueMaxItems: Int
        get() = cacheOfflineQueueMaxItems ?: prefs.getInt(KEY_OFFLINE_QUEUE_MAX_ITEMS, 5000).also { cacheOfflineQueueMaxItems = it }
        set(value) {
            cacheOfflineQueueMaxItems = value
            prefs.edit().putInt(KEY_OFFLINE_QUEUE_MAX_ITEMS, value).apply()
        }

    var shareTargetPath: String
        get() = prefs.getString(KEY_SHARE_TARGET_PATH, "/gemini")?.trim().orEmpty().ifBlank { "/gemini" }
        set(value) {
            val clean = value.trim().ifBlank { "/gemini" }
            prefs.edit().putString(KEY_SHARE_TARGET_PATH, if (clean.startsWith("/")) clean else "/$clean").apply()
        }

    var quickTilePath: String
        get() = prefs.getString(KEY_QUICK_TILE_PATH, "/map")?.trim().orEmpty().ifBlank { "/map" }
        set(value) {
            val clean = value.trim().ifBlank { "/map" }
            prefs.edit().putString(KEY_QUICK_TILE_PATH, if (clean.startsWith("/")) clean else "/$clean").apply()
        }

    var drivingHudEnabled: Boolean
        get() = cacheDrivingHudEnabled ?: prefs.getBoolean(KEY_DRIVING_HUD_ENABLED, true).also { cacheDrivingHudEnabled = it }
        set(value) {
            cacheDrivingHudEnabled = value
            prefs.edit().putBoolean(KEY_DRIVING_HUD_ENABLED, value).apply()
        }

    var drivingHudAutoShow: Boolean
        get() = cacheDrivingHudAutoShow ?: prefs.getBoolean(KEY_DRIVING_HUD_AUTO_SHOW, true).also { cacheDrivingHudAutoShow = it }
        set(value) {
            cacheDrivingHudAutoShow = value
            prefs.edit().putBoolean(KEY_DRIVING_HUD_AUTO_SHOW, value).apply()
        }

    var drivingHudOpacity: Float
        get() = cacheDrivingHudOpacity ?: prefs.getFloat(KEY_DRIVING_HUD_OPACITY, 0.85f).also { cacheDrivingHudOpacity = it }
        set(value) {
            cacheDrivingHudOpacity = value
            prefs.edit().putFloat(KEY_DRIVING_HUD_OPACITY, value).apply()
        }

    var geofenceEnabled: Boolean
        get() = prefs.getBoolean(KEY_GEOFENCE_ENABLED, true)
        set(value) = prefs.edit().putBoolean(KEY_GEOFENCE_ENABLED, value).apply()

    var geofenceRadiusM: Int
        get() = prefs.getInt(KEY_GEOFENCE_RADIUS_M, 150)
        set(value) = prefs.edit().putInt(KEY_GEOFENCE_RADIUS_M, value).apply()

    var geofenceVoiceEnabled: Boolean
        get() = prefs.getBoolean(KEY_GEOFENCE_VOICE_ENABLED, true)
        set(value) = prefs.edit().putBoolean(KEY_GEOFENCE_VOICE_ENABLED, value).apply()

    var geofenceRefreshHours: Int
        get() = prefs.getInt(KEY_GEOFENCE_REFRESH_HOURS, 6)
        set(value) = prefs.edit().putInt(KEY_GEOFENCE_REFRESH_HOURS, value).apply()

    var scaleBleEnabled: Boolean
        get() = prefs.getBoolean(KEY_SCALE_BLE_ENABLED, true)
        set(value) = prefs.edit().putBoolean(KEY_SCALE_BLE_ENABLED, value).apply()

    var scaleBleMac: String
        get() = prefs.getString(KEY_SCALE_BLE_MAC, DEFAULT_SCALE_BLE_MAC)?.trim().orEmpty()
            .ifBlank { DEFAULT_SCALE_BLE_MAC }
        set(value) = prefs.edit().putString(
            KEY_SCALE_BLE_MAC,
            value.trim().uppercase().ifBlank { DEFAULT_SCALE_BLE_MAC }
        ).apply()

    var notificationMirrorEnabled: Boolean
        get() = cacheNotifMirrorEnabled ?: prefs.getBoolean(KEY_NOTIFICATION_MIRROR_ENABLED, false).also { cacheNotifMirrorEnabled = it }
        set(value) {
            cacheNotifMirrorEnabled = value
            prefs.edit().putBoolean(KEY_NOTIFICATION_MIRROR_ENABLED, value).apply()
        }

    var notificationMirrorPackages: List<String>
        get() = prefs.getString(KEY_NOTIFICATION_MIRROR_PACKAGES, DEFAULT_NOTIFICATION_MIRROR_PACKAGES)
            .orEmpty()
            .split(',')
            .map { it.trim() }
            .filter { it.isNotEmpty() }
        set(value) = prefs.edit().putString(
            KEY_NOTIFICATION_MIRROR_PACKAGES,
            value.map { it.trim() }.filter { it.isNotEmpty() }.joinToString(",")
        ).apply()

    var notificationMirrorRedactOtp: Boolean
        get() = prefs.getBoolean(KEY_NOTIFICATION_MIRROR_REDACT_OTP, true)
        set(value) = prefs.edit().putBoolean(KEY_NOTIFICATION_MIRROR_REDACT_OTP, value).apply()

    fun clearSecrets() {
        prefs.edit()
            .remove(KEY_DASH_PASSWORD)
            .remove(KEY_TS_AUTH_KEY)
            .apply()
    }

    companion object {
        private const val PREFS_NAME = "homelab_secure_vault"
        private const val KEY_TARGET_URL = "target_url"
        private const val KEY_HOSTNAME = "hostname"
        private const val KEY_TS_AUTH_KEY = "ts_auth_key"
        private const val KEY_DASH_PASSWORD = "dash_password"
        private const val KEY_BIOMETRIC_ENABLED = "biometric_enabled"
        private const val KEY_BT_TRUST_ENABLED = "bt_trust_enabled"
        private const val KEY_TRUSTED_BT_JSON = "trusted_bt_devices_json"
        private const val KEY_BG_SERVICE_ENABLED = "bg_service_enabled"
        private const val KEY_TELEMETRY_ENABLED = "telemetry_sync_enabled"
        private const val KEY_HEALTH_ENABLED = "health_sync_enabled"
        private const val KEY_DRIVING_MODE_ENABLED = "driving_mode_enabled"
        private const val KEY_VOICE_ALERTS_ENABLED = "voice_alerts_enabled"
        private const val KEY_CAR_BT_NAMES = "car_bluetooth_names"
        private const val KEY_LAST_NOTIF_ID = "last_notif_event_id"
        private const val KEY_LAST_TELEMETRY_AT = "last_telemetry_sync_at"
        private const val KEY_LAST_HEALTH_AT = "last_health_sync_at"
        private const val KEY_START_PATH = "start_path"
        private const val KEY_SETUP_DONE = "setup_completed"
        private const val KEY_DIRECT_MODE = "direct_mode"
        private const val KEY_CALL_DEFAULT_MODE = "call_default_mode"
        private const val KEY_WATCH_DIAL_ENABLED = "watch_dial_enabled"
        private const val KEY_WATCH_DIAL_LITE = "watch_dial_number_lite"
        private const val KEY_WATCH_DIAL_LIVE = "watch_dial_number_live"
        private const val KEY_PREFER_BT_AUDIO = "prefer_bt_audio"
        private const val KEY_LIVE_COST_ALERT_THB = "live_cost_alert_thb"
        private const val KEY_PHONE_BRIDGE_ENABLED = "phone_bridge_enabled"
        private const val KEY_ALLOW_PHOTOS = "phone_allow_photos"
        private const val KEY_ALLOW_FILES = "phone_allow_files"
        private const val KEY_ALLOW_SMS = "phone_allow_sms"
        private const val KEY_ALLOW_CONTACTS = "phone_allow_contacts"
        private const val KEY_ALLOW_CALL_LOG = "phone_allow_call_log"
        private const val KEY_ALLOW_CALENDAR = "phone_allow_calendar"
        private const val KEY_PHOTO_AUTO_INDEX = "phone_photo_auto_index"
        private const val KEY_PHOTO_EXCLUDED_BUCKETS = "phone_photo_excluded_buckets"
        private const val KEY_LAST_PHOTO_INDEX_AT = "phone_last_photo_index_at"
        private const val KEY_OFFLINE_QUEUE_ENABLED = "offline_queue_enabled"
        private const val KEY_OFFLINE_QUEUE_MAX_ITEMS = "offline_queue_max_items"
        private const val KEY_SHARE_TARGET_PATH = "share_target_path"
        private const val KEY_QUICK_TILE_PATH = "quick_tile_path"
        private const val KEY_DRIVING_HUD_ENABLED = "driving_hud_enabled"
        private const val KEY_DRIVING_HUD_AUTO_SHOW = "driving_hud_auto_show"
        private const val KEY_DRIVING_HUD_OPACITY = "driving_hud_opacity"
        private const val KEY_GEOFENCE_ENABLED = "geofence_enabled"
        private const val KEY_GEOFENCE_RADIUS_M = "geofence_radius_m"
        private const val KEY_GEOFENCE_VOICE_ENABLED = "geofence_voice_enabled"
        private const val KEY_GEOFENCE_REFRESH_HOURS = "geofence_refresh_hours"
        private const val KEY_SCALE_BLE_ENABLED = "scale_ble_enabled"
        private const val KEY_SCALE_BLE_MAC = "scale_ble_mac"
        private const val KEY_NOTIFICATION_MIRROR_ENABLED = "notification_mirror_enabled"
        private const val KEY_NOTIFICATION_MIRROR_PACKAGES = "notification_mirror_packages"
        private const val KEY_NOTIFICATION_MIRROR_REDACT_OTP = "notification_mirror_redact_otp"
        private const val KEY_CACHED_SESSION_COOKIE = "cached_session_cookie"
        private const val KEY_CACHED_PERSONA_NAME = "cached_persona_name"
        private const val KEY_DRIVING_HUD_X = "driving_hud_x"
        private const val KEY_DRIVING_HUD_Y = "driving_hud_y"
        private const val KEY_BATTERY_SAVER_MODE = "battery_saver_mode"

        const val DEFAULT_TARGET_URL = "https://homelab.tail285279.ts.net"
        const val DEFAULT_WATCH_DIAL_LITE = "9990001"
        const val DEFAULT_WATCH_DIAL_LIVE = "9990002"
        private const val DEFAULT_SCALE_BLE_MAC = "E8:4A:54:48:4D:FD"
        private const val DEFAULT_NOTIFICATION_MIRROR_PACKAGES =
            "jp.naver.line.android,com.facebook.orca,com.whatsapp,org.telegram.messenger"

        fun normalizeDialDigits(input: String): String {
            return input.filter { it.isDigit() }
        }

        fun defaultHostname(): String {
            val raw = "homelab-${Build.MODEL}"
            return sanitizeHostname(raw)
        }

        fun sanitizeHostname(input: String): String {
            val cleaned = input.lowercase()
                .replace(Regex("[^a-z0-9-]+"), "-")
                .trim('-')
                .take(48)
            return cleaned.ifBlank { "homelab-android" }
        }
    }
}
