package com.homelab.app

import android.Manifest
import android.app.Activity
import android.content.Intent
import android.content.pm.PackageManager
import android.net.Uri
import android.os.Bundle
import android.webkit.PermissionRequest
import android.webkit.ValueCallback
import androidx.activity.compose.setContent
import androidx.activity.enableEdgeToEdge
import androidx.activity.result.contract.ActivityResultContracts
import androidx.browser.customtabs.CustomTabsIntent
import androidx.compose.runtime.*
import androidx.core.content.ContextCompat
import androidx.fragment.app.FragmentActivity
import com.homelab.app.core.AutoAuthClient
import com.homelab.app.core.BiometricHelper
import com.homelab.app.core.TunnelStatus
import com.homelab.app.ui.*

class MainActivity : FragmentActivity() {

    private var pendingFileCallback: ValueCallback<Array<Uri>>? = null
    private var pendingWebPermission: PermissionRequest? = null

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

    override fun onCreate(savedInstanceState: Bundle?) {
        super.onCreate(savedInstanceState)
        enableEdgeToEdge()

        val app = application as HomelabApp
        val vault = app.vault
        val tailscale = app.tailscale
        val biometricAvailable = BiometricHelper.isAvailable(this)

        setContent {
            HomelabTheme {
                var setupDone by remember { mutableStateOf(vault.setupCompleted) }
                var unlocked by remember {
                    mutableStateOf(!vault.setupCompleted || !vault.biometricEnabled || !biometricAvailable)
                }
                var lockError by remember { mutableStateOf<String?>(null) }
                var showSettings by remember { mutableStateOf(false) }

                val tunnelState by tailscale.state.collectAsState()
                var sessionReadyForProxy by remember { mutableStateOf<String?>(null) }
                var authStatusText by remember { mutableStateOf<String?>(null) }
                var authErrorText by remember { mutableStateOf<String?>(null) }
                var authServerReachable by remember { mutableStateOf(false) }
                var authRetryCount by remember { mutableIntStateOf(0) }

                // Prompt biometric automatically when locked
                LaunchedEffect(setupDone, unlocked) {
                    if (setupDone && !unlocked) {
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

                // Auto-start embedded Tailscale once setup is complete and unlocked
                LaunchedEffect(setupDone, unlocked) {
                    if (setupDone && unlocked) {
                        tailscale.start(vault)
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
                        LockScreen(
                            errorMessage = lockError,
                            onUnlockClick = {
                                lockError = null
                                BiometricHelper.authenticate(
                                    activity = this@MainActivity,
                                    onSuccess = { unlocked = true },
                                    onError = { err -> lockError = err }
                                )
                            }
                        )
                    }

                    showSettings -> {
                        SettingsScreen(
                            vault = vault,
                            tunnelState = tunnelState,
                            biometricAvailable = biometricAvailable,
                            onGetDebugLogs = { tailscale.getDebugLogs() },
                            onSaveAndReconnect = {
                                showSettings = false
                                sessionReadyForProxy = null
                                authErrorText = null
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
                            initialPath = vault.startPath,
                            tunnelState = tunnelState,
                            onOpenExternalUrl = { url -> openCustomTab(url) },
                            onFileChooser = { intent, cb ->
                                pendingFileCallback?.onReceiveValue(null)
                                pendingFileCallback = cb
                                fileChooserLauncher.launch(intent)
                            },
                            onWebPermissionRequest = { req -> handleWebPermission(req) },
                            onOpenSettings = { showSettings = true }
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
