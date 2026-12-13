package io.github.mrarron.royalpebble.settings

import java.time.Duration

/**
 * Watches the phone's UTC offset: alerts and the all-aboard countdown follow the
 * phone's clock, so an offset that moves (automatic time zone on a ship's cell
 * network) matters. [Seen] is what the app kept last.
 */
object ClockWatch {
    const val RECENT_MS = 24L * 3600 * 1000

    /** [offsetMin]: the phone's UTC offset when last looked at; [changedFromMin] and [changedAtMs] the last move, if any. */
    data class Seen(val offsetMin: Int, val changedFromMin: Int? = null, val changedAtMs: Long? = null) {
        fun encode(): String = listOf(offsetMin, changedFromMin ?: "", changedAtMs ?: "").joinToString("|")

        companion object {
            fun decode(s: String?): Seen? {
                val p = s?.split("|") ?: return null
                if (p.size != 3) return null
                return Seen(p[0].toIntOrNull() ?: return null, p[1].toIntOrNull(), p[2].toLongOrNull())
            }
        }
    }

    /** The new state after looking at the offset now: a different offset records the move. */
    fun observe(prev: Seen?, offsetNowMin: Int, nowMs: Long): Seen = when {
        prev == null -> Seen(offsetNowMin)
        prev.offsetMin == offsetNowMin -> prev
        else -> Seen(offsetNowMin, prev.offsetMin, nowMs)
    }

    /** `UTC-05:00`, `UTC+05:30`, `UTC+00:00`. */
    fun format(offsetMin: Int): String {
        val a = Math.abs(offsetMin)
        return "UTC" + (if (offsetMin < 0) "-" else "+") + "%02d:%02d".format(a / 60, a % 60)
    }

    /** True when the offset moved within the last 24 hours. */
    fun movedRecently(s: Seen?, nowMs: Long): Boolean =
        s?.changedAtMs != null && s.changedFromMin != null && nowMs - s.changedAtMs in 0..RECENT_MS &&
            Duration.ofMillis(nowMs - s.changedAtMs).toHours() <= 24
}
