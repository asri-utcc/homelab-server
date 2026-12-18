package com.homelab.app.core

import android.content.Context
import android.content.SharedPreferences
import android.os.Build
import androidx.security.crypto.EncryptedSharedPreferences
import androidx.security.crypto.MasterKey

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
            // Fallback in case Android Keystore was reset after restore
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

    var startPath: String
        get() = prefs.getString(KEY_START_PATH, "/").orEmpty().ifBlank { "/" }
        set(value) = prefs.edit().putString(KEY_START_PATH, if (value.startsWith("/")) value else "/$value").apply()

    var setupCompleted: Boolean
        get() = prefs.getBoolean(KEY_SETUP_DONE, false)
        set(value) = prefs.edit().putBoolean(KEY_SETUP_DONE, value).apply()

    var directMode: Boolean
        get() = prefs.getBoolean(KEY_DIRECT_MODE, false)
        set(value) = prefs.edit().putBoolean(KEY_DIRECT_MODE, value).apply()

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
        private const val KEY_START_PATH = "start_path"
        private const val KEY_SETUP_DONE = "setup_completed"
        private const val KEY_DIRECT_MODE = "direct_mode"

        const val DEFAULT_TARGET_URL = "https://homelab.tail285279.ts.net"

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
