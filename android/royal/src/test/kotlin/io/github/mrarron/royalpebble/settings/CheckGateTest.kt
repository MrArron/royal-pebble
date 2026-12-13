package io.github.mrarron.royalpebble.settings

import org.junit.Assert.assertEquals
import org.junit.Test
import java.time.LocalDate

class CheckGateTest {
    private val today = LocalDate.parse("2026-05-28")

    @Test
    fun theFirstCheckAlwaysRunsInFullToFindBookings() {
        assertEquals(CheckGate.Mode.FULL, CheckGate.decide(null, 0, today).mode)
    }

    @Test
    fun aFutureOrCurrentSailingRunsTheFullCheck() {
        assertEquals(CheckGate.Mode.FULL, CheckGate.decide(listOf(CheckGate.Booked("2026-06-13", 7)), 0, today).mode)
        // Sailed May 23 for 7 nights: still on board today.
        assertEquals(CheckGate.Mode.FULL, CheckGate.decide(listOf(CheckGate.Booked("20260523", 7)), 0, today).mode)
        // Ends today: still counts.
        assertEquals(CheckGate.Mode.FULL, CheckGate.decide(listOf(CheckGate.Booked("2026-05-21", 7)), 0, today).mode)
    }

    @Test
    fun onlyPastSailingsAndNoSailingWatchSkipsTheCheck() {
        val d = CheckGate.decide(listOf(CheckGate.Booked("2026-04-01", 7)), 0, today)
        assertEquals(CheckGate.Mode.SKIP, d.mode)
        assertEquals(CheckGate.Mode.SKIP, CheckGate.decide(emptyList(), 0, today).mode)
    }

    @Test
    fun aSailingWatchKeepsCheckingWithNothingBooked() {
        val d = CheckGate.decide(listOf(CheckGate.Booked("2026-04-01", 7)), 2, today)
        assertEquals(CheckGate.Mode.SAILING_WATCHES_ONLY, d.mode)
        assertEquals("no current or future sailing booked; 2 sailing watches to price", d.why)
    }

    @Test
    fun anUnreadableDateCountsAsBookedSoNothingIsMissed() {
        assertEquals(CheckGate.Mode.FULL, CheckGate.decide(listOf(CheckGate.Booked("soon", null)), 0, today).mode)
    }

    @Test
    fun endOfAddsTheNights() {
        assertEquals(LocalDate.parse("2026-06-20"), CheckGate.endOf(CheckGate.Booked("2026-06-13", 7)))
        assertEquals(LocalDate.parse("2026-06-13"), CheckGate.endOf(CheckGate.Booked("20260613", null)))
    }
}
