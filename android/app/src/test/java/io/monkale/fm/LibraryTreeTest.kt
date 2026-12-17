package io.monkale.fm

import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertNotNull
import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
import org.junit.Test

class LibraryTreeTest {
    private val snap = Snapshots.parse(Fixtures.webState)

    @Test
    fun rootHasTwoBrowsableTabs_withinAndroidAutosLimitOfFour() {
        val tabs = LibraryTree.children(LibraryTree.ROOT, snap)!!
        assertEquals(listOf("favorites", "recent"), tabs.map { it.id })
        assertEquals(listOf("Favorites", "Recent"), tabs.map { it.title })
        assertTrue(tabs.all { it.browsable })
        assertTrue(tabs.size <= 4)
        assertTrue(LibraryTree.root().browsable)
    }

    @Test
    fun favoritesListsPlayableStationsInSavedOrder() {
        val rows = LibraryTree.children(LibraryTree.FAVORITES, snap)!!
        assertEquals(listOf("station:fav-1", "station:fav-2"), rows.map { it.id })
        assertTrue(rows.none { it.browsable })
        assertEquals("Athens Free Radio", rows[0].title)
        assertEquals("Greece · AAC 96", rows[0].subtitle)
        assertEquals("http://n12.radiojar.com/e206r95qsp8uv", rows[0].station!!.url)
    }

    @Test
    fun recentIsHistoryNewestFirstOneRowPerStation() {
        assertEquals(listOf("station:fav-2", "station:his-2", "station:his-1"), LibraryTree.children(LibraryTree.RECENT, snap)!!.map { it.id })
    }

    @Test
    fun emptyTabsAreEmptyListsNotErrors() {
        assertEquals(emptyList<Node>(), LibraryTree.children(LibraryTree.FAVORITES, Snapshot()))
        assertEquals(emptyList<Node>(), LibraryTree.children(LibraryTree.RECENT, Snapshot()))
        assertEquals(2, LibraryTree.children(LibraryTree.ROOT, Snapshot())!!.size)
    }

    @Test
    fun unknownParentIsNull_andStationsHaveNoChildren() {
        assertNull(LibraryTree.children("nope", snap))
        assertNull(LibraryTree.children("station:fav-1", snap))
    }

    @Test
    fun duplicateFavoritesShowOnce_andLongListsAreCapped() {
        val s = Station("dup", "Dup", "http://x/1")
        val dup = Snapshot(favorites = listOf(Entry(s, 1), Entry(s, 2)))
        assertEquals(1, LibraryTree.children(LibraryTree.FAVORITES, dup)!!.size)
        val many = Snapshot(favorites = (1..500).map { Entry(Station("u$it", "S$it", "http://x/$it"), it.toLong()) })
        assertEquals(Snapshots.FAVORITES_LIMIT, LibraryTree.children(LibraryTree.FAVORITES, many)!!.size)
    }

    @Test
    fun itemsResolveByIdAndMediaIdsRoundTrip() {
        assertEquals("fav-1", LibraryTree.stationUuid(LibraryTree.stationId("fav-1")))
        assertNull(LibraryTree.stationUuid("favorites"))
        assertNull(LibraryTree.stationUuid("station:"))
        assertEquals("Old Rock", LibraryTree.item("station:his-1", snap)!!.title)
        assertNotNull(LibraryTree.item("favorites", snap))
        assertFalse(LibraryTree.item("favorites", snap)!!.station != null)
        assertNull(LibraryTree.item("station:ghost", snap))
        assertNull(LibraryTree.item("junk", snap))
    }
}
