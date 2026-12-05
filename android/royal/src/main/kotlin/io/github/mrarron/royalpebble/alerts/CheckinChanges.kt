package io.github.mrarron.royalpebble.alerts

/**
 * Check-in label changes worth a phone alert. The price script labels a booking "TBD" (or leaves
 * it blank) whenever its check-in lookup fails or times out, so a label is only trusted when it is
 * a real one. Each booking's last real label is remembered; a change is only a new real label that
 * differs from the last real one (for example `Opens Dec 10 08:00 AM` to `Open now`). A failed or
 * partial run never alerts, and never becomes the thing the next run is compared with.
 */
object CheckinChanges {
    data class Change(val reservationId: String, val old: String, val new: String)

    data class Result(val changes: List<Change>, val known: Map<String, String>)

    fun isReal(label: String?): Boolean {
        val t = label?.trim().orEmpty()
        return t.isNotEmpty() && !t.equals("TBD", ignoreCase = true)
    }

    /** [known]: last real label per reservation. [current]: this run's label per reservation. */
    fun diff(known: Map<String, String>, current: Map<String, String>): Result {
        val changes = ArrayList<Change>()
        val next = HashMap(known)
        for ((id, label) in current) {
            if (!isReal(label)) continue
            val old = known[id]
            if (old != null && old != label) changes.add(Change(id, old, label))
            next[id] = label
        }
        return Result(changes, next)
    }
}
