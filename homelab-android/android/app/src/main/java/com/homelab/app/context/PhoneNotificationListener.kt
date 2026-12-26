package com.homelab.app.context

import android.app.Notification
import android.service.notification.NotificationListenerService
import android.service.notification.StatusBarNotification
import com.homelab.app.HomelabApp
import com.homelab.app.core.MobileSyncClient
import com.homelab.app.core.SecureVault
import kotlinx.coroutines.CoroutineScope
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.SupervisorJob
import kotlinx.coroutines.cancel
import kotlinx.coroutines.delay
import kotlinx.coroutines.isActive
import kotlinx.coroutines.launch
import kotlinx.coroutines.sync.Mutex
import kotlinx.coroutines.sync.withLock
import org.json.JSONArray
import org.json.JSONObject

class PhoneNotificationListener : NotificationListenerService() {

    private var listenerScope: CoroutineScope? = null
    private val bufferLock = Any()
    private val buffer = mutableListOf<JSONObject>()
    private val flushMutex = Mutex()
    private val otpRegex = Regex("\\b\\d{4,8}\\b")

    override fun onListenerConnected() {
        super.onListenerConnected()
        listenerScope?.cancel()
        val scope = CoroutineScope(SupervisorJob() + Dispatchers.IO)
        listenerScope = scope
        scope.launch {
            while (isActive) {
                delay(FLUSH_INTERVAL_MS)
                flushBuffer()
            }
        }
    }

    override fun onListenerDisconnected() {
        listenerScope?.cancel()
        listenerScope = null
        super.onListenerDisconnected()
    }

    override fun onDestroy() {
        listenerScope?.cancel()
        listenerScope = null
        super.onDestroy()
    }

    override fun onNotificationPosted(sbn: StatusBarNotification?) {
        val posted = sbn ?: return
        val appCtx = applicationContext
        val vault = (appCtx as? HomelabApp)?.vault ?: SecureVault(appCtx)

        if (!vault.notificationMirrorEnabled) return

        val pkg = posted.packageName.orEmpty()
        if (pkg.isBlank() || pkg == packageName) return
        if (posted.isOngoing) return

        val notif = posted.notification ?: return
        if ((notif.flags and Notification.FLAG_GROUP_SUMMARY) != 0) return

        val allowedPackages = vault.notificationMirrorPackages
        if (pkg !in allowedPackages) return

        val extras = notif.extras
        var title = extras?.getCharSequence(Notification.EXTRA_TITLE)?.toString()?.trim().orEmpty()
        val bigText = extras?.getCharSequence(Notification.EXTRA_BIG_TEXT)?.toString()?.trim().orEmpty()
        val normalText = extras?.getCharSequence(Notification.EXTRA_TEXT)?.toString()?.trim().orEmpty()
        var text = bigText.ifEmpty { normalText }

        if (vault.notificationMirrorRedactOtp) {
            title = otpRegex.replace(title, "••••")
            text = otpRegex.replace(text, "••••")
        }

        val appLabel = runCatching {
            val ai = packageManager.getApplicationInfo(pkg, 0)
            packageManager.getApplicationLabel(ai).toString().trim()
        }.getOrNull().orEmpty().ifBlank { pkg }

        val entry = JSONObject().apply {
            put("key", posted.key.orEmpty())
            put("pkg", pkg)
            put("app", appLabel)
            put("title", title)
            put("text", text)
            put("ts", posted.postTime)
        }

        val shouldFlushNow = synchronized(bufferLock) {
            buffer.add(entry)
            buffer.size >= FLUSH_BATCH_SIZE
        }

        if (shouldFlushNow) {
            listenerScope?.launch {
                flushBuffer()
            }
        }
    }

    private suspend fun flushBuffer() {
        flushMutex.withLock {
            val batch: List<JSONObject> = synchronized(bufferLock) {
                if (buffer.isEmpty()) return
                val snapshot = buffer.toList()
                buffer.clear()
                snapshot
            }

            val items = JSONArray()
            for (obj in batch) {
                items.put(obj)
            }

            val appCtx = applicationContext
            val vault = (appCtx as? HomelabApp)?.vault ?: SecureVault(appCtx)
            val baseUrl = (appCtx as? HomelabApp)
                ?.tailscale?.state?.value?.localProxyUrl
                ?.trim()
                ?.takeIf { it.isNotEmpty() }
                ?: vault.targetUrl

            runCatching {
                MobileSyncClient.postPhoneNotifications(appCtx, baseUrl, vault, items)
            }
        }
    }

    companion object {
        private const val FLUSH_BATCH_SIZE = 20
        private const val FLUSH_INTERVAL_MS = 15_000L
    }
}
