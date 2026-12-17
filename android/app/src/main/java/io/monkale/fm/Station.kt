package io.monkale.fm

import org.json.JSONArray
import org.json.JSONObject
import java.net.URLEncoder
import java.util.Locale

/** What the car needs to know about a Station. Mirrors the fields of the web app's `Station` that matter for playback. */
data class Station(
    val uuid: String,
    val name: String,
    val url: String,
    val favicon: String = "",
    val hls: Boolean = false,
    val codec: String = "",
    val bitrate: Int = 0,
    val country: String = "",
    val tags: List<String> = emptyList(),
) {
    /** One line under the name in the car's list: country, codec and bitrate when known. */
    fun subtitle(): String =
        listOfNotNull(
            country.ifBlank { null },
            codec.ifBlank { null }?.uppercase(Locale.ROOT)?.let { c -> if (bitrate > 0) "$c $bitrate" else c },
        ).joinToString(" · ")

    fun toJson(): JSONObject = JSONObject()
        .put("uuid", uuid).put("name", name).put("url", url).put("favicon", favicon).put("hls", hls)
        .put("codec", codec).put("bitrate", bitrate).put("country", country).put("tags", JSONArray(tags))
}

/** A Station and when the listener last touched it (favorite added, or played). */
data class Entry(val station: Station, val at: Long)

/** What the web app has saved that the car shows: Favorites and History, plus what the car itself played. */
data class Snapshot(
    val favorites: List<Entry> = emptyList(),
    val history: List<Entry> = emptyList(),
    /** Stations played by the native player (the car), newest first. */
    val carPlayed: List<Entry> = emptyList(),
) {
    /** Every Station we know by uuid (for resolving a media id). */
    fun find(uuid: String): Station? =
        (favorites + history + carPlayed).firstOrNull { it.station.uuid == uuid }?.station

    /** Recent: History and the car's own plays merged, newest first, each Station once. */
    fun recent(limit: Int = Snapshots.RECENT_LIMIT): List<Station> =
        (history + carPlayed).sortedByDescending { it.at }.distinctBy { it.station.uuid }.take(limit).map { it.station }

    /** The Station most recently played, in the app or in the car; null if none. */
    fun last(): Station? = (history + carPlayed).maxByOrNull { it.at }?.station
}

object Snapshots {
    const val RECENT_LIMIT = 50
    const val FAVORITES_LIMIT = 200
    private const val URL_MAX = 2048
    private const val NAME_MAX = 200

    private fun str(o: JSONObject, key: String, max: Int): String {
        val v = o.opt(key)
        return if (v is String) v.trim().take(max) else ""
    }

    /** One station object, or null when it cannot be played (no uuid, or no http(s) stream URL). */
    fun station(o: JSONObject?): Station? {
        if (o == null) return null
        val uuid = str(o, "uuid", 64)
        val url = str(o, "url", URL_MAX)
        val name = str(o, "name", NAME_MAX).ifBlank { uuid }
        if (uuid.isEmpty() || !(url.startsWith("http://") || url.startsWith("https://"))) return null
        val tags = o.optJSONArray("tags")?.let { a -> (0 until a.length()).mapNotNull { (a.opt(it) as? String)?.take(40) }.take(3) } ?: emptyList()
        return Station(
            uuid = uuid,
            name = name,
            url = url,
            favicon = str(o, "favicon", URL_MAX),
            hls = o.optBoolean("hls", false),
            codec = str(o, "codec", 20),
            bitrate = o.optInt("bitrate", 0).coerceIn(0, 100_000),
            country = str(o, "country", 60),
            tags = tags,
        )
    }

    private fun entries(a: JSONArray?, stationKey: String, atKey: String, limit: Int): List<Entry> {
        if (a == null) return emptyList()
        val out = ArrayList<Entry>()
        for (i in 0 until a.length()) {
            val e = a.optJSONObject(i) ?: continue
            val s = station(e.optJSONObject(stationKey)) ?: continue
            out += Entry(s, e.optLong(atKey, 0))
            if (out.size >= limit) break
        }
        return out
    }

    /**
     * Reads the web app's `mr:v1:state` JSON (or our own trimmed copy of it: same field names). Never throws: anything
     * unreadable gives an empty snapshot. Entries without a playable URL are dropped.
     */
    fun parse(json: String?): Snapshot {
        if (json.isNullOrBlank()) return Snapshot()
        val o = try {
            JSONObject(json)
        } catch (_: Exception) {
            return Snapshot()
        }
        return Snapshot(
            favorites = entries(o.optJSONArray("favorites"), "station", "addedAt", Snapshots.FAVORITES_LIMIT),
            history = entries(o.optJSONArray("history"), "station", "playedAt", 200),
            carPlayed = entries(o.optJSONArray("carPlayed"), "station", "playedAt", RECENT_LIMIT),
        )
    }

    /** The file form: the same shape as the web state, trimmed to what the car uses, plus `carPlayed`. */
    fun serialize(s: Snapshot): String {
        fun arr(list: List<Entry>, atKey: String) = JSONArray().also { a ->
            for (e in list) a.put(JSONObject().put("station", e.station.toJson()).put(atKey, e.at))
        }
        return JSONObject()
            .put("favorites", arr(s.favorites, "addedAt"))
            .put("history", arr(s.history, "playedAt"))
            .put("carPlayed", arr(s.carPlayed, "playedAt"))
            .toString()
    }

    // --- Radio Browser

    /** Radio Browser `stations/search` JSON to Stations: `url_resolved` first, then `url`; broken entries are dropped. */
    fun parseSearch(json: String?, limit: Int = 20): List<Station> {
        if (json.isNullOrBlank()) return emptyList()
        val a = try {
            JSONArray(json)
        } catch (_: Exception) {
            return emptyList()
        }
        val out = ArrayList<Station>()
        for (i in 0 until a.length()) {
            val o = a.optJSONObject(i) ?: continue
            if (o.has("lastcheckok") && o.optInt("lastcheckok", 1) == 0) continue
            val resolved = o.optString("url_resolved", "").trim()
            val url = resolved.ifEmpty { o.optString("url", "").trim() }
            val tags = o.optString("tags", "").split(',').map { it.trim().lowercase(Locale.ROOT) }.filter { it.isNotEmpty() }.distinct().take(3)
            val s = station(
                JSONObject()
                    .put("uuid", o.optString("stationuuid", ""))
                    .put("name", o.optString("name", ""))
                    .put("url", url)
                    .put("favicon", o.optString("favicon", ""))
                    .put("hls", o.optInt("hls", 0) == 1)
                    .put("codec", o.optString("codec", ""))
                    .put("bitrate", o.optInt("bitrate", 0))
                    .put("country", o.optString("country", ""))
                    .put("tags", JSONArray(tags)),
            ) ?: continue
            out += s
            if (out.size >= limit) break
        }
        return out
    }

    /** The path and query of a name search: top `limit` by votes, working stations only. */
    fun searchPath(query: String, limit: Int = 20): String =
        "/json/stations/search?name=${URLEncoder.encode(query.trim(), "UTF-8")}&limit=$limit&order=votes&reverse=true&hidebroken=true"
}
