package io.github.mrarron.royalpebble.store

import kotlinx.serialization.json.JsonArray
import kotlinx.serialization.json.JsonElement
import kotlinx.serialization.json.JsonNull
import kotlinx.serialization.json.JsonObject
import kotlinx.serialization.json.JsonPrimitive

/**
 * An empty booking list must never replace a non-empty one. During a Royal outage the bookings request can fail
 * ("ordersError") or answer with nothing; either way the booking list the app already has is the better copy.
 * A real change to nothing (every booking cancelled) is accepted when a second download in a row says the same:
 * the first empty answer is marked ([EMPTY_ONCE]) and the old list kept.
 */
object OrdersGuard {
    const val EMPTY_ONCE = "ordersEmptyOnce"

    private fun count(mine: JsonObject): Int = (mine["orders"] as? JsonArray)?.size ?: 0

    /** Why [was]'s orders are kept over [fresh]'s, or null to use the fresh list. */
    fun decide(was: JsonObject, fresh: JsonObject): String? {
        if (count(was) == 0) return null
        if (fresh["ordersError"].let { it != null && it !is JsonNull }) return "download failed"
        if (count(fresh) > 0) return null
        // Empty without an error: kept once, accepted if the next download says the same.
        return if (was[EMPTY_ONCE] != null) null else "empty reply"
    }

    /** The fields to lay over the fresh `mine` when the old list is kept. */
    fun merged(was: JsonObject, why: String): Map<String, JsonElement> {
        val out = LinkedHashMap<String, JsonElement>()
        out["orders"] = was["orders"]!!
        if (why == "empty reply") out[EMPTY_ONCE] = JsonPrimitive(true)
        return out
    }
}
