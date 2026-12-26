package com.homelab.app

import android.app.Application
import com.homelab.app.call.WahidTelecomService
import com.homelab.app.core.BluetoothTrustManager
import com.homelab.app.core.NetworkMonitor
import com.homelab.app.core.NotificationHelper
import com.homelab.app.core.SecureVault
import com.homelab.app.core.SessionCookieStore
import com.homelab.app.core.TailscaleController

class HomelabApp : Application() {
    lateinit var vault: SecureVault
        private set

    lateinit var tailscale: TailscaleController
        private set

    override fun onCreate() {
        super.onCreate()
        vault = SecureVault(this)
        SessionCookieStore.init(vault)
        NetworkMonitor.init(this)
        tailscale = TailscaleController(this)
        NotificationHelper.ensureChannels(this)
        BluetoothTrustManager.registerAclReceiver(this)
        WahidTelecomService.ensurePhoneAccountRegistered(this)
    }

    override fun onTerminate() {
        tailscale.stop()
        super.onTerminate()
    }
}
