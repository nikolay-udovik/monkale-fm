package io.monkale.fm

import org.junit.Assert.assertEquals
import org.junit.Assert.assertNull
import org.junit.Assert.assertThrows
import org.junit.Test

class ReleaseParserTest {
    private val json = """
        {"tag_name":"r650","assets":[
          {"name":"MonkaleFM-r650-linux-x86_64.AppImage","browser_download_url":"https://x/appimage"},
          {"name":"MonkaleFM-r650.apk","browser_download_url":"https://x/apk"},
          {"name":"SHA256SUMS","browser_download_url":"https://x/sums"}]}
    """.trimIndent()

    @Test
    fun parsesTheLatestRelease() {
        val r = ReleaseParser.parse(json)
        assertEquals("r650", r.tag)
        assertEquals(650, r.number)
        assertEquals("MonkaleFM-r650.apk", r.apkName)
        assertEquals("https://x/apk", r.apkUrl)
        assertEquals("https://x/sums", r.sumsUrl)
    }

    @Test
    fun refusesWhatItCannotUse() {
        assertThrows(IllegalArgumentException::class.java) { ReleaseParser.parse("nope") }
        assertThrows(IllegalArgumentException::class.java) { ReleaseParser.parse("""{"tag_name":"v1.2","assets":[]}""") }
        assertThrows(IllegalArgumentException::class.java) { ReleaseParser.parse("""{"tag_name":"r5","assets":[]}""") }
        assertThrows(IllegalArgumentException::class.java) {
            ReleaseParser.parse("""{"tag_name":"r5","assets":[{"name":"MonkaleFM-r5.apk","browser_download_url":"https://x/a"}]}""")
        }
    }

    @Test
    fun releaseNumbers() {
        assertEquals(643, ReleaseParser.releaseNumber("r643"))
        assertNull(ReleaseParser.releaseNumber("643"))
        assertNull(ReleaseParser.releaseNumber("r643-beta"))
        assertNull(ReleaseParser.releaseNumber("r"))
    }

    @Test
    fun readsTheChecksumLine() {
        val h1 = "a".repeat(64)
        val h2 = "B".repeat(64)
        val sums = "$h1  MonkaleFM-r650.apk\n$h2 *MonkaleFM-r650-mac-arm64.zip\n# note\nbad  line\n"
        assertEquals(h1, ReleaseParser.checksumFor(sums, "MonkaleFM-r650.apk"))
        assertEquals("b".repeat(64), ReleaseParser.checksumFor(sums, "MonkaleFM-r650-mac-arm64.zip"))
        assertNull(ReleaseParser.checksumFor(sums, "MonkaleFM-r651.apk"))
        assertNull("a short hash is no hash", ReleaseParser.checksumFor("abc  MonkaleFM-r650.apk", "MonkaleFM-r650.apk"))
    }
}
