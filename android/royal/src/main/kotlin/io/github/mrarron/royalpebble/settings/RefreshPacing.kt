package io.github.mrarron.royalpebble.settings

/**
 * How often the at-sea refresh asks Royal. It runs hourly, but the same download took 57 s on the first day at sea and
 * 150 s on the last (the ship's link slowed down). When the last one took longer than [SLOW_MS] the refresh waits
 * [SLOW_GAP_MS] instead of an hour, so a slow link isn't kept busy for a tenth of every hour.
 */
object RefreshPacing {
    const val SLOW_MS = 100_000L
    const val SLOW_GAP_MS = 3L * 60 * 60 * 1000

    /** A log line saying why this refresh is skipped, or null to run it. */
    fun skip(nowMs: Long, lastRunAtMs: Long, lastDownloadMs: Long): String? {
        if (lastRunAtMs <= 0 || lastDownloadMs <= SLOW_MS) return null
        val wait = lastRunAtMs + SLOW_GAP_MS - nowMs
        if (wait <= 0) return null
        return "skipped: the last download took ${lastDownloadMs / 1000} s (over ${SLOW_MS / 1000} s), so this one waits for ${(wait + 59_999) / 60_000} more minutes"
    }
}
