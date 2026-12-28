package com.homelab.app.ui

import android.annotation.SuppressLint
import android.app.Activity
import android.content.Context
import android.content.ContextWrapper
import android.content.Intent
import android.graphics.Color as AndroidColor
import android.net.Uri
import android.net.http.SslError
import android.os.Build
import android.os.VibrationEffect
import android.os.Vibrator
import android.os.VibratorManager
import android.view.MotionEvent
import android.view.View
import android.view.ViewGroup
import android.view.WindowManager
import android.webkit.*
import android.widget.FrameLayout
import android.widget.Toast
import androidx.activity.compose.BackHandler
import androidx.core.content.ContextCompat
import androidx.compose.foundation.background
import androidx.compose.foundation.border
import androidx.compose.foundation.clickable
import androidx.compose.foundation.layout.*
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.shape.CircleShape
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.foundation.verticalScroll
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.automirrored.rounded.ArrowBack
import androidx.compose.material.icons.automirrored.rounded.ArrowForward
import androidx.compose.material.icons.rounded.*
import androidx.compose.material3.*
import androidx.compose.runtime.*
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.graphics.vector.ImageVector
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import androidx.compose.ui.viewinterop.AndroidView
import com.homelab.app.BuildConfig
import com.homelab.app.context.ScaleBleScanner
import com.homelab.app.core.BgServiceUiState
import com.homelab.app.core.HomelabBackgroundService
import com.homelab.app.core.DownloadStatus
import com.homelab.app.core.DownloadUiState
import com.homelab.app.core.InAppDownloadManager
import com.homelab.app.core.NetworkMonitor
import com.homelab.app.core.NetworkSnapshot
import com.homelab.app.core.NotificationHelper
import com.homelab.app.core.SecureVault
import com.homelab.app.core.SessionCookieStore
import com.homelab.app.core.TunnelStatus
import com.homelab.app.core.TunnelUiState
import com.homelab.app.core.WebViewPowerGate
import kotlinx.coroutines.delay

private const val ANDROID_BRIDGE_JS = """
(function() {
  try {
    document.documentElement.classList.add('in-homelab-android');
    if (!document.getElementById('homelab-android-css')) {
      var s = document.createElement('style');
      s.id = 'homelab-android-css';
      s.textContent = '.mobile-bottom-nav, #mobile-bottom-nav, #mob-bottom-nav { display: none !important; } .wrap { padding-bottom: 16px !important; }';
      (document.head || document.documentElement).appendChild(s);
    }
  } catch (e) {}
})();
"""

private fun Context.findActivity(): Activity? {
    var cur: Context? = this
    while (cur is ContextWrapper) {
        if (cur is Activity) return cur
        cur = cur.baseContext
    }
    return null
}

private class HomelabJsBridge(
    private val context: Context,
    private val vault: SecureVault,
    private val onRequestNotificationPermission: () -> Unit,
    private val onRequestBluetoothPermission: () -> Unit,
    private val onRequestHealthConnect: () -> Unit,
    private val onTriggerSyncNow: () -> Unit,
    private val onOpenSettings: () -> Unit,
    private val onStartNativeCall: (String) -> Unit,
    private val onDownloadFile: (String, String) -> Unit,
    private val onCheckAppUpdate: () -> Unit,
    private val onSetKeepScreenOn: (Boolean) -> Unit,
    private val onSetBottomBarHidden: (Boolean) -> Unit
) {
    private fun runOnMain(block: () -> Unit) {
        ContextCompat.getMainExecutor(context).execute(block)
    }

    @JavascriptInterface
    fun isNotificationGranted(): Boolean = NotificationHelper.hasPostPermission(context)

    @JavascriptInterface
    fun requestNotificationPermission() {
        runOnMain { onRequestNotificationPermission() }
    }

    @JavascriptInterface
    fun requestBluetoothPermission() {
        runOnMain { onRequestBluetoothPermission() }
    }

    @JavascriptInterface
    fun boostScaleScan(seconds: Int) {
        val sec = if (seconds in 10..180) seconds else 60
        HomelabBackgroundService.boostScaleScan(context, sec)
    }

    @JavascriptInterface
    fun getScaleBleStatus(): String = ScaleBleScanner.statusJson(context, vault).toString()

    @JavascriptInterface
    fun requestHealthConnectPermissions() {
        runOnMain { onRequestHealthConnect() }
    }

    @JavascriptInterface
    fun triggerSyncNow() {
        runOnMain { onTriggerSyncNow() }
    }

    @JavascriptInterface
    fun openAppSettings() {
        runOnMain { onOpenSettings() }
    }

    @JavascriptInterface
    fun startNativeCall(mode: String?) {
        runOnMain { onStartNativeCall(mode.orEmpty()) }
    }

    @JavascriptInterface
    fun downloadFile(url: String?, fileName: String?) {
        val raw = url.orEmpty().trim()
        if (raw.isNotBlank()) {
            runOnMain { onDownloadFile(raw, fileName.orEmpty().trim()) }
        }
    }

    @JavascriptInterface
    fun checkAppUpdate() {
        runOnMain { onCheckAppUpdate() }
    }

    @JavascriptInterface
    fun getAppVersion(): String = BuildConfig.VERSION_NAME

    @JavascriptInterface
    fun setKeepScreenOn(keepOn: Boolean) {
        runOnMain { onSetKeepScreenOn(keepOn) }
    }

    @JavascriptInterface
    fun setBottomBarHidden(hidden: Boolean) {
        runOnMain { onSetBottomBarHidden(hidden) }
    }

    @JavascriptInterface
    fun getNetworkTransport(): String = NetworkMonitor.state.value.transport

    @JavascriptInterface
    fun hapticFeedback(style: String?) {
        runCatching {
            val ms = when (style?.lowercase()) {
                "heavy" -> 35L
                "medium" -> 20L
                else -> 10L
            }
            if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.S) {
                val vm = context.getSystemService(Context.VIBRATOR_MANAGER_SERVICE) as? VibratorManager
                vm?.defaultVibrator?.vibrate(VibrationEffect.createOneShot(ms, VibrationEffect.DEFAULT_AMPLITUDE))
            } else {
                @Suppress("DEPRECATION")
                val v = context.getSystemService(Context.VIBRATOR_SERVICE) as? Vibrator
                if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
                    v?.vibrate(VibrationEffect.createOneShot(ms, VibrationEffect.DEFAULT_AMPLITUDE))
                }
            }
        }
    }
}

@OptIn(ExperimentalMaterial3Api::class)
@SuppressLint("SetJavaScriptEnabled")
@Composable
fun WebPortalScreen(
    vault: SecureVault,
    baseUrl: String,
    initialPath: String,
    pendingNavigationPath: String?,
    onConsumedNavigationPath: () -> Unit,
    tunnelState: TunnelUiState,
    networkState: NetworkSnapshot,
    bgServiceState: BgServiceUiState,
    settingsOverlayVisible: Boolean = false,
    onReconnectTunnel: () -> Unit,
    onOpenExternalUrl: (String) -> Unit,
    onFileChooser: (Intent, ValueCallback<Array<Uri>>, Boolean) -> Unit,
    onWebPermissionRequest: (PermissionRequest) -> Unit,
    onOpenSettings: () -> Unit,
    onRequestNotificationPermission: () -> Unit,
    onRequestBluetoothPermission: () -> Unit,
    onRequestHealthConnect: () -> Unit,
    onTriggerSyncNow: () -> Unit,
    onStartNativeCall: (String) -> Unit
) {
    val context = LocalContext.current
    var webViewRef by remember { mutableStateOf<WebView?>(null) }
    var loadingProgress by remember { mutableIntStateOf(0) }
    var currentPath by remember { mutableStateOf(initialPath) }
    var currentFragment by remember { mutableStateOf("") }
    var showMenuSheet by remember { mutableStateOf(false) }
    var bottomBarHidden by remember { mutableStateOf(false) }
    var keepScreenOn by remember { mutableStateOf(false) }
    var webViewCrashKey by remember { mutableIntStateOf(0) }

    val currentWebView = webViewRef
    DisposableEffect(keepScreenOn, currentWebView) {
        val activity = context.findActivity()
        currentWebView?.keepScreenOn = keepScreenOn
        if (keepScreenOn) {
            activity?.window?.addFlags(WindowManager.LayoutParams.FLAG_KEEP_SCREEN_ON)
        } else {
            activity?.window?.clearFlags(WindowManager.LayoutParams.FLAG_KEEP_SCREEN_ON)
        }
        onDispose {
            currentWebView?.keepScreenOn = false
            activity?.window?.clearFlags(WindowManager.LayoutParams.FLAG_KEEP_SCREEN_ON)
        }
    }

    // Pause page JS shortly after the app leaves the screen (battery).
    // IMPORTANT: Capture the key value outside DisposableEffect and NEVER destroy WebView here!
    // Actual WebView teardown happens strictly in AndroidView's onRelease callback so the initial
    // webViewRef (null -> wv) transition can never dispose & kill the freshly created WebView.
    DisposableEffect(currentWebView) {
        if (currentWebView != null) WebViewPowerGate.attach(currentWebView)
        onDispose {
            if (currentWebView != null) WebViewPowerGate.detach(currentWebView)
        }
    }

    val downloadState by InAppDownloadManager.downloadState.collectAsState()
    val updateState by InAppDownloadManager.updateState.collectAsState()

    val cleanBase = remember(baseUrl) { baseUrl.trimEnd('/') }
    val startUrl = remember(cleanBase, initialPath) {
        val norm = if (initialPath.startsWith("/")) initialPath else "/$initialPath"
        "$cleanBase$norm"
    }

    // Silently check for newer Homelab APK on server once tunnel is ready
    LaunchedEffect(cleanBase) {
        InAppDownloadManager.checkForAppUpdate(cleanBase, vault)
    }

    // Auto-hide non-APK completion banner after 5 seconds
    LaunchedEffect(downloadState.status, downloadState.isApk, downloadState.fileName) {
        if (downloadState.status == DownloadStatus.COMPLETED && !downloadState.isApk) {
            delay(5000)
            InAppDownloadManager.dismissBanner()
        }
    }

    // Navigate directly when user taps an Android notification while app is already open
    LaunchedEffect(pendingNavigationPath, webViewRef) {
        val targetPath = pendingNavigationPath
        val wv = webViewRef
        if (!targetPath.isNullOrBlank() && wv != null) {
            val norm = if (targetPath.startsWith("/")) targetPath else "/$targetPath"
            wv.loadUrl("$cleanBase$norm")
            onConsumedNavigationPath()
        }
    }

    fun updateRouteFromUrl(url: String?) {
        val parsed = runCatching { Uri.parse(url.orEmpty()) }.getOrNull() ?: return
        currentPath = parsed.path.orEmpty().ifBlank { "/" }
        currentFragment = parsed.fragment.orEmpty()
    }

    fun navigateSpaOrLoad(viewName: String) {
        val wv = webViewRef ?: return
        val isHome = currentPath == "/" || currentPath == "/index.html"
        if (isHome) {
            currentFragment = viewName
            wv.evaluateJavascript(
                "if(typeof switchView==='function'){switchView('$viewName');}else{location.hash='#$viewName';}",
                null
            )
        } else {
            val target = if (viewName == "overview") "$cleanBase/" else "$cleanBase/#$viewName"
            wv.loadUrl(target)
        }
    }

    BackHandler(enabled = !settingsOverlayVisible && (showMenuSheet || webViewRef?.canGoBack() == true)) {
        if (showMenuSheet) {
            showMenuSheet = false
        } else {
            webViewRef?.goBack()
        }
    }

    Column(
        modifier = Modifier
            .fillMaxSize()
            .background(LabColors.Background)
            .statusBarsPadding()
            .windowInsetsPadding(WindowInsets.navigationBars.union(WindowInsets.ime))
    ) {
        Box(
            modifier = Modifier
                .weight(1f)
                .fillMaxWidth()
        ) {
            key(webViewCrashKey) {
            AndroidView(
                modifier = Modifier.fillMaxSize(),
                factory = { ctx ->
                    // Wrap WebView in a native FrameLayout to stabilize focus & IME InputConnection inside Compose
                    val container = FrameLayout(ctx).apply {
                        layoutParams = ViewGroup.LayoutParams(
                            ViewGroup.LayoutParams.MATCH_PARENT,
                            ViewGroup.LayoutParams.MATCH_PARENT
                        )
                    }
                    val webView = WebView(ctx).apply {
                        layoutParams = FrameLayout.LayoutParams(
                            FrameLayout.LayoutParams.MATCH_PARENT,
                            FrameLayout.LayoutParams.MATCH_PARENT
                        )
                        isFocusable = true
                        isFocusableInTouchMode = true
                        overScrollMode = View.OVER_SCROLL_NEVER
                        setOnTouchListener { v, event ->
                            when (event.actionMasked) {
                                MotionEvent.ACTION_DOWN, MotionEvent.ACTION_UP -> {
                                    if (!v.hasFocus()) {
                                        v.requestFocus()
                                    }
                                }
                            }
                            false
                        }
                        setBackgroundColor(AndroidColor.parseColor("#06090E"))
                        settings.apply {
                            javaScriptEnabled = true
                            domStorageEnabled = true
                            databaseEnabled = true
                            cacheMode = WebSettings.LOAD_DEFAULT
                            allowFileAccess = true
                            allowContentAccess = true
                            mediaPlaybackRequiresUserGesture = false
                            javaScriptCanOpenWindowsAutomatically = true
                            setSupportMultipleWindows(false)
                            useWideViewPort = true
                            loadWithOverviewMode = false
                            textZoom = 100
                            builtInZoomControls = true
                            displayZoomControls = false
                            mixedContentMode = WebSettings.MIXED_CONTENT_COMPATIBILITY_MODE
                            if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
                                // Skip SafeBrowsing IPC on trusted private Homelab loopback portal for faster loads
                                safeBrowsingEnabled = false
                            }
                            userAgentString = "$userAgentString HomelabAndroid/${BuildConfig.VERSION_NAME}"
                        }

                        addJavascriptInterface(
                            HomelabJsBridge(
                                context = ctx.applicationContext,
                                vault = vault,
                                onRequestNotificationPermission = onRequestNotificationPermission,
                                onRequestBluetoothPermission = onRequestBluetoothPermission,
                                onRequestHealthConnect = onRequestHealthConnect,
                                onTriggerSyncNow = onTriggerSyncNow,
                                onOpenSettings = onOpenSettings,
                                onStartNativeCall = onStartNativeCall,
                                onDownloadFile = { rawUrl, fname ->
                                    InAppDownloadManager.startDownload(
                                        context = context,
                                        localBaseUrl = cleanBase,
                                        vault = vault,
                                        rawUrl = rawUrl,
                                        suggestedFileName = fname.ifBlank { null }
                                    )
                                },
                                onCheckAppUpdate = {
                                    InAppDownloadManager.checkForAppUpdate(cleanBase, vault)
                                },
                                onSetKeepScreenOn = { keepOn ->
                                    keepScreenOn = keepOn
                                },
                                onSetBottomBarHidden = { hidden ->
                                    bottomBarHidden = hidden
                                }
                            ),
                            "HomelabAndroid"
                        )

                        val cm = CookieManager.getInstance()
                        cm.setAcceptCookie(true)
                        cm.setAcceptThirdPartyCookies(this, true)
                        SessionCookieStore.syncToWebView(cleanBase)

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
                                val captureImage = fileChooserParams?.isCaptureEnabled == true &&
                                    fileChooserParams.acceptTypes.orEmpty().any { it.startsWith("image") }
                                onFileChooser(intent, filePathCallback, captureImage)
                                return true
                            }
                        }

                        webViewClient = object : WebViewClient() {
                            override fun shouldOverrideUrlLoading(
                                view: WebView?,
                                request: WebResourceRequest?
                            ): Boolean {
                                val uri = request?.url ?: return false
                                if (InAppDownloadManager.isHomelabDownloadUrl(uri)) {
                                    InAppDownloadManager.startDownload(
                                        context = context,
                                        localBaseUrl = cleanBase,
                                        vault = vault,
                                        rawUrl = uri.toString()
                                    )
                                    return true
                                }
                                val host = uri.host.orEmpty()
                                val port = uri.port
                                val isDefaultPort = (port == -1 || port == 443 || port == 80)
                                if (host == "127.0.0.1" || host == "localhost" || (host.endsWith(".ts.net") && isDefaultPort)) {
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
                                // Handle tel:, mailto:, geo:, line:, intent:, etc. instead of ERR_UNKNOWN_URL_SCHEME
                                val scheme = uri.scheme.orEmpty().lowercase()
                                if (scheme.isNotBlank() && scheme != "about" && scheme != "javascript" && scheme != "data" && scheme != "blob") {
                                    runCatching {
                                        val extIntent = if (scheme == "intent") {
                                            Intent.parseUri(uri.toString(), Intent.URI_INTENT_SCHEME)
                                        } else {
                                            Intent(Intent.ACTION_VIEW, uri)
                                        }.apply { addFlags(Intent.FLAG_ACTIVITY_NEW_TASK) }
                                        ctx.startActivity(extIntent)
                                    }
                                    return true
                                }
                                return false
                            }

                            override fun onPageStarted(view: WebView?, url: String?, favicon: android.graphics.Bitmap?) {
                                super.onPageStarted(view, url, favicon)
                                keepScreenOn = false
                                updateRouteFromUrl(url)
                            }

                            override fun doUpdateVisitedHistory(view: WebView?, url: String?, isReload: Boolean) {
                                super.doUpdateVisitedHistory(view, url, isReload)
                                updateRouteFromUrl(url)
                            }

                            override fun onPageFinished(view: WebView?, url: String?) {
                                super.onPageFinished(view, url)
                                SessionCookieStore.captureFromWebView(cleanBase)
                                updateRouteFromUrl(url)
                                view?.evaluateJavascript(ANDROID_BRIDGE_JS, null)
                            }

                            override fun onRenderProcessGone(
                                view: WebView?,
                                detail: RenderProcessGoneDetail?
                            ): Boolean {
                                // Recover gracefully if HyperOS / Android kills the WebView renderer under memory pressure
                                Toast.makeText(ctx, "กำลังกู้หน้าเว็บใหม่หลังระบบคืนแรม...", Toast.LENGTH_SHORT).show()
                                webViewRef = null
                                webViewCrashKey++
                                return true
                            }

                            @SuppressLint("WebViewClientOnReceivedSslError")
                            override fun onReceivedSslError(
                                view: WebView?,
                                handler: SslErrorHandler?,
                                error: SslError?
                            ) {
                                val errHost = runCatching { Uri.parse(error?.url.orEmpty()).host.orEmpty() }.getOrDefault("")
                                // Allow local homelab LAN/loopback internal certs only; strictly cancel unknown hosts
                                if (errHost == "192.168.1.123" || errHost == "127.0.0.1" || errHost == "localhost") {
                                    handler?.proceed()
                                } else {
                                    handler?.cancel()
                                }
                            }

                            override fun onReceivedError(
                                view: WebView?,
                                request: WebResourceRequest?,
                                error: WebResourceError?
                            ) {
                                super.onReceivedError(view, request, error)
                                if (request?.isForMainFrame == true) {
                                    val msg = error?.description?.toString().orEmpty()
                                    if (msg.isNotBlank()) {
                                        Toast.makeText(ctx, "โหลดหน้าไม่สำเร็จ: $msg", Toast.LENGTH_SHORT).show()
                                    }
                                }
                            }
                        }

                        setDownloadListener { downloadUrl, _, contentDisposition, mimeType, _ ->
                            val fileName = URLUtil.guessFileName(downloadUrl, contentDisposition, mimeType)
                            InAppDownloadManager.startDownload(
                                context = context,
                                localBaseUrl = cleanBase,
                                vault = vault,
                                rawUrl = downloadUrl,
                                suggestedFileName = fileName,
                                mimeType = mimeType
                            )
                        }

                        val resumePath = currentPath.ifBlank { initialPath }
                        val normResume = if (resumePath.startsWith("/")) resumePath else "/$resumePath"
                        val resumeUrl = buildString {
                            append(cleanBase).append(normResume)
                            if (currentFragment.isNotBlank()) append("#").append(currentFragment)
                        }
                        loadUrl(resumeUrl)
                        webViewRef = this
                    }
                    container.addView(webView)
                    container
                },
                update = { container ->
                    val desired = if (settingsOverlayVisible) View.INVISIBLE else View.VISIBLE
                    if (container.visibility != desired) {
                        container.visibility = desired
                    }
                },
                onRelease = { container ->
                    val wv = (0 until container.childCount)
                        .mapNotNull { container.getChildAt(it) as? WebView }
                        .firstOrNull()
                    if (wv != null) {
                        WebViewPowerGate.detach(wv)
                        if (webViewRef === wv) webViewRef = null
                        runCatching {
                            wv.stopLoading()
                            wv.setDownloadListener(null)
                            wv.removeJavascriptInterface("HomelabAndroid")
                            container.removeView(wv)
                            wv.destroy()
                        }
                    }
                }
            )
            }

            // Non-blocking Offline / Tunnel Reconnecting pill banner
            if (!networkState.online || tunnelState.status != TunnelStatus.CONNECTED) {
                Surface(
                    color = if (!networkState.online) LabColors.Rose.copy(alpha = 0.94f) else LabColors.Amber.copy(alpha = 0.94f),
                    shape = RoundedCornerShape(14.dp),
                    shadowElevation = 8.dp,
                    modifier = Modifier
                        .align(Alignment.TopCenter)
                        .padding(horizontal = 12.dp, vertical = 8.dp)
                ) {
                    Row(
                        verticalAlignment = Alignment.CenterVertically,
                        horizontalArrangement = Arrangement.spacedBy(8.dp),
                        modifier = Modifier.padding(horizontal = 12.dp, vertical = 7.dp)
                    ) {
                        Icon(
                            imageVector = if (!networkState.online) Icons.Rounded.WifiOff else Icons.Rounded.SyncProblem,
                            contentDescription = null,
                            tint = Color(0xFF06090E),
                            modifier = Modifier.size(16.dp)
                        )
                        Text(
                            text = if (!networkState.online) "ไม่มีสัญญาณอินเทอร์เน็ต · รอออนไลน์อัตโนมัติ" else "ท่อ Tailscale กำลังเชื่อมใหม่...",
                            color = Color(0xFF06090E),
                            fontSize = 11.5.sp,
                            fontWeight = FontWeight.Bold,
                            modifier = Modifier.weight(1f, fill = false)
                        )
                        if (networkState.online) {
                            Text(
                                text = "เชื่อมใหม่",
                                color = Color(0xFF06090E),
                                fontSize = 11.5.sp,
                                fontWeight = FontWeight.ExtraBold,
                                modifier = Modifier
                                    .clip(RoundedCornerShape(8.dp))
                                    .background(Color.White.copy(alpha = 0.35f))
                                    .clickable { onReconnectTunnel() }
                                    .padding(horizontal = 8.dp, vertical = 3.dp)
                            )
                        }
                    }
                }
            }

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

            // Native in-app download progress / APK install banner
            if (downloadState.status != DownloadStatus.IDLE) {
                InAppDownloadBanner(
                    state = downloadState,
                    onCancel = { InAppDownloadManager.cancelDownload(context) },
                    onInstallApk = { InAppDownloadManager.installDownloadedApk(context) },
                    onDismiss = { InAppDownloadManager.dismissBanner() },
                    modifier = Modifier
                        .align(Alignment.TopCenter)
                        .padding(horizontal = 12.dp, vertical = 10.dp)
                )
            }

            // Compact restore handle only when user explicitly chose Fullscreen mode
            if (bottomBarHidden) {
                Surface(
                    color = LabColors.Surface.copy(alpha = 0.92f),
                    shape = RoundedCornerShape(20.dp),
                    shadowElevation = 8.dp,
                    modifier = Modifier
                        .align(Alignment.BottomEnd)
                        .padding(end = 12.dp, bottom = 12.dp)
                        .border(1.dp, LabColors.Cyan.copy(alpha = 0.55f), RoundedCornerShape(20.dp))
                        .clickable { bottomBarHidden = false }
                ) {
                    Row(
                        verticalAlignment = Alignment.CenterVertically,
                        horizontalArrangement = Arrangement.spacedBy(6.dp),
                        modifier = Modifier.padding(horizontal = 12.dp, vertical = 8.dp)
                    ) {
                        Icon(
                            Icons.Rounded.KeyboardArrowUp,
                            contentDescription = "แสดงแถบเมนู",
                            tint = LabColors.Cyan,
                            modifier = Modifier.size(18.dp)
                        )
                        Text(
                            text = "เมนู",
                            color = LabColors.TextPrimary,
                            fontSize = 12.sp,
                            fontWeight = FontWeight.SemiBold
                        )
                    }
                }
            }
        }

        if (!bottomBarHidden) {
            val isHomeActive = (currentPath == "/" || currentPath == "/index.html") &&
                (currentFragment.isBlank() || currentFragment == "overview")
            val isChatActive = currentPath.startsWith("/gemini")
            val isHealthActive = currentPath.startsWith("/health")
            val isServicesActive = (currentPath == "/" || currentPath == "/index.html") &&
                currentFragment == "services"
            val isMenuActive = showMenuSheet ||
                currentPath.startsWith("/terminal") ||
                currentPath.startsWith("/applications") ||
                currentPath.startsWith("/call") ||
                currentPath.startsWith("/lab-browser") ||
                currentFragment == "energy" ||
                currentFragment == "settings"

            Surface(
                color = LabColors.Surface,
                tonalElevation = 6.dp,
                shadowElevation = 12.dp,
                modifier = Modifier.fillMaxWidth()
            ) {
                Column(modifier = Modifier.fillMaxWidth()) {
                    HorizontalDivider(
                        thickness = 1.dp,
                        color = LabColors.Cyan.copy(alpha = 0.22f)
                    )
                    Row(
                        verticalAlignment = Alignment.CenterVertically,
                        modifier = Modifier
                            .fillMaxWidth()
                            .height(68.dp)
                            .padding(horizontal = 6.dp, vertical = 4.dp)
                    ) {
                        SmartNavTab(
                            modifier = Modifier.weight(1f),
                            icon = Icons.Rounded.Home,
                            label = "หน้าหลัก",
                            active = isHomeActive,
                            accent = LabColors.Cyan,
                            onClick = { navigateSpaOrLoad("overview") }
                        )
                        SmartNavTab(
                            modifier = Modifier.weight(1f),
                            icon = Icons.Rounded.AutoAwesome,
                            label = "แชท AI",
                            active = isChatActive,
                            accent = LabColors.Cyan,
                            onClick = { webViewRef?.loadUrl("$cleanBase/gemini") }
                        )
                        SmartNavTab(
                            modifier = Modifier.weight(1f),
                            icon = Icons.Rounded.Favorite,
                            label = "สุขภาพ",
                            active = isHealthActive,
                            accent = LabColors.Rose,
                            onClick = { webViewRef?.loadUrl("$cleanBase/health") }
                        )
                        SmartNavTab(
                            modifier = Modifier.weight(1f),
                            icon = Icons.Rounded.GridView,
                            label = "บริการ",
                            active = isServicesActive,
                            accent = LabColors.Cyan,
                            onClick = { navigateSpaOrLoad("services") }
                        )
                        SmartNavTab(
                            modifier = Modifier.weight(1f),
                            icon = Icons.Rounded.Menu,
                            label = "เมนู",
                            active = isMenuActive,
                            accent = LabColors.Amber,
                            statusDotColor = when {
                                tunnelState.status == TunnelStatus.CONNECTED && bgServiceState.sseConnected -> LabColors.Emerald
                                tunnelState.status == TunnelStatus.CONNECTED -> LabColors.Cyan
                                else -> LabColors.Amber
                            },
                            onClick = { showMenuSheet = true }
                        )
                    }
                }
            }
        }
    }

    if (showMenuSheet) {
        ModalBottomSheet(
            onDismissRequest = { showMenuSheet = false },
            containerColor = LabColors.Surface,
            contentColor = LabColors.TextPrimary,
            dragHandle = {
                BottomSheetDefaults.DragHandle(color = LabColors.Border)
            }
        ) {
            Column(
                modifier = Modifier
                    .fillMaxWidth()
                    .verticalScroll(rememberScrollState())
                    .padding(horizontal = 16.dp)
                    .padding(bottom = 24.dp),
                verticalArrangement = Arrangement.spacedBy(10.dp)
            ) {
                Row(
                    verticalAlignment = Alignment.CenterVertically,
                    horizontalArrangement = Arrangement.SpaceBetween,
                    modifier = Modifier.fillMaxWidth()
                ) {
                    Column(modifier = Modifier.weight(1f)) {
                        Text(
                            text = "Homelab Control Center",
                            color = LabColors.TextPrimary,
                            fontSize = 17.sp,
                            fontWeight = FontWeight.Bold
                        )
                        val notifyTag = if (bgServiceState.sseConnected) "แจ้งเตือนสด ON" else "กำลังเชื่อมแจ้งเตือน"
                        val netTag = networkState.transport
                        Text(
                            text = if (tunnelState.status == TunnelStatus.CONNECTED) {
                                "$netTag · ${tunnelState.tailscaleIp.ifBlank { "Online" }} · $notifyTag"
                            } else {
                                "$netTag · ${tunnelState.detail}"
                            },
                            color = if (tunnelState.status == TunnelStatus.CONNECTED) {
                                LabColors.Emerald
                            } else {
                                LabColors.Amber
                            },
                            fontSize = 11.5.sp
                        )
                    }
                    Row(horizontalArrangement = Arrangement.spacedBy(4.dp)) {
                        if (webViewRef?.canGoBack() == true) {
                            IconButton(
                                onClick = {
                                    showMenuSheet = false
                                    webViewRef?.goBack()
                                }
                            ) {
                                Icon(Icons.AutoMirrored.Rounded.ArrowBack, contentDescription = "ย้อนกลับ", tint = LabColors.TextPrimary)
                            }
                        }
                        if (webViewRef?.canGoForward() == true) {
                            IconButton(
                                onClick = {
                                    showMenuSheet = false
                                    webViewRef?.goForward()
                                }
                            ) {
                                Icon(Icons.AutoMirrored.Rounded.ArrowForward, contentDescription = "ไปข้างหน้า", tint = LabColors.TextPrimary)
                            }
                        }
                    }
                }

                if (updateState.hasUpdate && !updateState.downloadPath.isNullOrBlank()) {
                    val latestVer = updateState.latestVersion.orEmpty()
                    val sizeLabel = if (updateState.sizeBytes > 0) " · ${InAppDownloadManager.formatBytes(updateState.sizeBytes)}" else ""
                    Surface(
                        color = LabColors.Emerald.copy(alpha = 0.14f),
                        shape = RoundedCornerShape(14.dp),
                        modifier = Modifier
                            .fillMaxWidth()
                            .border(1.dp, LabColors.Emerald.copy(alpha = 0.55f), RoundedCornerShape(14.dp))
                            .clickable {
                                showMenuSheet = false
                                InAppDownloadManager.startDownload(
                                    context = context,
                                    localBaseUrl = cleanBase,
                                    vault = vault,
                                    rawUrl = updateState.downloadPath!!,
                                    suggestedFileName = updateState.fileName
                                )
                            }
                    ) {
                        Row(
                            verticalAlignment = Alignment.CenterVertically,
                            horizontalArrangement = Arrangement.spacedBy(10.dp),
                            modifier = Modifier.padding(horizontal = 12.dp, vertical = 10.dp)
                        ) {
                            Icon(
                                Icons.Rounded.SystemUpdate,
                                contentDescription = null,
                                tint = LabColors.Emerald,
                                modifier = Modifier.size(22.dp)
                            )
                            Column(modifier = Modifier.weight(1f)) {
                                Text(
                                    text = "มีอัปเดต Homelab v$latestVer พร้อมติดตั้ง!",
                                    color = LabColors.Emerald,
                                    fontSize = 13.sp,
                                    fontWeight = FontWeight.Bold
                                )
                                Text(
                                    text = "แตะเพื่อโหลดผ่าน VPN ในตัวและติดตั้งทันที$sizeLabel",
                                    color = LabColors.TextSecondary,
                                    fontSize = 11.sp
                                )
                            }
                            Icon(
                                Icons.Rounded.Download,
                                contentDescription = null,
                                tint = LabColors.Emerald,
                                modifier = Modifier.size(20.dp)
                            )
                        }
                    }
                }

                Row(horizontalArrangement = Arrangement.spacedBy(10.dp), modifier = Modifier.fillMaxWidth()) {
                    MenuTile(
                        modifier = Modifier.weight(1f),
                        icon = Icons.Rounded.Map,
                        title = "แผนที่ส่วนตัว",
                        subtitle = "ด่าน/กล้อง · สแกนเส้นทาง",
                        accent = LabColors.Cyan,
                        onClick = {
                            showMenuSheet = false
                            webViewRef?.loadUrl("$cleanBase/map")
                        }
                    )
                    MenuTile(
                        modifier = Modifier.weight(1f),
                        icon = Icons.Rounded.MonitorWeight,
                        title = "โค้ชลดน้ำหนัก",
                        subtitle = "แคลอรี่ · ถ่ายอาหาร · S400",
                        accent = LabColors.Emerald,
                        onClick = {
                            showMenuSheet = false
                            webViewRef?.loadUrl("$cleanBase/weight")
                        }
                    )
                }

                Row(horizontalArrangement = Arrangement.spacedBy(10.dp), modifier = Modifier.fillMaxWidth()) {
                    MenuTile(
                        modifier = Modifier.weight(1f),
                        icon = Icons.Rounded.Storefront,
                        title = "ฝากขายหน่อยนะ",
                        subtitle = "สต็อกร้าน · เยี่ยมร้าน · บัญชี",
                        accent = LabColors.Amber,
                        onClick = {
                            showMenuSheet = false
                            webViewRef?.loadUrl("$cleanBase/khaidee")
                        }
                    )
                    MenuTile(
                        modifier = Modifier.weight(1f),
                        icon = Icons.Rounded.StickyNote2,
                        title = "Google Keep",
                        subtitle = "โน้ต · เช็กลิสต์",
                        accent = Color(0xFFFBBF24),
                        onClick = {
                            showMenuSheet = false
                            webViewRef?.loadUrl("$cleanBase/keep")
                        }
                    )
                }

                Row(horizontalArrangement = Arrangement.spacedBy(10.dp), modifier = Modifier.fillMaxWidth()) {
                    MenuTile(
                        modifier = Modifier.weight(1f),
                        icon = Icons.Rounded.Bolt,
                        title = "พลังงานไฟฟ้า",
                        subtitle = "PZEM & ค่าไฟ",
                        accent = LabColors.Amber,
                        onClick = {
                            showMenuSheet = false
                            navigateSpaOrLoad("energy")
                        }
                    )
                    MenuTile(
                        modifier = Modifier.weight(1f),
                        icon = Icons.Rounded.Apps,
                        title = "แอปทั้งหมด",
                        subtitle = "รวมเครื่องมือ Lab",
                        accent = LabColors.Cyan,
                        onClick = {
                            showMenuSheet = false
                            webViewRef?.loadUrl("$cleanBase/applications")
                        }
                    )
                }

                Row(horizontalArrangement = Arrangement.spacedBy(10.dp), modifier = Modifier.fillMaxWidth()) {
                    MenuTile(
                        modifier = Modifier.weight(1f),
                        icon = Icons.Rounded.Terminal,
                        title = "Terminal",
                        subtitle = "Shell ควบคุมเครื่อง",
                        accent = Color(0xFFC084FC),
                        onClick = {
                            showMenuSheet = false
                            webViewRef?.loadUrl("$cleanBase/terminal")
                        }
                    )
                    MenuTile(
                        modifier = Modifier.weight(1f),
                        icon = Icons.Rounded.Call,
                        title = "โทรหาวาฮิด (Native)",
                        subtitle = "รับสาย ~3 วิ · Watch 6 HFP",
                        accent = LabColors.Emerald,
                        onClick = {
                            showMenuSheet = false
                            onStartNativeCall("")
                        }
                    )
                }

                Row(horizontalArrangement = Arrangement.spacedBy(10.dp), modifier = Modifier.fillMaxWidth()) {
                    MenuTile(
                        modifier = Modifier.weight(1f),
                        icon = Icons.Rounded.Sync,
                        title = "ซิงก์มือถือ & สุขภาพ",
                        subtitle = "GPS / แบต / Health Connect",
                        accent = LabColors.Rose,
                        onClick = {
                            showMenuSheet = false
                            onTriggerSyncNow()
                            Toast.makeText(context, "🔄 กำลังซิงก์ข้อมูลมือถือ & สุขภาพ...", Toast.LENGTH_SHORT).show()
                        }
                    )
                    MenuTile(
                        modifier = Modifier.weight(1f),
                        icon = Icons.Rounded.Public,
                        title = "Chrome Lab",
                        subtitle = "เบราว์เซอร์บนเซิร์ฟเวอร์",
                        accent = LabColors.Emerald,
                        onClick = {
                            showMenuSheet = false
                            webViewRef?.loadUrl("$cleanBase/lab-browser")
                        }
                    )
                }

                Row(horizontalArrangement = Arrangement.spacedBy(10.dp), modifier = Modifier.fillMaxWidth()) {
                    MenuTile(
                        modifier = Modifier.weight(1f),
                        icon = Icons.Rounded.Settings,
                        title = "ตั้งค่าเว็บระบบ",
                        subtitle = "AI & แจ้งเตือนเซิร์ฟเวอร์",
                        accent = LabColors.TextPrimary,
                        onClick = {
                            showMenuSheet = false
                            navigateSpaOrLoad("settings")
                        }
                    )
                    MenuTile(
                        modifier = Modifier.weight(1f),
                        icon = Icons.Rounded.Shield,
                        title = "ตั้งค่าแอป & Watch",
                        subtitle = "BT Trust / VPN / สุขภาพ",
                        accent = LabColors.Cyan,
                        onClick = {
                            showMenuSheet = false
                            onOpenSettings()
                        }
                    )
                }

                Row(horizontalArrangement = Arrangement.spacedBy(10.dp), modifier = Modifier.fillMaxWidth()) {
                    MenuTile(
                        modifier = Modifier.weight(1f),
                        icon = Icons.Rounded.Refresh,
                        title = "รีเฟรชหน้านี้",
                        subtitle = "โหลดข้อมูลใหม่",
                        accent = LabColors.TextSecondary,
                        onClick = {
                            showMenuSheet = false
                            webViewRef?.reload()
                        }
                    )
                    MenuTile(
                        modifier = Modifier.weight(1f),
                        icon = Icons.Rounded.Fullscreen,
                        title = "โหมดเต็มจอ",
                        subtitle = "ซ่อนแถบเมนูชั่วคราว",
                        accent = LabColors.TextSecondary,
                        onClick = {
                            showMenuSheet = false
                            bottomBarHidden = true
                        }
                    )
                }
            }
        }
    }
}

@Composable
private fun SmartNavTab(
    modifier: Modifier = Modifier,
    icon: ImageVector,
    label: String,
    active: Boolean,
    accent: Color,
    statusDotColor: Color? = null,
    onClick: () -> Unit
) {
    Column(
        horizontalAlignment = Alignment.CenterHorizontally,
        verticalArrangement = Arrangement.Center,
        modifier = modifier
            .fillMaxHeight()
            .clip(RoundedCornerShape(14.dp))
            .clickable(onClick = onClick)
            .padding(horizontal = 2.dp, vertical = 2.dp)
    ) {
        Box(
            contentAlignment = Alignment.Center,
            modifier = Modifier
                .width(52.dp)
                .height(30.dp)
                .clip(RoundedCornerShape(15.dp))
                .background(if (active) accent.copy(alpha = 0.18f) else Color.Transparent)
                .then(
                    if (active) {
                        Modifier.border(1.dp, accent.copy(alpha = 0.45f), RoundedCornerShape(15.dp))
                    } else {
                        Modifier
                    }
                )
        ) {
            Icon(
                imageVector = icon,
                contentDescription = label,
                tint = if (active) accent else LabColors.TextSecondary,
                modifier = Modifier.size(21.dp)
            )
            if (statusDotColor != null) {
                Box(
                    modifier = Modifier
                        .size(8.dp)
                        .clip(CircleShape)
                        .background(statusDotColor)
                        .align(Alignment.TopEnd)
                        .offset(x = (-10).dp, y = 4.dp)
                )
            }
        }
        Spacer(Modifier.height(3.dp))
        Text(
            text = label,
            color = if (active) accent else LabColors.TextSecondary,
            fontSize = 11.5.sp,
            fontWeight = if (active) FontWeight.Bold else FontWeight.Medium,
            maxLines = 1,
            softWrap = false,
            overflow = TextOverflow.Clip
        )
    }
}

@Composable
private fun MenuTile(
    modifier: Modifier = Modifier,
    icon: ImageVector,
    title: String,
    subtitle: String,
    accent: Color,
    onClick: () -> Unit
) {
    Row(
        verticalAlignment = Alignment.CenterVertically,
        horizontalArrangement = Arrangement.spacedBy(10.dp),
        modifier = modifier
            .clip(RoundedCornerShape(14.dp))
            .background(LabColors.SurfaceElevated)
            .border(1.dp, LabColors.Border, RoundedCornerShape(14.dp))
            .clickable(onClick = onClick)
            .padding(horizontal = 12.dp, vertical = 11.dp)
    ) {
        Box(
            contentAlignment = Alignment.Center,
            modifier = Modifier
                .size(36.dp)
                .clip(RoundedCornerShape(10.dp))
                .background(accent.copy(alpha = 0.14f))
        ) {
            Icon(
                imageVector = icon,
                contentDescription = null,
                tint = accent,
                modifier = Modifier.size(20.dp)
            )
        }
        Column(modifier = Modifier.weight(1f)) {
            Text(
                text = title,
                color = LabColors.TextPrimary,
                fontSize = 13.sp,
                fontWeight = FontWeight.SemiBold,
                maxLines = 1,
                overflow = TextOverflow.Ellipsis
            )
            Text(
                text = subtitle,
                color = LabColors.TextSecondary,
                fontSize = 11.sp,
                maxLines = 1,
                overflow = TextOverflow.Ellipsis
            )
        }
    }
}

@Composable
private fun InAppDownloadBanner(
    state: DownloadUiState,
    onCancel: () -> Unit,
    onInstallApk: () -> Unit,
    onDismiss: () -> Unit,
    modifier: Modifier = Modifier
) {
    val accent = when (state.status) {
        DownloadStatus.DOWNLOADING -> LabColors.Cyan
        DownloadStatus.COMPLETED -> LabColors.Emerald
        DownloadStatus.NEEDS_INSTALL_PERMISSION -> LabColors.Amber
        DownloadStatus.FAILED -> LabColors.Rose
        DownloadStatus.IDLE -> LabColors.Cyan
    }

    Surface(
        color = LabColors.Surface.copy(alpha = 0.97f),
        shape = RoundedCornerShape(16.dp),
        shadowElevation = 12.dp,
        modifier = modifier
            .fillMaxWidth()
            .border(1.dp, accent.copy(alpha = 0.6f), RoundedCornerShape(16.dp))
    ) {
        Column(
            modifier = Modifier.padding(horizontal = 14.dp, vertical = 12.dp),
            verticalArrangement = Arrangement.spacedBy(8.dp)
        ) {
            Row(
                verticalAlignment = Alignment.CenterVertically,
                horizontalArrangement = Arrangement.spacedBy(10.dp),
                modifier = Modifier.fillMaxWidth()
            ) {
                Icon(
                    imageVector = when (state.status) {
                        DownloadStatus.DOWNLOADING -> Icons.Rounded.Downloading
                        DownloadStatus.COMPLETED -> if (state.isApk) Icons.Rounded.SystemUpdate else Icons.Rounded.CheckCircle
                        DownloadStatus.NEEDS_INSTALL_PERMISSION -> Icons.Rounded.AdminPanelSettings
                        DownloadStatus.FAILED -> Icons.Rounded.ErrorOutline
                        DownloadStatus.IDLE -> Icons.Rounded.Download
                    },
                    contentDescription = null,
                    tint = accent,
                    modifier = Modifier.size(22.dp)
                )
                Column(modifier = Modifier.weight(1f)) {
                    Text(
                        text = state.fileName.ifBlank { "ดาวน์โหลดไฟล์ Homelab" },
                        color = LabColors.TextPrimary,
                        fontSize = 13.sp,
                        fontWeight = FontWeight.Bold,
                        maxLines = 1,
                        overflow = TextOverflow.Ellipsis
                    )
                    Text(
                        text = state.message,
                        color = LabColors.TextSecondary,
                        fontSize = 11.5.sp,
                        maxLines = 2,
                        overflow = TextOverflow.Ellipsis
                    )
                }
                if (state.status == DownloadStatus.DOWNLOADING) {
                    TextButton(
                        onClick = onCancel,
                        contentPadding = PaddingValues(horizontal = 8.dp, vertical = 4.dp)
                    ) {
                        Text("ยกเลิก", color = LabColors.Rose, fontSize = 12.sp, fontWeight = FontWeight.SemiBold)
                    }
                } else {
                    IconButton(
                        onClick = onDismiss,
                        modifier = Modifier.size(28.dp)
                    ) {
                        Icon(
                            Icons.Rounded.Close,
                            contentDescription = "ปิด",
                            tint = LabColors.TextSecondary,
                            modifier = Modifier.size(18.dp)
                        )
                    }
                }
            }

            if (state.status == DownloadStatus.DOWNLOADING) {
                if (state.totalBytes > 0) {
                    LinearProgressIndicator(
                        progress = { (state.percent / 100f).coerceIn(0f, 1f) },
                        color = LabColors.Cyan,
                        trackColor = LabColors.SurfaceElevated,
                        modifier = Modifier
                            .fillMaxWidth()
                            .height(6.dp)
                            .clip(RoundedCornerShape(3.dp))
                    )
                } else {
                    LinearProgressIndicator(
                        color = LabColors.Cyan,
                        trackColor = LabColors.SurfaceElevated,
                        modifier = Modifier
                            .fillMaxWidth()
                            .height(6.dp)
                            .clip(RoundedCornerShape(3.dp))
                    )
                }
            }

            if ((state.status == DownloadStatus.COMPLETED || state.status == DownloadStatus.NEEDS_INSTALL_PERMISSION) && state.isApk) {
                Button(
                    onClick = onInstallApk,
                    colors = ButtonDefaults.buttonColors(
                        containerColor = if (state.status == DownloadStatus.NEEDS_INSTALL_PERMISSION) LabColors.Amber else LabColors.Emerald,
                        contentColor = LabColors.Background
                    ),
                    shape = RoundedCornerShape(10.dp),
                    contentPadding = PaddingValues(horizontal = 12.dp, vertical = 6.dp),
                    modifier = Modifier.fillMaxWidth()
                ) {
                    Icon(
                        imageVector = if (state.status == DownloadStatus.NEEDS_INSTALL_PERMISSION) Icons.Rounded.Settings else Icons.Rounded.InstallMobile,
                        contentDescription = null,
                        modifier = Modifier.size(16.dp)
                    )
                    Spacer(Modifier.width(6.dp))
                    Text(
                        text = if (state.status == DownloadStatus.NEEDS_INSTALL_PERMISSION) {
                            "เปิดสิทธิ์ติดตั้งแอปที่ไม่รู้จัก"
                        } else {
                            "ติดตั้งอัปเดตทันที"
                        },
                        fontSize = 12.5.sp,
                        fontWeight = FontWeight.Bold
                    )
                }
            }
        }
    }
}
