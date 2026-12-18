package com.homelab.app.core

import android.content.Context
import android.net.ConnectivityManager
import kotlinx.coroutines.CoroutineScope
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.SupervisorJob
import kotlinx.coroutines.flow.MutableStateFlow
import kotlinx.coroutines.flow.StateFlow
import kotlinx.coroutines.flow.asStateFlow
import kotlinx.coroutines.launch
import tsbridge.StatusListener
import tsbridge.Tsbridge
import java.io.File

enum class TunnelStatus {
    STOPPED,
    STARTING,
    NEEDS_LOGIN,
    CONNECTING,
    CONNECTED,
    ERROR
}

data class TunnelUiState(
    val status: TunnelStatus = TunnelStatus.STOPPED,
    val detail: String = "ยังไม่เชื่อมต่อ",
    val authUrl: String = "",
    val tailscaleIp: String = "",
    val localProxyUrl: String = ""
)

class TailscaleController(private val appContext: Context) {

    private val scope = CoroutineScope(SupervisorJob() + Dispatchers.IO)
    private val _state = MutableStateFlow(TunnelUiState())
    val state: StateFlow<TunnelUiState> = _state.asStateFlow()

    private val stateDir: String
        get() = File(appContext.filesDir, "homelab_tsbridge").apply { mkdirs() }.absolutePath

    private val listener = StatusListener { rawState, detail, authURL, tailscaleIP, localProxyURL ->
        val mapped = when (rawState) {
            "starting" -> TunnelStatus.STARTING
            "needs_login" -> TunnelStatus.NEEDS_LOGIN
            "connecting" -> TunnelStatus.CONNECTING
            "connected" -> TunnelStatus.CONNECTED
            "error" -> TunnelStatus.ERROR
            else -> TunnelStatus.STOPPED
        }
        val prev = _state.value
        _state.value = TunnelUiState(
            status = mapped,
            detail = detail.orEmpty(),
            authUrl = authURL.orEmpty(),
            tailscaleIp = tailscaleIP.orEmpty().ifBlank { prev.tailscaleIp },
            localProxyUrl = localProxyURL.orEmpty().ifBlank { prev.localProxyUrl }
        )
    }

    fun start(vault: SecureVault) {
        if (vault.directMode) {
            _state.value = TunnelUiState(
                status = TunnelStatus.CONNECTED,
                detail = "โหมดเชื่อมต่อตรง (Direct URL)",
                tailscaleIp = "Direct",
                localProxyUrl = vault.targetUrl
            )
            return
        }

        val current = _state.value.status
        if (current == TunnelStatus.CONNECTED && _state.value.localProxyUrl.isNotBlank()) {
            return
        }

        _state.value = TunnelUiState(
            status = TunnelStatus.STARTING,
            detail = "กำลังเปิดระบบ Tailscale ภายในแอป..."
        )

        scope.launch {
            try {
                syncSystemDns()
                Tsbridge.start(
                    stateDir,
                    vault.deviceHostname,
                    vault.tailscaleAuthKey,
                    vault.targetUrl,
                    listener
                )
            } catch (t: Throwable) {
                _state.value = TunnelUiState(
                    status = TunnelStatus.ERROR,
                    detail = "เปิด Tailscale ไม่สำเร็จ: ${t.message ?: t.javaClass.simpleName}"
                )
            }
        }
    }

    fun reconnect(vault: SecureVault) {
        scope.launch {
            try {
                Tsbridge.stop()
            } catch (_: Throwable) {
            }
            _state.value = TunnelUiState(status = TunnelStatus.STOPPED, detail = "กำลังเชื่อมต่อใหม่...")
            start(vault)
        }
    }

    fun resetLogin(vault: SecureVault) {
        scope.launch {
            try {
                Tsbridge.resetState(stateDir)
            } catch (_: Throwable) {
            }
            _state.value = TunnelUiState(status = TunnelStatus.STOPPED, detail = "ล้างบัญชี Tailscale แล้ว")
            start(vault)
        }
    }

    fun stop() {
        scope.launch {
            try {
                Tsbridge.stop()
            } catch (_: Throwable) {
            }
        }
    }

    private fun syncSystemDns() {
        try {
            val cm = appContext.getSystemService(Context.CONNECTIVITY_SERVICE) as? ConnectivityManager
            val network = cm?.activeNetwork
            val props = if (network != null) cm.getLinkProperties(network) else null
            val dnsCsv = props?.dnsServers
                ?.mapNotNull { it.hostAddress }
                ?.filter { it.isNotBlank() }
                ?.joinToString(",")
                .orEmpty()
            Tsbridge.setDNSServers(dnsCsv)
        } catch (_: Throwable) {
            Tsbridge.setDNSServers("8.8.8.8,1.1.1.1")
        }
    }
}
