package io.github.mrarron.royalpebble.settings

import io.github.mrarron.royalpebble.royal.PlannedItem
import io.github.mrarron.royalpebble.store.CruiseStore

/** What the app can do to Royal's calendar. Two operations only: add an entry, take off one this app added. */
interface CalendarWriter {
    class Added(val id: String?, val problem: String?)

    /** Adds [event]. [id] is Royal's id for the new entry, or null with a [problem] (a status or a short reason, never text from the reply). */
    fun add(event: Event): Added

    /** Takes off the entry [id]; null when done, else the problem. */
    fun remove(id: String): String?
}

/** Runs [StarSync]'s plan against Royal's calendar, a few writes at a time, stopping at the first problem. */
object StarSyncRun {
    /** Most writes in one run: a bigger plan is shown to the guest instead of being sent. */
    const val MAX_WRITES = 40

    class Outcome(
        val plan: String,
        val added: Int,
        val removed: Int,
        /** Why it stopped before the plan was done; null when it ran through. */
        val stopped: String?,
    ) {
        val done: Boolean get() = stopped == null
        fun logText(): String = "plan $plan; sent: $added added, $removed taken off" + (stopped?.let { ", stopped: $it" } ?: "")
    }

    /**
     * Applies the plan for [items] (a calendar read that worked). Stars in from Royal first, then the writes.
     * [dryRun] plans and stars nothing and sends nothing.
     */
    fun run(store: CruiseStore, items: List<PlannedItem>, writer: CalendarWriter, dryRun: Boolean, nowMs: Long = System.currentTimeMillis()): Outcome {
        val ledger = StarSync.ledger(store).toMutableMap()
        if (!dryRun) CalendarStars.apply(store, items, nowMs, skip = ledger.keys)
        val plan = StarSync.plan(store, items, ledger)
        val label = plan.summary()
        if (dryRun) return Outcome(label, 0, 0, null)
        if (plan.writes > MAX_WRITES) return Outcome(label, 0, 0, "${plan.writes} changes is more than $MAX_WRITES at once")
        var added = 0
        var removed = 0
        for (a in plan.toAdd) {
            val r = writer.add(a.event)
            val id = r.id
            if (id == null || r.problem != null) return Outcome(label, added, removed, "add failed (${r.problem ?: "no id"})")
            ledger[a.key] = id
            StarSync.saveLedger(store, ledger)
            added++
        }
        for (rm in plan.toRemove) {
            val problem = writer.remove(rm.id)
            if (problem != null) return Outcome(label, added, removed, "remove failed ($problem)")
            ledger.remove(rm.key)
            StarSync.saveLedger(store, ledger)
            removed++
        }
        return Outcome(label, added, removed, null)
    }
}
