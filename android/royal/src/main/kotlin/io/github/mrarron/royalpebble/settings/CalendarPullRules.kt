package io.github.mrarron.royalpebble.settings

/**
 * How often Ship Wi-Fi mode reads the Royal calendar on its own, apart from the app's refreshes.
 * Android's periodic work cannot run more often than every 15 minutes, so that is the floor. A phone in
 * battery saver or Doze may run it later than asked; the log shows the real gap.
 */
object CalendarPullRules {
    /** Minutes between pulls; 0 = only when the app refreshes (the default). */
    val CHOICES = listOf(0, 15, 30, 60)
    const val MIN_MINUTES = 15

    fun sanitize(minutes: Int): Int = if (minutes in CHOICES) minutes else 0

    fun label(minutes: Int): String = when (sanitize(minutes)) {
        0 -> "Only when the app refreshes"
        60 -> "Every hour"
        else -> "Every ${sanitize(minutes)} minutes"
    }

    /** A sign-in held by the pulls is reused for this long: Royal's lasts about an hour, so 45 minutes is safe. */
    const val SIGN_IN_REUSE_MS = 45L * 60_000
    const val EXPIRY_MARGIN_MS = 5L * 60_000

    /** Whether a sign-in made at [madeAt] (expiring at [expiresAt] if known) can be reused at [now]. */
    fun canReuse(madeAt: Long, expiresAt: Long?, now: Long): Boolean =
        now - madeAt in 0 until SIGN_IN_REUSE_MS && (expiresAt?.let { it - now > EXPIRY_MARGIN_MS } ?: true)

    /** Minutes since the previous pull, for the log, or null for the first one. */
    fun gapMinutes(previous: Long, now: Long): Long? = if (previous <= 0) null else (now - previous) / 60_000
}
