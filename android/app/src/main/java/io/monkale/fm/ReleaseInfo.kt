package io.monkale.fm

import org.json.JSONObject
import java.util.Locale

/** The newest Release as the updater needs it. */
class ReleaseInfo(val tag: String, val number: Int, val apkName: String, val apkUrl: String, val sumsUrl: String)

/** Pure parsing for the updater, so JVM tests cover it. */
object ReleaseParser {
    const val SUMS_NAME = "SHA256SUMS"
    private val TAG = Regex("""^r(\d+)$""")

    /** `r643` gives 643; anything else gives null. */
    fun releaseNumber(tag: String): Int? = TAG.matchEntire(tag.trim())?.groupValues?.get(1)?.toIntOrNull()

    fun apkName(number: Int) = "MonkaleFM-r$number.apk"

    /** Reads GitHub's "latest release" JSON (or a test double of it). Throws IllegalArgumentException if it lacks what we need. */
    fun parse(json: String): ReleaseInfo {
        val root = try {
            JSONObject(json)
        } catch (e: Exception) {
            throw IllegalArgumentException("the release JSON is not valid")
        }
        val tag = root.optString("tag_name")
        val number = releaseNumber(tag) ?: throw IllegalArgumentException("unexpected tag '$tag'")
        val wanted = apkName(number)
        val assets = root.optJSONArray("assets") ?: throw IllegalArgumentException("the release has no assets")
        var apk: String? = null
        var sums: String? = null
        for (i in 0 until assets.length()) {
            val a = assets.optJSONObject(i) ?: continue
            val url = a.optString("browser_download_url")
            when (a.optString("name")) {
                wanted -> apk = url
                SUMS_NAME -> sums = url
            }
        }
        if (apk.isNullOrEmpty()) throw IllegalArgumentException("the release has no $wanted")
        if (sums.isNullOrEmpty()) throw IllegalArgumentException("the release has no $SUMS_NAME")
        return ReleaseInfo(tag, number, wanted, apk, sums)
    }

    /** The hash listed for `fileName` in a `sha256sum`-style file ("<hex>  name" or "<hex> *name"), lower case; null if absent. */
    fun checksumFor(sums: String, fileName: String): String? {
        for (line in sums.lineSequence()) {
            val t = line.trim()
            if (t.isEmpty() || t.startsWith("#")) continue
            val space = t.indexOfFirst { it == ' ' || it == '\t' }
            if (space < 0) continue
            val hash = t.substring(0, space)
            val name = t.substring(space).trim().removePrefix("*")
            if (name == fileName && hash.length == 64 && hash.all { it in '0'..'9' || it in 'a'..'f' || it in 'A'..'F' }) {
                return hash.lowercase(Locale.ROOT)
            }
        }
        return null
    }
}
