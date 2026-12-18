package com.homelab.app.core

import android.Manifest
import android.annotation.SuppressLint
import android.bluetooth.BluetoothAdapter
import android.bluetooth.BluetoothDevice
import android.bluetooth.BluetoothManager
import android.bluetooth.BluetoothProfile
import android.content.BroadcastReceiver
import android.content.Context
import android.content.Intent
import android.content.IntentFilter
import android.content.pm.PackageManager
import android.os.Build
import androidx.core.content.ContextCompat
import java.util.concurrent.ConcurrentHashMap

data class BtDeviceInfo(
    val name: String,
    val address: String,
    val bonded: Boolean,
    val connected: Boolean,
    val isWearable: Boolean,
    val isRedmiWatch6: Boolean
)

object BluetoothTrustManager {

    private val liveAclState = ConcurrentHashMap<String, Boolean>()
    @Volatile
    private var receiverRegistered = false

    fun hasConnectPermission(context: Context): Boolean {
        return if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.S) {
            ContextCompat.checkSelfPermission(context, Manifest.permission.BLUETOOTH_CONNECT) ==
                PackageManager.PERMISSION_GRANTED
        } else {
            true
        }
    }

    fun registerAclReceiver(context: Context) {
        if (receiverRegistered) return
        receiverRegistered = true
        val filter = IntentFilter().apply {
            addAction(BluetoothDevice.ACTION_ACL_CONNECTED)
            addAction(BluetoothDevice.ACTION_ACL_DISCONNECTED)
            addAction(BluetoothDevice.ACTION_ACL_DISCONNECT_REQUESTED)
        }
        val receiver = object : BroadcastReceiver() {
            override fun onReceive(ctx: Context?, intent: Intent?) {
                val action = intent?.action ?: return
                val dev: BluetoothDevice? = if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.TIRAMISU) {
                    intent.getParcelableExtra(BluetoothDevice.EXTRA_DEVICE, BluetoothDevice::class.java)
                } else {
                    @Suppress("DEPRECATION")
                    intent.getParcelableExtra(BluetoothDevice.EXTRA_DEVICE)
                }
                val addr = dev?.address?.uppercase() ?: return
                when (action) {
                    BluetoothDevice.ACTION_ACL_CONNECTED -> liveAclState[addr] = true
                    BluetoothDevice.ACTION_ACL_DISCONNECTED,
                    BluetoothDevice.ACTION_ACL_DISCONNECT_REQUESTED -> liveAclState[addr] = false
                }
            }
        }
        runCatching {
            if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.TIRAMISU) {
                context.applicationContext.registerReceiver(receiver, filter, Context.RECEIVER_EXPORTED)
            } else {
                @Suppress("UnspecifiedRegisterReceiverFlag")
                context.applicationContext.registerReceiver(receiver, filter)
            }
        }
    }

    @SuppressLint("MissingPermission")
    private fun getGattConnectedAddresses(context: Context): Set<String> {
        if (!hasConnectPermission(context)) return emptySet()
        val bm = context.getSystemService(Context.BLUETOOTH_SERVICE) as? BluetoothManager ?: return emptySet()
        val set = mutableSetOf<String>()
        runCatching {
            bm.getConnectedDevices(BluetoothProfile.GATT).forEach { it.address?.let { a -> set.add(a.uppercase()) } }
        }
        runCatching {
            bm.getConnectedDevices(BluetoothProfile.GATT_SERVER).forEach { it.address?.let { a -> set.add(a.uppercase()) } }
        }
        return set
    }

    private fun isDeviceConnectedViaReflection(device: BluetoothDevice): Boolean {
        return try {
            val method = device.javaClass.getMethod("isConnected")
            (method.invoke(device) as? Boolean) == true
        } catch (_: Throwable) {
            false
        }
    }

    @SuppressLint("MissingPermission")
    fun listDevices(context: Context): List<BtDeviceInfo> {
        if (!hasConnectPermission(context)) return emptyList()
        val bm = context.getSystemService(Context.BLUETOOTH_SERVICE) as? BluetoothManager ?: return emptyList()
        val adapter: BluetoothAdapter = bm.adapter ?: return emptyList()
        if (!adapter.isEnabled) return emptyList()

        val gattConnected = getGattConnectedAddresses(context)
        val byAddr = linkedMapOf<String, BtDeviceInfo>()

        fun addDev(dev: BluetoothDevice, bonded: Boolean, forceConnected: Boolean = false) {
            val addr = dev.address?.uppercase().orEmpty()
            if (addr.isBlank()) return
            val name = runCatching { dev.name }.getOrNull()?.trim().orEmpty().ifBlank { addr }
            val connected = forceConnected ||
                gattConnected.contains(addr) ||
                liveAclState[addr] == true ||
                isDeviceConnectedViaReflection(dev)
            val isRedmi = Regex("redmi\\s*watch\\s*6", RegexOption.IGNORE_CASE).containsMatchIn(name)
            val isWearable = isRedmi || Regex("watch|band|ring|fit|oura|ultrahuman|garmin|amazfit|mi\\s*smart", RegexOption.IGNORE_CASE).containsMatchIn(name)
            val prev = byAddr[addr]
            byAddr[addr] = BtDeviceInfo(
                name = if (name != addr) name else (prev?.name ?: name),
                address = addr,
                bonded = bonded || (prev?.bonded == true),
                connected = connected || (prev?.connected == true),
                isWearable = isWearable || (prev?.isWearable == true),
                isRedmiWatch6 = isRedmi || (prev?.isRedmiWatch6 == true)
            )
        }

        runCatching {
            adapter.bondedDevices?.forEach { addDev(it, bonded = true) }
        }
        runCatching {
            bm.getConnectedDevices(BluetoothProfile.GATT).forEach { addDev(it, bonded = false, forceConnected = true) }
        }
        runCatching {
            bm.getConnectedDevices(BluetoothProfile.GATT_SERVER).forEach { addDev(it, bonded = false, forceConnected = true) }
        }

        return byAddr.values.sortedWith(
            compareByDescending<BtDeviceInfo> { it.isRedmiWatch6 }
                .thenByDescending { it.connected }
                .thenByDescending { it.isWearable }
                .thenBy { it.name.lowercase() }
        )
    }

    fun findActiveTrustedDevice(context: Context, vault: SecureVault): BtDeviceInfo? {
        if (!vault.bluetoothTrustEnabled) return null
        if (!hasConnectPermission(context)) return null
        val trusted = vault.trustedBtDevices
        if (trusted.isEmpty()) return null

        val devices = listDevices(context)
        val trustedAddrs = trusted.map { it.address.uppercase() }.filter { it.isNotBlank() }.toSet()
        val trustedNames = trusted.map { it.name.lowercase() }.filter { it.isNotBlank() }.toSet()

        return devices.firstOrNull { dev ->
            dev.connected && (
                (dev.address.uppercase() in trustedAddrs) ||
                    (dev.name.lowercase() in trustedNames)
                )
        }
    }
}
