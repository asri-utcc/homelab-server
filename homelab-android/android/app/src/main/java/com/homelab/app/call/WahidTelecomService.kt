package com.homelab.app.call

import android.content.ComponentName
import android.content.Context
import android.net.Uri
import android.os.Build
import android.os.Bundle
import android.telecom.CallAudioState
import android.telecom.Connection
import android.telecom.ConnectionRequest
import android.telecom.ConnectionService
import android.telecom.DisconnectCause
import android.telecom.PhoneAccount
import android.telecom.PhoneAccountHandle
import android.telecom.TelecomManager
import android.util.Log

/**
 * Self-managed Android Telecom ConnectionService so Android OS & Bluetooth HFP
 * (REDMI Watch 6 / headsets) recognize Wahid Voice Calls as real VoIP phone calls.
 */
class WahidTelecomService : ConnectionService() {

    override fun onCreateIncomingConnection(
        connectionManagerPhoneAccount: PhoneAccountHandle?,
        request: ConnectionRequest?
    ): Connection {
        val extras = request?.extras ?: Bundle.EMPTY
        val callerName = extras.getString(EXTRA_CALLER_NAME).orEmpty().ifBlank { "วาฮิด (Homelab)" }
        val conn = WahidConnection(applicationContext, isIncoming = true).apply {
            setCallerDisplayName(callerName, TelecomManager.PRESENTATION_ALLOWED)
            setAddress(
                request?.address ?: Uri.fromParts("tel", "9990001", null),
                TelecomManager.PRESENTATION_ALLOWED
            )
            setInitializing()
            setRinging()
        }
        activeConnection = conn
        return conn
    }

    override fun onCreateIncomingConnectionFailed(
        connectionManagerPhoneAccount: PhoneAccountHandle?,
        request: ConnectionRequest?
    ) {
        Log.w(TAG, "onCreateIncomingConnectionFailed; continuing with fallback notification/audio")
    }

    override fun onCreateOutgoingConnection(
        connectionManagerPhoneAccount: PhoneAccountHandle?,
        request: ConnectionRequest?
    ): Connection {
        val extras = request?.extras ?: Bundle.EMPTY
        val callerName = extras.getString(EXTRA_CALLER_NAME).orEmpty().ifBlank { "วาฮิด (Homelab)" }
        val conn = WahidConnection(applicationContext, isIncoming = false).apply {
            setCallerDisplayName(callerName, TelecomManager.PRESENTATION_ALLOWED)
            setAddress(
                request?.address ?: Uri.fromParts("tel", "9990001", null),
                TelecomManager.PRESENTATION_ALLOWED
            )
            setDialing()
            if (pendingActive || WahidCallService.state.value.phase == CallPhase.ACTIVE) {
                setActive()
            }
        }
        activeConnection = conn
        return conn
    }

    override fun onCreateOutgoingConnectionFailed(
        connectionManagerPhoneAccount: PhoneAccountHandle?,
        request: ConnectionRequest?
    ) {
        Log.w(TAG, "onCreateOutgoingConnectionFailed; continuing with direct AudioManager route")
    }

    class WahidConnection(
        private val appContext: Context,
        private val isIncoming: Boolean
    ) : Connection() {

        init {
            connectionProperties = PROPERTY_SELF_MANAGED
            audioModeIsVoip = true
            connectionCapabilities = CAPABILITY_MUTE or CAPABILITY_SUPPORT_HOLD or CAPABILITY_HOLD
        }

        override fun onShowIncomingCallUi() {
            // WahidCallService already shows the CallStyle FullScreenIntent notification & CallActivity.
            WahidCallService.bringCallUiToFront(appContext)
        }

        override fun onAnswer() {
            setActive()
            WahidCallService.answerIncoming(appContext, null)
        }

        override fun onAnswer(videoState: Int) {
            setActive()
            WahidCallService.answerIncoming(appContext, null)
        }

        override fun onReject() {
            setDisconnected(DisconnectCause(DisconnectCause.REJECTED))
            destroy()
            if (activeConnection === this) activeConnection = null
            WahidCallService.endCall(appContext)
        }

        override fun onDisconnect() {
            setDisconnected(DisconnectCause(DisconnectCause.LOCAL))
            destroy()
            if (activeConnection === this) activeConnection = null
            WahidCallService.endCall(appContext)
        }

        override fun onAbort() {
            setDisconnected(DisconnectCause(DisconnectCause.CANCELED))
            destroy()
            if (activeConnection === this) activeConnection = null
            WahidCallService.endCall(appContext)
        }

        override fun onHold() {
            setOnHold()
        }

        override fun onUnhold() {
            setActive()
        }

        override fun onCallAudioStateChanged(state: CallAudioState?) {
            super.onCallAudioStateChanged(state)
            if (state == null) return
            val route = when (state.route) {
                CallAudioState.ROUTE_BLUETOOTH -> AudioRouteMode.BLUETOOTH
                CallAudioState.ROUTE_EARPIECE -> AudioRouteMode.EARPIECE
                else -> AudioRouteMode.SPEAKER
            }
            WahidCallService.onTelecomAudioRouteChanged(route)
        }
    }

    companion object {
        private const val TAG = "WahidTelecom"
        const val ACCOUNT_ID = "homelab_wahid_voip"
        const val EXTRA_CALLER_NAME = "wahid_caller_name"
        const val EXTRA_CALL_ID = "wahid_call_id"

        @Volatile
        var activeConnection: WahidConnection? = null
            private set

        @Volatile
        private var pendingActive: Boolean = false

        fun phoneAccountHandle(context: Context): PhoneAccountHandle {
            val component = ComponentName(context.applicationContext, WahidTelecomService::class.java)
            return PhoneAccountHandle(component, ACCOUNT_ID)
        }

        fun ensurePhoneAccountRegistered(context: Context): Boolean {
            return runCatching {
                val tm = context.getSystemService(Context.TELECOM_SERVICE) as TelecomManager
                val handle = phoneAccountHandle(context)
                val builder = PhoneAccount.builder(handle, "วาฮิด (Homelab)")
                    .setCapabilities(PhoneAccount.CAPABILITY_SELF_MANAGED)
                    .addSupportedUriScheme(PhoneAccount.SCHEME_TEL)
                    .setShortDescription("สายโทรสั่งงานพ่อบ้าน AI วาฮิด (Homelab)")
                tm.registerPhoneAccount(builder.build())
                true
            }.onFailure {
                Log.w(TAG, "registerPhoneAccount failed: ${it.message}")
            }.getOrDefault(false)
        }

        fun notifyIncomingCall(context: Context, callId: String, callerName: String): Boolean {
            return runCatching {
                ensurePhoneAccountRegistered(context)
                val tm = context.getSystemService(Context.TELECOM_SERVICE) as TelecomManager
                val handle = phoneAccountHandle(context)
                val extras = Bundle().apply {
                    putString(EXTRA_CALL_ID, callId)
                    putString(EXTRA_CALLER_NAME, callerName)
                    putParcelable(
                        TelecomManager.EXTRA_INCOMING_CALL_ADDRESS,
                        Uri.fromParts("tel", "9990001", null)
                    )
                }
                tm.addNewIncomingCall(handle, extras)
                true
            }.onFailure {
                Log.w(TAG, "addNewIncomingCall failed: ${it.message}")
            }.getOrDefault(false)
        }

        fun notifyOutgoingCall(context: Context, callId: String, callerName: String): Boolean {
            pendingActive = false
            return runCatching {
                ensurePhoneAccountRegistered(context)
                val tm = context.getSystemService(Context.TELECOM_SERVICE) as TelecomManager
                val handle = phoneAccountHandle(context)
                val extras = Bundle().apply {
                    putParcelable(TelecomManager.EXTRA_PHONE_ACCOUNT_HANDLE, handle)
                    putBundle(
                        TelecomManager.EXTRA_OUTGOING_CALL_EXTRAS,
                        Bundle().apply {
                            putString(EXTRA_CALL_ID, callId)
                            putString(EXTRA_CALLER_NAME, callerName)
                        }
                    )
                }
                if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
                    tm.placeCall(Uri.fromParts("tel", "9990001", null), extras)
                    true
                } else {
                    false
                }
            }.onFailure {
                Log.w(TAG, "placeCall (self-managed) failed: ${it.message}")
            }.getOrDefault(false)
        }

        fun markActive() {
            pendingActive = true
            runCatching { activeConnection?.setActive() }
        }

        fun requestAudioRoute(route: AudioRouteMode) {
            val conn = activeConnection ?: return
            runCatching {
                val mask = when (route) {
                    AudioRouteMode.BLUETOOTH -> CallAudioState.ROUTE_BLUETOOTH
                    AudioRouteMode.EARPIECE -> CallAudioState.ROUTE_EARPIECE
                    AudioRouteMode.SPEAKER -> CallAudioState.ROUTE_SPEAKER
                }
                @Suppress("DEPRECATION")
                conn.setAudioRoute(mask)
            }
        }

        fun disconnectActive(cause: Int = DisconnectCause.LOCAL) {
            pendingActive = false
            val conn = activeConnection ?: return
            activeConnection = null
            runCatching {
                conn.setDisconnected(DisconnectCause(cause))
                conn.destroy()
            }
        }
    }
}
