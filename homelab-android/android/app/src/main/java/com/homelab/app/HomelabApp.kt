package com.homelab.app

import android.app.Application
import com.homelab.app.core.SecureVault
import com.homelab.app.core.TailscaleController

class HomelabApp : Application() {
    lateinit var vault: SecureVault
        private set

    lateinit var tailscale: TailscaleController
        private set

    override fun onCreate() {
        super.onCreate()
        vault = SecureVault(this)
        tailscale = TailscaleController(this)
    }

    override fun onTerminate() {
        tailscale.stop()
        super.onTerminate()
    }
}
