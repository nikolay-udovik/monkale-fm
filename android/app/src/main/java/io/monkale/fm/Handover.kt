package io.monkale.fm

import androidx.media3.common.Player

/**
 * Who plays: the page (WebView, in the app) or the native player (the car, a voice command). One at a time.
 * When the native player starts, the page is told to pause (through its own media session pause handler); when the
 * page starts, the native player pauses. Main thread only.
 */
object Handover {
    /** The native player (ExoPlayer behind the car's media session), while the car service lives. */
    var native: Player? = null

    /** True while the native player is playing or about to. The page's own notification stays hidden meanwhile. */
    var nativeActive = false
        private set

    fun onNativePlayWhenReady(playWhenReady: Boolean) {
        if (nativeActive == playWhenReady) return
        nativeActive = playWhenReady
        if (playWhenReady) Playback.dispatch("pause")
        Playback.service?.render()
    }

    /** The page reports it is playing. */
    fun onWebPlaying() {
        val p = native ?: return
        nativeActive = false
        if (p.playWhenReady) p.pause()
    }
}
