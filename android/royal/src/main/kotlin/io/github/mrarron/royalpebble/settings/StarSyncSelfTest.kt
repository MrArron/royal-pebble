package io.github.mrarron.royalpebble.settings

import io.github.mrarron.royalpebble.royal.PlannedItem
import java.time.LocalDate

/** A calendar read for the self-test: the items (null when it failed) and the reply's outline for the log. */
class ReadBack(val items: List<PlannedItem>?, val shape: String)

/**
 * The check two-way stars must pass before the first real write: add one reminder named for the test, read
 * the calendar back to see it where Royal puts it, delete it, and see it gone. Any step that disagrees stops
 * it, and a reminder it could not delete is handed back ([Result.leftover]) to be deleted on the next try.
 * The log carries the outline of each Royal answer (counts and masked dates, never text), so a mismatch can be read.
 */
object StarSyncSelfTest {
    const val TITLE = "Royal Pebble test"

    /** Reads before the new reminder is called missing: Royal may take a moment to list it. */
    const val READS = 3

    class Result(val ok: Boolean, val log: String, val leftover: StarSync.Pushed?)

    fun run(
        writer: RoyalReminderWriter,
        sailDate: String,
        readBack: () -> ReadBack,
        old: StarSync.Pushed? = null,
        pause: () -> Unit = { Thread.sleep(2_000) },
    ): Result {
        if (old != null) {
            val problem = writer.remove(old)
            if (problem != null) {
                // The guest may have deleted it in the Royal app already.
                val now = readBack()
                if (now.items == null || now.items.any { it.reminderId == old.id }) {
                    return Result(false, "could not delete the earlier test reminder ($problem; ${writer.lastShape})", old)
                }
            }
        }
        val day = 2
        val expectedDate = runCatching { LocalDate.parse(sailDate).plusDays((day - 1).toLong()).toString() }.getOrNull()
            ?: return Result(false, "no sail date", null)
        val added = writer.create("12:00 pm", day, TITLE, "Royal Pebble self-test, safe to delete")
        val addShape = writer.lastShape
        val pushed = added.pushed ?: return Result(false, "add failed (${added.problem}; $addShape)", null)
        var seen: PlannedItem? = null
        var shape = ""
        var reads = 0
        while (reads < READS) {
            if (reads > 0) pause()
            val back = readBack()
            reads++
            shape = back.shape
            seen = back.items?.firstOrNull { it.reminderId == pushed.id }
            if (seen != null || back.items == null) break
        }
        val found = seen
        val verdict = when {
            found == null -> "the new reminder is not in the calendar after $reads read(s) (add answer: $addShape; calendar: $shape)"
            found.date != expectedDate || found.time != "12:00" ->
                "Royal put it at ${found.date.ifEmpty { "no date" }} ${found.time.ifEmpty { "no time" }}, not $expectedDate 12:00"
            else -> null
        }
        val problem = writer.remove(pushed)
        if (problem != null) {
            return Result(false, "delete failed ($problem; ${writer.lastShape})" + (verdict?.let { "; also: $it" } ?: ""), pushed)
        }
        return if (verdict == null) Result(true, "added, read back at the right day and time, deleted", null)
        else Result(false, "$verdict (the test reminder was deleted)", null)
    }
}
