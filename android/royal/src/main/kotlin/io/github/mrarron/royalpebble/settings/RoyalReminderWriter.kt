package io.github.mrarron.royalpebble.settings

import io.github.mrarron.royalpebble.royal.RoyalReminders
import java.time.LocalDate
import java.time.temporal.ChronoUnit

/**
 * [CalendarWriter] on Royal's reminders. [known] holds the reminder ids Royal listed before the first write
 * (Royal answers a write with the whole list, so a new reminder is the id not known before).
 */
class RoyalReminderWriter(
    private val reminders: RoyalReminders,
    private val sailDate: String,
    known: Set<String>,
    /** Asks Royal's calendar afresh whether a reminder id is gone (true), still there (false) or unknown (null). */
    private val confirmGone: (String) -> Boolean? = { null },
    /** One line per write sent (day, time, answer outline; never a title), for the test log. */
    private val trace: (String) -> Unit = {},
) : CalendarWriter {
    private val seen = known.toMutableSet()

    /** The outline (counts, masked dates) of Royal's last answer, for the log. */
    var lastShape: String = ""
        private set

    /** Cruise day 1 is the sail date. Null when [date] is not a day of the cruise. */
    private fun dayNumber(date: String): Int? = runCatching {
        ChronoUnit.DAYS.between(LocalDate.parse(sailDate), LocalDate.parse(date)).toInt() + 1
    }.getOrNull()?.takeIf { it >= 1 }

    override fun add(event: Event): CalendarWriter.Added {
        val time = RoyalReminders.clock(event.time ?: "") ?: return CalendarWriter.Added(null, "no start time")
        val day = dayNumber(event.date) ?: return CalendarWriter.Added(null, "not a day of the cruise")
        val title = event.title.take(RoyalReminders.TITLE_MAX)
        val description = "Royal Pebble: " + event.venue
        return create(time, day, title, description)
    }

    /** One reminder (also the self-test's): the new one is the id Royal didn't list before. */
    fun create(time: String, day: Int, title: String, description: String): CalendarWriter.Added {
        val reply = reminders.add(time, day, title, description)
        lastShape = reply.shape.ifEmpty { reply.problem.orEmpty() }
        trace("add day $day $time: ${reply.problem ?: "answered"}; ${reply.shape}")
        val rows = reply.rows ?: return CalendarWriter.Added(null, reply.problem)
        val fresh = rows.filter { it.id !in seen }
        seen += rows.map { it.id }
        val mine = fresh.firstOrNull { it.title == title.take(RoyalReminders.TITLE_MAX) } ?: fresh.firstOrNull()
            ?: return CalendarWriter.Added(null, "no new reminder in the reply")
        return CalendarWriter.Added(StarSync.Pushed(mine.id, time, day, title.take(RoyalReminders.TITLE_MAX), description), null)
    }

    override fun remove(pushed: StarSync.Pushed): String? {
        val reply = reminders.delete(pushed.id, pushed.time, pushed.day, pushed.title, pushed.description)
        lastShape = reply.shape.ifEmpty { reply.problem.orEmpty() }
        trace("delete day ${pushed.day} ${pushed.time}: ${reply.problem ?: "answered"}; ${reply.shape}")
        val rows = reply.rows ?: return reply.problem
        seen.clear(); seen += rows.map { it.id }
        // Royal answers with what is left: the reminder should be gone from it. If the answer still lists it,
        // ask the calendar afresh before calling it a failure (the answer may be the list from before).
        if (rows.none { it.id == pushed.id }) return null
        return when (confirmGone(pushed.id)) {
            true -> null
            false -> "still listed after delete"
            null -> "still listed in Royal's answer, and the calendar could not be read to check"
        }
    }
}
