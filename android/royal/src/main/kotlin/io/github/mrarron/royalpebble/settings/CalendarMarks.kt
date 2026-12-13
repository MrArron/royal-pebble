package io.github.mrarron.royalpebble.settings

import io.github.mrarron.royalpebble.royal.PlannedItem
import io.github.mrarron.royalpebble.store.CruiseStore
import kotlinx.serialization.json.JsonArray
import kotlinx.serialization.json.JsonObject
import kotlinx.serialization.json.JsonPrimitive
import kotlinx.serialization.json.contentOrNull
import kotlinx.serialization.json.jsonPrimitive

/**
 * Which events are on the guest's Royal calendar, kept apart from the stars so a star taken off by hand never
 * hides the fact (phone only; nothing here reaches the watch or Royal).
 *
 * Two sets per sailing: the ones the last calendar read matched to a schedule event ([ROYAL], replaced on
 * every read), and the ones the guest marked by hand ([HAND], for when the read can't be done). The calendar
 * entries that match no schedule event (dinner, spa, a booked class) are kept too, to list on their day.
 */
object CalendarMarks {
    const val ROYAL = "calendarRoyal"
    const val HAND = "calendarHand"

    class Other(val title: String, val date: String, val time: String, val venue: String)

    private fun slot(store: CruiseStore): String? = store.sailing()?.let { "${it.shipCode}|${it.sailDate}" }

    /** Records the last calendar read: the matched schedule keys and the entries that matched nothing. */
    fun saveRead(store: CruiseStore, matched: Set<String>, unmatched: List<PlannedItem>) {
        val slot = slot(store) ?: return
        val all = store.read(ROYAL) as? JsonObject ?: JsonObject(emptyMap())
        val entry = JsonObject(mapOf(
            "keys" to JsonArray(matched.map { JsonPrimitive(it) }),
            "other" to JsonArray(unmatched.filter { it.date.isNotEmpty() }.map {
                JsonArray(listOf(JsonPrimitive(it.title), JsonPrimitive(it.date), JsonPrimitive(it.time), JsonPrimitive(it.venue)))
            }),
        ))
        store.write(ROYAL, JsonObject(all + (slot to entry)))
    }

    private fun entry(store: CruiseStore): JsonObject? = slot(store)?.let { (store.read(ROYAL) as? JsonObject)?.get(it) as? JsonObject }

    /** Schedule event keys the last read found on the Royal calendar. */
    fun fromRoyal(store: CruiseStore): Set<String> =
        (entry(store)?.get("keys") as? JsonArray)?.mapNotNull { it.jsonPrimitive.contentOrNull }?.toSet() ?: emptySet()

    /** Calendar entries the last read could not match to a schedule event. */
    fun others(store: CruiseStore): List<Other> =
        (entry(store)?.get("other") as? JsonArray)?.mapNotNull { row ->
            val c = (row as? JsonArray)?.map { it.jsonPrimitive.contentOrNull ?: "" } ?: return@mapNotNull null
            if (c.size < 4) null else Other(c[0], c[1], c[2], c[3])
        } ?: emptyList()

    /** Event keys the guest marked as on the Royal calendar by hand. */
    fun byHand(store: CruiseStore): Set<String> {
        val slot = slot(store) ?: return emptySet()
        return ((store.read(HAND) as? JsonObject)?.get(slot) as? JsonArray)?.mapNotNull { it.jsonPrimitive.contentOrNull }?.toSet() ?: emptySet()
    }

    fun setByHand(store: CruiseStore, key: String, on: Boolean) {
        val slot = slot(store) ?: return
        val all = store.read(HAND) as? JsonObject ?: JsonObject(emptyMap())
        val keys = byHand(store).let { if (on) it + key else it - key }
        store.write(HAND, JsonObject(all + (slot to JsonArray(keys.sorted().map { JsonPrimitive(it) }))))
    }
}
