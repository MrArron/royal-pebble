package io.github.mrarron.royalpebble.settings

import io.github.mrarron.royalpebble.royal.PlannedItem
import io.github.mrarron.royalpebble.store.CruiseStore
import kotlinx.serialization.json.JsonObject
import kotlinx.serialization.json.JsonPrimitive
import kotlinx.serialization.json.contentOrNull
import kotlinx.serialization.json.intOrNull

/**
 * Two-way stars (Settings > Ship Wi-Fi test, off by default): the sailing's stars and the guest's Royal calendar
 * are brought to the same set of events, and kept there. A star goes to Royal as a reminder (a calendar note);
 * an event on Royal's calendar (a booking or a reminder) becomes a star.
 *
 * Rules, in order of importance:
 *  - Royal's own entries (bookings, reservations, the guest's own reminders) are never deleted. Only a reminder
 *    this app added, and recorded in the [LEDGER], can be deleted, and only when its star is off again.
 *  - Nothing is added twice: a star whose event is already on Royal's calendar (by the same match as the
 *    read, [CalendarStars.match]) is left alone.
 *  - A reminder this app added that the guest then deleted on Royal unstars its event, so a delete on either
 *    side holds. That needs a read that included the reminders.
 *  - A hollow calendar read (no items) plans nothing, as for the read-only sync.
 *  - Turning it on never writes at once: [plan] shows what would change first (see [StarSyncRun]).
 */
object StarSync {
    const val LEDGER = "royalPushed"

    /** Where two-way stars are: off, the plan was shown and waits for a go-ahead, or running. */
    enum class Mode { OFF, REVIEWED, ON }

    /** A reminder this app put on Royal's calendar, with what Royal needs to delete it again. */
    class Pushed(val id: String, val time: String, val day: Int, val title: String, val description: String) {
        override fun toString(): String = "Pushed(<private>)"
        fun encode(): JsonObject = JsonObject(mapOf(
            "id" to JsonPrimitive(id), "time" to JsonPrimitive(time), "day" to JsonPrimitive(day),
            "title" to JsonPrimitive(title), "description" to JsonPrimitive(description),
        ))

        companion object {
            fun decode(o: JsonObject): Pushed? {
                fun s(k: String) = (o[k] as? JsonPrimitive)?.contentOrNull
                val id = s("id")?.takeIf { it.isNotEmpty() } ?: return null
                return Pushed(id, s("time") ?: return null, (o["day"] as? JsonPrimitive)?.intOrNull ?: return null,
                    s("title") ?: return null, s("description") ?: "")
            }
        }
    }

    /** One event to put on Royal's calendar. */
    class Add(val key: String, val event: Event)

    /** One reminder this app added earlier, to delete from Royal's calendar. */
    class Remove(val key: String, val pushed: Pushed)

    class Plan(
        /** Calendar entries that are events not starred here yet: the read-only sync stars these. */
        val toStar: Set<String>,
        /** Starred events that are not on Royal's calendar. */
        val toAdd: List<Add>,
        /** Reminders this app added whose star is off now. */
        val toRemove: List<Remove>,
        /** Starred events whose reminder the guest deleted on Royal: unstar them here. */
        val toUnstar: Set<String>,
        /** Ledger keys whose reminder is gone from Royal (to forget). */
        val gone: Set<String>,
        /** Starred events already on Royal's calendar. */
        val inSync: Int,
        /** Stars this app can't put on Royal's calendar (shore excursions, events with no time or after midnight). */
        val skipped: Int,
    ) {
        val writes: Int get() = toAdd.size + toRemove.size
        val settled: Boolean get() = toStar.isEmpty() && toUnstar.isEmpty() && writes == 0
        fun summary(): String = "${toStar.size} to star here, ${toUnstar.size} to unstar here, ${toAdd.size} to add to Royal, " +
            "${toRemove.size} to take off Royal, $inSync already on both, $skipped can't be sent"
    }

    /**
     * What it takes to bring the two sides together. [items] is a read of Royal's calendar that worked;
     * [ledger] holds the reminders this app added (see [ledger]). [remindersRead] says [items] included the
     * guest's reminders (without them, a missing reminder means nothing).
     */
    fun plan(store: CruiseStore, items: List<PlannedItem>, ledger: Map<String, Pushed>, remindersRead: Boolean = true): Plan {
        val events = CruiseData.events(store.bundle())
        val (onRoyal, _) = CalendarStars.match(events.filterNot { it.isExcursion }, items)
        val stars = store.stars().filterValues { it }.keys
        val byKey = events.associateBy { it.key }
        val royalIds = items.mapNotNull { it.reminderId.ifEmpty { null } }.toSet()
        val hollow = items.isEmpty()
        val gone = if (!remindersRead || hollow) emptySet() else ledger.filter { (_, p) -> p.id !in royalIds }.keys
        val toUnstar = gone.filter { it in stars && it !in onRoyal }.toSet()
        val live = stars - toUnstar
        // An event the read-only sync starred and the guest then unstarred stays off (it would never be starred again).
        val autoStarred = CalendarStars.addedKeys(store)
        val toStar = onRoyal.filter { it !in stars && it !in ledger && it !in autoStarred }.toSet()
        val toAdd = ArrayList<Add>()
        var inSync = 0
        var skipped = 0
        for (key in live.sorted()) {
            val e = byKey[key]
            when {
                key in onRoyal -> inSync++
                e == null || e.isExcursion || e.time.isNullOrEmpty() || e.time < "04:00" || hollow -> skipped++
                else -> toAdd += Add(key, e)
            }
        }
        // Only what this app added, and only once its star is off.
        val toRemove = if (hollow) emptyList() else
            ledger.filter { (key, _) -> key !in stars && key !in gone }.map { Remove(it.key, it.value) }.sortedBy { it.key }
        return Plan(toStar, toAdd, toRemove, toUnstar, gone, inSync, skipped)
    }

    private fun slot(store: CruiseStore): String? = store.sailing()?.let { "${it.shipCode}|${it.sailDate}" }

    /** Reminders this app added to Royal's calendar for the shown sailing, by event key. */
    fun ledger(store: CruiseStore): Map<String, Pushed> {
        val slot = slot(store) ?: return emptyMap()
        val mine = (store.read(LEDGER) as? JsonObject)?.get(slot) as? JsonObject ?: return emptyMap()
        return mine.mapNotNull { (k, v) -> (v as? JsonObject)?.let(Pushed::decode)?.let { k to it } }.toMap()
    }

    fun saveLedger(store: CruiseStore, ledger: Map<String, Pushed>) {
        val slot = slot(store) ?: return
        val all = store.read(LEDGER) as? JsonObject ?: JsonObject(emptyMap())
        store.write(LEDGER, JsonObject(all + (slot to JsonObject(ledger.mapValues { it.value.encode() }))))
    }
}
