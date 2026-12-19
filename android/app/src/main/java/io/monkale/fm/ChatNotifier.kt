package io.monkale.fm

import android.app.Activity
import android.app.NotificationChannel
import android.app.NotificationManager
import android.app.PendingIntent
import android.content.Context
import android.content.Intent
import android.os.Build
import android.Manifest
import android.content.pm.PackageManager
import android.app.Notification

/**
 * Chat notifications for the page (WebView has no web notifications): shim.js gives the page a `Notification` that posts
 * here. One notification per Station Room (its tag), in a "Chat" channel; a tap opens the app on that Room.
 */
class ChatNotifier(private val context: Context) {
    private val nm = context.getSystemService(NotificationManager::class.java)

    init {
        nm.createNotificationChannel(
            NotificationChannel(CHANNEL, context.getString(R.string.channel_chat), NotificationManager.IMPORTANCE_DEFAULT),
        )
        // When the page plays its own chime (Settings → Social → Notification sound), the system sound would be a second one.
        nm.createNotificationChannel(
            NotificationChannel(CHANNEL_QUIET, context.getString(R.string.channel_chat_quiet), NotificationManager.IMPORTANCE_DEFAULT).apply {
                setSound(null, null)
            },
        )
    }

    /** The page's `Notification.permission`: granted, default (Android 13+ can still ask) or denied. */
    fun permission(asked: Boolean): String = when {
        nm.areNotificationsEnabled() && granted() -> "granted"
        Build.VERSION.SDK_INT >= 33 && !asked -> "default"
        else -> "denied"
    }

    private fun granted(): Boolean =
        Build.VERSION.SDK_INT < 33 || context.checkSelfPermission(Manifest.permission.POST_NOTIFICATIONS) == PackageManager.PERMISSION_GRANTED

    /** Ask for POST_NOTIFICATIONS (Android 13+). False when there is nothing to ask: the answer is already known. */
    fun request(activity: Activity): Boolean {
        if (Build.VERSION.SDK_INT < 33 || granted()) return false
        activity.requestPermissions(arrayOf(Manifest.permission.POST_NOTIFICATIONS), REQUEST_NOTIFY)
        return true
    }

    fun show(tag: String, title: String, body: String, silent: Boolean) {
        if (!nm.areNotificationsEnabled() || !granted()) return
        val open = Intent(context, MainActivity::class.java)
            .setAction(ACTION_OPEN)
            .putExtra(EXTRA_TAG, tag)
            .addFlags(Intent.FLAG_ACTIVITY_SINGLE_TOP)
        val pi = PendingIntent.getActivity(context, tag.hashCode(), open, PendingIntent.FLAG_UPDATE_CURRENT or PendingIntent.FLAG_IMMUTABLE)
        val n = Notification.Builder(context, if (silent) CHANNEL_QUIET else CHANNEL)
            .setSmallIcon(R.drawable.ic_stat_radio)
            .setContentTitle(title.take(120))
            .setContentText(body.take(200))
            .setStyle(Notification.BigTextStyle().bigText(body.take(500)))
            .setContentIntent(pi)
            .setAutoCancel(true)
            .setOnlyAlertOnce(true)
            .build()
        nm.notify(tag, ID, n)
    }

    fun close(tag: String) = nm.cancel(tag, ID)

    companion object {
        const val CHANNEL = "chat"
        const val CHANNEL_QUIET = "chat_quiet"
        const val REQUEST_NOTIFY = 3
        const val ACTION_OPEN = "io.monkale.fm.OPEN_ROOM"
        const val EXTRA_TAG = "tag"
        private const val ID = 1
    }
}
