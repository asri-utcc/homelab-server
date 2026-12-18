package com.homelab.app.core

import android.content.Context
import android.net.ConnectivityManager
import android.net.LinkProperties
import android.net.Network
import android.net.NetworkCapabilities
import android.net.NetworkRequest
import kotlinx.coroutines.CoroutineScope
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.SupervisorJob
import kotlinx.coroutines.flow.MutableStateFlow
import kotlinx.coroutines.flow.StateFlow
import kotlinx.coroutines.flow.asStateFlow
import kotlinx.coroutines.launch
import org.json.JSONArray
import org.json.JSONObject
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

    @Volatile
    private var networkCallbackRegistered = false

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
        if (mapped == TunnelStatus.STOPPED) {
            _state.value = TunnelUiState(
                status = TunnelStatus.STOPPED,
                detail = detail.orEmpty().ifBlank { "Disconnected" }
            )
        } else {
            _state.value = TunnelUiState(
                status = mapped,
                detail = detail.orEmpty(),
                authUrl = authURL.orEmpty(),
                tailscaleIp = tailscaleIP.orEmpty().ifBlank { prev.tailscaleIp },
                localProxyUrl = localProxyURL.orEmpty().ifBlank { prev.localProxyUrl }
            )
        }
    }

    fun start(vault: SecureVault) {
        if (vault.directMode) {
            scope.launch {
                runCatching { Tsbridge.stop() }
                _state.value = TunnelUiState(
                    status = TunnelStatus.CONNECTED,
                    detail = "โหมดเชื่อมต่อตรง (Direct URL)",
                    tailscaleIp = "Direct",
                    localProxyUrl = vault.targetUrl
                )
            }
            return
        }

        val current = _state.value.status
        if (current == TunnelStatus.STARTING ||
            current == TunnelStatus.CONNECTING ||
            current == TunnelStatus.NEEDS_LOGIN ||
            (current == TunnelStatus.CONNECTED && _state.value.localProxyUrl.isNotBlank() && _state.value.tailscaleIp != "Direct")
        ) {
            return
        }

        _state.value = TunnelUiState(
            status = TunnelStatus.STARTING,
            detail = "กำลังเปิดระบบ Tailscale ภายในแอป..."
        )

        ensureNetworkCallback()

        scope.launch {
            try {
                syncSystemNetwork()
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
            runCatching { Tsbridge.stop() }
            _state.value = TunnelUiState(status = TunnelStatus.STOPPED, detail = "กำลังเชื่อมต่อใหม่...")
            start(vault)
        }
    }

    fun resetLogin(vault: SecureVault) {
        scope.launch {
            runCatching { Tsbridge.resetState(stateDir) }
            _state.value = TunnelUiState(status = TunnelStatus.STOPPED, detail = "ล้างบัญชี Tailscale แล้ว")
            start(vault)
        }
    }

    fun stop() {
        scope.launch {
            runCatching { Tsbridge.stop() }
        }
    }

    fun getDebugLogs(): String {
        val header = buildString {
            val st = _state.value
            appendLine("=== Homelab App Status ===")
            appendLine("status=${st.status} ip=${st.tailscaleIp} proxy=${st.localProxyUrl}")
            appendLine("detail=${st.detail}")
            appendLine("=== Embedded tsnet / tsbridge Logs ===")
        }
        val tsLogs = runCatching { Tsbridge.getDebugLogs() }.getOrElse { "(unable to read logs: ${it.message})" }
        return header + tsLogs.ifBlank { "(no logs yet)" }
    }

    private fun ensureNetworkCallback() {
        if (networkCallbackRegistered) return
        try {
            val cm = appContext.getSystemService(Context.CONNECTIVITY_SERVICE) as? ConnectivityManager ?: return
            val req = NetworkRequest.Builder()
                .addCapability(NetworkCapabilities.NET_CAPABILITY_INTERNET)
                .build()
            cm.registerNetworkCallback(req, object : ConnectivityManager.NetworkCallback() {
                override fun onAvailable(network: Network) {
                    scope.launch { syncSystemNetwork() }
                }

                override fun onLinkPropertiesChanged(network: Network, linkProperties: LinkProperties) {
                    scope.launch { syncSystemNetwork() }
                }
            })
            networkCallbackRegistered = true
        } catch (_: Throwable) {
        }
    }

    private fun syncSystemNetwork() {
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

            val ifArray = JSONArray()
            if (props != null) {
                val cidrs = JSONArray()
                props.linkAddresses.forEach { la ->
                    val host = la.address?.hostAddress?.substringBefore('%')
                    if (!host.isNullOrBlank()) {
                        cidrs.put("$host/${la.prefixLength}")
                    }
                }
                if (cidrs.length() > 0) {
                    val obj = JSONObject().apply {
                        put("name", props.interfaceName ?: "android0")
                        put("mtu", if (props.mtu > 0) props.mtu else 1500)
                        put("cidrs", cidrs)
                    }
                    ifArray.put(obj)
                }
            }
            Tsbridge.setAndroidInterfaces(ifArray.toString())
        } catch (_: Throwable) {
            runCatching { Tsbridge.setAndroidInterfaces("") }
        }
    }
}
