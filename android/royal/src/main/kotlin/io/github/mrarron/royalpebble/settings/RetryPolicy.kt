package io.github.mrarron.royalpebble.settings

import io.github.mrarron.royalpebble.royal.RoyalClient

/**
 * The one automatic retry of a background check that could not reach Royal Caribbean (no signal, a port
 * with no data, a hiccup). Exactly one retry, [DELAY_MIN] minutes later, and only for that one error: a
 * rejected login, a 403 or any other failure is never retried (gentle on Royal's servers, never loops).
 */
object RetryPolicy {
    const val DELAY_MIN = 5L

    /** True for Royal's "could not reach" wording (the client's [RoyalClient.ERR_UNREACHABLE], or the price script's own). */
    fun isUnreachable(error: String?): Boolean =
        error != null && error.contains("Could not reach Royal Caribbean", ignoreCase = true)

    /** Retry once: this run hit "could not reach" and was not itself the retry. */
    fun shouldRetry(errors: List<String?>, isRetry: Boolean): Boolean =
        !isRetry && errors.any { isUnreachable(it) }

    /** Log line for a failed first attempt; the retry is scheduled when [willRetry]. Fixed wording, safe to log. */
    fun firstAttemptLine(willRetry: Boolean): String =
        if (willRetry) "attempt 1 could not reach Royal Caribbean: one retry in $DELAY_MIN min (the only one)"
        else "attempt 1 did not fail with 'could not reach': no retry"

    fun retryLine(errors: List<String?>): String =
        if (errors.any { isUnreachable(it) }) "retry (attempt 2) could not reach Royal Caribbean either: no more retries, next scheduled check will try again"
        else "retry (attempt 2) ran: no 'could not reach' error"
}
