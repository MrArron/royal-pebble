package io.github.mrarron.royalpebble.settings

import java.time.LocalDate

/**
 * Whether a background price check runs (Prices > Checks). jdeath's price checker exists to watch fares, so
 * with nothing booked the only thing worth checking is a watch on a sailing's fare: with no current or future
 * sailing booked and no sailing watch, background checks don't ask Royal anything. Run now (pull down) always
 * runs the full check, and that is also how a new booking is found.
 */
object CheckGate {
    /** What the background check does. */
    enum class Mode {
        /** The usual check: every booking, its items, the item watches, and any sailing watches. */
        FULL,
        /** Only the sailing watches, anonymously: no sign-in and no booking read. */
        SAILING_WATCHES_ONLY,
        /** Nothing to check: no request to Royal. */
        SKIP,
    }

    /** A booked sailing: its first day (`YYYY-MM-DD` or `YYYYMMDD`) and nights when known. */
    data class Booked(val sailDate: String, val nights: Int?)

    data class Decision(val mode: Mode, val why: String)

    /**
     * [booked]: the sailings the last check saw booked, plus the kept sailings with booking details; null when no
     * check has run yet (then the first check runs in full, to find the bookings). [sailingWatches] counts the
     * watches on a sailing's fare.
     */
    fun decide(booked: List<Booked>?, sailingWatches: Int, today: LocalDate): Decision {
        if (booked == null) return Decision(Mode.FULL, "no check yet, so the first one looks for bookings")
        val current = booked.count { endOf(it)?.let { end -> !end.isBefore(today) } ?: true }
        if (current > 0) return Decision(Mode.FULL, "$current current or future ${if (current == 1) "sailing" else "sailings"} booked")
        if (sailingWatches > 0) return Decision(Mode.SAILING_WATCHES_ONLY,
            "no current or future sailing booked; $sailingWatches sailing ${if (sailingWatches == 1) "watch" else "watches"} to price")
        return Decision(Mode.SKIP, "no current or future sailing booked and no sailing watch")
    }

    /** The day a booking ends: the sail date plus its nights (the sail date itself when unknown); null if unreadable. */
    fun endOf(b: Booked): LocalDate? {
        val d = b.sailDate.filter { it.isDigit() }
        if (d.length != 8) return null
        return runCatching { LocalDate.parse("${d.substring(0, 4)}-${d.substring(4, 6)}-${d.substring(6, 8)}").plusDays((b.nights ?: 0).toLong()) }.getOrNull()
    }
}
