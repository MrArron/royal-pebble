package io.github.mrarron.royalpebble.settings

import org.junit.Assert.assertEquals
import org.junit.Test

class PushCoalescerTest {
    private var now = 0L
    private val timers = ArrayList<Pair<Long, () -> Unit>>()
    private val pushed = ArrayList<List<String>>()
    private val c = PushCoalescer(1500, 5000, { now }, { ms, block -> timers += (now + ms) to block }, { whys, _ -> pushed += whys })

    private fun advance(to: Long) {
        now = to
        timers.filter { it.first <= now }.also { timers.removeAll(it.toSet()) }.forEach { it.second() }
    }

    @Test
    fun fiveSwitchesInTwelveSecondsBecomeFewPushes() {
        // Five sailing switches about 2.5 s apart (the 2026-11-27 log): each waits 1.5 s for the next.
        listOf(0L, 1000, 2000, 2800, 3500).forEach { advance(it); c.changed("sailing switched") }
        advance(4999)
        assertEquals(0, pushed.size)
        advance(5000)                                     // 1.5 s after the last
        assertEquals(listOf(listOf("sailing switched", "sailing switched", "sailing switched", "sailing switched", "sailing switched")), pushed)
        assertEquals("sailing switched x5", PushCoalescer.describe(pushed[0]))
    }

    @Test
    fun aLongBurstStillPushesWithinTheMaxWait() {
        var t = 0L
        while (t <= 6000) { advance(t); c.changed("star"); t += 1000 }
        assertEquals(1, pushed.size)                      // pushed at 5 s, not held until the burst ends
        assertEquals(6, pushed[0].size)
        advance(8000)
        assertEquals(listOf("star"), pushed[1])           // the rest follow 1.5 s after the last
    }

    @Test
    fun oneChangePushesOnce() {
        c.changed("cruise downloaded")
        advance(1500)
        advance(10_000)
        assertEquals(listOf(listOf("cruise downloaded")), pushed)
    }
}
