package io.github.mrarron.royalpebble.settings

import org.junit.Assert.assertEquals
import org.junit.Assert.assertTrue
import org.junit.Test

class PullLogSummaryTest {
    private val T0 = 1_800_000_000_000L
    private val MIN = 60_000L

    private fun pull(at: Long, ok: Boolean = true, reason: String? = null, ms: Long = 4500, net: String = "wifi") =
        PullLogSummary.Pull(at, ok, reason, ms, "aws-prd.api.rccl.com", "shore", net, "line@${(at - T0) / MIN}")

    @Test
    fun successfulPullsWriteNothingUntilTheHourIsOut() {
        val s = PullLogSummary()
        // First pull sets the hour; the network is first seen here, which is no change.
        for (i in 0 until 4) assertEquals(emptyList<String>(), s.record(pull(T0 + i * 15 * MIN)))
    }

    @Test
    fun theNextHourStartsWithOneSummaryLine() {
        val s = PullLogSummary()
        for (i in 0 until 4) s.record(pull(T0 + i * 15 * MIN, ms = 4000L + i * 100))
        val out = s.record(pull(T0 + 60 * MIN))
        assertEquals(1, out.size)
        assertTrue(out[0], out[0].startsWith("pulls in the last hour: 4, 4 ok, 0 failed, median 4200 ms, slowest 4300 ms"))
        assertTrue(out[0], out[0].contains("answered by aws-prd.api.rccl.com (4)"))
        assertTrue(out[0], out[0].contains("label shore (4)"))
    }

    @Test
    fun aFailureIsALineAndOpensAFullDetailDay() {
        val s = PullLogSummary()
        s.record(pull(T0))
        val failed = s.record(pull(T0 + 15 * MIN, ok = false, reason = "timeout", ms = 40_000))
        assertEquals(listOf("line@15"), failed)
        // The next successes, within 24 h, are written in full too.
        assertEquals(listOf("line@30"), s.record(pull(T0 + 30 * MIN)))
        // 24 h and a bit after the failure: back to counting only.
        assertEquals(emptyList<String>().size, s.record(pull(T0 + 15 * MIN + PullLogSummary.DETAIL_MS + 5 * MIN)).filter { it.startsWith("line@") }.size)
    }

    @Test
    fun theSummaryCountsFailuresByReason() {
        val s = PullLogSummary()
        s.record(pull(T0))
        s.record(pull(T0 + 15 * MIN, ok = false, reason = "timeout", ms = 40_000))
        s.record(pull(T0 + 30 * MIN, ok = false, reason = "timeout", ms = 41_000))
        s.record(pull(T0 + 45 * MIN, ok = false, reason = "HTTP 504", ms = 900))
        val out = s.record(pull(T0 + 61 * MIN))
        val summary = out.first { it.startsWith("pulls in the last hour") }
        assertTrue(summary, summary.contains("4, 1 ok, 3 failed (2x timeout, 1x HTTP 504)"))
        assertTrue(summary, summary.contains("slowest 41000 ms"))
    }

    @Test
    fun aChangeOfNetworkIsAlwaysSaid() {
        val s = PullLogSummary()
        s.record(pull(T0, net = "wifi"))
        val out = s.record(pull(T0 + 15 * MIN, net = "cellular"))
        assertEquals(2, out.size)
        assertTrue(out[0], out[0].startsWith("network changed: now cellular"))
        assertEquals("line@15", out[1])
    }

    @Test
    fun theStateSurvivesAStop() {
        val a = PullLogSummary()
        a.record(pull(T0)); a.record(pull(T0 + 15 * MIN, ok = false, reason = "timeout"))
        val b = PullLogSummary.fromJson(a.toJson())
        val out = b.record(pull(T0 + 61 * MIN))
        assertTrue(out.first { it.startsWith("pulls in the last hour") }.contains("2, 1 ok, 1 failed (1x timeout)"))
    }

    @Test
    fun brokenSavedStateStartsAgain() {
        assertEquals(emptyList<String>(), PullLogSummary.fromJson("not json").record(pull(T0)))
    }
}
