package com.alking.wasl

import android.app.Notification
import android.app.NotificationChannel
import android.app.NotificationManager
import android.app.Service
import android.content.Context
import android.content.Intent
import android.content.pm.ServiceInfo
import android.os.Build
import android.os.IBinder
import androidx.core.app.NotificationCompat

/**
 * Keeps the process alive while a file transfer is in flight. Without it the
 * TLS servers and transfer coroutines are bound to the app's lifecycle and get
 * killed when the screen turns off or the app is backgrounded.
 *
 * Started / stopped by [com.alking.wasl.ui.main.MainScreenViewModel] as
 * transfers become active or idle.
 */
open class TransferForegroundService : Service() {
    protected open val notificationId = 4231


    override fun onBind(intent: Intent?): IBinder? = null

    override fun onStartCommand(intent: Intent?, flags: Int, startId: Int): Int {
        val text = intent?.getStringExtra(EXTRA_TEXT) ?: "نقل ملفات جارٍ"
        startForegroundCompat(text)
        return START_STICKY
    }

    private fun startForegroundCompat(text: String) {
        val notification: Notification = NotificationCompat.Builder(this, CHANNEL_ID)
            .setContentTitle(getString(R.string.app_name))
            .setContentText(text)
            .setSmallIcon(R.drawable.ic_notification)
            .setOngoing(true)
            .setPriority(NotificationCompat.PRIORITY_LOW)
            .build()

        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.Q) {
            startForeground(notificationId, notification, ServiceInfo.FOREGROUND_SERVICE_TYPE_DATA_SYNC)
        } else {
            startForeground(notificationId, notification)
        }
    }

    companion object {
        private const val CHANNEL_ID = "wasl_transfer"
        const val EXTRA_TEXT = "text"

        fun ensureChannel(context: Context) {
            if (Build.VERSION.SDK_INT < Build.VERSION_CODES.O) return
            val mgr = context.getSystemService(NotificationManager::class.java) ?: return
            if (mgr.getNotificationChannel(CHANNEL_ID) == null) {
                mgr.createNotificationChannel(
                    NotificationChannel(
                        CHANNEL_ID, "نقل الملفات", NotificationManager.IMPORTANCE_LOW
                    )
                )
            }
        }

        fun start(
            context: Context, text: String,
            service: Class<out TransferForegroundService> = TransferForegroundService::class.java,
        ) {
            ensureChannel(context)
            val intent = Intent(context, service)
                .putExtra(EXTRA_TEXT, text)
            if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
                context.startForegroundService(intent)
            } else {
                context.startService(intent)
            }
        }

        fun stop(
            context: Context,
            service: Class<out TransferForegroundService> = TransferForegroundService::class.java,
        ) {
            context.stopService(Intent(context, service))
        }
    }
}

/** The same for transfers over the internet, so that neither kind stops the other's. */
class InternetForegroundService : TransferForegroundService() {
    override val notificationId = 4232
}
