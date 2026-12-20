package io.github.mrarron.royalpebble.settings

import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertTrue
import org.junit.Test

class PlaceSuggestTest {
    private val names = PlaceSuggest.BUILT_IN + "Windjammer Marketplace"

    @Test
    fun blankAndNoMatch() {
        assertEquals(emptyList<String>(), PlaceSuggest.suggest(names, ""))
        assertEquals(emptyList<String>(), PlaceSuggest.suggest(names, "zzz"))
    }

    @Test
    fun prefixBeforeWordBeforeInside() {
        val roy = PlaceSuggest.suggest(names, "roy")
        assertTrue(roy.first().startsWith("Royal"))
        assertTrue(roy.indexOf("Casino Royale") > roy.indexOf("Royal Theater"))
        assertTrue("Windjammer Marketplace" in PlaceSuggest.suggest(names, "jam"))
    }

    @Test
    fun ignoresPunctuationAndCase() {
        assertEquals("Chef's Table", PlaceSuggest.suggest(names, "chefs").first())
        assertEquals("Boot & Bonnet Pub", PlaceSuggest.suggest(names, "boot and").first())
        assertTrue("Royal Theater" in PlaceSuggest.suggest(names, "THEATER"))
    }

    @Test
    fun exactNotOfferedAgainNoRepeatsLimitHolds() {
        assertFalse("Studio B" in PlaceSuggest.suggest(names, "Studio B"))
        assertEquals(2, PlaceSuggest.suggest(listOf("Izumi", "izumi", "Izumi Express"), "iz").size)
        assertEquals(4, PlaceSuggest.suggest(names, "a", 4).size)
    }
}
