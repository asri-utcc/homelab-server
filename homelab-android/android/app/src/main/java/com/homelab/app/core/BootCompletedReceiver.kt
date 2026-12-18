package com.homelab.app.core

import android.content.BroadcastReceiver
import android.content.Context
import android.content.Intent

class BootCompletedReceiver : BroadcastReceiver() {
    override fun onReceive(context: Context, intent: Intent?) {
        val action = intent?.action ?: return
        if (action == Intent.ACTION_BOOT_COMPLETED || action == Intent.ACTION_MY_PACKAGE_REPLACED) {
            val vault = SecureVault(context)
            if (vault.setupCompleted && vault.backgroundServiceEnabled) {
                HomelabBackgroundService.start(context)
            }
        }
    }
}
