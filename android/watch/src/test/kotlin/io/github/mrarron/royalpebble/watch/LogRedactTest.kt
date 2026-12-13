package io.github.mrarron.royalpebble.watch

import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertTrue
import org.junit.Test

/** Made-up names and numbers only. */
class LogRedactTest {
    private val secrets = LogRedact.Secrets(
        emails = setOf("Pat.Example@example.com"),
        names = setOf("Pat Example", "Sam Q Example"),
        numbers = setOf("1234567", "9876"),
    )

    @Test
    fun personalDetailsAreReplaced() {
        val text = """
            2026-11-27 06:14:00  app  account  Royal login saved for pat.example@example.com
            2026-11-27 06:14:01  app  sync  booking 1234567 cabin 9876 for Pat Example and SAM
            2026-11-27 06:14:02  app  prices  Crown & Anchor number: 112233445 and loyalty #55443322, other@example.org
            2026-11-27 06:14:03  app  note  bare 998877665 here
        """.trimIndent()
        val out = LogRedact.redact(text, secrets)
        listOf("example.com", "example.org", "1234567", "9876", "Pat", "SAM", "112233445", "55443322", "998877665").forEach {
            assertFalse("$it still in: $out", out.contains(it, ignoreCase = true))
        }
        assertTrue(out, out.contains("booking [number] cabin [number] for [name] and [name]"))
        assertTrue(out, out.contains("Crown & Anchor number: [number] and loyalty #[number], [email]"))
    }

    @Test
    fun timesDatesShipsAndCountsStay() {
        val text = "2026-11-27 06:14:00  D3 14:05  sync  HM 2027-03-06 planner list 189 items, 1764000000123 ms, 52 events"
        assertEquals(text, LogRedact.redact(text, secrets))
    }

    @Test
    fun partsOfANameInsideOtherWordsStay() {
        // "Sam" is replaced on its own, not inside "Samba".
        assertEquals("[name] at Samba Grill", LogRedact.redact("Sam at Samba Grill", secrets))
    }
}
