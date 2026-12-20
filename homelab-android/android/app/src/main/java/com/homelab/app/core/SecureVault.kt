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

        const val DEFAULT_TARGET_URL = "https://homelab.tail285279.ts.net"
        const val DEFAULT_WATCH_DIAL_LITE = "9990001"
        const val DEFAULT_WATCH_DIAL_LIVE = "9990002"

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
