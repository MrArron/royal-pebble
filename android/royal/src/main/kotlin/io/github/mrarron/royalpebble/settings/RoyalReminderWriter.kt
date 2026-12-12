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
) : CalendarWriter {
    private val seen = known.toMutableSet()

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
        val rows = reply.rows ?: return CalendarWriter.Added(null, reply.problem)
        val fresh = rows.filter { it.id !in seen }
        seen += rows.map { it.id }
        val mine = fresh.firstOrNull { it.title == title.take(RoyalReminders.TITLE_MAX) } ?: fresh.firstOrNull()
            ?: return CalendarWriter.Added(null, "no new reminder in the reply")
        return CalendarWriter.Added(StarSync.Pushed(mine.id, time, day, title.take(RoyalReminders.TITLE_MAX), description), null)
    }

    override fun remove(pushed: StarSync.Pushed): String? {
        val reply = reminders.delete(pushed.id, pushed.time, pushed.day, pushed.title, pushed.description)
        val rows = reply.rows ?: return reply.problem
        seen.clear(); seen += rows.map { it.id }
        // Royal answers with what is left: the reminder must be gone from it.
        return if (rows.any { it.id == pushed.id }) "still listed after delete" else null
    }
}
