package io.monkale.fm

import com.sun.net.httpserver.HttpExchange
import com.sun.net.httpserver.HttpServer
import org.junit.After
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertNotNull
import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
import org.junit.Before
import org.junit.Test
import java.io.IOException
import java.net.InetSocketAddress
import java.net.URL
import java.util.concurrent.CopyOnWriteArrayList
import java.util.concurrent.CountDownLatch
import java.util.concurrent.TimeUnit

class ProxyCoreTest {
    private lateinit var server: HttpServer
    private val seen = CopyOnWriteArrayList<Pair<String, Map<String, List<String>>>>() // path -> request headers
    private val base get() = "http://127.0.0.1:${server.address.port}"

    private fun req(path: String, method: String = "GET", headers: Map<String, String> = emptyMap()) =
        ProxyRequest(base + path, method, headers)

    // The JDK test server capitalises header names; HTTP names are case-insensitive.
    private fun ProxyResponse.header(name: String) = headers.entries.firstOrNull { it.key.equals(name, true) }?.value

    private fun HttpExchange.reply(status: Int, body: String = "", headers: Map<String, String> = emptyMap()) {
        for ((k, v) in headers) responseHeaders.add(k, v)
        val bytes = body.toByteArray()
        sendResponseHeaders(status, if (bytes.isEmpty() && status == 204) -1 else bytes.size.toLong())
        if (bytes.isNotEmpty()) responseBody.use { it.write(bytes) } else close()
    }

    @Before
    fun start() {
        server = HttpServer.create(InetSocketAddress("127.0.0.1", 0), 0)
        server.executor = java.util.concurrent.Executors.newCachedThreadPool()
        server.createContext("/") { ex ->
            seen.add(ex.requestURI.path to ex.requestHeaders.mapKeys { it.key.lowercase() })
            when (ex.requestURI.path) {
                "/stream" -> ex.reply(
                    200, "AUDIOBYTES",
                    mapOf(
                        "Content-Type" to "audio/aac", "icy-name" to "Test FM", "icy-metaint" to "16000",
                        "Access-Control-Allow-Origin" to "https://upstream.example", "Access-Control-Allow-Credentials" to "true",
                    ),
                )
                "/a" -> ex.reply(302, "", mapOf("Location" to "/b"))
                "/b" -> ex.reply(307, "", mapOf("Location" to "$base/c"))
                "/c" -> ex.reply(200, "arrived", mapOf("Content-Type" to "text/plain; charset=utf-8"))
                "/loop" -> ex.reply(302, "", mapOf("Location" to "/loop"))
                "/noloc" -> ex.reply(302)
                "/notmod" -> ex.reply(304)
                "/missing" -> ex.reply(404, "nope", mapOf("Content-Type" to "text/plain"))
                "/empty" -> ex.reply(204)
                "/hls/start.m3u8" -> ex.reply(302, "", mapOf("Location" to "/real/path/live.m3u8"))
                "/real/path/live.m3u8" -> ex.reply(
                    200,
                    "#EXTM3U\n#EXT-X-KEY:METHOD=AES-128,URI=\"key.bin\"\n#EXTINF:6,\nseg1.ts\n#EXTINF:6,\nhttps://cdn.example/seg2.ts\n",
                    mapOf("Content-Type" to "application/vnd.apple.mpegurl"),
                )
                "/plain.m3u8" -> ex.reply(200, "#EXTM3U\nseg1.ts\n", mapOf("Content-Type" to "application/vnd.apple.mpegurl"))
                else -> ex.reply(404)
            }
        }
        server.start()
    }

    @After
    fun stop() = server.stop(0)

    // --- which requests are proxied

    @Test
    fun proxiesOnlyCrossOriginReads() {
        val own = "fm.monkale.io"
        assertTrue(ProxyCore.shouldProxy("http://radio.example/stream", "GET", own))
        assertTrue(ProxyCore.shouldProxy("https://api.example/x", "HEAD", own))
        assertTrue(ProxyCore.shouldProxy("https://api.example/x", "OPTIONS", own))
        assertFalse("same origin", ProxyCore.shouldProxy("https://fm.monkale.io/index.html", "GET", own))
        assertFalse("same origin, any case", ProxyCore.shouldProxy("https://FM.Monkale.io/x", "GET", own))
        assertFalse("no request body in WebResourceRequest", ProxyCore.shouldProxy("https://api.example/x", "POST", own))
        assertFalse("websocket", ProxyCore.shouldProxy("wss://relay.example/", "GET", own))
        assertFalse("blob", ProxyCore.shouldProxy("blob:https://fm.monkale.io/1", "GET", own))
        assertFalse("garbage", ProxyCore.shouldProxy("not a url", "GET", own))
    }

    @Test
    fun proxyPathUnwrapsOnlyOtherHostsOverHttp() {
        assertEquals("http://1.2.3.4:8000/live", ProxyCore.unwrap("http://1.2.3.4:8000/live", "fm.monkale.io"))
        assertEquals("https://radio.example/x?a=b", ProxyCore.unwrap("https://radio.example/x?a=b", "fm.monkale.io"))
        assertNull(ProxyCore.unwrap(null, "fm.monkale.io"))
        assertNull(ProxyCore.unwrap("", "fm.monkale.io"))
        assertNull("itself", ProxyCore.unwrap("https://fm.monkale.io/index.html", "fm.monkale.io"))
        assertNull("not a web URL", ProxyCore.unwrap("file:///etc/passwd", "fm.monkale.io"))
        assertNull("not a web URL", ProxyCore.unwrap("content://x/y", "fm.monkale.io"))
    }

    // --- header rewriting

    @Test
    fun requestHeadersKeepIcyAndDropRangeAndIdentity() {
        val out = ProxyCore.upstreamHeaders(
            mapOf(
                "Icy-MetaData" to "1", "Range" to "bytes=0-", "Origin" to "https://fm.monkale.io", "Referer" to "https://fm.monkale.io/",
                "User-Agent" to "UA", "Accept" to "*/*", "Accept-Encoding" to "gzip", "Sec-Fetch-Mode" to "cors",
                "X-Requested-With" to "io.monkale.fm", "Access-Control-Request-Headers" to "icy-metadata",
            ),
        )
        assertEquals(setOf("Icy-MetaData", "User-Agent", "Accept"), out.keys)
    }

    @Test
    fun responseHeadersGetOurCorsAndLoseUpstreamOnes() {
        val out = ProxyCore.responseHeaders(
            mapOf(
                null to listOf("HTTP/1.1 200 OK"),
                "Access-Control-Allow-Origin" to listOf("https://upstream.example"),
                "access-control-allow-credentials" to listOf("true"),
                "Content-Length" to listOf("123"),
                "Content-Encoding" to listOf("gzip"),
                "Content-Range" to listOf("bytes 0-1/2"),
                "icy-name" to listOf("Test FM"),
                "X-Android-Sent-Millis" to listOf("1"),
                "Client-Via" to listOf("shouldInterceptRequest"),
                "icy-metaint" to listOf("16000"),
            ),
        )
        assertEquals("*", out["Access-Control-Allow-Origin"])
        assertEquals("*", out["Access-Control-Expose-Headers"])
        assertEquals("Test FM", out["icy-name"])
        assertEquals("16000", out["icy-metaint"])
        assertFalse(out.keys.any { it.equals("access-control-allow-credentials", true) })
        assertFalse(out.keys.any { it.equals("content-length", true) || it.equals("content-encoding", true) || it.equals("content-range", true) })
        assertEquals(1, out.keys.count { it.equals("access-control-allow-origin", true) })
        assertFalse(out.keys.any { it.startsWith("x-android-", true) || it.equals("client-via", true) })
    }

    @Test
    fun preflightIsA204ThatAllowsWhatWasAsked() {
        val r = ProxyCore.handle(
            ProxyRequest("http://radio.example/stream", "OPTIONS", mapOf("Access-Control-Request-Headers" to "icy-metadata,range", "Access-Control-Request-Method" to "GET")),
        )
        assertEquals(204, r.status)
        assertEquals("*", r.headers["Access-Control-Allow-Origin"])
        assertEquals("icy-metadata,range", r.headers["Access-Control-Allow-Headers"])
        assertTrue(r.headers["Access-Control-Allow-Methods"]!!.contains("GET"))
        assertEquals(0, r.body.readBytes().size)
        assertEquals("*", ProxyCore.preflight(ProxyRequest("http://x/", "OPTIONS", emptyMap())).headers["Access-Control-Allow-Headers"])
    }

    @Test
    fun contentTypeSplit() {
        assertEquals("text/html" to "utf-8", ProxyCore.splitContentType("text/html; charset=utf-8"))
        assertEquals("text/html" to "utf-8", ProxyCore.splitContentType("text/html;Charset=\"utf-8\""))
        assertEquals("audio/aac" to null, ProxyCore.splitContentType("audio/aac"))
        assertEquals("application/octet-stream" to null, ProxyCore.splitContentType(null))
    }

    // --- fetching

    @Test
    fun streamsThroughWithCorsAndIcyHeadersAndNoRange() {
        val r = ProxyCore.handle(
            req("/stream", headers = mapOf("Icy-MetaData" to "1", "Range" to "bytes=100-", "Origin" to "https://fm.monkale.io")),
        )
        assertEquals(200, r.status)
        assertEquals("audio/aac", r.mimeType)
        assertEquals("*", r.headers["Access-Control-Allow-Origin"])
        assertEquals("Test FM", r.header("icy-name"))
        assertEquals("16000", r.header("icy-metaint"))
        assertEquals("AUDIOBYTES", r.body.readBytes().decodeToString())
        val sent = seen.single { it.first == "/stream" }.second
        assertEquals(listOf("1"), sent["icy-metadata"])
        assertNull("Range must never be forwarded", sent["range"])
        assertNull("Origin is not forwarded", sent["origin"])
    }

    @Test
    fun bodyDeclaresItsLengthThroughAvailable() {
        // WebView's loader turns available() into Content-Length. 0 makes a media element see an empty file, so a
        // body of known length reports it and an unknown one (a live stream) reports "very long".
        val known = ProxyCore.handle(req("/stream"))
        assertEquals("AUDIOBYTES".length, known.body.available())
        assertEquals("a loader skipping for Range must never drain the stream", 0L, known.body.skip(5))
        known.body.close()
        server.createContext("/chunked") { ex ->
            ex.sendResponseHeaders(200, 0)
            ex.responseBody.use { it.write("data".toByteArray()) }
        }
        val unknown = ProxyCore.handle(req("/chunked"))
        assertEquals(Int.MAX_VALUE, unknown.body.available())
        unknown.body.close()
        assertEquals(0, ProxyCore.handle(req("/empty")).body.available())
    }

    @Test
    fun followsRedirectsByHand() {
        val r = ProxyCore.handle(req("/a"))
        assertEquals(200, r.status)
        assertEquals("text/plain", r.mimeType)
        assertEquals("utf-8", r.charset)
        assertEquals("arrived", r.body.readBytes().decodeToString())
        assertEquals(listOf("/a", "/b", "/c"), seen.map { it.first })
        assertFalse(r.headers.keys.any { it.equals("location", true) })
    }

    @Test
    fun redirectLoopStopsAtFiveAs502WithCors() {
        val r = ProxyCore.handle(req("/loop"))
        assertEquals(502, r.status)
        assertEquals("*", r.headers["Access-Control-Allow-Origin"])
        assertEquals(ProxyCore.MAX_REDIRECTS + 1, seen.count { it.first == "/loop" })
    }

    @Test
    fun redirectWithoutLocationAndStray3xxBecome502() {
        assertEquals(502, ProxyCore.handle(req("/noloc")).status)
        assertEquals(502, ProxyCore.handle(req("/notmod")).status)
    }

    @Test
    fun upstreamErrorsPassThrough() {
        val r = ProxyCore.handle(req("/missing"))
        assertEquals(404, r.status)
        assertEquals("nope", r.body.readBytes().decodeToString())
        assertEquals("*", r.headers["Access-Control-Allow-Origin"])
    }

    @Test
    fun headAnd204HaveAnEmptyBody() {
        val head = ProxyCore.handle(req("/stream", "HEAD"))
        assertEquals(200, head.status)
        assertEquals(0, head.body.readBytes().size)
        val empty = ProxyCore.handle(req("/empty"))
        assertEquals(204, empty.status)
        assertEquals(0, empty.body.readBytes().size)
    }

    @Test
    fun connectionFailureIs502NotAThrow() {
        val port = server.address.port
        server.stop(0)
        val r = ProxyCore.handle(ProxyRequest("http://127.0.0.1:$port/x", "GET", emptyMap()))
        assertEquals(502, r.status)
        assertEquals("*", r.headers["Access-Control-Allow-Origin"])
        assertNotNull(r.body.readBytes())
    }

    @Test
    fun closingTheBodyCutsAnEndlessUpstream() {
        val aborted = CountDownLatch(1)
        server.createContext("/endless") { ex ->
            ex.responseHeaders.add("Content-Type", "audio/mpeg")
            ex.sendResponseHeaders(200, 0) // chunked, never ends
            val chunk = ByteArray(2048)
            try {
                while (true) {
                    ex.responseBody.write(chunk)
                    ex.responseBody.flush()
                    Thread.sleep(5)
                }
            } catch (_: IOException) {
                aborted.countDown()
            }
        }
        val r = ProxyCore.handle(req("/endless"))
        val first = ByteArray(1024)
        assertEquals(1024, r.body.readNBytes(first, 0, 1024))
        assertEquals(Int.MAX_VALUE, r.body.available())
        r.body.close()
        assertTrue("upstream connection was cut", aborted.await(5, TimeUnit.SECONDS))
    }

    // --- redirects, offline

    @Test
    fun redirectTargetsResolveAndRefuseOtherSchemes() {
        val base = URL("http://radio.example/dir/a")
        assertEquals("http://radio.example/dir/b", ProxyCore.resolveRedirect(base, "b").toString())
        assertEquals("http://radio.example/abs", ProxyCore.resolveRedirect(base, "/abs").toString())
        assertEquals("https://secure.example/x", ProxyCore.resolveRedirect(base, "https://secure.example/x").toString())
        assertEquals("http://other.example/", ProxyCore.resolveRedirect(URL("https://radio.example/a"), "http://other.example/").toString())
        assertNull(ProxyCore.resolveRedirect(base, "ftp://x/y"))
        assertNull(ProxyCore.resolveRedirect(base, "javascript:alert(1)"))
        assertNull(ProxyCore.resolveRedirect(base, "http://bad host/"))
    }

    // --- HLS behind a redirect

    @Test
    fun playlistBehindARedirectGetsAbsoluteUris() {
        val r = ProxyCore.handle(req("/hls/start.m3u8"))
        val text = r.body.readBytes().decodeToString()
        val real = "$base/real/path/"
        assertTrue(text, text.contains("URI=\"${real}key.bin\""))
        assertTrue(text, text.lines().contains("${real}seg1.ts"))
        assertTrue(text, text.lines().contains("https://cdn.example/seg2.ts"))
        assertTrue(text.startsWith("#EXTM3U"))
    }

    @Test
    fun playlistWithoutARedirectIsUntouched() {
        val r = ProxyCore.handle(req("/plain.m3u8"))
        assertEquals("#EXTM3U\nseg1.ts\n", r.body.readBytes().decodeToString())
    }

    @Test
    fun rewritePlaylistKeepsTagsAndBlankLines() {
        val out = ProxyCore.rewritePlaylist("#EXTM3U\n\n#EXT-X-MAP:URI=\"init.mp4\"\nseg.m4s", URL("https://a.example/x/y.m3u8"))
        assertEquals("#EXTM3U\n\n#EXT-X-MAP:URI=\"https://a.example/x/init.mp4\"\nhttps://a.example/x/seg.m4s", out)
    }
}
