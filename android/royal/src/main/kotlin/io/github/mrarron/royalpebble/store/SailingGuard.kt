package io.github.mrarron.royalpebble.store

/**
 * The watch follows the sailing the app follows, and the watch's alerts, morning sync and days screen come from it.
 * While that cruise is under way, making another sailing the followed one would send the watch a countdown ("D-92") or
 * an empty schedule and clear its wakeups (seen at sea: 82 minutes with the March sailing shown). So while a cruise
 * is in progress it keeps the watch, and other sailings can be looked at and downloaded but not switched to.
 */
object SailingGuard {
    /** Whether [today] (`YYYY-MM-DD`) is a day of a cruise whose itinerary dates are [dates] (embark to debark, inclusive). */
    fun inProgress(dates: List<String>, today: String): Boolean {
        if (dates.isEmpty()) return false
        val sorted = dates.sorted()
        return today >= sorted.first() && today <= sorted.last()
    }

    /**
     * Whether the scheduled calendar pulls should run on [today]: from [marginDays] before embarkation to [marginDays] after
     * debarkation. With no known itinerary dates they run (nothing says the cruise is over).
     */
    fun pullWindowOpen(dates: List<String>, today: String, marginDays: Long = 1): Boolean {
        if (dates.isEmpty()) return true
        val sorted = dates.sorted()
        val from = java.time.LocalDate.parse(sorted.first()).minusDays(marginDays).toString()
        val to = java.time.LocalDate.parse(sorted.last()).plusDays(marginDays).toString()
        return today >= from && today <= to
    }

    /**
     * Whether making [targetShip] [targetDate] the followed sailing must wait: the followed one ([activeShip], [activeDate],
     * itinerary [activeDates]) is in progress and the target is a different sailing.
     */
    fun holds(activeShip: String?, activeDate: String?, activeDates: List<String>, targetShip: String, targetDate: String, today: String): Boolean =
        activeShip != null && activeDate != null && !(activeShip == targetShip && activeDate == targetDate) && inProgress(activeDates, today)

    const val MESSAGE = "You are on board, so the app and the watch stay on this cruise until it ends."
}
