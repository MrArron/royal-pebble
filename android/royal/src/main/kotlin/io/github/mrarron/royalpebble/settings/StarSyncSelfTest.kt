package io.github.mrarron.royalpebble.settings

import io.github.mrarron.royalpebble.royal.PlannedItem
import java.time.LocalDate

/**
 * The check two-way stars must pass before the first real write: add one reminder named for the test, read
 * the calendar back to see it where Royal puts it, delete it, and see it gone. Any step that disagrees stops
 * it, and a reminder it could not delete is handed back ([Result.leftover]) to be deleted on the next try.
 */
object StarSyncSelfTest {
    const val TITLE = "Royal Pebble test"

    class Result(val ok: Boolean, val log: String, val leftover: StarSync.Pushed?)

    fun run(writer: RoyalReminderWriter, sailDate: String, readBack: () -> List<PlannedItem>?, old: StarSync.Pushed? = null): Result {
        if (old != null) {
            val problem = writer.remove(old)
            if (problem != null) return Result(false, "could not delete the earlier test reminder ($problem)", old)
        }
        val day = 2
        val expectedDate = runCatching { LocalDate.parse(sailDate).plusDays((day - 1).toLong()).toString() }.getOrNull()
            ?: return Result(false, "no sail date", null)
        val added = writer.create("12:00 pm", day, TITLE, "Royal Pebble self-test, safe to delete")
        val pushed = added.pushed ?: return Result(false, "add failed (${added.problem})", null)
        val back = readBack()
        val seen = back?.firstOrNull { it.reminderId == pushed.id }
        val verdict = when {
            back == null -> "could not read the calendar back"
            seen == null -> "the new reminder is not in the calendar"
            seen.date != expectedDate || seen.time != "12:00" ->
                "Royal put it at ${seen.date.ifEmpty { "no date" }} ${seen.time.ifEmpty { "no time" }}, not $expectedDate 12:00"
            else -> null
        }
        val problem = writer.remove(pushed)
        if (problem != null) return Result(false, "delete failed ($problem)" + (verdict?.let { "; also: $it" } ?: ""), pushed)
        return if (verdict == null) Result(true, "added, read back at the right day and time, deleted", null)
        else Result(false, "$verdict (the test reminder was deleted)", null)
    }
}
