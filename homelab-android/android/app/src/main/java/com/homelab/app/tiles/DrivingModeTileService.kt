package com.homelab.app.tiles

import android.service.quicksettings.Tile
import android.service.quicksettings.TileService
import com.homelab.app.HomelabApp
import com.homelab.app.core.DrivingModeManager
import com.homelab.app.core.HomelabBackgroundService

/**
 * Quick Settings Tile ("โหมดขับรถ") — cleanly toggles Driving Mode without killing & restarting
 * the whole HomelabBackgroundService (keeps SSE notifications, BLE scale & geofences uninterrupted).
 */
class DrivingModeTileService : TileService() {

    override fun onStartListening() {
        super.onStartListening()
        val vault = (application as? HomelabApp)?.vault ?: return
        val tile = qsTile ?: return
        val drivingNow = DrivingModeManager.uiState.active
        tile.state = if (vault.drivingModeEnabled) Tile.STATE_ACTIVE else Tile.STATE_INACTIVE
        tile.label = if (drivingNow) "กำลังขับรถ" else "โหมดขับรถ"
        tile.updateTile()
    }

    override fun onClick() {
        super.onClick()
        val vault = (application as? HomelabApp)?.vault ?: return
        val next = !vault.drivingModeEnabled
        vault.drivingModeEnabled = next
        qsTile?.let { tile ->
            tile.state = if (next) Tile.STATE_ACTIVE else Tile.STATE_INACTIVE
            tile.label = "โหมดขับรถ"
            tile.updateTile()
        }
        if (vault.backgroundServiceEnabled) {
            HomelabBackgroundService.refreshDrivingMode(applicationContext)
        } else if (!next) {
            DrivingModeManager.stop()
        }
    }
}
