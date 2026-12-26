package com.homelab.app.context

import android.content.BroadcastReceiver
import android.content.Context
import android.content.Intent
import com.google.android.gms.location.Geofence
import com.google.android.gms.location.GeofencingEvent
import com.homelab.app.HomelabApp
import com.homelab.app.core.MobileSyncClient
import com.homelab.app.core.SecureVault
import com.homelab.app.core.VoiceAlertSpeaker
import kotlinx.coroutines.CoroutineScope
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.launch
import org.json.JSONObject

class GeofenceBroadcastReceiver : BroadcastReceiver() {

    override fun onReceive(context: Context, intent: Intent?) {
        if (intent == null) return
        val event = GeofencingEvent.fromIntent(intent) ?: return
        if (event.hasError()) return

        val transition = when (event.geofenceTransition) {
            Geofence.GEOFENCE_TRANSITION_ENTER -> "enter"
            Geofence.GEOFENCE_TRANSITION_EXIT -> "exit"
            Geofence.GEOFENCE_TRANSITION_DWELL -> "dwell"
            else -> return
        }

        val triggering = event.triggeringGeofences.orEmpty()
        if (triggering.isEmpty()) return

        val appCtx = context.applicationContext
        val pendingResult = goAsync()

        CoroutineScope(Dispatchers.IO).launch {
            try {
                val vault = (appCtx as? HomelabApp)?.vault ?: SecureVault(appCtx)
                if (!vault.geofenceEnabled) return@launch

                val prefs = appCtx.getSharedPreferences(GeofenceManager.PREFS_NAME, Context.MODE_PRIVATE)
                val statePrefs = appCtx.getSharedPreferences(GeofenceManager.STATE_PREFS_NAME, Context.MODE_PRIVATE)
                val loc = event.triggeringLocation
                val ts = System.currentTimeMillis()
                val baseUrl = resolveBaseUrl(appCtx, vault)

                for (geofence in triggering) {
                    val placeId = geofence.requestId ?: continue
                    val placeName = prefs.getString(placeId, null)
                        ?.trim()
                        ?.takeIf { it.isNotEmpty() }
                        ?: placeId

                    // Already inside/outside this fence (re-registration, boundary jitter) -> not a real trip.
                    val stateKey = "$placeId.last"
                    val last = statePrefs.getString(stateKey, null)
                    statePrefs.edit().putString(stateKey, transition).apply()
                    if (last == transition) continue

                    val body = JSONObject().apply {
                        put("placeId", placeId)
                        put("placeName", placeName)
                        put("transition", transition)
                        if (loc != null) {
                            put("lat", loc.latitude)
                            put("lng", loc.longitude)
                        }
                        put("ts", ts)
                    }

                    val response = MobileSyncClient.postGeofenceEvent(appCtx, baseUrl, vault, body)

                    val suppressed = response?.optBoolean("suppressed", false) == true
                    if (vault.geofenceVoiceEnabled && !suppressed) {
                        val serverSpoken = if (response != null && !response.isNull("spoken")) {
                            response.optString("spoken").trim()
                        } else {
                            ""
                        }
                        val fallbackSpoken = when (transition) {
                            "enter" -> "ถึง${placeName}แล้วครับ"
                            "exit" -> "ออกจาก${placeName}แล้วครับ"
                            else -> ""
                        }
                        val spokenText = serverSpoken.ifEmpty { fallbackSpoken }
                        if (spokenText.isNotEmpty()) {
                            runCatching { VoiceAlertSpeaker.speak(appCtx, spokenText) }
                        }
                    }
                }
            } finally {
                pendingResult.finish()
            }
        }
    }

    private fun resolveBaseUrl(ctx: Context, vault: SecureVault): String {
        val proxy = (ctx.applicationContext as? HomelabApp)
            ?.tailscale?.state?.value?.localProxyUrl
            ?.trim()
        return if (!proxy.isNullOrEmpty()) proxy else vault.targetUrl
    }
}
