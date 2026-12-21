package io.github.mrarron.royalpebble.settings

import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertTrue
import org.junit.Test

class CalendarEmptyGuardTest {
    @Test
    fun theFirstEmptyReplyAfterAGoodOneIsIgnored() {
        assertTrue(CalendarEmptyGuard.ignore(size = 0, lastNonEmpty = 50, emptyStreak = 0))
    }

    @Test
    fun aSecondEmptyReplyInARowIsBelieved() {
        assertFalse(CalendarEmptyGuard.ignore(size = 0, lastNonEmpty = 50, emptyStreak = 1))
    }

    @Test
    fun aCalendarThatWasNeverFilledOrIsNotEmptyIsLeftAlone() {
        assertFalse(CalendarEmptyGuard.ignore(size = 0, lastNonEmpty = 0, emptyStreak = 0))
        assertFalse(CalendarEmptyGuard.ignore(size = 3, lastNonEmpty = 50, emptyStreak = 0))
    }

    @Test
    fun theNoteSaysWhatWasKept() {
        assertEquals("empty reply ignored (the last good read had 50 entries, kept)", CalendarEmptyGuard.note(50))
    }
}
