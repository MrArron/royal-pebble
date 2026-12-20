package io.github.mrarron.royalpebble.settings

import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
import org.junit.Test

class CalendarPullRulesTest {
    @Test fun onlyKnownIntervalsSurvive() {
        assertEquals(15, CalendarPullRules.sanitize(15))
        assertEquals(0, CalendarPullRules.sanitize(5))   // below Android's 15-minute floor
        assertEquals(0, CalendarPullRules.sanitize(-1))
        assertTrue(CalendarPullRules.CHOICES.all { it == 0 || it >= CalendarPullRules.MIN_MINUTES })
    }

    @Test fun labels() {
        assertEquals("Every 15 minutes", CalendarPullRules.label(15))
        assertEquals("Every hour", CalendarPullRules.label(60))
        assertEquals("Only when the app refreshes", CalendarPullRules.label(7))
    }

    @Test fun signInReuse() {
        val t0 = 1_000_000_000L
        assertTrue(CalendarPullRules.canReuse(t0, null, t0 + 30 * 60_000))
        assertFalse(CalendarPullRules.canReuse(t0, null, t0 + 46 * 60_000))
        assertFalse(CalendarPullRules.canReuse(t0, t0 + 20 * 60_000, t0 + 17 * 60_000)) // expires within 5 min
        assertTrue(CalendarPullRules.canReuse(t0, t0 + 59 * 60_000, t0 + 15 * 60_000))
        assertFalse(CalendarPullRules.canReuse(t0, null, t0 - 1)) // clock went back
    }

    @Test fun gap() {
        assertNull(CalendarPullRules.gapMinutes(0, 5))
        assertEquals(15L, CalendarPullRules.gapMinutes(0 + 1, 1 + 15 * 60_000))
    }

    @Test fun aRefusedKeptSignInIsReplacedOnce() {
        assertTrue(CalendarPullRules.retryWithNewSignIn("calendar HTTP 401 (code=UNAUTHENTICATED, body 12 B)", signInWasKept = true))
        assertFalse(CalendarPullRules.retryWithNewSignIn("calendar HTTP 401", signInWasKept = false)) // new would be refused again
        assertFalse(CalendarPullRules.retryWithNewSignIn("calendar HTTP 500", signInWasKept = true))
        assertFalse(CalendarPullRules.retryWithNewSignIn("calendar UnknownHostException", signInWasKept = true))
        assertFalse(CalendarPullRules.retryWithNewSignIn(null, signInWasKept = true))
    }
}
