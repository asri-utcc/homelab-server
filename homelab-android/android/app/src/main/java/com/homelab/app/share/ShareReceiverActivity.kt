package com.homelab.app.share

import android.content.Intent
import android.graphics.Bitmap
import android.graphics.BitmapFactory
import android.graphics.Matrix
import android.net.Uri
import android.os.Bundle
import android.provider.OpenableColumns
import android.util.Base64
import android.widget.Toast
import androidx.activity.ComponentActivity
import androidx.core.content.IntentCompat
import androidx.exifinterface.media.ExifInterface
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
import kotlin.math.max

/**
 * Receives shared text and images from any Android app and uploads them over the embedded
 * Tailscale tunnel (starting/awaiting tsbridge automatically if needed!) with smart EXIF-aware
 * resizing so high-resolution 12-50 MP camera photos always upload cleanly and fast.
 */
class ShareReceiverActivity : ComponentActivity() {

    override fun onCreate(savedInstanceState: Bundle?) {
        super.onCreate(savedInstanceState)
        val app = application as HomelabApp
        val vault = app.vault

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
            if (uris.isNotEmpty()) {
                withContext(Dispatchers.Main) {
                    Toast.makeText(this@ShareReceiverActivity, "กำลังส่งไฟล์เข้า Homelab...", Toast.LENGTH_SHORT).show()
                }
            }

            // Use active embedded Tailscale loopback proxy (awaiting startup if needed!) instead of raw .ts.net
            val baseUrl = app.tailscale.awaitConnected(vault, timeoutMs = 12_000L)

            val images = mutableListOf<Triple<String, String, String>>()
            for (uri in uris.take(MAX_IMAGES)) {
                val item = readImageAsBase64(uri) ?: continue
                images.add(item)
            }

            val shareId = if (!baseUrl.isNullOrBlank()) {
                MobileSyncClient.uploadShare(baseUrl, vault, text, images)
            } else {
                null
            }

            val targetBase = vault.shareTargetPath.ifBlank { "/gemini" }
            val path = if (!shareId.isNullOrBlank()) {
                "$targetBase?share=${URLEncoder.encode(shareId, "UTF-8")}"
            } else if (text.isNotEmpty()) {
                withContext(Dispatchers.Main) {
                    Toast.makeText(
                        this@ShareReceiverActivity,
                        "ท่อยังเชื่อมไม่ทัน ส่งเฉพาะข้อความเข้าแชทก่อน",
                        Toast.LENGTH_SHORT
                    ).show()
                }
                "$targetBase?prefill=${URLEncoder.encode(text, "UTF-8")}"
            } else {
                withContext(Dispatchers.Main) {
                    Toast.makeText(
                        this@ShareReceiverActivity,
                        "อัปโหลดรูปไม่สำเร็จ (ตรวจสอบท่อ Tailscale/เน็ต)",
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

            // Downscale large images (> MAX_DIM px) and apply EXIF rotation so 12-50 MP photos never fail/OOM
            val bounds = BitmapFactory.Options().apply { inJustDecodeBounds = true }
            contentResolver.openInputStream(uri)?.use { BitmapFactory.decodeStream(it, null, bounds) }
            val origW = bounds.outWidth
            val origH = bounds.outHeight

            if (origW > 0 && origH > 0) {
                var sample = 1
                while ((origW / (sample * 2)) >= MAX_DIM || (origH / (sample * 2)) >= MAX_DIM) {
                    sample *= 2
                }
                val decoded = contentResolver.openInputStream(uri)?.use {
                    BitmapFactory.decodeStream(it, null, BitmapFactory.Options().apply {
                        inSampleSize = sample
                        inPreferredConfig = Bitmap.Config.ARGB_8888
                    })
                }
                if (decoded != null) {
                    val maxSide = max(decoded.width, decoded.height)
                    val scaled = if (maxSide > MAX_DIM) {
                        val ratio = MAX_DIM.toFloat() / maxSide.toFloat()
                        Bitmap.createScaledBitmap(
                            decoded,
                            max(1, (decoded.width * ratio).toInt()),
                            max(1, (decoded.height * ratio).toInt()),
                            true
                        ).also { if (it !== decoded) decoded.recycle() }
                    } else {
                        decoded
                    }

                    val orientation = runCatching {
                        contentResolver.openInputStream(uri)?.use {
                            ExifInterface(it).getAttributeInt(ExifInterface.TAG_ORIENTATION, ExifInterface.ORIENTATION_NORMAL)
                        }
                    }.getOrDefault(ExifInterface.ORIENTATION_NORMAL)

                    val matrix = Matrix()
                    when (orientation) {
                        ExifInterface.ORIENTATION_ROTATE_90 -> matrix.postRotate(90f)
                        ExifInterface.ORIENTATION_ROTATE_180 -> matrix.postRotate(180f)
                        ExifInterface.ORIENTATION_ROTATE_270 -> matrix.postRotate(270f)
                        ExifInterface.ORIENTATION_FLIP_HORIZONTAL -> matrix.postScale(-1f, 1f)
                        ExifInterface.ORIENTATION_FLIP_VERTICAL -> matrix.postScale(1f, -1f)
                    }
                    val finalBmp = if (!matrix.isIdentity) {
                        Bitmap.createBitmap(scaled, 0, 0, scaled.width, scaled.height, matrix, true).also {
                            if (it !== scaled) scaled.recycle()
                        }
                    } else {
                        scaled
                    }

                    val out = ByteArrayOutputStream()
                    finalBmp.compress(Bitmap.CompressFormat.JPEG, 84, out)
                    finalBmp.recycle()
                    val jpegBytes = out.toByteArray()
                    if (jpegBytes.isNotEmpty() && jpegBytes.size <= MAX_IMAGE_BYTES) {
                        val jpegName = if (name.endsWith(".jpg", true) || name.endsWith(".jpeg", true)) name else "$name.jpg"
                        return Triple(jpegName, "image/jpeg", Base64.encodeToString(jpegBytes, Base64.NO_WRAP))
                    }
                }
            }

            // Fallback raw copy for non-bitmap/animated formats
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
            Triple(name, mime, Base64.encodeToString(bytes, Base64.NO_WRAP))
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
        private const val MAX_DIM = 2048
        private const val MAX_IMAGE_BYTES = 8 * 1024 * 1024
    }
}
