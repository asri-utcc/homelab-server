package com.homelab.app.call

import android.app.PendingIntent
import android.content.Intent
import android.os.Build
import android.service.quicksettings.Tile
import android.service.quicksettings.TileService
import com.homelab.app.HomelabApp

/**
 * Android Quick Settings Tile ("โทรหาวาฮิด") — pull down shade from any app for 1-tap instant voice call.
 * Launches CallActivity via startActivityAndCollapse(PendingIntent) on API 34+ for full targetSdk 35 compliance.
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
        val alreadyInCall = phase == CallPhase.ACTIVE || phase == CallPhase.CONNECTING || phase == CallPhase.RINGING_INCOMING
        val defaultMode = (application as? HomelabApp)?.vault?.defaultCallMode ?: CallMode.LITE.apiValue

        val intent = Intent(applicationContext, CallActivity::class.java).apply {
            flags = Intent.FLAG_ACTIVITY_NEW_TASK or Intent.FLAG_ACTIVITY_SINGLE_TOP or Intent.FLAG_ACTIVITY_CLEAR_TOP
            if (!alreadyInCall) {
                putExtra(CallActivity.EXTRA_LAUNCH_CALL_MODE, defaultMode)
            }
        }

        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.UPSIDE_DOWN_CAKE) {
            val pi = PendingIntent.getActivity(
                applicationContext,
                7101,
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
