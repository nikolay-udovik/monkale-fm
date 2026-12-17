package io.monkale.fm

import android.content.Context
import android.os.Handler
import android.os.Looper
import java.io.File
import java.util.concurrent.CopyOnWriteArrayList
import java.util.concurrent.Executors

/**
 * The car's copy of what the web app has saved (Favorites, History), plus what the car itself played. The page posts it
 * through the bridge on every save; it is written to a file here so the car service works with no Activity: Android
 * Auto can start the service when the app has never been opened since boot.
 */
object StateStore {
    private const val FILE = "car-state.json"
    private val main = Handler(Looper.getMainLooper())
    private val io = Executors.newSingleThreadExecutor()
    private val lock = Any()

    @Volatile
    var snapshot: Snapshot = Snapshot()
        private set
    private var loaded = false

    /** Called (on the main thread) when the snapshot changes. */
    val listeners = CopyOnWriteArrayList<() -> Unit>()

    /** Reads the file once per process. Safe to call from anywhere. */
    fun load(context: Context) {
        synchronized(lock) {
            if (loaded) return
            loaded = true
            val f = File(context.applicationContext.filesDir, FILE)
            snapshot = try {
                if (f.isFile) Snapshots.parse(f.readText()) else Snapshot()
            } catch (_: Exception) {
                Snapshot()
            }
        }
    }

    /** The page's trimmed `{favorites, history}`; the car's own plays are kept. */
    fun updateFromWeb(context: Context, json: String) {
        load(context)
        val web = Snapshots.parse(json)
        val next = synchronized(lock) {
            Snapshot(web.favorites, web.history, snapshot.carPlayed).also { snapshot = it }
        }
        persist(context, next)
    }

    /** The car started a Station: it joins Recent. */
    fun recordCarPlay(context: Context, station: Station) {
        load(context)
        val now = System.currentTimeMillis()
        val next = synchronized(lock) {
            val played = (listOf(Entry(station, now)) + snapshot.carPlayed.filter { it.station.uuid != station.uuid }).take(Snapshots.RECENT_LIMIT)
            snapshot.copy(carPlayed = played).also { snapshot = it }
        }
        persist(context, next)
    }

    private fun persist(context: Context, s: Snapshot) {
        val app = context.applicationContext
        io.execute {
            try {
                val f = File(app.filesDir, FILE)
                val tmp = File(app.filesDir, "$FILE.tmp")
                tmp.writeText(Snapshots.serialize(s))
                if (!tmp.renameTo(f)) {
                    f.delete()
                    tmp.renameTo(f)
                }
            } catch (_: Exception) {
                // the in-memory copy still serves this process
            }
        }
        main.post { listeners.forEach { it() } }
    }
}
