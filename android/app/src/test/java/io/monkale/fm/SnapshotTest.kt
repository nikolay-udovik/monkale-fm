package io.monkale.fm

import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
import org.junit.Test

class SnapshotTest {
    private val snap = Snapshots.parse(Fixtures.webState)

    @Test
    fun readsFavoritesAndDropsWhatCannotPlay() {
        assertEquals(listOf("fav-1", "fav-2"), snap.favorites.map { it.station.uuid })
        val athens = snap.favorites[0].station
        assertEquals("Athens Free Radio", athens.name)
        assertEquals("http://n12.radiojar.com/e206r95qsp8uv", athens.url)
        assertEquals(listOf("80s", "90s", "club"), athens.tags) // first three
        assertEquals(96, athens.bitrate)
        assertEquals(100L, snap.favorites[0].at)
        assertTrue(snap.favorites[1].station.hls)
    }

    @Test
    fun unknownFieldsAndBadInputAreHarmless() {
        assertEquals(Snapshot(), Snapshots.parse(null))
        assertEquals(Snapshot(), Snapshots.parse(""))
        assertEquals(Snapshot(), Snapshots.parse("not json"))
        assertEquals(Snapshot(), Snapshots.parse("[1,2]"))
        assertEquals(Snapshot(), Snapshots.parse("""{"favorites": "x", "history": 5}"""))
    }

    @Test
    fun recentMergesHistoryAndCarPlaysNewestFirstWithoutRepeats() {
        // fav-2 was played at 5000 and 900: once, at its newest time.
        assertEquals(listOf("fav-2", "his-2", "his-1"), snap.recent().map { it.uuid })
        val withCar = snap.copy(carPlayed = listOf(Entry(Station("car-1", "Car Station", "http://car/1"), 4000), Entry(snap.find("his-1")!!, 9000)))
        assertEquals(listOf("his-1", "fav-2", "car-1", "his-2"), withCar.recent().map { it.uuid })
        assertEquals("his-1", withCar.last()!!.uuid)
        assertEquals("fav-2", snap.last()!!.uuid)
        assertNull(Snapshot().last())
    }

    @Test
    fun findLooksInEveryList() {
        assertEquals("Old Rock", snap.find("his-1")!!.name)
        assertEquals("Jazz HLS", snap.find("fav-2")!!.name)
        assertNull(snap.find("nope"))
    }

    @Test
    fun theFileFormRoundTrips() {
        val withCar = snap.copy(carPlayed = listOf(Entry(Station("car-1", "Car", "http://car/1", codec = "mp3", bitrate = 64), 4000)))
        val again = Snapshots.parse(Snapshots.serialize(withCar))
        assertEquals(withCar, again)
    }

    @Test
    fun subtitleNamesCountryAndFormat() {
        assertEquals("Greece · AAC 96", snap.favorites[0].station.subtitle())
        assertEquals("", Station("u", "n", "http://x").subtitle())
        assertEquals("MP3", Station("u", "n", "http://x", codec = "mp3").subtitle())
    }

    @Test
    fun searchResultsAreWorkingStationsWithAUrl() {
        val found = Snapshots.parseSearch(Fixtures.search)
        assertEquals(listOf("s-1", "s-2"), found.map { it.uuid })
        assertEquals("http://n12.radiojar.com/abc", found[0].url) // url_resolved first
        assertEquals(listOf("80s", "90s", "club"), found[0].tags)
        assertEquals("https://b/2", found[1].url) // falls back to url
        assertTrue(found[1].hls)
        assertFalse(found[0].hls)
        assertEquals(1, Snapshots.parseSearch(Fixtures.search, limit = 1).size)
        assertEquals(emptyList<Station>(), Snapshots.parseSearch("{}"))
        assertEquals(emptyList<Station>(), Snapshots.parseSearch(null))
    }

    @Test
    fun searchUrlIsTopTwentyByVotes() {
        val p = Snapshots.searchPath("  jazz & blues ")
        assertEquals("/json/stations/search?name=jazz+%26+blues&limit=20&order=votes&reverse=true&hidebroken=true", p)
    }
}
