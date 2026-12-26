package com.homelab.app.core

import android.content.Context
import com.homelab.app.HomelabApp
import kotlinx.coroutines.flow.MutableStateFlow
import kotlinx.coroutines.flow.StateFlow
import kotlinx.coroutines.flow.asStateFlow
import kotlinx.coroutines.sync.Mutex
import kotlinx.coroutines.sync.withLock
import org.json.JSONObject
import java.io.File
import java.io.FileOutputStream

/**
 * Append-only durable offline JSONL queue.
 * Enqueue is O(1) append (never rewrites the full file on each write and never opens a fresh
 * EncryptedSharedPreferences instance). Compaction happens only when crossing maxItems + slack
 * or after a successful flush batch.
 */
object OfflineQueue {

    private const val FILE_NAME = "offline_queue.jsonl"
    private const val DEFAULT_MAX_ITEMS = 5000
    private const val COMPACT_SLACK = 100
    private const val MAX_FLUSH_PER_ROUND = 200

    private val lock = Any()
    private val flushMutex = Mutex()
    private var cachedCount: Int = -1

    private val _pendingCount = MutableStateFlow(0)
    val pendingCount: StateFlow<Int> = _pendingCount.asStateFlow()

    private val ALLOWED_PATHS = setOf(
        "/api/mobile/location",
        "/api/mobile/telemetry",
        "/api/mobile/geofence/event",
        "/api/mobile/phone-notifications",
        "/api/mobile/scale-ble"
    )

    private fun queueFile(context: Context): File =
        File(context.applicationContext.filesDir, FILE_NAME)

    private fun readLinesLocked(file: File): List<String> {
        if (!file.exists() || !file.isFile) return emptyList()
        return file.useLines(Charsets.UTF_8) { seq ->
            seq.map { it.trim() }.filter { it.isNotEmpty() }.toList()
        }
    }

    private fun writeLinesLocked(file: File, lines: List<String>) {
        file.parentFile?.mkdirs()
        if (lines.isEmpty()) {
            if (file.exists()) file.delete()
            cachedCount = 0
            _pendingCount.value = 0
            return
        }
        val content = lines.joinToString("\n", postfix = "\n")
        val tmp = File(file.parentFile, "$FILE_NAME.tmp")
        tmp.writeText(content, Charsets.UTF_8)
        if (!tmp.renameTo(file)) {
            file.writeText(content, Charsets.UTF_8)
            runCatching { tmp.delete() }
        }
        cachedCount = lines.size
        _pendingCount.value = lines.size
    }

    fun enqueue(context: Context, path: String, bodyJson: String) {
        runCatching {
            val cleanPath = path.trim()
            if (cleanPath !in ALLOWED_PATHS || bodyJson.isBlank()) return
            val vault = (context.applicationContext as? HomelabApp)?.vault
            val maxItems = (vault?.offlineQueueMaxItems ?: DEFAULT_MAX_ITEMS).coerceAtLeast(1)
            val entry = JSONObject().apply {
                put("path", cleanPath)
                put("body", bodyJson)
                put("ts", System.currentTimeMillis())
            }.toString()

            synchronized(lock) {
                val file = queueFile(context)
                file.parentFile?.mkdirs()
                if (cachedCount < 0) {
                    cachedCount = readLinesLocked(file).size
                }
                FileOutputStream(file, true).use { fos ->
                    fos.write((entry + "\n").toByteArray(Charsets.UTF_8))
                }
                cachedCount++
                if (cachedCount > maxItems + COMPACT_SLACK) {
                    val trimmed = readLinesLocked(file).takeLast(maxItems)
                    writeLinesLocked(file, trimmed)
                } else {
                    _pendingCount.value = cachedCount
                }
            }
        }
    }

    suspend fun flush(context: Context, baseUrl: String, vault: SecureVault): Int = runCatching {
        val cleanBase = baseUrl.trim().trimEnd('/')
        if (cleanBase.isBlank()) return@runCatching 0
        if (!NetworkMonitor.state.value.online) return@runCatching 0
        flushMutex.withLock {
            val batch = synchronized(lock) {
                val lines = readLinesLocked(queueFile(context))
                cachedCount = lines.size
                _pendingCount.value = lines.size
                lines.take(MAX_FLUSH_PER_ROUND)
            }
            if (batch.isEmpty()) return@withLock 0

            val consumed = ArrayList<String>(batch.size)
            var sentCount = 0
            try {
                for (line in batch) {
                    val obj = runCatching { JSONObject(line) }.getOrNull()
                    if (obj == null) {
                        consumed.add(line)
                        continue
                    }
                    val path = obj.optString("path").trim()
                    val body = obj.optString("body")
                    if (path !in ALLOWED_PATHS || body.isBlank()) {
                        consumed.add(line)
                        continue
                    }
                    val (ok, _) = MobileSyncClient.postQueued(cleanBase, path, body, vault)
                    if (!ok) break
                    consumed.add(line)
                    sentCount++
                }
            } finally {
                if (consumed.isNotEmpty()) {
                    runCatching {
                        synchronized(lock) {
                            val file = queueFile(context)
                            val current = readLinesLocked(file).toMutableList()
                            for (done in consumed) {
                                val idx = current.indexOf(done)
                                if (idx >= 0) {
                                    current.removeAt(idx)
                                }
                            }
                            writeLinesLocked(file, current)
                        }
                    }
                }
            }
            sentCount
        }
    }.getOrDefault(0)

    fun size(context: Context): Int = runCatching {
        synchronized(lock) {
            if (cachedCount < 0) {
                cachedCount = readLinesLocked(queueFile(context)).size
            }
            _pendingCount.value = cachedCount
            cachedCount
        }
    }.getOrDefault(0)

    fun clear(context: Context) {
        runCatching {
            synchronized(lock) {
                val file = queueFile(context)
                if (file.exists()) file.delete()
                val tmp = File(file.parentFile, "$FILE_NAME.tmp")
                if (tmp.exists()) tmp.delete()
                cachedCount = 0
                _pendingCount.value = 0
            }
        }
    }
}
