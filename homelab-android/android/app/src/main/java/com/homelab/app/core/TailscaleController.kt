package com.homelab.app.core

import android.content.Context
import android.net.ConnectivityManager
import kotlinx.coroutines.CoroutineScope
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.SupervisorJob
import kotlinx.coroutines.delay
import kotlinx.coroutines.flow.MutableStateFlow
import kotlinx.coroutines.flow.StateFlow
import kotlinx.coroutines.flow.asStateFlow
import kotlinx.coroutines.launch
import kotlinx.coroutines.sync.Mutex
import kotlinx.coroutines.sync.withLock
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
    private val lifecycleMutex = Mutex()
    private val _state = MutableStateFlow(TunnelUiState())
    val state: StateFlow<TunnelUiState> = _state.asStateFlow()

    @Volatile
    private var networkHookRegistered = false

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
        scope.launch {
            lifecycleMutex.withLock {
                startLocked(vault)
            }
        }
    }

    private fun startLocked(vault: SecureVault) {
        if (vault.directMode) {
            runCatching { Tsbridge.stop() }
            _state.value = TunnelUiState(
                status = TunnelStatus.CONNECTED,
                detail = "โหมดเชื่อมต่อตรง (Direct URL)",
                tailscaleIp = "Direct",
                localProxyUrl = vault.targetUrl
            )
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

        ensureNetworkHook()

        try {
            syncSystemNetwork(forceFlush = false)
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

    fun reconnect(vault: SecureVault) {
        scope.launch {
            lifecycleMutex.withLock {
                AutoAuthClient.invalidateAuthCache()
                runCatching { Tsbridge.stop() }
                _state.value = TunnelUiState(status = TunnelStatus.STOPPED, detail = "กำลังเชื่อมต่อใหม่...")
                startLocked(vault)
            }
        }
    }

    fun resetLogin(vault: SecureVault) {
        scope.launch {
            lifecycleMutex.withLock {
                AutoAuthClient.invalidateAuthCache()
                runCatching { Tsbridge.resetState(stateDir) }
                _state.value = TunnelUiState(status = TunnelStatus.STOPPED, detail = "ล้างบัญชี Tailscale แล้ว")
                startLocked(vault)
            }
        }
    }

    fun stop() {
        scope.launch {
            lifecycleMutex.withLock {
                runCatching { Tsbridge.stop() }
            }
        }
    }

    /** Starts tunnel if needed and suspends until CONNECTED (or timeout). Returns baseUrl or null. */
    suspend fun awaitConnected(vault: SecureVault, timeoutMs: Long = 14_000L): String? {
        if (vault.directMode) {
            start(vault)
            return vault.targetUrl.trimEnd('/').ifBlank { null }
        }
        val cur = _state.value
        if (cur.status == TunnelStatus.CONNECTED && cur.localProxyUrl.isNotBlank()) {
            return cur.localProxyUrl.trimEnd('/')
        }
        start(vault)
        val deadline = System.currentTimeMillis() + timeoutMs
        while (System.currentTimeMillis() < deadline) {
            val st = _state.value
            if (st.status == TunnelStatus.CONNECTED && st.localProxyUrl.isNotBlank()) {
                return st.localProxyUrl.trimEnd('/')
            }
            if (st.status == TunnelStatus.ERROR || st.status == TunnelStatus.NEEDS_LOGIN) {
                return null
            }
            delay(150L)
        }
        return null
    }

    fun getDebugLogs(): String {
        val header = buildString {
            val st = _state.value
            val net = NetworkMonitor.state.value
            appendLine("=== Homelab App Status ===")
            appendLine("status=${st.status} ip=${st.tailscaleIp} proxy=${st.localProxyUrl}")
            appendLine("network=${net.transport} online=${net.online} epoch=${net.epoch}")
            appendLine("detail=${st.detail}")
            appendLine("=== Embedded tsnet / tsbridge Logs ===")
        }
        val tsLogs = runCatching { Tsbridge.getDebugLogs() }.getOrElse { "(unable to read logs: ${it.message})" }
        return header + tsLogs.ifBlank { "(no logs yet)" }
    }

    private fun ensureNetworkHook() {
        if (networkHookRegistered) return
        networkHookRegistered = true
        NetworkMonitor.addListener { snap ->
            scope.launch {
                syncSystemNetwork(forceFlush = snap.online)
            }
        }
    }

    private fun syncSystemNetwork(forceFlush: Boolean) {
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
            if (forceFlush) {
                runCatching { Tsbridge.notifyNetworkChanged() }
            }
        } catch (_: Throwable) {
            runCatching { Tsbridge.setAndroidInterfaces("") }
        }
    }
}
