package com.homelab.app.tiles

import android.app.PendingIntent
import android.content.Intent
import android.os.Build
import android.service.quicksettings.TileService
import com.homelab.app.HomelabApp
import com.homelab.app.MainActivity
import com.homelab.app.core.NotificationHelper

/**
 * Quick Settings Tile ("เปิดด่วน Homelab") — opens MainActivity at vault.quickTilePath.
 * Uses startActivityAndCollapse(PendingIntent) on API 34+ for targetSdk 35 compliance.
 */
class QuickOpenTileService : TileService() {

    override fun onClick() {
        super.onClick()
        val path = (application as? HomelabApp)?.vault?.quickTilePath?.ifBlank { "/map" } ?: "/map"
        val intent = Intent(applicationContext, MainActivity::class.java).apply {
            putExtra(NotificationHelper.EXTRA_OPEN_PATH, path)
            flags = Intent.FLAG_ACTIVITY_NEW_TASK or
                Intent.FLAG_ACTIVITY_SINGLE_TOP or
                Intent.FLAG_ACTIVITY_CLEAR_TOP
        }

        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.UPSIDE_DOWN_CAKE) {
            val pi = PendingIntent.getActivity(
                applicationContext,
                7102,
                intent,
                PendingIntent.FLAG_UPDATE_CURRENT or PendingIntent.FLAG_IMMUTABLE
            )
            startActivityAndCollapse(pi)
        } else {
            @Suppress("DEPRECATION")
            startActivityAndCollapse(intent)
        }
    }
}
