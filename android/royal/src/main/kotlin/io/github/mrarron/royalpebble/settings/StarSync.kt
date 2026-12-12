package io.github.mrarron.royalpebble.settings

import io.github.mrarron.royalpebble.royal.PlannedItem
import io.github.mrarron.royalpebble.store.CruiseStore
import kotlinx.serialization.json.JsonObject
import kotlinx.serialization.json.JsonPrimitive
import kotlinx.serialization.json.contentOrNull

/**
 * Two-way stars (Settings > Ship Wi-Fi test, off by default): the sailing's stars and the guest's Royal calendar
 * are brought to the same set of events, and kept there.
 *
 * Rules, in order of importance:
 *  - Royal's own entries (bookings, reservations) are never deleted. Only an entry this app added, and
 *    recorded in the [LEDGER], can be taken off Royal's calendar, and only when its star is off again.
 *  - Nothing is added twice: a star whose event is already on Royal's calendar (by the same match as the
 *    read, [CalendarStars.match]) is left alone.
 *  - Turning it on never writes at once. [plan] shows what would change, and [Mode.REVIEWED] is where the
 *    first full sync waits for the guest's go-ahead. It is [Mode.ON] only after that sync was read back
 *    and both sides agreed.
 *  - A hollow calendar read (no items) plans no deletes and no adds, as for the read-only sync.
 */
object StarSync {
    const val LEDGER = "royalPushed"

    /** Where two-way stars are: off, a plan was shown and waits, or running. */
    enum class Mode { OFF, REVIEWED, ON }

    /** One event to put on Royal's calendar. */
    class Add(val key: String, val event: Event)

    /** One entry this app added earlier, to take off Royal's calendar. [id] is Royal's own id for it. */
    class Remove(val key: String, val id: String)

    class Plan(
        /** Calendar entries that are events not starred here yet: the read-only sync stars these. */
        val toStar: Set<String>,
        /** Starred events that are not on Royal's calendar. */
        val toAdd: List<Add>,
        /** Entries this app added whose star is off now. */
        val toRemove: List<Remove>,
        /** Starred events already on Royal's calendar. */
        val inSync: Int,
        /** Stars this app can't put on Royal's calendar (shore excursions, events with no time). */
        val skipped: Int,
    ) {
        val writes: Int get() = toAdd.size + toRemove.size
        val settled: Boolean get() = toStar.isEmpty() && writes == 0
        fun summary(): String = "${toStar.size} to star here, ${toAdd.size} to add to Royal, ${toRemove.size} to take off Royal, " +
            "$inSync already on both, $skipped can't be sent"
    }

    /**
     * What it takes to bring the two sides together. [items] is a read of Royal's calendar that worked;
     * [ledger] maps the keys this app added to Royal's ids for them (see [ledger]).
     */
    fun plan(store: CruiseStore, items: List<PlannedItem>, ledger: Map<String, String>): Plan {
        val events = CruiseData.events(store.bundle())
        val (onRoyal, _) = CalendarStars.match(events.filterNot { it.isExcursion }, items)
        val stars = store.stars().filterValues { it }.keys
        val byKey = events.associateBy { it.key }
        val toStar = onRoyal.filter { it !in stars && it !in ledger }.toSet()
        val toAdd = ArrayList<Add>()
        var inSync = 0
        var skipped = 0
        for (key in stars.sorted()) {
            val e = byKey[key]
            when {
                key in onRoyal -> inSync++
                e == null || e.isExcursion || e.time.isNullOrEmpty() -> skipped++
                items.isEmpty() -> skipped++
                else -> toAdd += Add(key, e)
            }
        }
        // Only what this app added, and only once its star is off.
        val toRemove = if (items.isEmpty()) emptyList() else
            ledger.filter { (key, _) -> key !in stars }.map { Remove(it.key, it.value) }.sortedBy { it.key }
        return Plan(toStar, toAdd, toRemove, inSync, skipped)
    }

    private fun slot(store: CruiseStore): String? = store.sailing()?.let { "${it.shipCode}|${it.sailDate}" }

    /** Entries this app added to Royal's calendar for the shown sailing: event key to Royal's id. */
    fun ledger(store: CruiseStore): Map<String, String> {
        val slot = slot(store) ?: return emptyMap()
        val mine = (store.read(LEDGER) as? JsonObject)?.get(slot) as? JsonObject ?: return emptyMap()
        return mine.mapNotNull { (k, v) -> (v as? JsonPrimitive)?.contentOrNull?.takeIf { it.isNotEmpty() }?.let { k to it } }.toMap()
    }

    fun saveLedger(store: CruiseStore, ledger: Map<String, String>) {
        val slot = slot(store) ?: return
        val all = store.read(LEDGER) as? JsonObject ?: JsonObject(emptyMap())
        store.write(LEDGER, JsonObject(all + (slot to JsonObject(ledger.mapValues { JsonPrimitive(it.value) }))))
    }
}
