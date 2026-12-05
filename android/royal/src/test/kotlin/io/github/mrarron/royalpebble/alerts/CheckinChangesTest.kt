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
}
