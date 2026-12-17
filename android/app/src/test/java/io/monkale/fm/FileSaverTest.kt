package io.monkale.fm

import org.junit.Assert.assertEquals
import org.junit.Test

class FileSaverTest {
    @Test
    fun namesHaveNoPathParts() {
        assertEquals("a.txt", FileSaver.safeName("a.txt"))
        assertEquals("evil.txt", FileSaver.safeName("../../evil.txt"))
        assertEquals("x.json", FileSaver.safeName("C:\\dir\\x.json"))
        assertEquals("a_b.txt", FileSaver.safeName("a:b.txt"))
        assertEquals("download", FileSaver.safeName("   "))
        assertEquals("download", FileSaver.safeName("../"))
        assertEquals("hidden", FileSaver.safeName(".hidden"))
    }
}
