package com.homelab.app.context

import android.Manifest
import android.annotation.SuppressLint
import android.app.PendingIntent
import android.content.Context
import android.content.Intent
import android.content.pm.PackageManager
import android.os.Build
import androidx.core.content.ContextCompat
import com.google.android.gms.location.Geofence
import com.google.android.gms.location.GeofencingRequest
import com.google.android.gms.location.LocationServices
import com.google.android.gms.tasks.Task
import com.homelab.app.HomelabApp
import com.homelab.app.core.MobileSyncClient
import com.homelab.app.core.SecureVault
import kotlinx.coroutines.suspendCancellableCoroutine
import kotlin.coroutines.resume

object GeofenceManager {

    const val PREFS_NAME = "geofence_places"
    // Last transition seen per place; wiped whenever the fences are torn down.
    const val STATE_PREFS_NAME = "geofence_state"
    private const val PENDING_INTENT_REQ_CODE = 7301
    private const val MAX_GEOFENCES = 90

    @SuppressLint("MissingPermission")
    suspend fun refresh(ctx: Context, vault: SecureVault) {
        val appCtx = ctx.applicationContext
        if (!vault.geofenceEnabled) return
        if (!hasRequiredLocationPermissions(appCtx)) return

        val baseUrl = MobileSyncClient.resolveReachableBaseUrl(appCtx, vault) ?: return
        val places = MobileSyncClient.fetchGeofencePlaces(baseUrl, vault) ?: return

        val defaultRadius = vault.geofenceRadiusM.coerceAtLeast(50)
        val geofences = mutableListOf<Geofence>()
        val placeNames = LinkedHashMap<String, String>()

        for (i in 0 until places.length()) {
            if (geofences.size >= MAX_GEOFENCES) break
            val obj = places.optJSONObject(i) ?: continue
            val rawId = obj.optString("id").trim()
            if (rawId.isEmpty()) continue
            val id = rawId.take(100)
            val name = obj.optString("name").trim().ifBlank { id }
            val lat = obj.optDouble("lat", Double.NaN)
            val lng = obj.optDouble("lng", Double.NaN)
            if (lat.isNaN() || lng.isNaN() || lat !in -90.0..90.0 || lng !in -180.0..180.0) {
                continue
            }
            val placeRadius = obj.optInt("radius_m", 0)
            val radiusMeters = (if (placeRadius > 0) placeRadius else defaultRadius).toFloat()

            val geofence = Geofence.Builder()
                .setRequestId(id)
                .setCircularRegion(lat, lng, radiusMeters)
                .setTransitionTypes(
                    Geofence.GEOFENCE_TRANSITION_ENTER or Geofence.GEOFENCE_TRANSITION_EXIT
                )
                .setExpirationDuration(Geofence.NEVER_EXPIRE)
                .build()

            geofences.add(geofence)
            placeNames[id] = name
        }

        val prefsEditor = appCtx.getSharedPreferences(PREFS_NAME, Context.MODE_PRIVATE).edit().clear()
        for ((id, name) in placeNames) {
            prefsEditor.putString(id, name)
        }
        prefsEditor.apply()

        val client = LocationServices.getGeofencingClient(appCtx)
        val pendingIntent = buildPendingIntent(appCtx)

        try {
            client.removeGeofences(pendingIntent).awaitSafely()
            if (geofences.isNotEmpty()) {
                val request = GeofencingRequest.Builder()
                    // 0 = no synthetic ENTER when (re)registering while already inside a fence.
                    // INITIAL_TRIGGER_ENTER made every app/service restart announce "arrived home/work".
                    .setInitialTrigger(0)
                    .addGeofences(geofences)
                    .build()
                client.addGeofences(request, pendingIntent).awaitSafely()
            }
        } catch (_: SecurityException) {
        }
    }

    /** Unregisters OS geofences during service teardown while preserving per-place state across restarts. */
    fun detach(ctx: Context) {
        val appCtx = ctx.applicationContext
        try {
            val pendingIntent = buildPendingIntent(appCtx)
            LocationServices.getGeofencingClient(appCtx).removeGeofences(pendingIntent)
        } catch (_: SecurityException) {
        }
    }

    fun clear(ctx: Context) {
        val appCtx = ctx.applicationContext
        try {
            val pendingIntent = buildPendingIntent(appCtx)
            LocationServices.getGeofencingClient(appCtx).removeGeofences(pendingIntent)
            appCtx.getSharedPreferences(PREFS_NAME, Context.MODE_PRIVATE).edit().clear().apply()
            appCtx.getSharedPreferences(STATE_PREFS_NAME, Context.MODE_PRIVATE).edit().clear().apply()
        } catch (_: SecurityException) {
        }
    }

    private fun buildPendingIntent(ctx: Context): PendingIntent {
        val intent = Intent(ctx, GeofenceBroadcastReceiver::class.java)
        val flags = if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.S) {
            PendingIntent.FLAG_UPDATE_CURRENT or PendingIntent.FLAG_MUTABLE
        } else {
            PendingIntent.FLAG_UPDATE_CURRENT
        }
        return PendingIntent.getBroadcast(ctx, PENDING_INTENT_REQ_CODE, intent, flags)
    }

    private fun hasRequiredLocationPermissions(ctx: Context): Boolean {
        val hasFine = ContextCompat.checkSelfPermission(
            ctx,
            Manifest.permission.ACCESS_FINE_LOCATION
        ) == PackageManager.PERMISSION_GRANTED
        val hasBg = if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.Q) {
            ContextCompat.checkSelfPermission(
                ctx,
                Manifest.permission.ACCESS_BACKGROUND_LOCATION
            ) == PackageManager.PERMISSION_GRANTED
        } else {
            true
        }
        return hasFine && hasBg
    }

    private suspend fun <T> Task<T>.awaitSafely(): T? = suspendCancellableCoroutine { cont ->
        addOnCompleteListener { task ->
            if (cont.isActive) {
                cont.resume(if (task.isSuccessful) task.result else null)
            }
        }
    }
}
