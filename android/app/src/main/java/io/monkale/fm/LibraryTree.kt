package io.monkale.fm

/** One row of the car's browse tree, with no Android types (so JVM tests build it from a fixture). */
data class Node(
    val id: String,
    val title: String,
    val subtitle: String = "",
    val browsable: Boolean,
    val station: Station? = null,
)

/**
 * The browse tree Android Auto shows: a root with two tabs (Favorites, Recent), each a flat list of Stations. Android
 * Auto allows at most four browsable root children and no paging, so lists are capped and never paged.
 */
object LibraryTree {
    const val ROOT = "root"
    const val FAVORITES = "favorites"
    const val RECENT = "recent"
    const val STATION_PREFIX = "station:"

    fun stationId(uuid: String) = STATION_PREFIX + uuid

    /** `station:<uuid>` to `<uuid>`; null for any other id. */
    fun stationUuid(mediaId: String): String? = mediaId.takeIf { it.startsWith(STATION_PREFIX) }?.removePrefix(STATION_PREFIX)?.ifEmpty { null }

    fun root() = Node(ROOT, "MonkaleFM", browsable = true)

    fun tabs(): List<Node> = listOf(
        Node(FAVORITES, "Favorites", browsable = true),
        Node(RECENT, "Recent", browsable = true),
    )

    fun node(station: Station) = Node(stationId(station.uuid), station.name, station.subtitle(), browsable = false, station = station)

    /** The item for an id, or null if it is not in the tree. */
    fun item(id: String, snap: Snapshot): Node? = when (id) {
        ROOT -> root()
        FAVORITES, RECENT -> tabs().first { it.id == id }
        else -> stationUuid(id)?.let { snap.find(it) }?.let(::node)
    }

    /** Children of a node. Null for an unknown parent; an empty list (never an error) for an empty tab. */
    fun children(parentId: String, snap: Snapshot): List<Node>? = when (parentId) {
        ROOT -> tabs()
        FAVORITES -> snap.favorites.map { it.station }.distinctBy { it.uuid }.take(Snapshots.FAVORITES_LIMIT).map(::node)
        RECENT -> snap.recent().map(::node)
        else -> null
    }
}
