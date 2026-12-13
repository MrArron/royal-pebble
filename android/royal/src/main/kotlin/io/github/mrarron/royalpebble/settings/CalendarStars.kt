package io.github.mrarron.royalpebble.settings

import io.github.mrarron.royalpebble.royal.PlannedItem
import io.github.mrarron.royalpebble.store.CruiseStore
import kotlinx.serialization.json.JsonObject
import kotlinx.serialization.json.JsonPrimitive
import kotlinx.serialization.json.longOrNull
import java.time.LocalDate

/**
 * Stars the shown sailing's events that are in the guest's Royal calendar (Ship Wi-Fi mode).
 *
 * The store key [LEDGER] remembers, per sailing, each star this added and when. Only those are ever removed
 * (when the entry leaves Royal's calendar), and only while untouched: a star set or changed by hand is the
 * user's. A star this added and the user then removed is not added again.
 */
object CalendarStars {
    const val LEDGER = "calendarStars"

    data class Result(
        val items: Int,
        val matched: Int,
        val added: Int,
        val already: Int,
        val removed: Int,
        val unmatched: Int,
    ) {
        val changed: Boolean get() = added > 0 || removed > 0
    }

    /** slice.js titleKey: case, punctuation, spacing and the (R), TM and (C) signs don't count. */
    fun titleKey(t: String): String =
        t.lowercase().replace(Regex("[®™©]"), "").replace(Regex("[^a-z0-9]+"), " ").trim()

    private fun dayBefore(date: String): String? = runCatching { LocalDate.parse(date).minusDays(1).toString() }.getOrNull()

    /** Keys this read-only sync starred for the shown sailing (a star taken off since is not put back). */
    fun addedKeys(store: CruiseStore): Set<String> {
        val sailing = store.sailing() ?: return emptySet()
        val mine = (store.read(LEDGER) as? JsonObject)?.get("${sailing.shipCode}|${sailing.sailDate}") as? JsonObject
        return mine?.keys ?: emptySet()
    }

    /** The schedule events [items] are on, and the items that match none. */
    fun match(events: List<Event>, items: List<PlannedItem>): Pair<Set<String>, List<PlannedItem>> {
        // The same match as a booked show (slice.js bookedAt): title, date and start time; the venue only breaks a tie.
        // A reminder's title is cut to 35 characters by Royal, so a long title is also found by its cut form.
        val bySlot = HashMap<Triple<String, String, String>, MutableList<Event>>()
        for (e in events) {
            for (t in setOf(titleKey(e.title), titleKey(e.title.take(35)))) {
                bySlot.getOrPut(Triple(t, e.date, e.time ?: "")) { ArrayList() }.add(e)
            }
        }
        val matched = LinkedHashSet<String>()
        val leftOver = ArrayList<PlannedItem>()
        for (item in items) {
            // The schedule lists an event before 04:00 under the evening's date; the calendar may give the next day.
            val dates = listOfNotNull(item.date, if (item.time < "04:00") dayBefore(item.date) else null)
            val found = dates.firstNotNullOfOrNull { bySlot[Triple(titleKey(item.title), it, item.time)] }
            if (found == null) {
                leftOver += item
                continue
            }
            val venue = titleKey(item.venue)
            matched += (found.firstOrNull { titleKey(it.venue) == venue } ?: found.first()).key
        }
        return matched to leftOver
    }


    /**
     * Applies [items] to the shown sailing. Nothing changes when the calendar or the schedule is empty, so a
     * hollow reply or an unpublished schedule never removes stars. Shore excursions are left to the booking.
     * Keys in [skip] are never starred here (two-way mode: entries this app put on Royal, whose star the guest took off).
     */
    fun apply(store: CruiseStore, items: List<PlannedItem>, nowMs: Long = System.currentTimeMillis(), skip: Set<String> = emptySet()): Result {
        val sailing = store.sailing()
        val events = CruiseData.events(store.bundle()).filterNot { it.isExcursion }
        if (sailing == null || items.isEmpty() || events.isEmpty()) {
            return Result(items.size, 0, 0, 0, 0, items.size)
        }
        val (matched, leftOver) = match(events, items)
        val unmatched = leftOver.size

        CalendarMarks.saveRead(store, matched, leftOver)
        val all = store.read(LEDGER) as? JsonObject ?: JsonObject(emptyMap())
        val slot = "${sailing.shipCode}|${sailing.sailDate}"
        val mine = LinkedHashMap<String, Long>()
        (all[slot] as? JsonObject)?.forEach { (k, v) -> (v as? JsonPrimitive)?.longOrNull?.let { mine[k] = it } }
        val stars = store.stars()
        val times = store.starTimes()
        val changes = LinkedHashMap<String, Boolean>()
        var added = 0
        var already = 0
        var removed = 0
        for (key in matched) {
            if (stars[key] == true) {
                already++
                if (mine[key] != times[key]) mine.remove(key)
            } else if (key !in mine && key !in skip) {
                changes[key] = true
                mine[key] = nowMs
                added++
            }
        }
        for (key in mine.keys.filter { it !in matched }) {
            if (stars[key] == true && mine[key] == times[key]) {
                changes[key] = false
                removed++
            }
            mine.remove(key)
        }
        if (changes.isNotEmpty()) store.applyStarChanges(changes, nowMs = nowMs)
        store.write(LEDGER, JsonObject(all + (slot to JsonObject(mine.mapValues { JsonPrimitive(it.value) }))))
        return Result(items.size, matched.size, added, already, removed, unmatched)
    }
}
