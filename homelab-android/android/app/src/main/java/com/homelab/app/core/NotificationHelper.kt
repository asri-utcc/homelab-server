package com.homelab.app.core

import android.Manifest
import android.app.Notification
import android.app.NotificationChannel
import android.app.NotificationManager
import android.app.PendingIntent
import android.content.Context
import android.content.Intent
import android.content.pm.PackageManager
import android.media.RingtoneManager
import android.os.Build
import androidx.core.app.NotificationCompat
import androidx.core.app.NotificationManagerCompat
import androidx.core.content.ContextCompat
import com.homelab.app.MainActivity
import com.homelab.app.R

object NotificationHelper {

    const val CHANNEL_AI_ALERTS = "homelab_ai_alerts"
    const val CHANNEL_BG_SERVICE = "homelab_bg_service"
    const val CHANNEL_INCOMING_CALL = "homelab_wahid_incoming_call"
    const val CHANNEL_ONGOING_CALL = "homelab_wahid_ongoing_call"
    const val CHANNEL_DOWNLOADS = "homelab_downloads"
    const val SERVICE_NOTIF_ID = 1001
    const val CALL_NOTIF_ID = 1050
    const val DOWNLOAD_NOTIF_ID = 1080
    const val EXTRA_OPEN_PATH = "homelab_open_path"

    fun ensureChannels(context: Context) {
        if (Build.VERSION.SDK_INT < Build.VERSION_CODES.O) return
        val nm = context.getSystemService(Context.NOTIFICATION_SERVICE) as NotificationManager

        val aiChannel = NotificationChannel(
            CHANNEL_AI_ALERTS,
            "วาฮิด — แจ้งเตือน AI และระบบ",
            NotificationManager.IMPORTANCE_HIGH
        ).apply {
            description = "แจ้งเตือนทันทีเมื่อ AI ทำงานเสร็จ หรือมีเหตุการณ์สำคัญจาก Homelab"
            enableVibration(true)
            vibrationPattern = longArrayOf(0, 200, 120, 220)
            enableLights(true)
            lockscreenVisibility = Notification.VISIBILITY_PUBLIC
            setShowBadge(true)
        }

        val svcChannel = NotificationChannel(
            CHANNEL_BG_SERVICE,
            "การเชื่อมต่อ Homelab เบื้องหลัง",
            NotificationManager.IMPORTANCE_LOW
        ).apply {
            description = "รักษาท่อ Tailscale รับแจ้งเตือนสด และซิงก์สุขภาพ/Telemetry อัตโนมัติ"
            setShowBadge(false)
            enableVibration(false)
            setSound(null, null)
        }

        val incomingCallChannel = NotificationChannel(
            CHANNEL_INCOMING_CALL,
            "สายเรียกเข้าจากพ่อบ้านวาฮิด",
            NotificationManager.IMPORTANCE_HIGH
        ).apply {
            description = "สายเรียกเข้าเต็มจอจากวาฮิดเมื่อมีเรื่องด่วนหรืองานเสร็จ"
            enableVibration(true)
            vibrationPattern = longArrayOf(0, 500, 300, 500)
            enableLights(true)
            lockscreenVisibility = Notification.VISIBILITY_PUBLIC
            setBypassDnd(true)
            setSound(null, null) // Ringtone handled directly by WahidCallService for instant stop
        }

        val ongoingCallChannel = NotificationChannel(
            CHANNEL_ONGOING_CALL,
            "สายสนทนากับวาฮิดที่กำลังใช้งาน",
            NotificationManager.IMPORTANCE_LOW
        ).apply {
            description = "สถานะสายโทร AI วาฮิดที่กำลังเปิดใช้งานอยู่"
            setShowBadge(false)
            enableVibration(false)
            setSound(null, null)
        }

        val downloadsChannel = NotificationChannel(
            CHANNEL_DOWNLOADS,
            "การดาวน์โหลดและอัปเดตแอป Homelab",
            NotificationManager.IMPORTANCE_LOW
        ).apply {
            description = "แสดงความคืบหน้าการดาวน์โหลดไฟล์และติดตั้งอัปเดต APK ภายในแอป"
            setShowBadge(false)
            enableVibration(false)
            setSound(null, null)
        }

        nm.createNotificationChannel(aiChannel)
        nm.createNotificationChannel(svcChannel)
        nm.createNotificationChannel(incomingCallChannel)
        nm.createNotificationChannel(ongoingCallChannel)
        nm.createNotificationChannel(downloadsChannel)
    }

    fun hasPostPermission(context: Context): Boolean {
        return if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.TIRAMISU) {
            ContextCompat.checkSelfPermission(context, Manifest.permission.POST_NOTIFICATIONS) ==
                PackageManager.PERMISSION_GRANTED
        } else {
            true
        }
    }

    fun buildServiceNotification(context: Context, statusText: String): Notification {
        ensureChannels(context)
        val openIntent = Intent(context, MainActivity::class.java).apply {
            flags = Intent.FLAG_ACTIVITY_NEW_TASK or Intent.FLAG_ACTIVITY_SINGLE_TOP
        }
        val pi = PendingIntent.getActivity(
            context,
            0,
            openIntent,
            PendingIntent.FLAG_UPDATE_CURRENT or PendingIntent.FLAG_IMMUTABLE
        )

        return NotificationCompat.Builder(context, CHANNEL_BG_SERVICE)
            .setSmallIcon(R.drawable.ic_notification)
            .setColor(0xFF22D3EE.toInt())
            .setContentTitle("Homelab · วาฮิด")
            .setContentText(statusText)
            .setOngoing(true)
            .setSilent(true)
            .setPriority(NotificationCompat.PRIORITY_LOW)
            .setContentIntent(pi)
            .build()
    }

    fun showAlertNotification(
        context: Context,
        eventId: Long,
        title: String,
        body: String,
        url: String,
        tag: String = "",
        silent: Boolean = false
    ) {
        ensureChannels(context)
        if (!hasPostPermission(context)) return

        val openIntent = Intent(context, MainActivity::class.java).apply {
            flags = Intent.FLAG_ACTIVITY_NEW_TASK or Intent.FLAG_ACTIVITY_SINGLE_TOP or Intent.FLAG_ACTIVITY_CLEAR_TOP
            putExtra(EXTRA_OPEN_PATH, url.ifBlank { "/gemini" })
        }
        val reqCode = ((eventId and 0x7FFFFFFF).toInt()).coerceAtLeast(2000)
        val pi = PendingIntent.getActivity(
            context,
            reqCode,
            openIntent,
            PendingIntent.FLAG_UPDATE_CURRENT or PendingIntent.FLAG_IMMUTABLE
        )

        val defaultSound = runCatching {
            RingtoneManager.getDefaultUri(RingtoneManager.TYPE_NOTIFICATION)
        }.getOrNull()

        val notif = NotificationCompat.Builder(context, CHANNEL_AI_ALERTS)
            .setSmallIcon(R.drawable.ic_notification)
            .setColor(0xFF22D3EE.toInt())
            .setContentTitle(title.ifBlank { "วาฮิด Homelab" })
            .setContentText(body.ifBlank { "แตะเพื่อเปิดดูรายละเอียด" })
            .setStyle(NotificationCompat.BigTextStyle().bigText(body.ifBlank { "แตะเพื่อเปิดดูรายละเอียด" }))
            .setPriority(NotificationCompat.PRIORITY_HIGH)
            .setCategory(NotificationCompat.CATEGORY_MESSAGE)
            .setVisibility(NotificationCompat.VISIBILITY_PUBLIC)
            .setAutoCancel(true)
            .apply {
                if (silent) {
                    setSilent(true)
                } else {
                    setDefaults(NotificationCompat.DEFAULT_ALL)
                    if (defaultSound != null) setSound(defaultSound)
                }
            }
            .setContentIntent(pi)
            .build()

        val notifId = if (tag.isNotBlank()) (tag.hashCode() and 0x7FFFFFFF) + 2000 else reqCode
        runCatching {
            NotificationManagerCompat.from(context).notify(notifId, notif)
        }
    }

    fun showDownloadProgress(
        context: Context,
        fileName: String,
        percent: Int,
        detail: String,
        indeterminate: Boolean
    ) {
        ensureChannels(context)
        if (!hasPostPermission(context)) return

        val openIntent = Intent(context, MainActivity::class.java).apply {
            flags = Intent.FLAG_ACTIVITY_NEW_TASK or Intent.FLAG_ACTIVITY_SINGLE_TOP
        }
        val pi = PendingIntent.getActivity(
            context,
            DOWNLOAD_NOTIF_ID,
            openIntent,
            PendingIntent.FLAG_UPDATE_CURRENT or PendingIntent.FLAG_IMMUTABLE
        )

        val notif = NotificationCompat.Builder(context, CHANNEL_DOWNLOADS)
            .setSmallIcon(R.drawable.ic_notification)
            .setColor(0xFF22D3EE.toInt())
            .setContentTitle("กำลังดาวน์โหลด $fileName")
            .setContentText(detail)
            .setOnlyAlertOnce(true)
            .setOngoing(true)
            .setSilent(true)
            .setProgress(100, percent.coerceIn(0, 100), indeterminate)
            .setPriority(NotificationCompat.PRIORITY_LOW)
            .setContentIntent(pi)
            .build()

        runCatching {
            NotificationManagerCompat.from(context).notify(DOWNLOAD_NOTIF_ID, notif)
        }
    }

    fun showDownloadFinished(
        context: Context,
        title: String,
        body: String,
        clickIntent: Intent? = null
    ) {
        ensureChannels(context)
        if (!hasPostPermission(context)) return

        val target = clickIntent ?: Intent(context, MainActivity::class.java).apply {
            flags = Intent.FLAG_ACTIVITY_NEW_TASK or Intent.FLAG_ACTIVITY_SINGLE_TOP
        }
        val pi = PendingIntent.getActivity(
            context,
            DOWNLOAD_NOTIF_ID + 1,
            target,
            PendingIntent.FLAG_UPDATE_CURRENT or PendingIntent.FLAG_IMMUTABLE
        )

        val notif = NotificationCompat.Builder(context, CHANNEL_AI_ALERTS)
            .setSmallIcon(R.drawable.ic_notification)
            .setColor(0xFF22D3EE.toInt())
            .setContentTitle(title)
            .setContentText(body)
            .setStyle(NotificationCompat.BigTextStyle().bigText(body))
            .setPriority(NotificationCompat.PRIORITY_HIGH)
            .setAutoCancel(true)
            .setContentIntent(pi)
            .build()

        runCatching {
            NotificationManagerCompat.from(context).notify(DOWNLOAD_NOTIF_ID, notif)
        }
    }

    fun cancelDownloadNotification(context: Context) {
        runCatching {
            NotificationManagerCompat.from(context).cancel(DOWNLOAD_NOTIF_ID)
        }
    }
}
