package io.github.mrarron.royalpebble.settings

import io.github.mrarron.royalpebble.royal.PlannedItem
import io.github.mrarron.royalpebble.store.CruiseStore

/** What the app can do to Royal's calendar. Two operations only: add a reminder, delete a reminder this app added. */
interface CalendarWriter {
    /** [pushed] is the new reminder, or null with a [problem] (a status or a short reason, never text from the reply). */
    class Added(val pushed: StarSync.Pushed?, val problem: String?)

    fun add(event: Event): Added

    /** Deletes [pushed]; null when done, else the problem. */
    fun remove(pushed: StarSync.Pushed): String?
}

/** Runs [StarSync]'s plan against Royal's calendar, stopping at the first problem. */
object StarSyncRun {
    /** Most writes in one run: a bigger plan is shown to the guest instead of being sent. */
    const val MAX_WRITES = 40

    class Outcome(
        val plan: String,
        val added: Int,
        val removed: Int,
        val unstarred: Int,
        /** Why it stopped before the plan was done; null when it ran through. */
        val stopped: String?,
        /** True when the plan had nothing left to do. */
        val settled: Boolean,
    ) {
        val done: Boolean get() = stopped == null
        fun logText(): String = "plan $plan; done: $added added to Royal, $removed taken off Royal, $unstarred unstarred" +
            (stopped?.let { ", stopped: $it" } ?: "")
    }

    /**
     * Applies the plan for [items] (a read that worked, with the guest's reminders). Stars in from Royal first,
     * then unstars and the writes. [dryRun] plans only: it stars nothing and sends nothing.
     */
    fun run(store: CruiseStore, items: List<PlannedItem>, writer: CalendarWriter, dryRun: Boolean, nowMs: Long = System.currentTimeMillis()): Outcome {
        val ledger = StarSync.ledger(store).toMutableMap()
        val plan = StarSync.plan(store, items, ledger)
        val label = plan.summary()
        if (dryRun) return Outcome(label, 0, 0, 0, null, plan.settled)
        if (plan.writes > MAX_WRITES) return Outcome(label, 0, 0, 0, "${plan.writes} changes is more than $MAX_WRITES at once", false)
        // Reminders that left Royal: unstar here, forget them.
        if (plan.toUnstar.isNotEmpty()) store.applyStarChanges(plan.toUnstar.associateWith { false }, nowMs = nowMs)
        plan.gone.forEach { ledger.remove(it) }
        StarSync.saveLedger(store, ledger)
        CalendarStars.apply(store, items, nowMs, skip = ledger.keys + plan.gone)
        var added = 0
        var removed = 0
        for (a in plan.toAdd) {
            val r = writer.add(a.event)
            val pushed = r.pushed
            if (pushed == null || r.problem != null) return Outcome(label, added, removed, plan.toUnstar.size, "add failed (${r.problem ?: "no id"})", false)
            ledger[a.key] = pushed
            StarSync.saveLedger(store, ledger)
            added++
        }
        for (rm in plan.toRemove) {
            val problem = writer.remove(rm.pushed)
            if (problem != null) return Outcome(label, added, removed, plan.toUnstar.size, "remove failed ($problem)", false)
            ledger.remove(rm.key)
            StarSync.saveLedger(store, ledger)
            removed++
        }
        return Outcome(label, added, removed, plan.toUnstar.size, null, plan.settled)
    }
}
