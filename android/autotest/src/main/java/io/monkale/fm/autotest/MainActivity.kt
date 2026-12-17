package io.monkale.fm.autotest

import android.app.Activity
import android.content.ComponentName
import android.content.Intent
import android.support.v4.media.MediaBrowserCompat
import android.support.v4.media.MediaMetadataCompat
import android.support.v4.media.session.MediaControllerCompat
import android.support.v4.media.session.PlaybackStateCompat
import android.os.Bundle
import android.util.Log
import org.json.JSONArray
import org.json.JSONObject

/**
 * Driven by `adb shell am start -n io.monkale.fm.autotest/.MainActivity --es id <n> --es cmd <command> [--es arg <x>]`.
 * Every command answers with one logcat line: `AUTOTEST <id> <json>`.
 * Commands: connect, children <parentId>, search <query>, play <mediaId>, playSearch <query>, pause, state, disconnect.
 */
class MainActivity : Activity() {
    private var browser: MediaBrowserCompat? = null
    private var controller: MediaControllerCompat? = null

    override fun onCreate(savedInstanceState: Bundle?) {
        super.onCreate(savedInstanceState)
        handle(intent)
    }

    override fun onNewIntent(intent: Intent) {
        super.onNewIntent(intent)
        handle(intent)
    }

    private fun reply(id: String, json: JSONObject) {
        Log.i("AUTOTEST", "$id $json")
    }

    private fun handle(i: Intent) {
        val id = i.getStringExtra("id") ?: return
        val arg = (i.getStringExtra("arg") ?: "").let { if (it == "<empty>") "" else it }
        try {
            when (i.getStringExtra("cmd")) {
                "connect" -> connect(id)
                "children" -> children(id, arg)
                "search" -> search(id, arg)
                "play" -> {
                    controller!!.transportControls.playFromMediaId(arg, null)
                    reply(id, JSONObject().put("ok", true))
                }
                "playSearch" -> {
                    controller!!.transportControls.playFromSearch(arg, null)
                    reply(id, JSONObject().put("ok", true))
                }
                "pause" -> {
                    controller!!.transportControls.pause()
                    reply(id, JSONObject().put("ok", true))
                }
                "state" -> reply(id, state())
                "disconnect" -> {
                    browser?.disconnect()
                    browser = null
                    controller = null
                    reply(id, JSONObject().put("ok", true))
                }
                else -> reply(id, JSONObject().put("error", "unknown command"))
            }
        } catch (e: Exception) {
            reply(id, JSONObject().put("error", e.toString()))
        }
    }

    private fun connect(id: String) {
        browser?.disconnect()
        val b = MediaBrowserCompat(
            this,
            ComponentName("io.monkale.fm", "io.monkale.fm.RadioService"),
            object : MediaBrowserCompat.ConnectionCallback() {
                override fun onConnected() {
                    val token = browser!!.sessionToken
                    controller = MediaControllerCompat(this@MainActivity, token)
                    reply(id, JSONObject().put("connected", true).put("root", browser!!.root).put("state", state()))
                }

                override fun onConnectionFailed() = reply(id, JSONObject().put("connected", false).put("error", "connection failed"))
                override fun onConnectionSuspended() = reply(id, JSONObject().put("connected", false).put("error", "suspended"))
            },
            null,
        )
        browser = b
        b.connect()
    }

    private fun item(m: MediaBrowserCompat.MediaItem) = JSONObject()
        .put("id", m.mediaId)
        .put("title", m.description.title?.toString())
        .put("subtitle", m.description.subtitle?.toString())
        .put("browsable", m.isBrowsable)
        .put("playable", m.isPlayable)
        .put("icon", m.description.iconUri?.toString())

    private fun children(id: String, parent: String) {
        val b = browser ?: throw IllegalStateException("not connected")
        b.subscribe(
            parent,
            object : MediaBrowserCompat.SubscriptionCallback() {
                override fun onChildrenLoaded(parentId: String, children: List<MediaBrowserCompat.MediaItem>) {
                    b.unsubscribe(parent)
                    reply(id, JSONObject().put("parent", parentId).put("items", JSONArray(children.map(::item))))
                }

                override fun onError(parentId: String) {
                    b.unsubscribe(parent)
                    reply(id, JSONObject().put("parent", parentId).put("error", "subscribe failed"))
                }
            },
        )
    }

    private fun search(id: String, query: String) {
        val b = browser ?: throw IllegalStateException("not connected")
        b.search(
            query, null,
            object : MediaBrowserCompat.SearchCallback() {
                override fun onSearchResult(q: String, extras: Bundle?, items: List<MediaBrowserCompat.MediaItem>) =
                    reply(id, JSONObject().put("query", q).put("items", JSONArray(items.map(::item))))

                override fun onError(q: String, extras: Bundle?) = reply(id, JSONObject().put("query", q).put("error", "search failed"))
            },
        )
    }

    private fun state(): JSONObject {
        val c = controller ?: return JSONObject().put("error", "no controller")
        val s = c.playbackState
        val m = c.metadata
        return JSONObject()
            .put("state", s?.state ?: -1)
            .put("stateName", name(s?.state))
            .put("errorMessage", s?.errorMessage?.toString())
            .put("title", m?.getString(MediaMetadataCompat.METADATA_KEY_TITLE))
            .put("artist", m?.getString(MediaMetadataCompat.METADATA_KEY_ARTIST))
            .put("mediaId", m?.getString(MediaMetadataCompat.METADATA_KEY_MEDIA_ID))
            .put("artUri", m?.getString(MediaMetadataCompat.METADATA_KEY_ART_URI) ?: m?.getString(MediaMetadataCompat.METADATA_KEY_DISPLAY_ICON_URI))
            .put("actions", s?.actions ?: 0L)
    }

    private fun name(state: Int?): String = when (state) {
        PlaybackStateCompat.STATE_NONE -> "NONE"
        PlaybackStateCompat.STATE_STOPPED -> "STOPPED"
        PlaybackStateCompat.STATE_PAUSED -> "PAUSED"
        PlaybackStateCompat.STATE_PLAYING -> "PLAYING"
        PlaybackStateCompat.STATE_BUFFERING -> "BUFFERING"
        PlaybackStateCompat.STATE_ERROR -> "ERROR"
        PlaybackStateCompat.STATE_CONNECTING -> "CONNECTING"
        else -> "UNKNOWN($state)"
    }
}
