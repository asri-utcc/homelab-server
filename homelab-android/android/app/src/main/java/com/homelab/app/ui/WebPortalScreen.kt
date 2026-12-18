package com.homelab.app.ui

import android.annotation.SuppressLint
import android.content.ContentValues
import android.content.Context
import android.content.Intent
import android.graphics.Color as AndroidColor
import android.net.Uri
import android.os.Build
import android.os.Environment
import android.provider.MediaStore
import android.webkit.*
import android.widget.Toast
import androidx.activity.compose.BackHandler
import androidx.compose.animation.AnimatedVisibility
import androidx.compose.foundation.background
import androidx.compose.foundation.border
import androidx.compose.foundation.clickable
import androidx.compose.foundation.layout.*
import androidx.compose.foundation.shape.CircleShape
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.rounded.*
import androidx.compose.material3.*
import androidx.compose.runtime.*
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.graphics.vector.ImageVector
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import androidx.compose.ui.viewinterop.AndroidView
import com.homelab.app.core.TunnelStatus
import com.homelab.app.core.TunnelUiState
import kotlinx.coroutines.CoroutineScope
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.launch
import kotlinx.coroutines.withContext
import okhttp3.OkHttpClient
import okhttp3.Request
import java.io.File
import java.io.FileOutputStream

@SuppressLint("SetJavaScriptEnabled")
@Composable
fun WebPortalScreen(
    baseUrl: String,
    initialPath: String,
    tunnelState: TunnelUiState,
    onOpenExternalUrl: (String) -> Unit,
    onFileChooser: (Intent, ValueCallback<Array<Uri>>) -> Unit,
    onWebPermissionRequest: (PermissionRequest) -> Unit,
    onOpenSettings: () -> Unit
) {
    val context = LocalContext.current
    val scope = rememberCoroutineScope()
    var webViewRef by remember { mutableStateOf<WebView?>(null) }
    var loadingProgress by remember { mutableIntStateOf(0) }
    var dockExpanded by remember { mutableStateOf(true) }
    var currentPath by remember { mutableStateOf(initialPath) }

    val cleanBase = remember(baseUrl) { baseUrl.trimEnd('/') }
    val startUrl = remember(cleanBase, initialPath) {
        val norm = if (initialPath.startsWith("/")) initialPath else "/$initialPath"
        "$cleanBase$norm"
    }

    BackHandler(enabled = webViewRef?.canGoBack() == true) {
        webViewRef?.goBack()
    }

    Box(
        modifier = Modifier
            .fillMaxSize()
            .background(LabColors.Background)
            .statusBarsPadding()
            .navigationBarsPadding()
            .imePadding()
    ) {
        AndroidView(
            modifier = Modifier.fillMaxSize(),
            factory = { ctx ->
                WebView(ctx).apply {
                    setBackgroundColor(AndroidColor.parseColor("#06090E"))
                    settings.apply {
                        javaScriptEnabled = true
                        domStorageEnabled = true
                        databaseEnabled = true
                        allowFileAccess = true
                        allowContentAccess = true
                        mediaPlaybackRequiresUserGesture = false
                        javaScriptCanOpenWindowsAutomatically = true
                        setSupportMultipleWindows(false)
                        useWideViewPort = true
                        loadWithOverviewMode = true
                        builtInZoomControls = true
                        displayZoomControls = false
                        mixedContentMode = WebSettings.MIXED_CONTENT_COMPATIBILITY_MODE
                        userAgentString = "$userAgentString HomelabAndroid/1.0"
                    }

                    val cm = CookieManager.getInstance()
                    cm.setAcceptCookie(true)
                    cm.setAcceptThirdPartyCookies(this, true)

                    webChromeClient = object : WebChromeClient() {
                        override fun onProgressChanged(view: WebView?, newProgress: Int) {
                            loadingProgress = newProgress
                        }

                        override fun onPermissionRequest(request: PermissionRequest?) {
                            if (request != null) {
                                onWebPermissionRequest(request)
                            }
                        }

                        override fun onShowFileChooser(
                            webView: WebView?,
                            filePathCallback: ValueCallback<Array<Uri>>?,
                            fileChooserParams: FileChooserParams?
                        ): Boolean {
                            if (filePathCallback == null) return false
                            val intent = try {
                                fileChooserParams?.createIntent() ?: Intent(Intent.ACTION_GET_CONTENT).apply {
                                    addCategory(Intent.CATEGORY_OPENABLE)
                                    type = "*/*"
                                }
                            } catch (_: Throwable) {
                                Intent(Intent.ACTION_GET_CONTENT).apply {
                                    addCategory(Intent.CATEGORY_OPENABLE)
                                    type = "*/*"
                                }
                            }
                            onFileChooser(intent, filePathCallback)
                            return true
                        }
                    }

                    webViewClient = object : WebViewClient() {
                        override fun shouldOverrideUrlLoading(
                            view: WebView?,
                            request: WebResourceRequest?
                        ): Boolean {
                            val uri = request?.url ?: return false
                            val host = uri.host.orEmpty()
                            if (host == "127.0.0.1" || host == "localhost" || host.endsWith(".ts.net")) {
                                // Keep internal lab navigation inside the local proxy tunnel
                                if (host.endsWith(".ts.net") && cleanBase.startsWith("http://127.0.0.1")) {
                                    val rewritten = buildString {
                                        append(cleanBase)
                                        append(uri.encodedPath.orEmpty().ifBlank { "/" })
                                        if (!uri.encodedQuery.isNullOrBlank()) {
                                            append("?").append(uri.encodedQuery)
                                        }
                                        if (!uri.encodedFragment.isNullOrBlank()) {
                                            append("#").append(uri.encodedFragment)
                                        }
                                    }
                                    view?.loadUrl(rewritten)
                                    return true
                                }
                                return false
                            }
                            if (uri.scheme == "http" || uri.scheme == "https") {
                                onOpenExternalUrl(uri.toString())
                                return true
                            }
                            return false
                        }

                        override fun onPageFinished(view: WebView?, url: String?) {
                            super.onPageFinished(view, url)
                            CookieManager.getInstance().flush()
                            val parsed = runCatching { Uri.parse(url.orEmpty()) }.getOrNull()
                            currentPath = parsed?.path.orEmpty().ifBlank { "/" }
                        }
                    }

                    setDownloadListener { downloadUrl, _, contentDisposition, mimeType, _ ->
                        val fileName = URLUtil.guessFileName(downloadUrl, contentDisposition, mimeType)
                        downloadFileToDownloads(context, scope, downloadUrl, fileName, mimeType)
                    }

                    loadUrl(startUrl)
                    webViewRef = this
                }
            }
        )

        // Subtle loading indicator bar at top
        if (loadingProgress in 1..99) {
            LinearProgressIndicator(
                progress = { loadingProgress / 100f },
                color = LabColors.Cyan,
                trackColor = LabColors.Surface,
                modifier = Modifier
                    .fillMaxWidth()
                    .height(2.5.dp)
                    .align(Alignment.TopCenter)
            )
        }

        // Collapsible Floating Quick-Jump Tactical Dock
        Box(
            modifier = Modifier
                .align(Alignment.BottomEnd)
                .padding(horizontal = 12.dp, vertical = 10.dp)
        ) {
            AnimatedVisibility(visible = dockExpanded) {
                Surface(
                    color = LabColors.Surface.copy(alpha = 0.94f),
                    shape = RoundedCornerShape(24.dp),
                    shadowElevation = 8.dp,
                    modifier = Modifier.border(1.dp, LabColors.Border, RoundedCornerShape(24.dp))
                ) {
                    Row(
                        verticalAlignment = Alignment.CenterVertically,
                        horizontalArrangement = Arrangement.spacedBy(2.dp),
                        modifier = Modifier.padding(horizontal = 8.dp, vertical = 4.dp)
                    ) {
                        DockButton(
                            icon = Icons.Rounded.Home,
                            label = "Home",
                            active = currentPath == "/" || currentPath == "/index.html",
                            onClick = { webViewRef?.loadUrl("$cleanBase/") }
                        )
                        DockButton(
                            icon = Icons.Rounded.Public,
                            label = "Chrome",
                            active = currentPath.startsWith("/lab-browser"),
                            onClick = { webViewRef?.loadUrl("$cleanBase/lab-browser") }
                        )
                        DockButton(
                            icon = Icons.Rounded.AutoAwesome,
                            label = "AI",
                            active = currentPath.startsWith("/gemini"),
                            onClick = { webViewRef?.loadUrl("$cleanBase/gemini") }
                        )
                        DockButton(
                            icon = Icons.Rounded.Terminal,
                            label = "Term",
                            active = currentPath.startsWith("/terminal"),
                            onClick = { webViewRef?.loadUrl("$cleanBase/terminal") }
                        )
                        IconButton(
                            onClick = { webViewRef?.reload() },
                            modifier = Modifier.size(38.dp)
                        ) {
                            Icon(
                                Icons.Rounded.Refresh,
                                contentDescription = "Reload",
                                tint = LabColors.TextSecondary,
                                modifier = Modifier.size(19.dp)
                            )
                        }
                        IconButton(
                            onClick = onOpenSettings,
                            modifier = Modifier.size(38.dp)
                        ) {
                            Box {
                                Icon(
                                    Icons.Rounded.Settings,
                                    contentDescription = "Settings",
                                    tint = LabColors.TextSecondary,
                                    modifier = Modifier.size(19.dp)
                                )
                                Box(
                                    modifier = Modifier
                                        .size(8.dp)
                                        .clip(CircleShape)
                                        .background(
                                            if (tunnelState.status == TunnelStatus.CONNECTED) LabColors.Emerald
                                            else LabColors.Amber
                                        )
                                        .align(Alignment.TopEnd)
                                )
                            }
                        }
                        IconButton(
                            onClick = { dockExpanded = false },
                            modifier = Modifier.size(34.dp)
                        ) {
                            Icon(
                                Icons.Rounded.KeyboardArrowDown,
                                contentDescription = "Hide dock",
                                tint = LabColors.TextSecondary,
                                modifier = Modifier.size(18.dp)
                            )
                        }
                    }
                }
            }

            if (!dockExpanded) {
                Surface(
                    color = LabColors.Surface.copy(alpha = 0.9f),
                    shape = CircleShape,
                    shadowElevation = 6.dp,
                    modifier = Modifier
                        .size(44.dp)
                        .border(1.dp, LabColors.Cyan.copy(alpha = 0.6f), CircleShape)
                        .clickable { dockExpanded = true }
                ) {
                    Box(contentAlignment = Alignment.Center) {
                        Icon(
                            Icons.Rounded.Apps,
                            contentDescription = "Show dock",
                            tint = LabColors.Cyan,
                            modifier = Modifier.size(22.dp)
                        )
                        Box(
                            modifier = Modifier
                                .size(9.dp)
                                .clip(CircleShape)
                                .background(
                                    if (tunnelState.status == TunnelStatus.CONNECTED) LabColors.Emerald
                                    else LabColors.Amber
                                )
                                .align(Alignment.TopEnd)
                                .offset(x = (-6).dp, y = 6.dp)
                        )
                    }
                }
            }
        }
    }
}

@Composable
private fun DockButton(
    icon: ImageVector,
    label: String,
    active: Boolean,
    onClick: () -> Unit
) {
    Column(
        horizontalAlignment = Alignment.CenterHorizontally,
        modifier = Modifier
            .clip(RoundedCornerShape(14.dp))
            .background(if (active) LabColors.Cyan.copy(alpha = 0.16f) else LabColors.Surface.copy(alpha = 0f))
            .clickable(onClick = onClick)
            .padding(horizontal = 9.dp, vertical = 5.dp)
    ) {
        Icon(
            imageVector = icon,
            contentDescription = label,
            tint = if (active) LabColors.Cyan else LabColors.TextSecondary,
            modifier = Modifier.size(18.dp)
        )
        Text(
            text = label,
            color = if (active) LabColors.Cyan else LabColors.TextSecondary,
            fontSize = 10.sp
        )
    }
}

private fun downloadFileToDownloads(
    context: Context,
    scope: CoroutineScope,
    url: String,
    fileName: String,
    mimeType: String?
) {
    Toast.makeText(context, "กำลังดาวน์โหลด $fileName...", Toast.LENGTH_SHORT).show()
    scope.launch(Dispatchers.IO) {
        try {
            val cookie = CookieManager.getInstance().getCookie(url).orEmpty()
            val reqBuilder = Request.Builder().url(url)
            if (cookie.isNotBlank()) reqBuilder.header("Cookie", cookie)

            val client = OkHttpClient()
            client.newCall(reqBuilder.build()).execute().use { resp ->
                if (!resp.isSuccessful) throw IllegalStateException("HTTP ${resp.code}")
                val body = resp.body ?: throw IllegalStateException("Empty response")

                if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.Q) {
                    val values = ContentValues().apply {
                        put(MediaStore.Downloads.DISPLAY_NAME, fileName)
                        put(MediaStore.Downloads.MIME_TYPE, mimeType ?: "application/octet-stream")
                        put(MediaStore.Downloads.RELATIVE_PATH, Environment.DIRECTORY_DOWNLOADS)
                    }
                    val resolver = context.contentResolver
                    val uri = resolver.insert(MediaStore.Downloads.EXTERNAL_CONTENT_URI, values)
                        ?: throw IllegalStateException("Cannot create download entry")
                    resolver.openOutputStream(uri)?.use { out ->
                        body.byteStream().copyTo(out)
                    }
                } else {
                    @Suppress("DEPRECATION")
                    val dir = Environment.getExternalStoragePublicDirectory(Environment.DIRECTORY_DOWNLOADS)
                    dir.mkdirs()
                    FileOutputStream(File(dir, fileName)).use { out ->
                        body.byteStream().copyTo(out)
                    }
                }
            }
            withContext(Dispatchers.Main) {
                Toast.makeText(context, "บันทึกแล้วใน Downloads/$fileName", Toast.LENGTH_LONG).show()
            }
        } catch (t: Throwable) {
            withContext(Dispatchers.Main) {
                Toast.makeText(context, "ดาวน์โหลดไม่สำเร็จ: ${t.message}", Toast.LENGTH_LONG).show()
            }
        }
    }
}
