package com.homelab.app.call

import android.app.PendingIntent
import android.appwidget.AppWidgetManager
import android.appwidget.AppWidgetProvider
import android.content.ComponentName
import android.content.Context
import android.content.Intent
import android.os.Build
import android.widget.RemoteViews
import com.homelab.app.R

/**
 * Home Screen Widget — 1-Tap Quick Call to Wahid (~2-3s pickup without waiting for WebView).
 * Includes both primary Lite (Free) button and secondary Gemini Live button.
 */
class WahidCallWidgetProvider : AppWidgetProvider() {

    override fun onUpdate(context: Context, appWidgetManager: AppWidgetManager, appWidgetIds: IntArray) {
        for (appWidgetId in appWidgetIds) {
            updateWidget(context, appWidgetManager, appWidgetId)
        }
    }

    override fun onReceive(context: Context, intent: Intent) {
        super.onReceive(context, intent)
        when (intent.action) {
            ACTION_WIDGET_CALL_LITE -> {
                WahidCallService.startOutgoingCall(context, mode = CallMode.LITE, fromWatch = false)
            }
            ACTION_WIDGET_CALL_LIVE -> {
                WahidCallService.startOutgoingCall(context, mode = CallMode.LIVE, fromWatch = false)
            }
        }
    }

    companion object {
        const val ACTION_WIDGET_CALL_LITE = "com.homelab.app.widget.CALL_LITE"
        const val ACTION_WIDGET_CALL_LIVE = "com.homelab.app.widget.CALL_LIVE"

        fun updateWidget(context: Context, manager: AppWidgetManager, widgetId: Int) {
            val views = RemoteViews(context.packageName, R.layout.widget_wahid_call)

            // Launch CallActivity directly via PendingIntent.getActivity so Android 14/15 (targetSdk 35)
            // puts the app in foreground-eligible state before starting phoneCall|microphone FGS.
            val liteIntent = Intent(context, CallActivity::class.java).apply {
                action = ACTION_WIDGET_CALL_LITE
                flags = Intent.FLAG_ACTIVITY_NEW_TASK or Intent.FLAG_ACTIVITY_SINGLE_TOP or Intent.FLAG_ACTIVITY_CLEAR_TOP
                putExtra(CallActivity.EXTRA_LAUNCH_CALL_MODE, CallMode.LITE.apiValue)
            }
            val litePi = PendingIntent.getActivity(
                context,
                7001,
                liteIntent,
                PendingIntent.FLAG_UPDATE_CURRENT or PendingIntent.FLAG_IMMUTABLE
            )

            val liveIntent = Intent(context, CallActivity::class.java).apply {
                action = ACTION_WIDGET_CALL_LIVE
                flags = Intent.FLAG_ACTIVITY_NEW_TASK or Intent.FLAG_ACTIVITY_SINGLE_TOP or Intent.FLAG_ACTIVITY_CLEAR_TOP
                putExtra(CallActivity.EXTRA_LAUNCH_CALL_MODE, CallMode.LIVE.apiValue)
            }
            val livePi = PendingIntent.getActivity(
                context,
                7002,
                liveIntent,
                PendingIntent.FLAG_UPDATE_CURRENT or PendingIntent.FLAG_IMMUTABLE
            )

            views.setOnClickPendingIntent(R.id.widget_btn_call_lite, litePi)
            views.setOnClickPendingIntent(R.id.widget_btn_call_live, livePi)

            manager.updateAppWidget(widgetId, views)
        }

        fun requestPinWidget(context: Context): Boolean {
            if (Build.VERSION.SDK_INT < Build.VERSION_CODES.O) return false
            return runCatching {
                val mgr = context.getSystemService(AppWidgetManager::class.java) ?: return false
                if (!mgr.isRequestPinAppWidgetSupported) return false
                val provider = ComponentName(context, WahidCallWidgetProvider::class.java)
                mgr.requestPinAppWidget(provider, null, null)
            }.getOrDefault(false)
        }
    }
}
