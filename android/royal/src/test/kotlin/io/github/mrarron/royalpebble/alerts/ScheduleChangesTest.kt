package io.github.mrarron.royalpebble.alerts

import kotlinx.serialization.json.Json
import kotlinx.serialization.json.JsonArray
import kotlinx.serialization.json.JsonObject
import org.junit.Assert.assertEquals
import org.junit.Assert.assertNotNull
import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
import org.junit.Test
import java.time.LocalDateTime

/** Moved and cancelled events from made-up bundles; no real titles or cabins. */
class ScheduleChangesTest {
    private val now = LocalDateTime.of(2099, 1, 12, 9, 0)

    private fun bundle(vararg orders: String, error: Boolean = false, noMine: Boolean = false): JsonObject =
        Json.parseToJsonElement(
            """{"sailDate":"2099-01-10","mine":${if (noMine) "null" else """{"orders":[${orders.joinToString(",")}]${if (error) ""","ordersError":"x"""" else ""}}"""}}""",
        ) as JsonObject

    private fun o(title: String, date: String, time: String) = """{"title":"$title","category":"pt_show","date":"$date","time":"$time"}"""
    private val show = o("The Test Show", "2099-01-14", "19:00")
    private val movedShow = o("The Test Show", "2099-01-15", "21:30")
    private val dinner = o("Test Grill", "2099-01-13", "18:30")

    @Test fun aBookingThatCameBackAtAnotherTimeMoved() {
        val d = ScheduleChanges.bookings(bundle(show, dinner), bundle(movedShow, dinner), now)
        assertNull(d.note)
        val c = d.changes.single()
        assertEquals(ScheduleChanges.MOVED, c.kind)
        assertEquals("2099-01-14" to "19:00", c.date to c.time)
        assertEquals("2099-01-15" to "21:30", c.toDate to c.toTime)
    }

    @Test fun aBookingThatIsGoneIsCancelled() {
        val c = ScheduleChanges.bookings(bundle(show, dinner), bundle(dinner), now).changes.single()
        assertEquals(ScheduleChanges.CANCELLED, c.kind)
        assertEquals("The Test Show", c.title)
    }

    @Test fun nothingChangedIsNothing() {
        val d = ScheduleChanges.bookings(bundle(show, dinner), bundle(dinner, show), now)
        assertTrue(d.changes.isEmpty())
    }

    @Test fun aBookingAlreadyPastIsNotACancel() {
        val past = o("Test Class", "2099-01-11", "10:00")
        assertTrue(ScheduleChanges.bookings(bundle(past, dinner), bundle(dinner), now).changes.isEmpty())
    }

    @Test fun aPartialDownloadRaisesNoAlarm() {
        assertNotNull(ScheduleChanges.bookings(bundle(show, dinner), bundle(), now).note)
        assertTrue(ScheduleChanges.bookings(bundle(show, dinner), bundle(), now).changes.isEmpty())
        assertNotNull(ScheduleChanges.bookings(bundle(show), bundle(error = true), now).note)
        assertNotNull(ScheduleChanges.bookings(bundle(show), bundle(noMine = true), now).note)
        assertNotNull(ScheduleChanges.bookings(bundle(noMine = true), bundle(show), now).note)
        assertNotNull(ScheduleChanges.bookings(null, bundle(show), now).note)
    }

    @Test fun twoBookingsOfOneShowMoveOneAtATime() {
        val a = o("The Test Show", "2099-01-14", "19:00")
        val b = o("The Test Show", "2099-01-16", "19:00")
        val moved = o("The Test Show", "2099-01-17", "19:00")
        val c = ScheduleChanges.bookings(bundle(a, b), bundle(a, moved), now).changes.single()
        assertEquals(ScheduleChanges.MOVED, c.kind)
        assertEquals("2099-01-16", c.date)
    }

    @Test fun starChangesBecomeChangesAndOverlapIsCountedOnce() {
        val list = (Json.parseToJsonElement(
            """[{"kind":"moved","title":"The Test Show","date":"2099-01-14","time":"19:00","venue":"Theater",
                "to":{"date":"2099-01-15","time":"21:30","venue":"Big Theater"}},
               {"kind":"cancelled","title":"Test Trivia","date":"2099-01-13","time":"11:00","venue":"Pub"},
               {"kind":"check","title":"Test Yoga","date":"2099-01-13","time":"07:00","venue":"Gym","options":2}]""",
        ) as JsonArray)
        val stars = ScheduleChanges.fromStarChanges(list)
        assertEquals(listOf(0, 1, 2), stars.map { it.kind })
        assertEquals("Theater", stars[0].oldVenue)
        assertEquals("Big Theater", stars[0].venue)
        val merged = ScheduleChanges.merge(stars, ScheduleChanges.bookings(bundle(show), bundle(movedShow), now).changes)
        assertEquals(3, merged.size) // the booked move of The Test Show was the star's too
        assertEquals(merged.map { it.key }.toSet().size, merged.size)
    }

    @Test fun theWatchGetsCruiseMinutesAndTheWatchsOwnKinds() {
        val c = ScheduleChanges.bookings(bundle(show), bundle(movedShow), now).changes.single()
        val n = ScheduleChanges.notice(c, "2099-01-10")
        assertEquals(0, n.kind)
        assertEquals(4 * 1440 + 19 * 60, n.from)
        assertEquals(5 * 1440 + 21 * 60 + 30, n.to)
        val bytes = NoticeEncoder.encode(n)
        assertEquals(0, bytes[0].toInt())
        assertEquals((n.from and 255).toByte(), bytes[1])
        assertEquals(((n.to shr 8) and 255).toByte(), bytes[6])
        // After midnight belongs to the day before (04:00 starts a day).
        assertEquals(1440 + 1440 + 30, ScheduleChanges.cruiseMinutes("2099-01-10", "2099-01-11", "00:30"))
        assertEquals(-1, ScheduleChanges.cruiseMinutes("2099-01-10", "2099-01-11", ""))
    }

    @Test fun phoneWordsAndLogLineCarryNoTitles() {
        val c = ScheduleChanges.bookings(bundle(show), bundle(), now.minusDays(0)).changes
        assertTrue(c.isEmpty()) // an empty new list is ignored
        val cancelled = ScheduleChanges.bookings(bundle(show, dinner), bundle(dinner), now).changes
        assertEquals("Cancelled: The Test Show", ScheduleChanges.phoneTitle(cancelled.single()))
        assertTrue(ScheduleChanges.phoneText(cancelled.single()), "Wed Jan 14 at 7:00 PM" in ScheduleChanges.phoneText(cancelled.single()))
        val log = ScheduleChanges.logText(cancelled)
        assertEquals("0 moved, 1 cancelled, 0 to check (0 starred, 1 booked)", log)
        assertTrue("Test Show" !in log)
    }
}
