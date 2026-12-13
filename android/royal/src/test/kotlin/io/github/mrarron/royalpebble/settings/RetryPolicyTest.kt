package io.github.mrarron.royalpebble.settings

import io.github.mrarron.royalpebble.royal.RoyalClient
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertTrue
import org.junit.Test

class RetryPolicyTest {
    @Test fun retriesOnlyUnreachable() {
        assertTrue(RetryPolicy.shouldRetry(listOf(RoyalClient.ERR_UNREACHABLE), isRetry = false))
        assertTrue(RetryPolicy.shouldRetry(listOf(null, "x: Could not reach Royal Caribbean."), isRetry = false))
        assertFalse(RetryPolicy.shouldRetry(listOf(RoyalClient.ERR_LOGIN_REJECTED), isRetry = false))
        assertFalse(RetryPolicy.shouldRetry(listOf(RoyalClient.ERR_REFUSED, RoyalClient.ERR_TIMEOUT, null), isRetry = false))
        assertFalse(RetryPolicy.shouldRetry(emptyList(), isRetry = false))
    }

    @Test fun neverRetriesTheRetry() {
        assertFalse(RetryPolicy.shouldRetry(listOf(RoyalClient.ERR_UNREACHABLE), isRetry = true))
    }

    @Test fun delayIsFiveMinutes() = assertEquals(5L, RetryPolicy.DELAY_MIN)

    @Test fun logLinesNameBothAttempts() {
        assertTrue(RetryPolicy.firstAttemptLine(true).contains("one retry in 5 min"))
        assertTrue(RetryPolicy.retryLine(listOf(RoyalClient.ERR_UNREACHABLE)).contains("no more retries"))
        assertTrue(RetryPolicy.retryLine(emptyList()).contains("ran"))
    }
}
