package io.monkale.fm

import android.content.Context
import android.content.Intent

/**
 * What the page says is playing (from the navigator.mediaSession shim), and the way back for transport actions.
 * Main thread only. The foreground service renders it as a MediaSession and a notification.
 * Android Auto (later) replaces the sink with a native player behind the same service.
 */
object Playback {
    const val PLAYING = "playing"
    const val PAUSED = "paused"
    const val NONE = "none"

    var title = ""
        private set
    var artist = ""
        private set
    var album = ""
        private set

    /** The picture the page shows for it (the song's cover, else the Station's logo): an http(s) URL, or "". */
    var art = ""
        private set
    var state = NONE
        private set

    /** Action names the page registered a handler for: play, pause, stop, previoustrack, nexttrack, ... */
    var actions: Set<String> = emptySet()
        private set

    /** The running service, if any. */
    var service: PlaybackService? = null

    /** Delivers a transport action (from the notification, headset, lock screen) to the page. Set by the activity. */
    var sink: ((String) -> Unit)? = null

    fun setMeta(title: String, artist: String, album: String, art: String = "") {
        this.art = art
        this.title = title
        this.artist = artist
        this.album = album
    }

    fun setActions(list: Set<String>) {
        actions = list
    }

    /** Applies a new state, starting or stopping the service as needed. */
    fun setState(context: Context, newState: String) {
        state = if (newState == PLAYING || newState == PAUSED) newState else NONE
        if (state == PLAYING) Handover.onWebPlaying() // the car's player, if it was playing, steps aside
        sync(context)
    }

    fun sync(context: Context) {
        val s = service
        when {
            s != null -> s.render()
            state == PLAYING -> context.startForegroundService(Intent(context, PlaybackService::class.java))
        }
    }

    fun dispatch(action: String) {
        sink?.invoke(action)
    }

    /** The page is gone (activity destroyed): nothing plays any more. */
    fun reset(context: Context) {
        sink = null
        state = NONE
        title = ""
        artist = ""
        album = ""
        actions = emptySet()
        service?.render()
    }
}
