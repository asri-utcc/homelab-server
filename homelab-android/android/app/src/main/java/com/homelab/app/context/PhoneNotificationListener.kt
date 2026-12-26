package com.homelab.app.context

import android.app.Notification
import android.service.notification.NotificationListenerService
import android.service.notification.StatusBarNotification
import com.homelab.app.HomelabApp
import com.homelab.app.core.MobileSyncClient
import com.homelab.app.core.SecureVault
import kotlinx.coroutines.CoroutineScope
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.Job
import kotlinx.coroutines.SupervisorJob
import kotlinx.coroutines.cancel
import kotlinx.coroutines.delay
import kotlinx.coroutines.launch
import kotlinx.coroutines.sync.Mutex
import kotlinx.coroutines.sync.withLock
import org.json.JSONArray
import org.json.JSONObject

/**
 * Opt-in Notification Mirror Listener.
 * Battery optimization (v1.11.0): No 24/7 idle polling loop! Schedules a single debounced flush
 * ONLY when a whitelisted notification is buffered (zero wakeups when disabled or idle).
 */
class PhoneNotificationListener : NotificationListenerService() {

    private var listenerScope: CoroutineScope? = null
    private var scheduledFlushJob: Job? = null
    private val bufferLock = Any()
    private val buffer = mutableListOf<JSONObject>()
    private val flushMutex = Mutex()
    private val otpRegex = Regex("\\b\\d{4,8}\\b")

    override fun onListenerConnected() {
        super.onListenerConnected()
        listenerScope?.cancel()
        listenerScope = CoroutineScope(SupervisorJob() + Dispatchers.IO)
    }

    override fun onListenerDisconnected() {
        scheduledFlushJob?.cancel()
        scheduledFlushJob = null
        listenerScope?.cancel()
        listenerScope = null
        super.onListenerDisconnected()
    }

    override fun onDestroy() {
        scheduledFlushJob?.cancel()
        scheduledFlushJob = null
        listenerScope?.cancel()
        listenerScope = null
        super.onDestroy()
    }

    override fun onNotificationPosted(sbn: StatusBarNotification?) {
        val posted = sbn ?: return
        val appCtx = applicationContext
        val vault = (appCtx as? HomelabApp)?.vault ?: return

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

        val scope = listenerScope ?: CoroutineScope(SupervisorJob() + Dispatchers.IO).also { listenerScope = it }
        if (shouldFlushNow) {
            scheduledFlushJob?.cancel()
            scheduledFlushJob = null
            scope.launch { flushBuffer() }
        } else if (scheduledFlushJob?.isActive != true) {
            scheduledFlushJob = scope.launch {
                delay(FLUSH_DEBOUNCE_MS)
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
            val baseUrl = MobileSyncClient.resolveReachableBaseUrl(appCtx, vault)

            runCatching {
                MobileSyncClient.postPhoneNotifications(appCtx, baseUrl, vault, items)
            }
        }
    }

    companion object {
        private const val FLUSH_BATCH_SIZE = 20
        private const val FLUSH_DEBOUNCE_MS = 15_000L
    }
}
