package io.github.mrarron.royalpebble.settings

import org.junit.Assert.assertEquals
import org.junit.Assert.assertNull
import org.junit.Test

class DayLabelTest {
    private fun ev(title: String, date: String, notes: List<String> = emptyList(), cat: String = "Entertainment") = Event(
        title, "Venue", cat, "", date, "19:00", 45, false, false, false, null, null, null, null, noteTexts = notes)

    @Test
    fun dayNumberWithWeekdayAndDate() {
        assertEquals("Day 1 · Sun 13 Dec", CruiseData.dayLabel(1, "2026-12-13"))
        assertEquals("Day 3 · Tue 15 Dec", CruiseData.dayLabel(3, "2026-12-15"))
        assertEquals("Day 12 · Thu 24 Dec", CruiseData.dayLabel(12, "2026-12-24"))
    }

    @Test
    fun noDayNumberGivesTheDateOnly() {
        assertEquals("Mon 14 Dec", CruiseData.dayLabel(0, "2026-12-14"))
        assertEquals("Day 4", CruiseData.dayLabel(4, "not-a-date"))
        assertEquals("not-a-date", CruiseData.dayLabel(0, "not-a-date"))
    }

    @Test
    fun dressCodeOnlyFromWordsInTheData() {
        val d = "2026-12-15"
        assertNull(CruiseData.dressCode(listOf(ev("Trivia", d)), d))
        assertEquals("Smart casual", CruiseData.dressCode(listOf(ev("Show", d, listOf("Dress code: Smart casual"))), d))
        assertEquals("Formal", CruiseData.dressCode(listOf(ev("Formal Night Photos", d)), d))
    }

    @Test
    fun otherDaysAndExcursionGearAreIgnored() {
        val d = "2026-12-15"
        assertNull(CruiseData.dressCode(listOf(ev("Show", "2026-12-16", listOf("Dress code: Formal"))), d))
        val shorex = ev("Snorkel", d, listOf("Attire: Swimsuit under coverup"), cat = EXCURSIONS)
        assertNull(CruiseData.dressCode(listOf(shorex), d))
    }

    @Test
    fun mostCommonWordingWins() {
        val d = "2026-12-15"
        val list = listOf(ev("A", d, listOf("Dress code: Casual")), ev("B", d, listOf("Dress code: Smart casual")),
            ev("C", d, listOf("Dress code: Smart casual")))
        assertEquals("Smart casual", CruiseData.dressCode(list, d))
    }
}
