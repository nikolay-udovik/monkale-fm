package io.monkale.fm

import android.content.Intent
import android.net.Uri
import androidx.media3.common.AudioAttributes
import androidx.media3.common.C
import androidx.media3.common.MediaItem
import androidx.media3.common.MediaMetadata
import androidx.media3.common.MimeTypes
import androidx.media3.common.PlaybackException
import androidx.media3.common.Metadata
import androidx.media3.common.Player
import androidx.media3.common.util.UnstableApi
import androidx.media3.datasource.DefaultHttpDataSource
import androidx.media3.exoplayer.ExoPlayer
import androidx.media3.exoplayer.source.DefaultMediaSourceFactory
import androidx.media3.extractor.metadata.icy.IcyInfo
import androidx.media3.session.DefaultMediaNotificationProvider
import androidx.media3.session.LibraryResult
import androidx.media3.session.MediaLibraryService
import androidx.media3.session.MediaSession
import androidx.media3.session.SessionError
import com.google.common.collect.ImmutableList
import com.google.common.util.concurrent.Futures
import com.google.common.util.concurrent.ListenableFuture
import com.google.common.util.concurrent.SettableFuture
import java.util.concurrent.Executors

/**
 * The car's side of the app (Android Auto, Assistant, Bluetooth, the lock screen when the car plays): a Media3
 * MediaLibraryService with ExoPlayer, so it plays from a cold start with no Activity and no WebView.
 * The browse tree comes from [StateStore] (what the page saved) and search from Radio Browser.
 * Exactly one of this player and the page's WebView plays at a time: see [Handover].
 */
@UnstableApi
class RadioService : MediaLibraryService() {
    private var session: MediaLibrarySession? = null
    private var exo: ExoPlayer? = null
    private val io = Executors.newCachedThreadPool()
    private val searches = java.util.concurrent.ConcurrentHashMap<String, List<Station>>()

    override fun onCreate() {
        super.onCreate()
        StateStore.load(this)
        val http = DefaultHttpDataSource.Factory()
            .setUserAgent("MonkaleFM/r${BuildConfig.VERSION_CODE}")
            .setAllowCrossProtocolRedirects(true)
            .setConnectTimeoutMs(10_000)
            .setReadTimeoutMs(20_000)
        val player = ExoPlayer.Builder(this)
            .setMediaSourceFactory(DefaultMediaSourceFactory(this).setDataSourceFactory(http))
            .setAudioAttributes(AudioAttributes.Builder().setUsage(C.USAGE_MEDIA).setContentType(C.AUDIO_CONTENT_TYPE_MUSIC).build(), true)
            .setHandleAudioBecomingNoisy(true)
            .setWakeMode(C.WAKE_MODE_NETWORK) // wake and Wi-Fi locks while playing
            .build()
        exo = player
        val wrapper = RadioPlayer(player)
        player.addListener(object : Player.Listener {
            // ExoPlayer keeps the item's own title over the stream's, so the ICY title (the song) is applied by RadioPlayer.
            override fun onMetadata(metadata: Metadata) {
                for (i in 0 until metadata.length()) {
                    (metadata[i] as? IcyInfo)?.let { wrapper.streamTitle = it.title?.takeIf { t -> t.isNotBlank() } }
                }
            }

            override fun onPlayWhenReadyChanged(playWhenReady: Boolean, reason: Int) = Handover.onNativePlayWhenReady(playWhenReady)

            override fun onMediaItemTransition(mediaItem: MediaItem?, reason: Int) {
                wrapper.streamTitle = null
                val uuid = mediaItem?.mediaId?.let(LibraryTree::stationUuid) ?: return
                (StateStore.snapshot.find(uuid) ?: searches.values.flatten().firstOrNull { it.uuid == uuid })?.let { StateStore.recordCarPlay(this@RadioService, it) }
            }
        })
        Handover.native = player
        session = MediaLibrarySession.Builder(this, wrapper, Callback())
            .setId("monkale-car")
            .build()
        setMediaNotificationProvider(DefaultMediaNotificationProvider.Builder(this).build().also { it.setSmallIcon(R.drawable.ic_stat_radio) })
        StateStore.listeners.add(treeChanged)
    }

    private val treeChanged: () -> Unit = {
        session?.apply {
            notifyChildrenChanged(LibraryTree.ROOT, 2, null)
            notifyChildrenChanged(LibraryTree.FAVORITES, StateStore.snapshot.favorites.size, null)
            notifyChildrenChanged(LibraryTree.RECENT, StateStore.snapshot.recent().size, null)
        }
    }

    override fun onGetSession(controllerInfo: MediaSession.ControllerInfo): MediaLibrarySession? = session

    override fun onTaskRemoved(rootIntent: Intent?) {
        // The app was swiped away: nothing keeps playing for the car without a listener.
        if (exo?.playWhenReady != true) stopSelf()
    }

    override fun onDestroy() {
        StateStore.listeners.remove(treeChanged)
        Handover.native = null
        Handover.onNativePlayWhenReady(false)
        session?.release()
        session = null
        exo?.release()
        exo = null
        io.shutdownNow()
        super.onDestroy()
    }

    /**
     * The session's player. It adds two things to ExoPlayer: the ICY title (the song) shown as the current title while the
     * Station name stays as artist, and readable errors (the car shows `PlaybackException.message`, so it must say what
     * happened, not "Source error").
     */
    private class RadioPlayer(player: ExoPlayer) : androidx.media3.common.ForwardingSimpleBasePlayer(player) {
        var streamTitle: String? = null
            set(value) {
                if (field == value) return
                field = value
                invalidateState()
            }

        override fun getState(): State {
            val state = super.getState()
            val b = state.buildUpon()
            val index = state.currentMediaItemIndex
            val playlist = state.playlist
            val title = streamTitle
            if (title != null && index in playlist.indices) {
                val item = playlist[index]
                b.setPlaylist(playlist.toMutableList().also { it[index] = item.buildUpon().setMediaMetadata((item.mediaMetadata ?: MediaMetadata.EMPTY).buildUpon().setTitle(title).build()).build() })
            }
            val e = state.playerError ?: return b.build()
            return b.setPlayerError(PlaybackException(friendlyError(e), e.cause, e.errorCode)).build()
        }
    }

    private inner class Callback : MediaLibrarySession.Callback {
        /**
         * Accept every controller with every player command. The default withholds `SET_MEDIA_ITEM` from controllers that are
         * not "trusted" (Android Auto is, a voice assistant or a third-party browser may not be), and then a tap on a row is
         * silently ignored. Nothing here is sensitive: it is a radio.
         */
        override fun onConnect(session: MediaSession, controller: MediaSession.ControllerInfo): MediaSession.ConnectionResult =
            MediaSession.ConnectionResult.AcceptedResultBuilder(session)
                .setAvailableSessionCommands(MediaSession.ConnectionResult.DEFAULT_SESSION_AND_LIBRARY_COMMANDS)
                .setAvailablePlayerCommands(Player.Commands.Builder().addAllCommands().build())
                .build()

        override fun onGetLibraryRoot(session: MediaLibrarySession, browser: MediaSession.ControllerInfo, params: LibraryParams?): ListenableFuture<LibraryResult<MediaItem>> =
            Futures.immediateFuture(LibraryResult.ofItem(toItem(LibraryTree.root()), params))

        override fun onGetChildren(
            session: MediaLibrarySession,
            browser: MediaSession.ControllerInfo,
            parentId: String,
            page: Int,
            pageSize: Int,
            params: LibraryParams?,
        ): ListenableFuture<LibraryResult<ImmutableList<MediaItem>>> {
            // No paging: Android Auto does not use it.
            val nodes = LibraryTree.children(parentId, StateStore.snapshot)
                ?: return Futures.immediateFuture(LibraryResult.ofError(SessionError.ERROR_BAD_VALUE))
            return Futures.immediateFuture(LibraryResult.ofItemList(ImmutableList.copyOf(nodes.map(::toItem)), params))
        }

        override fun onGetItem(session: MediaLibrarySession, browser: MediaSession.ControllerInfo, mediaId: String): ListenableFuture<LibraryResult<MediaItem>> {
            val node = LibraryTree.item(mediaId, StateStore.snapshot)
                ?: LibraryTree.stationUuid(mediaId)?.let { u -> searches.values.flatten().firstOrNull { it.uuid == u } }?.let(LibraryTree::node)
                ?: return Futures.immediateFuture(LibraryResult.ofError(SessionError.ERROR_BAD_VALUE))
            return Futures.immediateFuture(LibraryResult.ofItem(toItem(node), null))
        }

        override fun onSearch(session: MediaLibrarySession, browser: MediaSession.ControllerInfo, query: String, params: LibraryParams?): ListenableFuture<LibraryResult<Void>> {
            io.execute {
                val found = try {
                    RadioBrowser.search(query)
                } catch (_: Exception) {
                    emptyList()
                }
                searches[query] = found
                session.notifySearchResultChanged(browser, query, found.size, params)
            }
            return Futures.immediateFuture(LibraryResult.ofVoid())
        }

        override fun onGetSearchResult(
            session: MediaLibrarySession,
            browser: MediaSession.ControllerInfo,
            query: String,
            page: Int,
            pageSize: Int,
            params: LibraryParams?,
        ): ListenableFuture<LibraryResult<ImmutableList<MediaItem>>> {
            val f = SettableFuture.create<LibraryResult<ImmutableList<MediaItem>>>()
            io.execute {
                try {
                    val found = searches[query] ?: RadioBrowser.search(query).also { searches[query] = it }
                    f.set(LibraryResult.ofItemList(ImmutableList.copyOf(found.map { toItem(LibraryTree.node(it)) }), params))
                } catch (e: Exception) {
                    f.set(LibraryResult.ofError(SessionError.ERROR_IO))
                }
            }
            return f
        }

        /**
         * Turns what a controller asks to play into something ExoPlayer can play: a tap on a browse row (media id only), or
         * a voice command (a search query; an empty one means "the last Station"). Nothing starts by itself on connect.
         */
        override fun onAddMediaItems(mediaSession: MediaSession, controller: MediaSession.ControllerInfo, mediaItems: List<MediaItem>): ListenableFuture<List<MediaItem>> {
            val f = SettableFuture.create<List<MediaItem>>()
            io.execute {
                try {
                    val out = ArrayList<MediaItem>()
                    for (item in mediaItems) {
                        val s = resolve(item) ?: throw UnsupportedOperationException(NOT_FOUND)
                        out += toItem(LibraryTree.node(s), forPlayback = true)
                    }
                    f.set(out)
                } catch (e: Exception) {
                    f.setException(e)
                }
            }
            return f
        }

        private fun resolve(item: MediaItem): Station? {
            val query = item.requestMetadata.searchQuery
            if (query != null) {
                if (query.isBlank()) return StateStore.snapshot.last() // "play music on MonkaleFM": the last Station
                return RadioBrowser.search(query, 1).firstOrNull()
            }
            val uuid = LibraryTree.stationUuid(item.mediaId) ?: return null
            return StateStore.snapshot.find(uuid)
                ?: searches.values.flatten().firstOrNull { it.uuid == uuid }
                ?: RadioBrowser.byUuid(uuid)
        }
    }

    private fun toItem(node: Node, forPlayback: Boolean = false): MediaItem {
        val meta = MediaMetadata.Builder()
            .setTitle(node.title)
            .setSubtitle(node.subtitle.ifEmpty { null })
            .setIsBrowsable(node.browsable)
            .setIsPlayable(!node.browsable)
            .setMediaType(if (node.browsable) MediaMetadata.MEDIA_TYPE_FOLDER_MIXED else MediaMetadata.MEDIA_TYPE_RADIO_STATION)
            // Artwork must be a local URI; the Station favicons are remote, so every row shows the app icon.
            .setArtworkUri(ARTWORK)
        val b = MediaItem.Builder().setMediaId(node.id)
        node.station?.let { s ->
            // Playing: the Station's own name stays (as artist) when ICY replaces the title with the song. In a list the row
            // shows the name and the subtitle only.
            if (forPlayback) meta.setArtist(s.name)
            b.setUri(Uri.parse(s.url))
            if (s.hls) b.setMimeType(MimeTypes.APPLICATION_M3U8)
        }
        return b.setMediaMetadata(meta.build()).build()
    }

    companion object {
        private const val NOT_FOUND = "Station not found"
        val ARTWORK: Uri = Uri.parse("android.resource://io.monkale.fm/drawable/ic_artwork")

        /** What the car shows when the stream fails: plain words, no exception class names. */
        fun friendlyError(e: PlaybackException): String = when (e.errorCode) {
            PlaybackException.ERROR_CODE_IO_NETWORK_CONNECTION_FAILED,
            PlaybackException.ERROR_CODE_IO_NETWORK_CONNECTION_TIMEOUT -> "Station not reachable. Check the connection."
            PlaybackException.ERROR_CODE_IO_BAD_HTTP_STATUS,
            PlaybackException.ERROR_CODE_IO_FILE_NOT_FOUND -> "Station is offline or has moved."
            PlaybackException.ERROR_CODE_IO_CLEARTEXT_NOT_PERMITTED -> "Station needs a secure connection."
            PlaybackException.ERROR_CODE_PARSING_CONTAINER_UNSUPPORTED,
            PlaybackException.ERROR_CODE_PARSING_CONTAINER_MALFORMED,
            PlaybackException.ERROR_CODE_DECODING_FAILED,
            PlaybackException.ERROR_CODE_DECODER_INIT_FAILED -> "This Station's audio format cannot be played."
            else -> "Cannot play this Station."
        }
    }
}
