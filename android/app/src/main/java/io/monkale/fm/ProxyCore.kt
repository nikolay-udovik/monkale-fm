package io.monkale.fm

import java.io.ByteArrayInputStream
import java.io.FilterInputStream
import java.io.IOException
import java.io.InputStream
import java.io.SequenceInputStream
import java.net.HttpURLConnection
import java.net.URI
import java.net.URL
import java.util.Locale

/** What the WebView sent for one request. Header names keep the case WebView used. */
class ProxyRequest(val url: String, val method: String, val headers: Map<String, String>)

/** What to hand back to WebView. `status` is always in 100..299 or 400..599 (WebResourceResponse refuses 3xx). */
class ProxyResponse(
    val status: Int,
    val reason: String,
    val mimeType: String,
    val charset: String?,
    val headers: Map<String, String>,
    val body: InputStream,
    /** Why this is a 502, for the log. */
    val error: String? = null,
)

/**
 * The streaming CORS proxy behind `shouldInterceptRequest`, with no Android types so it runs in JVM tests.
 *
 * Why it exists: the page runs on https://fm.monkale.io and plays http radio streams that send no CORS headers.
 * We fetch them natively and answer with `Access-Control-Allow-Origin: *`. Pitfalls this code handles (see
 * .scratch/native-release/research/android-shell.md, section 3):
 *  - WebView's stream loader takes `available()` as the body length, so the stream reports 0.
 *  - It applies `Range` itself, so `Range` is never forwarded upstream (a live stream has no offset).
 *  - A WebResourceResponse cannot redirect, so redirects are followed here, by hand.
 *  - CORS stays enforced on our answer, so `OPTIONS` preflights (`Icy-MetaData` is not safelisted) are answered here.
 */
object ProxyCore {
    const val MAX_REDIRECTS = 5
    private const val CONNECT_TIMEOUT_MS = 10_000
    private const val READ_TIMEOUT_MS = 30_000
    private const val PLAYLIST_LIMIT = 1 shl 20

    private val METHODS = setOf("GET", "HEAD", "OPTIONS")

    // Request headers that must not reach the origin server.
    private val DROP_REQUEST = setOf(
        "range", "if-range", "host", "accept-encoding", "connection", "content-length",
        "origin", "referer", "cookie", "x-requested-with",
        "access-control-request-method", "access-control-request-headers",
    )

    // Response headers that describe the upstream hop, not our answer (or that we replace).
    private val DROP_RESPONSE = setOf(
        "content-length", "content-encoding", "transfer-encoding", "connection", "keep-alive",
        "content-range", "accept-ranges", "location", "set-cookie", "set-cookie2", "content-type", "client-via",
    )

    /** Only cross-origin GET, HEAD and OPTIONS on http(s) are proxied; everything else loads normally. */
    fun shouldProxy(url: String, method: String, ownHost: String): Boolean {
        if (method.uppercase(Locale.ROOT) !in METHODS) return false
        val uri = try {
            URI(url)
        } catch (_: Exception) {
            return false
        }
        val scheme = uri.scheme?.lowercase(Locale.ROOT)
        if (scheme != "http" && scheme != "https") return false
        val host = uri.host ?: return false
        return !host.equals(ownHost, ignoreCase = true)
    }

    /** Path of the same-origin proxy: `https://fm.monkale.io/__proxy?u=<encoded http(s) URL>` (see `unwrap`). */
    const val PROXY_PATH = "/__proxy"

    /**
     * The target of a `/__proxy?u=` request, or null if it is not a plain http(s) URL on another host.
     * Why it exists: Chrome blocks `<audio>` from an http URL whose host is an IP literal on an https page, whatever
     * the WebView's mixed-content mode says, and no native hook runs before that check. A same-origin https URL
     * has no mixed content and no CORS, and our interceptor serves it.
     */
    fun unwrap(target: String?, ownHost: String): String? {
        if (target.isNullOrEmpty()) return null
        return if (shouldProxy(target, "GET", ownHost)) target else null
    }

    fun corsHeaders(): MutableMap<String, String> = linkedMapOf(
        "Access-Control-Allow-Origin" to "*",
        "Access-Control-Expose-Headers" to "*",
    )

    /** The answer to a CORS preflight: 204, and allow whatever the page asked for. */
    fun preflight(request: ProxyRequest): ProxyResponse {
        val h = corsHeaders()
        h["Access-Control-Allow-Methods"] = "GET, HEAD, OPTIONS"
        val asked = request.headers.entries.firstOrNull { it.key.equals("Access-Control-Request-Headers", true) }?.value
        h["Access-Control-Allow-Headers"] = if (asked.isNullOrBlank()) "*" else asked
        h["Access-Control-Max-Age"] = "600"
        return ProxyResponse(204, "No Content", "text/plain", null, h, ByteArrayInputStream(ByteArray(0)))
    }

    /** Request headers worth forwarding: all but the hop-specific, identity and fetch-metadata ones. */
    fun upstreamHeaders(headers: Map<String, String>): Map<String, String> =
        headers.filterKeys { k ->
            val l = k.lowercase(Locale.ROOT)
            l !in DROP_REQUEST && !l.startsWith("sec-")
        }

    /** The page-visible response headers: upstream ones minus the dropped ones, plus the CORS pair. */
    fun responseHeaders(upstream: Map<String?, List<String>>): MutableMap<String, String> {
        val out = linkedMapOf<String, String>()
        for ((k, v) in upstream) {
            if (k == null || v.isEmpty()) continue
            val l = k.lowercase(Locale.ROOT)
            if (l in DROP_RESPONSE || l.startsWith("access-control-") || l.startsWith("x-android-")) continue
            out[k] = v.joinToString(", ")
        }
        out.putAll(corsHeaders())
        return out
    }

    /** Splits `text/html; charset=utf-8` into the mime type and the charset. */
    fun splitContentType(value: String?): Pair<String, String?> {
        if (value.isNullOrBlank()) return "application/octet-stream" to null
        val parts = value.split(';')
        val mime = parts[0].trim().ifEmpty { "application/octet-stream" }
        val charset = parts.drop(1).map { it.trim() }.firstOrNull { it.startsWith("charset=", true) }
            ?.substringAfter('=')?.trim('"', ' ')
        return mime to charset
    }

    /** Resolves a redirect target against the URL that sent it. Null when it is not http(s) or unparseable. */
    fun resolveRedirect(base: URL, location: String): URL? =
        try {
            val target = base.toURI().resolve(location.trim()).toURL()
            if (target.protocol == "http" || target.protocol == "https") target else null
        } catch (_: Exception) {
            null
        }

    fun reasonFor(status: Int, given: String?): String {
        if (!given.isNullOrBlank()) return given
        return when (status) {
            200 -> "OK"
            204 -> "No Content"
            400 -> "Bad Request"
            401 -> "Unauthorized"
            403 -> "Forbidden"
            404 -> "Not Found"
            429 -> "Too Many Requests"
            500 -> "Internal Server Error"
            502 -> "Bad Gateway"
            503 -> "Service Unavailable"
            else -> if (status < 300) "OK" else "Error"
        }
    }

    fun badGateway(message: String): ProxyResponse =
        ProxyResponse(502, "Bad Gateway", "text/plain", "utf-8", corsHeaders(), ByteArrayInputStream(message.toByteArray()), message)

    /**
     * Fetches the request and returns what the page should see. Never throws: a failure becomes a 502 that still
     * carries the CORS headers, so the page reads a status instead of an opaque network error.
     * `open` is a seam for tests.
     */
    fun handle(
        request: ProxyRequest,
        open: (URL) -> HttpURLConnection = { it.openConnection() as HttpURLConnection },
    ): ProxyResponse {
        val method = request.method.uppercase(Locale.ROOT)
        if (method == "OPTIONS") return preflight(request)
        val start = try {
            URL(request.url)
        } catch (_: Exception) {
            return badGateway("bad url")
        }
        val forward = upstreamHeaders(request.headers)
        var url = start
        var conn: HttpURLConnection? = null
        try {
            var hops = 0
            while (true) {
                val c = open(url)
                conn = c
                c.instanceFollowRedirects = false
                c.requestMethod = method
                c.connectTimeout = CONNECT_TIMEOUT_MS
                c.readTimeout = READ_TIMEOUT_MS
                for ((k, v) in forward) c.setRequestProperty(k, v)
                val code = c.responseCode
                if (code in intArrayOf(301, 302, 303, 307, 308)) {
                    val location = c.getHeaderField("Location")
                    c.disconnect()
                    conn = null
                    if (location == null) return badGateway("redirect without Location")
                    if (++hops > MAX_REDIRECTS) return badGateway("too many redirects")
                    url = resolveRedirect(url, location) ?: return badGateway("bad redirect target")
                    continue
                }
                return finish(c, url, url != start, method == "HEAD")
            }
        } catch (e: IOException) {
            conn?.disconnect()
            return badGateway(e.message ?: e.javaClass.simpleName)
        } catch (e: RuntimeException) {
            conn?.disconnect()
            return badGateway(e.message ?: e.javaClass.simpleName)
        }
    }

    private fun finish(c: HttpURLConnection, finalUrl: URL, redirected: Boolean, head: Boolean): ProxyResponse {
        val code = c.responseCode
        if (code !in 200..299 && code !in 400..599) {
            c.disconnect()
            return badGateway("upstream status $code")
        }
        val (mime, charset) = splitContentType(c.contentType)
        val headers = responseHeaders(c.headerFields)
        val reason = reasonFor(code, c.responseMessage)
        if (head || code == 204) {
            c.disconnect()
            return ProxyResponse(code, reason, mime, charset, headers, ByteArrayInputStream(ByteArray(0)))
        }
        val raw = if (code >= 400) c.errorStream else c.inputStream
        var body: InputStream = if (raw == null) ByteArrayInputStream(ByteArray(0)) else LiveStream(c, raw, c.contentLengthLong)
        if (redirected && isPlaylist(mime, finalUrl)) body = absolutizePlaylist(body, finalUrl)
        return ProxyResponse(code, reason, mime, charset, headers, body)
    }

    /**
     * The body as WebView's stream loader wants it. The loader turns `available()` into the response's
     * `Content-Length` (0 when `available()` is 0, which makes a media element see an empty file and fail to open),
     * and sizes each read by it. So `available()` reports the declared length, or Int.MAX_VALUE when upstream gave
     * none (a live stream: Chrome then plays it as a long file and nobody reads the length).
     * `skip()` never skips: the loader skips `first byte` bytes for a `Range: bytes=N-` request, which would drain a
     * live stream; 0 makes it answer 416 at once. `close()` cuts the connection (WebView closes the stream when the
     * element changes `src`).
     */
    private class LiveStream(private val conn: HttpURLConnection, input: InputStream, private val declared: Long) : FilterInputStream(input) {
        override fun available(): Int = if (declared in 1..Int.MAX_VALUE) declared.toInt() else if (declared == 0L) 0 else Int.MAX_VALUE

        override fun skip(n: Long): Long = 0

        override fun close() {
            try {
                conn.disconnect()
            } finally {
                try {
                    super.close()
                } catch (_: IOException) {
                    // already cut
                }
            }
        }
    }

    // --- HLS playlists behind a redirect: the page sees the original URL, so relative segment URIs would resolve there.

    fun isPlaylist(mime: String, url: URL): Boolean {
        val m = mime.lowercase(Locale.ROOT)
        return m.contains("mpegurl") || url.path.lowercase(Locale.ROOT).endsWith(".m3u8")
    }

    private val URI_ATTR = Regex("""URI="([^"]*)"""")

    /** Rewrites every relative URI in a playlist to an absolute one against `base`. */
    fun rewritePlaylist(text: String, base: URL): String =
        text.lineSequence().joinToString("\n") { line ->
            val t = line.trim()
            when {
                t.isEmpty() -> line
                t.startsWith("#") -> URI_ATTR.replace(line) { m -> "URI=\"" + absolute(base, m.groupValues[1]) + "\"" }
                else -> absolute(base, t)
            }
        }

    private fun absolute(base: URL, ref: String): String = try {
        base.toURI().resolve(ref).toString()
    } catch (_: Exception) {
        ref
    }

    private fun absolutizePlaylist(body: InputStream, base: URL): InputStream {
        val buf = ByteArray(PLAYLIST_LIMIT + 1)
        var n = 0
        while (n < buf.size) {
            val r = body.read(buf, n, buf.size - n)
            if (r < 0) break
            n += r
        }
        if (n > PLAYLIST_LIMIT) return SequenceInputStream(ByteArrayInputStream(buf, 0, n), body) // too big to be a playlist
        body.close()
        return ByteArrayInputStream(rewritePlaylist(String(buf, 0, n, Charsets.UTF_8), base).toByteArray(Charsets.UTF_8))
    }
}
