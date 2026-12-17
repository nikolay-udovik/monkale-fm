package io.monkale.fm

import java.io.IOException
import java.net.HttpURLConnection
import java.net.URL

/**
 * Radio Browser, for what the car does without the page: name search (top 20 by votes) and a Station by uuid.
 * The servers are tried in turn: the first answer wins, and is tried first next time.
 */
object RadioBrowser {
    private val HOSTS = listOf("de1", "fi1", "nl1", "at1").map { "$it.api.radio-browser.info" }
    private const val TIMEOUT_MS = 6_000

    @Volatile
    private var preferred: String? = null

    private fun hosts(): List<String> = listOfNotNull(preferred) + HOSTS.filter { it != preferred }

    private fun get(path: String): String {
        var last: IOException? = null
        for (host in hosts()) {
            try {
                val c = URL("https://$host$path").openConnection() as HttpURLConnection
                c.connectTimeout = TIMEOUT_MS
                c.readTimeout = TIMEOUT_MS
                // Radio Browser asks for a speaking agent string.
                c.setRequestProperty("User-Agent", "MonkaleFM/r${BuildConfig.VERSION_CODE}")
                try {
                    if (c.responseCode !in 200..299) throw IOException("HTTP ${c.responseCode} from $host")
                    val text = c.inputStream.use { String(it.readBytes(), Charsets.UTF_8) }
                    preferred = host
                    return text
                } finally {
                    c.disconnect()
                }
            } catch (e: IOException) {
                last = e
            }
        }
        throw last ?: IOException("no Radio Browser server")
    }

    /** Top `limit` working Stations whose name matches, by votes. Throws IOException when no server answers. */
    fun search(query: String, limit: Int = 20): List<Station> =
        if (query.isBlank()) emptyList() else Snapshots.parseSearch(get(Snapshots.searchPath(query, limit)), limit)

    /** One Station by uuid, or null when Radio Browser does not know it. Throws IOException when no server answers. */
    fun byUuid(uuid: String): Station? =
        Snapshots.parseSearch(get("/json/stations/byuuid/" + java.net.URLEncoder.encode(uuid, "UTF-8")), 1).firstOrNull()
}
