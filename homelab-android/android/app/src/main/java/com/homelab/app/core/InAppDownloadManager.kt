package com.homelab.app.core

import android.content.ContentValues
import android.content.Context
import android.content.Intent
import android.net.Uri
import android.os.Build
import android.os.Environment
import android.os.SystemClock
import android.provider.MediaStore
import android.provider.Settings
import android.webkit.CookieManager
import android.webkit.URLUtil
import android.widget.Toast
import androidx.core.content.FileProvider
import com.homelab.app.BuildConfig
import kotlinx.coroutines.CancellationException
import kotlinx.coroutines.CoroutineScope
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.Job
import kotlinx.coroutines.SupervisorJob
import kotlinx.coroutines.flow.MutableStateFlow
import kotlinx.coroutines.flow.StateFlow
import kotlinx.coroutines.flow.asStateFlow
import kotlinx.coroutines.launch
import kotlinx.coroutines.withContext
import okhttp3.Call
import okhttp3.OkHttpClient
import okhttp3.Request
import okhttp3.Response
import org.json.JSONObject
import java.io.File
import java.io.FileOutputStream
import java.util.Locale
import java.util.concurrent.TimeUnit

enum class DownloadStatus {
    IDLE,
    DOWNLOADING,
    COMPLETED,
    NEEDS_INSTALL_PERMISSION,
    FAILED
}

data class DownloadUiState(
    val status: DownloadStatus = DownloadStatus.IDLE,
    val fileName: String = "",
    val bytesRead: Long = 0L,
    val totalBytes: Long = -1L,
    val percent: Int = 0,
    val isApk: Boolean = false,
    val apkFilePath: String = "",
    val message: String = ""
)

data class AppUpdateState(
    val checking: Boolean = false,
    val currentVersion: String = BuildConfig.VERSION_NAME,
    val latestVersion: String? = null,
    val fileName: String? = null,
    val downloadPath: String? = null,
    val sizeBytes: Long = 0L,
    val hasUpdate: Boolean = false,
    val error: String? = null
)

object InAppDownloadManager {

    private val scope = CoroutineScope(SupervisorJob() + Dispatchers.IO)

    private val downloadClient: OkHttpClient = OkHttpClient.Builder()
        .connectTimeout(25, TimeUnit.SECONDS)
        .readTimeout(120, TimeUnit.SECONDS)
        .writeTimeout(60, TimeUnit.SECONDS)
        .callTimeout(10, TimeUnit.MINUTES)
        .followRedirects(false)
        .followSslRedirects(false)
        .build()

    private val apiClient: OkHttpClient = OkHttpClient.Builder()
        .connectTimeout(10, TimeUnit.SECONDS)
        .readTimeout(15, TimeUnit.SECONDS)
        .followRedirects(false)
        .build()

    private val _downloadState = MutableStateFlow(DownloadUiState())
    val downloadState: StateFlow<DownloadUiState> = _downloadState.asStateFlow()

    private val _updateState = MutableStateFlow(AppUpdateState())
    val updateState: StateFlow<AppUpdateState> = _updateState.asStateFlow()

    @Volatile
    private var activeJob: Job? = null

    @Volatile
    private var activeCall: Call? = null

    @Volatile
    private var downloadCancelled = false

    fun normalizeDownloadUrl(rawUrl: String, localBaseUrl: String): String? {
        val clean = rawUrl.trim()
        if (clean.isBlank()) return null
        if (clean.startsWith("blob:", ignoreCase = true) || clean.startsWith("data:", ignoreCase = true)) {
            return null
        }
        val cleanBase = localBaseUrl.trimEnd('/')
        if (clean.startsWith("/")) {
            return if (cleanBase.isNotBlank()) "$cleanBase$clean" else null
        }
        val uri = runCatching { Uri.parse(clean) }.getOrNull() ?: return null
        val scheme = uri.scheme.orEmpty().lowercase(Locale.ROOT)
        if (scheme != "http" && scheme != "https") return null

        val host = uri.host.orEmpty().lowercase(Locale.ROOT)
        if (host.endsWith(".ts.net") &&
            (cleanBase.startsWith("http://127.0.0.1") || cleanBase.startsWith("http://localhost"))
        ) {
            return buildString {
                append(cleanBase)
                append(uri.encodedPath.orEmpty().ifBlank { "/" })
                if (!uri.encodedQuery.isNullOrBlank()) {
                    append("?").append(uri.encodedQuery)
                }
            }
        }
        return clean
    }

    fun isHomelabDownloadUrl(uri: Uri): Boolean {
        val host = uri.host.orEmpty().lowercase(Locale.ROOT)
        val isLocalOrTailnet = host == "127.0.0.1" || host == "localhost" || host.endsWith(".ts.net")
        if (!isLocalOrTailnet) return false
        val path = uri.path.orEmpty().lowercase(Locale.ROOT)
        if (path.endsWith(".apk")) return true
        if (path.startsWith("/downloads/")) return true
        if (path == "/api/gemini/local-file" && uri.getQueryParameter("download") == "1") return true
        return false
    }

    fun startDownload(
        context: Context,
        localBaseUrl: String,
        vault: SecureVault,
        rawUrl: String,
        suggestedFileName: String? = null,
        mimeType: String? = null
    ) {
        val appCtx = context.applicationContext
        val cleanBase = localBaseUrl.trimEnd('/')
        val targetUrl = normalizeDownloadUrl(rawUrl, cleanBase)
        if (targetUrl == null) {
            val msg = "ไม่รองรับลิงก์ดาวน์โหลดรูปแบบนี้ กรุณารีเฟรชหน้าแชทแล้วลองใหม่ขอรับ"
            _downloadState.value = DownloadUiState(
                status = DownloadStatus.FAILED,
                fileName = suggestedFileName.orEmpty(),
                message = msg
            )
            runOnMain(appCtx) { Toast.makeText(appCtx, msg, Toast.LENGTH_LONG).show() }
            return
        }

        cancelDownload(appCtx, silent = true)
        downloadCancelled = false

        val initialName = resolveFileName(suggestedFileName, targetUrl, null, mimeType)
        val initialIsApk = isApkFile(initialName, targetUrl, mimeType)

        _downloadState.value = DownloadUiState(
            status = DownloadStatus.DOWNLOADING,
            fileName = initialName,
            bytesRead = 0L,
            totalBytes = -1L,
            percent = 0,
            isApk = initialIsApk,
            message = "กำลังเชื่อมต่อท่อ Tailscale ในแอป..."
        )
        NotificationHelper.showDownloadProgress(
            context = appCtx,
            fileName = initialName,
            percent = 0,
            detail = "กำลังเริ่มดาวน์โหลดผ่านท่อ Tailscale ในตัว...",
            indeterminate = true
        )

        activeJob = scope.launch {
            try {
                val resp = fetchWithAutoReauth(targetUrl, cleanBase, vault, initialIsApk)
                resp.use { response ->
                    val contentDisposition = response.header("Content-Disposition")
                    val respContentType = response.header("Content-Type") ?: mimeType
                    val finalFileName = resolveFileName(suggestedFileName, targetUrl, contentDisposition, respContentType)
                    val isApk = isApkFile(finalFileName, targetUrl, respContentType)

                    if (isApk && respContentType.orEmpty().contains("text/html", ignoreCase = true)) {
                        throw IllegalStateException("ได้รับหน้าเว็บแทนไฟล์ APK กรุณาล็อกอินใหม่")
                    }

                    val body = response.body ?: throw IllegalStateException("ไม่พบข้อมูลไฟล์จากเซิร์ฟเวอร์")
                    val totalBytes = body.contentLength()

                    _downloadState.value = DownloadUiState(
                        status = DownloadStatus.DOWNLOADING,
                        fileName = finalFileName,
                        bytesRead = 0L,
                        totalBytes = totalBytes,
                        percent = 0,
                        isApk = isApk,
                        message = if (totalBytes > 0) "กำลังดาวน์โหลด (0 / ${formatBytes(totalBytes)})" else "กำลังดาวน์โหลด..."
                    )

                    if (isApk) {
                        val apkFile = streamApkToCache(appCtx, body.byteStream(), finalFileName, totalBytes)
                        handleApkDownloaded(appCtx, apkFile, finalFileName, totalBytes)
                    } else {
                        streamToPublicDownloads(
                            appCtx = appCtx,
                            input = body.byteStream(),
                            fileName = finalFileName,
                            mimeType = respContentType?.substringBefore(';')?.trim()?.ifBlank { null },
                            totalBytes = totalBytes
                        )
                        val doneMsg = "บันทึกแล้วใน Downloads/$finalFileName"
                        _downloadState.value = DownloadUiState(
                            status = DownloadStatus.COMPLETED,
                            fileName = finalFileName,
                            bytesRead = if (totalBytes > 0) totalBytes else _downloadState.value.bytesRead,
                            totalBytes = totalBytes,
                            percent = 100,
                            isApk = false,
                            message = doneMsg
                        )
                        NotificationHelper.showDownloadFinished(
                            context = appCtx,
                            title = "ดาวน์โหลดเสร็จสิ้น",
                            body = doneMsg
                        )
                        runOnMain(appCtx) {
                            Toast.makeText(appCtx, "✅ $doneMsg", Toast.LENGTH_LONG).show()
                        }
                    }
                }
            } catch (_: CancellationException) {
                NotificationHelper.cancelDownloadNotification(appCtx)
                _downloadState.value = DownloadUiState(status = DownloadStatus.IDLE)
            } catch (t: Throwable) {
                if (downloadCancelled) {
                    NotificationHelper.cancelDownloadNotification(appCtx)
                    _downloadState.value = DownloadUiState(status = DownloadStatus.IDLE)
                    return@launch
                }
                val errMsg = t.message?.take(140) ?: t.javaClass.simpleName
                _downloadState.value = _downloadState.value.copy(
                    status = DownloadStatus.FAILED,
                    message = "ดาวน์โหลดไม่สำเร็จ: $errMsg"
                )
                NotificationHelper.showDownloadFinished(
                    context = appCtx,
                    title = "ดาวน์โหลดไม่สำเร็จ",
                    body = errMsg
                )
                runOnMain(appCtx) {
                    Toast.makeText(appCtx, "ดาวน์โหลดไม่สำเร็จ: $errMsg", Toast.LENGTH_LONG).show()
                }
            } finally {
                activeCall = null
            }
        }
    }

    fun cancelDownload(context: Context, silent: Boolean = false) {
        downloadCancelled = true
        runCatching { activeCall?.cancel() }
        activeCall = null
        activeJob?.cancel()
        activeJob = null
        NotificationHelper.cancelDownloadNotification(context.applicationContext)
        _downloadState.value = DownloadUiState(status = DownloadStatus.IDLE)
        if (!silent) {
            runOnMain(context.applicationContext) {
                Toast.makeText(context.applicationContext, "ยกเลิกการดาวน์โหลดแล้ว", Toast.LENGTH_SHORT).show()
            }
        }
    }

    fun dismissBanner() {
        if (_downloadState.value.status != DownloadStatus.DOWNLOADING) {
            _downloadState.value = DownloadUiState(status = DownloadStatus.IDLE)
        }
    }

    fun canInstallPackages(context: Context): Boolean {
        return if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
            runCatching { context.packageManager.canRequestPackageInstalls() }.getOrDefault(false)
        } else {
            true
        }
    }

    fun installDownloadedApk(context: Context) {
        val state = _downloadState.value
        val path = state.apkFilePath
        if (path.isBlank()) return
        val file = File(path)
        if (!file.exists()) {
            Toast.makeText(context, "ไม่พบไฟล์ APK กรุณาดาวน์โหลดใหม่ขอรับ", Toast.LENGTH_SHORT).show()
            return
        }
        if (!canInstallPackages(context)) {
            _downloadState.value = state.copy(
                status = DownloadStatus.NEEDS_INSTALL_PERMISSION,
                message = "เปิดสิทธิ์ 'ติดตั้งแอปที่ไม่รู้จัก' ให้ Homelab แล้วกลับมาหน้านี้"
            )
            openUnknownSourcesSettings(context)
            return
        }
        _downloadState.value = state.copy(
            status = DownloadStatus.COMPLETED,
            message = "กำลังเปิดหน้าติดตั้ง ${file.name}..."
        )
        launchApkInstaller(context, file)
    }

    fun resumePendingApkInstallIfAllowed(context: Context) {
        val state = _downloadState.value
        if (state.status != DownloadStatus.NEEDS_INSTALL_PERMISSION) return
        if (state.apkFilePath.isBlank()) return
        val file = File(state.apkFilePath)
        if (!file.exists()) return
        if (canInstallPackages(context)) {
            _downloadState.value = state.copy(
                status = DownloadStatus.COMPLETED,
                message = "ได้รับสิทธิ์แล้ว กำลังเปิดหน้าติดตั้ง ${file.name}..."
            )
            launchApkInstaller(context, file)
        }
    }

    fun checkForAppUpdate(
        localBaseUrl: String,
        vault: SecureVault,
        onResult: ((AppUpdateState) -> Unit)? = null
    ) {
        val cleanBase = localBaseUrl.trimEnd('/')
        if (cleanBase.isBlank()) return

        _updateState.value = _updateState.value.copy(checking = true, error = null)
        scope.launch {
            val result = try {
                val url = "$cleanBase/api/mobile/app-update"
                val jsonText = fetchJsonWithAutoReauth(url, cleanBase, vault)
                val obj = JSONObject(jsonText)
                val latest = obj.optString("latestVersion").trim().ifBlank { null }
                val fileName = obj.optString("fileName").trim().ifBlank { null }
                val dlPath = obj.optString("downloadPath").trim().ifBlank { null }
                val sizeBytes = obj.optLong("sizeBytes", 0L)
                val hasUpdate = latest != null && compareSemver(latest, BuildConfig.VERSION_NAME) > 0
                AppUpdateState(
                    checking = false,
                    currentVersion = BuildConfig.VERSION_NAME,
                    latestVersion = latest,
                    fileName = fileName,
                    downloadPath = dlPath,
                    sizeBytes = sizeBytes,
                    hasUpdate = hasUpdate,
                    error = null
                )
            } catch (t: Throwable) {
                _updateState.value.copy(
                    checking = false,
                    error = t.message ?: "ตรวจอัปเดตไม่สำเร็จ"
                )
            }
            _updateState.value = result
            if (onResult != null) {
                withContext(Dispatchers.Main) { onResult(result) }
            }
        }
    }

    private suspend fun fetchWithAutoReauth(
        targetUrl: String,
        cleanBase: String,
        vault: SecureVault,
        isApk: Boolean
    ): Response {
        var attempt = 0
        while (true) {
            val cm = CookieManager.getInstance()
            val cookie = cm.getCookie(targetUrl).orEmpty().ifBlank {
                if (cleanBase.isNotBlank()) cm.getCookie(cleanBase).orEmpty() else ""
            }
            val reqBuilder = Request.Builder()
                .url(targetUrl)
                .header("User-Agent", "HomelabAndroid/${BuildConfig.VERSION_NAME}")
            if (cookie.isNotBlank()) {
                reqBuilder.header("Cookie", cookie)
            }
            val call = downloadClient.newCall(reqBuilder.build())
            activeCall = call
            val resp = call.execute()

            val ct = resp.header("Content-Type").orEmpty()
            val needsAuth = resp.code in 300..399 ||
                resp.code == 401 ||
                resp.code == 403 ||
                (isApk && resp.isSuccessful && ct.contains("text/html", ignoreCase = true))

            if (needsAuth && attempt == 0 && cleanBase.isNotBlank()) {
                resp.close()
                attempt++
                val authRes = AutoAuthClient.ensureSession(cleanBase, vault.dashboardPassword)
                if (!authRes.authenticated) {
                    throw IllegalStateException("เซสชันหมดอายุ (${authRes.message})")
                }
                continue
            }

            if (!resp.isSuccessful) {
                val code = resp.code
                resp.close()
                throw IllegalStateException("เซิร์ฟเวอร์ตอบกลับ HTTP $code")
            }
            return resp
        }
    }

    private suspend fun fetchJsonWithAutoReauth(
        url: String,
        cleanBase: String,
        vault: SecureVault
    ): String {
        var attempt = 0
        while (true) {
            val cm = CookieManager.getInstance()
            val cookie = cm.getCookie(url).orEmpty().ifBlank { cm.getCookie(cleanBase).orEmpty() }
            val reqBuilder = Request.Builder()
                .url(url)
                .header("Accept", "application/json")
            if (cookie.isNotBlank()) reqBuilder.header("Cookie", cookie)

            apiClient.newCall(reqBuilder.build()).execute().use { resp ->
                if ((resp.code in 300..399 || resp.code == 401 || resp.code == 403) && attempt == 0) {
                    attempt++
                    val authRes = AutoAuthClient.ensureSession(cleanBase, vault.dashboardPassword)
                    if (!authRes.authenticated) {
                        throw IllegalStateException("เซสชันหมดอายุ")
                    }
                } else if (!resp.isSuccessful) {
                    throw IllegalStateException("HTTP ${resp.code}")
                } else {
                    return resp.body?.string().orEmpty()
                }
            }
        }
    }

    private fun streamApkToCache(
        appCtx: Context,
        input: java.io.InputStream,
        fileName: String,
        totalBytes: Long
    ): File {
        val apkDir = File(appCtx.cacheDir, "apk_updates").apply { mkdirs() }
        // Clean older cached APKs/partials to keep app cache lightweight
        apkDir.listFiles()?.forEach { old ->
            runCatching { old.delete() }
        }

        val partFile = File(apkDir, "$fileName.part")
        val finalFile = File(apkDir, fileName)
        var bytesRead = 0L
        var firstByte = -1
        var secondByte = -1
        var lastEmitMs = 0L

        try {
            FileOutputStream(partFile).use { out ->
                val buf = ByteArray(64 * 1024)
                while (true) {
                    val n = input.read(buf)
                    if (n <= 0) break
                    if (bytesRead == 0L && n >= 2) {
                        firstByte = buf[0].toInt() and 0xFF
                        secondByte = buf[1].toInt() and 0xFF
                    } else if (bytesRead == 0L && n == 1) {
                        firstByte = buf[0].toInt() and 0xFF
                    } else if (bytesRead == 1L && n >= 1) {
                        secondByte = buf[0].toInt() and 0xFF
                    }
                    out.write(buf, 0, n)
                    bytesRead += n

                    val now = SystemClock.elapsedRealtime()
                    if (now - lastEmitMs >= 250L) {
                        lastEmitMs = now
                        emitProgress(appCtx, fileName, bytesRead, totalBytes, isApk = true)
                    }
                }
                out.flush()
            }
        } catch (t: Throwable) {
            runCatching { partFile.delete() }
            throw t
        }

        if (bytesRead < 256 * 1024L || firstByte != 0x50 || secondByte != 0x4B) {
            runCatching { partFile.delete() }
            throw IllegalStateException("ไฟล์ APK ไม่ถูกต้องหรือไม่สมบูรณ์ (${formatBytes(bytesRead)})")
        }

        if (finalFile.exists()) finalFile.delete()
        if (!partFile.renameTo(finalFile)) {
            partFile.copyTo(finalFile, overwrite = true)
            partFile.delete()
        }
        return finalFile
    }

    private fun streamToPublicDownloads(
        appCtx: Context,
        input: java.io.InputStream,
        fileName: String,
        mimeType: String?,
        totalBytes: Long
    ) {
        var bytesRead = 0L
        var lastEmitMs = 0L
        val buf = ByteArray(64 * 1024)

        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.Q) {
            val values = ContentValues().apply {
                put(MediaStore.Downloads.DISPLAY_NAME, fileName)
                put(MediaStore.Downloads.MIME_TYPE, mimeType ?: "application/octet-stream")
                put(MediaStore.Downloads.RELATIVE_PATH, Environment.DIRECTORY_DOWNLOADS)
                put(MediaStore.Downloads.IS_PENDING, 1)
            }
            val resolver = appCtx.contentResolver
            val uri = resolver.insert(MediaStore.Downloads.EXTERNAL_CONTENT_URI, values)
                ?: throw IllegalStateException("ไม่สามารถสร้างไฟล์ในโฟลเดอร์ Downloads ได้")
            try {
                resolver.openOutputStream(uri)?.use { out ->
                    while (true) {
                        val n = input.read(buf)
                        if (n <= 0) break
                        out.write(buf, 0, n)
                        bytesRead += n
                        val now = SystemClock.elapsedRealtime()
                        if (now - lastEmitMs >= 250L) {
                            lastEmitMs = now
                            emitProgress(appCtx, fileName, bytesRead, totalBytes, isApk = false)
                        }
                    }
                    out.flush()
                } ?: throw IllegalStateException("เปิดไฟล์ปลายทางไม่สำเร็จ")
                val doneValues = ContentValues().apply {
                    put(MediaStore.Downloads.IS_PENDING, 0)
                }
                resolver.update(uri, doneValues, null, null)
            } catch (t: Throwable) {
                runCatching { resolver.delete(uri, null, null) }
                throw t
            }
        } else {
            @Suppress("DEPRECATION")
            val dir = Environment.getExternalStoragePublicDirectory(Environment.DIRECTORY_DOWNLOADS)
            dir.mkdirs()
            val outFile = File(dir, fileName)
            try {
                FileOutputStream(outFile).use { out ->
                    while (true) {
                        val n = input.read(buf)
                        if (n <= 0) break
                        out.write(buf, 0, n)
                        bytesRead += n
                        val now = SystemClock.elapsedRealtime()
                        if (now - lastEmitMs >= 250L) {
                            lastEmitMs = now
                            emitProgress(appCtx, fileName, bytesRead, totalBytes, isApk = false)
                        }
                    }
                    out.flush()
                }
            } catch (t: Throwable) {
                runCatching { outFile.delete() }
                throw t
            }
        }
    }

    private suspend fun handleApkDownloaded(
        appCtx: Context,
        apkFile: File,
        fileName: String,
        totalBytes: Long
    ) {
        val finalSize = apkFile.length().coerceAtLeast(totalBytes)
        val canInstall = canInstallPackages(appCtx)

        if (canInstall) {
            val installIntent = buildInstallApkIntent(appCtx, apkFile)
            _downloadState.value = DownloadUiState(
                status = DownloadStatus.COMPLETED,
                fileName = fileName,
                bytesRead = finalSize,
                totalBytes = finalSize,
                percent = 100,
                isApk = true,
                apkFilePath = apkFile.absolutePath,
                message = "ดาวน์โหลดเสร็จสิ้น (${formatBytes(finalSize)}) — กำลังเปิดหน้าติดตั้ง..."
            )
            NotificationHelper.showDownloadFinished(
                context = appCtx,
                title = "พร้อมติดตั้ง $fileName",
                body = "แตะเพื่อติดตั้งอัปเดต Homelab (${formatBytes(finalSize)})",
                clickIntent = installIntent
            )
            withContext(Dispatchers.Main) {
                launchApkInstaller(appCtx, apkFile)
            }
        } else {
            _downloadState.value = DownloadUiState(
                status = DownloadStatus.NEEDS_INSTALL_PERMISSION,
                fileName = fileName,
                bytesRead = finalSize,
                totalBytes = finalSize,
                percent = 100,
                isApk = true,
                apkFilePath = apkFile.absolutePath,
                message = "กรุณาอนุญาต 'ติดตั้งแอปที่ไม่รู้จัก' ให้ Homelab แล้วกดย้อนกลับเพื่อติดตั้งทันที"
            )
            NotificationHelper.showDownloadFinished(
                context = appCtx,
                title = "ดาวน์โหลด $fileName เสร็จแล้ว",
                body = "เปิดสิทธิ์ 'ติดตั้งแอปที่ไม่รู้จัก' แล้วกลับเข้าแอปเพื่อติดตั้งอัปเดต"
            )
            withContext(Dispatchers.Main) {
                openUnknownSourcesSettings(appCtx)
            }
        }
    }

    private fun emitProgress(
        appCtx: Context,
        fileName: String,
        bytesRead: Long,
        totalBytes: Long,
        isApk: Boolean
    ) {
        val pct = if (totalBytes > 0) ((bytesRead * 100L) / totalBytes).toInt().coerceIn(0, 99) else 0
        val detail = if (totalBytes > 0) {
            "${formatBytes(bytesRead)} / ${formatBytes(totalBytes)} ($pct%)"
        } else {
            "โหลดแล้ว ${formatBytes(bytesRead)}"
        }
        _downloadState.value = DownloadUiState(
            status = DownloadStatus.DOWNLOADING,
            fileName = fileName,
            bytesRead = bytesRead,
            totalBytes = totalBytes,
            percent = pct,
            isApk = isApk,
            message = detail
        )
        NotificationHelper.showDownloadProgress(
            context = appCtx,
            fileName = fileName,
            percent = pct,
            detail = detail,
            indeterminate = totalBytes <= 0
        )
    }

    private fun buildInstallApkIntent(context: Context, apkFile: File): Intent {
        val uri = FileProvider.getUriForFile(
            context,
            "${context.packageName}.fileprovider",
            apkFile
        )
        return Intent(Intent.ACTION_VIEW).apply {
            setDataAndType(uri, "application/vnd.android.package-archive")
            addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)
            addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION)
        }
    }

    private fun launchApkInstaller(context: Context, apkFile: File) {
        runCatching {
            context.startActivity(buildInstallApkIntent(context, apkFile))
        }.onFailure { err ->
            Toast.makeText(
                context,
                "เปิดหน้าติดตั้ง APK ไม่สำเร็จ: ${err.message}",
                Toast.LENGTH_LONG
            ).show()
        }
    }

    private fun openUnknownSourcesSettings(context: Context) {
        Toast.makeText(
            context,
            "กรุณาเปิดอนุญาต 'ติดตั้งแอปที่ไม่รู้จัก' ให้ Homelab แล้วกดย้อนกลับเพื่อติดตั้งต่อขอรับ",
            Toast.LENGTH_LONG
        ).show()
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
            runCatching {
                val intent = Intent(
                    Settings.ACTION_MANAGE_UNKNOWN_APP_SOURCES,
                    Uri.parse("package:${context.packageName}")
                ).apply {
                    addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)
                }
                context.startActivity(intent)
                return
            }
        }
        runCatching {
            val fallback = Intent(Settings.ACTION_APPLICATION_DETAILS_SETTINGS).apply {
                data = Uri.parse("package:${context.packageName}")
                addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)
            }
            context.startActivity(fallback)
        }
    }

    private fun resolveFileName(
        suggested: String?,
        url: String,
        contentDisposition: String?,
        mimeType: String?
    ): String {
        val cleanSuggested = suggested.orEmpty().trim()
        val fromHeader = extractFilenameFromContentDisposition(contentDisposition)
        val raw = when {
            fromHeader.isNotBlank() -> fromHeader
            cleanSuggested.isNotBlank() && !cleanSuggested.equals("download", ignoreCase = true) -> cleanSuggested
            else -> {
                val parsed = runCatching { Uri.parse(url) }.getOrNull()
                val queryPath = parsed?.getQueryParameter("path").orEmpty()
                val fromQuery = queryPath.substringAfterLast('/').trim()
                when {
                    fromQuery.isNotBlank() -> fromQuery
                    else -> URLUtil.guessFileName(url, contentDisposition, mimeType)
                }
            }
        }
        val sanitized = raw
            .replace(Regex("[\\\\/:*?\"<>|\\r\\n]+"), "_")
            .trim()
            .ifBlank { "homelab_download.bin" }

        val urlPath = url.substringBefore('?').substringBefore('#')
        return if (urlPath.endsWith(".apk", ignoreCase = true) && !sanitized.endsWith(".apk", ignoreCase = true)) {
            "$sanitized.apk"
        } else {
            sanitized
        }
    }

    private fun extractFilenameFromContentDisposition(cd: String?): String {
        if (cd.isNullOrBlank()) return ""
        val utf8Match = Regex("filename\\*=UTF-8''([^;]+)", RegexOption.IGNORE_CASE).find(cd)
        if (utf8Match != null) {
            return runCatching { Uri.decode(utf8Match.groupValues[1].trim().trim('"')) }.getOrDefault("")
        }
        val plainMatch = Regex("filename=\"?([^\";]+)\"?", RegexOption.IGNORE_CASE).find(cd)
        return plainMatch?.groupValues?.getOrNull(1)?.trim().orEmpty()
    }

    private fun isApkFile(fileName: String, url: String, mimeType: String?): Boolean {
        if (fileName.endsWith(".apk", ignoreCase = true)) return true
        if (url.substringBefore('?').substringBefore('#').endsWith(".apk", ignoreCase = true)) return true
        if (mimeType.orEmpty().contains("vnd.android.package-archive", ignoreCase = true)) return true
        return false
    }

    fun compareSemver(a: String, b: String): Int {
        val pa = a.removePrefix("v").split('.').map { it.toIntOrNull() ?: 0 }
        val pb = b.removePrefix("v").split('.').map { it.toIntOrNull() ?: 0 }
        val maxLen = maxOf(pa.size, pb.size)
        for (i in 0 until maxLen) {
            val va = pa.getOrElse(i) { 0 }
            val vb = pb.getOrElse(i) { 0 }
            if (va != vb) return va.compareTo(vb)
        }
        return 0
    }

    fun formatBytes(bytes: Long): String {
        if (bytes < 0L) return ""
        val kb = 1024.0
        val mb = kb * 1024.0
        val gb = mb * 1024.0
        return when {
            bytes >= gb -> String.format(Locale.US, "%.2f GB", bytes / gb)
            bytes >= mb -> String.format(Locale.US, "%.1f MB", bytes / mb)
            bytes >= kb -> String.format(Locale.US, "%.0f KB", bytes / kb)
            else -> "$bytes B"
        }
    }

    private fun runOnMain(context: Context, block: () -> Unit) {
        androidx.core.content.ContextCompat.getMainExecutor(context).execute(block)
    }
}
