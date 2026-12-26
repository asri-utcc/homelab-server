package com.homelab.app.core

import android.Manifest
import android.content.ContentUris
import android.content.Context
import android.content.Intent
import android.content.IntentFilter
import android.content.pm.PackageManager
import android.graphics.Bitmap
import android.graphics.BitmapFactory
import android.graphics.Matrix
import android.net.ConnectivityManager
import android.net.NetworkCapabilities
import android.net.Uri
import android.os.BatteryManager
import android.os.Build
import android.os.Environment
import android.provider.CalendarContract
import android.provider.CallLog
import android.provider.ContactsContract
import android.provider.MediaStore
import android.provider.Telephony
import android.util.Base64
import androidx.core.content.ContextCompat
import androidx.exifinterface.media.ExifInterface
import org.json.JSONArray
import org.json.JSONObject
import java.io.ByteArrayOutputStream
import java.io.File
import java.text.SimpleDateFormat
import java.util.Date
import java.util.Locale
import java.util.TimeZone
import kotlin.math.asin
import kotlin.math.cos
import kotlin.math.max
import kotlin.math.min
import kotlin.math.sin
import kotlin.math.sqrt

data class PhoneCmdResult(
    val ok: Boolean,
    val data: JSONObject? = null,
    val error: String? = null,
    val permissionDenied: Boolean = false,
    val disabledByUser: Boolean = false
)

data class PhotoBucketInfo(
    val name: String,
    val count: Int
)

object PhoneDataProvider {

    private val TEXT_EXTENSIONS = setOf("txt", "md", "csv", "json", "xml", "log", "yaml", "yml", "ini", "html", "htm")
    private val DOC_EXTENSIONS = setOf("pdf", "txt", "md", "csv", "json", "doc", "docx", "xls", "xlsx", "ppt", "pptx", "rtf")

    fun hasPhotosPermission(context: Context): Boolean {
        val perm = if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.TIRAMISU) {
            Manifest.permission.READ_MEDIA_IMAGES
        } else {
            Manifest.permission.READ_EXTERNAL_STORAGE
        }
        return ContextCompat.checkSelfPermission(context, perm) == PackageManager.PERMISSION_GRANTED
    }

    fun hasMediaLocationPermission(context: Context): Boolean {
        if (Build.VERSION.SDK_INT < Build.VERSION_CODES.Q) return true
        return ContextCompat.checkSelfPermission(context, Manifest.permission.ACCESS_MEDIA_LOCATION) == PackageManager.PERMISSION_GRANTED
    }

    fun hasAllFilesPermission(context: Context): Boolean {
        return if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.R) {
            Environment.isExternalStorageManager()
        } else {
            ContextCompat.checkSelfPermission(context, Manifest.permission.READ_EXTERNAL_STORAGE) == PackageManager.PERMISSION_GRANTED
        }
    }

    fun hasSmsPermission(context: Context): Boolean =
        ContextCompat.checkSelfPermission(context, Manifest.permission.READ_SMS) == PackageManager.PERMISSION_GRANTED

    fun hasContactsPermission(context: Context): Boolean =
        ContextCompat.checkSelfPermission(context, Manifest.permission.READ_CONTACTS) == PackageManager.PERMISSION_GRANTED

    fun hasCallLogPermission(context: Context): Boolean =
        ContextCompat.checkSelfPermission(context, Manifest.permission.READ_CALL_LOG) == PackageManager.PERMISSION_GRANTED

    fun hasCalendarPermission(context: Context): Boolean =
        ContextCompat.checkSelfPermission(context, Manifest.permission.READ_CALENDAR) == PackageManager.PERMISSION_GRANTED

    fun runtimePermissionsToRequest(): Array<String> {
        val perms = mutableListOf(
            Manifest.permission.READ_SMS,
            Manifest.permission.READ_CONTACTS,
            Manifest.permission.READ_CALL_LOG,
            Manifest.permission.READ_CALENDAR
        )
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.TIRAMISU) {
            perms.add(Manifest.permission.READ_MEDIA_IMAGES)
        } else {
            perms.add(Manifest.permission.READ_EXTERNAL_STORAGE)
        }
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.Q) {
            perms.add(Manifest.permission.ACCESS_MEDIA_LOCATION)
        }
        return perms.toTypedArray()
    }

    fun isOnWifi(context: Context): Boolean {
        val cm = context.getSystemService(Context.CONNECTIVITY_SERVICE) as? ConnectivityManager
        val net = cm?.activeNetwork
        val caps = if (net != null) cm.getNetworkCapabilities(net) else null
        return caps?.hasTransport(NetworkCapabilities.TRANSPORT_WIFI) == true
    }

    fun isCharging(context: Context): Boolean {
        val intent = context.registerReceiver(null, IntentFilter(Intent.ACTION_BATTERY_CHANGED))
        val status = intent?.getIntExtra(BatteryManager.EXTRA_STATUS, -1) ?: -1
        return status == BatteryManager.BATTERY_STATUS_CHARGING || status == BatteryManager.BATTERY_STATUS_FULL
    }

    fun isWifiAndCharging(context: Context): Boolean = isOnWifi(context) && isCharging(context)

    suspend fun handleCommand(context: Context, vault: SecureVault, action: String, params: JSONObject): PhoneCmdResult {
        // Hardware-only battery/charger readout (no personal data) — allowed even with Phone Bridge off
        if (action == "battery.diag") return batteryDiag(context, params)
        if (!vault.phoneBridgeEnabled) {
            return PhoneCmdResult(
                ok = false,
                error = "ผู้ใช้ปิดสวิตช์ Phone Bridge ไว้ในหน้าตั้งค่าของแอป Homelab",
                disabledByUser = true
            )
        }

        return try {
            when (action) {
                "photos.search" -> searchPhotos(context, vault, params)
                "photos.get" -> getPhotoFull(context, vault, params)
                "photos.buckets" -> listPhotoBucketsCmd(context, vault)
                "files.search" -> searchFiles(context, vault, params)
                "files.read" -> readFileContent(context, vault, params)
                "sms.search" -> searchSms(context, vault, params)
                "contacts.search" -> searchContacts(context, vault, params)
                "calls.search" -> searchCallLog(context, vault, params)
                "calendar.search" -> searchCalendar(context, vault, params)
                "location.now" -> locationNow(context)
                else -> PhoneCmdResult(ok = false, error = "ไม่รู้จักคำสั่ง $action")
            }
        } catch (t: SecurityException) {
            PhoneCmdResult(ok = false, error = "ยังไม่ได้รับสิทธิ์จากระบบ Android: ${t.message}", permissionDenied = true)
        } catch (t: Throwable) {
            PhoneCmdResult(ok = false, error = t.message ?: "Phone command error")
        }
    }

    // ── 1. Photos (MediaStore + EXIF GPS + Thumbnails + High-Res) ────────────
    fun listPhotoBuckets(context: Context): List<PhotoBucketInfo> {
        if (!hasPhotosPermission(context)) return emptyList()
        val counts = linkedMapOf<String, Int>()
        val proj = arrayOf(MediaStore.Images.Media.BUCKET_DISPLAY_NAME)
        context.contentResolver.query(
            MediaStore.Images.Media.EXTERNAL_CONTENT_URI,
            proj,
            null,
            null,
            "${MediaStore.Images.Media.DATE_TAKEN} DESC"
        )?.use { c ->
            val idx = c.getColumnIndex(MediaStore.Images.Media.BUCKET_DISPLAY_NAME)
            var scanned = 0
            while (c.moveToNext() && scanned < 4000) {
                scanned++
                val name = (if (idx >= 0) c.getString(idx) else null)?.trim().orEmpty().ifBlank { "Camera" }
                counts[name] = (counts[name] ?: 0) + 1
            }
        }
        return counts.entries.map { PhotoBucketInfo(it.key, it.value) }.sortedByDescending { it.count }
    }

    private fun listPhotoBucketsCmd(context: Context, vault: SecureVault): PhoneCmdResult {
        if (!vault.allowPhotosAccess) return PhoneCmdResult(ok = false, error = "ปิดสิทธิ์อ่านรูปภาพไว้ในการตั้งค่าแอป", disabledByUser = true)
        if (!hasPhotosPermission(context)) return PhoneCmdResult(ok = false, error = "กรุณาอนุญาตสิทธิ์อ่านรูปภาพ (Allow all) ในหน้าตั้งค่าแอป", permissionDenied = true)
        val excluded = vault.photoExcludedBuckets
        val arr = JSONArray()
        for (b in listPhotoBuckets(context)) {
            arr.put(JSONObject().apply {
                put("bucket", b.name)
                put("count", b.count)
                put("excluded", excluded.contains(b.name))
            })
        }
        return PhoneCmdResult(ok = true, data = JSONObject().put("items", arr))
    }

    private fun searchPhotos(context: Context, vault: SecureVault, params: JSONObject): PhoneCmdResult {
        if (!vault.allowPhotosAccess) return PhoneCmdResult(ok = false, error = "ปิดสิทธิ์อ่านรูปภาพไว้ในการตั้งค่าแอป", disabledByUser = true)
        if (!hasPhotosPermission(context)) return PhoneCmdResult(ok = false, error = "กรุณาอนุญาตสิทธิ์อ่านรูปภาพในแอป Homelab ก่อนครับ", permissionDenied = true)

        val dateFromMs = params.optLong("dateFromMs", 0L).takeIf { it > 0L }
        val dateToMs = params.optLong("dateToMs", 0L).takeIf { it > 0L }
        val bucketFilter = params.optString("bucket", "").trim().lowercase(Locale.ROOT)
        val queryFilter = params.optString("query", "").trim().lowercase(Locale.ROOT)
        val targetLat = if (params.has("lat") && !params.isNull("lat")) params.optDouble("lat", Double.NaN) else Double.NaN
        val targetLng = if (params.has("lng") && !params.isNull("lng")) params.optDouble("lng", Double.NaN) else Double.NaN
        val radiusKm = params.optDouble("radiusKm", 0.0)
        val includeThumbs = params.optBoolean("includeThumbnails", true)
        val thumbMaxPx = params.optInt("thumbMaxPx", 384).coerceIn(160, 640)
        val limit = params.optInt("limit", 16).coerceIn(1, 30)
        val excluded = vault.photoExcludedBuckets

        val selParts = mutableListOf<String>()
        val selArgs = mutableListOf<String>()
        if (dateFromMs != null) {
            selParts.add("(${MediaStore.Images.Media.DATE_TAKEN} >= ? OR (${MediaStore.Images.Media.DATE_TAKEN} IS NULL AND ${MediaStore.Images.Media.DATE_ADDED} >= ?))")
            selArgs.add(dateFromMs.toString())
            selArgs.add((dateFromMs / 1000L).toString())
        }
        if (dateToMs != null) {
            selParts.add("(${MediaStore.Images.Media.DATE_TAKEN} <= ? OR (${MediaStore.Images.Media.DATE_TAKEN} IS NULL AND ${MediaStore.Images.Media.DATE_ADDED} <= ?))")
            selArgs.add(dateToMs.toString())
            selArgs.add((dateToMs / 1000L).toString())
        }
        val selection = if (selParts.isNotEmpty()) selParts.joinToString(" AND ") else null
        val selectionArgs = if (selArgs.isNotEmpty()) selArgs.toTypedArray() else null

        val proj = arrayOf(
            MediaStore.Images.Media._ID,
            MediaStore.Images.Media.DISPLAY_NAME,
            MediaStore.Images.Media.BUCKET_DISPLAY_NAME,
            MediaStore.Images.Media.MIME_TYPE,
            MediaStore.Images.Media.DATE_TAKEN,
            MediaStore.Images.Media.DATE_ADDED,
            MediaStore.Images.Media.WIDTH,
            MediaStore.Images.Media.HEIGHT,
            MediaStore.Images.Media.SIZE
        )

        val items = JSONArray()
        val hasGeoFilter = !targetLat.isNaN() && !targetLng.isNaN() && radiusKm > 0.0

        context.contentResolver.query(
            MediaStore.Images.Media.EXTERNAL_CONTENT_URI,
            proj,
            selection,
            selectionArgs,
            "${MediaStore.Images.Media.DATE_TAKEN} DESC, ${MediaStore.Images.Media.DATE_ADDED} DESC"
        )?.use { c ->
            val idCol = c.getColumnIndexOrThrow(MediaStore.Images.Media._ID)
            val nameCol = c.getColumnIndexOrThrow(MediaStore.Images.Media.DISPLAY_NAME)
            val bucketCol = c.getColumnIndex(MediaStore.Images.Media.BUCKET_DISPLAY_NAME)
            val mimeCol = c.getColumnIndex(MediaStore.Images.Media.MIME_TYPE)
            val takenCol = c.getColumnIndex(MediaStore.Images.Media.DATE_TAKEN)
            val addedCol = c.getColumnIndex(MediaStore.Images.Media.DATE_ADDED)
            val wCol = c.getColumnIndex(MediaStore.Images.Media.WIDTH)
            val hCol = c.getColumnIndex(MediaStore.Images.Media.HEIGHT)
            val szCol = c.getColumnIndex(MediaStore.Images.Media.SIZE)

            var scanned = 0
            while (c.moveToNext() && items.length() < limit && scanned < 300) {
                scanned++
                val id = c.getLong(idCol)
                val displayName = c.getString(nameCol).orEmpty()
                val bucket = (if (bucketCol >= 0) c.getString(bucketCol) else null).orEmpty()
                if (excluded.contains(bucket)) continue
                if (bucketFilter.isNotBlank() && !bucket.lowercase(Locale.ROOT).contains(bucketFilter)) continue

                val takenRaw = if (takenCol >= 0) c.getLong(takenCol) else 0L
                val addedSec = if (addedCol >= 0) c.getLong(addedCol) else 0L
                val takenAt = if (takenRaw > 0L) takenRaw else addedSec * 1000L
                if (dateFromMs != null && takenAt > 0L && takenAt < dateFromMs) continue
                if (dateToMs != null && takenAt > 0L && takenAt > dateToMs) continue

                val contentUri = ContentUris.withAppendedId(MediaStore.Images.Media.EXTERNAL_CONTENT_URI, id)
                val gps = if (hasGeoFilter || items.length() < limit) readExifLatLng(context, contentUri) else null
                if (hasGeoFilter) {
                    if (gps == null) continue
                    val distKm = haversineMeters(targetLat, targetLng, gps.first, gps.second) / 1000.0
                    if (distKm > radiusKm) continue
                }

                val obj = JSONObject().apply {
                    put("mediaId", id.toString())
                    put("displayName", displayName)
                    put("bucketName", bucket)
                    put("mimeType", (if (mimeCol >= 0) c.getString(mimeCol) else null) ?: "image/jpeg")
                    put("takenAt", takenAt)
                    put("dateYmd", formatBangkokYmd(takenAt))
                    put("width", if (wCol >= 0) c.getInt(wCol) else 0)
                    put("height", if (hCol >= 0) c.getInt(hCol) else 0)
                    put("sizeBytes", if (szCol >= 0) c.getLong(szCol) else 0L)
                    if (gps != null) {
                        put("lat", gps.first)
                        put("lng", gps.second)
                    }
                    if (includeThumbs) {
                        val b64 = encodeScaledJpegBase64(context, contentUri, thumbMaxPx, 72)
                        if (!b64.isNullOrBlank()) put("thumbnailBase64", b64)
                    }
                }
                items.put(obj)
            }
        }

        return PhoneCmdResult(
            ok = true,
            data = JSONObject().apply {
                put("items", items)
                put("count", items.length())
                put("queryHint", queryFilter)
            }
        )
    }

    private fun getPhotoFull(context: Context, vault: SecureVault, params: JSONObject): PhoneCmdResult {
        if (!vault.allowPhotosAccess) return PhoneCmdResult(ok = false, error = "ปิดสิทธิ์อ่านรูปภาพไว้ในการตั้งค่าแอป", disabledByUser = true)
        if (!hasPhotosPermission(context)) return PhoneCmdResult(ok = false, error = "ยังไม่ได้รับสิทธิ์อ่านรูปภาพ", permissionDenied = true)

        val mediaId = params.optString("mediaId", "").trim().toLongOrNull()
            ?: return PhoneCmdResult(ok = false, error = "mediaId ไม่ถูกต้อง")
        val maxPx = params.optInt("maxPx", 1600).coerceIn(600, 2400)
        val quality = params.optInt("quality", 85).coerceIn(60, 95)

        val contentUri = ContentUris.withAppendedId(MediaStore.Images.Media.EXTERNAL_CONTENT_URI, mediaId)
        val metadata = JSONObject().put("mediaId", mediaId.toString())

        val proj = arrayOf(
            MediaStore.Images.Media.DISPLAY_NAME,
            MediaStore.Images.Media.BUCKET_DISPLAY_NAME,
            MediaStore.Images.Media.DATE_TAKEN,
            MediaStore.Images.Media.DATE_ADDED,
            MediaStore.Images.Media.SIZE
        )
        context.contentResolver.query(contentUri, proj, null, null, null)?.use { c ->
            if (c.moveToFirst()) {
                val bucket = c.getString(1).orEmpty()
                if (vault.photoExcludedBuckets.contains(bucket)) {
                    return PhoneCmdResult(ok = false, error = "โฟลเดอร์ \"$bucket\" ถูกยกเว้นไม่ให้เข้าถึง", disabledByUser = true)
                }
                val takenRaw = c.getLong(2)
                val takenAt = if (takenRaw > 0L) takenRaw else c.getLong(3) * 1000L
                metadata.put("displayName", c.getString(0).orEmpty())
                metadata.put("bucketName", bucket)
                metadata.put("takenAt", takenAt)
                metadata.put("dateYmd", formatBangkokYmd(takenAt))
                metadata.put("sizeBytes", c.getLong(4))
            }
        }
        val gps = readExifLatLng(context, contentUri)
        if (gps != null) {
            metadata.put("lat", gps.first)
            metadata.put("lng", gps.second)
        }

        val b64 = encodeScaledJpegBase64(context, contentUri, maxPx, quality)
            ?: return PhoneCmdResult(ok = false, error = "ไม่สามารถอ่านไฟล์รูปภาพ mediaId=$mediaId ได้")

        return PhoneCmdResult(
            ok = true,
            data = JSONObject().apply {
                put("mediaId", mediaId.toString())
                put("mimeType", "image/jpeg")
                put("base64", b64)
                put("metadata", metadata)
            }
        )
    }

    // Phase 2: Collect metadata + small thumbnails batch for Photo Memory Indexer
    fun collectPhotoIndexBatch(
        context: Context,
        vault: SecureVault,
        pendingIds: List<String> = emptyList(),
        maxMeta: Int = 120,
        maxThumbs: Int = 4
    ): JSONObject {
        val photosArr = JSONArray()
        val thumbsArr = JSONArray()
        if (!vault.phoneBridgeEnabled || !vault.allowPhotosAccess || !hasPhotosPermission(context)) {
            return JSONObject().put("photos", photosArr).put("thumbnails", thumbsArr)
        }
        val excluded = vault.photoExcludedBuckets
        val proj = arrayOf(
            MediaStore.Images.Media._ID,
            MediaStore.Images.Media.DISPLAY_NAME,
            MediaStore.Images.Media.BUCKET_DISPLAY_NAME,
            MediaStore.Images.Media.MIME_TYPE,
            MediaStore.Images.Media.DATE_TAKEN,
            MediaStore.Images.Media.DATE_ADDED,
            MediaStore.Images.Media.WIDTH,
            MediaStore.Images.Media.HEIGHT,
            MediaStore.Images.Media.SIZE
        )
        val pendingSet = pendingIds.toMutableSet()
        context.contentResolver.query(
            MediaStore.Images.Media.EXTERNAL_CONTENT_URI,
            proj,
            null,
            null,
            "${MediaStore.Images.Media.DATE_TAKEN} DESC, ${MediaStore.Images.Media.DATE_ADDED} DESC"
        )?.use { c ->
            val idCol = c.getColumnIndexOrThrow(MediaStore.Images.Media._ID)
            val nameCol = c.getColumnIndexOrThrow(MediaStore.Images.Media.DISPLAY_NAME)
            val bucketCol = c.getColumnIndex(MediaStore.Images.Media.BUCKET_DISPLAY_NAME)
            val mimeCol = c.getColumnIndex(MediaStore.Images.Media.MIME_TYPE)
            val takenCol = c.getColumnIndex(MediaStore.Images.Media.DATE_TAKEN)
            val addedCol = c.getColumnIndex(MediaStore.Images.Media.DATE_ADDED)
            val wCol = c.getColumnIndex(MediaStore.Images.Media.WIDTH)
            val hCol = c.getColumnIndex(MediaStore.Images.Media.HEIGHT)
            val szCol = c.getColumnIndex(MediaStore.Images.Media.SIZE)

            var scanned = 0
            while (c.moveToNext() && photosArr.length() < maxMeta && scanned < 350) {
                scanned++
                val id = c.getLong(idCol)
                val bucket = (if (bucketCol >= 0) c.getString(bucketCol) else null).orEmpty()
                if (excluded.contains(bucket)) continue
                val takenRaw = if (takenCol >= 0) c.getLong(takenCol) else 0L
                val takenAt = if (takenRaw > 0L) takenRaw else (if (addedCol >= 0) c.getLong(addedCol) else 0L) * 1000L
                val uri = ContentUris.withAppendedId(MediaStore.Images.Media.EXTERNAL_CONTENT_URI, id)
                val gps = if (photosArr.length() < 40) readExifLatLng(context, uri) else null

                val metaObj = JSONObject().apply {
                    put("mediaId", id.toString())
                    put("displayName", c.getString(nameCol).orEmpty())
                    put("bucketName", bucket)
                    put("mimeType", (if (mimeCol >= 0) c.getString(mimeCol) else null) ?: "image/jpeg")
                    put("takenAt", takenAt)
                    put("dateYmd", formatBangkokYmd(takenAt))
                    put("width", if (wCol >= 0) c.getInt(wCol) else 0)
                    put("height", if (hCol >= 0) c.getInt(hCol) else 0)
                    put("sizeBytes", if (szCol >= 0) c.getLong(szCol) else 0L)
                    if (gps != null) {
                        put("lat", gps.first)
                        put("lng", gps.second)
                    }
                }
                photosArr.put(metaObj)

                val shouldThumb = thumbsArr.length() < maxThumbs && (
                    pendingSet.contains(id.toString()) || (pendingSet.isEmpty() && photosArr.length() <= maxThumbs)
                )
                if (shouldThumb) {
                    val b64 = encodeScaledJpegBase64(context, uri, 960, 78)
                    if (!b64.isNullOrBlank()) {
                        thumbsArr.put(JSONObject(metaObj.toString()).put("base64", b64))
                    }
                }
            }
        }

        return JSONObject().apply {
            put("deviceId", vault.deviceHostname)
            put("photos", photosArr)
            put("thumbnails", thumbsArr)
        }
    }

    // ── 2. Files & PDFs (Downloads / Documents / MediaStore.Files) ───────────
    private fun searchFiles(context: Context, vault: SecureVault, params: JSONObject): PhoneCmdResult {
        if (!vault.allowFilesAccess) return PhoneCmdResult(ok = false, error = "ปิดสิทธิ์อ่านไฟล์ไว้ในการตั้งค่าแอป", disabledByUser = true)
        val hasAll = hasAllFilesPermission(context)
        val query = params.optString("query", "").trim().lowercase(Locale.ROOT)
        val dateFromMs = params.optLong("dateFromMs", 0L).takeIf { it > 0L }
        val dateToMs = params.optLong("dateToMs", 0L).takeIf { it > 0L }
        val limit = params.optInt("limit", 20).coerceIn(1, 50)
        val extFilter = buildSet {
            val arr = params.optJSONArray("extensions")
            if (arr != null) {
                for (i in 0 until arr.length()) {
                    val e = arr.optString(i).trim().lowercase(Locale.ROOT).removePrefix(".")
                    if (e.isNotBlank()) add(e)
                }
            }
        }

        val collected = mutableListOf<JSONObject>()
        val seenPaths = hashSetOf<String>()

        // Direct filesystem scan of Downloads & Documents if MANAGE_EXTERNAL_STORAGE granted
        if (hasAll) {
            val dirs = listOfNotNull(
                Environment.getExternalStoragePublicDirectory(Environment.DIRECTORY_DOWNLOADS),
                Environment.getExternalStoragePublicDirectory(Environment.DIRECTORY_DOCUMENTS)
            )
            for (dir in dirs) {
                if (!dir.exists() || !dir.isDirectory) continue
                scanDirectoryFiles(dir, 0, query, extFilter, dateFromMs, dateToMs, seenPaths, collected, 120)
            }
        }

        // Also query MediaStore.Files for Documents / Downloads
        runCatching {
            val uri = MediaStore.Files.getContentUri("external")
            val proj = arrayOf(
                MediaStore.Files.FileColumns._ID,
                MediaStore.Files.FileColumns.DISPLAY_NAME,
                MediaStore.Files.FileColumns.MIME_TYPE,
                MediaStore.Files.FileColumns.SIZE,
                MediaStore.Files.FileColumns.DATE_MODIFIED
            )
            context.contentResolver.query(
                uri,
                proj,
                "${MediaStore.Files.FileColumns.SIZE} > 0",
                null,
                "${MediaStore.Files.FileColumns.DATE_MODIFIED} DESC"
            )?.use { c ->
                var scanned = 0
                while (c.moveToNext() && scanned < 400 && collected.size < 120) {
                    scanned++
                    val id = c.getLong(0)
                    val name = c.getString(1).orEmpty()
                    if (name.isBlank()) continue
                    val ext = name.substringAfterLast('.', "").lowercase(Locale.ROOT)
                    if (extFilter.isNotEmpty() && !extFilter.contains(ext)) continue
                    if (extFilter.isEmpty() && !DOC_EXTENSIONS.contains(ext)) continue
                    if (query.isNotBlank() && !name.lowercase(Locale.ROOT).contains(query)) continue
                    val modMs = c.getLong(4) * 1000L
                    if (dateFromMs != null && modMs < dateFromMs) continue
                    if (dateToMs != null && modMs > dateToMs) continue
                    val contentUri = ContentUris.withAppendedId(uri, id).toString()
                    if (seenPaths.contains(name.lowercase(Locale.ROOT))) continue
                    seenPaths.add(name.lowercase(Locale.ROOT))
                    collected.add(JSONObject().apply {
                        put("uriOrPath", contentUri)
                        put("displayName", name)
                        put("mimeType", c.getString(2).orEmpty())
                        put("sizeBytes", c.getLong(3))
                        put("date", modMs)
                        put("dateYmd", formatBangkokYmd(modMs))
                    })
                }
            }
        }

        collected.sortByDescending { it.optLong("date", 0L) }
        val arr = JSONArray()
        collected.take(limit).forEach { arr.put(it) }

        if (arr.length() == 0 && !hasAll) {
            return PhoneCmdResult(
                ok = true,
                data = JSONObject().apply {
                    put("items", arr)
                    put("note", "หากต้องการค้นหาไฟล์ PDF/เอกสารทั้งหมดใน Downloads และ Documents กรุณาเปิดสิทธิ์ 'เข้าถึงไฟล์ทั้งหมด' ในหน้าตั้งค่าแอปครับ")
                }
            )
        }
        return PhoneCmdResult(ok = true, data = JSONObject().put("items", arr).put("count", arr.length()))
    }

    private fun scanDirectoryFiles(
        dir: File,
        depth: Int,
        query: String,
        extFilter: Set<String>,
        dateFromMs: Long?,
        dateToMs: Long?,
        seenNames: MutableSet<String>,
        out: MutableList<JSONObject>,
        maxItems: Int
    ) {
        if (depth > 3 || out.size >= maxItems) return
        val children = dir.listFiles() ?: return
        for (f in children) {
            if (out.size >= maxItems) break
            if (f.name.startsWith(".")) continue
            if (f.isDirectory) {
                scanDirectoryFiles(f, depth + 1, query, extFilter, dateFromMs, dateToMs, seenNames, out, maxItems)
            } else if (f.isFile && f.length() > 0L) {
                val ext = f.extension.lowercase(Locale.ROOT)
                if (extFilter.isNotEmpty() && !extFilter.contains(ext)) continue
                if (extFilter.isEmpty() && !DOC_EXTENSIONS.contains(ext)) continue
                if (query.isNotBlank() && !f.name.lowercase(Locale.ROOT).contains(query)) continue
                val modMs = f.lastModified()
                if (dateFromMs != null && modMs < dateFromMs) continue
                if (dateToMs != null && modMs > dateToMs) continue
                seenNames.add(f.name.lowercase(Locale.ROOT))
                out.add(JSONObject().apply {
                    put("uriOrPath", f.absolutePath)
                    put("path", f.absolutePath)
                    put("displayName", f.name)
                    put("mimeType", guessMimeByExt(ext))
                    put("sizeBytes", f.length())
                    put("date", modMs)
                    put("dateYmd", formatBangkokYmd(modMs))
                })
            }
        }
    }

    private fun readFileContent(context: Context, vault: SecureVault, params: JSONObject): PhoneCmdResult {
        if (!vault.allowFilesAccess) return PhoneCmdResult(ok = false, error = "ปิดสิทธิ์อ่านไฟล์ไว้ในการตั้งค่าแอป", disabledByUser = true)
        val target = params.optString("uriOrPath", "").trim()
        if (target.isBlank()) return PhoneCmdResult(ok = false, error = "กรุณาระบุ uriOrPath")
        val maxBytes = params.optInt("maxBytes", 5 * 1024 * 1024).coerceIn(64 * 1024, 8 * 1024 * 1024)

        val bytes: ByteArray
        val displayName: String
        val mimeType: String

        if (target.startsWith("content://")) {
            val uri = Uri.parse(target)
            displayName = target.substringAfterLast('/')
            mimeType = context.contentResolver.getType(uri) ?: "application/octet-stream"
            bytes = context.contentResolver.openInputStream(uri)?.use { readBounded(it, maxBytes) }
                ?: return PhoneCmdResult(ok = false, error = "เปิดไฟล์ไม่สำเร็จ")
        } else {
            if (!hasAllFilesPermission(context)) {
                return PhoneCmdResult(ok = false, error = "กรุณาเปิดสิทธิ์เข้าถึงไฟล์ทั้งหมด (All Files Access) ในตั้งค่าแอปก่อนครับ", permissionDenied = true)
            }
            val file = File(target).canonicalFile
            val extRoot = Environment.getExternalStorageDirectory().canonicalFile
            val allowed = file.path == extRoot.path || file.path.startsWith(extRoot.path + File.separator)
            if (!allowed) return PhoneCmdResult(ok = false, error = "ไม่อนุญาตให้อ่านไฟล์นอกพื้นที่จัดเก็บภายนอก")
            if (!file.exists() || !file.isFile) return PhoneCmdResult(ok = false, error = "ไม่พบไฟล์ $target")
            if (file.length() > maxBytes) return PhoneCmdResult(ok = false, error = "ไฟล์ใหญ่เกิน ${maxBytes / (1024 * 1024)} MB")
            displayName = file.name
            mimeType = guessMimeByExt(file.extension.lowercase(Locale.ROOT))
            bytes = file.readBytes()
        }

        val ext = displayName.substringAfterLast('.', "").lowercase(Locale.ROOT)
        val obj = JSONObject().apply {
            put("displayName", displayName)
            put("mimeType", mimeType)
            put("sizeBytes", bytes.size)
            if (TEXT_EXTENSIONS.contains(ext) || mimeType.startsWith("text/")) {
                put("textContent", String(bytes, Charsets.UTF_8).take(24000))
            } else {
                put("base64", Base64.encodeToString(bytes, Base64.NO_WRAP))
            }
        }
        return PhoneCmdResult(ok = true, data = obj)
    }

    // ── 3. SMS ───────────────────────────────────────────────────────────────
    private fun searchSms(context: Context, vault: SecureVault, params: JSONObject): PhoneCmdResult {
        if (!vault.allowSmsAccess) return PhoneCmdResult(ok = false, error = "ปิดสิทธิ์อ่าน SMS ไว้ในการตั้งค่าแอป", disabledByUser = true)
        if (!hasSmsPermission(context)) return PhoneCmdResult(ok = false, error = "กรุณาอนุญาตสิทธิ์อ่าน SMS ในตั้งค่าแอปก่อนครับ", permissionDenied = true)

        val query = params.optString("query", "").trim().lowercase(Locale.ROOT)
        val addressFilter = params.optString("address", "").trim().lowercase(Locale.ROOT)
        val dateFromMs = params.optLong("dateFromMs", 0L).takeIf { it > 0L }
        val dateToMs = params.optLong("dateToMs", 0L).takeIf { it > 0L }
        val limit = params.optInt("limit", 20).coerceIn(1, 50)

        val proj = arrayOf(
            Telephony.Sms._ID,
            Telephony.Sms.ADDRESS,
            Telephony.Sms.BODY,
            Telephony.Sms.DATE,
            Telephony.Sms.TYPE
        )
        val items = JSONArray()
        context.contentResolver.query(
            Telephony.Sms.CONTENT_URI,
            proj,
            null,
            null,
            "${Telephony.Sms.DATE} DESC"
        )?.use { c ->
            var scanned = 0
            while (c.moveToNext() && items.length() < limit && scanned < 600) {
                scanned++
                val addr = c.getString(1).orEmpty()
                val body = c.getString(2).orEmpty()
                val dateMs = c.getLong(3)
                val typeInt = c.getInt(4)
                if (dateFromMs != null && dateMs < dateFromMs) continue
                if (dateToMs != null && dateMs > dateToMs) continue
                if (addressFilter.isNotBlank() && !addr.lowercase(Locale.ROOT).contains(addressFilter)) continue
                if (query.isNotBlank() && !body.lowercase(Locale.ROOT).contains(query) && !addr.lowercase(Locale.ROOT).contains(query)) continue

                items.put(JSONObject().apply {
                    put("id", c.getLong(0).toString())
                    put("address", addr)
                    put("body", body.take(600))
                    put("date", dateMs)
                    put("dateYmd", formatBangkokYmd(dateMs))
                    put("type", if (typeInt == Telephony.Sms.MESSAGE_TYPE_SENT) "sent" else "inbox")
                })
            }
        }
        return PhoneCmdResult(ok = true, data = JSONObject().put("items", items).put("count", items.length()))
    }

    // ── 4. Contacts ──────────────────────────────────────────────────────────
    private fun searchContacts(context: Context, vault: SecureVault, params: JSONObject): PhoneCmdResult {
        if (!vault.allowContactsAccess) return PhoneCmdResult(ok = false, error = "ปิดสิทธิ์อ่านรายชื่อไว้ในการตั้งค่าแอป", disabledByUser = true)
        if (!hasContactsPermission(context)) return PhoneCmdResult(ok = false, error = "กรุณาอนุญาตสิทธิ์อ่านรายชื่อในตั้งค่าแอปก่อนครับ", permissionDenied = true)

        val query = params.optString("query", "").trim().lowercase(Locale.ROOT)
        val limit = params.optInt("limit", 20).coerceIn(1, 50)
        val map = linkedMapOf<String, MutableSet<String>>()

        val proj = arrayOf(
            ContactsContract.CommonDataKinds.Phone.DISPLAY_NAME,
            ContactsContract.CommonDataKinds.Phone.NUMBER
        )
        context.contentResolver.query(
            ContactsContract.CommonDataKinds.Phone.CONTENT_URI,
            proj,
            null,
            null,
            "${ContactsContract.CommonDataKinds.Phone.DISPLAY_NAME} ASC"
        )?.use { c ->
            while (c.moveToNext()) {
                val name = c.getString(0).orEmpty().trim()
                val num = c.getString(1).orEmpty().trim()
                if (name.isBlank() && num.isBlank()) continue
                val cleanNum = num.replace(Regex("[\\s-]"), "")
                if (query.isNotBlank() && !name.lowercase(Locale.ROOT).contains(query) && !cleanNum.contains(query.replace(Regex("[\\s-]"), ""))) {
                    continue
                }
                val key = name.ifBlank { num }
                val set = map.getOrPut(key) { linkedSetOf() }
                if (num.isNotBlank()) set.add(num)
                if (map.size >= limit) break
            }
        }

        val items = JSONArray()
        for ((name, phones) in map) {
            items.put(JSONObject().apply {
                put("name", name)
                put("phones", JSONArray(phones.toList()))
            })
        }
        return PhoneCmdResult(ok = true, data = JSONObject().put("items", items).put("count", items.length()))
    }

    // ── 5. Call Log ──────────────────────────────────────────────────────────
    private fun searchCallLog(context: Context, vault: SecureVault, params: JSONObject): PhoneCmdResult {
        if (!vault.allowCallLogAccess) return PhoneCmdResult(ok = false, error = "ปิดสิทธิ์อ่านประวัติสายไว้ในการตั้งค่าแอป", disabledByUser = true)
        if (!hasCallLogPermission(context)) return PhoneCmdResult(ok = false, error = "กรุณาอนุญาตสิทธิ์อ่านประวัติการโทรในตั้งค่าแอปก่อนครับ", permissionDenied = true)

        val query = params.optString("query", "").trim().lowercase(Locale.ROOT)
        val typeFilter = params.optString("type", "").trim().lowercase(Locale.ROOT)
        val dateFromMs = params.optLong("dateFromMs", 0L).takeIf { it > 0L }
        val dateToMs = params.optLong("dateToMs", 0L).takeIf { it > 0L }
        val limit = params.optInt("limit", 20).coerceIn(1, 50)

        val proj = arrayOf(
            CallLog.Calls.CACHED_NAME,
            CallLog.Calls.NUMBER,
            CallLog.Calls.TYPE,
            CallLog.Calls.DATE,
            CallLog.Calls.DURATION
        )
        val items = JSONArray()
        context.contentResolver.query(
            CallLog.Calls.CONTENT_URI,
            proj,
            null,
            null,
            "${CallLog.Calls.DATE} DESC"
        )?.use { c ->
            var scanned = 0
            while (c.moveToNext() && items.length() < limit && scanned < 400) {
                scanned++
                val name = c.getString(0).orEmpty()
                val num = c.getString(1).orEmpty()
                val typeStr = when (c.getInt(2)) {
                    CallLog.Calls.INCOMING_TYPE -> "incoming"
                    CallLog.Calls.OUTGOING_TYPE -> "outgoing"
                    CallLog.Calls.MISSED_TYPE -> "missed"
                    CallLog.Calls.REJECTED_TYPE -> "rejected"
                    else -> "other"
                }
                val dateMs = c.getLong(3)
                val durSec = c.getLong(4)
                if (dateFromMs != null && dateMs < dateFromMs) continue
                if (dateToMs != null && dateMs > dateToMs) continue
                if (typeFilter.isNotBlank() && typeStr != typeFilter) continue
                if (query.isNotBlank() && !name.lowercase(Locale.ROOT).contains(query) && !num.contains(query)) continue

                items.put(JSONObject().apply {
                    put("name", name)
                    put("number", num)
                    put("type", typeStr)
                    put("date", dateMs)
                    put("dateYmd", formatBangkokYmd(dateMs))
                    put("durationSec", durSec)
                })
            }
        }
        return PhoneCmdResult(ok = true, data = JSONObject().put("items", items).put("count", items.length()))
    }

    // ── 6. Calendar ──────────────────────────────────────────────────────────
    // Live battery/charging diagnostics on demand
    private suspend fun batteryDiag(context: Context, params: JSONObject): PhoneCmdResult {
        val seconds = params.optInt("seconds", 20).coerceIn(2, 90)
        val intervalMs = 2000L
        val summary = ChargeDiagnostics.sample(
            context,
            (seconds * 1000L / intervalMs).toInt().coerceAtLeast(1),
            intervalMs
        )
        val data = JSONObject().apply {
            put("live", summary)
            put("now", ChargeDiagnostics.snapshot(context).json)
            put("plug", ChargeDiagnostics.plugStats())
            put("os", ChargeDiagnostics.osInfo())
            ChargeDiagnostics.lastSessionJson()?.let { put("lastPlugSession", it) }
            if (params.optBoolean("sysfs", true)) put("sysfs", ChargeDiagnostics.readSysfs())
        }
        return PhoneCmdResult(ok = true, data = data)
    }

    private suspend fun locationNow(context: Context): PhoneCmdResult {
        val ctx = context.applicationContext
        if (!TelemetryCollector.hasLocationPermission(ctx)) {
            return PhoneCmdResult(ok = false, error = "กรุณาอนุญาตสิทธิ์ตำแหน่งในตั้งค่าแอปก่อนครับ", permissionDenied = true)
        }
        val loc = TelemetryCollector.getBestLocation(ctx, allowCachedMaxAgeMs = 0L)
            ?: return PhoneCmdResult(ok = false, error = "ยังหาพิกัดไม่ได้ (GPS/ตำแหน่งในเครื่องอาจปิดอยู่)")
        val data = JSONObject().apply {
            put("lat", loc.latitude)
            put("lng", loc.longitude)
            put("accuracyM", loc.accuracy.toDouble())
            put("provider", loc.provider.orEmpty())
            put("fixTimeMs", loc.time)
            put("ageSec", ((System.currentTimeMillis() - loc.time) / 1000L).coerceAtLeast(0L))
            if (loc.hasAltitude()) put("altitudeM", loc.altitude)
            if (loc.hasSpeed()) put("speedMps", loc.speed.toDouble())
        }
        return PhoneCmdResult(ok = true, data = data)
    }

    private fun searchCalendar(context: Context, vault: SecureVault, params: JSONObject): PhoneCmdResult {
        if (!vault.allowCalendarAccess) return PhoneCmdResult(ok = false, error = "ปิดสิทธิ์อ่านปฏิทินไว้ในการตั้งค่าแอป", disabledByUser = true)
        if (!hasCalendarPermission(context)) return PhoneCmdResult(ok = false, error = "กรุณาอนุญาตสิทธิ์อ่านปฏิทินในตั้งค่าแอปก่อนครับ", permissionDenied = true)

        val query = params.optString("query", "").trim().lowercase(Locale.ROOT)
        val now = System.currentTimeMillis()
        val dateFromMs = params.optLong("dateFromMs", 0L).takeIf { it > 0L } ?: (now - 14L * 86400_000L)
        val dateToMs = params.optLong("dateToMs", 0L).takeIf { it > 0L } ?: (now + 60L * 86400_000L)
        val limit = params.optInt("limit", 20).coerceIn(1, 50)

        val proj = arrayOf(
            CalendarContract.Events._ID,
            CalendarContract.Events.TITLE,
            CalendarContract.Events.DESCRIPTION,
            CalendarContract.Events.EVENT_LOCATION,
            CalendarContract.Events.DTSTART,
            CalendarContract.Events.DTEND
        )
        val items = JSONArray()
        context.contentResolver.query(
            CalendarContract.Events.CONTENT_URI,
            proj,
            "${CalendarContract.Events.DTSTART} >= ? AND ${CalendarContract.Events.DTSTART} <= ?",
            arrayOf(dateFromMs.toString(), dateToMs.toString()),
            "${CalendarContract.Events.DTSTART} ASC"
        )?.use { c ->
            while (c.moveToNext() && items.length() < limit) {
                val title = c.getString(1).orEmpty()
                val desc = c.getString(2).orEmpty()
                val loc = c.getString(3).orEmpty()
                val startMs = c.getLong(4)
                val endMs = c.getLong(5)
                if (query.isNotBlank() &&
                    !title.lowercase(Locale.ROOT).contains(query) &&
                    !desc.lowercase(Locale.ROOT).contains(query) &&
                    !loc.lowercase(Locale.ROOT).contains(query)
                ) continue

                items.put(JSONObject().apply {
                    put("id", c.getLong(0).toString())
                    put("title", title)
                    put("description", desc.take(300))
                    put("location", loc)
                    put("startAt", startMs)
                    put("endAt", endMs)
                    put("dateYmd", formatBangkokYmd(startMs))
                })
            }
        }
        return PhoneCmdResult(ok = true, data = JSONObject().put("items", items).put("count", items.length()))
    }

    // ── Image / EXIF / Helper utilities ──────────────────────────────────────
    private fun readExifLatLng(context: Context, uri: Uri): Pair<Double, Double>? {
        return runCatching {
            val targetUri = if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.Q && hasMediaLocationPermission(context)) {
                MediaStore.setRequireOriginal(uri)
            } else {
                uri
            }
            context.contentResolver.openInputStream(targetUri)?.use { stream ->
                val exif = ExifInterface(stream)
                val latLong = exif.latLong
                if (latLong != null && latLong.size == 2 && (latLong[0] != 0.0 || latLong[1] != 0.0)) {
                    latLong[0] to latLong[1]
                } else {
                    null
                }
            }
        }.getOrNull()
    }

    private fun encodeScaledJpegBase64(context: Context, uri: Uri, maxDim: Int, quality: Int): String? {
        return runCatching {
            val bounds = BitmapFactory.Options().apply { inJustDecodeBounds = true }
            context.contentResolver.openInputStream(uri)?.use { BitmapFactory.decodeStream(it, null, bounds) }
            val origW = bounds.outWidth
            val origH = bounds.outHeight
            if (origW <= 0 || origH <= 0) return null

            var sample = 1
            while ((origW / (sample * 2)) >= maxDim || (origH / (sample * 2)) >= maxDim) {
                sample *= 2
            }
            val decodeOpts = BitmapFactory.Options().apply {
                inSampleSize = sample
                inPreferredConfig = Bitmap.Config.RGB_565
            }
            val decoded = context.contentResolver.openInputStream(uri)?.use { BitmapFactory.decodeStream(it, null, decodeOpts) }
                ?: return null

            val maxSide = max(decoded.width, decoded.height)
            val scaledBmp = if (maxSide > maxDim) {
                val scale = maxDim.toFloat() / maxSide.toFloat()
                val nw = max(1, (decoded.width * scale).toInt())
                val nh = max(1, (decoded.height * scale).toInt())
                Bitmap.createScaledBitmap(decoded, nw, nh, true).also {
                    if (it !== decoded) decoded.recycle()
                }
            } else {
                decoded
            }

            // Apply EXIF rotation so portrait camera photos are upright for AI Vision & OCR
            val orientation = runCatching {
                context.contentResolver.openInputStream(uri)?.use {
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
                ExifInterface.ORIENTATION_TRANSPOSE -> { matrix.postRotate(90f); matrix.postScale(-1f, 1f) }
                ExifInterface.ORIENTATION_TRANSVERSE -> { matrix.postRotate(270f); matrix.postScale(-1f, 1f) }
            }
            val finalBmp = if (!matrix.isIdentity) {
                Bitmap.createBitmap(scaledBmp, 0, 0, scaledBmp.width, scaledBmp.height, matrix, true).also {
                    if (it !== scaledBmp) scaledBmp.recycle()
                }
            } else {
                scaledBmp
            }

            val baos = ByteArrayOutputStream()
            finalBmp.compress(Bitmap.CompressFormat.JPEG, quality, baos)
            finalBmp.recycle()
            Base64.encodeToString(baos.toByteArray(), Base64.NO_WRAP)
        }.getOrNull()
    }

    private fun readBounded(stream: java.io.InputStream, maxBytes: Int): ByteArray {
        val baos = ByteArrayOutputStream()
        val buf = ByteArray(16384)
        var total = 0
        while (true) {
            val n = stream.read(buf)
            if (n <= 0) break
            val take = min(n, maxBytes - total)
            if (take > 0) {
                baos.write(buf, 0, take)
                total += take
            }
            if (total >= maxBytes) break
        }
        return baos.toByteArray()
    }

    private fun guessMimeByExt(ext: String): String = when (ext) {
        "pdf" -> "application/pdf"
        "txt", "log", "md" -> "text/plain"
        "csv" -> "text/csv"
        "json" -> "application/json"
        "jpg", "jpeg" -> "image/jpeg"
        "png" -> "image/png"
        "docx" -> "application/vnd.openxmlformats-officedocument.wordprocessingml.document"
        "xlsx" -> "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet"
        else -> "application/octet-stream"
    }

    private fun formatBangkokYmd(tsMs: Long): String {
        if (tsMs <= 0L) return ""
        val sdf = SimpleDateFormat("yyyy-MM-dd", Locale.US).apply {
            timeZone = TimeZone.getTimeZone("Asia/Bangkok")
        }
        return sdf.format(Date(tsMs))
    }

    private fun haversineMeters(lat1: Double, lon1: Double, lat2: Double, lon2: Double): Double {
        val r = 6371000.0
        val dLat = Math.toRadians(lat2 - lat1)
        val dLon = Math.toRadians(lon2 - lon1)
        val a = sin(dLat / 2) * sin(dLat / 2) +
            cos(Math.toRadians(lat1)) * cos(Math.toRadians(lat2)) *
            sin(dLon / 2) * sin(dLon / 2)
        return 2 * r * asin(sqrt(a.coerceIn(0.0, 1.0)))
    }
}
