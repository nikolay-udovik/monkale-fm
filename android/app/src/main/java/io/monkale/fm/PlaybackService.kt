package io.monkale.fm

import android.app.Notification
import android.app.NotificationChannel
import android.app.NotificationManager
import android.app.PendingIntent
import android.app.Service
import android.content.BroadcastReceiver
import android.content.Context
import android.content.Intent
import android.content.IntentFilter
import android.annotation.SuppressLint
import android.content.pm.ServiceInfo
import android.media.AudioManager
import android.media.MediaMetadata
import android.media.session.MediaSession
import android.media.session.PlaybackState
import android.net.wifi.WifiManager
import android.os.IBinder
import android.os.PowerManager
import android.util.Log
import androidx.core.app.ServiceCompat

/**
 * The foreground mediaPlayback service. The page plays the audio; this keeps the process alive (a foreground
 * service), holds a wake lock and a Wi-Fi lock while playing, and shows the page's now-playing state through a
 * MediaSession and a media notification (lock screen, headset buttons, notification buttons).
 * It renders `Playback`; transport actions go back through `Playback.dispatch`.
 * Audio focus is not handled here: Chromium's own delegate inside WebView requests and honours it, and a second
 * request from this service made the page pause itself.
 */
// Voice search and the car go to RadioService (the native player); this session only mirrors the page.
@SuppressLint("MissingOnPlayFromSearch")
class PlaybackService : Service() {
    private var session: MediaSession? = null
    private var wake: PowerManager.WakeLock? = null
    private var wifi: WifiManager.WifiLock? = null
    private var foreground = false
    private var noisyRegistered = false

    private val noisy = object : BroadcastReceiver() {
        override fun onReceive(context: Context, intent: Intent) {
            Playback.dispatch("pause")
        }
    }

    override fun onCreate() {
        super.onCreate()
        Playback.service = this
        val nm = getSystemService(NotificationManager::class.java)
        nm.createNotificationChannel(
            NotificationChannel(CHANNEL, getString(R.string.channel_playback), NotificationManager.IMPORTANCE_LOW).apply {
                setShowBadge(false)
            },
        )
        session = MediaSession(this, "MonkaleFM").apply {
            setCallback(object : MediaSession.Callback() {
                override fun onPlay() = Playback.dispatch("play")
                override fun onPause() = Playback.dispatch("pause")
                override fun onStop() = Playback.dispatch(if ("stop" in Playback.actions) "stop" else "pause")
                override fun onSkipToNext() = Playback.dispatch("nexttrack")
                override fun onSkipToPrevious() = Playback.dispatch("previoustrack")
            })
        }
    }

    override fun onStartCommand(intent: Intent?, flags: Int, startId: Int): Int {
        val action = intent?.action
        if (action != null && action.startsWith(ACTION_PREFIX)) {
            // A notification button.
            Playback.dispatch(action.removePrefix(ACTION_PREFIX))
            return START_NOT_STICKY
        }
        // startForegroundService() requires startForeground() soon, whatever the state is by now.
        enterForeground(buildNotification())
        render()
        return START_NOT_STICKY
    }

    override fun onBind(intent: Intent?): IBinder? = null

    /** Brings the session, notification and locks in line with `Playback`. */
    fun render() {
        val s = session ?: return
        val state = Playback.state
        // While the car's player plays, its own media session and notification speak for the app.
        if (state == Playback.NONE || Handover.nativeActive) {
            stopPlayback()
            return
        }
        s.isActive = true
        // The picture loads in the background and renders again once it is in.
        ArtLoader.want(Playback.art) { render() }
        val art = ArtLoader.bitmap.takeIf { ArtLoader.url == Playback.art }
        s.setMetadata(
            MediaMetadata.Builder()
                .putString(MediaMetadata.METADATA_KEY_TITLE, Playback.title.ifEmpty { getString(R.string.notif_idle_title) })
                .putString(MediaMetadata.METADATA_KEY_ARTIST, Playback.artist)
                .putString(MediaMetadata.METADATA_KEY_ALBUM, Playback.album)
                .apply { if (art != null) putBitmap(MediaMetadata.METADATA_KEY_ART, art) }
                .build(),
        )
        s.setPlaybackState(
            PlaybackState.Builder()
                .setActions(supportedActions())
                .setState(
                    if (state == Playback.PLAYING) PlaybackState.STATE_PLAYING else PlaybackState.STATE_PAUSED,
                    PlaybackState.PLAYBACK_POSITION_UNKNOWN,
                    if (state == Playback.PLAYING) 1f else 0f,
                )
                .build(),
        )
        val notification = buildNotification()
        if (state == Playback.PLAYING) {
            acquireLocks()
            registerNoisy()
            if (foreground) notify(notification) else enterForeground(notification)
        } else {
            releaseLocks()
            unregisterNoisy()
            if (foreground) {
                stopForeground(STOP_FOREGROUND_DETACH)
                foreground = false
            }
            notify(notification)
        }
    }

    private fun supportedActions(): Long {
        var a = PlaybackState.ACTION_PLAY or PlaybackState.ACTION_PAUSE or PlaybackState.ACTION_PLAY_PAUSE or PlaybackState.ACTION_STOP
        if ("nexttrack" in Playback.actions) a = a or PlaybackState.ACTION_SKIP_TO_NEXT
        if ("previoustrack" in Playback.actions) a = a or PlaybackState.ACTION_SKIP_TO_PREVIOUS
        return a
    }

    private fun buildNotification(): Notification {
        val playing = Playback.state == Playback.PLAYING
        val open = PendingIntent.getActivity(
            this, 0, Intent(this, MainActivity::class.java).addFlags(Intent.FLAG_ACTIVITY_SINGLE_TOP),
            PendingIntent.FLAG_IMMUTABLE or PendingIntent.FLAG_UPDATE_CURRENT,
        )
        val b = Notification.Builder(this, CHANNEL)
            .setSmallIcon(R.drawable.ic_stat_radio)
            .setContentTitle(Playback.title.ifEmpty { getString(R.string.notif_idle_title) })
            .setContentText(Playback.artist)
            .setContentIntent(open)
            .setOngoing(playing)
            .setOnlyAlertOnce(true)
            .setVisibility(Notification.VISIBILITY_PUBLIC)
            .setCategory(Notification.CATEGORY_TRANSPORT)
        ArtLoader.bitmap?.takeIf { ArtLoader.url == Playback.art }?.let { b.setLargeIcon(it) }
        val shown = ArrayList<Int>()
        if ("previoustrack" in Playback.actions) {
            b.addAction(action(android.R.drawable.ic_media_previous, R.string.action_previous, "previoustrack"))
            shown += shown.size
        }
        b.addAction(
            if (playing) action(android.R.drawable.ic_media_pause, R.string.action_pause, "pause")
            else action(android.R.drawable.ic_media_play, R.string.action_play, "play"),
        )
        shown += shown.size
        if ("nexttrack" in Playback.actions) {
            b.addAction(action(android.R.drawable.ic_media_next, R.string.action_next, "nexttrack"))
            shown += shown.size
        }
        val style = Notification.MediaStyle().setShowActionsInCompactView(*shown.toIntArray())
        session?.let { style.setMediaSession(it.sessionToken) }
        b.setStyle(style)
        return b.build()
    }

    private fun action(icon: Int, label: Int, name: String): Notification.Action {
        val pi = PendingIntent.getService(
            this, name.hashCode(), Intent(this, PlaybackService::class.java).setAction(ACTION_PREFIX + name),
            PendingIntent.FLAG_IMMUTABLE or PendingIntent.FLAG_UPDATE_CURRENT,
        )
        return Notification.Action.Builder(android.graphics.drawable.Icon.createWithResource(this, icon), getString(label), pi).build()
    }

    private fun enterForeground(n: Notification) {
        try {
            ServiceCompat.startForeground(this, NOTIFICATION_ID, n, ServiceInfo.FOREGROUND_SERVICE_TYPE_MEDIA_PLAYBACK)
            foreground = true
        } catch (e: RuntimeException) {
            // Not allowed from the background right now: still show the notification.
            Log.w(TAG, "startForeground refused: ${e.message}")
            notify(n)
        }
    }

    // A media-session notification is shown without the POST_NOTIFICATIONS permission, so there is nothing to ask for.
    @SuppressLint("MissingPermission", "NotificationPermission")
    private fun notify(n: Notification) {
        getSystemService(NotificationManager::class.java).notify(NOTIFICATION_ID, n)
    }

    // Held while audio plays and released on pause, stop and destroy; a radio can play for many hours, so no timeout.
    @SuppressLint("WakelockTimeout")
    private fun acquireLocks() {
        if (wake == null) {
            val pm = applicationContext.getSystemService(PowerManager::class.java)
            wake = pm.newWakeLock(PowerManager.PARTIAL_WAKE_LOCK, "monkale:playback").apply { setReferenceCounted(false) }
        }
        if (wake?.isHeld == false) wake?.acquire()
        if (wifi == null) {
            val wm = applicationContext.getSystemService(WifiManager::class.java)
            @Suppress("DEPRECATION")
            wifi = wm.createWifiLock(WifiManager.WIFI_MODE_FULL_HIGH_PERF, "monkale:playback").apply { setReferenceCounted(false) }
        }
        if (wifi?.isHeld == false) wifi?.acquire()
    }

    private fun releaseLocks() {
        if (wake?.isHeld == true) wake?.release()
        if (wifi?.isHeld == true) wifi?.release()
    }

    private fun registerNoisy() {
        if (noisyRegistered) return
        registerReceiver(noisy, IntentFilter(AudioManager.ACTION_AUDIO_BECOMING_NOISY))
        noisyRegistered = true
    }

    private fun unregisterNoisy() {
        if (!noisyRegistered) return
        unregisterReceiver(noisy)
        noisyRegistered = false
    }

    private fun stopPlayback() {
        releaseLocks()
        unregisterNoisy()
        session?.isActive = false
        stopForeground(STOP_FOREGROUND_REMOVE)
        foreground = false
        getSystemService(NotificationManager::class.java).cancel(NOTIFICATION_ID)
        stopSelf()
    }

    override fun onDestroy() {
        releaseLocks()
        unregisterNoisy()
        session?.release()
        session = null
        if (Playback.service === this) Playback.service = null
        super.onDestroy()
    }

    companion object {
        private const val TAG = "MonkalePlayback"
        private const val CHANNEL = "playback"
        private const val NOTIFICATION_ID = 1
        private const val ACTION_PREFIX = "io.monkale.fm.action."
    }
}
