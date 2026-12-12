package io.github.mrarron.royalpebble.settings

import kotlinx.serialization.json.JsonObject
import java.time.LocalDate
import java.time.ZoneId

/**
 * Phone reminders (Settings > Phone alerts): the alerts the watch buzzes for, planned for the phone instead,
 * for someone without a watch. The same rules as the watch (docs/WATCH_PROTOCOL.md, Alerts): a reminder
 * `reminderLead` minutes before each starred event and personal entry (before its arrive-early time when it has
 * one), all-aboard warnings, and an evening to-reserve alert. Times follow the phone's clock, as the watch's do.
 * Pure: the Android side schedules what [plan] returns.
 */
object PhoneReminders {
    const val HORIZON_MS = 48L * 3600 * 1000
    const val MAX = 24
    const val KIND_REMINDER = "reminder"
    const val KIND_ALL_ABOARD = "allaboard"
    const val KIND_RESERVE = "reserve"

    data class Reminder(val atMs: Long, val id: String, val kind: String, val title: String, val text: String)

    private fun at(date: String, minutes: Int, zone: ZoneId): Long? = runCatching {
        LocalDate.parse(date).atStartOfDay().plusMinutes(minutes.toLong()).atZone(zone).toInstant().toEpochMilli()
    }.getOrNull()

    fun plan(bundle: JsonObject?, stars: Map<String, Boolean>, settings: JsonObject, nowMs: Long, zone: ZoneId): List<Reminder> {
        if (bundle == null) return emptyList()
        val out = ArrayList<Reminder>()
        val lead = SettingsRules.reminderLead(settings)
        val events = CruiseData.events(bundle)
        val limit = nowMs + HORIZON_MS

        fun add(r: Reminder) { if (r.atMs > nowMs && r.atMs <= limit) out.add(r) }

        // Event reminders.
        for (e in events) {
            if (stars[e.key] != true) continue
            val start = CruiseData.minutesOf(e.time) ?: continue
            val ahead = e.early?.takeIf { it > 0 } ?: 0
            val ms = at(e.date, start - ahead - lead, zone) ?: continue
            val notReserved = e.reservation && stars[io.github.mrarron.royalpebble.store.CruiseStore.RESERVED_PREFIX + e.key] != true
            val verb = if (ahead > 0) "Arrive by ${CruiseData.clock(start - ahead)}" else "Starts ${CruiseData.clock(start)}"
            add(Reminder(ms, "ev|${e.key}", KIND_REMINDER, e.title,
                verb + (if (e.venue.isNotBlank()) " at ${e.venue}" else "") + (if (notReserved) ". Not reserved." else ".")))
        }
        // Personal entries always remind.
        for (p in SettingsRules.personal(settings)) {
            val start = CruiseData.minutesOf(p.time) ?: continue
            val ms = at(p.date, start - lead, zone) ?: continue
            add(Reminder(ms, "pe|${p.id}", KIND_REMINDER, p.title,
                "Starts ${CruiseData.clock(start)}" + (if (p.venue.isNotBlank()) " at ${p.venue}" else "") + "."))
        }
        // All-aboard warnings.
        for (day in CruiseData.itinerary(bundle)) {
            val v = SettingsRules.dayView(bundle, day, settings)
            val aa = v.allAboard ?: continue
            val warns = if (v.warn > 30) listOf(v.warn, 30, 15) else listOf(30)
            for (w in warns) {
                val ms = at(day.date, aa - w, zone) ?: continue
                add(Reminder(ms, "aa|${day.date}|$w", KIND_ALL_ABOARD, "All aboard in $w minutes",
                    "Be back on the ship by ${CruiseData.clock(aa)}" + (if (v.port.isNotBlank()) " (${v.port})" else "") + "."))
            }
        }
        // Evening: starred events of tomorrow that need a reservation and aren't marked reserved (at most 5 listed).
        val reserveAt = SettingsRules.reserveAlertAt(settings)
        for (day in CruiseData.itinerary(bundle)) {
            val next = runCatching { LocalDate.parse(day.date).plusDays(1).toString() }.getOrNull() ?: continue
            val todo = events.filter { it.date == next && it.reservation && stars[it.key] == true && stars[io.github.mrarron.royalpebble.store.CruiseStore.RESERVED_PREFIX + it.key] != true }
            if (todo.isEmpty()) continue
            val ms = at(day.date, reserveAt, zone) ?: continue
            val names = todo.take(5).joinToString(", ") { it.title }
            add(Reminder(ms, "rs|$next", KIND_RESERVE, "Reserve for tomorrow",
                "${todo.size} starred ${if (todo.size == 1) "event needs" else "events need"} a reservation: $names" + (if (todo.size > 5) " and more." else ".")))
        }
        return out.sortedWith(compareBy({ it.atMs }, { it.id })).take(MAX)
    }
}

