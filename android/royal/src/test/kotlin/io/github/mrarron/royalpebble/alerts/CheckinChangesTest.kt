package io.github.mrarron.royalpebble.alerts

import org.junit.Assert.assertEquals
import org.junit.Assert.assertTrue
import org.junit.Test

class CheckinChangesTest {
    @Test
    fun realTransitionAlerts() {
        val r = CheckinChanges.diff(mapOf("R1" to "Opens Dec 10 08:00 AM"), mapOf("R1" to "Open now"))
        assertEquals(listOf(CheckinChanges.Change("R1", "Opens Dec 10 08:00 AM", "Open now")), r.changes)
        assertEquals("Open now", r.known["R1"])
    }

    @Test
    fun failedLookupNeverAlertsAndKeepsLastRealLabel() {
        val known = mapOf("R1" to "Checked in")
        for (bad in listOf("TBD", "tbd", "", "  ")) {
            val r = CheckinChanges.diff(known, mapOf("R1" to bad))
            assertTrue(r.changes.isEmpty())
            assertEquals("Checked in", r.known["R1"])
        }
    }

    @Test
    fun flickerThroughTbdDoesNotRepeatTheSameLabel() {
        var known = mapOf("R1" to "Checked in")
        for (label in listOf("TBD", "Checked in", "TBD", "Checked in")) {
            val r = CheckinChanges.diff(known, mapOf("R1" to label))
            assertTrue(r.changes.isEmpty())
            known = r.known
        }
    }

    @Test
    fun firstSightIsABaselineNotAnAlert() {
        val r = CheckinChanges.diff(emptyMap(), mapOf("R1" to "Open now"))
        assertTrue(r.changes.isEmpty())
        assertEquals("Open now", r.known["R1"])
    }

    @Test
    fun realChangeAfterAFailedRunStillAlertsOnce() {
        val a = CheckinChanges.diff(mapOf("R1" to "Open now"), mapOf("R1" to "TBD"))
        val b = CheckinChanges.diff(a.known, mapOf("R1" to "Checked in"))
        assertEquals(listOf(CheckinChanges.Change("R1", "Open now", "Checked in")), b.changes)
    }

    @Test
    fun aZoneChangeThatOnlyMovesTheClockReadingIsNotAChange() {
        // The ship went from UTC-5 back to UTC-4: the same check-in moment reads an hour later.
        val known = mapOf("r1" to "Opens 02/02/27 01:00 AM")
        val r = CheckinChanges.diff(known, mapOf("r1" to "Opens 02/02/27 02:00 AM"), zoneShiftMin = 60)
        assertEquals(emptyList<CheckinChanges.Change>(), r.changes)
        assertEquals("Opens 02/02/27 02:00 AM", r.known["r1"])
    }

    @Test
    fun aRealChangeStillAlertsWhenTheZoneAlsoMoved() {
        val known = mapOf("r1" to "Opens 02/02/27 01:00 AM")
        val r = CheckinChanges.diff(known, mapOf("r1" to "Opens 02/02/27 04:00 AM"), zoneShiftMin = 60)
        assertEquals(1, r.changes.size)
    }

    @Test
    fun withoutAZoneMoveADifferentReadingIsAChange() {
        val known = mapOf("r1" to "Opens 02/02/27 01:00 AM")
        assertEquals(1, CheckinChanges.diff(known, mapOf("r1" to "Opens 02/02/27 02:00 AM")).changes.size)
    }

    @Test
    fun shiftMovesADatedTimeAcrossMidnight() {
        assertEquals("Opens 02/03/27 12:30 AM", CheckinChanges.shift("Opens 02/02/27 11:30 PM", 60))
        assertEquals("Opens Dec 10 09:00 AM", CheckinChanges.shift("Opens Dec 10 08:00 AM", 60))
        assertEquals("Open now", CheckinChanges.shift("Open now", 60))
    }
}
