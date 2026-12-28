package com.homelab.app

import android.Manifest
import android.annotation.SuppressLint
import android.app.Activity
import android.app.NotificationManager
import android.app.role.RoleManager
import android.content.Intent
import android.content.pm.PackageManager
import android.net.Uri
import android.os.Build
import android.os.Bundle
import android.os.PowerManager
import android.provider.ContactsContract
import android.provider.Settings
import android.webkit.PermissionRequest
import android.webkit.ValueCallback
import android.webkit.WebView
import android.widget.Toast
import java.io.File
import androidx.activity.compose.setContent
import androidx.activity.enableEdgeToEdge
import androidx.activity.result.contract.ActivityResultContracts
import androidx.browser.customtabs.CustomTabsIntent
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.runtime.*
import androidx.compose.ui.Modifier
import androidx.core.content.ContextCompat
import androidx.core.content.FileProvider
import androidx.fragment.app.FragmentActivity
import androidx.health.connect.client.PermissionController
import androidx.lifecycle.lifecycleScope
import com.homelab.app.call.CallMode
import com.homelab.app.call.IncomingCallPayload
import com.homelab.app.call.WahidCallService
import com.homelab.app.call.WahidCallWidgetProvider
import com.homelab.app.core.AutoAuthClient
import com.homelab.app.core.BiometricHelper
import com.homelab.app.core.BluetoothTrustManager
import com.homelab.app.core.HealthConnectAvailability
import com.homelab.app.core.HealthConnectManager
import com.homelab.app.core.HomelabBackgroundService
import com.homelab.app.core.InAppDownloadManager
import com.homelab.app.core.NetworkMonitor
import com.homelab.app.core.NotificationHelper
import com.homelab.app.core.WebViewPowerGate
import com.homelab.app.core.PhoneDataProvider
import com.homelab.app.core.TunnelStatus
import com.homelab.app.ui.*
import kotlinx.coroutines.launch

class MainActivity : FragmentActivity() {

    private var pendingFileCallback: ValueCallback<Array<Uri>>? = null
    private var pendingWebPermission: PermissionRequest? = null
    private val pendingOpenPathState = mutableStateOf<String?>(null)
    private val permissionsRevisionState = mutableIntStateOf(0)

    private val fileChooserLauncher = registerForActivityResult(
        ActivityResultContracts.StartActivityForResult()
    ) { result ->
        val cb = pendingFileCallback
        pendingFileCallback = null
        if (cb == null) return@registerForActivityResult

        val uris = if (result.resultCode == Activity.RESULT_OK) {
            val data = result.data
            val clip = data?.clipData
            when {
                clip != null && clip.itemCount > 0 -> {
                    Array(clip.itemCount) { idx -> clip.getItemAt(idx).uri }
                }
                data?.data != null -> arrayOf(data.data!!)
                else -> null
            }
        } else {
            null
        }
        cb.onReceiveValue(uris)
    }

    // <input type="file" accept="image/*" capture> → เปิดกล้องถ่ายตรง (เช่น ถ่ายรูปอาหารในหน้า /weight)
    private var pendingCaptureUri: Uri? = null
    private var pendingCaptureFallback: Intent? = null

    private val takePictureLauncher = registerForActivityResult(
        ActivityResultContracts.TakePicture()
    ) { ok ->
        val cb = pendingFileCallback
        val uri = pendingCaptureUri
        pendingFileCallback = null
        pendingCaptureUri = null
        cb?.onReceiveValue(if (ok && uri != null) arrayOf(uri) else null)
    }

    private val cameraPermissionLauncher = registerForActivityResult(
        ActivityResultContracts.RequestPermission()
    ) { granted ->
        val fallback = pendingCaptureFallback
        pendingCaptureFallback = null
        when {
            granted && fallback != null -> launchCameraCapture(fallback)
            fallback != null -> launchFileChooserSafely(fallback)
            else -> {
                pendingFileCallback?.onReceiveValue(null)
                pendingFileCallback = null
            }
        }
    }

    private fun launchFileChooserSafely(intent: Intent) {
        val launched = runCatching { fileChooserLauncher.launch(intent) }.isSuccess
        if (!launched) {
            pendingFileCallback?.onReceiveValue(null)
            pendingFileCallback = null
            Toast.makeText(this, "ไม่พบแอปสำหรับเลือกไฟล์ในเครื่อง", Toast.LENGTH_SHORT).show()
        }
    }

    private fun launchCameraCapture(fallback: Intent) {
        val ok = runCatching {
            val dir = File(cacheDir, "camera").apply { mkdirs() }
            dir.listFiles()?.filter { System.currentTimeMillis() - it.lastModified() > 86_400_000L }?.forEach { it.delete() }
            val file = File(dir, "capture_${System.currentTimeMillis()}.jpg")
            val uri = FileProvider.getUriForFile(this, "$packageName.fileprovider", file)
            pendingCaptureUri = uri
            takePictureLauncher.launch(uri)
        }.isSuccess
        if (!ok) {
            pendingCaptureUri = null
            launchFileChooserSafely(fallback)
        }
    }

    private fun openWebFileChooser(intent: Intent, cb: ValueCallback<Array<Uri>>, captureImage: Boolean) {
        pendingFileCallback?.onReceiveValue(null)
        pendingFileCallback = cb
        if (!captureImage) {
            launchFileChooserSafely(intent)
            return
        }
        if (ContextCompat.checkSelfPermission(this, Manifest.permission.CAMERA) == PackageManager.PERMISSION_GRANTED) {
            launchCameraCapture(intent)
        } else {
            pendingCaptureFallback = intent
            cameraPermissionLauncher.launch(Manifest.permission.CAMERA)
        }
    }

    private val mediaPermissionLauncher = registerForActivityResult(
        ActivityResultContracts.RequestMultiplePermissions()
    ) { grants ->
        val req = pendingWebPermission
        pendingWebPermission = null
        if (req == null) return@registerForActivityResult

        val granted = grants.values.any { it }
        if (granted) {
            req.grant(req.resources)
        } else {
            req.deny()
        }
    }

    private val runtimePermissionLauncher = registerForActivityResult(
        ActivityResultContracts.RequestMultiplePermissions()
    ) { _ ->
        permissionsRevisionState.intValue++
        val app = application as HomelabApp
        if (app.vault.setupCompleted && app.vault.backgroundServiceEnabled) {
            HomelabBackgroundService.start(this)
            HomelabBackgroundService.triggerSyncNow(this)
        }
    }

    private val roleLauncher = registerForActivityResult(
        ActivityResultContracts.StartActivityForResult()
    ) { _ ->
        permissionsRevisionState.intValue++
        if (isCallRedirectionRoleHeld()) {
            Toast.makeText(this, "⌚ เปิดสิทธิ์ดักเบอร์นาฬิกา REDMI Watch 6 สำเร็จแล้วขอรับ!", Toast.LENGTH_LONG).show()
        } else {
            Toast.makeText(this, "ยังไม่ได้เลือก Homelab เป็นตัวจัดการดักสายโทรออก (Call Redirection)", Toast.LENGTH_SHORT).show()
        }
    }

    private val healthConnectLauncher = registerForActivityResult(
        PermissionController.createRequestPermissionResultContract()
    ) { granted ->
        permissionsRevisionState.intValue++
        if (granted.isNotEmpty()) {
            Toast.makeText(this, "🩺 เชื่อม Health Connect สำเร็จ กำลังซิงก์ข้อมูลสุขภาพ...", Toast.LENGTH_SHORT).show()
            HomelabBackgroundService.triggerSyncNow(this)
        } else {
            Toast.makeText(this, "ยังไม่ได้อนุญาตสิทธิ์อ่านข้อมูลจาก Health Connect", Toast.LENGTH_SHORT).show()
        }
    }

    override fun onStart() {
        super.onStart()
        WebViewPowerGate.onAppVisible()
    }

    override fun onStop() {
        super.onStop()
        if (!isChangingConfigurations) WebViewPowerGate.onAppHidden()
    }

    override fun onResume() {
        super.onResume()
        permissionsRevisionState.intValue++
        InAppDownloadManager.resumePendingApkInstallIfAllowed(this)
    }

    override fun onNewIntent(intent: Intent) {
        super.onNewIntent(intent)
        setIntent(intent)
        extractOpenPath(intent)?.let { path ->
            pendingOpenPathState.value = path
        }
    }

    private fun extractOpenPath(intent: Intent?): String? {
        val raw = intent?.getStringExtra(NotificationHelper.EXTRA_OPEN_PATH)?.trim().orEmpty()
        return raw.ifBlank { null }
    }

    fun requestCoreRuntimePermissions() {
        val needed = mutableListOf<String>()
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.TIRAMISU &&
            ContextCompat.checkSelfPermission(this, Manifest.permission.POST_NOTIFICATIONS) != PackageManager.PERMISSION_GRANTED
        ) {
            needed.add(Manifest.permission.POST_NOTIFICATIONS)
        }
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.S) {
            if (ContextCompat.checkSelfPermission(this, Manifest.permission.BLUETOOTH_CONNECT) != PackageManager.PERMISSION_GRANTED) {
                needed.add(Manifest.permission.BLUETOOTH_CONNECT)
            }
            if (ContextCompat.checkSelfPermission(this, Manifest.permission.BLUETOOTH_SCAN) != PackageManager.PERMISSION_GRANTED) {
                needed.add(Manifest.permission.BLUETOOTH_SCAN)
            }
        }
        if (ContextCompat.checkSelfPermission(this, Manifest.permission.ACCESS_FINE_LOCATION) != PackageManager.PERMISSION_GRANTED) {
            needed.add(Manifest.permission.ACCESS_FINE_LOCATION)
            needed.add(Manifest.permission.ACCESS_COARSE_LOCATION)
        }
        if (needed.isNotEmpty()) {
            runtimePermissionLauncher.launch(needed.distinct().toTypedArray())
        }
    }

    fun requestNotificationPermissionOnly() {
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.TIRAMISU) {
            runtimePermissionLauncher.launch(arrayOf(Manifest.permission.POST_NOTIFICATIONS))
        }
    }

    fun requestBluetoothPermissionOnly() {
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.S) {
            runtimePermissionLauncher.launch(
                arrayOf(
                    Manifest.permission.BLUETOOTH_CONNECT,
                    Manifest.permission.BLUETOOTH_SCAN
                )
            )
        }
    }

    fun requestPhoneDataPermissions() {
        val perms = PhoneDataProvider.runtimePermissionsToRequest()
        runtimePermissionLauncher.launch(perms)
    }

    fun openAllFilesAccessSettings() {
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.R) {
            runCatching {
                val intent = Intent(Settings.ACTION_MANAGE_APP_ALL_FILES_ACCESS_PERMISSION).apply {
                    data = Uri.parse("package:$packageName")
                }
                startActivity(intent)
                return
            }.onFailure {
                runCatching {
                    startActivity(Intent(Settings.ACTION_MANAGE_ALL_FILES_ACCESS_PERMISSION))
                    return
                }
            }
        }
        requestPhoneDataPermissions()
    }

    fun requestHealthConnectAccess() {
        val avail = HealthConnectManager.getAvailability(this)
        if (avail != HealthConnectAvailability.AVAILABLE) {
            Toast.makeText(
                this,
                "กรุณาติดตั้งหรืออัปเดตแอป Health Connect จาก Play Store ก่อนขอรับ",
                Toast.LENGTH_LONG
            ).show()
            HealthConnectManager.openInstallOrSettings(this)
            return
        }
        lifecycleScope.launch {
            runCatching {
                healthConnectLauncher.launch(HealthConnectManager.ALL_PERMISSIONS_WITH_BACKGROUND)
            }.onFailure {
                runCatching {
                    healthConnectLauncher.launch(HealthConnectManager.REQUIRED_PERMISSIONS)
                }.onFailure {
                    HealthConnectManager.openInstallOrSettings(this@MainActivity)
                }
            }
        }
    }

    fun isCallRedirectionRoleHeld(): Boolean {
        if (Build.VERSION.SDK_INT < Build.VERSION_CODES.Q) return false
        return runCatching {
            val rm = getSystemService(RoleManager::class.java)
            rm?.isRoleHeld(RoleManager.ROLE_CALL_REDIRECTION) == true
        }.getOrDefault(false)
    }

    fun requestCallRedirectionRole() {
        if (Build.VERSION.SDK_INT < Build.VERSION_CODES.Q) {
            Toast.makeText(this, "ฟีเจอร์ดักเบอร์นาฬิกาต้องใช้ Android 10 ขึ้นไปขอรับ", Toast.LENGTH_SHORT).show()
            return
        }
        runCatching {
            val rm = getSystemService(RoleManager::class.java)
            if (rm != null && rm.isRoleAvailable(RoleManager.ROLE_CALL_REDIRECTION)) {
                roleLauncher.launch(rm.createRequestRoleIntent(RoleManager.ROLE_CALL_REDIRECTION))
            } else {
                Toast.makeText(this, "เครื่องนี้ไม่รองรับบทบาท Call Redirection", Toast.LENGTH_SHORT).show()
            }
        }.onFailure {
            Toast.makeText(this, "เปิดหน้าขอสิทธิ์ไม่สำเร็จ: ${it.message}", Toast.LENGTH_SHORT).show()
        }
    }

    fun openInsertWatchContact(number: String, contactName: String) {
        runCatching {
            val intent = Intent(ContactsContract.Intents.Insert.ACTION).apply {
                type = ContactsContract.RawContacts.CONTENT_TYPE
                putExtra(ContactsContract.Intents.Insert.NAME, contactName)
                putExtra(ContactsContract.Intents.Insert.PHONE, number)
                putExtra(ContactsContract.Intents.Insert.NOTES, "เบอร์จำลองสำหรับโทรหาวาฮิด (Homelab) จากนาฬิกา REDMI Watch 6 — เสียค่าโทร 0 บาท")
            }
            startActivity(intent)
        }.onFailure {
            Toast.makeText(this, "เปิดแอปรายชื่อไม่สำเร็จ กรุณาบันทึกเบอร์ $number ด้วยตนเองขอรับ", Toast.LENGTH_LONG).show()
        }
    }

    fun pinWahidCallWidget() {
        val ok = WahidCallWidgetProvider.requestPinWidget(this)
        if (ok) {
            Toast.makeText(this, "📌 กำลังเพิ่มปุ่ม Widget โทรหาวาฮิดบนหน้าจอโฮม...", Toast.LENGTH_SHORT).show()
        } else {
            Toast.makeText(this, "กรุณากดค้างที่หน้าจอโฮม → Widgets → เลือก 'โทรหาวาฮิด (Homelab)' ขอรับ", Toast.LENGTH_LONG).show()
        }
    }

    fun isIgnoringBatteryOptimizationsCompat(): Boolean {
        val pm = getSystemService(PowerManager::class.java) ?: return true
        return runCatching { pm.isIgnoringBatteryOptimizations(packageName) }.getOrDefault(false)
    }

    @SuppressLint("BatteryLife")
    fun requestIgnoreBatteryOptimizations() {
        val opened = runCatching {
            val intent = Intent(Settings.ACTION_REQUEST_IGNORE_BATTERY_OPTIMIZATIONS).apply {
                data = Uri.parse("package:$packageName")
            }
            startActivity(intent)
        }.isSuccess
        if (!opened) {
            runCatching {
                startActivity(Intent(Settings.ACTION_IGNORE_BATTERY_OPTIMIZATION_SETTINGS))
            }
        }
    }

    fun clearWebViewCacheAndData() {
        runCatching {
            WebView(this).apply {
                clearCache(true)
                destroy()
            }
            Toast.makeText(this, "🧹 ล้างแคช WebView เรียบร้อยแล้ว", Toast.LENGTH_SHORT).show()
        }.onFailure {
            Toast.makeText(this, "ล้างแคชไม่สำเร็จ: ${it.message}", Toast.LENGTH_SHORT).show()
        }
    }

    fun canUseFullScreenIntentCompat(): Boolean {
        if (Build.VERSION.SDK_INT < Build.VERSION_CODES.UPSIDE_DOWN_CAKE) return true
        return runCatching {
            val nm = getSystemService(NotificationManager::class.java)
            nm?.canUseFullScreenIntent() != false
        }.getOrDefault(true)
    }

    fun openFullScreenIntentSettings() {
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.UPSIDE_DOWN_CAKE) {
            runCatching {
                val intent = Intent(Settings.ACTION_MANAGE_APP_USE_FULL_SCREEN_INTENT).apply {
                    data = Uri.parse("package:$packageName")
                }
                startActivity(intent)
                return
            }
        }
        runCatching {
            val intent = Intent(Settings.ACTION_APPLICATION_DETAILS_SETTINGS).apply {
                data = Uri.parse("package:$packageName")
            }
            startActivity(intent)
        }
    }

    fun startNativeWahidCall(modeStr: String? = null) {
        val mode = modeStr?.takeIf { it.isNotBlank() }?.let { CallMode.fromString(it) }
        WahidCallService.startOutgoingCall(this, mode = mode, fromWatch = false)
    }

    fun triggerTestIncomingWahidCall() {
        WahidCallService.handleIncomingCall(
            context = this,
            payload = IncomingCallPayload(
                callId = "test_${System.currentTimeMillis()}",
                callerName = "วาฮิด (Homelab)",
                title = "📞 ทดสอบสายเรียกเข้าจากวาฮิด",
                reason = "ทดสอบระบบสายเข้าเต็มจอและแจ้งเตือนข้อมือ",
                summary = "ทดสอบสายเรียกเข้าจากบ่าววาฮิดครับ นายท่าน กดรับสายเพื่อเริ่มสนทนาในโหมดฟรีได้เลยขอรับ",
                urgency = "important",
                mode = CallMode.LITE,
                category = "test"
            )
        )
    }

    override fun onCreate(savedInstanceState: Bundle?) {
        super.onCreate(savedInstanceState)
        enableEdgeToEdge()

        extractOpenPath(intent)?.let { pendingOpenPathState.value = it }

        val app = application as HomelabApp
        val vault = app.vault
        val tailscale = app.tailscale
        val biometricAvailable = BiometricHelper.isAvailable(this)

        // Check Bluetooth Device Trust (e.g. REDMI Watch 6 connected) right on launch
        val trustedAtLaunch = if (vault.setupCompleted) {
            BluetoothTrustManager.findActiveTrustedDevice(this, vault)
        } else {
            null
        }
        if (trustedAtLaunch != null && vault.biometricEnabled) {
            Toast.makeText(
                this,
                "⌚ ปลดล็อกอัตโนมัติผ่าน ${trustedAtLaunch.name}",
                Toast.LENGTH_SHORT
            ).show()
        }

        setContent {
            HomelabTheme {
                var setupDone by remember { mutableStateOf(vault.setupCompleted) }
                var unlocked by remember {
                    mutableStateOf(
                        !vault.setupCompleted ||
                            !vault.biometricEnabled ||
                            !biometricAvailable ||
                            trustedAtLaunch != null
                    )
                }
                var lockError by remember { mutableStateOf<String?>(null) }
                var showSettings by remember { mutableStateOf(false) }
                var askedInitialPerms by remember { mutableStateOf(false) }

                val tunnelState by tailscale.state.collectAsState()
                val networkState by NetworkMonitor.state.collectAsState()
                val bgServiceState by HomelabBackgroundService.status.collectAsState()
                val appUpdateState by InAppDownloadManager.updateState.collectAsState()
                val downloadState by InAppDownloadManager.downloadState.collectAsState()
                val pendingOpenPath by pendingOpenPathState
                val permRev by permissionsRevisionState

                var sessionReadyForProxy by remember { mutableStateOf<String?>(null) }
                var authStatusText by remember { mutableStateOf<String?>(null) }
                var authErrorText by remember { mutableStateOf<String?>(null) }
                var authServerReachable by remember { mutableStateOf(false) }
                var authRetryCount by remember { mutableIntStateOf(0) }

                // Prompt biometric automatically when locked (only if no trusted Bluetooth watch connected)
                LaunchedEffect(setupDone, unlocked) {
                    if (setupDone && !unlocked) {
                        val activeWatch = BluetoothTrustManager.findActiveTrustedDevice(this@MainActivity, vault)
                        if (activeWatch != null) {
                            Toast.makeText(
                                this@MainActivity,
                                "⌚ ปลดล็อกอัตโนมัติผ่าน ${activeWatch.name}",
                                Toast.LENGTH_SHORT
                            ).show()
                            lockError = null
                            unlocked = true
                        } else {
                            BiometricHelper.authenticate(
                                activity = this@MainActivity,
                                onSuccess = {
                                    lockError = null
                                    unlocked = true
                                },
                                onError = { err ->
                                    lockError = err
                                }
                            )
                        }
                    }
                }

                // Auto-start embedded Tailscale once unlocked (delay BackgroundService until ensureSession completes to prevent login race / 429)
                LaunchedEffect(setupDone, unlocked) {
                    if (setupDone && unlocked) {
                        tailscale.start(vault)
                        if (!askedInitialPerms) {
                            askedInitialPerms = true
                            requestCoreRuntimePermissions()
                        }
                    }
                }

                // Auto-login to lab-dashboard once tunnel/direct URL is ready
                LaunchedEffect(tunnelState.status, tunnelState.localProxyUrl, authRetryCount) {
                    if (tunnelState.status == TunnelStatus.CONNECTED && tunnelState.localProxyUrl.isNotBlank()) {
                        if (sessionReadyForProxy != tunnelState.localProxyUrl) {
                            authErrorText = null
                            authServerReachable = false
                            authStatusText = "กำลังตรวจสอบการเชื่อมต่อและล็อกอิน..."
                            val res = AutoAuthClient.ensureSession(
                                baseUrl = tunnelState.localProxyUrl,
                                savedPassword = vault.dashboardPassword
                            )
                            authServerReachable = res.serverReachable
                            if (res.authenticated || (res.serverReachable && vault.dashboardPassword.isBlank())) {
                                authStatusText = res.message
                                authErrorText = null
                                sessionReadyForProxy = tunnelState.localProxyUrl
                                if (vault.backgroundServiceEnabled) {
                                    HomelabBackgroundService.start(this@MainActivity)
                                    HomelabBackgroundService.triggerSyncNow(this@MainActivity)
                                }
                            } else {
                                authStatusText = null
                                authErrorText = res.message
                            }
                        }
                    } else {
                        sessionReadyForProxy = null
                        authStatusText = null
                        authErrorText = null
                        authServerReachable = false
                    }
                }

                val portalReady = tunnelState.status == TunnelStatus.CONNECTED &&
                    tunnelState.localProxyUrl.isNotBlank() &&
                    sessionReadyForProxy == tunnelState.localProxyUrl

                Box(modifier = Modifier.fillMaxSize()) {
                    when {
                        !setupDone -> {
                            SetupScreen(
                                vault = vault,
                                biometricAvailable = biometricAvailable,
                                onFinishSetup = {
                                    setupDone = true
                                    unlocked = true
                                }
                            )
                        }

                        !unlocked -> {
                            val configuredWatchNames = vault.trustedBtDevices.joinToString(", ") { it.name }
                            LockScreen(
                                errorMessage = lockError,
                                trustedWatchHint = if (vault.bluetoothTrustEnabled && configuredWatchNames.isNotBlank()) {
                                    "ไม่พบ $configuredWatchNames เชื่อมต่ออยู่ — ยืนยันตัวตนด้วยลายนิ้วมือ"
                                } else null,
                                onUnlockClick = {
                                    val watchNow = BluetoothTrustManager.findActiveTrustedDevice(this@MainActivity, vault)
                                    if (watchNow != null) {
                                        Toast.makeText(
                                            this@MainActivity,
                                            "⌚ ปลดล็อกอัตโนมัติผ่าน ${watchNow.name}",
                                            Toast.LENGTH_SHORT
                                        ).show()
                                        lockError = null
                                        unlocked = true
                                    } else {
                                        lockError = null
                                        BiometricHelper.authenticate(
                                            activity = this@MainActivity,
                                            onSuccess = { unlocked = true },
                                            onError = { err -> lockError = err }
                                        )
                                    }
                                }
                            )
                        }

                        portalReady -> {
                            // Keep WebPortalScreen mounted even while Settings overlay is open -> 0ms close, zero WebView leak!
                            WebPortalScreen(
                                vault = vault,
                                baseUrl = tunnelState.localProxyUrl,
                                initialPath = pendingOpenPath ?: vault.startPath,
                                pendingNavigationPath = pendingOpenPath,
                                onConsumedNavigationPath = { pendingOpenPathState.value = null },
                                tunnelState = tunnelState,
                                networkState = networkState,
                                bgServiceState = bgServiceState,
                                settingsOverlayVisible = showSettings,
                                onReconnectTunnel = { tailscale.reconnect(vault) },
                                onOpenExternalUrl = { url -> openCustomTab(url) },
                                onFileChooser = { intent, cb, captureImage -> openWebFileChooser(intent, cb, captureImage) },
                                onWebPermissionRequest = { req -> handleWebPermission(req) },
                                onOpenSettings = { showSettings = true },
                                onRequestNotificationPermission = { requestNotificationPermissionOnly() },
                                onRequestBluetoothPermission = { requestBluetoothPermissionOnly() },
                                onRequestHealthConnect = { requestHealthConnectAccess() },
                                onTriggerSyncNow = {
                                    HomelabBackgroundService.start(this@MainActivity)
                                    HomelabBackgroundService.triggerSyncNow(this@MainActivity)
                                },
                                onStartNativeCall = { mode -> startNativeWahidCall(mode) }
                            )
                        }

                        else -> {
                            ConnectingScreen(
                                tunnelState = tunnelState,
                                authStatusText = authStatusText,
                                authErrorText = authErrorText,
                                authServerReachable = authServerReachable,
                                isDirectMode = vault.directMode,
                                onGetDebugLogs = { tailscale.getDebugLogs() },
                                onOpenAuthUrl = { url -> openCustomTab(url) },
                                onSwitchToEmbeddedTailscale = {
                                    vault.directMode = false
                                    if (vault.targetUrl.contains("192.168.1.123")) {
                                        vault.targetUrl = com.homelab.app.core.SecureVault.DEFAULT_TARGET_URL
                                    }
                                    sessionReadyForProxy = null
                                    authErrorText = null
                                    tailscale.reconnect(vault)
                                },
                                onOpenWebAnyway = {
                                    if (tunnelState.localProxyUrl.isNotBlank()) {
                                        authErrorText = null
                                        sessionReadyForProxy = tunnelState.localProxyUrl
                                    }
                                },
                                onRetry = {
                                    if (tunnelState.status == TunnelStatus.CONNECTED && tunnelState.localProxyUrl.isNotBlank()) {
                                        authErrorText = null
                                        authRetryCount++
                                    } else {
                                        authErrorText = null
                                        tailscale.reconnect(vault)
                                    }
                                },
                                onOpenSettings = { showSettings = true }
                            )
                        }
                    }

                    if (setupDone && unlocked && showSettings) {
                        SettingsScreen(
                            vault = vault,
                            tunnelState = tunnelState,
                            networkState = networkState,
                            bgServiceState = bgServiceState,
                            appUpdateState = appUpdateState,
                            downloadState = downloadState,
                            biometricAvailable = biometricAvailable,
                            permissionsRevision = permRev,
                            isCallRedirectionGranted = isCallRedirectionRoleHeld(),
                            canUseFullScreenIntent = canUseFullScreenIntentCompat(),
                            isBatteryOptimizationIgnored = isIgnoringBatteryOptimizationsCompat(),
                            onRequestIgnoreBatteryOptimizations = { requestIgnoreBatteryOptimizations() },
                            onFlushOfflineQueue = {
                                HomelabBackgroundService.flushOfflineQueue(this@MainActivity)
                                Toast.makeText(this@MainActivity, "📤 กำลังส่งคิวออฟไลน์ขึ้น Homelab...", Toast.LENGTH_SHORT).show()
                            },
                            onClearWebViewCache = { clearWebViewCacheAndData() },
                            onGetDebugLogs = { tailscale.getDebugLogs() },
                            onCheckAppUpdate = {
                                val base = tunnelState.localProxyUrl
                                if (base.isBlank()) {
                                    Toast.makeText(this@MainActivity, "รอท่อ Tailscale เชื่อมต่อก่อนขอรับ", Toast.LENGTH_SHORT).show()
                                } else {
                                    InAppDownloadManager.checkForAppUpdate(base, vault) { st ->
                                        val msg = when {
                                            st.error != null -> "ตรวจอัปเดตไม่สำเร็จ: ${st.error}"
                                            st.hasUpdate -> "✨ พบเวอร์ชันใหม่ v${st.latestVersion} พร้อมติดตั้ง!"
                                            st.latestVersion != null -> "✅ ใช้เวอร์ชันล่าสุดแล้ว (v${st.currentVersion})"
                                            else -> "ไม่พบไฟล์ APK บนเซิร์ฟเวอร์"
                                        }
                                        Toast.makeText(this@MainActivity, msg, Toast.LENGTH_SHORT).show()
                                    }
                                }
                            },
                            onDownloadAppUpdate = { path, fileName ->
                                val base = tunnelState.localProxyUrl
                                if (base.isBlank()) {
                                    Toast.makeText(this@MainActivity, "รอท่อ Tailscale เชื่อมต่อก่อนขอรับ", Toast.LENGTH_SHORT).show()
                                } else {
                                    InAppDownloadManager.startDownload(
                                        context = this@MainActivity,
                                        localBaseUrl = base,
                                        vault = vault,
                                        rawUrl = path,
                                        suggestedFileName = fileName
                                    )
                                }
                            },
                            onInstallDownloadedApk = {
                                InAppDownloadManager.installDownloadedApk(this@MainActivity)
                            },
                            onCancelDownload = {
                                InAppDownloadManager.cancelDownload(this@MainActivity)
                            },
                            onRequestNotificationPermission = { requestNotificationPermissionOnly() },
                            onRequestBluetoothPermission = { requestBluetoothPermissionOnly() },
                            onRequestHealthConnect = { requestHealthConnectAccess() },
                            onRequestPhoneDataPermissions = { requestPhoneDataPermissions() },
                            onOpenAllFilesAccess = { openAllFilesAccessSettings() },
                            onTriggerPhotoIndexSync = {
                                HomelabBackgroundService.start(this@MainActivity)
                                HomelabBackgroundService.triggerPhotoIndexSync(this@MainActivity)
                                Toast.makeText(this@MainActivity, "📸 กำลังซิงก์ดัชนีรูปภาพ + OCR ขึ้น Homelab...", Toast.LENGTH_SHORT).show()
                            },
                            onRequestCallRedirectionRole = { requestCallRedirectionRole() },
                            onInsertWatchContact = { num, name -> openInsertWatchContact(num, name) },
                            onPinCallWidget = { pinWahidCallWidget() },
                            onOpenFullScreenSettings = { openFullScreenIntentSettings() },
                            onTestIncomingCall = { triggerTestIncomingWahidCall() },
                            onStartNativeCall = { mode -> startNativeWahidCall(mode) },
                            onTriggerSyncNow = {
                                HomelabBackgroundService.start(this@MainActivity)
                                HomelabBackgroundService.triggerSyncNow(this@MainActivity)
                                Toast.makeText(this@MainActivity, "🔄 กำลังซิงก์มือถือ & Health Connect...", Toast.LENGTH_SHORT).show()
                            },
                            onSaveAndReconnect = {
                                showSettings = false
                                sessionReadyForProxy = null
                                authErrorText = null
                                if (vault.backgroundServiceEnabled) {
                                    HomelabBackgroundService.start(this@MainActivity)
                                } else {
                                    HomelabBackgroundService.stop(this@MainActivity)
                                }
                                tailscale.reconnect(vault)
                            },
                            onResetTailscale = {
                                showSettings = false
                                sessionReadyForProxy = null
                                authErrorText = null
                                tailscale.resetLogin(vault)
                            },
                            onClose = { showSettings = false }
                        )
                    }
                }
            }
        }
    }

    private fun openCustomTab(url: String) {
        try {
            val customTabs = CustomTabsIntent.Builder().setShowTitle(true).build()
            customTabs.launchUrl(this, Uri.parse(url))
        } catch (_: Throwable) {
            runCatching {
                startActivity(Intent(Intent.ACTION_VIEW, Uri.parse(url)))
            }
        }
    }

    private fun handleWebPermission(request: PermissionRequest) {
        val needed = mutableListOf<String>()
        if (request.resources.contains(PermissionRequest.RESOURCE_AUDIO_CAPTURE)) {
            if (ContextCompat.checkSelfPermission(this, Manifest.permission.RECORD_AUDIO) != PackageManager.PERMISSION_GRANTED) {
                needed.add(Manifest.permission.RECORD_AUDIO)
            }
        }
        if (request.resources.contains(PermissionRequest.RESOURCE_VIDEO_CAPTURE)) {
            if (ContextCompat.checkSelfPermission(this, Manifest.permission.CAMERA) != PackageManager.PERMISSION_GRANTED) {
                needed.add(Manifest.permission.CAMERA)
            }
        }
        if (needed.isEmpty()) {
            runOnUiThread { request.grant(request.resources) }
        } else {
            pendingWebPermission?.let { old -> runCatching { old.deny() } }
            pendingWebPermission = request
            mediaPermissionLauncher.launch(needed.toTypedArray())
        }
    }
}
