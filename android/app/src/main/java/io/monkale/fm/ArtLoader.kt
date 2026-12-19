package io.monkale.fm

import android.graphics.Bitmap
import android.graphics.BitmapFactory
import android.os.Handler
import android.os.Looper
import java.net.HttpURLConnection
import java.net.URL
import java.util.concurrent.Executors

/**
 * Fetches the picture for the lock screen and the media notification: the page passes a URL, and only the page's
 * WebView could read it (MediaMetadata does not load URLs), so the app loads it once here. Natively, so a logo whose
 * site sends no CORS headers loads too. One at a time, the last asked wins; the result comes back on the main thread.
 */
object ArtLoader {
    private const val MAX_BYTES = 4 * 1024 * 1024
    private const val SIDE = 512
    private val pool = Executors.newSingleThreadExecutor()
    private val main = Handler(Looper.getMainLooper())

    /** The URL [bitmap] is for ("" for none). */
    var url = ""
        private set
    var bitmap: Bitmap? = null
        private set
    private var wanted = ""

    /** Starts loading [u] unless it is the current one; [done] runs on the main thread once it changed. */
    fun want(u: String, done: () -> Unit) {
        if (u == wanted) return
        wanted = u
        if (!u.startsWith("https://") && !u.startsWith("http://")) {
            url = ""
            bitmap = null
            return
        }
        pool.execute {
            val b = if (wanted == u) fetch(u) else null
            main.post {
                if (wanted != u) return@post
                url = u
                bitmap = b
                done()
            }
        }
    }

    private fun fetch(u: String): Bitmap? = try {
        val c = URL(u).openConnection() as HttpURLConnection
        c.connectTimeout = 8000
        c.readTimeout = 8000
        c.instanceFollowRedirects = true
        c.setRequestProperty("User-Agent", "MonkaleFM")
        try {
            if (c.responseCode !in 200..299) null
            else {
                val bytes = c.inputStream.use { read(it) }
                if (bytes == null) null else decode(bytes)
            }
        } finally {
            c.disconnect()
        }
    } catch (_: Exception) {
        null
    }

    /** The whole body, or null past [MAX_BYTES] (readNBytes needs API 33). */
    private fun read(input: java.io.InputStream): ByteArray? {
        val out = java.io.ByteArrayOutputStream()
        val buf = ByteArray(16 * 1024)
        while (true) {
            val n = input.read(buf)
            if (n < 0) return out.toByteArray()
            out.write(buf, 0, n)
            if (out.size() > MAX_BYTES) return null
        }
    }

    /** Decodes at most [SIDE] px on the long side, so a big cover does not weigh on the notification. */
    private fun decode(bytes: ByteArray): Bitmap? {
        val o = BitmapFactory.Options().apply { inJustDecodeBounds = true }
        BitmapFactory.decodeByteArray(bytes, 0, bytes.size, o)
        if (o.outWidth <= 0 || o.outHeight <= 0) return null
        var sample = 1
        while (maxOf(o.outWidth, o.outHeight) / (sample * 2) >= SIDE) sample *= 2
        return BitmapFactory.decodeByteArray(bytes, 0, bytes.size, BitmapFactory.Options().apply { inSampleSize = sample })
    }
}
