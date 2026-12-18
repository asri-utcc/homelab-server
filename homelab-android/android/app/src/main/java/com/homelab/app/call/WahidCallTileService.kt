package com.homelab.app.call

import android.service.quicksettings.Tile
import android.service.quicksettings.TileService

/**
 * Android Quick Settings Tile ("โทรหาวาฮิด") — pull down shade from any app for 1-tap instant voice call.
 */
class WahidCallTileService : TileService() {

    override fun onStartListening() {
        super.onStartListening()
        val tile = qsTile ?: return
        val phase = WahidCallService.state.value.phase
        val active = phase == CallPhase.ACTIVE || phase == CallPhase.CONNECTING || phase == CallPhase.RINGING_INCOMING
        tile.state = if (active) Tile.STATE_ACTIVE else Tile.STATE_INACTIVE
        tile.label = if (active) "กำลังคุยกับวาฮิด" else "โทรหาวาฮิด"
        tile.updateTile()
    }

    override fun onClick() {
        super.onClick()
        val phase = WahidCallService.state.value.phase
        if (phase == CallPhase.ACTIVE || phase == CallPhase.CONNECTING || phase == CallPhase.RINGING_INCOMING) {
            WahidCallService.bringCallUiToFront(applicationContext)
        } else {
            WahidCallService.startOutgoingCall(applicationContext, mode = null, fromWatch = false)
        }
    }
}
