package io.github.mrarron.royalpebble.store

import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertTrue
import org.junit.Test

class SailingGuardTest {
    private val dec = listOf("2026-12-12", "2026-12-13", "2026-12-14", "2026-12-19")

    @Test
    fun aCruiseIsInProgressFromEmbarkToDebark() {
        assertTrue(SailingGuard.inProgress(dec, "2026-12-12"))
        assertTrue(SailingGuard.inProgress(dec, "2026-12-17"))
        assertTrue(SailingGuard.inProgress(dec, "2026-12-19"))
        assertFalse(SailingGuard.inProgress(dec, "2026-12-11"))
        assertFalse(SailingGuard.inProgress(dec, "2026-12-20"))
        assertFalse(SailingGuard.inProgress(emptyList(), "2026-12-17"))
    }

    @Test
    fun anotherSailingWaitsWhileTheActiveOneIsUnderWay() {
        assertTrue(SailingGuard.holds("HM", "2026-12-12", dec, "HM", "2027-03-06", "2026-12-17"))
    }

    @Test
    fun theSameSailingOrAnIdleActiveOneNeverHolds() {
        assertFalse(SailingGuard.holds("HM", "2026-12-12", dec, "HM", "2026-12-12", "2026-12-17"))
        assertFalse(SailingGuard.holds("HM", "2026-12-12", dec, "HM", "2027-03-06", "2026-11-01"))
        assertFalse(SailingGuard.holds(null, null, emptyList(), "HM", "2027-03-06", "2026-12-17"))
    }

    @Test
    fun theMessageNamesTheReason() {
        assertEquals("You are on board, so the app and the watch stay on this cruise until it ends.", SailingGuard.MESSAGE)
    }

    @Test
    fun pullsRunFromADayBeforeToADayAfterTheCruise() {
        val d = listOf("2099-03-01", "2099-03-02", "2099-03-08")
        assertEquals(false, SailingGuard.pullWindowOpen(d, "2099-02-27"))
        assertEquals(true, SailingGuard.pullWindowOpen(d, "2099-02-28"))
        assertEquals(true, SailingGuard.pullWindowOpen(d, "2099-03-09"))
        assertEquals(false, SailingGuard.pullWindowOpen(d, "2099-03-10"))
        assertEquals(true, SailingGuard.pullWindowOpen(emptyList(), "2099-03-10"))
    }
}
