package com.homelab.app.share

import android.content.Intent
import android.net.Uri
import android.os.Bundle
import android.provider.OpenableColumns
import android.util.Base64
import android.widget.Toast
import androidx.activity.ComponentActivity
import androidx.core.content.IntentCompat
import androidx.lifecycle.lifecycleScope
import com.homelab.app.HomelabApp
import com.homelab.app.MainActivity
import com.homelab.app.core.MobileSyncClient
import com.homelab.app.core.NotificationHelper
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.launch
import kotlinx.coroutines.withContext
import java.io.ByteArrayOutputStream
import java.net.URLEncoder

class ShareReceiverActivity : ComponentActivity() {

    override fun onCreate(savedInstanceState: Bundle?) {
        super.onCreate(savedInstanceState)
        val app = application as HomelabApp
        val vault = app.vault
        val baseUrl = vault.targetUrl

        val incoming = intent
        val sharedSubject = incoming?.getStringExtra(Intent.EXTRA_SUBJECT).orEmpty().trim()
        val sharedTextRaw = incoming?.getStringExtra(Intent.EXTRA_TEXT).orEmpty().trim()
        val text = listOf(sharedSubject, sharedTextRaw)
            .filter { it.isNotEmpty() }
            .distinct()
            .joinToString("\n")

        val uris = mutableListOf<Uri>()
        if (incoming?.action == Intent.ACTION_SEND) {
            IntentCompat.getParcelableExtra(incoming, Intent.EXTRA_STREAM, Uri::class.java)?.let {
                uris.add(it)
            }
        } else if (incoming?.action == Intent.ACTION_SEND_MULTIPLE) {
            IntentCompat.getParcelableArrayListExtra(incoming, Intent.EXTRA_STREAM, Uri::class.java)?.let {
                uris.addAll(it)
            }
        }

        lifecycleScope.launch(Dispatchers.IO) {
            val images = mutableListOf<Triple<String, String, String>>()
            for (uri in uris.take(MAX_IMAGES)) {
                val item = readImageAsBase64(uri) ?: continue
                images.add(item)
            }

            val shareId = MobileSyncClient.uploadShare(baseUrl, vault, text, images)
            val targetBase = vault.shareTargetPath.ifBlank { "/gemini" }
            val path = if (!shareId.isNullOrBlank()) {
                "$targetBase?share=${URLEncoder.encode(shareId, "UTF-8")}"
            } else if (text.isNotEmpty()) {
                withContext(Dispatchers.Main) {
                    Toast.makeText(
                        this@ShareReceiverActivity,
                        "อัปโหลดไม่สำเร็จ ส่งเฉพาะข้อความครับ",
                        Toast.LENGTH_SHORT
                    ).show()
                }
                "$targetBase?prefill=${URLEncoder.encode(text, "UTF-8")}"
            } else {
                withContext(Dispatchers.Main) {
                    Toast.makeText(
                        this@ShareReceiverActivity,
                        "อัปโหลดไม่สำเร็จครับ",
                        Toast.LENGTH_SHORT
                    ).show()
                }
                targetBase
            }

            withContext(Dispatchers.Main) {
                val launch = Intent(this@ShareReceiverActivity, MainActivity::class.java).apply {
                    putExtra(NotificationHelper.EXTRA_OPEN_PATH, path)
                    addFlags(
                        Intent.FLAG_ACTIVITY_NEW_TASK or
                            Intent.FLAG_ACTIVITY_CLEAR_TOP or
                            Intent.FLAG_ACTIVITY_SINGLE_TOP
                    )
                }
                startActivity(launch)
                finish()
            }
        }
    }

    private fun readImageAsBase64(uri: Uri): Triple<String, String, String>? {
        return try {
            val mime = contentResolver.getType(uri) ?: "image/jpeg"
            val name = resolveDisplayName(uri) ?: "share_${System.currentTimeMillis()}.jpg"
            val bytes = contentResolver.openInputStream(uri)?.use { input ->
                val out = ByteArrayOutputStream()
                val buf = ByteArray(16 * 1024)
                var total = 0
                while (true) {
                    val n = input.read(buf)
                    if (n <= 0) break
                    total += n
                    if (total > MAX_IMAGE_BYTES) return null
                    out.write(buf, 0, n)
                }
                out.toByteArray()
            } ?: return null
            if (bytes.isEmpty()) return null
            val b64 = Base64.encodeToString(bytes, Base64.NO_WRAP)
            Triple(name, mime, b64)
        } catch (_: Exception) {
            null
        }
    }

    private fun resolveDisplayName(uri: Uri): String? {
        return try {
            contentResolver.query(uri, arrayOf(OpenableColumns.DISPLAY_NAME), null, null, null)?.use { c ->
                if (c.moveToFirst()) c.getString(0) else null
            }
        } catch (_: Exception) {
            null
        }
    }

    companion object {
        private const val MAX_IMAGES = 6
        private const val MAX_IMAGE_BYTES = 8 * 1024 * 1024
    }
}
