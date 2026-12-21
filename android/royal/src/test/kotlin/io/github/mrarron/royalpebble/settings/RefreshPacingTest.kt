package io.github.mrarron.royalpebble.settings

import org.junit.Assert.assertNotNull
import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
import org.junit.Test

class RefreshPacingTest {
    private val H = 60L * 60_000

    @Test
    fun aQuickLinkRunsEveryTime() {
        assertNull(RefreshPacing.skip(10 * H, 9 * H, 57_000))
    }

    @Test
    fun aSlowLinkWaitsThreeHours() {
        val line = RefreshPacing.skip(10 * H, 9 * H, 150_000)
        assertNotNull(line)
        assertTrue(line!!, line.contains("150 s") && line.contains("120 more minutes"))
        assertNull(RefreshPacing.skip(12 * H + 1, 9 * H, 150_000))
    }

    @Test
    fun theFirstRunIsNeverSkipped() {
        assertNull(RefreshPacing.skip(10 * H, 0, 150_000))
    }
}
