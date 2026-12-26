package com.homelab.app.core

import android.content.Context
import android.net.ConnectivityManager
import android.net.LinkProperties
import android.net.Network
import android.net.NetworkCapabilities
import android.net.NetworkRequest
import kotlinx.coroutines.flow.MutableStateFlow
import kotlinx.coroutines.flow.StateFlow
import kotlinx.coroutines.flow.asStateFlow
import java.util.concurrent.CopyOnWriteArrayList
import java.util.concurrent.atomic.AtomicBoolean

data class NetworkSnapshot(
    val online: Boolean = true,
    val transport: String = "Unknown",
    val isWifi: Boolean = false,
    val epoch: Long = 0L
)

/**
 * Process-wide reactive network observer.
 * Lets TailscaleController, HomelabBackgroundService (SSE + OfflineQueue), and UI react instantly
 * to Wi-Fi <-> 5G handoffs and pause reconnect loops cleanly while offline to save battery.
 */
object NetworkMonitor {

    private val initialized = AtomicBoolean(false)
    private val _state = MutableStateFlow(NetworkSnapshot())
    val state: StateFlow<NetworkSnapshot> = _state.asStateFlow()

    private val changeListeners = CopyOnWriteArrayList<(NetworkSnapshot) -> Unit>()

    fun init(context: Context) {
        if (!initialized.compareAndSet(false, true)) return
        val appCtx = context.applicationContext
        val cm = appCtx.getSystemService(Context.CONNECTIVITY_SERVICE) as? ConnectivityManager ?: return

        refreshSnapshot(cm, bumpEpoch = false)

        val req = NetworkRequest.Builder()
            .addCapability(NetworkCapabilities.NET_CAPABILITY_INTERNET)
            .build()

        runCatching {
            cm.registerNetworkCallback(req, object : ConnectivityManager.NetworkCallback() {
                override fun onAvailable(network: Network) {
                    refreshSnapshot(cm, bumpEpoch = true)
                }

                override fun onLost(network: Network) {
                    refreshSnapshot(cm, bumpEpoch = true)
                }

                override fun onCapabilitiesChanged(network: Network, caps: NetworkCapabilities) {
                    refreshSnapshot(cm, bumpEpoch = false)
                }

                override fun onLinkPropertiesChanged(network: Network, linkProperties: LinkProperties) {
                    refreshSnapshot(cm, bumpEpoch = true)
                }
            })
        }
    }

    fun addListener(listener: (NetworkSnapshot) -> Unit) {
        changeListeners.addIfAbsent(listener)
    }

    fun removeListener(listener: (NetworkSnapshot) -> Unit) {
        changeListeners.remove(listener)
    }

    private fun refreshSnapshot(cm: ConnectivityManager, bumpEpoch: Boolean) {
        val active = runCatching { cm.activeNetwork }.getOrNull()
        val caps = if (active != null) runCatching { cm.getNetworkCapabilities(active) }.getOrNull() else null
        val hasInternet = caps?.hasCapability(NetworkCapabilities.NET_CAPABILITY_INTERNET) == true
        val isWifi = caps?.hasTransport(NetworkCapabilities.TRANSPORT_WIFI) == true
        val transport = when {
            !hasInternet -> "Offline"
            isWifi -> "Wi-Fi"
            caps?.hasTransport(NetworkCapabilities.TRANSPORT_CELLULAR) == true -> "Mobile"
            caps?.hasTransport(NetworkCapabilities.TRANSPORT_ETHERNET) == true -> "Ethernet"
            caps?.hasTransport(NetworkCapabilities.TRANSPORT_VPN) == true -> "VPN"
            else -> "Other"
        }

        val prev = _state.value
        val changed = prev.online != hasInternet || prev.transport != transport || bumpEpoch
        val next = NetworkSnapshot(
            online = hasInternet,
            transport = transport,
            isWifi = isWifi,
            epoch = if (changed) prev.epoch + 1 else prev.epoch
        )
        _state.value = next
        if (changed) {
            if (prev.transport != transport || (bumpEpoch && hasInternet)) {
                SharedHttpClient.evictIdleConnections()
            }
            for (l in changeListeners) {
                runCatching { l(next) }
            }
        }
    }
}
