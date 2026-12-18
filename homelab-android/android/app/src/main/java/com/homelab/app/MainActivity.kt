package com.homelab.app

import android.Manifest
import android.app.Activity
import android.content.Intent
import android.content.pm.PackageManager
import android.net.Uri
import android.os.Build
import android.os.Bundle
import android.webkit.PermissionRequest
import android.webkit.ValueCallback
import android.widget.Toast
import androidx.activity.compose.setContent
import androidx.activity.enableEdgeToEdge
import androidx.activity.result.contract.ActivityResultContracts
import androidx.browser.customtabs.CustomTabsIntent
import androidx.compose.runtime.*
import androidx.core.content.ContextCompat
import androidx.fragment.app.FragmentActivity
import androidx.health.connect.client.PermissionController
import androidx.lifecycle.lifecycleScope
import com.homelab.app.core.AutoAuthClient
import com.homelab.app.core.BiometricHelper
import com.homelab.app.core.BluetoothTrustManager
import com.homelab.app.core.HealthConnectAvailability
import com.homelab.app.core.HealthConnectManager
import com.homelab.app.core.HomelabBackgroundService
import com.homelab.app.core.NotificationHelper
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
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.S &&
            ContextCompat.checkSelfPermission(this, Manifest.permission.BLUETOOTH_CONNECT) != PackageManager.PERMISSION_GRANTED
        ) {
            needed.add(Manifest.permission.BLUETOOTH_CONNECT)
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
            runtimePermissionLauncher.launch(arrayOf(Manifest.permission.BLUETOOTH_CONNECT))
        }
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
                healthConnectLauncher.launch(HealthConnectManager.REQUIRED_PERMISSIONS)
            }.onFailure {
                HealthConnectManager.openInstallOrSettings(this@MainActivity)
            }
        }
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
                val bgServiceState by HomelabBackgroundService.status.collectAsState()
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

                // Auto-start embedded Tailscale + Background Notification/Sync Service once unlocked
                LaunchedEffect(setupDone, unlocked) {
                    if (setupDone && unlocked) {
                        tailscale.start(vault)
                        if (!askedInitialPerms) {
                            askedInitialPerms = true
                            requestCoreRuntimePermissions()
                        }
                        if (vault.backgroundServiceEnabled) {
                            HomelabBackgroundService.start(this@MainActivity)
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

                    showSettings -> {
                        SettingsScreen(
                            vault = vault,
                            tunnelState = tunnelState,
                            bgServiceState = bgServiceState,
                            biometricAvailable = biometricAvailable,
                            permissionsRevision = permRev,
                            onGetDebugLogs = { tailscale.getDebugLogs() },
                            onRequestNotificationPermission = { requestNotificationPermissionOnly() },
                            onRequestBluetoothPermission = { requestBluetoothPermissionOnly() },
                            onRequestHealthConnect = { requestHealthConnectAccess() },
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

                    tunnelState.status == TunnelStatus.CONNECTED &&
                        tunnelState.localProxyUrl.isNotBlank() &&
                        sessionReadyForProxy == tunnelState.localProxyUrl -> {
                        WebPortalScreen(
                            baseUrl = tunnelState.localProxyUrl,
                            initialPath = pendingOpenPath ?: vault.startPath,
                            pendingNavigationPath = pendingOpenPath,
                            onConsumedNavigationPath = { pendingOpenPathState.value = null },
                            tunnelState = tunnelState,
                            bgServiceState = bgServiceState,
                            onOpenExternalUrl = { url -> openCustomTab(url) },
                            onFileChooser = { intent, cb ->
                                pendingFileCallback?.onReceiveValue(null)
                                pendingFileCallback = cb
                                fileChooserLauncher.launch(intent)
                            },
                            onWebPermissionRequest = { req -> handleWebPermission(req) },
                            onOpenSettings = { showSettings = true },
                            onRequestNotificationPermission = { requestNotificationPermissionOnly() },
                            onRequestHealthConnect = { requestHealthConnectAccess() },
                            onTriggerSyncNow = {
                                HomelabBackgroundService.start(this@MainActivity)
                                HomelabBackgroundService.triggerSyncNow(this@MainActivity)
                            }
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
            pendingWebPermission = request
            mediaPermissionLauncher.launch(needed.toTypedArray())
        }
    }
}
