package io.github.mrarron.royalpebble.settings

/**
 * Turns a burst of saved changes into one push to the watch. Switching sailings five times in twelve
 * seconds used to send five fresh slices that queued up behind each other; now each change waits
 * [quietMs] for the next, and the watch gets one slice once the changes stop (or [maxWaitMs] after the
 * first, so a long burst still reaches the watch). [later] runs a block after a delay (the app: a
 * main-thread Handler); [push] gets every reason given since the last push, oldest first.
 */
class PushCoalescer(
    private val quietMs: Long = QUIET_MS,
    private val maxWaitMs: Long = MAX_WAIT_MS,
    private val clock: () -> Long = System::currentTimeMillis,
    private val later: (delayMs: Long, block: () -> Unit) -> Unit,
    private val push: (whys: List<String>, firstAtMs: Long) -> Unit,
) {
    private val whys = ArrayList<String>()
    private var firstAt = 0L
    private var generation = 0

    /** A change was saved. The push follows [quietMs] after the last change of a burst. */
    fun changed(why: String) {
        val due: Pair<List<String>, Long>?
        synchronized(this) {
            if (whys.isEmpty()) firstAt = clock()
            whys += why
            val g = ++generation
            due = if (clock() - firstAt >= maxWaitMs) take() else {
                later(quietMs) { fire(g) }
                null
            }
        }
        due?.let { push(it.first, it.second) }
    }

    private fun fire(g: Int) {
        val due = synchronized(this) { if (g != generation || whys.isEmpty()) null else take() }
        due?.let { push(it.first, it.second) }
    }

    private fun take(): Pair<List<String>, Long> {
        val list = whys.toList()
        whys.clear()
        generation++
        return list to firstAt
    }

    companion object {
        const val QUIET_MS = 1500L
        const val MAX_WAIT_MS = 5000L

        /** "sailing switched x5" style text for the log: each reason once, with its count when more than one. */
        fun describe(whys: List<String>): String =
            whys.groupingBy { it }.eachCount().entries.joinToString(", ") { (w, n) -> if (n > 1) "$w x$n" else w }
    }
}
