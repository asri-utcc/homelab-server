package com.homelab.app.call

import android.net.Uri
import android.os.Build
import android.telecom.CallRedirectionService
import android.telecom.PhoneAccountHandle
import androidx.annotation.RequiresApi
import com.homelab.app.HomelabApp
import com.homelab.app.core.SecureVault

/**
 * Hack #1 — REDMI Watch 6 Direct Dial Intercept via Android CallRedirectionService (ROLE_CALL_REDIRECTION).
 *
 * When the user saves a virtual contact "วาฮิด (Homelab)" (default: 9990001 = Lite, 9990002 = Live)
 * and syncs it to REDMI Watch 6 Favorite Contacts via Mi Fitness:
 * 1. Tapping "วาฮิด" on the watch sends HFP ATD9990001; to Android Telecom.
 * 2. This service intercepts the dial BEFORE it hits the cellular carrier (0 THB cost!),
 *    calls cancelCall(), and launches WahidCallService with Bluetooth HFP audio routed back to the watch.
 * 3. All normal phone numbers pass through untouched via placeCallUnmodified().
 */
@RequiresApi(Build.VERSION_CODES.Q)
class WahidCallRedirectionService : CallRedirectionService() {

    override fun onPlaceCall(
        handle: Uri,
        initialPhoneAccount: PhoneAccountHandle,
        allowInteractiveResponse: Boolean
    ) {
        val app = applicationContext as? HomelabApp
        val vault = app?.vault ?: SecureVault(applicationContext)

        if (!vault.watchDialEnabled || !vault.setupCompleted) {
            placeCallUnmodified()
            return
        }

        val dialedDigits = SecureVault.normalizeDialDigits(handle.schemeSpecificPart.orEmpty())
        val liteDigits = SecureVault.normalizeDialDigits(vault.watchDialNumberLite)
        val liveDigits = SecureVault.normalizeDialDigits(vault.watchDialNumberLive)

        val matchedMode: CallMode? = when {
            liteDigits.isNotBlank() && dialedDigits == liteDigits -> CallMode.LITE
            liveDigits.isNotBlank() && dialedDigits == liveDigits -> CallMode.LIVE
            else -> null
        }

        if (matchedMode != null) {
            // Abort cellular call immediately so zero carrier minutes/charges occur
            cancelCall()
            WahidCallService.startOutgoingCall(
                context = applicationContext,
                mode = matchedMode,
                fromWatch = true
            )
        } else {
            placeCallUnmodified()
        }
    }
}
